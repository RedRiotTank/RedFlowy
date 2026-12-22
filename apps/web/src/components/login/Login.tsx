import { ReactComponent as Logo } from '@/assets/icons/logo.svg';
import { useTranslation } from 'react-i18next';
import { ReactComponent as ArrowRight } from '@/assets/icons/arrow_right.svg';
import EmailLogin from '@/components/login/EmailLogin';
import { LOGIN_ACTION } from '@/components/login/const';

export function Login ({ redirectTo }: { redirectTo: string }) {
  const { t } = useTranslation();

  return (
    <div className={'py-10  text-text-primary flex flex-col h-full items-center justify-between gap-5 px-4'}>
      <div className={'flex flex-1 flex-col items-center justify-center w-full gap-5'}>
        <div
          onClick={() => {
            window.location.href = '/';
          }}
          className={'flex w-full cursor-pointer flex-col items-center justify-center gap-5'}
        >
          <Logo className={'h-9 w-9'} />
          <div className={'text-xl font-semibold'}>{t('welcomeTo')} RedFlowy</div>
        </div>
        <EmailLogin redirectTo={redirectTo} />
        <button
          type={'button'}
          onClick={() => {
            const params = new URLSearchParams();
            params.set('action', LOGIN_ACTION.SIGN_UP);
            if (redirectTo) params.set('redirectTo', redirectTo);
            window.location.href = `/login?${params.toString()}`;
          }}
          className={'text-sm font-medium text-text-action hover:underline'}
        >
          New to RedFlowy? Create an account
        </button>
        <div
          className={
            'w-[300px] overflow-hidden whitespace-pre-wrap break-words text-center text-[12px] tracking-[0.36px] text-text-secondary'
          }
        >
          <span>{t('web.signInAgreement')} </span>
          <a
            href={'https://github.com/RedRiotTank/RedFlowy/blob/main/LICENSE'}
            target={'_blank'}
            className={'text-text-secondary underline'} rel="noreferrer"
          >
            {t('web.termOfUse')}
          </a>{' '}
          {t('web.and')}{' '}
          <a
            href={'https://github.com/RedRiotTank/RedFlowy/blob/main/README.md'}
            target={'_blank'}
            className={'text-text-secondary underline'} rel="noreferrer"
          >
            {t('web.privacyPolicy')}
          </a>
          .
        </div>
      </div>

      <div className={'flex flex-col w-full gap-5'}>
        <div
          onClick={() => {
            window.location.href = 'https://github.com/RedRiotTank/RedFlowy';
          }}
          className={
            'flex w-full cursor-pointer text-text-secondary items-center justify-center gap-2 text-xs font-medium'
          }
        >
          <span>{t('web.visitOurWebsite')}</span>
          <ArrowRight className={'h-5 w-5'} />
        </div>
      </div>

    </div>
  );
}

export default Login;
