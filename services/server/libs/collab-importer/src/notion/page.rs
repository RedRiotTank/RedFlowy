use crate::error::ImporterError;
use crate::imported_collab::{ImportType, ImportedCollab, ImportedCollabInfo};

use collab_database::database::{Database, get_row_document_id};
use collab_database::entity::{FieldType, default_type_option_data_from_type};
use collab_database::fields::select_type_option::{MultiSelectTypeOption, SelectOption, SelectOptionColor, SelectTypeOption, SingleSelectTypeOption};
use collab_database::fields::TypeOptionData;
use collab_database::views::OrderArray;
use collab_database::views::{
  DatabaseLayout, FieldOrder, FieldSettingsByFieldIdMap, FilterMap, GroupSettingMap,
  LayoutSetting, RowOrder, SortMap, ViewBuilder,
};
use collab::preclude::{FillRef, MapPrelim, ReadTxn, ToJson, TransactionMut};
use collab::core::origin::CollabOrigin;
use collab::util::AnyExt;
use collab_database::fields::{FieldSettingsBuilder, FieldVisibility};
use collab_database::template::csv::{CSVResource, CSVTemplate};
use collab_document::blocks::{BlockType, DocumentData, TextDelta, mention_block_data, mention_block_delta};
use collab_document::document::Document;
use collab_document::importer::define::URL_FIELD;
use collab_document::importer::md_importer::{MDImporter, create_image_block};
use collab_entity::CollabType;
use futures::stream::{self, StreamExt};

use crate::notion::file::{NotionDatabaseLayoutHint, NotionFile};
use crate::notion::sidecar::{
  NotionSidecar, SidecarDatabase, SidecarFilter, SidecarGroup, SidecarProperty, SidecarSort, SidecarView,
  sidecar_layout_code,
};
use crate::notion::walk_dir::{extract_delta_link, extract_external_links};
use crate::notion::{CSVRelation, ImportedCollabInfoStream};
use crate::util::{FileId, upload_file_url};
use collab::core::collab::default_client_id;
use collab::preclude::{Any, Map, MapExt, MapRef};
use fancy_regex::Regex;
use collab_database::database_trait::NoPersistenceDatabaseCollabService;
use collab_database::rows::{RowId, new_cell_builder};
use collab_database::template::builder::FileUrlBuilder;
use collab_document::document_data::default_document_data;
use percent_encoding::percent_decode_str;
use serde::Serialize;
use serde_json::json;
use std::collections::{HashMap, HashSet};
use std::fmt::Display;
use std::future::Future;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tokio::fs;
use tracing::error;

#[derive(Debug, Clone)]
pub struct NotionPage {
  pub notion_name: String,
  pub notion_id: Option<String>,
  pub notion_file: NotionFile,
  /// If current notion view is database, then view_id is the inline view id of the database.
  /// If current notion view is document, then view_id is the document id of the document.
  pub view_id: String,
  pub workspace_id: String,
  pub children: Vec<NotionPage>,
  pub external_links: Vec<Vec<ExternalLink>>,
  pub host: String,
  pub is_dir: bool,
  pub csv_relation: CSVRelation,
  pub sidecar: Arc<NotionSidecar>,
}

impl NotionPage {
  pub fn turn_into_space(&mut self) {
    self.is_dir = true;
    self.children.clear();
    self.notion_file = NotionFile::Empty;
    self.external_links.clear();
  }
  /// Returns the number of CSV files in the view and its children.
  pub fn num_of_csv(&self) -> usize {
    self
      .children
      .iter()
      .map(|view| view.num_of_csv())
      .sum::<usize>()
      + if matches!(self.notion_file, NotionFile::CSV { .. }) {
        1
      } else {
        0
      }
  }

  /// Returns the number of markdown files in the view and its children.
  pub fn num_of_markdown(&self) -> usize {
    self
      .children
      .iter()
      .map(|view| view.num_of_markdown())
      .sum::<usize>()
      + if matches!(self.notion_file, NotionFile::Markdown { .. }) {
        1
      } else {
        0
      }
  }

  pub fn get_external_link_notion_view(&self) -> HashMap<String, NotionPage> {
    let mut linked_views = HashMap::new();
    for links in self.external_links.iter() {
      if let Some(link) = links.last() {
        let page = self.csv_relation.get_page(&link.file_name);
        if let Some(page) = page {
          linked_views.insert(link.id.clone(), page);
        } else if let Some(view) = self.get_view(&link.id) {
          linked_views.insert(link.id.clone(), view);
        }
      }
    }
    linked_views
  }

  pub fn get_external_linked_views(&self) -> Vec<NotionPage> {
    self.get_external_link_notion_view().into_values().collect()
  }

  pub fn get_linked_views(&self) -> Vec<NotionPage> {
    let mut linked_views = vec![];
    for link in &self.external_links {
      for external_link in link {
        if let Some(view) = self.get_view(&external_link.id) {
          linked_views.push(view);
        }
      }
    }
    linked_views
  }

  /// Get the view with the given ID.
  /// It will search the view recursively.
  pub fn get_view(&self, id: &str) -> Option<NotionPage> {
    fn search_view(views: &[NotionPage], id: &str) -> Option<NotionPage> {
      for view in views {
        if let Some(notion_id) = &view.notion_id {
          if notion_id == id {
            return Some(view.clone());
          }
        }
        if let Some(child_view) = search_view(&view.children, id) {
          return Some(child_view);
        }
      }
      None
    }

    search_view(&self.children, id)
  }

  fn inline_database_view_ids(&self, external_link_views: &HashMap<String, NotionPage>) -> HashSet<String> {
    let mut view_ids = HashSet::new();
    for links in &self.external_links {
      let Some(link) = links.last() else { continue };
      let Some(view) = external_link_views.get(&link.id) else { continue };
      if !view.notion_file.is_csv() {
        continue;
      }
      // A link whose id differs from the database page id points at a linked database
      // view (exported as a partial CSV), rather than at the database page itself.
      if view.notion_id.as_deref() != Some(link.id.as_str()) {
        view_ids.insert(view.view_id.clone());
      }
    }
    view_ids
  }

  pub async fn as_document(&self) -> Result<(Document, CollabResource), ImporterError> {
    let external_link_views = self.get_external_link_notion_view();
    let inline_database_view_ids = self.inline_database_view_ids(&external_link_views);
    match &self.notion_file {
      NotionFile::Markdown { file_path, .. } => {
        let resource_paths = self.notion_file.upload_files();
        let md_importer = MDImporter::new(None);
        let content = fs::read_to_string(file_path).await?;
        let (content, imported_buttons) = extract_notion_buttons(&content);
        // Database row pages in Notion exports can contain only the H1 title
        // (for example an empty "Nueva Nota"). Stripping the title leaves an
        // empty markdown file; still create a default empty document collab so
        // opening the row works and its body can be edited.
        let mut document_data = if content.trim().is_empty() {
          default_document_data(&self.view_id)
        } else {
          md_importer.import(&self.view_id, content)?
        };
        apply_imported_buttons(&mut document_data, &imported_buttons);
        let mut document = Document::create(&self.view_id, document_data, default_client_id())?;

        let url_builder = |view_id, path| async move {
          let file_id = FileId::from_path(&path).await.ok()?;
          Some(upload_file_url(
            &self.host,
            &self.workspace_id,
            view_id,
            &file_id,
          ))
        };
        let parent_path = file_path.parent().unwrap();
        let valid_delta_resources = self
          .replace_link_views(
            parent_path,
            &mut document,
            &resource_paths,
            external_link_views,
            &url_builder,
          )
          .await;
        let valid_block_resources = self
          .replace_block_resources_recursively(
            parent_path,
            &mut document,
            &resource_paths,
            url_builder,
          )
          .await;

        let all_resources = valid_block_resources
          .into_iter()
          .chain(valid_delta_resources.into_iter())
          .collect::<Vec<_>>();

        let files = all_resources
          .iter()
          .filter_map(|p| p.to_str().map(|s| s.to_string()))
          .collect();

        let resource = CollabResource {
          object_id: self.view_id.clone(),
          files,
        };

        let mut document_data = document.get_document_data()?;
        let mut document_changed =
          convert_inline_database_blocks(&mut document_data, &inline_database_view_ids);
        if let Some(page_meta) = self.sidecar.page_meta_for(self.notion_id.as_deref()) {
          if append_inline_database_blocks(&mut document_data, &page_meta.inline_databases) {
            document_changed = true;
          }
        }
        if document_changed {
          document = Document::create(&self.view_id, document_data, default_client_id())?;
        }

        Ok((document, resource))
      },
      _ => Err(ImporterError::InvalidFileType(format!(
        "File type is not supported for document: {:?}",
        self.notion_file
      ))),
    }
  }

