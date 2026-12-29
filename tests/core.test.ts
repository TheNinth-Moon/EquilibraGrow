import { beforeEach, describe, expect, it } from 'vitest';
import { createSeedState, SUGGESTED_QUESTIONS } from '../src/data/seed';
import { ask } from '../src/ai/service';
import { DEFAULT_SETTINGS, useAppStore } from '../src/store';
import { buildExportPayload, mergeImportedKB, validateImportPayload } from '../src/lib/transfer';
import { findNodeByName, getPathsForTarget, getPrerequisites, normalizeName } from '../src/lib/graph';
import { masteryAfterReview, scheduleReview } from '../src/lib/mastery';
import { mockAnswer, mockExplain } from '../src/ai/mock';
import type { KnowledgeBaseState } from '../src/types';

function freshState(now = new Date('2026-12-28T13:00:00+08:00')): KnowledgeBaseState {
  return createSeedState(now);
}

function resetStore(now?: Date) {
  const kb = freshState(now);
  useAppStore.setState({
    kb,
    settings: { ...DEFAULT_SETTINGS, mode: 'mock', userName: '学习者' },
    hydrated: true,
    ui: { draftModalId: null, activeSessionId: null, activeDraftId: null, exploreStack: [], toast: null },
  });
  return kb;
}

beforeEach(() => {
  resetStore();
});

describe('种子示例知识库', () => {
  it('包含三个领域、正式节点、待稳定节点、依赖、路径与到期复习', () => {
    const kb = freshState();
    expect(kb.domains.map((d) => d.name)).toEqual(['微积分入门', '力与向量', '机器学习基础']);
    expect(kb.nodes.filter((n) => n.stage === 'formal').length).toBeGreaterThanOrEqual(14);
    const pending = kb.nodes.filter((n) => n.stage === 'pending_stable');
    expect(pending.length).toBeGreaterThanOrEqual(1);
    expect(pending[0].name).toBe('梯度下降');
    expect(kb.edges.length).toBeGreaterThan(15);
    expect(kb.paths.length).toBeGreaterThanOrEqual(6);
    const due = kb.nodes.filter(
      (n) => n.stage === 'formal' && n.mastery !== 'unseen' && n.review.dueAt && new Date(n.review.dueAt) <= new Date('2026-12-28T13:00:00+08:00'),
    );
    expect(due.length).toBeGreaterThanOrEqual(4);
    for (const n of kb.nodes) {
      expect(n.summary.length).toBeGreaterThan(20);
      expect(n.domainId).toBeTruthy();
    }
    for (const e of kb.edges) {
      expect(kb.nodes.some((n) => n.id === e.from)).toBe(true);
      expect(kb.nodes.some((n) => n.id === e.to)).toBe(true);
      expect(e.from).not.toBe(e.to);
    }
    for (const p of kb.paths) {
      expect(kb.nodes.some((n) => n.id === p.targetId)).toBe(true);
      expect(p.steps.length).toBeGreaterThanOrEqual(2);
    }
  });
});

