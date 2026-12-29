import type {
  ConfirmationLevel,
  DepStrength,
  DepType,
  DependencyEdge,
  Domain,
  DomainColor,
  DraftStatus,
  ExportPayload,
  ImportResultSummary,
  KnowledgeBaseState,
  KnowledgeNode,
  LearningPath,
  MasteryLevel,
  NodeStage,
  ReviewState,
  PathKind,
} from '../types';
import { nowIso, uid } from './id';
import { defaultReviewState } from './mastery';
import { DOMAIN_PALETTE, findNodeByName, normalizeName } from './graph';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

const MASTERY_VALUES: MasteryLevel[] = ['unseen', 'vague', 'recognize', 'recall', 'apply', 'transfer'];
const CONFIRMATION_VALUES: ConfirmationLevel[] = ['unconfirmed', 'ai_confirmed', 'human_confirmed', 'disputed'];
const DEP_TYPES: DepType[] = ['hard', 'soft', 'tool', 'background', 'alternative'];
const DEP_STRENGTHS: DepStrength[] = ['must', 'suggest', 'aware'];
const COLORS: DomainColor[] = ['pine', 'ochre', 'indigo', 'rose', 'sky', 'plum', 'moss'];

function normalizeReview(raw: unknown): ReviewState {
  const r = isObj(raw) ? raw : {};
  const fallback = defaultReviewState();
  return {
    dueAt: typeof r.dueAt === 'string' ? r.dueAt : null,
    intervalDays: typeof r.intervalDays === 'number' && r.intervalDays > 0 ? r.intervalDays : fallback.intervalDays,
    ease: typeof r.ease === 'number' && r.ease >= 1 ? r.ease : fallback.ease,
    reps: typeof r.reps === 'number' && r.reps >= 0 ? r.reps : 0,
    lapses: typeof r.lapses === 'number' && r.lapses >= 0 ? r.lapses : 0,
    lastReviewedAt: typeof r.lastReviewedAt === 'string' ? r.lastReviewedAt : null,
    lastResult:
      r.lastResult === 'again' || r.lastResult === 'hard' || r.lastResult === 'good' || r.lastResult === 'easy'
        ? r.lastResult
        : null,
  };
}

