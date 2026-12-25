import { GALLERY_TEXT_FIELD_ID } from '@/application/database-yjs';
import { FieldId, YjsDatabaseKey } from '@/application/types';
import { useFieldSelector } from '@/application/database-yjs';
import FieldCustomIcon from '@/components/database/components/field/FieldCustomIcon';
import { ReactComponent as TextSvg } from '@/assets/icons/database/text.svg';
import { cn } from '@/lib/utils';
import React from 'react';

export function FieldDisplay ({ fieldId, ...props }: { fieldId: FieldId } & React.HTMLAttributes<HTMLDivElement>) {
  const { field } = useFieldSelector(fieldId);
  const name = field?.get(YjsDatabaseKey.name);

  if (fieldId === GALLERY_TEXT_FIELD_ID) {
    return (
      <div {...props} className={cn('flex items-center gap-[10px]', props.className)}>
        <TextSvg className='h-5 w-5 text-text-secondary' />
        <div className={'flex-1 truncate'}>text</div>
      </div>
    );
  }

  if (!field) return null;

  return (
    <div {...props} className={cn('flex items-center gap-[10px]', props.className)}>
      <FieldCustomIcon fieldId={fieldId} />
      <div className={'flex-1 truncate'}>{name}</div>
    </div>
  );
}

export default FieldDisplay;