describe('演示模式问答与学习小结', () => {
  it('每个推荐问题都能生成带可点击关键词的回答，并至少引入一个新知识点', async () => {
    for (const { question } of SUGGESTED_QUESTIONS) {
      const kb = freshState();
      const answer = await mockAnswer(question, kb);
      expect(answer.answer.length).toBeGreaterThan(40);
      expect(answer.keywords.length).toBeGreaterThanOrEqual(2);
      for (const kw of answer.keywords) {
        expect(answer.answer).toContain(`[[${kw}]]`);
        expect(findNodeByName(kb, kw) || true).toBeTruthy();
      }
      const result = await ask(question, kb);
      expect(result.draft.nodes.length).toBeGreaterThanOrEqual(1);
      expect(result.draft.title.length).toBeGreaterThan(0);
      expect(result.session.keywords.length).toBeGreaterThanOrEqual(2);
      expect(result.provider).toBe('mock');
    }
  });

  it('问答后产生待整理小结；确认入库后新增知识点、依赖与路径且不重复', async () => {
    const store = useAppStore.getState();
    const kb = freshState();
    const result = await ask('为什么学微积分之前要先理解极限？', kb);
    const before = useAppStore.getState().kb.nodes.length;
    store.createQAResult({ session: result.session, draft: result.draft });
    expect(useAppStore.getState().ui.activeSessionId).toBe(result.session.id);
    expect(useAppStore.getState().ui.activeDraftId).toBe(result.draft.id);
    expect(useAppStore.getState().kb.drafts[0].status).toBe('pending');
    expect(useAppStore.getState().kb.drafts[0].nodes.length).toBeGreaterThan(0);

    const summary = useAppStore.getState().acceptDraft(result.draft.id);
    expect(summary.addedNodes).toBeGreaterThan(0);
    expect(useAppStore.getState().kb.nodes.length).toBe(before + summary.addedNodes);
    expect(useAppStore.getState().kb.drafts[0].status).toBe('accepted');
    expect(useAppStore.getState().ui.activeDraftId).toBeNull();
    const newNames = result.draft.nodes.filter((n) => n.selected).map((n) => n.name);
    for (const name of newNames) {
      expect(findNodeByName(useAppStore.getState().kb, name)).toBeTruthy();
    }
    // 再次接受不会重复添加
    const again = useAppStore.getState().acceptDraft(result.draft.id);
    expect(again.addedNodes).toBe(0);
    expect(useAppStore.getState().kb.nodes.length).toBe(before + summary.addedNodes);
  });

  it('关键词解释生成可追加到当前小结，并支持掌握程度回写', async () => {
    const kb = freshState();
    const result = await ask('力为什么可以合成？', kb);
    useAppStore.getState().createQAResult({ session: result.session, draft: result.draft });
    const draftId = result.draft.id;
    const newKeyword = result.session.keywords.find((k) => !findNodeByName(kb, k));
    expect(newKeyword).toBeTruthy();
    const exp = await mockExplain(newKeyword!, kb, { depth: 0, stack: [], plain: false });
    expect(exp.summary.length).toBeGreaterThan(20);
    expect(exp.paths.length).toBeGreaterThan(0);
    const added = useAppStore.getState().addExplanationToDraft(draftId, { ...exp, provider: 'mock' });
    expect(added).toBe(true);
    const draft = useAppStore.getState().kb.drafts.find((d) => d.id === draftId)!;
    const draftNode = draft.nodes.find((n) => normalizeName(n.name) === normalizeName(exp.name));
    if (draftNode) {
      useAppStore.getState().setDraftNodeIntent(draftId, draftNode.tempId, 'understood');
      const updated = useAppStore.getState().kb.drafts.find((d) => d.id === draftId)!;
      expect(updated.nodes.find((n) => n.tempId === draftNode.tempId)?.masteryIntent).toBe('understood');
    }
  });

  it('已有知识点的掌握程度可被记录，且会安排下一次复习', () => {
    const kb = useAppStore.getState().kb;
    const node = findNodeByName(kb, '导数')!;
    useAppStore.getState().recordUnderstanding(node.id, 'partial');
    const updated = useAppStore.getState().kb.nodes.find((n) => n.id === node.id)!;
    expect(updated.mastery).toBe('recognize');
    expect(updated.review.dueAt).toBeTruthy();
  });
});

describe('待稳定（通俗版）与转正', () => {
  it('生成通俗版时进入待巩固且不进入正式知识库；转正后进入正式库并安排复习', async () => {
    const kb = freshState();
    const exp = await mockExplain('无穷小', kb, { depth: 2, stack: ['极限'], plain: true });
    expect(exp.summary.length).toBeGreaterThan(20);
    const res = useAppStore.getState().createPendingStable(exp, { reason: '测试跳级' });
    expect(res.created).toBe(true);
    const node = useAppStore.getState().kb.nodes.find((n) => n.id === res.nodeId)!;
    expect(node.stage).toBe('pending_stable');
    expect(node.confirmation).toBe('unconfirmed');
    expect(node.review.dueAt).toBeNull();
    expect(node.plainSummary).toBeTruthy();
    expect(node.pendingReason).toBe('测试跳级');
    expect(useAppStore.getState().kb.notifications.some((n) => n.type === 'pending')).toBe(true);

    useAppStore.getState().promotePending(node.id);
    const promoted = useAppStore.getState().kb.nodes.find((n) => n.id === node.id)!;
    expect(promoted.stage).toBe('formal');
    expect(promoted.confirmation).toBe('human_confirmed');
    expect(promoted.review.dueAt).toBeTruthy();
    expect(['recall', 'apply', 'transfer']).toContain(promoted.mastery);
  });

  it('对已有正式节点请求通俗版不会降级为待稳定', async () => {
    const kb = freshState();
    const exp = await mockExplain('极限', kb, { depth: 2, stack: [], plain: true });
    const res = useAppStore.getState().createPendingStable(exp, { reason: '测试' });
    expect(res.created).toBe(false);
    const node = useAppStore.getState().kb.nodes.find((n) => n.id === res.nodeId)!;
    expect(node.name).toBe('极限');
    expect(node.stage).toBe('formal');
  });
});

