import type {
  AnswerResult,
  AISettings,
  DraftEdge,
  DraftNode,
  DraftPath,
  ExplanationResult,
  ExploreContext,
  KnowledgeBaseState,
  LearningDraft,
  ProviderKind,
  QASession,
  ReviewQuestion,
  KnowledgeNode,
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
      const result = await realExplain(keyword, kb, ctx, settings);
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

function domainNameFor(
  kb: KnowledgeBaseState,
  explanation: ExplanationResult,
  existingKeywords: KnowledgeNode[],
): string {
  if (explanation.domainName && explanation.domainName.trim()) return explanation.domainName.trim();
  const prereqNode = explanation.prerequisites.map((p) => findNodeByName(kb, p.name)).find(Boolean);
  if (prereqNode) {
    const domain = kb.domains.find((d) => d.id === prereqNode.domainId);
    if (domain) return domain.name;
  }
  const keywordNode = existingKeywords.find(
    (n) => normalizeName(n.name) === normalizeName(explanation.name),
  );
  if (keywordNode) {
    const domain = kb.domains.find((d) => d.id === keywordNode.domainId);
    if (domain) return domain.name;
  }
  const firstExisting = existingKeywords[0];
  if (firstExisting) {
    const domain = kb.domains.find((d) => d.id === firstExisting.domainId);
    if (domain) return domain.name;
  }
  return '我的知识';
}

function buildDraftFromAnswer(
  kb: KnowledgeBaseState,
  input: {
    question: string;
    answer: AnswerResult;
    explanations: ExplanationResult[];
    provider: ProviderKind;
    fallbackNotice?: string;
  },
): { session: QASession; draft: LearningDraft } {
  const now = nowIso();
  const sessionId = uid('qa');
  const draftId = uid('draft');
  const keywords = uniqStrings(input.answer.keywords).slice(0, 8);
  const existingKeywords = keywords
    .map((k) => findNodeByName(kb, k))
    .filter((n): n is KnowledgeNode => Boolean(n));

  const nodes: DraftNode[] = [];
  const edges: DraftEdge[] = [];
  const paths: DraftPath[] = [];
  const touchedNames: string[] = existingKeywords.map((n) => n.name);
  const seenNodes = new Set<string>();
  const seenEdges = new Set<string>();
  const seenPaths = new Set<string>();

  for (const exp of input.explanations) {
    const existing = findNodeByName(kb, exp.name);
    const norm = normalizeName(exp.name);
    if (existing) {
      touchedNames.push(existing.name);
      continue;
    }
    if (seenNodes.has(norm)) continue;
    seenNodes.add(norm);
    const domainName = domainNameFor(kb, exp, existingKeywords);
    const sources =
      exp.sources && exp.sources.length
        ? exp.sources
        : [{ kind: 'ai' as const, label: sourceLabel(exp.provider ?? input.provider) }];
    nodes.push({
      tempId: uid('dn'),
      name: exp.name,
      aliases: exp.aliases ?? [],
      summary: exp.summary,
      plainSummary: exp.plainSummary,
      preface: exp.preface,
      keywords: uniqStrings(exp.keywords),
      tags: exp.tags ?? [],
      domainName,
      sources,
      existingId: null,
      selected: true,
      updateExisting: false,
    });
    for (const p of exp.prerequisites) {
      if (normalizeName(p.name) === normalizeName(exp.name)) continue;
      const key = `${normalizeName(p.name)}->${norm}:${p.type}:${p.strength}`;
      if (seenEdges.has(key)) continue;
      seenEdges.add(key);
      edges.push({
        tempId: uid('de'),
        fromName: p.name,
        toName: exp.name,
        type: p.type,
        strength: p.strength,
        skippable: p.skippable,
        note: p.note,
        selected: true,
      });
      const pNode = findNodeByName(kb, p.name);
      if (pNode) touchedNames.push(pNode.name);
    }
    for (const p of exp.paths) {
      const key = `${norm}:${normalizeName(p.title)}`;
      if (seenPaths.has(key)) continue;
      seenPaths.add(key);
      paths.push({
        tempId: uid('dp'),
        targetName: exp.name,
        title: p.title,
        kind: p.kind,
        description: p.description,
        steps: p.steps.map((s) => ({ nodeName: s.nodeName, title: s.title, detail: s.detail })),
        estimatedMinutes: p.estimatedMinutes,
        recommended: p.recommended,
        selected: true,
      });
      for (const s of p.steps) {
        if (s.nodeName && findNodeByName(kb, s.nodeName)) {
          touchedNames.push(findNodeByName(kb, s.nodeName)!.name);
        }
      }
    }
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
    unresolved: input.answer.unresolved,
    touchedNames: uniqStrings(touchedNames),
    nodes,
    edges,
    paths,
  };
  const session: QASession = {
    id: sessionId,
    question: input.question,
    answer: input.answer.answer,
    keywords,
    summary: draft.summary,
    unresolved: input.answer.unresolved,
    followUps: input.answer.followUps ?? [],
    createdAt: now,
    draftId,
    provider: input.provider,
    fallbackNotice: input.fallbackNotice,
  };
  return { session, draft };
}

/**
 * 完整问答：调用当前 Provider 生成回答，并预先为“知识库里还没有的关键词”生成解释，
 * 组装成一份待整理的学习小结（不直接写入正式知识库）。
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
      answer = await realAnswer(q, kb, settings);
    } catch (error) {
      if (!settings.fallbackToMock) throw error;
      fallbackNotice = `真实 AI 调用失败（${errorMessage(error)}），本次回答已切换为演示模式。`;
      used = 'mock';
      answer = await mockAnswer(q, kb);
    }
  } else {
    answer = await mockAnswer(q, kb);
  }

  const newKeywords = uniqStrings(answer.keywords)
    .filter((k) => !findNodeByName(kb, k))
    .slice(0, used === 'mock' ? 6 : 2);
  const explanations: ExplanationResult[] = [];
  for (const keyword of newKeywords) {
    try {
      const exp = await runExplainWithFallback(keyword, kb, { depth: 0, stack: [], plain: false }, settings);
      if (exp.fallbackNotice) fallbackNotice = fallbackNotice ?? exp.fallbackNotice;
      explanations.push(exp);
    } catch (error) {
      // 预生成失败不阻断问答：用户点击该关键词时还会再次尝试生成。
      console.warn('[EquilibraGrow] 预生成解释失败', keyword, error);
    }
  }

  const { session, draft } = buildDraftFromAnswer(kb, {
    question: q,
    answer,
    explanations,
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
