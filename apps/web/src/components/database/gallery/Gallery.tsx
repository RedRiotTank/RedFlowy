import { useCallback, useEffect, useMemo, useState } from 'react';
import * as Y from 'yjs';
import { useTranslation } from 'react-i18next';

import {
  FieldType,
  useDatabaseContext,
  useFieldsSelector,
  useGalleryTextVisible,
  useReadOnly,
  useRowMetaSelector,
  useRowOrdersSelector,
  useRowPrimaryContentSelector,
} from '@/application/database-yjs';
import { useNewRowDispatch } from '@/application/database-yjs/dispatch';
import { useCellSelector } from '@/application/database-yjs/selector';
import { FieldId, RowCoverType, RowId, YDoc, YjsEditorKey } from '@/application/types';
import { ReactComponent as PlusIcon } from '@/assets/icons/plus.svg';
import { Cell } from '@/components/database/components/cell';
import DatabaseRowContextMenu from '@/components/database/components/context-menu/DatabaseRowContextMenu';
import { AppContextMenuPosition } from '@/components/_shared/context-menu/AppContextMenu';
import ImageRender from '@/components/_shared/image-render/ImageRender';
import { cn } from '@/lib/utils';
import { renderColor } from '@/utils/color';

function GalleryIcon ({
  rowId,
  primaryFieldId,
  compact,
}: {
  rowId: RowId;
  primaryFieldId?: FieldId;
  compact?: boolean;
}) {
  const { rowDocMap } = useDatabaseContext();
  const meta = useRowMetaSelector(rowId);
  const primaryContent = useRowPrimaryContentSelector(rowDocMap?.[rowId] || null, primaryFieldId || '');
  const cover = meta?.cover;
  const icon = meta?.icon;

  const content = useMemo(() => {
    if (cover) {
      if (cover.cover_type === RowCoverType.GradientCover || cover.cover_type === RowCoverType.ColorCover) {
        return <div className='h-full w-full' style={{ background: renderColor(cover.data) }} />;
      }

      let url: string | undefined = cover.data;

      if (cover.cover_type === RowCoverType.AssetCover) {
        url = {
          1: '/covers/m_cover_image_1.png',
          2: '/covers/m_cover_image_2.png',
          3: '/covers/m_cover_image_3.png',
          4: '/covers/m_cover_image_4.png',
          5: '/covers/m_cover_image_5.png',
          6: '/covers/m_cover_image_6.png',
        }[Number(cover.data)];
      }

      if (url) {
        return <ImageRender draggable={false} src={url} alt='' className='h-full w-full object-cover' />;
      }
    }

    if (icon) {
      return <span className={compact ? 'text-base leading-none' : 'text-lg leading-none'}>{icon}</span>;
    }

    const fallback = (primaryContent || '').trim().slice(0, 1).toUpperCase() || '•';

    return (
      <span className={cn('font-semibold text-text-secondary', compact ? 'text-xs' : 'text-sm')}>
        {fallback}
      </span>
    );
  }, [compact, cover, icon, primaryContent]);

  return (
    <div
      className={cn(
        'flex shrink-0 items-center justify-center overflow-hidden',
        compact ? 'h-5 w-5 rounded-100' : 'h-8 w-8 rounded-200',
        cover || icon ? 'bg-transparent' : 'bg-fill-content-hover'
      )}
    >
      {content}
    </div>
  );
}

function GalleryTitle ({
  rowId,
  fieldId,
}: {
  rowId: RowId;
  fieldId: FieldId;
}) {
  const cell = useCellSelector({ rowId, fieldId });

  return (
    <div className='min-w-0 flex-1 truncate [&_.text-cell]:!w-full [&_.text-cell]:!truncate [&_.text-cell]:!text-sm [&_.text-cell]:!font-medium [&_.text-cell]:!text-text-primary'>
      <Cell cell={cell} readOnly rowId={rowId} fieldId={fieldId} wrap={false} />
    </div>
  );
}

function GalleryCompactField ({
  rowId,
  fieldId,
  fieldType,
  fieldName,
}: {
  rowId: RowId;
  fieldId: FieldId;
  fieldType: FieldType;
  fieldName: string;
}) {
  const cell = useCellSelector({ rowId, fieldId });
  const isEmpty = !cell || cell.data === undefined || cell.data === null || cell.data === '';

  if (fieldType !== FieldType.Checkbox && isEmpty) {
    return null;
  }

  return (
    <div className='flex min-w-0 max-w-full items-center gap-1.5 text-xs text-text-secondary'>
      <span className='max-w-[120px] shrink-0 truncate text-text-tertiary'>{fieldName}</span>
      <div className='min-w-0 [&_.text-cell]:!w-auto [&_.text-cell]:!text-xs [&_.text-cell]:!text-text-secondary'>
        <Cell cell={cell} readOnly rowId={rowId} fieldId={fieldId} wrap={false} />
      </div>
    </div>
  );
}

const previewDocPromises = new Map<string, Promise<YDoc | null>>();

