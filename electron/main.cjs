const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const STATE_FILE = 'knowledge-base.json';
const SETTINGS_FILE = 'settings.json';
const MAX_IMPORT_BYTES = 30 * 1024 * 1024;

const DATA_DIR_ENV = 'EQUILIBRAGROW_DATA_DIR';
const LEGACY_DATA_DIR_ENV = 'KNOWPULSE_DATA_DIR';
const LEGACY_DATA_DIR_NAME = 'KnowPulse';
const LEGACY_PORTABLE_DATA_DIR_NAME = 'KnowPulseData';

/** 首次改为新品牌时，把旧版业务数据（知识库与设置）复制到新目录；旧目录保留，不做删除。 */
function migrateLegacyData(newDir, legacyDir) {
  try {
    if (fs.existsSync(path.join(newDir, STATE_FILE))) return;
    if (!fs.existsSync(legacyDir)) return;
    fs.mkdirSync(newDir, { recursive: true });
    let copied = 0;
    for (const name of [STATE_FILE, SETTINGS_FILE]) {
      const source = path.join(legacyDir, name);
      const target = path.join(newDir, name);
      if (fs.existsSync(source) && !fs.existsSync(target)) {
        fs.copyFileSync(source, target);
        copied += 1;
      }
    }
    if (copied > 0) {
      console.log(`[EquilibraGrow] 已从旧数据目录迁移 ${copied} 个文件：${legacyDir} -> ${newDir}`);
    }
  } catch (error) {
    console.error('[EquilibraGrow] 迁移旧数据目录失败', error);
  }
}

/**
 * 数据目录优先级：
 * 1. EQUILIBRAGROW_DATA_DIR（新环境变量）
 * 2. KNOWPULSE_DATA_DIR（旧环境变量，兼容旧启动方式）
 * 3. 便携版：<启动器目录>/EquilibraGrowData
 * 4. 默认：%APPDATA%/EquilibraGrow
 */
const DATA_DIR = (() => {
  if (process.env[DATA_DIR_ENV]) return path.resolve(process.env[DATA_DIR_ENV]);
  if (process.env[LEGACY_DATA_DIR_ENV]) return path.resolve(process.env[LEGACY_DATA_DIR_ENV]);
  if (process.env.PORTABLE_EXECUTABLE_DIR) {
    const next = path.join(process.env.PORTABLE_EXECUTABLE_DIR, 'EquilibraGrowData');
    migrateLegacyData(next, path.join(process.env.PORTABLE_EXECUTABLE_DIR, LEGACY_PORTABLE_DATA_DIR_NAME));
    return next;
  }
  const next = path.join(app.getPath('appData'), 'EquilibraGrow');
  migrateLegacyData(next, path.join(app.getPath('appData'), LEGACY_DATA_DIR_NAME));
  return next;
})();

try {
  fs.mkdirSync(DATA_DIR, { recursive: true });
} catch (error) {
  console.error('[EquilibraGrow] 创建数据目录失败', error);
}

// 让 Electron 的运行配置目录稳定为英文路径；便携版/启动器会自行传入
// --user-data-dir，避免低完整性环境无法写入 %APPDATA%。
if (!process.env[DATA_DIR_ENV] && !process.env[LEGACY_DATA_DIR_ENV] && !process.env.PORTABLE_EXECUTABLE_DIR) {
  try {
    app.setPath('userData', DATA_DIR);
  } catch (error) {
    console.error('[EquilibraGrow] 设置运行配置目录失败', error);
  }
}

function dataDir() {
  return DATA_DIR;
}

