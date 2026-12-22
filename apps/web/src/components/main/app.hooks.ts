import { User } from '@/application/types';
import { AFService, AFServiceConfig } from '@/application/services/services.type';
import { AF_BASE_URL, AF_GOTRUE_URL, AF_WS_URL } from '@/utils/runtime-config';
import { createContext, useContext } from 'react';

const baseURL = AF_BASE_URL;
const gotrueURL = AF_GOTRUE_URL;
const wsURL = AF_WS_URL;

export const defaultConfig: AFServiceConfig = {
  cloudConfig: {
    baseURL,
    gotrueURL,
    wsURL,
  },
};

export const AFConfigContext = createContext<
  | {
  service: AFService | undefined;
  isAuthenticated: boolean;
  currentUser?: User;
  openLoginModal: (redirectTo?: string) => void;
}
  | undefined
>(undefined);

export function useCurrentUser () {
  const context = useContext(AFConfigContext);

  if (!context) {
    throw new Error('useCurrentUser must be used within a AFConfigContext');
  }

  return context.currentUser;
}

export function useService () {
  const context = useContext(AFConfigContext);

  if (!context) {
    throw new Error('useService must be used within a AFConfigContext');
  }

  return context.service;
}