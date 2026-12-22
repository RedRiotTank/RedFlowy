import { ReactComponent as CopyIcon } from '@/assets/icons/copy.svg';
import { ReactComponent as LinkIcon } from '@/assets/icons/link.svg';
import { ReactComponent as ShareIcon } from '@/assets/icons/users.svg';
import { useCurrentWorkspaceId } from '@/components/app/app.hooks';
import { notify } from '@/components/_shared/notify';
import { Role, ShareAccessLevel, ShareLink, SharedViewDetails, ViewPrivacyInfo } from '@/application/types';
import { useService } from '@/components/main/app.hooks';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { copyTextToClipboard } from '@/utils/copy';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

function copy(url: string) {
  void copyTextToClipboard(url);
  notify.success('Link copied to clipboard');
}

function SharePanel({ viewId, opened = true }: { viewId: string; opened?: boolean; onClose?: () => void }) {
  const { t } = useTranslation();
  const service = useService();
  const workspaceId = useCurrentWorkspaceId();
  const [privacy, setPrivacy] = useState<ViewPrivacyInfo | null>(null);
  const [details, setDetails] = useState<SharedViewDetails | null>(null);
  const [links, setLinks] = useState<ShareLink[]>([]);
  const [emailInput, setEmailInput] = useState('');
  const [shareAccess, setShareAccess] = useState<ShareAccessLevel>(30);
  const [linkAccess, setLinkAccess] = useState<ShareAccessLevel>(30);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState('');

  const loadAll = useCallback(async () => {
    if (!service || !workspaceId || !viewId) return;
    setLoading(true);
    try {
      const [privacyRes, detailsRes, linksRes] = await Promise.all([
        service.getViewPrivacy(workspaceId, viewId).catch(() => null),
        service.getViewShareDetails(workspaceId, viewId).catch(() => null),
        service.getShareLinks(workspaceId, viewId).catch(() => []),
      ]);

      setPrivacy(privacyRes);
      setDetails(detailsRes);
      setLinks(linksRes);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (e: any) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, [service, viewId, workspaceId]);

  useEffect(() => {
    if (opened) {
      void loadAll();
    }
  }, [loadAll, opened]);

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (e: any) {
      notify.error(e?.message || e?.msg || 'Action failed');
    } finally {
      setBusy('');
    }
  };

  const handleTogglePrivate = () =>
    run('privacy', async () => {
      if (!service || !workspaceId) return;
      const next = !(privacy?.is_private || false);

      await service.setViewPrivacy(workspaceId, viewId, next);
      notify.success(next ? 'Page is now private' : 'Page is now visible to workspace members');
      await loadAll();
    });

  const handleCreateLink = () =>
    run('create-link', async () => {
      if (!service || !workspaceId) return;
      await service.createShareLink(workspaceId, { view_id: viewId, access_level: linkAccess });
      notify.success(linkAccess === 10 ? 'View-only link created' : 'Edit link created');
      await loadAll();
    });

  const handleRevokeLink = (token: string) =>
    run(`revoke-${token}`, async () => {
      if (!service || !workspaceId) return;
      await service.revokeShareLink(workspaceId, token);
      notify.success('Link revoked');
      await loadAll();
    });

  const handleShareEmails = () =>
    run('share-email', async () => {
      if (!service || !workspaceId) return;
      const emails = emailInput
        .split(/[,\s]+/)
        .map((e) => e.trim())
        .filter(Boolean);

      if (emails.length === 0) {
        notify.warning('Enter at least one email address');
        return;
      }

      await service.shareViewWithUsers(workspaceId, viewId, emails, shareAccess);
      setEmailInput('');
      notify.success(
        shareAccess === 30 ? 'Shared with edit access' : 'Shared for viewing',
      );
      await loadAll();
    });

  const handleRevokeUser = (email: string) =>
    run(`revoke-user-${email}`, async () => {
      if (!service || !workspaceId) return;
      setDetails((prev) =>
        prev
          ? {
              ...prev,
              shared_with: prev.shared_with.filter((user) => user.email !== email),
            }
          : prev
      );
      try {
        await service.revokeViewShareAccess(workspaceId, viewId, [email]);
        notify.success('Access revoked');
      } catch (e) {
        await loadAll();
        throw e;
      }
      await loadAll();
    });

  const handleCopy = () => {
    copy(window.location.href);
  };

  const canManage = privacy?.can_manage !== false;
  const origin = window.location.origin;

  return (
    <div className={'flex w-full flex-col gap-4 px-1 pb-2'}>
      <div className={'flex items-center gap-2 text-sm font-medium'}>
        <ShareIcon className={'h-5 w-5'} />
        <span>{t('shareAction.shareTabTitle')}</span>
      </div>

      {loading && (
        <div className={'flex items-center gap-2 text-xs text-text-secondary'}>
          <Progress /> Loading sharing settings...
        </div>
      )}

      {!loading && privacy && (
        <div className={'flex items-start justify-between gap-3 rounded-400 border border-border-primary p-3'}>
          <div>
            <div className={'text-sm font-medium text-text-primary'}>
              {privacy.is_private ? 'Private page' : 'Visible to workspace members'}
            </div>
            <div className={'text-xs text-text-secondary'}>
              {privacy.is_private
                ? 'Only you and people you invite or share a link with can open this page.'
                : 'Everyone in this workspace can find this page. Turn on private to restrict it to people you invite.'}
            </div>
          </div>
          <button
            type={'button'}
            role={'switch'}
            aria-checked={privacy.is_private}
            disabled={!canManage || busy === 'privacy'}
            onClick={() => void handleTogglePrivate()}
            className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
              privacy.is_private ? 'bg-fill-theme-thick' : 'bg-fill-content-hover'
            } disabled:opacity-50`}
          >
            <span
              className={`absolute top-0.5 h-5 w-5 rounded-full bg-background-primary shadow transition-transform ${
                privacy.is_private ? 'translate-x-5' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>
      )}

      {canManage && (
        <div className={'flex flex-col gap-2 rounded-400 border border-border-primary p-3'}>
          <div className={'text-sm font-medium text-text-primary'}>Share with people (account)</div>
          <div className={'text-xs text-text-secondary'}>
            {privacy?.is_private
              ? 'Invite existing RedFlowy accounts with view-only or edit access to this private page.'
              : 'Invite accounts to this page. Turn on private above to hide it from other workspace members.'}
          </div>
          <div className={'flex items-center gap-2'}>
            <Input
              size={'sm'}
              placeholder={'teammate@example.com'}
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleShareEmails();
              }}
              className={'min-w-0 flex-1'}
            />
            <select
              value={shareAccess}
              onChange={(e) => setShareAccess(Number(e.target.value) as ShareAccessLevel)}
              className={
                'h-8 rounded-300 border border-border-primary bg-fill-content px-2 text-xs text-text-primary'
              }
            >
              <option value={10}>Can view</option>
              <option value={30}>Can edit</option>
            </select>
            <Button size={'sm'} loading={busy === 'share-email'} onClick={() => void handleShareEmails()}>
              Share
            </Button>
          </div>
          {details && details.shared_with.length > 0 && (
            <div className={'mt-1 flex flex-col gap-1'}>
              {details.shared_with.map((user) => (
                <div key={user.email} className={'flex items-center gap-2 rounded-300 px-1 py-1 text-sm'}>
                  <div className={'flex min-w-0 flex-1 flex-col'}>
                    <span className={'truncate font-medium text-text-primary'}>{user.name || user.email}</span>
                    <span className={'truncate text-xs text-text-secondary'}>{user.email}</span>
                  </div>
                  <span className={'rounded-full bg-fill-content-hover px-2 py-0.5 text-xs text-text-secondary'}>
                    {user.access_level >= 30 ? 'Can edit' : 'Can view'}
                    {user.role === Role.Owner ? ' · Owner' : ''}
                  </span>
                  {user.access_level !== 50 && (
                    <Button
                      size={'sm'}
                      variant={'destructive-outline'}
                      loading={busy === `revoke-user-${user.email}`}
                      onClick={() => void handleRevokeUser(user.email)}
                    >
                      Remove
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {canManage && (
        <div className={'flex flex-col gap-2 rounded-400 border border-border-primary p-3'}>
          <div className={'text-sm font-medium text-text-primary'}>Share by link (no account needed)</div>
          <div className={'text-xs text-text-secondary'}>
            Anyone with the link can open this page as a guest. You can choose view-only or editing access, and revoke
            it at any time.
          </div>
          <div className={'flex items-center gap-2'}>
            <select
              value={linkAccess}
              onChange={(e) => setLinkAccess(Number(e.target.value) as ShareAccessLevel)}
              className={
                'h-8 rounded-300 border border-border-primary bg-fill-content px-2 text-xs text-text-primary'
              }
            >
              <option value={10}>Can view</option>
              <option value={30}>Can edit</option>
            </select>
            <Button size={'sm'} loading={busy === 'create-link'} onClick={() => void handleCreateLink()}>
              Create link
            </Button>
          </div>
          {links.length > 0 && (
            <div className={'mt-1 flex flex-col gap-2'}>
              {links.map((link) => (
                <div key={link.token} className={'flex flex-col gap-1'}>
                  <div className={'text-xs text-text-secondary'}>
                    {link.access_level === 10 ? 'View only' : 'Can edit'} link
                  </div>
                  <div className={'flex items-center gap-2'}>
                    <Input
                      readOnly
                      size={'sm'}
                      value={`${origin}/share/${link.token}`}
                      className={'min-w-0 flex-1 text-xs'}
                    />
                    <Button size={'sm'} variant={'outline'} onClick={() => copy(`${origin}/share/${link.token}`)}>
                      <CopyIcon className={'h-4 w-4'} /> Copy
                    </Button>
                    <Button
                      size={'sm'}
                      variant={'destructive-outline'}
                      loading={busy === `revoke-${link.token}`}
                      onClick={() => void handleRevokeLink(link.token)}
                    >
                      Revoke
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className={'flex w-full items-center gap-2 text-sm'}>
        <div className={'mt-1 flex w-full items-center gap-2'}>
          <Input
            size={'sm'}
            onClick={(e) => {
              if (e.detail > 2) {
                e.preventDefault();
                e.stopPropagation();
                handleCopy();
              }
            }}
            className={'min-w-0 flex-1'}
            readOnly={true}
            value={window.location.href}
          />
          <Button
            variant={'default'}
            className={'h-10 flex-nowrap rounded-[12px]'}
            onClick={handleCopy}
          >
            <LinkIcon className={'h-4 w-4'} />
            <span className={'whitespace-nowrap'}>{t('shareAction.copyLink')}</span>
          </Button>
        </div>
      </div>
    </div>
  );
}

export default SharePanel;
