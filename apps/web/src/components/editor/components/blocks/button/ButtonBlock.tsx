import { Element } from 'slate';
import { forwardRef, memo, useCallback, useEffect, useMemo, useState } from 'react';
import { useReadOnly, useSlateStatic } from 'slate-react';
import { nanoid } from 'nanoid';
import { v4 as uuidv4 } from 'uuid';
import * as Y from 'yjs';

import { YjsEditor } from '@/application/slate-yjs';
import { CustomEditor } from '@/application/slate-yjs/command';
import { initialDatabaseRow } from '@/application/database-yjs/row';
import { FieldType, RowMetaKey } from '@/application/database-yjs/database.type';
import { generateRowMeta, getMetaJSON } from '@/application/database-yjs/row_meta';
import { cloneYValue } from '@/application/database-yjs/viewClone';
import { getRowDocumentId } from '@/components/database/calendar/documentPreview';
import {
  ButtonAction,
  ButtonBlockData,
  ButtonOpenMode,
  View,
  ViewLayout,
  YDatabase,
  YDatabaseView,
  YjsDatabaseKey,
  YjsEditorKey,
  YSharedRoot,
} from '@/application/types';
import { ReactComponent as SettingsIcon } from '@/assets/icons/settings.svg';
import { ReactComponent as DeleteIcon } from '@/assets/icons/delete.svg';
import { ReactComponent as DuplicateIcon } from '@/assets/icons/duplicate.svg';
import { ReactComponent as CopyIcon } from '@/assets/icons/copy.svg';
import { ReactComponent as CloseIcon } from '@/assets/icons/close.svg';
import { ReactComponent as PlusIcon } from '@/assets/icons/plus.svg';
import { ReactComponent as LinkArrowIcon } from '@/assets/icons/link_arrow.svg';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { EditorElementProps, ButtonNode } from '@/components/editor/editor.type';
import { useEditorContext } from '@/components/editor/EditorContext';
import { findView } from '@/components/_shared/outline/utils';
import { notify } from '@/components/_shared/notify';
import { AppContextMenu, AppContextMenuEntry, AppContextMenuPosition } from '@/components/_shared/context-menu/AppContextMenu';
import { copyTextToClipboard } from '@/utils/copy';
import { cn } from '@/lib/utils';

const OPEN_MODE_LABELS: Record<ButtonOpenMode, string> = {
  none: 'Nothing',
  side_peek: 'Side peek',
  full_page: 'Full page',
};

const BUTTON_ICON_PRESETS = ['✅', '📝', '📁', '🔖', '🔗', '📌', '⚡', '⭐', '📅', '💡'];

function collectViews(views: View[] | undefined): View[] {
  if (!views) return [];
  const out: View[] = [];
  const walk = (items: View[], parentLayout?: ViewLayout) => {
    for (const item of items) {
      out.push(item);
      walk(item.children || [], item.layout);
      void parentLayout;
    }
  };
  walk(views);
  return out;
}

function isDatabaseLayout(layout: ViewLayout) {
  return [ViewLayout.Grid, ViewLayout.Board, ViewLayout.Calendar].includes(layout);
}

function createDefaultAction(type: ButtonAction['type']): ButtonAction {
  if (type === 'create_page') {
    return {
      id: nanoid(6),
      type,
      databaseViewId: undefined,
      openMode: 'none',
    };
  }
  if (type === 'open_page') {
    return {
      id: nanoid(6),
      type,
      pageId: undefined,
      openMode: 'side_peek',
    };
  }
  return {
    id: nanoid(6),
    type,
    url: '',
  };
}

function getPrimaryFieldId(database: YDatabase): string | undefined {
  const fields = database.get(YjsDatabaseKey.fields);

  if (!fields) return undefined;
  for (const [fieldId, field] of fields.entries()) {
    if (field.get(YjsDatabaseKey.is_primary)) return fieldId;
  }
  return fields.keys().next().value;
}

