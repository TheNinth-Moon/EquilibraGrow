import type {
  AnswerResult,
  AISettings,
  DepStrength,
  DepType,
  ExplanationPath,
  ExplanationPrereq,
  ExplanationResult,
  ExploreContext,
  KeyPoint,
  KnowledgeNode,
  PathKind,
  ReviewQuestion,
} from '../types';
import * as platform from '../platform';
import {
  buildAnswerMessages,
  buildExplainMessages,
  buildQuizMessages,
  type ChatMessage,
} from './prompts';

function parseJsonLoose(text: string): unknown {
  const cleaned = text
    .replace(/^\s*```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const first = Math.min(
      ...[cleaned.indexOf('{'), cleaned.indexOf('[')].filter((i) => i >= 0),
    );
    const lastCurly = cleaned.lastIndexOf('}');
    const lastSquare = cleaned.lastIndexOf(']');
    const last = Math.max(lastCurly, lastSquare);
    if (Number.isFinite(first) && last > first) {
      return JSON.parse(cleaned.slice(first, last + 1));
    }
    throw new Error('AI 返回的内容不是有效 JSON');
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const strArr = (v: unknown): string[] =>
  arr(v)
    .filter((x): x is string => typeof x === 'string')
    .map((x) => x.trim())
    .filter(Boolean);

function normalizeKeyPoints(raw: unknown): KeyPoint[] {
  return arr(raw)
    .filter(isObj)
    .map((point) => ({
      title: str(point.title).trim(),
      detail: str(point.detail).trim(),
      domain: str(point.domain).trim() || undefined,
    }))
    .filter((point) => point.title && point.detail)
    .slice(0, 6);
}

const DEP_TYPES: DepType[] = ['hard', 'soft', 'tool', 'background', 'alternative'];
const DEP_STRENGTHS: DepStrength[] = ['must', 'suggest', 'aware'];

function normalizePrereq(raw: unknown, selfName: string): ExplanationPrereq | null {
  if (!isObj(raw)) return null;
  const name = str(raw.name).trim();
  if (!name || name === selfName) return null;
  return {
    name,
    type: DEP_TYPES.includes(raw.type as DepType) ? (raw.type as DepType) : 'soft',
    strength: DEP_STRENGTHS.includes(raw.strength as DepStrength) ? (raw.strength as DepStrength) : 'suggest',
    skippable: typeof raw.skippable === 'boolean' ? raw.skippable : true,
    note: typeof raw.note === 'string' && raw.note.trim() ? raw.note.trim() : undefined,
  };
}

function normalizePath(raw: unknown, selfName: string): ExplanationPath | null {
  if (!isObj(raw)) return null;
  const steps = arr(raw.steps)
    .filter(isObj)
    .map((s) => ({
      nodeName: typeof s.nodeName === 'string' && s.nodeName.trim() ? s.nodeName.trim() : undefined,
      title: str(s.title).trim(),
      detail: str(s.detail).trim(),
    }))
    .filter((s) => s.title || s.detail)
    .slice(0, 6);
  if (!steps.length) return null;
  return {
    title: str(raw.title).trim() || `理解「${selfName}」`,
    kind: raw.kind === 'alternative' ? 'alternative' : 'standard',
    description: str(raw.description).trim() || undefined,
    steps,
    estimatedMinutes:
      typeof raw.estimatedMinutes === 'number' && raw.estimatedMinutes > 0
        ? Math.round(raw.estimatedMinutes)
        : undefined,
    recommended: Boolean(raw.recommended),
  };
}

function normalizeQuiz(raw: unknown): ReviewQuestion[] {
  return arr(raw)
    .filter(isObj)
    .map((q, i): ReviewQuestion | null => {
      const type = q.type === 'choice' ? ('choice' as const) : ('short' as const);
      const options = strArr(q.options).slice(0, 4);
      const answer = str(q.answer).trim();
      let answerIndex = typeof q.answerIndex === 'number' ? Math.round(q.answerIndex) : undefined;
      if (type === 'choice') {
        if (answerIndex === undefined || answerIndex < 0 || answerIndex >= options.length) {
          answerIndex = options.findIndex((o) => o === answer);
        }
        if (options.length < 2 || answerIndex < 0 || answerIndex >= options.length) return null;
      }
      if (!str(q.prompt).trim() || !answer) return null;
      return {
        id: str(q.id) || `q-${i + 1}`,
        type,
        prompt: str(q.prompt).trim(),
        options: type === 'choice' ? options : undefined,
        answerIndex: type === 'choice' ? answerIndex : undefined,
        answer: type === 'choice' ? options[answerIndex!] ?? answer : answer,
        explanation: str(q.explanation).trim() || undefined,
      };
    })
    .filter((q): q is ReviewQuestion => q !== null);
}

async function complete(
  settings: AISettings,
  messages: ChatMessage[],
): Promise<string> {
  const res = await platform.aiComplete({
    baseUrl: settings.baseUrl,
    apiKey: settings.apiKey,
    model: settings.model,
    messages,
    temperature: settings.temperature,
  });
  if (!res.ok || !res.content) {
    throw new Error(res.error || 'AI 服务没有返回内容');
  }
  return res.content;
}

export async function realAnswer(question: string, settings: AISettings): Promise<AnswerResult> {
  // 重要：这里不向 AI 注入个人知识库内容，AI 先给出独立的、未受知识库约束的回答。
  const raw = parseJsonLoose(await complete(settings, buildAnswerMessages(question, settings)));
  if (!isObj(raw)) throw new Error('AI 回答格式异常');
  const answer = str(raw.answer).trim();
  if (!answer) throw new Error('AI 没有返回回答正文');
  const markers = [...answer.matchAll(/\[\[([^\]]+)\]\]/g)].map((m) => m[1].trim()).filter(Boolean);
  const keywords = [...new Set([...strArr(raw.keywords), ...markers])].slice(0, 6);
  return {
    answer,
    keywords,
    keyPoints: normalizeKeyPoints(raw.keyPoints),
    summary: str(raw.summary).trim(),
    followUps: strArr(raw.followUps).slice(0, 4),
  };
}

export async function realExplain(
  keyword: string,
  ctx: ExploreContext,
  settings: AISettings,
): Promise<ExplanationResult> {
  // 同样不向 AI 注入用户的知识库；解释本身先独立生成，后续由界面负责优先展示个人知识库。
  const raw = parseJsonLoose(await complete(settings, buildExplainMessages(keyword, ctx, settings)));
  if (!isObj(raw)) throw new Error('AI 解释格式异常');
  const name = str(raw.name).trim() || keyword;
  const summary = (ctx.plain ? str(raw.plainSummary).trim() || str(raw.summary).trim() : str(raw.summary).trim()) || '';
  if (!summary) throw new Error('AI 没有返回解释正文');
  const prereqs = arr(raw.prerequisites)
    .map((p) => normalizePrereq(p, name))
    .filter((p): p is ExplanationPrereq => Boolean(p))
    .slice(0, 4);
  let paths = arr(raw.paths)
    .map((p) => normalizePath(p, name))
    .filter((p): p is ExplanationPath => Boolean(p))
    .slice(0, 3);
  if (!paths.length) {
    paths = [
      {
        title: `认识「${name}」`,
        kind: 'standard',
        steps: [{ nodeName: name, title: `理解「${name}」`, detail: summary.replace(/\[\[|\]\]/g, '').slice(0, 120) }],
        recommended: true,
      },
    ];
  }
  const label = `AI 生成 · OpenAI 兼容接口${settings.model ? `（${settings.model}）` : ''}`;
  return {
    name,
    aliases: strArr(raw.aliases).slice(0, 4),
    summary,
    plainSummary: str(raw.plainSummary).trim() || undefined,
    preface: str(raw.preface).trim() || undefined,
    keywords: strArr(raw.keywords),
    domainName: str(raw.domainName).trim() || undefined,
    tags: strArr(raw.tags).slice(0, 6),
    prerequisites: prereqs,
    paths,
    quiz: normalizeQuiz(raw.quiz).slice(0, 4),
    sources: [{ kind: 'ai', label, note: '由真实 AI 接口生成，请结合实际学习判断' }],
    provider: 'openai',
  };
}

export async function realQuiz(node: KnowledgeNode, settings: AISettings): Promise<ReviewQuestion[]> {
  const raw = parseJsonLoose(await complete(settings, buildQuizMessages(node, settings)));
  const quiz = normalizeQuiz(raw);
  if (!quiz.length) throw new Error('AI 没有生成有效题目');
  return quiz;
}

export async function realTestConnection(settings: AISettings): Promise<{ ok: boolean; message: string }> {
  try {
    const content = await complete(settings, [
      { role: 'system', content: '你是连接测试助手，只回复 ok。' },
      { role: 'user', content: '请只回复 ok。' },
    ]);
    return { ok: true, message: `连接成功，模型返回：${content.trim().slice(0, 40) || 'ok'}` };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}
