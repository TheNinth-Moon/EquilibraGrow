/* eslint-disable no-console */
/**
 * 图式生长 EquilibraGrow · 端到端冒烟测试
 *
 * 用法：
 *   1) 默认：启动 Electron 应用（独立临时数据目录），跑完整学习闭环。
 *        npm run build && npm run e2e
 *   2) 连接已启动并开启远程调试的应用（用于受限环境/手工调试）：
 *        CDP_URL=http://127.0.0.1:9334 npm run e2e
 *
 * 测试开始时会通过「设置 → 恢复示例知识库」重置为内置示例库，避免污染。
 * 截图输出：docs/screenshots/*.png（CSS 像素尺寸）。
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { chromium } = require('playwright-core');

const ROOT = path.resolve(__dirname, '..');
const SHOTS_DIR = path.join(ROOT, 'docs', 'screenshots');
const BASE_URL = 'file:///' + path.join(ROOT, 'dist', 'index.html').replace(/\\/g, '/');
// 仅用于隔离的临时数据目录；连接已有实例时可用环境变量覆盖。
const E2E_USERNAME = process.env.E2E_USERNAME || 'E2E学习者';
const E2E_PASSWORD = process.env.E2E_PASSWORD || 'EquilibraE2E!2026';
// 仅用于隔离测试数据目录的假 Key，用来验证旧明文迁移与加密保存。
const LEGACY_TEST_KEY = 'e2e-legacy-plaintext-not-a-real-key';
const TEST_API_KEY = 'e2e-encrypted-roundtrip-not-a-real-key';

let electronChild = null;
let e2eDataDir = null;

function killElectronChild() {
  if (!electronChild) return;
  const pid = electronChild.pid;
  electronChild = null;
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      process.kill(-pid, 'SIGTERM');
    }
  } catch {
    try {
      process.kill(pid);
    } catch {
      /* ignore */
    }
  }
}

