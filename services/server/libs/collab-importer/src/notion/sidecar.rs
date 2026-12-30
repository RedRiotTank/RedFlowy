use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Arc;

pub const NOTION_SIDECAR_FILE: &str = ".redflowy-notion.json";

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct NotionSidecar {
  #[serde(default)]
  pub version: u32,
  /// Notion page/database id (normalized 32 hex chars) -> RedFlowy view id.
  #[serde(default)]
  pub view_ids: HashMap<String, String>,
  /// Notion page id (normalized) -> folder/page metadata.
  #[serde(default)]
  pub pages: HashMap<String, SidecarPage>,
  /// Notion database id (normalized, matching the database CSV page) -> database metadata.
  #[serde(default)]
  pub databases: HashMap<String, SidecarDatabase>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SidecarPage {
  #[serde(default)]
  pub icon: Option<SidecarIcon>,
  #[serde(default)]
  pub cover: Option<SidecarCover>,
  #[serde(default)]
  pub inline_databases: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SidecarIcon {
  /// "emoji" or "url"
  pub kind: String,
  pub value: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SidecarCover {
  /// Cover type understood by the web client, for example "custom".
  #[serde(rename = "type")]
  pub cover_type: String,
  pub value: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SidecarDatabase {
  #[serde(default)]
  pub properties: Vec<SidecarProperty>,
  #[serde(default)]
  pub views: Vec<SidecarView>,
  #[serde(default)]
  pub date_cells: Vec<SidecarDateCell>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SidecarDateCell {
  pub row_index: usize,
  pub field: String,
  pub start: String,
  #[serde(default)]
  pub end: Option<String>,
  #[serde(default)]
  pub include_time: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SidecarProperty {
  pub name: String,
  /// Normalized RedFlowy field kind: rich_text, number, date, select, multi_select,
  /// checkbox, url, relation, created_time, last_edited_time.
  pub kind: String,
  #[serde(default)]
  pub options: Vec<SidecarOption>,
  #[serde(default)]
  pub relation_target: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SidecarOption {
  pub name: String,
  #[serde(default)]
  pub color: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SidecarView {
  /// RedFlowy view id. The first view id is also the database folder view id.
  pub id: String,
  pub name: String,
  /// table, board, calendar, list, gallery, timeline
  pub layout: String,
  #[serde(default)]
  pub filters: Vec<SidecarFilter>,
  #[serde(default)]
  pub sorts: Vec<SidecarSort>,
  #[serde(default)]
  pub group: Option<SidecarGroup>,
  #[serde(default)]
  pub fields: Vec<SidecarViewField>,
  /// Raw layout settings keyed by RedFlowy layout key ("1", "2", "5").
  #[serde(default)]
  pub layout_settings: HashMap<String, serde_json::Value>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SidecarFilter {
  pub field: String,
  pub condition: i64,
  #[serde(default)]
  pub content: String,
  #[serde(default)]
  pub field_type: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SidecarSort {
  pub field: String,
  pub condition: i64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SidecarGroup {
  pub field: String,
  #[serde(default)]
  pub hide_empty: bool,
  #[serde(default)]
  pub columns: Vec<SidecarGroupColumn>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SidecarGroupColumn {
  pub id: String,
  #[serde(default = "default_true")]
  pub visible: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SidecarViewField {
  pub name: String,
  #[serde(default = "default_true")]
  pub visible: bool,
  #[serde(default)]
  pub width: Option<i32>,
}

fn default_true() -> bool {
  true
}

pub fn normalize_notion_id(id: &str) -> String {
  id
    .chars()
    .filter(|c| c.is_ascii_hexdigit())
    .map(|c| c.to_ascii_lowercase())
    .collect()
}

impl NotionSidecar {
  pub fn load_from_dir(dir: &std::path::Path) -> Arc<Self> {
    let path = dir.join(NOTION_SIDECAR_FILE);
    let Ok(content) = std::fs::read_to_string(&path) else {
      return Arc::new(Self::default());
    };
    match serde_json::from_str::<NotionSidecar>(&content) {
      Ok(mut sidecar) => {
        // Normalize keys to 32-char lower-case hex so callers can look up using either form.
        sidecar.view_ids = normalize_map(sidecar.view_ids);
        sidecar.pages = normalize_map(sidecar.pages);
        sidecar.databases = normalize_map(sidecar.databases);
        Arc::new(sidecar)
      },
      Err(err) => {
        tracing::warn!("Failed to parse Notion sidecar metadata: {}", err);
        Arc::new(Self::default())
      },
    }
  }

  pub fn view_id_for(&self, notion_id: Option<&str>) -> Option<&str> {
    let id = notion_id?;
    let key = normalize_notion_id(id);
    self.view_ids.get(&key).map(String::as_str)
  }

  pub fn page_meta_for(&self, notion_id: Option<&str>) -> Option<&SidecarPage> {
    let id = notion_id?;
    self.pages.get(&normalize_notion_id(id))
  }

  pub fn database_for(&self, notion_id: Option<&str>) -> Option<&SidecarDatabase> {
    let id = notion_id?;
    self.databases.get(&normalize_notion_id(id))
  }
}

fn normalize_map<T>(input: HashMap<String, T>) -> HashMap<String, T> {
  input
    .into_iter()
    .map(|(key, value)| (normalize_notion_id(&key), value))
    .collect()
}

pub fn sidecar_layout_code(layout: &str) -> i64 {
  match layout {
    "board" => 1,
    "calendar" => 2,
    "list" => 3,
    "gallery" => 4,
    "timeline" => 5,
    _ => 0,
  }
}

#[cfg(test)]
mod sidecar_tests {
  use super::*;

  #[test]
  fn layout_codes_match_web_layouts() {
    assert_eq!(sidecar_layout_code("table"), 0);
    assert_eq!(sidecar_layout_code("board"), 1);
    assert_eq!(sidecar_layout_code("calendar"), 2);
    assert_eq!(sidecar_layout_code("list"), 3);
    assert_eq!(sidecar_layout_code("gallery"), 4);
    assert_eq!(sidecar_layout_code("timeline"), 5);
  }

  #[test]
  fn normalizes_ids_for_lookup() {
    assert_eq!(
      normalize_notion_id("74e82dc5-a5f5-82df-82fa-8192acda3809"),
      "74e82dc5a5f582df82fa8192acda3809"
    );
  }
}
