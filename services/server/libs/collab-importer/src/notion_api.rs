use crate::error::ImporterError;
use crate::notion::sidecar::{
  NotionSidecar, SidecarCover, SidecarDatabase, SidecarDateCell, SidecarFilter, SidecarGroup, SidecarGroupColumn,
  SidecarIcon, SidecarOption, SidecarPage, SidecarProperty, SidecarSort, SidecarView,
  SidecarViewField,
};
use chrono::{DateTime, NaiveDate, Utc};
use percent_encoding::{NON_ALPHANUMERIC, percent_decode_str, utf8_percent_encode};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::io::Write;
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::Mutex;
use tracing::{info, warn};

const NOTION_VERSION: &str = "2026-12-01";
const NOTION_API_BASE: &str = "https://api.notion.com/v1";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NotionApiBuildSummary {
  pub root_title: String,
  pub pages: usize,
  pub databases: usize,
  pub views: usize,
  pub view_types: HashMap<String, usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NotionApiPreview {
  pub root_title: String,
  pub pages: usize,
  pub databases: usize,
  pub views: usize,
  pub view_types: HashMap<String, usize>,
}

struct NotionClient {
  http: reqwest::Client,
  token: String,
  last_request: Mutex<Instant>,
}

impl NotionClient {
  fn new(token: String) -> Self {
    Self {
      http: reqwest::Client::builder()
        .timeout(Duration::from_secs(30))
        .build()
        .unwrap_or_else(|_| reqwest::Client::new()),
      token,
      last_request: Mutex::new(Instant::now() - Duration::from_secs(1)),
    }
  }

  async fn throttle(&self) {
    let wait = {
      let last = self.last_request.lock().await;
      let elapsed = last.elapsed();
      if elapsed < Duration::from_millis(340) {
        Some(Duration::from_millis(340) - elapsed)
      } else {
        None
      }
    };
    if let Some(wait) = wait {
      tokio::time::sleep(wait).await;
    }
    let mut last = self.last_request.lock().await;
    *last = Instant::now();
  }

  async fn request_json(&self, method: reqwest::Method, url: String, body: Option<Value>) -> Result<Value, ImporterError> {
    let mut last_error = None;
    for attempt in 0..4 {
      self.throttle().await;
      let mut req = self
        .http
        .request(method.clone(), &url)
        .header("Authorization", format!("Bearer {}", self.token))
        .header("Notion-Version", NOTION_VERSION);
      if let Some(body) = &body {
        req = req.header("Content-Type", "application/json").json(body);
      }
      match req.send().await {
        Ok(resp) => {
          let status = resp.status();
          let text = resp.text().await.unwrap_or_default();
          if status.is_success() {
            return serde_json::from_str(&text).map_err(|err| {
              ImporterError::Internal(anyhow::anyhow!("Invalid Notion API response: {}", err))
            });
          }
          if status.as_u16() == 429 || status.is_server_error() {
            let retry_after = serde_json::from_str::<Value>(&text)
              .ok()
              .and_then(|value| {
                value
                  .get("additional_data")
                  .and_then(|d| d.get("retry_after"))
                  .and_then(|v| v.as_f64())
              })
              .unwrap_or(1.0)
              .max(0.5);
            last_error = Some(format!("Notion API {}: {}", status.as_u16(), text.chars().take(180).collect::<String>()));
            tokio::time::sleep(Duration::from_secs_f64(retry_after.min(10.0))).await;
            continue;
          }
          let message = serde_json::from_str::<Value>(&text)
            .ok()
            .and_then(|value| value.get("message").and_then(|m| m.as_str()).map(str::to_string))
            .unwrap_or_else(|| text.chars().take(240).collect());
          return Err(ImporterError::Internal(anyhow::anyhow!(
            "Notion API request failed ({}): {}",
            status.as_u16(),
            message
          )));
        },
        Err(err) => {
          last_error = Some(err.to_string());
          if attempt < 3 {
            tokio::time::sleep(Duration::from_millis(500 * (attempt as u64 + 1))).await;
            continue;
          }
        },
      }
    }
    Err(ImporterError::Internal(anyhow::anyhow!(
      "Notion API request failed: {}",
      last_error.unwrap_or_else(|| "unknown error".to_string())
    )))
  }

  async fn get(&self, path: &str) -> Result<Value, ImporterError> {
    self
      .request_json(reqwest::Method::GET, format!("{}{}", NOTION_API_BASE, path), None)
      .await
  }

  async fn post(&self, path: &str, body: Value) -> Result<Value, ImporterError> {
    self
      .request_json(reqwest::Method::POST, format!("{}{}", NOTION_API_BASE, path), Some(body))
      .await
  }

  async fn get_all_children(&self, block_id: &str) -> Result<Vec<Value>, ImporterError> {
    let mut results = vec![];
    let mut cursor: Option<String> = None;
    loop {
      let mut path = format!("/blocks/{}/children?page_size=100", block_id);
      if let Some(cursor) = &cursor {
        path.push_str(&format!("&start_cursor={}", cursor));
      }
      let value = self.get(&path).await?;
      if let Some(items) = value.get("results").and_then(Value::as_array) {
        results.extend(items.iter().cloned());
      }
      if value.get("has_more").and_then(Value::as_bool) == Some(true) {
        cursor = value
          .get("next_cursor")
          .and_then(Value::as_str)
          .map(str::to_string);
      } else {
        break;
      }
    }
    Ok(results)
  }

  async fn query_data_source(
    &self,
    data_source_id: &str,
    filter_properties: &[String],
  ) -> Result<Vec<Value>, ImporterError> {
    let mut results = vec![];
    let mut cursor: Option<String> = None;
    let mut query_path = format!("/data_sources/{}/query", data_source_id);
    for (index, property) in filter_properties.iter().enumerate() {
      query_path.push_str(if index == 0 { "?filter_properties=" } else { "&filter_properties=" });
      query_path.push_str(&utf8_percent_encode(property, NON_ALPHANUMERIC).to_string());
    }
    loop {
      let mut body = json!({ "page_size": 100 });
      if let Some(cursor) = &cursor {
        body["start_cursor"] = json!(cursor);
      }
      let value = self.post(&query_path, body).await?;
      if let Some(items) = value.get("results").and_then(Value::as_array) {
        results.extend(items.iter().cloned());
      }
      if value.get("has_more").and_then(Value::as_bool) == Some(true) {
        cursor = value
          .get("next_cursor")
          .and_then(Value::as_str)
          .map(str::to_string);
      } else {
        break;
      }
    }
    Ok(results)
  }

  async fn download_file(&self, url: &str) -> Result<(Vec<u8>, Option<String>), ImporterError> {
    let response = self
      .http
      .get(url)
      .timeout(Duration::from_secs(45))
      .send()
      .await
      .map_err(|err| ImporterError::Internal(anyhow::anyhow!("Failed to download Notion file: {}", err)))?;
    if !response.status().is_success() {
      return Err(ImporterError::Internal(anyhow::anyhow!(
        "Failed to download Notion file: {}",
        response.status()
      )));
    }
    let content_type = response
      .headers()
      .get(reqwest::header::CONTENT_TYPE)
      .and_then(|v| v.to_str().ok())
      .map(str::to_string);
    let bytes = response
      .bytes()
      .await
      .map_err(|err| ImporterError::Internal(anyhow::anyhow!("Failed to read Notion file: {}", err)))?;
    Ok((bytes.to_vec(), content_type))
  }
}

fn normalize_id(input: &str) -> Option<String> {
  let mut current = String::new();
  let mut best: Option<String> = None;
  for ch in input.chars() {
    if ch.is_ascii_hexdigit() || ch == '-' {
      if ch != '-' {
        current.push(ch.to_ascii_lowercase());
      }
    } else {
      if current.len() >= 32 {
        best = Some(current[current.len() - 32..].to_string());
      }
      current.clear();
    }
  }
  if current.len() >= 32 {
    best = Some(current[current.len() - 32..].to_string());
  }
  best
}

fn dashed_id(id32: &str) -> String {
  if id32.len() == 32 {
    format!(
      "{}-{}-{}-{}-{}",
      &id32[0..8],
      &id32[8..12],
      &id32[12..16],
      &id32[16..20],
      &id32[20..32]
    )
  } else {
    id32.to_string()
  }
}

fn plain_text(value: Option<&Value>) -> String {
  let Some(value) = value else {
    return String::new();
  };
  if let Some(arr) = value.as_array() {
    return arr
      .iter()
      .filter_map(|item| item.get("plain_text").and_then(Value::as_str))
      .collect::<Vec<_>>()
      .join("");
  }
  String::new()
}

fn title_from_rich(value: Option<&Value>) -> String {
  let text = plain_text(value);
  if text.trim().is_empty() {
    "Untitled".to_string()
  } else {
    text
  }
}

fn sanitize_file_name(name: &str, fallback: &str) -> String {
  let sanitized = sanitize_filename::sanitize(name.trim());
  let trimmed = sanitized.trim_matches('.').trim();
  if trimmed.is_empty() {
    fallback.to_string()
  } else {
    trimmed.chars().take(120).collect()
  }
}

fn notion_icon_to_sidecar(icon: Option<&Value>) -> Option<SidecarIcon> {
  let icon = icon?;
  match icon.get("type").and_then(Value::as_str) {
    Some("emoji") => icon
      .get("emoji")
      .and_then(Value::as_str)
      .filter(|s| !s.is_empty())
      .map(|value| SidecarIcon {
        kind: "emoji".to_string(),
        value: value.to_string(),
      }),
    Some("external") | Some("file") => icon
      .get(icon.get("type").and_then(Value::as_str).unwrap_or(""))
      .and_then(|v| v.get("url"))
      .and_then(Value::as_str)
      .map(|value| SidecarIcon {
        kind: "url".to_string(),
        value: value.to_string(),
      }),
    Some("custom") | Some("icon") => {
      let name = icon
        .get("icon")
        .and_then(|v| v.get("name"))
        .and_then(Value::as_str)
        .unwrap_or("");
      let emoji = match name {
        "checkmark" => "✅",
        "calendar" => "📅",
        "folder" => "📁",
        "layers" => "🗂️",
        "tag" => "🏷️",
        "bookmark" => "🔖",
        "target" => "🎯",
        "chart" => "📊",
        "book-closed" => "📘",
        "link" => "🔗",
        "clipping" => "📋",
        "lightbulb" => "💡",
        "star" => "⭐",
        "heart" => "❤️",
        "rocket" => "🚀",
        "leaf" => "🍃",
        "home" => "🏠",
        "briefcase" => "💼",
        "graduation-cap" => "🎓",
        "flag" => "🚩",
        "bolt" => "⚡",
        _ => "",
      };
      if emoji.is_empty() {
        None
      } else {
        Some(SidecarIcon {
          kind: "emoji".to_string(),
          value: emoji.to_string(),
        })
      }
    },
    _ => None,
  }
}

fn notion_cover_to_sidecar(cover: Option<&Value>) -> Option<SidecarCover> {
  let cover = cover?;
  let cover_type = cover.get("type").and_then(Value::as_str)?;
  let url = cover
    .get(cover_type)
    .and_then(|v| v.get("url"))
    .and_then(Value::as_str)?;
  Some(SidecarCover {
    cover_type: "custom".to_string(),
    value: url.to_string(),
  })
}

fn rich_text_markdown(rich_text: Option<&Value>) -> String {
  let Some(items) = rich_text.and_then(Value::as_array) else {
    return String::new();
  };
  let mut out = String::new();
  for item in items {
    let text = item
      .get("plain_text")
      .and_then(Value::as_str)
      .or_else(|| item.get("text").and_then(|t| t.get("content")).and_then(Value::as_str))
      .unwrap_or("");
    let mut piece = text.to_string();
    let annotations = item.get("annotations");
    let is_code = annotations
      .and_then(|a| a.get("code"))
      .and_then(Value::as_bool)
      .unwrap_or(false);
    let is_bold = annotations
      .and_then(|a| a.get("bold"))
      .and_then(Value::as_bool)
      .unwrap_or(false);
    let is_italic = annotations
      .and_then(|a| a.get("italic"))
      .and_then(Value::as_bool)
      .unwrap_or(false);
    let is_strike = annotations
      .and_then(|a| a.get("strikethrough"))
      .and_then(Value::as_bool)
      .unwrap_or(false);
    if is_code {
      piece = format!("`{}`", piece);
    }
    if is_bold {
      piece = format!("**{}**", piece);
    }
    if is_italic {
      piece = format!("*{}*", piece);
    }
    if is_strike {
      piece = format!("~~{}~~", piece);
    }
    if let Some(href) = item.get("href").and_then(Value::as_str) {
      if !href.is_empty() {
        piece = format!("[{}]({})", piece.replace('[', "\\[").replace(']', "\\]"), href);
      }
    }
    out.push_str(&piece);
  }
  out
}

fn page_title_from_page(page: &Value) -> String {
  let Some(properties) = page.get("properties").and_then(Value::as_object) else {
    return "Untitled".to_string();
  };
  for (_, property) in properties {
    if property.get("type").and_then(Value::as_str) == Some("title") {
      let title = plain_text(property.get("title"));
      if !title.trim().is_empty() {
        return title;
      }
    }
  }
  "Untitled".to_string()
}

fn date_string_to_timestamp(input: &str) -> Option<i64> {
  let trimmed = input.trim();
  if trimmed.is_empty() {
    return None;
  }
  if trimmed.eq_ignore_ascii_case("today") {
    return Some(Utc::now().date_naive().and_hms_opt(0, 0, 0)?.and_utc().timestamp());
  }
  if let Ok(dt) = DateTime::parse_from_rfc3339(trimmed) {
    return Some(dt.timestamp());
  }
  if let Ok(date) = NaiveDate::parse_from_str(trimmed, "%Y-%m-%d") {
    return Some(date.and_hms_opt(0, 0, 0)?.and_utc().timestamp());
  }
  if let Ok(num) = trimmed.parse::<i64>() {
    return Some(num);
  }
  None
}

fn property_text_value(property: &Value) -> String {
  let property_type = property.get("type").and_then(Value::as_str).unwrap_or("");
  match property_type {
    "title" => plain_text(property.get("title")),
    "rich_text" => plain_text(property.get("rich_text")),
    "number" => property
      .get("number")
      .and_then(Value::as_f64)
      .map(|n| {
        if (n.fract()).abs() < f64::EPSILON {
          format!("{}", n as i64)
        } else {
          format!("{}", n)
        }
      })
      .unwrap_or_default(),
    "select" | "status" => property
      .get(property_type)
      .and_then(|v| v.get("name"))
      .and_then(Value::as_str)
      .unwrap_or("")
      .to_string(),
    "multi_select" => property
      .get("multi_select")
      .and_then(Value::as_array)
      .map(|items| {
        items
          .iter()
          .filter_map(|item| item.get("name").and_then(Value::as_str))
          .collect::<Vec<_>>()
          .join(", ")
      })
      .unwrap_or_default(),
    "date" => property
      .get("date")
      .and_then(|d| d.get("start"))
      .and_then(Value::as_str)
      .and_then(date_string_to_timestamp)
      .map(|ts| ts.to_string())
      .unwrap_or_default(),
    "checkbox" => {
      if property.get("checkbox").and_then(Value::as_bool).unwrap_or(false) {
        "Yes".to_string()
      } else {
        "No".to_string()
      }
    },
    "url" => property.get("url").and_then(Value::as_str).unwrap_or("").to_string(),
    "email" => property.get("email").and_then(Value::as_str).unwrap_or("").to_string(),
    "phone_number" => property
      .get("phone_number")
      .and_then(Value::as_str)
      .unwrap_or("")
      .to_string(),
    "created_time" | "last_edited_time" => property
      .get(property_type)
      .and_then(Value::as_str)
      .and_then(date_string_to_timestamp)
      .map(|ts| ts.to_string())
      .unwrap_or_default(),
    "formula" => property
      .get("formula")
      .map(formula_value_to_text)
      .unwrap_or_default(),
    "rollup" => property
      .get("rollup")
      .and_then(|r| r.get("array"))
      .and_then(Value::as_array)
      .map(|items| {
        items
          .iter()
          .map(formula_value_to_text)
          .filter(|s| !s.is_empty())
          .collect::<Vec<_>>()
          .join(", ")
      })
      .unwrap_or_default(),
    "unique_id" => property
      .get("unique_id")
      .and_then(|u| {
        let prefix = u.get("prefix").and_then(Value::as_str).unwrap_or("");
        let number = u.get("number").and_then(Value::as_i64).unwrap_or(0);
        if prefix.is_empty() {
          Some(number.to_string())
        } else {
          Some(format!("{}-{}", prefix, number))
        }
      })
      .unwrap_or_default(),
    "files" => property
      .get("files")
      .and_then(Value::as_array)
      .map(|items| {
        items
          .iter()
          .filter_map(|item| item.get("name").and_then(Value::as_str))
          .collect::<Vec<_>>()
          .join(", ")
      })
      .unwrap_or_default(),
    "relation" => property
      .get("relation")
      .and_then(Value::as_array)
      .map(|items| {
        items
          .iter()
          .filter_map(|item| item.get("id").and_then(Value::as_str))
          .map(str::to_string)
          .collect::<Vec<_>>()
          .join(", ")
      })
      .unwrap_or_default(),
    "people" => property
      .get("people")
      .and_then(Value::as_array)
      .map(|items| {
        items
          .iter()
          .filter_map(|item| item.get("name").and_then(Value::as_str))
          .collect::<Vec<_>>()
          .join(", ")
      })
      .unwrap_or_default(),
    _ => String::new(),
  }
}

fn formula_value_to_text(value: &Value) -> String {
  if let Some(s) = value.as_str() {
    return s.to_string();
  }
  if let Some(n) = value.as_f64() {
    return if (n.fract()).abs() < f64::EPSILON {
      format!("{}", n as i64)
    } else {
      format!("{}", n)
    };
  }
  if let Some(b) = value.as_bool() {
    return if b { "Yes".to_string() } else { "No".to_string() };
  }
  if let Some(obj) = value.as_object() {
    if let Some(inner) = obj.get("type").and_then(Value::as_str) {
      if let Some(v) = obj.get(inner) {
        return formula_value_to_text(v);
      }
    }
    if let Some(inner) = obj.get("start") {
      return formula_value_to_text(inner);
    }
  }
  String::new()
}

#[derive(Debug, Clone)]
struct DbBlockRef {
  block_id: String,
  title: String,
  parent_page_id: String,
  parent_page_title: String,
}

#[derive(Debug, Clone)]
struct PageNode {
  id: String,
  title: String,
  icon: Option<SidecarIcon>,
  cover: Option<SidecarCover>,
  blocks: Vec<Value>,
  children: Vec<PageNode>,
  inline_db_blocks: Vec<DbBlockRef>,
  is_root: bool,
}

#[derive(Debug, Clone)]
struct DbContainer {
  block_id: String,
  database_title: String,
  data_source_id: Option<String>,
  data_source_title: String,
  parent_page_id: String,
  parent_page_title: String,
  views: Vec<Value>,
}

struct Discovery {
  root: PageNode,
  containers: Vec<DbContainer>,
}

fn extract_block_children_pages(
  client: Arc<NotionClient>,
  blocks: &[Value],
  page_id: &str,
  page_title: &str,
  depth: usize,
) -> Result<(Vec<PageNode>, Vec<DbBlockRef>), ImporterError> {
  // This function cannot be async recursive without boxing; the real traversal is implemented
  // in NotionDiscovery below. Kept unused to satisfy older call sites if any.
  let _ = (client, blocks, page_id, page_title, depth);
  Ok((vec![], vec![]))
}

struct NotionDiscovery {
  client: Arc<NotionClient>,
  containers: Vec<DbContainer>,
  fetch_page_details: bool,
}

impl NotionDiscovery {
  async fn fetch_page(&self, page_id: &str) -> Result<Value, ImporterError> {
    self.client.get(&format!("/pages/{}", dashed_id(page_id))).await
  }

  async fn collect_tree_blocks(&self, block_id: &str, depth: usize) -> Result<Vec<Value>, ImporterError> {
    if depth > 6 {
      return Ok(vec![]);
    }
    let children = self.client.get_all_children(&dashed_id(block_id)).await?;
    let mut result = vec![];
    for child in children {
      let block_type = child.get("type").and_then(Value::as_str).unwrap_or("");
      let has_children = child.get("has_children").and_then(Value::as_bool).unwrap_or(false);
      let mut block = child.clone();
      if has_children
        && matches!(
          block_type,
          "column_list" | "column" | "synced_block" | "toggle" | "callout" | "quote" | "bulleted_list_item" | "numbered_list_item" | "to_do"
        )
      {
        if let Some(block_id) = child.get("id").and_then(Value::as_str) {
          let nested = Box::pin(self.collect_tree_blocks(block_id, depth + 1)).await?;
          if let Some(obj) = block.as_object_mut() {
            obj.insert("_children".to_string(), Value::Array(nested));
          }
        }
      }
      result.push(block);
    }
    Ok(result)
  }

  fn extract_refs(
    &mut self,
    blocks: &[Value],
    page_id: &str,
    page_title: &str,
  ) -> (Vec<PageNode>, Vec<DbBlockRef>) {
    let mut pages = vec![];
    let mut dbs = vec![];
    for block in blocks {
      let block_type = block.get("type").and_then(Value::as_str).unwrap_or("");
      if block_type == "child_page" {
        if let Some(id) = block.get("id").and_then(Value::as_str) {
          let id = normalize_id(id).unwrap_or_default();
          let title = block
            .get("child_page")
            .and_then(|v| v.get("title"))
            .and_then(Value::as_str)
            .unwrap_or("Untitled")
            .to_string();
          pages.push(PageNode {
            id,
            title,
            icon: None,
            cover: None,
            blocks: vec![],
            children: vec![],
            inline_db_blocks: vec![],
            is_root: false,
          });
        }
      } else if block_type == "child_database" {
        if let Some(id) = block.get("id").and_then(Value::as_str) {
          let block_id = normalize_id(id).unwrap_or_default();
          let title = block
            .get("child_database")
            .and_then(|v| v.get("title"))
            .and_then(Value::as_str)
            .unwrap_or("Untitled")
            .to_string();
          dbs.push(DbBlockRef {
            block_id,
            title,
            parent_page_id: page_id.to_string(),
            parent_page_title: page_title.to_string(),
          });
        }
      }
      if let Some(children) = block.get("_children").and_then(Value::as_array) {
        let (nested_pages, nested_dbs) = self.extract_refs(children, page_id, page_title);
        pages.extend(nested_pages);
        dbs.extend(nested_dbs);
      }
    }
    (pages, dbs)
  }

  async fn visit_page(&mut self, mut node: PageNode, depth: usize) -> Result<PageNode, ImporterError> {
    if depth > 8 {
      return Ok(node);
    }
    if (self.fetch_page_details || node.is_root) {
      if let Ok(page) = self.fetch_page(&node.id).await {
      let title = page_title_from_page(&page);
      if !title.trim().is_empty() && title != "Untitled" {
        node.title = title;
      }
        node.icon = notion_icon_to_sidecar(page.get("icon"));
        node.cover = notion_cover_to_sidecar(page.get("cover"));
      }
    }
    let blocks = self.collect_tree_blocks(&node.id, 0).await?;
    let (child_stubs, db_refs) = self.extract_refs(&blocks, &node.id, &node.title);
    node.blocks = blocks;
    node.inline_db_blocks = db_refs;
    let mut children = vec![];
    for child in child_stubs {
      let child = Box::pin(self.visit_page(child, depth + 1)).await?;
      children.push(child);
    }
    node.children = children;
    Ok(node)
  }

  async fn fetch_db_container(&mut self, block_ref: &DbBlockRef, fetch_view_details: bool) -> Option<DbContainer> {
    let Ok(database) = self
      .client
      .get(&format!("/databases/{}", dashed_id(&block_ref.block_id)))
      .await
    else {
      return None;
    };
    let database_title = title_from_rich(database.get("title"));
    let data_sources = database
      .get("data_sources")
      .and_then(Value::as_array)
      .cloned()
      .unwrap_or_default();
    let first_ds = data_sources.first();
    let data_source_id = first_ds
      .and_then(|ds| ds.get("id"))
      .and_then(Value::as_str)
      .and_then(normalize_id);
    let data_source_title = first_ds
      .and_then(|ds| ds.get("name"))
      .and_then(Value::as_str)
      .map(str::to_string)
      .or_else(|| {
        first_ds
          .map(|ds| title_from_rich(ds.get("name")))
      })
      .unwrap_or_else(|| database_title.clone());

    let mut views = vec![];
    let views_list = self
      .client
      .get(&format!("/views?database_id={}", dashed_id(&block_ref.block_id)))
      .await
      .ok();
    if let Some(refs) = views_list
      .as_ref()
      .and_then(|v| v.get("results"))
      .and_then(Value::as_array)
    {
      for view_ref in refs {
        if let Some(id) = view_ref.get("id").and_then(Value::as_str) {
          if fetch_view_details {
            if let Ok(view) = self
              .client
              .get(&format!("/views/{}", dashed_id(&normalize_id(id).unwrap_or_default())))
              .await
            {
              views.push(view);
            }
          } else {
            views.push(json!({ "id": id, "type": "unknown", "name": "" }));
          }
        }
      }
    }

    Some(DbContainer {
      block_id: block_ref.block_id.clone(),
      database_title,
      data_source_id,
      data_source_title,
      parent_page_id: block_ref.parent_page_id.clone(),
      parent_page_title: block_ref.parent_page_title.clone(),
      views,
    })
  }

  async fn discover(&mut self, root_id: &str, fetch_page_details: bool, fetch_view_details: bool) -> Result<Discovery, ImporterError> {
    self.fetch_page_details = fetch_page_details;
    let root = PageNode {
      id: root_id.to_string(),
      title: "Untitled".to_string(),
      icon: None,
      cover: None,
      blocks: vec![],
      children: vec![],
      inline_db_blocks: vec![],
      is_root: true,
    };
    let mut root = Box::pin(self.visit_page(root, 0)).await?;
    let mut all_db_refs = vec![];
    fn collect_db_refs(node: &PageNode, out: &mut Vec<DbBlockRef>) {
      out.extend(node.inline_db_blocks.iter().cloned());
      for child in &node.children {
        collect_db_refs(child, out);
      }
    }
    collect_db_refs(&root, &mut all_db_refs);
    let _ = &mut root;
    let mut containers = vec![];
    for db_ref in all_db_refs {
      if let Some(container) = self.fetch_db_container(&db_ref, fetch_view_details).await {
        containers.push(container);
      }
    }
    Ok(Discovery { root, containers })
  }
}

fn markdown_for_blocks(blocks: &[Value]) -> String {
  let mut out = String::new();
  for block in blocks {
    let block_type = block.get("type").and_then(Value::as_str).unwrap_or("");
    let content = block.get(block_type).cloned().unwrap_or(Value::Null);
    let children = block
      .get("_children")
      .and_then(Value::as_array)
      .cloned()
      .unwrap_or_default();
    let child_md = markdown_for_blocks(&children);
    match block_type {
      "paragraph" => {
        let text = rich_text_markdown(content.get("rich_text"));
        out.push_str(&text);
        out.push_str("\n\n");
      },
      "heading_1" | "heading_2" | "heading_3" => {
        let level = block_type.chars().last().and_then(|c| c.to_digit(10)).unwrap_or(1);
        let text = rich_text_markdown(content.get("rich_text"));
        if !text.trim().is_empty() {
          out.push_str(&format!("{} {}\n\n", "#".repeat(level as usize), text));
        }
      },
      "bulleted_list_item" => {
        let text = rich_text_markdown(content.get("rich_text"));
        out.push_str(&format!("- {}\n", text));
        if !child_md.trim().is_empty() {
          out.push_str(&indent_text(&child_md, "  "));
        }
      },
      "numbered_list_item" => {
        let text = rich_text_markdown(content.get("rich_text"));
        out.push_str(&format!("1. {}\n", text));
        if !child_md.trim().is_empty() {
          out.push_str(&indent_text(&child_md, "   "));
        }
      },
      "to_do" => {
        let checked = content.get("checked").and_then(Value::as_bool).unwrap_or(false);
        let text = rich_text_markdown(content.get("rich_text"));
        out.push_str(&format!("- [{}] {}\n", if checked { "x" } else { " " }, text));
        if !child_md.trim().is_empty() {
          out.push_str(&indent_text(&child_md, "  "));
        }
      },
      "toggle" => {
        let text = rich_text_markdown(content.get("rich_text"));
        out.push_str(&format!("- {}\n", text));
        if !child_md.trim().is_empty() {
          out.push_str(&indent_text(&child_md, "  "));
        }
      },
      "code" => {
        let text = rich_text_markdown(content.get("rich_text"));
        let language = content
          .get("language")
          .and_then(Value::as_str)
          .unwrap_or("plain text");
        out.push_str(&format!("```{}\n{}\n```\n\n", language, text));
      },
      "quote" => {
        let text = rich_text_markdown(content.get("rich_text"));
        out.push_str(&format!("> {}\n\n", text));
      },
      "callout" => {
        let text = rich_text_markdown(content.get("rich_text"));
        let emoji = notion_icon_to_sidecar(content.get("icon"))
          .map(|icon| icon.value)
          .unwrap_or_else(|| "💡".to_string());
        out.push_str(&format!("> {} {}\n\n", emoji, text));
      },
      "divider" => out.push_str("---\n\n"),
      "equation" => {
        let expr = content
          .get("expression")
          .and_then(Value::as_str)
          .unwrap_or("");
        out.push_str(&format!("$$\n{}\n$$\n\n", expr));
      },
      "bookmark" | "link_preview" | "embed" => {
        let url = content.get("url").and_then(Value::as_str).unwrap_or("");
        let caption = rich_text_markdown(content.get("caption"));
        if !url.is_empty() {
          out.push_str(&format!("[{}]({})\n\n", if caption.is_empty() { url } else { &caption }, url));
        }
      },
      "image" => {
        let caption = rich_text_markdown(content.get("caption"));
        let url = match content.get("type").and_then(Value::as_str) {
          Some("external") => content
            .get("external")
            .and_then(|v| v.get("url"))
            .and_then(Value::as_str),
          Some("file") => content
            .get("file")
            .and_then(|v| v.get("url"))
            .and_then(Value::as_str),
          _ => None,
        };
        if let Some(url) = url {
          out.push_str(&format!("![{}]({})\n\n", caption, url));
        }
      },
      "file" | "pdf" | "video" | "audio" => {
        let caption = rich_text_markdown(content.get("caption"));
        let url = match content.get("type").and_then(Value::as_str) {
          Some("external") => content
            .get("external")
            .and_then(|v| v.get("url"))
            .and_then(Value::as_str),
          Some("file") => content
            .get("file")
            .and_then(|v| v.get("url"))
            .and_then(Value::as_str),
          _ => None,
        };
        if let Some(url) = url {
          let name = content
            .get("name")
            .and_then(Value::as_str)
            .map(str::to_string)
            .or_else(|| caption.clone().split(',').next().map(str::to_string))
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| url.to_string());
          out.push_str(&format!("[{}]({})\n\n", name, url));
        }
      },
      "table" => {
        if !child_md.trim().is_empty() {
          out.push_str(&child_md);
          out.push('\n');
        }
      },
      "table_row" => {
        let cells = content
          .get("cells")
          .and_then(Value::as_array)
          .map(|cells| {
            cells
              .iter()
              .map(|cell| rich_text_markdown(Some(cell)))
              .collect::<Vec<_>>()
          })
          .unwrap_or_default();
        if !cells.is_empty() {
          out.push_str(&format!("| {} |\n", cells.join(" | ")));
        }
      },
      "column_list" | "column" | "synced_block" => {
        out.push_str(&child_md);
      },
      "child_page" | "child_database" | "table_of_contents" | "breadcrumb"
      | "unsupported" | "link_to_page" | "template" => {
        // Structural references are represented by imported pages/databases.
      },
      _ => {
        if let Some(rich) = content.get("rich_text") {
          let text = rich_text_markdown(Some(rich));
          if !text.trim().is_empty() {
            out.push_str(&format!("{}\n\n", text));
          }
        }
        if !child_md.trim().is_empty() {
          out.push_str(&child_md);
        }
      },
    }
  }
  out
}

