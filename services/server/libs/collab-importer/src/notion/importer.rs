use crate::error::ImporterError;
use crate::imported_collab::{ImportType, ImportedCollab, ImportedCollabInfo};
use crate::notion::file::{NotionDatabaseLayoutHint, NotionFile};
use crate::notion::sidecar::NotionSidecar;
use crate::notion::page::{CollabResource, NotionPage, build_imported_collab_recursively};
use crate::notion::walk_dir::{file_name_from_path, process_entry, walk_sub_dir};
use collab_folder::hierarchy_builder::{
  NestedChildViewBuilder, NestedViews, ParentChildViews, ViewExtraBuilder,
};
use collab_folder::{IconType, SpaceInfo, SpacePermission, ViewIcon, ViewLayout};
use futures::stream;
use futures::stream::{Stream, StreamExt};
use std::collections::{HashMap, HashSet};
use std::ops::Deref;

use crate::space_view::create_space_view;
use anyhow::Error;
use collab::preclude::Collab;
use collab_entity::CollabType;
use csv::Reader;
use fancy_regex::Regex;
use std::path::PathBuf;
use std::pin::Pin;
use std::sync::{Arc, Mutex};
use walkdir::WalkDir;

#[derive(Debug)]
pub struct NotionImporter {
  uid: i64,
  host: String,
  workspace_id: String,
  path: PathBuf,
  workspace_name: String,
  pub views: Option<NotionPage>,
}

impl NotionImporter {
  pub fn new<P: Into<PathBuf>, S: ToString>(
    uid: i64,
    file_path: P,
    workspace_id: S,
    host: String,
  ) -> Result<Self, ImporterError> {
    let path = file_path.into();
    if !path.exists() {
      return Err(ImporterError::InvalidPath(format!(
        "Path: does not exist: {:?}",
        path
      )));
    }

    let workspace_name = file_name_from_path(&path).unwrap_or_else(|_| {
      let now = chrono::Utc::now();
      format!("import-{}", now.format("%Y-%m-%d %H:%M"))
    });

    Ok(Self {
      uid,
      host,
      workspace_id: workspace_id.to_string(),
      path,
      workspace_name,
      views: None,
    })
  }

  /// Return a ImportedInfo struct that contains all the views and their children recursively.
  pub async fn import(mut self) -> Result<ImportedInfo, ImporterError> {
    let views = self.collect_pages().await?;
    if views.is_empty() {
      return Err(ImporterError::CannotImport);
    }

    ImportedInfo::new(
      self.uid,
      self.workspace_id.clone(),
      self.host.clone(),
      self.workspace_name.clone(),
      views,
    )
  }

  async fn collect_pages(&mut self) -> Result<Vec<NotionPage>, ImporterError> {
    let mut has_spaces = false;
    let mut has_pages = false;

    let path = self.path.clone();
    let csv_relation = tokio::task::spawn_blocking(move || {
      find_parent_child_csv_relationships(&path).unwrap_or_default()
    })
    .await
    .unwrap_or_default();

    let no_subpages = !has_subdirectories(&self.path, 1);
    let notion_export = NotionExportContext {
      csv_relation,
      no_subpages,
      sidecar: NotionSidecar::load_from_dir(&self.path),
    };

    let path = self.path.clone();
    let host = self.host.clone();
    let workspace_id = self.workspace_id.clone();
    let pages = tokio::task::spawn_blocking(move || {
      // Process entries and track whether we have spaces (directories) and pages (non-directories)
      let mut notion_pages: Vec<NotionPage> = vec![];
      for entry in walk_sub_dir(&path) {
        if let Some(view) = process_entry(&host, &workspace_id, &entry, false, &notion_export) {
          has_spaces |= view.is_dir;
          has_pages |= !view.is_dir;
          notion_pages.push(view);
        }
      }

      // If there are only spaces (directories) and no pages, return the pages
      if !has_pages && has_spaces {
        return Ok(notion_pages);
      }

      if has_pages && has_spaces {
        notion_pages.iter_mut().for_each(|page| {
          if !page.is_dir {
            let mut cloned_page = page.clone();
            cloned_page.is_dir = false;

            page.turn_into_space();
            page.children.push(cloned_page);
          }
        });
      }

      Ok::<_, ImporterError>(notion_pages)
    })
    .await
    .map_err(|err| ImporterError::Internal(err.into()))??;

    Ok(pages)
  }
}

