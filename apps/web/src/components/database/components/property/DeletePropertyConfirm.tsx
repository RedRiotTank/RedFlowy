import { useDatabase } from '@/application/database-yjs/context';
import { getCalendarDateFieldDeleteBlockReason } from '@/application/database-yjs/calendarFieldGuard';
import { useDeletePropertyDispatch } from '@/application/database-yjs/dispatch';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useTranslation } from 'react-i18next';

export function DeletePropertyConfirm ({ open, onClose, fieldId }: {
  open: boolean;
  onClose: () => void;
  fieldId: string;
}) {
  const { t } = useTranslation();
  const database = useDatabase();
  const deleteDispatch = useDeletePropertyDispatch();
  const deleteBlockReason = open ? getCalendarDateFieldDeleteBlockReason(database, fieldId) : null;

  return (
    <Dialog
      open={open}
      onOpenChange={status => {
        if (!status) {
          onClose();
        }
      }}
    >
      <DialogContent
        onCloseAutoFocus={e => {
          e.preventDefault();
        }}
        onOpenAutoFocus={e => {
          e.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('grid.field.delete')}</DialogTitle>
        </DialogHeader>
        <DialogDescription>
          {deleteBlockReason || t('grid.field.deleteFieldPromptMessage')}
        </DialogDescription>
        <DialogFooter>
          <Button
            variant={'outline'}
            onClick={onClose}
          >
            {t('button.cancel')}
          </Button>
          <Button
            variant={'destructive'}
            disabled={Boolean(deleteBlockReason)}
            onClick={() => {
              if (deleteBlockReason) return;
              deleteDispatch(fieldId);
              onClose();
            }}
          >{t('button.delete')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default DeletePropertyConfirm;