fn indent_text(text: &str, prefix: &str) -> String {
  text
    .lines()
    .map(|line| format!("{}{}", prefix, line))
    .collect::<Vec<_>>()
    .join("\n")
}

#[derive(Clone)]
struct PropertyInfo {
  id: String,
  name: String,
  kind: String,
  options: Vec<(String, String)>,
  raw: Value,
}

fn normalized_property_id(id: &str) -> Vec<String> {
  let raw = id.to_string();
  let decoded = percent_decode_str(id).decode_utf8_lossy().to_string();
  let mut out = vec![decoded.clone()];
  if raw != decoded {
    out.push(raw);
  }
  out
}

fn extract_property_infos(data_source: &Value, view_property_order: &[String]) -> Vec<PropertyInfo> {
  let Some(properties) = data_source.get("properties").and_then(Value::as_object) else {
    return vec![];
  };
  let mut entries: Vec<(String, Value)> = properties
    .iter()
    .map(|(name, prop)| {
      let id = prop.get("id").and_then(Value::as_str).unwrap_or(name).to_string();
      (name.clone(), prop.clone())
    })
    .collect();

  // Title first, then order suggested by a view configuration if available, then stable name sort.
  let order_index = |name: &str| -> usize {
    view_property_order
      .iter()
      .position(|candidate| candidate == name)
      .unwrap_or(usize::MAX)
  };
  entries.sort_by(|(a_name, a_prop), (b_name, b_prop)| {
    let a_title = a_prop.get("type").and_then(Value::as_str) == Some("title");
    let b_title = b_prop.get("type").and_then(Value::as_str) == Some("title");
    b_title
      .cmp(&a_title)
      .then_with(|| order_index(a_name).cmp(&order_index(b_name)))
      .then_with(|| a_name.cmp(b_name))
  });

  let mut used_names: HashMap<String, usize> = HashMap::new();
  let mut result = vec![];
  for (name, prop) in entries {
    let property_type = prop.get("type").and_then(Value::as_str).unwrap_or("rich_text");
    let kind = match property_type {
      "title" | "rich_text" => "rich_text",
      "number" => "number",
      "select" => "select",
      "status" => "status",
      "multi_select" => "multi_select",
      "date" => "date",
      "checkbox" => "checkbox",
      "url" => "url",
      "relation" => "relation",
      "created_time" => "created_time",
      "last_edited_time" => "last_edited_time",
      _ => "rich_text",
    };
    let config = prop
      .get(property_type)
      .or_else(|| prop.get("config"))
      .cloned()
      .unwrap_or(Value::Null);
    let options = match property_type {
      "select" | "multi_select" | "status" => config
        .get("options")
        .and_then(Value::as_array)
        .map(|items| {
          items
            .iter()
            .filter_map(|option| {
              let name = option.get("name").and_then(Value::as_str)?;
              let color = option
                .get("color")
                .and_then(Value::as_str)
                .unwrap_or("default");
              Some((name.to_string(), color.to_string()))
            })
            .collect::<Vec<_>>()
        })
        .unwrap_or_default(),
      _ => vec![],
    };
    let count = used_names.entry(name.clone()).or_insert(0);
    *count += 1;
    let header_name = if *count == 1 {
      name.clone()
    } else {
      format!("{} ({})", name, count)
    };
    result.push(PropertyInfo {
      id: prop.get("id").and_then(Value::as_str).unwrap_or("").to_string(),
      name: header_name,
      kind: kind.to_string(),
      options,
      raw: prop,
    });
  }
  result
}