#[derive(Debug)]
pub struct ImportedInfo {
  pub uid: i64,
  pub workspace_id: String,
  pub host: String,
  pub name: String,
  views: Vec<NotionPage>,
  space_view: ParentChildViews,
  space_collab: Collab,
}

pub type ImportedCollabInfoStream<'a> = Pin<Box<dyn Stream<Item = ImportedCollabInfo> + 'a>>;
impl ImportedInfo {
  pub fn new(
    uid: i64,
    workspace_id: String,
    host: String,
    name: String,
    views: Vec<NotionPage>,
  ) -> Result<Self, ImporterError> {
    let view_id = uuid::Uuid::new_v4().to_string();
    let (space_view, space_collab) = create_space_view(
      uid,
      &workspace_id,
      "General",
      &view_id,
      vec![],
      SpaceInfo::default(),
    )?;
    Ok(Self {
      uid,
      workspace_id,
      host,
      name,
      views,
      space_view,
      space_collab,
    })
  }

  pub fn views(&self) -> &Vec<NotionPage> {
    &self.views
  }

  fn has_space_view(&self) -> bool {
    !self.views.iter().any(|view| !view.is_dir)
  }

  fn space_ids(&self) -> Vec<String> {
    let mut space_ids = Vec::new();
    for view in &self.views {
      if view.is_dir {
        space_ids.push(view.view_id.clone());
      }
    }
    space_ids
  }

  pub async fn into_collab_stream(self) -> ImportedCollabInfoStream<'static> {
    // Create a stream for each view by resolving the futures into streams
    let has_space = self.has_space_view();
    let view_streams = self
      .views
      .into_iter()
      .map(move |view| async move { build_imported_collab_recursively(view).await });

    if has_space {
      let combined_stream = stream::iter(view_streams)
        .then(|stream_future| stream_future)
        .flatten();
      Box::pin(combined_stream) as ImportedCollabInfoStream
    } else {
      let imported_space_collab = ImportedCollab {
        object_id: self.space_view.view.id.clone(),
        collab_type: CollabType::Document,
        encoded_collab: self
          .space_collab
          .encode_collab_v1(|_collab| Ok::<_, ImporterError>(()))
          .unwrap(),
      };

      let space_view_collab = ImportedCollabInfo {
        name: self.name.clone(),
        imported_collabs: vec![imported_space_collab],
        resources: vec![CollabResource {
          object_id: self.space_view.view.id,
          files: vec![],
        }],
        import_type: ImportType::Document,
      };

      let space_view_collab_stream = stream::once(async { space_view_collab });
      let combined_view_stream = stream::iter(view_streams)
        .then(|stream_future| stream_future)
        .flatten();
      let combined_stream = space_view_collab_stream.chain(combined_view_stream);
      Box::pin(combined_stream) as ImportedCollabInfoStream
    }
  }

  pub async fn build_nested_views(&self) -> NestedViews {
    let space_ids = self.space_ids();
    let parent_id = if space_ids.is_empty() {
      self.space_view.view.id.clone()
    } else {
      self.workspace_id.clone()
    };

    let mut views: Vec<ParentChildViews> = stream::iter(&self.views)
      .then(|notion_page| convert_notion_page_to_parent_child(&parent_id, notion_page, self.uid))
      .collect()
      .await;

    let views = if space_ids.is_empty() {
      let mut space_view = self.space_view.clone();
      space_view.children = views;
      vec![space_view]
    } else {
      views.iter_mut().for_each(|view| {
        if space_ids.contains(&view.view.id) {
          view.view.extra = serde_json::to_string(
            &ViewExtraBuilder::new()
              .is_space(true)
              .with_space_permission(SpacePermission::PublicToAll)
              .build(),
          )
          .ok();
        }
      });
      views
    };

    NestedViews { views }
  }

  pub fn num_of_csv(&self) -> usize {
    self
      .views
      .iter()
      .map(|view| view.num_of_csv())
      .sum::<usize>()
  }

  pub fn num_of_markdown(&self) -> usize {
    self
      .views
      .iter()
      .map(|view| view.num_of_markdown())
      .sum::<usize>()
  }
}