function getDocumentPreviewText (doc: YDoc) {
  try {
    const document = doc
      .getMap(YjsEditorKey.data_section)
      ?.get(YjsEditorKey.document) as Y.Map<unknown> | undefined;

    if (!document) return '';

    const blocks = document.get('blocks') as Y.Map<Y.Map<unknown>> | undefined;
    const meta = document.get('meta') as Y.Map<unknown> | undefined;
    const textMap = meta?.get('text_map') as Y.Map<unknown> | undefined;
    const childrenMap = meta?.get('children_map') as Y.Map<unknown> | undefined;

    if (!blocks || !textMap) return '';

    const readText = (id: string) => {
      const value = textMap.get(id);

      if (typeof value === 'string') return value;
      if (value && typeof (value as { toString?: () => string }).toString === 'function') {
        const text = (value as { toString: () => string }).toString();

        return text === '[object Object]' ? '' : text;
      }

      return '';
    };

    const texts: string[] = [];
    const collect = (blockId: string) => {
      const block = blocks.get(blockId);

      if (!block) return;

      const ty = block.get('ty');
      const externalId = block.get('external_id');

      if (ty !== 'page' && typeof externalId === 'string' && externalId) {
        const text = readText(externalId).trim();

        if (text) texts.push(text);
      }

      const rawChildren = childrenMap?.get(blockId);
      const children = Array.isArray(rawChildren)
        ? rawChildren
        : (rawChildren as { toJSON?: () => unknown } | undefined)?.toJSON?.();

      if (Array.isArray(children)) {
        children.forEach((childId) => collect(String(childId)));
      }
    };

    let pageBlockId: string | undefined;

    blocks.forEach((block, blockId) => {
      if (block?.get('ty') === 'page') {
        pageBlockId = blockId;
      }
    });

    if (pageBlockId) {
      // Only traverse blocks reachable from the page so deleted blocks/text
      // left behind in text_map are not shown in the preview.
      collect(pageBlockId);
    } else if (texts.length === 0) {
      textMap.forEach((value) => {
        const raw = typeof value === 'string'
          ? value
          : (value as { toString?: () => string } | undefined)?.toString?.() || '';
        const text = raw.trim();

        if (text && text !== '[object Object]') texts.push(text);
      });
    }

    return texts.join('\n').trim();
  } catch (e) {
    return '';
  }
}

function useRowDocumentPreview (rowId: RowId) {
  const meta = useRowMetaSelector(rowId);
  const documentId = meta?.documentId;
  const { loadView } = useDatabaseContext();
  const [text, setText] = useState<string | null>(null);

  useEffect(() => {
    if (!documentId || !loadView) {
      setText('');
      return;
    }

    let disposed = false;
    let doc: YDoc | null = null;
    const update = () => {
      if (doc && !disposed) {
        setText(getDocumentPreviewText(doc));
      }
    };

    setText(null);

    let promise = previewDocPromises.get(documentId);

    if (!promise) {
      promise = loadView(documentId, true)
        .then((loadedDoc) => (loadedDoc as YDoc) || null)
        .catch(() => null);
      previewDocPromises.set(documentId, promise);
    }

    void promise.then((loadedDoc) => {
      if (disposed) return;
      if (!loadedDoc) {
        setText('');
        return;
      }

      doc = loadedDoc;
      update();
      doc.on('update', update);
    });

    return () => {
      disposed = true;
      if (doc) doc.off('update', update);
    };
  }, [documentId, loadView]);

  return text;
}

function GalleryNotePreview ({ rowId }: { rowId: RowId }) {
  const { t } = useTranslation();
  const text = useRowDocumentPreview(rowId);
  const isEmpty = text === null || !text.trim();

  return (
    <div
      className={cn(
        'whitespace-pre-wrap break-words text-sm leading-5',
        isEmpty ? 'text-text-tertiary' : 'text-text-secondary'
      )}
    >
      {isEmpty ? t('grid.row.textPlaceholder') : text}
    </div>
  );
}

