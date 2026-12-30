import { FieldType } from '@/application/database-yjs/database.type';
import { DatabaseViewLayout, YDatabase, YjsDatabaseKey } from '@/application/types';

export function getCalendarDateFieldDeleteBlockReason(
  database: YDatabase | undefined,
  fieldId: string
): string | null {
  const fields = database?.get(YjsDatabaseKey.fields);

  if (!fields || !fieldId) return null;

  const field = fields.get(fieldId);

  if (!field) return null;

  const fieldType = Number(field.get(YjsDatabaseKey.type));

  if (fieldType !== FieldType.DateTime) return null;

  const views = database?.get(YjsDatabaseKey.views);

  if (!views) return null;

  let hasCalendarView = false;
  let dateFieldCount = 0;

  for (const [, entry] of fields.entries()) {
    if (Number(entry.get(YjsDatabaseKey.type)) === FieldType.DateTime) {
      dateFieldCount++;
    }
  }

  for (const [, view] of views.entries()) {
    const viewLayout = Number(view.get(YjsDatabaseKey.layout));

    if (viewLayout === DatabaseViewLayout.Timeline) {
      const timelineSetting = view.get(YjsDatabaseKey.layout_settings)?.get('5');
      const timelineFieldId = timelineSetting?.get(YjsDatabaseKey.field_id);

      if (timelineFieldId === fieldId) {
        return 'This Date property is used by a Timeline view and cannot be deleted. Change the Timeline date field or remove the Timeline view first.';
      }
      continue;
    }

    if (viewLayout !== DatabaseViewLayout.Calendar) continue;

    hasCalendarView = true;

    const calendarSetting = view.get(YjsDatabaseKey.layout_settings)?.get('2');
    const configuredFieldId = calendarSetting?.get(YjsDatabaseKey.field_id);

    if (configuredFieldId === fieldId) {
      return 'This Date property is used by a Calendar view and cannot be deleted. Change the Calendar date field or remove the Calendar view first.';
    }
  }

  if (hasCalendarView && dateFieldCount <= 1) {
    return 'Calendar views need at least one Date property. Add another Date property or remove the Calendar view before deleting this one.';
  }

  return null;
}
