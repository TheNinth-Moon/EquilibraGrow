import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  CloudFog,
  History,
  Info,
  Lightbulb,
  ListChecks,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Sprout,
  TrendingUp,
  X,
  XCircle,
} from 'lucide-react';
import { selectDueNodes, selectPendingStable, useAppStore } from '../store';
import { quiz } from '../ai/service';
import type { KnowledgeBaseState, MasteryLevel, ReviewQuestion } from '../types';
import { MASTERY_META, masteryRank } from '../lib/mastery';
import {
  domainColorHex,
  domainColorSoft,
  getNodeById,
  getNodeDomain,
  getPrerequisites,
  getWeakPrerequisites,
} from '../lib/graph';
import { addDays, dayKey, daysDiff, formatDate, formatDue, formatRelative, startOfDay } from '../lib/date';
import { ConfirmDialog, EmptyState, PageHeader } from '../components/ui';
import { DomainDot, LearningStateBadge, MasteryBadge } from '../components/badges';
import '../styles/review.css';

/* ------------------------------------------------------------------ */
/* 类型                                                                */
/* ------------------------------------------------------------------ */

type SessionMode = 'review' | 'pending';
type Aggregate = 'again' | 'hard' | 'good';

interface AnswerRecord {
  questionId: string;
  kind: 'choice' | 'short';
  result: Aggregate;
  correct?: boolean;
}

interface ResultSummary {
  aggregate: Aggregate;
  masteryBefore: MasteryLevel;
  masteryAfter: MasteryLevel;
  choiceTotal: number;
  choiceCorrect: number;
  shortTotal: number;
  shortGood: number;
  shortHard: number;
  shortAgain: number;
}

interface QuizSession {
  nodeId: string;
  mode: SessionMode;
  questions: ReviewQuestion[];
  index: number;
  answers: AnswerRecord[];
  selectedIndex: number | null;
  revealed: boolean;
  shortText: string;
  stage: 'question' | 'done';
  resultSummary?: ResultSummary;
}

interface ActiveTarget {
  nodeId: string;
  mode: SessionMode;
}

interface ForecastDay {
  key: string;
  label: string;
  date: Date;
  count: number;
  isToday: boolean;
}

const WEEKDAY = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

/* ------------------------------------------------------------------ */
/* 纯函数 helpers                                                       */
/* ------------------------------------------------------------------ */

function aggregateResults(answers: AnswerRecord[]): Aggregate {
  if (answers.some((a) => a.result === 'again')) return 'again';
  if (answers.some((a) => a.result === 'hard')) return 'hard';
  return 'good';
}

/** 未来 7 天（含今天）的待复习数量；已到期的都计入今天。 */
function buildForecast(kb: KnowledgeBaseState): ForecastDay[] {
  const today = startOfDay(new Date());
  const days: ForecastDay[] = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(today, i);
    const label = i === 0 ? '今天' : i === 1 ? '明天' : WEEKDAY[date.getDay()];
    return { key: dayKey(date), label, date, count: 0, isToday: i === 0 };
  });
  for (const node of kb.nodes) {
    if (node.stage !== 'formal' || node.mastery === 'unseen' || !node.review.dueAt) continue;
    const diff = daysDiff(node.review.dueAt, today);
    if (diff > 6) continue;
    days[diff <= 0 ? 0 : diff].count += 1;
  }
  return days;
}

/* ------------------------------------------------------------------ */
/* 页面                                                                */
/* ------------------------------------------------------------------ */