function resolveFieldId(database: YDatabase, key: string): string | undefined {
  const fields = database.get(YjsDatabaseKey.fields);

  if (!fields) return undefined;
  if (fields.has(key)) return key;
  const normalized = key.trim().toLowerCase();

  for (const [fieldId, field] of fields.entries()) {
    if (String(field.get(YjsDatabaseKey.name) || '').trim().toLowerCase() === normalized) {
      return fieldId;
    }
  }
  return undefined;
}

function waitForDatabase(doc: Awaited<ReturnType<NonNullable<ReturnType<typeof useEditorContext>['loadView']>>>) {
  const sharedRoot = doc.getMap(YjsEditorKey.data_section) as YSharedRoot;
  const existing = sharedRoot.get(YjsEditorKey.database) as YDatabase | undefined;

  if (existing) return Promise.resolve(existing);

  return new Promise<YDatabase>((resolve, reject) => {
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      sharedRoot.unobserveDeep(observe);
      fn();
    };
    const observe = () => {
      const database = sharedRoot.get(YjsEditorKey.database) as YDatabase | undefined;

      if (database) finish(() => resolve(database));
    };
    const timeout = window.setTimeout(() => {
      finish(() => reject(new Error('Database not found.')));
    }, 8000);

    sharedRoot.observeDeep(observe);
    observe();
  });
}

async function createPageInDatabase(
  context: ReturnType<typeof useEditorContext>,
  action: ButtonAction
): Promise<{ viewId: string; rowId: string } | null> {
  const databaseViewId = action.databaseViewId;

  if (!databaseViewId || !context.loadView || !context.createRowDoc) {
    throw new Error('Choose a database for this button action first.');
  }

  const databaseDoc = await context.loadView(databaseViewId);

  if (!databaseDoc) throw new Error('Database not found.');
  const database = await waitForDatabase(databaseDoc);

  const views = database.get(YjsDatabaseKey.views);

  if (!views || views.size === 0) throw new Error('Database has no views.');

  const databaseId = String(database.get(YjsDatabaseKey.id) || databaseDoc.guid);
  const targetViewId = views.has(databaseViewId) ? databaseViewId : views.keys().next().value!;
  const rowId = uuidv4();
  const templateRowId = action.templateRowId || '';
  const templateDocumentId = templateRowId ? getRowDocumentId(templateRowId) : '';
  const templateRowDoc = templateRowId
    ? await context.createRowDoc(`${databaseId}_rows_${templateRowId}`).catch(() => null)
    : null;
  const rowDoc = await context.createRowDoc(`${databaseId}_rows_${rowId}`);
  const primaryFieldId = getPrimaryFieldId(database);

  const setCellValue = (cells: Y.Map<unknown>, fieldId: string, value: string) => {
    const field = database.get(YjsDatabaseKey.fields)?.get(fieldId);
    const fieldType = Number(field?.get(YjsDatabaseKey.type)) as FieldType;
    const existing = cells.get(fieldId) as Y.Map<unknown> | undefined;
    const now = String(Math.floor(Date.now() / 1000));

    if (existing) {
      existing.set(YjsDatabaseKey.data, value);
      existing.set(YjsDatabaseKey.field_type, fieldType);
      existing.set(YjsDatabaseKey.last_modified, now);
      return;
    }

    const cell = new Y.Map<unknown>();

    cell.set(YjsDatabaseKey.created_at, now);
    cell.set(YjsDatabaseKey.last_modified, now);
    cell.set(YjsDatabaseKey.field_type, fieldType);
    cell.set(YjsDatabaseKey.data, value);
    cells.set(fieldId, cell);
  };

  rowDoc.transact(() => {
    initialDatabaseRow(rowId, databaseId, rowDoc);
    const rowSharedRoot = rowDoc.getMap(YjsEditorKey.data_section) as YSharedRoot;
    const row = rowSharedRoot.get(YjsEditorKey.database_row);
    const cells = row?.get(YjsDatabaseKey.cells) as Y.Map<unknown> | undefined;
    const rowMeta = rowSharedRoot.get(YjsEditorKey.meta);

    if (!row || !cells) return;

    if (templateRowDoc) {
      const templateRoot = templateRowDoc.getMap(YjsEditorKey.data_section) as YSharedRoot;
      const templateRow = templateRoot.get(YjsEditorKey.database_row);
      const templateCells = templateRow?.get(YjsDatabaseKey.cells) as Y.Map<Y.Map<unknown>> | undefined;
      const templateMeta = templateRoot.get(YjsEditorKey.meta);

      templateCells?.forEach((cell, fieldId) => {
        const copied = new Y.Map<unknown>();

        cell.forEach((value, key) => {
          copied.set(key, cloneYValue(value));
        });
        cells.set(fieldId, copied);
      });

      if (templateMeta && rowMeta) {
        const meta = getMetaJSON(templateRowId, templateMeta);
        const newMeta = generateRowMeta(rowId, {
          [RowMetaKey.IconId]: meta.icon || null,
          [RowMetaKey.CoverId]: meta.cover ? JSON.stringify(meta.cover) : null,
        });

        Object.keys(newMeta).forEach((key) => {
          const value = newMeta[key];

          if (value !== undefined) rowMeta.set(key, value);
        });
      }
    }

    if (templateDocumentId && rowMeta) {
      rowMeta.set('row_template_document_id', templateDocumentId);
    }

    const values: Record<string, string> = { ...(action.properties || {}) };

    if (primaryFieldId && action.title && !values[primaryFieldId]) {
      values[primaryFieldId] = action.title;
    }

    Object.entries(values).forEach(([key, value]) => {
      const fieldId = resolveFieldId(database, key);

      if (!fieldId) return;
      setCellValue(cells, fieldId, value);
    });
  });

  // Add the row to every view in the database.
  databaseDoc.transact(() => {
    views.forEach((view: YDatabaseView) => {
      const rowOrders = view?.get(YjsDatabaseKey.row_orders);

      if (rowOrders) {
        rowOrders.push([{ id: rowId, height: 36 }]);
      }
    });
  });

  return { viewId: targetViewId, rowId };
}

