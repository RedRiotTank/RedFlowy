type RedFlowyRuntimeConfig = {
  baseUrl?: string;
  gotrueUrl?: string;
  wsUrl?: string;
  wsV2Url?: string;
};

declare global {
  interface Window {
    __REDFLOWY_CONFIG__?: RedFlowyRuntimeConfig;
  }
}

const runtimeConfig = typeof window !== 'undefined' ? window.__REDFLOWY_CONFIG__ : undefined;
const stripTrailingSlash = (value?: string) => (value ? value.replace(/\/+$/, '') : '');
const envBaseUrl = (import.meta.env.AF_BASE_URL as string | undefined) || '';
const browserOrigin = typeof window !== 'undefined' ? window.location.origin : '';

export const AF_BASE_URL =
  stripTrailingSlash(runtimeConfig?.baseUrl) || stripTrailingSlash(envBaseUrl) || browserOrigin;

const wsOrigin = AF_BASE_URL.replace(/^http/, 'ws');

export const AF_GOTRUE_URL =
  stripTrailingSlash(runtimeConfig?.gotrueUrl) ||
  stripTrailingSlash(import.meta.env.AF_GOTRUE_URL as string | undefined) ||
  `${AF_BASE_URL}/gotrue`;

export const AF_WS_URL =
  stripTrailingSlash(runtimeConfig?.wsUrl) ||
  stripTrailingSlash(import.meta.env.AF_WS_URL as string | undefined) ||
  `${wsOrigin}/ws/v1`;

export const AF_WS_V2_URL =
  stripTrailingSlash(runtimeConfig?.wsV2Url) ||
  stripTrailingSlash(import.meta.env.AF_WS_V2_URL as string | undefined) ||
  `${wsOrigin}/ws/v2`;
