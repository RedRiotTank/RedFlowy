import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';

import {
  CalendarPageTemplate,
  FieldType,
  parseSelectOptionTypeOptions,
  useCalendarLayoutSetting,
  useDatabase,
  useFieldSelector,
  usePrimaryFieldId,
  usePropertiesSelector,
} from '@/application/database-yjs';
import { useUpdateCalendarAddPageTemplatesDispatch } from '@/application/database-yjs/dispatch';
import { YjsDatabaseKey } from '@/application/types';
import { ReactComponent as PlusIcon } from '@/assets/icons/plus.svg';
import { ReactComponent as DeleteIcon } from '@/assets/icons/delete.svg';
import { Button } from '@/components/ui/button';

interface TemplateFieldInfo {
  id: string;
  name: string;
  type: FieldType;
}

function TemplateSelectValue({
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
      <option value=''>None</option>
      {options.map((option) => (
        <option key={option.id} value={option.id}>
          {option.name}
        </option>
      ))}
    </select>
  );
}

function TemplateDefaultValueControl({
  fieldId,
  name,
  type,
  value,
  onChange,
}: {
  fieldId: string;
  name: string;
  type: FieldType;
  value: string | boolean | undefined;
  onChange: (value: string | boolean) => void;
}) {
  if (type === FieldType.Checkbox) {
    return (
      <label className='flex cursor-pointer items-center gap-2 text-xs text-text-secondary'>
        <input
          type='checkbox'
          checked={Boolean(value)}
          onChange={(e) => onChange(e.target.checked)}
          className='h-4 w-4 accent-fill-theme-thick'
        />
        <span>Checked by default</span>
      </label>
    );
  }

  if (type === FieldType.SingleSelect || type === FieldType.MultiSelect) {
    return (
      <label className='flex flex-col gap-1 text-xs text-text-secondary'>
        <span>Default value</span>
        <TemplateSelectValue
          fieldId={fieldId}
          value={typeof value === 'string' ? value : ''}
          onChange={onChange}
        />
      </label>
    );
  }

  return (
    <label className='flex flex-col gap-1 text-xs text-text-secondary'>
      <span>Default value</span>
      <input
        type={type === FieldType.DateTime ? 'date' : type === FieldType.Number ? 'number' : 'text'}
        value={typeof value === 'string' ? value : ''}
        onChange={(e) => onChange(e.target.value)}
        className='h-8 w-full rounded-300 border border-border-primary bg-background-primary px-2 text-sm text-text-primary outline-none focus:border-border-theme-thick'
      />
    </label>
  );
}