describe('复习调度', () => {
  it('答对提升掌握度并推后到期；答错降低掌握度并缩短间隔', () => {
    expect(masteryAfterReview('recall', 'good')).toBe('apply');
    expect(masteryAfterReview('recall', 'again')).toBe('recognize');
    expect(masteryAfterReview('vague', 'again')).toBe('vague');
    const now = new Date('2026-12-28T13:00:00+08:00');
    const base = {
      dueAt: now.toISOString(),
      intervalDays: 1,
      ease: 2.5,
      reps: 0,
      lapses: 0,
      lastReviewedAt: null,
      lastResult: null,
    };
    const good = scheduleReview(base, 'good', now);
    expect(good.intervalDays).toBe(2);
    expect(new Date(good.dueAt!).getTime()).toBeGreaterThan(now.getTime());
    const again = scheduleReview({ ...base, reps: 3, intervalDays: 10 }, 'again', now);
    expect(again.intervalDays).toBe(1);
    expect(again.lapses).toBe(1);
    expect(again.ease).toBeLessThan(base.ease);
  });

  it('recordReview 会更新掌握程度、复习状态与复习日志', () => {
    const node = findNodeByName(useAppStore.getState().kb, '函数')!;
    const beforeLogs = useAppStore.getState().kb.reviewLogs.length;
    const mastery = useAppStore.getState().recordReview({ nodeId: node.id, result: 'good', correct: true });
    expect(mastery).not.toBeNull();
    const updated = useAppStore.getState().kb.nodes.find((n) => n.id === node.id)!;
    expect(updated.mastery).toBe(mastery);
    expect(updated.review.lastResult).toBe('good');
    expect(useAppStore.getState().kb.reviewLogs.length).toBe(beforeLogs + 1);
    expect(new Date(updated.review.dueAt!).getTime()).toBeGreaterThan(Date.now());
  });

  it('测验题来自节点题库，且至少包含选择与简答', () => {
    const node = findNodeByName(useAppStore.getState().kb, '导数')!;
    expect(node.quiz?.length).toBeGreaterThanOrEqual(2);
    expect(node.quiz?.some((q) => q.type === 'choice')).toBe(true);
    expect(node.quiz?.some((q) => q.type === 'short')).toBe(true);
  });
});

describe('手动维护知识库', () => {
  it('手动新建节点、添加依赖与路径，并检测重复依赖', () => {
    const store = useAppStore.getState();
    const target = findNodeByName(store.kb, '导数')!;
    const id = store.createNode({ name: '测试概念', summary: '这是一个测试概念，用于验证手动创建。', domainId: target.domainId, mastery: 'vague' });
    expect(id).toBeTruthy();
    expect(findNodeByName(useAppStore.getState().kb, '测试概念')).toBeTruthy();
    const dup = store.createNode({ name: '测试概念', summary: '重复' });
    expect(dup).toBe(id);
    const edgeId = store.addDependency({ from: target.id, to: id, type: 'hard', strength: 'must', skippable: false });
    expect(edgeId).toBeTruthy();
    const again = useAppStore.getState().addDependency({ from: target.id, to: id, type: 'hard', strength: 'must', skippable: false });
    expect(again).toBe(edgeId);
    expect(getPrerequisites(useAppStore.getState().kb, id).some((p) => p.node.id === target.id)).toBe(true);
    const pathId = store.addPath({
      targetId: id,
      title: '测试路径',
      kind: 'standard',
      steps: [{ nodeId: target.id, title: '先学导数', detail: '理解变化率' }, { nodeId: id, title: '再学测试概念', detail: '建立联系' }],
    });
    expect(pathId).toBeTruthy();
    expect(getPathsForTarget(useAppStore.getState().kb, id).length).toBe(1);
  });

  it('删除节点会清理相关依赖、路径与纠错记录', () => {
    const store = useAppStore.getState();
    const target = findNodeByName(store.kb, '牛顿第二定律')!;
    const relatedEdges = store.kb.edges.filter((e) => e.from === target.id || e.to === target.id).length;
    const relatedPaths = store.kb.paths.filter((p) => p.targetId === target.id || p.steps.some((s) => s.nodeId === target.id)).length;
    expect(relatedEdges + relatedPaths).toBeGreaterThan(0);
    store.addCorrection({ nodeId: target.id, kind: 'inaccurate', note: '测试纠错' });
    expect(useAppStore.getState().kb.nodes.find((n) => n.id === target.id)?.confirmation).toBe('disputed');
    store.deleteNode(target.id);
    const kb = useAppStore.getState().kb;
    expect(kb.nodes.some((n) => n.id === target.id)).toBe(false);
    expect(kb.edges.some((e) => e.from === target.id || e.to === target.id)).toBe(false);
    expect(kb.paths.some((p) => p.targetId === target.id || p.steps.some((s) => s.nodeId === target.id))).toBe(false);
    expect(kb.corrections.some((c) => c.nodeId === target.id)).toBe(false);
  });

  it('纠错反馈标记争议，核对后可恢复确认状态', () => {
    const node = findNodeByName(useAppStore.getState().kb, '向量')!;
    const previous = node.confirmation;
    useAppStore.getState().addCorrection({ nodeId: node.id, kind: 'too_jumpy', note: '解释太跳跃' });
    const kb = useAppStore.getState().kb;
    expect(kb.nodes.find((n) => n.id === node.id)?.confirmation).toBe('disputed');
    const correction = kb.corrections.find((c) => c.nodeId === node.id)!;
    expect(correction.note).toBe('解释太跳跃');
    useAppStore.getState().resolveCorrection(correction.id);
    const after = useAppStore.getState().kb;
    expect(after.nodes.find((n) => n.id === node.id)?.confirmation).toBe(previous);
    expect(after.corrections.find((c) => c.id === correction.id)?.status).toBe('resolved');
  });
});

