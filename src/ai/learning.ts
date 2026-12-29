import type {
  AISettings,
  KnowledgeBaseState,
  KnowledgeNode,
  LearningConversation,
  LearningMessage,
  LearningProcess,
  LearningQuizMark,
  LearningSummary,
  ProviderKind,
  ReviewQuestion,
} from '../types';
import * as platform from '../platform';
import { useAppStore } from '../store';
import { mockAnswer, mockExplain, mockQuiz } from './mock';
import { promptOverride, renderTemplate, type ChatMessage } from './prompts';
import { normalizeName, findNodeByName } from '../lib/graph';
import {
  applyBriefOnlyConstraint,
  buildRawAnswer,
  extractBoldKeywords,
  formatRelatedKnowledge,
  getBriefOnlyKeywords,
  normalizeLearningSummaryPayload,
  normalizeQuizQuestions,
  renderChildConversationBlock,
  selectRelatedKnowledge,
  splitAnswerAndSuggestions,
} from '../lib/learning';
import { uid } from '../lib/id';

export const DETAIL_REQUEST_PROMPT = '请详细解释这个关键词：尽量讲清楚它的含义、关键点和必要的联系。';

function activeSettings(): AISettings {
  return useAppStore.getState().settings;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function systemPrompt(settings: AISettings): string {
  return promptOverride('learn', 'system', settings);
}

function userPromptContent(content: string, settings: AISettings): string {
  return renderTemplate(promptOverride('learn', 'user', settings) || '{{question}}', { question: content });
}

function toMessages(conversation: LearningConversation, settings: AISettings): ChatMessage[] {
  return conversation.messages.map((message) => {
    if (message.role === 'user' && !message.hidden) {
      return { role: 'user', content: userPromptContent(message.content, settings) };
    }
    return { role: message.role, content: message.modelContent ?? message.content };
  });
}

/** 一个标签页单独发给模型的完整消息（System + 本对话自己的历史）。 */
export function buildLearningConversationMessages(
  conversation: LearningConversation,
  settings: AISettings,
): ChatMessage[] {
  return [{ role: 'system', content: systemPrompt(settings) }, ...toMessages(conversation, settings)];
}

function parseJsonLoose(text: string): unknown {
  const cleaned = text
    .replace(/^\s*```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const first = Math.min(...[cleaned.indexOf('{'), cleaned.indexOf('[')].filter((i) => i >= 0));
    const last = Math.max(cleaned.lastIndexOf('}'), cleaned.lastIndexOf(']'));
    if (Number.isFinite(first) && last > first) {
      return JSON.parse(cleaned.slice(first, last + 1));
    }
    throw new Error('AI 返回的内容不是有效 JSON');
  }
}

async function complete(settings: AISettings, messages: ChatMessage[]): Promise<string> {
  const res = await platform.aiComplete({
    baseUrl: settings.baseUrl,
    apiKey: settings.apiKey,
    model: settings.model,
    messages,
    temperature: settings.temperature,
  });
  if (!res.ok || !res.content) throw new Error(res.error || 'AI 服务没有返回内容');
  return res.content;
}

export interface LearningTextResult {
  text: string;
  provider: ProviderKind;
  fallbackNotice?: string;
}

async function callWithFallback(
  messages: ChatMessage[],
  mock: () => Promise<string> | string,
  settings: AISettings,
): Promise<LearningTextResult> {
  if (settings.mode === 'openai') {
    try {
      return { text: await complete(settings, messages), provider: 'openai' };
    } catch (error) {
      if (!settings.fallbackToMock) throw error;
      return {
        text: await mock(),
        provider: 'mock',
        fallbackNotice: `真实 AI 调用失败（${errorMessage(error)}），本次使用演示模式。`,
      };
    }
  }
  return { text: await mock(), provider: 'mock' };
}

/* ------------------------------- 演示模式 ------------------------------- */

function boldifyMarkers(text: string): string {
  return String(text || '')
    .replace(/\*\*\[\[([^[\]]+)\]\]\*\*/g, '**$1**')
    .replace(/\[\[([^[\]]+)\]\]/g, '**$1**');
}

function compactExcerpt(text: string, max = 280): string {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const lastStop = Math.max(cut.lastIndexOf('。'), cut.lastIndexOf('！'), cut.lastIndexOf('？'));
  return `${lastStop > Math.floor(max * 0.45) ? cut.slice(0, lastStop + 1) : cut.trimEnd()}…`;
}

function briefFromExplanation(summary: string): string {
  const clean = String(summary || '').trim();
  if (!clean) return '（演示模式暂时没有可用的解释）';
  const paragraphs = clean.split(/\n{2,}/);
  const first = paragraphs[0] ?? clean;
  return compactExcerpt(first, 210);
}

function detailedFromExplanation(
  keyword: string,
  explanation: Awaited<ReturnType<typeof mockExplain>>,
): string {
  let text = boldifyMarkers(explanation.summary);
  const prereqs = explanation.prerequisites.slice(0, 4);
  if (prereqs.length) {
    text += `\n\n### 可以顺带理解的相关概念\n\n${prereqs
      .map((item) => `- ${item.name}${item.note ? `：${item.note}` : ''}`)
      .join('\n')}`;
  }
  const paths = explanation.paths.slice(0, 2);
  if (paths.length) {
    text += `\n\n### 学习路径\n\n${paths
      .map(
        (path) =>
          `#### ${path.title}\n${path.steps
            .map((step, index) => `${index + 1}. ${step.title}${step.detail ? `：${step.detail}` : ''}`)
            .join('\n')}`,
      )
      .join('\n\n')}`;
  }
  if (!boldifyMarkers(explanation.summary).includes(keyword)) text = `${text}`;
  return text;
}

function mockSuggestionsFromKeywords(keywords: string[], self: string): string[] {
  return [...new Set(keywords)]
    .filter((word) => word && normalizeName(word) !== normalizeName(self))
    .slice(0, 3)
    .map((word) => `「${word}」是什么意思？`);
}

async function mockAnswerText(conversation: LearningConversation, kb: KnowledgeBaseState): Promise<string> {
  const lastUser = [...conversation.messages].reverse().find((message) => message.role === 'user' && !message.hidden);
  const question = lastUser?.content.trim() || conversation.keyword || conversation.title;
  const keyword = conversation.keyword || conversation.title;
  const assistantMessages = conversation.messages.filter((message) => message.role === 'assistant' && !message.hidden);

  if (conversation.kind === 'keyword') {
    const hasBrief = assistantMessages.some((message) => message.kind === 'brief');
    const hasDetail = assistantMessages.some((message) => message.kind === 'detailed');
    if (!hasBrief) {
      const exp = await mockExplain(keyword, kb, { depth: 0, stack: [keyword], plain: false });
      const answer = briefFromExplanation(boldifyMarkers(exp.summary));
      return buildRawAnswer(answer, []);
    }
    if (!hasDetail) {
      const exp = await mockExplain(keyword, kb, { depth: 0, stack: [keyword], plain: false });
      const answer = detailedFromExplanation(keyword, exp);
      return buildRawAnswer(answer, mockSuggestionsFromKeywords(exp.keywords, keyword));
    }
    const result = await mockAnswer(question, kb);
    return buildRawAnswer(boldifyMarkers(result.answer), result.followUps ?? []);
  }

  const result = await mockAnswer(question, kb);
  return buildRawAnswer(boldifyMarkers(result.answer), result.followUps ?? []);
}

/* ------------------------------- 原生回答 ------------------------------- */

export interface LearningAnswerResponse {
  raw: string;
  answer: string;
  suggestions: string[];
  provider: ProviderKind;
  fallbackNotice?: string;
}

/**
 * 对一段对话的最后一条用户消息生成回答。
 * 真实 AI 模式下：System 使用 learn 提示词，后面就是这个标签页自己的历史；
 * 父对话历史不会进入关键词子对话，保证子对话只围绕关键词本身。
 */
export async function answerLearningConversation(
  conversation: LearningConversation,
  kb: KnowledgeBaseState,
  settings: AISettings = activeSettings(),
): Promise<LearningAnswerResponse> {
  if (!conversation.messages.length) throw new Error('对话还是空的');
  const last = conversation.messages[conversation.messages.length - 1];
  if (last.role !== 'user') throw new Error('没有需要回答的新问题');

  const messages = buildLearningConversationMessages(conversation, settings);
  const result = await callWithFallback(messages, () => mockAnswerText(conversation, kb), settings);
  const parsed = splitAnswerAndSuggestions(result.text);
  if (!parsed.answer.trim()) throw new Error('AI 没有返回回答正文');
  return {
    raw: result.text,
    answer: parsed.answer,
    suggestions: parsed.suggestions,
    provider: result.provider,
    fallbackNotice: result.fallbackNotice,
  };
}

/* --------------------------- 结束后的最终整理 --------------------------- */

export interface LearningSummaryResponse {
  summary: LearningSummary;
  provider: ProviderKind;
  fallbackNotice?: string;
}

const SUMMARY_INSTRUCTION = `【整理任务】
请根据上面的完整学习过程（主题对话 + 关键词对话 + 弹窗简释）和“相关已有知识”，整理出一份可入库的知识内容。

要求：
1. 输出的是经过消化的知识解析和可执行的学习路径，不是对话原文摘抄；篇幅不长不短，知识解析约 300–700 字，复杂主题可略长。
2. 结合已有的相关知识点进行整合：可以引用已有知识的名称或 id；不要把这次对话当成一座与现有知识库无关的新图谱。若已有节点需要补充，请在 nodes 中用 existingId 标出并给出更新后的完整简介；无需更新时也可只把它作为关系端点。
3. 只有简短说明、没有进入详细问答的未入库关键词不单独生成知识节点；把它们并入知识解析。这些关键词会在下方列出。
4. 只输出 JSON 对象，不要输出 Markdown 代码块标记，不要输出【猜你想问】或任何解释文字。
5. JSON 结构：
{
  "title": "本次学习的简洁主题名",
  "analysis": "给用户看的 Markdown 知识解析，精炼、不是全文",
  "nodes": [
    {
      "name": "知识点名称",
      "aliases": ["别名"],
      "summary": "该知识点的完整简介（Markdown）",
      "keywords": ["关键词"],
      "tags": ["标签"],
      "domainName": "学习领域",
      "existingId": "如果对应已有知识填其 id，否则 null",
      "updateExisting": false
    }
  ],
  "edges": [
    { "fromName": "前置知识名", "toName": "目标知识名", "type": "hard|soft|tool|background|alternative", "strength": "must|suggest|aware", "skippable": false, "note": "为什么" }
  ],
  "paths": [
    { "targetName": "目标知识名", "title": "路径标题", "kind": "standard|alternative", "description": "路径说明", "steps": [ { "nodeName": "步骤对应的知识名，可留空", "title": "步骤标题", "detail": "步骤说明" } ], "estimatedMinutes": 20, "recommended": true }
  ]
}
6. nodes 至少包含一个可入库的知识点。edges 和 paths 的端点/步骤名必须来自本次 nodes、已有知识库名称，或省略 nodeName 的动作步骤。`;

export function buildLearningSummaryMessages(
  process: LearningProcess,
  kb: KnowledgeBaseState,
  settings: AISettings,
): ChatMessage[] {
  const topic = process.conversations.find((conversation) => conversation.kind === 'topic');
  const messages: ChatMessage[] = [{ role: 'system', content: systemPrompt(settings) }];
  if (topic) messages.push(...toMessages(topic, settings));

  const children = process.conversations
    .filter((conversation) => conversation.kind === 'keyword')
    .slice()
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  if (children.length) {
    messages.push({
      role: 'user',
      content: `【后续关键词对话】\n${children
        .map((conversation) => renderChildConversationBlock(process, conversation))
        .join('\n\n')}`,
    });
  }

  const related = selectRelatedKnowledge(kb, process);
  messages.push({
    role: 'user',
    content: `【相关已有知识】\n${formatRelatedKnowledge(kb, related)}`,
  });
  const briefOnly = getBriefOnlyKeywords(process);
  messages.push({
    role: 'user',
    content: `${SUMMARY_INSTRUCTION}\n\n【只有简短说明、未进入详细问答的未入库关键词】\n${
      briefOnly.length ? briefOnly.join('、') : '（无）'
    }`,
  });
  return messages;
}

function summaryToModelPayload(summary: LearningSummary): unknown {
  return {
    title: summary.title,
    analysis: summary.analysis,
    nodes: summary.nodes.map((node) => ({
      name: node.name,
      aliases: node.aliases,
      summary: node.summary,
      keywords: node.keywords,
      tags: node.tags,
      domainName: node.domainName,
      existingId: node.existingId ?? null,
      updateExisting: node.updateExisting,
    })),
    edges: summary.edges.map((edge) => ({
      fromName: edge.fromName,
      toName: edge.toName,
      type: edge.type,
      strength: edge.strength,
      skippable: edge.skippable,
      note: edge.note,
    })),
    paths: summary.paths.map((path) => ({
      targetName: path.targetName,
      title: path.title,
      kind: path.kind,
      description: path.description,
      steps: path.steps,
      estimatedMinutes: path.estimatedMinutes,
      recommended: path.recommended,
    })),
  };
}

async function mockSummaryPayload(
  process: LearningProcess,
  kb: KnowledgeBaseState,
): Promise<{ title: string; analysis: string; nodes: Record<string, unknown>[]; edges: Record<string, unknown>[]; paths: Record<string, unknown>[] }> {
  const topic = process.conversations.find((conversation) => conversation.kind === 'topic');
  const answers = (topic?.messages ?? []).filter((message) => message.role === 'assistant' && !message.hidden);
  const keywordConversations = process.conversations.filter((conversation) => conversation.kind === 'keyword');
  const briefOnly = getBriefOnlyKeywords(process);
  const mainKeywords = [...new Set(answers.flatMap((message) => extractBoldKeywords(message.content)))];
  const keywordNames = [...new Set(keywordConversations.map((conversation) => conversation.keyword || conversation.title))];
  const candidateNames = [...new Set([...mainKeywords, ...keywordNames])];

  const unseenMain = mainKeywords.find(
    (word) =>
      !findNodeByName(kb, word) &&
      !briefOnly.some((brief) => normalizeName(brief) === normalizeName(word)),
  );
  const targetName = (unseenMain || process.title.slice(0, 60)).trim() || '本次学习主题';
  const existingTarget = findNodeByName(kb, targetName);
  const related = selectRelatedKnowledge(kb, process, 8).filter(
    (node) => normalizeName(node.name) !== normalizeName(targetName),
  );

  const latestAnswer = [...answers].reverse()[0]?.content ?? '';
  const sections: string[] = [];
  sections.push(`## 这次学习的核心\n\n${compactExcerpt(latestAnswer, 330)}`);
  if (keywordConversations.length) {
    const keywordLines = keywordConversations
      .slice(0, 6)
      .map((conversation) => {
        const brief = conversation.messages.find(
          (message) => message.role === 'assistant' && message.kind === 'brief',
        );
        const detail = conversation.messages.find(
          (message) => message.role === 'assistant' && message.kind === 'detailed',
        );
        const digest = compactExcerpt((detail || brief)?.content ?? '', 120);
        return `- ${conversation.keyword || conversation.title}${digest ? `：${digest}` : ''}`;
      })
      .join('\n');
    sections.push(`## 关键词怎样帮助理解\n\n${keywordLines}`);
  }
  if (related.length) {
    sections.push(
      `## 学习路径\n\n可以从已有的 ${related
        .slice(0, 3)
        .map((node) => `「${node.name}」`)
        .join('、')} 出发，再进入「${targetName}」。本次整理会把相关的前置关系和路径一并保留。`,
    );
  }
  const analysis = sections.join('\n\n').slice(0, 1400);
  const domainName =
    existingTarget
      ? kb.domains.find((domain) => domain.id === existingTarget.domainId)?.name ?? '我的知识'
      : related[0]
        ? kb.domains.find((domain) => domain.id === related[0].domainId)?.name ?? '我的知识'
        : '我的知识';

  const nodes = [
    {
      name: targetName,
      aliases: [],
      summary: analysis,
      keywords: candidateNames.slice(0, 8),
      tags: ['学习整理'],
      domainName,
      existingId: existingTarget?.id ?? null,
      updateExisting: Boolean(existingTarget),
    },
  ];
  const edges = related.slice(0, 4).map((node) => ({
    fromName: node.name,
    toName: targetName,
    type: 'background',
    strength: 'suggest',
    skippable: true,
    note: '从已有知识理解本次主题',
  }));
  const steps = related
    .slice(0, 2)
    .map((node) => ({
      nodeName: node.name,
      title: `先回顾「${node.name}」`,
      detail: '用已有知识作为理解本次主题的支点。',
    }));
  steps.push({
    nodeName: targetName,
    title: `理解「${targetName}」`,
    detail: compactExcerpt(analysis, 120),
  });
  const paths = [
    {
      targetName,
      title: `从已有知识理解「${targetName}」`,
      kind: 'standard',
      description: '把本次学习和已有知识衔接起来',
      steps,
      estimatedMinutes: 20,
      recommended: true,
    },
  ];
  return { title: process.title || targetName, analysis, nodes, edges, paths };
}

