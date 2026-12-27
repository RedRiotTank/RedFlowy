import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import * as Y from 'yjs';

import {
  CalendarEvent,
  FieldType,
  parseSelectOptionCellData,
  useCalendarLayoutSetting,
  useCellSelector,
  useDatabaseContext,
  useFieldSelector,
  usePrimaryFieldId,
  useRowMetaSelector,
} from '@/application/database-yjs';
import { YDoc, YjsDatabaseKey } from '@/application/types';
import {
  DocumentPreviewBlock,
  extractDocumentPreview,
  getRowDocumentId,
  ROW_DOCUMENT_READY_EVENT,
  toggleDocumentTodo,
} from '@/components/database/calendar/documentPreview';
import { useCalendarEntryCreator } from '@/components/database/calendar/useCalendarEntryCreator';
import { Cell } from '@/components/database/components/cell';
import { CalendarTemplateEventContextMenu } from '@/components/database/components/context-menu/CalendarTemplateEventContextMenu';
import DatabaseRowContextMenu from '@/components/database/components/context-menu/DatabaseRowContextMenu';
import { AppContextMenuPosition } from '@/components/_shared/context-menu/AppContextMenu';
import { cn } from '@/lib/utils';

const documentPromises = new Map<string, Promise<YDoc | null>>();

function useLoadedDocument(documentId: string | undefined, rowId: string, isVirtual: boolean) {
  const context = useDatabaseContext();
  const [doc, setDoc] = useState<YDoc | null>(null);
  const [version, setVersion] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (isVirtual) return;
    const onReady = (event: Event) => {
      const detail = (event as CustomEvent<{ rowId?: string; documentId?: string }>).detail;

      if (detail?.documentId === documentId || detail?.rowId === rowId) {
        setReloadKey((key) => key + 1);
      }
    };

    window.addEventListener(ROW_DOCUMENT_READY_EVENT, onReady);
    return () => window.removeEventListener(ROW_DOCUMENT_READY_EVENT, onReady);
  }, [documentId, isVirtual, rowId]);

  useEffect(() => {
    let cancelled = false;
    let loadedDoc: YDoc | null = null;
    const onUpdate = () => setVersion((prev) => prev + 1);

    setDoc(null);

    if (!documentId || !context.loadView) {
      return;
    }

    const load = async () => {
      try {
        if (!isVirtual && rowId && context.checkIfRowDocumentExists) {
          await context.checkIfRowDocumentExists(rowId);
        }

        let promise = documentPromises.get(documentId);

        if (!promise) {
          promise = context.loadView!(documentId, true)
            .then((loaded) => loaded as YDoc)
            .catch(() => null);
          documentPromises.set(documentId, promise);
        }

        const loaded = await promise;

        if (!loaded) {
          documentPromises.delete(documentId);
          if (!cancelled) setDoc(null);
          return;
        }

        loadedDoc = loaded;
        if (!cancelled) {
          setDoc(loaded);
          setVersion((prev) => prev + 1);
          loaded.on('update', onUpdate);
        }
      } catch (e) {
        documentPromises.delete(documentId);
        if (!cancelled) setDoc(null);
      }
    };

    void load();

    return () => {
      cancelled = true;
      if (loadedDoc) loadedDoc.off('update', onUpdate);
    };
  }, [context.checkIfRowDocumentExists, context.loadView, documentId, isVirtual, reloadKey, rowId]);

  return { doc, version };
}

function ProgressRing({ percent }: { percent: number }) {
  const size = 28;
  const stroke = 3;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const progress = Math.max(0, Math.min(100, percent));
  const dash = (progress / 100) * circumference;

  return (
    <div
      className='relative flex shrink-0 items-center justify-center'
      style={{ width: size, height: size }}
      title={`${Math.round(progress)}% checked`}
    >
      <svg width={size} height={size} className='-rotate-90'>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill='none'
          stroke='var(--border-primary)'
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill='none'
          stroke='var(--fill-theme-thick)'
          strokeWidth={stroke}
          strokeLinecap='round'
          strokeDasharray={`${dash} ${circumference - dash}`}
        />
      </svg>
      <span className='absolute text-[8px] font-medium text-text-secondary'>
        {Math.round(progress)}%
      </span>
    </div>
  );
}

