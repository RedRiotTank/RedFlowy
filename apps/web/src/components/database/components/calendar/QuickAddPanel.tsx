import dayjs from 'dayjs';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import * as Y from 'yjs';

import {
  CalendarPageTemplate,
  FieldType,
  parseSelectOptionTypeOptions,
  RowMetaKey,
  useCalendarLayoutSetting,
  useDatabase,
  useDatabaseContext,
  useFieldSelector,
  usePrimaryFieldId,
  usePropertiesSelector,
} from '@/application/database-yjs';
import { useNewRowDispatch } from '@/application/database-yjs/dispatch';
import { getMetaIdMap } from '@/application/database-yjs/row_meta';
import { YjsDatabaseKey, YjsEditorKey } from '@/application/types';
import { Button } from '@/components/ui/button';

interface QuickAddPanelProps {
  date: Date;
  includeTime: boolean;
  position: { x: number; y: number };
  dateFieldId?: string;
  onClose: () => void;
}

interface SelectedField {
  id: string;
  name: string;
  type: FieldType;
}

const EMPTY_TEMPLATE_ID = '__empty__';

function resolvePrimaryValue(
  title: string,
  primaryType: FieldType,
  options: { id: string; name: string }[]
) {
  const trimmed = title.trim();

  if (!trimmed) return '';

  if (primaryType === FieldType.SingleSelect || primaryType === FieldType.MultiSelect) {
    const matched = options.find((option) => option.id === trimmed || option.name === trimmed);

    return matched?.id || trimmed;
  }

  return trimmed;
}

function buildTemplateValues(
  template: CalendarPageTemplate | null | undefined,
  fields: SelectedField[]
) {
  const initial: Record<string, string | boolean> = {};

  fields.forEach((field) => {
    const raw = template?.values?.[field.id];

    if (field.type === FieldType.Checkbox) {
      initial[field.id] = Boolean(raw);
    } else {
      initial[field.id] = typeof raw === 'string' ? raw : '';
    }
  });

  return initial;
}

function QuickAddSelect({
  fieldId,
  value,
  onChange,
}: {
  fieldId: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const { field } = useFieldSelector(fieldId);
  const options = field ? parseSelectOptionTypeOptions(field)?.options || [] : [];

  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className='h-8 w-full rounded-300 border border-border-primary bg-background-primary px-2 text-sm text-text-primary outline-none focus:border-border-theme-thick'
    >
      <option value=''>Select...</option>
      {options.map((option) => (
        <option key={option.id} value={option.id}>
          {option.name}
        </option>
      ))}
    </select>
  );
}

