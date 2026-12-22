import { HTMLAttributes, useCallback, useEffect, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';

import { ERROR_CODE } from '@/application/constants';
import { GetRequestAccessInfoResponse, RequestAccessInfoStatus } from '@/application/types';
import { ReactComponent as SuccessLogo } from '@/assets/icons/success_logo.svg';
import { useService } from '@/components/main/app.hooks';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { ErrorPage } from '@/components/_shared/landing-page/ErrorPage';
import { InvalidLink } from '@/components/_shared/landing-page/InvalidLink';
import LandingPage from '@/components/_shared/landing-page/LandingPage';
import { NotInvitationAccount } from '@/components/_shared/landing-page/NotInvitationAccount';
import { cn } from '@/lib/utils';

const REPEAT_REQUEST_CODE = 1043;

function ApproveRequestPage() {
  const [searchParams] = useSearchParams();

  const [requestInfo, setRequestInfo] = useState<GetRequestAccessInfoResponse | null>(null);
  const requestId = searchParams.get('request_id');
  const service = useService();
  const { t } = useTranslation();
  const [hasSend, setHasSend] = useState(false);
  const [isError, setIsError] = useState(false);
  const [isInvalid, setIsInvalid] = useState(false);
  const [notInvitee, setNotInvitee] = useState(false);

  const loadRequestInfo = useCallback(async () => {
    if (!service || !requestId) {
      setIsError(true);
      return;
    }
    try {
      const requestInfo = await service.getRequestAccessInfo(requestId);

      setRequestInfo(requestInfo);

      if (requestInfo.status === RequestAccessInfoStatus.Accepted) {
        setHasSend(true);
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (e: any) {
      if (e.code === ERROR_CODE.NOT_INVITEE_OF_INVITATION || e.code === ERROR_CODE.NOT_HAS_PERMISSION) {
        setNotInvitee(true);
        return;
      }

      if (e.code === ERROR_CODE.INVALID_LINK) {
        setIsInvalid(true);
        return;
      }

      setIsError(true);
    }
  }, [requestId, service]);

  const handleApprove = useCallback(async () => {
    if (!service || !requestId) return;
    try {
      await service.approveRequestAccess(requestId);
      toast.success(t('approveAccess.approveSuccess'));
      setHasSend(true);
      void loadRequestInfo();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (e: any) {
      if (e.code === REPEAT_REQUEST_CODE) {
        toast.error(t('approveAccess.repeatApproveError'));
        return;
      }

      if (e.code === ERROR_CODE.INVALID_LINK) {
        setIsInvalid(true);
        return;
      }

      toast.error(e?.message || 'Could not approve the request');
    }
  }, [requestId, service, t, loadRequestInfo]);

  useEffect(() => {
    void loadRequestInfo();
  }, [loadRequestInfo]);

  const AvatarLogo = useCallback(
    (props: HTMLAttributes<HTMLDivElement>) => {
      return (
        <Avatar className={cn(props.className)} variant='default' shape={'circle'}>
          <AvatarImage src={requestInfo?.requester?.avatarUrl || ''} alt={''} />
          <AvatarFallback className='text-2xl'>{requestInfo?.requester?.name}</AvatarFallback>
        </Avatar>
      );
    },
    [requestInfo]
  );

  if (isInvalid) {
    return <InvalidLink />;
  }

  if (isError) {
    return <ErrorPage onRetry={loadRequestInfo} />;
  }

  if (notInvitee) {
    return <NotInvitationAccount />;
  }

  if (hasSend) {
    return (
      <LandingPage
        Logo={SuccessLogo}
        workspace={requestInfo?.workspace}
        title={
          <div className='font-normal'>
            <Trans
              i18nKey={'landingPage.approve.alreadyApproved'}
              components={{
                user: (
                  <span className='font-bold text-text-primary'>
                    {requestInfo?.requester?.name || requestInfo?.requester?.email}
                  </span>
                ),
                workspace: <span className='font-bold text-text-primary'>{requestInfo?.workspace.name}</span>,
              }}
            />
          </div>
        }
        secondaryAction={{
          onClick: () => window.open('/app', '_self'),
          label: t('landingPage.backToHome'),
        }}
      />
    );
  }

  return (
    <LandingPage
      Logo={AvatarLogo}
      workspace={requestInfo?.workspace}
      title={
        <div className='font-normal'>
          <Trans
            i18nKey={'landingPage.approve.requestedAsMember'}
            components={{
              user: (
                <span className='font-bold text-text-primary'>
                  {requestInfo?.requester?.name || requestInfo?.requester?.email}
                </span>
              ),
              workspace: <span className='font-bold text-text-primary'>{`\n${requestInfo?.workspace.name}`}</span>,
            }}
          />
        </div>
      }
      primaryAction={{
        onClick: handleApprove,
        label: t('landingPage.approve.requestApprove'),
      }}
      secondaryAction={{
        onClick: () => window.open('/app', '_self'),
        label: t('landingPage.backToHome'),
      }}
    />
  );
}

export default ApproveRequestPage;
