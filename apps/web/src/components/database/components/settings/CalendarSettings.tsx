import { useMemo } from 'react';

import {
  FieldType,
  useCalendarLayoutSetting,
  useDatabaseView,
  usePrimaryFieldId,
  usePropertiesSelector,
} from '@/application/database-yjs';
import {
  useUpdateCalendarAddPageFieldsDispatch,
  useUpdateCalendarShowTimeGridDispatch,
} from '@/application/database-yjs/dispatch';
import { DatabaseViewLayout, YjsDatabaseKey } from '@/application/types';
import FieldDisplay from '@/components/database/components/field/FieldDisplay';
import {
  DropdownMenuPortal,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuItemTick,
} from '@/components/ui/dropdown-menu';
import { ReactComponent as CalendarIcon } from '@/assets/icons/calendar.svg';

function CalendarSettings({ onManageTemplates }: { onManageTemplates?: () => void }) {
  const view = useDatabaseView();
  const layout = Number(view?.get(YjsDatabaseKey.layout));
  const { properties } = usePropertiesSelector();
  const primaryFieldId = usePrimaryFieldId();
  const setting = useCalendarLayoutSetting();
  const updateShowTimeGrid = useUpdateCalendarShowTimeGridDispatch();
  const updateAddPageFields = useUpdateCalendarAddPageFieldsDispatch();

  const dateFieldId = useMemo(() => {
    const configured = setting.fieldId;

    if (configured && properties.some((property) => property.id === configured)) {
      const configuredProperty = properties.find((property) => property.id === configured);

      if (configuredProperty?.type === FieldType.DateTime) return configured;
    }

    return properties.find((property) => property.type === FieldType.DateTime)?.id || '';
  }, [properties, setting.fieldId]);

  if (layout !== DatabaseViewLayout.Calendar) return null;

  const toggleField = (fieldId: string) => {
    const selected = setting.addPageFieldIds;

    updateAddPageFields(
      selected.includes(fieldId)
        ? selected.filter((id) => id !== fieldId)
        : [...selected, fieldId]
    );
  };

  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <CalendarIcon />
        Calendar
      </DropdownMenuSubTrigger>
      <DropdownMenuPortal>
        <DropdownMenuSubContent className='max-h-[450px] min-w-[250px] max-w-[280px] overflow-y-auto'>
          <DropdownMenuItem
            onSelect={(event) => {
              event.preventDefault();
              updateShowTimeGrid(!setting.showTimeGrid);
            }}
          >
            <span className='flex-1'>Show time grid</span>
            {setting.showTimeGrid && <DropdownMenuItemTick />}
          </DropdownMenuItem>

          <DropdownMenuItem
            onSelect={(event) => {
              event.preventDefault();
              onManageTemplates?.();
            }}
          >
            <span className='flex-1'>Page templates</span>
            <span className='text-xs text-text-tertiary'>{setting.addPageTemplates.length}</span>
          </DropdownMenuItem>

          <DropdownMenuSeparator />

          <div className='px-2 py-1 text-xs text-text-tertiary'>Empty page fields</div>
          {properties
            .filter((property) => property.id !== dateFieldId && property.id !== primaryFieldId)
            .map((property) => {
              const checked = setting.addPageFieldIds.includes(property.id);

              return (
                <DropdownMenuItem
                  key={property.id}
                  onSelect={(event) => {
                    event.preventDefault();
                    toggleField(property.id);
                  }}
                >
                  <div className='flex min-w-0 flex-1 items-center overflow-hidden'>
                    <FieldDisplay fieldId={property.id} />
                  </div>
                  {checked && <DropdownMenuItemTick />}
                </DropdownMenuItem>
              );
            })}
        </DropdownMenuSubContent>
      </DropdownMenuPortal>
    </DropdownMenuSub>
  );
}

export default CalendarSettings;
