use std::collections::HashMap;
use std::sync::{Arc, OnceLock};

use access_control::act::Action;
use access_control::collab::{CollabAccessControl, RealtimeAccessControl};
use access_control::workspace::WorkspaceAccessControl;
use app_error::AppError;
use async_trait::async_trait;
use collab::core::collab::default_client_id;
use collab_database::database::DatabaseBody;
use collab_database::database_trait::NoPersistenceDatabaseCollabService;
use collab_database::workspace_database::WorkspaceDatabase;
use collab_entity::CollabType;
use database::collab::{select_workspace_database_oid, CollabStore, GetCollabOrigin};
use database_entity::dto::{AFAccessLevel, AFRole};
use shared_entity::dto::workspace_dto::FolderView;
use sqlx::{PgPool, Row};
use uuid::Uuid;

use crate::state::AppState;

use super::utils::get_latest_collab;

#[derive(Debug, Clone, Copy)]
pub struct GuestRow {
  pub workspace_wide: bool,
  pub access_level: i32,
}

#[derive(Debug, Clone, Copy)]
pub enum ViewDecision {
  /// No privacy or guest rule applies; fall back to workspace role checks.
  Fallback,
  /// Access is explicitly allowed at the given level.
  Level(AFAccessLevel),
  /// Access is explicitly denied.
  Deny,
}

pub fn level_from_i32(value: i32) -> AFAccessLevel {
  AFAccessLevel::from(value)
}

pub fn level_allows(level: AFAccessLevel, action: &Action) -> bool {
  match action {
    Action::Read => true,
    Action::Write => level.can_write(),
    Action::Delete => level.can_delete(),
  }
}

pub async fn guest_row(
  pg_pool: &PgPool,
  workspace_id: &Uuid,
  uid: i64,
) -> Result<Option<GuestRow>, AppError> {
  let row = sqlx::query(
    r#"
    SELECT workspace_wide, access_level
    FROM af_workspace_guest
    WHERE workspace_id = $1 AND uid = $2
    "#,
  )
  .bind(workspace_id)
  .bind(uid)
  .fetch_optional(pg_pool)
  .await
  .map_err(AppError::from)?;

  Ok(row.map(|row| GuestRow {
    workspace_wide: row.get::<bool, _>("workspace_wide"),
    access_level: row.get::<i32, _>("access_level"),
  }))
}

pub async fn is_restricted_guest(
  pg_pool: &PgPool,
  workspace_id: &Uuid,
  uid: i64,
) -> Result<bool, AppError> {
  Ok(matches!(
    guest_row(pg_pool, workspace_id, uid).await?,
    Some(guest) if !guest.workspace_wide
  ))
}

pub async fn view_privacy_owner(
  pg_pool: &PgPool,
  workspace_id: &Uuid,
  view_id: &Uuid,
) -> Result<Option<i64>, AppError> {
  let row = sqlx::query(
    r#"
    SELECT owner_uid
    FROM af_view_privacy
    WHERE workspace_id = $1 AND view_id = $2
    "#,
  )
  .bind(workspace_id)
  .bind(view_id)
  .fetch_optional(pg_pool)
  .await
  .map_err(AppError::from)?;

  Ok(row.map(|row| row.get::<i64, _>("owner_uid")))
}

pub async fn view_grant_level(
  pg_pool: &PgPool,
  workspace_id: &Uuid,
  view_id: &Uuid,
  uid: i64,
) -> Result<Option<i32>, AppError> {
  let row = sqlx::query(
    r#"
    SELECT access_level
    FROM af_view_share_grant
    WHERE workspace_id = $1 AND view_id = $2 AND uid = $3
    "#,
  )
  .bind(workspace_id)
  .bind(view_id)
  .bind(uid)
  .fetch_optional(pg_pool)
  .await
  .map_err(AppError::from)?;

  Ok(row.map(|row| row.get::<i32, _>("access_level")))
}