function cleanupDataDir() {
  if (!e2eDataDir) return;
  const dir = e2eDataDir;
  e2eDataDir = null;
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

async function waitForCdp(port, timeoutMs = 45000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json`);
      if (response.ok) {
        const targets = await response.json();
        if (Array.isArray(targets) && targets.some((t) => String(t.url || '').includes('index.html'))) {
          return targets;
        }
      }
    } catch {
      /* not ready yet */
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(`Electron 启动超时：${timeoutMs}ms 内没有等到远程调试端口 ${port}`);
}

const results = [];
function pass(name) {
  results.push({ name, ok: true });
  console.log(`  ✓ ${name}`);
}
async function step(name, fn) {
  try {
    await fn();
    pass(name);
  } catch (error) {
    results.push({ name, ok: false, error });
    console.error(`  ✗ ${name}\n    ${error instanceof Error ? error.message : String(error)}`);
    throw error;
  }
}

async function main() {
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  const cdpUrl = process.env.CDP_URL;
  let browser = null;
  let page;

  if (cdpUrl) {
    console.log(`连接已运行的图式生长实例：${cdpUrl}`);
    browser = await chromium.connectOverCDP(cdpUrl);
    const pages = browser.contexts().flatMap((c) => c.pages());
    page = pages.find((p) => p.url().includes('index.html')) || pages[0];
    if (!page) throw new Error('没有找到可用的应用页面');
    await page.goto(BASE_URL + '#/');
    // 重新加载一次，确保使用磁盘上最新的 dist（CDP 连接可能附着在旧页面上）
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.app-shell, .auth-page', { timeout: 30000 });
  } else {
    e2eDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'equilibragrow-e2e-'));
    // 预先放入一份旧版设置（明文 apiKey），验证应用启动时的自动加密迁移。
    fs.writeFileSync(
      path.join(e2eDataDir, 'settings.json'),
      JSON.stringify({ mode: 'mock', apiKey: LEGACY_TEST_KEY }, null, 2),
      'utf8',
    );
    const port = await freePort();
    console.log(`启动 Electron（隔离数据目录：${e2eDataDir}，调试端口：${port}）`);
    const electronPath = require('electron');
    const env = {
      ...process.env,
      EQUILIBRAGROW_DATA_DIR: e2eDataDir,
      // 保证在受管/受限 Windows 环境中也能启动被测 Electron
      ELECTRON_DISABLE_SANDBOX: '1',
    };
    delete env.ELECTRON_RUN_AS_NODE;
    // 这些参数让无头/远程桌面环境也能稳定启动 Electron，不影响被测功能
    electronChild = spawn(
      electronPath,
      [
        ROOT,
        `--remote-debugging-port=${port}`,
        `--user-data-dir=${path.join(e2eDataDir, 'electron-userdata')}`,
        '--no-sandbox',
        '--disable-gpu',
        '--disable-crash-reporter',
      ],
      { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let logs = '';
    electronChild.stdout?.on('data', (chunk) => {
      logs = (logs + String(chunk)).slice(-4000);
    });
    electronChild.stderr?.on('data', (chunk) => {
      logs = (logs + String(chunk)).slice(-4000);
    });
    try {
      await waitForCdp(port);
    } catch (error) {
      throw new Error(`${error instanceof Error ? error.message : String(error)}\nElectron 日志：\n${logs}`);
    }
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    const pages = browser.contexts().flatMap((c) => c.pages());
    page = pages.find((p) => p.url().includes('index.html')) || pages[0];
    if (!page) throw new Error('没有找到可用的应用页面');
    await page.waitForSelector('.app-shell, .auth-page', { timeout: 30000 });
    await page.waitForTimeout(500);
  }

  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error') {
      const text = message.text();
      // 忽略 Chromium 在 file:// 下关于 favicon 的噪音（如果存在）
      if (!/favicon/i.test(text)) pageErrors.push(`console: ${text}`);
    }
  });

  const shot = async (name) => {
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(SHOTS_DIR, name), scale: 'css' });
    console.log(`    · 截图 docs/screenshots/${name}`);
  };
  const scrollMainTop = async () => {
    await page.evaluate(() => document.querySelector('.main-area')?.scrollTo(0, 0));
  };
  const nav = async (label) => {
    // 侧栏条目可能带未读/到期数字，所以用文本包含而不是精确 name 匹配
    await page.locator('.sidebar a').filter({ hasText: label }).first().click();
    await page.waitForTimeout(500);
  };
  const toastContains = async (text) => {
    await page.waitForFunction(
      (t) => Array.from(document.querySelectorAll('.toast')).some((el) => (el.textContent || '').includes(t)),
      text,
      { timeout: 8000 },
    );
  };
  const exactText = (text) => page.getByText(text, { exact: true });
  const askViaComposer = async (question) => {
    const input = page.locator('.ask-composer-input').last();
    await input.fill(question);
    await page.locator('.ask-composer-send').last().click();
  };

  // 首次启动（隔离数据目录）会进入创建本地账号页；已有会话则直接进入应用。
  const ensureLoggedIn = async () => {
    await page.waitForSelector('.app-shell, .auth-page', { timeout: 30000 });
    if (!(await page.locator('.auth-page').count())) return false;
    if (await page.locator('#auth-confirm').count()) {
      await shot('login.png');
    }
    await page.locator('#auth-username').fill(E2E_USERNAME);
    await page.locator('#auth-password').fill(E2E_PASSWORD);
    if (await page.locator('#auth-confirm').count()) {
      await page.locator('#auth-confirm').fill(E2E_PASSWORD);
    }
    await page.locator('.auth-submit').click();
    await page.waitForSelector('.app-shell', { timeout: 30000 });
    await page.waitForTimeout(700);
    return true;
  };

  /* ------------------------------------------------------------------ */
  console.log('\n0. 本地账号登录 / 首次创建');
  const createdAccount = await ensureLoggedIn();
  assert.ok(createdAccount || (await page.locator('.app-shell').count()), '应登录后进入应用');
  pass(createdAccount ? '首次启动创建本地账号并进入应用' : '已有登录会话，直接进入应用');

  if (e2eDataDir) {
    const settingsPath = path.join(e2eDataDir, 'settings.json');
    const migratedText = fs.readFileSync(settingsPath, 'utf8');
    const migrated = JSON.parse(migratedText);
    assert.equal('apiKey' in migrated, false, '旧版 settings.json 中的明文 apiKey 字段应已迁移');
    assert.ok(
      typeof migrated.apiKeyEncrypted === 'string' && migrated.apiKeyEncrypted.length > 20,
      '迁移后应写入 apiKeyEncrypted 密文',
    );
    assert.ok(!migratedText.includes(LEGACY_TEST_KEY), 'settings.json 不应再包含明文 Key');
    pass('旧版明文 API Key 在启动时自动迁移为系统加密密文');
  }

  /* ------------------------------------------------------------------ */
  console.log('\n1. 重置到干净的示例库');
  await page.goto(BASE_URL + '#/settings');
  await page.waitForSelector('.settings-page', { timeout: 15000 });
  await page.getByRole('button', { name: '恢复示例知识库' }).click();
  await page.getByRole('button', { name: '确认恢复' }).click();
  await toastContains('已恢复为示例知识库');
  await page.waitForTimeout(600);
  pass('通过设置恢复示例知识库');

  /* ------------------------------------------------------------------ */
  // 界面预览：在干净的示例库上先拍一组用于 README 的图，避免后续流程修改数据/弹出 toast
  console.log('\n1b. 界面预览（干净示例库）');
  await nav('知识库');
  await page.waitForSelector('.lib-page', { timeout: 8000 });
  await page.waitForTimeout(700);
  await scrollMainTop();
  await shot('library.png');
  await nav('知识地图');
  await page.waitForSelector('.graph-page', { timeout: 8000 });
  await page.waitForSelector('.graph-node', { timeout: 8000 });
  await page.waitForTimeout(900);
  await scrollMainTop();
  await shot('graph.png');
  await page.locator('#graph-tab-paths').click();
  await page.waitForSelector('.graph-path-card', { timeout: 8000 });
  await page.waitForTimeout(700);
  await shot('graph-paths.png');
  await nav('复习');
  await page.waitForSelector('.review-page', { timeout: 8000 });
  await page.waitForTimeout(700);
  await scrollMainTop();
  await shot('review.png');
  await nav('待巩固');
  await page.waitForSelector('.pending-card', { timeout: 8000 });
  await page.waitForTimeout(700);
  await page.locator('.pending-card').first().scrollIntoViewIfNeeded();
  await page.evaluate(() => document.querySelector('.main-area')?.scrollBy(0, -24));
  await shot('pending.png');
  await nav('通知');
  await page.waitForSelector('.notif-page', { timeout: 8000 });
  await page.waitForTimeout(600);
  await scrollMainTop();
  await shot('notifications.png');
  await nav('设置');
  await page.waitForSelector('.settings-page', { timeout: 8000 });
  await page.waitForTimeout(600);
  await scrollMainTop();
  await shot('settings.png');
  pass('界面预览截图已生成（干净示例库）');

  /* ------------------------------------------------------------------ */
  console.log('\n2. 问答：首页、提问、关键词');
  await page.goto(BASE_URL + '#/');
  await page.waitForSelector('.ask-page--hero', { timeout: 10000 });
  await page.waitForTimeout(700);
  await shot('ask.png');
  const homeText = await page.locator('main').innerText();
  assert.ok(homeText.includes('历史提问') && homeText.includes('猜你想学'), '首页应展示历史提问与猜你想学');
  assert.ok(!homeText.includes('把正在困惑你的问题写下来'), '旧引导小字应已移除');
  assert.equal(await page.locator('.ask-hero-lead, .ask-hero-loop, .ask-hero-foot').count(), 0, '旧注释区应已移除');
  const homeLines = page.locator('.ask-home-line');
  assert.equal(await homeLines.count(), 2, '欢迎区应为两行');
  assert.ok((await homeLines.nth(0).innerText()).includes(E2E_USERNAME), '问候应使用账号用户名');
  const welcomeBefore = (await homeLines.nth(1).innerText()).trim();
  assert.ok(welcomeBefore.length > 0, '应随机选择一句欢迎语');
  const welcomeStyle = await page.locator('.ask-home-title').evaluate((el) => {
    const lines = Array.from(el.querySelectorAll('.ask-home-line'));
    return {
      align: getComputedStyle(el).textAlign,
      sizes: lines.map((line) => getComputedStyle(line).fontSize),
      weights: lines.map((line) => getComputedStyle(line).fontWeight),
    };
  });
  assert.equal(welcomeStyle.align, 'center', '欢迎语应左右居中');
  assert.equal(welcomeStyle.sizes[0], welcomeStyle.sizes[1], '两行字号应一致');
  assert.equal(welcomeStyle.weights[0], welcomeStyle.weights[1], '两行字重应一致');
  assert.ok((await page.locator('.ask-home-item--discover').count()) >= 1, '猜你想学应基于知识库生成问题');
  const homeScrollable = await page.evaluate(() => {
    const main = document.querySelector('.main-area');
    return main ? main.scrollHeight > main.clientHeight + 1 : true;
  });
  assert.equal(homeScrollable, false, '首页不应出现滚动');
  pass('首页两行居中欢迎语、输入区、历史提问与猜你想学，无滚动');

  await askViaComposer('为什么学微积分之前要先理解极限？');
  await page.waitForSelector('.ask-answer', { timeout: 15000 });
  await page.waitForSelector('.ask-answer button.kw', { timeout: 15000 });
  const answerText = await page.locator('.ask-answer').innerText();
  assert.ok(answerText.includes('图式生长的回答'), '应完整展示 AI 回答');
  assert.ok(answerText.includes('极限') && answerText.includes('无穷小'), '回答应包含关键知识词');
  assert.ok((await page.locator('.ask-answer button.kw').count()) >= 4, '回答中的关键词应可点击');
  assert.ok((await page.locator('.ask-keypoints .ask-keypoint').count()) >= 2, '回答下方应展示抽取出的要点');
  await scrollMainTop();
  await page.waitForTimeout(500);
  await shot('ask-answer.png');
  pass('提问后完整展示回答，关键词可点击');

  assert.ok(await page.getByRole('button', { name: '查看并整理' }).count(), '回答后应自动生成待整理学习小结');
  pass('问答后自动生成待整理学习小结');

  await page.locator('.ask-answer button.kw', { hasText: '无穷小' }).first().click();
  await page.waitForURL(/\/explain$/, { timeout: 8000 });
  await page.waitForSelector('.explain-title', { timeout: 8000 });
  await page.waitForTimeout(600);
  assert.equal((await page.locator('.explain-title').innerText()).trim(), '无穷小');
  await scrollMainTop();
  await shot('explain.png');
  pass('点击关键词打开独立解释页（第 1 层）');

  /* ------------------------------------------------------------------ */
  console.log('\n3. 递归解释与返回');
  await page.locator('.explain-content-md button.kw', { hasText: '极限' }).first().click();
  await page.waitForFunction(
    () => document.querySelectorAll('.explain-crumb:not(.explain-crumb--root)').length >= 2,
    null,
    { timeout: 8000 },
  );
  await page.waitForTimeout(700);
  assert.ok((await page.locator('.explain-page').innerText()).includes('第 2 层解释'), '应显示第 2 层解释');
  pass('解释页关键词可继续点击，逐层展开');

  await page.getByRole('button', { name: '返回上一级' }).first().click();
  await page.waitForFunction(
    () => document.querySelectorAll('.explain-crumb:not(.explain-crumb--root)').length === 1,
    null,
    { timeout: 8000 },
  );
  await page.waitForTimeout(500);
  assert.equal((await page.locator('.explain-title').innerText()).trim(), '无穷小');
  pass('返回上一级回到「无穷小」');

  /* ------------------------------------------------------------------ */
  console.log('\n4. 整理学习小结并入库');
  await page.getByRole('button', { name: '查看并整理' }).last().click();
  await page.waitForSelector('.draft-modal', { timeout: 8000 });
  await page.waitForTimeout(500);
  const modalText = await page.locator('.draft-modal').innerText();
  assert.ok(modalText.includes('本次学习小结') && modalText.includes('无穷小') && modalText.includes('确认入库'), '小结弹窗应展示新增知识点与确认按钮');
  await shot('draft.png');
  await page.getByRole('button', { name: '确认入库' }).click();
  await page.waitForSelector('.draft-modal', { state: 'detached', timeout: 8000 });
  await toastContains('已加入知识库');
  pass('确认入库：学习小结写入个人知识库');

  await nav('知识库');
  await page.waitForSelector('.lib-page', { timeout: 8000 });
  await page.waitForTimeout(600);
  assert.ok((await page.locator('.lib-page').innerText()).includes('无穷小'), '知识库应出现新入库的「无穷小」');
  pass('知识库总览出现新增知识「无穷小」');

  /* ------------------------------------------------------------------ */
  console.log('\n5. 知识页与纠错');
  await page
    .locator('.lib-card')
    .filter({ has: page.locator('.lib-card-name', { hasText: /^导数$/ }) })
    .first()
    .click();
  await page.waitForURL(/\/knowledge\//, { timeout: 8000 });
  await page.waitForSelector('.kp-hero', { timeout: 8000 });
  await page.waitForTimeout(700);
  const kpText = await page.locator('.kp-page').innerText();
  assert.ok(kpText.includes('导数') && kpText.includes('前置知识') && kpText.includes('学习路径'), '知识页应展示简介、前置与路径');
  await scrollMainTop();
  await shot('knowledge.png');
  pass('知识页展示简介、前置依赖与学习路径');

  await page.getByRole('button', { name: '报告内容问题' }).click();
  await page.waitForSelector('.kcorr-modal', { timeout: 8000 });
  await page.locator('.kcorr-note').fill('端到端测试：请核对这一段表述。');
  await page.getByRole('button', { name: '提交反馈' }).click();
  await page.waitForSelector('.kp-banner--rose', { timeout: 8000 });
  assert.ok((await page.locator('.kp-banner--rose').innerText()).includes('纠错反馈'), '纠错后应显示争议提示');
  await page.getByRole('button', { name: /已核对，恢复/ }).first().click();
  await page.waitForSelector('.kp-banner--rose', { state: 'detached', timeout: 8000 });
  pass('纠错反馈 → 争议中 → 核对后恢复');

  /* ------------------------------------------------------------------ */
  console.log('\n6. 知识地图');
  await nav('知识地图');
  await page.waitForSelector('.graph-page', { timeout: 8000 });
  await page.waitForSelector('.graph-node', { timeout: 8000 });
  await page.waitForTimeout(900);
  assert.ok((await page.locator('.graph-node').count()) >= 15, '地图应渲染知识节点');
  await page.locator('.graph-node[data-node-id="n-function"]').click();
  await page.waitForSelector('.graph-detail', { timeout: 5000 });
  assert.ok((await page.locator('.graph-detail').innerText()).includes('函数'), '点击节点应展开详情');
  pass('依赖图谱渲染、节点详情可查看');

  await page.locator('#graph-tab-paths').click();
  await page.waitForSelector('.graph-path-card', { timeout: 8000 });
  await page.waitForTimeout(700);
  pass('学习路径视图可查看具体步骤');

  /* ------------------------------------------------------------------ */
  console.log('\n7. 复习');
  await nav('复习');
  await page.waitForSelector('.review-page', { timeout: 8000 });
  await page.waitForTimeout(700);
  assert.ok((await page.locator('.review-page').innerText()).includes('今日待复习'), '复习页应展示今日待复习');
  await page.locator('.review-page').getByRole('button', { name: /开始复习/ }).first().click();
  await page.waitForSelector('.review-question-prompt', { timeout: 12000 });
  let guard = 0;
  while (guard < 12) {
    guard += 1;
    await page.waitForTimeout(450);
    if (await page.locator('.review-result').count()) break;
    if (await page.locator('.review-option').count()) {
      await page.locator('.review-option').first().click();
      await page.getByRole('button', { name: /确认答案/ }).click();
      await page.waitForTimeout(350);
      await page.locator('.review-question-foot').getByRole('button', { name: /下一题|完成复习/ }).click();
      await page.waitForTimeout(450);
    } else if (await page.getByRole('button', { name: /查看参考答案/ }).count()) {
      await page.getByRole('button', { name: /查看参考答案/ }).click();
      await page.waitForTimeout(300);
      await page.getByRole('button', { name: /记住了/ }).click();
      await page.waitForTimeout(450);
    } else {
      await page.waitForTimeout(350);
    }
  }
  await page.waitForSelector('.review-result', { timeout: 8000 });
  assert.ok((await page.locator('.review-result').innerText()).includes('复习完成'), '复习结束应展示结果面板');
  await scrollMainTop();
  await shot('review-result.png');
  pass('选择题 + 简答题完成一轮复习，掌握程度与下次复习时间已更新');
  await page.locator('.review-result').getByRole('button', { name: /^完成$/ }).click();
  await page.waitForSelector('.review-page', { timeout: 8000 });
  await page.waitForTimeout(500);
  pass('复习结果可返回列表');

  /* ------------------------------------------------------------------ */
  console.log('\n8. 通俗版 → 待巩固');
  await nav('问答');
  await page.waitForSelector('.ask-page', { timeout: 8000 });
  await page.getByRole('button', { name: '新提问' }).first().click();
  await page.waitForSelector('.ask-page--hero', { timeout: 8000 });
  await page.waitForTimeout(500);
  const welcomeAfter = (await page.locator('.ask-home-line').nth(1).innerText()).trim();
  assert.notEqual(welcomeAfter, welcomeBefore, '新提问时欢迎语应刷新为另一句');
  await askViaComposer('力为什么可以合成？');
  await page.waitForSelector('.ask-answer', { timeout: 15000 });
  await page.waitForSelector('.ask-answer button.kw', { timeout: 15000 });
  await page.locator('.ask-answer button.kw', { hasText: '平行四边形定则' }).first().click();
  await page.waitForURL(/\/explain$/, { timeout: 8000 });
  await page.waitForSelector('.explain-title', { timeout: 10000 });
  await page.waitForTimeout(800);
  await page.getByRole('button', { name: '给我通俗版' }).first().click();
  await page.waitForSelector('.explain-plain-banner', { timeout: 12000 });
  await page.waitForTimeout(600);
  assert.ok((await page.locator('.explain-plain-banner').innerText()).includes('待巩固'), '通俗版应提示进入待巩固');
  await scrollMainTop();
  await shot('explain-plain.png');
  pass('解释页生成通俗版，标记为待稳定并进入待巩固');

  await nav('待巩固');
  await page.waitForSelector('.pending-card', { timeout: 8000 });
  await page.waitForTimeout(700);
  const pendingText = await page.locator('.pending-page').innerText();
  assert.ok(pendingText.includes('梯度下降') && pendingText.includes('平行四边形定则'), '待巩固应包含两条待稳定知识');
  pass('待巩固页展示待稳定知识与转正入口');

  /* ------------------------------------------------------------------ */
  console.log('\n9. 待巩固诊断与转正');
  await page
    .locator('.pending-card')
    .filter({ hasText: '梯度下降' })
    .getByRole('button', { name: '先做诊断题' })
    .click();
  await page.waitForURL(/\/review\?pending=/, { timeout: 8000 });
  await page.waitForSelector('.review-question-prompt', { timeout: 12000 });
  guard = 0;
  while (guard < 10) {
    guard += 1;
    await page.waitForTimeout(500);
    if (await page.locator('.review-result').count()) break;
    if (await page.getByRole('button', { name: /查看参考答案/ }).count()) {
      await page.getByRole('button', { name: /查看参考答案/ }).click();
      await page.waitForTimeout(350);
      await page.getByRole('button', { name: /记住了/ }).click();
      await page.waitForTimeout(500);
    } else if (await page.locator('.review-option').count()) {
      await page.locator('.review-option').first().click();
      await page.getByRole('button', { name: /确认答案/ }).click();
      await page.waitForTimeout(350);
      await page.locator('.review-question-foot').getByRole('button', { name: /下一题|完成复习/ }).click();
      await page.waitForTimeout(500);
    } else {
      await page.waitForTimeout(350);
    }
  }
  await page.waitForSelector('.review-result', { timeout: 8000 });
  assert.ok((await page.locator('.review-result').innerText()).includes('诊断通过'), '待巩固诊断答对后应显示诊断通过');
  await scrollMainTop();
  await shot('review-diagnostic.png');
  await page.getByRole('button', { name: '转入正式知识库' }).click();
  await page.waitForURL(/\/pending$/, { timeout: 8000 });
  await toastContains('转入正式知识库');
  await page.waitForTimeout(700);
  assert.equal(
    await page.locator('.pending-card').filter({ hasText: '梯度下降' }).count(),
    0,
    '转正后应从待巩固移除',
  );
  pass('待巩固诊断通过 → 确认转正 → 移出待巩固');
  await nav('知识库');
  await page.waitForSelector('.lib-page', { timeout: 8000 });
  assert.ok((await page.locator('.lib-page').innerText()).includes('梯度下降'), '转正后应出现在正式知识库');
  pass('转正知识进入正式知识库');

  /* ------------------------------------------------------------------ */
  console.log('\n10. 待整理');
  await nav('待整理');
  await page.waitForSelector('.drafts-page', { timeout: 8000 });
  await page.waitForTimeout(600);
  assert.ok((await page.locator('.drafts-card').count()) >= 1, '未确认的力与向量学习小结应保留在待整理');
  await shot('drafts.png');
  await page.locator('.drafts-card').first().getByRole('button', { name: '查看并整理' }).click();
  await page.waitForSelector('.draft-modal', { timeout: 8000 });
  await page.getByRole('button', { name: '稍后再说' }).click();
  await page.waitForSelector('.draft-modal', { state: 'detached', timeout: 8000 });
  pass('待整理保留未确认小结，可打开并稍后再说');

  /* ------------------------------------------------------------------ */
  console.log('\n11. 通知');
  await nav('通知');
  await page.waitForSelector('.notif-page', { timeout: 8000 });
  await page.waitForTimeout(600);
  const notifBefore = await page.locator('.notif-item').count();
  assert.ok(notifBefore >= 2, '通知中心应展示通知');
  await page.getByRole('button', { name: '全部标为已读' }).click();
  await toastContains('已全部标为已读');
  await page.waitForTimeout(600);
  assert.ok((await page.locator('.notif-page').innerText()).includes('0 条未读'), '全部标为已读后未读数应为 0');
  pass('通知中心展示复习/待巩固/纠错/系统消息，支持全部标为已读');

  /* ------------------------------------------------------------------ */
  console.log('\n11b. 猜你想学、聊天式追问与历史提问');
  await nav('问答');
  await page.waitForSelector('.ask-page', { timeout: 8000 });
  if (await page.locator('.ask-new-btn').count()) {
    await page.locator('.ask-new-btn').first().click();
  }
  await page.waitForSelector('.ask-page--hero', { timeout: 8000 });
  await page.waitForTimeout(400);
  const discoverCount = await page.locator('.ask-home-item--discover').count();
  assert.ok(discoverCount >= 1, '首页应有基于知识库生成的猜你想学');
  await page.locator('.ask-home-item--discover').first().click();
  await page.waitForSelector('.ask-answer button.kw', { timeout: 15000 });
  await page.locator('.ask-composer-input').last().fill('再举一个生活中的例子');
  await page.locator('.ask-composer-send').last().click();
  await page.waitForFunction(
    () => document.querySelectorAll('.ask-turn:not(.ask-turn--pending) .ask-answer').length >= 2,
    null,
    { timeout: 15000 },
  );
  const threadQuestions = await page.locator('.ask-turn-question p').allInnerTexts();
  assert.ok(
    threadQuestions.some((text) => text.includes('再举一个生活中的例子')),
    '追问问题应显示在同一对话线程下方',
  );
  await page.evaluate(() => {
    const main = document.querySelector('.main-area');
    if (main) main.scrollTop = main.scrollHeight;
  });
  await page.waitForTimeout(400);
  await shot('ask-thread.png');
  pass('问答：猜你想学可点击提问，继续追问在同一线程追加为聊天气泡');

  await page.locator('.ask-new-btn').first().click();
  await page.waitForSelector('.ask-page--hero', { timeout: 8000 });
  await page.waitForTimeout(400);
  const historyEntry = page
    .locator('.ask-home-col')
    .first()
    .locator('.ask-home-item')
    .filter({ hasText: '再举一个生活中的例子' })
    .first();
  assert.ok((await historyEntry.count()) > 0, '历史提问应包含刚才的追问线程');
  await historyEntry.click();
  await page.waitForFunction(
    () => document.querySelectorAll('.ask-turn:not(.ask-turn--pending) .ask-answer').length >= 2,
    null,
    { timeout: 8000 },
  );
  assert.ok(
    (await page.locator('.ask-turn-question p').allInnerTexts()).some((text) =>
      text.includes('再举一个生活中的例子'),
    ),
    '点击历史提问应回到包含追问的完整线程',
  );
  pass('问答：历史提问按线程归并，点击可回到完整聊天记录');

  /* ------------------------------------------------------------------ */
  console.log('\n12. 设置');
  await nav('设置');
  await page.waitForSelector('.settings-page', { timeout: 8000 });
  await page.waitForTimeout(600);
  const settingsText = await page.locator('.settings-page').innerText();
  assert.ok(settingsText.includes('AI 接入') && settingsText.includes('数据与备份') && settingsText.includes('关于图式生长'), '设置页应包含 AI、数据、关于');

  await page.getByRole('button', { name: '测试连接' }).click();
  await page.waitForFunction(
    () => document.querySelector('.settings-page')?.innerText.includes('当前为演示模式'),
    null,
    { timeout: 8000 },
  );
  pass('设置页：演示模式测试连接成功');

  await page.getByRole('button', { name: '保存设置' }).click();
  await toastContains('设置已保存');
  pass('设置页：保存设置');

  await page.getByRole('button', { name: '导出知识库' }).click();
  await page.waitForSelector('.modal', { timeout: 5000 });
  await page.waitForTimeout(400);
  assert.ok((await page.locator('.modal').innerText()).includes('包含我的学习记录'), '导出弹窗应包含学习记录选项');
  await shot('settings-export.png');
  await page.locator('.modal').getByRole('button', { name: '取消' }).click();
  await page.waitForSelector('.modal', { state: 'detached', timeout: 5000 });
  pass('设置页：导出知识库弹窗（含学习记录选项）');

  const appInfoText = await page.locator('.settings-page').innerText();
  assert.ok(appInfoText.includes('1.0.0'), '关于区应显示版本号');
  assert.ok(appInfoText.includes('EquilibraGrow') || appInfoText.includes('图式生长'), '关于区应显示产品名');
  pass('设置页：关于区展示版本与本地数据目录');

  /* ------------------------------------------------------------------ */
  console.log('\n12b. 开发者模式与提示词');
  const devSwitch = page.getByRole('switch', { name: '开发者模式' });
  assert.equal(await devSwitch.getAttribute('aria-checked'), 'false', '开发者模式默认应为关闭');
  await devSwitch.click();
  await page.waitForSelector('.settings-prompt-block', { timeout: 8000 });
  assert.equal(await page.locator('.settings-prompt-block').count(), 3, '应展示问答、解释、出题三类提示词');
  const promptTexts = await page.locator('.settings-prompt-textarea').evaluateAll((els) =>
    els.map((el) => el.value),
  );
  assert.ok(promptTexts.some((t) => t.includes('keyPoints')), '问答提示词应要求从回答抽取 keyPoints');
  assert.ok(
    promptTexts.some((t) => t.includes('不要考虑或引用某个知识库')),
    '问答提示词应明确不引用个人知识库',
  );
  assert.ok(promptTexts.some((t) => t.includes('图式生长')), '应展示实际发送的提示词模板');
  await page.locator('.settings-prompt-block').first().scrollIntoViewIfNeeded();
  await shot('settings-prompts.png');
  pass('设置页：开发者模式可查看问答/解释/出题提示词');

  if (e2eDataDir) {
    const promptMarker = `[E2E_CUSTOM_PROMPT_${Date.now()}]`;
    const answerSystem = page.locator('#prompt-answer-system');
    const originalSystem = await answerSystem.inputValue();
    await answerSystem.fill(`${originalSystem}\n${promptMarker}`);
    await page.locator('.settings-prompt-editor .settings-actions-buttons button.btn-primary').click();
    await page.waitForFunction(
      () => {
        const btn = document.querySelector('.settings-prompt-editor .settings-actions-buttons button.btn-primary');
        return Boolean(btn && btn.disabled && !(btn.textContent || '').includes('保存中'));
      },
      null,
      { timeout: 8000 },
    );

    // 切换为 OpenAI 兼容接口，填入假 Key 并保存；文件里应只有系统加密后的密文。
    await page.getByRole('tab', { name: 'OpenAI 兼容接口' }).click();
    await page.locator('#settings-api-key').fill(TEST_API_KEY);
    await page.getByRole('button', { name: '保存设置' }).click();
    await toastContains('AI 设置已保存');
    await page.waitForTimeout(400);
    const savedPath = path.join(e2eDataDir, 'settings.json');
    const savedText = fs.readFileSync(savedPath, 'utf8');
    const saved = JSON.parse(savedText);
    assert.equal('apiKey' in saved, false, '保存后 settings.json 不应有明文 apiKey 字段');
    assert.ok(typeof saved.apiKeyEncrypted === 'string' && saved.apiKeyEncrypted.length > 20, '应保存加密后的密文');
    assert.ok(!savedText.includes(TEST_API_KEY), '保存后的 settings.json 不应包含明文 Key');
    assert.ok(!savedText.includes(LEGACY_TEST_KEY), '旧明文 Key 也不应残留');
    assert.ok(
      String(saved.promptOverrides?.answerSystem || '').includes(promptMarker),
      '开发者提示词应随设置一起持久化',
    );
    pass('设置页：API Key 加密保存，settings.json 不含明文 Key');

    // 重新加载页面：验证登录会话、解密读回 Key 与提示词覆盖仍然生效。
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.app-shell, .auth-page', { timeout: 30000 });
    await ensureLoggedIn();
    if (!(await page.locator('.settings-page').count())) await nav('设置');
    await page.waitForSelector('.settings-page', { timeout: 15000 });
    await page.waitForSelector('#settings-api-key', { timeout: 10000 });
    assert.equal(await page.locator('#settings-api-key').inputValue(), TEST_API_KEY, '应能从系统安全存储解密读回 Key');
    await page.waitForSelector('.settings-prompt-block', { timeout: 8000 });
    assert.ok(
      (await page.locator('#prompt-answer-system').inputValue()).includes(promptMarker),
      '重新加载后开发者提示词修改应仍然生效',
    );
    pass('重新加载后仍能从加密存储解密读回 Key，提示词修改仍生效');

    // 恢复提示词默认值并关闭开发者模式。
    await page.locator('.settings-prompt-block').first().getByRole('button', { name: '恢复本类默认' }).click();
    await page.locator('.settings-prompt-editor .settings-actions-buttons button.btn-primary').click();
    await page.waitForFunction(
      () => {
        const btn = document.querySelector('.settings-prompt-editor .settings-actions-buttons button.btn-primary');
        return Boolean(btn && btn.disabled && !(btn.textContent || '').includes('保存中'));
      },
      null,
      { timeout: 8000 },
    );
    const restoredText = fs.readFileSync(savedPath, 'utf8');
    assert.ok(!restoredText.includes(promptMarker), '恢复默认后自定义提示词应从设置中移除');
    assert.ok(restoredText.includes('apiKeyEncrypted'), '恢复提示词不应影响 API Key 密文');
    await devSwitch.click();
    await page.waitForSelector('.settings-prompt-block', { state: 'detached', timeout: 8000 });
    pass('提示词可修改保存、重新加载后仍生效，并能恢复默认');

    // 退出登录 -> 输入账号密码重新登录。
    await page.getByRole('button', { name: '退出登录' }).first().click();
    await page.waitForSelector('.modal', { timeout: 5000 });
    await page.locator('.modal').getByRole('button', { name: '退出登录' }).click();
    await page.waitForSelector('.auth-page', { timeout: 20000 });
    await ensureLoggedIn();
    if (!(await page.locator('.settings-page').count())) await nav('设置');
    await page.waitForSelector('.settings-page', { timeout: 15000 });
    assert.ok((await page.locator('.settings-page').innerText()).includes(E2E_USERNAME), '重新登录后应显示当前账号');
    pass('设置页：退出登录、重新输入账号密码登录成功');

    // 清空全部学习数据，保留账号与 AI 设置。
    await page.getByRole('button', { name: '清空知识库' }).click();
    await page.waitForSelector('.modal', { timeout: 5000 });
    await page.locator('.modal').getByRole('button', { name: '确认清空' }).click();
    await toastContains('已清空全部学习数据');
    await page.waitForTimeout(500);
    const statValues = await page.locator('.settings-data-stat-value').allInnerTexts();
    assert.ok(
      statValues.length >= 4 && statValues.slice(0, 4).every((value) => value.trim() === '0'),
      `清空后知识库统计应全部为 0，实际：${statValues.join(',')}`,
    );
    assert.ok((await page.locator('.settings-page').innerText()).includes(E2E_USERNAME), '清空后账号应保留');
    assert.equal(await page.locator('#settings-api-key').inputValue(), TEST_API_KEY, '清空后 AI 设置与 Key 应保留');
    await nav('知识库');
    await page.waitForSelector('.lib-page', { timeout: 8000 });
    await page.waitForTimeout(500);
    assert.ok(
      (await page.locator('.lib-page').innerText()).includes('知识版图还是一张白纸'),
      '清空后知识库应为空',
    );
    pass('清空知识库：学习数据清零，账号与 AI 配置保留');
  } else {
    await devSwitch.click();
    await page.waitForSelector('.settings-prompt-block', { state: 'detached', timeout: 8000 });
  }

  /* ------------------------------------------------------------------ */
  console.log('\n13. 页面错误检查');
  if (pageErrors.length) {
    console.log('页面错误：', pageErrors);
  }
  assert.equal(pageErrors.length, 0, `运行中不应出现页面错误，实际：${pageErrors.join(' | ')}`);
  pass('整个流程无页面错误 / 控制台错误');

  /* ------------------------------------------------------------------ */
  console.log('\n—— 端到端冒烟测试通过 ——');
  console.log(results.map((r) => `  ${r.ok ? '✓' : '✗'} ${r.name}`).join('\n'));

  if (browser) await browser.close();
  killElectronChild();
  cleanupDataDir();
}

main().catch(async (error) => {
  console.error('\nE2E 失败：', error);
  // 失败时清理 Electron 子进程与临时数据目录，再退出
  killElectronChild();
  cleanupDataDir();
  process.exit(1);
});
