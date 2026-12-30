use crate::biz::authentication::jwt::UserUuid;
use crate::state::AppState;
use actix_multipart::Multipart;
use actix_web::web::{Data, Json};
use actix_web::{web, HttpRequest, Scope};
use anyhow::anyhow;
use app_error::AppError;

use aws_sdk_s3::primitives::ByteStream;
use database::file::BucketClient;
use collab_importer::notion_api::{build_notion_api_zip, fetch_notion_root_title, preview_notion_workspace};

use crate::biz::workspace::ops::{create_empty_workspace, create_upload_task, num_pending_task};
use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use database::user::select_name_and_email_from_uuid;
use database::workspace::select_import_task_by_state;
use database_entity::dto::{CreateImportTask, CreateImportTaskResponse};
use futures_util::StreamExt;
use infra::env_util::get_env_var;
use serde::Deserialize;
use serde_json::json;
use shared_entity::dto::import_dto::{ImportTaskDetail, UserImportTask};
use shared_entity::response::{AppResponse, JsonAppResponse};
use std::env::temp_dir;
use std::path::PathBuf;
use tokio::fs::File;
use tokio::io::AsyncWriteExt;
use tracing::{error, info, instrument, trace};
use uuid::Uuid;
use validator::Validate;

pub fn data_import_scope() -> Scope {
  web::scope("/api/import")
    .service(
      web::resource("")
        .route(web::post().to(import_data_handler))
        .route(web::get().to(get_import_detail_handler)),
    )
    .service(web::resource("/create").route(web::post().to(create_import_handler)))
    .service(web::resource("/notion/preview").route(web::post().to(notion_api_preview_handler)))
    .service(web::resource("/notion").route(web::post().to(notion_api_import_handler)))
}

#[derive(Debug, Deserialize, Validate)]
pub struct NotionApiImportRequest {
  #[validate(length(min = 10, message = "Notion token is required"))]
  pub token: String,
  #[serde(default)]
  pub client_id: Option<String>,
  #[validate(length(min = 1, message = "A Notion root page URL or ID is required"))]
  pub root: String,
  #[serde(default)]
  pub workspace_name: Option<String>,
}

fn mask_error(error: anyhow::Error) -> AppError {
  let message = error.to_string();
  // Defensive: never echo credentials if a transport layer ever includes them.
  AppError::InvalidRequest(message.chars().take(400).collect())
}

#[instrument(level = "debug", skip_all)]
async fn notion_api_preview_handler(
  _user_uuid: UserUuid,
  state: Data<AppState>,
  payload: Json<NotionApiImportRequest>,
) -> actix_web::Result<JsonAppResponse<collab_importer::notion_api::NotionApiPreview>> {
  let params = payload.into_inner();
  params.validate().map_err(AppError::from)?;
  let _ = &state;
  let preview = preview_notion_workspace(&params.token, &params.root)
    .await
    .map_err(|e| mask_error(e.into()))?;
  Ok(AppResponse::Ok().with_data(preview).into())
}

