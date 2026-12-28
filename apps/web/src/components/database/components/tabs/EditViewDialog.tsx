import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { useUpdateDatabaseView, useUpdateDatabaseViewLayoutDispatch } from '@/application/database-yjs/dispatch';
import { DatabaseViewLayout, View, ViewIconType, YDatabaseView, YjsDatabaseKey } from '@/application/types';
import ViewLayoutPicker from '@/components/database/components/tabs/ViewLayoutPicker';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';

export function EditViewDialog({
  open,
  viewId,
  folderView,
  databaseView,
  onClose,
  onSaved,
}: {
  open: boolean;
  viewId: string;
  folderView?: View | null;
  databaseView?: YDatabaseView | null;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const { t } = useTranslation();
  const nameId = useId();
  const updateView = useUpdateDatabaseView();
  const updateLayout = useUpdateDatabaseViewLayoutDispatch();
  const currentLayout = Number(databaseView?.get(YjsDatabaseKey.layout)) as DatabaseViewLayout;
  const currentName =
    folderView?.name || String(databaseView?.get(YjsDatabaseKey.name) || '').trim();
  const [name, setName] = useState(currentName);
  const [layout, setLayout] = useState<DatabaseViewLayout>(
    Number.isNaN(currentLayout) ? DatabaseViewLayout.Grid : currentLayout
  );
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(currentName);
    setLayout(Number.isNaN(currentLayout) ? DatabaseViewLayout.Grid : currentLayout);
  }, [currentLayout, currentName, open, viewId]);

  const handleSave = async () => {
    const trimmed = name.trim();

    if (!trimmed) {
      toast.warning(t('web.error.pageNameIsEmpty'));
      return;
    }

    setLoading(true);
    try {
      await updateView(viewId, {
        name: trimmed,
        ...(folderView?.icon ? { icon: folderView.icon } : {}),
        ...(folderView?.extra ? { extra: folderView.extra } : {}),
      });

      if (layout !== currentLayout) {
        updateLayout(viewId, layout);
      }

      onSaved?.();
      onClose();
      // eslint-disable-next-line
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(status) => {
        if (!status) {
          onClose();
        }
      }}
    >
      <DialogContent
        data-testid='edit-view-dialog'
        onCloseAutoFocus={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>{t('grid.settings.editView')}</DialogTitle>
        </DialogHeader>
        <div className='flex flex-col gap-4 py-2'>
          <div className='flex flex-col gap-1.5'>
            <label htmlFor={nameId} className='text-xs font-medium text-text-secondary'>
              {t('grid.settings.viewName')}
            </label>
            <Input
              id={nameId}
              autoFocus
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={t('grid.settings.viewNamePlaceholder')}
              data-testid='edit-view-name-input'
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  event.stopPropagation();
                  void handleSave();
                }
              }}
            />
          </div>
          <div className='flex flex-col gap-1.5'>
            <span className='text-xs font-medium text-text-secondary'>
              {t('grid.settings.layout')}
            </span>
            <ViewLayoutPicker value={layout} onChange={setLayout} />
          </div>
        </div>
        <DialogFooter>
          <Button variant='outline' onClick={onClose} disabled={loading}>
            {t('button.cancel')}
          </Button>
          <Button
            loading={loading}
            onClick={() => {
              void handleSave();
            }}
            data-testid='edit-view-save'
          >
            {t('button.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default EditViewDialog;
