import type { KnowledgeBaseState, KnowledgeNode } from '../types';
import { SUGGESTED_QUESTIONS } from '../data/seed';
import { getPrerequisites, normalizeName } from './graph';
import { masteryRank } from './mastery';
import { isDue } from './date';

export interface DiscoverSuggestion {
  question: string;
  tag: string;
}

function priority(node: KnowledgeNode, kb: KnowledgeBaseState, now: Date): number {
  let score = masteryRank(node.mastery);
  if (node.stage === 'pending_stable') score += 4;
  if (isDue(node.review.dueAt, now)) score += 6;
  if (node.stage === 'formal' && node.mastery === 'unseen') {
    const prereqs = getPrerequisites(kb, node.id);
    const ready = prereqs.every(
      ({ node: p, edge }) => edge.strength !== 'must' || masteryRank(p.mastery) >= masteryRank('recall'),
    );
    score += ready ? 4 : 1;
  }
  if (node.mastery === 'vague' || node.mastery === 'recognize') score += 3;
  return score;
}

/**
 * 首页“猜你想问”：完全根据当前个人知识库生成候选问题，不调用 AI。
 * 优先考虑待复习、掌握不稳、已具备前置的未学知识，再补充内置示例问题。
 * 每个问题都使用知识库中已有的名称，便于后续解释页直接复用条目。
 */
export function buildDiscoverQuestions(
  kb: KnowledgeBaseState,
  limit = 4,
  now: Date = new Date(),
): DiscoverSuggestion[] {
  const history = new Set(kb.qaSessions.map((s) => normalizeName(s.question)));
  for (const process of kb.learningProcesses ?? []) {
    history.add(normalizeName(process.title));
    for (const conversation of process.conversations) {
      for (const message of conversation.messages) {
        if (message.role === 'user' && !message.hidden) history.add(normalizeName(message.content));
      }
    }
  }
  const candidates = kb.nodes
    .filter((n) => n.name.trim())
    .slice()
    .sort((a, b) => priority(b, kb, now) - priority(a, kb, now) || a.name.localeCompare(b.name, 'zh-Hans-CN'));

  const result: DiscoverSuggestion[] = [];
  const used = new Set<string>();

  const push = (question: string, tag: string) => {
    const norm = normalizeName(question);
    if (!norm || history.has(norm) || used.has(norm)) return;
    used.add(norm);
    result.push({ question, tag });
  };

  for (const node of candidates) {
    if (result.length >= limit) break;
    const domain = kb.domains.find((d) => d.id === node.domainId);
    const tag = domain?.name ?? '我的知识';
    if (node.stage === 'pending_stable') {
      push(`用更通俗的例子解释「${node.name}」`, tag);
      continue;
    }
    const weakPrereq = getPrerequisites(kb, node.id).find(
      ({ node: p, edge }) => edge.strength === 'must' && masteryRank(p.mastery) < masteryRank('recall'),
    );
    if (weakPrereq) {
      push(`为什么先理解「${weakPrereq.node.name}」，才能学懂「${node.name}」？`, tag);
    } else if (node.mastery === 'unseen') {
      push(`「${node.name}」的核心是什么？`, tag);
    } else if (node.mastery === 'vague' || node.mastery === 'recognize') {
      push(`用一个例子讲清「${node.name}」`, tag);
    } else {
      push(`「${node.name}」最值得记住的要点是什么？`, tag);
    }
  }

  for (const item of SUGGESTED_QUESTIONS) {
    if (result.length >= limit) break;
    push(item.question, item.tag);
  }

  return result.slice(0, limit);
}