async function runSummaryCall(
  process: LearningProcess,
  kb: KnowledgeBaseState,
  settings: AISettings,
  options?: { previous?: LearningSummary; feedback?: string },
): Promise<LearningSummaryResponse> {
  const base = buildLearningSummaryMessages(process, kb, settings);
  let messages = base;
  if (options?.previous && options.feedback) {
    messages = [
      ...base,
      {
        role: 'assistant',
        content: JSON.stringify(summaryToModelPayload(options.previous)),
      },
      {
        role: 'user',
        content: `用户对上面的整理结果提出以下修改意见：\n${options.feedback}\n\n请根据意见修订，并只输出修订后的完整 JSON（保持同样的结构，不要输出解释文字或【猜你想问】）。`,
      },
    ];
  }
  const result = await callWithFallback(
    messages,
    async () => JSON.stringify(await mockSummaryPayload(process, kb)),
    settings,
  );
  const payload = normalizeLearningSummaryPayload(parseJsonLoose(result.text), kb);
  const briefOnly = getBriefOnlyKeywords(process);
  const constrained = applyBriefOnlyConstraint(payload, briefOnly, kb);
  const previous = options?.previous;
  // 演示模式只是把同一份整理结果再生成一次，无法真正理解修改意见；
  // 明确告知用户，避免界面上出现“已按意见改写”的假象。
  const fallbackNotice =
    options?.feedback && result.provider === 'mock'
      ? result.fallbackNotice ??
        '当前为演示模式：未实际按修改意见改写整理结果，接入真实 AI 接口后可用此功能。'
      : result.fallbackNotice;
  const summary: LearningSummary = {
    id: previous?.id ?? uid('lsum'),
    title: constrained.title,
    analysis: constrained.analysis || previous?.analysis || '',
    nodes: constrained.nodes,
    edges: constrained.edges,
    paths: constrained.paths,
    briefOnlyKeywords: briefOnly,
    revision: previous ? previous.revision + 1 : 1,
    feedback: previous?.feedback ?? [],
    createdAt: previous?.createdAt ?? new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  return { summary, provider: result.provider, fallbackNotice };
}

export async function summarizeLearningProcess(
  process: LearningProcess,
  kb: KnowledgeBaseState,
  settings: AISettings = activeSettings(),
): Promise<LearningSummaryResponse> {
  return runSummaryCall(process, kb, settings);
}

export async function reviseLearningSummary(
  process: LearningProcess,
  kb: KnowledgeBaseState,
  previous: LearningSummary,
  feedback: string,
  settings: AISettings = activeSettings(),
): Promise<LearningSummaryResponse> {
  return runSummaryCall(process, kb, settings, { previous, feedback });
}

/* ----------------------------- 最终问卷与批改 ----------------------------- */

function quizPrompt(summary: LearningSummary): string {
  const nodeLines = summary.nodes
    .map((node) => `- ${node.name}：${compactExcerpt(node.summary, 240)}`)
    .join('\n');
  return `请根据下面的学习整理结果，出一份最终理解问卷，用来判断学习者是否真正理解。

学习主题：${summary.title}
知识解析：
${compactExcerpt(summary.analysis, 1600)}

涉及的知识点：
${nodeLines || '（无）'}

要求：
1. 根据内容难度决定题量：简单内容 2-3 题，中等 3-4 题，复杂 4-5 题。
2. 至少包含 1 道选择题和 1 道简答题；选择题有 4 个选项，answerIndex 为正确选项的下标（从 0 开始）。
3. 简答题给出参考答案和评分要点。题目要考查理解和应用，不要考死记硬背。
4. 只输出 JSON 数组，不要 Markdown 代码块，不要输出【猜你想问】或任何解释文字。数组元素格式：
{ "id": "q1", "type": "choice|short", "prompt": "题干", "options": ["A","B","C","D"], "answerIndex": 0, "answer": "答案文本", "explanation": "为什么" }
简答题不需要 options 和 answerIndex。`;
}

function sampleFallbackQuiz(summary: LearningSummary): ReviewQuestion[] {
  const target = summary.nodes[0];
  const firstKeyword = extractBoldKeywords(summary.analysis)[0] || target?.name || summary.title;
  const wrong = ['与本主题无关的概念', '只用于装饰的说法', '与题目无关的历史事件'];
  return [
    {
      id: 'q-demo-choice',
      type: 'choice',
      prompt: `本次学习的核心主题是？`,
      options: [firstKeyword, ...wrong],
      answerIndex: 0,
      answer: firstKeyword,
      explanation: '这是从本次学习整理中提炼的核心主题。',
    },
    {
      id: 'q-demo-short',
      type: 'short',
      prompt: '用自己的话简要概括这次学习的核心内容。',
      answer: compactExcerpt(summary.analysis, 260),
      explanation: '参考要点来自本次学习的整理结果。',
    },
  ];
}

export interface LearningQuizResponse {
  questions: ReviewQuestion[];
  provider: ProviderKind;
  fallbackNotice?: string;
}

export async function generateLearningQuiz(
  process: LearningProcess,
  kb: KnowledgeBaseState,
  summary: LearningSummary | undefined,
  settings: AISettings = activeSettings(),
): Promise<LearningQuizResponse> {
  if (!summary) throw new Error('暂无可出题的整理结果。');

  // 演示模式：优先复用已有题库中与本次学习相关的题目；没有则依据整理结果自动生成。
  const mockQuizQuestions = async (): Promise<ReviewQuestion[]> => {
    const related = selectRelatedKnowledge(kb, process, 10);
    const relatedQuizNodes = related.filter((node) => node.quiz && node.quiz.length);
    const pool: ReviewQuestion[] = [];
    for (const node of relatedQuizNodes) {
      for (const question of node.quiz ?? []) {
        if (!pool.some((item) => item.prompt === question.prompt)) pool.push(question);
        if (pool.length >= 4) break;
      }
      if (pool.length >= 4) break;
    }
    if (!pool.length) {
      const summaryNode = summary.nodes
        .map((node) => findNodeByName(kb, node.name))
        .find((node): node is KnowledgeNode => Boolean(node));
      if (summaryNode) {
        const generated = await mockQuiz(summaryNode, kb);
        pool.push(...generated);
      }
    }
    return (pool.length ? pool : sampleFallbackQuiz(summary)).slice(0, 5);
  };

  const messages: ChatMessage[] = [
    { role: 'system', content: systemPrompt(settings) },
    { role: 'user', content: quizPrompt(summary) },
  ];
  const result = await callWithFallback(messages, async () => JSON.stringify(await mockQuizQuestions()), settings);
  let questions: ReviewQuestion[] = [];
  try {
    questions = normalizeQuizQuestions(parseJsonLoose(result.text));
  } catch (error) {
    if (result.provider === 'mock') throw error;
    if (!settings.fallbackToMock) throw error;
    const fallback = await callWithFallback(messages, async () => JSON.stringify(await mockQuizQuestions()), {
      ...settings,
      mode: 'mock',
    });
    questions = normalizeQuizQuestions(parseJsonLoose(fallback.text));
  }
  if (!questions.length) throw new Error('AI 没有生成有效题目');
  return { questions, provider: result.provider, fallbackNotice: result.fallbackNotice };
}

/* ------------------------------- 问卷批改 ------------------------------- */

function compactForCompare(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '');
}