export function validateImportPayload(raw: unknown): { ok: true; payload: ExportPayload } | { ok: false; error: string } {
  if (!isObj(raw)) return { ok: false, error: '文件内容不是有效的 JSON 对象。' };
  // 兼容旧品牌（knowpulse-kb）导出的 v1 文件；新导出统一使用 equilibragrow-kb。
  if (raw.format !== 'equilibragrow-kb' && raw.format !== 'knowpulse-kb') {
    return { ok: false, error: '这不是图式生长导出的知识库文件（缺少 format: equilibragrow-kb）。' };
  }
  if (raw.formatVersion !== 1) {
    return { ok: false, error: `不支持的文件版本：${String(raw.formatVersion)}。当前仅支持 formatVersion 1。` };
  }
  if (!isObj(raw.kb)) return { ok: false, error: '文件缺少 kb 数据块。' };
  const kb = raw.kb;
  if (!Array.isArray(kb.nodes) || !Array.isArray(kb.edges) || !Array.isArray(kb.paths) || !Array.isArray(kb.domains)) {
    return { ok: false, error: '文件缺少 domains / nodes / edges / paths 数组。' };
  }
  if (kb.nodes.length === 0) return { ok: false, error: '文件里没有知识条目。' };
  const seenIds = new Set<string>();
  for (let i = 0; i < kb.nodes.length; i += 1) {
    const n = kb.nodes[i];
    if (!isObj(n)) return { ok: false, error: `第 ${i + 1} 个知识条目格式错误。` };
    const name = str(n.name).trim();
    if (!name) return { ok: false, error: `第 ${i + 1} 个知识条目缺少名称。` };
    if (typeof n.summary !== 'string') return { ok: false, error: `知识条目「${name}」缺少内容简介。` };
    const id = str(n.id) || `import-node-${i}`;
    if (seenIds.has(id)) return { ok: false, error: `知识条目 id 重复：${id}。` };
    seenIds.add(id);
  }
  const domains: Domain[] = kb.domains.map((d, i): Domain => {
    const o = isObj(d) ? d : {};
    return {
      id: str(o.id) || `import-domain-${i}`,
      name: str(o.name).trim() || `领域 ${i + 1}`,
      color: (COLORS as string[]).includes(str(o.color)) ? (o.color as DomainColor) : COLORS[i % COLORS.length],
      description: typeof o.description === 'string' ? o.description : undefined,
      createdAt: str(o.createdAt, nowIso()),
    };
  });
  const fallbackDomainId = domains[0]?.id ?? 'dom-imported';
  if (!domains.length) {
    domains.push({ id: fallbackDomainId, name: '导入的知识', color: 'pine', createdAt: nowIso() });
  }
  const domainIds = new Set(domains.map((d) => d.id));
  const nodes: KnowledgeNode[] = kb.nodes.map((rawNode, i) => {
    const n = rawNode as Record<string, unknown>;
    const id = str(n.id) || `import-node-${i}`;
    const name = str(n.name).trim();
    const domainId = domainIds.has(str(n.domainId)) ? str(n.domainId) : fallbackDomainId;
    const stage: NodeStage = n.stage === 'pending_stable' ? 'pending_stable' : 'formal';
    const confirmation: ConfirmationLevel = (CONFIRMATION_VALUES as string[]).includes(str(n.confirmation))
      ? (n.confirmation as ConfirmationLevel)
      : 'human_confirmed';
    const mastery: MasteryLevel = (MASTERY_VALUES as string[]).includes(str(n.mastery))
      ? (n.mastery as MasteryLevel)
      : 'unseen';
    const sources = arr(n.sources)
      .filter(isObj)
      .map((s) => ({
        kind: (['builtin', 'ai', 'user', 'import'] as string[]).includes(str(s.kind))
          ? (s.kind as 'builtin' | 'ai' | 'user' | 'import')
          : 'import',
        label: str(s.label, '导入'),
        note: typeof s.note === 'string' ? s.note : undefined,
        url: typeof s.url === 'string' ? s.url : undefined,
      }));
    const rawHistory = arr(n.history)
      .filter(isObj)
      .map((h) => ({
        version: typeof h.version === 'number' ? h.version : 1,
        at: str(h.at, str(n.updatedAt, nowIso())),
        summary: str(h.summary, '导入'),
        by: (['builtin', 'ai', 'user', 'import', 'system'] as string[]).includes(str(h.by))
          ? (h.by as 'builtin' | 'ai' | 'user' | 'import' | 'system')
          : 'import',
      }));
    const quiz = arr(n.quiz)
      .filter(isObj)
      .map((q, qi) => ({
        id: str(q.id) || `q-${id}-${qi}`,
        type: q.type === 'choice' ? ('choice' as const) : ('short' as const),
        prompt: str(q.prompt, ''),
        options: arr(q.options).filter((x): x is string => typeof x === 'string'),
        answerIndex: typeof q.answerIndex === 'number' ? q.answerIndex : undefined,
        answer: str(q.answer, ''),
        explanation: typeof q.explanation === 'string' ? q.explanation : undefined,
      }))
      .filter((q) => q.prompt);
    return {
      id,
      name,
      aliases: arr(n.aliases).filter((x): x is string => typeof x === 'string'),
      domainId,
      stage,
      confirmation,
      summary: str(n.summary),
      plainSummary: typeof n.plainSummary === 'string' ? n.plainSummary : undefined,
      preface: typeof n.preface === 'string' ? n.preface : undefined,
      keywords: arr(n.keywords).filter((x): x is string => typeof x === 'string'),
      tags: arr(n.tags).filter((x): x is string => typeof x === 'string'),
      sources: sources.length ? sources : [{ kind: 'import', label: '导入的知识库文件' }],
      version: typeof n.version === 'number' ? n.version : 1,
      history: rawHistory.length
        ? rawHistory
        : [{ version: 1, at: str(n.updatedAt, nowIso()), summary: '从知识库文件导入', by: 'import' as const }],
      createdAt: str(n.createdAt, nowIso()),
      updatedAt: str(n.updatedAt, nowIso()),
      mastery,
      review: normalizeReview(n.review),
      quiz: quiz.length ? quiz : undefined,
      createdBy: (['builtin', 'ai', 'user', 'import'] as string[]).includes(str(n.createdBy))
        ? (n.createdBy as 'builtin' | 'ai' | 'user' | 'import')
        : 'import',
      pendingReason: typeof n.pendingReason === 'string' ? n.pendingReason : undefined,
      pendingSince: typeof n.pendingSince === 'string' ? n.pendingSince : undefined,
    };
  });
  const nodeIds = new Set(nodes.map((n) => n.id));
  const edges: DependencyEdge[] = arr(kb.edges)
    .filter(isObj)
    .map((e, i): DependencyEdge | null => {
      const from = str(e.from);
      const to = str(e.to);
      if (!nodeIds.has(from) || !nodeIds.has(to) || from === to) return null;
      return {
        id: str(e.id) || `import-edge-${i}`,
        from,
        to,
        type: (DEP_TYPES as string[]).includes(str(e.type)) ? (e.type as DepType) : 'soft',
        strength: (DEP_STRENGTHS as string[]).includes(str(e.strength)) ? (e.strength as DepStrength) : 'suggest',
        skippable: typeof e.skippable === 'boolean' ? e.skippable : true,
        note: typeof e.note === 'string' ? e.note : undefined,
        source: (['builtin', 'ai', 'user'] as string[]).includes(str(e.source))
          ? (e.source as 'builtin' | 'ai' | 'user')
          : 'user',
        createdAt: str(e.createdAt, nowIso()),
      };
    })
    .filter((x): x is DependencyEdge => x !== null);
  const paths: LearningPath[] = arr(kb.paths)
    .filter(isObj)
    .map((p, i): LearningPath | null => {
      const targetId = str(p.targetId);
      if (!nodeIds.has(targetId)) return null;
      const steps = arr(p.steps)
        .filter(isObj)
        .map((s) => ({
          nodeId: nodeIds.has(str(s.nodeId)) ? str(s.nodeId) : undefined,
          title: str(s.title, ''),
          detail: str(s.detail, ''),
        }))
        .filter((s) => s.title || s.detail);
      if (!steps.length) return null;
      return {
        id: str(p.id) || `import-path-${i}`,
        targetId,
        title: str(p.title, '学习路径'),
        kind: (p.kind === 'alternative' ? 'alternative' : 'standard') as PathKind,
        description: typeof p.description === 'string' ? p.description : undefined,
        steps,
        estimatedMinutes: typeof p.estimatedMinutes === 'number' ? p.estimatedMinutes : undefined,
        recommended: Boolean(p.recommended),
        source: (['builtin', 'ai', 'user'] as string[]).includes(str(p.source))
          ? (p.source as 'builtin' | 'ai' | 'user')
          : 'user',
        createdAt: str(p.createdAt, nowIso()),
        updatedAt: str(p.updatedAt, nowIso()),
      };
    })
    .filter((x): x is LearningPath => x !== null);
  return {
    ok: true,
    payload: {
      format: 'equilibragrow-kb',
      formatVersion: 1,
      app: '图式生长 EquilibraGrow',
      exportedAt: str(raw.exportedAt, nowIso()),
      includesProgress: Boolean(raw.includesProgress),
      kb: { domains, nodes, edges, paths },
    },
  };
}

