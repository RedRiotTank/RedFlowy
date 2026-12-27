import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';

import {
  CalendarDocumentTemplate,
  useCalendarLayoutSetting,
  useDatabaseContext,
} from '@/application/database-yjs';
import { useUpdateCalendarDocumentTemplatesDispatch } from '@/application/database-yjs/dispatch';
import { View, ViewLayout } from '@/application/types';
import { ReactComponent as DeleteIcon } from '@/assets/icons/delete.svg';
import { ReactComponent as PlusIcon } from '@/assets/icons/plus.svg';
import { useAppHandlers, useAppOutline } from '@/components/app/app.hooks';
import { findView } from '@/components/_shared/outline/utils';
import { Button } from '@/components/ui/button';

function makeTemplateId() {
  return `doc-template-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function flattenViews(views: View[]): View[] {
  return views.flatMap((view) => [view, ...flattenViews(view.children || [])]);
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
  const [templates, setTemplates] = useState<CalendarDocumentTemplate[]>([]);
  const [newPageName, setNewPageName] = useState('');
  const [selectedPageId, setSelectedPageId] = useState('');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTemplates(
      layoutSetting.documentTemplates.map((template) => ({
        id: template.id,
        pageId: template.pageId,
        name: template.name,
        defaultForAllDays: Boolean(template.defaultForAllDays),
        showProgress: template.showProgress !== false,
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

  if (!open) return null;

  const updateTemplate = (id: string, patch: Partial<CalendarDocumentTemplate>) => {
    setTemplates((prev) => prev.map((template) => (template.id === id ? { ...template, ...patch } : template)));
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
    const nextTemplates = templates.map((template) => ({
      id: template.id,
      pageId: template.pageId,
      name: template.name?.trim() || pageMap.get(template.pageId)?.name || 'Untitled template',
      showProgress: template.showProgress !== false,
      defaultForAllDays: Boolean(template.defaultForAllDays),
    }));

    updateTemplates(nextTemplates);

    nextTemplates.forEach((template) => {
      const page = pageMap.get(template.pageId);

      if (page && page.name !== template.name && handlers.updatePage) {
        void handlers.updatePage(template.pageId, { name: template.name }).catch(() => undefined);
      }
    });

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
        className='pointer-events-auto flex max-h-[88vh] w-full max-w-[680px] flex-col gap-3 rounded-500 border border-border-primary bg-background-primary p-4 text-text-primary shadow-menu'
      >
        <div className='flex items-center justify-between gap-3'>
          <div>
            <div className='text-base font-semibold'>Page templates</div>
            <div className='text-xs text-text-secondary'>
              Templates are normal document pages. Open a template page to edit its text, headings, lists, and checkboxes with the document editor.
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
            const name = template.name || page?.name || '';

            return (
              <div
                key={template.id}
                data-testid={`calendar-template-card-${template.pageId}`}
                className='flex flex-col gap-2 rounded-400 border border-border-primary bg-fill-content/40 p-3'
              >
                <div className='flex items-center gap-2'>
                  <span className='flex h-7 w-7 shrink-0 items-center justify-center rounded-200 bg-background-primary text-base'>
                    {icon || '📄'}
                  </span>
                  <input
                    aria-label='Template name'
                    value={name}
                    onChange={(event) => updateTemplate(template.id, { name: event.target.value })}
                    placeholder='Untitled template'
                    className='h-8 min-w-0 flex-1 rounded-300 border border-border-primary bg-background-primary px-2 text-sm font-medium text-text-primary outline-none focus:border-border-theme-thick'
                  />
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
