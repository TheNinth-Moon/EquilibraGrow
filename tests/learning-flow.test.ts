import { beforeEach, describe, expect, it } from 'vitest';
import { createSeedState } from '../src/data/seed';
import { DEFAULT_SETTINGS, useAppStore } from '../src/store';
import {
  DETAIL_REQUEST_PROMPT,
  answerLearningConversation,
  buildLearningConversationMessages,
  buildLearningSummaryMessages,
  generateLearningQuiz,
  gradeLearningQuiz,
  summarizeLearningProcess,
} from '../src/ai/learning';
import {
  applyBriefOnlyConstraint,
  buildRawAnswer,
  extractBoldKeywords,
  normalizeLearningSummaryPayload,
  scoreToMastery,
  splitAnswerAndSuggestions,
} from '../src/lib/learning';
import type { LearningQuizAttempt } from '../src/types';

function resetStore() {
  useAppStore.setState({
    kb: createSeedState(new Date('2026-12-29T14:00:00+08:00')),
    settings: { ...DEFAULT_SETTINGS, mode: 'mock', userName: '学习者' },
    hydrated: true,
    ui: {
      draftModalId: null,
      activeSessionId: null,
      activeDraftId: null,
      activeLearningProcessId: null,
      exploreStack: [],
      toast: null,
    },
  });
}

beforeEach(() => {
  resetStore();
});

async function replyIntoStore(processId: string, conversationId: string, kind: 'answer' | 'brief' | 'detailed' = 'answer') {
  const state = useAppStore.getState();
  const conversation = state.kb.learningProcesses
    .find((item) => item.id === processId)
    ?.conversations.find((item) => item.id === conversationId);
  if (!conversation) throw new Error('conversation missing');
  const result = await answerLearningConversation(conversation, state.kb, state.settings);
  return useAppStore.getState().addLearningAssistantMessage(processId, conversationId, {
    content: result.answer,
    modelContent: result.raw,
    kind,
    suggestions: result.suggestions,
    provider: result.provider,
    fallbackNotice: result.fallbackNotice,
  });
}

async function buildLearningProcess() {
  const started = useAppStore.getState().createLearningProcess('为什么学微积分之前要先理解极限？');
  const assistantId = await replyIntoStore(started.processId, started.conversationId);
  if (!assistantId) throw new Error('assistant missing');
  return { ...started, assistantId };
}

