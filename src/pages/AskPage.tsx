import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Compass,
  History,
  MessageCircleQuestion,
  PenLine,
  RotateCw,
  Sparkles,
} from 'lucide-react';
import { useAppStore } from '../store';
import { useAuthStore } from '../auth';
import { ask } from '../ai/service';
import { Badge } from '../components/ui';
import { MarkdownView } from '../components/MarkdownView';
import { AskComposer } from '../components/ask/Composer';
import { DraftStrip } from '../components/ask/DraftStrip';
import { buildDiscoverQuestions } from '../lib/discover';
import { formatDate, formatDateTime, timeGreeting } from '../lib/date';
import type { KnowledgeBaseState, QASession } from '../types';
import '../styles/ask.css';

/** 欢迎语：每次进入页面或开始新提问时随机换一句，但不与上一次重复。 */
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

function threadKey(session: QASession): string {
  return session.threadId || session.id;
}

interface ThreadSummary {
  key: string;
  latest: QASession;
}

/** 按对话线程归并历史提问：同一条线程只保留最新的一轮，避免追问刷屏。 */
function collectThreads(kb: KnowledgeBaseState, limit = 4): ThreadSummary[] {
  const latestByThread = new Map<string, QASession>();
  for (const session of kb.qaSessions) {
    const key = threadKey(session);
    const current = latestByThread.get(key);
    if (!current || (session.createdAt ?? '').localeCompare(current.createdAt ?? '') > 0) {
      latestByThread.set(key, session);
    }
  }
  return [...latestByThread.entries()]
    .map(([key, latest]) => ({ key, latest }))
    .sort((a, b) => (b.latest.createdAt ?? '').localeCompare(a.latest.createdAt ?? ''))
    .slice(0, limit);
}