fn folder_layout_for_sidecar(layout: &str) -> ViewLayout {
  match layout {
    "board" => ViewLayout::Board,
    "calendar" => ViewLayout::Calendar,
    _ => ViewLayout::Grid,
  }
}

#[async_recursion::async_recursion]
async fn convert_notion_page_to_parent_child(
  parent_id: &str,
  notion_page: &NotionPage,
  uid: i64,
) -> ParentChildViews {
  let sidecar_db = notion_page
    .sidecar
    .database_for(notion_page.notion_id.as_deref());
  let view_layout = match &notion_page.notion_file {
    NotionFile::Empty => ViewLayout::Document,
    NotionFile::CSV { layout_hint, .. } => {
      if let Some(sidecar_db) = sidecar_db {
        sidecar_db
          .views
          .first()
          .map(|view| folder_layout_for_sidecar(&view.layout))
          .unwrap_or(ViewLayout::Grid)
      } else {
        match layout_hint {
          Some(NotionDatabaseLayoutHint::Board) => ViewLayout::Board,
          Some(NotionDatabaseLayoutHint::Calendar) => ViewLayout::Calendar,
          _ => ViewLayout::Grid,
        }
      }
    },
    NotionFile::CSVPart { .. } => ViewLayout::Grid,
    NotionFile::Markdown { .. } => ViewLayout::Document,
  };
  let mut view_builder = NestedChildViewBuilder::new(uid, parent_id.to_string())
    .with_name(&notion_page.notion_name)
    .with_layout(view_layout)
    .with_view_id(&notion_page.view_id);

  // Saved views of a sidecar-imported Notion database become child folder views
  // of the database page so the database tabs can switch between them.
  if let Some(sidecar_db) = sidecar_db {
    if !matches!(notion_page.notion_file, NotionFile::CSV { .. }) {
      // Only databases use saved views.
    } else {
      let mut saved_views = vec![];
      for view in sidecar_db.views.iter().skip(1) {
        let child = NestedChildViewBuilder::new(uid, notion_page.view_id.clone())
          .with_view_id(&view.id)
          .with_name(&view.name)
          .with_layout(folder_layout_for_sidecar(&view.layout))
          .build();
        saved_views.push(child);
      }
      if !saved_views.is_empty() {
        view_builder = view_builder.with_children(saved_views);
      }
    }
  }

  for child_notion_page in &notion_page.children {
    view_builder = view_builder
      .with_child_view_builder(|_| async {
        convert_notion_page_to_parent_child(&notion_page.view_id, child_notion_page, uid).await
      })
      .await;
  }

  let mut built = view_builder.build();

  if let Some(meta) = notion_page
    .sidecar
    .page_meta_for(notion_page.notion_id.as_deref())
  {
    if let Some(icon) = &meta.icon {
      if !icon.value.is_empty() {
        let ty = if icon.kind == "url" {
          IconType::Url
        } else {
          IconType::Emoji
        };
        built.view.icon = Some(ViewIcon {
          ty,
          value: icon.value.clone(),
        });
      }
    }
    if let Some(cover) = &meta.cover {
      if !cover.value.is_empty() {
        let mut extra = built
          .view
          .extra
          .as_deref()
          .and_then(|raw| serde_json::from_str::<serde_json::Value>(raw).ok())
          .unwrap_or_else(|| serde_json::json!({}));
        if let Some(obj) = extra.as_object_mut() {
          obj.insert(
            "cover".to_string(),
            serde_json::json!({
              "type": if cover.cover_type.is_empty() { "custom" } else { cover.cover_type.as_str() },
              "value": cover.value,
            }),
          );
        }
        built.view.extra = Some(extra.to_string());
      }
    }
  }

  built
}

pub struct NotionExportContext {
  pub csv_relation: CSVRelation,
  pub no_subpages: bool,
  pub sidecar: Arc<NotionSidecar>,
}

/// [CSVRelation] manages parent-child relationships between CSV files exported in zip format from Notion.
/// The zip export may contain multiple CSV files that represent views of the main *_all.csv file.
/// When a partial CSV file is encountered, it is replaced with the main *_all.csv file and directed to
/// reference the *_all.csv file using the specified ID.
#[derive(Default, Debug, Clone)]
pub struct CSVRelation {
  inner: Arc<HashMap<String, PathBuf>>,
  page_by_path_buf: Arc<Mutex<HashMap<PathBuf, NotionPage>>>,
}
impl Deref for CSVRelation {
  type Target = HashMap<String, PathBuf>;

