import { useCallback, useEffect, useMemo, useState } from 'react';
import * as Y from 'yjs';
import { useTranslation } from 'react-i18next';

import {
  FieldType,
  useCellSelector,
  useDatabaseView,
  useFieldSelector,
  usePropertiesSelector,
  useReadOnly,
  useRowLayoutSettings,
} from '@/application/database-yjs';
import type { RowSectionDisplayMode } from '@/application/database-yjs';
import { RelationCell, RelationCellData } from '@/application/database-yjs/cell.type';
import { useUpdateCellDispatch } from '@/application/database-yjs/dispatch';
import { DatabaseViewLayout, YjsDatabaseKey } from '@/application/types';
import NoDatabaseSelectedContent from '@/components/database/components/cell/relation/NoDatabaseSelectedContent';
import RelationCellMenuContent from '@/components/database/components/cell/relation/RelationCellMenuContent';
import RelationItems from '@/components/database/components/cell/relation/RelationItems';
import { FieldTypeIcon } from '@/components/database/components/field/FieldTypeIcon';
import { useRelationData } from '@/components/database/components/property/relation/useRelationData';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

function RelationFieldChip({ rowId, fieldId }: { rowId: string; fieldId: string }) {
  const { t } = useTranslation();
  const readOnly = useReadOnly();
  const [open, setOpen] = useState(false);
  const rawCell = useCellSelector({ rowId, fieldId }) as RelationCell | undefined;
  const { field } = useFieldSelector(fieldId);
  const rawData = rawCell?.data;
  const data = rawData instanceof Y.Array ? (rawData as Y.Array<string>) : undefined;
  const cell = data ? rawCell : undefined;
  const relationRowIds = useMemo(() => (data?.toJSON() as RelationCellData) ?? [], [data]);
  const {
    loading,
    relations,
    selectedView,
    setSelectedView,
    onUpdateDatabaseId,
    views,
    relatedDatabaseId,
  } = useRelationData(fieldId);
  const updateCell = useUpdateCellDispatch(rowId, fieldId);

  const onAddRelationRowId = useCallback(
    (nextId: string) => {
      const nextData = new Y.Array<string>();

      if (data) nextData.push(data.toArray());
      nextData.push([nextId]);
      updateCell(nextData);
    },
    [data, updateCell]
  );

  const onRemoveRelationRowId = useCallback(
    (nextId: string) => {
      const nextData = new Y.Array<string>();

      if (data) nextData.push(data.toArray().filter((id) => id !== nextId));
      updateCell(nextData);
    },
    [data, updateCell]
  );

  const fieldName = String(field?.get(YjsDatabaseKey.name) || '');
  const fieldIcon = String(field?.get(YjsDatabaseKey.icon) || '').trim();

  return (
    <>
      {cell && (
        <div
          data-testid={`row-relation-${fieldId}`}
          className='inline-flex min-h-7 max-w-[260px] items-center gap-1.5 rounded-300 bg-fill-content px-2 text-sm text-text-primary'
        >
          <RelationItems cell={cell} fieldId={fieldId} wrap={false} />
        </div>
      )}
      {!readOnly && (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button
              type='button'
              data-testid={`row-add-relation-${fieldId}`}
              className='inline-flex h-7 max-w-[260px] items-center gap-1.5 rounded-300 px-2 text-sm text-text-secondary transition-colors hover:bg-fill-content-hover hover:text-text-primary'
            >
              <span className='flex h-4 w-4 shrink-0 items-center justify-center text-icon-secondary'>
                {fieldIcon ? (
                  <span className='text-sm leading-none'>{fieldIcon}</span>
                ) : (
                  <FieldTypeIcon type={FieldType.Relation} className='h-4 w-4' />
                )}
              </span>
              <span className='truncate'>{t('grid.rowPage.addRelationNamed', { name: fieldName })}</span>
            </button>
          </PopoverTrigger>
          <PopoverContent
            align='start'
            side='bottom'
            onOpenAutoFocus={(e) => e.preventDefault()}
            onCloseAutoFocus={(e) => e.preventDefault()}
            className='max-w-[320px] overflow-hidden p-0'
          >
            {!relatedDatabaseId ? (
              <NoDatabaseSelectedContent
                loading={loading}
                views={views}
                onSelect={(view) => {
                  setSelectedView(view);
                  const databaseId = Object.entries(relations || {}).find(
                    ([, viewId]) => viewId === view.view_id
                  )?.[0];

                  if (databaseId) onUpdateDatabaseId(databaseId);
                }}
              />
            ) : (
              <RelationCellMenuContent
                relationRowIds={relationRowIds}
                selectedView={selectedView}
                relatedDatabaseId={relatedDatabaseId}
                loading={loading}
                onAddRelationRowId={onAddRelationRowId}
                onRemoveRelationRowId={onRemoveRelationRowId}
                onClose={() => setOpen(false)}
              />
            )}
          </PopoverContent>
        </Popover>
      )}
    </>
  );
}

export function DatabaseRowRelations({ rowId }: { rowId: string }) {
  const { t } = useTranslation();
  const layout = useRowLayoutSettings();
  const view = useDatabaseView();
  const readOnly = useReadOnly();
  const { properties } = usePropertiesSelector(false);
  const isCalendarView = Number(view?.get(YjsDatabaseKey.layout)) === DatabaseViewLayout.Calendar;
  const relationFields = useMemo(
    () => properties.filter((property) => property.type === FieldType.Relation),
    [properties]
  );
  const mode: RowSectionDisplayMode = layout.relations || 'expanded';
  const [expanded, setExpanded] = useState(mode !== 'minimized');

  useEffect(() => {
    setExpanded(mode !== 'minimized');
  }, [mode]);

  if (relationFields.length === 0 || isCalendarView || mode === 'hidden') return null;

  return (
    <div
      data-testid='row-relations-section'
      className={cn(
        'flex w-full flex-col gap-1.5 py-1',
        readOnly ? 'px-24 max-sm:px-6' : 'px-[70px] max-sm:px-2'
      )}
    >
      <div className='flex items-center gap-2'>
        <span className='text-xs font-medium text-text-secondary'>{t('grid.rowPage.relations')}</span>
        {mode === 'minimized' && (
          <button
            type='button'
            onClick={() => setExpanded((prev) => !prev)}
            className='text-xs text-text-tertiary transition-colors hover:text-text-primary'
          >
            {t('grid.rowPage.sectionExpand')}
          </button>
        )}
      </div>
      {expanded && (
        <div className='flex flex-wrap items-center gap-1'>
          {relationFields.map((property) => (
            <RelationFieldChip key={property.id} rowId={rowId} fieldId={property.id} />
          ))}
        </div>
      )}
    </div>
  );
}

export default DatabaseRowRelations;