#[instrument(level = "debug", skip_all)]
async fn notion_api_import_handler(
  user_uuid: UserUuid,
  state: Data<AppState>,
  payload: Json<NotionApiImportRequest>,
  req: HttpRequest,
) -> actix_web::Result<JsonAppResponse<CreateImportTaskResponse>> {
  let params = payload.into_inner();
  params.validate().map_err(AppError::from)?;
  let uid = state.user_cache.get_user_uid(&user_uuid).await?;
  check_maximum_task(&state, uid).await?;
  let (user_name, user_email) = select_name_and_email_from_uuid(&state.pg_pool, &user_uuid).await?;
  let host = get_host_from_request(&req);
  let user_uuid_value = *user_uuid;

  // Validate credentials and resolve the root title before starting the background preparation.
  let root_title = fetch_notion_root_title(&params.token, &params.root)
    .await
    .map_err(|e| mask_error(e.into()))?;
  let workspace_name = params
    .workspace_name
    .as_deref()
    .map(str::trim)
    .filter(|name| !name.is_empty())
    .map(str::to_string)
    .unwrap_or(root_title);
  let task_id = Uuid::new_v4();

  let token = params.token;
  let root = params.root;
  let pg_pool = state.pg_pool.clone();
  let workspace_access_control = state.workspace_access_control.clone();
  let collab_storage = state.collab_storage.clone();
  let collab_metrics = state.metrics.collab_metrics.clone();
  let bucket_client = state.bucket_client.clone();
  let redis_connection_manager = state.redis_connection_manager.clone();

  // Building the import ZIP can take longer than a single reverse-proxy request, especially when
  // downloading views and row documents from Notion. Prepare it in the background and hand it to
  // the existing worker pipeline once ready.
  actix_web::rt::spawn(async move {
    let temp_path = temp_dir().join(format!("notion_api_import_{}.zip", task_id));
    let summary = match build_notion_api_zip(&token, &root, &temp_path).await {
      Ok(summary) => summary,
      Err(err) => {
        error!("Notion API import preparation failed: {}", err);
        let _ = tokio::fs::remove_file(&temp_path).await;
        return;
      },
    };
    let file_size = tokio::fs::metadata(&temp_path)
      .await
      .map(|meta| meta.len() as usize)
      .unwrap_or(0);

    let workspace = match create_empty_workspace(
      &pg_pool,
      workspace_access_control,
      &collab_storage,
      &collab_metrics,
      &user_uuid_value,
      uid,
      &workspace_name,
    )
    .await
    {
      Ok(workspace) => workspace,
      Err(err) => {
        error!("Notion API import failed to create workspace: {}", err);
        let _ = tokio::fs::remove_file(&temp_path).await;
        return;
      },
    };
    let workspace_id = workspace.workspace_id.to_string();

    let mut attempt = 0;
    let max_retries = 3;
    loop {
      let stream = match ByteStream::from_path(&temp_path).await {
        Ok(stream) => stream,
        Err(err) => {
          error!("Notion API import failed to read prepared zip: {}", err);
          let _ = tokio::fs::remove_file(&temp_path).await;
          return;
        },
      };
      let result = bucket_client
        .put_blob_with_content_type(&workspace_id, stream, "application/zip")
        .await;
      match result {
        Ok(_) => break,
        Err(AppError::ServiceTemporaryUnavailable(_)) if attempt < max_retries => {
          attempt += 1;
          tokio::time::sleep(std::time::Duration::from_secs(5)).await;
        },
        Err(err) => {
          error!("Notion API import failed to upload zip: {}", err);
          let _ = tokio::fs::remove_file(&temp_path).await;
          return;
        },
      }
    }
    let _ = tokio::fs::remove_file(&temp_path).await;

    let timestamp = chrono::Utc::now().timestamp();
    let task = json!({
      "notion": {
        "uid": uid,
        "user_name": user_name,
        "user_email": user_email,
        "task_id": task_id.to_string(),
        "workspace_id": workspace_id,
        "file_size": file_size,
        "created_at": timestamp,
        "s3_key": workspace_id,
        "host": host,
        "workspace_name": workspace_name,
      }
    });
    if let Err(err) = create_upload_task(
      uid,
      task_id,
      task,
      &host,
      &workspace_id,
      file_size,
      None,
      &redis_connection_manager,
      &pg_pool,
    )
    .await
    {
      error!("Notion API import failed to enqueue task: {}", err);
      return;
    }
    info!(
      "Notion API import prepared in background: task={} workspace={} pages={} databases={} views={}",
      task_id, workspace_id, summary.pages, summary.databases, summary.views
    );
  });

  let data = CreateImportTaskResponse {
    task_id: task_id.to_string(),
    presigned_url: String::new(),
  };
  Ok(AppResponse::Ok().with_data(data).into())
}

#[instrument(level = "debug", skip_all)]
async fn create_import_handler(
  user_uuid: UserUuid,
  state: Data<AppState>,
  payload: Json<CreateImportTask>,
  req: HttpRequest,
) -> actix_web::Result<JsonAppResponse<CreateImportTaskResponse>> {
  let params = payload.into_inner();
  params.validate().map_err(AppError::from)?;
  let uid = state.user_cache.get_user_uid(&user_uuid).await?;
  check_maximum_task(&state, uid).await?;
  let s3_key = format!("import_presigned_url_{}", Uuid::new_v4());

  // Generate presigned url with 10 minutes expiration
  let presigned_url = state
    .bucket_client
    .gen_presigned_url(&s3_key, params.content_length, 600)
    .await?;
  trace!("[Import] Presigned url: {}", presigned_url);

  let (user_name, user_email) = select_name_and_email_from_uuid(&state.pg_pool, &user_uuid).await?;
  let host = get_host_from_request(&req);
  let workspace = create_empty_workspace(
    &state.pg_pool,
    state.workspace_access_control.clone(),
    &state.collab_storage,
    &state.metrics.collab_metrics,
    &user_uuid,
    uid,
    &params.workspace_name,
  )
  .await?;

  let workspace_id = workspace.workspace_id.to_string();
  info!(
    "User:{} import new workspace:{}, name:{}",
    uid, workspace_id, params.workspace_name,
  );
  let timestamp = chrono::Utc::now().timestamp();
  let task_id = Uuid::new_v4();
  let task = json!({
      "notion": {
         "uid": uid,
         "user_name": user_name,
         "user_email": user_email,
         "task_id": task_id.to_string(),
         "workspace_id": workspace_id,
         "file_size":params.content_length,
         "created_at": timestamp,
         "s3_key": s3_key,
         "host": host,
         "workspace_name": &params.workspace_name,
      }
  });

  let data = CreateImportTaskResponse {
    task_id: task_id.to_string(),
    presigned_url: presigned_url.clone(),
  };

  create_upload_task(
    uid,
    task_id,
    task,
    &host,
    &workspace_id,
    params.content_length as usize,
    Some(presigned_url),
    &state.redis_connection_manager,
    &state.pg_pool,
  )
  .await?;

  Ok(AppResponse::Ok().with_data(data).into())
}