export function QuickAddPanel({
  date,
  includeTime,
  position,
  dateFieldId,
  onClose,
}: QuickAddPanelProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const layoutSetting = useCalendarLayoutSetting();
  const database = useDatabase();
  const context = useDatabaseContext();
  const { properties } = usePropertiesSelector();
  const fieldsMap = database?.get(YjsDatabaseKey.fields);
  const primaryFieldId = usePrimaryFieldId();
  const { field: primaryField } = useFieldSelector(primaryFieldId || '');
  const primaryType = primaryField
    ? (Number(primaryField.get(YjsDatabaseKey.type)) as FieldType)
    : FieldType.RichText;
  const primaryName = (primaryField?.get(YjsDatabaseKey.name) as string) || 'Name';
  const templates = layoutSetting.addPageTemplates;
  const [selectedTemplateId, setSelectedTemplateId] = useState(EMPTY_TEMPLATE_ID);
  const activeTemplate =
    selectedTemplateId === EMPTY_TEMPLATE_ID
      ? null
      : templates.find((template) => template.id === selectedTemplateId) || null;
  const primaryOptions = useMemo(() => {
    if (!primaryField) return [];
    if (primaryType !== FieldType.SingleSelect && primaryType !== FieldType.MultiSelect) return [];
    return parseSelectOptionTypeOptions(primaryField)?.options || [];
  }, [primaryField, primaryType]);

  const getFieldsForTemplate = (template: CalendarPageTemplate | null) => {
    if (!fieldsMap) return [];

    const fieldIds =
      template?.fields !== undefined ? template.fields : layoutSetting.addPageFieldIds;

    return fieldIds
      .filter((id) => id !== primaryFieldId && id !== dateFieldId)
      .map((id) => {
        const field = fieldsMap.get(id);

        if (!field) return null;
        const property = properties.find((item) => item.id === id);

        return {
          id,
          name: property?.name || (field.get(YjsDatabaseKey.name) as string) || '',
          type: Number(field.get(YjsDatabaseKey.type)) as FieldType,
        };
      })
      .filter((field): field is SelectedField => Boolean(field));
  };

  const selectedFields = useMemo(
    () => getFieldsForTemplate(activeTemplate),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeTemplate, layoutSetting.addPageFieldIds, fieldsMap, properties, primaryFieldId, dateFieldId]
  );
  const [primaryValue, setPrimaryValue] = useState('');
  const [values, setValues] = useState<Record<string, string | boolean>>(() =>
    buildTemplateValues(null, getFieldsForTemplate(null))
  );
  const [submitting, setSubmitting] = useState(false);
  const onNewRow = useNewRowDispatch();
  const { onRendered } = context;

  useEffect(() => {
    if (selectedTemplateId !== EMPTY_TEMPLATE_ID && !templates.some((template) => template.id === selectedTemplateId)) {
      setSelectedTemplateId(EMPTY_TEMPLATE_ID);
      setPrimaryValue('');
      setValues(buildTemplateValues(null, getFieldsForTemplate(null)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTemplateId, templates]);

  useEffect(() => {
    setPrimaryValue((prev) => {
      if (primaryType === FieldType.SingleSelect || primaryType === FieldType.MultiSelect) {
        if (prev && primaryOptions.some((option) => option.id === prev)) return prev;
      } else if (prev) {
        return prev;
      }

      return resolvePrimaryValue(activeTemplate?.title || '', primaryType, primaryOptions);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTemplate?.id, activeTemplate?.title, primaryOptions, primaryType]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (panelRef.current && !panelRef.current.contains(event.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };

    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const applyTemplate = (templateId: string) => {
    const template =
      templateId === EMPTY_TEMPLATE_ID
        ? null
        : templates.find((item) => item.id === templateId) || null;

    setSelectedTemplateId(template?.id || EMPTY_TEMPLATE_ID);
    setPrimaryValue(resolvePrimaryValue(template?.title || '', primaryType, primaryOptions));
    setValues(buildTemplateValues(template, getFieldsForTemplate(template)));
  };

  const applyTemplateDocumentContent = async (rowId: string, content: string) => {
    const documentId = getMetaIdMap(rowId).get(RowMetaKey.DocumentId);

    if (!documentId || !context.createOrphanedView || !context.loadView) return;

    await context.createOrphanedView({ document_id: documentId });
    const doc = await context.loadView(documentId, true);
    const document = doc?.getMap(YjsEditorKey.data_section)?.get(YjsEditorKey.document);

    if (!document) return;

    const blocks = document.get('blocks') as Y.Map<Y.Map<unknown>> | undefined;
    const meta = document.get('meta') as Y.Map<unknown> | undefined;
    const textMap = meta?.get('text_map') as Y.Map<unknown> | undefined;
    const childrenMap = meta?.get('children_map') as Y.Map<unknown> | undefined;
    const pageId = document.get('page_id') as string | undefined;

    if (!blocks || !textMap) return;

    const childIdsRaw = pageId ? childrenMap?.get(pageId) : undefined;
    const childIds = Array.isArray(childIdsRaw)
      ? childIdsRaw
      : (childIdsRaw as { toJSON?: () => unknown } | undefined)?.toJSON?.();
    let target: Y.Text | null = null;

    if (Array.isArray(childIds)) {
      for (const id of childIds) {
        const block = blocks.get(String(id));

        if (block?.get('ty') === 'paragraph') {
          const candidate = textMap.get(String(block.get('external_id')));

          if (candidate instanceof Y.Text) {
            target = candidate;
            break;
          }
        }
      }
    }

    if (!target) {
      textMap.forEach((value) => {
        if (!target && value instanceof Y.Text) {
          target = value;
        }
      });
    }

    if (target) {
      target.delete(0, target.length);
      target.insert(0, content);
    }
  };

  const panelWidth = 300;
  const maxPanelHeight = Math.min(520, window.innerHeight - 24);
  const left = Math.max(12, Math.min(position.x, window.innerWidth - panelWidth - 12));
  const top = Math.max(12, Math.min(position.y, window.innerHeight - maxPanelHeight - 12));

  const handleCreate = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const cellsData: Record<
        string,
        string | { data: string; include_time?: boolean; end_timestamp?: string; is_range?: boolean }
      > = {};

      if (dateFieldId) {
        const clicked = includeTime ? dayjs(date) : dayjs(date).startOf('day');

        cellsData[dateFieldId] = {
          data: String(clicked.unix()),
          include_time: includeTime,
        };
      }

      const title = primaryValue.trim();

      if (primaryFieldId && title) {
        cellsData[primaryFieldId] = title;
      }

      selectedFields.forEach((field) => {
        const value = values[field.id];

        if (field.type === FieldType.Checkbox) {
          cellsData[field.id] = value ? 'Yes' : 'No';
          return;
        }

        if (typeof value !== 'string' || !value.trim()) return;

        if (field.type === FieldType.DateTime) {
          cellsData[field.id] = {
            data: String(dayjs(value).startOf('day').unix()),
            include_time: false,
          };
          return;
        }

        cellsData[field.id] = value.trim();
      });

      const rowId = await onNewRow({
        cellsData,
        tailing: true,
        icon: activeTemplate?.icon || undefined,
      });

      if (activeTemplate?.content?.trim()) {
        try {
          await applyTemplateDocumentContent(rowId, activeTemplate.content.trim());
        } catch (e) {
          console.error('Failed to apply template content', e);
        }
      }

      onRendered?.();
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to add page');
    } finally {
      setSubmitting(false);
    }
  };

  const dateLabel = dayjs(date).format(includeTime ? 'MMM D, YYYY HH:mm' : 'MMM D, YYYY');

  return createPortal(
    <div
      ref={panelRef}
      data-testid='calendar-quick-add'
      style={{ left, top, width: panelWidth, maxHeight: maxPanelHeight }}
      className='fixed z-[200] overflow-y-auto rounded-400 border border-border-primary bg-background-primary p-3 text-text-primary shadow-menu'
      onClick={(e) => e.stopPropagation()}
    >
      <div className='mb-2 flex items-center justify-between gap-2'>
        <div className='flex items-center gap-1.5 text-sm font-medium'>
          {activeTemplate?.icon && <span>{activeTemplate.icon}</span>}
          <span>Add page</span>
        </div>
        <div className='truncate text-xs text-text-secondary'>{dateLabel}</div>
      </div>

      <div className='mb-3 rounded-200 bg-fill-content px-2 py-1 text-xs text-text-secondary'>
        {dateFieldId
          ? `${fieldsMap?.get(dateFieldId)?.get(YjsDatabaseKey.name) || 'Date'}: ${dateLabel}`
          : dateLabel}
      </div>

      <div className='flex flex-col gap-2.5'>
        {templates.length > 0 && (
          <label className='flex flex-col gap-1 text-xs text-text-secondary'>
            <span>Template</span>
            <select
              aria-label='Page template'
              value={selectedTemplateId}
              onChange={(e) => applyTemplate(e.target.value)}
              className='h-8 w-full rounded-300 border border-border-primary bg-background-primary px-2 text-sm text-text-primary outline-none focus:border-border-theme-thick'
            >
              <option value={EMPTY_TEMPLATE_ID}>Empty page</option>
              {templates.map((template) => (
                <option key={template.id} value={template.id}>
                  {template.icon ? `${template.icon} ` : ''}
                  {template.name}
                </option>
              ))}
            </select>
          </label>
        )}

        <label className='flex flex-col gap-1 text-xs text-text-secondary'>
          <span>{primaryName}</span>
          {primaryType === FieldType.SingleSelect || primaryType === FieldType.MultiSelect ? (
            <QuickAddSelect
              fieldId={primaryFieldId || ''}
              value={primaryValue}
              onChange={setPrimaryValue}
            />
          ) : (
            <input
              autoFocus
              value={primaryValue}
              onChange={(e) => setPrimaryValue(e.target.value)}
              placeholder='Untitled'
              className='h-8 w-full rounded-300 border border-border-primary bg-background-primary px-2 text-sm text-text-primary outline-none focus:border-border-theme-thick'
            />
          )}
        </label>

        {selectedFields.map((field) => {
          const value = values[field.id];

          if (field.type === FieldType.Checkbox) {
            return (
              <label
                key={field.id}
                className='flex cursor-pointer items-center gap-2 text-sm text-text-primary'
              >
                <input
                  type='checkbox'
                  checked={Boolean(value)}
                  onChange={(e) => setValues((prev) => ({ ...prev, [field.id]: e.target.checked }))}
                  className='h-4 w-4 accent-fill-theme-thick'
                />
                <span>{field.name}</span>
              </label>
            );
          }

          if (field.type === FieldType.SingleSelect || field.type === FieldType.MultiSelect) {
            return (
              <label key={field.id} className='flex flex-col gap-1 text-xs text-text-secondary'>
                <span>{field.name}</span>
                <QuickAddSelect
                  fieldId={field.id}
                  value={typeof value === 'string' ? value : ''}
                  onChange={(next) => setValues((prev) => ({ ...prev, [field.id]: next }))}
                />
              </label>
            );
          }

          if (field.type === FieldType.DateTime) {
            return (
              <label key={field.id} className='flex flex-col gap-1 text-xs text-text-secondary'>
                <span>{field.name}</span>
                <input
                  type='date'
                  value={typeof value === 'string' ? value : ''}
                  onChange={(e) => setValues((prev) => ({ ...prev, [field.id]: e.target.value }))}
                  className='h-8 w-full rounded-300 border border-border-primary bg-background-primary px-2 text-sm text-text-primary outline-none focus:border-border-theme-thick'
                />
              </label>
            );
          }

          return (
            <label key={field.id} className='flex flex-col gap-1 text-xs text-text-secondary'>
              <span>{field.name}</span>
              <input
                type={field.type === FieldType.Number ? 'number' : 'text'}
                value={typeof value === 'string' ? value : ''}
                onChange={(e) => setValues((prev) => ({ ...prev, [field.id]: e.target.value }))}
                className='h-8 w-full rounded-300 border border-border-primary bg-background-primary px-2 text-sm text-text-primary outline-none focus:border-border-theme-thick'
              />
            </label>
          );
        })}
      </div>

      <div className='mt-3 flex items-center justify-end gap-2'>
        <Button type='button' variant='outline' size='sm' onClick={onClose}>
          Cancel
        </Button>
        <Button type='button' size='sm' loading={submitting} onClick={() => void handleCreate()}>
          Add page
        </Button>
      </div>
    </div>,
    document.body
  );
}

export default QuickAddPanel;