function ButtonTemplateRowSelect({
  databaseViewId,
  value,
  onChange,
}: {
  databaseViewId?: string;
  value?: string;
  onChange: (value: string | undefined) => void;
}) {
  const context = useEditorContext();
  const [rows, setRows] = useState<{ id: string; title: string }[]>([]);

  useEffect(() => {
    let cancelled = false;

    if (!databaseViewId || !context.loadView || !context.createRowDoc) {
      setRows([]);
      return;
    }

    void (async () => {
      try {
        const doc = await context.loadView!(databaseViewId);

        if (!doc || cancelled) return;
        const database = doc.getMap(YjsEditorKey.data_section).get(YjsEditorKey.database) as YDatabase;

        if (!database) return;
        const databaseId = String(database.get(YjsDatabaseKey.id) || doc.guid);
        const primaryFieldId = getPrimaryFieldId(database);
        const views = database.get(YjsDatabaseKey.views);
        const view = views?.get(databaseViewId) || views?.values().next().value;

        if (!view || !primaryFieldId) return;
        const rowIds = (view.get(YjsDatabaseKey.row_orders)?.toArray?.() || []).map(
          (item: { id: string }) => item.id
        );
        const nextRows: { id: string; title: string }[] = [];

        for (const rowId of rowIds) {
          if (cancelled) break;
          try {
            const rowDoc = await context.createRowDoc!(`${databaseId}_rows_${rowId}`);
            const root = rowDoc.getMap(YjsEditorKey.data_section) as YSharedRoot;
            const row = root.get(YjsEditorKey.database_row);
            const cell = row?.get(YjsDatabaseKey.cells)?.get(primaryFieldId);
            const title = cell?.get(YjsDatabaseKey.data);

            nextRows.push({ id: rowId, title: String(title || 'Untitled') });
          } catch (e) {
            // ignore unreadable row previews
          }
        }

        if (!cancelled) setRows(nextRows);
      } catch (e) {
        if (!cancelled) setRows([]);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [context, databaseViewId]);

  if (!databaseViewId) return null;

  return (
    <div className='flex flex-wrap items-center gap-1.5'>
      <span className='text-text-secondary'>Template</span>
      <select
        value={value || ''}
        onChange={(e) => onChange(e.target.value || undefined)}
        className='h-7 max-w-[220px] rounded-300 border border-border-primary bg-background-primary px-1.5 text-xs text-text-primary outline-none'
      >
        <option value=''>Blank page</option>
        {rows.map((row) => (
          <option key={row.id} value={row.id}>
            {row.title}
          </option>
        ))}
      </select>
    </div>
  );
}

function ButtonBlockComponent(
  { node, children, ...attributes }: EditorElementProps<ButtonNode>,
  ref: React.ForwardedRef<HTMLDivElement>
) {
  const editor = useSlateStatic() as YjsEditor;
  const readOnly = useReadOnly() || editor.isElementReadOnly(node as unknown as Element);
  const context = useEditorContext();
  const [open, setOpen] = useState(false);
  const [availableViews, setAvailableViews] = useState<View[]>([]);
  const [databaseRelations, setDatabaseRelations] = useState<Record<string, string>>({});

  const data = (node.data || {}) as ButtonBlockData;
  const [label, setLabel] = useState(data.label || 'New button');
  const [icon, setIcon] = useState(data.icon || '⚡');
  const [actions, setActions] = useState<ButtonAction[]>(data.actions || []);
  const [executing, setExecuting] = useState(false);
  const [contextMenuPosition, setContextMenuPosition] = useState<AppContextMenuPosition | null>(null);

  useEffect(() => {
    setLabel((data.label as string) || 'New button');
    setIcon((data.icon as string) || '⚡');
    setActions((data.actions as ButtonAction[]) || []);
  }, [data.label, data.icon, data.actions]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void (async () => {
      try {
        const views = await context.loadViews?.();

        if (!cancelled && views) setAvailableViews(collectViews(views));
      } catch {
        // ignore
      }
      try {
        const relations = await context.loadDatabaseRelations?.();

        if (!cancelled && relations) setDatabaseRelations(relations);
      } catch {
        // ignore
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, context]);

  const persist = useCallback(
    (next: Partial<ButtonBlockData>) => {
      CustomEditor.setBlockData(editor, node.blockId, next as Record<string, unknown>);
    },
    [editor, node.blockId]
  );

  const updateLabel = useCallback(
    (next: string) => {
      setLabel(next);
      persist({ label: next, icon, actions });
    },
    [actions, icon, persist]
  );

  const updateIcon = useCallback(
    (next: string) => {
      setIcon(next);
      persist({ label, icon: next, actions });
    },
    [actions, label, persist]
  );

  const updateActions = useCallback(
    (nextActions: ButtonAction[]) => {
      setActions(nextActions);
      persist({ label, icon, actions: nextActions });
    },
    [icon, label, persist]
  );

  const updateAction = useCallback(
    (id: string, patch: Partial<ButtonAction>) => {
      updateActions(actions.map((action) => (action.id === id ? { ...action, ...patch } : action)));
    },
    [actions, updateActions]
  );

  const removeAction = useCallback(
    (id: string) => {
      updateActions(actions.filter((action) => action.id !== id));
    },
    [actions, updateActions]
  );

  const databaseOptions = useMemo(() => {
    const fromRelations = Object.entries(databaseRelations)
      .map(([, viewId]) => findView(availableViews, viewId))
      .filter((view): view is View => Boolean(view))
      .map((view) => ({ label: view.name || 'Untitled', viewId: view.view_id }));

    if (fromRelations.length > 0) {
      const seen = new Set<string>();
      return fromRelations.filter((item) => {
        if (seen.has(item.viewId)) return false;
        seen.add(item.viewId);
        return true;
      });
    }

    const seenNames = new Set<string>();
    return availableViews
      .filter((view) => isDatabaseLayout(view.layout))
      .filter((view) => {
        const key = `${view.name}-${view.layout}`;
        if (seenNames.has(key)) return false;
        seenNames.add(key);
        return true;
      })
      .map((view) => ({ label: view.name || 'Untitled', viewId: view.view_id }));
  }, [availableViews, databaseRelations]);

  const pageOptions = useMemo(() => {
    return availableViews
      .filter((view) => view.layout === ViewLayout.Document && !view.extra?.is_space)
      .map((view) => ({ label: view.name || 'Untitled', viewId: view.view_id }));
  }, [availableViews]);

  const executeButton = useCallback(async () => {
    if (executing) return;
    setExecuting(true);
    try {
      for (const rawAction of actions) {
        let action = rawAction;

        if (action.type === 'create_page' && !action.databaseViewId && action.databaseName) {
          const match = databaseOptions.find(
            (option) => option.label.trim().toLowerCase() === action.databaseName?.trim().toLowerCase()
          );

          if (match) action = { ...action, databaseViewId: match.viewId };
        }
        if (action.type === 'create_page') {
          const created = await createPageInDatabase(context, action);

          if (created) {
            const mode = action.openMode || 'none';

            if (mode === 'full_page' || mode === 'side_peek') {
              await context.navigateToView?.(action.databaseViewId || created.viewId, created.rowId);
            }
          }
        } else if (action.type === 'open_page' && action.pageId) {
          if (action.openMode === 'full_page') {
            await context.navigateToView?.(action.pageId);
          } else {
            context.openPageModal?.(action.pageId);
          }
        } else if (action.type === 'open_link' && action.url) {
          window.open(action.url, '_blank', 'noopener,noreferrer');
        }
      }
    } catch (e) {
      notify.error(e instanceof Error ? e.message : String(e));
    } finally {
      setExecuting(false);
    }
  }, [actions, context, databaseOptions, executing, label]);

  const contextMenuItems = useMemo<AppContextMenuEntry[]>(() => {
    return [
      {
        key: 'run',
        label: 'Run button',
        icon: <LinkArrowIcon />,
        disabled: readOnly || executing || actions.length === 0,
        loading: executing,
        onSelect: executeButton,
      },
      {
        key: 'configure',
        label: 'Configure button',
        icon: <SettingsIcon />,
        disabled: readOnly,
        onSelect: () => setOpen(true),
      },
      {
        type: 'separator',
        key: 'separator-button-edit',
      },
      {
        key: 'duplicate',
        label: 'Duplicate button',
        icon: <DuplicateIcon />,
        disabled: readOnly,
        onSelect: () => {
          CustomEditor.duplicateBlock(editor, node.blockId);
        },
      },
      {
        key: 'copy-link',
        label: 'Copy link to button',
        icon: <CopyIcon />,
        onSelect: async () => {
          const url = new URL(window.location.href);

          url.searchParams.set('blockId', node.blockId);
          await copyTextToClipboard(url.toString());
          notify.success('Link copied to clipboard');
        },
      },
      {
        type: 'separator',
        key: 'separator-button-delete',
      },
      {
        key: 'delete',
        label: 'Delete button',
        icon: <DeleteIcon />,
        destructive: true,
        disabled: readOnly,
        onSelect: () => {
          CustomEditor.deleteBlock(editor, node.blockId);
        },
      },
    ];
  }, [actions.length, editor, executing, node.blockId, readOnly, executeButton]);

  return (
    <div
      {...attributes}
      ref={ref}
      data-button-block={node.blockId}
      className={cn('relative my-1.5 flex w-fit max-w-full flex-col', attributes.className)}
      contentEditable={false}
      onContextMenuCapture={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setContextMenuPosition({ x: event.clientX, y: event.clientY });
      }}
    >
      <div className='pointer-events-none absolute h-0 w-0 overflow-hidden opacity-0'>{children}</div>
      <div className='group/button relative inline-flex w-fit max-w-full items-center'>
        <Popover open={open} onOpenChange={setOpen}>
          <button
            type='button'
            disabled={readOnly || executing}
            onClick={(e) => {
              e.stopPropagation();
              void executeButton();
            }}
            className={cn(
              'inline-flex h-9 max-w-full items-center gap-2 rounded-md border border-border-primary bg-background-primary px-3 text-sm font-medium text-text-primary shadow-sm transition-colors',
              'hover:border-border-primary-hover hover:bg-fill-content-hover active:scale-[0.99]',
              (readOnly || executing) && 'cursor-default opacity-80'
            )}
          >
            {icon && <span className='text-base leading-none'>{icon}</span>}
            <span className='max-w-[260px] truncate'>{label || 'Button'}</span>
          </button>
          {!readOnly && (
            <PopoverTrigger asChild>
              <button
                type='button'
                aria-label='Configure button'
                title='Configure button'
                onClick={(e) => e.stopPropagation()}
                className={cn(
                  'ml-1.5 flex h-7 w-7 items-center justify-center rounded-md text-icon-secondary transition-opacity hover:bg-fill-content-hover hover:text-icon-primary',
                  open ? 'opacity-100' : 'opacity-0 group-hover/button:opacity-100 focus-visible:opacity-100'
                )}
              >
                <SettingsIcon className='h-5 w-5' />
              </button>
            </PopoverTrigger>
          )}
          <PopoverContent
            side='bottom'
            align='start'
            sideOffset={6}
            className='z-[150] w-[420px] max-w-[calc(100vw-32px)] p-0'
            onOpenAutoFocus={(e) => e.preventDefault()}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className='flex flex-col gap-4 p-4 text-sm text-text-primary'>
              <div className='flex items-center gap-2'>
                <div className='flex h-10 w-12 shrink-0 items-center justify-center rounded-md border border-border-primary bg-fill-content'>
                  <input
                    value={icon}
                    onChange={(e) => updateIcon(e.target.value)}
                    aria-label='Button icon'
                    className='h-6 w-8 bg-transparent text-center text-lg outline-none'
                    maxLength={8}
                  />
                </div>
                <Input
                  value={label}
                  onChange={(e) => updateLabel(e.target.value)}
                  placeholder='Button label'
                  aria-label='Button label'
                  className='h-10 flex-1'
                />
              </div>

              <div className='flex flex-wrap items-center gap-1.5'>
                {BUTTON_ICON_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type='button'
                    onClick={() => updateIcon(preset)}
                    className={cn(
                      'flex h-7 w-7 items-center justify-center rounded-300 text-base hover:bg-fill-content-hover',
                      icon === preset && 'bg-fill-content-hover'
                    )}
                  >
                    {preset}
                  </button>
                ))}
              </div>

              <div className='flex flex-col gap-1.5'>
                <span className='text-xs font-medium uppercase tracking-wide text-text-tertiary'>When</span>
                <div className='flex items-center gap-2 rounded-md border border-border-primary bg-fill-content px-3 py-2 text-sm'>
                  <span className='text-text-secondary'>⚡</span>
                  Button is clicked
                </div>
              </div>

              <div className='flex flex-col gap-2'>
                <span className='text-xs font-medium uppercase tracking-wide text-text-tertiary'>Do</span>
                {actions.map((action) => (
                  <div
                    key={action.id}
                    className='flex flex-col gap-2 rounded-md border border-border-primary bg-fill-content p-3'
                  >
                    <div className='flex items-start gap-2'>
                      <div className='flex-1'>
                        {action.type === 'create_page' && (
                          <div className='flex flex-wrap items-center gap-1.5'>
                            <span className='text-text-secondary'>Add page to</span>
                            <select
                              value={
                                action.databaseViewId ||
                                databaseOptions.find(
                                  (option) =>
                                    option.label.trim().toLowerCase() ===
                                    action.databaseName?.trim().toLowerCase()
                                )?.viewId ||
                                ''
                              }
                              onChange={(e) => updateAction(action.id, { databaseViewId: e.target.value })}
                              className='h-7 max-w-[180px] rounded-300 border border-border-primary bg-background-primary px-1.5 text-xs text-text-primary outline-none'
                            >
                              <option value=''>Select database…</option>
                              {databaseOptions.map((option) => (
                                <option key={option.viewId} value={option.viewId}>
                                  {option.label}
                                </option>
                              ))}
                            </select>
                            <span className='text-text-secondary'>as</span>
                            <span className='rounded-300 border border-border-primary bg-background-primary px-1.5 py-1 text-xs'>
                              {action.templateRowId ? 'Template' : 'Empty'}
                            </span>
                          </div>
                        )}
                        {action.type === 'open_page' && (
                          <div className='flex flex-wrap items-center gap-1.5'>
                            <span className='text-text-secondary'>Open</span>
                            <select
                              value={action.pageId || ''}
                              onChange={(e) => updateAction(action.id, { pageId: e.target.value })}
                              className='h-7 max-w-[220px] rounded-300 border border-border-primary bg-background-primary px-1.5 text-xs text-text-primary outline-none'
                            >
                              <option value=''>Select page…</option>
                              {pageOptions.map((option) => (
                                <option key={option.viewId} value={option.viewId}>
                                  {option.label}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                        {action.type === 'open_link' && (
                          <div className='flex items-center gap-1.5'>
                            <LinkArrowIcon className='h-4 w-4 text-text-secondary' />
                            <Input
                              value={action.url || ''}
                              onChange={(e) => updateAction(action.id, { url: e.target.value })}
                              placeholder='https://example.com'
                              className='h-7 text-xs'
                            />
                          </div>
                        )}
                      </div>
                      <button
                        type='button'
                        aria-label='Remove action'
                        onClick={() => removeAction(action.id)}
                        className='flex h-6 w-6 shrink-0 items-center justify-center rounded-300 text-text-tertiary hover:bg-fill-content-hover hover:text-text-primary'
                      >
                        <CloseIcon className='h-4 w-4' />
                      </button>
                    </div>

                    {action.type === 'create_page' && (
                      <div className='border-t border-border-primary pt-2 text-xs text-text-secondary'>
                        <ButtonTemplateRowSelect
                          databaseViewId={
                            action.databaseViewId ||
                            databaseOptions.find(
                              (option) =>
                                option.label.trim().toLowerCase() ===
                                action.databaseName?.trim().toLowerCase()
                            )?.viewId
                          }
                          value={action.templateRowId}
                          onChange={(value) => updateAction(action.id, { templateRowId: value })}
                        />
                      </div>
                    )}

                    {(action.type === 'create_page' || action.type === 'open_page') && (
                      <div className='flex flex-wrap items-center gap-1.5 border-t border-border-primary pt-2 text-xs text-text-secondary'>
                        <span>{action.type === 'create_page' ? 'Open Page added in' : 'Open in'}</span>
                        <select
                          value={action.openMode || 'none'}
                          onChange={(e) =>
                            updateAction(action.id, { openMode: e.target.value as ButtonOpenMode })
                          }
                          className='h-7 rounded-300 border border-border-primary bg-background-primary px-1.5 text-xs text-text-primary outline-none'
                        >
                          {(action.type === 'create_page'
                            ? (['none', 'side_peek', 'full_page'] as ButtonOpenMode[])
                            : (['side_peek', 'full_page'] as ButtonOpenMode[])
                          ).map((mode) => (
                            <option key={mode} value={mode}>
                              {OPEN_MODE_LABELS[mode]}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                ))}

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type='button'
                      className='flex h-9 w-full items-center justify-center gap-1.5 rounded-md border border-border-primary text-sm text-text-secondary transition-colors hover:bg-fill-content-hover hover:text-text-primary'
                    >
                      <PlusIcon className='h-4 w-4' />
                      Add action
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align='start' className='z-[200] min-w-[220px]'>
                    <DropdownMenuItem
                      onSelect={() => updateActions([...actions, createDefaultAction('create_page')])}
                    >
                      Add page to database
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={() => updateActions([...actions, createDefaultAction('open_page')])}
                    >
                      Open page
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={() => updateActions([...actions, createDefaultAction('open_link')])}
                    >
                      Open link
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              <Button
                type='button'
                onClick={() => setOpen(false)}
                className='h-10 w-full bg-blue-600 text-white hover:bg-blue-500'
              >
                Done
              </Button>
            </div>
          </PopoverContent>
        </Popover>
      </div>
      <AppContextMenu
        open={Boolean(contextMenuPosition)}
        position={contextMenuPosition}
        onClose={() => setContextMenuPosition(null)}
        items={contextMenuItems}
        testId='button-block-context-menu'
      />
    </div>
  );
}

export const ButtonBlock = memo(forwardRef(ButtonBlockComponent));
export default ButtonBlock;
