import type { AICompleteOptions, AppInfo } from './global';
import type { AISettings, AuthActionResult, AuthSessionInfo, KnowledgeBaseState } from './types';

const LS_STATE = 'equilibragrow.browser.state';
const LS_SETTINGS = 'equilibragrow.browser.settings';
// 旧品牌时期浏览器预览的存储键（仅用于兼容读取，不再写入）
const LS_LEGACY_STATE = 'knowpulse.browser.state';
const LS_LEGACY_SETTINGS = 'knowpulse.browser.settings';

/**
 * 桌面端通过 preload 暴露的 window.equilibragrow 读写本地文件。
 * 在浏览器里开发预览时退化为 localStorage（AI 与文件对话框不可用）。
 */
export async function loadState(): Promise<KnowledgeBaseState | null> {
  if (window.equilibragrow) return window.equilibragrow.loadState();
  try {
    const raw = localStorage.getItem(LS_STATE) ?? localStorage.getItem(LS_LEGACY_STATE);
    return raw ? (JSON.parse(raw) as KnowledgeBaseState) : null;
  } catch {
    return null;
  }
}

export async function saveState(state: KnowledgeBaseState): Promise<{ ok: boolean; error?: string }> {
  if (window.equilibragrow) return window.equilibragrow.saveState(state);
  try {
    localStorage.setItem(LS_STATE, JSON.stringify(state));
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export async function loadSettings(): Promise<Partial<AISettings> | null> {
  if (window.equilibragrow) return window.equilibragrow.loadSettings();
  try {
    const raw = localStorage.getItem(LS_SETTINGS) ?? localStorage.getItem(LS_LEGACY_SETTINGS);
    return raw ? (JSON.parse(raw) as Partial<AISettings>) : null;
  } catch {
    return null;
  }
}

export async function saveSettings(settings: AISettings): Promise<{ ok: boolean; error?: string }> {
  if (window.equilibragrow) return window.equilibragrow.saveSettings(settings);
  try {
    localStorage.setItem(LS_SETTINGS, JSON.stringify(settings));
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export async function exportFile(options: {
  suggestedName: string;
  content: string;
}): Promise<{ ok: boolean; canceled?: boolean; filePath?: string; error?: string }> {
  if (window.equilibragrow) return window.equilibragrow.exportFile(options);
  try {
    const blob = new Blob([options.content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = options.suggestedName;
    a.click();
    URL.revokeObjectURL(url);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export async function importFile(): Promise<{
  ok: boolean;
  canceled?: boolean;
  payload?: unknown;
  filePath?: string;
  error?: string;
}> {
  if (window.equilibragrow) return window.equilibragrow.importFile();
  return { ok: false, error: '浏览器预览暂不支持文件导入，请在桌面应用中使用。' };
}

export async function openDataFolder(): Promise<{ ok: boolean; error?: string }> {
  if (window.equilibragrow) return window.equilibragrow.openDataFolder();
  return { ok: false, error: '浏览器预览没有本地数据目录。' };
}

export async function aiComplete(options: AICompleteOptions): Promise<{ ok: boolean; content?: string; error?: string }> {
  if (window.equilibragrow) return window.equilibragrow.aiComplete(options);
  return { ok: false, error: '浏览器预览无法直接调用 AI 接口，请在桌面应用中使用真实 AI 配置。' };
}

export async function appInfo(): Promise<AppInfo> {
  if (window.equilibragrow) return window.equilibragrow.appInfo();
  return { version: '1.0.0', dataDir: 'localStorage（浏览器预览）', platform: 'web' };
}

/* --------------------------- 浏览器预览用的本地账号回退 --------------------------- */

const LS_ACCOUNT = 'equilibragrow.browser.account';
const LS_SESSION = 'equilibragrow.browser.session';
let browserMemorySession: string | null = null;

interface BrowserAccount {
  id: string;
  username: string;
  salt: string;
  passwordHash: string;
  createdAt: string;
}

function readBrowserAccount(): BrowserAccount | null {
  try {
    const raw = localStorage.getItem(LS_ACCOUNT);
    return raw ? (JSON.parse(raw) as BrowserAccount) : null;
  } catch {
    return null;
  }
}

async function browserHash(password: string, salt: string): Promise<string> {
  const input = new TextEncoder().encode(`${salt}:${password}`);
  const digest = await crypto.subtle.digest('SHA-256', input);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function authSession(): Promise<AuthSessionInfo> {
  if (window.equilibragrow) return window.equilibragrow.authSession();
  const account = readBrowserAccount();
  if (!account) return { authenticated: false, hasAccount: false, mode: 'local' };
  const remembered = Boolean(localStorage.getItem(LS_SESSION));
  const authenticated = remembered || browserMemorySession === account.id;
  return {
    authenticated,
    hasAccount: true,
    account: authenticated
      ? { id: account.id, username: account.username, createdAt: account.createdAt }
      : undefined,
    mode: 'local',
  };
}

export async function authRegister(input: {
  username: string;
  password: string;
  remember?: boolean;
}): Promise<AuthActionResult> {
  if (window.equilibragrow) return window.equilibragrow.authRegister(input);
  if (readBrowserAccount()) return { ok: false, error: '本机已有本地账号，请直接登录。' };
  const username = (input.username || '').trim();
  const password = input.password || '';
  if (username.length < 2 || username.length > 24) return { ok: false, error: '用户名需为 2–24 个字符。' };
  if (password.length < 6) return { ok: false, error: '密码至少需要 6 位。' };
  const salt = crypto.randomUUID();
  const account: BrowserAccount = {
    id: `acct-${crypto.randomUUID()}`,
    username,
    salt,
    passwordHash: await browserHash(password, salt),
    createdAt: new Date().toISOString(),
  };
  localStorage.setItem(LS_ACCOUNT, JSON.stringify(account));
  if (input.remember) localStorage.setItem(LS_SESSION, account.id);
  else localStorage.removeItem(LS_SESSION);
  browserMemorySession = account.id;
  return { ok: true, account: { id: account.id, username: account.username, createdAt: account.createdAt } };
}

export async function authLogin(input: {
  username: string;
  password: string;
  remember?: boolean;
}): Promise<AuthActionResult> {
  if (window.equilibragrow) return window.equilibragrow.authLogin(input);
  const account = readBrowserAccount();
  if (!account) return { ok: false, error: '本机还没有账号，请先创建本地账号。' };
  if (
    account.username.toLowerCase() !== (input.username || '').trim().toLowerCase() ||
    account.passwordHash !== (await browserHash(input.password || '', account.salt))
  ) {
    return { ok: false, error: '用户名或密码不正确。' };
  }
  if (input.remember) localStorage.setItem(LS_SESSION, account.id);
  else localStorage.removeItem(LS_SESSION);
  browserMemorySession = account.id;
  return { ok: true, account: { id: account.id, username: account.username, createdAt: account.createdAt } };
}

export async function authLogout(): Promise<{ ok: boolean; error?: string }> {
  if (window.equilibragrow) return window.equilibragrow.authLogout();
  localStorage.removeItem(LS_SESSION);
  browserMemorySession = null;
  return { ok: true };
}