fn option_color_to_redflowy(color: &str, index: usize) -> &'static str {
  match color.to_lowercase().as_str() {
    "purple" => "Purple",
    "pink" => "Pink",
    "orange" => "Orange",
    "yellow" => "Yellow",
    "green" => "Green",
    "blue" => "Blue",
    "red" => "Pink",
    "brown" => "Orange",
    "gray" => "Purple",
    "default" => "Aqua",
    _ => ["Purple", "Pink", "Orange", "Yellow", "Green", "Blue", "Aqua"][index % 7],
  }
}

fn build_property_lookup(properties: &[PropertyInfo]) -> HashMap<String, String> {
  let mut lookup = HashMap::new();
  for prop in properties {
    lookup.insert(prop.name.to_lowercase(), prop.name.clone());
    for id in normalized_property_id(&prop.id) {
      lookup.insert(id.clone(), prop.name.clone());
      lookup.insert(id.to_lowercase(), prop.name.clone());
      lookup.insert(format!("%{}", id), prop.name.clone());
      lookup.insert(format!("%{}", id.to_lowercase()), prop.name.clone());
    }
    lookup.insert(prop.id.to_lowercase(), prop.name.clone());
    lookup.insert(prop.id.clone(), prop.name.clone());
  }
  lookup
}

fn resolve_property_name(
  filter_property: &str,
  lookup: &HashMap<String, String>,
  properties: &[PropertyInfo],
) -> Option<String> {
  let candidates = [
    filter_property.to_string(),
    percent_decode_str(filter_property).decode_utf8_lossy().to_string(),
    filter_property.to_lowercase(),
  ];
  for candidate in candidates {
    if let Some(name) = lookup.get(&candidate) {
      return Some(name.clone());
    }
    if let Some(name) = lookup.get(&candidate.to_lowercase()) {
      return Some(name.clone());
    }
  }
  properties
    .iter()
    .find(|prop| prop.name.eq_ignore_ascii_case(filter_property))
    .map(|prop| prop.name.clone())
}

