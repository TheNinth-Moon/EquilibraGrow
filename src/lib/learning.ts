import type {
  DraftEdge,
  DraftNode,
  DraftPath,
  KnowledgeBaseState,
  KnowledgeNode,
  LearningConversation,
  LearningMessage,
  LearningProcess,
  LearningSummary,
  MasteryLevel,
  ReviewQuestion,
  Understanding,
} from '../types';
import { findNodeByName, getPrerequisites, normalizeName } from './graph';
import { masteryRank } from './mastery';
import { nowIso, uid } from './id';

/* ------------------------------- 新建对象 ------------------------------- */

function cleanTitle(text: string, max = 90): string {
  const oneLine = text.replace(/\s+/g, ' ').trim();
  return oneLine.length > max ? `${oneLine.slice(0, max)}…` : oneLine;
}

export function newLearningMessage(
  role: LearningMessage['role'],
  content: string,
  extra: Partial<Omit<LearningMessage, 'id' | 'role' | 'content' | 'createdAt'>> = {},
): LearningMessage {
  return {
    id: uid('lm'),
    role,
    content,
    createdAt: nowIso(),
    ...extra,
  };
}

export function newLearningProcess(question: string): LearningProcess {
  const now = nowIso();
  const content = question.trim();
  const conversationId = uid('lconv');
  const conversation: LearningConversation = {
    id: conversationId,
    kind: 'topic',
    title: '主题对话',
    parentConversationId: null,
    originMessageIds: [],
    messages: [newLearningMessage('user', content)],
    createdAt: now,
    updatedAt: now,
  };
  return {
    id: uid('lp'),
    title: cleanTitle(content),
    status: 'active',
    conversations: [conversation],
    activeConversationId: conversationId,
    createdAt: now,
    updatedAt: now,
  };
}

export function newKeywordConversation(
  keyword: string,
  parentConversationId: string,
  originMessageId: string,
): LearningConversation {
  const now = nowIso();
  const word = keyword.trim();
  return {
    id: uid('lconv'),
    kind: 'keyword',
    title: word,
    keyword: word,
    parentConversationId,
    originMessageIds: originMessageId ? [originMessageId] : [],
    messages: [newLearningMessage('user', word)],
    createdAt: now,
    updatedAt: now,
  };
}

export function newLearningSummary(
  input: Omit<LearningSummary, 'id' | 'revision' | 'feedback' | 'createdAt' | 'updatedAt'> &
    Partial<Pick<LearningSummary, 'id' | 'revision' | 'feedback'>>,
): LearningSummary {
  const now = nowIso();
  return {
    id: input.id ?? uid('lsum'),
    title: input.title,
    analysis: input.analysis,
    nodes: input.nodes,
    edges: input.edges,
    paths: input.paths,
    briefOnlyKeywords: input.briefOnlyKeywords,
    revision: input.revision ?? 1,
    feedback: input.feedback ?? [],
    createdAt: now,
    updatedAt: now,
  };
}

/* ------------------------------- 文本处理 ------------------------------- */

