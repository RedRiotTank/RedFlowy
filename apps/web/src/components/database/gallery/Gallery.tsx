import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import {
  FieldVisibility,
  useDatabaseContext,
  useFieldsSelector,
  useReadOnly,
  useRowMetaSelector,
  useRowOrdersSelector,
  useRowPrimaryContentSelector,
} from '@/application/database-yjs';
import { useNewRowDispatch } from '@/application/database-yjs/dispatch';
import { FieldId, RowCoverType, RowId } from '@/application/types';
import { ReactComponent as PlusIcon } from '@/assets/icons/plus.svg';
import { Cell } from '@/components/database/components/cell';
import { useCellSelector } from '@/application/database-yjs/selector';
import ImageRender from '@/components/_shared/image-render/ImageRender';
import { cn } from '@/lib/utils';
import { renderColor } from '@/utils/color';

function GalleryField ({
  rowId,
  fieldId,
  primary,
}: {
  rowId: RowId;
  fieldId: FieldId;
  primary?: boolean;
}) {
  const cell = useCellSelector({ rowId, fieldId });

  if (!primary && (!cell || cell.data === undefined || cell.data === null || cell.data === '')) {
    return null;
  }

  if (primary) {
    return (
      <div className='min-w-0 [&_.text-cell]:!text-sm [&_.text-cell]:!font-semibold [&_.text-cell]:!text-text-primary'>
        <Cell cell={cell} readOnly rowId={rowId} fieldId={fieldId} wrap={false} />
      </div>
    );
  }

  return (
    <div className='flex min-w-0 items-center gap-1 text-xs text-text-secondary [&_.text-cell]:!w-auto [&_.text-cell]:!text-xs [&_.text-cell]:!text-text-secondary'>
      <Cell cell={cell} readOnly rowId={rowId} fieldId={fieldId} wrap={false} />
    </div>
  );
}

function GalleryCard ({
  rowId,
  primaryFieldId,
  fieldIds,
}: {
  rowId: RowId;
  primaryFieldId?: FieldId;
  fieldIds: FieldId[];
}) {
  const { navigateToRow, rowDocMap } = useDatabaseContext();
  const meta = useRowMetaSelector(rowId);
  const primaryContent = useRowPrimaryContentSelector(rowDocMap?.[rowId] || null, primaryFieldId || '');
  const cover = meta?.cover;
  const icon = meta?.icon;

  const coverContent = useMemo(() => {
    if (!cover) {
      const value = (primaryContent || '').trim();
      const fallback = value.slice(0, 1).toUpperCase() || '•';

      return (
        <div className='flex h-full w-full items-center justify-center bg-fill-content-hover'>
          {icon ? (
            <span className='text-3xl'>{icon}</span>
          ) : (
            <span className='flex h-12 w-12 items-center justify-center rounded-500 bg-background-primary text-xl font-semibold text-text-secondary shadow-sm'>
              {fallback}
            </span>
          )}
        </div>
      );
    }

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

    if (!url) return null;
    return <ImageRender draggable={false} src={url} alt='' className='h-full w-full object-cover' />;
  }, [cover, icon, primaryContent]);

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
      className='group flex min-w-0 cursor-pointer flex-col overflow-hidden rounded-400 border border-border-primary bg-background-primary text-left shadow-card transition-colors hover:bg-fill-content-hover focus:outline-none focus-visible:ring-1 focus-visible:ring-border-theme-thick'
    >
      <div className='h-[110px] w-full overflow-hidden bg-cover bg-center'>{coverContent}</div>
      <div className='flex min-w-0 flex-col gap-1.5 px-3 py-3'>
        {primaryFieldId && <GalleryField rowId={rowId} fieldId={primaryFieldId} primary />}
        {fieldIds.map((fieldId) => (
          <GalleryField key={fieldId} rowId={rowId} fieldId={fieldId} />
        ))}
      </div>
    </div>
  );
}

export function Gallery () {
  const rows = useRowOrdersSelector();
  const fields = useFieldsSelector();
  const readOnly = useReadOnly();
  const { onRendered } = useDatabaseContext();
  const onNewRow = useNewRowDispatch();
  const { t } = useTranslation();

  const primaryFieldId = fields.find((field) => field.isPrimary)?.fieldId || fields[0]?.fieldId;
  const fieldIds = fields
    .filter((field) => field.fieldId !== primaryFieldId && field.visibility !== FieldVisibility.AlwaysHidden)
    .slice(0, 4)
    .map((field) => field.fieldId);

  const handleNewRow = useCallback(() => {
    void onNewRow({}).then(() => onRendered?.());
  }, [onNewRow, onRendered]);

  return (
    <div className='w-full min-w-0 flex-1 overflow-y-auto px-4 pb-8 pt-2'>
      <div className='grid w-full min-w-0 grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-3'>
        {rows?.map((row) => (
          <GalleryCard
            key={row.id}
            rowId={row.id}
            primaryFieldId={primaryFieldId}
            fieldIds={fieldIds}
          />
        ))}
        {!readOnly && (
          <button
            type='button'
            onClick={handleNewRow}
            className={cn(
              'flex min-h-[180px] flex-col items-center justify-center gap-2 rounded-400 border border-dashed border-border-primary',
              'text-sm font-medium text-text-secondary transition-colors hover:bg-fill-content-hover'
            )}
          >
            <PlusIcon className='h-6 w-6' />
            {t('grid.row.newRow')}
          </button>
        )}
      </div>
    </div>
  );
}

export default Gallery;
