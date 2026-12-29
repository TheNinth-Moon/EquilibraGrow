import type { AISettings, AuthActionResult, AuthSessionInfo, KnowledgeBaseState } from './types';

export interface AICompleteOptions {
  baseUrl: string;
  apiKey: string;
  model: string;
  messages: { role: 'system' | 'user' | 'assistant'; content: string }[];
  temperature?: number;
}

export interface AppInfo {
  version: string;
  dataDir: string;
  platform: string;
}

export interface EquilibraGrowAPI {
  loadState(): Promise<KnowledgeBaseState | null>;
  saveState(state: KnowledgeBaseState): Promise<{ ok: boolean; error?: string }>;
  loadSettings(): Promise<Partial<AISettings> | null>;
  saveSettings(settings: AISettings): Promise<{ ok: boolean; error?: string }>;
  exportFile(options: { suggestedName: string; content: string }): Promise<{
    ok: boolean;
    canceled?: boolean;
    filePath?: string;
    error?: string;
  }>;
  importFile(): Promise<{
    ok: boolean;
    canceled?: boolean;
    payload?: unknown;
    filePath?: string;
    error?: string;
  }>;
  openDataFolder(): Promise<{ ok: boolean; error?: string }>;
  aiComplete(options: AICompleteOptions): Promise<{ ok: boolean; content?: string; error?: string }>;
  appInfo(): Promise<AppInfo>;
  authSession(): Promise<AuthSessionInfo>;
  authRegister(input: { username: string; password: string; remember?: boolean }): Promise<AuthActionResult>;
  authLogin(input: { username: string; password: string; remember?: boolean }): Promise<AuthActionResult>;
  authLogout(): Promise<{ ok: boolean; error?: string }>;
}

declare global {
  interface Window {
    equilibragrow?: EquilibraGrowAPI;
  }
}

export {};
