import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { useDatabaseContext } from '@/application/database-yjs';
import { View, ViewIconType } from '@/application/types';
import { ReactComponent as DeleteIcon } from '@/assets/icons/delete.svg';
import { ReactComponent as DuplicateIcon } from '@/assets/icons/duplicate.svg';
import { ReactComponent as EditIcon } from '@/assets/icons/edit.svg';
import { ReactComponent as EmojiIcon } from '@/assets/icons/emoji.svg';
import { ReactComponent as LayoutIcon } from '@/assets/icons/layout.svg';
import { DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { CustomIconPopover } from '@/components/_shared/cutsom-icon';

export function DatabaseViewActions({
  onOpenRenameModal,
  onOpenDeleteModal,
  onOpenEditView,
  onDuplicateView,
  onClose,
  view,
  deleteDisabled,
  onUpdatedIcon,
}: {
  onUpdatedIcon?: () => void;
  deleteDisabled: boolean;
  view: View;
  onClose: () => void;
  onOpenRenameModal: (viewId: string) => void;
  onOpenDeleteModal: (viewId: string) => void;
  onOpenEditView?: (viewId: string) => void;
  onDuplicateView?: (viewId: string) => void;
}) {
  const { updatePage, uploadFile } = useDatabaseContext();
  const { t } = useTranslation();
  const handleChangeIcon = useCallback(
    async (icon: { ty: ViewIconType; value: string; color?: string }) => {
      try {
        await updatePage?.(view.view_id, {
          name: view.name,
          extra: view.extra || {},
          icon:
            icon.ty === ViewIconType.Icon
              ? {
                  ty: ViewIconType.Icon,
                  value: JSON.stringify({
                    color: icon.color,
                    groupName: icon.value.split('/')[0],
                    iconName: icon.value.split('/')[1],
                  }),
                }
              : icon,
        });
        onClose();
        onUpdatedIcon?.();
        // eslint-disable-next-line
      } catch (e: any) {
        toast.error(e.message);
      }
    },
    [onUpdatedIcon, onClose, updatePage, view]
  );

  const handleRemoveIcon = useCallback(() => {
    void handleChangeIcon({ ty: 0, value: '' });
  }, [handleChangeIcon]);

  const onUploadFile = useCallback(
    async (file: File) => {
      if (!uploadFile) throw new Error('Upload is not available');
      return uploadFile(file);
    },
    [uploadFile]
  );

  return (
    <DropdownMenuGroup>
      <DropdownMenuItem
        onSelect={() => {
          onOpenRenameModal(view.view_id);
        }}
      >
        <EditIcon />
        {t('button.rename')}
      </DropdownMenuItem>
      <CustomIconPopover
        modal
        onSelectIcon={handleChangeIcon}
        removeIcon={handleRemoveIcon}
        onUploadFile={onUploadFile}
        defaultActiveTab={view.icon?.ty === ViewIconType.URL ? 'upload' : view.icon?.ty === ViewIconType.Icon ? 'icon' : 'emoji'}
        tabs={['emoji', 'icon', 'upload']}
        popoverContentProps={{
          side: 'right',
          align: 'start',
        }}
      >
        <DropdownMenuItem
          onSelect={(e) => {
            e.preventDefault();
          }}
        >
          <EmojiIcon />
          {t('disclosureAction.changeIcon')}
        </DropdownMenuItem>
      </CustomIconPopover>
      {onDuplicateView && (
        <DropdownMenuItem
          onSelect={() => {
            onClose();
            onDuplicateView(view.view_id);
          }}
        >
          <DuplicateIcon />
          {t('grid.settings.duplicateView')}
        </DropdownMenuItem>
      )}
      {onOpenEditView && (
        <DropdownMenuItem
          onSelect={() => {
            onClose();
            onOpenEditView(view.view_id);
          }}
        >
          <LayoutIcon />
          {t('grid.settings.editView')}
        </DropdownMenuItem>
      )}
      <DropdownMenuSeparator />
      <DropdownMenuItem
        disabled={deleteDisabled}
        variant={'destructive'}
        onSelect={() => {
          onOpenDeleteModal(view.view_id);
        }}
      >
        <DeleteIcon />
        {t('button.delete')}
      </DropdownMenuItem>
    </DropdownMenuGroup>
  );
}
