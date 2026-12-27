import {
  useCalendarLayoutSetting,
  useDatabaseView,
  usePrimaryFieldId,
  usePropertiesSelector,
} from '@/application/database-yjs';
import {
  useUpdateCalendarDocumentTemplatesDispatch,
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
  const updateTemplates = useUpdateCalendarDocumentTemplatesDispatch();
  const updateShowTemplateProgress = useUpdateCalendarShowTemplateProgressDispatch();

  if (layout !== DatabaseViewLayout.Calendar) return null;

  const previewProperties = properties.filter((property) => property.id !== primaryFieldId);

  const toggleTemplatePreviewField = (templateId: string, fieldId: string) => {
    updateTemplates(
      setting.documentTemplates.map((template) => {
        if (template.id !== templateId) return template;

        const selected = template.previewFieldIds || [];

        return {
          ...template,
          previewFieldIds: selected.includes(fieldId)
            ? selected.filter((id) => id !== fieldId)
            : [...selected, fieldId],
        };
      })
    );
  };

  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <CalendarIcon />
        Calendar
      </DropdownMenuSubTrigger>
      <DropdownMenuPortal>
        <DropdownMenuSubContent className='max-h-[520px] min-w-[280px] max-w-[320px] overflow-y-auto'>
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
          <div className='px-2 py-1 text-xs text-text-tertiary'>Preview properties by template</div>

          {setting.documentTemplates.length === 0 && (
            <div className='px-2 py-2 text-xs leading-4 text-text-secondary'>
              Add a page template to choose which database properties appear on its calendar cards.
            </div>
          )}

          {setting.documentTemplates.map((template) => {
            const selected = template.previewFieldIds || [];
            const name = template.name?.trim() || 'Untitled template';

            return (
              <div key={template.id} data-testid={`calendar-preview-group-${template.id}`} className='pb-2'>
                <div className='flex items-center gap-2 px-2 py-1.5 text-xs font-semibold text-text-primary'>
                  <span className='truncate'>📄 {name}</span>
                </div>
                {previewProperties.length === 0 ? (
                  <div className='px-2 py-1 text-[11px] text-text-tertiary'>No database properties.</div>
                ) : (
                  previewProperties.map((property) => (
                    <DropdownMenuItem
                      key={`${template.id}:${property.id}`}
                      className='pl-5'
                      onSelect={(event) => {
                        event.preventDefault();
                        toggleTemplatePreviewField(template.id, property.id);
                      }}
                    >
                      <div className='flex min-w-0 flex-1 items-center overflow-hidden'>
                        <FieldDisplay fieldId={property.id} />
                      </div>
                      {selected.includes(property.id) && <DropdownMenuItemTick />}
                    </DropdownMenuItem>
                  ))
                )}
              </div>
            );
          })}
        </DropdownMenuSubContent>
      </DropdownMenuPortal>
    </DropdownMenuSub>
  );
}

export default CalendarSettings;
