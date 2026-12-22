import { ReactComponent as Logo } from '@/assets/icons/logo.svg';
import { ShareLinkInfo } from '@/application/types';
import { AFConfigContext } from '@/components/main/app.hooks';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { useContext, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';

function ShareLinkPage() {
  const { token } = useParams();
  const service = useContext(AFConfigContext)?.service;
  const isAuthenticated = useContext(AFConfigContext)?.isAuthenticated || false;
  const [info, setInfo] = useState<ShareLinkInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!service || !token) {
      setLoading(false);
      setError('This share link is invalid.');
      return;
    }

    void (async () => {
      try {
        const res = await service.getShareLinkInfo(token);

        setInfo(res);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } catch (e: any) {
        setError(e?.message || 'This share link is invalid or has been revoked.');
      } finally {
        setLoading(false);
      }
    })();
  }, [service, token]);

  const openSharedTarget = async () => {
    if (!service || !token || joining) return;
    setJoining(true);
    setError('');
    try {
      const res = await service.acceptShareLink(token);
      const target = `/app/${res.workspace_id}${res.view_id ? `/${res.view_id}` : ''}`;
      const readOnly = info?.access_level === 10 ? '?readonly=1' : '';
      try {
        sessionStorage.setItem('redflowy_initial_sync_reload', '1');
      } catch {
        // ignore storage errors
      }
      window.location.href = `${target}${readOnly}`;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (e: any) {
      setError(e?.message || 'Could not open this shared link. Please try again.');
      setJoining(false);
    }
  };

  const continueAsGuest = async () => {
    if (!service || !token || joining) return;
    setJoining(true);
    setError('');
    try {
      await service.startGuestSession();
      await openSharedTarget();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (e: any) {
      setError(e?.message || 'Could not start a guest session. Please try again.');
      setJoining(false);
    }
  };

  const redirectTo = token ? `/share/${token}` : '/';
  const loginUrl = `/login?redirectTo=${encodeURIComponent(redirectTo)}`;
  const signupUrl = `/login?action=signup&redirectTo=${encodeURIComponent(redirectTo)}`;

  return (
    <div className={'flex h-screen w-screen items-center justify-center bg-background-primary'}>
      <div className={'flex w-[420px] max-w-[92vw] flex-col items-center gap-5 rounded-500 bg-background-primary p-8 text-center shadow-dialog'}>
        <Logo className={'h-10 w-10'} />

        {loading ? (
          <div className={'flex items-center gap-2 text-sm text-text-secondary'}>
            <Progress /> Loading shared link...
          </div>
        ) : !info ? (
          <>
            <div className={'text-xl font-semibold text-text-primary'}>Link unavailable</div>
            <div className={'text-sm text-text-secondary'}>{error || 'This share link is invalid or has been revoked.'}</div>
            <Button onClick={() => (window.location.href = '/')} className={'w-full'}>
              Go to RedFlowy
            </Button>
          </>
        ) : (
          <>
            <div className={'text-sm font-medium uppercase tracking-wide text-text-secondary'}>
              {info.link_kind === 'page' ? 'Shared document' : 'Shared workspace'}
            </div>
            <div className={'text-2xl font-semibold text-text-primary'}>
              {info.link_kind === 'page' ? info.page_name || 'Untitled page' : info.workspace_name}
            </div>
            {info.link_kind === 'page' && (
              <div className={'text-sm text-text-secondary'}>in {info.workspace_name}</div>
            )}
            <div className={'rounded-full bg-fill-content-hover px-3 py-1 text-xs font-medium text-text-secondary'}>
              {info.access_level === 10 ? 'View only' : 'Can edit'}
            </div>
            <div className={'text-sm text-text-secondary'}>
              {info.access_level === 10
                ? 'You can view this content. Changes are disabled.'
                : 'You can view and edit this content together with the workspace team.'}
            </div>

            {error && (
              <div className={'w-full rounded-300 bg-function-error/10 px-3 py-2 text-xs text-function-error'}>
                {error}
              </div>
            )}

            {isAuthenticated ? (
              <Button className={'w-full'} size={'lg'} loading={joining} onClick={openSharedTarget}>
                {joining ? (
                  <>
                    <Progress /> Opening...
                  </>
                ) : (
                  'Open in RedFlowy'
                )}
              </Button>
            ) : (
              <>
                <Button className={'w-full'} size={'lg'} loading={joining} onClick={continueAsGuest}>
                  {joining ? (
                    <>
                      <Progress /> Preparing...
                    </>
                  ) : (
                    'Continue as guest (no account needed)'
                  )}
                </Button>
                <div className={'flex w-full flex-col gap-2'}>
                  <Button variant={'outline'} className={'w-full'} onClick={() => (window.location.href = loginUrl)}>
                    I already have an account — Sign in
                  </Button>
                  <Button variant={'link'} className={'w-full'} onClick={() => (window.location.href = signupUrl)}>
                    Create a permanent account
                  </Button>
                </div>
                <div className={'text-xs text-text-tertiary'}>
                  Guest access is stored in this browser. No signup, email or password is required.
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export default ShareLinkPage;
