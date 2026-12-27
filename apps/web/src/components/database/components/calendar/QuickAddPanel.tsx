import dayjs from 'dayjs';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';

import {
  CalendarPageTemplate,
  FieldType,
  parseSelectOptionTypeOptions,
  useCalendarLayoutSetting,
  useDatabase,
  useDatabaseContext,
  usePropertiesSelector,
  usePrimaryFieldId,
  useFieldSelector,
} from '@/application/database-yjs';
import { useNewRowDispatch } from '@/application/database-yjs/dispatch';
import { YjsDatabaseKey } from '@/application/types';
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

function resolvePrimaryValue(
  title: string,
  primaryType: FieldType,
  options: { id: string; name: string }[]
) {
  if (primaryType === FieldType.SingleSelect || primaryType === FieldType.MultiSelect) {
    const matched =
      options.find((option) => option.id === title || option.name === title) ||
      (options.length === 1 ? options[0] : undefined);

    return matched?.id || '';
  }

  return title;
}

function buildTemplateValues(
  template: CalendarPageTemplate | undefined,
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

function QuickAddSelect ({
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
  const { properties } = usePropertiesSelector();
  const fieldsMap = database?.get(YjsDatabaseKey.fields);
  const primaryFieldId = usePrimaryFieldId();
  const { field: primaryField } = useFieldSelector(primaryFieldId || '');
  const primaryType = primaryField
    ? (Number(primaryField.get(YjsDatabaseKey.type)) as FieldType)
    : FieldType.RichText;
  const primaryName = (primaryField?.get(YjsDatabaseKey.name) as string) || 'Name';
  const templates = useMemo<CalendarPageTemplate[]>(() => {
    if (layoutSetting.addPageTemplates.length > 0) {
      return layoutSetting.addPageTemplates;
    }

    return [
      {
        id: '__default__',
        name: 'Default',
        title: layoutSetting.addPageDefaultTitle || '',
        values: {},
      },
    ];
  }, [layoutSetting.addPageDefaultTitle, layoutSetting.addPageTemplates]);
  const [selectedTemplateId, setSelectedTemplateId] = useState(
    () => templates[0]?.id || '__default__'
  );
  const activeTemplate =
    templates.find((template) => template.id === selectedTemplateId) || templates[0];
  const defaultTitle = activeTemplate?.title || '';
  const primaryOptions = useMemo(() => {
    if (!primaryField) return [];
    if (primaryType !== FieldType.SingleSelect && primaryType !== FieldType.MultiSelect) return [];
    return parseSelectOptionTypeOptions(primaryField)?.options || [];
  }, [primaryField, primaryType]);
  const [primaryValue, setPrimaryValue] = useState(() =>
    resolvePrimaryValue(defaultTitle, primaryType, primaryOptions)
  );

  useEffect(() => {
    setPrimaryValue((prev) => {
      if (primaryType === FieldType.SingleSelect || primaryType === FieldType.MultiSelect) {
        if (prev && primaryOptions.some((option) => option.id === prev)) return prev;
      } else if (prev) {
        return prev;
      }

      return resolvePrimaryValue(defaultTitle, primaryType, primaryOptions);
    });
  }, [defaultTitle, primaryOptions, primaryType]);
  const selectedFields = useMemo<SelectedField[]>(() => {
    if (!fieldsMap) return [];

    return layoutSetting.addPageFieldIds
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
  }, [dateFieldId, fieldsMap, layoutSetting.addPageFieldIds, primaryFieldId, properties]);
  const [values, setValues] = useState<Record<string, string | boolean>>(() =>
    buildTemplateValues(activeTemplate, selectedFields)
  );
  useEffect(() => {
    if (!templates.some((template) => template.id === selectedTemplateId)) {
      const first = templates[0];

      setSelectedTemplateId(first?.id || '__default__');
      setPrimaryValue(resolvePrimaryValue(first?.title || '', primaryType, primaryOptions));
      setValues(buildTemplateValues(first, selectedFields));
    }
  }, [primaryOptions, primaryType, selectedFields, selectedTemplateId, templates]);

  const [submitting, setSubmitting] = useState(false);
  const onNewRow = useNewRowDispatch();
  const { onRendered } = useDatabaseContext();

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
      templates.find((item) => item.id === templateId) || templates[0];

    setSelectedTemplateId(template?.id || '__default__');
    setPrimaryValue(resolvePrimaryValue(template?.title || '', primaryType, primaryOptions));
    setValues(buildTemplateValues(template, selectedFields));
  };

  const panelWidth = 300;
  const maxPanelHeight = Math.min(480, window.innerHeight - 24);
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

      await onNewRow({ cellsData, tailing: true });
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
        <div className='text-sm font-medium'>Add page</div>
        <div className='truncate text-xs text-text-secondary'>{dateLabel}</div>
      </div>

      <div className='mb-3 rounded-200 bg-fill-content px-2 py-1 text-xs text-text-secondary'>
        {dateFieldId
          ? `${fieldsMap?.get(dateFieldId)?.get(YjsDatabaseKey.name) || 'Date'}: ${dateLabel}`
          : dateLabel}
      </div>

      <div className='flex flex-col gap-2.5'>
        {templates.length > 1 && (
          <label className='flex flex-col gap-1 text-xs text-text-secondary'>
            <span>Template</span>
            <select
              aria-label='Page template'
              value={selectedTemplateId}
              onChange={(e) => applyTemplate(e.target.value)}
              className='h-8 w-full rounded-300 border border-border-primary bg-background-primary px-2 text-sm text-text-primary outline-none focus:border-border-theme-thick'
            >
              {templates.map((template) => (
                <option key={template.id} value={template.id}>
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