/// Resolve access to a view/collab object for a user, taking private views,
/// per-view grants and guest memberships into account.
pub async fn view_decision(
  pg_pool: &PgPool,
  workspace_id: &Uuid,
  uid: i64,
  view_id: &Uuid,
) -> Result<ViewDecision, AppError> {
  let privacy_owner = view_privacy_owner(pg_pool, workspace_id, view_id).await?;
  let grant = view_grant_level(pg_pool, workspace_id, view_id, uid).await?;
  let guest = guest_row(pg_pool, workspace_id, uid).await?;

  if privacy_owner == Some(uid) {
    return Ok(ViewDecision::Level(AFAccessLevel::FullAccess));
  }

  if privacy_owner.is_some() {
    return Ok(match grant {
      Some(level) => ViewDecision::Level(level_from_i32(level)),
      None => ViewDecision::Deny,
    });
  }

  if let Some(grant_level) = grant {
    let level = match guest {
      Some(g) if g.workspace_wide => grant_level.max(g.access_level),
      _ => grant_level,
    };
    return Ok(ViewDecision::Level(level_from_i32(level)));
  }

  if let Some(g) = guest {
    return Ok(if g.workspace_wide {
      ViewDecision::Level(level_from_i32(g.access_level))
    } else {
      ViewDecision::Deny
    });
  }

  Ok(ViewDecision::Fallback)
}

pub async fn enforce_view_action(
  state: &AppState,
  uid: i64,
  workspace_id: &Uuid,
  view_id: &Uuid,
  action: Action,
) -> Result<(), AppError> {
  match view_decision(&state.pg_pool, workspace_id, uid, view_id).await? {
    ViewDecision::Fallback => {
      state
        .workspace_access_control
        .enforce_action(&uid, workspace_id, action)
        .await
    },
    ViewDecision::Level(level) => {
      if level_allows(level, &action) {
        Ok(())
      } else {
        Err(AppError::NotEnoughPermissions)
      }
    },
    ViewDecision::Deny => Err(AppError::NotEnoughPermissions),
  }
}

pub async fn enforce_view_or_workspace_action(
  state: &AppState,
  uid: i64,
  workspace_id: &Uuid,
  view_id: &Uuid,
  action: Action,
) -> Result<(), AppError> {
  if view_id == workspace_id {
    state
      .workspace_access_control
      .enforce_action(&uid, workspace_id, action)
      .await
  } else {
    enforce_view_action(state, uid, workspace_id, view_id, action).await
  }
}