fn value_to_content_string(value: &Value) -> String {
  match value {
    Value::String(s) => s.clone(),
    Value::Number(n) => n.to_string(),
    Value::Bool(b) => b.to_string(),
    Value::Null => String::new(),
    other => other.to_string(),
  }
}

fn translate_notion_filters(
  value: &Value,
  properties: &[PropertyInfo],
  lookup: &HashMap<String, String>,
  out: &mut Vec<SidecarFilter>,
  depth: usize,
) {
  if depth > 6 {
    return;
  }
  let Some(obj) = value.as_object() else {
    return;
  };
  if let Some(children) = obj.get("and").and_then(Value::as_array) {
    for child in children {
      translate_notion_filters(child, properties, lookup, out, depth + 1);
    }
    return;
  }
  if let Some(children) = obj.get("or").and_then(Value::as_array) {
    // RedFlowy's filter model applies a flat AND list. Preserve the first expressible clause.
    for child in children {
      let before = out.len();
      translate_notion_filters(child, properties, lookup, out, depth + 1);
      if out.len() > before {
        break;
      }
    }
    return;
  }
  let Some(property_ref) = obj.get("property").and_then(Value::as_str) else {
    return;
  };
  let Some(property_name) = resolve_property_name(property_ref, lookup, properties) else {
    return;
  };
  let Some(prop) = properties.iter().find(|p| p.name == property_name) else {
    return;
  };
  let Some((operator_key, operator_value)) = obj.iter().find(|(key, _)| {
    !matches!(key.as_str(), "property" | "type")
  }) else {
    return;
  };
  let Some(operator_obj) = operator_value.as_object() else {
    return;
  };
  let op = operator_key.as_str();

  let text_filter = |condition: i64, content: String| SidecarFilter {
    field: property_name.clone(),
    condition,
    content,
    field_type: "rich_text".to_string(),
  };
  let select_filter = |condition: i64, content: String| SidecarFilter {
    field: property_name.clone(),
    condition,
    content,
    field_type: "select".to_string(),
  };
  let number_filter = |condition: i64, content: String| SidecarFilter {
    field: property_name.clone(),
    condition,
    content,
    field_type: "number".to_string(),
  };
  let date_filter = |condition: i64, content: String| SidecarFilter {
    field: property_name.clone(),
    condition,
    content,
    field_type: "date".to_string(),
  };
  let checkbox_filter = |condition: i64| SidecarFilter {
    field: property_name.clone(),
    condition,
    content: String::new(),
    field_type: "checkbox".to_string(),
  };

  for (key, value) in operator_obj {
    let key = key.as_str();
    match prop.kind.as_str() {
      "rich_text" | "url" => {
        let mapped = match key {
          "equals" => Some(0),
          "does_not_equal" => Some(1),
          "contains" => Some(2),
          "does_not_contain" => Some(3),
          "starts_with" => Some(4),
          "ends_with" => Some(5),
          "is_empty" => Some(6),
          "is_not_empty" => Some(7),
          _ => None,
        };
        if let Some(condition) = mapped {
          out.push(text_filter(condition, value_to_content_string(value)));
        }
      },
      "number" => {
        let mapped = match key {
          "equals" => Some(0),
          "does_not_equal" => Some(1),
          "greater_than" => Some(2),
          "less_than" => Some(3),
          "greater_than_or_equal_to" => Some(4),
          "less_than_or_equal_to" => Some(5),
          "is_empty" => Some(6),
          "is_not_empty" => Some(7),
          _ => None,
        };
        if let Some(condition) = mapped {
          out.push(number_filter(condition, value_to_content_string(value)));
        }
      },
      "checkbox" => {
        if key == "equals" {
          let checked = value.as_bool().unwrap_or(false);
          out.push(checkbox_filter(if checked { 0 } else { 1 }));
        }
      },
      "select" | "status" => {
        let mapped = match key {
          "equals" => Some(0),
          "does_not_equal" => Some(1),
          "is_empty" => Some(4),
          "is_not_empty" => Some(5),
          _ => None,
        };
        if let Some(condition) = mapped {
          let content = value_to_content_string(value);
          out.push(select_filter(condition, content));
        }
      },
      "multi_select" => {
        let mapped = match key {
          "contains" => Some(2),
          "does_not_contain" => Some(3),
          "is_empty" => Some(4),
          "is_not_empty" => Some(5),
          _ => None,
        };
        if let Some(condition) = mapped {
          out.push(select_filter(condition, value_to_content_string(value)));
        }
      },
      "date" => {
        let condition = match key {
          "equals" => Some(0),
          "before" => Some(1),
          "after" => Some(2),
          "on_or_before" => Some(3),
          "on_or_after" => Some(4),
          "is_empty" => Some(6),
          "is_not_empty" => Some(7),
          _ => None,
        };
        if let Some(condition) = condition {
          let content = if matches!(key, "is_empty" | "is_not_empty") {
            "{}".to_string()
          } else if let Some(raw) = value.as_str() {
            let timestamp = date_string_to_timestamp(raw).unwrap_or_else(|| Utc::now().timestamp());
            serde_json::to_string(&json!({ "timestamp": timestamp })).unwrap_or_else(|_| "{}".to_string())
          } else {
            "{}".to_string()
          };
          out.push(date_filter(condition, content));
        }
      },
      _ => {
        let _ = (op, value);
      },
    }
  }
}