  fn deref(&self) -> &Self::Target {
    &self.inner
  }
}

impl CSVRelation {
  pub fn new(inner: Arc<HashMap<String, PathBuf>>) -> Self {
    Self {
      inner,
      page_by_path_buf: Default::default(),
    }
  }

  pub fn get_page(&self, file_name: &str) -> Option<NotionPage> {
    let path = self.inner.get(&file_name.to_lowercase())?;
    self.page_by_path_buf.lock().ok()?.get(path).cloned()
  }

  pub fn set_page_by_path_buf(&self, path_buf: PathBuf, page: NotionPage) {
    if let Ok(mut lock_guard) = self.page_by_path_buf.lock() {
      lock_guard.insert(path_buf, page);
    }
  }
}

/// In-memory cache for CSV file content
#[derive(Debug, Clone, Default)]
struct CSVTableSummary {
  headers: Vec<String>,
  rows: Vec<HashMap<String, String>>,
}

impl CSVTableSummary {
  fn has_all_headers(&self, headers: &[String]) -> bool {
    headers
      .iter()
      .all(|header| self.headers.iter().any(|candidate| candidate == header))
  }
}

#[derive(Default)]
pub struct CSVContentCache {
  cache: HashMap<PathBuf, Arc<CSVTableSummary>>,
}

impl CSVContentCache {
  pub fn new() -> Self {
    Self::default()
  }

  /// Load and cache the content of the given CSV file
  fn get_or_load(&mut self, file: &PathBuf) -> Result<Arc<CSVTableSummary>, Error> {
    if !self.cache.contains_key(file) {
      let content = self.load_csv(file)?;
      self.cache.insert(file.clone(), Arc::new(content));
    }
    Ok(self.cache.get(file).unwrap().clone())
  }

  fn load_csv(&self, file: &PathBuf) -> Result<CSVTableSummary, Error> {
    let mut reader = Reader::from_path(file)?;
    let headers = reader
      .headers()?
      .iter()
      .map(|header| header.trim().to_string())
      .collect::<Vec<_>>();

    let mut rows = Vec::new();
    for record in reader.records() {
      let record = record?;
      let mut row = HashMap::new();
      for (index, header) in headers.iter().enumerate() {
        if let Some(value) = record.get(index) {
          let value = normalize_csv_cell(value);
          if !value.is_empty() {
            row.insert(header.clone(), value);
          }
        }
      }
      if !row.is_empty() {
        rows.push(row);
      }
    }

    Ok(CSVTableSummary { headers, rows })
  }
}

