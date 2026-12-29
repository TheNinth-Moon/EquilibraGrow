/* eslint-disable no-console */
/**
 * 把 electron-builder 生成的便携版改造成“启动器 + 引擎”结构：
 *   release/图式生长EquilibraGrow-1.0.0-便携版.exe          ← 小型启动器（双击入口）
 *   release/engine/图式生长EquilibraGrow-1.0.0-core.exe     ← 真正的 Electron 便携版
 *
 * 启动器会设置 ELECTRON_DISABLE_SANDBOX / EQUILIBRAGROW_DATA_DIR，并传入 --user-data-dir 与 --no-sandbox，
 * 以兼容部分 Windows 环境（受管设备、受限令牌、低完整性临时目录）下 Electron 静默退出的问题。
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const RELEASE = path.join(ROOT, 'release');
const LAUNCHER = path.join(RELEASE, '图式生长EquilibraGrow-1.0.0-便携版.exe');
const ENGINE_DIR = path.join(RELEASE, 'engine');
const ENGINE = path.join(ENGINE_DIR, '图式生长EquilibraGrow-1.0.0-core.exe');
const SOURCE = path.join(ROOT, 'launcher', 'EquilibraGrowLauncher.cs');
const ICON = path.join(ROOT, 'build', 'icon.ico');

function findCsc() {
  const candidates = [
    path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'),
    path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe'),
  ];
  return candidates.find((candidate) => fs.existsSync(candidate));
}

function main() {
  if (process.platform !== 'win32') {
    console.log('非 Windows 平台，跳过启动器包装。');
    return;
  }
  if (!fs.existsSync(LAUNCHER)) {
    console.error('没有找到 electron-builder 生成的便携版：' + LAUNCHER);
    process.exit(1);
  }
  const size = fs.statSync(LAUNCHER).size;
  if (size < 5 * 1024 * 1024) {
    console.error('便携版文件异常地小，可能已经是启动器而不是引擎，已停止：' + LAUNCHER);
    process.exit(1);
  }

  fs.mkdirSync(ENGINE_DIR, { recursive: true });
  // 先移除旧引擎，避免文件被占用导致覆盖失败
  if (fs.existsSync(ENGINE)) fs.rmSync(ENGINE, { force: true });
  fs.renameSync(LAUNCHER, ENGINE);
  console.log('已移动引擎到：' + path.relative(ROOT, ENGINE));

  const csc = findCsc();
  if (!csc) {
    console.error('找不到 .NET Framework 的 csc.exe，无法编译启动器。请安装 .NET Framework 4.x 或手动用启动脚本（启动图式生长.bat）。');
    process.exit(1);
  }
  const args = [
    '/nologo',
    '/target:winexe',
    '/codepage:65001',
    '/optimize+',
    '/reference:System.Windows.Forms.dll',
    '/out:' + LAUNCHER,
  ];
  if (fs.existsSync(ICON)) args.push('/win32icon:' + ICON);
  args.push(SOURCE);

  const result = spawnSync(csc, args, { stdio: 'inherit', cwd: ROOT });
  if (result.status !== 0) {
    console.error('启动器编译失败，退出码：' + result.status);
    process.exit(result.status || 1);
  }
  // 清理调试文件
  for (const junk of ['builder-debug.yml']) {
    const p = path.join(RELEASE, junk);
    if (fs.existsSync(p)) fs.rmSync(p, { force: true });
  }
  console.log('已生成启动器：' + path.relative(ROOT, LAUNCHER) + '（' + fs.statSync(LAUNCHER).size + ' 字节）');
  console.log('双击该启动器即可运行；请勿删除 engine 文件夹。');
}

main();
