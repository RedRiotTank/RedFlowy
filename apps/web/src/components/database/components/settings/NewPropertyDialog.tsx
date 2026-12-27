import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { FieldType } from '@/application/database-yjs';
import { useNewPropertyDispatch, useSwitchPropertyType } from '@/application/database-yjs/dispatch';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const FIELD_TYPES: { value: FieldType; label: string }[] = [
  { value: FieldType.RichText, label: 'Text' },
  { value: FieldType.Number, label: 'Number' },
  { value: FieldType.Checkbox, label: 'Checkbox' },
  { value: FieldType.SingleSelect, label: 'Select' },
  { value: FieldType.MultiSelect, label: 'Multi-select' },
  { value: FieldType.DateTime, label: 'Date' },
  { value: FieldType.URL, label: 'URL' },
];

function NewPropertyDialog({
  open,
  onClose,
  initialType = FieldType.RichText,
}: {
  open: boolean;
  onClose: () => void;
  initialType?: FieldType;
}) {
  const [name, setName] = useState('');
  const [type, setType] = useState<FieldType>(initialType);
  const onNewProperty = useNewPropertyDispatch();
  const switchPropertyType = useSwitchPropertyType();
  const typeOptions = FIELD_TYPES;

  useEffect(() => {
    if (open) {
      setName('');
      setType(initialType);
    }
  }, [initialType, open]);

  const handleCreate = () => {
    const trimmed = name.trim();

    if (!trimmed) {
      toast.error('Please enter a property name');
      return;
    }

    try {
      const fieldId = onNewProperty(FieldType.RichText, { name: trimmed });

      if (type !== FieldType.RichText) {
        switchPropertyType(fieldId, type);
      }

      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to create property');
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(status) => {
        if (!status) onClose();
      }}
    >
      <DialogContent
        onCloseAutoFocus={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') {
            e.preventDefault();
            handleCreate();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>New property</DialogTitle>
          <DialogDescription>
            The field is added to the database schema and appears in each view's visibility settings.
          </DialogDescription>
        </DialogHeader>
        <div className='flex flex-col gap-3 py-2'>
          <label className='flex flex-col gap-1 text-xs text-text-secondary'>
            <span>Name</span>
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder='Property name'
              className='h-8 w-full rounded-300 border border-border-primary bg-background-primary px-2 text-sm text-text-primary outline-none focus:border-border-theme-thick'
            />
          </label>
          <label className='flex flex-col gap-1 text-xs text-text-secondary'>
            <span>Type</span>
            <select
              value={type}
              onChange={(e) => setType(Number(e.target.value) as FieldType)}
              className='h-8 w-full rounded-300 border border-border-primary bg-background-primary px-2 text-sm text-text-primary outline-none focus:border-border-theme-thick'
            >
              {typeOptions.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <DialogFooter>
          <Button variant='outline' onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={handleCreate}>Create property</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default NewPropertyDialog;