/// Main function to find parent-child CSV relationships with content caching.
///
/// Notion exports linked views as partial CSVs and full databases as `*_all.csv` files.
/// The same partial CSV filename can have rows that appear in more than one database
/// (for example empty views, or relation cells that reference rows of another database).
/// Matching headers and row values by column prevents those views from being mapped to the
/// wrong database.
fn find_parent_child_csv_relationships(dir: &PathBuf) -> Result<CSVRelation, anyhow::Error> {
  let mut parent_csvs = Vec::new();
  let mut child_csvs = Vec::new();

  // Scan for parent and child CSVs in the directory
  for entry in WalkDir::new(dir).into_iter().filter_map(Result::ok) {
    let path = entry.path();
    if path.is_file() && path.extension().and_then(|ext| ext.to_str()) == Some("csv") {
      if path
        .file_name()
        .is_some_and(|name| name.to_string_lossy().ends_with("_all.csv"))
      {
        parent_csvs.push(path.to_path_buf());
      } else {
        child_csvs.push(path.to_path_buf());
      }
    }
  }
  parent_csvs.sort();
  child_csvs.sort();

  let mut csv_cache = CSVContentCache::new();
  let mut parent_tables = HashMap::new();
  for parent_csv in &parent_csvs {
    parent_tables.insert(parent_csv.clone(), csv_cache.get_or_load(parent_csv)?);
  }

  let mut child_headers = HashMap::new();
  let mut candidates: HashMap<PathBuf, Vec<PathBuf>> = HashMap::new();
  for child_csv in &child_csvs {
    let child_table = csv_cache.get_or_load(child_csv)?;
    child_headers.insert(child_csv.clone(), child_table.headers.len());
    let matches = parent_csvs
      .iter()
      .filter(|parent_csv| {
        parent_tables
          .get(*parent_csv)
          .is_some_and(|parent_table| are_rows_contained(parent_table, &child_table))
      })
      .cloned()
      .collect::<Vec<_>>();
    candidates.insert(child_csv.clone(), matches);
  }

  let mut resolved: HashMap<PathBuf, PathBuf> = HashMap::new();
  for (child_csv, matches) in &candidates {
    if matches.len() == 1 {
      resolved.insert(child_csv.clone(), matches[0].clone());
    }
  }

  let choose_best = |child_csv: &PathBuf, matches: &[PathBuf]| -> Option<PathBuf> {
    let child_header_count = child_headers.get(child_csv).copied().unwrap_or_default();
    matches
      .iter()
      .min_by_key(|parent_csv| {
        let extra_columns = parent_tables
          .get(*parent_csv)
          .map(|table| table.headers.len().saturating_sub(child_header_count))
          .unwrap_or(usize::MAX);
        (extra_columns, (*parent_csv).clone())
      })
      .cloned()
  };

  // Ambiguous views (most often empty filtered views) inherit context from CSVs in the
  // same page directory or one of its ancestor directories.
  loop {
    let mut changed = false;
    let unresolved = candidates
      .iter()
      .filter(|(child_csv, matches)| matches.len() > 1 && !resolved.contains_key(*child_csv))
      .map(|(child_csv, _)| child_csv.clone())
      .collect::<Vec<_>>();
    if unresolved.is_empty() {
      break;
    }

    for child_csv in unresolved {
      let Some(matches) = candidates.get(&child_csv) else {
        continue;
      };
      if matches.is_empty() {
        continue;
      }

      let mut filtered = matches.clone();
      let mut ancestor = child_csv.parent();
      while let Some(ancestor_dir) = ancestor {
        let mut preferred = HashSet::new();
        if let Ok(entries) = std::fs::read_dir(ancestor_dir) {
          for entry in entries.filter_map(Result::ok) {
            let path = entry.path();
            if path == child_csv
              || !path.is_file()
              || path.extension().and_then(|ext| ext.to_str()) != Some("csv")
            {
              continue;
            }
            if let Some(target) = resolved.get(&path) {
              preferred.insert(target.clone());
            } else if let Some(path_matches) = candidates.get(&path) {
              if path_matches.len() == 1 {
                preferred.insert(path_matches[0].clone());
              }
            }
          }
        }
        if !preferred.is_empty() {
          let contextual = filtered
            .iter()
            .filter(|candidate| preferred.contains(*candidate))
            .cloned()
            .collect::<Vec<_>>();
          if !contextual.is_empty() {
            filtered = contextual;
            break;
          }
        }
        if ancestor_dir == dir.as_path() {
          break;
        }
        ancestor = ancestor_dir.parent();
      }

      if let Some(best) = if filtered.len() == 1 {
        filtered.first().cloned()
      } else {
        choose_best(&child_csv, &filtered)
      } {
        resolved.insert(child_csv, best);
        changed = true;
      }
    }

    if !changed {
      break;
    }
  }

  let mut csv_map: HashMap<String, PathBuf> = HashMap::new();
  for child_csv in child_csvs {
    let Some(parent_csv) = resolved.get(&child_csv) else {
      continue;
    };
    if let Some(child_csv_str) = child_csv.to_str() {
      let normalized_child_name = extract_file_name(child_csv_str);
      csv_map.insert(normalized_child_name, parent_csv.clone());
    }
  }

  Ok(CSVRelation::new(Arc::new(csv_map)))
}

pub fn is_csv_contained_cached(
  file_a: &PathBuf,
  file_b: &PathBuf,
  csv_cache: &mut CSVContentCache,
) -> Result<bool, anyhow::Error> {
  let parent_table = csv_cache.get_or_load(file_a)?;
  let child_table = csv_cache.get_or_load(file_b)?;
  Ok(are_rows_contained(&parent_table, &child_table))
}

