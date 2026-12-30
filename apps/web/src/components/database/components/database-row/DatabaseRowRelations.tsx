import { useCallback, useMemo, useRef, useState } from 'react';
import * as Y from 'yjs';
import { useTranslation } from 'react-i18next';

import {
  FieldType,
  useCellSelector,
  useDatabaseContext,
  useDatabaseView,
  usePropertiesSelector,
  useReadOnly,
  useRowLayoutSettings,
  useFieldSelector,
} from '@/application/database-yjs';
import { RelationCell, RelationCellData } from '@/application/database-yjs/cell.type';
import { DatabaseViewLayout, YjsDatabaseKey } from '@/application/types';
import { useUpdateCellDispatch } from '@/application/database-yjs/dispatch';
import NoDatabaseSelectedContent from '@/components/database/components/cell/relation/NoDatabaseSelectedContent';
import RelationCellMenuContent from '@/components/database/components/cell/relation/RelationCellMenuContent';
import RelationItems from '@/components/database/components/cell/relation/RelationItems';
import { useRelationData } from '@/components/database/components/property/relation/useRelationData';
import RowSection from '@/components/database/components/database-row/RowSection';
import { ReactComponent as PlusIcon } from '@/assets/icons/plus.svg';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

function RelationFieldRow({ rowId, fieldId }: { rowId: string; fieldId: string }) {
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
      if (open) setOpen(false);
    },
    [data, open, updateCell]
  );

  const fieldName = String(field?.get(YjsDatabaseKey.name) || '');

  return (
    <div data-testid={`row-relation-${fieldId}`} className='flex flex-col gap-1'>
      <span className='text-xs font-medium text-text-secondary'>{fieldName}</span>
      <div className='flex flex-wrap items-center gap-1.5'>
        {cell ? (
          <RelationItems cell={cell} fieldId={fieldId} wrap />
        ) : (
          <span className='text-sm text-text-tertiary'>{t('grid.rowPage.noRelations')}</span>
        )}
        {!readOnly && (
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
              <Button
                type='button'
                variant='ghost'
                size='sm'
                data-testid={`row-add-relation-${fieldId}`}
                className='h-7 gap-1 px-2 text-xs'
              >
                <PlusIcon className='h-3.5 w-3.5' />
                {t('grid.rowPage.addRelationNamed', { name: fieldName })}
              </Button>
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
      </div>
    </div>
  );
}

export function DatabaseRowRelations({ rowId }: { rowId: string; }) {
  const { t } = useTranslation();
  const layout = useRowLayoutSettings();
  const view = useDatabaseView();
  const { properties } = usePropertiesSelector(false);
  const isCalendarView = Number(view?.get(YjsDatabaseKey.layout)) === DatabaseViewLayout.Calendar;
  const relationFields = useMemo(
    () => properties.filter((property) => property.type === FieldType.Relation),
    [properties]
  );
  const containerRef = useRef<HTMLDivElement>(null);

  if (relationFields.length === 0 || isCalendarView) return null;

  return (
    <div ref={containerRef} className='w-full'>
      <RowSection
        title={t('grid.rowPage.relations')}
        mode={layout.relations || 'expanded'}
        testId='row-relations-section'
      >
        {relationFields.map((property) => (
          <RelationFieldRow key={property.id} rowId={rowId} fieldId={property.id} />
        ))}
      </RowSection>
    </div>
  );
}

export default DatabaseRowRelations;
