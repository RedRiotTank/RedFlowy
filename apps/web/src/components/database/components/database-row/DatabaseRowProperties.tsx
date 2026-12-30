import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  FieldType,
  FieldVisibility,
  useDatabaseView,
  usePrimaryFieldId,
  usePropertiesSelector,
  useReadOnly,
  useRowDocMap,
  useRowLayoutSettings,
} from '@/application/database-yjs';
import type { RowPropertyDisplayMode } from '@/application/database-yjs';
import { useReorderColumnDispatch } from '@/application/database-yjs/dispatch';
import { DatabaseViewLayout, YjsDatabaseKey, YjsEditorKey } from '@/application/types';
import RowNewProperty from '@/components/database/components/database-row/RowNewProperty';
import RowProperty from '@/components/database/components/database-row/RowProperty';
import RowSwitchFieldsHidden from '@/components/database/components/database-row/RowSwitchFieldsHidden';
import RowLayoutSettingsDialog from '@/components/database/components/settings/RowLayoutSettingsDialog';
import { ReactComponent as SettingsIcon } from '@/assets/icons/settings.svg';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { DragContext, useDragContextValue } from '@/components/database/components/drag-and-drop/useDragContext';
import { getScrollParent } from '@/components/global-comment/utils';
import { cn } from '@/lib/utils';

