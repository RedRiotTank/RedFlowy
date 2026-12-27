import { useCallback, useMemo, useState } from 'react';
import { toast } from 'sonner';

import { useDatabaseContext } from '@/application/database-yjs';
import { useDeleteRowDispatch, useDuplicateRowDispatch } from '@/application/database-yjs/dispatch';
import { ReactComponent as CopyIcon } from '@/assets/icons/copy.svg';
import { ReactComponent as DeleteIcon } from '@/assets/icons/delete.svg';
import { ReactComponent as DuplicateIcon } from '@/assets/icons/duplicate.svg';
import { ReactComponent as OpenIcon } from '@/assets/icons/open.svg';
import { ReactComponent as LinkArrowIcon } from '@/assets/icons/link_arrow.svg';
import {
  AppContextMenu,
  AppContextMenuEntry,
  AppContextMenuPosition,
} from '@/components/_shared/context-menu/AppContextMenu';
import { copyTextToClipboard } from '@/utils/copy';

export function DatabaseRowContextMenu({
  rowId,
  position,
  onClose,
}: {
  rowId: string;
  position: AppContextMenuPosition | null;
  onClose: () => void;
}) {
  const { navigateToRow, workspaceId, viewId, readOnly } = useDatabaseContext();
  const deleteRow = useDeleteRowDispatch();
  const duplicateRow = useDuplicateRowDispatch();
  const [duplicating, setDuplicating] = useState(false);

  const rowUrl = `${window.location.origin}/app/${workspaceId}/${viewId}?r=${rowId}`;

  const handleDuplicate = useCallback(async () => {
    if (!duplicateRow || duplicating) return;
    setDuplicating(true);
    try {
      await duplicateRow(rowId);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to duplicate page');
    } finally {
      setDuplicating(false);
    }
  }, [duplicateRow, duplicating, rowId]);

  const items = useMemo<AppContextMenuEntry[]>(() => {
    return [
      {
        key: 'open',
        label: 'Open page',
        icon: <OpenIcon />,
        onSelect: () => {
          navigateToRow?.(rowId);
        },
      },
      {
        key: 'open-new-tab',
        label: 'Open in new tab',
        icon: <LinkArrowIcon />,
        onSelect: () => {
          window.open(rowUrl, '_blank', 'noopener,noreferrer');
        },
      },
      {
        key: 'duplicate',
        label: 'Duplicate',
        icon: <DuplicateIcon />,
        disabled: readOnly || duplicating,
        loading: duplicating,
        onSelect: handleDuplicate,
      },
      {
        key: 'copy-link',
        label: 'Copy link',
        icon: <CopyIcon />,
        onSelect: async () => {
          await copyTextToClipboard(rowUrl);
          toast.success('Link copied to clipboard');
        },
      },
      {
        type: 'separator',
        key: 'separator-delete',
      },
      {
        key: 'delete',
        label: 'Delete',
        icon: <DeleteIcon />,
        destructive: true,
        disabled: readOnly,
        onSelect: () => {
          deleteRow?.(rowId);
          toast.success('Page deleted');
        },
      },
    ];
  }, [deleteRow, duplicating, handleDuplicate, navigateToRow, readOnly, rowId, rowUrl, viewId, workspaceId]);

  return (
    <AppContextMenu
      open={Boolean(position)}
      position={position}
      onClose={onClose}
      items={items}
      testId='database-row-context-menu'
    />
  );
}

export default DatabaseRowContextMenu;