export function ReviewPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const kb = useAppStore((s) => s.kb);
  const toast = useAppStore((s) => s.toast);
  const recordReview = useAppStore((s) => s.recordReview);
  const setNodeQuiz = useAppStore((s) => s.setNodeQuiz);
  const promotePending = useAppStore((s) => s.promotePending);

  const [session, setSession] = useState<QuizSession | null>(null);
  const [loading, setLoading] = useState<ActiveTarget | null>(null);
  const [genError, setGenError] = useState<(ActiveTarget & { message: string }) | null>(null);
  const [queue, setQueue] = useState<string[]>([]);
  const [promoteConfirmOpen, setPromoteConfirmOpen] = useState(false);

  const requestRef = useRef(0);
  const recordingRef = useRef(false);
  const startedPendingRef = useRef<string | null>(null);

  /* ----------------------------- 派生数据 ----------------------------- */

  const dueNodes = useMemo(() => selectDueNodes(kb), [kb]);
  const pendingNodes = useMemo(() => selectPendingStable(kb), [kb]);
  const forecast = useMemo(() => buildForecast(kb), [kb]);
  const forecastTotal = forecast.reduce((sum, d) => sum + d.count, 0);
  const forecastMax = Math.max(1, ...forecast.map((d) => d.count));
  const understoodCount = useMemo(
    () => kb.nodes.filter((n) => n.stage === 'formal' && masteryRank(n.mastery) >= masteryRank('recall')).length,
    [kb],
  );
  const nextDueNode = useMemo(() => {
    const now = Date.now();
    return kb.nodes
      .filter(
        (n) =>
          n.stage === 'formal' &&
          n.mastery !== 'unseen' &&
          n.review.dueAt !== null &&
          new Date(n.review.dueAt).getTime() > now,
      )
      .sort((a, b) => (a.review.dueAt ?? '').localeCompare(b.review.dueAt ?? ''))[0];
  }, [kb]);

  const pendingParam = searchParams.get('pending');
  const pendingParamNode = pendingParam ? getNodeById(kb, pendingParam) : undefined;
  const pendingParamValid = Boolean(
    pendingParam && pendingParamNode && pendingParamNode.stage === 'pending_stable',
  );
  const awaitingPendingStart = pendingParamValid && !session && !loading && !genError;
  const activeMode: SessionMode | null =
    session?.mode ?? loading?.mode ?? genError?.mode ?? (awaitingPendingStart ? 'pending' : null);
  const activeNodeId: string | null =
    session?.nodeId ?? loading?.nodeId ?? genError?.nodeId ?? (awaitingPendingStart ? pendingParam : null);
  const inSession = activeMode !== null;
  const activeNode = activeNodeId ? getNodeById(kb, activeNodeId) : undefined;
  const activeDomain = activeNode ? getNodeDomain(kb, activeNode) : undefined;

  const remainingQueue = useMemo(() => queue.filter((id) => Boolean(getNodeById(kb, id))), [queue, kb]);
  const nextQueueId = remainingQueue[0];

  const summary = session?.resultSummary;
  const resultNode = session ? getNodeById(kb, session.nodeId) : undefined;
  const resultDomain = resultNode ? getNodeDomain(kb, resultNode) : undefined;
  const pendingMode = session?.mode === 'pending';
  const passed = summary?.aggregate === 'good';
  const weakPrereqs = session && session.stage === 'done' ? getWeakPrerequisites(kb, session.nodeId) : [];
  const prereqTotal = session && session.stage === 'done' ? getPrerequisites(kb, session.nodeId).length : 0;
  const beforeRank = summary ? masteryRank(summary.masteryBefore) : 0;
  const afterRank = summary ? masteryRank(summary.masteryAfter) : 0;
  const masteryNote = summary
    ? afterRank > beforeRank
      ? '理解又稳了一层'
      : afterRank < beforeRank
        ? '有些回落，下次复习会来得更早'
        : '保持当前水平'
    : '';
  const aggregateNote = summary
    ? summary.aggregate === 'good'
      ? '整体掌握不错，继续保持。'
      : summary.aggregate === 'hard'
        ? '还有模糊的地方，复习间隔会缩短。'
        : '别担心，明天会再见到它。'
    : '';
  const shortBreakdown = summary
    ? [
        summary.shortGood ? `记住 ${summary.shortGood}` : '',
        summary.shortHard ? `模糊 ${summary.shortHard}` : '',
        summary.shortAgain ? `没记住 ${summary.shortAgain}` : '',
      ]
        .filter(Boolean)
        .join(' · ')
    : '';

  const question = session && session.stage === 'question' ? session.questions[session.index] : undefined;
  const isLastQuestion = session ? session.index >= session.questions.length - 1 : false;
  const progressPct =
    session && session.stage === 'question'
      ? Math.round(((session.index + (session.revealed ? 1 : 0)) / session.questions.length) * 100)
      : 100;
  const choiceCorrectIdx =
    question && question.type === 'choice'
      ? (question.answerIndex ?? (question.options ? question.options.indexOf(question.answer) : -1))
      : -1;

  /* ----------------------------- 会话控制 ----------------------------- */

  const exitSession = useCallback(() => {
    requestRef.current += 1;
    const mode =
      session?.mode ?? loading?.mode ?? genError?.mode ?? (awaitingPendingStart ? 'pending' : null);
    recordingRef.current = false;
    setSession(null);
    setLoading(null);
    setGenError(null);
    setQueue([]);
    setPromoteConfirmOpen(false);
    if (mode === 'pending') {
      navigate('/pending');
      return;
    }
    setSearchParams({}, { replace: true });
    window.setTimeout(() => document.querySelector('.main-area')?.scrollTo({ top: 0 }), 0);
  }, [session, loading, genError, awaitingPendingStart, navigate, setSearchParams]);

  const startNode = useCallback(
    async (nodeId: string, mode: SessionMode, restQueue: string[]) => {
      const token = ++requestRef.current;
      recordingRef.current = false;
      setPromoteConfirmOpen(false);
      setGenError(null);
      setSession(null);
      setQueue(restQueue);
      setLoading({ nodeId, mode });
      window.setTimeout(
        () => document.querySelector('.main-area')?.scrollTo({ top: 0, behavior: 'smooth' }),
        0,
      );

      const node = getNodeById(useAppStore.getState().kb, nodeId);
      if (!node) {
        if (token !== requestRef.current) return;
        setLoading(null);
        toast('这个知识点已经不在知识库中了。', 'warning');
        return;
      }

      try {
        const questions = await quiz(node, useAppStore.getState().kb);
        if (token !== requestRef.current) return;
        if (!questions.length) throw new Error('这次没有生成有效的题目，请再试一次。');
        // 原本没有题库的知识点：把生成结果缓存回节点，下次可直接复习。
        if (!node.quiz || node.quiz.length === 0) {
          useAppStore.getState().setNodeQuiz(nodeId, questions);
        }
        setSession({
          nodeId,
          mode,
          questions,
          index: 0,
          answers: [],
          selectedIndex: null,
          revealed: false,
          shortText: '',
          stage: 'question',
        });
        setLoading(null);
      } catch (error) {
        if (token !== requestRef.current) return;
        setLoading(null);
        setGenError({
          nodeId,
          mode,
          message: error instanceof Error ? error.message : String(error),
        });
      }
    },
    [toast],
  );

  // 诊断模式：URL 上的 ?pending=<nodeId> 只自动开始一次
  useEffect(() => {
    if (!pendingParam) {
      startedPendingRef.current = null;
      return;
    }
    if (startedPendingRef.current === pendingParam) return;
    if (!pendingParamValid) {
      // 无效的 pending 参数：忽略并回到普通复习页
      startedPendingRef.current = pendingParam;
      const next = new URLSearchParams(searchParams);
      next.delete('pending');
      setSearchParams(next, { replace: true });
      return;
    }
    startedPendingRef.current = pendingParam;
    void startNode(pendingParam, 'pending', []);
  }, [pendingParam, pendingParamValid, searchParams, setSearchParams, startNode]);

  const finishReview = useCallback(
    (sess: QuizSession, answers: AnswerRecord[]) => {
      if (sess.stage !== 'question' || recordingRef.current) return;
      recordingRef.current = true;
      const store = useAppStore.getState();
      const current = getNodeById(store.kb, sess.nodeId);
      if (!current) {
        recordingRef.current = false;
        store.toast('这个知识点已经不在知识库中了。', 'warning');
        setSession(null);
        setQueue([]);
        setSearchParams({}, { replace: true });
        return;
      }
      const aggregate = aggregateResults(answers);
      const choiceAnswers = answers.filter((a) => a.kind === 'choice');
      const shortAnswers = answers.filter((a) => a.kind === 'short');
      const choiceCorrect = choiceAnswers.filter((a) => a.correct).length;
      const allChoiceCorrect =
        choiceAnswers.length > 0 ? choiceCorrect === choiceAnswers.length : undefined;
      const lastQuestion = sess.questions[sess.questions.length - 1];
      const masteryBefore = current.mastery;

      // 只记录一次：更新掌握程度、安排下次复习并写入复习日志
      store.recordReview({
        nodeId: sess.nodeId,
        result: aggregate,
        questionId: lastQuestion?.id,
        correct: allChoiceCorrect,
      });

      const after = getNodeById(useAppStore.getState().kb, sess.nodeId);
      const resultSummary: ResultSummary = {
        aggregate,
        masteryBefore,
        masteryAfter: after?.mastery ?? masteryBefore,
        choiceTotal: choiceAnswers.length,
        choiceCorrect,
        shortTotal: shortAnswers.length,
        shortGood: shortAnswers.filter((a) => a.result === 'good').length,
        shortHard: shortAnswers.filter((a) => a.result === 'hard').length,
        shortAgain: shortAnswers.filter((a) => a.result === 'again').length,
      };
      setSession({
        ...sess,
        answers,
        stage: 'done',
        selectedIndex: null,
        revealed: false,
        shortText: '',
        resultSummary,
      });
      if (sess.mode === 'pending') setSearchParams({}, { replace: true });
      window.setTimeout(
        () => document.querySelector('.main-area')?.scrollTo({ top: 0, behavior: 'smooth' }),
        0,
      );
    },
    [setSearchParams],
  );

  /* ----------------------------- 作答动作 ----------------------------- */

  const submitChoice = () => {
    if (!session || session.stage !== 'question' || session.revealed || !question) return;
    if (question.type !== 'choice' || session.selectedIndex === null) return;
    const correct = session.selectedIndex === choiceCorrectIdx;
    const entry: AnswerRecord = {
      questionId: question.id,
      kind: 'choice',
      result: correct ? 'good' : 'again',
      correct,
    };
    setSession({ ...session, answers: [...session.answers, entry], revealed: true });
  };

  const goNext = () => {
    if (!session || session.stage !== 'question' || !session.revealed) return;
    if (session.index >= session.questions.length - 1) {
      finishReview(session, session.answers);
      return;
    }
    setSession({
      ...session,
      index: session.index + 1,
      selectedIndex: null,
      revealed: false,
      shortText: '',
    });
  };

  const revealShort = () => {
    if (!session || session.stage !== 'question' || session.revealed) return;
    if (!question || question.type !== 'short') return;
    setSession({ ...session, revealed: true });
  };

  const gradeShort = (grade: Aggregate) => {
    if (!session || session.stage !== 'question' || !session.revealed) return;
    if (!question || question.type !== 'short') return;
    const entry: AnswerRecord = { questionId: question.id, kind: 'short', result: grade };
    const answers = [...session.answers, entry];
    if (session.index >= session.questions.length - 1) {
      finishReview(session, answers);
      return;
    }
    setSession({
      ...session,
      answers,
      index: session.index + 1,
      selectedIndex: null,
      revealed: false,
      shortText: '',
    });
  };

  /* ----------------------------- 列表动作 ----------------------------- */

  const handleStartAll = () => {
    if (!dueNodes.length) return;
    void startNode(dueNodes[0].id, 'review', dueNodes.slice(1).map((n) => n.id));
  };

  const handleRetry = () => {
    if (!genError) return;
    void startNode(genError.nodeId, genError.mode, queue);
  };

  const handleNextInQueue = () => {
    if (!nextQueueId) return;
    void startNode(nextQueueId, 'review', remainingQueue.slice(1));
  };

  const promoteNodeToFormal = (nodeId: string, name: string) => {
    promotePending(nodeId);
    toast(`「${name}」已转入正式知识库，并安排了第一次复习。`, 'success');
    setPromoteConfirmOpen(false);
    navigate('/pending');
  };

  /* ------------------------------------------------------------------ */
  /* 会话顶栏                                                             */
  /* ------------------------------------------------------------------ */

  // 诊断模式（含首次加载 / 出题失败时 session 还没建立的阶段）用链接返回待巩固；复习模式用按钮暂停退出
  const exitLabel = session?.stage === 'done' ? '返回复习列表' : '暂停并退出';

  const topbar = (
    <div className="review-topbar">
      <div className="review-topbar-left">
        <span className={`review-mode-pill ${activeMode === 'pending' ? 'is-pending' : 'is-review'}`}>
          {activeMode === 'pending' ? <Sprout size={13} /> : <RefreshCw size={13} />}
          {activeMode === 'pending' ? '待巩固诊断' : '间隔复习'}
        </span>
        {activeNode && (
          <span className="review-topbar-node">
            <span className="serif">{activeNode.name}</span>
            {activeDomain && (
              <span className="review-topbar-domain">
                <DomainDot color={activeDomain.color} size={7} />
                {activeDomain.name}
              </span>
            )}
          </span>
        )}
      </div>
      {activeMode === 'pending' ? (
        <Link
          to="/pending"
          className="btn btn-ghost btn-sm review-exit-btn"
          onClick={() => {
            // 取消可能仍在进行的出题请求，避免离开后继续写入
            requestRef.current += 1;
            recordingRef.current = false;
          }}
        >
          <ArrowLeft size={14} />
          返回待巩固
        </Link>
      ) : (
        <button type="button" className="btn btn-ghost btn-sm review-exit-btn" onClick={exitSession}>
          <ArrowLeft size={14} />
          {exitLabel}
        </button>
      )}
    </div>
  );

  /* ------------------------------------------------------------------ */
  /* 普通复习首页                                                         */
  /* ------------------------------------------------------------------ */

  const homeView = (
    <>
      <PageHeader
        eyebrow="REVIEW · 间隔复习"
        title="把理解重新握稳"
        subtitle="到期的知识点来自间隔复习安排：每答对一次、讲清楚一次，下一次相见就会更远一些。先回忆，再看答案。"
        actions={
          dueNodes.length > 1 ? (
            <button type="button" className="btn btn-primary" onClick={handleStartAll}>
              <Play size={15} />
              全部开始
              <span className="review-start-count">{dueNodes.length}</span>
            </button>
          ) : undefined
        }
      />

      <section className="review-stats" aria-label="复习概览">
        <div className="review-stat card">
          <div className="review-stat-icon is-ochre">
            <CalendarDays size={17} />
          </div>
          <div className="review-stat-body">
            <div className="review-stat-label">今日待复习</div>
            <div className="review-stat-value">
              <span className="serif">{dueNodes.length}</span>
              <span className="review-stat-unit">项</span>
            </div>
            <div className="review-stat-note">
              {dueNodes.length > 0 ? '到期即可开始，从最早到期的开始' : '今天没有到期的复习'}
            </div>
          </div>
        </div>
        <div className="review-stat card">
          <div className="review-stat-icon is-pine">
            <CheckCircle2 size={17} />
          </div>
          <div className="review-stat-body">
            <div className="review-stat-label">已理解</div>
            <div className="review-stat-value">
              <span className="serif">{understoodCount}</span>
              <span className="review-stat-unit">个</span>
            </div>
            <div className="review-stat-note">能复述、能应用及以上的知识</div>
          </div>
        </div>
        <div className="review-stat card">
          <div className="review-stat-icon is-amber">
            <Sprout size={17} />
          </div>
          <div className="review-stat-body">
            <div className="review-stat-label">待巩固</div>
            <div className="review-stat-value">
              <span className="serif">{pendingNodes.length}</span>
              <span className="review-stat-unit">条</span>
            </div>
            <div className="review-stat-note">
              {pendingNodes.length > 0 ? '读懂后确认转正，或先做诊断题' : '没有等待稳定的知识'}
            </div>
          </div>
        </div>
        <div className="review-stat card">
          <div className="review-stat-icon is-blue">
            <TrendingUp size={17} />
          </div>
          <div className="review-stat-body">
            <div className="review-stat-label">未来 7 天</div>
            <div className="review-stat-value">
              <span className="serif">{forecastTotal}</span>
              <span className="review-stat-unit">项</span>
            </div>
            <div className="review-stat-note">按当前复习安排估算（含今日）</div>
          </div>
        </div>
      </section>

      <div className="review-layout">
        <div className="review-main-col">
          <div className="review-list-head">
            <div>
              <div className="section-label">今日到期</div>
              <h2 className="review-panel-title serif">待复习的知识</h2>
            </div>
            <span className="review-list-count">
              <Clock size={13} />
              {dueNodes.length} 项到期
            </span>
          </div>

          {dueNodes.length === 0 ? (
            <div className="card review-empty-card">
              <EmptyState
                icon={<CheckCircle2 size={24} />}
                title="今天没有到期的复习"
                description={
                  <>
                    {nextDueNode ? (
                      <>
                        下一项复习：<strong>{nextDueNode.name}</strong> · {formatDue(nextDueNode.review.dueAt)}（
                        {formatDate(nextDueNode.review.dueAt)}）。
                      </>
                    ) : (
                      '目前没有排定中的复习。'
                    )}{' '}
                    学习新知识或把待巩固转为正式知识后，这里会自动出现复习安排。
                  </>
                }
                action={
                  <div className="review-empty-actions">
                    <Link to="/library" className="btn btn-primary">
                      <BookOpen size={15} />
                      去知识库看看
                    </Link>
                    {pendingNodes.length > 0 && (
                      <Link to="/pending" className="btn btn-ghost">
                        还有 {pendingNodes.length} 条待巩固
                        <ArrowRight size={14} />
                      </Link>
                    )}
                  </div>
                }
              />
            </div>
          ) : (
            <div className="review-due-list">
              {dueNodes.map((node, index) => {
                const domain = getNodeDomain(kb, node);
                const weak = getWeakPrerequisites(kb, node.id).length;
                const prereqCount = getPrerequisites(kb, node.id).length;
                const hex = domainColorHex(domain?.color);
                const soft = domainColorSoft(domain?.color);
                const quizCount = node.quiz?.length ?? 0;
                return (
                  <article className="review-due-card card" key={node.id}>
                    <div className="review-due-main">
                      <div className="review-due-top">
                        <span
                          className="review-due-index serif"
                          style={{ color: hex, background: soft }}
                          aria-hidden="true"
                        >
                          {String(index + 1).padStart(2, '0')}
                        </span>
                        <div className="review-due-heading">
                          <div className="review-due-meta">
                            <span className="review-due-domain">
                              <DomainDot color={domain?.color} size={7} />
                              {domain?.name ?? '未分组'}
                            </span>
                            <LearningStateBadge node={node} />
                            <MasteryBadge mastery={node.mastery} />
                          </div>
                          <Link to={`/knowledge/${node.id}`} className="review-due-name serif">
                            {node.name}
                          </Link>
                        </div>
                      </div>
                      <div className="review-due-facts">
                        <span className="review-due-fact is-due">
                          <Clock size={13} />
                          {formatDue(node.review.dueAt)}
                        </span>
                        <span className="review-due-fact">
                          <History size={13} />
                          {node.review.lastReviewedAt
                            ? `上次复习 ${formatRelative(node.review.lastReviewedAt)}`
                            : '尚未复习'}
                        </span>
                        {weak > 0 ? (
                          <span className="review-due-fact is-weak">
                            <AlertCircle size={13} />
                            前置薄弱 {weak} 项
                          </span>
                        ) : prereqCount > 0 ? (
                          <span className="review-due-fact is-ok">
                            <Check size={13} />
                            前置稳固
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <div className="review-due-side">
                      <span className={`review-due-quiz ${quizCount > 0 ? 'is-ready' : ''}`}>
                        {quizCount > 0 ? <ListChecks size={13} /> : <Sparkles size={13} />}
                        {quizCount > 0 ? `${quizCount} 道题已备好` : 'AI 出题'}
                      </span>
                      <button
                        type="button"
                        className="btn btn-primary review-due-start"
                        onClick={() => void startNode(node.id, 'review', [])}
                      >
                        开始复习
                        <ArrowRight size={15} />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        <aside className="review-side-col">
          <section className="review-forecast card" aria-label="未来七天复习安排">
            <header className="review-forecast-head">
              <div>
                <div className="section-label">未来 7 天</div>
                <h2 className="review-panel-title serif">复习节奏</h2>
              </div>
              <div className="review-forecast-total">
                <strong className="serif">{forecastTotal}</strong>
                <span>项待复习</span>
              </div>
            </header>
            <div className="review-forecast-chart" role="img" aria-label="未来七天每天的待复习数量">
              {forecast.map((day) => {
                const height = day.count > 0 ? Math.max(10, Math.round((day.count / forecastMax) * 100)) : 4;
                return (
                  <div
                    key={day.key}
                    className={`review-forecast-col ${day.isToday ? 'is-today' : ''} ${
                      day.count === 0 ? 'is-empty' : ''
                    }`}
                    title={`${day.label}（${formatDate(day.date)}）：${day.count} 项待复习`}
                  >
                    <span className="review-forecast-count">{day.count}</span>
                    <div className="review-forecast-track">
                      <span className="review-forecast-bar" style={{ height: `${height}%` }} />
                    </div>
                    <span className="review-forecast-day">{day.label}</span>
                  </div>
                );
              })}
            </div>
            <p className="review-forecast-note">
              <Info size={13} />
              按当前复习安排估算，不含待巩固与未接触的知识；完成复习后会自动顺延。
            </p>
          </section>

          {pendingNodes.length > 0 && (
            <Link to="/pending" className="review-pending-nudge card hover-lift">
              <span className="review-pending-nudge-icon">
                <Sprout size={18} />
              </span>
              <span className="review-pending-nudge-text">
                <span className="review-pending-nudge-title">还有 {pendingNodes.length} 条知识在待巩固里</span>
                <span className="review-pending-nudge-sub">先读懂通俗版，再确认转正或做诊断题。</span>
              </span>
              <ChevronRight size={17} className="review-pending-nudge-arrow" />
            </Link>
          )}

          <div className="review-tip">
            <div className="review-tip-label">
              <Lightbulb size={14} />
              复习小笺
            </div>
            <p>先合上笔记，试着把答案讲给自己听，再看参考答案。没记住的题，明天还会再见。</p>
          </div>
        </aside>
      </div>
    </>
  );

  /* ------------------------------------------------------------------ */
  /* 返回                                                                */
  /* ------------------------------------------------------------------ */

  return (
    <div className={`page review-page ${inSession ? 'review-page--session' : ''}`}>
      {!inSession ? (
        homeView
      ) : (
        <>
          {topbar}

          {/* 加载中 */}
          {(loading || awaitingPendingStart) && (
            <div className="review-loading card" role="status" aria-live="polite">
              <div className="review-loading-orb">
                <span className="spinner" />
              </div>
              <h2 className="review-loading-title serif">
                正在为「{activeNode?.name ?? '这个知识点'}」准备题目
              </h2>
              <p className="review-loading-text">
                {activeMode === 'pending'
                  ? '诊断题会围绕概念理解与应用出题，用来判断这条待巩固知识是否已经稳了。'
                  : '题目会围绕概念理解与应用出题，而不是考死记硬背。'}
              </p>
              <div className="review-loading-skeleton" aria-hidden="true">
                <span style={{ width: '86%' }} />
                <span style={{ width: '64%' }} />
                <span style={{ width: '92%' }} />
                <span style={{ width: '72%' }} />
              </div>
            </div>
          )}

          {/* 出题失败 */}
          {!loading && genError && (
            <div className="review-error card" role="alert">
              <div className="review-error-icon">
                <AlertCircle size={24} />
              </div>
              <h2 className="review-error-title serif">题目没有准备好</h2>
              <p className="review-error-text">{genError.message}</p>
              <p className="review-error-hint">这次不会记录任何复习结果，可以重试或先返回。</p>
              <div className="review-error-actions">
                <button type="button" className="btn btn-ghost" onClick={exitSession}>
                  <ArrowLeft size={15} />
                  {genError.mode === 'pending' ? '返回待巩固' : '返回复习列表'}
                </button>
                <button type="button" className="btn btn-primary" onClick={handleRetry}>
                  <RefreshCw size={15} />
                  重试
                </button>
              </div>
            </div>
          )}

          {/* 作答中 */}
          {!loading && !genError && session && session.stage === 'question' && question && (
            <>
              <div className="review-progress">
                <div className="review-progress-head">
                  <div className="review-progress-step">
                    第 <strong>{session.index + 1}</strong> / {session.questions.length} 题
                  </div>
                  <div className="review-progress-dots" aria-hidden="true">
                    {session.questions.map((item, i) => {
                      const answered = session.answers[i];
                      const cls = answered
                        ? answered.result === 'good'
                          ? 'is-good'
                          : answered.result === 'hard'
                            ? 'is-hard'
                            : 'is-again'
                        : i === session.index
                          ? 'is-current'
                          : 'is-todo';
                      return <span key={`${item.id}-${i}`} className={`review-progress-dot ${cls}`} />;
                    })}
                  </div>
                </div>
                <div className="review-progress-track">
                  <span style={{ width: `${progressPct}%` }} />
                </div>
              </div>

              <section className="review-question card" key={`${session.nodeId}-${session.index}`}>
                <div className="review-question-head">
                  <span className={`review-question-kind ${question.type === 'choice' ? 'is-choice' : 'is-short'}`}>
                    {question.type === 'choice' ? '选择题' : '简答题'}
                  </span>
                  <span className="review-question-hint">
                    {question.type === 'choice'
                      ? '选出最准确的一项，确认后查看解析'
                      : '先在心里或下方写下回答，再对照参考答案'}
                  </span>
                </div>
                <h2 className="review-question-prompt serif">{question.prompt}</h2>

                {question.type === 'choice' && (
                  <>
                    <div className="review-options" role="group" aria-label="选项">
                      {(question.options ?? []).map((opt, i) => {
                        const isCorrect = i === choiceCorrectIdx;
                        const isPicked = session.selectedIndex === i;
                        let cls = 'review-option';
                        if (session.revealed) {
                          if (isCorrect) cls += ' is-correct';
                          else if (isPicked) cls += ' is-wrong';
                          else cls += ' is-dim';
                        } else if (isPicked) {
                          cls += ' is-selected';
                        }
                        return (
                          <button
                            key={`${question.id}-opt-${i}`}
                            type="button"
                            className={cls}
                            disabled={session.revealed}
                            aria-pressed={isPicked}
                            onClick={() => setSession({ ...session, selectedIndex: i })}
                          >
                            <span className="review-option-key">{String.fromCharCode(65 + i)}</span>
                            <span className="review-option-text">{opt}</span>
                            <span className="review-option-mark" aria-hidden="true">
                              {session.revealed && isCorrect && <Check size={16} />}
                              {session.revealed && !isCorrect && isPicked && <X size={16} />}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {session.revealed && (
                      <div
                        className={`review-feedback ${
                          session.selectedIndex === choiceCorrectIdx ? 'is-good' : 'is-bad'
                        }`}
                        role="status"
                      >
                        <div className="review-feedback-head">
                          {session.selectedIndex === choiceCorrectIdx ? (
                            <CheckCircle2 size={18} />
                          ) : (
                            <XCircle size={18} />
                          )}
                          <span className="review-feedback-title">
                            {session.selectedIndex === choiceCorrectIdx ? '回答正确' : '回答有误'}
                          </span>
                          {session.selectedIndex !== choiceCorrectIdx && (
                            <span className="review-feedback-answer">
                              正确答案：<strong>{question.answer}</strong>
                            </span>
                          )}
                        </div>
                        {question.explanation && (
                          <div className="review-explanation">
                            <span className="review-explanation-label">解析</span>
                            <p>{question.explanation}</p>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="review-question-foot">
                      {!session.revealed ? (
                        <>
                          <span className="review-question-foot-hint">
                            {session.selectedIndex === null
                              ? '先从上面选一个答案，再确认。'
                              : `已选择 ${String.fromCharCode(65 + session.selectedIndex)}，确认后查看解析。`}
                          </span>
                          <button
                            type="button"
                            className="btn btn-primary btn-lg"
                            disabled={session.selectedIndex === null}
                            onClick={submitChoice}
                          >
                            确认答案
                            <ArrowRight size={16} />
                          </button>
                        </>
                      ) : (
                        <>
                          <span className="review-question-foot-hint">
                            {isLastQuestion ? '这是最后一题，看完解析就可以收尾了。' : '记住这道题的关键，下一题继续。'}
                          </span>
                          <button type="button" className="btn btn-primary btn-lg" onClick={goNext}>
                            {isLastQuestion ? '完成复习' : '下一题'}
                            <ArrowRight size={16} />
                          </button>
                        </>
                      )}
                    </div>
                  </>
                )}

                {question.type === 'short' && (
                  <>
                    <div className="review-short">
                      <label className="review-short-label" htmlFor="review-short-input">
                        我的回答 <span>（可选，不计分，只帮你理清思路）</span>
                      </label>
                      <textarea
                        id="review-short-input"
                        className="textarea review-short-input"
                        value={session.shortText}
                        disabled={session.revealed}
                        onChange={(e) => setSession({ ...session, shortText: e.target.value })}
                        placeholder="试着用自己的话回答这个问题，哪怕只写几个关键词…"
                        rows={4}
                        maxLength={800}
                      />
                    </div>

                    {!session.revealed ? (
                      <div className="review-question-foot">
                        <span className="review-question-foot-hint">
                          写不写都没关系，先在心里组织一下语言。
                        </span>
                        <button type="button" className="btn btn-primary btn-lg" onClick={revealShort}>
                          <BookOpen size={16} />
                          查看参考答案
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="review-reference" role="status">
                          <div className="review-reference-label">
                            <BookOpen size={15} />
                            参考答案
                          </div>
                          <p className="review-reference-answer">{question.answer}</p>
                          {question.explanation && (
                            <div className="review-explanation">
                              <span className="review-explanation-label">评分要点</span>
                              <p>{question.explanation}</p>
                            </div>
                          )}
                        </div>
                        <div className="review-selfgrade">
                          <div className="review-selfgrade-label">
                            对照参考答案，你觉得自己记住了吗？
                            <span>诚实一点，复习安排才会更贴合你。</span>
                          </div>
                          <div className="review-selfgrade-actions">
                            <button
                              type="button"
                              className="review-grade is-again"
                              onClick={() => gradeShort('again')}
                            >
                              <RotateCcw size={16} />
                              <span>没记住</span>
                            </button>
                            <button
                              type="button"
                              className="review-grade is-hard"
                              onClick={() => gradeShort('hard')}
                            >
                              <CloudFog size={16} />
                              <span>有点模糊</span>
                            </button>
                            <button
                              type="button"
                              className="review-grade is-good"
                              onClick={() => gradeShort('good')}
                            >
                              <Check size={16} />
                              <span>记住了</span>
                            </button>
                          </div>
                        </div>
                      </>
                    )}
                  </>
                )}
              </section>
            </>
          )}

          {/* 结果 */}
          {!loading && !genError && session && session.stage === 'done' && resultNode && summary && (
            <section className={`review-result card is-${summary.aggregate}`}>
              <header className="review-result-hero">
                <div className={`review-result-seal is-${summary.aggregate}`}>
                  {summary.aggregate === 'good' ? (
                    <Check size={28} />
                  ) : summary.aggregate === 'hard' ? (
                    <CloudFog size={26} />
                  ) : (
                    <RotateCcw size={26} />
                  )}
                </div>
                <div className="review-result-hero-text">
                  <div className="eyebrow">
                    {pendingMode ? 'DIAGNOSTIC COMPLETE · 诊断完成' : 'SESSION COMPLETE · 本次回顾'}
                  </div>
                  <h2 className="review-result-title serif">
                    {pendingMode ? (passed ? '诊断通过' : '诊断完成') : '复习完成'}
                  </h2>
                  <p className="review-result-sub">
                    {pendingMode
                      ? passed
                        ? '这次诊断答得不错，这条知识可以转入正式知识库了。'
                        : '这次作答还有些不稳，建议回到待巩固，再读一遍通俗版。'
                      : summary.aggregate === 'good'
                        ? '这一轮答得漂亮，理解又被重新握稳了一点。'
                        : summary.aggregate === 'hard'
                          ? '有些地方还模糊，没关系，下次复习会来得更早一些。'
                          : '这次没记住也没关系，明天它会再次出现，帮你把它握稳。'}
                  </p>
                </div>
                <div className="review-result-node">
                  <div className="review-result-node-domain">
                    <DomainDot color={resultDomain?.color} size={7} />
                    {resultDomain?.name ?? '未分组'}
                  </div>
                  <div className="review-result-node-name serif">{resultNode.name}</div>
                </div>
              </header>

              <div className="review-result-grid">
                <div className="review-result-tile">
                  <div className="review-result-tile-label">掌握程度</div>
                  <div className="review-result-mastery">
                    <MasteryBadge mastery={summary.masteryBefore} />
                    <ArrowRight size={15} className="review-result-mastery-arrow" />
                    <MasteryBadge mastery={summary.masteryAfter} />
                  </div>
                  <div className="review-result-tile-note">{masteryNote}</div>
                </div>
                <div className="review-result-tile">
                  <div className="review-result-tile-label">下次复习</div>
                  <div className="review-result-next">{formatDue(resultNode.review.dueAt)}</div>
                  <div className="review-result-tile-note">
                    {resultNode.review.dueAt
                      ? `${formatDate(resultNode.review.dueAt)} · 间隔 ${resultNode.review.intervalDays} 天`
                      : '尚未安排复习'}
                  </div>
                </div>
                <div className="review-result-tile">
                  <div className="review-result-tile-label">本次作答</div>
                  <div className="review-result-scores">
                    {summary.choiceTotal > 0 && (
                      <span>
                        选择题 <strong>{summary.choiceCorrect} / {summary.choiceTotal}</strong>
                      </span>
                    )}
                    {summary.shortTotal > 0 && (
                      <span>
                        简答自评 <strong>{shortBreakdown}</strong>
                      </span>
                    )}
                  </div>
                  <div className="review-result-tile-note">{aggregateNote}</div>
                </div>
              </div>

              {/* 待巩固诊断的结论与操作 */}
              {pendingMode && (
                <div className={`review-decision ${passed ? 'is-pass' : 'is-soft'}`}>
                  <div className="review-decision-icon">
                    {passed ? <Sprout size={20} /> : <BookOpen size={20} />}
                  </div>
                  <div className="review-decision-text">
                    {passed ? (
                      <>
                        <div className="review-decision-title">诊断通过，可以转入正式知识库了</div>
                        <p>转入后，这条知识会以「已理解」进入正式知识库，并按掌握程度安排第一次复习。</p>
                      </>
                    ) : (
                      <>
                        <div className="review-decision-title">建议再读一遍通俗版</div>
                        <p>
                          这次作答还不够稳。回到待巩固，再读一遍通俗版，把直觉养稳后再转正也不迟；如果你确认自己已经理解了，也可以直接转正。
                        </p>
                      </>
                    )}
                  </div>
                  <div className="review-decision-actions">
                    {passed ? (
                      <>
                        <button type="button" className="btn btn-ghost" onClick={() => navigate('/pending')}>
                          稍后再转正
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary btn-lg"
                          onClick={() => promoteNodeToFormal(resultNode.id, resultNode.name)}
                        >
                          <Sprout size={16} />
                          转入正式知识库
                        </button>
                      </>
                    ) : (
                      <>
                        <button type="button" className="btn btn-ghost" onClick={() => navigate('/pending')}>
                          返回待巩固
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={() => setPromoteConfirmOpen(true)}
                        >
                          <CheckCircle2 size={15} />
                          仍然确认已理解并转正
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* 薄弱前置 */}
              {weakPrereqs.length > 0 ? (
                <div className="review-weak">
                  <div className="review-weak-head">
                    <div>
                      <div className="section-label">薄弱前置</div>
                      <h3 className="review-weak-title serif">补一补这些前置，理解会更扎实</h3>
                    </div>
                    <span className="review-weak-count">{weakPrereqs.length} 项</span>
                  </div>
                  <div className="review-weak-list">
                    {weakPrereqs.map(({ node: prereq, edge }) => (
                      <div className="review-weak-card" key={prereq.id}>
                        <div className="review-weak-card-main">
                          <div className="review-weak-card-name serif">{prereq.name}</div>
                          <div className="review-weak-card-meta">
                            <MasteryBadge mastery={prereq.mastery} />
                            {prereq.stage === 'pending_stable' && (
                              <span className="review-weak-tag is-pending">待稳定</span>
                            )}
                            {edge.strength === 'must' && (
                              <span className="review-weak-tag is-must">必须掌握</span>
                            )}
                            {edge.note && <span className="review-weak-note">{edge.note}</span>}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => navigate(`/knowledge/${prereq.id}`)}
                        >
                          去补学
                          <ArrowRight size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ) : prereqTotal > 0 ? (
                <div className="review-weak-clear">
                  <CheckCircle2 size={15} />
                  前置知识都很稳，这次可以放心往前走。
                </div>
              ) : null}

              {/* 复习模式的操作 */}
              {!pendingMode && (
                <div className="review-result-actions">
                  {nextQueueId ? (
                    <>
                      <span className="review-result-queue-hint">
                        队列里还有 {remainingQueue.length} 个待复习知识点
                      </span>
                      <button type="button" className="btn btn-ghost" onClick={exitSession}>
                        完成
                      </button>
                      <button type="button" className="btn btn-primary btn-lg" onClick={handleNextInQueue}>
                        下一个知识点
                        <ArrowRight size={16} />
                      </button>
                    </>
                  ) : (
                    <>
                      <span className="review-result-queue-hint">这一轮复习就到这里。</span>
                      <button type="button" className="btn btn-primary btn-lg" onClick={exitSession}>
                        <Check size={16} />
                        完成
                      </button>
                    </>
                  )}
                </div>
              )}
            </section>
          )}
        </>
      )}

      <ConfirmDialog
        open={promoteConfirmOpen}
        title="确认转入正式知识库？"
        description="这条知识会以「已理解」的状态转入正式知识库，并安排第一次复习。如果你还想再读一遍通俗版，可以先返回待巩固。"
        confirmLabel="确认转正"
        cancelLabel="再想想"
        onClose={() => setPromoteConfirmOpen(false)}
        onConfirm={() => {
          if (!session || !resultNode) return;
          promoteNodeToFormal(session.nodeId, resultNode.name);
        }}
      />
    </div>
  );
}
