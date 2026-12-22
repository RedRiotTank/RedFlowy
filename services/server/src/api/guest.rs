use actix_web::{
  web::{self, Data, Json},
  Result, Scope,
};
use app_error::AppError;
use database_entity::dto::{AFAccessLevel, AFRole};
use shared_entity::{
  dto::guest_dto::{
    RevokeSharedViewAccessRequest, ShareViewWithGuestRequest, SharedUser, SharedView,
    SharedViewDetails, SharedViewDetailsRequest, SharedViews,
  },
  response::{AppResponse, JsonAppResponse},
};
use sqlx::Row;
use uuid::Uuid;

use crate::api::share::{cleanup_guest_if_unused, normalize_access_level};
use crate::biz::authentication::jwt::UserUuid;
use crate::biz::collab::collaboration::{
  enforce_view_action, is_full_workspace_member, view_privacy_owner,
};
use appflowy_collaborate::ws2::RevokeUserAccess;

use crate::state::AppState;

pub fn sharing_scope() -> Scope {
  web::scope("/api/sharing/workspace")
    .service(
      web::resource("/{workspace_id}/view")
        .route(web::get().to(list_shared_views_handler))
        .route(web::put().to(put_shared_view_handler)),
    )
    .service(
      web::resource("/{workspace_id}/view/{view_id}/access-details")
        .route(web::post().to(shared_view_access_details_handler)),
    )
    .service(
      web::resource("/{workspace_id}/view/{view_id}/revoke-access")
        .route(web::post().to(revoke_shared_view_access_handler)),
    )
}

async fn ensure_can_manage_view(
  state: &AppState,
  uid: i64,
  workspace_id: &Uuid,
  view_id: &Uuid,
) -> Result<(), AppError> {
  let owner = view_privacy_owner(&state.pg_pool, workspace_id, view_id).await?;
  let full_member =
    is_full_workspace_member(&state.pg_pool, workspace_id, uid).await?;
  if owner == Some(uid) || full_member {
    Ok(())
  } else {
    Err(AppError::NotEnoughPermissions)
  }
}

async fn list_shared_views_handler(
  user_uuid: UserUuid,
  state: Data<AppState>,
  path: web::Path<Uuid>,
) -> Result<JsonAppResponse<SharedViews>> {
  let workspace_id = path.into_inner();
  let uid = state.user_cache.get_user_uid(&user_uuid).await?;
  state
    .workspace_access_control
    .enforce_action(&uid, &workspace_id, access_control::act::Action::Read)
    .await?;

  let rows = sqlx::query(
    r#"
    SELECT view_id, access_level
    FROM af_view_share_grant
    WHERE workspace_id = $1 AND uid = $2
    UNION
    SELECT view_id, 50 AS access_level
    FROM af_view_privacy
    WHERE workspace_id = $1 AND owner_uid = $2
    "#,
  )
  .bind(&workspace_id)
  .bind(uid)
  .fetch_all(&state.pg_pool)
  .await
  .map_err(AppError::from)?;

  let shared_views = rows
    .into_iter()
    .map(|row| SharedView {
      view_id: row.get("view_id"),
      access_level: AFAccessLevel::from(row.get::<i32, _>("access_level")),
    })
    .collect();

  Ok(
    AppResponse::Ok()
      .with_data(SharedViews {
        shared_views,
        view_id_with_no_access: vec![],
      })
      .into(),
  )
}

