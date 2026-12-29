import { beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createSeedState } from '../src/data/seed';
import { ask } from '../src/ai/service';
import {
  DEFAULT_PROMPTS,
  buildAnswerMessages,
  buildExplainMessages,
  buildQuizMessages,
  resetPromptOverride,
} from '../src/ai/prompts';
import { buildDiscoverQuestions } from '../src/lib/discover';
import { DEFAULT_SETTINGS, useAppStore } from '../src/store';

const require = createRequire(import.meta.url);
const { createLocalAccountService } = require('../electron/accounts.cjs') as {
  createLocalAccountService: (options: { filePath: string }) => {
    register: (input: { username: string; password: string; remember?: boolean }) => {
      ok: boolean;
      account?: { id: string; username: string; createdAt: string };
      error?: string;
    };
    login: (input: { username: string; password: string; remember?: boolean }) => {
      ok: boolean;
      account?: { id: string; username: string; createdAt: string };
      error?: string;
    };
    logout: () => { ok: boolean };
    getSession: () => {
      authenticated: boolean;
      hasAccount: boolean;
      account?: { id: string; username: string; createdAt: string };
      mode: string;
    };
  };
};

function freshState(now = new Date('2026-12-29T09:50:00+08:00')) {
  return createSeedState(now);
}

function resetStore() {
  useAppStore.setState({
    kb: freshState(),
    settings: { ...DEFAULT_SETTINGS, mode: 'mock', userName: '学习者' },
    hydrated: true,
    ui: { draftModalId: null, activeSessionId: null, activeDraftId: null, exploreStack: [], toast: null },
  });
}

beforeEach(() => {
  resetStore();
});

describe('AI 提示词与要点抽取', () => {
  it('默认问答与解释提示词不注入个人知识库，并要求从回答中抽取 keyPoints', () => {
    const settings = { ...DEFAULT_SETTINGS, mode: 'openai' as const };
    const messages = buildAnswerMessages('测试问题：为什么天空是蓝色？', settings);
    expect(messages[0].role).toBe('system');
    expect(messages[0].content).toContain('图式生长');
    expect(messages[1].content).toContain('为什么天空是蓝色');
    expect(messages[1].content).not.toContain('极限');
    expect(messages[1].content).not.toContain('导数');
    expect(DEFAULT_PROMPTS.answer.user).toContain('keyPoints');
    expect(DEFAULT_PROMPTS.answer.user).toContain('从回答中抽取');

    const explainMessages = buildExplainMessages(
      '熵',
      { depth: 0, stack: ['热力学'], plain: false },
      settings,
    );
    expect(explainMessages[1].content).toContain('熵');
    expect(explainMessages[1].content).toContain('热力学');
    expect(explainMessages[1].content).not.toContain('极限');
    expect(explainMessages[1].content).not.toContain('刻画的是「无限靠近」的趋势');
    expect(explainMessages[1].content).not.toContain('当前个人知识库');
  });

  it('开发者自定义提示词覆盖默认模板，变量会按实际内容渲染', () => {
    const settings = {
      ...DEFAULT_SETTINGS,
      promptOverrides: {
        answerSystem: '自定义系统提示词',
        answerUser: '请回答：{{question}}',
        quizUser: '只为「{{nodeName}}」出题：{{nodeSummary}}',
      },
    };
    const answer = buildAnswerMessages('什么是熵？', settings);
    expect(answer[0].content).toBe('自定义系统提示词');
    expect(answer[1].content).toBe('请回答：什么是熵？');

    const node = freshState().nodes[0];
    const quiz = buildQuizMessages(node, settings);
    expect(quiz[1].content).toContain(`只为「${node.name}」出题`);
    expect(quiz[1].content).not.toContain('[[');
    expect(quiz[1].content).not.toContain('{{nodeSummary}}');
  });

  it('恢复默认会移除对应覆盖项，其余覆盖保持不变', () => {
    const overrides = {
      answerSystem: '自定义 A',
      answerUser: '自定义 B',
      explainSystem: '自定义 C',
    };
    const once = resetPromptOverride(overrides, 'answer');
    expect(once).toEqual({ explainSystem: '自定义 C' });
    const twice = resetPromptOverride(overrides, 'answer', 'system');
    expect(twice).toEqual({ answerUser: '自定义 B', explainSystem: '自定义 C' });
  });

  it('问答结果带要点；草稿节点来自要点且标记为尚未展开解释', async () => {
    const kb = freshState();
    const result = await ask('为什么学微积分之前要先理解极限？', kb);
    expect(result.session.keyPoints?.length).toBeGreaterThanOrEqual(2);
    expect(result.session.keyPoints?.[0].title).toBeTruthy();
    expect(result.session.keyPoints?.[0].detail).toBeTruthy();
    expect(result.draft.edges).toEqual([]);
    expect(result.draft.paths).toEqual([]);
    expect(result.draft.nodes.length).toBeGreaterThanOrEqual(1);
    expect(result.draft.nodes.every((node) => node.explained === false)).toBe(true);
    expect(result.draft.nodes.every((node) => node.summary.length > 0)).toBe(true);
  });
});