/// Check if every row of the child table appears in the parent table, matching values by
/// column name. The child may contain only a subset of the parent's columns (a Notion view).
fn are_rows_contained(parent_table: &CSVTableSummary, child_table: &CSVTableSummary) -> bool {
  if child_table.rows.is_empty() {
    return parent_table.has_all_headers(&child_table.headers) || child_table.headers.is_empty();
  }
  if !parent_table.has_all_headers(&child_table.headers) {
    return false;
  }

  child_table.rows.iter().all(|child_row| {
    parent_table.rows.iter().any(|parent_row| {
      child_row
        .iter()
        .all(|(header, value)| parent_row.get(header).is_some_and(|parent_value| parent_value == value))
    })
  })
}

/// Helper function to normalize strings and extract the file name from a path.
fn extract_file_name_from_view_ref(input: &str) -> String {
  // Regex to match text before the parentheses
  let re = Regex::new(r"^(.*?)\s*\(").unwrap();
  if let Ok(Some(captures)) = re.captures(input) {
    if let Some(name) = captures.get(1) {
      return name.as_str().trim().to_string();
    }
  }
  input.to_string()
}

fn normalize_csv_cell(input: &str) -> String {
  let trimmed = input.trim();
  if trimmed.is_empty() {
    String::new()
  } else if trimmed.contains('(') {
    extract_file_name_from_view_ref(trimmed)
  } else {
    trimmed.to_string()
  }
}

fn extract_file_name(input: &str) -> String {
  let normalized = input.trim().to_lowercase();
  let re = Regex::new(r"(?:.*/)?([^/()]+(?:\.[a-zA-Z0-9]+)?)").unwrap();
  if let Ok(Some(captures)) = re.captures(&normalized) {
    if let Some(path) = captures.get(1) {
      return PathBuf::from(path.as_str())
        .file_name()
        .map(|os_str| os_str.to_string_lossy().to_string())
        .unwrap_or(normalized);
    }
  }

  normalized
}

fn has_subdirectories(path: &PathBuf, max_depth: usize) -> bool {
  WalkDir::new(path)
    .max_depth(max_depth)
    .into_iter()
    .filter_map(Result::ok)
    .any(|entry| entry.file_type().is_dir() && entry.path() != path)
}

#[cfg(test)]
mod test_csv_relation {
  use super::*;
  use csv::Writer;
  use std::error::Error;
  use tempfile::{NamedTempFile, TempPath};

  #[test]
  fn test_is_csv_contained_all_rows_match() -> Result<(), Box<dyn Error>> {
    let file_a = create_temp_csv(vec![
      vec!["Column1", "Column2", "Column3"],
      vec!["apple", "banana", "cherry"],
      vec!["dog", "elephant", "frog"],
      vec!["1", "2", "3"],
    ]);

    // Notion views can reorder columns, but values still belong to the same column.
    let file_b = create_temp_csv(vec![
      vec!["Column2", "Column1", "Column3"],
      vec!["banana", "apple", "cherry"],
      vec!["elephant", "dog", ""],
    ]);

    let mut csv_cache = CSVContentCache::new();
    assert!(is_csv_contained_cached(
      &file_a.to_path_buf(),
      &file_b.to_path_buf(),
      &mut csv_cache
    )?);
    Ok(())
  }

  #[test]
  fn test_is_csv_contained_some_rows_missing() -> Result<(), Box<dyn Error>> {
    let header = vec!["Column1", "Column2", "Column3"];
    let file_a = create_temp_csv(vec![
      header.clone(),
      vec!["apple", "banana", "cherry"],
      vec!["dog", "elephant", "frog"],
    ]);

    let file_b = create_temp_csv(vec![
      header.clone(),
      vec!["banana", "apple", "cherry"],
      vec!["cat", "dog", "elephant"],
    ]);

    let mut csv_cache = CSVContentCache::new();
    assert!(!is_csv_contained_cached(
      &file_a.to_path_buf(),
      &file_b.to_path_buf(),
      &mut csv_cache
    )?);
    Ok(())
  }