function PreviewProperty({
  rowId,
  fieldId,
}: {
  rowId: string;
  fieldId: string;
}) {
  const { field } = useFieldSelector(fieldId);
  const cell = useCellSelector({ rowId, fieldId });

  if (!field || !cell || cell.data === undefined || cell.data === null || cell.data === '') {
    return null;
  }

  const name = (field.get(YjsDatabaseKey.name) as string) || '';

  return (
    <div className='flex min-w-0 max-w-full items-center gap-1.5 text-[11px] text-text-secondary'>
      {name && <span className='max-w-[110px] shrink-0 truncate text-text-tertiary'>{name}</span>}
      <div className='min-w-0 [&_.text-cell]:!w-auto [&_.text-cell]:!text-[11px] [&_.text-cell]:!text-text-secondary'>
        <Cell cell={cell} readOnly rowId={rowId} fieldId={fieldId} wrap={false} />
      </div>
    </div>
  );
}

function PreviewBlock({
  block,
  onToggle,
  disabled,
}: {
  block: DocumentPreviewBlock;
  onToggle: (blockId: string) => void;
  disabled?: boolean;
}) {
  if (block.type === 'divider') {
    return <div className='my-1 border-t border-border-primary' />;
  }

  if (block.type === 'todo_list') {
    return (
      <label
        className='flex cursor-pointer items-start gap-2 text-xs leading-4 text-text-primary'
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        title={block.text}
      >
        <input
          type='checkbox'
          checked={Boolean(block.checked)}
          disabled={disabled}
          onChange={(e) => {
            e.stopPropagation();
            onToggle(block.blockId);
          }}
          className='mt-[1px] h-3.5 w-3.5 shrink-0 accent-fill-theme-thick'
        />
        <span
          className={cn(
            'min-w-0 flex-1 truncate',
            block.checked && 'text-text-tertiary line-through'
          )}
        >
          {block.text || ' '}
        </span>
      </label>
    );
  }

  if (block.type === 'heading') {
    return (
      <div className='line-clamp-2 break-words text-sm font-semibold text-text-primary' title={block.text}>
        {block.text}
      </div>
    );
  }

  if (block.type === 'code') {
    return (
      <pre className='overflow-x-auto rounded-200 bg-fill-content px-2 py-1 text-[11px] text-text-primary'>
        {block.text}
      </pre>
    );
  }

  if (block.type === 'quote') {
    return (
      <div className='border-l-2 border-border-primary pl-2 text-xs italic text-text-secondary'>
        {block.text}
      </div>
    );
  }

  if (block.type === 'bulleted_list' || block.type === 'numbered_list') {
    return (
      <div className='flex items-start gap-1.5 text-xs text-text-primary'>
        <span className='shrink-0 text-text-tertiary'>•</span>
        <span className='line-clamp-2 min-w-0 flex-1 break-words'>{block.text}</span>
      </div>
    );
  }

  return (
    <div
      className='line-clamp-2 whitespace-pre-wrap break-words text-xs leading-4 text-text-secondary'
      title={block.text}
    >
      {block.text}
    </div>
  );
}

