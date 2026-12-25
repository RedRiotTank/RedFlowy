import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import {
  useDatabaseContext,
  useFieldsSelector,
  useReadOnly,
  useRowMetaSelector,
  useRowOrdersSelector,
  useRowPrimaryContentSelector,
} from '@/application/database-yjs';
import { useNewRowDispatch } from '@/application/database-yjs/dispatch';
import { useCellSelector } from '@/application/database-yjs/selector';
import { FieldId, RowCoverType, RowId } from '@/application/types';
import { ReactComponent as PlusIcon } from '@/assets/icons/plus.svg';
import { Cell } from '@/components/database/components/cell';
import ImageRender from '@/components/_shared/image-render/ImageRender';
import { cn } from '@/lib/utils';
import { renderColor } from '@/utils/color';

function GalleryIcon ({
  rowId,
  primaryFieldId,
}: {
  rowId: RowId;
  primaryFieldId?: FieldId;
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
      return <span className='text-lg leading-none'>{icon}</span>;
    }

    const fallback = (primaryContent || '').trim().slice(0, 1).toUpperCase() || '•';

    return <span className='text-sm font-semibold text-text-secondary'>{fallback}</span>;
  }, [cover, icon, primaryContent]);

  return (
    <div
      className={cn(
        'flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-200',
        (cover || icon) ? 'bg-transparent' : 'bg-fill-content-hover'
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

function GalleryCard ({
  rowId,
  primaryFieldId,
}: {
  rowId: RowId;
  primaryFieldId?: FieldId;
}) {
  const { navigateToRow } = useDatabaseContext();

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

export function Gallery () {
  const rows = useRowOrdersSelector();
  const fields = useFieldsSelector();
  const readOnly = useReadOnly();
  const { onRendered } = useDatabaseContext();
  const onNewRow = useNewRowDispatch();
  const { t } = useTranslation();

  const primaryFieldId = fields.find((field) => field.isPrimary)?.fieldId || fields[0]?.fieldId;

  const handleNewRow = useCallback(() => {
    void onNewRow({}).then(() => onRendered?.());
  }, [onNewRow, onRendered]);

  return (
    <div className='w-full min-w-0 flex-1 overflow-y-auto px-4 pb-8 pt-2'>
      <div className='grid w-full min-w-0 grid-cols-[repeat(auto-fill,minmax(420px,1fr))] gap-2'>
        {rows?.map((row) => (
          <GalleryCard
            key={row.id}
            rowId={row.id}
            primaryFieldId={primaryFieldId}
          />
        ))}
        {!readOnly && (
          <button
            type='button'
            onClick={handleNewRow}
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
        )}
      </div>
    </div>
  );
}

export default Gallery;
