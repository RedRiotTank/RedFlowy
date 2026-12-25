import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import {
  FieldType,
  parseSelectOptionCellData,
  useDatabaseContext,
  useFieldsSelector,
  useReadOnly,
  useRowMetaSelector,
  useRowOrdersSelector,
  useRowPrimaryContentSelector,
} from '@/application/database-yjs';
import { useNewRowDispatch } from '@/application/database-yjs/dispatch';
import { useCellSelector, useFieldSelector } from '@/application/database-yjs/selector';
import { FieldId, RowCoverType, RowId, YjsDatabaseKey } from '@/application/types';
import { ReactComponent as PlusIcon } from '@/assets/icons/plus.svg';
import { Cell } from '@/components/database/components/cell';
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

interface GalleryPreviewField {
  fieldId: FieldId;
  fieldType: FieldType;
}

function GalleryNotePreview ({
  rowId,
  field,
}: {
  rowId: RowId;
  field: GalleryPreviewField;
}) {
  const cell = useCellSelector({ rowId, fieldId: field.fieldId });
  const { field: yField } = useFieldSelector(field.fieldId);
  const fieldName = (yField?.get(YjsDatabaseKey.name) as string) || '';

  const text = useMemo(() => {
    if (!cell || cell.data === undefined || cell.data === null || cell.data === '') {
      return '';
    }

    if (
      field.fieldType === FieldType.SingleSelect ||
      field.fieldType === FieldType.MultiSelect
    ) {
      return yField ? parseSelectOptionCellData(yField, String(cell.data)) : String(cell.data);
    }

    if (Array.isArray(cell.data)) {
      return cell.data.join(', ');
    }

    return String(cell.data);
  }, [cell, field.fieldType, yField]);

  const isEmpty = !text.trim();

  return (
    <div
      className={cn(
        'whitespace-pre-wrap break-words text-sm leading-5',
        isEmpty ? 'text-text-tertiary' : 'text-text-secondary'
      )}
    >
      {isEmpty ? fieldName : text}
    </div>
  );
}

function GalleryCard ({
  rowId,
  primaryFieldId,
  noteField,
}: {
  rowId: RowId;
  primaryFieldId?: FieldId;
  noteField?: GalleryPreviewField | null;
}) {
  const { navigateToRow } = useDatabaseContext();

  if (noteField) {
    return (
      <div
        role='button'
        tabIndex={0}
        data-row-id={rowId}
        onClick={() => navigateToRow?.(rowId)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            navigateToRow?.(rowId);
          }
        }}
        className='group flex h-[260px] min-w-0 cursor-pointer flex-col overflow-hidden rounded-400 border border-border-primary bg-background-primary text-left transition-colors hover:bg-fill-content-hover focus:outline-none focus-visible:ring-1 focus-visible:ring-border-theme-thick'
      >
        <div className='flex-1 overflow-hidden px-4 py-3'>
          <GalleryNotePreview rowId={rowId} field={noteField} />
        </div>
        <div className='flex min-h-[48px] shrink-0 items-center gap-2 border-t border-border-primary/70 bg-fill-content-hover/40 px-3 py-2'>
          <GalleryIcon compact rowId={rowId} primaryFieldId={primaryFieldId} />
          {primaryFieldId && <GalleryTitle rowId={rowId} fieldId={primaryFieldId} />}
        </div>
      </div>
    );
  }

  return (
    <div
      role='button'
      tabIndex={0}
      data-row-id={rowId}
      onClick={() => navigateToRow?.(rowId)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          navigateToRow?.(rowId);
        }
      }}
      className='group flex min-h-[52px] min-w-0 cursor-pointer items-center gap-2.5 rounded-300 border border-border-primary bg-background-primary px-2.5 py-1.5 text-left transition-colors hover:bg-fill-content-hover focus:outline-none focus-visible:ring-1 focus-visible:ring-border-theme-thick'
    >
      <GalleryIcon rowId={rowId} primaryFieldId={primaryFieldId} />
      {primaryFieldId && <GalleryTitle rowId={rowId} fieldId={primaryFieldId} />}
    </div>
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

  const primaryField = fields.find((field) => field.isPrimary) || fields[0];
  const primaryFieldId = primaryField?.fieldId;
  const secondaryFields = fields.filter((field) => field.fieldId !== primaryFieldId);
  const previewField = secondaryFields.find((field) => field.fieldType === FieldType.RichText);
  const noteField: GalleryPreviewField | null = previewField
    ? {
        fieldId: previewField.fieldId,
        fieldType: previewField.fieldType,
      }
    : null;
  const noteLayout = Boolean(noteField);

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
            noteField={noteField}
          />
        ))}
        {!readOnly && <GalleryNewCard noteLayout={noteLayout} onClick={handleNewRow} />}
      </div>
    </div>
  );
}

export default Gallery;