function ensureDataDir() {
  const dir = dataDir();
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function filePath(name) {
  return path.join(ensureDataDir(), name);
}

function readJson(name) {
  const target = filePath(name);
  if (!fs.existsSync(target)) return null;
  try {
    const raw = fs.readFileSync(target, 'utf8').replace(/^\uFEFF/, '');
    if (!raw.trim()) return null;
    return JSON.parse(raw);
  } catch (error) {
    console.error(`[EquilibraGrow] 读取 ${name} 失败`, error);
    try {
      const backup = `${target}.corrupt-${Date.now()}`;
      fs.renameSync(target, backup);
      console.error(`[EquilibraGrow] 已备份损坏文件到 ${backup}`);
    } catch (backupError) {
      console.error('[EquilibraGrow] 备份损坏文件失败', backupError);
    }
    return null;
  }
}

function writeJsonAtomic(name, value) {
  const target = filePath(name);
  const temp = `${target}.${process.pid}.${Date.now()}.tmp`;
  const content = JSON.stringify(value, null, 2);
  fs.writeFileSync(temp, content, 'utf8');
  try {
    fs.renameSync(temp, target);
  } catch (error) {
    // Windows 上目标文件被杀毒软件或编辑器占用时，退化为直接覆盖写
    try {
      fs.writeFileSync(target, content, 'utf8');
    } finally {
      try {
        if (fs.existsSync(temp)) fs.unlinkSync(temp);
      } catch {
        /* ignore */
      }
    }
  }
}

function normalizeEndpoint(baseUrl) {
  const raw = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!raw) throw new Error('请先在设置中填写 API Base URL');
  if (/\/chat\/completions$/i.test(raw)) return raw;
  try {
    const url = new URL(raw);
    if (/\/v1$/i.test(url.pathname.replace(/\/+$/, ''))) return `${raw}/chat/completions`;
    if (/\/v1\//i.test(url.pathname)) return `${raw}/chat/completions`;
    return `${raw}/v1/chat/completions`;
  } catch {
    throw new Error('API Base URL 格式不正确，例如 https://api.openai.com/v1');
  }
}

async function callAIChat(payload) {
  const { baseUrl, apiKey, model, messages, temperature } = payload || {};
  if (!model || !String(model).trim()) throw new Error('请先在设置中填写模型名称');
  if (!Array.isArray(messages) || messages.length === 0) throw new Error('缺少对话消息');
  const endpoint = normalizeEndpoint(baseUrl);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 120000);
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (apiKey && String(apiKey).trim()) headers.Authorization = `Bearer ${String(apiKey).trim()}`;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: String(model).trim(),
        messages,
        temperature: typeof temperature === 'number' ? temperature : 0.4,
        stream: false,
      }),
      signal: controller.signal,
    });
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      throw new Error(`AI 服务返回了非 JSON 内容（HTTP ${response.status}）：${text.slice(0, 160)}`);
    }
    if (!response.ok) {
      const detail =
        data?.error?.message ||
        data?.message ||
        data?.error ||
        `HTTP ${response.status} ${response.statusText || ''}`.trim();
      throw new Error(`AI 服务返回错误：${String(detail).slice(0, 300)}`);
    }
    const message = data?.choices?.[0]?.message;
    let content = message?.content;
    if (Array.isArray(content)) {
      content = content
        .map((part) => (typeof part === 'string' ? part : part?.text || ''))
        .join('');
    }
    if (typeof content !== 'string' || !content.trim()) {
      throw new Error('AI 服务没有返回有效内容');
    }
    return content;
  } catch (error) {
    if (error && error.name === 'AbortError') throw new Error('AI 请求超时（120 秒），请检查网络或稍后重试');
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function registerIpc() {
  ipcMain.handle('equilibragrow:load-state', async () => {
    try {
      return readJson(STATE_FILE);
    } catch (error) {
      console.error('[EquilibraGrow] load-state 失败', error);
      return null;
    }
  });

  ipcMain.handle('equilibragrow:save-state', async (_event, state) => {
    try {
      writeJsonAtomic(STATE_FILE, state);
      return { ok: true };
    } catch (error) {
      console.error('[EquilibraGrow] save-state 失败', error);
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  ipcMain.handle('equilibragrow:load-settings', async () => {
    try {
      return readJson(SETTINGS_FILE);
    } catch (error) {
      console.error('[EquilibraGrow] load-settings 失败', error);
      return null;
    }
  });

  ipcMain.handle('equilibragrow:save-settings', async (_event, settings) => {
    try {
      writeJsonAtomic(SETTINGS_FILE, settings);
      return { ok: true };
    } catch (error) {
      console.error('[EquilibraGrow] save-settings 失败', error);
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  ipcMain.handle('equilibragrow:export-file', async (_event, options) => {
    try {
      const suggestedName = options?.suggestedName || '图式生长知识库.json';
      const result = await dialog.showSaveDialog({
        title: '导出图式生长知识库',
        defaultPath: path.join(app.getPath('documents'), suggestedName),
        filters: [{ name: '图式生长知识库（JSON）', extensions: ['json'] }],
      });
      if (result.canceled || !result.filePath) return { ok: false, canceled: true };
      let filePath = result.filePath;
      if (!/\.json$/i.test(filePath)) filePath += '.json';
      fs.writeFileSync(filePath, String(options?.content ?? ''), 'utf8');
      return { ok: true, filePath };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  ipcMain.handle('equilibragrow:import-file', async () => {
    try {
      const result = await dialog.showOpenDialog({
        title: '选择图式生长知识库文件',
        properties: ['openFile'],
        filters: [{ name: '图式生长知识库（JSON）', extensions: ['json'] }],
      });
      if (result.canceled || !result.filePaths?.length) return { ok: false, canceled: true };
      const filePath = result.filePaths[0];
      const stat = fs.statSync(filePath);
      if (stat.size > MAX_IMPORT_BYTES) {
        return { ok: false, error: '文件超过 30 MB，无法导入。' };
      }
      const raw = fs.readFileSync(filePath, 'utf8');
      let payload;
      try {
        payload = JSON.parse(raw);
      } catch {
        return { ok: false, error: '文件不是有效的 JSON，请确认选择了图式生长导出的 .json 文件。' };
      }
      return { ok: true, payload, filePath };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  ipcMain.handle('equilibragrow:open-data-folder', async () => {
    try {
      const dir = ensureDataDir();
      const error = await shell.openPath(dir);
      return error ? { ok: false, error } : { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  ipcMain.handle('equilibragrow:ai-complete', async (_event, payload) => {
    try {
      const content = await callAIChat(payload);
      return { ok: true, content };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  ipcMain.handle('equilibragrow:app-info', async () => ({
    version: app.getVersion(),
    dataDir: dataDir(),
    platform: process.platform,
  }));
}

let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1120,
    minHeight: 720,
    show: false,
    backgroundColor: '#F4F0E6',
    title: '图式生长 EquilibraGrow',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const devUrl = process.env.VITE_DEV_SERVER_URL;
    const allowed = url.startsWith('file:') || (devUrl && url.startsWith(devUrl));
    if (!allowed) event.preventDefault();
  });

  if (process.env.VITE_DEV_SERVER_URL) {
    void mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    if (process.platform !== 'darwin') {
      Menu.setApplicationMenu(null);
    }
    registerIpc();
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}

process.on('uncaughtException', (error) => {
  console.error('[EquilibraGrow] uncaughtException', error);
});
process.on('unhandledRejection', (reason) => {
  console.error('[EquilibraGrow] unhandledRejection', reason);
});
