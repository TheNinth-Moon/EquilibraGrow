import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  ChevronRight,
  CircleHelp,
  Compass,
  MessageCircleQuestion,
  PenLine,
  RotateCw,
  Sparkles,
} from 'lucide-react';
import { useAppStore } from '../store';
import { ask } from '../ai/service';
import { SUGGESTED_QUESTIONS } from '../data/seed';
import { Badge, type Tone } from '../components/ui';
import { MarkdownView } from '../components/MarkdownView';
import { AskComposer } from '../components/ask/Composer';
import { DraftStrip } from '../components/ask/DraftStrip';
import { DRAFT_STATUS_META } from '../components/ask/draftPreview';
import { formatDate, formatDateCN, formatDateTime, timeGreeting } from '../lib/date';
import type { KnowledgeBaseState, QASession } from '../types';
import '../styles/ask.css';

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

interface AskError {
  message: string;
  question: string;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function uniqueStrings(items: string[]): string[] {
  return [...new Set(items.map((item) => item.trim()).filter(Boolean))];
}

function sessionDraftState(kb: KnowledgeBaseState, session: QASession): { label: string; tone: Tone } {
  const draft = session.draftId ? kb.drafts.find((d) => d.id === session.draftId) : undefined;
  if (!draft) return { label: '暂无小结', tone: 'muted' };
  return DRAFT_STATUS_META[draft.status];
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

  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [error, setError] = useState<AskError | null>(null);

  const loadingRef = useRef(false);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const answerRef = useRef<HTMLElement | null>(null);
  const errorRef = useRef<HTMLDivElement | null>(null);
  const lastScrolledRef = useRef<string | null>(null);
  const firstActiveRunRef = useRef(true);

  const activeSession = activeSessionId ? kb.qaSessions.find((s) => s.id === activeSessionId) : undefined;
  const activeDraft =
    activeSession?.draftId ? kb.drafts.find((d) => d.id === activeSession.draftId) : undefined;

  const recentSessions = useMemo(
    () =>
      [...kb.qaSessions]
        .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
        .slice(0, 4),
    [kb.qaSessions],
  );

  /** 提交问题：成功则创建会话与待整理小结；失败只记录错误，不创建会话。 */
  const submit = useCallback(
    async (raw: string, options?: { useMock?: boolean }) => {
      const question = raw.trim();
      if (!question || loadingRef.current) return;
      loadingRef.current = true;
      setLoading(true);
      setPendingQuestion(question);
      setError(null);
      try {
        if (options?.useMock) {
          await updateSettings({ mode: 'mock' });
          toast('已改用演示模式，正在重新生成回答。', 'info');
        }
        const kbNow = useAppStore.getState().kb;
        const result = await ask(question, kbNow);
        // createQAResult 会把新会话设为 activeSessionId，旧会话仍留在历史中。
        createQAResult({ session: result.session, draft: result.draft });
        setInput('');
        setPendingQuestion(null);
      } catch (err) {
        setError({ message: errorMessage(err), question });
      } finally {
        loadingRef.current = false;
        setLoading(false);
      }
    },
    [createQAResult, toast, updateSettings],
  );

  const handleNewQuestion = useCallback(() => {
    if (loadingRef.current) return;
    setInput('');
    setError(null);
    setPendingQuestion(null);
    newQuestion();
    window.setTimeout(() => inputRef.current?.focus(), 80);
  }, [newQuestion]);

  const handleSelectRecent = useCallback(
    (sessionId: string) => {
      setError(null);
      setPendingQuestion(null);
      selectQASession(sessionId);
    },
    [selectQASession],
  );

  const handleKeyword = useCallback(
    (keyword: string) => {
      if (!activeSession) return;
      // 确保有待整理小结承接这次探究，然后进入解释页。
      startExplore(activeSession.id, keyword);
      navigate('/explain');
    },
    [activeSession, navigate, startExplore],
  );

  // 出错时把错误卡片滚进视野：追问失败时错误卡片在长回答下方，用户刚刚在底部输入，
  // 不滚动的话很可能看不到失败提示。
  useEffect(() => {
    if (!error) return;
    const timer = window.setTimeout(() => {
      errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [error]);

  // 会话创建 / 切换后，把回答滚动到视野内（首次挂载时不打扰）。
  const activeId = activeSession?.id ?? null;
  useEffect(() => {
    if (!activeId) {
      lastScrolledRef.current = null;
      firstActiveRunRef.current = false;
      return;
    }
    if (lastScrolledRef.current === activeId) return;
    lastScrolledRef.current = activeId;
    const isFirstRun = firstActiveRunRef.current;
    firstActiveRunRef.current = false;
    if (isFirstRun) return;
    const timer = window.setTimeout(() => {
      answerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 90);
    return () => window.clearTimeout(timer);
  }, [activeId]);

  /* ------------------------------- loading ------------------------------- */

  if (loading) {
    return (
      <div className="page ask-page ask-page--session ask-page--loading">
        <div className="ask-session-top">
          <div className="ask-session-eyebrow">
            <span className="eyebrow">ASK · 学习问答</span>
            <span className="ask-session-time mono">正在梳理</span>
          </div>
        </div>
        <section className="ask-question ask-question--pending" aria-label="你的问题">
          <div className="ask-question-seal" aria-hidden="true">
            <span className="serif">问</span>
          </div>
          <div className="ask-question-main">
            <div className="ask-question-kicker mono">你的问题</div>
            <h1 className="ask-question-text">{pendingQuestion ?? ''}</h1>
          </div>
        </section>
        <section className="ask-answer ask-answer--loading card" aria-live="polite" aria-busy="true">
          <div className="ask-loading">
            <div className="ask-loading-head">
              <span className="ask-loading-orb" aria-hidden="true">
                <span className="spinner" />
                <Sparkles size={13} />
              </span>
              <div>
                <div className="ask-loading-eyebrow mono">THINKING · 图式生长正在梳理</div>
                <div className="ask-loading-title">正在生成回答，并沿你的知识脉络梳理路径…</div>
              </div>
            </div>
            <p className="ask-loading-sub">
              回答生成后，其中的新知识会先整理成一份学习小结放进「待整理」，由你确认后才会写入知识库。
            </p>
            <div className="ask-loading-lines" aria-hidden="true">
              <span />
              <span />
              <span />
              <span />
            </div>
          </div>
        </section>
      </div>
    );
  }

  /* ------------------------------ active session ------------------------------ */

  if (activeSession) {
    const isOpenAI = activeSession.provider === 'openai';
    const providerLabel = isOpenAI ? 'OpenAI 兼容接口' : '演示模式';
    const sourceNote = isOpenAI
      ? `AI 生成 · ${settings.model?.trim() || 'OpenAI 兼容接口'}，仅供参考`
      : 'AI 生成 · 演示模式，仅供参考';
    const keywords = uniqueStrings(activeSession.keywords);
    const followUps = uniqueStrings(activeSession.followUps);
    const unresolved = uniqueStrings(activeSession.unresolved);
    const hasAnswerFoot = keywords.length > 0 || followUps.length > 0 || unresolved.length > 0;

    return (
      <div className="page ask-page ask-page--session">
        <div className="ask-session-top">
          <div className="ask-session-eyebrow">
            <span className="eyebrow">ASK · 学习问答</span>
            <span className="ask-session-time mono">{formatDateTime(activeSession.createdAt)}</span>
          </div>
          <button type="button" className="btn btn-secondary btn-sm ask-new-btn" onClick={handleNewQuestion}>
            <PenLine size={14} />
            新提问
          </button>
        </div>

        <section className="ask-question" aria-label="你的问题">
          <div className="ask-question-seal" aria-hidden="true">
            <span className="serif">问</span>
          </div>
          <div className="ask-question-main">
            <div className="ask-question-kicker mono">你的问题</div>
            <h1 className="ask-question-text">{activeSession.question}</h1>
          </div>
        </section>

        <section className="ask-answer card" ref={answerRef} aria-label="图式生长的回答">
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

          {activeSession.fallbackNotice && (
            <div className="ask-fallback" role="status">
              <AlertTriangle size={15} aria-hidden="true" />
              <span>{activeSession.fallbackNotice}</span>
            </div>
          )}

          <MarkdownView
            text={activeSession.answer}
            onKeyword={handleKeyword}
            className="ask-answer-body"
          />

          {hasAnswerFoot && (
            <footer className="ask-answer-foot">
              {keywords.length > 0 && (
                <div className="ask-group">
                  <div className="ask-group-label">
                    <Compass size={14} aria-hidden="true" />
                    <span>沿着关键词往下走</span>
                    <span className="ask-group-hint">点击即可展开一层解释</span>
                  </div>
                  <div className="ask-chips">
                    {keywords.map((keyword) => (
                      <button
                        key={keyword}
                        type="button"
                        className="ask-kw-chip"
                        onClick={() => handleKeyword(keyword)}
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
                    <span className="ask-group-hint">会生成新的回答与一份新的学习小结</span>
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

              {unresolved.length > 0 && (
                <div className="ask-unresolved">
                  <div className="ask-group-label">
                    <CircleHelp size={14} aria-hidden="true" />
                    <span>还没讲清</span>
                  </div>
                  <ul className="ask-unresolved-list">
                    {unresolved.map((item, index) => (
                      <li key={`${index}-${item}`}>{item}</li>
                    ))}
                  </ul>
                  <p className="ask-unresolved-hint">
                    这些地方回答没有展开。可以在下面继续追问，把没讲清的部分补上。
                  </p>
                </div>
              )}
            </footer>
          )}
        </section>

        {activeDraft && (
          <DraftStrip
            kb={kb}
            draft={activeDraft}
            context="ask"
            onOpen={openDraftModal}
            onLibrary={() => navigate('/library')}
          />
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

        <div className="ask-follow">
          <AskComposer
            variant="follow"
            value={input}
            onChange={setInput}
            onSubmit={() => void submit(input)}
            loading={loading}
            inputRef={inputRef}
            placeholder="继续追问，或换一个角度问问…"
          />
        </div>
      </div>
    );
  }

  /* --------------------------- failed attempt (no session) --------------------------- */

  if (error) {
    return (
      <div className="page ask-page ask-page--session">
        <div className="ask-session-top">
          <div className="ask-session-eyebrow">
            <span className="eyebrow">ASK · 学习问答</span>
            <span className="ask-session-time mono">未生成回答</span>
          </div>
          <button type="button" className="btn btn-secondary btn-sm ask-new-btn" onClick={handleNewQuestion}>
            <PenLine size={14} />
            新提问
          </button>
        </div>
        <section className="ask-question ask-question--pending" aria-label="你的问题">
          <div className="ask-question-seal" aria-hidden="true">
            <span className="serif">问</span>
          </div>
          <div className="ask-question-main">
            <div className="ask-question-kicker mono">你的问题</div>
            <h1 className="ask-question-text">{error.question}</h1>
          </div>
        </section>
        <div className="ask-error-wrap" ref={errorRef}>
          <AskErrorCard
            error={error}
            mode={settings.mode}
            onRetry={() => void submit(error.question)}
            onMockRetry={() => void submit(error.question, { useMock: true })}
          />
        </div>
        <div className="ask-follow">
          <AskComposer
            variant="follow"
            value={input}
            onChange={setInput}
            onSubmit={() => void submit(input)}
            loading={loading}
            inputRef={inputRef}
            placeholder="也可以换一个问题重新开始…"
          />
        </div>
      </div>
    );
  }

  /* --------------------------------- empty state --------------------------------- */

  const now = new Date();
  const greeting = timeGreeting(now);
  const userName = settings.userName?.trim() || '学习者';
  const todayLabel = `${formatDateCN(now)} · 星期${WEEKDAYS[now.getDay()]}`;

  return (
    <div className="page ask-page ask-page--hero">
      <header className="ask-hero">
        <div className="ask-hero-top">
          <span className="eyebrow">ASK · 从已知走向未知</span>
          <span className="ask-hero-date mono">{todayLabel}</span>
        </div>
        <h1 className="ask-hero-title">
          <span className="ask-hero-greet">
            {greeting}，{userName}。
          </span>
          <span className="ask-hero-main">从一个问题开始，</span>
          <span className="ask-hero-main">
            沿你的知识脉络往上走<span className="ask-hero-dot">。</span>
          </span>
        </h1>
        <p className="ask-hero-lead">
          把正在困惑你的问题写下来。图式生长会先给出回答，再把其中的新知识整理成一份待确认的学习小结；点击回答里的关键词，可以沿着脉络一层层往深处走，直到把它真正变成自己的。
        </p>
        <AskComposer
          variant="hero"
          value={input}
          onChange={setInput}
          onSubmit={() => void submit(input)}
          loading={loading}
          inputRef={inputRef}
          autoFocus
        />
        <div className="ask-hero-loop" aria-label="学习流程">
          <div className="ask-hero-loop-item">
            <span className="ask-hero-loop-no mono">01</span>
            <div>
              <div className="ask-hero-loop-title">提问</div>
              <div className="ask-hero-loop-desc">从一个真问题开始</div>
            </div>
          </div>
          <div className="ask-hero-loop-item">
            <span className="ask-hero-loop-no mono">02</span>
            <div>
              <div className="ask-hero-loop-title">追问</div>
              <div className="ask-hero-loop-desc">沿关键词一层层深入</div>
            </div>
          </div>
          <div className="ask-hero-loop-item">
            <span className="ask-hero-loop-no mono">03</span>
            <div>
              <div className="ask-hero-loop-title">整理</div>
              <div className="ask-hero-loop-desc">确认之后才写入知识库</div>
            </div>
          </div>
        </div>
      </header>

      <section className="ask-suggest" aria-label="推荐问题">
        <div className="ask-section-head">
          <span className="section-label">或许你想问</span>
          <span className="ask-section-note">从这些常被问到的问题开始，也可以写下你自己的。</span>
        </div>
        <div className="ask-suggest-grid">
          {SUGGESTED_QUESTIONS.map((item, index) => (
            <button
              key={item.question}
              type="button"
              className="ask-suggest-card"
              onClick={() => void submit(item.question)}
              disabled={loading}
            >
              <span className="ask-suggest-no mono" aria-hidden="true">
                {String(index + 1).padStart(2, '0')}
              </span>
              <span className="ask-suggest-content">
                <span className="ask-suggest-tag">{item.tag}</span>
                <span className="ask-suggest-q">{item.question}</span>
              </span>
              <ArrowUpRight size={17} className="ask-suggest-arrow" aria-hidden="true" />
            </button>
          ))}
        </div>
      </section>

      {recentSessions.length > 0 && (
        <section className="ask-recent" aria-label="最近提问">
          <div className="ask-section-head">
            <span className="section-label">最近提问</span>
            <span className="ask-section-note">继续上一次的探讨，或回到还没整理完的小结。</span>
          </div>
          <div className="ask-recent-list">
            {recentSessions.map((session) => {
              const state = sessionDraftState(kb, session);
              return (
                <button
                  key={session.id}
                  type="button"
                  className="ask-recent-item"
                  onClick={() => handleSelectRecent(session.id)}
                >
                  <span className="ask-recent-date mono">{formatDate(session.createdAt)}</span>
                  <span className="ask-recent-q">{session.question}</span>
                  <Badge tone={state.tone} dot>
                    {state.label}
                  </Badge>
                  <ChevronRight size={16} className="ask-recent-arrow" aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </section>
      )}

      <div className="ask-hero-foot">
        <BookOpen size={14} aria-hidden="true" />
        <span>图式生长会把每一次提问留下的新知识先放进「待整理」，确认之后才进入你的个人知识库。</span>
      </div>
    </div>
  );
}

export default AskPage;