describe('学习过程与对话树', () => {
  it('主题对话、关键词子对话与标签页各自保持独立历史', () => {
    const started = useAppStore.getState().createLearningProcess('问题一');
    const assistantId = useAppStore.getState().addLearningAssistantMessage(
      started.processId,
      started.conversationId,
      { content: '回答一', modelContent: '回答一\n\n【猜你想问】\n- 追问一', suggestions: ['追问一'] },
    );
    expect(assistantId).toBeTruthy();
    useAppStore.getState().addLearningUserMessage(started.processId, started.conversationId, '问题二');

    const ensured = useAppStore
      .getState()
      .ensureLearningKeywordConversation(started.processId, '新词', assistantId!);
    expect(ensured?.created).toBe(true);
    const process = useAppStore.getState().kb.learningProcesses.find((item) => item.id === started.processId)!;
    const child = process.conversations.find((item) => item.id === ensured!.conversationId)!;
    expect(child.kind).toBe('keyword');
    expect(child.keyword).toBe('新词');
    expect(child.parentConversationId).toBe(started.conversationId);
    expect(child.originMessageIds).toEqual([assistantId]);
    expect(child.messages).toHaveLength(1);
    expect(child.messages[0].content).toBe('新词');
    // 点击关键词只打开/创建子对话，不应把当前标签切走。
    expect(process.activeConversationId).toBe(started.conversationId);

    const reused = useAppStore
      .getState()
      .ensureLearningKeywordConversation(started.processId, '新词', assistantId!);
    expect(reused).toMatchObject({ conversationId: child.id, created: false });

    useAppStore.getState().setActiveLearningConversation(started.processId, child.id);
    useAppStore.getState().markLearningConversationUnderstood(started.processId, child.id, true);
    const switched = useAppStore.getState().kb.learningProcesses.find((item) => item.id === started.processId)!;
    expect(switched.activeConversationId).toBe(child.id);
    expect(switched.conversations.find((item) => item.id === child.id)?.understood).toBe(true);

    // 主题对话的消息没有被子对话污染。
    const root = switched.conversations.find((item) => item.id === started.conversationId)!;
    expect(root.messages.map((message) => message.content)).toEqual(['问题一', '回答一', '问题二']);
  });

  it('真实模型请求会复用本标签历史；子对话只带关键词；最终整理从父对话前缀开始', () => {
    const started = useAppStore.getState().createLearningProcess('主题问题');
    const assistantId = useAppStore.getState().addLearningAssistantMessage(
      started.processId,
      started.conversationId,
      {
        content: '主题回答',
        modelContent: '主题回答\n\n【猜你想问】\n- 继续问',
        suggestions: ['继续问'],
      },
    );
    useAppStore.getState().addLearningUserMessage(started.processId, started.conversationId, '继续追问');
    const process = useAppStore.getState().kb.learningProcesses.find((item) => item.id === started.processId)!;
    const root = process.conversations.find((item) => item.id === started.conversationId)!;
    const settings = {
      ...useAppStore.getState().settings,
      promptOverrides: { learnSystem: '测试系统', learnUser: 'Q: {{question}}' },
    };

    const rootMessages = buildLearningConversationMessages(root, settings);
    expect(rootMessages.map((message) => message.role)).toEqual(['system', 'user', 'assistant', 'user']);
    expect(rootMessages[0].content).toBe('测试系统');
    expect(rootMessages[1].content).toBe('Q: 主题问题');
    expect(rootMessages[2].content).toContain('【猜你想问】');
    expect(rootMessages[3].content).toBe('Q: 继续追问');

    const ensured = useAppStore
      .getState()
      .ensureLearningKeywordConversation(started.processId, '新概念', assistantId!);
    const child = useAppStore.getState().kb.learningProcesses
      .find((item) => item.id === started.processId)!
      .conversations.find((item) => item.id === ensured!.conversationId)!;
    const childMessages = buildLearningConversationMessages(child, settings);
    expect(childMessages).toHaveLength(2);
    expect(childMessages[1].content).toBe('Q: 新概念');
    expect(childMessages.some((message) => message.content.includes('主题问题') || message.content.includes('继续追问'))).toBe(false);

    const summaryMessages = buildLearningSummaryMessages(
      useAppStore.getState().kb.learningProcesses.find((item) => item.id === started.processId)!,
      useAppStore.getState().kb,
      settings,
    );
    expect(summaryMessages[0].content).toBe('测试系统');
    expect(summaryMessages[1].content).toBe('Q: 主题问题');
    expect(summaryMessages[2].content).toContain('【猜你想问】');
    expect(summaryMessages.some((message) => message.content.includes('【后续关键词对话】') && message.content.includes('新概念'))).toBe(true);
    expect(summaryMessages.some((message) => message.content.includes('【相关已有知识】'))).toBe(true);
    expect(summaryMessages[summaryMessages.length - 1].content).toContain('【整理任务】');
  });
});

describe('原生回答与关键词解释（演示模式）', () => {
  it('主题回答保留正文、加粗要点并给出猜你想问；关键词简短解释与详细解释在同一对话里', async () => {
    const started = await buildLearningProcess();
    const root = useAppStore.getState().kb.learningProcesses
      .find((item) => item.id === started.processId)!
      .conversations.find((item) => item.id === started.conversationId)!;
    const rootAnswer = root.messages.find((message) => message.role === 'assistant');
    expect(rootAnswer?.content).toContain('**');
    expect(rootAnswer?.suggestions?.length).toBeGreaterThanOrEqual(1);
    expect(rootAnswer?.modelContent).toContain('【猜你想问】');
    expect(rootAnswer?.content).not.toContain('【猜你想问】');

    const ensured = useAppStore
      .getState()
      .ensureLearningKeywordConversation(started.processId, '无穷小', started.assistantId);
    const childId = ensured!.conversationId;
    const briefId = await replyIntoStore(started.processId, childId, 'brief');
    expect(briefId).toBeTruthy();
    let child = useAppStore.getState().kb.learningProcesses
      .find((item) => item.id === started.processId)!
      .conversations.find((item) => item.id === childId)!;
    const brief = child.messages.find((message) => message.kind === 'brief')!;
    expect(brief.content.length).toBeGreaterThan(10);
    expect(child.detailLoaded).toBeFalsy();

    useAppStore.getState().addLearningUserMessage(started.processId, childId, DETAIL_REQUEST_PROMPT, { hidden: true });
    await replyIntoStore(started.processId, childId, 'detailed');
    child = useAppStore.getState().kb.learningProcesses
      .find((item) => item.id === started.processId)!
      .conversations.find((item) => item.id === childId)!;
    const detailed = child.messages.find((message) => message.kind === 'detailed')!;
    expect(child.detailLoaded).toBe(true);
    expect(detailed.content.length).toBeGreaterThan(brief.content.length);
    expect(child.messages.filter((message) => message.role === 'user').map((message) => message.content)).toEqual([
      '无穷小',
      DETAIL_REQUEST_PROMPT,
    ]);
    // 两种解释都在同一份关键词对话内，且详细解释会保留在自己历史中。
    expect(child.messages.filter((message) => message.role === 'assistant').map((message) => message.kind)).toEqual([
      'brief',
      'detailed',
    ]);
  });

  it('回答拆分与加粗知识点解析正确', () => {
    const raw = buildRawAnswer('**极限**是一种趋势，**无穷小**以它为工具。', ['什么是极限？', '导数和极限有什么关系？']);
    const parsed = splitAnswerAndSuggestions(raw);
    expect(parsed.answer).toBe('**极限**是一种趋势，**无穷小**以它为工具。');
    expect(parsed.suggestions).toEqual(['什么是极限？', '导数和极限有什么关系？']);
    expect(extractBoldKeywords(parsed.answer)).toEqual(['极限', '无穷小']);
    expect(extractBoldKeywords('`**不是知识点**` 和 **是知识点**')).toEqual(['是知识点']);
  });
});