  async fn replace_block_resources_recursively<'a, B, O>(
    &'a self,
    parent_path: &Path,
    document: &mut Document,
    resources: &[PathBuf],
    file_url_builder: B,
  ) -> Vec<PathBuf>
  where
    B: Fn(&'a str, PathBuf) -> O + Send + Sync + 'a,
    O: Future<Output = Option<String>> + Send + 'a,
  {
    let mut document_resources = HashSet::new();
    if let Some(page_id) = document.get_page_id() {
      // Start the recursive processing with the root block (page_id)
      self
        .process_block_and_children(
          parent_path,
          document,
          &page_id,
          resources,
          &file_url_builder,
          &mut document_resources,
        )
        .await;
    }

    document_resources.into_iter().collect()
  }

  #[async_recursion::async_recursion(?Send)]
  async fn process_block_and_children<'a, B, O>(
    &'a self,
    parent_path: &Path,
    document: &mut Document,
    block_id: &str,
    resources: &[PathBuf],
    file_url_builder: &B,
    document_resources: &mut HashSet<PathBuf>,
  ) where
    B: Fn(&'a str, PathBuf) -> O + Send + Sync + 'a,
    O: Future<Output = Option<String>> + Send + 'a,
  {
    // Process the current block
    if let Some((block_type, mut block_data)) = document.get_block_data(block_id) {
      if matches!(block_type, BlockType::Image) {
        if let Some(image_url) = block_data
          .get(URL_FIELD)
          .and_then(|v| v.as_str())
          .and_then(|s| percent_decode_str(s).decode_utf8().ok())
        {
          let full_image_url = parent_path.join(image_url.to_string());
          let pos = resources.iter().position(|r| r == &full_image_url);
          if let Some(pos) = pos {
            if let Some(url) = file_url_builder(&self.view_id, full_image_url).await {
              document_resources.insert(resources[pos].clone());
              block_data.insert(URL_FIELD.to_string(), json!(url));
              if let Err(err) = document.update_block(block_id, block_data) {
                error!(
                  "Failed to update block when trying to replace image. error:{:?}",
                  err
                );
              }
            }
          }
        }
      }
    }

    // Recursively process each child block
    let block_children_ids = document.get_block_children_ids(block_id);
    for child_id in block_children_ids.iter() {
      self
        .process_block_and_children(
          parent_path,
          document,
          child_id,
          resources,
          file_url_builder,
          document_resources,
        )
        .await;
    }
  }

  async fn replace_link_views<'a, 'b, B, O>(
    &'b self,
    parent_path: &Path,
    document: &mut Document,
    resources: &[PathBuf],
    external_link_views: HashMap<String, NotionPage>,
    file_url_builder: &'a B,
  ) -> Vec<PathBuf>
  where
    B: Fn(&'a str, PathBuf) -> O + Send + Sync + 'a,
    O: Future<Output = Option<String>> + Send + 'a,
    'b: 'a,
  {
    let mut delta_resources = HashSet::new();
    if let Some(first_page_id) = document.get_page_id() {
      // Start the recursive processing with the first page's root block
      self
        .process_link_views_recursive(
          parent_path,
          document,
          &first_page_id,
          resources,
          &external_link_views,
          file_url_builder,
          &mut delta_resources,
        )
        .await;
    }

    delta_resources.into_iter().collect()
  }

  #[async_recursion::async_recursion]
  #[allow(clippy::too_many_arguments)]
  async fn process_link_views_recursive<'a, 'b, B, O>(
    &'b self,
    parent_path: &Path,
    document: &mut Document,
    block_id: &str,
    resources: &[PathBuf],
    external_link_views: &HashMap<String, NotionPage>,
    file_url_builder: &'a B,
    delta_resources: &mut HashSet<PathBuf>,
  ) where
    B: Fn(&'a str, PathBuf) -> O + Send + Sync + 'a,
    O: Future<Output = Option<String>> + Send + 'a,
    'b: 'a,
  {
    if let Some((block_type, deltas)) = document.get_block_delta(block_id) {
      let block_deltas_result = self
        .process_block_deltas(
          parent_path,
          document,
          block_id,
          block_type,
          deltas,
          external_link_views,
          resources,
          file_url_builder,
        )
        .await;

      // Collect resources from this block
      delta_resources.extend(block_deltas_result.delta_resources);

      // Update document deltas if new ones are created
      if let Some(new_deltas) = block_deltas_result.new_deltas {
        if let Err(err) = document.set_block_delta(block_id, new_deltas) {
          error!(
            "Failed to set block delta when trying to replace ref link. error: {:?}",
            err
          );
        }
      }

      // Insert new image blocks if any are created
      for image_url in block_deltas_result.new_delta_image_blocks {
        let new_block_id = collab_document::document_data::generate_id();
        let image_block = create_image_block(&new_block_id, image_url, block_id);
        if let Err(err) = document.insert_block(image_block, Some(block_id.to_string())) {
          error!(
            "Failed to insert image block when trying to replace delta link. error: {:?}",
            err
          );
        }
      }
    }

    // Recursively process each child block
    let block_children_ids = document.get_block_children_ids(block_id);
    for child_id in block_children_ids.iter() {
      self
        .process_link_views_recursive(
          parent_path,
          document,
          child_id,
          resources,
          external_link_views,
          file_url_builder,
          delta_resources,
        )
        .await;
    }
  }

  /// Process the deltas for a block, looking for links to replace
  #[allow(clippy::too_many_arguments)]
  async fn process_block_deltas<'a, 'b, B, O>(
    &'b self,
    parent_path: &Path,
    document: &mut Document,
    block_id: &str,
    block_type: BlockType,
    mut deltas: Vec<TextDelta>,
    external_link_views: &HashMap<String, NotionPage>,
    resources: &[PathBuf],
    file_url_builder: &'a B,
  ) -> ProcessBlockDeltaResult
  where
    B: Fn(&'a str, PathBuf) -> O + Send + Sync + 'a,
    O: Future<Output = Option<String>> + Send + 'a,
    'b: 'a,
  {
    let mut is_changed = false;
    let mut new_delta_image_blocks = vec![];
    let mut delta_resources = HashSet::new();
    for delta in deltas.iter_mut() {
      if let TextDelta::Inserted(v, attrs) = delta.clone() {
        // If there are any href in the attrs, we will try to replace with the corresponding view id
        if let Some(attrs) = &attrs {
          if let Some(href_value) = attrs.get("href") {
            let delta_str = href_value.to_string();

            // Replace links in the deltas with the corresponding view IDs
            if let Ok(links) = extract_external_links(&delta_str) {
              for link in &links {
                if let Some(view) = external_link_views.get(&link.id) {
                  if v == link.name {
                    is_changed = true;
                    *delta = mention_block_delta(&view.view_id);
                  }
                }
              }

              self.update_paragraph_block(
                document,
                block_id,
                &block_type,
                &links,
                external_link_views,
              );
            }
          }
        }

        // extract link from insert delta and replace with real image link
        if let Some(delta_link) = extract_delta_link(&v) {
          debug_assert!(attrs.is_none(), "attrs should be None for image link");
          let decoded_link = percent_decode_str(&delta_link.link)
            .decode_utf8_lossy()
            .to_string();
          let full_image_url = parent_path.join(decoded_link);
          let pos = resources.iter().position(|r| r == &full_image_url);
          if let Some(pos) = pos {
            if let Some(url) = file_url_builder(&self.view_id, full_image_url).await {
              delta_resources.insert(resources[pos].clone());

              // replace the inserted image link with empty string
              *delta = TextDelta::Inserted("".to_string(), None);
              // generate a block for given image
              new_delta_image_blocks.push(url);
            }
          }
        }
      }
    }

    let mut result = ProcessBlockDeltaResult {
      delta_resources: delta_resources.into_iter().collect(),
      new_deltas: None,
      new_delta_image_blocks,
    };

    if is_changed {
      result.new_deltas = Some(deltas);
    }

    result
  }

  /// Update the paragraph block if the last link points to an external view
  fn update_paragraph_block(
    &self,
    document: &mut Document,
    block_id: &str,
    block_type: &BlockType,
    links: &[ExternalLink],
    external_link_views: &HashMap<String, NotionPage>,
  ) {
    if let Some(last_link) = links.last() {
      if let Some(view) = external_link_views.get(&last_link.id) {
        if matches!(block_type, BlockType::Paragraph) {
          let data = mention_block_data(&view.view_id, &self.view_id);
          if let Err(err) = document.update_block(block_id, data) {
            error!(
              "Failed to update block when trying to replace ref link. error: {:?}",
              err
            );
          }
        }
      }
    }
  }

  pub async fn as_database(&self) -> Result<DatabaseImportContent, ImporterError> {
    match &self.notion_file {
      NotionFile::CSV {
        file_path,
        view_file_path,
        row_documents,
        ..
      } => {
        let content = fs::read_to_string(file_path).await?;
        let content = content.strip_prefix('\u{feff}').unwrap_or(&content).to_string();
        let files = self
          .notion_file
          .upload_files()
          .iter()
          .filter_map(|p| p.to_str().map(|s| s.to_string()))
          .collect();

        let csv_resource = CSVResource {
          server_url: self.host.clone(),
          workspace_id: self.workspace_id.clone(),
          files,
        };

        // create csv template, we need to set the view id as csv template view id
        let has_sidecar = self.sidecar.database_for(self.notion_id.as_deref()).is_some();
        let mut csv_template =
          CSVTemplate::try_from_reader(content.as_bytes(), !has_sidecar, Some(csv_resource))?;
        csv_template.reset_view_id(self.view_id.clone());
        let database_id = csv_template.database_id.clone();

        let file_url_builder = FileUrlBuilderImpl {
          host: self.host.clone(),
          workspace_id: self.workspace_id.clone(),
        };

        let files = csv_template.resource.as_ref().unwrap().files.clone();
        let database_template = csv_template
          .try_into_database_template(Some(Box::new(file_url_builder)))
          .await?;
        let service = Arc::new(NoPersistenceDatabaseCollabService::new(default_client_id()));
        let mut database =
          Database::create_with_template(database_template, service.clone(), service).await?;
        if let NotionFile::CSV { layout_hint: Some(layout_hint), .. } = &self.notion_file {
          apply_imported_database_layout(&mut database, *layout_hint);
        }
        apply_imported_database_relations(&mut database, &content, file_path.parent(), &self.notion_name);
        apply_imported_view_visibility(&mut database, view_file_path.as_deref());
        if let Some(sidecar_db) = self.sidecar.database_for(self.notion_id.as_deref()) {
          apply_sidecar_database(&mut database, sidecar_db, &self.view_id).await;
        }
        if !self.sidecar.database_for(self.notion_id.as_deref()).is_some_and(|db| !db.views.is_empty()) {
          if let Some(view_id) = database.get_first_database_view_id() {
            let database_name = self.notion_name.clone();

            database.update_database_view(&view_id, |update| {
              update.set_name(database_name);
            });
          }
        }
        let mut row_documents = row_documents.clone();

        if let Some(field) = database.get_primary_field() {
          let view_id = database.get_first_database_view_id().unwrap();
          let row_cells = database
            .get_cells_for_field(&view_id, &field.id, false)
            .await;
          for row_cell in row_cells {
            for row_document in row_documents.iter_mut() {
              if let Some(text) = row_cell.text() {
                if row_document.page.notion_name.trim() == text.trim() {
                  row_document.set_row_document_id(&row_cell.row_id);
                  database
                    .update_row_meta(&row_cell.row_id, |meta| {
                      meta.update_is_document_empty(false);
                    })
                    .await;
                }
              }
            }
          }
        }

        let resource = CollabResource {
          object_id: database_id,
          files,
        };

        Ok(DatabaseImportContent {
          database,
          row_documents,
          resource,
        })
      },
      _ => Err(ImporterError::InvalidFileType(format!(
        "File type is not supported for database: {:?}",
        self.notion_file
      ))),
    }
  }

  #[async_recursion::async_recursion(?Send)]
  pub async fn build_imported_collab(&self) -> Result<Option<ImportedCollabInfo>, ImporterError> {
    let name = self.notion_name.clone();
    match &self.notion_file {
      NotionFile::CSV { .. } => {
        let content = self.as_database().await?;
        let database_id = content.database.get_database_id();
        let mut resources = vec![content.resource];
        let view_ids = content
          .database
          .get_all_views()
          .into_iter()
          .map(|view| view.id)
          .collect::<Vec<_>>();

        let mut imported_collabs = content
          .database
          .encode_database_collabs()
          .await?
          .into_collabs()
          .into_iter()
          .map(|collab_info| ImportedCollab {
            object_id: collab_info.object_id.to_string(),
            collab_type: collab_info.collab_type,
            encoded_collab: collab_info.encoded_collab,
          })
          .collect::<Vec<_>>();

        let mut row_document_ids = vec![];
        for row_document in content.row_documents {
          if let Ok((document, resource)) = row_document.page.as_document().await {
            if let Ok(encoded_collab) = document.encode_collab() {
              resources.push(resource);
              let imported_collab = ImportedCollab {
                object_id: row_document.page.view_id.clone(),
                collab_type: CollabType::Document,
                encoded_collab,
              };
              imported_collabs.push(imported_collab);
              row_document_ids.push(row_document.page.view_id.clone())
            }
          }

          for child in row_document.page.children {
            if let Ok(Some(value)) = child.build_imported_collab().await {
              imported_collabs.extend(value.imported_collabs);
              resources.extend(value.resources);
            }
          }
        }

        Ok(Some(ImportedCollabInfo {
          name,
          imported_collabs,
          resources,
          import_type: ImportType::Database {
            database_id,
            view_ids,
            row_document_ids,
          },
        }))
      },
      NotionFile::Markdown { .. } => {
        let (document, collab_resource) = self.as_document().await?;
        let encoded_collab = document.encode_collab()?;
        let imported_collab = ImportedCollab {
          object_id: self.view_id.clone(),
          collab_type: CollabType::Document,
          encoded_collab,
        };
        Ok(Some(ImportedCollabInfo {
          name,
          imported_collabs: vec![imported_collab],
          resources: vec![collab_resource],
          import_type: ImportType::Document,
        }))
      },
      NotionFile::Empty => {
        let data = default_document_data(&self.view_id);
        let document = Document::create(&self.view_id, data, default_client_id())?;
        let encoded_collab = document.encode_collab()?;
        let imported_collab = ImportedCollab {
          object_id: self.view_id.clone(),
          collab_type: CollabType::Document,
          encoded_collab,
        };
        Ok(Some(ImportedCollabInfo {
          name,
          imported_collabs: vec![imported_collab],
          resources: vec![CollabResource {
            object_id: self.view_id.clone(),
            files: vec![],
          }],
          import_type: ImportType::Document,
        }))
      },
      _ => Ok(None),
    }
  }
}



fn json_to_any(value: &serde_json::Value) -> Any {
  match value {
    serde_json::Value::Null => Any::Null,
    serde_json::Value::Bool(b) => Any::Bool(*b),
    serde_json::Value::Number(n) => {
      if let Some(i) = n.as_i64() {
        Any::BigInt(i)
      } else if let Some(u) = n.as_u64() {
        Any::BigInt(u as i64)
      } else {
        Any::BigInt(n.as_f64().unwrap_or_default() as i64)
      }
    },
    serde_json::Value::String(s) => Any::String(s.clone().into()),
    serde_json::Value::Array(items) => {
      Any::Array(items.iter().map(json_to_any).collect())
    },
    serde_json::Value::Object(map) => {
      let any_map = map
        .iter()
        .map(|(k, v)| (k.clone(), json_to_any(v)))
        .collect::<HashMap<String, Any>>();
      Any::from(any_map)
    },
  }
}

fn field_lookup(database: &Database) -> HashMap<String, String> {
  database
    .get_fields(None)
    .into_iter()
    .map(|field| (field.name.trim().to_lowercase(), field.id.clone()))
    .collect()
}

fn lookup_field_id(lookup: &HashMap<String, String>, name: &str) -> Option<String> {
  lookup.get(&name.trim().to_lowercase()).cloned()
}

fn sidecar_property_field_type(prop: &SidecarProperty) -> FieldType {
  match prop.kind.as_str() {
    "number" => FieldType::Number,
    "date" => FieldType::DateTime,
    "select" | "status" => FieldType::SingleSelect,
    "multi_select" => FieldType::MultiSelect,
    "checkbox" => FieldType::Checkbox,
    "url" => FieldType::URL,
    "relation" => FieldType::Relation,
    "created_time" => FieldType::CreatedTime,
    "last_edited_time" => FieldType::LastEditedTime,
    _ => FieldType::RichText,
  }
}

fn select_option_color(color: &str, index: usize) -> SelectOptionColor {
  match color.trim().to_lowercase().as_str() {
    "purple" => SelectOptionColor::Purple,
    "pink" => SelectOptionColor::Pink,
    "lightpink" | "light_pink" => SelectOptionColor::LightPink,
    "orange" => SelectOptionColor::Orange,
    "yellow" => SelectOptionColor::Yellow,
    "lime" => SelectOptionColor::Lime,
    "green" => SelectOptionColor::Green,
    "aqua" => SelectOptionColor::Aqua,
    "blue" => SelectOptionColor::Blue,
    _ => SelectOptionColor::from(index),
  }
}

fn build_select_options(options: &[crate::notion::sidecar::SidecarOption]) -> Vec<SelectOption> {
  options
    .iter()
    .enumerate()
    .filter(|(_, option)| !option.name.trim().is_empty())
    .map(|(index, option)| SelectOption {
      id: option.name.clone(),
      name: option.name.clone(),
      color: select_option_color(&option.color, index),
    })
    .collect()
}

fn apply_sidecar_properties(database: &mut Database, sidecar_db: &SidecarDatabase) {
  let fields = database.get_fields(None);
  for property in &sidecar_db.properties {
    let Some(field) = fields
      .iter()
      .find(|field| field.name.trim().eq_ignore_ascii_case(property.name.trim()))
    else {
      continue;
    };
    let field_type = sidecar_property_field_type(property);
    let type_option = match field_type {
      FieldType::SingleSelect => {
        let _ = SingleSelectTypeOption;
        let option = SelectTypeOption {
          options: build_select_options(&property.options),
          disable_color: false,
        };
        Some(TypeOptionData::from(SingleSelectTypeOption(option)))
      },
      FieldType::MultiSelect => {
        let option = SelectTypeOption {
          options: build_select_options(&property.options),
          disable_color: false,
        };
        Some(TypeOptionData::from(MultiSelectTypeOption(option)))
      },
      _ => Some(default_type_option_data_from_type(field_type)),
    };

    database.update_field(&field.id, |update| {
      update
        .set_field_type(i64::from(field_type))
        .set_type_option(i64::from(field_type), type_option);
    });
  }
}

fn build_filters(
  filters: &[SidecarFilter],
  lookup: &HashMap<String, String>,
) -> Vec<FilterMap> {
  filters
    .iter()
    .filter_map(|filter| {
      let field_id = lookup_field_id(lookup, &filter.field)?;
      let content = if filter.field_type == "checkbox" {
        String::new()
      } else {
        filter.content.clone()
      };
      Some(HashMap::from([
        ("id".to_string(), Any::String(format!("f:{}", uuid::Uuid::new_v4().simple()).into())),
        ("field_id".to_string(), Any::String(field_id.into())),
        ("condition".to_string(), Any::BigInt(filter.condition)),
        ("content".to_string(), Any::String(content.into())),
        ("filter_type".to_string(), Any::BigInt(0)),
        ("type".to_string(), Any::BigInt(0)),
      ]))
    })
    .collect()
}

fn build_sorts(sorts: &[SidecarSort], lookup: &HashMap<String, String>) -> Vec<SortMap> {
  sorts
    .iter()
    .filter_map(|sort| {
      let field_id = lookup_field_id(lookup, &sort.field)?;
      Some(HashMap::from([
        ("id".to_string(), Any::String(format!("s:{}", uuid::Uuid::new_v4().simple()).into())),
        ("field_id".to_string(), Any::String(field_id.into())),
        ("condition".to_string(), Any::BigInt(sort.condition)),
      ]))
    })
    .collect()
}

fn build_groups(
  group: Option<&SidecarGroup>,
  lookup: &HashMap<String, String>,
) -> Vec<GroupSettingMap> {
  let Some(group) = group else {
    return vec![];
  };
  let Some(field_id) = lookup_field_id(lookup, &group.field) else {
    return vec![];
  };
  let mut columns = vec![Any::from(HashMap::from([
    ("id".to_string(), Any::String(field_id.clone().into())),
    ("visible".to_string(), Any::Bool(!group.hide_empty)),
  ]))];
  for column in &group.columns {
    columns.push(Any::from(HashMap::from([
      ("id".to_string(), Any::String(column.id.clone().into())),
      ("visible".to_string(), Any::Bool(column.visible)),
    ])));
  }

  vec![HashMap::from([
    ("id".to_string(), Any::String(format!("g:{}", &uuid::Uuid::new_v4().simple().to_string()[..8]).into())),
    ("field_id".to_string(), Any::String(field_id.into())),
    ("content".to_string(), Any::String(String::new().into())),
    ("groups".to_string(), Any::Array(columns.into())),
  ])]
}

fn build_field_settings(
  database: &Database,
  view: &SidecarView,
) -> FieldSettingsByFieldIdMap {
  let visible: HashMap<String, (bool, Option<i32>)> = view
    .fields
    .iter()
    .map(|field| {
      (
        field.name.trim().to_lowercase(),
        (field.visible, field.width),
      )
    })
    .collect();
  let mut map = HashMap::new();
  for field in database.get_fields(None) {
    let (is_visible, width) = if field.is_primary {
      (true, visible.get(&field.name.trim().to_lowercase()).and_then(|(_, w)| *w))
    } else if let Some((visible, width)) = visible.get(&field.name.trim().to_lowercase()) {
      (*visible, *width)
    } else {
      (false, None)
    };
    let mut settings: HashMap<String, Any> = HashMap::new();
    settings.insert(
      "visibility".to_string(),
      Any::BigInt(i64::from(if is_visible {
        FieldVisibility::AlwaysShown
      } else {
        FieldVisibility::AlwaysHidden
      })),
    );
    settings.insert("wrap".to_string(), Any::Bool(true));
    if let Some(width) = width {
      settings.insert("width".to_string(), Any::BigInt(width as i64));
    }
    map.insert(field.id.clone(), settings);
  }
  FieldSettingsByFieldIdMap::from(map)
}

fn translate_layout_settings(
  value: &serde_json::Value,
  lookup: &HashMap<String, String>,
) -> serde_json::Value {
  match value {
    serde_json::Value::Object(map) => {
      let mut result = serde_json::Map::new();
      for (key, item) in map {
        let translated = if key == "field_id" {
          if let Some(name) = item.as_str() {
            if let Some(field_id) = lookup_field_id(lookup, name) {
              serde_json::Value::String(field_id)
            } else {
              item.clone()
            }
          } else {
            item.clone()
          }
        } else if key.ends_with("preview_field_ids") {
          if let Some(items) = item.as_array() {
            serde_json::Value::Array(
              items
                .iter()
                .map(|entry| {
                  if let Some(name) = entry.as_str() {
                    if let Some(field_id) = lookup_field_id(lookup, name) {
                      return serde_json::Value::String(field_id);
                    }
                  }
                  entry.clone()
                })
                .collect(),
            )
          } else {
            item.clone()
          }
        } else {
          translate_layout_settings(item, lookup)
        };
        result.insert(key.clone(), translated);
      }
      serde_json::Value::Object(result)
    },
    serde_json::Value::Array(items) => {
      serde_json::Value::Array(items.iter().map(|item| translate_layout_settings(item, lookup)).collect())
    },
    other => other.clone(),
  }
}

fn write_view_layout_settings(
  txn: &mut collab::preclude::TransactionMut,
  view_map: &MapRef,
  sidecar_view: &SidecarView,
  lookup: &HashMap<String, String>,
) {
  if sidecar_view.layout_settings.is_empty() {
    return;
  }
  let settings_map: MapRef = view_map.get_or_init(txn, "layout_settings");
  for (layout_key, layout_value) in &sidecar_view.layout_settings {
    let translated = translate_layout_settings(layout_value, lookup);
    let inner: MapRef = settings_map.get_or_init(txn, layout_key.as_str());
    json_to_any(&translated).fill(txn, &inner).unwrap();
  }
}

async fn apply_sidecar_database(database: &mut Database, sidecar_db: &SidecarDatabase, primary_view_id: &str) {
  if sidecar_db.properties.is_empty() && sidecar_db.views.is_empty() && sidecar_db.date_cells.is_empty() {
    return;
  }
  apply_sidecar_properties(database, sidecar_db);
  let lookup = field_lookup(database);
  if !sidecar_db.views.is_empty() {
    database_id_apply_views(database, sidecar_db, primary_view_id, &lookup);
  }

  if !sidecar_db.date_cells.is_empty() {
    let row_orders = database.get_row_orders_for_view(primary_view_id);
    for date_cell in &sidecar_db.date_cells {
      let Some(order) = row_orders.get(date_cell.row_index) else {
        continue;
      };
      let Some(field_id) = lookup.get(&date_cell.field.trim().to_lowercase()).cloned() else {
        continue;
      };
      let row_id = order.id.clone();
      let start = date_cell.start.clone();
      let end = date_cell.end.clone();
      let include_time = date_cell.include_time;
      database
        .update_row(row_id, |update| {
          update.update_cells(|cells| {
            let mut cell = new_cell_builder(FieldType::DateTime);
            cell.insert("data".to_string(), Any::String(start.into()));
            if let Some(end) = end {
              cell.insert("end_timestamp".to_string(), Any::String(end.into()));
              cell.insert("is_range".to_string(), Any::Bool(true));
            }
            cell.insert("include_time".to_string(), Any::Bool(include_time));
            cells.insert_cell(&field_id, cell);
          });
        })
        .await;
    }
  }
}

fn database_id_apply_views(
  database: &mut Database,
  sidecar_db: &SidecarDatabase,
  primary_view_id: &str,
  lookup: &HashMap<String, String>,
) {
  let field_orders = database.get_all_field_orders();
  let row_orders = {
    let txn = database.collab.transact();
    let Some(views): Option<MapRef> = database.collab.data.get_with_path(&txn, ["database", "views"]) else {
      return;
    };
    let Some(map_ref) = views.get_with_txn::<_, MapRef>(&txn, primary_view_id) else {
      return;
    };
    map_ref
      .get_with_txn::<_, collab::preclude::ArrayRef>(&txn, "row_orders")
      .map(|array_ref| {
        collab_database::views::RowOrderArray::new(array_ref)
          .get_objects_with_txn(&txn)
      })
      .unwrap_or_default()
  };

  let template_view_id = database
    .get_all_views()
    .into_iter()
    .find(|view| view.id == primary_view_id)
    .map(|view| view.id)
    .or_else(|| database.get_all_views().into_iter().next().map(|view| view.id));

  let Some(template_view_id) = template_view_id else {
    return;
  };
  let db_id = database.get_database_id();
  let now = chrono::Utc::now().timestamp();

  for (index, sidecar_view) in sidecar_db.views.iter().enumerate() {
    let layout_code = sidecar_layout_code(&sidecar_view.layout);
    let filters = build_filters(&sidecar_view.filters, lookup);
    let sorts = build_sorts(&sidecar_view.sorts, lookup);
    let groups = build_groups(sidecar_view.group.as_ref(), lookup);
    let field_settings = build_field_settings(database, sidecar_view);
    let view_id = if index == 0 {
      template_view_id.clone()
    } else {
      sidecar_view.id.clone()
    };

    if index == 0 {
      database.update_database_view(&view_id, |update| {
        update
          .set_name(&sidecar_view.name)
          .set_filters(filters)
          .set_sorts(sorts)
          .set_groups(groups)
          .set_field_settings(field_settings);
      });
    } else {
      let data = database.collab.data.clone();
      let mut txn = database.collab.transact_mut();
      let Some(views): Option<MapRef> = data.get_with_path(&txn, ["database", "views"]) else {
        return;
      };
      let view_map: MapRef = views.insert(&mut txn, view_id.as_str(), MapPrelim::default());
      let field_orders = field_orders.clone();
      let row_orders = row_orders.clone();
      ViewBuilder::new(&mut txn, view_map.clone())
        .update(|update| {
          update
            .set_view_id(&view_id)
            .set_database_id(db_id.clone())
            .set_name(&sidecar_view.name)
            .set_layout_type(DatabaseLayout::Grid)
            .set_created_at(now + index as i64)
            .set_modified_at(now + index as i64)
            .set_filters(filters)
            .set_sorts(sorts)
            .set_groups(groups)
            .set_field_settings(field_settings)
            .set_field_orders(field_orders)
            .set_row_orders(row_orders)
            .set_is_inline(false);
        })
        .done();
      view_map.insert(&mut txn, "layout", Any::BigInt(layout_code));
      write_view_layout_settings(&mut txn, &view_map, sidecar_view, lookup);
    }

    if index == 0 {
      let data = database.collab.data.clone();
      let mut txn = database.collab.transact_mut();
      let Some(views): Option<MapRef> = data.get_with_path(&txn, ["database", "views"]) else {
        return;
      };
      if let Some(view_map) = views.get_with_txn::<_, MapRef>(&txn, view_id.as_str()) {
        view_map.insert(&mut txn, "layout", Any::BigInt(layout_code));
        write_view_layout_settings(&mut txn, &view_map, sidecar_view, lookup);
      }
    }
  }

  let data = database.collab.data.clone();
  let mut txn = database.collab.transact_mut();
  if let Some(database_map) = data.get_with_path::<_, _, MapRef>(&txn, ["database"]) {
    let view_order = sidecar_db
      .views
      .iter()
      .enumerate()
      .map(|(index, view)| {
        if index == 0 {
          template_view_id.clone()
        } else {
          view.id.clone()
        }
      })
      .collect::<Vec<_>>();
    database_map.insert(
      &mut txn,
      "view_orders",
      Any::String(serde_json::to_string(&view_order).unwrap_or_default().into()),
    );
  }
}

fn append_inline_database_blocks(document_data: &mut DocumentData, view_ids: &[String]) -> bool {
  if view_ids.is_empty() {
    return false;
  }
  let Some(root) = document_data.blocks.get(&document_data.page_id).cloned() else {
    return false;
  };
  let mut appended = false;
  for view_id in view_ids {
    let block_id = collab_document::document_data::generate_id();
    let children_id = collab_document::document_data::generate_id();
    let block = collab_document::blocks::Block {
      id: block_id.clone(),
      ty: "grid".to_string(),
      parent: document_data.page_id.clone(),
      children: children_id.clone(),
      external_id: None,
      external_type: None,
      data: HashMap::from([("view_id".to_string(), json!(view_id))]),
    };
    document_data.blocks.insert(block_id.clone(), block);
    document_data.meta.children_map.insert(children_id, vec![]);
    document_data
      .meta
      .children_map
      .entry(root.children.clone())
      .or_default()
      .push(block_id);
    appended = true;
  }
  appended
}

/// Replace paragraph blocks that represented Notion linked database views with real inline
/// database blocks referencing the imported database view id.
fn convert_inline_database_blocks(
  document_data: &mut DocumentData,
  inline_database_view_ids: &HashSet<String>,
) -> bool {
  let mut converted = false;
  let mut text_ids_to_remove = Vec::new();
  for (block_id, block) in document_data.blocks.iter_mut() {
    if block.ty != "paragraph" {
      continue;
    }
    let Some(view_id) = block
      .data
      .get("view_id")
      .and_then(|value| value.as_str())
      .map(|value| value.to_string())
    else {
      continue;
    };
    if !inline_database_view_ids.contains(&view_id) {
      continue;
    }

    if let Some(external_id) = block.external_id.take() {
      text_ids_to_remove.push(external_id);
    }
    block.ty = "grid".to_string();
    block.data = HashMap::from([("view_id".to_string(), json!(view_id))]);
    block.external_type = None;
    text_ids_to_remove.push(block_id.clone());
    converted = true;
  }

  if converted {
    if let Some(text_map) = document_data.meta.text_map.as_mut() {
      for text_id in text_ids_to_remove {
        text_map.remove(&text_id);
      }
    }
  }
  converted
}

#[derive(Debug, Clone)]
struct ImportedButton {
  label: String,
  icon: String,
  actions: Vec<serde_json::Value>,
}

fn parse_html_attrs(raw: &str) -> HashMap<String, String> {
  let mut attrs = HashMap::new();
  let re = Regex::new(r#"(?is)([a-zA-Z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))"#).unwrap();
  for caps in re.captures_iter(raw) {
    let Ok(caps) = caps else { continue };
    let Some(name) = caps.get(1) else { continue };
    let value = caps
      .get(2)
      .or_else(|| caps.get(3))
      .or_else(|| caps.get(4))
      .map(|m| m.as_str().to_string())
      .unwrap_or_default();
    attrs.insert(name.as_str().to_lowercase(), value);
  }
  attrs
}

fn strip_html_tags(input: &str) -> String {
  let re = Regex::new(r"(?is)<[^>]+>").unwrap();
  let text = re.replace_all(input, "");
  text
    .replace("&nbsp;", " ")
    .replace("&amp;", "&")
    .replace("&lt;", "<")
    .replace("&gt;", ">")
    .replace("&quot;", "\"")
    .trim()
    .to_string()
}

/// Converts raw HTML `<button ...>Label</button>` elements (for example from
/// HTML-based Notion exports) into RedFlowy button blocks. Attributes:
/// `data-icon`, `data-actions` (JSON), `data-database`, `data-page`,
/// `data-open-mode`.
fn extract_notion_buttons(content: &str) -> (String, Vec<ImportedButton>) {
  let re = Regex::new(r"(?is)<button\b([^>]*)>(.*?)</button>").unwrap();
  let mut buttons = Vec::new();
  let mut out = String::with_capacity(content.len());
  let mut last = 0usize;

  for caps in re.captures_iter(content) {
    let Ok(caps) = caps else { continue };
    let Some(full) = caps.get(0) else { continue };
    let attrs = parse_html_attrs(caps.get(1).map_or("", |m| m.as_str()));
    let label = attrs
      .get("data-label")
      .cloned()
      .filter(|s| !s.trim().is_empty())
      .unwrap_or_else(|| strip_html_tags(caps.get(2).map_or("", |m| m.as_str())));
    let label = if label.is_empty() { "Button".to_string() } else { label };
    let icon = attrs.get("data-icon").cloned().unwrap_or_else(|| "⚡".to_string());
    let open_mode = attrs
      .get("data-open-mode")
      .cloned()
      .unwrap_or_else(|| "none".to_string());

    let actions = if let Some(actions) = attrs.get("data-actions") {
      serde_json::from_str::<Vec<serde_json::Value>>(actions).unwrap_or_default()
    } else if let Some(database) = attrs.get("data-database").filter(|s| !s.trim().is_empty()) {
      vec![json!({
        "id": uuid::Uuid::new_v4().to_string(),
        "type": "create_page",
        "databaseName": database,
        "openMode": open_mode,
      })]
    } else if let Some(page) = attrs.get("data-page").filter(|s| !s.trim().is_empty()) {
      vec![json!({
        "id": uuid::Uuid::new_v4().to_string(),
        "type": "open_page",
        "pageId": page,
        "openMode": if open_mode == "none" { "side_peek" } else { open_mode.as_str() },
      })]
    } else {
      vec![]
    };

    out.push_str(&content[last..full.start()]);
    let token = format!("REDFLOWY_BUTTON_{}", buttons.len());
    out.push_str("\n\n");
    out.push_str(&token);
    out.push_str("\n\n");
    buttons.push(ImportedButton { label, icon, actions });
    last = full.end();
  }

  out.push_str(&content[last..]);
  (out, buttons)
}

fn apply_imported_buttons(document_data: &mut DocumentData, buttons: &[ImportedButton]) {
  if buttons.is_empty() {
    return;
  }
  let mut text_map = document_data.meta.text_map.as_mut();
  for (block_id, block) in document_data.blocks.iter_mut() {
    if block.ty != "paragraph" {
      continue;
    }
    let Some(text_map) = text_map.as_mut() else { continue };
    let Some(delta) = text_map.get(block_id) else { continue };
    let token = delta
      .split("REDFLOWY_BUTTON_")
      .nth(1)
      .and_then(|s| s.split(|c: char| !c.is_ascii_digit()).next())
      .unwrap_or("");
    if token.is_empty() {
      continue;
    }
    let Ok(index) = token.parse::<usize>() else { continue };
    let Some(imported) = buttons.get(index) else { continue };
    block.ty = "button".to_string();
    block.data = HashMap::from([
      ("label".to_string(), json!(imported.label)),
      ("icon".to_string(), json!(imported.icon)),
      ("actions".to_string(), json!(imported.actions)),
    ]);
    block.external_id = None;
    block.external_type = None;
    text_map.remove(block_id);
  }
}

fn is_link_like_relation_header(name: &str) -> bool {
  let lower = name.to_lowercase();
  let tokens: Vec<&str> = lower
    .split(|c: char| !c.is_alphanumeric())
    .filter(|token| !token.is_empty())
    .collect();

  tokens
    .iter()
    .any(|token| matches!(*token, "url" | "link" | "href" | "uri"))
}

fn notion_relation_canonical(name: &str) -> Option<&'static str> {
  let lower = name.to_lowercase();
  let normalized = lower.split_whitespace().collect::<Vec<_>>().join(" ");

  if normalized.contains("bloques de notas") {
    return Some("bloques de notas");
  }

  let tokens: Vec<&str> = lower
    .split(|c: char| !c.is_alphanumeric())
    .filter(|token| !token.is_empty())
    .collect();
  let aliases: &[(&str, &str)] = &[
    ("tarea", "tareas"),
    ("tareas", "tareas"),
    ("task", "tareas"),
    ("tasks", "tareas"),
    ("nota", "notas"),
    ("notas", "notas"),
    ("note", "notas"),
    ("notes", "notas"),
    ("proyecto", "proyectos"),
    ("proyectos", "proyectos"),
    ("project", "proyectos"),
    ("projects", "proyectos"),
    ("referencia", "referencias"),
    ("referencias", "referencias"),
    ("reference", "referencias"),
    ("references", "referencias"),
    ("tema", "temas"),
    ("temas", "temas"),
    ("topic", "temas"),
    ("topics", "temas"),
    ("objetivo", "objetivos"),
    ("objetivos", "objetivos"),
    ("goal", "objetivos"),
    ("goals", "objetivos"),
    ("objective", "objetivos"),
    ("objectives", "objetivos"),
    ("keyresult", "keyresults"),
    ("keyresults", "keyresults"),
    ("area", "areas"),
    ("areas", "areas"),
    ("destacado", "destacados"),
    ("destacados", "destacados"),
    ("highlight", "destacados"),
    ("highlights", "destacados"),
    ("evento", "eventos"),
    ("eventos", "eventos"),
    ("event", "eventos"),
    ("events", "eventos"),
    ("meeting", "eventos"),
    ("meetings", "eventos"),
    ("bloque", "bloques de notas"),
    ("bloques", "bloques de notas"),
    ("block", "bloques de notas"),
    ("blocks", "bloques de notas"),
  ];

  for token in tokens.iter().rev() {
    if let Some((_, canonical)) = aliases.iter().find(|(alias, _)| alias == token) {
      return Some(canonical);
    }
  }
  None
}

fn strip_notion_export_suffix(stem: &str) -> String {
  let mut value = stem.trim();
  if let Some(stripped) = value.strip_suffix("_all") {
    value = stripped;
  }
  if value.len() > 33 {
    let (base, suffix) = value.split_at(value.len() - 33);
    if suffix.starts_with(' ')
      && suffix[1..].chars().all(|c| c.is_ascii_hexdigit())
      && suffix[1..].len() == 32
    {
      return base.to_string();
    }
  }
  value.to_string()
}

fn collect_sibling_relation_targets(parent_dir: Option<&Path>) -> HashSet<&'static str> {
  let mut targets = HashSet::new();
  let Some(parent_dir) = parent_dir else {
    return targets;
  };
  let Ok(entries) = std::fs::read_dir(parent_dir) else {
    return targets;
  };

  for entry in entries.filter_map(Result::ok) {
    let path = entry.path();
    let name = if path.is_dir() {
      path.file_name().and_then(|name| name.to_str()).map(|s| s.to_string())
    } else if matches!(
      path.extension().and_then(|ext| ext.to_str()),
      Some("csv") | Some("md")
    ) {
      path
        .file_stem()
        .and_then(|stem| stem.to_str())
        .map(strip_notion_export_suffix)
    } else {
      None
    };

    if let Some(name) = name {
      if let Some(canonical) = notion_relation_canonical(&name) {
        targets.insert(canonical);
      }
    }
  }

  targets
}

fn looks_like_notion_relation_cell(cell: &str) -> bool {
  let lower = cell.to_lowercase();

  if lower.contains("app.notion.com/p/") || lower.contains("notion.so/") {
    return true;
  }

  lower.contains('(')
    && lower.contains(')')
    && (lower.contains("%20") || lower.contains("bases de datos") || lower.contains(".csv"))
}

fn apply_imported_database_relations(
  database: &mut Database,
  csv_content: &str,
  parent_dir: Option<&Path>,
  current_database_name: &str,
) {
  let mut reader = csv::ReaderBuilder::new()
    .flexible(true)
    .from_reader(csv_content.as_bytes());
  let Ok(headers) = reader.headers().cloned() else {
    return;
  };
  let records: Vec<csv::StringRecord> = reader.records().filter_map(|record| record.ok()).collect();
  let target_names = collect_sibling_relation_targets(parent_dir);
  let mut relation_headers = HashSet::new();

  for (index, header) in headers.iter().enumerate() {
    let header = header.trim();
    if header.is_empty() {
      continue;
    }
    let cells: Vec<&str> = records
      .iter()
      .filter_map(|record| record.get(index))
      .map(str::trim)
      .filter(|cell| !cell.is_empty())
      .take(10)
      .collect();
    let has_relation_links = cells.iter().any(|cell| looks_like_notion_relation_cell(cell));
    let matches_target = !is_link_like_relation_header(header)
      && notion_relation_canonical(header)
        .is_some_and(|canonical| target_names.contains(canonical));

    if has_relation_links || matches_target {
      relation_headers.insert(header.to_lowercase());
    }
  }

  if relation_headers.is_empty() {
    return;
  }

  let relation_field_type = i64::from(FieldType::Relation);
  let current_canonical = notion_relation_canonical(current_database_name);
  let database_id = database.get_database_id();
  let fields = database.get_fields(None);

  for field in fields {
    if field.is_primary || field.field_type == relation_field_type {
      continue;
    }
    let field_name = field.name.trim().to_lowercase();

    if relation_headers.contains(&field_name) {
      let mut type_option = default_type_option_data_from_type(FieldType::Relation);

      if current_canonical.is_some()
        && notion_relation_canonical(field.name.trim()) == current_canonical
      {
        type_option.insert("database_id".to_string(), Any::from(database_id.clone()));
      }

      database.update_field(&field.id, |update| {
        update
          .set_field_type(relation_field_type)
          .set_type_option(relation_field_type, Some(type_option));
      });
    }
  }
}

fn apply_imported_view_visibility(database: &mut Database, view_file_path: Option<&Path>) {
  let Some(view_file_path) = view_file_path else {
    return;
  };
  let Ok(content) = std::fs::read_to_string(view_file_path) else {
    return;
  };
  let content = content.strip_prefix('\u{feff}').unwrap_or(&content);
  let mut reader = csv::ReaderBuilder::new()
    .flexible(true)
    .from_reader(content.as_bytes());
  let Ok(headers) = reader.headers().cloned() else {
    return;
  };
  let visible_headers: HashSet<String> = headers
    .iter()
    .map(|header| header.trim().to_lowercase())
    .filter(|header| !header.is_empty())
    .collect();

  if visible_headers.is_empty() {
    return;
  }

  let Some(view_id) = database.get_first_database_view_id() else {
    return;
  };
  let fields = database.get_fields(None);

  for field in fields {
    if field.is_primary {
      continue;
    }
    if !visible_headers.contains(&field.name.trim().to_lowercase()) {
      let settings = FieldSettingsBuilder::new(&field.id)
        .visibility(FieldVisibility::AlwaysHidden)
        .build();

      database.update_field_settings(&view_id, Some(vec![field.id]), settings);
    }
  }
}

fn apply_imported_database_layout(database: &mut Database, layout_hint: NotionDatabaseLayoutHint) {
  let code = layout_hint.database_layout_code();
  let data = database.collab.data.clone();
  let mut txn = database.collab.transact_mut();
  let Some(views): Option<MapRef> = data.get_with_path(&txn, ["database", "views"]) else {
    return;
  };
  let view_maps: Vec<MapRef> = views
    .iter(&txn)
    .filter_map(|(_, value)| value.cast::<MapRef>().ok())
    .collect();
  for view in view_maps {
    view.insert(&mut txn, "layout", Any::BigInt(code));
  }
}

pub async fn build_imported_collab_recursively<'a>(
  notion_page: NotionPage,
) -> ImportedCollabInfoStream<'a> {
  let imported_collab_info = notion_page.build_imported_collab().await;
  let initial_stream: ImportedCollabInfoStream = match imported_collab_info {
    Ok(Some(info)) => Box::pin(stream::once(async { info })),
    Ok(None) => Box::pin(stream::empty()),
    Err(_) => Box::pin(stream::empty()),
  };

  let child_streams = notion_page
    .children
    .into_iter()
    .map(|child| async move { build_imported_collab_recursively(child).await });

  let child_stream = stream::iter(child_streams)
    .then(|stream_future| stream_future)
    .flatten();

  Box::pin(initial_stream.chain(child_stream))
}