async fn put_shared_view_handler(
  user_uuid: UserUuid,
  state: Data<AppState>,
  payload: Json<ShareViewWithGuestRequest>,
  path: web::Path<Uuid>,
) -> Result<JsonAppResponse<()>> {
  let workspace_id = path.into_inner();
  let uid = state.user_cache.get_user_uid(&user_uuid).await?;
  let payload = payload.into_inner();
  ensure_can_manage_view(&state, uid, &workspace_id, &payload.view_id).await?;
  let access_level = normalize_access_level(Some(payload.access_level));
  let level = access_level as i32;
  let view_ids = crate::api::share::collect_view_subtree_ids(
    state.as_ref(),
    &workspace_id,
    &payload.view_id,
  )
  .await
  .unwrap_or_else(|_| vec![payload.view_id]);

  for email in payload.emails {
    let email = email.trim();
    if email.is_empty() {
      continue;
    }
    let target = sqlx::query(
      r#"
      SELECT uid, email FROM af_user
      WHERE LOWER(email) = LOWER($1)
      "#,
    )
    .bind(email)
    .fetch_optional(&state.pg_pool)
    .await
    .map_err(AppError::from)?;

    let Some(target) = target else {
      return Err(
        AppError::InvalidRequest(format!(
          "No RedFlowy account found for {}. Ask them to sign up first, or share an invite link.",
          email
        ))
        .into(),
      );
    };
    let target_uid: i64 = target.get("uid");
    if target_uid == uid {
      continue;
    }

    let target_role = sqlx::query_scalar::<_, i32>(
      r#"
      SELECT role_id FROM af_workspace_member
      WHERE workspace_id = $1 AND uid = $2
      "#,
    )
    .bind(&workspace_id)
    .bind(target_uid)
    .fetch_optional(&state.pg_pool)
    .await
    .map_err(AppError::from)?;
    let target_is_full_member = matches!(target_role, Some(r) if r != AFRole::Guest as i32);

    for view_id in &view_ids {
      sqlx::query(
        r#"
        INSERT INTO af_view_share_grant (workspace_id, view_id, uid, access_level)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (workspace_id, view_id, uid)
        DO UPDATE SET access_level = EXCLUDED.access_level
        "#,
      )
      .bind(&workspace_id)
      .bind(view_id)
      .bind(target_uid)
      .bind(level)
      .execute(&state.pg_pool)
      .await
      .map_err(AppError::from)?;
    }

    if !target_is_full_member {
      sqlx::query(
        r#"
        INSERT INTO af_workspace_member (uid, workspace_id, role_id)
        VALUES ($1, $2, $3)
        ON CONFLICT (uid, workspace_id)
        DO UPDATE SET role_id = EXCLUDED.role_id
        WHERE af_workspace_member.role_id = $3
        "#,
      )
      .bind(target_uid)
      .bind(&workspace_id)
      .bind(AFRole::Guest as i32)
      .execute(&state.pg_pool)
      .await
      .map_err(AppError::from)?;
      sqlx::query(
        r#"
        INSERT INTO af_workspace_guest (workspace_id, uid, workspace_wide, access_level)
        VALUES ($1, $2, FALSE, $3)
        ON CONFLICT (workspace_id, uid)
        DO UPDATE SET access_level = GREATEST(af_workspace_guest.access_level, EXCLUDED.access_level)
        "#,
      )
      .bind(&workspace_id)
      .bind(target_uid)
      .bind(level)
      .execute(&state.pg_pool)
      .await
      .map_err(AppError::from)?;
    }
  }

  Ok(AppResponse::Ok().into())
}

