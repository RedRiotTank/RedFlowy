import { ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { Progress } from '@/components/ui/progress';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

export type AppContextMenuEntry =
  | {
      type: 'separator';
      key: string;
    }
  | {
      type?: 'item';
      key: string;
      label: string;
      icon?: ReactNode;
      onSelect: () => void | Promise<void>;
      destructive?: boolean;
      disabled?: boolean;
      loading?: boolean;
    };

export interface AppContextMenuPosition {
  x: number;
  y: number;
}

export function AppContextMenu({
  open,
  position,
  onClose,
  items,
  testId = 'app-context-menu',
}: {
  open: boolean;
  position: AppContextMenuPosition | null;
  onClose: () => void;
  items: AppContextMenuEntry[];
  testId?: string;
}) {
  if (!open || !position) return null;

  return createPortal(
    <div
      style={{
        position: 'fixed',
        left: position.x,
        top: position.y,
        width: 1,
        height: 1,
        zIndex: 300,
      }}
    >
      <DropdownMenu
        open={open}
        onOpenChange={(next) => {
          if (!next) onClose();
        }}
        modal={false}
      >
        <DropdownMenuTrigger asChild>
          <div
            style={{ width: 1, height: 1 }}
            onContextMenu={(event) => {
              event.preventDefault();
            }}
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          data-testid={testId}
          align='start'
          side='bottom'
          sideOffset={2}
          className='!z-[300] min-w-[200px] p-1.5'
          onCloseAutoFocus={(event) => event.preventDefault()}
        >
          {items.map((item) => {
            if (item.type === 'separator') {
              return <DropdownMenuSeparator key={item.key} className='my-1' />;
            }

            return (
              <DropdownMenuItem
                key={item.key}
                data-testid={`context-menu-item-${item.key}`}
                disabled={item.disabled || item.loading}
                variant={item.destructive ? 'destructive' : 'default'}
                onSelect={(event) => {
                  event.preventDefault();
                  if (item.disabled || item.loading) return;
                  void item.onSelect();
                  onClose();
                }}
              >
                {item.loading ? <Progress variant='primary' /> : item.icon}
                {item.label}
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>,
    document.body
  );
}

export default AppContextMenu;
