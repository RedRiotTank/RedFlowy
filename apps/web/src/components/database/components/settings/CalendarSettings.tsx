import { useEffect, useMemo, useState } from 'react';

import {
  FieldType,
  useCalendarLayoutSetting,
  useDatabaseView,
  usePrimaryFieldId,
  usePropertiesSelector,
} from '@/application/database-yjs';
import {
  useUpdateCalendarAddPageFieldsDispatch,
  useUpdateCalendarDefaultTitleDispatch,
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

function CalendarSettings() {
  const view = useDatabaseView();
  const layout = Number(view?.get(YjsDatabaseKey.layout));
  const { properties } = usePropertiesSelector();
  const primaryFieldId = usePrimaryFieldId();
  const setting = useCalendarLayoutSetting();
  const updateShowTimeGrid = useUpdateCalendarShowTimeGridDispatch();
  const updateAddPageFields = useUpdateCalendarAddPageFieldsDispatch();
  const updateDefaultTitle = useUpdateCalendarDefaultTitleDispatch();
  const [titleDraft, setTitleDraft] = useState(setting.addPageDefaultTitle);

  useEffect(() => {
    setTitleDraft(setting.addPageDefaultTitle);
  }, [setting.addPageDefaultTitle]);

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

          <DropdownMenuSeparator />

          <div className='flex flex-col gap-1 px-2 py-1'>
            <span className='text-xs text-text-tertiary'>Default title</span>
            <input
              value={titleDraft}
              onChange={(event) => setTitleDraft(event.target.value)}
              onBlur={() => updateDefaultTitle(titleDraft.trim())}
              onKeyDown={(event) => {
                event.stopPropagation();
                if (event.key === 'Enter') {
                  event.preventDefault();
                  updateDefaultTitle(titleDraft.trim());
                  (event.target as HTMLInputElement).blur();
                }
              }}
              placeholder='Untitled'
              className='h-8 w-full rounded-300 border border-border-primary bg-background-primary px-2 text-sm text-text-primary outline-none focus:border-border-theme-thick'
            />
          </div>

          <DropdownMenuSeparator />

          <div className='px-2 py-1 text-xs text-text-tertiary'>Add page fields</div>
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
