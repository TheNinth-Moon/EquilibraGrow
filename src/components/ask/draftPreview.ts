import type {
  DraftEdge,
  DraftNode,
  DraftPath,
  DraftStatus,
  KnowledgeBaseState,
  LearningDraft,
} from '../../types';
import { findNodeByName, normalizeName } from '../../lib/graph';
import type { Tone } from '../ui';

/**
 * 学习小结的“入库预览”工具（与弹窗页脚的“将新增 / 更新 / 添加 …”一一对应）。
 * 预览保持“简单可解释”，判定口径：
 *  - 端点可解析 = 已在知识库中（名称或别名）或本次被勾选新增的知识点（名称或别名）；
 *  - 已存在的知识点不会重复新增；若勾选 updateExisting 且简介不同，则计为“更新”；
 *  - 已勾选且两端可解析的依赖计为“将添加”；已勾选且目标与带 nodeName 的步骤都可解析的路径计为“将添加”；
 *  - 已勾选但端点/目标无法解析的条目计为“将跳过”（store.acceptDraft 会返回 skipped 并提示）。
 * 注：store.acceptDraft 对“知识库里已存在的同型依赖 / 同名路径”会静默去重，不计入 skipped；
 * 这类重复不影响预览，确认后以 acceptDraft 返回的实际摘要为准（toast 会说明）。
 */

export interface DraftPreview {
  /** 将被新增的知识点（按 draft.nodes 顺序，已去重） */
  newNodes: DraftNode[];
  /** 已存在且勾选了“用本次内容更新现有简介”、且简介确有差异的节点 */
  updateNodes: DraftNode[];
  /** 已存在且简介有差异的节点（无论是否勾选更新） */
  updateCandidates: DraftNode[];
  /** 已勾选且端点可解析的依赖（将添加） */
  resolvableEdges: DraftEdge[];
  /** 已勾选且目标/步骤可解析的路径（将添加） */
  resolvablePaths: DraftPath[];
  /** 将添加的依赖数（= resolvableEdges.length） */
  addedEdgeCount: number;
  /** 将添加的路径数（= resolvablePaths.length） */
  addedPathCount: number;
  /** 已勾选但端点无法解析、确认时会被跳过的依赖数 */
  unresolvedEdgeCount: number;
  /** 已勾选但目标/步骤无法解析、确认时会被跳过的路径数 */
  unresolvedPathCount: number;
  /** 确认后可被依赖/路径解析的名称集合（归一化后，含别名） */
  resolvable: Set<string>;
}

export interface DraftUiRefs {
  activeDraftId: string | null;
  activeSessionId: string | null;
}

export const DRAFT_STATUS_META: Record<DraftStatus, { label: string; tone: Tone }> = {
  pending: { label: '待整理', tone: 'amber' },
  accepted: { label: '已入库', tone: 'pine' },
  rejected: { label: '已放弃', tone: 'muted' },
};

export function isSameText(a: string | null | undefined, b: string | null | undefined): boolean {
  return normalizeName(a ?? '') === normalizeName(b ?? '');
}

/** 与 acceptDraft 一致：确认后能够被 findNode 命中的全部名称（归一化，含别名）。 */
export function buildResolvableSet(kb: KnowledgeBaseState, draft: LearningDraft): Set<string> {
  const names = new Set<string>();
  for (const node of kb.nodes) {
    names.add(normalizeName(node.name));
    for (const alias of node.aliases) names.add(normalizeName(alias));
  }
  for (const node of draft.nodes) {
    if (!node.selected) continue;
    if (findNodeByName(kb, node.name)) continue;
    const norm = normalizeName(node.name);
    if (!norm || names.has(norm)) continue;
    names.add(norm);
    for (const alias of node.aliases) names.add(normalizeName(alias));
  }
  return names;
}

export function endpointOk(name: string, resolvable: Set<string>): boolean {
  const norm = normalizeName(name);
  return Boolean(norm) && resolvable.has(norm);
}

export function edgeResolvable(edge: DraftEdge, resolvable: Set<string>): boolean {
  return endpointOk(edge.fromName, resolvable) && endpointOk(edge.toName, resolvable);
}

export function pathResolvable(path: DraftPath, resolvable: Set<string>): boolean {
  if (!endpointOk(path.targetName, resolvable)) return false;
  return path.steps.every((step) => !step.nodeName || endpointOk(step.nodeName, resolvable));
}