fn translate_notion_group(
  config: &Value,
  properties: &[PropertyInfo],
  lookup: &HashMap<String, String>,
) -> Option<SidecarGroup> {
  let group_by = config.get("group_by")?;
  let property_id = group_by.get("property_id").and_then(Value::as_str)?;
  let property_name = resolve_property_name(property_id, lookup, properties)?;
  let prop = properties.iter().find(|p| p.name == property_name)?;
  if !matches!(prop.kind.as_str(), "select" | "status" | "multi_select" | "checkbox") {
    return None;
  }
  let hide_empty = group_by
    .get("hide_empty_groups")
    .and_then(Value::as_bool)
    .unwrap_or(false);
  let columns = if prop.kind == "checkbox" {
    vec![
      SidecarGroupColumn {
        id: "Yes".to_string(),
        visible: true,
      },
      SidecarGroupColumn {
        id: "No".to_string(),
        visible: true,
      },
    ]
  } else {
    prop
      .options
      .iter()
      .map(|(name, _)| SidecarGroupColumn {
        id: name.clone(),
        visible: true,
      })
      .collect()
  };
  Some(SidecarGroup {
    field: property_name,
    hide_empty,
    columns,
  })
}

fn view_date_property_name(
  config: &Value,
  properties: &[PropertyInfo],
  lookup: &HashMap<String, String>,
) -> Option<String> {
  let date_id = config
    .get("date_property_id")
    .and_then(Value::as_str)
    .or_else(|| config.get("date_property_name").and_then(Value::as_str))?;
  resolve_property_name(date_id, lookup, properties)
}

fn translate_view(
  view: &Value,
  properties: &[PropertyInfo],
  lookup: &HashMap<String, String>,
  file_name_hint: &[String],
  view_id: String,
) -> SidecarView {
  let notion_type = view.get("type").and_then(Value::as_str).unwrap_or("table");
  let layout = match notion_type {
    "board" => "board",
    "calendar" => "calendar",
    "list" => "list",
    "gallery" => "gallery",
    "timeline" => "timeline",
    _ => "table",
  }
  .to_string();
  let name = view
    .get("name")
    .and_then(Value::as_str)
    .unwrap_or("Untitled")
    .to_string();
  let config = view.get("configuration").cloned().unwrap_or_else(|| json!({}));

  let mut filters = vec![];
  if let Some(filter) = view.get("filter") {
    if !filter.is_null() {
      translate_notion_filters(filter, properties, lookup, &mut filters, 0);
    }
  }

  let mut sorts = vec![];
  if let Some(sort_values) = view.get("sorts").and_then(Value::as_array) {
    for sort in sort_values {
      let Some(property_ref) = sort.get("property").and_then(Value::as_str) else {
        continue;
      };
      let Some(property_name) = resolve_property_name(property_ref, lookup, properties) else {
        continue;
      };
      let direction = sort
        .get("direction")
        .and_then(Value::as_str)
        .unwrap_or("ascending");
      sorts.push(SidecarSort {
        field: property_name,
        condition: if direction == "descending" { 1 } else { 0 },
      });
    }
  }

  let mut fields = vec![];
  if let Some(config_props) = config.get("properties").and_then(Value::as_array) {
    for item in config_props {
      let Some(property_ref) = item
        .get("property_id")
        .and_then(Value::as_str)
        .or_else(|| item.get("property_name").and_then(Value::as_str))
      else {
        continue;
      };
      let Some(property_name) = resolve_property_name(property_ref, lookup, properties) else {
        continue;
      };
      let visible = item.get("visible").and_then(Value::as_bool).unwrap_or(true);
      let width = item
        .get("width")
        .and_then(Value::as_f64)
        .map(|w| w as i32);
      fields.push(SidecarViewField {
        name: property_name,
        visible,
        width,
      });
    }
  }
  if fields.is_empty() {
    for prop in properties {
      fields.push(SidecarViewField {
        name: prop.name.clone(),
        visible: true,
        width: None,
      });
    }
  }
  let _ = file_name_hint;

  let mut layout_settings = HashMap::new();
  match layout.as_str() {
    "board" => {
      layout_settings.insert(
        "1".to_string(),
        json!({
          "hide_ungrouped_column": false,
          "collapse_hidden_groups": false
        }),
      );
    },
    "calendar" => {
      let field_name = view_date_property_name(&config, properties, lookup).unwrap_or_default();
      layout_settings.insert(
        "2".to_string(),
        json!({
          "field_id": field_name,
          "first_day_of_week": 0,
          "show_week_numbers": true,
          "show_weekends": true,
          "layout_ty": 0,
          "show_time_grid": false,
          "add_page_field_ids": "[]",
          "default_title": "",
          "add_page_templates": "[]",
          "document_templates": "[]",
          "calendar_preview_field_ids": "[]",
          "show_template_progress": true
        }),
      );
    },
    "timeline" => {
      let field_name = view_date_property_name(&config, properties, lookup).unwrap_or_default();
      let zoom = config
        .get("preference")
        .and_then(|p| p.get("zoom_level"))
        .and_then(Value::as_str)
        .unwrap_or("month");
      let zoom_level = match zoom {
        "hour" | "day" => 0,
        "week" => 1,
        "quarter" | "year" => 3,
        _ => 2,
      };
      let show_table = config
        .get("show_table")
        .and_then(Value::as_bool)
        .unwrap_or(false);
      layout_settings.insert(
        "5".to_string(),
        json!({
          "field_id": field_name,
          "zoom_level": zoom_level,
          "show_table": show_table,
          "timeline_preview_field_ids": "[]"
        }),
      );
    },
    _ => {},
  }

  let group = translate_notion_group(&config, properties, lookup);

  SidecarView {
    id: view_id,
    name,
    layout,
    filters,
    sorts,
    group,
    fields,
    layout_settings,
  }
}

fn container_score(container: &DbContainer, data_source_title: &str) -> i32 {
  let mut score = 0;
  let parent = container.parent_page_title.trim().to_lowercase();
  let database = container.database_title.trim().to_lowercase();
  let source = data_source_title.trim().to_lowercase();
  if parent == source {
    score += 10;
  }
  if database == source {
    score += 4;
  }
  if parent.contains("base de datos") || parent == "databases" || parent == "databases " {
    score -= 2;
  }
  if container.views.len() > 1 {
    score += 2;
  }
  score
}