describe('猜你想学', () => {
  it('基于当前知识库生成候选，并避开已经问过的问题', () => {
    const kb = freshState();
    const list = buildDiscoverQuestions(kb, 4, new Date('2026-12-29T09:50:00+08:00'));
    expect(list).toHaveLength(4);
    expect(list.some((item) => kb.nodes.some((node) => item.question.includes(node.name)))).toBe(true);

    const askedQuestion = list[0].question;
    const withHistory = {
      ...kb,
      qaSessions: [
        {
          id: 'qa-test',
          question: askedQuestion,
          answer: '',
          keywords: [],
          summary: '',
          unresolved: [],
          createdAt: new Date().toISOString(),
          provider: 'mock' as const,
        },
      ],
    };
    const next = buildDiscoverQuestions(withHistory, 4, new Date('2026-12-29T09:50:00+08:00'));
    expect(next.some((item) => item.question === askedQuestion)).toBe(false);
  });

  it('知识库为空时退回内置示例问题，仍有可点的起点', () => {
    const list = buildDiscoverQuestions({ ...freshState(), nodes: [], qaSessions: [] }, 4);
    expect(list.length).toBe(4);
    expect(list.every((item) => item.question.length > 0)).toBe(true);
  });
});

describe('清空知识库', () => {
  it('清空全部学习数据，但保留账号显示名、AI 设置和提示词', async () => {
    const base = freshState();
    const result = await ask('为什么学微积分之前要先理解极限？', base);
    useAppStore.getState().createQAResult({ session: result.session, draft: result.draft });
    useAppStore.setState({
      settings: {
        ...DEFAULT_SETTINGS,
        userName: '小测',
        developerMode: true,
        promptOverrides: { answerSystem: '自定义提示词' },
      },
    });
    const createdAt = useAppStore.getState().kb.profile.createdAt;

    useAppStore.getState().clearKnowledgeBase();
    const state = useAppStore.getState();
    expect(state.kb.domains).toEqual([]);
    expect(state.kb.nodes).toEqual([]);
    expect(state.kb.edges).toEqual([]);
    expect(state.kb.paths).toEqual([]);
    expect(state.kb.drafts).toEqual([]);
    expect(state.kb.qaSessions).toEqual([]);
    expect(state.kb.notifications).toEqual([]);
    expect(state.kb.corrections).toEqual([]);
    expect(state.kb.reviewLogs).toEqual([]);
    expect(state.kb.profile.name).toBe('小测');
    expect(state.kb.profile.createdAt).toBe(createdAt);
    expect(state.ui.activeSessionId).toBeNull();
    expect(state.ui.activeDraftId).toBeNull();
    expect(state.ui.exploreStack).toEqual([]);
    expect(state.settings.developerMode).toBe(true);
    expect(state.settings.promptOverrides.answerSystem).toBe('自定义提示词');
  });
});

describe('本地账号适配层', () => {
  it('注册、哈希保存、记住登录、退出与重新登录', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'equilibragrow-accounts-'));
    const filePath = path.join(dir, 'account.json');
    try {
      const service = createLocalAccountService({ filePath });
      expect(service.getSession()).toMatchObject({ authenticated: false, hasAccount: false, mode: 'local' });

      const registered = service.register({ username: '测试学习者', password: 'local-secret-123', remember: true });
      expect(registered.ok).toBe(true);
      expect(registered.account?.username).toBe('测试学习者');
      const raw = fs.readFileSync(filePath, 'utf8');
      expect(raw).not.toContain('local-secret-123');
      const stored = JSON.parse(raw);
      expect(stored.account.passwordHash).toMatch(/^[0-9a-f]{128}$/);
      expect(stored.account.salt).toHaveLength(32);
      expect(stored.session.remembered).toBe(true);
      expect(service.getSession().authenticated).toBe(true);

      // 重新创建服务模拟应用重启：勾选记住登录时仍保持登录。
      const restarted = createLocalAccountService({ filePath });
      expect(restarted.getSession().authenticated).toBe(true);
      restarted.logout();
      expect(restarted.getSession().authenticated).toBe(false);
      expect(restarted.login({ username: '测试学习者', password: 'wrong-password', remember: false }).ok).toBe(false);
      expect(restarted.login({ username: '测试学习者', password: 'local-secret-123', remember: false }).ok).toBe(true);
      expect(restarted.getSession().authenticated).toBe(true);

      // 未勾选记住登录只保留在当前进程，重启后需要重新输入密码。
      const nextLaunch = createLocalAccountService({ filePath });
      expect(nextLaunch.getSession()).toMatchObject({ authenticated: false, hasAccount: true });
      expect(nextLaunch.login({ username: '测试学习者', password: 'local-secret-123', remember: true }).ok).toBe(true);
      expect(nextLaunch.register({ username: '另一个账号', password: 'another-secret' }).ok).toBe(false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
