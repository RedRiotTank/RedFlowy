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

function Properties () {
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
              />
            ))}
          </PropertyDragContext.Provider>
        </DropdownMenuSubContent>

      </DropdownMenuPortal>
    </DropdownMenuSub>

  );
}

export default Properties;