async fn get_import_detail_handler(
  user_uuid: UserUuid,
  state: Data<AppState>,
) -> actix_web::Result<JsonAppResponse<UserImportTask>> {
  let uid = state.user_cache.get_user_uid(&user_uuid).await?;
  let tasks = select_import_task_by_state(uid, &state.pg_pool, None)
    .await
    .map(|tasks| {
      tasks
        .into_iter()
        .map(|task| ImportTaskDetail {
          task_id: task.task_id.to_string(),
          file_size: task.file_size as u64,
          created_at: task.created_at.timestamp(),
          status: task.status,
        })
        .collect::<Vec<_>>()
    })?;

  Ok(
    AppResponse::Ok()
      .with_data(UserImportTask {
        tasks,
        has_more: false,
      })
      .into(),
  )
}

async fn import_data_handler(
  user_uuid: UserUuid,
  state: Data<AppState>,
  mut payload: Multipart,
  req: HttpRequest,
) -> actix_web::Result<JsonAppResponse<()>> {
  let uid = state.user_cache.get_user_uid(&user_uuid).await?;
  check_maximum_task(&state, uid).await?;

  let (user_name, user_email) = select_name_and_email_from_uuid(&state.pg_pool, &user_uuid).await?;
  let host = get_host_from_request(&req);
  let content_length = req
    .headers()
    .get("X-Content-Length")
    .and_then(|h| h.to_str().ok())
    .and_then(|s| s.parse::<usize>().ok())
    .unwrap_or(0);

  let md5_base64 = req
    .headers()
    .get("X-Content-MD5")
    .and_then(|h| h.to_str().ok())
    .unwrap_or("");

  let file_path = temp_dir().join(format!("import_data_{}.zip", Uuid::new_v4()));
  let file = write_multiple_part(&mut payload, file_path).await?;

  trace!(
    "[Import] content length: {}, content md5: {}",
    content_length,
    md5_base64
  );
  if file.md5_base64 != md5_base64 {
    trace!(
      "Import file fail. The Content-MD5:{} doesn't match file md5:{}",
      md5_base64,
      file.md5_base64
    );

    return Err(
      AppError::InvalidRequest(format!(
        "Content-MD5:{} doesn't match file md5:{}",
        md5_base64, file.md5_base64
      ))
      .into(),
    );
  }

  if content_length != file.size {
    trace!(
      "Import file fail. The Content-Length:{} doesn't match file size:{}",
      content_length,
      file.size
    );

    return Err(
      AppError::InvalidRequest(format!(
        "Content-Length:{} doesn't match file size:{}",
        content_length, file.size
      ))
      .into(),
    );
  }

  let workspace = create_empty_workspace(
    &state.pg_pool,
    state.workspace_access_control.clone(),
    &state.collab_storage,
    &state.metrics.collab_metrics,
    &user_uuid,
    uid,
    &file.name,
  )
  .await?;

  let workspace_id = workspace.workspace_id.to_string();
  info!(
    "User:{} import data:{} to new workspace:{}, name:{}",
    uid, file.size, workspace_id, file.name,
  );

  upload_file_with_retry(&state, &workspace_id, &file.file_path).await?;

  // This task will be deserialized into ImportTask
  let task_id = Uuid::new_v4();
  let task = json!({
      "notion": {
         "uid": uid,
         "user_name": user_name,
         "user_email": user_email,
         "task_id": task_id.to_string(),
         "workspace_id": workspace_id,
         "s3_key": workspace_id,
         "host": host,
         "workspace_name": &file.name,
         "md5_base64": md5_base64,
      }
  });

  create_upload_task(
    uid,
    task_id,
    task,
    &host,
    &workspace_id,
    file.size,
    None,
    &state.redis_connection_manager,
    &state.pg_pool,
  )
  .await?;

  Ok(AppResponse::Ok().into())
}