export function computeDraftPreview(kb: KnowledgeBaseState, draft: LearningDraft): DraftPreview {
  const resolvable = buildResolvableSet(kb, draft);

  const newNodes: DraftNode[] = [];
  const seenNew = new Set<string>();
  for (const node of draft.nodes) {
    if (!node.selected) continue;
    if (findNodeByName(kb, node.name)) continue;
    const norm = normalizeName(node.name);
    if (!norm || seenNew.has(norm)) continue;
    seenNew.add(norm);
    for (const alias of node.aliases) seenNew.add(normalizeName(alias));
    newNodes.push(node);
  }

  const updateCandidates = draft.nodes.filter((node) => {
    const existing = findNodeByName(kb, node.name);
    return Boolean(existing) && !isSameText(node.summary, existing?.summary);
  });
  const updateNodes = updateCandidates.filter((node) => node.updateExisting);

  const resolvableEdges = draft.edges.filter((edge) => edge.selected && edgeResolvable(edge, resolvable));
  const unresolvedEdgeCount = draft.edges.filter(
    (edge) => edge.selected && !edgeResolvable(edge, resolvable),
  ).length;

  const resolvablePaths = draft.paths.filter((path) => path.selected && pathResolvable(path, resolvable));
  const unresolvedPathCount = draft.paths.filter(
    (path) => path.selected && !pathResolvable(path, resolvable),
  ).length;

  return {
    newNodes,
    updateNodes,
    updateCandidates,
    resolvableEdges,
    resolvablePaths,
    addedEdgeCount: resolvableEdges.length,
    addedPathCount: resolvablePaths.length,
    unresolvedEdgeCount,
    unresolvedPathCount,
    resolvable,
  };
}

/** 取当前“正在整理”的待整理小结：优先 activeDraftId，否则回退到当前会话的 draft。 */
export function findPendingDraft(kb: KnowledgeBaseState, ui: DraftUiRefs): LearningDraft | undefined {
  const active = ui.activeDraftId
    ? kb.drafts.find((d) => d.id === ui.activeDraftId && d.status === 'pending')
    : undefined;
  if (active) return active;
  const session = ui.activeSessionId ? kb.qaSessions.find((s) => s.id === ui.activeSessionId) : undefined;
  const sessionDraft = session?.draftId
    ? kb.drafts.find((d) => d.id === session.draftId && d.status === 'pending')
    : undefined;
  return sessionDraft;
}

/** 解释页底部小结条使用：activeDraftId（任意状态）或当前会话的 draft（任意状态）。 */
export function findDraftForStrip(kb: KnowledgeBaseState, ui: DraftUiRefs): LearningDraft | undefined {
  const active = ui.activeDraftId ? kb.drafts.find((d) => d.id === ui.activeDraftId) : undefined;
  if (active) return active;
  const session = ui.activeSessionId ? kb.qaSessions.find((s) => s.id === ui.activeSessionId) : undefined;
  return session?.draftId ? kb.drafts.find((d) => d.id === session.draftId) : undefined;
}

/**
 * 在 draft.nodes 里按名称（含别名）找节点。
 * 由回答要点直接抽取、尚未展开解释的节点（explained === false）不算“已解析”，
 * 这样从回答里点击要点进入解释页时仍会生成完整解释，并回填到同一个草稿节点。
 */
export function findDraftNode(draft: LearningDraft | undefined, name: string): DraftNode | undefined {
  if (!draft) return undefined;
  const norm = normalizeName(name);
  if (!norm) return undefined;
  const resolved = draft.nodes.filter((n) => n.explained !== false);
  return (
    resolved.find((n) => normalizeName(n.name) === norm) ??
    resolved.find((n) => n.aliases.some((a) => normalizeName(a) === norm))
  );
}

/** 统计“学习小结”里真正值得展示的既有知识名（去重，保持顺序）。 */
export function collectTouchedNames(kb: KnowledgeBaseState, draft: LearningDraft): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  const push = (name: string) => {
    const node = findNodeByName(kb, name);
    if (!node) return;
    if (seen.has(node.id)) return;
    seen.add(node.id);
    result.push(node.name);
  };
  for (const name of draft.touchedNames) push(name);
  for (const node of draft.nodes) push(node.name);
  for (const edge of draft.edges) {
    push(edge.fromName);
    push(edge.toName);
  }
  return result;
}

/** 解析当前活跃小结里“应展示”的节点：KB 优先、草稿兜底；同时返回草稿节点。 */
export function resolveDisplayNode(
  kb: KnowledgeBaseState,
  draft: LearningDraft | undefined,
  name: string,
): { kbNode: ReturnType<typeof findNodeByName>; draftNode: DraftNode | undefined } {
  return {
    kbNode: findNodeByName(kb, name),
    draftNode: findDraftNode(draft, name),
  };
}
