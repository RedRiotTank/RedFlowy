import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useDatabaseViewLayout } from '@/application/database-yjs';
import { DatabaseViewLayout } from '@/application/types';
import DeletePropertyConfirm from '@/components/database/components/property/DeletePropertyConfirm';
import BoardSettingGroup from '@/components/database/components/settings/BoardSettingGroup';
import Layout from '@/components/database/components/settings/Layout';
import RowLayoutSettingsDialog from '@/components/database/components/settings/RowLayoutSettingsDialog';
import NewPropertyDialog from '@/components/database/components/settings/NewPropertyDialog';
import Properties from '@/components/database/components/settings/Properties';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

function ListSettings({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation();
  const [newPropertyOpen, setNewPropertyOpen] = useState(false);
  const [rowLayoutOpen, setRowLayoutOpen] = useState(false);
  const [deleteFieldId, setDeleteFieldId] = useState<string | null>(null);
  const rawLayout = useDatabaseViewLayout();
  const layout = rawLayout === null ? DatabaseViewLayout.List : rawLayout;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <div className={'h-7 w-7'}>{children}</div>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          onCloseAutoFocus={(e) => e.preventDefault()}
          side={'bottom'}
          align={'end'}
          className={'!min-w-[120px]'}
        >
          <DropdownMenuGroup>
            <Properties
              onRequestNewProperty={() => setNewPropertyOpen(true)}
              onRequestDelete={(fieldId) => setDeleteFieldId(fieldId)}
            />
            <Layout currentLayout={layout} />
            <DropdownMenuItem data-testid='row-layout-settings-menu-item' onSelect={() => setRowLayoutOpen(true)}>
              {t('grid.settings.rowLayout.menu')}
            </DropdownMenuItem>
            <BoardSettingGroup allowNone />
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <NewPropertyDialog open={newPropertyOpen} onClose={() => setNewPropertyOpen(false)} />
      <DeletePropertyConfirm
        open={Boolean(deleteFieldId)}
        fieldId={deleteFieldId || ''}
        onClose={() => setDeleteFieldId(null)}
      />
      <RowLayoutSettingsDialog open={rowLayoutOpen} onClose={() => setRowLayoutOpen(false)} />
    </>
  );
}

export default ListSettings;