async fn upload_file_with_retry(
  state: &AppState,
  workspace_id: &str,
  file_path: &PathBuf,
) -> Result<(), AppError> {
  let mut attempt = 0;
  let max_retries = 3;

  while attempt <= max_retries {
    let stream = ByteStream::from_path(file_path).await.map_err(|e| {
      AppError::Internal(anyhow!("Failed to create ByteStream from file path: {}", e))
    })?;
    let result = state
      .bucket_client
      .put_blob_with_content_type(workspace_id, stream, "application/zip")
      .await;

    match result {
      Ok(_) => return Ok(()),
      Err(AppError::ServiceTemporaryUnavailable(_)) if attempt < max_retries => {
        attempt += 1;
        tokio::time::sleep(std::time::Duration::from_secs(5)).await;
      },
      Err(err) => return Err(err),
    }
  }

  Err(AppError::ServiceTemporaryUnavailable(
    "Failed to upload file to S3".to_string(),
  ))
}

async fn check_maximum_task(state: &Data<AppState>, uid: i64) -> Result<(), AppError> {
  let count = num_pending_task(uid, &state.pg_pool).await?;
  let maximum_pending_task = get_env_var("MAXIMUM_IMPORT_PENDING_TASK", "3")
    .parse::<i64>()
    .unwrap_or(3);

  if count >= maximum_pending_task {
    return Err(AppError::TooManyImportTask(format!(
      "{} tasks are pending. Please wait until they are completed",
      count
    )));
  }
  Ok(())
}

pub struct AutoDeletedFile {
  name: String,
  file_path: PathBuf,
  size: usize,
  md5_base64: String,
}

impl Drop for AutoDeletedFile {
  fn drop(&mut self) {
    let path = self.file_path.clone();
    tokio::spawn(async move {
      trace!("[AutoDeletedFile]: delete file: {:?}", path);
      if let Err(err) = tokio::fs::remove_file(&path).await {
        error!(
          "Failed to delete the auto deleted file: {:?}, error: {}",
          path, err
        )
      }
    });
  }
}
pub async fn write_multiple_part(
  payload: &mut Multipart,
  file_path: PathBuf,
) -> Result<AutoDeletedFile, AppError> {
  let mut file_name = "".to_string();
  let mut file_size = 0;

  // Create the file to write to
  let mut file = File::create(&file_path).await?;
  let mut context = md5::Context::new();

  // Process the multipart form fields
  while let Some(Ok(mut field)) = payload.next().await {
    // Extract the file name from the content disposition
    file_name = field
      .content_disposition()
      .and_then(|c| c.get_name().map(|f| f.to_string()))
      .unwrap_or_else(|| format!("import-{}", chrono::Local::now().format("%d/%m/%Y %H:%M")));

    // Write data chunks to the file and update the MD5 context
    while let Some(Ok(data)) = field.next().await {
      file_size += data.len();
      file.write_all(&data).await?;
      context.consume(&data);
    }
  }

  // Flush and close the file
  file.shutdown().await?;
  drop(file);

  // If file_name is empty, remove the file and return an error
  if file_name.is_empty() {
    if let Err(err) = tokio::fs::remove_file(&file_path).await {
      error!(
        "Failed to delete the file: {:?} when importing data, error: {}",
        file_path, err
      );
    }
    return Err(AppError::InvalidRequest(
      "Cannot get the file name".to_string(),
    ));
  }

  // Finalize the MD5 hash and encode it in base64
  let digest = context.compute();
  let md5_base64 = STANDARD.encode(digest.as_ref());

  // Return the file metadata and the calculated MD5 hash
  Ok(AutoDeletedFile {
    name: file_name,
    file_path,
    size: file_size,
    md5_base64,
  })
}

fn get_host_from_request(req: &HttpRequest) -> String {
  if let Some(host) = req
    .headers()
    .get("X-Host")
    .and_then(|h| h.to_str().ok())
    .map(str::trim)
    .filter(|host| !host.is_empty())
  {
    return host.trim_end_matches('/').to_string();
  }

  for key in ["APPFLOWY_BASE_URL", "APPFLOWY_WEB_URL"] {
    if let Ok(host) = std::env::var(key) {
      let host = host.trim().trim_end_matches('/');
      if !host.is_empty() {
        return host.to_string();
      }
    }
  }

  let scheme = req
    .headers()
    .get("X-Forwarded-Proto")
    .and_then(|h| h.to_str().ok())
    .unwrap_or("http");
  let host = req
    .headers()
    .get("Host")
    .and_then(|h| h.to_str().ok())
    .unwrap_or("localhost");

  format!("{}://{}", scheme, host)
}