pub struct ProcessBlockDeltaResult {
  pub delta_resources: Vec<PathBuf>,
  pub new_deltas: Option<Vec<TextDelta>>,
  pub new_delta_image_blocks: Vec<String>,
}

#[derive(Debug, Default, Clone, Eq, PartialEq, Serialize)]
pub struct ExternalLink {
  pub id: String,
  pub name: String,
  pub link_type: ExternalLinkType,
  pub file_name: String,
}

#[derive(Debug, Default, Clone, Eq, PartialEq, Serialize)]
pub enum ExternalLinkType {
  #[default]
  Unknown,
  CSV,
  Markdown,
}

#[derive(Debug, Clone)]
pub struct CollabResource {
  pub object_id: String,
  pub files: Vec<String>,
}

struct FileUrlBuilderImpl {
  host: String,
  workspace_id: String,
}

#[async_trait::async_trait]
impl FileUrlBuilder for FileUrlBuilderImpl {
  async fn build(&self, database_id: &str, path: &Path) -> Option<String> {
    let file_id = FileId::from_path(&path.to_path_buf()).await.ok()?;
    Some(upload_file_url(
      &self.host,
      &self.workspace_id,
      database_id,
      &file_id,
    ))
  }
}

#[derive(Debug, Clone)]
pub struct ImportedRowDocument {
  pub page: NotionPage,
}

