import { useMemo, useRef, useState, type ChangeEvent, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { AwarenessUser, useUsersSelector } from '@/application/awareness/selector';
import { ReactComponent as ImageIcon } from '@/assets/icons/image.svg';
import { ReactComponent as DeleteIcon } from '@/assets/icons/delete.svg';
import { useAppAwareness, useCurrentWorkspaceId, useUserWorkspaceInfo } from '@/components/app/app.hooks';
import { useCurrentUser, useService } from '@/components/main/app.hooks';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { prepareAvatarFile } from '@/utils/avatar';

function UserAvatar({
  user,
  avatar,
  fallback,
  style,
}: {
  user?: AwarenessUser;
  avatar?: string;
  fallback: string;
  style?: CSSProperties;
}) {
  return (
    <Avatar style={style}>
      {avatar ? <AvatarImage src={avatar} alt={user?.name || fallback} className={'object-cover'} /> : null}
      <AvatarFallback>{fallback}</AvatarFallback>
    </Avatar>
  );
}

export function Users({ viewId }: { viewId?: string }) {
  const { t } = useTranslation();
  const awareness = useAppAwareness(viewId);
  const users = useUsersSelector(awareness);
  const currentUser = useCurrentUser();
  const currentWorkspaceId = useCurrentWorkspaceId();
  const userWorkspaceInfo = useUserWorkspaceInfo();
  const service = useService();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const [isPopoverOpen, setIsPopoverOpen] = useState(false);
  const workspaceOwnerUid = useMemo(() => {
    const workspace =
      userWorkspaceInfo?.workspaces.find((item) => item.id === currentWorkspaceId) ||
      userWorkspaceInfo?.selectedWorkspace;

    return workspace?.owner?.uid;
  }, [currentWorkspaceId, userWorkspaceInfo?.selectedWorkspace, userWorkspaceInfo?.workspaces]);

  const displayUsers = useMemo(() => {
    const sortUsers = (items: AwarenessUser[]) => {
      return [...items].sort((a, b) => {
        if (workspaceOwnerUid !== undefined) {
          if (a.uid === workspaceOwnerUid && b.uid !== workspaceOwnerUid) return -1;
          if (b.uid === workspaceOwnerUid && a.uid !== workspaceOwnerUid) return 1;
        }

        return a.uid - b.uid;
      });
    };

    if (!currentUser) return sortUsers(users);

    const selfUid = Number(currentUser.uid);
    const self = users.find((user) => user.uid === selfUid) || {
      uid: selfUid,
      name: currentUser.name || currentUser.email || 'Me',
      avatar: currentUser.avatar || '',
      timestamp: Date.now(),
      device_id: '',
      color: '',
    };
    const others = sortUsers(users.filter((user) => user.uid !== selfUid));

    return [self, ...others];
  }, [currentUser, users, workspaceOwnerUid]);

  // Always keep the owner/self avatar visible with a compact +N overflow badge.
  const MAX_VISIBLE_USERS = 1;
  const visibleUsers = displayUsers.slice(0, MAX_VISIBLE_USERS);
  const remainingUsers = displayUsers.slice(MAX_VISIBLE_USERS);
  const hasMoreUsers = displayUsers.length > MAX_VISIBLE_USERS;

  const handleAvatarChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];

    event.target.value = '';
    if (!file || !service) return;

    setUploading(true);
    try {
      const prepared = await prepareAvatarFile(file);

      await service.uploadUserAvatar(prepared);
      toast.success('Profile picture updated');
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (e: any) {
      toast.error(e?.message || 'Could not update profile picture');
    } finally {
      setUploading(false);
    }
  };

  const handleRemoveAvatar = async () => {
    if (!service) return;
    setUploading(true);
    try {
      await service.removeUserAvatar();
      toast.success('Profile picture removed');
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (e: any) {
      toast.error(e?.message || 'Could not remove profile picture');
    } finally {
      setUploading(false);
    }
  };

  const renderAvatar = (user: AwarenessUser, isSelf: boolean, style?: CSSProperties) => {
    const avatar = (isSelf ? currentUser?.avatar || user.avatar : user.avatar) || '';
    const fallback = isSelf ? currentUser?.name || currentUser?.email || user.name || 'Me' : user.name || 'Anonymous';

    return (
      <UserAvatar
        user={user}
        avatar={avatar}
        fallback={fallback}
        style={{ ...style, opacity: isSelf && uploading ? 0.5 : 1 }}
      />
    );
  };

  return (
    <div className='*:data-[slot=avatar]:ring-background flex items-center -space-x-2 *:data-[slot=avatar]:ring-2'>
      {visibleUsers.map((user, index) => {
        const isSelf = currentUser && user.uid === Number(currentUser.uid);
        const zIndex = visibleUsers.length - index;

        if (isSelf) {
          return (
            <DropdownMenu key={`self-${user.uid}`}>
              <DropdownMenuTrigger asChild>
                <button
                  type='button'
                  aria-label='User menu'
                  title='Change profile picture'
                  className='cursor-pointer rounded-full focus:outline-none'
                  style={{ zIndex }}
                >
                  {renderAvatar(user, true, { zIndex, border: '1px solid var(--border-primary)' })}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align='end' className='w-60'>
                <DropdownMenuLabel className='flex flex-col gap-0.5'>
                  <span className='truncate text-sm font-medium'>{currentUser?.name || currentUser?.email}</span>
                  {currentUser?.email && currentUser?.name ? (
                    <span className='truncate text-xs font-normal text-text-secondary'>{currentUser.email}</span>
                  ) : null}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  disabled={uploading}
                  onSelect={() => {
                    fileInputRef.current?.click();
                  }}
                >
                  <ImageIcon />
                  Change profile picture
                </DropdownMenuItem>
                {currentUser?.avatar && (
                  <DropdownMenuItem
                    disabled={uploading}
                    onSelect={() => {
                      void handleRemoveAvatar();
                    }}
                  >
                    <DeleteIcon />
                    Remove profile picture
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          );
        }

        return (
          <TooltipProvider key={user.uid}>
            <Tooltip delayDuration={800}>
              <TooltipTrigger asChild>
                <div>{renderAvatar(user, false, { zIndex, border: '1px solid var(--border-primary)' })}</div>
              </TooltipTrigger>
              <TooltipContent>
                <p>{user.name}</p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        );
      })}

      {hasMoreUsers && (
        <Popover open={isPopoverOpen} onOpenChange={setIsPopoverOpen}>
          <PopoverTrigger asChild>
            <div className='cursor-pointer'>
              <TooltipProvider>
                <Tooltip delayDuration={800}>
                  <TooltipTrigger asChild>
                    <div>
                      <Avatar style={{ zIndex: 0 }}>
                        <AvatarFallback className='bg-fill-content-visible text-text-caption'>
                          +{remainingUsers.length}
                        </AvatarFallback>
                      </Avatar>
                    </div>
                  </TooltipTrigger>
                  <TooltipContent>
                    <p>{t('view_more_users')}</p>
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </div>
          </PopoverTrigger>
          <PopoverContent className='w-48 p-2' align='end'>
            <div className='space-y-2'>
              <div className='px-2 py-1 text-sm font-medium text-text-title'>
                {t('other_users', { count: remainingUsers.length })}
              </div>
              <div className='space-y-1'>
                {remainingUsers.map((user) => {
                  const isSelf = currentUser && user.uid === Number(currentUser.uid);

                  return (
                    <div
                      key={user.uid}
                      className='hover:bg-background-secondary flex items-center space-x-2 rounded px-2 py-1'
                    >
                      {renderAvatar(user, Boolean(isSelf))}
                      <span className='flex-1 truncate text-sm text-text-title' title={user.name}>
                        {user.name}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </PopoverContent>
        </Popover>
      )}
      <input
        ref={fileInputRef}
        type='file'
        accept='image/png,image/jpeg,image/webp,image/gif'
        className='hidden'
        onChange={(event) => {
          void handleAvatarChange(event);
        }}
      />
    </div>
  );
}