/// Returns (is_private, can_manage) for a view.
pub async fn view_privacy_info(
  state: &AppState,
  uid: i64,
  workspace_id: &Uuid,
  view_id: &Uuid,
) -> Result<(bool, bool), AppError> {
  let owner = view_privacy_owner(&state.pg_pool, workspace_id, view_id).await?;
  let member_role = sqlx::query_scalar::<_, i32>(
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

  let is_full_member = matches!(member_role, Some(role) if role != AFRole::Guest as i32);
  let can_manage = owner == Some(uid) || (is_full_member && guest_row(&state.pg_pool, workspace_id, uid).await?.is_none());

  Ok((owner.is_some(), can_manage))
}

pub async fn is_full_workspace_member(
  pg_pool: &PgPool,
  workspace_id: &Uuid,
  uid: i64,
) -> Result<bool, AppError> {
  let role = sqlx::query_scalar::<_, i32>(
    r#"
    SELECT role_id FROM af_workspace_member
    WHERE workspace_id = $1 AND uid = $2
    "#,
  )
  .bind(workspace_id)
  .bind(uid)
  .fetch_optional(pg_pool)
  .await
  .map_err(AppError::from)?;

  Ok(matches!(role, Some(r) if r != AFRole::Guest as i32))
}

pub async fn filter_folder_view_for_user(
  pg_pool: &PgPool,
  workspace_id: &Uuid,
  uid: i64,
  folder: FolderView,
) -> Result<FolderView, AppError> {
  let privacy_rows = sqlx::query(
    r#"
    SELECT view_id, owner_uid
    FROM af_view_privacy
    WHERE workspace_id = $1
    "#,
  )
  .bind(workspace_id)
  .fetch_all(pg_pool)
  .await
  .map_err(AppError::from)?;

  let mut privacy_owners: HashMap<Uuid, i64> = HashMap::new();
  for row in privacy_rows {
    privacy_owners.insert(row.get::<Uuid, _>("view_id"), row.get::<i64, _>("owner_uid"));
  }

  let grant_rows = sqlx::query(
    r#"
    SELECT view_id, access_level
    FROM af_view_share_grant
    WHERE workspace_id = $1 AND uid = $2
    "#,
  )
  .bind(workspace_id)
  .bind(uid)
  .fetch_all(pg_pool)
  .await
  .map_err(AppError::from)?;

  let mut grants: HashMap<Uuid, AFAccessLevel> = HashMap::new();
  for row in grant_rows {
    grants.insert(
      row.get::<Uuid, _>("view_id"),
      level_from_i32(row.get::<i32, _>("access_level")),
    );
  }

  let restricted_guest = is_restricted_guest(pg_pool, workspace_id, uid).await?;
  let filtered = filter_node(folder, uid, &privacy_owners, &grants, restricted_guest, false)
    .ok_or_else(|| AppError::RecordNotFound("No accessible views found".to_string()))?;

  Ok(filtered)
}

fn filter_node(
  mut node: FolderView,
  uid: i64,
  privacy_owners: &HashMap<Uuid, i64>,
  grants: &HashMap<Uuid, AFAccessLevel>,
  restricted_guest: bool,
  inherited_grant: bool,
) -> Option<FolderView> {
  let node_id = node.view_id;
  let direct_grant = inherited_grant || grants.contains_key(&node_id);
  let privacy_blocked = privacy_owners
    .get(&node_id)
    .map(|owner| *owner != uid)
    .unwrap_or(false)
    && !direct_grant;

  let children: Vec<FolderView> = node
    .children
    .into_iter()
    .filter_map(|child| {
      filter_node(
        child,
        uid,
        privacy_owners,
        grants,
        restricted_guest,
        direct_grant,
      )
    })
    .collect();

  if restricted_guest {
    if direct_grant {
      node.children = children;
      return Some(node);
    }

    if children.is_empty() {
      return None;
    }

    // Ancestor of a granted page: keep it as a navigation path only.
    node.children = children;
    return Some(node);
  }

  if privacy_blocked && children.is_empty() {
    return None;
  }

  node.children = children;
  Some(node)
}

#[derive(Clone)]
pub struct RedFlowyWorkspaceAccessControl {
  inner: std::sync::Arc<dyn WorkspaceAccessControl>,
  pg_pool: PgPool,
}

impl RedFlowyWorkspaceAccessControl {
  pub fn new(inner: std::sync::Arc<dyn WorkspaceAccessControl>, pg_pool: PgPool) -> Self {
    Self { inner, pg_pool }
  }
}

#[async_trait]
impl WorkspaceAccessControl for RedFlowyWorkspaceAccessControl {
  async fn enforce_role_strong(
    &self,
    uid: &i64,
    workspace_id: &Uuid,
    role: AFRole,
  ) -> Result<(), AppError> {
    if guest_row(&self.pg_pool, workspace_id, *uid).await?.is_some() {
      return if role == AFRole::Guest {
        Ok(())
      } else {
        Err(AppError::NotEnoughPermissions)
      };
    }
    self.inner.enforce_role_strong(uid, workspace_id, role).await
  }

  async fn enforce_role_weak(
    &self,
    uid: &i64,
    workspace_id: &Uuid,
    role: AFRole,
  ) -> Result<(), AppError> {
    if guest_row(&self.pg_pool, workspace_id, *uid).await?.is_some() {
      return if role == AFRole::Guest {
        Ok(())
      } else {
        Err(AppError::NotEnoughPermissions)
      };
    }
    self.inner.enforce_role_weak(uid, workspace_id, role).await
  }

  async fn enforce_action(
    &self,
    uid: &i64,
    workspace_id: &Uuid,
    action: Action,
  ) -> Result<(), AppError> {
    if let Some(guest) = guest_row(&self.pg_pool, workspace_id, *uid).await? {
      let allowed = match action {
        Action::Read => true,
        Action::Write => guest.access_level >= AFAccessLevel::ReadAndWrite as i32,
        Action::Delete => false,
      };
      return if allowed {
        Ok(())
      } else {
        Err(AppError::NotEnoughPermissions)
      };
    }
    self.inner.enforce_action(uid, workspace_id, action).await
  }

  async fn insert_role(
    &self,
    uid: &i64,
    workspace_id: &Uuid,
    role: AFRole,
  ) -> Result<(), AppError> {
    self.inner.insert_role(uid, workspace_id, role).await
  }

  async fn remove_user_from_workspace(
    &self,
    uid: &i64,
    workspace_id: &Uuid,
  ) -> Result<(), AppError> {
    self.inner.remove_user_from_workspace(uid, workspace_id).await
  }
}

#[derive(Clone)]
pub struct RedFlowyCollabAccessControl {
  inner: std::sync::Arc<dyn CollabAccessControl>,
  pg_pool: PgPool,
  collab_storage: Arc<OnceLock<Arc<dyn CollabStore>>>,
}

impl RedFlowyCollabAccessControl {
  pub fn new(inner: std::sync::Arc<dyn CollabAccessControl>, pg_pool: PgPool) -> Self {
    Self {
      inner,
      pg_pool,
      collab_storage: Arc::new(OnceLock::new()),
    }
  }

  pub fn set_collab_storage(&self, storage: Arc<dyn CollabStore>) {
    let _ = self.collab_storage.set(storage);
  }

  /// Database pages are stored under their database object id (and row collabs under row ids),
  /// while share grants are keyed by the folder view id. Resolve those related collab objects
  /// for restricted guests so shared database pages work instead of being denied access.
  async fn resolve_restricted_guest_level(
    &self,
    workspace_id: &Uuid,
    uid: i64,
    oid: &Uuid,
  ) -> Result<Option<AFAccessLevel>, AppError> {
    let Some(storage) = self.collab_storage.get() else {
      return Ok(None);
    };
    let Some(guest) = guest_row(&self.pg_pool, workspace_id, uid).await? else {
      return Ok(None);
    };
    if guest.workspace_wide {
      return Ok(None);
    }

    let rows = sqlx::query(
      r#"
      SELECT view_id, access_level
      FROM af_view_share_grant
      WHERE workspace_id = $1 AND uid = $2
      "#,
    )
    .bind(workspace_id)
    .bind(uid)
    .fetch_all(&self.pg_pool)
    .await
    .map_err(AppError::from)?;

    let mut grants: HashMap<Uuid, AFAccessLevel> = HashMap::new();
    for row in rows {
      let view_id: Uuid = row.get("view_id");
      let access_level: i32 = row.get("access_level");

      grants.insert(view_id, level_from_i32(access_level));
    }
    if grants.is_empty() {
      return Ok(None);
    }

    let Ok(ws_db_oid) = select_workspace_database_oid(&self.pg_pool, workspace_id).await else {
      return Ok(None);
    };

    if oid == &ws_db_oid {
      return Ok(grants.values().copied().max());
    }

    let Ok(ws_db_collab) = get_latest_collab(
      storage,
      GetCollabOrigin::Server,
      *workspace_id,
      ws_db_oid,
      CollabType::WorkspaceDatabase,
      default_client_id(),
    )
    .await
    else {
      return Ok(None);
    };
    let Ok(ws_db) = WorkspaceDatabase::open(ws_db_collab) else {
      return Ok(None);
    };

    let mut granted_databases: Vec<(Uuid, AFAccessLevel)> = Vec::new();
    for meta in ws_db.get_all_database_meta() {
      let level = meta
        .linked_views
        .iter()
        .filter_map(|view_id| Uuid::parse_str(view_id).ok())
        .filter_map(|view_id| grants.get(&view_id).copied())
        .max();

      if let (Some(level), Ok(db_oid)) = (level, Uuid::parse_str(&meta.database_id)) {
        if &db_oid == oid {
          return Ok(Some(level));
        }
        granted_databases.push((db_oid, level));
      }
    }

    let target_oid = oid.to_string();
    for (db_oid, level) in granted_databases {
      let Ok(db_collab) = get_latest_collab(
        storage,
        GetCollabOrigin::Server,
        *workspace_id,
        db_oid,
        CollabType::Database,
        default_client_id(),
      )
      .await
      else {
        continue;
      };
      let Some(db_body) = DatabaseBody::from_collab(
        &db_collab,
        Arc::new(NoPersistenceDatabaseCollabService::new(default_client_id())),
        None,
      ) else {
        continue;
      };
      let txn = db_collab.transact();
      for view in db_body.views.get_all_views(&txn) {
        if db_body
          .views
          .get_row_orders(&txn, &view.id)
          .iter()
          .any(|order| order.id.to_string() == target_oid)
        {
          return Ok(Some(level));
        }
      }
    }

    Ok(None)
  }
}

#[async_trait]
impl CollabAccessControl for RedFlowyCollabAccessControl {
  async fn enforce_action(
    &self,
    workspace_id: &Uuid,
    uid: &i64,
    oid: &Uuid,
    action: Action,
  ) -> Result<(), AppError> {
    if oid == workspace_id {
      if let Some(guest) = guest_row(&self.pg_pool, workspace_id, *uid).await? {
        let allowed = match action {
          Action::Read => true,
          Action::Write => guest.access_level >= AFAccessLevel::ReadAndWrite as i32,
          Action::Delete => false,
        };
        return if allowed {
          Ok(())
        } else {
          Err(AppError::NotEnoughPermissions)
        };
      }
      return self.inner.enforce_action(workspace_id, uid, oid, action).await;
    }

    match view_decision(&self.pg_pool, workspace_id, *uid, oid).await? {
      ViewDecision::Fallback => {
        self
          .inner
          .enforce_action(workspace_id, uid, oid, action)
          .await
      },
      ViewDecision::Level(level) => {
        if level_allows(level, &action) {
          Ok(())
        } else {
          Err(AppError::NotEnoughPermissions)
        }
      },
      ViewDecision::Deny => match self
        .resolve_restricted_guest_level(workspace_id, *uid, oid)
        .await?
      {
        Some(level) if level_allows(level, &action) => Ok(()),
        _ => Err(AppError::NotEnoughPermissions),
      },
    }
  }

  async fn enforce_access_level(
    &self,
    workspace_id: &Uuid,
    uid: &i64,
    oid: &Uuid,
    access_level: AFAccessLevel,
  ) -> Result<(), AppError> {
    if oid == workspace_id {
      if let Some(guest) = guest_row(&self.pg_pool, workspace_id, *uid).await? {
        return if level_from_i32(guest.access_level) >= access_level {
          Ok(())
        } else {
          Err(AppError::NotEnoughPermissions)
        };
      }
      return self
        .inner
        .enforce_access_level(workspace_id, uid, oid, access_level)
        .await;
    }

    match view_decision(&self.pg_pool, workspace_id, *uid, oid).await? {
      ViewDecision::Fallback => {
        self
          .inner
          .enforce_access_level(workspace_id, uid, oid, access_level)
          .await
      },
      ViewDecision::Level(level) => {
        if level >= access_level {
          Ok(())
        } else {
          Err(AppError::NotEnoughPermissions)
        }
      },
      ViewDecision::Deny => match self
        .resolve_restricted_guest_level(workspace_id, *uid, oid)
        .await?
      {
        Some(level) if level >= access_level => Ok(()),
        _ => Err(AppError::NotEnoughPermissions),
      },
    }
  }

  async fn update_access_level_policy(
    &self,
    uid: &i64,
    oid: &Uuid,
    level: AFAccessLevel,
  ) -> Result<(), AppError> {
    self
      .inner
      .update_access_level_policy(uid, oid, level)
      .await
  }

  async fn remove_access_level(&self, uid: &i64, oid: &Uuid) -> Result<(), AppError> {
    self.inner.remove_access_level(uid, oid).await
  }
}

#[derive(Clone)]
pub struct RedFlowyRealtimeAccessControl {
  inner: std::sync::Arc<dyn RealtimeAccessControl>,
  pg_pool: PgPool,
}

impl RedFlowyRealtimeAccessControl {
  pub fn new(inner: std::sync::Arc<dyn RealtimeAccessControl>, pg_pool: PgPool) -> Self {
    Self { inner, pg_pool }
  }

  async fn can_access(
    &self,
    workspace_id: &Uuid,
    uid: &i64,
    oid: &Uuid,
    action: Action,
  ) -> Result<bool, AppError> {
    if oid == workspace_id {
      if let Some(guest) = guest_row(&self.pg_pool, workspace_id, *uid).await? {
        return Ok(match action {
          Action::Read => true,
          Action::Write => guest.access_level >= AFAccessLevel::ReadAndWrite as i32,
          Action::Delete => false,
        });
      }
      if matches!(action, Action::Delete) {
        return Ok(false);
      }
      return match action {
        Action::Read => self.inner.can_read_collab(workspace_id, uid, oid).await,
        _ => self.inner.can_write_collab(workspace_id, uid, oid).await,
      };
    }

    match view_decision(&self.pg_pool, workspace_id, *uid, oid).await? {
      ViewDecision::Fallback => match action {
        Action::Read => self.inner.can_read_collab(workspace_id, uid, oid).await,
        _ => self.inner.can_write_collab(workspace_id, uid, oid).await,
      },
      ViewDecision::Level(level) => Ok(level_allows(level, &action)),
      ViewDecision::Deny => Ok(false),
    }
  }
}

#[async_trait]
impl RealtimeAccessControl for RedFlowyRealtimeAccessControl {
  async fn can_write_collab(
    &self,
    workspace_id: &Uuid,
    uid: &i64,
    oid: &Uuid,
  ) -> Result<bool, AppError> {
    self.can_access(workspace_id, uid, oid, Action::Write).await
  }

  async fn can_read_collab(
    &self,
    workspace_id: &Uuid,
    uid: &i64,
    oid: &Uuid,
  ) -> Result<bool, AppError> {
    self.can_access(workspace_id, uid, oid, Action::Read).await
  }
}