fn make_view_ids(count: usize) -> Vec<String> {
  (0..count).map(|_| uuid::Uuid::new_v4().to_string()).collect()
}

struct BuiltDatabase {
  data_source_id: String,
  canonical: DbContainer,
  canonical_id32: String,
  data_source: Value,
  properties: Vec<PropertyInfo>,
  rows: Vec<Value>,
  sidecar_db: SidecarDatabase,
  primary_view_id: String,
}

async fn build_databases(
  client: &Arc<NotionClient>,
  discovery: &mut Discovery,
  fetch_rows: bool,
  fetch_view_details: bool,
) -> Result<(Vec<BuiltDatabase>, NotionSidecar, HashMap<String, Value>), ImporterError> {
  let mut sidecar = NotionSidecar {
    version: 1,
    ..Default::default()
  };

  fn collect_page_meta(node: &PageNode, sidecar: &mut NotionSidecar) {
    if node.icon.is_some() || node.cover.is_some() {
      sidecar.pages.insert(
        node.id.clone(),
        SidecarPage {
          icon: node.icon.clone(),
          cover: node.cover.clone(),
          inline_databases: vec![],
        },
      );
    }
    for child in &node.children {
      collect_page_meta(child, sidecar);
    }
  }
  collect_page_meta(&discovery.root, &mut sidecar);

  // Group containers by data source.
  let mut groups: Vec<(String, Vec<DbContainer>)> = vec![];
  for container in &discovery.containers {
    let Some(ds_id) = &container.data_source_id else {
      continue;
    };
    if let Some((_, list)) = groups.iter_mut().find(|(id, _)| id == ds_id) {
      list.push(container.clone());
    } else {
      groups.push((ds_id.clone(), vec![container.clone()]));
    }
  }

  let mut built = vec![];
  let mut data_source_map = HashMap::new();

  for (ds_id_ref, containers_ref) in &groups {
    let ds_id = ds_id_ref.clone();
    let containers = containers_ref.clone();
    let data_source = client
      .get(&format!("/data_sources/{}", dashed_id(&ds_id)))
      .await?;
    let data_source_title = title_from_rich(data_source.get("title"));
    let canonical = containers
      .iter()
      .max_by_key(|container| container_score(container, &data_source_title))
      .cloned()
      .unwrap_or_else(|| containers[0].clone());
    let canonical_id32 = canonical.block_id.clone();

    // Collect all views across containers, canonical container first.
    let mut ordered_containers = vec![canonical.clone()];
    for container in &containers {
      if container.block_id != canonical.block_id {
        ordered_containers.push(container.clone());
      }
    }
    let mut all_views: Vec<Value> = vec![];
    let mut seen_view_ids = HashSet::new();
    for container in &ordered_containers {
      for view in &container.views {
        if let Some(id) = view.get("id").and_then(Value::as_str) {
          if seen_view_ids.insert(id.to_string()) {
            all_views.push(view.clone());
          }
        }
      }
    }

    // Determine property order from first view config if present.
    let first_config_props = all_views
      .first()
      .and_then(|v| v.get("configuration"))
      .and_then(|c| c.get("properties"))
      .and_then(Value::as_array)
      .map(|items| {
        items
          .iter()
          .filter_map(|item| {
            let raw = item
              .get("property_name")
              .and_then(Value::as_str)
              .or_else(|| item.get("property_id").and_then(Value::as_str))?;
            Some(raw.to_string())
          })
          .collect::<Vec<_>>()
      })
      .unwrap_or_default();
    let properties = extract_property_infos(&data_source, &first_config_props);
    let lookup = build_property_lookup(&properties);

    let view_ids = make_view_ids(all_views.len().max(1));
    let primary_view_id = view_ids[0].clone();
    sidecar
      .view_ids
      .insert(canonical_id32.clone(), primary_view_id.clone());

    let mut sidecar_views = vec![];
    for (index, view) in all_views.iter().enumerate() {
      let view_id = view_ids
        .get(index)
        .cloned()
        .unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
      sidecar_views.push(translate_view(view, &properties, &lookup, &[], view_id));
    }
    if sidecar_views.is_empty() {
      let view_id = primary_view_id.clone();
      sidecar_views.push(SidecarView {
        id: view_id,
        name: data_source_title.clone(),
        layout: "table".to_string(),
        filters: vec![],
        sorts: vec![],
        group: None,
        fields: properties
          .iter()
          .map(|prop| SidecarViewField {
            name: prop.name.clone(),
            visible: true,
            width: None,
          })
          .collect(),
        layout_settings: HashMap::new(),
      });
    }

    let sidecar_properties = properties
      .iter()
      .map(|prop| SidecarProperty {
        name: prop.name.clone(),
        kind: prop.kind.clone(),
        options: prop
          .options
          .iter()
          .enumerate()
          .map(|(index, (name, color))| SidecarOption {
            name: name.clone(),
            color: option_color_to_redflowy(color, index).to_string(),
          })
          .collect(),
        relation_target: None,
      })
      .collect();

    // Page meta for the canonical database page (icon/cover from first rowless database object unavailable; use data source icon if present).
    let ds_icon = notion_icon_to_sidecar(data_source.get("icon"));
    let ds_cover = notion_cover_to_sidecar(data_source.get("cover"));
    if ds_icon.is_some() || ds_cover.is_some() {
      sidecar.pages.insert(
        canonical_id32.clone(),
        SidecarPage {
          icon: ds_icon,
          cover: ds_cover,
          inline_databases: vec![],
        },
      );
    }

    let filter_properties: Vec<String> = data_source
      .get("properties")
      .and_then(Value::as_object)
      .map(|map| map.keys().cloned().collect())
      .unwrap_or_default();
    let query_rows = if fetch_rows {
      client
        .query_data_source(&ds_id, &filter_properties)
        .await
        .unwrap_or_default()
    } else {
      vec![]
    };
    let rows: Vec<Value> = query_rows
      .into_iter()
      .filter(|row| {
        !row.get("in_trash").and_then(Value::as_bool).unwrap_or(false)
          && !row.get("is_archived").and_then(Value::as_bool).unwrap_or(false)
      })
      .collect();

    let mut date_cells = vec![];
    for (row_index, row) in rows.iter().enumerate() {
      let props = row.get("properties").and_then(Value::as_object);
      for prop in &properties {
        if prop.kind != "date" {
          continue;
        }
        let Some(value) = props.and_then(|map| map.get(&prop.name)) else {
          continue;
        };
        let Some(date) = value.get("date") else {
          continue;
        };
        let Some(start_raw) = date.get("start").and_then(Value::as_str) else {
          continue;
        };
        let Some(start_ts) = date_string_to_timestamp(start_raw) else {
          continue;
        };
        let end_ts = date
          .get("end")
          .and_then(Value::as_str)
          .and_then(date_string_to_timestamp);
        date_cells.push(SidecarDateCell {
          row_index,
          field: prop.name.clone(),
          start: start_ts.to_string(),
          end: end_ts.map(|ts| ts.to_string()),
          include_time: start_raw.contains('T'),
        });
      }
    }

    let sidecar_db = SidecarDatabase {
      properties: sidecar_properties,
      views: sidecar_views,
      date_cells,
    };
    sidecar.databases.insert(canonical_id32.clone(), sidecar_db.clone());

    data_source_map.insert(ds_id.clone(), data_source.clone());
    built.push(BuiltDatabase {
      data_source_id: ds_id,
      canonical,
      canonical_id32,
      data_source,
      properties,
      rows,
      sidecar_db,
      primary_view_id,
    });
  }

  // Add inline database rows to page metadata in traversal order.
  fn attach_inline_views(
    node: &mut PageNode,
    datasource_to_view: &HashMap<String, String>,
    sidecar: &mut NotionSidecar,
  ) {
    let title_lower = node.title.trim().to_lowercase();
    let is_hub = title_lower == "bases de datos" || title_lower == "databases" || title_lower == "database";
    let inline: Vec<String> = if is_hub { Vec::new() } else { node
      .inline_db_blocks
      .iter()
      .filter_map(|db| {
        datasource_to_view.get(&db.block_id).cloned()
      })
      .collect()
    };
    if !inline.is_empty() {
      let entry = sidecar
        .pages
        .entry(node.id.clone())
        .or_insert_with(|| SidecarPage {
          icon: node.icon.clone(),
          cover: node.cover.clone(),
          inline_databases: vec![],
        });
      entry.inline_databases.extend(inline);
    }
    for child in &mut node.children {
      attach_inline_views(child, datasource_to_view, sidecar);
    }
  }

  // Map every container block id to its data source's primary view id.
  let mut container_to_view = HashMap::new();
  for (ds_id, containers) in groups.iter() {
    let view_id = built
      .iter()
      .find(|db| &db.data_source_id == ds_id)
      .map(|db| db.primary_view_id.clone());
    if let Some(view_id) = view_id {
      for container in containers {
        container_to_view.insert(container.block_id.clone(), view_id.clone());
      }
    }
  }
  // Also map canonical id32 directly.
  for db in &built {
    container_to_view.insert(db.canonical_id32.clone(), db.primary_view_id.clone());
  }
  attach_inline_views(&mut discovery.root, &container_to_view, &mut sidecar);

  Ok((built, sidecar, data_source_map))
}

fn csv_escape(value: &str) -> String {
  if value.contains(',') || value.contains('"') || value.contains('\n') || value.contains('\r') {
    format!("\"{}\"", value.replace('"', "\"\""))
  } else {
    value.to_string()
  }
}

