import axios, { AxiosInstance } from 'axios';

import { emit, EventType } from '@/application/session';
import { afterAuth } from '@/application/session/sign_in';
import { getTokenParsed, refreshToken as refreshSessionToken } from '@/application/session/token';

let axiosInstance: AxiosInstance | null = null;

export function initGrantService(baseURL: string) {
  if (axiosInstance) {
    return;
  }

  axiosInstance = axios.create({
    baseURL,
  });

  axiosInstance.interceptors.request.use((config) => {
    Object.assign(config.headers, {
      'Content-Type': 'application/json',
    });

    return config;
  });
}

export async function refreshToken(refresh_token: string) {
  const response = await axiosInstance?.post<{
    access_token: string;
    expires_at: number;
    refresh_token: string;
  }>('/token?grant_type=refresh_token', {
    refresh_token,
  });

  const newToken = response?.data;

  if (newToken) {
    refreshSessionToken(JSON.stringify(newToken));
  } else {
    return Promise.reject('Failed to refresh token');
  }

  return newToken;
}

export interface GoTrueTokenResponse {
  access_token: string;
  expires_in?: number;
  expires_at?: number;
  refresh_token: string;
  user?: {
    id: string;
    email: string;
  };
}

function normalizeTokenResponse(data: GoTrueTokenResponse): GoTrueTokenResponse {
  if (!data.expires_at) {
    data.expires_at = Math.floor(Date.now() / 1000) + (data.expires_in || 604800);
  }
  return data;
}

export async function signInWithPasswordRaw(params: { email: string; password: string }) {
  try {
    const response = await axiosInstance?.post<GoTrueTokenResponse>('/token?grant_type=password', {
      email: params.email,
      password: params.password,
    });

    if (!response?.data?.access_token) {
      return Promise.reject({
        code: -1,
        message: 'Failed to sign in with password',
      });
    }

    return normalizeTokenResponse(response.data);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } catch (e: any) {
    const message =
      e?.response?.data?.msg ||
      e?.response?.data?.error_description ||
      e?.response?.data?.error ||
      e?.message ||
      'Incorrect email or password. Please try again.';
    return Promise.reject({
      code: e?.response?.status || -1,
      message: message === 'Invalid login credentials' ? 'Incorrect email or password. Please try again.' : message,
    });
  }
}

export async function signUpWithPasswordRaw(params: { email: string; password: string }) {
  try {
    const response = await axiosInstance?.post<GoTrueTokenResponse>('/signup', {
      email: params.email,
      password: params.password,
    });

    if (!response?.data?.access_token) {
      return Promise.reject({
        code: -1,
        message: 'Account created, but no session was returned. Please sign in.',
      });
    }

    return normalizeTokenResponse(response.data);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } catch (e: any) {
    const message =
      e?.response?.data?.msg ||
      e?.response?.data?.error_description ||
      e?.response?.data?.error ||
      e?.message ||
      'Could not create account';
    return Promise.reject({
      code: e?.response?.status || -1,
      message:
        message === 'User already registered' || message === 'A user with this email address has already been registered'
          ? 'An account with this email already exists. Please sign in instead.'
          : message,
    });
  }
}

export function persistSession(data: GoTrueTokenResponse) {
  refreshSessionToken(JSON.stringify(normalizeTokenResponse(data)));
  emit(EventType.SESSION_VALID);
}

export async function forgotPassword(params: { email: string }) {
  try {
    const response = await axiosInstance?.post<{
      access_token: string;
      expires_at: number;
      refresh_token: string;
    }>('/recover', {
      email: params.email,
    });

    if (response?.data) {
      return;
    } else {
      emit(EventType.SESSION_INVALID);
      return Promise.reject({
        code: -1,
        message: 'Failed to send recovery email',
      });
    }
    // eslint-disable-next-line
  } catch (e: any) {
    emit(EventType.SESSION_INVALID);
    return Promise.reject({
      code: -1,
      message: e.message,
    });
  }
}

export async function changePassword(params: { password: string }) {
  try {
    const token = getTokenParsed();
    const access_token = token?.access_token;

    if (!access_token) {
      return Promise.reject({
        code: -1,
        message: 'You have not logged in yet. Can not change password.',
      });
    }

    await axiosInstance?.post<{
      code: number;
      msg: string;
    }>(
      '/user/change-password',
      {
        password: params.password,
        current_password: params.password,
      },
      {
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${access_token}`,
        },
      }
    );

    return;
    // eslint-disable-next-line
  } catch (e: any) {
    emit(EventType.SESSION_INVALID);
    return Promise.reject({
      code: -1,
      message: e.response?.data?.msg || e.message,
    });
  }
}

export async function signInOTP({
  email,
  code,
  type = 'magiclink',
}: {
  email: string;
  code: string;
  type?: 'magiclink' | 'recovery';
}) {
  try {
    const response = await axiosInstance?.post<{
      access_token: string;
      expires_at: number;
      refresh_token: string;
      code?: number;
      msg?: string;
    }>('/verify', {
      email,
      token: code,
      type,
    });

    const data = response?.data;

    if (data) {
      if (!data.code) {
        refreshSessionToken(JSON.stringify(data));
        if (type === 'magiclink') {
          emit(EventType.SESSION_VALID);
        }

        afterAuth();
      } else {
        emit(EventType.SESSION_INVALID);
        return Promise.reject({
          code: data.code,
          message: data.msg,
        });
      }
    } else {
      emit(EventType.SESSION_INVALID);
      return Promise.reject({
        code: 'invalid_token',
        message: 'Invalid token',
      });
    }
    // eslint-disable-next-line
  } catch (e: any) {
    emit(EventType.SESSION_INVALID);
    return Promise.reject({
      code: e.response?.data?.code || e.response?.status,
      message: e.response?.data?.msg || e.message,
    });
  }

  return;
}

export async function signInWithMagicLink(email: string, authUrl: string) {
  const res = await axiosInstance?.post(
    '/magiclink',
    {
      code_challenge: '',
      code_challenge_method: '',
      data: {},
      email,
    },
    {
      headers: {
        Redirect_to: authUrl,
      },
    }
  );

  return res?.data;
}

export async function settings() {
  const res = await axiosInstance?.get('/settings');

  return res?.data;
}

export function signInGoogle(authUrl: string) {
  const provider = 'google';
  const redirectTo = encodeURIComponent(authUrl);
  const accessType = 'offline';
  const prompt = 'consent';
  const baseURL = axiosInstance?.defaults.baseURL;
  const url = `${baseURL}/authorize?provider=${provider}&redirect_to=${redirectTo}&access_type=${accessType}&prompt=${prompt}`;

  window.open(url, '_current');
}

export function signInApple(authUrl: string) {
  const provider = 'apple';
  const redirectTo = encodeURIComponent(authUrl);
  const baseURL = axiosInstance?.defaults.baseURL;
  const url = `${baseURL}/authorize?provider=${provider}&redirect_to=${redirectTo}`;

  window.open(url, '_current');
}

export function signInGithub(authUrl: string) {
  const provider = 'github';
  const redirectTo = encodeURIComponent(authUrl);
  const baseURL = axiosInstance?.defaults.baseURL;
  const url = `${baseURL}/authorize?provider=${provider}&redirect_to=${redirectTo}`;

  window.open(url, '_current');
}

export function signInDiscord(authUrl: string) {
  const provider = 'discord';
  const redirectTo = encodeURIComponent(authUrl);
  const baseURL = axiosInstance?.defaults.baseURL;
  const url = `${baseURL}/authorize?provider=${provider}&redirect_to=${redirectTo}`;

  window.open(url, '_current');
}
