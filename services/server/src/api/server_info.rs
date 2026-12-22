use actix_web::web::Data;
use actix_web::{web, Scope};
use serde_json::{json, Value};
use shared_entity::dto::server_info_dto::ServerInfoResponseItem;
use shared_entity::response::{AppResponse, JsonAppResponse};

use crate::state::AppState;

pub fn server_info_scope() -> Scope {
  web::scope("/api/server").service(web::resource("").route(web::get().to(server_info_handler)))
}

/// Compatibility endpoints consumed by current RedFlowy/AppFlowy Web builds.
pub fn web_server_info_scope() -> Scope {
  web::scope("/api/server-info")
    .service(web::resource("").route(web::get().to(web_server_info_handler)))
    .service(
      web::resource("/auth-providers").route(web::get().to(web_auth_providers_handler)),
    )
}

async fn server_info_handler(
  state: Data<AppState>,
) -> actix_web::Result<JsonAppResponse<ServerInfoResponseItem>> {
  Ok(
    AppResponse::Ok()
      .with_data(ServerInfoResponseItem {
        supported_client_features: vec![],
        minimum_supported_client_version: None,
        appflowy_web_url: state.config.appflowy_web_url.clone(),
      })
      .into(),
  )
}

async fn web_server_info_handler(
  state: Data<AppState>,
) -> actix_web::Result<JsonAppResponse<Value>> {
  Ok(
    AppResponse::Ok()
      .with_data(json!({
        "version": env!("CARGO_PKG_VERSION"),
        "enable_page_history": false,
        "enable_object_permission_batch": false,
        "supports_realtime_update_ack": false,
        "enable_atomic_creation": false,
        "enable_atomic_creation_defaults": false,
        "enable_database_history": false,
        "enable_relative_date_comparisons": false,
        "ai_enabled": false,
        "enable_meeting": false,
        "self_hosted": true,
        "appflowy_web_url": state.config.appflowy_web_url.clone(),
        "supported_client_features": [],
      }))
      .into(),
  )
}

async fn web_auth_providers_handler() -> actix_web::Result<JsonAppResponse<Value>> {
  Ok(
    AppResponse::Ok()
      .with_data(json!({
        "count": 1,
        "providers": ["password"],
        "signup_disabled": false,
        "mailer_autoconfirm": true,
      }))
      .into(),
  )
}
