import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import * as Y from 'yjs';

import {
  CalendarDocumentTemplate,
  useCalendarLayoutSetting,
  useDatabaseContext,
  usePrimaryFieldId,
  usePropertiesSelector,
} from '@/application/database-yjs';
import { useUpdateCalendarDocumentTemplatesDispatch } from '@/application/database-yjs/dispatch';
import { View, ViewLayout, YDoc } from '@/application/types';
import { ReactComponent as DeleteIcon } from '@/assets/icons/delete.svg';
import { ReactComponent as PlusIcon } from '@/assets/icons/plus.svg';
import { useAppHandlers, useAppOutline } from '@/components/app/app.hooks';
import { findView } from '@/components/_shared/outline/utils';
import {
  appendDocumentTodo,
  extractDocumentPreview,
  removeDocumentTodo,
  toggleDocumentTodo,
  updateDocumentTodoText,
} from '@/components/database/calendar/documentPreview';
import FieldDisplay from '@/components/database/components/field/FieldDisplay';
import { Button } from '@/components/ui/button';

function makeTemplateId() {
  return `doc-template-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function flattenViews(views: View[]): View[] {
  return views.flatMap((view) => [view, ...flattenViews(view.children || [])]);
}

function useTemplateDocument(pageId: string) {
  const { loadView } = useDatabaseContext();
  const [doc, setDoc] = useState<YDoc | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let loadedDoc: YDoc | null = null;
    const onUpdate = () => setVersion((prev) => prev + 1);

    setDoc(null);

    if (!pageId || !loadView) return;

    const run = async () => {
      try {
        const loaded = (await loadView(pageId, false)) as YDoc | null;

        if (!loaded) return;

        if (cancelled) return;

        loadedDoc = loaded;
        setDoc(loaded);
        setVersion((prev) => prev + 1);
        loaded.on('update', onUpdate);
      } catch (e) {
        if (!cancelled) setDoc(null);
      }
    };

    void run();

    return () => {
      cancelled = true;
      if (loadedDoc) loadedDoc.off('update', onUpdate);
    };
  }, [loadView, pageId]);

  return { doc, version };
}

function TemplateChecklistEditor({ pageId }: { pageId: string }) {
  const { doc, version } = useTemplateDocument(pageId);
  const [draft, setDraft] = useState('');

  const todos = useMemo(() => {
    void version;
    return extractDocumentPreview(doc).blocks.filter((block) => block.type === 'todo_list');
  }, [doc, version]);

  const handleAdd = () => {
    const text = draft.trim();

    if (!doc || !text) return;
    appendDocumentTodo(doc, text, false);
    setDraft('');
  };

  return (
    <div className='ml-9 rounded-300 border border-border-primary bg-background-primary p-2.5'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <div className='text-xs font-medium text-text-primary'>Checkbox items</div>
        <div className='text-[11px] text-text-tertiary'>Saved as checkboxes in the template page</div>
      </div>

      <div className='mt-2 flex items-center gap-2'>
        <input
          aria-label='New checkbox label'
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              handleAdd();
            }
          }}
          placeholder='Add a checkbox, e.g. Deporte'
          className='h-8 min-w-0 flex-1 rounded-300 border border-border-primary bg-background-primary px-2 text-sm text-text-primary outline-none focus:border-border-theme-thick'
        />
        <Button size='sm' disabled={!doc || !draft.trim()} onClick={handleAdd}>
          <PlusIcon className='h-4 w-4' />
          Add checkbox
        </Button>
      </div>

      {!doc ? (
        <div className='mt-2 text-xs text-text-tertiary'>Loading page content...</div>
      ) : todos.length === 0 ? (
        <div className='mt-2 text-xs text-text-tertiary'>
          No checkboxes yet. Add one above, or open the page to write paragraphs and headings.
        </div>
      ) : (
        <div className='mt-2 flex flex-col gap-1.5'>
          {todos.map((block) => (
            <div key={block.blockId} className='flex items-center gap-2'>
              <input
                type='checkbox'
                checked={Boolean(block.checked)}
                onChange={() => toggleDocumentTodo(doc, block.blockId)}
                className='h-3.5 w-3.5 shrink-0 accent-fill-theme-thick'
              />
              <input
                aria-label='Checkbox label'
                value={block.text}
                onChange={(event) => updateDocumentTodoText(doc, block.blockId, event.target.value)}
                className='h-7 min-w-0 flex-1 rounded-200 border border-transparent bg-transparent px-1.5 text-sm text-text-primary outline-none hover:border-border-primary focus:border-border-theme-thick'
              />
              <Button
                variant='ghost'
                size='icon-sm'
                aria-label='Remove checkbox'
                danger
                onClick={() => removeDocumentTodo(doc, block.blockId)}
              >
                <DeleteIcon />
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function CalendarTemplatesDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const layoutSetting = useCalendarLayoutSetting();
  const updateTemplates = useUpdateCalendarDocumentTemplatesDispatch();
  const outline = useAppOutline();
  const handlers = useAppHandlers();
  const { iidIndex, workspaceId } = useDatabaseContext();
  const primaryFieldId = usePrimaryFieldId();
  const { properties } = usePropertiesSelector();
  const [templates, setTemplates] = useState<CalendarDocumentTemplate[]>([]);
  const [newPageName, setNewPageName] = useState('');
  const [selectedPageId, setSelectedPageId] = useState('');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTemplates(
      layoutSetting.documentTemplates.map((template) => ({
        ...template,
        showProgress: template.showProgress !== false,
        previewFieldIds: template.previewFieldIds || [],
      }))
    );
    setNewPageName('');
    setSelectedPageId('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose, open]);

  const documentPages = useMemo(() => {
    return flattenViews(outline || []).filter((view) => view.layout === ViewLayout.Document);
  }, [outline]);

  const pageMap = useMemo(() => {
    const map = new Map<string, View>();

    documentPages.forEach((page) => map.set(page.view_id, page));
    return map;
  }, [documentPages]);

  const previewProperties = useMemo(
    () => properties.filter((property) => property.id !== primaryFieldId),
    [primaryFieldId, properties]
  );

  if (!open) return null;

  const updateTemplate = (id: string, patch: Partial<CalendarDocumentTemplate>) => {
    setTemplates((prev) => prev.map((template) => (template.id === id ? { ...template, ...patch } : template)));
  };

  const togglePreviewField = (templateId: string, fieldId: string) => {
    setTemplates((prev) =>
      prev.map((template) => {
        if (template.id !== templateId) return template;

        const selected = template.previewFieldIds || [];

        return {
          ...template,
          previewFieldIds: selected.includes(fieldId)
            ? selected.filter((id) => id !== fieldId)
            : [...selected, fieldId],
        };
      })
    );
  };

  const setDefaultTemplate = (id: string, isDefault: boolean) => {
    setTemplates((prev) =>
      prev.map((template) => ({
        ...template,
        defaultForAllDays: isDefault ? template.id === id : template.id === id ? false : template.defaultForAllDays,
      }))
    );
  };

  const removeTemplate = (id: string) => {
    setTemplates((prev) => prev.filter((template) => template.id !== id));
  };

  const linkPage = (pageId: string, name?: string) => {
    if (!pageId) return;
    if (templates.some((template) => template.pageId === pageId)) return;
    const page = pageMap.get(pageId);

    setTemplates((prev) => [
      ...prev,
      {
        id: makeTemplateId(),
        pageId,
        name: name || page?.name || 'Untitled template',
        defaultForAllDays: false,
        showProgress: true,
        previewFieldIds: [],
      },
    ]);
  };

  const handleLinkExisting = () => {
    if (!selectedPageId) return;
    linkPage(selectedPageId);
    setSelectedPageId('');
  };

  const handleCreatePage = async () => {
    if (!handlers.addPage || creating) return;
    const name = newPageName.trim() || 'New template';
    setCreating(true);
    try {
      const databaseView = findView(outline || [], iidIndex);
      const parentId = databaseView?.parent_view_id || iidIndex;
      const pageId = await handlers.addPage(parentId, {
        layout: ViewLayout.Document,
        name,
      });

      linkPage(pageId, name);
      setNewPageName('');
    } finally {
      setCreating(false);
    }
  };

  const handleOpenPage = (pageId: string) => {
    window.open(`/app/${workspaceId}/${pageId}`, '_blank', 'noopener,noreferrer');
  };

  const handleSave = () => {
    updateTemplates(
      templates.map((template) => ({
        ...template,
        name: template.name?.trim() || pageMap.get(template.pageId)?.name || 'Untitled template',
        showProgress: template.showProgress !== false,
        defaultForAllDays: Boolean(template.defaultForAllDays),
        previewFieldIds: template.previewFieldIds || [],
      }))
    );
    onClose();
  };

  return createPortal(
    <div
      className='pointer-events-auto fixed inset-0 z-[220] flex items-center justify-center bg-black/30 p-4'
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        data-testid='calendar-templates-dialog'
        className='pointer-events-auto flex max-h-[88vh] w-full max-w-[760px] flex-col gap-3 rounded-500 border border-border-primary bg-background-primary p-4 text-text-primary shadow-menu'
      >
        <div className='flex items-center justify-between gap-3'>
          <div>
            <div className='text-base font-semibold'>Page templates</div>
            <div className='text-xs text-text-secondary'>
              Templates are normal document pages. Add checkbox items below or open a template page to edit its full content.
            </div>
          </div>
          <Button variant='ghost' size='sm' onClick={onClose}>
            Close
          </Button>
        </div>

        <div className='flex flex-wrap items-end gap-2 rounded-400 border border-border-primary bg-fill-content/40 p-2.5'>
          <label className='flex min-w-[180px] flex-1 flex-col gap-1 text-xs text-text-secondary'>
            <span>New template page</span>
            <input
              aria-label='New template page name'
              value={newPageName}
              onChange={(event) => setNewPageName(event.target.value)}
              placeholder='e.g. Daily Habits, Note...'
              className='h-8 w-full rounded-300 border border-border-primary bg-background-primary px-2 text-sm text-text-primary outline-none focus:border-border-theme-thick'
            />
          </label>
          <Button
            size='sm'
            loading={creating}
            disabled={!handlers.addPage}
            onClick={() => void handleCreatePage()}
          >
            <PlusIcon className='h-4 w-4' />
            Create page
          </Button>
        </div>

        <div className='flex flex-wrap items-end gap-2 rounded-400 border border-border-primary bg-fill-content/40 p-2.5'>
          <label className='flex min-w-[200px] flex-1 flex-col gap-1 text-xs text-text-secondary'>
            <span>Link an existing document as template</span>
            <select
              aria-label='Existing document page'
              value={selectedPageId}
              onChange={(event) => setSelectedPageId(event.target.value)}
              className='h-8 w-full rounded-300 border border-border-primary bg-background-primary px-2 text-sm text-text-primary outline-none focus:border-border-theme-thick'
            >
              <option value=''>Select a page...</option>
              {documentPages.map((page) => (
                <option key={page.view_id} value={page.view_id}>
                  {(page.icon?.ty === 1 ? `${page.icon.value} ` : '') + page.name}
                </option>
              ))}
            </select>
          </label>
          <Button size='sm' variant='outline' disabled={!selectedPageId} onClick={handleLinkExisting}>
            Link page
          </Button>
        </div>

        <div className='flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pr-1'>
          {templates.length === 0 && (
            <div className='rounded-400 border border-dashed border-border-primary p-4 text-center text-sm text-text-secondary'>
              No templates linked yet. The calendar will offer an empty page when adding entries.
            </div>
          )}

          {templates.map((template) => {
            const page = pageMap.get(template.pageId);
            const icon = page?.icon?.ty === 1 ? page.icon.value : '';
            const name = template.name || page?.name || 'Untitled template';
            const selectedPreviewFields = template.previewFieldIds || [];

            return (
              <div
                key={template.id}
                data-testid={`calendar-template-card-${template.pageId}`}
                className='flex flex-col gap-3 rounded-400 border border-border-primary bg-fill-content/40 p-3'
              >
                <div className='flex items-center gap-2'>
                  <span className='flex h-7 w-7 shrink-0 items-center justify-center rounded-200 bg-background-primary text-base'>
                    {icon || '📄'}
                  </span>
                  <div className='min-w-0 flex-1'>
                    <div className='truncate text-sm font-medium text-text-primary'>{name}</div>
                    <div className='truncate text-[11px] text-text-tertiary'>
                      {page?.name || template.pageId}
                    </div>
                  </div>
                  <Button variant='outline' size='sm' onClick={() => handleOpenPage(template.pageId)}>
                    Open page
                  </Button>
                  <Button
                    variant='ghost'
                    size='icon-sm'
                    aria-label='Remove template'
                    danger
                    onClick={() => removeTemplate(template.id)}
                  >
                    <DeleteIcon />
                  </Button>
                </div>

                <div className='flex flex-wrap items-center gap-4 pl-9'>
                  <label className='flex cursor-pointer items-center gap-2 text-sm text-text-primary'>
                    <input
                      type='checkbox'
                      checked={Boolean(template.defaultForAllDays)}
                      onChange={(event) => setDefaultTemplate(template.id, event.target.checked)}
                      className='h-4 w-4 accent-fill-theme-thick'
                    />
                    <span>Show every day by default</span>
                  </label>
                  <label className='flex cursor-pointer items-center gap-2 text-sm text-text-primary'>
                    <input
                      type='checkbox'
                      checked={template.showProgress !== false}
                      onChange={(event) => updateTemplate(template.id, { showProgress: event.target.checked })}
                      className='h-4 w-4 accent-fill-theme-thick'
                    />
                    <span>Show completion ring</span>
                  </label>
                </div>

                <div className='ml-9 rounded-300 border border-border-primary bg-background-primary p-2.5'>
                  <div className='flex flex-wrap items-center justify-between gap-2'>
                    <div className='text-xs font-medium text-text-primary'>Preview properties</div>
                    <div className='text-[11px] text-text-tertiary'>Only for cards created from this template</div>
                  </div>
                  {previewProperties.length === 0 ? (
                    <div className='mt-2 text-xs text-text-tertiary'>No database properties available.</div>
                  ) : (
                    <div className='mt-2 flex flex-wrap gap-x-4 gap-y-2'>
                      {previewProperties.map((property) => (
                        <label
                          key={`${template.id}:${property.id}`}
                          className='flex cursor-pointer items-center gap-1.5 text-xs text-text-primary'
                        >
                          <input
                            type='checkbox'
                            checked={selectedPreviewFields.includes(property.id)}
                            onChange={() => togglePreviewField(template.id, property.id)}
                            className='h-3.5 w-3.5 accent-fill-theme-thick'
                          />
                          <FieldDisplay fieldId={property.id} />
                        </label>
                      ))}
                    </div>
                  )}
                  <div className='mt-2 text-[11px] text-text-tertiary'>
                    Empty pages never show template preview properties.
                  </div>
                </div>

                <TemplateChecklistEditor pageId={template.pageId} />
              </div>
            );
          })}
        </div>

        <div className='flex items-center justify-end gap-2 border-t border-border-primary pt-3'>
          <Button variant='outline' onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={handleSave}>Save templates</Button>
        </div>
      </div>
    </div>,
    document.body
  );
}

export default CalendarTemplatesDialog;
