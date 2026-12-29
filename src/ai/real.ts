import type {
  AnswerResult,
  AISettings,
  DepStrength,
  DepType,
  ExplanationPath,
  ExplanationPrereq,
  ExplanationResult,
  ExploreContext,
  KnowledgeBaseState,
  KnowledgeNode,
  PathKind,
  ReviewQuestion,
} from '../types';
import { findNodeByName } from '../lib/graph';
import { MASTERY_META } from '../lib/mastery';
import * as platform from '../platform';

const SYSTEM_PROMPT = `你是“图式生长 EquilibraGrow”的学习助手，帮助学习者从自己已经掌握的知识出发理解新知识。
要求：
1. 内容准确、克制、通俗，不编造数据、出处或引用；不确定时明确说明。
2. 尊重学习者现有的知识基础，先搭桥，再展开；不把背景知识当作硬门槛。
3. 严格输出 JSON，不要输出 Markdown 代码块或 JSON 之外的任何文字。
4. 所有面向用户的文字使用简体中文。`;

function kbOverview(kb: KnowledgeBaseState, max = 60): string {
  const domains = new Map(kb.domains.map((d) => [d.id, d.name]));
  return kb.nodes
    .slice(0, max)
    .map((n) => {
      const prereqs = kb.edges
        .filter((e) => e.to === n.id)
        .map((e) => kb.nodes.find((x) => x.id === e.from)?.name)
        .filter(Boolean)
        .join('、');
      return `- ${n.name}（领域：${domains.get(n.domainId) ?? '未分组'}；掌握：${MASTERY_META[n.mastery].label}${
        n.stage === 'pending_stable' ? '；待稳定' : ''
      }${prereqs ? `；前置：${prereqs}` : ''}）`;
    })
    .join('\n');
}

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
  messages: { role: 'system' | 'user' | 'assistant'; content: string }[],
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

export async function realAnswer(question: string, kb: KnowledgeBaseState, settings: AISettings): Promise<AnswerResult> {
  const prompt = `用户的问题：
${question}

当前个人知识库：
${kbOverview(kb)}

请以“从已知到未知”的方式回答这个问题。输出 JSON：
{
  "answer": "Markdown 正文，2-4 段，不使用大标题；用 [[知识名]] 标出 2-5 个可点击的关键知识词，关键词必须出现在正文中；不要列出参考文献或虚构来源",
  "keywords": ["与正文中 [[...]] 一一对应的知识词"],
  "summary": "1-2 句学习小结：这次围绕什么、建立了哪些联系",
  "unresolved": ["1-2 个仍然没有讲清、值得继续追问或补前置的点"],
  "followUps": ["2-3 个自然的下一步问题"]
}
关键词优先使用个人知识库中已有的知识名；最多引入 2 个知识库之外的新概念，且名称要规范、通用。`;
  const raw = parseJsonLoose(await complete(settings, [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: prompt }]));
  if (!isObj(raw)) throw new Error('AI 回答格式异常');
  const answer = str(raw.answer).trim();
  if (!answer) throw new Error('AI 没有返回回答正文');
  const markers = [...answer.matchAll(/\[\[([^\]]+)\]\]/g)].map((m) => m[1].trim()).filter(Boolean);
  const keywords = [...new Set([...strArr(raw.keywords), ...markers])].slice(0, 6);
  return {
    answer,
    keywords,
    summary: str(raw.summary).trim(),
    unresolved: strArr(raw.unresolved).slice(0, 4),
    followUps: strArr(raw.followUps).slice(0, 4),
  };
}

export async function realExplain(
  keyword: string,
  kb: KnowledgeBaseState,
  ctx: ExploreContext,
  settings: AISettings,
): Promise<ExplanationResult> {
  const existing = findNodeByName(kb, keyword);
  const pathText = ctx.stack.length ? ctx.stack.join(' → ') : '（本次探究的起点）';
  const plainInstruction = ctx.plain
    ? '本次需要一份“通俗版”解释：尽量少依赖前置知识，用类比和例子先建立直觉；它会被标记为待稳定，不进入正式知识库。'
    : '本次需要一份标准的解释与学习路径。';
  const prompt = `学习者正在从「${pathText}」逐层展开，当前要解释的知识词是：「${keyword}」。当前解释层级：${ctx.depth + 1}。
${plainInstruction}

当前个人知识库：
${kbOverview(kb)}

${existing ? `个人库中已有该条目，请基于它补充与校正；已有内容：${existing.summary}` : '个人库中还没有该条目。'}

输出 JSON：
{
  "name": "${keyword}",
  "aliases": ["别名，1-2 个即可"],
  "summary": "Markdown 正文，2-4 段，通俗准确；用 [[知识名]] 标出 2-4 个可点击词；这些词必须出现在正文中",
  "plainSummary": "如果适用，给一段更通俗的版本；没有可省略",
  "preface": "一句可选的引言/定位",
  "keywords": ["与 [[...]] 对应的关键词"],
  "domainName": "所属学习领域（优先使用已有领域名：${kb.domains.map((d) => d.name).join('、')}）",
  "tags": ["2-4 个标签"],
  "prerequisites": [
    { "name": "前置知识名（优先用个人库已有知识，最多 3 个）", "type": "hard|soft|tool|background|alternative", "strength": "must|suggest|aware", "skippable": false, "note": "为什么需要它，一句话" }
  ],
  "paths": [
    { "title": "路径名，如：从函数到导数", "kind": "standard|alternative", "description": "适合谁/为什么", "steps": [ { "nodeName": "步骤对应的知识名（可留空表示非知识节点的动作）", "title": "步骤标题", "detail": "具体怎么做，1-2 句" } ], "estimatedMinutes": 15, "recommended": true }
  ]
}
约束：前置知识与路径步骤里的 nodeName 只使用个人库已有知识、当前知识词或前置知识中的名字；不要引用个人库和本次概念之外的专名。不要编造引用。只输出 JSON。`;
  const raw = parseJsonLoose(await complete(settings, [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: prompt }]));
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
  const prompt = `请为知识点「${node.name}」出 2 道复习题，用于检验是否真正理解。
知识点简介：
${node.summary.replace(/\[\[|\]\]/g, '')}

输出 JSON 数组（只要数组）：
[
  { "type": "choice", "prompt": "题干", "options": ["A", "B", "C", "D"], "answerIndex": 0, "answer": "正确选项文本", "explanation": "为什么" },
  { "type": "short", "prompt": "简答题题干", "answer": "参考答案", "explanation": "评分要点" }
]
题目要围绕概念理解与应用，不要考死记硬背。只输出 JSON 数组。`;
  const raw = parseJsonLoose(await complete(settings, [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: prompt }]));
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