export function buildExportPayload(kb: KnowledgeBaseState, includeProgress: boolean): ExportPayload {
  const nodes = includeProgress
    ? kb.nodes
    : kb.nodes.map((n) => ({
        ...n,
        mastery: 'unseen' as MasteryLevel,
        review: defaultReviewState(),
        plainSummary: n.plainSummary,
      }));
  return {
    format: 'equilibragrow-kb',
    formatVersion: 1,
    app: '图式生长 EquilibraGrow',
    exportedAt: nowIso(),
    includesProgress: includeProgress,
    kb: {
      domains: kb.domains,
      nodes,
      edges: kb.edges,
      paths: kb.paths,
    },
  };
}

/**
 * 把导入的知识库合并到当前知识库中；同名知识节点复用当前节点，
 * 不覆盖已有内容和学习记录，只补充缺失的知识、依赖和路径。
 */
export function mergeImportedKB(
  current: KnowledgeBaseState,
  payload: ExportPayload,
  mode: 'merge' | 'replace',
): { next: KnowledgeBaseState; summary: ImportResultSummary } {
  const now = nowIso();
  const base: KnowledgeBaseState =
    mode === 'replace'
      ? {
          ...current,
          domains: [],
          nodes: [],
          edges: [],
          paths: [],
          drafts: [],
          qaSessions: [],
          learningProcesses: [],
          notifications: [],
          corrections: [],
          reviewLogs: [],
          updatedAt: now,
        }
      : current;

  const next: KnowledgeBaseState = {
    ...base,
    domains: [...base.domains],
    nodes: [...base.nodes],
    edges: [...base.edges],
    paths: [...base.paths],
  };
  const summary: ImportResultSummary = {
    addedNodes: 0,
    updatedNodes: 0,
    skippedNodes: 0,
    addedEdges: 0,
    addedPaths: 0,
    addedDomains: 0,
  };

  // 1. domains
  const domainIdMap = new Map<string, string>();
  for (const d of payload.kb.domains) {
    const existing = next.domains.find((x) => normalizeName(x.name) === normalizeName(d.name));
    if (existing) {
      domainIdMap.set(d.id, existing.id);
      continue;
    }
    let id = d.id;
    if (next.domains.some((x) => x.id === id)) id = uid('dom');
    const newDomain: Domain = {
      ...d,
      id,
      color: d.color || DOMAIN_PALETTE[next.domains.length % DOMAIN_PALETTE.length],
    };
    next.domains.push(newDomain);
    domainIdMap.set(d.id, id);
    summary.addedDomains += 1;
  }

  // 2. nodes
  const nodeIdMap = new Map<string, string>();
  const importNodeById = new Map(payload.kb.nodes.map((n) => [n.id, n]));
  for (const imported of payload.kb.nodes) {
    const existing = findNodeByName(next, imported.name);
    if (existing) {
      nodeIdMap.set(imported.id, existing.id);
      summary.skippedNodes += 1;
      continue;
    }
    let id = imported.id;
    if (next.nodes.some((n) => n.id === id)) id = uid('node');
    const mappedDomainId = domainIdMap.get(imported.domainId) ?? next.domains[0]?.id ?? 'dom-imported';
    const newMastery: MasteryLevel = payload.includesProgress ? imported.mastery : 'unseen';
    const newReview: ReviewState = payload.includesProgress
      ? normalizeReview(imported.review)
      : defaultReviewState();
    if (imported.stage === 'pending_stable') {
      newReview.dueAt = null;
    }
    const nowNode: KnowledgeNode = {
      ...imported,
      id,
      domainId: mappedDomainId,
      mastery: newMastery,
      review: newReview,
      sources: [
        ...imported.sources,
        { kind: 'import', label: '从知识库文件导入', note: payload.includesProgress ? '含学习记录' : '不含学习记录' },
      ],
      version: (imported.version || 1) + 1,
      history: [
        ...imported.history,
        {
          version: (imported.version || 1) + 1,
          at: now,
          summary: `从「${payload.app}」导入`,
          by: 'import',
        },
      ],
      updatedAt: now,
    };
    nodeIdMap.set(imported.id, id);
    next.nodes.push(nowNode);
    summary.addedNodes += 1;
  }
  // 3. edges
  const edgeKey = (e: { from: string; to: string; type: string; strength: string }) =>
    `${e.from}->${e.to}:${e.type}:${e.strength}`;
  const existingEdgeKeys = new Set(next.edges.map(edgeKey));
  for (const e of payload.kb.edges) {
    const from = nodeIdMap.get(e.from);
    const to = nodeIdMap.get(e.to);
    if (!from || !to || from === to) continue;
    const candidate = {
      id: next.edges.some((x) => x.id === e.id) ? uid('edge') : e.id,
      from,
      to,
      type: e.type,
      strength: e.strength,
      skippable: e.skippable,
      note: e.note,
      source: e.source,
      createdAt: e.createdAt,
    };
    if (existingEdgeKeys.has(edgeKey(candidate))) continue;
    existingEdgeKeys.add(edgeKey(candidate));
    next.edges.push(candidate);
    summary.addedEdges += 1;
  }
  // 4. paths
  const pathKey = (targetId: string, title: string) => `${targetId}:${normalizeName(title)}`;
  const existingPathKeys = new Set(next.paths.map((p) => pathKey(p.targetId, p.title)));
  for (const p of payload.kb.paths) {
    const targetId = nodeIdMap.get(p.targetId);
    if (!targetId) continue;
    const steps = p.steps.map((s) => ({
      nodeId: s.nodeId ? nodeIdMap.get(s.nodeId) : undefined,
      title: s.title || (s.nodeId ? importNodeById.get(s.nodeId)?.name ?? '' : ''),
      detail: s.detail || '',
    }));
    if (!steps.length) continue;
    if (existingPathKeys.has(pathKey(targetId, p.title))) continue;
    const newPath: LearningPath = {
      ...p,
      id: next.paths.some((x) => x.id === p.id) ? uid('path') : p.id,
      targetId,
      steps,
      source: 'user',
      createdAt: p.createdAt,
      updatedAt: now,
    };
    existingPathKeys.add(pathKey(targetId, newPath.title));
    next.paths.push(newPath);
    summary.addedPaths += 1;
  }

  next.updatedAt = now;
  return { next, summary };
}

export function isDraftStatus(v: unknown): v is DraftStatus {
  return v === 'pending' || v === 'accepted' || v === 'rejected';
}
