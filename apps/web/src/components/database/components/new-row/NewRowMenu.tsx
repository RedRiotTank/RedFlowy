import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import {
  useDatabaseContext,
  useDatabaseView,
  usePrimaryFieldId,
  useReadOnly,
} from '@/application/database-yjs';
import { useNewRowDispatch } from '@/application/database-yjs/dispatch';
import { RowTemplate, useRowTemplates } from '@/application/database-yjs/rowTemplates';
import { DatabaseViewLayout, YjsDatabaseKey } from '@/application/types';
import { ReactComponent as ChevronDownIcon } from '@/assets/icons/alt_arrow_down.svg';
import { ReactComponent as PlusIcon } from '@/assets/icons/plus.svg';
import RowTemplatesDialog from '@/components/database/components/new-row/RowTemplatesDialog';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

function NewRowMenu() {
  const { t } = useTranslation();
  const view = useDatabaseView();
  const layout = Number(view?.get(YjsDatabaseKey.layout));
  const readOnly = useReadOnly();
  const { onRendered } = useDatabaseContext();
  const onNewRow = useNewRowDispatch();
  const primaryFieldId = usePrimaryFieldId();
  const templates = useRowTemplates();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [creating, setCreating] = useState(false);

  const supported = useMemo(
    () =>
      [
        DatabaseViewLayout.Grid,
        DatabaseViewLayout.Board,
        DatabaseViewLayout.List,
        DatabaseViewLayout.Gallery,
      ].includes(layout),
    [layout]
  );

  const createBlank = useCallback(async () => {
    if (creating) return;
    setCreating(true);
    try {
      await onNewRow({ tailing: true });
      onRendered?.();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to create page');
    } finally {
      setCreating(false);
    }
  }, [creating, onNewRow, onRendered]);

  const createFromTemplate = useCallback(
    async (template: RowTemplate) => {
      if (creating) return;
      setCreating(true);
      try {
        const cellsData: Record<string, string> = {
          ...(template.cellsData || {}),
        };

        if (template.title?.trim() && primaryFieldId) {
          cellsData[primaryFieldId] = template.title.trim();
        }

        await onNewRow({
          cellsData,
          tailing: true,
        });
        onRendered?.();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Failed to create page from template');
      } finally {
        setCreating(false);
      }
    },
    [creating, onNewRow, onRendered, primaryFieldId]
  );

  if (readOnly || !supported) return null;

  return (
    <>
      <div className='flex items-center' data-testid='database-new-row-menu'>
        <Button
          size='sm'
          variant='outline'
          loading={creating}
          onClick={() => void createBlank()}
          className='h-8 rounded-r-none border-r-0 px-2.5 text-xs'
        >
          <PlusIcon className='h-4 w-4' />
          {t('newPageText')}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              size='icon-sm'
              variant='outline'
              aria-label='Choose row template'
              title='Choose row template'
              className='h-8 w-7 rounded-l-none px-0'
            >
              <ChevronDownIcon className='h-4 w-4' />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align='end'
            className='z-[220] min-w-[220px]'
            onCloseAutoFocus={(event) => event.preventDefault()}
          >
            <DropdownMenuLabel>Row templates</DropdownMenuLabel>
            {templates.length === 0 ? (
              <DropdownMenuItem disabled>No row templates yet</DropdownMenuItem>
            ) : (
              templates.map((template) => (
                <DropdownMenuItem
                  key={template.id}
                  disabled={creating}
                  onSelect={() => void createFromTemplate(template)}
                >
                  <div className='flex min-w-0 flex-1 flex-col'>
                    <span className='truncate'>{template.name}</span>
                    {template.title ? (
                      <span className='truncate text-[11px] text-text-tertiary'>
                        Title: {template.title}
                      </span>
                    ) : null}
                  </div>
                </DropdownMenuItem>
              ))
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() => {
                setDialogOpen(true);
              }}
            >
              Manage templates...
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <RowTemplatesDialog open={dialogOpen} onClose={() => setDialogOpen(false)} />
    </>
  );
}

export default NewRowMenu;