export function DatabaseRowProperties({ rowId }: { rowId: string }) {
  const { t } = useTranslation();
  const primaryFieldId = usePrimaryFieldId();
  const [layoutSettingsOpen, setLayoutSettingsOpen] = useState(false);
  const [isFilterHidden, setIsFilterHidden] = useState(true);
  const [activePropertyId, setActivePropertyId] = useState<string | null>(null);

  const { properties } = usePropertiesSelector(false);
  const rowLayout = useRowLayoutSettings();
  const readOnly = useReadOnly();
  const view = useDatabaseView();
  const rowDocMap = useRowDocMap();
  const isCalendarView = Number(view?.get(YjsDatabaseKey.layout)) === DatabaseViewLayout.Calendar;
  const [rowVisibilityClock, setRowVisibilityClock] = useState(0);

  useEffect(() => {
    const fieldSettings = view?.get(YjsDatabaseKey.field_settings);
    const rowSharedRoot = rowDocMap?.[rowId]?.getMap(YjsEditorKey.data_section);
    const onChange = () => setRowVisibilityClock((clock) => clock + 1);

    fieldSettings?.observeDeep(onChange);
    rowSharedRoot?.observeDeep(onChange);

    return () => {
      fieldSettings?.unobserveDeep(onChange);
      rowSharedRoot?.unobserveDeep(onChange);
    };
  }, [rowDocMap, rowId, view]);

  const allFields = useMemo(() => {
    return properties.filter(
      (column) => column.id !== primaryFieldId && column.type !== FieldType.Relation
    );
  }, [properties, primaryFieldId]);

  const propertyModes = useMemo(() => {
    const result = new Map<string, RowPropertyDisplayMode>();
    const fieldSettings = view?.get(YjsDatabaseKey.field_settings);
    const row = rowDocMap?.[rowId]?.getMap(YjsEditorKey.data_section)?.get(YjsEditorKey.database_row);
    const cells = row?.get(YjsDatabaseKey.cells);

    if (isCalendarView) return result;

    allFields.forEach((column) => {
      const visibilitySetting = fieldSettings?.get(column.id);
      const visibility = visibilitySetting?.has(YjsDatabaseKey.visibility)
        ? (Number(visibilitySetting.get(YjsDatabaseKey.visibility)) as FieldVisibility)
        : FieldVisibility.AlwaysShown;
      const configured = rowLayout.properties?.[column.id];
      const mode: RowPropertyDisplayMode =
        configured ||
        (visibility === FieldVisibility.AlwaysHidden
          ? 'collapsed'
          : visibility === FieldVisibility.HideWhenEmpty
            ? 'hide_when_empty'
            : 'always');

      if (mode === 'always') {
        result.set(column.id, mode);
        return;
      }

      if (mode === 'collapsed') {
        result.set(column.id, mode);
        return;
      }

      const cell = cells?.get(column.id);
      const data = cell?.get(YjsDatabaseKey.data);
      const isEmpty =
        data === undefined ||
        data === null ||
        data === '' ||
        (Array.isArray(data) && data.length === 0);

      result.set(column.id, isEmpty ? 'hide_when_empty' : 'always');
    });

    return result;
    // rowVisibilityClock intentionally triggers recomputation on collaborative cell updates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allFields, isCalendarView, rowDocMap, rowId, rowLayout.properties, rowVisibilityClock, view]);

  const collapsibleHiddenIds = useMemo(() => {
    const ids = new Set<string>();

    propertyModes.forEach((mode, id) => {
      if (mode === 'collapsed' || mode === 'hide_when_empty') ids.add(id);
    });

    return ids;
  }, [propertyModes]);

  const visibleFields = useMemo(() => {
    return allFields.filter((column) => !collapsibleHiddenIds.has(column.id));
  }, [allFields, collapsibleHiddenIds]);

  const expandedHiddenFields = useMemo(() => {
    if (isFilterHidden) return [];

    return allFields.filter((column) => collapsibleHiddenIds.has(column.id));
  }, [allFields, collapsibleHiddenIds, isFilterHidden]);

  const fields = useMemo(() => {
    return [...visibleFields, ...expandedHiddenFields];
  }, [expandedHiddenFields, visibleFields]);

  const dragData = useMemo(() => {
    return fields.map((field) => ({ id: field.id }));
  }, [fields]);

  const [dom, setDom] = useState<HTMLElement | null>(null);
  const recorderColumn = useReorderColumnDispatch();
  const onReorder = useCallback(
    ({
      oldData,
      newData,
      startIndex,
      finishIndex,
    }: {
      oldData: {
        id: string;
      }[];
      newData: {
        id: string;
      }[];
      startIndex: number;
      finishIndex: number;
    }) => {
      const optionId = oldData[startIndex].id;

      if (!optionId) {
        throw new Error('No optionId provided');
      }

      const beforeId = newData[finishIndex - 1]?.id;

      recorderColumn(optionId, beforeId);
    },
    [recorderColumn]
  );

  const container = useMemo(() => {
    return (dom?.closest('.appflowy-scroll-container') as HTMLDivElement) || (getScrollParent(dom) as HTMLDivElement);
  }, [dom]);

  const dragContentValue = useDragContextValue({
    enabled: !readOnly,
    data: dragData,
    reorderAction: onReorder,
    container,
  });

  if (isCalendarView) {
    return null;
  }

  return (
    <DragContext.Provider value={dragContentValue}>
      <div
        ref={setDom}
        data-testid='row-properties-section'
        className={cn(
          'row-properties flex w-full flex-col py-2',
          readOnly ? 'px-24 max-sm:px-6' : 'px-[70px] max-sm:px-2'
        )}
      >
        {!readOnly && (
          <div className='flex justify-end px-1'>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type='button'
                  variant='ghost'
                  size='icon-sm'
                  data-testid='row-properties-layout-settings'
                  aria-label={t('grid.settings.rowLayout.menu')}
                  onClick={() => setLayoutSettingsOpen(true)}
                >
                  <SettingsIcon className='h-4 w-4' />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t('grid.settings.rowLayout.menu')}</TooltipContent>
            </Tooltip>
          </div>
        )}
        {visibleFields.map((field) => {
          return (
            <RowProperty
              key={field.id}
              rowId={rowId}
              fieldId={field.id}
              isActive={activePropertyId === field.id}
              setActivePropertyId={setActivePropertyId}
            />
          );
        })}
        <RowSwitchFieldsHidden
          hideCount={collapsibleHiddenIds.size}
          isFilterHidden={isFilterHidden}
          onToggleSwitchFieldsHidden={() => {
            setIsFilterHidden((prev) => !prev);
          }}
        />
        {expandedHiddenFields.map((field) => {
          return (
            <RowProperty
              key={field.id}
              rowId={rowId}
              fieldId={field.id}
              isActive={activePropertyId === field.id}
              setActivePropertyId={setActivePropertyId}
            />
          );
        })}
        {!readOnly && <RowNewProperty setActivePropertyId={setActivePropertyId} />}
      </div>
      <RowLayoutSettingsDialog open={layoutSettingsOpen} onClose={() => setLayoutSettingsOpen(false)} />
    </DragContext.Provider>
  );
}

export default DatabaseRowProperties;