function GalleryCard ({
  rowId,
  primaryFieldId,
  secondaryFields,
  noteLayout,
}: {
  rowId: RowId;
  primaryFieldId?: FieldId;
  secondaryFields: {
    fieldId: FieldId;
    fieldType: FieldType;
    fieldName: string;
  }[];
  noteLayout: boolean;
}) {
  const { navigateToRow } = useDatabaseContext();
  const [contextMenuPosition, setContextMenuPosition] = useState<AppContextMenuPosition | null>(null);
  const handleContextMenu = (event: React.MouseEvent) => {
    const target = event.target as HTMLElement;

    if (target.closest('input, textarea, [contenteditable="true"]')) return;
    event.preventDefault();
    event.stopPropagation();
    setContextMenuPosition({ x: event.clientX, y: event.clientY });
  };
  const contextMenu = contextMenuPosition ? (
    <DatabaseRowContextMenu
      rowId={rowId}
      position={contextMenuPosition}
      onClose={() => setContextMenuPosition(null)}
    />
  ) : null;

  if (noteLayout) {
    return (
      <>
      <div
        role='button'
        tabIndex={0}
        data-row-id={rowId}
        onClick={() => navigateToRow?.(rowId)}
        onContextMenu={handleContextMenu}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            navigateToRow?.(rowId);
          }
        }}
        className='group flex h-[260px] min-w-0 cursor-pointer flex-col overflow-hidden rounded-400 border border-border-primary bg-background-primary text-left transition-colors hover:bg-fill-content-hover focus:outline-none focus-visible:ring-1 focus-visible:ring-border-theme-thick'
      >
        <div className='flex-1 overflow-hidden px-4 py-3'>
          <GalleryNotePreview rowId={rowId} />
        </div>
        <div className='flex min-h-[48px] shrink-0 items-center gap-2 border-t border-border-primary/70 bg-fill-content-hover/40 px-3 py-2'>
          <GalleryIcon compact rowId={rowId} primaryFieldId={primaryFieldId} />
          {primaryFieldId && <GalleryTitle rowId={rowId} fieldId={primaryFieldId} />}
        </div>
      </div>
      {contextMenu}
      </>
    );
  }

  return (
    <>
    <div
      role='button'
      tabIndex={0}
      data-row-id={rowId}
      onClick={() => navigateToRow?.(rowId)}
      onContextMenu={handleContextMenu}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          navigateToRow?.(rowId);
        }
      }}
      className='group flex min-h-[52px] min-w-0 cursor-pointer flex-col justify-center gap-1 rounded-300 border border-border-primary bg-background-primary px-2.5 py-1.5 text-left transition-colors hover:bg-fill-content-hover focus:outline-none focus-visible:ring-1 focus-visible:ring-border-theme-thick'
    >
      <div className='flex w-full min-w-0 items-center gap-2.5'>
        <GalleryIcon rowId={rowId} primaryFieldId={primaryFieldId} />
        {primaryFieldId && <GalleryTitle rowId={rowId} fieldId={primaryFieldId} />}
      </div>
      {secondaryFields.length > 0 && (
        <div className='flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 pl-[42px]'>
          {secondaryFields.map((field) => (
            <GalleryCompactField
              key={field.fieldId}
              rowId={rowId}
              fieldId={field.fieldId}
              fieldType={field.fieldType}
              fieldName={field.fieldName}
            />
          ))}
        </div>
      )}
    </div>
    {contextMenu}
    </>
  );
}

function GalleryNewCard ({
  onClick,
  noteLayout,
}: {
  onClick: () => void;
  noteLayout: boolean;
}) {
  const { t } = useTranslation();

  if (noteLayout) {
    return (
      <button
        type='button'
        onClick={onClick}
        className='flex h-[260px] w-full items-center justify-center gap-2 rounded-400 border border-dashed border-border-primary text-sm font-medium text-text-secondary transition-colors hover:bg-fill-content-hover'
      >
        <PlusIcon className='h-4 w-4' />
        {t('newPageText')}
      </button>
    );
  }

  return (
    <button
      type='button'
      onClick={onClick}
      className={cn(
        'flex min-h-[52px] w-full items-center gap-2.5 rounded-300 border border-dashed border-border-primary px-2.5 py-1.5 text-left',
        'text-sm font-medium text-text-secondary transition-colors hover:bg-fill-content-hover'
      )}
    >
      <span className='flex h-8 w-8 shrink-0 items-center justify-center rounded-200 border border-dashed border-border-primary'>
        <PlusIcon className='h-4 w-4' />
      </span>
      {t('newPageText')}
    </button>
  );
}

export function Gallery () {
  const rows = useRowOrdersSelector();
  const fields = useFieldsSelector();
  const readOnly = useReadOnly();
  const { onRendered } = useDatabaseContext();
  const onNewRow = useNewRowDispatch();
  const noteLayout = useGalleryTextVisible();

  const primaryField = fields.find((field) => field.isPrimary) || fields[0];
  const primaryFieldId = primaryField?.fieldId;
  const secondaryFields = fields
    .filter((field) => field.fieldId !== primaryFieldId)
    .map((field) => ({
      fieldId: field.fieldId,
      fieldType: field.fieldType,
      fieldName: field.fieldName,
    }));

  const handleNewRow = useCallback(() => {
    void onNewRow({}).then(() => onRendered?.());
  }, [onNewRow, onRendered]);

  return (
    <div className='w-full min-w-0 flex-1 overflow-y-auto px-4 pb-8 pt-2'>
      <div
        className={cn(
          'grid w-full min-w-0',
          noteLayout
            ? 'grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-3'
            : 'grid-cols-[repeat(auto-fill,minmax(420px,1fr))] gap-2'
        )}
      >
        {rows?.map((row) => (
          <GalleryCard
            key={row.id}
            rowId={row.id}
            primaryFieldId={primaryFieldId}
            secondaryFields={secondaryFields}
            noteLayout={noteLayout}
          />
        ))}
        {!readOnly && <GalleryNewCard noteLayout={noteLayout} onClick={handleNewRow} />}
      </div>
    </div>
  );
}

export default Gallery;
