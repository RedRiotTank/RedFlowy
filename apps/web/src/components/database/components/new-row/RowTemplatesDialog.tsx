import dayjs from 'dayjs';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';

import {
  FieldType,
  parseSelectOptionTypeOptions,
  useFieldsSelector,
  usePrimaryFieldId,
  useReadOnly,
} from '@/application/database-yjs';
import { RowTemplate, useRowTemplates, useUpdateRowTemplatesDispatch } from '@/application/database-yjs/rowTemplates';
import { useFieldSelector } from '@/application/database-yjs/selector';
import { FieldVisibility } from '@/application/database-yjs/database.type';
import { YjsDatabaseKey } from '@/application/types';
import { ReactComponent as DeleteIcon } from '@/assets/icons/delete.svg';
import { ReactComponent as EditIcon } from '@/assets/icons/edit.svg';
import { ReactComponent as PlusIcon } from '@/assets/icons/plus.svg';
import FieldDisplay from '@/components/database/components/field/FieldDisplay';
import { Button } from '@/components/ui/button';

const ALL_FIELD_VISIBILITIES = [
  FieldVisibility.AlwaysShown,
  FieldVisibility.HideWhenEmpty,
  FieldVisibility.AlwaysHidden,
];

function makeTemplateId() {
  return `row-template-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function TemplatePropertyInput({
  fieldId,
  value,
  onChange,
}: {
  fieldId: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const { field } = useFieldSelector(fieldId);
  const fieldType = Number(field?.get(YjsDatabaseKey.type)) as FieldType;
  const options = useMemo(() => {
    if (!field || ![FieldType.SingleSelect, FieldType.MultiSelect].includes(fieldType)) return [];
    return parseSelectOptionTypeOptions(field)?.options || [];
  }, [field, fieldType]);

  if ([FieldType.SingleSelect, FieldType.MultiSelect].includes(fieldType)) {
    if (fieldType === FieldType.SingleSelect) {
      return (
        <select
          value={value || ''}
          onChange={(event) => onChange(event.target.value)}
          className='h-8 w-full rounded-300 border border-border-primary bg-background-primary px-2 text-xs text-text-primary outline-none focus:border-border-theme-thick'
        >
          <option value=''>Unset</option>
          {options.map((option) => (
            <option key={option.id} value={option.id}>
              {option.name}
            </option>
          ))}
        </select>
      );
    }

    const selected = value ? value.split(',').filter(Boolean) : [];

    return (
      <div className='flex flex-wrap gap-1.5'>
        {options.length === 0 ? (
          <span className='text-xs text-text-tertiary'>No options</span>
        ) : (
          options.map((option) => {
            const checked = selected.includes(option.id);

            return (
              <label
                key={option.id}
                className='flex cursor-pointer items-center gap-1.5 rounded-200 border border-border-primary px-1.5 py-1 text-xs text-text-primary'
              >
                <input
                  type='checkbox'
                  checked={checked}
                  onChange={() => {
                    const next = checked
                      ? selected.filter((id) => id !== option.id)
                      : [...selected, option.id];

                    onChange(next.join(','));
                  }}
                  className='h-3.5 w-3.5 accent-fill-theme-thick'
                />
                {option.name}
              </label>
            );
          })
        )}
      </div>
    );
  }

  if (fieldType === FieldType.Checkbox) {
    return (
      <select
        value={value || ''}
        onChange={(event) => onChange(event.target.value)}
        className='h-8 w-full rounded-300 border border-border-primary bg-background-primary px-2 text-xs text-text-primary outline-none focus:border-border-theme-thick'
      >
        <option value=''>Unset</option>
        <option value='Yes'>Checked</option>
        <option value='No'>Unchecked</option>
      </select>
    );
  }

  if (fieldType === FieldType.DateTime) {
    const dateValue = (() => {
      if (!value) return '';

      try {
        const parsed = /^\d+$/.test(value) ? dayjs.unix(Number(value)) : dayjs(value);

        return parsed.isValid() ? parsed.format('YYYY-MM-DD') : '';
      } catch {
        return '';
      }
    })();

    return (
      <input
        type='date'
        value={dateValue}
        onChange={(event) => {
          if (!event.target.value) {
            onChange('');
            return;
          }

          onChange(dayjs(event.target.value).startOf('day').unix().toString());
        }}
        className='h-8 w-full rounded-300 border border-border-primary bg-background-primary px-2 text-xs text-text-primary outline-none focus:border-border-theme-thick'
      />
    );
  }

  if (fieldType === FieldType.Number) {
    return (
      <input
        type='number'
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder='Default value'
        className='h-8 w-full rounded-300 border border-border-primary bg-background-primary px-2 text-xs text-text-primary outline-none focus:border-border-theme-thick'
      />
    );
  }

  return (
    <input
      type='text'
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder='Default value'
      className='h-8 w-full rounded-300 border border-border-primary bg-background-primary px-2 text-xs text-text-primary outline-none focus:border-border-theme-thick'
    />
  );
}

function RowTemplatesDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const readOnly = useReadOnly();
  const savedTemplates = useRowTemplates();
  const updateTemplates = useUpdateRowTemplatesDispatch();
  const fields = useFieldsSelector(ALL_FIELD_VISIBILITIES);
  const primaryFieldId = usePrimaryFieldId();
  const [templates, setTemplates] = useState<RowTemplate[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  const [values, setValues] = useState<Record<string, string>>({});

  const propertyFields = useMemo(() => {
    return fields.filter((field) => field.fieldId !== primaryFieldId);
  }, [fields, primaryFieldId]);

  useEffect(() => {
    if (!open) return;
    setTemplates(
      savedTemplates.map((template) => ({
        ...template,
        cellsData: { ...(template.cellsData || {}) },
      }))
    );
    setEditingId(null);
    setName('');
    setTitle('');
    setValues({});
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

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setTitle('');
    setValues({});
  };

  const startEdit = (template: RowTemplate) => {
    setEditingId(template.id);
    setName(template.name);
    setTitle(template.title || '');
    setValues({ ...(template.cellsData || {}) });
  };

  const handleSaveForm = () => {
    const trimmedName = name.trim();

    if (!trimmedName) {
      toast.error('Please enter a template name');
      return;
    }

    const cellsData: Record<string, string> = {};

    Object.entries(values).forEach(([fieldId, value]) => {
      if (value !== undefined && value !== null && value !== '') {
        cellsData[fieldId] = value;
      }
    });

    const nextTemplate: RowTemplate = {
      id: editingId || makeTemplateId(),
      name: trimmedName,
      title: title.trim() || undefined,
      cellsData,
    };

    setTemplates((prev) => {
      if (editingId) {
        return prev.map((template) => (template.id === editingId ? nextTemplate : template));
      }

      return [...prev, nextTemplate];
    });
    resetForm();
  };

  const handleDelete = (id: string) => {
    setTemplates((prev) => prev.filter((template) => template.id !== id));
    if (editingId === id) resetForm();
  };

  const handleCommit = () => {
    updateTemplates(templates);
    onClose();
  };

  return createPortal(
    <div
      className='pointer-events-auto fixed inset-0 z-[230] flex items-center justify-center bg-black/30 p-4'
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        data-testid='row-templates-dialog'
        className='pointer-events-auto flex max-h-[88vh] w-full max-w-[720px] flex-col gap-3 rounded-500 border border-border-primary bg-background-primary p-4 text-text-primary shadow-menu'
      >
        <div className='flex items-center justify-between gap-3'>
          <div>
            <div className='text-base font-semibold'>Row templates</div>
            <div className='text-xs text-text-secondary'>
              Predefine a title and property values for new rows. View filters are applied first, then these values override them.
            </div>
          </div>
          <Button variant='ghost' size='sm' onClick={onClose}>
            Close
          </Button>
        </div>

        <div className='flex flex-col gap-3 rounded-400 border border-border-primary bg-fill-content/40 p-3'>
          <div className='text-sm font-medium'>{editingId ? 'Edit template' : 'New template'}</div>
          <div className='grid gap-2 sm:grid-cols-2'>
            <label className='flex flex-col gap-1 text-xs text-text-secondary'>
              <span>Template name</span>
              <input
                aria-label='Template name'
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder='e.g. Weekly task'
                className='h-8 rounded-300 border border-border-primary bg-background-primary px-2 text-sm text-text-primary outline-none focus:border-border-theme-thick'
              />
            </label>
            <label className='flex flex-col gap-1 text-xs text-text-secondary'>
              <span>Default title (optional)</span>
              <input
                aria-label='Default title'
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder='Optional page title'
                className='h-8 rounded-300 border border-border-primary bg-background-primary px-2 text-sm text-text-primary outline-none focus:border-border-theme-thick'
              />
            </label>
          </div>

          {propertyFields.length > 0 && (
            <div className='flex max-h-[260px] flex-col gap-2 overflow-y-auto pr-1'>
              <div className='text-xs font-medium text-text-secondary'>Default property values</div>
              {propertyFields.map((field) => (
                <div key={field.fieldId} className='grid grid-cols-[minmax(120px,180px)_1fr] items-center gap-2'>
                  <div className='min-w-0 truncate'>
                    <FieldDisplay fieldId={field.fieldId} />
                  </div>
                  <TemplatePropertyInput
                    fieldId={field.fieldId}
                    value={values[field.fieldId] || ''}
                    onChange={(value) =>
                      setValues((prev) => ({
                        ...prev,
                        [field.fieldId]: value,
                      }))
                    }
                  />
                </div>
              ))}
            </div>
          )}

          <div className='flex items-center justify-end gap-2'>
            {editingId && (
              <Button variant='ghost' size='sm' onClick={resetForm}>
                Cancel edit
              </Button>
            )}
            <Button size='sm' onClick={handleSaveForm}>
              <PlusIcon className='h-4 w-4' />
              {editingId ? 'Update template' : 'Add template'}
            </Button>
          </div>
        </div>

        <div className='flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pr-1'>
          {templates.length === 0 ? (
            <div className='rounded-400 border border-dashed border-border-primary p-4 text-center text-sm text-text-secondary'>
              No row templates yet. Add one above, then use the New dropdown to create rows from it.
            </div>
          ) : (
            templates.map((template) => (
              <div
                key={template.id}
                className='flex items-center gap-2 rounded-400 border border-border-primary bg-fill-content/40 p-2.5'
              >
                <div className='min-w-0 flex-1'>
                  <div className='truncate text-sm font-medium text-text-primary'>{template.name}</div>
                  <div className='truncate text-[11px] text-text-tertiary'>
                    {template.title ? `Title: ${template.title} · ` : ''}
                    {Object.keys(template.cellsData || {}).length} properties
                  </div>
                </div>
                <Button
                  variant='outline'
                  size='sm'
                  disabled={readOnly}
                  onClick={() => startEdit(template)}
                >
                  <EditIcon className='h-4 w-4' />
                  Edit
                </Button>
                <Button
                  variant='ghost'
                  size='icon-sm'
                  aria-label='Delete template'
                  danger
                  disabled={readOnly}
                  onClick={() => handleDelete(template.id)}
                >
                  <DeleteIcon />
                </Button>
              </div>
            ))
          )}
        </div>

        <div className='flex items-center justify-end gap-2 border-t border-border-primary pt-3'>
          <Button variant='outline' onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={readOnly} onClick={handleCommit}>
            Save templates
          </Button>
        </div>
      </div>
    </div>,
    document.body
  );
}

export default RowTemplatesDialog;
