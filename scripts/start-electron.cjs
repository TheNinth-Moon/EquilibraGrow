/* 开发启动器：设置兼容环境变量与显式 userData 目录后再启动 Electron，
 * 避免部分 Windows 受限环境下 Chromium 沙箱/默认运行目录导致静默退出。 */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

delete process.env.ELECTRON_RUN_AS_NODE;
if (process.env.ELECTRON_DISABLE_SANDBOX === undefined) {
  process.env.ELECTRON_DISABLE_SANDBOX = '1';
}

const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
const dataDir = path.join(appData, 'EquilibraGrow');
try {
  fs.mkdirSync(dataDir, { recursive: true });
} catch {
  /* 主进程仍会尝试创建并给出提示 */
}

const electronPath = require('electron');
const args = ['.', `--user-data-dir=${dataDir}`, '--no-sandbox', ...process.argv.slice(2)];
const child = spawn(electronPath, args, {
  stdio: 'inherit',
  env: process.env,
  cwd: process.cwd(),
});

child.on('error', (error) => {
  console.error('[EquilibraGrow] 启动 Electron 失败：', error.message);
  process.exit(1);
});
child.on('exit', (code) => {
  process.exit(code ?? 0);
});