impl ImportedRowDocument {
  fn set_row_document_id(&mut self, row_id: &RowId) {
    let document_id = get_row_document_id(row_id).unwrap();
    self.page.view_id = document_id;
  }
}

impl Display for ImportedRowDocument {
  fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
    write!(f, "{}", self.page.notion_name)
  }
}

pub struct DatabaseImportContent {
  pub database: Database,
  pub row_documents: Vec<ImportedRowDocument>,
  pub resource: CollabResource,
}



#[cfg(test)]
mod notion_relation_tests {
  use super::*;

  #[test]
  fn test_relation_canonical_names() {
    assert_eq!(notion_relation_canonical("Notas"), Some("notas"));
    assert_eq!(notion_relation_canonical("Sub-Task"), Some("tareas"));
    assert_eq!(notion_relation_canonical("Evento"), Some("eventos"));
    assert_eq!(notion_relation_canonical("Bloques de notas"), Some("bloques de notas"));
    assert_eq!(notion_relation_canonical("Proyectos relacionados"), Some("proyectos"));
    assert!(is_link_like_relation_header("Meeting Link"));
    assert!(!is_link_like_relation_header("Notas"));
  }

  #[test]
  fn test_relation_cell_shapes() {
    assert!(looks_like_notion_relation_cell(
      "Untitled (https://app.notion.com/p/8e8ef0a91c7c474dbeb8b0ab3308aca2?pvs=21)"
    ));
    assert!(looks_like_notion_relation_cell(
      "X (Adri%C3%A0%20-%20Segundo%20Cerebro/Bases%20de%20datos/Temas/X%2043382dc5)"
    ));
    assert!(!looks_like_notion_relation_cell("Plain text value"));
  }
}