  #[test]
  fn test_is_csv_contained_empty_file_b() -> Result<(), Box<dyn Error>> {
    let header = vec!["Column1", "Column2", "Column3"];
    let file_a = create_temp_csv(vec![
      header.clone(),
      vec!["apple", "banana", "cherry"],
      vec!["dog", "elephant", "frog"],
    ]);

    let file_b = create_temp_csv(vec![]);

    let mut csv_cache = CSVContentCache::new();
    assert!(is_csv_contained_cached(
      &file_a.to_path_buf(),
      &file_b.to_path_buf(),
      &mut csv_cache
    )?);
    Ok(())
  }

  #[test]
  fn test_is_csv_contained_no_overlap() -> Result<(), Box<dyn Error>> {
    let header = vec!["Column1", "Column2"];
    let file_a = create_temp_csv(vec![
      header.clone(),
      vec!["apple", "banana"],
      vec!["cat", "dog"],
    ]);

    let file_b = create_temp_csv(vec![
      header.clone(),
      vec!["elephant", ""],
      vec!["banana", ""],
    ]);

    let mut csv_cache = CSVContentCache::new();
    assert!(!is_csv_contained_cached(
      &file_a.to_path_buf(),
      &file_b.to_path_buf(),
      &mut csv_cache
    )?);
    Ok(())
  }

  #[test]
  fn test_csv_containment_matches_by_header() -> Result<(), Box<dyn Error>> {
    let file_a = create_temp_csv(vec![
      vec!["Task", "Category", "Related Project"],
      vec![
        "Develop advertising plan",
        "Improvement, Marketing",
        "Marketing campaign (Projects%20&%20Tasks%20/Marketing%20campaign%2088ac0cea4cb245efb44d63ace0a37d1e.md)",
      ],
      vec!["Create social media plan", "Marketing", "Marketing campaign"],
    ]);

    let file_b = create_temp_csv(vec![
      vec!["Category", "Task"],
      vec!["Improvement, Marketing", "Develop advertising plan"],
    ]);

    let mut csv_cache = CSVContentCache::new();
    assert!(
      is_csv_contained_cached(&file_a.to_path_buf(), &file_b.to_path_buf(), &mut csv_cache)?,
      "A view with a subset of columns and rows should be contained in its database"
    );
    Ok(())
  }

  #[test]
  fn test_csv_containment_does_not_match_relation_values_in_other_columns() -> Result<(), Box<dyn Error>> {
    // A view of Areas (Name = Empresa) must not be matched to Temas just because a relation
    // column in Temas contains "Empresa".
    let file_a = create_temp_csv(vec![
      vec!["Name", "Area"],
      vec!["Topic 1", "Empresa (Areas/Empresa%20abc.md)"],
    ]);
    let file_b = create_temp_csv(vec![vec!["Name"], vec!["Empresa"]]);

    let mut csv_cache = CSVContentCache::new();
    assert!(!is_csv_contained_cached(
      &file_a.to_path_buf(),
      &file_b.to_path_buf(),
      &mut csv_cache
    )?);
    Ok(())
  }

  #[test]
  fn test_empty_view_matches_headers_not_last_parent() -> Result<(), Box<dyn Error>> {
    let temp_dir = tempfile::tempdir()?;
    let parent_a = temp_dir.path().join("Areas 11111111111111111111111111111111_all.csv");
    let parent_b = temp_dir.path().join("Temas 22222222222222222222222222222222_all.csv");
    let child = temp_dir.path().join("Untitled 33333333333333333333333333333333.csv");
    std::fs::write(&parent_a, "Name,Type\nArea 1,Area\n")?;
    std::fs::write(&parent_b, "Name,Archive,Area\nTopic 1,No,Area 1\n")?;
    std::fs::write(&child, "Name,Area\n")?;

    let relation = find_parent_child_csv_relationships(&temp_dir.path().to_path_buf())?;
    let resolved = relation
      .get(&extract_file_name(child.to_str().unwrap()))
      .cloned();
    assert_eq!(resolved, Some(parent_b));
    Ok(())
  }

  /// Helper function to create a temporary CSV file with the given rows
  fn create_temp_csv(rows: Vec<Vec<&str>>) -> TempPath {
    let mut temp_file = NamedTempFile::new().unwrap();
    {
      let mut writer = Writer::from_writer(&mut temp_file);
      for row in rows {
        writer.write_record(row).unwrap();
      }
      writer.flush().unwrap();
    }
    temp_file.into_temp_path()
  }
}
