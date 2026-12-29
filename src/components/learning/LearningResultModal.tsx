import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  RefreshCw,
  Send,
  Sparkles,
} from 'lucide-react';
import { Modal } from '../ui';
import { MarkdownView } from '../MarkdownView';
import { useAppStore } from '../../store';
import { MASTERY_META } from '../../lib/mastery';
import { scoreToMastery } from '../../lib/learning';
import { nowIso, uid } from '../../lib/id';
import {
  generateLearningQuiz,
  gradeLearningQuiz,
  reviseLearningSummary,
} from '../../ai/learning';
import type {
  LearningQuizAttempt,
  LearningSummary,
  LearningSummaryFeedbackMessage,
  MasteryLevel,
} from '../../types';

export interface LearningResultModalProps {
  processId: string;
  open: boolean;
  onClose: () => void;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 一次学习过程结束后的唯一入口：
 * · 查看 AI 结合学习过程和已有知识整理的解析与路径；
 * · 有大问题时直接对话提出，让 AI 修订；
 * · 可选择最后做一次理解问卷（也可以不做，理解度按最低）；
 * · 对整理结果整体确认后，数据与理解度一起入库。
 */
export function LearningResultModal({ processId, open, onClose }: LearningResultModalProps) {
  const kb = useAppStore((s) => s.kb);
  const process = useAppStore((s) => s.kb.learningProcesses.find((item) => item.id === processId));
  const toast = useAppStore((s) => s.toast);
  const saveLearningSummary = useAppStore((s) => s.saveLearningSummary);
  const setLearningQuiz = useAppStore((s) => s.setLearningQuiz);
  const recordLearningQuizAttempt = useAppStore((s) => s.recordLearningQuizAttempt);
  const confirmLearningProcess = useAppStore((s) => s.confirmLearningProcess);

  const [feedback, setFeedback] = useState('');
  const [feedbackBusy, setFeedbackBusy] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [quizBusy, setQuizBusy] = useState<'generate' | 'grade' | null>(null);
  const [quizError, setQuizError] = useState<string | null>(null);
  const [editingQuiz, setEditingQuiz] = useState(false);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setFeedback('');
    setFeedbackBusy(false);
    setFeedbackError(null);
    setQuizBusy(null);
    setQuizError(null);
    setEditingQuiz(false);
    setAnswers({});
    setConfirmBusy(false);
    setConfirmError(null);
  }, [open, processId]);

  const summary = process?.summary;
  const quiz = process?.quiz;
  const attempts = quiz?.attempts ?? [];
  const latestAttempt = attempts[attempts.length - 1];
  const bestScore = process?.bestScore;
  const completed = process?.status === 'completed';
  const busy = feedbackBusy || quizBusy !== null || confirmBusy;
  const currentMastery: MasteryLevel | undefined =
    process?.mastery ?? (bestScore !== undefined ? scoreToMastery(bestScore) : undefined);

  const pathPreview = useMemo(() => summary?.paths.slice(0, 3) ?? [], [summary]);

  if (!open || !process || !summary) return null;
  const currentSummary: LearningSummary = summary;
  const currentQuiz = quiz;
  const currentAttempts = attempts;

  const close = () => {
    if (busy) return;
    onClose();
  };

  const handleSendFeedback = async () => {
    const text = feedback.trim();
    if (!text || feedbackBusy || quizBusy || confirmBusy || completed) return;
    setFeedbackBusy(true);
    setFeedbackError(null);
    try {
      const result = await reviseLearningSummary(process, kb, currentSummary, text);
      if (result.fallbackNotice) toast(result.fallbackNotice, 'info');
      const now = nowIso();
      const userMessage: LearningSummaryFeedbackMessage = {
        id: uid('lfb'),
        role: 'user',
        content: text,
        createdAt: now,
      };
      const assistantMessage: LearningSummaryFeedbackMessage = {
        id: uid('lfb'),
        role: 'assistant',
        content:
          result.provider === 'mock'
            ? '当前为演示模式，暂未按你的意见改写整理结果；接入真实 AI 接口后可实际修订。'
            : '已根据你的意见更新了整理结果。',
        createdAt: nowIso(),
      };
      saveLearningSummary(processId, {
        ...result.summary,
        feedback: [...currentSummary.feedback, userMessage, assistantMessage],
      });
      setFeedback('');
    } catch (error) {
      setFeedbackError(errorMessage(error));
    } finally {
      setFeedbackBusy(false);
    }
  };

  const handleStartQuiz = async () => {
    if (quizBusy || editingQuiz) return;
    setQuizError(null);
    if (currentQuiz?.questions.length) {
      setAnswers({});
      setEditingQuiz(true);
      return;
    }
    setQuizBusy('generate');
    try {
      const result = await generateLearningQuiz(process, kb, currentSummary);
      if (result.fallbackNotice) toast(result.fallbackNotice, 'info');
      setLearningQuiz(processId, result.questions);
      setAnswers({});
      setEditingQuiz(true);
    } catch (error) {
      setQuizError(errorMessage(error));
    } finally {
      setQuizBusy(null);
    }
  };

  const handleSubmitQuiz = async () => {
    if (quizBusy || !currentQuiz) return;
    setQuizBusy('grade');
    setQuizError(null);
    try {
      const result = await gradeLearningQuiz(currentQuiz.questions, answers);
      if (result.fallbackNotice) toast(result.fallbackNotice, 'info');
      const attempt: LearningQuizAttempt = {
        id: uid('lattempt'),
        answers: { ...answers },
        marks: result.marks,
        score: result.score,
        takenAt: nowIso(),
      };
      recordLearningQuizAttempt(processId, attempt);
      setEditingQuiz(false);
    } catch (error) {
      setQuizError(errorMessage(error));
    } finally {
      setQuizBusy(null);
    }
  };

  const handleConfirm = async () => {
    if (confirmBusy || feedbackBusy || quizBusy) return;
    setConfirmBusy(true);
    setConfirmError(null);
    try {
      const result = confirmLearningProcess(processId);
      const parts = [`新增 ${result.addedNodes} 个知识点`];
      if (result.updatedNodes) parts.push(`更新 ${result.updatedNodes} 个已有知识点`);
      if (result.addedEdges) parts.push(`${result.addedEdges} 条关系`);
      if (result.addedPaths) parts.push(`${result.addedPaths} 条学习路径`);
      const understanding =
        currentAttempts.length > 0 ? MASTERY_META[result.mastery].label : '未测验（按最低）';
      toast(`已入库：${parts.join('、')}；理解度：${understanding}。`, 'success');
      onClose();
    } catch (error) {
      setConfirmError(errorMessage(error));
    } finally {
      setConfirmBusy(false);
    }
  };

  const footer = editingQuiz ? (
    <>
      <button
        type="button"
        className="btn btn-ghost"
        onClick={() => setEditingQuiz(false)}
        disabled={quizBusy !== null}
      >
        先不做
      </button>
      <button
        type="button"
        className="btn btn-primary"
        onClick={() => void handleSubmitQuiz()}
        disabled={quizBusy !== null || !currentQuiz}
      >
        {quizBusy === 'grade' ? <span className="spinner" /> : <ClipboardCheck size={15} />}
        {quizBusy === 'grade' ? '正在批改…' : '提交答卷'}
      </button>
    </>
  ) : completed ? (
    <button type="button" className="btn btn-primary" onClick={close}>
      关闭
    </button>
  ) : (
    <>
      <button type="button" className="btn btn-ghost" onClick={close} disabled={busy}>
        稍后再确认
      </button>
      <button
        type="button"
        className="btn btn-primary learn-confirm-btn"
        onClick={() => void handleConfirm()}
        disabled={busy}
      >
        {confirmBusy ? <span className="spinner" /> : <CheckCircle2 size={15} />}
        {confirmBusy
          ? '正在入库…'
          : currentAttempts.length
            ? '确认入库'
            : '确认入库（未测验，理解度最低）'}
      </button>
    </>
  );

  return (
    <Modal
      open={open}
      onClose={close}
      title={completed ? '本次学习整理' : '结束学习 · 整理与确认'}
      subtitle={
        completed
          ? '这份整理已经确认入库。你仍可以补做或重做理解问卷；最高分将用于更新理解度。'
          : 'AI 已根据整段学习过程和已有相关知识整理出以下内容。有意见可以直接说；整理结果整体确认后入库，不逐项修改。'
      }
      icon={<Sparkles size={19} />}
      size="xl"
      closeOnBackdrop={!busy}
      footer={footer}
      className="learn-result-modal"
    >
      <div className="learn-result">
        <section className="learn-result-summary" aria-label="学习整理结果">
          <div className="learn-result-summary-head">
            <div>
              <div className="learn-result-kicker mono">LEARNING SUMMARY</div>
              <h3 className="learn-result-title serif">{currentSummary.title}</h3>
            </div>
            <span className="learn-result-revision">第 {currentSummary.revision} 版</span>
          </div>
          <div className="learn-result-counts">
            <span>{currentSummary.nodes.length} 个知识点</span>
            <span>{currentSummary.edges.length} 条关系</span>
            <span>{currentSummary.paths.length} 条学习路径</span>
            {currentSummary.nodes.length > 0 && (
              <span className="learn-result-node-names">{currentSummary.nodes.map((node) => node.name).join('、')}</span>
            )}
          </div>
          <div className="learn-result-analysis">
            <MarkdownView text={currentSummary.analysis} />
          </div>
          {pathPreview.length > 0 && (
            <details className="learn-result-paths">
              <summary>查看学习路径（{pathPreview.length} 条）</summary>
              <div className="learn-result-path-list">
                {pathPreview.map((path) => (
                  <div className="learn-result-path" key={path.tempId}>
                    <div className="learn-result-path-title">{path.title}</div>
                    {path.description && <p className="learn-result-path-desc">{path.description}</p>}
                    <ol>
                      {path.steps.map((step, index) => (
                        <li key={`${path.tempId}-${index}`}>
                          <span className="learn-result-step-title">{step.title}</span>
                          {step.detail && <span className="learn-result-step-detail">{step.detail}</span>}
                        </li>
                      ))}
                    </ol>
                  </div>
                ))}
              </div>
            </details>
          )}

          {!completed && (
            <div className="learn-result-feedback">
              <div className="learn-result-section-title">对整理结果有修改意见？直接说</div>
              {currentSummary.feedback.length > 0 && (
                <div className="learn-result-feedback-list" aria-label="整理修改意见对话">
                  {currentSummary.feedback.map((message) => (
                    <div
                      key={message.id}
                      className={`learn-result-feedback-item is-${message.role}`}
                    >
                      <span className="learn-result-feedback-role">{message.role === 'user' ? '你' : 'AI'}</span>
                      <span>{message.content}</span>
                    </div>
                  ))}
                </div>
              )}
              <div className="learn-result-feedback-input">
                <textarea
                  className="textarea learn-result-feedback-textarea"
                  rows={2}
                  value={feedback}
                  placeholder="例如：第二段不准确，应该……"
                  onChange={(event) => setFeedback(event.target.value)}
                  disabled={feedbackBusy || quizBusy !== null || confirmBusy}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => void handleSendFeedback()}
                  disabled={!feedback.trim() || feedbackBusy || quizBusy !== null || confirmBusy}
                >
                  {feedbackBusy ? <span className="spinner" /> : <Send size={14} />}
                  {feedbackBusy ? '正在修改…' : '提出修改'}
                </button>
              </div>
              {feedbackError && (
                <div className="learn-result-error" role="alert">
                  <AlertTriangle size={14} />
                  <span>{feedbackError}</span>
                </div>
              )}
            </div>
          )}
          {completed && currentSummary.feedback.length > 0 && (
            <details className="learn-result-paths learn-result-feedback-history">
              <summary>查看曾经提出的修改意见</summary>
              <div className="learn-result-feedback-list">
                {currentSummary.feedback.map((message) => (
                  <div key={message.id} className={`learn-result-feedback-item is-${message.role}`}>
                    <span className="learn-result-feedback-role">{message.role === 'user' ? '你' : 'AI'}</span>
                    <span>{message.content}</span>
                  </div>
                ))}
              </div>
            </details>
          )}
        </section>

        <section className="learn-result-quiz" aria-label="最终理解问卷">
          <div className="learn-result-quiz-head">
            <div>
              <div className="learn-result-kicker mono">UNDERSTANDING CHECK</div>
              <h3 className="learn-result-section-title">理解小测（全程只做这一次）</h3>
              <p className="learn-result-quiz-desc">
                根据学习内容的难度由 AI 出题；程序批改选择题，AI 批改简答题。可直接确认入库，但未测验时理解度按最低计算。
              </p>
            </div>
            {bestScore !== undefined && (
              <div className="learn-result-score">
                <div className="learn-result-score-value serif">{Math.round(bestScore)}</div>
                <div className="learn-result-score-label">历史最高分</div>
              </div>
            )}
          </div>

          {currentQuiz && currentAttempts.length > 0 && (
            <div className="learn-result-quiz-history">
              <div className="learn-result-quiz-score-row">
                <span>最近一次：{latestAttempt?.score ?? 0} 分</span>
                {bestScore !== undefined && <span>最高分：{Math.round(bestScore)} 分</span>}
                {currentMastery && (
                  <span>当前理解度：{MASTERY_META[currentMastery].label}</span>
                )}
              </div>
              {latestAttempt && (
                <ul className="learn-result-quiz-marks">
                  {latestAttempt.marks.map((mark) => {
                    const question = currentQuiz.questions.find((item) => item.id === mark.questionId);
                    return (
                      <li key={mark.questionId}>
                        <div className="learn-result-mark-head">
                          <span>{question?.prompt ?? '题目'}</span>
                          <span className={mark.correct ? 'is-correct' : 'is-wrong'}>
                            {mark.score} / 100
                          </span>
                        </div>
                        {mark.feedback && <div className="learn-result-mark-feedback">{mark.feedback}</div>}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          {editingQuiz && currentQuiz ? (
            <div className="learn-quiz-form">
              {currentQuiz.questions.map((question, index) => {
                const value = answers[question.id] ?? '';
                return (
                  <fieldset className="learn-quiz-question" key={question.id}>
                    <legend>
                      <span className="learn-quiz-no mono">{String(index + 1).padStart(2, '0')}</span>
                      <span>{question.prompt}</span>
                    </legend>
                    {question.type === 'choice' ? (
                      <div className="learn-quiz-options">
                        {(question.options ?? []).map((option, optionIndex) => (
                          <label className="learn-quiz-option" key={`${question.id}-${optionIndex}`}>
                            <input
                              type="radio"
                              name={`learn-quiz-${question.id}`}
                              value={String(optionIndex)}
                              checked={value === String(optionIndex)}
                              onChange={() =>
                                setAnswers((prev) => ({ ...prev, [question.id]: String(optionIndex) }))
                              }
                              disabled={quizBusy !== null}
                            />
                            <span>{option}</span>
                          </label>
                        ))}
                      </div>
                    ) : (
                      <textarea
                        className="textarea learn-quiz-short"
                        rows={3}
                        value={value}
                        placeholder="用自己的话回答…"
                        onChange={(event) =>
                          setAnswers((prev) => ({ ...prev, [question.id]: event.target.value }))
                        }
                        disabled={quizBusy !== null}
                      />
                    )}
                  </fieldset>
                );
              })}
              <div className="learn-quiz-note">
                提交后可重新测验；同一学习过程的最高分将会保留。
              </div>
            </div>
          ) : (
            <div className="learn-result-quiz-empty">
              {currentAttempts.length === 0 ? (
                <p>
                  {completed
                    ? '这次学习入库时没有做测验，理解度已按最低计算。现在仍可以补测，最高分覆盖旧结果。'
                    : '还没有做理解测验。可以现在开始；也可以直接确认入库，理解度按最低计算。'}
                </p>
              ) : (
                <p>测验可以重做，最高分覆盖较低分数；当前理解度按最高分计算。</p>
              )}
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void handleStartQuiz()}
                disabled={quizBusy !== null || feedbackBusy || confirmBusy}
              >
                {quizBusy === 'generate' ? (
                  <span className="spinner" />
                ) : currentQuiz?.questions.length ? (
                  <RefreshCw size={15} />
                ) : (
                  <ClipboardCheck size={15} />
                )}
                {quizBusy === 'generate'
                  ? '正在出卷…'
                  : currentQuiz?.questions.length
                    ? currentAttempts.length
                      ? '再测一次'
                      : '开始理解测验'
                    : '开始理解测验（AI 出卷）'}
              </button>
            </div>
          )}
          {quizError && (
            <div className="learn-result-error" role="alert">
              <AlertTriangle size={14} />
              <span>{quizError}</span>
            </div>
          )}
          {confirmError && (
            <div className="learn-result-error" role="alert">
              <AlertTriangle size={14} />
              <span>{confirmError}</span>
            </div>
          )}
        </section>
      </div>
    </Modal>
  );
}

export default LearningResultModal;