describe('结束整理、整体确认、最终问卷与最高分', () => {
  it('整理输入包含主题、关键词对话和已有知识；不出题直接确认时理解度最低；之后可补测并以最高分升级', async () => {
    const started = await buildLearningProcess();
    const ensured = useAppStore
      .getState()
      .ensureLearningKeywordConversation(started.processId, '无穷小', started.assistantId);
    await replyIntoStore(started.processId, ensured!.conversationId, 'brief');
    // 只看了简短说明、没有进入详细问答的未入库关键词，不应在最终整理中被建成节点。
    const processBefore = useAppStore.getState().kb.learningProcesses.find((item) => item.id === started.processId)!;
    const childKeyword = processBefore.conversations.find((item) => item.id === ensured!.conversationId)!.keyword!;
    const summaryResult = await summarizeLearningProcess(processBefore, useAppStore.getState().kb);
    const summary = summaryResult.summary;
    expect(summary.nodes.length).toBeGreaterThanOrEqual(1);
    expect(summary.analysis.length).toBeGreaterThan(80);
    expect(summary.briefOnlyKeywords).toContain(childKeyword);
    expect(summary.nodes.some((node) => node.name === childKeyword && !node.existingId)).toBe(false);

    useAppStore.getState().saveLearningSummary(started.processId, summary);
    let process = useAppStore.getState().kb.learningProcesses.find((item) => item.id === started.processId)!;
    expect(process.status).toBe('reviewing');

    const confirmed = useAppStore.getState().confirmLearningProcess(started.processId);
    expect(confirmed.addedNodes + confirmed.updatedNodes).toBeGreaterThanOrEqual(1);
    expect(confirmed.alreadyConfirmed).toBe(false);
    expect(confirmed.bestScore).toBe(0);
    expect(confirmed.mastery).toBe('vague');
    expect(confirmed.linkedNodeIds.length).toBeGreaterThanOrEqual(1);
    process = useAppStore.getState().kb.learningProcesses.find((item) => item.id === started.processId)!;
    expect(process.status).toBe('completed');
    expect(process.skippedQuiz).toBe(true);
    expect(process.bestScore).toBe(0);
    for (const nodeId of confirmed.linkedNodeIds) {
      expect(useAppStore.getState().kb.nodes.find((node) => node.id === nodeId)).toBeTruthy();
    }

    // 补测：全部照参考答案作答，演示模式应给出高分。
    const completed = useAppStore.getState().kb.learningProcesses.find((item) => item.id === started.processId)!;
    const quiz = await generateLearningQuiz(completed, useAppStore.getState().kb, completed.summary);
    expect(quiz.questions.length).toBeGreaterThanOrEqual(2);
    useAppStore.getState().setLearningQuiz(started.processId, quiz.questions);
    const answers: Record<string, string> = {};
    for (const question of quiz.questions) {
      answers[question.id] = question.type === 'choice' ? String(question.answerIndex ?? 0) : question.answer;
    }
    const high = await gradeLearningQuiz(quiz.questions, answers);
    expect(high.score).toBe(100);
    const highAttempt: LearningQuizAttempt = {
      id: 'attempt-high',
      answers,
      marks: high.marks,
      score: high.score,
      takenAt: new Date().toISOString(),
    };
    useAppStore.getState().recordLearningQuizAttempt(started.processId, highAttempt);
    process = useAppStore.getState().kb.learningProcesses.find((item) => item.id === started.processId)!;
    expect(process.bestScore).toBe(100);
    expect(process.mastery).toBe('transfer');
    expect(process.skippedQuiz).toBe(false);
    for (const nodeId of confirmed.linkedNodeIds) {
      expect(useAppStore.getState().kb.nodes.find((node) => node.id === nodeId)?.mastery).toBe('transfer');
    }

    // 再次低分不会覆盖最高分。
    const low = await gradeLearningQuiz(quiz.questions, {});
    const lowAttempt: LearningQuizAttempt = {
      id: 'attempt-low',
      answers: {},
      marks: low.marks,
      score: low.score,
      takenAt: new Date().toISOString(),
    };
    useAppStore.getState().recordLearningQuizAttempt(started.processId, lowAttempt);
    process = useAppStore.getState().kb.learningProcesses.find((item) => item.id === started.processId)!;
    expect(process.bestScore).toBe(100);
    expect(process.mastery).toBe('transfer');
    expect(process.quiz?.attempts).toHaveLength(2);
  });

  it('最终整理 JSON 归一化：识别已有节点、保留路径，并过滤只有简短说明的关键词节点', () => {
    const kb = createSeedState(new Date('2026-12-29T14:00:00+08:00'));
    const existing = kb.nodes.find((node) => node.name === '极限')!;
    const parsed = normalizeLearningSummaryPayload(
      {
        title: '极限与变化',
        analysis: '## 解析\n\n这是处理后的解析，不是对话原文。',
        nodes: [
          {
            name: '极限',
            aliases: ['limit'],
            summary: '更新后的极限简介。',
            keywords: ['极限'],
            tags: ['微积分'],
            domainName: '微积分入门',
            existingId: existing.id,
            updateExisting: true,
          },
          { name: '新词', summary: '只有简短说明。', domainName: '我的知识' },
          { name: '导数', summary: '由本次学习串起来的导数。', domainName: '微积分入门' },
        ],
        edges: [
          { fromName: '极限', toName: '导数', type: 'hard', strength: 'must', skippable: false, note: '导数建立在极限之上' },
          { fromName: '新词', toName: '导数', type: 'soft', strength: 'suggest', skippable: true },
        ],
        paths: [
          {
            targetName: '导数',
            title: '从极限到导数',
            kind: 'standard',
            steps: [
              { nodeName: '极限', title: '先理解极限', detail: '极限是导数的基础。' },
              { nodeName: '导数', title: '再理解导数', detail: '理解瞬时变化率。' },
            ],
            recommended: true,
          },
        ],
      },
      kb,
    );
    expect(parsed.nodes.find((node) => node.name === '极限')).toMatchObject({
      existingId: existing.id,
      updateExisting: true,
    });
    expect(parsed.edges).toHaveLength(2);
    expect(parsed.paths[0].title).toBe('从极限到导数');
    const constrained = applyBriefOnlyConstraint(parsed, ['新词'], kb);
    expect(constrained.nodes.map((node) => node.name)).toEqual(['极限', '导数']);
    expect(constrained.edges).toHaveLength(1);
    expect(constrained.edges[0].fromName).toBe('极限');

    const onlyFiltered = applyBriefOnlyConstraint(
      {
        ...parsed,
        nodes: parsed.nodes.filter((node) => node.name === '新词'),
        edges: [],
        paths: [],
      },
      ['新词'],
      kb,
    );
    expect(onlyFiltered.nodes).toHaveLength(1);
    expect(onlyFiltered.nodes[0].name).toBe('极限与变化');
  });

  it('理解度、理解程度与分数映射符合低分最低、最高分用于覆盖', () => {
    expect(scoreToMastery(0)).toBe('vague');
    expect(scoreToMastery(39)).toBe('vague');
    expect(scoreToMastery(40)).toBe('recognize');
    expect(scoreToMastery(60)).toBe('recall');
    expect(scoreToMastery(75)).toBe('apply');
    expect(scoreToMastery(90)).toBe('transfer');
  });
});
