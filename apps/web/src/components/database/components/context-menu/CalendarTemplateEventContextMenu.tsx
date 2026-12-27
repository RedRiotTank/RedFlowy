import { useMemo } from 'react';

import { useDatabaseContext } from '@/application/database-yjs';
import { ReactComponent as CopyIcon } from '@/assets/icons/copy.svg';
import { ReactComponent as OpenIcon } from '@/assets/icons/open.svg';
import { ReactComponent as PlusIcon } from '@/assets/icons/plus.svg';
import {
  AppContextMenu,
  AppContextMenuEntry,
  AppContextMenuPosition,
} from '@/components/_shared/context-menu/AppContextMenu';
import { copyTextToClipboard } from '@/utils/copy';
import { toast } from 'sonner';

export function CalendarTemplateEventContextMenu({
  templatePageId,
  position,
  onClose,
  onCreatePage,
}: {
  templatePageId: string;
  position: AppContextMenuPosition | null;
  onClose: () => void;
  onCreatePage: () => void;
}) {
  const { workspaceId } = useDatabaseContext();
  const items = useMemo<AppContextMenuEntry[]>(() => {
    const templateUrl = `${window.location.origin}/app/${workspaceId}/${templatePageId}`;

    return [
      {
        key: 'create-from-template',
        label: 'Create page from template',
        icon: <PlusIcon />,
        onSelect: onCreatePage,
      },
      {
        key: 'open-template',
        label: 'Open template page',
        icon: <OpenIcon />,
        onSelect: () => {
          window.open(templateUrl, '_blank', 'noopener,noreferrer');
        },
      },
      {
        key: 'copy-template-link',
        label: 'Copy template link',
        icon: <CopyIcon />,
        onSelect: async () => {
          await copyTextToClipboard(templateUrl);
          toast.success('Link copied to clipboard');
        },
      },
    ];
  }, [onCreatePage, templatePageId, workspaceId]);

  return (
    <AppContextMenu
      open={Boolean(position)}
      position={position}
      onClose={onClose}
      items={items}
      testId='calendar-template-event-context-menu'
    />
  );
}

export default CalendarTemplateEventContextMenu;
