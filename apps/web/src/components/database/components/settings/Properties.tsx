import { GALLERY_TEXT_FIELD_ID, usePropertiesSelector } from '@/application/database-yjs';
import Property from '@/components/database/components/settings/Property';
import {
  PropertyDragContext,
  usePropertyDragContextValue,
} from '@/components/database/components/settings/usePropertyDragContext';
import {
  DropdownMenuPortal,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@/components/ui/dropdown-menu';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { ReactComponent as Checklist } from '@/assets/icons/database/checklist.svg';
import { ReactComponent as PlusIcon } from '@/assets/icons/plus.svg';

function Properties ({
  onRequestNewProperty,
  onRequestDelete,
}: {
  onRequestNewProperty?: () => void;
  onRequestDelete?: (fieldId: string) => void;
}) {
  const { t } = useTranslation();
  const { properties } = usePropertiesSelector(undefined, true);
  const textProperty = properties.find((property) => property.id === GALLERY_TEXT_FIELD_ID);
  const draggableProperties = properties.filter((property) => property.id !== GALLERY_TEXT_FIELD_ID);

  const [container, setContainer] = React.useState<HTMLDivElement | null>(null);
  const contextValue = usePropertyDragContextValue(draggableProperties, container);

  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <Checklist />
        {t('grid.settings.properties')}
      </DropdownMenuSubTrigger>
      <DropdownMenuPortal>
        <DropdownMenuSubContent
          className={'max-h-[450px] max-w-[240px] appflowy-scroller overflow-y-auto'}
          ref={setContainer}
        >
          <PropertyDragContext.Provider value={contextValue}>
            {textProperty && (
              <Property
                key={textProperty.id}
                property={textProperty}
                fixed
              />
            )}
            {draggableProperties.map(property => (
              <Property
                key={property.id}
                property={property}
                onRequestDelete={onRequestDelete}
              />
            ))}
          </PropertyDragContext.Provider>
          {onRequestNewProperty && (
            <>
              <div className='my-1 border-t border-border-primary' />
              <button
                type='button'
                onClick={(event) => {
                  event.stopPropagation();
                  onRequestNewProperty();
                }}
                className='flex min-h-[32px] w-full items-center gap-2 rounded-300 px-2 py-1.5 text-sm text-text-secondary hover:bg-fill-content-hover hover:text-text-primary'
              >
                <PlusIcon className='h-4 w-4' />
                {t('grid.field.newProperty')}
              </button>
            </>
          )}
        </DropdownMenuSubContent>

      </DropdownMenuPortal>
    </DropdownMenuSub>

  );
}

export default Properties;