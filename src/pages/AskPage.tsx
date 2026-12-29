import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  Compass,
  History,
  PenLine,
  RotateCw,
  Sparkles,
} from 'lucide-react';
import { useAppStore } from '../store';
import { useAuthStore } from '../auth';
import { Modal } from '../components/ui';
import { MarkdownView } from '../components/MarkdownView';
import { AskComposer } from '../components/ask/Composer';
import { LearningResultModal } from '../components/learning/LearningResultModal';
import { buildDiscoverQuestions } from '../lib/discover';
import { timeGreeting } from '../lib/date';
import { findNodeByName } from '../lib/graph';
import {
  briefMessageOf,
  findLearningConversation,
} from '../lib/learning';
import {
  answerLearningConversation,
  DETAIL_REQUEST_PROMPT,
  summarizeLearningProcess,
} from '../ai/learning';
import type { LearningConversation, LearningProcess } from '../types';
import '../styles/ask.css';
import '../styles/learning.css';

const WELCOME_LINES = [
  '每一个好问题，都是理解的起点。',
  '把困惑说出来，答案会慢慢长出来。',
  '从一个问题出发，让知识彼此相连。',
  '今天，想弄明白什么？',
  '沿着好奇心，再往前走一步。',
  '把不懂的地方问清楚，也是一种进步。',
  '知识不是背下来的，而是想明白的。',
  '你的下一个理解，藏在下一个问题里。',
];

