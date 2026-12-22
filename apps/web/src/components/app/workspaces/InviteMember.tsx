import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';

import {
  PendingInvitation,
  Role,
  ShareAccessLevel,
  ShareLink,
  Workspace,
  WorkspaceMember,
} from '@/application/types';
import { ReactComponent as CopyIcon } from '@/assets/icons/copy.svg';
import { useCurrentUser, useService } from '@/components/main/app.hooks';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { copyTextToClipboard } from '@/utils/copy';

function copyLink(url: string) {
  void copyTextToClipboard(url);
  toast.success('Link copied to clipboard');
}

function LinkDisplay({ url, onRevoke }: { url: string; onRevoke?: () => void }) {
  return (
    <div className={'flex w-full min-w-0 items-center gap-2'}>
      <Input readOnly size={'sm'} value={url} className={'min-w-0 flex-1 text-xs'} />
      <Button size={'sm'} variant={'outline'} onClick={() => copyLink(url)}>
        <CopyIcon className={'h-4 w-4'} /> Copy
      </Button>
      {onRevoke && (
        <Button size={'sm'} variant={'destructive-outline'} onClick={onRevoke}>
          Revoke
        </Button>
      )}
    </div>
  );
}

function InviteMember({
  workspace,
  open,
  openOnChange,
}: {
  workspace: Workspace;
  open?: boolean;
  openOnChange?: (open: boolean) => void;
}) {
  const service = useService();
  const currentUser = useCurrentUser();
  const currentWorkspaceId = workspace.id;

  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [pendingInvites, setPendingInvites] = useState<PendingInvitation[]>([]);
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [workspaceLinks, setWorkspaceLinks] = useState<ShareLink[]>([]);
  const [emailInput, setEmailInput] = useState('');
  const [guestAccess, setGuestAccess] = useState<ShareAccessLevel>(10);
  const [loading, setLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState<string>('');
  const [loadError, setLoadError] = useState('');

  const isOwner = useMemo(() => {
    if (members.some((m) => m.email === currentUser?.email && m.role === Role.Owner)) return true;
    return workspace.owner?.uid?.toString() === currentUser?.uid?.toString();
  }, [currentUser?.email, currentUser?.uid, members, workspace.owner?.uid]);

  const loadAll = useCallback(async () => {
    if (!service || !currentWorkspaceId) return;
    setLoading(true);
    setLoadError('');
    try {
      const loadedMembers = await service.getWorkspaceMembers(currentWorkspaceId);

      setMembers(loadedMembers);
      const owner =
        loadedMembers.some((m) => m.email === currentUser?.email && m.role === Role.Owner) ||
        workspace.owner?.uid?.toString() === currentUser?.uid?.toString();

      if (owner) {
        const [invites, code, links] = await Promise.all([
          service.getPendingInvitations(currentWorkspaceId).catch(() => []),
          service.getWorkspaceInviteCode(currentWorkspaceId).catch(() => ({ code: null })),
          service.getShareLinks(currentWorkspaceId).catch(() => []),
        ]);

        setPendingInvites(invites);
        setInviteCode(code.code || null);
        setWorkspaceLinks(links);
      } else {
        setPendingInvites([]);
        setInviteCode(null);
        setWorkspaceLinks([]);
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (e: any) {
      setLoadError(e?.message || 'Could not load workspace members');
    } finally {
      setLoading(false);
    }
  }, [currentUser?.email, currentUser?.uid, currentWorkspaceId, service, workspace.owner?.uid]);

  useEffect(() => {
    if (!open) {
      setEmailInput('');
      setActionLoading('');
      return;
    }
    void loadAll();
  }, [open, loadAll]);

  const runAction = async (key: string, fn: () => Promise<void>) => {
    setActionLoading(key);
    try {
      await fn();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (e: any) {
      const message = e?.message || e?.msg || (typeof e === 'string' ? e : 'Action failed');
      toast.error(message);
    } finally {
      setActionLoading('');
    }
  };

  const handleInviteEmails = () =>
    runAction('invite-email', async () => {
      const emails = emailInput
        .split(/[,\s]+/)
        .map((e) => e.trim())
        .filter(Boolean);

      if (emails.length === 0) {
        toast.warning('Enter at least one email address');
        return;
      }
      const existing = emails.filter((e) => members.some((m) => m.email.toLowerCase() === e.toLowerCase()));

      if (existing.length > 0) {
        toast.warning(`${existing[0]} is already a member of this workspace`);
        return;
      }

      await service?.inviteMembers(currentWorkspaceId, emails);
      setEmailInput('');
      toast.success('Invitation created. Share the invite link or wait for them to accept it.');
      await loadAll();
    });

  const handleCreateInviteLink = () =>
    runAction('create-invite-code', async () => {
      const res = await service?.createWorkspaceInviteCode(currentWorkspaceId);
      setInviteCode(res?.code || null);
      toast.success('Invite link generated');
    });

  const handleDeleteInviteLink = () =>
    runAction('delete-invite-code', async () => {
      await service?.deleteWorkspaceInviteCode(currentWorkspaceId);
      setInviteCode(null);
      toast.success('Invite link disabled');
    });

  const handleCreateGuestLink = () =>
    runAction('create-guest-link', async () => {
      await service?.createShareLink(currentWorkspaceId, {
        view_id: null,
        access_level: guestAccess,
      });
      toast.success(guestAccess === 10 ? 'View-only guest link created' : 'Editor guest link created');
      await loadAll();
    });

  const handleRevokeGuestLink = (token: string) =>
    runAction(`revoke-${token}`, async () => {
      await service?.revokeShareLink(currentWorkspaceId, token);
      toast.success('Share link revoked');
      await loadAll();
    });

  const handleRemoveMember = (email: string) =>
    runAction(`remove-${email}`, async () => {
      // Remove from the list immediately and revoke access on the server right away.
      setMembers((prev) => prev.filter((member) => member.email !== email));
      try {
        await service?.removeWorkspaceMembers(currentWorkspaceId, [email]);
        toast.success('Member removed');
      } catch (e) {
        await loadAll();
        throw e;
      }
      await loadAll();
    });

  const origin = window.location.origin;
  const inviteLink = inviteCode ? `${origin}/app/invited/${inviteCode}` : '';

  return (
    <Dialog open={open} onOpenChange={openOnChange}>
      <DialogContent className={'flex max-h-[88vh] w-[720px] max-w-[95vw] sm:max-w-[720px] flex-col overflow-y-auto'}>
        <DialogHeader>
          <DialogTitle>Share & collaborate</DialogTitle>
          <div className={'text-sm text-text-secondary'}>
            Invite unlimited people to <span className={'font-semibold text-text-primary'}>{workspace.name}</span>. Share
            with permanent accounts, invite links, or guest links that do not need an account.
          </div>
        </DialogHeader>

        {loading ? (
          <div className={'flex items-center gap-2 py-4 text-sm text-text-secondary'}>
            <Progress /> Loading collaboration settings...
          </div>
        ) : (
          <div className={'flex flex-col gap-5'}>
            {loadError && <div className={'text-sm text-text-error'}>{loadError}</div>}

            <section className={'flex flex-col gap-2'}>
              <div className={'text-sm font-semibold text-text-primary'}>Members ({members.length})</div>
              <div className={'flex flex-col gap-1 rounded-400 border border-border-primary p-2'}>
                {members.map((member) => {
                  const isSelf = member.email === currentUser?.email;
                  const isWorkspaceOwner = member.role === Role.Owner;

                  return (
                    <div key={member.email} className={'flex items-center gap-2 rounded-300 px-2 py-1.5 text-sm'}>
                      <div className={'flex min-w-0 flex-1 flex-col'}>
                        <span className={'truncate font-medium text-text-primary'}>{member.name || member.email}</span>
                        <span className={'truncate text-xs text-text-secondary'}>{member.email}</span>
                      </div>
                      <span className={'rounded-full bg-fill-content-hover px-2 py-1 text-xs text-text-secondary'}>
                        {isWorkspaceOwner ? 'Owner' : member.role === Role.Guest ? 'Guest' : 'Can edit'}
                      </span>
                      {isOwner && !isWorkspaceOwner && !isSelf && (
                        <Button
                          size={'sm'}
                          variant={'destructive-outline'}
                          disabled={actionLoading === `remove-${member.email}`}
                          onClick={() => void handleRemoveMember(member.email)}
                        >
                          Remove
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            {isOwner ? (
              <>
                <section className={'flex flex-col gap-2'}>
                  <div className={'text-sm font-semibold text-text-primary'}>Invite by email</div>
                  <div className={'text-xs text-text-secondary'}>
                    They will see the invitation in RedFlowy after creating an account with this email.
                  </div>
                  <div className={'flex gap-2'}>
                    <Input
                      size={'md'}
                      placeholder={'email@example.com, teammate@example.com'}
                      value={emailInput}
                      onChange={(e) => setEmailInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void handleInviteEmails();
                      }}
                    />
                    <Button
                      className={'h-10'}
                      loading={actionLoading === 'invite-email'}
                      onClick={() => void handleInviteEmails()}
                    >
                      Invite
                    </Button>
                  </div>
                  {pendingInvites.length > 0 && (
                    <div className={'mt-1 flex flex-col gap-2'}>
                      <div className={'text-xs font-medium text-text-secondary'}>Pending invitations</div>
                      {pendingInvites.map((invite) => (
                        <div key={invite.invite_id} className={'flex flex-col gap-1'}>
                          <div className={'text-xs text-text-secondary'}>{invite.email}</div>
                          <LinkDisplay url={`${origin}/accept-invitation?invited_id=${invite.invite_id}`} />
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section className={'flex flex-col gap-2'}>
                  <div className={'text-sm font-semibold text-text-primary'}>Invite link for account users</div>
                  <div className={'text-xs text-text-secondary'}>
                    Anyone with this link can create an account or sign in and join the workspace as an editor.
                  </div>
                  {inviteLink ? (
                    <div className={'flex flex-col gap-2'}>
                      <LinkDisplay
                        url={inviteLink}
                        onRevoke={() => void handleDeleteInviteLink()}
                      />
                      <div>
                        <Button
                          size={'sm'}
                          variant={'outline'}
                          loading={actionLoading === 'create-invite-code'}
                          onClick={() => void handleCreateInviteLink()}
                        >
                          Generate a new link
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <Button
                        size={'sm'}
                        loading={actionLoading === 'create-invite-code'}
                        onClick={() => void handleCreateInviteLink()}
                      >
                        Generate invite link
                      </Button>
                    </div>
                  )}
                </section>

                <section className={'flex flex-col gap-2'}>
                  <div className={'text-sm font-semibold text-text-primary'}>Guest link (no account needed)</div>
                  <div className={'text-xs text-text-secondary'}>
                    Visitors open the link and start collaborating immediately without signing up. Workspace members
                    always keep their existing access.
                  </div>
                  <div className={'flex flex-wrap items-center gap-2'}>
                    <select
                      value={guestAccess}
                      onChange={(e) => setGuestAccess(Number(e.target.value) as ShareAccessLevel)}
                      className={
                        'h-8 rounded-300 border border-border-primary bg-fill-content px-2 text-sm text-text-primary'
                      }
                    >
                      <option value={10}>Can view (read-only)</option>
                      <option value={30}>Can edit</option>
                    </select>
                    <Button
                      size={'sm'}
                      loading={actionLoading === 'create-guest-link'}
                      onClick={() => void handleCreateGuestLink()}
                    >
                      Create guest link
                    </Button>
                  </div>
                  {workspaceLinks.length > 0 && (
                    <div className={'mt-1 flex flex-col gap-2'}>
                      {workspaceLinks.map((link) => (
                        <div key={link.token} className={'flex flex-col gap-1'}>
                          <div className={'text-xs text-text-secondary'}>
                            {link.access_level === 10 ? 'View only' : 'Can edit'} guest link
                          </div>
                          <LinkDisplay
                            url={`${origin}/share/${link.token}`}
                            onRevoke={() => void handleRevokeGuestLink(link.token)}
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </>
            ) : (
              <div className={'rounded-400 border border-border-primary p-3 text-sm text-text-secondary'}>
                Only the workspace owner can invite new members or create share links. You can still share individual
                pages from the Share button on a page.
              </div>
            )}

            <div className={'flex justify-end'}>
              <Button variant={'outline'} className={'h-9'} onClick={() => openOnChange?.(false)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default InviteMember;