fn build_csv(properties: &[PropertyInfo], rows: &[Value]) -> String {
  let mut out = String::new();
  out.push('\u{feff}');
  out.push_str(&properties.iter().map(|p| csv_escape(&p.name)).collect::<Vec<_>>().join(","));
  out.push_str("\r\n");
  for row in rows {
    let props = row.get("properties").and_then(Value::as_object);
    let cells = properties
      .iter()
      .map(|prop| {
        let value = props
          .and_then(|map| {
            map.get(&prop.name).or_else(|| {
              // Duplicate header names may be stored under the original Notion property name;
              // matching by property id is handled by checking the value's id.
              map.iter().find_map(|(_, value)| {
                if value.get("id").and_then(Value::as_str).map(|id| {
                  normalized_property_id(&prop.id).iter().any(|candidate| candidate == id)
                    || id == prop.id
                }) == Some(true)
                {
                  Some(value)
                } else {
                  None
                }
              })
            })
          })
          .cloned()
          .unwrap_or_else(|| json!({}));
        property_text_value(&value)
      })
      .collect::<Vec<_>>();
    out.push_str(&cells.iter().map(|c| csv_escape(c)).collect::<Vec<_>>().join(","));
    out.push_str("\r\n");
  }
  out
}

fn page_primary_title(properties: &[PropertyInfo], row: &Value) -> String {
  let props = row.get("properties").and_then(Value::as_object);
  for prop in properties {
    if prop.kind == "rich_text" && prop.raw.get("type").and_then(Value::as_str) == Some("title") {
      if let Some(value) = props.and_then(|map| map.get(&prop.name)) {
        let text = property_text_value(value);
        if !text.trim().is_empty() {
          return text;
        }
      }
    }
  }
  for (_, value) in props.into_iter().flatten() {
    if value.get("type").and_then(Value::as_str) == Some("title") {
      let text = plain_text(value.get("title"));
      if !text.trim().is_empty() {
        return text;
      }
    }
  }
  "Untitled".to_string()
}

fn zip_path_join(parts: &[String]) -> String {
  parts
    .iter()
    .filter(|part| !part.is_empty())
    .cloned()
    .collect::<Vec<_>>()
    .join("/")
}

struct ZipBuilder {
  files: Vec<(String, Vec<u8>)>,
}

impl ZipBuilder {
  fn new() -> Self {
    Self { files: vec![] }
  }

  fn add_file(&mut self, path: String, content: Vec<u8>) {
    self.files.push((path, content));
  }

  fn add_text(&mut self, path: String, content: &str) {
    self.add_file(path, content.as_bytes().to_vec());
  }

  fn write_to(&self, output_path: &Path) -> Result<(), ImporterError> {
    let file = std::fs::File::create(output_path)?;
    let mut zip = zip::ZipWriter::new(file);
    let options = zip::write::FileOptions::default()
      .compression_method(zip::CompressionMethod::Deflated)
      .unix_permissions(0o644);
    for (path, content) in &self.files {
      zip
        .start_file(path.as_str(), options)
        .map_err(|err| ImporterError::Internal(anyhow::anyhow!("Failed to add zip entry: {}", err)))?;
      zip
        .write_all(content)
        .map_err(|err| ImporterError::Internal(anyhow::anyhow!("Failed to write zip entry: {}", err)))?;
    }
    zip
      .finish()
      .map_err(|err| ImporterError::Internal(anyhow::anyhow!("Failed to finish zip: {}", err)))?;
    Ok(())
  }
}

async fn add_page_to_zip(
  client: Arc<NotionClient>,
  node: &PageNode,
  parent_dir: &[String],
  zip: &mut ZipBuilder,
) -> Result<(), ImporterError> {
  let safe_title = sanitize_file_name(&node.title, "Untitled");
  let stem = format!("{} {}", safe_title, node.id);
  let md_path_parts = [parent_dir.to_vec(), vec![format!("{}.md", stem)]].concat();
  let md_path = zip_path_join(&md_path_parts);
  let page_dir_parts = [parent_dir.to_vec(), vec![stem.clone()]].concat();

  let body = markdown_for_blocks(&node.blocks);
  let markdown = format!("# {}\n\n{}", node.title, body);
  zip.add_text(md_path, &markdown);

  for child in &node.children {
    Box::pin(add_page_to_zip(client.clone(), child, &page_dir_parts, zip)).await?;
  }
  Ok(())
}

fn add_row_doc(
  node: &PageNode,
  row: &Value,
  properties: &[PropertyInfo],
  db_dir: &[String],
  zip: &mut ZipBuilder,
) {
  let row_id = row
    .get("id")
    .and_then(Value::as_str)
    .and_then(normalize_id)
    .unwrap_or_else(|| uuid::Uuid::new_v4().simple().to_string());
  let title = page_primary_title(properties, row);
  let safe_title = sanitize_file_name(&title, "Untitled");
  let file_name = format!("{} {}.md", safe_title, row_id);
  let path = zip_path_join(&[db_dir.to_vec(), vec![file_name]].concat());
  let body = markdown_for_blocks(&node.blocks);
  let markdown = format!("# {}\n\n\n{}\n", title, body);
  zip.add_text(path, &markdown);
}

async fn add_database_to_zip(
  client: &Arc<NotionClient>,
  db: &BuiltDatabase,
  hub_dir: &[String],
  row_nodes: &HashMap<String, PageNode>,
  zip: &mut ZipBuilder,
) -> Result<(), ImporterError> {
  let safe_name = sanitize_file_name(&db.canonical.data_source_title, "Database");
  let stem = format!("{} {}", safe_name, db.canonical_id32);
  let csv = build_csv(&db.properties, &db.rows);
  let all_csv_path = zip_path_join(&[hub_dir.to_vec(), vec![format!("{}_all.csv", stem)]].concat());
  let view_csv_path = zip_path_join(&[hub_dir.to_vec(), vec![format!("{}.csv", stem)]].concat());
  zip.add_text(all_csv_path, &csv);
  zip.add_text(view_csv_path, &csv);

  let db_dir = [hub_dir.to_vec(), vec![stem.clone()]].concat();
  for row in &db.rows {
    let row_node = row
      .get("id")
      .and_then(Value::as_str)
      .and_then(normalize_id)
      .and_then(|id| row_nodes.get(&id).cloned());
    if let Some(node) = row_node {
      add_row_doc(&node, row, &db.properties, &db_dir, zip);
    } else {
      let placeholder = PageNode {
        id: uuid::Uuid::new_v4().simple().to_string(),
        title: page_primary_title(&db.properties, row),
        icon: None,
        cover: None,
        blocks: vec![],
        children: vec![],
        inline_db_blocks: vec![],
        is_root: false,
      };
      add_row_doc(&placeholder, row, &db.properties, &db_dir, zip);
    }
  }
  Ok(())
}

fn find_page_dir_for_id(
  node: &PageNode,
  target_id: &str,
  current_dir: &[String],
) -> Option<(String, Vec<String>)> {
  if node.id == target_id {
    return Some((node.title.clone(), current_dir.to_vec()));
  }
  let safe_title = sanitize_file_name(&node.title, "Untitled");
  let stem = format!("{} {}", safe_title, safe_title_for_id(&node.id));
  let child_dir = [current_dir.to_vec(), vec![stem]].concat();
  for child in &node.children {
    if let Some(found) = find_page_dir_for_id(child, target_id, &child_dir) {
      return Some(found);
    }
  }
  None
}

fn safe_title_for_id(id: &str) -> String {
  id.to_string()
}

fn safe_title_id(node: &PageNode) -> String {
  let safe_title = sanitize_file_name(&node.title, "Untitled");
  format!("{} {}", safe_title, node.id)
}

fn find_page_zip_dir(node: &PageNode, target_id: &str, current_dir: &[String]) -> Option<Vec<String>> {
  if node.id == target_id {
    return Some(current_dir.to_vec());
  }
  let child_dir = [current_dir.to_vec(), vec![safe_title_id(node)]].concat();
  for child in &node.children {
    if let Some(found) = find_page_zip_dir(child, target_id, &child_dir) {
      return Some(found);
    }
  }
  None
}