#[cfg(test)]
mod inline_database_tests {
  use super::*;
  use collab_document::blocks::{Block, DocumentMeta};

  fn paragraph_block(id: &str, data: HashMap<String, serde_json::Value>) -> Block {
    Block {
      id: id.to_string(),
      ty: "paragraph".to_string(),
      parent: "root".to_string(),
      children: "empty".to_string(),
      external_id: Some(id.to_string()),
      external_type: Some("text".to_string()),
      data,
    }
  }

  #[test]
  fn converts_only_linked_database_view_paragraphs() {
    let mut blocks = HashMap::new();
    blocks.insert(
      "db".to_string(),
      paragraph_block(
        "db",
        HashMap::from([
          ("view_id".to_string(), json!("database-view")),
          ("parent_id".to_string(), json!("page")),
        ]),
      ),
    );
    blocks.insert(
      "page".to_string(),
      paragraph_block(
        "page",
        HashMap::from([
          ("view_id".to_string(), json!("document-page")),
          ("parent_id".to_string(), json!("page")),
        ]),
      ),
    );
    let mut document_data = DocumentData {
      page_id: "page".to_string(),
      blocks,
      meta: DocumentMeta {
        children_map: HashMap::new(),
        text_map: Some(HashMap::from([
          ("db".to_string(), "$".to_string()),
          ("page".to_string(), "$".to_string()),
        ])),
      },
    };

    let inline_views = HashSet::from(["database-view".to_string()]);
    assert!(convert_inline_database_blocks(&mut document_data, &inline_views));

    let db = document_data.blocks.get("db").unwrap();
    assert_eq!(db.ty, "grid");
    assert_eq!(db.data.get("view_id").and_then(|v| v.as_str()), Some("database-view"));
    assert!(!db.data.contains_key("parent_id"));
    assert!(db.external_id.is_none());
    assert!(db.external_type.is_none());

    let page = document_data.blocks.get("page").unwrap();
    assert_eq!(page.ty, "paragraph");
    assert!(page.data.contains_key("view_id"));

    let text_map = document_data.meta.text_map.as_ref().unwrap();
    assert!(!text_map.contains_key("db"));
    assert!(text_map.contains_key("page"));
  }
}
