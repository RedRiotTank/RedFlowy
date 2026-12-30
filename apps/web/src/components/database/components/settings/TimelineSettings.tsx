import {
  FieldType,
  TimelineZoomLevel,
  useDatabase,
  useTimelineLayoutSetting,
} from '@/application/database-yjs';
import { useUpdateTimelineLayoutSettingDispatch } from '@/application/database-yjs/dispatch';
import { YjsDatabaseKey } from '@/application/types';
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
import { ReactComponent as TimelineIcon } from '@/assets/icons/timeline.svg';
import { useMemo } from 'react';

const ZOOM_OPTIONS: { level: TimelineZoomLevel; label: string }[] = [
  { level: TimelineZoomLevel.Day, label: 'Day' },
  { level: TimelineZoomLevel.Week, label: 'Week' },
  { level: TimelineZoomLevel.Month, label: 'Month' },
  { level: TimelineZoomLevel.Quarter, label: 'Quarter' },
];

function TimelineSettings() {
  const database = useDatabase();
  const setting = useTimelineLayoutSetting();
  const updateTimeline = useUpdateTimelineLayoutSettingDispatch();

  const dateFields = useMemo(() => {
    const fields = database?.get(YjsDatabaseKey.fields);

    if (!fields) return [];

    return Array.from(fields.entries())
      .filter(([, field]) => Number(field.get(YjsDatabaseKey.type)) === FieldType.DateTime)
      .map(([id]) => ({ id, name: String(fields.get(id)?.get(YjsDatabaseKey.name) || 'Date') }));
  }, [database]);

  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger data-testid='timeline-settings-trigger'>
        <TimelineIcon />
        Timeline
      </DropdownMenuSubTrigger>
      <DropdownMenuPortal>
        <DropdownMenuSubContent className='max-h-[520px] min-w-[260px] max-w-[320px] overflow-y-auto'>
          <div className='px-2 py-1 text-xs text-text-tertiary'>Date property</div>
          {dateFields.length === 0 ? (
            <div className='px-2 py-1 text-xs text-text-tertiary'>No date properties.</div>
          ) : (
            dateFields.map((field) => (
              <DropdownMenuItem
                key={field.id}
                data-testid={`timeline-date-option-${field.id}`}
                onSelect={(event) => {
                  event.preventDefault();
                  updateTimeline({ fieldId: field.id });
                }}
              >
                <div className='flex min-w-0 flex-1 items-center gap-2 overflow-hidden'>
                  <FieldDisplay fieldId={field.id} />
                </div>
                {setting.fieldId === field.id && <DropdownMenuItemTick />}
              </DropdownMenuItem>
            ))
          )}
          <DropdownMenuSeparator />
          <div className='px-2 py-1 text-xs text-text-tertiary'>Zoom level</div>
          {ZOOM_OPTIONS.map((option) => (
            <DropdownMenuItem
              key={option.level}
              data-testid={`timeline-settings-zoom-${option.label.toLowerCase()}`}
              onSelect={(event) => {
                event.preventDefault();
                updateTimeline({ zoomLevel: option.level });
              }}
            >
              <span className='flex-1'>{option.label}</span>
              {setting.zoomLevel === option.level && <DropdownMenuItemTick />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuSubContent>
      </DropdownMenuPortal>
    </DropdownMenuSub>
  );
}

export default TimelineSettings;