async fn shared_view_access_details_handler(
  user_uuid: UserUuid,
  state: Data<AppState>,
  _json: Json<SharedViewDetailsRequest>,
  path: web::Path<(Uuid, Uuid)>,
) -> Result<JsonAppResponse<SharedViewDetails>> {
  let (workspace_id, view_id) = path.into_inner();
  let uid = state.user_cache.get_user_uid(&user_uuid).await?;
  enforce_view_action(
    &state,
    uid,
    &workspace_id,
    &view_id,
    access_control::act::Action::Read,
  )
  .await?;

  let mut shared_with: Vec<SharedUser> = Vec::new();

  if let Some(owner_uid) = view_privacy_owner(&state.pg_pool, &workspace_id, &view_id).await? {
    if let Some(row) = sqlx::query(
      r#"
      SELECT u.email, COALESCE(NULLIF(u.name, ''), u.email) AS name,
             u.metadata ->> 'icon_url' AS avatar_url,
             COALESCE(m.role_id, 1) AS role_id
      FROM af_user u
      LEFT JOIN af_workspace_member m
        ON m.uid = u.uid AND m.workspace_id = $2
      WHERE u.uid = $1
      "#,
    )
    .bind(owner_uid)
    .bind(&workspace_id)
    .fetch_optional(&state.pg_pool)
    .await
    .map_err(AppError::from)?
    {
      shared_with.push(SharedUser {
        view_id,
        email: row.get("email"),
        name: row.get("name"),
        access_level: AFAccessLevel::FullAccess,
        role: AFRole::from(row.get::<i32, _>("role_id")),
        avatar_url: row.get("avatar_url"),
        pending_invitation: false,
      });
    }
  }

  let rows = sqlx::query(
    r#"
    SELECT u.email, COALESCE(NULLIF(u.name, ''), u.email) AS name,
           u.metadata ->> 'icon_url' AS avatar_url,
           g.access_level,
           COALESCE(m.role_id, 3) AS role_id
    FROM af_view_share_grant g
    JOIN af_user u ON u.uid = g.uid
    LEFT JOIN af_workspace_member m
      ON m.workspace_id = g.workspace_id AND m.uid = g.uid
    WHERE g.workspace_id = $1 AND g.view_id = $2
    ORDER BY g.created_at ASC
    "#,
  )
  .bind(&workspace_id)
  .bind(&view_id)
  .fetch_all(&state.pg_pool)
  .await
  .map_err(AppError::from)?;

  for row in rows {
    shared_with.push(SharedUser {
      view_id,
      email: row.get("email"),
      name: row.get("name"),
      access_level: AFAccessLevel::from(row.get::<i32, _>("access_level")),
      role: AFRole::from(row.get::<i32, _>("role_id")),
      avatar_url: row.get("avatar_url"),
      pending_invitation: false,
    });
  }

  Ok(
    AppResponse::Ok()
      .with_data(SharedViewDetails {
        view_id,
        shared_with,
      })
      .into(),
  )
}

async fn revoke_shared_view_access_handler(
  user_uuid: UserUuid,
  state: Data<AppState>,
  payload: Json<RevokeSharedViewAccessRequest>,
  path: web::Path<(Uuid, Uuid)>,
) -> Result<JsonAppResponse<()>> {
  let (workspace_id, view_id) = path.into_inner();
  let uid = state.user_cache.get_user_uid(&user_uuid).await?;
  ensure_can_manage_view(&state, uid, &workspace_id, &view_id).await?;
  let owner = view_privacy_owner(&state.pg_pool, &workspace_id, &view_id).await?;
  let view_ids = crate::api::share::collect_view_subtree_ids(state.as_ref(), &workspace_id, &view_id)
    .await
    .unwrap_or_else(|_| vec![view_id]);

  for email in payload.into_inner().emails {
    let target_uid = sqlx::query_scalar::<_, i64>(
      r#"
      SELECT uid FROM af_user WHERE LOWER(email) = LOWER($1)
      "#,
    )
    .bind(email.trim())
    .fetch_optional(&state.pg_pool)
    .await
    .map_err(AppError::from)?;

    let Some(target_uid) = target_uid else {
      continue;
    };
    if owner == Some(target_uid) {
      continue;
    }

    for target_view_id in &view_ids {
      sqlx::query(
        r#"
        DELETE FROM af_view_share_grant
        WHERE workspace_id = $1 AND view_id = $2 AND uid = $3
        "#,
      )
      .bind(&workspace_id)
      .bind(target_view_id)
      .bind(target_uid)
      .execute(&state.pg_pool)
      .await
      .map_err(AppError::from)?;
    }

    cleanup_guest_if_unused(state.as_ref(), &workspace_id, target_uid).await?;
    state.ws_server.do_send(RevokeUserAccess {
      workspace_id,
      uid: target_uid,
      object_id: view_id,
    });
  }

  Ok(AppResponse::Ok().into())
}
