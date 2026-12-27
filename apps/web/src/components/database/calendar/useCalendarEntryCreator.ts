import dayjs from 'dayjs';
import { useCallback } from 'react';

import {
  CalendarDocumentTemplate,
  FieldType,
  parseSelectOptionTypeOptions,
  useCalendarLayoutSetting,
  useDatabase,
  useDatabaseContext,
  useFieldSelector,
  usePrimaryFieldId,
} from '@/application/database-yjs';
import { useNewRowDispatch } from '@/application/database-yjs/dispatch';
import { YjsDatabaseKey } from '@/application/types';

import { copyDocumentContent, getRowDocumentId } from './documentPreview';

interface CreateTemplateEntryArgs {
  date: Date;
  includeTime?: boolean;
  template: CalendarDocumentTemplate;
  templateName?: string;
  toggleBlockId?: string;
}

export function useCalendarEntryCreator() {
  const layoutSetting = useCalendarLayoutSetting();
  const database = useDatabase();
  const context = useDatabaseContext();
  const onNewRow = useNewRowDispatch();
  const primaryFieldId = usePrimaryFieldId();
  const { field: primaryField } = useFieldSelector(primaryFieldId || '');
  const fieldsMap = database?.get(YjsDatabaseKey.fields);
  const dateFieldId = (() => {
    if (!fieldsMap) return layoutSetting.fieldId || undefined;
    const configured = layoutSetting.fieldId ? fieldsMap.get(layoutSetting.fieldId) : undefined;

    if (configured && Number(configured.get(YjsDatabaseKey.type)) === FieldType.DateTime) {
      return layoutSetting.fieldId;
    }

    for (const [id, field] of fieldsMap.entries()) {
      if (Number(field.get(YjsDatabaseKey.type)) === FieldType.DateTime) {
        return id;
      }
    }

    return layoutSetting.fieldId || undefined;
  })();

  const resolvePrimaryCell = useCallback(
    (title: string) => {
      if (!primaryFieldId || !title.trim()) return '';
      const type = primaryField
        ? (Number(primaryField.get(YjsDatabaseKey.type)) as FieldType)
        : FieldType.RichText;

      if (type === FieldType.SingleSelect || type === FieldType.MultiSelect) {
        const options = primaryField ? parseSelectOptionTypeOptions(primaryField)?.options || [] : [];
        const match = options.find((option) => option.name === title || option.id === title);

        return match?.id || title;
      }

      return title;
    },
    [primaryField, primaryFieldId]
  );

  const createTemplateEntry = useCallback(
    async ({ date, includeTime = false, template, templateName, toggleBlockId }: CreateTemplateEntryArgs) => {
      const cellsData: Record<
        string,
        string | { data: string; include_time?: boolean }
      > = {};

      if (dateFieldId) {
        const clicked = includeTime ? dayjs(date) : dayjs(date).startOf('day');

        cellsData[dateFieldId] = {
          data: String(clicked.unix()),
          include_time: includeTime,
        };
      }

      const title = (template.name || templateName || '').trim();
      const primaryCell = resolvePrimaryCell(title);

      if (primaryFieldId && primaryCell) {
        cellsData[primaryFieldId] = primaryCell;
      }

      const rowId = await onNewRow({
        cellsData,
        tailing: true,
        templatePageId: template.pageId,
        calendarEntry: true,
      });

      try {
        if (context.createOrphanedView && context.loadView) {
          const rowDocumentId = getRowDocumentId(rowId);

          if (rowDocumentId) {
            await context.createOrphanedView({ document_id: rowDocumentId });
            const targetDoc = await context.loadView(rowDocumentId, true);
            const templateDoc = await context.loadView(template.pageId, true);

            copyDocumentContent(templateDoc, targetDoc, toggleBlockId);
          }
        }
      } catch (e) {
        console.error('Failed to copy template content', e);
      }

      return rowId;
    },
    [
      context,
      dateFieldId,
      onNewRow,
      primaryFieldId,
      resolvePrimaryCell,
    ]
  );

  const createEmptyEntry = useCallback(
    async ({ date, includeTime = false }: { date: Date; includeTime?: boolean }) => {
      const cellsData: Record<
        string,
        string | { data: string; include_time?: boolean }
      > = {};

      if (dateFieldId) {
        const clicked = includeTime ? dayjs(date) : dayjs(date).startOf('day');

        cellsData[dateFieldId] = {
          data: String(clicked.unix()),
          include_time: includeTime,
        };
      }

      return onNewRow({
        cellsData,
        tailing: true,
        calendarEntry: true,
      });
    },
    [dateFieldId, onNewRow]
  );

  return {
    createTemplateEntry,
    createEmptyEntry,
  };
}

export default useCalendarEntryCreator;
