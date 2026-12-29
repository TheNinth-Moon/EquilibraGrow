import type {
  AnswerResult,
  AISettings,
  DraftNode,
  ExplanationResult,
  ExploreContext,
  KnowledgeBaseState,
  KeyPoint,
  KnowledgeNode,
  LearningDraft,
  ProviderKind,
  QASession,
  ReviewQuestion,
} from '../types';
import { findNodeByName, normalizeName } from '../lib/graph';
import { nowIso, uid } from '../lib/id';
import { useAppStore } from '../store';
import { mockAnswer, mockExplain, mockQuiz } from './mock';
import { realAnswer, realExplain, realQuiz, realTestConnection } from './real';

export interface AskServiceResult {
  session: QASession;
  draft: LearningDraft;
  provider: ProviderKind;
  fallbackNotice?: string;
}

function activeSettings(): AISettings {
  return useAppStore.getState().settings;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function uniqStrings(items: string[]): string[] {
  return [...new Set(items.map((s) => s.trim()).filter(Boolean))];
}

function sourceLabel(provider: ProviderKind, plain = false): string {
  if (provider === 'openai') return plain ? 'AI 生成 · OpenAI 兼容接口 · 通俗版' : 'AI 生成 · OpenAI 兼容接口';
  return plain ? 'AI 生成 · 演示模式 · 通俗版' : 'AI 生成 · 演示模式';
}

async function runMockExplain(
  keyword: string,
  kb: KnowledgeBaseState,
  ctx: ExploreContext,
): Promise<ExplanationResult> {
  const result = await mockExplain(keyword, kb, ctx);
  return {
    ...result,
    provider: 'mock',
    sources:
      result.sources && result.sources.length
        ? result.sources
        : [{ kind: 'ai', label: sourceLabel('mock', Boolean(ctx.plain)), note: '演示模式使用内置示例内容' }],
  };
}

async function runExplainWithFallback(
  keyword: string,
  kb: KnowledgeBaseState,
  ctx: ExploreContext,
  settings: AISettings,
): Promise<ExplanationResult> {
  if (settings.mode === 'openai') {
    try {
      const result = await realExplain(keyword, ctx, settings);
      return {
        ...result,
        provider: 'openai',
        sources:
          result.sources && result.sources.length
            ? result.sources
            : [{ kind: 'ai', label: sourceLabel('openai', Boolean(ctx.plain)) }],
      };
    } catch (error) {
      if (!settings.fallbackToMock) throw error;
      const fallback = await runMockExplain(keyword, kb, ctx);
      return {
        ...fallback,
        fallbackNotice: `真实 AI 调用失败（${errorMessage(error)}），这一页已使用演示模式生成。`,
      };
    }
  }
  return runMockExplain(keyword, kb, ctx);
}

function normalizeKeyPoints(kb: KnowledgeBaseState, answer: AnswerResult): KeyPoint[] {
  const fromAnswer = (answer.keyPoints ?? [])
    .map((point) => ({
      title: String(point.title ?? '').trim(),
      detail: String(point.detail ?? '').trim(),
      domain: point.domain?.trim() || undefined,
    }))
    .filter((point) => point.title && point.detail)
    .slice(0, 6);
  if (fromAnswer.length) return fromAnswer;

  // 兼容尚未返回 keyPoints 的回答（例如旧演示数据）：退回到从关键词中提取候选要点。
  return uniqStrings(answer.keywords)
    .slice(0, 4)
    .map((keyword) => {
      const existing = findNodeByName(kb, keyword);
      const domain = existing
        ? kb.domains.find((d) => d.id === existing.domainId)?.name
        : undefined;
      return {
        title: keyword,
        detail: existing
          ? existing.summary.replace(/\[\[|\]\]/g, '').slice(0, 180)
          : (answer.summary || '本次回答中的一个要点').slice(0, 180),
        domain,
      };
    })
    .filter((point) => point.title && point.detail);
}

function buildDraftFromAnswer(
  kb: KnowledgeBaseState,
  input: {
    question: string;
    answer: AnswerResult;
    provider: ProviderKind;
    fallbackNotice?: string;
  },
): { session: QASession; draft: LearningDraft } {
  const now = nowIso();
  const sessionId = uid('qa');
  const draftId = uid('draft');
  const keywords = uniqStrings(input.answer.keywords).slice(0, 8);
  const keyPoints = normalizeKeyPoints(kb, input.answer);

  const nodes: DraftNode[] = [];
  const touchedNames: string[] = [];
  const seenNodes = new Set<string>();

  for (const keyword of keywords) {
    const existing = findNodeByName(kb, keyword);
    if (existing) touchedNames.push(existing.name);
  }

  for (const point of keyPoints) {
    const existing = findNodeByName(kb, point.title);
    if (existing) {
      touchedNames.push(existing.name);
      continue;
    }
    const norm = normalizeName(point.title);
    if (!norm || seenNodes.has(norm)) continue;
    seenNodes.add(norm);
    nodes.push({
      tempId: uid('dn'),
      name: point.title,
      aliases: [],
      summary: point.detail,
      keywords: [point.title],
      tags: point.domain ? [point.domain] : [],
      domainName: point.domain || '问答要点',
      sources: [{ kind: 'ai', label: sourceLabel(input.provider), note: '由回答要点抽取' }],
      existingId: null,
      explained: false,
      selected: true,
      updateExisting: false,
    });
  }

  const titleText = input.question.length > 60 ? `${input.question.slice(0, 60)}…` : input.question;
  const draft: LearningDraft = {
    id: draftId,
    sessionId,
    title: titleText,
    source: 'qa',
    createdAt: now,
    updatedAt: now,
    status: 'pending',
    summary:
      input.answer.summary ||
      (nodes.length ? `这次学习新增了 ${nodes.length} 个知识点，可以查看并确认入库。` : '本次问答涉及的知识已经在你的知识库中。'),
    unresolved: input.answer.unresolved ?? [],
    touchedNames: uniqStrings(touchedNames),
    nodes,
    edges: [],
    paths: [],
  };
  const session: QASession = {
    id: sessionId,
    question: input.question,
    answer: input.answer.answer,
    keywords,
    keyPoints,
    summary: draft.summary,
    unresolved: input.answer.unresolved ?? [],
    followUps: input.answer.followUps ?? [],
    createdAt: now,
    draftId,
    provider: input.provider,
    fallbackNotice: input.fallbackNotice,
  };
  return { session, draft };
}

/**
 * 完整问答：调用当前 Provider 生成直接回答，从回答中抽取要点并组装待整理小结。
 * 不再预先生成关键词解释，也不把个人知识库内容写入提示词；
 * 用户点击关键词时，解释页会按需生成并在本地关联、追加到小结。
 */
export async function ask(question: string, kb: KnowledgeBaseState): Promise<AskServiceResult> {
  const q = question.trim();
  if (!q) throw new Error('请输入一个问题。');
  const settings = activeSettings();
  let used: ProviderKind = settings.mode === 'openai' ? 'openai' : 'mock';
  let fallbackNotice: string | undefined;
  let answer: AnswerResult;

  if (used === 'openai') {
    try {
      answer = await realAnswer(q, settings);
    } catch (error) {
      if (!settings.fallbackToMock) throw error;
      fallbackNotice = `真实 AI 调用失败（${errorMessage(error)}），本次回答已切换为演示模式。`;
      used = 'mock';
      answer = await mockAnswer(q, kb);
    }
  } else {
    answer = await mockAnswer(q, kb);
  }

  const { session, draft } = buildDraftFromAnswer(kb, {
    question: q,
    answer,
    provider: used,
    fallbackNotice,
  });
  return { session, draft, provider: used, fallbackNotice };
}

export async function explain(
  keyword: string,
  kb: KnowledgeBaseState,
  ctx: ExploreContext,
): Promise<ExplanationResult> {
  const name = keyword.trim();
  if (!name) throw new Error('缺少要解释的关键词。');
  const settings = activeSettings();
  const context: ExploreContext = {
    depth: ctx.depth,
    stack: ctx.stack,
    plain: Boolean(ctx.plain),
  };
  return runExplainWithFallback(name, kb, context, settings);
}

export async function quiz(node: KnowledgeNode, kb: KnowledgeBaseState): Promise<ReviewQuestion[]> {
  if (node.quiz && node.quiz.length) return node.quiz;
  const settings = activeSettings();
  if (settings.mode === 'openai') {
    try {
      const result = await realQuiz(node, settings);
      if (result.length) return result;
      throw new Error('AI 未返回题目');
    } catch (error) {
      if (!settings.fallbackToMock) throw error;
      return mockQuiz(node, kb);
    }
  }
  return mockQuiz(node, kb);
}

export async function testConnection(): Promise<{ ok: boolean; message: string }> {
  const settings = activeSettings();
  if (settings.mode === 'mock') {
    return {
      ok: true,
      message: '当前为演示模式：不需要联网，使用内置示例内容，可完整体验学习流程。',
    };
  }
  if (!settings.baseUrl.trim()) return { ok: false, message: '请先填写 API Base URL。' };
  if (!settings.model.trim()) return { ok: false, message: '请先填写模型名称。' };
  return realTestConnection(settings);
}
