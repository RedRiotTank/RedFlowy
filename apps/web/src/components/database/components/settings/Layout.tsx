import { useDatabaseViewId } from '@/application/database-yjs';
import { useUpdateDatabaseLayout } from '@/application/database-yjs/dispatch';
import { DatabaseViewLayout } from '@/application/types';
import DatabaseLayoutIcon from '@/components/database/components/tabs/DatabaseLayoutIcon';
import { useMemo } from 'react';
import {
  DropdownMenuPortal,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuItem, DropdownMenuItemTick,
} from '@/components/ui/dropdown-menu';
import { useTranslation } from 'react-i18next';
import { ReactComponent as LayoutIcon } from '@/assets/icons/layout.svg';

function Layout ({
  currentLayout,
}: {
  currentLayout: DatabaseViewLayout;
}) {
  const { t } = useTranslation();

  const viewId = useDatabaseViewId();
  const updateLayout = useUpdateDatabaseLayout(viewId);
  const options = useMemo(() => [{
    value: DatabaseViewLayout.Grid,
    label: t('grid.settings.viewLayouts.table'),
    testId: 'table',
  }, {
    value: DatabaseViewLayout.Board,
    label: t('grid.settings.viewLayouts.board'),
    testId: 'board',
  }, {
    value: DatabaseViewLayout.Calendar,
    label: t('grid.settings.viewLayouts.calendar'),
    testId: 'calendar',
  }, {
    value: DatabaseViewLayout.List,
    label: t('grid.settings.viewLayouts.list'),
    testId: 'list',
  }, {
    value: DatabaseViewLayout.Gallery,
    label: t('grid.settings.viewLayouts.gallery'),
    testId: 'gallery',
  }, {
    value: DatabaseViewLayout.Timeline,
    label: t('grid.settings.viewLayouts.timeline'),
    testId: 'timeline',
  }], [t]);

  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <LayoutIcon />
        {t('grid.settings.layout')}
      </DropdownMenuSubTrigger>
      <DropdownMenuPortal>
        <DropdownMenuSubContent
          className={'max-w-[240px] appflowy-scroller overflow-y-auto'}
        >
          {options.map((option) => (
            <DropdownMenuItem
              key={option.value}
              className={'w-full'}
              data-testid={`change-view-layout-${option.testId}`}
              onSelect={() => {
                updateLayout(option.value);
              }}
            >
              <div className={'flex items-center gap-2'}>
                <DatabaseLayoutIcon layout={option.value} />
                {option.label}
              </div>
              {currentLayout === option.value && <DropdownMenuItemTick />}

            </DropdownMenuItem>
          ))}
        </DropdownMenuSubContent>
      </DropdownMenuPortal>
    </DropdownMenuSub>
  );
}

export default Layout;