interface AskError {
  message: string;
  question: string;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function uniqueStrings(items: string[] | undefined): string[] {
  return [...new Set((items ?? []).map((item) => item.trim()).filter(Boolean))];
}

/** 回答区域内的行内错误卡片：重试 / 改用演示模式重试。 */
function AskErrorCard({
  error,
  mode,
  onRetry,
  onMockRetry,
}: {
  error: AskError;
  mode: 'mock' | 'openai';
  onRetry: () => void;
  onMockRetry: () => void;
}) {
  return (
    <section className="ask-error" role="alert" aria-label="回答生成失败">
      <div className="ask-error-icon" aria-hidden="true">
        <AlertTriangle size={19} />
      </div>
      <div className="ask-error-main">
        <div className="ask-error-title">这次回答没有生成成功</div>
        <div className="ask-error-msg">{error.message || '未知错误，请稍后重试。'}</div>
        <div className="ask-error-question">
          <span className="mono">未完成的问题</span>
          <span>{error.question}</span>
        </div>
        <div className="ask-error-hint">
          {mode === 'openai'
            ? '可以重试一次；也可以改用演示模式继续，演示模式不联网，同样能走完整个学习流程。'
            : '你的问题还在，不会丢失。点击「重试」再试一次即可。'}
        </div>
        <div className="ask-error-actions">
          <button type="button" className="btn btn-primary btn-sm" onClick={onRetry}>
            <RotateCw size={14} />
            重试
          </button>
          {mode === 'openai' && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={onMockRetry}>
              <Sparkles size={14} />
              改用演示模式重试
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

/** 加载中的回答占位。问题已经上移，等待正文弹出。 */
function AskLoadingCard() {
  return (
    <section className="ask-answer ask-answer--loading card" aria-live="polite" aria-busy="true">
      <div className="ask-loading">
        <div className="ask-loading-head">
          <span className="ask-loading-orb" aria-hidden="true">
            <span className="spinner" />
            <Sparkles size={13} />
          </span>
          <div>
            <div className="ask-loading-eyebrow mono">THINKING · 图式生长正在梳理</div>
            <div className="ask-loading-title">正在生成独立的回答，并从回答中抽取要点…</div>
          </div>
        </div>
        <p className="ask-loading-sub">
          回答不会先被个人知识库改写。生成后，要点会整理成一份待整理的学习小结，由你确认后才会写入知识库。
        </p>
        <div className="ask-loading-lines" aria-hidden="true">
          <span />
          <span />
          <span />
          <span />
        </div>
      </div>
    </section>
  );
}

type AskPhase = 'home' | 'leaving' | 'chat';

export function AskPage() {
  const navigate = useNavigate();
  const kb = useAppStore((s) => s.kb);
  const settings = useAppStore((s) => s.settings);
  const activeSessionId = useAppStore((s) => s.ui.activeSessionId);
  const createQAResult = useAppStore((s) => s.createQAResult);
  const startExplore = useAppStore((s) => s.startExplore);
  const selectQASession = useAppStore((s) => s.selectQASession);
  const newQuestion = useAppStore((s) => s.newQuestion);
  const openDraftModal = useAppStore((s) => s.openDraftModal);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const toast = useAppStore((s) => s.toast);
  const username = useAuthStore((s) => s.account?.username)?.trim() || settings.userName?.trim() || '学习者';

  const activeSession = activeSessionId ? kb.qaSessions.find((s) => s.id === activeSessionId) : undefined;

  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [error, setError] = useState<AskError | null>(null);
  const [welcome, setWelcome] = useState(() => pickWelcome());
  const [phase, setPhaseState] = useState<AskPhase>(() => (activeSession ? 'chat' : 'home'));

  const phaseRef = useRef<AskPhase>(phase);
  const changePhase = useCallback((next: AskPhase) => {
    phaseRef.current = next;
    setPhaseState(next);
  }, []);

  const loadingRef = useRef(false);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const errorRef = useRef<HTMLDivElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const transitionTimer = useRef<number | null>(null);
  const lastScrolledRef = useRef<string | null>(activeSession?.id ?? null);

  const historyThreads = useMemo(() => collectThreads(kb, 4), [kb]);
  const discover = useMemo(() => buildDiscoverQuestions(kb, 4), [kb]);

  const threadSessions = useMemo(() => {
    if (!activeSession) return [];
    const key = threadKey(activeSession);
    return kb.qaSessions
      .filter((session) => threadKey(session) === key)
      .slice()
      .sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
  }, [activeSession, kb.qaSessions]);

  useEffect(() => {
    return () => {
      if (transitionTimer.current !== null) window.clearTimeout(transitionTimer.current);
    };
  }, []);

  /** 提交问题：成功则创建会话与待整理小结；失败只记录错误，不创建会话。 */
  const submit = useCallback(
    async (raw: string, options?: { useMock?: boolean }) => {
      const question = raw.trim();
      if (!question || loadingRef.current) return;

      const uiBefore = useAppStore.getState().ui;
      const sessionBefore = uiBefore.activeSessionId
        ? useAppStore.getState().kb.qaSessions.find((s) => s.id === uiBefore.activeSessionId)
        : undefined;
      // 继续提问沿用当前线程；从首页开始的问题则开启新线程。
      const followThread = sessionBefore ? threadKey(sessionBefore) : null;

      loadingRef.current = true;
      setLoading(true);
      setPendingQuestion(question);
      setError(null);

      if (sessionBefore || phaseRef.current === 'chat') {
        // 已经在对话里继续追问：页面不切走，等新一轮问答出现在下方。
        setInput('');
        changePhase('chat');
      } else {
        // 首页：旧内容淡出、上移，随后问题与回答进入会话视图。
        // 过渡期间保留输入框里的问题，让整块输入区带着问题一起向上移出。
        changePhase('leaving');
        if (transitionTimer.current !== null) window.clearTimeout(transitionTimer.current);
        transitionTimer.current = window.setTimeout(() => {
          transitionTimer.current = null;
          setInput('');
          changePhase('chat');
        }, 320);
      }

      try {
        if (options?.useMock) {
          await updateSettings({ mode: 'mock' });
          toast('已改用演示模式，正在重新生成回答。', 'info');
        }
        const kbNow = useAppStore.getState().kb;
        const result = await ask(question, kbNow);
        const session: QASession = followThread
          ? { ...result.session, threadId: followThread }
          : result.session;
        // createQAResult 会把新会话设为 activeSessionId，旧会话仍留在历史中。
        createQAResult({ session, draft: result.draft });
        setPendingQuestion(null);
      } catch (err) {
        setPendingQuestion(null);
        setError({ message: errorMessage(err), question });
      } finally {
        loadingRef.current = false;
        setLoading(false);
      }
    },
    [changePhase, createQAResult, toast, updateSettings],
  );

  const handleNewQuestion = useCallback(() => {
    if (loadingRef.current) return;
    if (transitionTimer.current !== null) {
      window.clearTimeout(transitionTimer.current);
      transitionTimer.current = null;
    }
    setInput('');
    setError(null);
    setPendingQuestion(null);
    setWelcome((previous) => pickWelcome(previous));
    newQuestion();
    changePhase('home');
    window.setTimeout(() => inputRef.current?.focus(), 80);
  }, [changePhase, newQuestion]);

  const handleSelectHistory = useCallback(
    (sessionId: string) => {
      if (loadingRef.current) return;
      if (transitionTimer.current !== null) {
        window.clearTimeout(transitionTimer.current);
        transitionTimer.current = null;
      }
      setInput('');
      setError(null);
      setPendingQuestion(null);
      selectQASession(sessionId);
      changePhase('chat');
    },
    [changePhase, selectQASession],
  );

  const handleKeyword = useCallback(
    (sessionId: string | undefined, keyword: string) => {
      const targetId = sessionId ?? useAppStore.getState().ui.activeSessionId;
      if (!targetId) return;
      // 确保有待整理小结承接这次探究，然后进入解释页。
      startExplore(targetId, keyword);
      navigate('/explain');
    },
    [navigate, startExplore],
  );

  // 出错时把错误卡片滚进视野：追问失败时错误卡片在长回答下方。
  useEffect(() => {
    if (!error) return;
    const timer = window.setTimeout(() => {
      errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [error]);

  // 新一轮回答出现在下方时，自动滚到对话末尾；首次进入已有对话时不打扰。
  const activeId = activeSession?.id ?? null;
  useEffect(() => {
    if (phase !== 'chat') return;
    if (activeId && activeId !== lastScrolledRef.current) {
      lastScrolledRef.current = activeId;
      const timer = window.setTimeout(() => {
        endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
      }, 140);
      return () => window.clearTimeout(timer);
    }
    if (loading && pendingQuestion) {
      const timer = window.setTimeout(() => {
        endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
      }, 80);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [activeId, loading, pendingQuestion, phase]);

  /* ------------------------------ answer turn ------------------------------ */

  const renderTurn = (session: QASession, isLatest: boolean) => {
    const isOpenAI = session.provider === 'openai';
    const providerLabel = isOpenAI ? 'OpenAI 兼容接口' : '演示模式';
    const sourceNote = isOpenAI
      ? `AI 生成 · ${settings.model?.trim() || 'OpenAI 兼容接口'}，仅供参考`
      : 'AI 生成 · 演示模式，仅供参考';
    const keywords = uniqueStrings(session.keywords);
    const followUps = isLatest ? uniqueStrings(session.followUps) : [];
    const keyPoints = (session.keyPoints ?? []).slice(0, 6);
    const draft = session.draftId ? kb.drafts.find((item) => item.id === session.draftId) : undefined;
    const showDraft = draft?.status === 'pending';
    const hasFoot = keywords.length > 0 || followUps.length > 0;

    return (
      <article className="ask-turn" key={session.id} data-session-id={session.id}>
        <div className="ask-turn-question">
          <p>{session.question}</p>
          <span className="ask-turn-role" aria-hidden="true">
            你
          </span>
        </div>

        <section className="ask-answer card" aria-label="图式生长的回答">
          <header className="ask-answer-head">
            <div className="ask-answer-who">
              <span className="ask-answer-seal serif" aria-hidden="true">
                脉
              </span>
              <div className="ask-answer-who-text">
                <div className="ask-answer-title">图式生长的回答</div>
                <div className="ask-answer-source">{sourceNote}</div>
              </div>
            </div>
            <Badge tone={isOpenAI ? 'pine' : 'muted'} dot>
              {providerLabel}
            </Badge>
          </header>

          {session.fallbackNotice && (
            <div className="ask-fallback" role="status">
              <AlertTriangle size={15} aria-hidden="true" />
              <span>{session.fallbackNotice}</span>
            </div>
          )}

          <MarkdownView
            text={session.answer}
            onKeyword={(keyword) => handleKeyword(session.id, keyword)}
            className="ask-answer-body"
          />

          {keyPoints.length > 0 && (
            <div className="ask-keypoints" aria-label="从回答中抽取的要点">
              <div className="ask-keypoints-head">
                <Sparkles size={13} aria-hidden="true" />
                <span>回答要点</span>
                <span className="ask-keypoints-hint">点击要点可继续展开</span>
              </div>
              <ul className="ask-keypoints-list">
                {keyPoints.map((point, index) => (
                  <li className="ask-keypoint" key={`${index}-${point.title}`}>
                    <button
                      type="button"
                      className="ask-keypoint-title"
                      onClick={() => handleKeyword(session.id, point.title)}
                    >
                      {point.title}
                    </button>
                    <span className="ask-keypoint-detail">{point.detail}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {hasFoot && (
            <footer className="ask-answer-foot">
              {keywords.length > 0 && (
                <div className="ask-group">
                  <div className="ask-group-label">
                    <Compass size={14} aria-hidden="true" />
                    <span>沿着关键词往下走</span>
                  </div>
                  <div className="ask-chips">
                    {keywords.map((keyword) => (
                      <button
                        key={keyword}
                        type="button"
                        className="ask-kw-chip"
                        onClick={() => handleKeyword(session.id, keyword)}
                      >
                        <span>{keyword}</span>
                        <ArrowUpRight size={13} aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {followUps.length > 0 && (
                <div className="ask-group">
                  <div className="ask-group-label">
                    <MessageCircleQuestion size={14} aria-hidden="true" />
                    <span>继续追问</span>
                  </div>
                  <div className="ask-chips ask-chips--follow">
                    {followUps.map((followUp) => (
                      <button
                        key={followUp}
                        type="button"
                        className="ask-follow-chip"
                        onClick={() => void submit(followUp)}
                        disabled={loading}
                      >
                        <span>{followUp}</span>
                        <ArrowRight size={13} aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </footer>
          )}
        </section>

        {showDraft && draft && (
          <DraftStrip
            kb={kb}
            draft={draft}
            context="ask"
            onOpen={openDraftModal}
            onLibrary={() => navigate('/library')}
          />
        )}
      </article>
    );
  };

  /* --------------------------------- leaving -------------------------------- */

  const now = new Date();
  const greeting = timeGreeting(now);
  const leaving = phase === 'leaving';

  if (leaving) {
    return (
      <div className="page ask-page ask-page--hero ask-page--home is-leaving" aria-busy="true">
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
              onSubmit={() => void submit(input)}
              loading
              inputRef={inputRef}
            />
          </div>
        </div>
        <div className="ask-home-lists" aria-hidden="true">
          <section className="ask-home-col">
            <div className="ask-home-col-head">
              <History size={13} aria-hidden="true" />
              <span className="ask-home-col-label">历史提问</span>
            </div>
          </section>
          <section className="ask-home-col">
            <div className="ask-home-col-head">
              <Compass size={13} aria-hidden="true" />
              <span className="ask-home-col-label">猜你想学</span>
            </div>
          </section>
        </div>
      </div>
    );
  }

  /* ---------------------------------- chat ---------------------------------- */

  if (phase === 'chat') {
    const hasConversation = Boolean(activeSession) || loading || Boolean(error);
    if (hasConversation) {
      const latestKnown = threadSessions[threadSessions.length - 1];
      const timeLabel = latestKnown
        ? formatDateTime(latestKnown.createdAt)
        : loading
          ? '正在生成'
          : '未生成回答';

      return (
        <div className="page ask-page ask-page--session">
          <div className="ask-session-top">
            <div className="ask-session-eyebrow">
              <span className="eyebrow">ASK · 问答</span>
              <span className="ask-session-time mono">{timeLabel}</span>
            </div>
            <button
              type="button"
              className="btn btn-secondary ask-new-btn ask-new-btn--lg"
              onClick={handleNewQuestion}
              disabled={loading}
            >
              <PenLine size={16} />
              新提问
            </button>
          </div>

          <div className="ask-thread">
            {threadSessions.map((session) => renderTurn(session, session.id === activeSession?.id))}

            {loading && pendingQuestion && (
              <article className="ask-turn ask-turn--pending" aria-label="正在等待回答">
                <div className="ask-turn-question">
                  <p>{pendingQuestion}</p>
                  <span className="ask-turn-role" aria-hidden="true">
                    你
                  </span>
                </div>
                <AskLoadingCard />
              </article>
            )}

            {error && (
              <div className="ask-error-wrap" ref={errorRef}>
                <AskErrorCard
                  error={error}
                  mode={settings.mode}
                  onRetry={() => void submit(error.question)}
                  onMockRetry={() => void submit(error.question, { useMock: true })}
                />
              </div>
            )}

            <div ref={endRef} aria-hidden="true" />
          </div>

          <div className="ask-follow">
            <AskComposer
              variant="follow"
              value={input}
              onChange={setInput}
              onSubmit={() => void submit(input)}
              loading={loading}
              inputRef={inputRef}
              placeholder={activeSession ? '继续追问，或换一个角度问问…' : '也可以换一个问题重新开始…'}
            />
          </div>
        </div>
      );
    }
  }

  /* ---------------------------------- home ---------------------------------- */

  return (
    <div className="page ask-page ask-page--hero ask-page--home">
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
            onSubmit={() => void submit(input)}
            loading={loading}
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
          {historyThreads.length > 0 ? (
            <div className="ask-home-list">
              {historyThreads.map(({ key, latest }) => (
                <button
                  key={key}
                  type="button"
                  className="ask-home-item"
                  onClick={() => handleSelectHistory(latest.id)}
                  title={latest.question}
                  disabled={loading}
                >
                  <span className="ask-home-item-text">{latest.question}</span>
                  <span className="ask-home-item-meta mono">{formatDate(latest.createdAt)}</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="ask-home-empty">还没有提问，从一个问题开始吧。</p>
          )}
        </section>

        <section className="ask-home-col" aria-label="猜你想学">
          <div className="ask-home-col-head">
            <Compass size={13} aria-hidden="true" />
            <span className="ask-home-col-label">猜你想学</span>
          </div>
          <div className="ask-home-list">
            {discover.map((item) => (
              <button
                key={item.question}
                type="button"
                className="ask-home-item ask-home-item--discover"
                onClick={() => void submit(item.question)}
                disabled={loading}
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

export default AskPage;
