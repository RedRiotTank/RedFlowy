use std::collections::HashSet;

use actix_web::web::{Data, Json};
use appflowy_collaborate::ws2::{RevokeUserAccess, WorkspaceCollabInstanceCache};
use actix_web::{web, Result, Scope};
use app_error::AppError;
use chrono::{DateTime, Utc};
use database_entity::dto::AFAccessLevel;
use database_entity::dto::AFRole;
use database_entity::dto::AFWorkspaceMember;
use rand::distributions::Alphanumeric;
use rand::Rng;
use serde::{Deserialize, Serialize};
use shared_entity::response::{AppResponse, AppResponseError, JsonAppResponse};
use sqlx::{PgPool, Row};
use uuid::Uuid;

use crate::biz::authentication::jwt::UserUuid;
use crate::biz::collab::collaboration::view_privacy_owner;
use crate::state::AppState;

const SHARE_TOKEN_LENGTH: usize = 40;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ShareLinkInfo {
  pub workspace_id: Uuid,
  pub workspace_name: String,
  pub workspace_icon: String,
  pub view_id: Option<Uuid>,
  pub page_name: Option<String>,
  pub access_level: AFAccessLevel,
  pub link_kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ShareLink {
  pub token: String,
  pub workspace_id: Uuid,
  pub view_id: Option<Uuid>,
  pub access_level: AFAccessLevel,
  pub created_by_uid: i64,
  pub created_at: DateTime<Utc>,
  pub link_kind: String,
}

#[derive(Debug, Deserialize, Serialize)]
pub struct CreateShareLinkRequest {
  pub view_id: Option<Uuid>,
  pub access_level: Option<AFAccessLevel>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct AcceptShareLinkResponse {
  pub workspace_id: Uuid,
  pub view_id: Option<Uuid>,
  pub access_level: AFAccessLevel,
}

#[derive(Debug, Deserialize, Serialize)]
pub struct SetViewPrivacyRequest {
  pub is_private: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ViewPrivacyInfo {
  pub view_id: Uuid,
  pub is_private: bool,
  pub owner_uid: Option<i64>,
  pub can_manage: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PendingInvitation {
  pub invite_id: Uuid,
  pub email: String,
  pub role: AFRole,
  pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone)]
pub struct ShareLinkRow {
  pub token: String,
  pub workspace_id: Uuid,
  pub view_id: Option<Uuid>,
  pub access_level: i32,
  pub created_by_uid: i64,
  pub created_at: DateTime<Utc>,
  pub revoked_at: Option<DateTime<Utc>>,
  pub expires_at: Option<DateTime<Utc>>,
  pub workspace_name: String,
  pub workspace_icon: String,
}

pub fn share_link_scope() -> Scope {
  web::scope("/api/share-links")
    .service(web::resource("/{token}").route(web::get().to(get_share_link_info_handler)))
    .service(
      web::resource("/{token}/accept").route(web::post().to(accept_share_link_handler)),
    )
}

pub(crate) fn normalize_access_level(level: Option<AFAccessLevel>) -> AFAccessLevel {
  match level {
    Some(AFAccessLevel::ReadAndWrite) | Some(AFAccessLevel::FullAccess) => {
      AFAccessLevel::ReadAndWrite
    },
    _ => AFAccessLevel::ReadOnly,
  }
}

fn generate_share_token() -> String {
  let rng = rand::thread_rng();
  rng
    .sample_iter(&Alphanumeric)
    .take(SHARE_TOKEN_LENGTH)
    .map(char::from)
    .collect()
}

pub async fn resolve_share_link(
  pg_pool: &PgPool,
  token: &str,
) -> Result<ShareLinkRow, AppError> {
  let row = sqlx::query(
    r#"
    SELECT
      l.token,
      l.workspace_id,
      l.view_id,
      l.access_level,
      l.created_by_uid,
      l.created_at,
      l.revoked_at,
      l.expires_at,
      w.workspace_name,
      w.icon AS workspace_icon
    FROM af_share_link l
    JOIN af_workspace w ON w.workspace_id = l.workspace_id
    WHERE l.token = $1
    "#,
  )
  .bind(token)
  .fetch_optional(pg_pool)
  .await
  .map_err(AppError::from)?;

  let row = row.ok_or(AppError::InvalidInvitationCode)?;
  let revoked_at: Option<DateTime<Utc>> = row.get("revoked_at");
  let expires_at: Option<DateTime<Utc>> = row.get("expires_at");
  if revoked_at.is_some() || expires_at.map(|e| e <= Utc::now()).unwrap_or(false) {
    return Err(AppError::InvalidInvitationCode);
  }

  Ok(ShareLinkRow {
    token: row.get("token"),
    workspace_id: row.get("workspace_id"),
    view_id: row.get("view_id"),
    access_level: row.get("access_level"),
    created_by_uid: row.get("created_by_uid"),
    created_at: row.get("created_at"),
    revoked_at,
    expires_at,
    workspace_name: row.get("workspace_name"),
    workspace_icon: row.get("workspace_icon"),
  })
}

async fn active_link_info(state: &AppState, link: &ShareLinkRow) -> ShareLinkInfo {
  let page_name = match link.view_id {
    Some(view_id) => match state.ws_server.get_folder(link.workspace_id).await {
      Ok(folder) => folder
        .get_view(&view_id.to_string(), crate::biz::collab::utils::DUMMY_UID)
        .map(|view| view.name.clone()),
      Err(_) => None,
    },
    None => None,
  };

  ShareLinkInfo {
    workspace_id: link.workspace_id,
    workspace_name: link.workspace_name.clone(),
    workspace_icon: link.workspace_icon.clone(),
    view_id: link.view_id,
    page_name,
    access_level: AFAccessLevel::from(link.access_level).min(AFAccessLevel::ReadAndWrite),
    link_kind: if link.view_id.is_some() {
      "page".to_string()
    } else {
      "workspace".to_string()
    },
  }
}

async fn get_share_link_info_handler(
  token: web::Path<String>,
  state: Data<AppState>,
) -> Result<JsonAppResponse<ShareLinkInfo>> {
  let link = resolve_share_link(&state.pg_pool, &token.into_inner()).await?;
  let info = active_link_info(&state, &link).await;
  Ok(AppResponse::Ok().with_data(info).into())
}

async fn accept_share_link_handler(
  user_uuid: UserUuid,
  token: web::Path<String>,
  state: Data<AppState>,
) -> Result<JsonAppResponse<AcceptShareLinkResponse>> {
  let uid = state.user_cache.get_user_uid(&user_uuid).await?;
  let link = resolve_share_link(&state.pg_pool, &token.into_inner()).await?;
  let access_level = normalize_access_level(Some(AFAccessLevel::from(link.access_level)));
  let result = accept_share_link_for_uid(state.as_ref(), &link, uid, access_level).await?;
  Ok(AppResponse::Ok().with_data(result).into())
}

pub async fn accept_share_link_for_uid(
  state: &AppState,
  link: &ShareLinkRow,
  uid: i64,
  access_level: AFAccessLevel,
) -> Result<AcceptShareLinkResponse, AppError> {
  let pg_pool = &state.pg_pool;
  let role = sqlx::query_scalar::<_, i32>(
    r#"
    SELECT role_id FROM af_workspace_member
    WHERE workspace_id = $1 AND uid = $2
    "#,
  )
  .bind(link.workspace_id)
  .bind(uid)
  .fetch_optional(pg_pool)
  .await
  .map_err(AppError::from)?;

  let is_full_member = matches!(role, Some(r) if r != AFRole::Guest as i32);
  let level: i32 = access_level as i32;

  if !is_full_member {
    sqlx::query(
      r#"
      INSERT INTO af_workspace_member (uid, workspace_id, role_id)
      VALUES ($1, $2, $3)
      ON CONFLICT (uid, workspace_id)
      DO UPDATE SET role_id = EXCLUDED.role_id, updated_at = CURRENT_TIMESTAMP
      WHERE af_workspace_member.role_id = $3
      "#,
    )
    .bind(uid)
    .bind(link.workspace_id)
    .bind(AFRole::Guest as i32)
    .execute(pg_pool)
    .await
    .map_err(AppError::from)?;

    if link.view_id.is_none() {
      sqlx::query(
        r#"
        INSERT INTO af_workspace_guest (workspace_id, uid, workspace_wide, access_level)
        VALUES ($1, $2, TRUE, $3)
        ON CONFLICT (workspace_id, uid)
        DO UPDATE SET
          workspace_wide = TRUE,
          access_level = GREATEST(af_workspace_guest.access_level, EXCLUDED.access_level)
        "#,
      )
      .bind(link.workspace_id)
      .bind(uid)
      .bind(level)
      .execute(pg_pool)
      .await
      .map_err(AppError::from)?;
    } else {
      sqlx::query(
        r#"
        INSERT INTO af_workspace_guest (workspace_id, uid, workspace_wide, access_level)
        VALUES ($1, $2, FALSE, $3)
        ON CONFLICT (workspace_id, uid)
        DO UPDATE SET
          access_level = GREATEST(af_workspace_guest.access_level, EXCLUDED.access_level)
        "#,
      )
      .bind(link.workspace_id)
      .bind(uid)
      .bind(level)
      .execute(pg_pool)
      .await
      .map_err(AppError::from)?;
    }
  }

  if let Some(view_id) = link.view_id {
    let view_ids = collect_view_subtree_ids(state, &link.workspace_id, &view_id)
      .await
      .unwrap_or_else(|_| vec![view_id]);
    for target_view_id in view_ids {
      sqlx::query(
        r#"
        INSERT INTO af_view_share_grant (workspace_id, view_id, uid, access_level)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (workspace_id, view_id, uid)
        DO UPDATE SET access_level = GREATEST(af_view_share_grant.access_level, EXCLUDED.access_level)
        "#,
      )
      .bind(link.workspace_id)
      .bind(target_view_id)
      .bind(uid)
      .bind(level)
      .execute(pg_pool)
      .await
      .map_err(AppError::from)?;
    }
  }

  if !is_full_member {
    sqlx::query(
      r#"
      INSERT INTO af_share_link_acceptance (token, workspace_id, uid)
      VALUES ($1, $2, $3)
      ON CONFLICT (token, uid) DO NOTHING
      "#,
    )
    .bind(&link.token)
    .bind(link.workspace_id)
    .bind(uid)
    .execute(pg_pool)
    .await
    .map_err(AppError::from)?;
  }

  Ok(AcceptShareLinkResponse {
    workspace_id: link.workspace_id,
    view_id: link.view_id,
    access_level,
  })
}

pub async fn cleanup_guest_if_unused(
  state: &AppState,
  workspace_id: &Uuid,
  uid: i64,
) -> Result<(), AppError> {
  let Some(guest) = crate::biz::collab::collaboration::guest_row(&state.pg_pool, workspace_id, uid)
    .await?
  else {
    return Ok(());
  };
  if guest.workspace_wide {
    return Ok(());
  }

  let grant_count: i64 = sqlx::query_scalar(
    r#"
    SELECT COUNT(*) FROM af_view_share_grant
    WHERE workspace_id = $1 AND uid = $2
    "#,
  )
  .bind(workspace_id)
  .bind(uid)
  .fetch_one(&state.pg_pool)
  .await
  .map_err(AppError::from)?;

  if grant_count > 0 {
    return Ok(());
  }

  sqlx::query(
    r#"
    DELETE FROM af_workspace_guest
    WHERE workspace_id = $1 AND uid = $2
    "#,
  )
  .bind(workspace_id)
  .bind(uid)
  .execute(&state.pg_pool)
  .await
  .map_err(AppError::from)?;

  let role = sqlx::query_scalar::<_, i32>(
    r#"
    SELECT role_id FROM af_workspace_member
    WHERE workspace_id = $1 AND uid = $2
    "#,
  )
  .bind(workspace_id)
  .bind(uid)
  .fetch_optional(&state.pg_pool)
  .await
  .map_err(AppError::from)?;

  if role == Some(AFRole::Guest as i32) {
    sqlx::query(
      r#"
      DELETE FROM af_workspace_member
      WHERE workspace_id = $1 AND uid = $2
      "#,
    )
    .bind(workspace_id)
    .bind(uid)
    .execute(&state.pg_pool)
    .await
    .map_err(AppError::from)?;
    let _ = state
      .workspace_access_control
      .remove_user_from_workspace(&uid, workspace_id)
      .await;
  }

  Ok(())
}

pub async fn list_share_links_handler(
  user_uuid: UserUuid,
  workspace_id: web::Path<Uuid>,
  query: web::Query<ListShareLinksQuery>,
  state: Data<AppState>,
) -> Result<JsonAppResponse<Vec<ShareLink>>> {
  let workspace_id = workspace_id.into_inner();
  let uid = state.user_cache.get_user_uid(&user_uuid).await?;
  let full_member = crate::biz::collab::collaboration::is_full_workspace_member(
    &state.pg_pool,
    &workspace_id,
    uid,
  )
  .await?;
  if !full_member {
    return Err(AppResponseError::new(
      app_error::ErrorCode::NotEnoughPermissions,
      "Only workspace members can manage share links",
    )
    .into());
  }

  let rows = if let Some(view_id) = query.view_id {
    sqlx::query(
      r#"
      SELECT token, workspace_id, view_id, access_level, created_by_uid, created_at
      FROM af_share_link
      WHERE workspace_id = $1
        AND view_id = $2
        AND revoked_at IS NULL
        AND (expires_at IS NULL OR expires_at > NOW())
      ORDER BY created_at DESC
      "#,
    )
    .bind(&workspace_id)
    .bind(view_id)
    .fetch_all(&state.pg_pool)
    .await
  } else {
    sqlx::query(
      r#"
      SELECT token, workspace_id, view_id, access_level, created_by_uid, created_at
      FROM af_share_link
      WHERE workspace_id = $1
        AND view_id IS NULL
        AND revoked_at IS NULL
        AND (expires_at IS NULL OR expires_at > NOW())
      ORDER BY created_at DESC
      "#,
    )
    .bind(&workspace_id)
    .fetch_all(&state.pg_pool)
    .await
  }
  .map_err(AppError::from)?;

  let links = rows
    .into_iter()
    .map(|row| {
      let view_id: Option<Uuid> = row.get("view_id");
      ShareLink {
        token: row.get("token"),
        workspace_id: row.get("workspace_id"),
        view_id,
        access_level: AFAccessLevel::from(row.get::<i32, _>("access_level"))
          .min(AFAccessLevel::ReadAndWrite),
        created_by_uid: row.get("created_by_uid"),
        created_at: row.get("created_at"),
        link_kind: if view_id.is_some() {
          "page".to_string()
        } else {
          "workspace".to_string()
        },
      }
    })
    .collect();

  Ok(AppResponse::Ok().with_data(links).into())
}

#[derive(Debug, Deserialize)]
pub struct ListShareLinksQuery {
  pub view_id: Option<Uuid>,
}

pub async fn create_share_link_handler(
  user_uuid: UserUuid,
  workspace_id: web::Path<Uuid>,
  payload: Json<CreateShareLinkRequest>,
  state: Data<AppState>,
) -> Result<JsonAppResponse<ShareLink>> {
  let workspace_id = workspace_id.into_inner();
  let uid = state.user_cache.get_user_uid(&user_uuid).await?;
  let req = payload.into_inner();
  let access_level = normalize_access_level(req.access_level);

  if let Some(view_id) = req.view_id {
    crate::biz::collab::collaboration::enforce_view_action(
      &state,
      uid,
      &workspace_id,
      &view_id,
      access_control::act::Action::Write,
    )
    .await?;
  } else {
    state
      .workspace_access_control
      .enforce_role_strong(&uid, &workspace_id, AFRole::Owner)
      .await?;
  }

  let token = generate_share_token();
  let level = access_level as i32;
  sqlx::query(
    r#"
    INSERT INTO af_share_link (token, workspace_id, view_id, access_level, created_by_uid)
    VALUES ($1, $2, $3, $4, $5)
    "#,
  )
  .bind(&token)
  .bind(&workspace_id)
  .bind(req.view_id)
  .bind(level)
  .bind(uid)
  .execute(&state.pg_pool)
  .await
  .map_err(AppError::from)?;

  let created_at: DateTime<Utc> = sqlx::query_scalar(
    r#"
    SELECT created_at FROM af_share_link WHERE token = $1
    "#,
  )
  .bind(&token)
  .fetch_one(&state.pg_pool)
  .await
  .map_err(AppError::from)?;

  let link = ShareLink {
    token,
    workspace_id,
    view_id: req.view_id,
    access_level,
    created_by_uid: uid,
    created_at,
    link_kind: if req.view_id.is_some() {
      "page".to_string()
    } else {
      "workspace".to_string()
    },
  };

  Ok(AppResponse::Ok().with_data(link).into())
}

pub async fn revoke_share_link_handler(
  user_uuid: UserUuid,
  path: web::Path<(Uuid, String)>,
  state: Data<AppState>,
) -> Result<JsonAppResponse<()>> {
  let (workspace_id, token) = path.into_inner();
  let uid = state.user_cache.get_user_uid(&user_uuid).await?;
  let link = match resolve_share_link(&state.pg_pool, &token).await {
    Ok(link) => link,
    Err(_) => {
      // Allow revoking an already-revoked/expired link if the caller owns it.
      let row = sqlx::query(
        r#"
        SELECT token, workspace_id, view_id, access_level, created_by_uid, created_at,
               revoked_at, expires_at, ''::text AS workspace_name, ''::text AS workspace_icon
        FROM af_share_link
        WHERE token = $1 AND workspace_id = $2
        "#,
      )
      .bind(&token)
      .bind(&workspace_id)
      .fetch_optional(&state.pg_pool)
      .await
      .map_err(AppError::from)?;
      match row {
        Some(row) => ShareLinkRow {
          token: row.get("token"),
          workspace_id: row.get("workspace_id"),
          view_id: row.get("view_id"),
          access_level: row.get("access_level"),
          created_by_uid: row.get("created_by_uid"),
          created_at: row.get("created_at"),
          revoked_at: row.get("revoked_at"),
          expires_at: row.get("expires_at"),
          workspace_name: row.get("workspace_name"),
          workspace_icon: row.get("workspace_icon"),
        },
        None => {
          return Err(
            AppError::RecordNotFound("Share link not found".to_string()).into(),
          )
        },
      }
    },
  };

  if link.workspace_id != workspace_id {
    return Err(AppError::RecordNotFound("Share link not found".to_string()).into());
  }
  let is_owner = sqlx::query_scalar::<_, i32>(
    r#"
    SELECT role_id FROM af_workspace_member
    WHERE workspace_id = $1 AND uid = $2
    "#,
  )
  .bind(&workspace_id)
  .bind(uid)
  .fetch_optional(&state.pg_pool)
  .await
  .map_err(AppError::from)?
  == Some(AFRole::Owner as i32);

  if !is_owner && link.created_by_uid != uid {
    return Err(AppError::NotEnoughPermissions.into());
  }

  sqlx::query(
    r#"
    UPDATE af_share_link SET revoked_at = CURRENT_TIMESTAMP
    WHERE token = $1 AND revoked_at IS NULL
    "#,
  )
  .bind(&token)
  .execute(&state.pg_pool)
  .await
  .map_err(AppError::from)?;

  cleanup_after_link_revocation(state.as_ref(), &link).await?;
  Ok(AppResponse::Ok().into())
}

async fn cleanup_after_link_revocation(
  state: &AppState,
  link: &ShareLinkRow,
) -> Result<(), AppError> {
  let accepted_rows = sqlx::query(
    r#"
    SELECT uid FROM af_share_link_acceptance
    WHERE token = $1
    "#,
  )
  .bind(&link.token)
  .fetch_all(&state.pg_pool)
  .await
  .map_err(AppError::from)?;

  let revoke_view_ids = match link.view_id {
    Some(view_id) => collect_view_subtree_ids(state, &link.workspace_id, &view_id)
      .await
      .unwrap_or_else(|_| vec![view_id]),
    None => vec![],
  };

  for row in accepted_rows {
    let uid: i64 = row.get("uid");
    sqlx::query(
      r#"
      DELETE FROM af_share_link_acceptance
      WHERE token = $1 AND uid = $2
      "#,
    )
    .bind(&link.token)
    .bind(uid)
    .execute(&state.pg_pool)
    .await
    .map_err(AppError::from)?;

    if !revoke_view_ids.is_empty() {
      for view_id in &revoke_view_ids {
        sqlx::query(
          r#"
          DELETE FROM af_view_share_grant
          WHERE workspace_id = $1 AND view_id = $2 AND uid = $3
          "#,
        )
        .bind(&link.workspace_id)
        .bind(view_id)
        .bind(uid)
        .execute(&state.pg_pool)
        .await
        .map_err(AppError::from)?;
      }
    } else {
      let remaining_wide: i64 = sqlx::query_scalar(
        r#"
        SELECT COUNT(*)
        FROM af_share_link_acceptance a
        JOIN af_share_link l ON l.token = a.token
        WHERE a.workspace_id = $1
          AND a.uid = $2
          AND l.view_id IS NULL
          AND l.revoked_at IS NULL
          AND (l.expires_at IS NULL OR l.expires_at > NOW())
        "#,
      )
      .bind(&link.workspace_id)
      .bind(uid)
      .fetch_one(&state.pg_pool)
      .await
      .map_err(AppError::from)?;

      if remaining_wide == 0 {
        sqlx::query(
          r#"
          UPDATE af_workspace_guest
          SET workspace_wide = FALSE
          WHERE workspace_id = $1 AND uid = $2
          "#,
        )
        .bind(&link.workspace_id)
        .bind(uid)
        .execute(&state.pg_pool)
        .await
        .map_err(AppError::from)?;
      }
    }

    cleanup_guest_if_unused(state, &link.workspace_id, uid).await?;
    state.ws_server.do_send(RevokeUserAccess {
      workspace_id: link.workspace_id,
      uid,
      object_id: link.view_id.unwrap_or(link.workspace_id),
    });
  }

  Ok(())
}

pub async fn get_view_privacy_handler(
  user_uuid: UserUuid,
  path: web::Path<(Uuid, Uuid)>,
  state: Data<AppState>,
) -> Result<JsonAppResponse<ViewPrivacyInfo>> {
  let (workspace_id, view_id) = path.into_inner();
  let uid = state.user_cache.get_user_uid(&user_uuid).await?;
  crate::biz::collab::collaboration::enforce_view_action(
    &state,
    uid,
    &workspace_id,
    &view_id,
    access_control::act::Action::Read,
  )
  .await?;
  let owner_uid =
    crate::biz::collab::collaboration::view_privacy_owner(&state.pg_pool, &workspace_id, &view_id)
      .await?;
  let member_role = sqlx::query_scalar::<_, i32>(
    r#"
    SELECT role_id FROM af_workspace_member
    WHERE workspace_id = $1 AND uid = $2
    "#,
  )
  .bind(&workspace_id)
  .bind(uid)
  .fetch_optional(&state.pg_pool)
  .await
  .map_err(AppError::from)?;
  let can_manage = owner_uid == Some(uid)
    || (matches!(member_role, Some(role) if role != AFRole::Guest as i32)
      && crate::biz::collab::collaboration::guest_row(&state.pg_pool, &workspace_id, uid)
        .await?
        .is_none());

  Ok(
    AppResponse::Ok()
      .with_data(ViewPrivacyInfo {
        view_id,
        is_private: owner_uid.is_some(),
        owner_uid,
        can_manage,
      })
      .into(),
  )
}

pub async fn collect_view_subtree_ids(
  state: &AppState,
  workspace_id: &Uuid,
  view_id: &Uuid,
) -> Result<Vec<Uuid>, AppError> {
  let folder = state.ws_server.get_folder(*workspace_id).await?;
  let mut ids = Vec::new();
  let mut stack = vec![view_id.to_string()];
  let mut visited = HashSet::new();
  while let Some(current) = stack.pop() {
    if !visited.insert(current.clone()) {
      continue;
    }
    if let Ok(parsed) = Uuid::parse_str(&current) {
      ids.push(parsed);
    }
    if let Some(view) =
      folder.get_view(&current, crate::biz::collab::utils::DUMMY_UID)
    {
      for child in view.children.iter() {
        stack.push(child.id.clone());
      }
    }
  }
  Ok(ids)
}

pub async fn set_view_privacy_handler(
  user_uuid: UserUuid,
  path: web::Path<(Uuid, Uuid)>,
  payload: Json<SetViewPrivacyRequest>,
  state: Data<AppState>,
) -> Result<JsonAppResponse<ViewPrivacyInfo>> {
  let (workspace_id, view_id) = path.into_inner();
  let uid = state.user_cache.get_user_uid(&user_uuid).await?;
  let existing_owner =
    view_privacy_owner(&state.pg_pool, &workspace_id, &view_id).await?;

  let workspace_owner = sqlx::query_scalar::<_, i64>(
    r#"
    SELECT owner_uid FROM af_workspace WHERE workspace_id = $1
    "#,
  )
  .bind(&workspace_id)
  .fetch_optional(&state.pg_pool)
  .await
  .map_err(AppError::from)?;

  let full_member = crate::biz::collab::collaboration::is_full_workspace_member(
    &state.pg_pool,
    &workspace_id,
    uid,
  )
  .await?;
  let can_manage = match existing_owner {
    Some(owner) => owner == uid || workspace_owner == Some(uid),
    None => full_member,
  };
  if !can_manage {
    return Err(AppError::NotEnoughPermissions.into());
  }

  let subtree = collect_view_subtree_ids(state.as_ref(), &workspace_id, &view_id)
    .await
    .unwrap_or_else(|_| vec![view_id]);

  if payload.is_private {
    let owner_uid = existing_owner.unwrap_or(uid);
    for id in &subtree {
      sqlx::query(
        r#"
        INSERT INTO af_view_privacy (workspace_id, view_id, owner_uid)
        VALUES ($1, $2, $3)
        ON CONFLICT (workspace_id, view_id) DO NOTHING
        "#,
      )
      .bind(&workspace_id)
      .bind(id)
      .bind(owner_uid)
      .execute(&state.pg_pool)
      .await
      .map_err(AppError::from)?;
    }
  } else {
    for id in &subtree {
      sqlx::query(
        r#"
        DELETE FROM af_view_privacy
        WHERE workspace_id = $1 AND view_id = $2
        "#,
      )
      .bind(&workspace_id)
      .bind(id)
      .execute(&state.pg_pool)
      .await
      .map_err(AppError::from)?;
      sqlx::query(
        r#"
        DELETE FROM af_view_share_grant
        WHERE workspace_id = $1 AND view_id = $2
        "#,
      )
      .bind(&workspace_id)
      .bind(id)
      .execute(&state.pg_pool)
      .await
      .map_err(AppError::from)?;
    }
  }

  let owner_uid =
    view_privacy_owner(&state.pg_pool, &workspace_id, &view_id).await?;
  Ok(
    AppResponse::Ok()
      .with_data(ViewPrivacyInfo {
        view_id,
        is_private: owner_uid.is_some(),
        owner_uid,
        can_manage: true,
      })
      .into(),
  )
}

pub async fn inherit_parent_privacy_for_new_view(
  state: &AppState,
  workspace_id: &Uuid,
  parent_view_id: &Uuid,
  new_view_id: &Uuid,
) -> Result<(), AppError> {
  if let Some(owner_uid) =
    view_privacy_owner(&state.pg_pool, workspace_id, parent_view_id).await?
  {
    sqlx::query(
      r#"
      INSERT INTO af_view_privacy (workspace_id, view_id, owner_uid)
      VALUES ($1, $2, $3)
      ON CONFLICT (workspace_id, view_id) DO NOTHING
      "#,
    )
    .bind(workspace_id)
    .bind(new_view_id)
    .bind(owner_uid)
    .execute(&state.pg_pool)
    .await
    .map_err(AppError::from)?;
    sqlx::query(
      r#"
      INSERT INTO af_view_share_grant (workspace_id, view_id, uid, access_level)
      SELECT workspace_id, $3, uid, access_level
      FROM af_view_share_grant
      WHERE workspace_id = $1 AND view_id = $2
      ON CONFLICT (workspace_id, view_id, uid)
      DO UPDATE SET access_level = EXCLUDED.access_level
      "#,
    )
    .bind(workspace_id)
    .bind(parent_view_id)
    .bind(new_view_id)
    .execute(&state.pg_pool)
    .await
    .map_err(AppError::from)?;
  }
  Ok(())
}

pub async fn list_pending_invitations_handler(
  user_uuid: UserUuid,
  workspace_id: web::Path<Uuid>,
  state: Data<AppState>,
) -> Result<JsonAppResponse<Vec<PendingInvitation>>> {
  let workspace_id = workspace_id.into_inner();
  let uid = state.user_cache.get_user_uid(&user_uuid).await?;
  state
    .workspace_access_control
    .enforce_role_weak(&uid, &workspace_id, AFRole::Owner)
    .await?;

  let rows = sqlx::query(
    r#"
    SELECT id, invitee_email, role_id, created_at
    FROM af_workspace_invitation
    WHERE workspace_id = $1 AND status = 0
    ORDER BY created_at DESC
    "#,
  )
  .bind(&workspace_id)
  .fetch_all(&state.pg_pool)
  .await
  .map_err(AppError::from)?;

  let invitations = rows
    .into_iter()
    .map(|row| PendingInvitation {
      invite_id: row.get("id"),
      email: row.get("invitee_email"),
      role: AFRole::from(row.get::<i32, _>("role_id")),
      created_at: row.get("created_at"),
    })
    .collect();

  Ok(AppResponse::Ok().with_data(invitations).into())
}

/// Helper used by the workspace invite-by-email flow so UI can show members.
pub async fn workspace_members_with_guests(
  pg_pool: &PgPool,
  workspace_id: &Uuid,
) -> Result<Vec<AFWorkspaceMember>, AppError> {
  let rows = sqlx::query(
    r#"
    SELECT u.name, u.email, u.metadata ->> 'icon_url' AS avatar_url,
           m.role_id, m.created_at
    FROM af_workspace_member m
    JOIN af_user u ON u.uid = m.uid
    WHERE m.workspace_id = $1
    ORDER BY m.created_at ASC
    "#,
  )
  .bind(workspace_id)
  .fetch_all(pg_pool)
  .await
  .map_err(AppError::from)?;

  Ok(
    rows
      .into_iter()
      .map(|row| AFWorkspaceMember {
        name: row.get("name"),
        email: row.get("email"),
        role: AFRole::from(row.get::<i32, _>("role_id")),
        avatar_url: row.get("avatar_url"),
        joined_at: row.get("created_at"),
      })
      .collect(),
  )
}

/// Marks hidden guest links as invalid for a workspace member removed manually.
pub async fn cleanup_guest_data_for_removed_member(
  pg_pool: &PgPool,
  workspace_id: &Uuid,
  email: &str,
) -> Result<(), AppError> {
  let uid = sqlx::query_scalar::<_, i64>(
    r#"
    SELECT uid FROM af_user WHERE LOWER(email) = LOWER($1)
    "#,
  )
  .bind(email)
  .fetch_optional(pg_pool)
  .await
  .map_err(AppError::from)?;
  if let Some(uid) = uid {
    sqlx::query(
      r#"
      DELETE FROM af_workspace_guest WHERE workspace_id = $1 AND uid = $2
      "#,
    )
    .bind(workspace_id)
    .bind(uid)
    .execute(pg_pool)
    .await
    .map_err(AppError::from)?;
    sqlx::query(
      r#"
      DELETE FROM af_view_share_grant WHERE workspace_id = $1 AND uid = $2
      "#,
    )
    .bind(workspace_id)
    .bind(uid)
    .execute(pg_pool)
    .await
    .map_err(AppError::from)?;
    sqlx::query(
      r#"
      DELETE FROM af_share_link_acceptance WHERE workspace_id = $1 AND uid = $2
      "#,
    )
    .bind(workspace_id)
    .bind(uid)
    .execute(pg_pool)
    .await
    .map_err(AppError::from)?;
  }
  Ok(())
}

