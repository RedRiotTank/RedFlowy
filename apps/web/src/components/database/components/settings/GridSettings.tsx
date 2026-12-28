import { useDatabaseViewLayout } from '@/application/database-yjs';
import { DatabaseViewLayout } from '@/application/types';
import Layout from '@/components/database/components/settings/Layout';
import Properties from '@/components/database/components/settings/Properties';
import CalendarSettings from '@/components/database/components/settings/CalendarSettings';
import NewPropertyDialog from '@/components/database/components/settings/NewPropertyDialog';
import CalendarTemplatesDialog from '@/components/database/components/settings/CalendarTemplatesDialog';
import DeletePropertyConfirm from '@/components/database/components/property/DeletePropertyConfirm';
import {
  DropdownMenu,
  DropdownMenuContent, DropdownMenuTrigger, DropdownMenuGroup,
} from '@/components/ui/dropdown-menu';
import React, { useState } from 'react';

function GridSettings ({
  children,
}: {
  children: React.ReactNode;
}) {

  const [newPropertyOpen, setNewPropertyOpen] = useState(false);
  const [deleteFieldId, setDeleteFieldId] = useState<string | null>(null);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const rawLayout = useDatabaseViewLayout();
  const layout = rawLayout === null ? DatabaseViewLayout.Grid : rawLayout;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <div className={'h-7 w-7'}>{children}</div>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          onCloseAutoFocus={e => e.preventDefault()}
          side={'bottom'}
          align={'end'}
          className={'!min-w-[120px]'}
        >
          <DropdownMenuGroup>
            <Properties
              onRequestNewProperty={() => setNewPropertyOpen(true)}
              onRequestDelete={(fieldId) => setDeleteFieldId(fieldId)}
            />
            {layout === DatabaseViewLayout.Calendar && (
              <CalendarSettings onManageTemplates={() => setTemplatesOpen(true)} />
            )}
            <Layout currentLayout={layout} />
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <NewPropertyDialog
        open={newPropertyOpen}
        onClose={() => setNewPropertyOpen(false)}
      />
      <DeletePropertyConfirm
        open={Boolean(deleteFieldId)}
        fieldId={deleteFieldId || ''}
        onClose={() => setDeleteFieldId(null)}
      />
      <CalendarTemplatesDialog
        open={templatesOpen}
        onClose={() => setTemplatesOpen(false)}
      />
    </>
  );
}

export default GridSettings;