async fn build_zip_from_discovery(
  client: Arc<NotionClient>,
  mut discovery: Discovery,
  built: &[BuiltDatabase],
  sidecar: &mut NotionSidecar,
  output_path: &Path,
) -> Result<NotionApiBuildSummary, ImporterError> {
  // Fetch row documents (markdown bodies) and attach them to the tree lookup.
  let mut row_nodes: HashMap<String, PageNode> = HashMap::new();
  let mut total_requests = 0usize;
  for db in built {
    // Query rows were already fetched; fetch blocks for each row page (cap to avoid very large imports).
    for row in db.rows.iter().take(300) {
      let Some(row_id) = row.get("id").and_then(Value::as_str).and_then(normalize_id) else {
        continue;
      };
      let blocks = match client.get_all_children(&dashed_id(&row_id)).await {
        Ok(children) => children,
        Err(_) => vec![],
      };
      total_requests += 1;
      row_nodes.insert(
        row_id.clone(),
        PageNode {
          id: row_id,
          title: page_primary_title(&db.properties, row),
          icon: notion_icon_to_sidecar(row.get("icon")),
          cover: notion_cover_to_sidecar(row.get("cover")),
          blocks,
          children: vec![],
          inline_db_blocks: vec![],
          is_root: false,
        },
      );
    }
  }
  let _ = total_requests;

  let root_title = discovery.root.title.clone();
  let root_id = discovery.root.id.clone();
  let root_stem = format!("{} {}", sanitize_file_name(&root_title, "Untitled"), root_id);
  let root_dir = vec![root_stem.clone()];
  let mut zip = ZipBuilder::new();

  // Root page markdown first so the zip never starts with a directory entry.
  let root_md = format!("# {}\n\n{}", root_title, markdown_for_blocks(&discovery.root.blocks));
  zip.add_text(format!("{}.md", root_stem), &root_md);
  for child in &discovery.root.children {
    Box::pin(add_page_to_zip(client.clone(), child, &root_dir, &mut zip)).await?;
  }

  // Choose the hub page: an existing "Bases de datos"/"Databases" page, or synthone.
  fn find_hub<'a>(node: &'a mut PageNode) -> Option<&'a mut PageNode> {
    let title_lower = node.title.trim().to_lowercase();
    if title_lower == "bases de datos" || title_lower == "databases" || title_lower == "database" {
      return Some(node);
    }
    for child in &mut node.children {
      if let Some(found) = find_hub(child) {
        return Some(found);
      }
    }
    None
  }
  fn find_hub_immutable<'a>(node: &'a PageNode) -> Option<&'a PageNode> {
    let title_lower = node.title.trim().to_lowercase();
    if title_lower == "bases de datos" || title_lower == "databases" || title_lower == "database" {
      return Some(node);
    }
    for child in &node.children {
      if let Some(found) = find_hub_immutable(child) {
        return Some(found);
      }
    }
    None
  }

  let hub_id;
  let hub_dir;
  if let Some(hub) = find_hub_immutable(&discovery.root) {
    hub_id = hub.id.clone();
    hub_dir = find_page_zip_dir(&discovery.root, &hub_id, &[])
      .map(|dir| [dir, vec![safe_title_id(hub)]].concat())
      .unwrap_or_else(|| [root_dir.clone(), vec![safe_title_id(hub)]].concat());
  } else {
    // No hub page exists; add a synthetic Databases page under the root.
    let synthetic_id = uuid::Uuid::new_v4().simple().to_string();
    let synthetic_title = "Databases".to_string();
    let synthetic = PageNode {
      id: synthetic_id.clone(),
      title: synthetic_title.clone(),
      icon: None,
      cover: None,
      blocks: vec![],
      children: vec![],
      inline_db_blocks: vec![],
      is_root: false,
    };
    let stem = safe_title_id(&synthetic);
    let md_path = zip_path_join(&[root_dir.clone(), vec![format!("{}.md", stem)]].concat());
    zip.add_text(md_path, "# Databases\n");
    hub_dir = [root_dir.clone(), vec![stem]].concat();
    hub_id = synthetic.id;
  }
  let _ = hub_id;

  for db in built {
    add_database_to_zip(&client, db, &hub_dir, &row_nodes, &mut zip).await?;
  }

  let sidecar_json = serde_json::to_string(sidecar)
    .map_err(|err| ImporterError::Internal(anyhow::anyhow!("Failed to serialize sidecar: {}", err)))?;
  zip.add_text(".redflowy-notion.json".to_string(), &sidecar_json);
  zip.write_to(output_path)?;

  let mut view_types = HashMap::new();
  let views: usize = sidecar.databases.values().map(|db| db.views.len()).sum();
  for db in sidecar.databases.values() {
    for view in &db.views {
      *view_types.entry(view.layout.clone()).or_insert(0) += 1;
    }
  }
  let pages = count_pages(&discovery.root);
  let databases = built.len();
  let _ = sidecar;
  Ok(NotionApiBuildSummary {
    root_title: root_title.clone(),
    pages,
    databases,
    views,
    view_types,
  })
}

fn count_pages(node: &PageNode) -> usize {
  1 + node.children.iter().map(count_pages).sum::<usize>()
}

pub async fn fetch_notion_root_title(token: &str, root: &str) -> Result<String, ImporterError> {
  let root_id = normalize_id(root).ok_or_else(|| {
    ImporterError::InvalidPath("Could not find a Notion page ID in the root URL or ID".to_string())
  })?;
  let client = NotionClient::new(token.trim().to_string());
  let page = client.get(&format!("/pages/{}", dashed_id(&root_id))).await?;
  Ok(page_title_from_page(&page))
}

pub async fn preview_notion_workspace(token: &str, root: &str) -> Result<NotionApiPreview, ImporterError> {
  let root_id = normalize_id(root).ok_or_else(|| {
    ImporterError::InvalidPath("Could not find a Notion page ID in the root URL or ID".to_string())
  })?;
  let client = Arc::new(NotionClient::new(token.trim().to_string()));
  let mut discovery = NotionDiscovery {
    client: client.clone(),
    containers: vec![],
    fetch_page_details: false,
  };
  let mut discovery = discovery.discover(&root_id, false, false).await?;
  let (_built, sidecar, _) = build_databases(&client, &mut discovery, false, false).await?;
  let mut view_types = HashMap::new();
  let views: usize = sidecar.databases.values().map(|db| db.views.len()).sum();
  for db in sidecar.databases.values() {
    for view in &db.views {
      *view_types.entry(view.layout.clone()).or_insert(0) += 1;
    }
  }
  let view_types = if sidecar
    .databases
    .values()
    .flat_map(|db| db.views.iter())
    .all(|view| view.layout != "table")
  {
    view_types
  } else {
    HashMap::new()
  };
  Ok(NotionApiPreview {
    root_title: discovery.root.title.clone(),
    pages: count_pages(&discovery.root),
    databases: sidecar.databases.len(),
    views,
    view_types,
  })
}

pub async fn build_notion_api_zip(
  token: &str,
  root: &str,
  output_path: &Path,
) -> Result<NotionApiBuildSummary, ImporterError> {
  let root_id = normalize_id(root).ok_or_else(|| {
    ImporterError::InvalidPath("Could not find a Notion page ID in the root URL or ID".to_string())
  })?;
  let client = Arc::new(NotionClient::new(token.trim().to_string()));
  let mut discovery = NotionDiscovery {
    client: client.clone(),
    containers: vec![],
    fetch_page_details: true,
  };
  let mut discovery = discovery.discover(&root_id, true, true).await?;
  let (built, mut sidecar, _) = build_databases(&client, &mut discovery, true, true).await?;
  // Refresh inline database metadata after sidecar database view ids are known.
  // (build_databases already attached them via container_to_view.)
  discovery.root.title = discovery.root.title.trim().to_string();
  let summary = build_zip_from_discovery(
    client.clone(),
    discovery,
    &built,
    &mut sidecar,
    output_path,
  )
  .await?;
  info!(
    "Notion API import prepared zip: {} pages, {} databases, {} views",
    summary.pages, summary.databases, summary.views
  );
  Ok(summary)
}

#[cfg(test)]
mod notion_api_tests {
  use super::*;

  fn sample_properties() -> Vec<PropertyInfo> {
    let data_source = json!({
      "properties": {
        "Nombre": { "id": "title", "type": "title" },
        "Status": {
          "id": "%3BqCi",
          "type": "status",
          "status": { "options": [{ "name": "Inbox", "color": "gray" }, { "name": "Delegada", "color": "blue" }] }
        },
        "Fecha": { "id": "zLEp", "type": "date" },
        "Archivo": { "id": "ZU_[", "type": "checkbox" },
        "Prioridad": {
          "id": "mVE@",
          "type": "select",
          "select": { "options": [{ "name": "Urgent", "color": "red" }] }
        }
      }
    });
    extract_property_infos(&data_source, &[])
  }

  #[test]
  fn translates_notion_filter_tree_for_select_date_and_checkbox() {
    let properties = sample_properties();
    let lookup = build_property_lookup(&properties);
    let mut filters = vec![];
    translate_notion_filters(
      &json!({
        "and": [
          { "property": "%3BqCi", "status": { "equals": "Delegada" } },
          { "property": "zLEp", "date": { "on_or_before": "2026-12-30" } },
          { "property": "ZU_[", "checkbox": { "equals": false } }
        ]
      }),
      &properties,
      &lookup,
      &mut filters,
      0,
    );
    assert_eq!(filters.len(), 3);
    assert_eq!(filters[0].field, "Status");
    assert_eq!(filters[0].field_type, "select");
    assert_eq!(filters[0].content, "Delegada");
    assert_eq!(filters[1].field, "Fecha");
    assert_eq!(filters[1].condition, 3);
    assert!(filters[1].content.contains("timestamp"));
    assert_eq!(filters[2].field_type, "checkbox");
    assert_eq!(filters[2].condition, 1);
  }

  #[test]
  fn translates_timeline_view_config() {
    let properties = sample_properties();
    let lookup = build_property_lookup(&properties);
    let view = json!({
      "id": "v1",
      "name": "Timeline",
      "type": "timeline",
      "configuration": {
        "type": "timeline",
        "date_property_id": "zLEp",
        "properties": [
          { "property_id": "title", "visible": true },
          { "property_id": "zLEp", "visible": true },
          { "property_id": "ZU_[", "visible": false }
        ],
        "preference": { "zoom_level": "week" },
        "show_table": true
      }
    });
    let sidecar_view = translate_view(&view, &properties, &lookup, &[], "view-id".to_string());
    assert_eq!(sidecar_view.layout, "timeline");
    assert!(!sidecar_view.fields.is_empty());
    let timeline = sidecar_view.layout_settings.get("5").unwrap();
    assert_eq!(timeline["field_id"], "Fecha");
    assert_eq!(timeline["zoom_level"], 1);
    assert_eq!(timeline["show_table"], true);
  }

  #[test]
  fn markdown_conversion_handles_rich_blocks() {
    let blocks = vec![
      json!({ "type": "heading_2", "heading_2": { "rich_text": [{ "plain_text": "Tasks" }] } }),
      json!({ "type": "to_do", "to_do": { "rich_text": [{ "plain_text": "Ship it" }], "checked": true } }),
      json!({ "type": "code", "code": { "rich_text": [{ "plain_text": "let a = 1;" }], "language": "rust" } }),
    ];
    let markdown = markdown_for_blocks(&blocks);
    assert!(markdown.contains("## Tasks"));
    assert!(markdown.contains("- [x] Ship it"));
    assert!(markdown.contains("```rust"));
  }

  #[test]
  fn normalize_notion_id_handles_urls_and_dashed_ids() {
    assert_eq!(
      normalize_id("https://www.notion.so/Adria-74e82dc5a5f582df82fa8192acda3809").as_deref(),
      Some("74e82dc5a5f582df82fa8192acda3809")
    );
    assert_eq!(
      normalize_id("74e82dc5-a5f5-82df-82fa-8192acda3809").as_deref(),
      Some("74e82dc5a5f582df82fa8192acda3809")
    );
  }
}