function heuristicShortScore(given: string, reference: string): number {
  const a = compactForCompare(given);
  const b = compactForCompare(reference);
  if (!a) return 0;
  if (!b) return 60;
  if (a === b || a.includes(b) || b.includes(a)) return 100;
  const grams = (text: string): Set<string> => {
    const chars = [...text];
    const set = new Set<string>();
    if (chars.length < 2) {
      if (chars[0]) set.add(chars[0]);
      return set;
    }
    for (let i = 0; i < chars.length - 1; i += 1) set.add(chars[i] + chars[i + 1]);
    return set;
  };
  const ga = grams(a);
  const gb = grams(b);
  if (!gb.size) return 55;
  let inter = 0;
  for (const gram of ga) if (gb.has(gram)) inter += 1;
  return Math.min(95, Math.max(0, Math.round((inter / gb.size) * 100)));
}

export interface LearningGradeResponse {
  marks: LearningQuizMark[];
  score: number;
  provider: ProviderKind;
  fallbackNotice?: string;
}

export async function gradeLearningQuiz(
  questions: ReviewQuestion[],
  answers: Record<string, string>,
  settings: AISettings = activeSettings(),
): Promise<LearningGradeResponse> {
  const marks: LearningQuizMark[] = [];
  const shortQuestions = questions.filter((question) => question.type === 'short');
  const shortMarks = new Map<string, { score: number; feedback?: string }>();
  let provider: ProviderKind = 'mock';
  let fallbackNotice: string | undefined;

  if (shortQuestions.length) {
    const responsePayload = shortQuestions.map((question) => ({
      id: question.id,
      prompt: question.prompt,
      referenceAnswer: question.answer,
      scoringPoints: question.explanation,
      givenAnswer: answers[question.id] ?? '',
    }));
    const gradeMessages: ChatMessage[] = [
      { role: 'system', content: systemPrompt(settings) },
      {
        role: 'user',
        content: `请按参考答案和评分要点为下面的简答题答案打分。每道题返回 0-100 的整数分数，允许部分得分。只输出 JSON 数组，每项格式为 {"questionId":"题目 id","score":0-100,"feedback":"一句话反馈"}；不要输出 Markdown 代码块、解释文字或【猜你想问】。

${JSON.stringify(responsePayload, null, 2)}`,
      },
    ];
    const result = await callWithFallback(
      gradeMessages,
      async () =>
        JSON.stringify(
          shortQuestions.map((question) => ({
            questionId: question.id,
            score: heuristicShortScore(answers[question.id] ?? '', question.answer),
            feedback: '演示模式按参考答案的要点覆盖情况估算。',
          })),
        ),
      settings,
    );
    provider = result.provider;
    fallbackNotice = result.fallbackNotice;
    try {
      const parsed = parseJsonLoose(result.text);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (!item || typeof item !== 'object') continue;
          const record = item as Record<string, unknown>;
          const id = typeof record.questionId === 'string' ? record.questionId : '';
          if (!id) continue;
          const score = Math.max(0, Math.min(100, Math.round(Number(record.score) || 0)));
          shortMarks.set(id, {
            score,
            feedback: typeof record.feedback === 'string' && record.feedback.trim() ? record.feedback.trim() : undefined,
          });
        }
      }
    } catch (error) {
      if (!settings.fallbackToMock) throw error;
      fallbackNotice = fallbackNotice ?? 'AI 批改结果解析失败，已按参考答案估算。';
    }
  }

  for (const question of questions) {
    const given = answers[question.id] ?? '';
    if (question.type === 'choice') {
      const correct = String(given) === String(question.answerIndex ?? -1);
      marks.push({
        questionId: question.id,
        given,
        correct,
        score: correct ? 100 : 0,
        feedback: question.explanation,
      });
      continue;
    }
    const aiMark = shortMarks.get(question.id);
    const score = aiMark ? aiMark.score : heuristicShortScore(given, question.answer);
    marks.push({
      questionId: question.id,
      given,
      correct: score >= 60,
      score,
      feedback: aiMark?.feedback ?? question.explanation,
    });
  }
  const score = marks.length
    ? Math.round(marks.reduce((sum, mark) => sum + mark.score, 0) / marks.length)
    : 0;
  return { marks, score, provider, fallbackNotice };
}

/** 提供给 UI 的最终整理结果序列化，用于“提出修改意见”后继续修订。 */
export function learningSummaryJson(summary: LearningSummary): unknown {
  return summaryToModelPayload(summary);
}
