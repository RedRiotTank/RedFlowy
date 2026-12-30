import { useDatabaseViewLayout } from '@/application/database-yjs';
import { DatabaseViewLayout } from '@/application/types';
import Layout from '@/components/database/components/settings/Layout';
import RowLayoutSettingsDialog from '@/components/database/components/settings/RowLayoutSettingsDialog';
import Properties from '@/components/database/components/settings/Properties';
import CalendarSettings from '@/components/database/components/settings/CalendarSettings';
import TimelineSettings from '@/components/database/components/settings/TimelineSettings';
import NewPropertyDialog from '@/components/database/components/settings/NewPropertyDialog';
import CalendarTemplatesDialog from '@/components/database/components/settings/CalendarTemplatesDialog';
import DeletePropertyConfirm from '@/components/database/components/property/DeletePropertyConfirm';
import {
  DropdownMenu,
  DropdownMenuContent, DropdownMenuTrigger, DropdownMenuGroup,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';

function GridSettings ({
  children,
}: {
  children: React.ReactNode;
}) {

  const { t } = useTranslation();
  const [newPropertyOpen, setNewPropertyOpen] = useState(false);
  const [rowLayoutOpen, setRowLayoutOpen] = useState(false);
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
            {layout === DatabaseViewLayout.Timeline && <TimelineSettings />}
            <Layout currentLayout={layout} />
            <DropdownMenuItem data-testid='row-layout-settings-menu-item' onSelect={() => setRowLayoutOpen(true)}>
              {t('grid.settings.rowLayout.menu')}
            </DropdownMenuItem>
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
      <RowLayoutSettingsDialog open={rowLayoutOpen} onClose={() => setRowLayoutOpen(false)} />
    </>
  );
}

export default GridSettings;