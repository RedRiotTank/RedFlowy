import { useState } from 'react';
import { useService } from '@/components/main/app.hooks';
import { ReactComponent as Logo } from '@/assets/icons/logo.svg';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { Progress } from '@/components/ui/progress';

export function SignUp({ redirectTo }: { redirectTo: string }) {
  const service = useService();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const backToLogin = () => {
    const params = new URLSearchParams();

    if (redirectTo) params.set('redirectTo', redirectTo);
    window.location.href = `/login?${params.toString()}`;
  };

  const handleSubmit = async (e?: React.MouseEvent<HTMLButtonElement>) => {
    e?.preventDefault();
    if (!service || loading) return;
    if (!email.trim() || !password) {
      setError('Email and password are required');
      return;
    }

    setLoading(true);
    setError('');
    try {
      await service.signUpWithPassword({ email: email.trim(), password, redirectTo });
      // eslint-disable-next-line
    } catch (err: any) {
      setError(err?.message || 'Could not create account');
      setLoading(false);
    }
  };

  return (
    <div className={'flex w-[320px] flex-col items-center justify-center gap-5 text-text-primary'}>
      <div onClick={backToLogin} className={'flex cursor-pointer'}>
        <Logo className={'h-10 w-10'} />
      </div>
      <div className={'text-xl font-semibold text-text-primary'}>Create your RedFlowy account</div>
      <div className={'flex w-full flex-col gap-2'}>
        <Input
          autoFocus
          size={'md'}
          type={'email'}
          className={'w-full'}
          value={email}
          placeholder={'Email'}
          onChange={(e) => {
            setError('');
            setEmail(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              void handleSubmit();
            }
          }}
        />
        <PasswordInput
          size={'md'}
          className={'w-full'}
          value={password}
          placeholder={'Password'}
          onChange={(e) => {
            setError('');
            setPassword(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              void handleSubmit();
            }
          }}
        />
        {error && <div className={'help-text text-xs text-text-error'}>{error}</div>}
      </div>
      <Button size={'lg'} className={'w-full'} onClick={handleSubmit} loading={loading}>
        {loading ? (
          <>
            <Progress />
            Creating account...
          </>
        ) : (
          'Create account'
        )}
      </Button>
      <Button variant={'link'} onClick={backToLogin} className={'w-full'}>
        Already have an account? Log in
      </Button>
    </div>
  );
}

export default SignUp;