function pickWelcome(avoid?: string): string {
  const pool = avoid ? WELCOME_LINES.filter((line) => line !== avoid) : WELCOME_LINES;
  return pool[Math.floor(Math.random() * pool.length)] ?? WELCOME_LINES[0];
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function truncate(text: string, max = 24): string {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

function processStatusLabel(process: LearningProcess): string {
  if (process.status === 'completed') return '已入库';
  if (process.status === 'reviewing') return '整理待确认';
  return '进行中';
}

type BusyKind = 'answer' | 'brief' | 'detail' | 'summary';
type BusyState = { kind: BusyKind; conversationId?: string } | null;
type KeywordModalState =
  | { type: 'library'; nodeId: string }
  | { type: 'keyword'; keyword: string; conversationId: string }
  | null;

export function AskPage() {
  const navigate = useNavigate();
  const kb = useAppStore((s) => s.kb);
  const storedUserName = useAppStore((s) => s.settings.userName);
  const authUserName = useAuthStore((s) => s.account?.username);
  const activeProcessId = useAppStore((s) => s.ui.activeLearningProcessId);
  const username = authUserName?.trim() || storedUserName?.trim() || '学习者';

  const [input, setInput] = useState('');
  const [welcome, setWelcome] = useState(() => pickWelcome());
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState<BusyState>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [keywordModal, setKeywordModal] = useState<KeywordModalState>(null);
  const [resultOpen, setResultOpen] = useState(false);

  const busyRef = useRef<BusyState>(null);
  const leavingRef = useRef(false);
  const leavingTimer = useRef<number | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const threadEndRef = useRef<HTMLDivElement | null>(null);

  const activeProcess = activeProcessId
    ? kb.learningProcesses.find((process) => process.id === activeProcessId)
    : undefined;
  const activeConversation =
    activeProcess?.conversations.find((conversation) => conversation.id === activeProcess.activeConversationId) ??
    activeProcess?.conversations[0];

  const historyProcesses = useMemo(
    () =>
      [...kb.learningProcesses]
        .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))
        .slice(0, 4),
    [kb.learningProcesses],
  );
  const discover = useMemo(() => buildDiscoverQuestions(kb, 4), [kb]);

  const updateBusy = useCallback((next: BusyState) => {
    busyRef.current = next;
    setBusy(next);
  }, []);

  useEffect(() => {
    return () => {
      if (leavingTimer.current !== null) window.clearTimeout(leavingTimer.current);
    };
  }, []);

  const runAnswer = useCallback(
    async (
      processId: string,
      conversationId: string,
      explicitMode?: 'answer' | 'brief' | 'detail',
    ) => {
      if (busyRef.current) return;
      const state = useAppStore.getState();
      const process = state.kb.learningProcesses.find((item) => item.id === processId);
      if (!process || process.status !== 'active') return;
      let conversation = conversationById(process, conversationId);
      if (!conversation) return;
      const hasBrief = conversation.messages.some(
        (message) => message.role === 'assistant' && message.kind === 'brief',
      );
      const hasDetail = conversation.messages.some(
        (message) => message.role === 'assistant' && message.kind === 'detailed',
      );
      const last = conversation.messages[conversation.messages.length - 1];
      let mode = explicitMode;
      if (!mode) {
        if (conversation.kind === 'keyword' && !hasBrief) mode = 'brief';
        else if (conversation.kind === 'keyword' && !hasDetail && last?.hidden) mode = 'detail';
        else if (last?.role === 'user') mode = 'answer';
        else return;
      }
      if (mode === 'detail') {
        const hasPrompt = conversation.messages.some(
          (message) => message.hidden && message.content === DETAIL_REQUEST_PROMPT,
        );
        if (!hasPrompt) {
          state.addLearningUserMessage(processId, conversationId, DETAIL_REQUEST_PROMPT, { hidden: true });
          conversation =
            conversationById(
              useAppStore.getState().kb.learningProcesses.find((item) => item.id === processId),
              conversationId,
            ) ?? conversation;
        }
      }
      const lastNow = conversation.messages[conversation.messages.length - 1];
      if (!lastNow || lastNow.role !== 'user') return;
      const kind: BusyKind = mode === 'brief' ? 'brief' : mode === 'detail' ? 'detail' : 'answer';
      updateBusy({ kind, conversationId });
      setErrors((prev) => {
        if (!(conversationId in prev)) return prev;
        const next = { ...prev };
        delete next[conversationId];
        return next;
      });
      try {
        const latest = useAppStore.getState();
        const result = await answerLearningConversation(conversation, latest.kb, latest.settings);
        useAppStore.getState().addLearningAssistantMessage(processId, conversationId, {
          content: result.answer,
          modelContent: result.raw,
          kind: mode === 'brief' ? 'brief' : mode === 'detail' ? 'detailed' : 'answer',
          suggestions: result.suggestions,
          provider: result.provider,
          fallbackNotice: result.fallbackNotice,
        });
        if (result.fallbackNotice) useAppStore.getState().toast(result.fallbackNotice, 'info');
      } catch (error) {
        setErrors((prev) => ({ ...prev, [conversationId]: errorMessage(error) }));
      } finally {
        updateBusy(null);
      }
    },
    [updateBusy],
  );

  /* ------------------------- 自动：进入关键词页后追加详解 ------------------------- */

  useEffect(() => {
    if (!activeProcess || activeProcess.status !== 'active' || !activeConversation) return;
    if (activeConversation.kind !== 'keyword' || activeConversation.detailLoaded) return;
    if (!briefMessageOf(activeConversation)) return;
    if (errors[activeConversation.id]) return;
    if (busyRef.current) return;
    void runAnswer(activeProcess.id, activeConversation.id, 'detail');
  }, [activeProcess, activeConversation, errors, busy, runAnswer]);

  /* ------------------------- 自动：整理中打开结果确认面板 ------------------------- */

  useEffect(() => {
    if (!activeProcess) return;
    if (activeProcess.status === 'reviewing' && activeProcess.summary) setResultOpen(true);
  }, [activeProcess?.id, activeProcess?.status]);

  /* ------------------------------ 自动滚动到对话末尾 ------------------------------ */

  useEffect(() => {
    if (!activeProcess) return;
    const timer = window.setTimeout(() => {
      threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [activeProcess?.id, activeConversation?.id, activeConversation?.messages.length, busy]);

  const startFromHome = (raw: string) => {
    const question = raw.trim();
    if (!question || busyRef.current || leavingRef.current) return;
    setLeaving(true);
    leavingRef.current = true;
    setKeywordModal(null);
    setResultOpen(false);
    setSummaryError(null);
    setErrors({});
    const { processId, conversationId } = useAppStore.getState().createLearningProcess(question);
    if (leavingTimer.current !== null) window.clearTimeout(leavingTimer.current);
    leavingTimer.current = window.setTimeout(() => {
      leavingTimer.current = null;
      leavingRef.current = false;
      setLeaving(false);
      setInput('');
    }, 300);
    void runAnswer(processId, conversationId);
  };

  const handleNewQuestion = () => {
    if (busyRef.current) return;
    if (leavingTimer.current !== null) {
      window.clearTimeout(leavingTimer.current);
      leavingTimer.current = null;
    }
    leavingRef.current = false;
    setLeaving(false);
    setInput('');
    setWelcome((previous) => pickWelcome(previous));
    setKeywordModal(null);
    setResultOpen(false);
    setSummaryError(null);
    setErrors({});
    useAppStore.getState().clearActiveLearningProcess();
  };

  const handleSelectProcess = (processId: string) => {
    if (busyRef.current || leavingRef.current) return;
    setKeywordModal(null);
    setResultOpen(false);
    setSummaryError(null);
    useAppStore.getState().openLearningProcess(processId);
  };

  const handleSwitchConversation = (conversationId: string) => {
    if (!activeProcess) return;
    setKeywordModal(null);
    useAppStore.getState().setActiveLearningConversation(activeProcess.id, conversationId);
  };

  const handleFollowUp = (raw: string) => {
    if (!activeProcess || !activeConversation || busyRef.current) return;
    if (activeProcess.status !== 'active') return;
    if (errors[activeConversation.id]) return;
    if (activeConversation.kind === 'keyword' && (!briefMessageOf(activeConversation) || !activeConversation.detailLoaded)) {
      return;
    }
    const question = raw.trim();
    if (!question) return;
    const messageId = useAppStore
      .getState()
      .addLearningUserMessage(activeProcess.id, activeConversation.id, question);
    if (!messageId) return;
    setInput('');
    void runAnswer(activeProcess.id, activeConversation.id);
  };

  const handleKeywordClick = (keyword: string, originMessageId: string) => {
    const state = useAppStore.getState();
    const processNow = state.kb.learningProcesses.find((item) => item.id === state.ui.activeLearningProcessId);
    if (!processNow) return;
    const node = findNodeByName(state.kb, keyword);
    if (node) {
      setKeywordModal({ type: 'library', nodeId: node.id });
      return;
    }
    if (processNow.status !== 'active') {
      state.toast('本次学习已结束；要探索新内容，请先开始新的提问。', 'info');
      return;
    }
    if (busyRef.current) {
      state.toast('上一段内容还在生成，请稍候。', 'info');
      return;
    }
    const ensured = state.ensureLearningKeywordConversation(processNow.id, keyword, originMessageId);
    if (!ensured) return;
    setKeywordModal({
      type: 'keyword',
      keyword,
      conversationId: ensured.conversationId,
    });
    const latestProcess = useAppStore
      .getState()
      .kb.learningProcesses.find((item) => item.id === processNow.id);
    const child = latestProcess?.conversations.find(
      (conversation) => conversation.id === ensured.conversationId,
    );
    if (child && !briefMessageOf(child)) {
      void runAnswer(processNow.id, ensured.conversationId);
    }
  };

  const handleOpenKeywordTab = () => {
    if (!activeProcess || !keywordModal || keywordModal.type !== 'keyword') return;
    if (busyRef.current) return;
    const child = activeProcess.conversations.find(
      (conversation) => conversation.id === keywordModal.conversationId,
    );
    if (!child || !briefMessageOf(child)) return;
    setKeywordModal(null);
    useAppStore.getState().setActiveLearningConversation(activeProcess.id, child.id);
  };

  const handleKeywordUnderstood = () => {
    if (!activeProcess || !keywordModal || keywordModal.type !== 'keyword') return;
    useAppStore.getState().markLearningConversationUnderstood(
      activeProcess.id,
      keywordModal.conversationId,
      true,
    );
    setKeywordModal(null);
  };

  const handleEndLearning = async () => {
    if (!activeProcess || busyRef.current) return;
    if (activeProcess.status !== 'active') {
      setResultOpen(true);
      return;
    }
    setSummaryError(null);
    updateBusy({ kind: 'summary' });
    try {
      const state = useAppStore.getState();
      const latestProcess = state.kb.learningProcesses.find((item) => item.id === activeProcess.id) ?? activeProcess;
      const result = await summarizeLearningProcess(latestProcess, state.kb, state.settings);
      if (result.fallbackNotice) useAppStore.getState().toast(result.fallbackNotice, 'info');
      useAppStore.getState().saveLearningSummary(activeProcess.id, result.summary);
      setResultOpen(true);
    } catch (error) {
      setSummaryError(errorMessage(error));
      useAppStore.getState().toast(`整理失败：${errorMessage(error)}`, 'error');
    } finally {
      updateBusy(null);
    }
  };

  const retryConversation = (conversationId: string) => {
    if (!activeProcess || busyRef.current) return;
    void runAnswer(activeProcess.id, conversationId);
  };

  /* --------------------------------- 弹窗数据 --------------------------------- */

  const keywordNode =
    keywordModal?.type === 'library' ? kb.nodes.find((node) => node.id === keywordModal.nodeId) : undefined;
  const keywordConversation =
    keywordModal?.type === 'keyword'
      ? activeProcess?.conversations.find((conversation) => conversation.id === keywordModal.conversationId)
      : undefined;
  const keywordBrief = keywordConversation ? briefMessageOf(keywordConversation) : undefined;
  const keywordBusy =
    keywordModal?.type === 'keyword' &&
    busy?.kind === 'brief' &&
    busy.conversationId === keywordModal.conversationId;
  const keywordError =
    keywordModal?.type === 'keyword' ? errors[keywordModal.conversationId] : undefined;

  /* --------------------------------- 首页 --------------------------------- */

  if (!activeProcess || leaving) {
    const now = new Date();
    const greeting = timeGreeting(now);
    return (
      <div className={`page ask-page ask-page--hero ask-page--home${leaving ? ' is-leaving' : ''}`} aria-busy={leaving}>
        <div className="ask-home-top">
          <h1 className="ask-home-title">
            <span className="ask-home-line">{greeting}，{username}</span>
            <span className="ask-home-line">{welcome}</span>
          </h1>
          <div className="ask-home-composer">
            <AskComposer
              variant="hero"
              value={input}
              onChange={setInput}
              onSubmit={() => startFromHome(input)}
              loading={leaving}
              inputRef={inputRef}
              autoFocus
            />
          </div>
        </div>

        <div className="ask-home-lists">
          <section className="ask-home-col" aria-label="历史提问">
            <div className="ask-home-col-head">
              <History size={13} aria-hidden="true" />
              <span className="ask-home-col-label">历史提问</span>
            </div>
            {historyProcesses.length > 0 ? (
              <div className="ask-home-list">
                {historyProcesses.map((process) => (
                  <button
                    key={process.id}
                    type="button"
                    className="ask-home-item"
                    onClick={() => handleSelectProcess(process.id)}
                    title={process.title}
                    disabled={leaving || Boolean(busy)}
                  >
                    <span className="ask-home-item-text">{process.title}</span>
                    <span className="ask-home-item-meta">{processStatusLabel(process)}</span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="ask-home-empty">还没有提问，从一个问题开始吧。</p>
            )}
          </section>

          <section className="ask-home-col" aria-label="猜你想问">
            <div className="ask-home-col-head">
              <Compass size={13} aria-hidden="true" />
              <span className="ask-home-col-label">猜你想问</span>
            </div>
            <div className="ask-home-list">
              {discover.map((item) => (
                <button
                  key={item.question}
                  type="button"
                  className="ask-home-item ask-home-item--discover"
                  onClick={() => startFromHome(item.question)}
                  disabled={leaving || Boolean(busy)}
                  title={item.question}
                >
                  <span className="ask-home-item-text">{item.question}</span>
                  <span className="ask-home-item-meta">{item.tag}</span>
                  <ArrowUpRight size={13} className="ask-home-item-arrow" aria-hidden="true" />
                </button>
              ))}
            </div>
          </section>
        </div>
      </div>
    );
  }

  /* --------------------------------- 工作区 --------------------------------- */

  const activeError = activeConversation ? errors[activeConversation.id] : undefined;
  const activeBrief = activeConversation?.kind === 'keyword' ? briefMessageOf(activeConversation) : undefined;
  const activeDetail = activeConversation?.kind === 'keyword' ? activeConversation.detailLoaded : true;
  const conversationBusy = busy?.kind !== 'summary' && busy?.conversationId === activeConversation?.id;
  const finishing = busy?.kind === 'summary';
  const processHasErrors = activeProcess.conversations.some((conversation) => Boolean(errors[conversation.id]));
  const topicConversation = activeProcess.conversations.find((conversation) => conversation.kind === 'topic');
  const hasTopicAnswer = Boolean(
    topicConversation?.messages.some((message) => message.role === 'assistant' && !message.hidden),
  );
  const canFinish = activeProcess.status === 'active' && !busy && !processHasErrors && hasTopicAnswer;
  const composerDisabled =
    activeProcess.status !== 'active' ||
    Boolean(busy) ||
    Boolean(activeError) ||
    (activeConversation?.kind === 'keyword' && (!activeBrief || !activeDetail));
  const composerLoading = Boolean(conversationBusy && busy && busy.kind !== 'summary');

  return (
    <>
      <div className="page ask-page ask-page--workspace">
        <div className="ask-session-top learn-topbar">
          <div className="ask-session-eyebrow">
            <span className="eyebrow">ASK · 学习过程</span>
            <span className="ask-session-time mono">
              {finishing
                ? '正在整理…'
                : activeProcess.status === 'reviewing'
                  ? '整理待确认'
                  : activeProcess.status === 'completed'
                    ? '已入库'
                    : `${activeProcess.conversations.length} 个对话`}
            </span>
          </div>
          <button
            type="button"
            className="btn btn-secondary ask-new-btn ask-new-btn--lg"
            onClick={handleNewQuestion}
            disabled={Boolean(busy)}
          >
            <PenLine size={16} />
            新提问
          </button>
        </div>

        <div className="learn-tabs" role="tablist" aria-label="学习过程中的对话">
          {activeProcess.conversations.map((conversation) => {
            const isActive = conversation.id === activeConversation?.id;
            const label =
              conversation.kind === 'topic'
                ? `主题 · ${truncate(activeProcess.title, 30)}`
                : `关键词 · ${truncate(conversation.keyword || conversation.title, 24)}`;
            return (
              <button
                key={conversation.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                className={`learn-tab${isActive ? ' is-active' : ''}`}
                onClick={() => handleSwitchConversation(conversation.id)}
                title={label}
              >
                <span className="learn-tab-kind">{conversation.kind === 'topic' ? '主题' : '关键词'}</span>
                <span className="learn-tab-title">
                  {conversation.kind === 'topic' ? truncate(activeProcess.title, 26) : truncate(conversation.keyword || conversation.title, 22)}
                </span>
                {conversation.kind === 'keyword' && conversation.understood && (
                  <Check size={13} className="learn-tab-check" aria-label="已理解" />
                )}
              </button>
            );
          })}
        </div>

        <div className="learn-thread" role="log" aria-label="学习对话">
          <div className="learn-thread-inner">
            {activeConversation?.messages.map((message) => {
              if (message.hidden) return null;
              if (message.role === 'user') {
                return (
                  <div className="ask-turn-question" key={message.id}>
                    <p>{message.content}</p>
                    <span className="ask-turn-role" aria-hidden="true">
                      你
                    </span>
                  </div>
                );
              }
              const isBrief = message.kind === 'brief';
              return (
                <div
                  className={`learn-answer-card card${isBrief ? ' is-brief' : ''}`}
                  key={message.id}
                >
                  {activeConversation.kind === 'keyword' && (
                    <div className="learn-answer-kicker mono">
                      {message.kind === 'detailed' ? '详细回答' : message.kind === 'brief' ? '简短解释' : '回答'}
                    </div>
                  )}
                  <MarkdownView
                    text={message.content}
                    boldKeywords
                    onKeyword={(keyword) => handleKeywordClick(keyword, message.id)}
                    className="learn-answer-body"
                  />
                  {message.fallbackNotice && (
                    <div className="learn-fallback" role="status">
                      <AlertTriangle size={14} aria-hidden="true" />
                      <span>{message.fallbackNotice}</span>
                    </div>
                  )}
                  {(message.suggestions?.length ?? 0) > 0 && !isBrief && (
                    <div className="learn-guesses">
                      <div className="learn-guesses-label">
                        <Sparkles size={13} aria-hidden="true" />
                        <span>猜你想问</span>
                      </div>
                      <div className="learn-guess-list">
                        {message.suggestions?.map((question) => (
                          <button
                            key={question}
                            type="button"
                            className="learn-guess-chip"
                            onClick={() => handleFollowUp(question)}
                            disabled={
                              activeProcess.status !== 'active' ||
                              Boolean(busy) ||
                              Boolean(activeError) ||
                              (activeConversation.kind === 'keyword' && (!activeBrief || !activeDetail))
                            }
                          >
                            <span>{question}</span>
                            <ArrowUpRight size={13} aria-hidden="true" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {activeConversation && conversationBusy && busy && busy.kind !== 'summary' && (
              <div className="learn-answer-card card learn-answer-card--loading" aria-live="polite" aria-busy="true">
                <span className="spinner" />
                <span>
                  {busy.kind === 'detail'
                    ? '正在展开详细解释…'
                    : busy.kind === 'brief'
                      ? '正在生成简短说明…'
                      : '正在生成回答…'}
                </span>
              </div>
            )}

            {activeConversation && activeError && (
              <div className="learn-answer-error card" role="alert">
                <div className="learn-answer-error-head">
                  <AlertTriangle size={16} aria-hidden="true" />
                  <span>这段回答没有生成成功</span>
                </div>
                <p>{activeError}</p>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => retryConversation(activeConversation.id)}
                  disabled={Boolean(busy)}
                >
                  <RotateCw size={14} />
                  重试
                </button>
              </div>
            )}

            <div ref={threadEndRef} aria-hidden="true" />
          </div>
        </div>

        <div className="learn-footer">
          {activeProcess.status === 'active' && (
            <>
              {activeConversation?.kind === 'keyword' && activeBrief && (
                <div className="learn-child-bar">
                  {activeConversation.understood ? (
                    <span className="learn-child-understood">
                      <Check size={14} aria-hidden="true" />
                      已理解这个关键词
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() =>
                        useAppStore
                          .getState()
                          .markLearningConversationUnderstood(activeProcess.id, activeConversation.id, true)
                      }
                      disabled={Boolean(busy)}
                    >
                      我理解了
                    </button>
                  )}
                </div>
              )}
              <div className="learn-composer-wrap">
                <AskComposer
                  variant="follow"
                  value={input}
                  onChange={setInput}
                  onSubmit={() => handleFollowUp(input)}
                  loading={composerLoading}
                  disabled={composerDisabled}
                  inputRef={inputRef}
                  placeholder={
                    activeConversation?.kind === 'keyword'
                      ? `围绕「${activeConversation.keyword || activeConversation.title}」继续追问…`
                      : '继续追问，或换一个角度问问…'
                  }
                />
              </div>
              {busy?.kind === 'summary' ? (
                <div className="learn-finish-banner is-busy" role="status">
                  <span className="spinner" />
                  <span>AI 正在结合整段学习过程和已有知识整理本次学习…</span>
                </div>
              ) : (
                <div className="learn-finish-row">
                  <span className="learn-finish-note">
                    {activeConversation?.kind === 'keyword'
                      ? '关键词对话只用于补充理解，不单独做测试。'
                      : '学完后整理一次；不答卷时理解度按最低计算。'}
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm learn-end-btn"
                    onClick={() => void handleEndLearning()}
                    disabled={!canFinish}
                    title={
                      !hasTopicAnswer
                        ? '先完成一次主题回答，再结束学习'
                        : processHasErrors
                          ? '还有未完成的回答，请先重试'
                          : busy
                            ? '当前还有内容正在生成'
                            : '结束本次学习，生成整理与理解问卷'
                    }
                  >
                    <Sparkles size={14} />
                    结束本次学习并整理
                  </button>
                </div>
              )}
              {summaryError && (
                <div className="learn-finish-error" role="alert">
                  <AlertTriangle size={14} />
                  <span>整理失败：{summaryError}。可以再次点击按钮重试。</span>
                </div>
              )}
            </>
          )}

          {activeProcess.status === 'reviewing' && (
            <div className="learn-finish-banner">
              <div>
                <div className="learn-finish-banner-title">本次学习已结束，整理结果等待确认</div>
                <div className="learn-finish-banner-desc">
                  按你的选择整体确认入库，不逐项修改；理解度由最后的小测决定。
                </div>
              </div>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setResultOpen(true)}
              >
                查看整理与确认
              </button>
            </div>
          )}

          {activeProcess.status === 'completed' && (
            <div className="learn-finish-banner is-completed">
              <div>
                <div className="learn-finish-banner-title">
                  <Check size={15} aria-hidden="true" />
                  本次学习已入库
                </div>
                <div className="learn-finish-banner-desc">
                  {activeProcess.bestScore !== undefined && activeProcess.bestScore > 0
                    ? `理解度：${Math.round(activeProcess.bestScore)} 分。可以查看整理结果，或重新测验刷新最高分。`
                    : '这次没有做测验，理解度按最低计算。之后仍可补测，最高分覆盖旧结果。'}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setResultOpen(true)}
              >
                查看整理与测验
              </button>
            </div>
          )}
        </div>
      </div>

      <Modal
        open={Boolean(keywordModal)}
        onClose={() => setKeywordModal(null)}
        title={
          keywordNode?.name ??
          keywordConversation?.keyword ??
          (keywordModal?.type === 'keyword' ? keywordModal.keyword : '知识查看')
        }
        subtitle={
          keywordModal?.type === 'library'
            ? '来自你的知识库 · 这里只显示简介；想不起来可以进入知识详情页。'
            : '不在知识库中 · 先看简短说明，仍有疑问可以进入详细对话。'
        }
        icon={<Sparkles size={19} />}
        size="md"
        className="learn-keyword-modal"
        footer={
          keywordModal?.type === 'library' ? (
            <>
              <button type="button" className="btn btn-ghost" onClick={() => setKeywordModal(null)}>
                关闭
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!keywordNode}
                onClick={() => {
                  if (!keywordNode) return;
                  setKeywordModal(null);
                  navigate(`/knowledge/${keywordNode.id}`);
                }}
              >
                仍不理解，查看知识详情
              </button>
            </>
          ) : (
            <>
              <button type="button" className="btn btn-ghost" onClick={() => setKeywordModal(null)}>
                关闭
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={handleKeywordUnderstood}
                disabled={!keywordBrief || Boolean(keywordBusy)}
              >
                我理解了
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleOpenKeywordTab}
                disabled={
                  !keywordBrief ||
                  Boolean(keywordBusy) ||
                  activeProcess.status !== 'active' ||
                  Boolean(busy)
                }
              >
                仍不理解，查看详解
              </button>
            </>
          )
        }
      >
        {keywordModal?.type === 'library' && (
          <div className="learn-word-summary">
            {keywordNode ? (
              <>
                <MarkdownView text={keywordNode.summary} />
                <p className="learn-word-hint">
                  完整的学习路径和历史说明在知识详情页中；看完简介还是想不起来，再进入详情页。
                </p>
              </>
            ) : (
              <p>这条知识已经不在知识库中。</p>
            )}
          </div>
        )}
        {keywordModal?.type === 'keyword' && (
          <div className="learn-word-summary">
            {keywordBusy && !keywordBrief ? (
              <div className="learn-word-loading">
                <span className="spinner" />
                <span>正在生成简短说明…</span>
              </div>
            ) : keywordError && !keywordBrief ? (
              <div className="learn-answer-error card" role="alert">
                <div className="learn-answer-error-head">
                  <AlertTriangle size={16} />
                  <span>简短说明没有生成成功</span>
                </div>
                <p>{keywordError}</p>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    if (!activeProcess || !keywordModal) return;
                    retryConversation(keywordModal.conversationId);
                  }}
                  disabled={Boolean(busy)}
                >
                  <RotateCw size={14} />
                  重试
                </button>
              </div>
            ) : keywordBrief ? (
              <>
                <MarkdownView text={keywordBrief.content} />
                <p className="learn-word-hint">
                  这只是简短说明。如果还想深入理解，进入新的关键词对话查看详细回答。
                </p>
              </>
            ) : (
              <div className="learn-word-loading">
                <span className="spinner" />
                <span>正在准备简短说明…</span>
              </div>
            )}
          </div>
        )}
      </Modal>

      <LearningResultModal
        processId={activeProcess.id}
        open={resultOpen}
        onClose={() => setResultOpen(false)}
      />
    </>
  );
}

function conversationById(
  process: LearningProcess | undefined,
  conversationId: string,
): LearningConversation | undefined {
  return findLearningConversation(process, conversationId);
}

export default AskPage;
