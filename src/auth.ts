import { create } from 'zustand';
import type { AccountInfo } from './types';
import * as platform from './platform';

interface AuthStore {
  account: AccountInfo | null;
  hasAccount: boolean;
  loaded: boolean;
  busy: boolean;
  error: string | null;
  hydrate: () => Promise<void>;
  register: (input: { username: string; password: string; remember: boolean }) => Promise<boolean>;
  login: (input: { username: string; password: string; remember: boolean }) => Promise<boolean>;
  logout: () => Promise<void>;
  clearError: () => void;
}

export const useAuthStore = create<AuthStore>((set, get) => ({
  account: null,
  hasAccount: false,
  loaded: false,
  busy: false,
  error: null,

  hydrate: async () => {
    if (get().loaded) return;
    try {
      const session = await platform.authSession();
      set({
        account: session.authenticated && session.account ? session.account : null,
        hasAccount: session.hasAccount,
        loaded: true,
        error: null,
      });
    } catch (error) {
      set({
        account: null,
        hasAccount: false,
        loaded: true,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  },

  register: async (input) => {
    set({ busy: true, error: null });
    try {
      const result = await platform.authRegister(input);
      if (!result.ok || !result.account) {
        set({ busy: false, error: result.error || '创建本地账号失败。' });
        return false;
      }
      set({ account: result.account, hasAccount: true, busy: false, error: null });
      return true;
    } catch (error) {
      set({ busy: false, error: error instanceof Error ? error.message : String(error) });
      return false;
    }
  },

  login: async (input) => {
    set({ busy: true, error: null });
    try {
      const result = await platform.authLogin(input);
      if (!result.ok || !result.account) {
        set({ busy: false, error: result.error || '登录失败。' });
        return false;
      }
      set({ account: result.account, hasAccount: true, busy: false, error: null });
      return true;
    } catch (error) {
      set({ busy: false, error: error instanceof Error ? error.message : String(error) });
      return false;
    }
  },

  logout: async () => {
    set({ busy: true });
    try {
      await platform.authLogout();
    } finally {
      set({ account: null, busy: false, error: null });
    }
  },

  clearError: () => set({ error: null }),
}));