function makeTemplateId() {
  return `template-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function CalendarTemplatesDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const layoutSetting = useCalendarLayoutSetting();
  const updateTemplates = useUpdateCalendarAddPageTemplatesDispatch();
  const database = useDatabase();
  const fieldsMap = database?.get(YjsDatabaseKey.fields);
  const { properties } = usePropertiesSelector();
  const primaryFieldId = usePrimaryFieldId();
  const [templates, setTemplates] = useState<CalendarPageTemplate[]>([]);

  const dateFieldId = useMemo(() => {
    if (layoutSetting.fieldId && properties.some((property) => property.id === layoutSetting.fieldId)) {
      const configured = properties.find((property) => property.id === layoutSetting.fieldId);

      if (configured?.type === FieldType.DateTime) return layoutSetting.fieldId;
    }

    return properties.find((property) => property.type === FieldType.DateTime)?.id || '';
  }, [layoutSetting.fieldId, properties]);

  const availableFields = useMemo<TemplateFieldInfo[]>(() => {
    if (!fieldsMap) return [];

    return properties
      .filter((property) => property.id !== dateFieldId && property.id !== primaryFieldId)
      .map((property) => {
        const field = fieldsMap.get(property.id);

        if (!field) return null;

        return {
          id: property.id,
          name: property.name || (field.get(YjsDatabaseKey.name) as string) || '',
          type: Number(field.get(YjsDatabaseKey.type)) as FieldType,
        };
      })
      .filter((field): field is TemplateFieldInfo => Boolean(field));
  }, [dateFieldId, fieldsMap, primaryFieldId, properties]);

  const baseFieldIds = useMemo(
    () => layoutSetting.addPageFieldIds.filter((id) => id !== dateFieldId && id !== primaryFieldId),
    [dateFieldId, layoutSetting.addPageFieldIds, primaryFieldId]
  );

  useEffect(() => {
    if (!open) return;
    const saved = layoutSetting.addPageTemplates;

    if (saved.length > 0) {
      setTemplates(
        saved.map((template) => ({
          ...template,
          icon: template.icon || '',
          fields: template.fields ? [...template.fields] : [...baseFieldIds],
          values: { ...(template.values || {}) },
          content: template.content || '',
        }))
      );
    } else {
      setTemplates([
        {
          id: makeTemplateId(),
          name: 'Default',
          title: layoutSetting.addPageDefaultTitle || '',
          icon: '',
          fields: [...baseFieldIds],
          values: {},
          content: '',
        },
      ]);
    }
    // Only reload when the dialog opens so local edits aren't overwritten live.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose, open]);

  if (!open) return null;

  const updateTemplate = (id: string, patch: Partial<CalendarPageTemplate>) => {
    setTemplates((prev) => prev.map((template) => (template.id === id ? { ...template, ...patch } : template)));
  };

  const toggleTemplateField = (templateId: string, fieldId: string) => {
    setTemplates((prev) =>
      prev.map((template) => {
        if (template.id !== templateId) return template;
        const fields = template.fields || [];
        const nextFields = fields.includes(fieldId)
          ? fields.filter((id) => id !== fieldId)
          : [...fields, fieldId];

        return { ...template, fields: nextFields };
      })
    );
  };

  const updateValue = (templateId: string, fieldId: string, value: string | boolean) => {
    setTemplates((prev) =>
      prev.map((template) =>
        template.id === templateId
          ? {
              ...template,
              values: {
                ...(template.values || {}),
                [fieldId]: value,
              },
            }
          : template
      )
    );
  };

  const addTemplate = () => {
    setTemplates((prev) => [
      ...prev,
      {
        id: makeTemplateId(),
        name: `Template ${prev.length + 1}`,
        title: '',
        icon: '',
        fields: [],
        values: {},
        content: '',
      },
    ]);
  };

  const deleteTemplate = (id: string) => {
    setTemplates((prev) => prev.filter((template) => template.id !== id));
  };

  const handleSave = () => {
    const cleaned = templates.map((template, index) => ({
      ...template,
      name: template.name.trim() || `Template ${index + 1}`,
      title: template.title.trim(),
      icon: template.icon?.trim() || '',
      fields: template.fields || [],
      content: template.content || '',
    }));

    updateTemplates(cleaned);
    onClose();
  };

  return createPortal(
    <div
      className='pointer-events-auto fixed inset-0 z-[220] flex items-center justify-center bg-black/30 p-4'
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        data-testid='calendar-templates-dialog'
        className='pointer-events-auto flex max-h-[82vh] w-full max-w-[680px] flex-col gap-3 rounded-500 border border-border-primary bg-background-primary p-4 text-text-primary shadow-menu'
      >
        <div className='flex items-center justify-between gap-3'>
          <div>
            <div className='text-base font-semibold'>Page templates</div>
            <div className='text-xs text-text-secondary'>
              Each template has its own icon, default title, properties, values and page content.
            </div>
          </div>
          <Button variant='ghost' size='sm' onClick={onClose}>
            Close
          </Button>
        </div>

        <div className='flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1'>
          {templates.length === 0 && (
            <div className='rounded-400 border border-dashed border-border-primary p-4 text-center text-sm text-text-secondary'>
              No templates yet. The Add page panel will only offer an empty page.
            </div>
          )}

          {templates.map((template, index) => {
            const selectedFields = template.fields || [];

            return (
              <div
                key={template.id}
                className='flex flex-col gap-3 rounded-400 border border-border-primary bg-fill-content/40 p-3'
              >
                <div className='flex items-center gap-2'>
                  <input
                    aria-label='Template icon'
                    value={template.icon || ''}
                    onChange={(e) => updateTemplate(template.id, { icon: e.target.value.slice(0, 4) })}
                    placeholder='📄'
                    className='h-8 w-10 shrink-0 rounded-300 border border-border-primary bg-background-primary px-1 text-center text-base text-text-primary outline-none focus:border-border-theme-thick'
                  />
                  <input
                    aria-label='Template name'
                    value={template.name}
                    onChange={(e) => updateTemplate(template.id, { name: e.target.value })}
                    placeholder={`Template ${index + 1}`}
                    className='h-8 min-w-0 flex-1 rounded-300 border border-border-primary bg-background-primary px-2 text-sm font-medium text-text-primary outline-none focus:border-border-theme-thick'
                  />
                  <Button
                    variant='ghost'
                    size='icon-sm'
                    aria-label='Delete template'
                    danger
                    onClick={() => deleteTemplate(template.id)}
                  >
                    <DeleteIcon />
                  </Button>
                </div>

                <label className='flex flex-col gap-1 text-xs text-text-secondary'>
                  <span>Default title</span>
                  <input
                    aria-label='Default title'
                    value={template.title}
                    onChange={(e) => updateTemplate(template.id, { title: e.target.value })}
                    placeholder='Untitled'
                    className='h-8 w-full rounded-300 border border-border-primary bg-background-primary px-2 text-sm text-text-primary outline-none focus:border-border-theme-thick'
                  />
                </label>

                <div className='flex flex-col gap-1.5 rounded-300 border border-border-primary/60 p-2'>
                  <div className='text-[11px] font-medium uppercase tracking-wide text-text-tertiary'>
                    Properties for this template
                  </div>
                  {availableFields.length === 0 ? (
                    <div className='text-xs text-text-tertiary'>No additional properties in this database.</div>
                  ) : (
                    <div className='flex max-h-[220px] flex-col gap-1.5 overflow-y-auto pr-1'>
                      {availableFields.map((field) => {
                        const included = selectedFields.includes(field.id);

                        return (
                          <div key={field.id} className='flex flex-col gap-1'>
                            <label className='flex cursor-pointer items-center gap-2 text-sm text-text-primary'>
                              <input
                                type='checkbox'
                                checked={included}
                                onChange={() => toggleTemplateField(template.id, field.id)}
                                className='h-4 w-4 accent-fill-theme-thick'
                              />
                              <span>{field.name}</span>
                            </label>
                            {included && (
                              <div className='pl-6'>
                                <TemplateDefaultValueControl
                                  fieldId={field.id}
                                  name={field.name}
                                  type={field.type}
                                  value={template.values?.[field.id]}
                                  onChange={(value) => updateValue(template.id, field.id, value)}
                                />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <label className='flex flex-col gap-1 text-xs text-text-secondary'>
                  <span>Page content</span>
                  <textarea
                    aria-label='Page content'
                    value={template.content || ''}
                    onChange={(e) => updateTemplate(template.id, { content: e.target.value })}
                    rows={3}
                    placeholder='Initial text for the page body...'
                    className='min-h-[72px] w-full resize-y rounded-300 border border-border-primary bg-background-primary px-2 py-1.5 text-sm text-text-primary outline-none focus:border-border-theme-thick'
                  />
                </label>
              </div>
            );
          })}

          <Button variant='outline' size='sm' className='w-fit' onClick={addTemplate}>
            <PlusIcon className='h-4 w-4' />
            New template
          </Button>
        </div>

        <div className='flex items-center justify-end gap-2 border-t border-border-primary pt-3'>
          <Button variant='outline' onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={handleSave}>Save templates</Button>
        </div>
      </div>
    </div>,
    document.body
  );
}

export default CalendarTemplatesDialog;
