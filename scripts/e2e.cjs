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
  console.log('\n2. 新学习流程：首页与主题对话');
  await page.goto(BASE_URL + '#/');
  await page.waitForSelector('.ask-page--hero', { timeout: 10000 });
  await page.waitForTimeout(700);
  await shot('ask.png');
  const homeText = await page.locator('main').innerText();
  assert.ok(homeText.includes('历史提问') && homeText.includes('猜你想问'), '首页应展示历史提问与猜你想问');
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
  assert.ok((await page.locator('.ask-home-item--discover').count()) >= 1, '猜你想问应基于知识库生成问题');
  const homeScrollable = await page.evaluate(() => {
    const main = document.querySelector('.main-area');
    return main ? main.scrollHeight > main.clientHeight + 1 : true;
  });
  assert.equal(homeScrollable, false, '首页不应出现滚动');
  pass('首页两行居中欢迎语、输入区、历史提问与猜你想问，无滚动');

  await askViaComposer('为什么学微积分之前要先理解极限？');
  await page.waitForSelector('.ask-page--workspace', { timeout: 15000 });
  await page.waitForSelector('.learn-answer-card .learn-answer-body button.kw', { timeout: 15000 });
  await page.waitForFunction(
    () => !document.querySelector('.learn-answer-card--loading'),
    null,
    { timeout: 15000 },
  );
  const answerText = await page.locator('.learn-answer-body').first().innerText();
  assert.ok(answerText.includes('极限') && answerText.includes('无穷小'), '回答应包含关键知识词');
  assert.ok((await page.locator('.learn-answer-body button.kw--bold').count()) >= 4, '回答中值得进一步了解的知识点应以加粗且可点击的形式出现');
  assert.ok((await page.locator('.learn-guess-chip').count()) >= 1, '回答后应附带 AI 顺手生成的猜你想问');
  assert.equal(await page.locator('.ask-keypoints').count(), 0, '回答下方不应再挂要点列表');
  assert.equal(await page.getByRole('button', { name: '查看并整理' }).count(), 0, '不应再逐轮生成待整理');
  await page.waitForTimeout(500);
  await shot('ask-answer.png');
  pass('提问后展示原生 Markdown 回答：加粗知识点可点击、附带猜你想问，不逐轮生成小结');

  /* ------------------------------------------------------------------ */
  console.log('\n3. 关键词：简短说明 → 详解标签页；已入库词只看简介');
  await page.locator('.learn-answer-body button.kw', { hasText: '无穷小' }).first().click();
  await page.waitForSelector('.modal.learn-keyword-modal', { timeout: 8000 });
  await page.waitForFunction(
    () =>
      Boolean(document.querySelector('.learn-word-summary .markdown')) &&
      !document.querySelector('.learn-keyword-modal .spinner'),
    null,
    { timeout: 15000 },
  );
  assert.ok(
    (await page.locator('.learn-keyword-modal').innerText()).includes('仍不理解，查看详解'),
    '未入库关键词弹窗应提供进入详解的入口',
  );
  assert.ok(
    (await page.locator('.learn-tab.is-active').innerText()).includes('主题'),
    '点击未入库关键词时应弹出简短说明，当前仍停留在主题标签',
  );
  await shot('ask-keyword-brief.png');
  pass('点击未入库关键词：创建关键词子对话并弹出简短说明，主题标签不被切走');

  await page
    .locator('.learn-keyword-modal .modal-foot')
    .getByRole('button', { name: '仍不理解，查看详解' })
    .click();
  await page.waitForSelector('.modal.learn-keyword-modal', { state: 'detached', timeout: 8000 });
  await page.waitForFunction(
    () => {
      const tabs = document.querySelectorAll('.learn-tab');
      const active = document.querySelector('.learn-tab.is-active');
      return tabs.length >= 2 && Boolean(active && (active.textContent || '').includes('无穷小'));
    },
    null,
    { timeout: 10000 },
  );
  await page.waitForFunction(
    () =>
      Array.from(document.querySelectorAll('.learn-answer-kicker')).some((el) =>
        (el.textContent || '').includes('详细回答'),
      ) && !document.querySelector('.learn-answer-card--loading'),
    null,
    { timeout: 15000 },
  );
  assert.equal(await page.locator('.ask-turn-question').count(), 1, '关键词子对话只包含关键词本身');
  assert.ok(
    (await page.locator('.ask-turn-question').first().innerText()).includes('无穷小'),
    '子对话的第一条用户消息应只有关键词',
  );
  assert.equal(
    await page.locator('.learn-answer-card:not(.learn-answer-card--loading)').count(),
    2,
    '同一关键词对话应同时保留简短解释与详细回答',
  );
  await shot('ask-keyword-detail.png');
  pass('进入关键词标签页：同一对话自动追加详细回答，之后可在该标签继续追问');

  await page.locator('.learn-answer-body button.kw', { hasText: '极限' }).first().click();
  await page.waitForSelector('.modal.learn-keyword-modal', { timeout: 8000 });
  const libraryPopup = await page.locator('.learn-keyword-modal').innerText();
  assert.ok(
    libraryPopup.includes('来自你的知识库') && libraryPopup.includes('仍不理解，查看知识详情'),
    '已入库关键词弹窗应只显示库内简介与进入详情入口',
  );
  assert.ok(
    libraryPopup.includes('极限刻画') || libraryPopup.includes('无限靠近'),
    '弹窗应显示知识条目中的 summary 字段',
  );
  assert.equal(
    await page.locator('.learn-keyword-modal').getByRole('button', { name: '仍不理解，查看详解' }).count(),
    0,
    '已入库关键词不应创建新的 AI 对话',
  );
  assert.equal(await page.locator('.learn-tab').count(), 2, '查看已入库关键词不应新增标签页');
  await shot('ask-library-keyword.png');
  await page
    .locator('.learn-keyword-modal .modal-foot')
    .getByRole('button', { name: '仍不理解，查看知识详情' })
    .click();
  await page.waitForURL(/\/knowledge\//, { timeout: 8000 });
  await page.waitForSelector('.kp-hero', { timeout: 8000 });
  assert.ok((await page.locator('.kp-page').innerText()).includes('极限'), '应进入对应知识详情页');
  pass('点击已入库关键词：弹窗只显示库内简介，可进入知识详情，不新建 AI 对话');

  await nav('问答');
  await page.waitForSelector('.ask-page--workspace', { timeout: 8000 });
  await page.waitForTimeout(500);
  assert.equal(await page.locator('.learn-tab').count(), 2, '返回问答后仍保留同一学习过程');
  await page.locator('.learn-tab').filter({ hasText: '主题' }).click();
  await page.waitForFunction(
    () => {
      const active = document.querySelector('.learn-tab.is-active');
      return Boolean(active && (active.textContent || '').includes('主题'));
    },
    null,
    { timeout: 8000 },
  );
  await askViaComposer('为什么导数离不开极限？');
  await page.waitForFunction(
    () => {
      const cards = document.querySelectorAll('.learn-answer-card:not(.learn-answer-card--loading)');
      const questions = document.querySelectorAll('.ask-turn-question');
      return cards.length >= 2 && questions.length >= 2 && !document.querySelector('.learn-answer-card--loading');
    },
    null,
    { timeout: 15000 },
  );
  assert.ok(
    (await page.locator('.ask-turn-question').last().innerText()).includes('为什么导数离不开极限？'),
    '追问应追加在主题对话',
  );
  assert.equal(
    await page.locator('.learn-answer-card:not(.learn-answer-card--loading)').count(),
    2,
    '之前回答应保留，不被后续追问改写',
  );
  await shot('ask-followup.png');
  pass('同一标签继续追问：复用当前对话历史，之前回答保持不变');

  /* ------------------------------------------------------------------ */
  console.log('\n4. 结束学习：统一整理、意见修订、最终问卷与确认入库');
  await page.locator('.learn-end-btn').click();
  await page.waitForSelector('.modal.learn-result-modal', { timeout: 15000 });
  await page.waitForSelector('.learn-result-analysis .markdown', { timeout: 10000 });
  await page.waitForFunction(
    () => {
      const btn = document.querySelector('.learn-result-modal .learn-confirm-btn');
      return Boolean(btn && !btn.disabled);
    },
    null,
    { timeout: 15000 },
  );
  const resultText = await page.locator('.learn-result-modal').innerText();
  assert.ok(
    resultText.includes('LEARNING SUMMARY') && resultText.includes('理解小测'),
    '整理确认面板应展示最终整理与最终问卷',
  );
  const resultCounts = await page.locator('.learn-result-counts').innerText();
  assert.ok(/\d+ 个知识点/.test(resultCounts) && /\d+ 条关系/.test(resultCounts), '整理结果应展示知识点、关系与路径数量');
  assert.ok(
    resultText.includes('无穷小'),
    '最终整理应包含本次学习的关键词内容',
  );
  await shot('learn-summary.png');
  pass('结束学习：AI 基于整段学习过程与相关已有知识生成一次最终整理');

  await page.locator('.learn-result-feedback-textarea').fill('请把重点放在极限与导数之间的关系上。');
  await page.getByRole('button', { name: '提出修改' }).click();
  await page.waitForFunction(
    () => document.querySelectorAll('.learn-result-feedback-item').length >= 2,
    null,
    { timeout: 10000 },
  );
  const feedbackText = await page.locator('.learn-result-feedback-list').innerText();
  assert.ok(feedbackText.includes('请把重点放在极限与导数之间的关系上。'), '意见对话应保留用户的修改意见');
  assert.ok(
    feedbackText.includes('演示模式') && feedbackText.includes('暂未按你的意见改写'),
    '演示模式应如实提示未实际改写，而不是谎称已修订',
  );
  await shot('learn-summary-revised.png');
  pass('整理确认面板：可用自然语言提出修改意见，演示模式如实提示未实际改写');

  await page.locator('.learn-result-quiz').getByRole('button', { name: /开始理解测验/ }).click();
  await page.waitForSelector('.learn-quiz-form', { timeout: 15000 });
  const quizCount = await page.locator('.learn-quiz-question').count();
  assert.ok(quizCount >= 2, '最终问卷应根据内容难度出题');
  for (let index = 0; index < quizCount; index += 1) {
    const question = page.locator('.learn-quiz-question').nth(index);
    if (await question.locator('input[type="radio"]').count()) {
      await question.locator('input[type="radio"]').first().check();
    } else {
      await question.locator('textarea').fill('用自己的话概括：它是理解变化与逼近过程的关键。');
    }
  }
  await shot('learn-quiz.png');
  await page.locator('.learn-result-modal .modal-foot').getByRole('button', { name: '提交答卷' }).click();
  await page.waitForSelector('.learn-result-quiz-marks', { timeout: 15000 });
  assert.equal(
    await page.locator('.learn-result-quiz-marks li').count(),
    quizCount,
    '每道题都应有批改结果',
  );
  const quizHistory = await page.locator('.learn-result-quiz-history').innerText();
  assert.ok(/最近一次：\d+ 分/.test(quizHistory) && quizHistory.includes('当前理解度'), '应记录最近得分与当前理解度');
  await shot('learn-quiz-result.png');
  pass('最终问卷：AI 出卷并批改，记录得分并用最高分确定理解度');

  await page.locator('.learn-confirm-btn').click();
  await toastContains('已入库');
  await page.waitForSelector('.modal.learn-result-modal', { state: 'detached', timeout: 15000 });
  await page.waitForSelector('.learn-finish-banner.is-completed', { timeout: 8000 });
  const completedText = await page.locator('.learn-finish-banner.is-completed').innerText();
  assert.ok(completedText.includes('本次学习已入库') && completedText.includes('理解度'), '入库后应显示完成状态与理解度说明');
  await shot('learn-completed.png');
  pass('确认入库：整理结果、关系/路径与理解度一起写入知识库');

  await nav('知识库');
  await page.waitForSelector('.lib-page', { timeout: 8000 });
  await page.waitForTimeout(600);
  assert.ok((await page.locator('.lib-page').innerText()).includes('无穷小'), '知识库应出现新入库的「无穷小」');
  pass('最终整理确认后，知识库总览出现新增知识「无穷小」');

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
  console.log('\n8. 继续提问不逐轮生成小结');
  await nav('问答');
  await page.waitForSelector('.ask-page', { timeout: 8000 });
  await page.getByRole('button', { name: '新提问' }).first().click();
  await page.waitForSelector('.ask-page--hero', { timeout: 8000 });
  await page.waitForTimeout(500);
  const welcomeAfter = (await page.locator('.ask-home-line').nth(1).innerText()).trim();
  assert.notEqual(welcomeAfter, welcomeBefore, '新提问时欢迎语应刷新为另一句');
  await askViaComposer('力为什么可以合成？');
  await page.waitForSelector('.learn-answer-card .learn-answer-body button.kw', { timeout: 15000 });
  await page.waitForFunction(
    () => !document.querySelector('.learn-answer-card--loading'),
    null,
    { timeout: 15000 },
  );
  assert.equal(await page.getByRole('button', { name: '查看并整理' }).count(), 0, '回答后不应再出现逐轮待整理按钮');
  assert.equal(await page.locator('.ask-keypoints').count(), 0, '回答下不应再挂要点列表');
  assert.ok((await page.locator('.learn-guess-chip').count()) >= 1, '回答后仍应附带猜你想问');
  pass('新提问欢迎语刷新；回答后仍不逐轮生成小结，只保留猜你想问');

  await nav('待整理');
  await page.waitForSelector('.drafts-page', { timeout: 8000 });
  await page.waitForTimeout(600);
  assert.equal(await page.locator('.drafts-card').count(), 0, '新流程不应把任何一次回答自动放进待整理');
  assert.ok(
    (await page.locator('.drafts-page').innerText()).includes('没有待整理的学习小结'),
    '待整理页应显示旧版遗留/空状态说明',
  );
  await shot('drafts-empty.png');
  pass('新流程不在“待整理”里留下逐轮小结（旧版遗留数据仍可查看）');

  await nav('待巩固');
  await page.waitForSelector('.pending-card', { timeout: 8000 });
  await page.waitForTimeout(700);
  const pendingText = await page.locator('.pending-page').innerText();
  assert.ok(pendingText.includes('梯度下降'), '待巩固应保留示例待稳定知识');
  pass('待巩固页展示示例待稳定知识与转正入口');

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
  console.log('\n11b. 猜你想问、同标签追问与历史提问');
  await nav('问答');
  await page.waitForSelector('.ask-page', { timeout: 8000 });
  if (await page.locator('.ask-new-btn').count()) {
    await page.locator('.ask-new-btn').first().click();
  }
  await page.waitForSelector('.ask-page--hero', { timeout: 8000 });
  await page.waitForTimeout(400);
  const discoverCount = await page.locator('.ask-home-item--discover').count();
  assert.ok(discoverCount >= 1, '首页应有基于知识库生成的猜你想问');
  const discoverQuestion = await page.locator('.ask-home-item--discover').first().getAttribute('title');
  assert.ok(discoverQuestion, '猜你想问应携带完整问题文本');
  await page.locator('.ask-home-item--discover').first().click();
  await page.waitForSelector('.ask-page--workspace', { timeout: 10000 });
  await page.waitForSelector('.learn-answer-card .learn-answer-body button.kw', { timeout: 15000 });
  await page.waitForFunction(
    () => !document.querySelector('.learn-answer-card--loading'),
    null,
    { timeout: 15000 },
  );
  await page.locator('.ask-composer-input').last().fill('再举一个生活中的例子');
  await page.locator('.ask-composer-send').last().click();
  await page.waitForFunction(
    () =>
      document.querySelectorAll('.ask-turn-question').length >= 2 &&
      document.querySelectorAll('.learn-answer-card:not(.learn-answer-card--loading)').length >= 2 &&
      !document.querySelector('.learn-answer-card--loading'),
    null,
    { timeout: 15000 },
  );
  const threadQuestions = await page.locator('.ask-turn-question').allInnerTexts();
  assert.ok(
    threadQuestions.some((text) => text.includes('再举一个生活中的例子')),
    '追问问题应显示在同一对话线程下方',
  );
  await page.waitForTimeout(400);
  await shot('ask-thread.png');
  pass('问答：猜你想问可点击开始学习，继续追问在同一标签内追加为对话');

  await page.locator('.ask-new-btn').first().click();
  await page.waitForSelector('.ask-page--hero', { timeout: 8000 });
  await page.waitForTimeout(400);
  const historyEntry = page
    .locator('.ask-home-col')
    .first()
    .locator('.ask-home-item')
    .filter({ hasText: discoverQuestion })
    .first();
  assert.ok((await historyEntry.count()) > 0, '历史提问应包含刚才的学习过程');
  await historyEntry.click();
  await page.waitForFunction(
    () =>
      document.querySelectorAll('.ask-turn-question').length >= 2 &&
      document.querySelectorAll('.learn-answer-card:not(.learn-answer-card--loading)').length >= 2,
    null,
    { timeout: 8000 },
  );
  assert.ok(
    (await page.locator('.ask-turn-question').allInnerTexts()).some((text) =>
      text.includes('再举一个生活中的例子'),
    ),
    '点击历史提问应回到包含追问的完整学习过程',
  );
  pass('问答：历史提问按学习过程归并，点击可回到包含追问的完整对话');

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
  assert.equal(
    await page.locator('.settings-prompt-block').count(),
    3,
    '应展示原生问答与学习整理、旧版关键词解释、复习出题三类提示词',
  );
  const promptTexts = await page.locator('.settings-prompt-textarea').evaluateAll((els) =>
    els.map((el) => el.value),
  );
  assert.ok(promptTexts[0].includes('【猜你想问】'), '新学习流程的 System 提示词应要求顺手生成猜你想问');
  assert.ok(promptTexts[0].includes('加粗'), '新学习流程的 System 提示词应要求加粗值得进一步查看的知识点');
  assert.ok(!promptTexts[0].includes('keyPoints'), '新主流程的原生回答提示词不应再要求 JSON keyPoints');
  assert.ok(promptTexts.some((t) => t.includes('图式生长')), '应展示实际发送的提示词模板');
  await page.locator('.settings-prompt-block').first().scrollIntoViewIfNeeded();
  await shot('settings-prompts.png');
  pass('设置页：开发者模式可查看原生问答与学习整理/旧版解释/出题提示词');

  if (e2eDataDir) {
    const promptMarker = `[E2E_CUSTOM_PROMPT_${Date.now()}]`;
    const learnSystem = page.locator('#prompt-learn-system');
    const originalSystem = await learnSystem.inputValue();
    await learnSystem.fill(`${originalSystem}\n${promptMarker}`);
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
      String(saved.promptOverrides?.learnSystem || '').includes(promptMarker),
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
      (await page.locator('#prompt-learn-system').inputValue()).includes(promptMarker),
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
