import {
  useCalendarLayoutSetting,
  useDatabaseView,
  usePrimaryFieldId,
  usePropertiesSelector,
} from '@/application/database-yjs';
import {
  useUpdateCalendarPreviewFieldIdsDispatch,
  useUpdateCalendarShowTemplateProgressDispatch,
  useUpdateCalendarShowTimeGridDispatch,
} from '@/application/database-yjs/dispatch';
import { DatabaseViewLayout, YjsDatabaseKey } from '@/application/types';
import FieldDisplay from '@/components/database/components/field/FieldDisplay';
import {
  DropdownMenuItem,
  DropdownMenuItemTick,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@/components/ui/dropdown-menu';
import { ReactComponent as CalendarIcon } from '@/assets/icons/calendar.svg';

function CalendarSettings({ onManageTemplates }: { onManageTemplates?: () => void }) {
  const view = useDatabaseView();
  const layout = Number(view?.get(YjsDatabaseKey.layout));
  const { properties } = usePropertiesSelector();
  const primaryFieldId = usePrimaryFieldId();
  const setting = useCalendarLayoutSetting();
  const updateShowTimeGrid = useUpdateCalendarShowTimeGridDispatch();
  const updatePreviewFields = useUpdateCalendarPreviewFieldIdsDispatch();
  const updateShowTemplateProgress = useUpdateCalendarShowTemplateProgressDispatch();

  if (layout !== DatabaseViewLayout.Calendar) return null;

  const previewProperties = properties.filter((property) => property.id !== primaryFieldId);

  const togglePreviewField = (fieldId: string) => {
    const selected = setting.previewFieldIds;

    updatePreviewFields(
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
        <DropdownMenuSubContent className='max-h-[460px] min-w-[260px] max-w-[300px] overflow-y-auto'>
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
            <span className='text-xs text-text-tertiary'>{setting.documentTemplates.length}</span>
          </DropdownMenuItem>

          <DropdownMenuItem
            onSelect={(event) => {
              event.preventDefault();
              updateShowTemplateProgress(!setting.showTemplateProgress);
            }}
          >
            <span className='flex-1'>Show completion ring</span>
            {setting.showTemplateProgress && <DropdownMenuItemTick />}
          </DropdownMenuItem>

          <DropdownMenuSeparator />
          <div className='px-2 py-1 text-xs text-text-tertiary'>Calendar preview properties</div>

          {previewProperties.map((property) => {
            const checked = setting.previewFieldIds.includes(property.id);

            return (
              <DropdownMenuItem
                key={property.id}
                onSelect={(event) => {
                  event.preventDefault();
                  togglePreviewField(property.id);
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