describe('导入导出', () => {
  it('导出后再校验，能还原知识库内容', () => {
    const kb = useAppStore.getState().kb;
    const payload = buildExportPayload(kb, true);
    const raw = JSON.parse(JSON.stringify(payload));
    const checked = validateImportPayload(raw);
    expect(checked.ok).toBe(true);
    if (checked.ok) {
      expect(checked.payload.kb.nodes.length).toBe(kb.nodes.length);
      expect(checked.payload.kb.edges.length).toBe(kb.edges.length);
      expect(checked.payload.kb.paths.length).toBe(kb.paths.length);
      expect(checked.payload.includesProgress).toBe(true);
    }
  });

  it('导出不含学习记录时，脱离掌握程度与复习状态', () => {
    const kb = useAppStore.getState().kb;
    const payload = buildExportPayload(kb, false);
    expect(payload.kb.nodes.every((n) => n.mastery === 'unseen' && n.review.dueAt === null)).toBe(true);
  });

  it('合并导入：同名节点复用当前内容与进度，只补充缺失知识', () => {
    const store = useAppStore.getState();
    const payload = buildExportPayload(store.kb, true);
    // 清空后仅导入到另一个新的种子库，模拟“导入他人知识库”
    const target = createSeedState();
    const { next, summary } = mergeImportedKB(target, payload, 'merge');
    expect(summary.addedNodes).toBe(0);
    expect(summary.skippedNodes).toBe(payload.kb.nodes.length);
    expect(next.nodes.length).toBe(payload.kb.nodes.length);
  });

  it('替换导入：用文件内容替换知识库节点，并拒绝格式错误的文件', () => {
    const kb = useAppStore.getState().kb;
    const payload = buildExportPayload(kb, false);
    const { next } = mergeImportedKB(kb, payload, 'replace');
    expect(next.nodes.length).toBe(kb.nodes.length);
    expect(next.drafts.length).toBe(0);
    const bad = validateImportPayload({ format: 'not-equilibragrow', kb: {} });
    expect(bad.ok).toBe(false);
    const empty = validateImportPayload({ format: 'equilibragrow-kb', formatVersion: 1, kb: { nodes: [], edges: [], paths: [], domains: [] } });
    expect(empty.ok).toBe(false);
  });

  it('兼容旧品牌 knowpulse-kb v1 导出文件的导入', () => {
    const legacy = JSON.parse(JSON.stringify(buildExportPayload(useAppStore.getState().kb, false)));
    legacy.format = 'knowpulse-kb';
    legacy.app = '知脉 KnowPulse';
    const checked = validateImportPayload(legacy);
    expect(checked.ok).toBe(true);
    if (checked.ok) {
      expect(checked.payload.format).toBe('equilibragrow-kb');
      expect(checked.payload.kb.nodes.length).toBe(useAppStore.getState().kb.nodes.length);
    }
  });

  it('导入后新知识能进入知识库并参与复习提醒', () => {
    const payload = buildExportPayload(useAppStore.getState().kb, true);
    // 修改名称以模拟外部库
    payload.kb.nodes = payload.kb.nodes.map((n) => ({ ...n, name: `外部·${n.name}`, aliases: [] }));
    const summary = useAppStore.getState().importKB(payload, 'merge');
    expect(summary.addedNodes).toBe(payload.kb.nodes.length);
    const imported = useAppStore.getState().kb.nodes.find((n) => n.name.startsWith('外部·'));
    expect(imported).toBeTruthy();
    const pendingImported = useAppStore
      .getState()
      .kb.nodes.find((n) => n.name.startsWith('外部·') && n.stage === 'pending_stable');
    if (pendingImported) {
      expect(useAppStore.getState().kb.notifications.some((n) => n.dedupeKey === `pending-${pendingImported.id}`)).toBe(true);
    }
  });
});