export function Event({ event }: { event: CalendarEvent }) {
  const layoutSetting = useCalendarLayoutSetting();
  const context = useDatabaseContext();
  const { createTemplateEntry } = useCalendarEntryCreator();
  const isVirtual = Boolean(event.virtualTemplate);
  const [rowId] = event.id.split(':');
  const templatePageId = event.templatePageId;
  const templateConfig = layoutSetting.documentTemplates.find((template) => template.pageId === templatePageId);
  const primaryFieldId = usePrimaryFieldId();
  const { field: primaryField } = useFieldSelector(primaryFieldId || '');
  const primaryCell = useCellSelector({ rowId: isVirtual ? '' : rowId, fieldId: primaryFieldId || '' });
  const meta = useRowMetaSelector(isVirtual ? '' : rowId);
  const documentId = isVirtual ? templatePageId : getRowDocumentId(rowId);
  const { doc, version } = useLoadedDocument(documentId, rowId, isVirtual);
  const [busy, setBusy] = useState(false);
  const [contextMenuPosition, setContextMenuPosition] = useState<AppContextMenuPosition | null>(null);
  const preview = useMemo(() => {
    // version is intentionally part of the dependency to refresh in-place Yjs updates.
    void version;
    return extractDocumentPreview(doc);
  }, [doc, version]);

  const title = useMemo(() => {
    if (isVirtual) return event.templateName || templateConfig?.name || 'Untitled';

    if (!primaryCell || primaryCell.data === undefined || primaryCell.data === null) {
      return templateConfig?.name || event.templateName || 'Untitled';
    }

    if (
      primaryField &&
      [FieldType.SingleSelect, FieldType.MultiSelect].includes(
        Number(primaryField.get(YjsDatabaseKey.type)) as FieldType
      )
    ) {
      const parsed = parseSelectOptionCellData(primaryField, String(primaryCell.data));

      if (parsed) return parsed;
    }

    return (
      String(primaryCell.data).trim() ||
      templateConfig?.name ||
      event.templateName ||
      'Untitled'
    );
  }, [event.templateName, isVirtual, primaryCell, primaryField, templateConfig?.name]);

  const showProgress =
    layoutSetting.showTemplateProgress &&
    templateConfig?.showProgress !== false &&
    preview.totalTodos > 0;
  const percent = preview.totalTodos > 0 ? (preview.checkedTodos / preview.totalTodos) * 100 : 0;
  const previewFieldIds = layoutSetting.previewFieldIds.filter(
    (fieldId) => fieldId !== primaryFieldId
  );
  const maxPreviewBlocks = 8;
  const visiblePreviewBlocks = preview.blocks.slice(0, maxPreviewBlocks);
  const hiddenPreviewBlockCount = Math.max(0, preview.blocks.length - maxPreviewBlocks);

  const materializeVirtual = async (toggleBlockId?: string) => {
    if (!templatePageId || busy) return;
    setBusy(true);
    try {
      const template = templateConfig || {
        id: templatePageId,
        pageId: templatePageId,
        name: event.templateName || 'Untitled',
      };

      await createTemplateEntry({
        date: event.start || new Date(),
        template,
        templateName: event.templateName || template.name,
        toggleBlockId,
      });
      context.onRendered?.();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to create page');
    } finally {
      setBusy(false);
    }
  };

  const handleToggle = (blockId: string) => {
    if (isVirtual) {
      void materializeVirtual(blockId);
      return;
    }

    if (!doc) return;
    toggleDocumentTodo(doc, blockId);
  };

  const handleCardClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isVirtual) {
      void materializeVirtual();
    } else if (rowId) {
      context.navigateToRow?.(rowId);
    }
  };

  return (
    <div
      className='w-full px-1 py-0.5'
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onContextMenuCapture={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setContextMenuPosition({ x: e.clientX, y: e.clientY });
      }}
    >
      <div
        role='button'
        tabIndex={0}
        onClick={handleCardClick}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleCardClick(e as unknown as React.MouseEvent);
          }
        }}
        className={cn(
          'flex w-full min-h-[24px] min-w-0 cursor-pointer flex-col gap-1.5 rounded-md border border-border-primary bg-background-primary p-2 text-xs shadow-sm transition-colors hover:bg-fill-list-active hover:shadow focus:outline-none focus-visible:ring-1 focus-visible:ring-border-theme-thick',
          busy && 'opacity-60'
        )}
      >
        <div className='flex min-w-0 items-center gap-1.5'>
          {meta?.icon ? (
            <span className='shrink-0 text-sm leading-none'>{meta.icon}</span>
          ) : (
            <span className='h-1.5 w-1.5 shrink-0 rounded-full bg-fill-theme-thick' />
          )}
          <div className='min-w-0 flex-1 truncate text-[12px] font-medium leading-4 text-text-primary' title={title}>
            {title}
          </div>
          {showProgress && <ProgressRing percent={percent} />}
        </div>

        {!isVirtual && previewFieldIds.length > 0 && (
          <div className='flex flex-wrap items-center gap-x-2 gap-y-1'>
            {previewFieldIds.map((fieldId) => (
              <PreviewProperty key={fieldId} rowId={rowId} fieldId={fieldId} />
            ))}
          </div>
        )}

        {visiblePreviewBlocks.length > 0 ? (
          <div className='flex min-w-0 flex-col gap-1'>
            {visiblePreviewBlocks.map((block) => (
              <PreviewBlock
                key={block.blockId}
                block={block}
                onToggle={handleToggle}
                disabled={busy}
              />
            ))}
            {hiddenPreviewBlockCount > 0 && (
              <div className='truncate text-[11px] leading-4 text-text-tertiary'>
                ... {hiddenPreviewBlockCount} more
              </div>
            )}
          </div>
        ) : (
          <div className='text-[11px] text-text-tertiary'>Empty</div>
        )}
      </div>
      {contextMenuPosition && isVirtual && templatePageId && (
        <CalendarTemplateEventContextMenu
          templatePageId={templatePageId}
          position={contextMenuPosition}
          onClose={() => setContextMenuPosition(null)}
          onCreatePage={() => void materializeVirtual()}
        />
      )}
      {contextMenuPosition && !isVirtual && rowId && (
        <DatabaseRowContextMenu
          rowId={rowId}
          position={contextMenuPosition}
          onClose={() => setContextMenuPosition(null)}
        />
      )}
    </div>
  );
}

export default Event;