/** 从回答里取加粗的知识点（界面展示与点击皆以加粗为准）。 */
export function extractBoldKeywords(markdown: string): string[] {
  const withoutCode = String(markdown || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`\n]*`/g, ' ');
  const result: string[] = [];
  const seen = new Set<string>();
  const re = /(\*\*|__)([^\n]+?)\1/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(withoutCode)) !== null) {
    const title = match[2]
      .replace(/\[\[|\]\]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^[「『“"'（(]+|[」』”"'）)]+$/g, '');
    const norm = normalizeName(title);
    if (!title || title.length > 80 || !norm || seen.has(norm)) continue;
    seen.add(norm);
    result.push(title);
  }
  return result;
}

const SUGGESTION_MARKER = /(?:^|\n)\s*(?:#{1,6}\s*)?(?:\*\*)?(?:【猜你想问】|\[猜你想问\]|猜你想问)(?:\*\*)?\s*[:：]?\s*(?=\n|$)/g;

function parseSuggestionLines(raw: string): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  const text = raw.replace(/\r\n/g, '\n').trim();
  if (!text) return result;

  const jsonLike = text.match(/^\s*\[[\s\S]*\]\s*$/);
  if (jsonLike) {
    try {
      const parsed = JSON.parse(jsonLike[0]) as unknown;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (typeof item !== 'string') continue;
          const value = item.trim().replace(/^[-*•\d.、)\s]+/, '');
          if (!value || seen.has(value)) continue;
          seen.add(value);
          result.push(value);
          if (result.length >= 4) break;
        }
        return result;
      }
    } catch {
      /* 继续按普通文本处理 */
    }
  }

  for (const line of text.split('\n')) {
    const value = line
      .replace(/^\s*(?:[-*•]|\d+[.、)])\s*/, '')
      .replace(/^\s*\*\*|\*\*\s*$/g, '')
      .replace(/^["“'「『]+|[」』"'”]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!value || value === '猜你想问' || value.startsWith('```')) continue;
    if (seen.has(value)) continue;
    seen.add(value);
    result.push(value.length > 160 ? `${value.slice(0, 160)}…` : value);
    if (result.length >= 4) break;
  }
  return result;
}

/**
 * 回答与“猜你想问”在同一次调用里输出；这里把模型原文拆成
 * 展示用的回答正文与界面提示问题。回答正文不做改写。
 */
export function splitAnswerAndSuggestions(raw: string): { answer: string; suggestions: string[] } {
  const text = String(raw || '').replace(/\r\n/g, '\n');
  let matches: RegExpExecArray[] = [];
  try {
    matches = [...text.matchAll(SUGGESTION_MARKER)];
  } catch {
    matches = [];
  }
  const marker = matches.length ? matches[matches.length - 1] : null;
  if (!marker || marker.index === undefined) {
    return { answer: text.trim(), suggestions: [] };
  }
  const start = marker.index + marker[0].length;
  const answer = text
    .slice(0, marker.index)
    .replace(/\n+\s*(?:-{3,}|\*{3,}|_{3,})\s*$/, '')
    .trimEnd();
  const suggestions = parseSuggestionLines(text.slice(start));
  if (!answer) return { answer: text.trim(), suggestions: [] };
  return { answer, suggestions };
}

export function buildRawAnswer(answer: string, suggestions: string[]): string {
  const body = answer.trim();
  if (!suggestions.length) return body;
  return `${body}\n\n【猜你想问】\n${suggestions.map((question) => `- ${question}`).join('\n')}`;
}

/* ------------------------------- 学习过程读取 ------------------------------- */

export function messageForModel(message: LearningMessage): { role: 'user' | 'assistant'; content: string } {
  return {
    role: message.role,
    content: message.modelContent ?? message.content,
  };
}

export function findLearningConversation(
  process: LearningProcess | undefined,
  conversationId: string | null | undefined,
): LearningConversation | undefined {
  if (!process || !conversationId) return undefined;
  return process.conversations.find((conversation) => conversation.id === conversationId);
}

export function findKeywordConversation(
  process: LearningProcess | undefined,
  keyword: string,
): LearningConversation | undefined {
  if (!process) return undefined;
  const norm = normalizeName(keyword);
  return process.conversations.find(
    (conversation) =>
      conversation.kind === 'keyword' &&
      normalizeName(conversation.keyword || conversation.title) === norm,
  );
}

export function briefMessageOf(conversation: LearningConversation | undefined): LearningMessage | undefined {
  return conversation?.messages.find((message) => message.role === 'assistant' && message.kind === 'brief');
}

export function detailMessageOf(conversation: LearningConversation | undefined): LearningMessage | undefined {
  return conversation?.messages.find((message) => message.role === 'assistant' && message.kind === 'detailed');
}

/** 只有简短解释、没有进入详细问答的未入库关键词。 */
export function getBriefOnlyKeywords(process: LearningProcess): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const conversation of process.conversations) {
    if (conversation.kind !== 'keyword' || conversation.detailLoaded) continue;
    if (!briefMessageOf(conversation)) continue;
    const word = (conversation.keyword || conversation.title || '').trim();
    const norm = normalizeName(word);
    if (!word || seen.has(norm)) continue;
    seen.add(norm);
    result.push(word);
  }
  return result;
}

/** 当前对话所有轮的对话文本（包含简短解释与详细解释）。 */
export function conversationText(conversation: LearningConversation): string {
  return conversation.messages
    .filter((message) => !message.hidden)
    .map((message) => message.content)
    .join('\n');
}

export function processLearningText(process: LearningProcess): string {
  return [
    process.title,
    ...process.conversations.map((conversation) => conversationText(conversation)),
  ].join('\n');
}

/* ----------------------------- 相关已有知识检索 ----------------------------- */

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let pos = 0;
  while (pos < haystack.length) {
    const idx = haystack.indexOf(needle, pos);
    if (idx < 0) break;
    count += 1;
    pos = idx + needle.length;
  }
  return count;
}

/**
 * 从当前知识库里选出与本次学习过程直接相关的一小部分知识（不是全库），
 * 供最终整理判断如何与已有知识衔接。
 */
export function selectRelatedKnowledge(
  kb: KnowledgeBaseState,
  process: LearningProcess,
  limit = 12,
): KnowledgeNode[] {
  const text = processLearningText(process);
  const normalizedText = text.toLowerCase();
  const scores = new Map<string, number>();

  for (const node of kb.nodes) {
    let score = 0;
    const names = [node.name, ...(node.aliases ?? [])];
    for (const name of names) {
      const key = (name || '').trim().toLowerCase();
      if (key.length < 2) continue;
      if (normalizeName(name).length && normalizedText.includes(key)) {
        score += 4 + Math.min(4, countOccurrences(normalizedText, key));
      }
    }
    for (const keyword of node.keywords ?? []) {
      const key = keyword.trim().toLowerCase();
      if (key.length >= 2 && normalizedText.includes(key)) score += 1;
    }
    for (const tag of node.tags ?? []) {
      const key = tag.trim().toLowerCase();
      if (key.length >= 2 && normalizedText.includes(key)) score += 0.5;
    }
    if (score > 0) scores.set(node.id, score);
  }

  // 给命中节点补上图谱里直接相邻的前置/后继，但权重低于直接命中。
  const direct = [...scores.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  for (const [nodeId, base] of direct) {
    for (const edge of kb.edges) {
      const other = edge.from === nodeId ? edge.to : edge.to === nodeId ? edge.from : null;
      if (!other) continue;
      if (!scores.has(other)) scores.set(other, Math.min(2.5, base * 0.3));
    }
  }

  // 按得分取直接相关的节点；同分时优先掌握度较低/刚更新的，帮助整合到当前学习。
  return [...scores.entries()]
    .map(([id, score]) => ({ node: kb.nodes.find((item) => item.id === id), score }))
    .filter((item): item is { node: KnowledgeNode; score: number } => Boolean(item.node))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const masteryDiff = masteryRank(a.node.mastery) - masteryRank(b.node.mastery);
      if (masteryDiff !== 0) return masteryDiff;
      return b.node.updatedAt.localeCompare(a.node.updatedAt);
    })
    .slice(0, limit)
    .map((item) => item.node);
}

function shorten(text: string, max = 420): string {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

/** 把选中的已有知识压成给 AI 的参考段落。 */
export function formatRelatedKnowledge(kb: KnowledgeBaseState, nodes: KnowledgeNode[]): string {
  if (!nodes.length) return '（没有检索到直接相关的已有知识条目）';
  return nodes
    .map((node) => {
      const domain = kb.domains.find((d) => d.id === node.domainId)?.name ?? '未分组';
      const prereqs = getPrerequisites(kb, node.id)
        .map(({ node: n }) => n.name)
        .slice(0, 5)
        .join('、');
      const paths = kb.paths
        .filter((path) => path.targetId === node.id)
        .map((path) => path.title)
        .slice(0, 3)
        .join('；');
      return [
        `- id=${node.id} | ${node.name} | 领域：${domain} | 当前掌握：${node.mastery}`,
        `  别名：${(node.aliases ?? []).join('、') || '无'}；关键词：${(node.keywords ?? []).join('、') || '无'}`,
        `  简介：${shorten(node.summary)}`,
        prereqs ? `  已有前置：${prereqs}` : '',
        paths ? `  已有路径：${paths}` : '',
      ]
        .filter(Boolean)
        .join('\n');
    })
    .join('\n');
}

/** 找出消息所在的对话以及它是该对话中的第几轮回答，用于标注子对话挂载位置。 */
export function describeMessageOrigin(process: LearningProcess, messageId: string): string {
  for (const conversation of process.conversations) {
    const assistantMessages = conversation.messages.filter((message) => message.role === 'assistant');
    const index = assistantMessages.findIndex((message) => message.id === messageId);
    if (index >= 0) {
      const label = conversation.kind === 'topic' ? '主题对话' : `关键词对话「${conversation.keyword || conversation.title}」`;
      return `${label}第 ${index + 1} 轮回答`;
    }
  }
  return '某轮回答';
}

/** 一个关键词子对话的完整可见内容块（标明来源回答）。 */
export function renderChildConversationBlock(
  process: LearningProcess,
  conversation: LearningConversation,
): string {
  const origins = (conversation.originMessageIds ?? [])
    .map((id) => describeMessageOrigin(process, id))
    .filter(Boolean);
  const header = `[子对话] 关键词「${conversation.keyword || conversation.title}」；挂在：${
    origins.length ? origins.join('；') : '主题对话'
  }${conversation.detailLoaded ? '' : '；仅简短解释，没有进入详细问答'}`;
  const lines: string[] = [];
  for (const message of conversation.messages) {
    if (message.hidden) continue;
    if (message.role === 'user') {
      lines.push(`用户：${message.content}`);
    } else {
      const label = message.kind === 'brief' ? '助手（简短说明）' : message.kind === 'detailed' ? '助手（详细回答）' : '助手';
      lines.push(`${label}：${message.content}`);
    }
  }
  return `${header}\n${lines.join('\n')}`;
}

/* ------------------------------ 理解度与分数 ------------------------------ */

/** 问卷分数 → 掌握程度；未参加测验按最低的“模糊”处理。 */
export function scoreToMastery(score?: number | null): MasteryLevel {
  const n = Math.max(0, Math.min(100, Math.round(Number(score) || 0)));
  if (n >= 90) return 'transfer';
  if (n >= 75) return 'apply';
  if (n >= 60) return 'recall';
  if (n >= 40) return 'recognize';
  return 'vague';
}

export function scoreToUnderstanding(score?: number | null): Understanding {
  const n = Math.max(0, Math.min(100, Math.round(Number(score) || 0)));
  if (n >= 75) return 'understood';
  if (n >= 40) return 'partial';
  return 'unknown';
}

export function formatScore(score: number | undefined | null): string {
  if (score === undefined || score === null || Number.isNaN(score)) return '未测验';
  return `${Math.round(score)} 分`;
}

/* --------------------------- 最终整理数据归一化 --------------------------- */

const DEP_TYPES = ['hard', 'soft', 'tool', 'background', 'alternative'] as const;
const DEP_STRENGTHS = ['must', 'suggest', 'aware'] as const;

const isObj = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;
const str = (value: unknown, fallback = ''): string => (typeof value === 'string' ? value : fallback);
const arr = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const strArr = (value: unknown): string[] =>
  arr(value)
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean);

export interface LearningSummaryPayload {
  title: string;
  analysis: string;
  nodes: DraftNode[];
  edges: DraftEdge[];
  paths: DraftPath[];
}

export function normalizeLearningSummaryPayload(raw: unknown, kb: KnowledgeBaseState): LearningSummaryPayload {
  if (!isObj(raw)) throw new Error('AI 返回的整理结果格式异常');
  const title = str(raw.title).trim() || '本次学习整理';
  const analysis = str(raw.analysis).trim() || str(raw.overview).trim();
  if (!analysis) throw new Error('AI 整理结果缺少知识解析');

  const nodes: DraftNode[] = arr(raw.nodes)
    .filter(isObj)
    .map((item, index): DraftNode | null => {
      const name = str(item.name).trim();
      if (!name) return null;
      const summary = (str(item.summary) || str(item.detail) || analysis).trim();
      const existing = findNodeByName(kb, name);
      const explicitId = str(item.existingId).trim();
      const existingById = explicitId ? kb.nodes.find((node) => node.id === explicitId) : undefined;
      const resolved = existing ?? existingById;
      return {
        tempId: uid(`dn${index}`),
        name,
        aliases: strArr(item.aliases),
        summary,
        plainSummary: str(item.plainSummary).trim() || undefined,
        preface: str(item.preface).trim() || undefined,
        keywords: strArr(item.keywords),
        tags: strArr(item.tags),
        domainName: str(item.domainName).trim() || '我的知识',
        sources: [
          {
            kind: 'ai',
            label: 'AI 整理 · 用户确认入库',
            note: '由本次学习过程整理',
          },
        ],
        existingId: resolved?.id ?? null,
        explained: true,
        selected: true,
        updateExisting: resolved ? item.updateExisting !== false : false,
      };
    })
    .filter((node): node is DraftNode => Boolean(node));

  if (!nodes.length) throw new Error('AI 整理结果没有可入库的知识条目');

  const edges: DraftEdge[] = arr(raw.edges)
    .filter(isObj)
    .map((item, index): DraftEdge | null => {
      const fromName = str(item.fromName).trim();
      const toName = str(item.toName).trim();
      if (!fromName || !toName || normalizeName(fromName) === normalizeName(toName)) return null;
      const type = (DEP_TYPES as readonly string[]).includes(str(item.type)) ? (item.type as DraftEdge['type']) : 'soft';
      const strength = (DEP_STRENGTHS as readonly string[]).includes(str(item.strength))
        ? (item.strength as DraftEdge['strength'])
        : 'suggest';
      return {
        tempId: uid(`de${index}`),
        fromName,
        toName,
        type,
        strength,
        skippable: typeof item.skippable === 'boolean' ? item.skippable : true,
        note: str(item.note).trim() || undefined,
        selected: true,
      };
    })
    .filter((edge): edge is DraftEdge => Boolean(edge));

  const paths: DraftPath[] = arr(raw.paths)
    .filter(isObj)
    .map((item, index): DraftPath | null => {
      const targetName = str(item.targetName).trim();
      const titleText = str(item.title).trim() || `理解「${targetName}」`;
      const steps = arr(item.steps)
        .filter(isObj)
        .map((step) => ({
          nodeName: str(step.nodeName).trim() || undefined,
          title: str(step.title).trim(),
          detail: str(step.detail).trim(),
        }))
        .filter((step) => step.title || step.detail)
        .slice(0, 8);
      if (!targetName || !steps.length) return null;
      return {
        tempId: uid(`dp${index}`),
        targetName,
        title: titleText,
        kind: item.kind === 'alternative' ? 'alternative' : 'standard',
        description: str(item.description).trim() || undefined,
        steps,
        estimatedMinutes:
          typeof item.estimatedMinutes === 'number' && item.estimatedMinutes > 0
            ? Math.round(item.estimatedMinutes)
            : undefined,
        recommended: Boolean(item.recommended),
        selected: true,
      };
    })
    .filter((path): path is DraftPath => Boolean(path));

  return { title, analysis, nodes, edges, paths };
}

/** 只保留有效 quiz：题目 id 唯一，选择题答案合法；缺字段的条目丢弃。 */
export function normalizeQuizQuestions(raw: unknown): ReviewQuestion[] {
  const seen = new Set<string>();
  return arr(raw)
    .filter(isObj)
    .map((item, index): ReviewQuestion | null => {
      const type = item.type === 'choice' ? 'choice' : 'short';
      const prompt = str(item.prompt).trim();
      const answer = str(item.answer).trim();
      if (!prompt || !answer) return null;
      const id = str(item.id).trim() || `q-${index + 1}`;
      if (seen.has(id)) return null;
      const options = strArr(item.options).slice(0, 5);
      let answerIndex = typeof item.answerIndex === 'number' ? Math.round(item.answerIndex) : undefined;
      if (type === 'choice') {
        if (!options.length) return null;
        if (answerIndex === undefined || answerIndex < 0 || answerIndex >= options.length) {
          answerIndex = options.findIndex((option) => option === answer);
        }
        if (answerIndex < 0 || answerIndex >= options.length) return null;
      }
      seen.add(id);
      return {
        id,
        type,
        prompt,
        options: type === 'choice' ? options : undefined,
        answerIndex: type === 'choice' ? answerIndex : undefined,
        answer: type === 'choice' ? options[answerIndex!] ?? answer : answer,
        explanation: str(item.explanation).trim() || undefined,
      };
    })
    .filter((question): question is ReviewQuestion => Boolean(question));
}

/** 删除 brief-only 关键词对应的新节点，并清理孤立引用；已有库中的同名节点保留。 */
export function applyBriefOnlyConstraint(
  summary: LearningSummaryPayload,
  briefOnlyKeywords: string[],
  kb: KnowledgeBaseState,
): LearningSummaryPayload {
  const blocked = new Set(
    briefOnlyKeywords
      .filter((word) => !findNodeByName(kb, word))
      .map((word) => normalizeName(word))
      .filter(Boolean),
  );
  if (!blocked.size) return summary;
  const removedNames = new Set<string>();
  const nodes = summary.nodes.filter((node) => {
    const norm = normalizeName(node.name);
    if (!blocked.has(norm) || findNodeByName(kb, node.name)) return true;
    removedNames.add(node.name);
    return false;
  });
  if (!nodes.length) {
    // 如果 AI 只给出了被过滤的简短关键词节点，至少保留一个主题条目，避免整次学习无法入库。
    const fallbackName = (summary.title || '本次学习').trim().slice(0, 80) || '本次学习';
    const existing = findNodeByName(kb, fallbackName);
    nodes.push({
      tempId: uid('dn'),
      name: fallbackName,
      aliases: [],
      summary: summary.analysis,
      keywords: [],
      tags: ['学习整理'],
      domainName: existing
        ? kb.domains.find((domain) => domain.id === existing.domainId)?.name ?? '我的知识'
        : '我的知识',
      sources: [{ kind: 'ai', label: 'AI 整理 · 用户确认入库', note: '由本次学习过程整理' }],
      existingId: existing?.id ?? null,
      explained: true,
      selected: true,
      updateExisting: Boolean(existing),
    });
  }
  const edges = summary.edges.filter(
    (edge) => !removedNames.has(edge.fromName) && !removedNames.has(edge.toName),
  );
  const paths = summary.paths
    .filter((path) => !removedNames.has(path.targetName))
    .map((path) => ({
      ...path,
      steps: path.steps.filter((step) => !step.nodeName || !removedNames.has(step.nodeName)),
    }))
    .filter((path) => path.steps.length > 0);
  return { ...summary, nodes, edges, paths };
}

export function getConversationById(
  process: LearningProcess | undefined,
  id: string | null | undefined,
): LearningConversation | undefined {
  return findLearningConversation(process, id);
}
