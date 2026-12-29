import type { MasteryLevel, ReviewResult, ReviewState, Understanding } from '../types';
import { addDays, isDue } from './date';

export const MASTERY_ORDER: MasteryLevel[] = ['unseen', 'vague', 'recognize', 'recall', 'apply', 'transfer'];

export const MASTERY_META: Record<
  MasteryLevel,
  { label: string; short: string; description: string }
> = {
  unseen: { label: '未接触', short: '未接触', description: '还没有开始学习这条知识' },
  vague: { label: '模糊', short: '模糊', description: '有印象，但还说不清楚' },
  recognize: { label: '能识别', short: '识别', description: '能认出它，理解基本含义' },
  recall: { label: '能复述', short: '复述', description: '能用自己的话把它讲出来' },
  apply: { label: '能应用', short: '应用', description: '能在题目或新情境中正确使用' },
  transfer: { label: '能迁移', short: '迁移', description: '能把它带到其他领域解决问题' },
};

export type LearningState = 'unseen' | 'partial' | 'understood' | 'due' | 'pending_stable';

export const LEARNING_STATE_META: Record<
  LearningState,
  { label: string; tone: 'muted' | 'amber' | 'info' | 'rose' | 'pine'; description: string }
> = {
  unseen: { label: '未接触', tone: 'muted', description: '还没有开始学习' },
  partial: { label: '部分理解', tone: 'info', description: '有印象，但还不够稳定' },
  understood: { label: '已理解', tone: 'pine', description: '能够复述或应用' },
  due: { label: '待复习', tone: 'rose', description: '到了安排复习的时间' },
  pending_stable: { label: '待稳定', tone: 'amber', description: '跳级得到的通俗理解，尚未转正' },
};

export function masteryRank(level: MasteryLevel): number {
  return MASTERY_ORDER.indexOf(level);
}

export function clampMasteryRank(rank: number): MasteryLevel {
  return MASTERY_ORDER[Math.max(0, Math.min(MASTERY_ORDER.length - 1, rank))];
}

export function understandingToMastery(intent: Understanding): MasteryLevel {
  if (intent === 'understood') return 'recall';
  if (intent === 'partial') return 'recognize';
  return 'vague';
}

export function learningState(
  node: { stage: string; mastery: MasteryLevel; review: { dueAt: string | null } },
  now: string | number | Date = new Date(),
): LearningState {
  if (node.stage === 'pending_stable') return 'pending_stable';
  if (node.mastery === 'unseen') return 'unseen';
  if (isDue(node.review.dueAt, now)) return 'due';
  if (node.mastery === 'vague' || node.mastery === 'recognize') return 'partial';
  return 'understood';
}

export function defaultReviewState(): ReviewState {
  return {
    dueAt: null,
    intervalDays: 1,
    ease: 2.5,
    reps: 0,
    lapses: 0,
    lastReviewedAt: null,
    lastResult: null,
  };
}

/** 首次学习 / 刚确认理解后的复习安排 */
export function reviewForMastery(mastery: MasteryLevel, now: string | number | Date = new Date()): ReviewState {
  const base = defaultReviewState();
  const daysByMastery: Record<MasteryLevel, number> = {
    unseen: 0,
    vague: 1,
    recognize: 2,
    recall: 4,
    apply: 7,
    transfer: 14,
  };
  const days = daysByMastery[mastery];
  if (!days) return base;
  return {
    ...base,
    dueAt: addDays(now, days).toISOString(),
    intervalDays: days,
    reps: 0,
    lastReviewedAt: null,
  };
}

/** 间隔重复：根据一次复习结果计算下一次到期时间 */
export function scheduleReview(
  prev: ReviewState,
  result: ReviewResult,
  now: string | number | Date = new Date(),
): ReviewState {
  const ease = Math.max(1.3, Math.min(3.2, prev.ease));
  let interval = Math.max(1, prev.intervalDays || 1);
  let nextEase = ease;
  let reps = prev.reps;
  let lapses = prev.lapses;

  if (result === 'again') {
    lapses += 1;
    nextEase = Math.max(1.3, ease - 0.2);
    interval = 1;
    reps = 0;
  } else if (result === 'hard') {
    nextEase = Math.max(1.3, ease - 0.15);
    interval = Math.max(1, Math.round(interval * 1.2));
    reps += 1;
  } else if (result === 'good') {
    interval = reps === 0 ? 2 : Math.max(2, Math.round(interval * ease));
    reps += 1;
  } else {
    nextEase = Math.min(3.2, ease + 0.15);
    interval = Math.max(3, Math.round(interval * ease * 1.35));
    reps += 1;
  }

  return {
    ...prev,
    ease: Number(nextEase.toFixed(2)),
    intervalDays: interval,
    reps,
    lapses,
    dueAt: addDays(now, interval).toISOString(),
    lastReviewedAt: new Date(now).toISOString(),
    lastResult: result,
  };
}

export function masteryAfterReview(current: MasteryLevel, result: ReviewResult): MasteryLevel {
  const rank = masteryRank(current);
  if (result === 'again') return clampMasteryRank(Math.max(1, rank - 1));
  if (result === 'hard') return clampMasteryRank(Math.max(1, rank));
  if (result === 'good') return clampMasteryRank(rank + 1);
  return clampMasteryRank(rank + 2);
}

/** 自评“理解了/部分理解/还不懂”后的掌握层级 */
export function masteryAfterUnderstanding(current: MasteryLevel, intent: Understanding): MasteryLevel {
  if (intent === 'understood') return clampMasteryRank(Math.max(masteryRank(current), masteryRank('recall')));
  if (intent === 'partial') return 'recognize';
  return 'vague';
}

export function nextMasteryForNewKnowledge(intent: Understanding | undefined): MasteryLevel {
  if (!intent) return 'unseen';
  return understandingToMastery(intent);
}
