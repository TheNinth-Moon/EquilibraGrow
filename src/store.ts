import { create } from 'zustand';
import type {
  AISettings,
  AppNotification,
  ConfirmationLevel,
  Correction,
  CorrectionKind,
  DepStrength,
  DepType,
  DependencyEdge,
  Domain,
  DraftAcceptSummary,
  DraftEdge,
  DraftNode,
  DraftPath,
  ExplanationResult,
  ExportPayload,
  ImportResultSummary,
  KnowledgeBaseState,
  KnowledgeNode,
  LearningAssistantInput,
  LearningConfirmResult,
  LearningConversation,
  LearningDraft,
  LearningMessage,
  LearningPath,
  LearningProcess,
  LearningQuizAttempt,
  LearningSummary,
  LearningSummaryFeedbackMessage,
  MasteryLevel,
  NodeSource,
  NodeStage,
  PathKind,
  PathStep,
  QASession,
  ReviewQuestion,
  ReviewResult,
  ToastState,
  Understanding,
} from './types';
import { createSeedState } from './data/seed';
import { addDays, dayKey, isDue } from './lib/date';
import { nowIso, uid } from './lib/id';
import {
  DOMAIN_PALETTE,
  findNodeByName,
  getConnectedComponent,
  getNodeById,
  getPrerequisites,
  normalizeName,
} from './lib/graph';
import {
  defaultReviewState,
  masteryAfterReview,
  masteryAfterUnderstanding,
  masteryRank,
  nextMasteryForNewKnowledge,
  reviewForMastery,
  scheduleReview,
} from './lib/mastery';
import { buildExportPayload, mergeImportedKB } from './lib/transfer';
import {
  applyBriefOnlyConstraint,
  findKeywordConversation,
  getBriefOnlyKeywords,
  newKeywordConversation,
  newLearningMessage,
  newLearningProcess,
  scoreToMastery,
  scoreToUnderstanding,
} from './lib/learning';
import * as platform from './platform';

export const DEFAULT_SETTINGS: AISettings = {
  mode: 'mock',
  baseUrl: 'https://api.openai.com/v1',
  apiKey: '',
  model: 'gpt-4o-mini',
  temperature: 0.4,
  fallbackToMock: true,
  remindersEnabled: true,
  userName: '学习者',
  developerMode: false,
  promptOverrides: {},
};

export interface CreateNodeInput {
  name: string;
  summary: string;
  domainId?: string;
  domainName?: string;
  aliases?: string[];
  keywords?: string[];
  tags?: string[];
  mastery?: MasteryLevel;
  stage?: NodeStage;
  confirmation?: ConfirmationLevel;
  plainSummary?: string;
  preface?: string;
  sources?: NodeSource[];
}

export type NodePatch = Partial<
  Pick<
    KnowledgeNode,
    | 'name'
    | 'aliases'
    | 'summary'
    | 'plainSummary'
    | 'preface'
    | 'keywords'
    | 'tags'
    | 'domainId'
    | 'confirmation'
  >
>;

export interface NewDependencyInput {
  from: string;
  to: string;
  type: DepType;
  strength: DepStrength;
  skippable: boolean;
  note?: string;
}

export interface NewPathInput {
  targetId: string;
  title: string;
  kind: PathKind;
  description?: string;
  steps: PathStep[];
  estimatedMinutes?: number;
  recommended?: boolean;
}

export type PathPatch = Partial<Pick<LearningPath, 'title' | 'kind' | 'description' | 'steps' | 'estimatedMinutes' | 'recommended'>>;

export interface CreateQAInput {
  session: QASession;
  draft: LearningDraft;
}

interface UIState {
  draftModalId: string | null;
  activeSessionId: string | null;
  activeDraftId: string | null;
  activeLearningProcessId: string | null;
  exploreStack: string[];
  toast: ToastState | null;
}

interface AppStore {
  kb: KnowledgeBaseState;
  settings: AISettings;
  hydrated: boolean;
  hydrateError: string | null;
  ui: UIState;

  hydrate: () => Promise<void>;
  toast: (message: string, kind?: ToastState['kind']) => void;
  dismissToast: () => void;

  // UI navigation helpers
  openDraftModal: (draftId: string) => void;
  closeDraftModal: () => void;
  selectQASession: (sessionId: string) => void;
  newQuestion: () => void;
  startExplore: (sessionId: string | null, keyword: string) => void;
  beginExploration: () => string | null;
  pushExplore: (keyword: string) => void;
  popExplore: () => void;
  jumpExplore: (index: number) => void;
  closeExplore: () => void;

  // Q&A and drafts
  createQAResult: (input: CreateQAInput) => void;
  addExplanationToDraft: (draftId: string, result: ExplanationResult) => boolean;
  updateDraftNode: (
    draftId: string,
    tempId: string,
    patch: Partial<Pick<DraftNode, 'name' | 'summary' | 'selected' | 'updateExisting' | 'masteryIntent'>>,
  ) => void;
  updateDraftEdge: (draftId: string, tempId: string, patch: Partial<Pick<DraftEdge, 'selected'>>) => void;
  updateDraftPath: (draftId: string, tempId: string, patch: Partial<Pick<DraftPath, 'selected'>>) => void;
  setDraftNodeIntent: (draftId: string, tempId: string, intent: Understanding) => void;
  acceptDraft: (draftId: string) => DraftAcceptSummary;
  rejectDraft: (draftId: string) => void;

  // 新主学习流程：主题对话 + 未入库关键词子对话（树）
  createLearningProcess: (question: string) => { processId: string; conversationId: string; messageId: string };
  openLearningProcess: (processId: string) => void;
  clearActiveLearningProcess: () => void;
  setActiveLearningConversation: (processId: string, conversationId: string) => void;
  addLearningUserMessage: (
    processId: string,
    conversationId: string,
    content: string,
    options?: { hidden?: boolean; modelContent?: string },
  ) => string | null;
  addLearningAssistantMessage: (
    processId: string,
    conversationId: string,
    input: LearningAssistantInput,
  ) => string | null;
  ensureLearningKeywordConversation: (
    processId: string,
    keyword: string,
    originMessageId: string,
  ) => { conversationId: string; created: boolean } | null;
  markLearningConversationUnderstood: (processId: string, conversationId: string, understood?: boolean) => void;
  saveLearningSummary: (processId: string, summary: LearningSummary) => void;
  setLearningQuiz: (processId: string, questions: ReviewQuestion[]) => void;
  recordLearningQuizAttempt: (processId: string, attempt: LearningQuizAttempt) => void;
  confirmLearningProcess: (processId: string) => LearningConfirmResult;

  // Knowledge lifecycle
  createPendingStable: (
    result: ExplanationResult,
    options?: { reason?: string; sourceDraftId?: string | null },
  ) => { nodeId: string; created: boolean };
  recordUnderstanding: (nodeId: string, intent: Understanding) => void;
  updateNodeMastery: (nodeId: string, mastery: MasteryLevel, options?: { reschedule?: boolean }) => void;
  recordReview: (input: {
    nodeId: string;
    result: ReviewResult;
    questionId?: string;
    correct?: boolean;
  }) => MasteryLevel | null;
  promotePending: (nodeId: string) => void;
  setNodeQuiz: (nodeId: string, quiz: ReviewQuestion[]) => void;

  // Corrections
  addCorrection: (input: { nodeId: string; kind: CorrectionKind; note: string }) => void;
  resolveCorrection: (correctionId: string) => void;

  // Notifications
  refreshReminders: () => void;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;

  // Manual editing
  createNode: (input: CreateNodeInput) => string;
  updateNode: (nodeId: string, patch: NodePatch) => void;
  deleteNode: (nodeId: string) => void;
  addDependency: (input: NewDependencyInput) => string | null;
  updateDependency: (
    id: string,
    patch: Partial<Pick<DependencyEdge, 'type' | 'strength' | 'skippable' | 'note'>>,
  ) => void;
  removeDependency: (id: string) => void;
  addPath: (input: NewPathInput) => string;
  updatePath: (id: string, patch: PathPatch) => void;
  removePath: (id: string) => void;
  createDomain: (name: string) => string;

  // Import / export / settings
  exportKB: (includeProgress: boolean) => ExportPayload;
  importKB: (payload: ExportPayload, mode: 'merge' | 'replace') => ImportResultSummary;
  resetDemo: () => void;
  /** 清空全部学习数据：知识条目、依赖、路径、问答、待整理、通知、纠错与复习记录；保留账号、设置与提示词。 */
  clearKnowledgeBase: () => void;
  updateSettings: (patch: Partial<AISettings>) => Promise<void>;
}

/* ------------------------------- helpers ------------------------------- */

const SCHEMA_VERSION = 1;

function normalizeProfile(raw: unknown, fallbackName: string): KnowledgeBaseState['profile'] {
  if (raw && typeof raw === 'object') {
    const p = raw as { name?: unknown; createdAt?: unknown };
    return {
      name: typeof p.name === 'string' && p.name.trim() ? p.name : fallbackName,
      createdAt: typeof p.createdAt === 'string' ? p.createdAt : nowIso(),
    };
  }
  return { name: fallbackName, createdAt: nowIso() };
}

function coerceLoadedState(raw: unknown): KnowledgeBaseState | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<KnowledgeBaseState>;
  if (!Array.isArray(obj.nodes) || !Array.isArray(obj.domains)) return null;
  return {
    schemaVersion: SCHEMA_VERSION,
    profile: normalizeProfile(obj.profile, '学习者'),
    domains: obj.domains,
    nodes: obj.nodes,
    edges: Array.isArray(obj.edges) ? obj.edges : [],
    paths: Array.isArray(obj.paths) ? obj.paths : [],
    drafts: Array.isArray(obj.drafts) ? obj.drafts : [],
    qaSessions: Array.isArray(obj.qaSessions) ? obj.qaSessions : [],
    learningProcesses: Array.isArray(obj.learningProcesses) ? obj.learningProcesses : [],
    notifications: Array.isArray(obj.notifications) ? obj.notifications : [],
    corrections: Array.isArray(obj.corrections) ? obj.corrections : [],
    reviewLogs: Array.isArray(obj.reviewLogs) ? obj.reviewLogs : [],
    createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : nowIso(),
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : nowIso(),
  };
}

function uniq<T>(items: T[]): T[] {
  return [...new Set(items)];
}

function makeNotification(
  partial: Omit<AppNotification, 'id' | 'createdAt' | 'read'> & { createdAt?: string; read?: boolean },
): AppNotification {
  return {
    id: uid('notice'),
    createdAt: partial.createdAt ?? nowIso(),
    read: partial.read ?? false,
    ...partial,
  };
}

function pushNotifications(notifications: AppNotification[], additions: AppNotification[]): AppNotification[] {
  return [...additions, ...notifications].slice(0, 80);
}

function ensureDomain(
  domains: Domain[],
  name: string | undefined | null,
  now: string,
): { domains: Domain[]; domainId: string } {
  const wanted = (name ?? '').trim() || '我的知识';
  const existing = domains.find((d) => normalizeName(d.name) === normalizeName(wanted));
  if (existing) return { domains, domainId: existing.id };
  const id = uid('dom');
  const color = DOMAIN_PALETTE[domains.length % DOMAIN_PALETTE.length];
  return {
    domains: [...domains, { id, name: wanted, color, createdAt: now }],
    domainId: id,
  };
}

function ensurePendingDraft(
  kb: KnowledgeBaseState,
  sessionId: string | null,
  title: string,
): { kb: KnowledgeBaseState; draftId: string } {
  const now = nowIso();
  const session = sessionId ? kb.qaSessions.find((s) => s.id === sessionId) : undefined;
  if (session?.draftId) {
    const existing = kb.drafts.find((d) => d.id === session.draftId);
    if (existing && existing.status === 'pending') {
      return { kb, draftId: existing.id };
    }
  }
  const draft: LearningDraft = {
    id: uid('draft'),
    sessionId: sessionId ?? null,
    title: session ? session.question : title,
    source: session ? 'qa' : 'explanation',
    createdAt: now,
    updatedAt: now,
    status: 'pending',
    summary: session?.summary ?? '',
    unresolved: session?.unresolved ?? [],
    touchedNames: [],
    nodes: [],
    edges: [],
    paths: [],
  };
  const qaSessions = session
    ? kb.qaSessions.map((s) => (s.id === session.id ? { ...s, draftId: draft.id } : s))
    : kb.qaSessions;
  return {
    kb: { ...kb, drafts: [...kb.drafts, draft], qaSessions, updatedAt: now },
    draftId: draft.id,
  };
}

const emptyDraftAcceptSummary = (): DraftAcceptSummary => ({
  addedNodes: 0,
  updatedNodes: 0,
  addedEdges: 0,
  addedPaths: 0,
  skipped: [],
});

/* -------------------------------- store -------------------------------- */

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let saveFailedOnce = false;

function scheduleSave(): void {
  if (typeof window === 'undefined') return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const state = useAppStore.getState();
    if (!state.hydrated) return;
    void platform
      .saveState(state.kb)
      .then((res) => {
        if (!res.ok) {
          if (!saveFailedOnce) {
            saveFailedOnce = true;
            state.toast(`本地保存失败：${res.error ?? '未知错误'}`, 'error');
          }
          console.error('[EquilibraGrow] 保存失败', res.error);
        } else {
          saveFailedOnce = false;
        }
      })
      .catch((error) => {
        if (!saveFailedOnce) {
          saveFailedOnce = true;
          state.toast('本地保存失败，请检查磁盘空间或权限。', 'error');
        }
        console.error('[EquilibraGrow] 保存异常', error);
      });
  }, 220);
}

export const useAppStore = create<AppStore>((set, get) => ({
  kb: createSeedState(),
  settings: { ...DEFAULT_SETTINGS },
  hydrated: false,
  hydrateError: null,
  ui: {
    draftModalId: null,
    activeSessionId: null,
    activeDraftId: null,
    activeLearningProcessId: null,
    exploreStack: [],
    toast: null,
  },

  hydrate: async () => {
    if (get().hydrated) return;
    try {
      const [rawState, rawSettings] = await Promise.all([platform.loadState(), platform.loadSettings()]);
      const raw = (rawSettings ?? {}) as Partial<AISettings>;
      const settings: AISettings = {
        ...DEFAULT_SETTINGS,
        ...raw,
        promptOverrides:
          raw.promptOverrides && typeof raw.promptOverrides === 'object' ? raw.promptOverrides : {},
      };
      const loaded = coerceLoadedState(rawState);
      const kb = loaded ?? createSeedState();
      if (loaded && settings.userName) {
        // 学习者名称以设置为准
        kb.profile = { ...kb.profile, name: settings.userName };
      }
      set({
        kb,
        settings,
        hydrated: true,
        hydrateError: null,
        ui: {
          ...get().ui,
          activeSessionId: null,
          activeDraftId: null,
          activeLearningProcessId: null,
          exploreStack: [],
          draftModalId: null,
        },
      });
      get().refreshReminders();
    } catch (error) {
      console.error('[EquilibraGrow] 加载失败', error);
      set({
        kb: createSeedState(),
        hydrated: true,
        hydrateError: error instanceof Error ? error.message : String(error),
      });
      get().toast('读取本地数据失败，已载入示例知识库。', 'warning');
    }
  },

  toast: (message, kind = 'success') => {
    set({ ui: { ...get().ui, toast: { id: Date.now(), kind, message } } });
  },
  dismissToast: () => {
    set({ ui: { ...get().ui, toast: null } });
  },

  openDraftModal: (draftId) => set({ ui: { ...get().ui, draftModalId: draftId } }),
  closeDraftModal: () => set({ ui: { ...get().ui, draftModalId: null } }),

  selectQASession: (sessionId) => {
    const kb = get().kb;
    const session = kb.qaSessions.find((s) => s.id === sessionId);
    if (!session) return;
    set({
      ui: {
        ...get().ui,
        activeSessionId: session.id,
        activeDraftId: session.draftId ?? null,
        activeLearningProcessId: null,
        exploreStack: [],
        draftModalId: null,
      },
    });
  },

  newQuestion: () => {
    set({
      ui: {
        ...get().ui,
        activeSessionId: null,
        activeDraftId: null,
        activeLearningProcessId: null,
        exploreStack: [],
        draftModalId: null,
      },
    });
  },

  startExplore: (sessionId, keyword) => {
    let kb = get().kb;
    let activeSessionId = sessionId ?? get().ui.activeSessionId;
    if (activeSessionId && !kb.qaSessions.some((s) => s.id === activeSessionId)) {
      activeSessionId = null;
    }
    const normalized = keyword.trim();
    if (!normalized) return;
    const ensured = ensurePendingDraft(kb, activeSessionId, `自由探索：${normalized}`);
    kb = ensured.kb;
    set({
      kb,
      ui: {
        ...get().ui,
        activeSessionId,
        activeDraftId: ensured.draftId,
        exploreStack: [normalized],
        draftModalId: null,
      },
    });
  },

  beginExploration: () => {
    const state = get();
    const current = state.ui.activeDraftId
      ? state.kb.drafts.find((d) => d.id === state.ui.activeDraftId && d.status === 'pending')
      : undefined;
    if (current) return current.id;
    const ensured = ensurePendingDraft(state.kb, state.ui.activeSessionId, '自由探索');
    set({
      kb: ensured.kb,
      ui: {
        ...state.ui,
        activeDraftId: ensured.draftId,
        exploreStack: state.ui.exploreStack.length ? state.ui.exploreStack : [],
      },
    });
    return ensured.draftId;
  },

  pushExplore: (keyword) => {
    const name = keyword.trim();
    if (!name) return;
    const stack = get().ui.exploreStack;
    if (normalizeName(stack[stack.length - 1] ?? '') === normalizeName(name)) return;
    set({ ui: { ...get().ui, exploreStack: [...stack, name] } });
  },
  popExplore: () => {
    const stack = get().ui.exploreStack;
    if (stack.length <= 1) {
      set({ ui: { ...get().ui, exploreStack: [] } });
      return;
    }
    set({ ui: { ...get().ui, exploreStack: stack.slice(0, -1) } });
  },
  jumpExplore: (index) => {
    const stack = get().ui.exploreStack;
    if (index < 0 || index >= stack.length) return;
    set({ ui: { ...get().ui, exploreStack: stack.slice(0, index + 1) } });
  },
  closeExplore: () => set({ ui: { ...get().ui, exploreStack: [] } }),

  createQAResult: ({ session, draft }) => {
    const kb = get().kb;
    set({
      kb: {
        ...kb,
        qaSessions: [...kb.qaSessions, session],
        drafts: [...kb.drafts, draft],
        updatedAt: nowIso(),
      },
      ui: {
        ...get().ui,
        activeSessionId: session.id,
        activeDraftId: draft.id,
        exploreStack: [],
      },
    });
  },

  addExplanationToDraft: (draftId, result) => {
    const state = get();
    const draft = state.kb.drafts.find((d) => d.id === draftId);
    if (!draft || draft.status !== 'pending') return false;
    const now = nowIso();
    const existingNode = findNodeByName(state.kb, result.name);
    const existingDraftNode = draft.nodes.find((n) => normalizeName(n.name) === normalizeName(result.name));
    let nodes: DraftNode[];
    let tempId = existingDraftNode?.tempId ?? uid('dn');
    if (existingDraftNode) {
      nodes = draft.nodes.map((n) =>
        n.tempId === existingDraftNode.tempId
          ? {
              ...n,
              aliases: uniq([...n.aliases, ...(result.aliases ?? [])]),
              summary: result.summary,
              plainSummary: result.plainSummary ?? n.plainSummary,
              preface: result.preface ?? n.preface,
              keywords: uniq([...n.keywords, ...result.keywords]),
              tags: uniq([...n.tags, ...(result.tags ?? [])]),
              domainName: result.domainName ?? n.domainName,
              sources: [...n.sources, ...(result.sources ?? [])],
              existingId: existingNode?.id ?? n.existingId ?? null,
              explained: true,
              selected: existingNode ? false : n.selected,
            }
          : n,
      );
    } else {
      const source: NodeSource[] =
        result.sources && result.sources.length
          ? result.sources
          : [{ kind: 'ai', label: result.provider === 'openai' ? 'AI 生成 · OpenAI 兼容接口' : 'AI 生成 · 演示模式' }];
      nodes = [
        ...draft.nodes,
        {
          tempId,
          name: result.name,
          aliases: result.aliases ?? [],
          summary: result.summary,
          plainSummary: result.plainSummary,
          preface: result.preface,
          keywords: result.keywords,
          tags: result.tags ?? [],
          domainName: result.domainName || (existingNode ? state.kb.domains.find((d) => d.id === existingNode.domainId)?.name : '') || '我的知识',
          sources: source,
          existingId: existingNode?.id ?? null,
          explained: true,
          selected: !existingNode,
          updateExisting: false,
        },
      ];
    }

    const edges: DraftEdge[] = [...draft.edges];
    for (const p of result.prerequisites ?? []) {
      if (normalizeName(p.name) === normalizeName(result.name)) continue;
      const dup = edges.some(
        (e) =>
          normalizeName(e.fromName) === normalizeName(p.name) &&
          normalizeName(e.toName) === normalizeName(result.name) &&
          e.type === p.type &&
          e.strength === p.strength,
      );
      if (dup) continue;
      edges.push({
        tempId: uid('de'),
        fromName: p.name,
        toName: result.name,
        type: p.type,
        strength: p.strength,
        skippable: p.skippable,
        note: p.note,
        selected: true,
      });
    }

    const paths: DraftPath[] = [...draft.paths];
    for (const p of result.paths ?? []) {
      const dup = paths.some(
        (x) =>
          normalizeName(x.targetName) === normalizeName(result.name) &&
          normalizeName(x.title) === normalizeName(p.title),
      );
      if (dup) continue;
      paths.push({
        tempId: uid('dp'),
        targetName: result.name,
        title: p.title,
        kind: p.kind,
        description: p.description,
        steps: p.steps.map((s) => ({ nodeName: s.nodeName, title: s.title, detail: s.detail })),
        estimatedMinutes: p.estimatedMinutes,
        recommended: p.recommended,
        selected: true,
      });
    }

    const touchedNames = uniq([
      ...draft.touchedNames,
      ...result.prerequisites
        .map((p) => p.name)
        .filter((name) => Boolean(findNodeByName(state.kb, name))),
      ...result.paths.flatMap((p) => p.steps.map((s) => s.nodeName ?? '')),
    ]).filter((name) => Boolean(name && findNodeByName(state.kb, name)));

    const nextDraft: LearningDraft = {
      ...draft,
      nodes,
      edges,
      paths,
      touchedNames,
      updatedAt: now,
      summary: draft.summary || `本次围绕「${result.name}」展开了学习。`,
    };
    set({
      kb: {
        ...state.kb,
        drafts: state.kb.drafts.map((d) => (d.id === draftId ? nextDraft : d)),
        updatedAt: now,
      },
    });
    return true;
  },

  updateDraftNode: (draftId, tempId, patch) => {
    const kb = get().kb;
    const now = nowIso();
    set({
      kb: {
        ...kb,
        drafts: kb.drafts.map((d) =>
          d.id === draftId
            ? {
                ...d,
                nodes: d.nodes.map((n) => (n.tempId === tempId ? { ...n, ...patch } : n)),
                updatedAt: now,
              }
            : d,
        ),
        updatedAt: now,
      },
    });
  },
  updateDraftEdge: (draftId, tempId, patch) => {
    const kb = get().kb;
    const now = nowIso();
    set({
      kb: {
        ...kb,
        drafts: kb.drafts.map((d) =>
          d.id === draftId
            ? {
                ...d,
                edges: d.edges.map((e) => (e.tempId === tempId ? { ...e, ...patch } : e)),
                updatedAt: now,
              }
            : d,
        ),
        updatedAt: now,
      },
    });
  },
  updateDraftPath: (draftId, tempId, patch) => {
    const kb = get().kb;
    const now = nowIso();
    set({
      kb: {
        ...kb,
        drafts: kb.drafts.map((d) =>
          d.id === draftId
            ? {
                ...d,
                paths: d.paths.map((p) => (p.tempId === tempId ? { ...p, ...patch } : p)),
                updatedAt: now,
              }
            : d,
        ),
        updatedAt: now,
      },
    });
  },
  setDraftNodeIntent: (draftId, tempId, intent) => {
    const kb = get().kb;
    const now = nowIso();
    set({
      kb: {
        ...kb,
        drafts: kb.drafts.map((d) =>
          d.id === draftId
            ? {
                ...d,
                nodes: d.nodes.map((n) => (n.tempId === tempId ? { ...n, masteryIntent: intent } : n)),
                updatedAt: now,
              }
            : d,
        ),
        updatedAt: now,
      },
    });
  },

  acceptDraft: (draftId) => {
    const kb = get().kb;
    const draft = kb.drafts.find((d) => d.id === draftId);
    const summary = emptyDraftAcceptSummary();
    if (!draft || draft.status !== 'pending') return summary;

    const now = nowIso();
    let domains = [...kb.domains];
    let nodes = [...kb.nodes];
    let edges = [...kb.edges];
    let paths = [...kb.paths];

    const findNode = (name: string): KnowledgeNode | undefined => {
      const target = normalizeName(name);
      if (!target) return undefined;
      return nodes.find(
        (n) => normalizeName(n.name) === target || n.aliases.some((a) => normalizeName(a) === target),
      );
    };

    // 1. 知识节点
    for (const dn of draft.nodes) {
      const existing = findNode(dn.name);
      if (existing) {
        if (dn.updateExisting && normalizeName(dn.summary) !== normalizeName(existing.summary)) {
          nodes = nodes.map((n) =>
            n.id === existing.id
              ? {
                  ...n,
                  summary: dn.summary,
                  plainSummary: dn.plainSummary ?? n.plainSummary,
                  keywords: uniq([...n.keywords, ...dn.keywords]),
                  aliases: uniq([...n.aliases, ...dn.aliases]),
                  tags: uniq([...n.tags, ...dn.tags]),
                  version: n.version + 1,
                  history: [
                    ...n.history,
                    {
                      version: n.version + 1,
                      at: now,
                      summary: '用学习小结中的新解释更新',
                      by: 'user' as const,
                    },
                  ],
                  updatedAt: now,
                  confirmation: n.stage === 'formal' ? ('human_confirmed' as const) : n.confirmation,
                }
              : n,
          );
          summary.updatedNodes += 1;
        }
        continue;
      }
      if (!dn.selected) {
        continue;
      }
      const ensured = ensureDomain(domains, dn.domainName, now);
      domains = ensured.domains;
      const mastery = nextMasteryForNewKnowledge(dn.masteryIntent);
      const review = reviewForMastery(mastery, now);
      const baseSource: NodeSource[] = dn.sources.length
        ? dn.sources
        : [{ kind: 'ai', label: 'AI 生成 · 由你确认入库' }];
      const sources: NodeSource[] = [
        ...baseSource,
        { kind: 'user', label: '学习小结确认入库', note: '由你确认后进入个人知识库' },
      ];
      const newId = uid('node');
      nodes.push({
        id: newId,
        name: dn.name,
        aliases: dn.aliases,
        domainId: ensured.domainId,
        stage: 'formal',
        confirmation: 'human_confirmed',
        summary: dn.summary,
        plainSummary: dn.plainSummary,
        preface: dn.preface,
        keywords: dn.keywords,
        tags: dn.tags,
        sources,
        version: 1,
        history: [
          {
            version: 1,
            at: now,
            summary: '由学习小结确认入库',
            by: 'user',
          },
        ],
        createdAt: now,
        updatedAt: now,
        mastery,
        review,
        createdBy: baseSource.some((s) => s.kind === 'ai') ? 'ai' : 'user',
      });
      summary.addedNodes += 1;
    }

    // 2. 依赖关系
    for (const de of draft.edges) {
      if (!de.selected) continue;
      const from = findNode(de.fromName);
      const to = findNode(de.toName);
      if (!from || !to || from.id === to.id) {
        summary.skipped.push(`依赖「${de.fromName} → ${de.toName}」未添加：有端点尚未入库`);
        continue;
      }
      const dup = edges.some(
        (e) => e.from === from.id && e.to === to.id && e.type === de.type && e.strength === de.strength,
      );
      if (dup) continue;
      edges.push({
        id: uid('edge'),
        from: from.id,
        to: to.id,
        type: de.type,
        strength: de.strength,
        skippable: de.skippable,
        note: de.note,
        source: 'ai',
        createdAt: now,
      });
      summary.addedEdges += 1;
    }

    // 3. 学习路径
    for (const dp of draft.paths) {
      if (!dp.selected) continue;
      const target = findNode(dp.targetName);
      if (!target) {
        summary.skipped.push(`路径「${dp.title || dp.targetName}」未添加：目标知识尚未入库`);
        continue;
      }
      let invalidStep: string | null = null;
      const steps: PathStep[] = dp.steps.map((s) => {
        const node = s.nodeName ? findNode(s.nodeName) : undefined;
        if (s.nodeName && !node) invalidStep = s.nodeName;
        return { nodeId: node?.id, title: s.title, detail: s.detail };
      });
      if (invalidStep) {
        summary.skipped.push(`路径「${dp.title || dp.targetName}」未添加：步骤「${invalidStep}」尚未入库`);
        continue;
      }
      const dup = paths.some(
        (p) => p.targetId === target.id && normalizeName(p.title) === normalizeName(dp.title),
      );
      if (dup) continue;
      paths.push({
        id: uid('path'),
        targetId: target.id,
        title: dp.title || `学习路径：${target.name}`,
        kind: dp.kind,
        description: dp.description,
        steps,
        estimatedMinutes: dp.estimatedMinutes,
        recommended: dp.recommended,
        source: 'ai',
        createdAt: now,
        updatedAt: now,
      });
      summary.addedPaths += 1;
    }

    const drafts = kb.drafts.map((d) =>
      d.id === draftId ? { ...d, status: 'accepted' as const, acceptedAt: now, updatedAt: now } : d,
    );
    const ui = get().ui;
    set({
      kb: { ...kb, domains, nodes, edges, paths, drafts, updatedAt: now },
      ui: {
        ...ui,
        draftModalId: ui.draftModalId === draftId ? null : ui.draftModalId,
        activeDraftId: ui.activeDraftId === draftId ? null : ui.activeDraftId,
      },
    });
    return summary;
  },

  rejectDraft: (draftId) => {
    const kb = get().kb;
    const now = nowIso();
    const ui = get().ui;
    const wasActive = ui.activeDraftId === draftId;
    set({
      kb: {
        ...kb,
        drafts: kb.drafts.map((d) =>
          d.id === draftId ? { ...d, status: 'rejected' as const, updatedAt: now } : d,
        ),
        updatedAt: now,
      },
      ui: {
        ...ui,
        draftModalId: ui.draftModalId === draftId ? null : ui.draftModalId,
        activeDraftId: wasActive ? null : ui.activeDraftId,
        exploreStack: wasActive ? [] : ui.exploreStack,
      },
    });
  },

  /* ------------------------- 新主学习流程：对话树 ------------------------- */

  createLearningProcess: (question) => {
    const process = newLearningProcess(question);
    const kb = get().kb;
    set({
      kb: {
        ...kb,
        learningProcesses: [...kb.learningProcesses, process],
        updatedAt: nowIso(),
      },
      ui: {
        ...get().ui,
        activeLearningProcessId: process.id,
        activeSessionId: null,
        activeDraftId: null,
        draftModalId: null,
        exploreStack: [],
      },
    });
    return {
      processId: process.id,
      conversationId: process.activeConversationId,
      messageId: process.conversations[0].messages[0].id,
    };
  },

  openLearningProcess: (processId) => {
    const process = get().kb.learningProcesses.find((item) => item.id === processId);
    if (!process) return;
    set({
      ui: {
        ...get().ui,
        activeLearningProcessId: process.id,
        activeSessionId: null,
        activeDraftId: null,
        draftModalId: null,
        exploreStack: [],
      },
    });
  },

  clearActiveLearningProcess: () => {
    set({
      ui: {
        ...get().ui,
        activeLearningProcessId: null,
        activeSessionId: null,
        activeDraftId: null,
        draftModalId: null,
        exploreStack: [],
      },
    });
  },

  setActiveLearningConversation: (processId, conversationId) => {
    const kb = get().kb;
    const now = nowIso();
    const process = kb.learningProcesses.find((item) => item.id === processId);
    if (!process || !process.conversations.some((conversation) => conversation.id === conversationId)) return;
    set({
      kb: {
        ...kb,
        learningProcesses: kb.learningProcesses.map((item) =>
          item.id === processId ? { ...item, activeConversationId: conversationId, updatedAt: now } : item,
        ),
        updatedAt: now,
      },
      ui: { ...get().ui, activeLearningProcessId: processId },
    });
  },

  addLearningUserMessage: (processId, conversationId, content, options) => {
    const kb = get().kb;
    const now = nowIso();
    const process = kb.learningProcesses.find((item) => item.id === processId);
    if (!process || process.status !== 'active') return null;
    const conversation = process.conversations.find((item) => item.id === conversationId);
    if (!conversation) return null;
    const text = content.trim();
    if (!text) return null;
    const message = newLearningMessage('user', text, {
      hidden: options?.hidden,
      modelContent: options?.modelContent,
    });
    const nextConversation: LearningConversation = {
      ...conversation,
      messages: [...conversation.messages, message],
      updatedAt: now,
    };
    set({
      kb: {
        ...kb,
        learningProcesses: kb.learningProcesses.map((item) =>
          item.id === processId
            ? {
                ...item,
                conversations: item.conversations.map((entry) =>
                  entry.id === conversationId ? nextConversation : entry,
                ),
                activeConversationId: conversationId,
                updatedAt: now,
              }
            : item,
        ),
        updatedAt: now,
      },
      ui: { ...get().ui, activeLearningProcessId: processId },
    });
    return message.id;
  },

  addLearningAssistantMessage: (processId, conversationId, input) => {
    const kb = get().kb;
    const now = nowIso();
    const process = kb.learningProcesses.find((item) => item.id === processId);
    if (!process) return null;
    const conversation = process.conversations.find((item) => item.id === conversationId);
    if (!conversation) return null;
    const message = newLearningMessage('assistant', input.content, {
      modelContent: input.modelContent,
      hidden: input.hidden,
      kind: input.kind,
      suggestions: input.suggestions,
      provider: input.provider,
      fallbackNotice: input.fallbackNotice,
    });
    const nextConversation: LearningConversation = {
      ...conversation,
      messages: [...conversation.messages, message],
      detailLoaded: conversation.detailLoaded || input.kind === 'detailed',
      updatedAt: now,
    };
    set({
      kb: {
        ...kb,
        learningProcesses: kb.learningProcesses.map((item) =>
          item.id === processId
            ? {
                ...item,
                conversations: item.conversations.map((entry) =>
                  entry.id === conversationId ? nextConversation : entry,
                ),
                updatedAt: now,
              }
            : item,
        ),
        updatedAt: now,
      },
    });
    return message.id;
  },

  ensureLearningKeywordConversation: (processId, keyword, originMessageId) => {
    const kb = get().kb;
    const now = nowIso();
    const process = kb.learningProcesses.find((item) => item.id === processId);
    if (!process || process.status !== 'active') return null;
    const word = keyword.trim();
    if (!word) return null;
    const existing = findKeywordConversation(process, word);
    if (existing) {
      const nextConversation: LearningConversation = {
        ...existing,
        originMessageIds:
          originMessageId && !existing.originMessageIds.includes(originMessageId)
            ? [...existing.originMessageIds, originMessageId]
            : existing.originMessageIds,
        updatedAt: now,
      };
      set({
        kb: {
          ...kb,
          learningProcesses: kb.learningProcesses.map((item) =>
            item.id === processId
              ? {
                  ...item,
                  conversations: item.conversations.map((conversation) =>
                    conversation.id === existing.id ? nextConversation : conversation,
                  ),
                  updatedAt: now,
                }
              : item,
          ),
          updatedAt: now,
        },
      });
      return { conversationId: existing.id, created: false };
    }
    const conversation = newKeywordConversation(word, process.activeConversationId, originMessageId);
    set({
      kb: {
        ...kb,
        learningProcesses: kb.learningProcesses.map((item) =>
          item.id === processId
            ? {
                ...item,
                conversations: [...item.conversations, conversation],
                updatedAt: now,
              }
            : item,
        ),
        updatedAt: now,
      },
    });
    return { conversationId: conversation.id, created: true };
  },

  markLearningConversationUnderstood: (processId, conversationId, understood = true) => {
    const kb = get().kb;
    const now = nowIso();
    set({
      kb: {
        ...kb,
        learningProcesses: kb.learningProcesses.map((item) =>
          item.id === processId
            ? {
                ...item,
                conversations: item.conversations.map((conversation) =>
                  conversation.id === conversationId
                    ? { ...conversation, understood, updatedAt: now }
                    : conversation,
                ),
                updatedAt: now,
              }
            : item,
        ),
        updatedAt: now,
      },
    });
  },

  saveLearningSummary: (processId, summary) => {
    const kb = get().kb;
    const now = nowIso();
    set({
      kb: {
        ...kb,
        learningProcesses: kb.learningProcesses.map((item) =>
          item.id === processId && item.status !== 'completed'
            ? { ...item, summary, status: 'reviewing', updatedAt: now }
            : item,
        ),
        updatedAt: now,
      },
    });
  },

  setLearningQuiz: (processId, questions) => {
    if (!questions.length) return;
    const kb = get().kb;
    const now = nowIso();
    set({
      kb: {
        ...kb,
        learningProcesses: kb.learningProcesses.map((item) =>
          item.id === processId && !item.quiz?.questions?.length
            ? { ...item, quiz: { questions, attempts: [], createdAt: now }, updatedAt: now }
            : item,
        ),
        updatedAt: now,
      },
    });
  },

  recordLearningQuizAttempt: (processId, attempt) => {
    const kb = get().kb;
    const now = nowIso();
    const process = kb.learningProcesses.find((item) => item.id === processId);
    if (!process || !process.quiz) return;
    const bestScore = process.bestScore === undefined ? attempt.score : Math.max(process.bestScore, attempt.score);
    const mastery = scoreToMastery(bestScore);
    set({
      kb: {
        ...kb,
        learningProcesses: kb.learningProcesses.map((item) =>
          item.id === processId
            ? {
                ...item,
                quiz: {
                  ...item.quiz!,
                  attempts: [...(item.quiz?.attempts ?? []), attempt],
                },
                bestScore,
                mastery,
                skippedQuiz: false,
                updatedAt: now,
              }
            : item,
        ),
        updatedAt: now,
      },
    });
    const latest = get().kb.learningProcesses.find((item) => item.id === processId);
    if (latest?.status === 'completed' && latest.linkedNodeIds?.length) {
      for (const nodeId of latest.linkedNodeIds) {
        const node = get().kb.nodes.find((item) => item.id === nodeId);
        if (node && masteryRank(node.mastery) < masteryRank(mastery)) {
          get().updateNodeMastery(nodeId, mastery, { reschedule: true });
        }
      }
    }
  },

  confirmLearningProcess: (processId) => {
    const empty = emptyDraftAcceptSummary();
    const kb = get().kb;
    const process = kb.learningProcesses.find((item) => item.id === processId);
    if (!process) {
      return { ...empty, alreadyConfirmed: false, linkedNodeIds: [], bestScore: 0, mastery: 'vague' };
    }
    if (process.status === 'completed' || process.confirmedAt) {
      return {
        ...empty,
        alreadyConfirmed: true,
        linkedNodeIds: process.linkedNodeIds ?? [],
        bestScore: process.bestScore ?? 0,
        mastery: process.mastery ?? scoreToMastery(process.bestScore),
      };
    }
    if (!process.summary) throw new Error('还没有可确认的整理结果。');
    const now = nowIso();
    const bestScore = process.bestScore ?? 0;
    const mastery = scoreToMastery(bestScore);
    const briefOnlyKeywords = getBriefOnlyKeywords(process);
    const filtered = applyBriefOnlyConstraint(process.summary, briefOnlyKeywords, kb);
    const understanding = scoreToUnderstanding(bestScore);
    const nodes: DraftNode[] = filtered.nodes.map((node) => ({
      ...node,
      selected: true,
      updateExisting: node.existingId ? node.updateExisting : false,
      masteryIntent: understanding,
    }));
    const edges: DraftEdge[] = filtered.edges.map((edge) => ({ ...edge, selected: true }));
    const paths: DraftPath[] = filtered.paths.map((path) => ({ ...path, selected: true }));
    const draft: LearningDraft = {
      id: uid('draft'),
      sessionId: null,
      title: filtered.title,
      source: 'learning',
      createdAt: now,
      updatedAt: now,
      status: 'pending',
      summary: (process.summary.analysis || '').slice(0, 500),
      unresolved: [],
      touchedNames: [],
      nodes,
      edges,
      paths,
    };
    set({
      kb: { ...kb, drafts: [...kb.drafts, draft], updatedAt: now },
    });
    const accepted = get().acceptDraft(draft.id);
    const latestKb = get().kb;
    const ids: string[] = [];
    for (const node of nodes) {
      const target = findNodeByName(latestKb, node.name);
      if (target && !ids.includes(target.id)) ids.push(target.id);
    }
    for (const nodeId of ids) {
      const node = get().kb.nodes.find((item) => item.id === nodeId);
      if (node && masteryRank(node.mastery) < masteryRank(mastery)) {
        get().updateNodeMastery(nodeId, mastery, { reschedule: true });
      }
    }
    const hasAttempt = Boolean(process.quiz?.attempts?.length);
    set({
      kb: {
        ...get().kb,
        learningProcesses: get().kb.learningProcesses.map((item) =>
          item.id === processId
            ? {
                ...item,
                status: 'completed',
                confirmedAt: now,
                bestScore,
                mastery,
                skippedQuiz: !hasAttempt,
                linkedNodeIds: ids,
                updatedAt: now,
              }
            : item,
        ),
        updatedAt: now,
      },
    });
    return {
      ...accepted,
      alreadyConfirmed: false,
      linkedNodeIds: ids,
      bestScore,
      mastery,
    };
  },

  createPendingStable: (result, options) => {
    const kb = get().kb;
    const now = nowIso();
    const plain = result.plainSummary || result.summary;
    const existing = findNodeByName(kb, result.name);

    if (existing) {
      if (existing.stage === 'formal') {
        if (result.plainSummary && result.plainSummary !== existing.plainSummary) {
          const nodes = kb.nodes.map((n) =>
            n.id === existing.id ? { ...n, plainSummary: result.plainSummary, updatedAt: now } : n,
          );
          set({ kb: { ...kb, nodes, updatedAt: now } });
        }
        return { nodeId: existing.id, created: false };
      }
      // 已经在待巩固里：更新通俗版内容，并补上缺失的前置依赖
      let domains = kb.domains;
      let edges = [...kb.edges];
      let paths = [...kb.paths];
      const touchedNode: KnowledgeNode = {
        ...existing,
        summary: plain,
        plainSummary: plain,
        keywords: uniq([...existing.keywords, ...result.keywords]),
        tags: uniq([...existing.tags, ...(result.tags ?? [])]),
        aliases: uniq([...existing.aliases, ...(result.aliases ?? [])]),
        updatedAt: now,
        version: existing.version + 1,
        history: [
          ...existing.history,
          { version: existing.version + 1, at: now, summary: '更新待稳定通俗解释', by: 'ai' as const },
        ],
      };
      for (const p of result.prerequisites ?? []) {
        if (normalizeName(p.name) === normalizeName(existing.name)) continue;
        const from = findNodeByName({ ...kb, nodes: kb.nodes.map((n) => (n.id === existing.id ? touchedNode : n)) }, p.name);
        if (!from || from.id === existing.id) continue;
        if (edges.some((e) => e.from === from.id && e.to === existing.id && e.type === p.type && e.strength === p.strength)) {
          continue;
        }
        edges.push({
          id: uid('edge'),
          from: from.id,
          to: existing.id,
          type: p.type,
          strength: p.strength,
          skippable: p.skippable,
          note: p.note,
          source: 'ai',
          createdAt: now,
        });
      }
      for (const p of result.paths ?? []) {
        if (paths.some((x) => x.targetId === existing.id && normalizeName(x.title) === normalizeName(p.title))) continue;
        const steps: PathStep[] = [];
        let valid = true;
        for (const s of p.steps) {
          const n = s.nodeName
            ? normalizeName(s.nodeName) === normalizeName(existing.name)
              ? touchedNode
              : findNodeByName(kb, s.nodeName)
            : undefined;
          if (s.nodeName && !n) {
            valid = false;
            break;
          }
          steps.push({ nodeId: n?.id, title: s.title, detail: s.detail });
        }
        if (!valid || !steps.length) continue;
        paths.push({
          id: uid('path'),
          targetId: existing.id,
          title: p.title,
          kind: p.kind,
          description: p.description,
          steps,
          estimatedMinutes: p.estimatedMinutes,
          recommended: p.recommended,
          source: 'ai',
          createdAt: now,
          updatedAt: now,
        });
      }
      set({
        kb: {
          ...kb,
          domains,
          nodes: kb.nodes.map((n) => (n.id === existing.id ? touchedNode : n)),
          edges,
          paths,
          updatedAt: now,
        },
      });
      return { nodeId: existing.id, created: false };
    }

    // 新知识点：立即进入待巩固（不进入正式知识库）
    let domains = kb.domains;
    const prereqNode = result.prerequisites
      .map((p) => findNodeByName(kb, p.name))
      .find(Boolean);
    const domainName =
      result.domainName ||
      (prereqNode ? kb.domains.find((d) => d.id === prereqNode.domainId)?.name : '') ||
      '';
    let domainId: string;
    if (domainName && kb.domains.some((d) => normalizeName(d.name) === normalizeName(domainName))) {
      domainId = kb.domains.find((d) => normalizeName(d.name) === normalizeName(domainName))!.id;
    } else if (domainName) {
      const ensured = ensureDomain(domains, domainName, now);
      domains = ensured.domains;
      domainId = ensured.domainId;
    } else {
      const ensured = ensureDomain(domains, '待巩固', now);
      domains = ensured.domains;
      domainId = ensured.domainId;
    }
    const nodeId = uid('node');
    const source: NodeSource[] =
      result.sources && result.sources.length
        ? result.sources
        : [{ kind: 'ai', label: result.provider === 'openai' ? 'AI 生成 · 通俗版' : 'AI 生成 · 演示模式' }];
    const node: KnowledgeNode = {
      id: nodeId,
      name: result.name,
      aliases: result.aliases ?? [],
      domainId,
      stage: 'pending_stable',
      confirmation: 'unconfirmed',
      summary: plain,
      plainSummary: plain,
      preface: result.preface,
      keywords: result.keywords,
      tags: result.tags ?? [],
      sources: [...source, { kind: 'ai', label: '通俗版 · 待稳定' }],
      version: 1,
      history: [
        {
          version: 1,
          at: now,
          summary: '以通俗版进入待巩固，尚未转入正式知识库',
          by: 'ai',
        },
      ],
      createdAt: now,
      updatedAt: now,
      mastery: 'vague',
      review: { ...defaultReviewState(), dueAt: null },
      createdBy: 'ai',
      pendingReason: options?.reason || '跳级较大：先用通俗版建立初步理解，尚未转入正式知识库。',
      pendingSince: now,
    };
    let edges = [...kb.edges];
    for (const p of result.prerequisites ?? []) {
      if (normalizeName(p.name) === normalizeName(result.name)) continue;
      const from = findNodeByName(kb, p.name);
      if (!from || from.id === nodeId) continue;
      if (edges.some((e) => e.from === from.id && e.to === nodeId && e.type === p.type && e.strength === p.strength)) {
        continue;
      }
      edges.push({
        id: uid('edge'),
        from: from.id,
        to: nodeId,
        type: p.type,
        strength: p.strength,
        skippable: p.skippable,
        note: p.note,
        source: 'ai',
        createdAt: now,
      });
    }
    let paths = [...kb.paths];
    for (const p of result.paths ?? []) {
      if (paths.some((x) => x.targetId === nodeId && normalizeName(x.title) === normalizeName(p.title))) continue;
      const steps: PathStep[] = [];
      let valid = true;
      for (const s of p.steps) {
        const n = s.nodeName
          ? normalizeName(s.nodeName) === normalizeName(result.name)
            ? node
            : findNodeByName(kb, s.nodeName)
          : undefined;
        if (s.nodeName && !n) {
          valid = false;
          break;
        }
        steps.push({ nodeId: n?.id, title: s.title, detail: s.detail });
      }
      if (!valid || !steps.length) continue;
      paths.push({
        id: uid('path'),
        targetId: nodeId,
        title: p.title,
        kind: p.kind,
        description: p.description,
        steps,
        estimatedMinutes: p.estimatedMinutes,
        recommended: p.recommended,
        source: 'ai',
        createdAt: now,
        updatedAt: now,
      });
    }
    const notice = makeNotification({
      type: 'pending',
      title: `「${result.name}」已进入待巩固`,
      body: '这里先给出了通俗版理解，它还没有进入正式知识库。复习巩固或确认理解后，可以把它转正。',
      link: '/pending',
      dedupeKey: `pending-${nodeId}`,
    });
    set({
      kb: {
        ...kb,
        domains,
        nodes: [...kb.nodes, node],
        edges,
        paths,
        notifications: pushNotifications(kb.notifications, [notice]),
        updatedAt: now,
      },
    });
    return { nodeId, created: true };
  },

  recordUnderstanding: (nodeId, intent) => {
    const kb = get().kb;
    const node = kb.nodes.find((n) => n.id === nodeId);
    if (!node) return;
    const now = nowIso();
    const mastery = masteryAfterUnderstanding(node.mastery, intent);
    let review = node.review;
    if (node.stage === 'formal') {
      const base = reviewForMastery(mastery, now);
      review = {
        ...node.review,
        ...base,
        ease: node.review.ease,
        lapses: node.review.lapses,
        reps: node.review.reps,
        lastReviewedAt: node.review.lastReviewedAt,
        lastResult: node.review.lastResult,
      };
    }
    set({
      kb: {
        ...kb,
        nodes: kb.nodes.map((n) => (n.id === nodeId ? { ...n, mastery, review, updatedAt: now } : n)),
        updatedAt: now,
      },
    });
  },

  updateNodeMastery: (nodeId, mastery, options) => {
    const kb = get().kb;
    const node = kb.nodes.find((n) => n.id === nodeId);
    if (!node) return;
    const now = nowIso();
    let review = node.review;
    if (mastery === 'unseen') {
      review = { ...defaultReviewState(), ease: node.review.ease, lapses: node.review.lapses };
    } else if (options?.reschedule || !node.review.dueAt) {
      const base = reviewForMastery(mastery, now);
      review = { ...node.review, ...base };
    }
    set({
      kb: {
        ...kb,
        nodes: kb.nodes.map((n) => (n.id === nodeId ? { ...n, mastery, review, updatedAt: now } : n)),
        updatedAt: now,
      },
    });
  },

  recordReview: ({ nodeId, result, questionId, correct }) => {
    const kb = get().kb;
    const node = kb.nodes.find((n) => n.id === nodeId);
    if (!node) return null;
    const now = nowIso();
    const mastery = masteryAfterReview(node.mastery, result);
    const review = scheduleReview(node.review, result, now);
    const nextNode: KnowledgeNode = { ...node, mastery, review, updatedAt: now };
    const log = {
      id: uid('review'),
      nodeId,
      questionId,
      result,
      correct,
      at: now,
      masteryAfter: mastery,
    };
    set({
      kb: {
        ...kb,
        nodes: kb.nodes.map((n) => (n.id === nodeId ? nextNode : n)),
        reviewLogs: [...kb.reviewLogs, log].slice(-500),
        updatedAt: now,
      },
    });
    return mastery;
  },

  promotePending: (nodeId) => {
    const kb = get().kb;
    const node = kb.nodes.find((n) => n.id === nodeId);
    if (!node || node.stage !== 'pending_stable') return;
    const now = nowIso();
    const mastery: MasteryLevel = masteryRank(node.mastery) >= masteryRank('recall') ? node.mastery : 'recall';
    const review = reviewForMastery(mastery, now);
    const nextNode: KnowledgeNode = {
      ...node,
      stage: 'formal',
      confirmation: 'human_confirmed',
      mastery,
      review,
      pendingReason: undefined,
      pendingSince: undefined,
      version: node.version + 1,
      updatedAt: now,
      history: [
        ...node.history,
        {
          version: node.version + 1,
          at: now,
          summary: '从待巩固转为正式知识',
          by: 'user',
        },
      ],
    };
    const notice = makeNotification({
      type: 'system',
      title: `「${node.name}」已转入正式知识库`,
      body: '它已经从不稳定理解转为正式知识，并已安排下一次复习。',
      link: `/knowledge/${node.id}`,
    });
    set({
      kb: {
        ...kb,
        nodes: kb.nodes.map((n) => (n.id === nodeId ? nextNode : n)),
        notifications: pushNotifications(kb.notifications, [notice]),
        updatedAt: now,
      },
    });
  },

  setNodeQuiz: (nodeId, quiz) => {
    const kb = get().kb;
    set({
      kb: {
        ...kb,
        nodes: kb.nodes.map((n) => (n.id === nodeId ? { ...n, quiz } : n)),
        updatedAt: nowIso(),
      },
    });
  },

  addCorrection: ({ nodeId, kind, note }) => {
    const kb = get().kb;
    const node = kb.nodes.find((n) => n.id === nodeId);
    if (!node) return;
    const now = nowIso();
    // 如果节点已经处于争议中，沿用未争议前的确认级别，避免恢复成 disputed
    const openForNode = kb.corrections.find(
      (c) => c.nodeId === nodeId && c.status === 'open',
    );
    const previousConfirmation: ConfirmationLevel =
      node.confirmation === 'disputed'
        ? (openForNode?.previousConfirmation ??
          (kb.corrections.find((c) => c.nodeId === nodeId)?.previousConfirmation ?? 'human_confirmed'))
        : node.confirmation;
    const correction: Correction = {
      id: uid('corr'),
      nodeId,
      nodeName: node.name,
      kind,
      note,
      createdAt: now,
      status: 'open',
      previousConfirmation,
    };
    const notice = makeNotification({
      type: 'correction',
      title: `已收到对「${node.name}」的纠错反馈`,
      body: note.trim() ? `反馈内容：${note.trim().slice(0, 80)}` : '内容已标记为“有争议”，待你核对后恢复。',
      link: `/knowledge/${node.id}`,
    });
    set({
      kb: {
        ...kb,
        corrections: [correction, ...kb.corrections],
        nodes: kb.nodes.map((n) =>
          n.id === nodeId ? { ...n, confirmation: 'disputed' as const, updatedAt: now } : n,
        ),
        notifications: pushNotifications(kb.notifications, [notice]),
        updatedAt: now,
      },
    });
  },

  resolveCorrection: (correctionId) => {
    const kb = get().kb;
    const correction = kb.corrections.find((c) => c.id === correctionId);
    if (!correction || correction.status === 'resolved') return;
    const now = nowIso();
    const remainingOpen = kb.corrections.filter(
      (c) => c.nodeId === correction.nodeId && c.status === 'open' && c.id !== correctionId,
    );
    const nextCorrections = kb.corrections.map((c) =>
      c.id === correctionId ? { ...c, status: 'resolved' as const } : c,
    );
    const nodes = kb.nodes.map((n) =>
      n.id === correction.nodeId
        ? {
            ...n,
            confirmation: remainingOpen.length ? n.confirmation : correction.previousConfirmation,
            updatedAt: now,
          }
        : n,
    );
    set({
      kb: { ...kb, corrections: nextCorrections, nodes, updatedAt: now },
    });
    get().toast(`已核对「${correction.nodeName}」的反馈`, 'success');
  },

  refreshReminders: () => {
    const { kb, settings } = get();
    if (!settings.remindersEnabled) return;
    const now = new Date();
    const due = kb.nodes.filter(
      (n) => n.stage === 'formal' && n.mastery !== 'unseen' && isDue(n.review.dueAt, now),
    );
    const key = `review-${dayKey(now)}`;
    const existing = kb.notifications.find((n) => n.dedupeKey === key);
    const names = due.slice(0, 3).map((n) => `「${n.name}」`).join('、');
    const title = due.length === 1 ? `「${due[0].name}」到了复习时间` : `今天有 ${due.length} 个知识点等待复习`;
    const body = due.length
      ? `${names}${due.length > 3 ? ' 等' : ''}已到复习时间。花几分钟做个回顾，让理解重新稳定下来。`
      : '';
    if (!due.length) return;
    if (existing) {
      if (existing.title === title && existing.body === body) return;
      set({
        kb: {
          ...kb,
          notifications: kb.notifications.map((n) =>
            n.dedupeKey === key ? { ...n, title, body } : n,
          ),
          updatedAt: nowIso(),
        },
      });
      return;
    }
    const notice = makeNotification({
      type: 'review',
      title,
      body,
      link: '/review',
      dedupeKey: key,
    });
    set({ kb: { ...kb, notifications: pushNotifications(kb.notifications, [notice]) } });
  },

  markNotificationRead: (id) => {
    const kb = get().kb;
    set({
      kb: {
        ...kb,
        notifications: kb.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)),
      },
    });
  },
  markAllNotificationsRead: () => {
    const kb = get().kb;
    set({
      kb: { ...kb, notifications: kb.notifications.map((n) => ({ ...n, read: true })) },
    });
  },

  createNode: (input) => {
    const kb = get().kb;
    const now = nowIso();
    const name = input.name.trim();
    if (!name) return '';
    const existing = findNodeByName(kb, name);
    if (existing) return existing.id;
    let domains = [...kb.domains];
    let domainId = input.domainId && domains.some((d) => d.id === input.domainId) ? input.domainId : '';
    if (!domainId) {
      const ensured = ensureDomain(domains, input.domainName || '我的知识', now);
      domains = ensured.domains;
      domainId = ensured.domainId;
    }
    const mastery = input.mastery ?? 'unseen';
    const id = uid('node');
    const node: KnowledgeNode = {
      id,
      name,
      aliases: input.aliases ?? [],
      domainId,
      stage: input.stage ?? 'formal',
      confirmation: input.confirmation ?? 'human_confirmed',
      summary: input.summary,
      plainSummary: input.plainSummary,
      preface: input.preface,
      keywords: input.keywords ?? [],
      tags: input.tags ?? [],
      sources: input.sources ?? [{ kind: 'user', label: '手动创建' }],
      version: 1,
      history: [{ version: 1, at: now, summary: '手动创建', by: 'user' }],
      createdAt: now,
      updatedAt: now,
      mastery,
      review: mastery === 'unseen' ? defaultReviewState() : reviewForMastery(mastery, now),
      createdBy: 'user',
    };
    set({ kb: { ...kb, domains, nodes: [...kb.nodes, node], updatedAt: now } });
    return id;
  },

  updateNode: (nodeId, patch) => {
    const kb = get().kb;
    const existing = kb.nodes.find((n) => n.id === nodeId);
    if (!existing) return;
    const now = nowIso();
    const contentChanged = ['name', 'summary', 'plainSummary', 'preface', 'keywords', 'tags', 'aliases'].some(
      (k) => (patch as Record<string, unknown>)[k] !== undefined,
    );
    const nextNode: KnowledgeNode = {
      ...existing,
      ...patch,
      updatedAt: now,
      version: contentChanged ? existing.version + 1 : existing.version,
      history: contentChanged
        ? [
            ...existing.history,
            {
              version: existing.version + 1,
              at: now,
              summary: '手动编辑',
              by: 'user',
            },
          ]
        : existing.history,
    };
    set({
      kb: {
        ...kb,
        nodes: kb.nodes.map((n) => (n.id === nodeId ? nextNode : n)),
        updatedAt: now,
      },
    });
  },

  deleteNode: (nodeId) => {
    const kb = get().kb;
    const target = kb.nodes.find((n) => n.id === nodeId);
    if (!target) return;
    const nodes = kb.nodes.filter((n) => n.id !== nodeId);
    const edges = kb.edges.filter((e) => e.from !== nodeId && e.to !== nodeId);
    const paths = kb.paths.filter(
      (p) => p.targetId !== nodeId && !p.steps.some((s) => s.nodeId === nodeId),
    );
    const corrections = kb.corrections.filter((c) => c.nodeId !== nodeId);
    const notifications = kb.notifications.filter((n) => n.link !== `/knowledge/${nodeId}`);
    const reviewLogs = kb.reviewLogs.filter((l) => l.nodeId !== nodeId);
    set({
      kb: { ...kb, nodes, edges, paths, corrections, notifications, reviewLogs, updatedAt: nowIso() },
      ui: {
        ...get().ui,
        exploreStack: get().ui.exploreStack.filter((name) => normalizeName(name) !== normalizeName(target.name)),
      },
    });
  },

  addDependency: (input) => {
    const kb = get().kb;
    if (input.from === input.to) return null;
    if (!getNodeById(kb, input.from) || !getNodeById(kb, input.to)) return null;
    const dup = kb.edges.find(
      (e) =>
        e.from === input.from &&
        e.to === input.to &&
        e.type === input.type &&
        e.strength === input.strength,
    );
    if (dup) return dup.id;
    const id = uid('edge');
    const edge: DependencyEdge = {
      id,
      from: input.from,
      to: input.to,
      type: input.type,
      strength: input.strength,
      skippable: input.skippable,
      note: input.note,
      source: 'user',
      createdAt: nowIso(),
    };
    set({ kb: { ...kb, edges: [...kb.edges, edge], updatedAt: nowIso() } });
    return id;
  },

  updateDependency: (id, patch) => {
    const kb = get().kb;
    set({
      kb: {
        ...kb,
        edges: kb.edges.map((e) => (e.id === id ? { ...e, ...patch } : e)),
        updatedAt: nowIso(),
      },
    });
  },

  removeDependency: (id) => {
    const kb = get().kb;
    set({ kb: { ...kb, edges: kb.edges.filter((e) => e.id !== id), updatedAt: nowIso() } });
  },

  addPath: (input) => {
    const kb = get().kb;
    const now = nowIso();
    const id = uid('path');
    const path: LearningPath = {
      id,
      targetId: input.targetId,
      title: input.title.trim() || '学习路径',
      kind: input.kind,
      description: input.description,
      steps: input.steps,
      estimatedMinutes: input.estimatedMinutes,
      recommended: input.recommended,
      source: 'user',
      createdAt: now,
      updatedAt: now,
    };
    set({ kb: { ...kb, paths: [...kb.paths, path], updatedAt: now } });
    return id;
  },

  updatePath: (id, patch) => {
    const kb = get().kb;
    set({
      kb: {
        ...kb,
        paths: kb.paths.map((p) => (p.id === id ? { ...p, ...patch, updatedAt: nowIso() } : p)),
        updatedAt: nowIso(),
      },
    });
  },

  removePath: (id) => {
    const kb = get().kb;
    set({ kb: { ...kb, paths: kb.paths.filter((p) => p.id !== id), updatedAt: nowIso() } });
  },

  createDomain: (name) => {
    const kb = get().kb;
    const wanted = name.trim() || '我的知识';
    const existing = kb.domains.find((d) => normalizeName(d.name) === normalizeName(wanted));
    if (existing) return existing.id;
    const ensured = ensureDomain(kb.domains, wanted, nowIso());
    set({ kb: { ...kb, domains: ensured.domains, updatedAt: nowIso() } });
    return ensured.domainId;
  },

  exportKB: (includeProgress) => buildExportPayload(get().kb, includeProgress),

  importKB: (payload, mode) => {
    const kb = get().kb;
    const { next, summary } = mergeImportedKB(kb, payload, mode);
    // 给导入的待稳定知识补通知
    const pendingWithoutNotice = next.nodes.filter(
      (n) =>
        n.stage === 'pending_stable' &&
        !next.notifications.some((notice) => notice.dedupeKey === `pending-${n.id}`),
    );
    const notices = pendingWithoutNotice.map((n) =>
      makeNotification({
        type: 'pending',
        title: `「${n.name}」在待巩固中`,
        body: '这是导入的待稳定内容，尚未进入正式知识库。',
        link: '/pending',
        dedupeKey: `pending-${n.id}`,
      }),
    );
    const importedNotice = makeNotification({
      type: 'system',
      title: mode === 'replace' ? '已用知识库文件替换当前知识库' : '已合并导入的知识库',
      body: `新增 ${summary.addedNodes} 个知识点、${summary.addedEdges} 条依赖、${summary.addedPaths} 条路径${
        summary.skippedNodes ? `；${summary.skippedNodes} 个同名知识点已存在，保留原内容` : ''
      }。`,
      link: '/library',
    });
    const ui = get().ui;
    set({
      kb: {
        ...next,
        notifications: pushNotifications(next.notifications, [...notices, importedNotice]),
        updatedAt: nowIso(),
      },
      ui:
        mode === 'replace'
          ? {
              ...ui,
              draftModalId: null,
              activeSessionId: null,
              activeDraftId: null,
              activeLearningProcessId: null,
              exploreStack: [],
            }
          : ui,
    });
    get().refreshReminders();
    return summary;
  },

  resetDemo: () => {
    const seed = createSeedState(new Date());
    const settings = get().settings;
    if (settings.userName) seed.profile = { ...seed.profile, name: settings.userName };
    set({
      kb: seed,
      ui: {
        ...get().ui,
        draftModalId: null,
        activeSessionId: null,
        activeDraftId: null,
        activeLearningProcessId: null,
        exploreStack: [],
      },
    });
    get().refreshReminders();
  },

  clearKnowledgeBase: () => {
    const previous = get().kb;
    const now = nowIso();
    const profileName = get().settings.userName?.trim() || previous.profile.name || '学习者';
    const empty: KnowledgeBaseState = {
      schemaVersion: SCHEMA_VERSION,
      profile: { name: profileName, createdAt: previous.profile.createdAt || now },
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
      createdAt: previous.createdAt || now,
      updatedAt: now,
    };
    set({
      kb: empty,
      ui: {
        ...get().ui,
        draftModalId: null,
        activeSessionId: null,
        activeDraftId: null,
        activeLearningProcessId: null,
        exploreStack: [],
      },
    });
    get().refreshReminders();
  },

  updateSettings: async (patch) => {
    const previous = get().settings;
    const settings = { ...previous, ...patch };
    let kb = get().kb;
    if (patch.userName !== undefined) {
      kb = { ...kb, profile: { ...kb.profile, name: patch.userName.trim() || '学习者' } };
    }
    set({ settings, kb });
    const res = await platform.saveSettings(settings);
    if (!res.ok) {
      get().toast(`设置保存失败：${res.error ?? '未知错误'}`, 'error');
    }
    if (patch.remindersEnabled === true) {
      get().refreshReminders();
    }
  },
}));

// 自动保存：KB 变化后去抖写入本地文件
useAppStore.subscribe((state, prev) => {
  if (state.hydrated && state.kb !== prev.kb) {
    scheduleSave();
  }
});

/* ------------------------------- selectors ------------------------------- */

export function selectDueNodes(kb: KnowledgeBaseState, now: string | number | Date = new Date()): KnowledgeNode[] {
  return kb.nodes
    .filter((n) => n.stage === 'formal' && n.mastery !== 'unseen' && isDue(n.review.dueAt, now))
    .sort((a, b) => {
      const da = a.review.dueAt ?? '';
      const db = b.review.dueAt ?? '';
      return da.localeCompare(db);
    });
}

export function selectPendingStable(kb: KnowledgeBaseState): KnowledgeNode[] {
  return kb.nodes
    .filter((n) => n.stage === 'pending_stable')
    .sort((a, b) => (a.pendingSince ?? a.createdAt).localeCompare(b.pendingSince ?? b.createdAt));
}

export function selectPendingDrafts(kb: KnowledgeBaseState): LearningDraft[] {
  return kb.drafts
    .filter((d) => d.status === 'pending')
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function selectUnreadNotifications(kb: KnowledgeBaseState): number {
  return kb.notifications.filter((n) => !n.read).length;
}

export function selectPrereqNodes(kb: KnowledgeBaseState, nodeId: string) {
  return getPrerequisites(kb, nodeId);
}

export function selectComponentSize(kb: KnowledgeBaseState, nodeId: string): number {
  return getConnectedComponent(kb, nodeId).length;
}

export function formatNextReviewDate(mastery: MasteryLevel, now: Date = new Date()): string {
  const base = reviewForMastery(mastery, now);
  return base.dueAt ?? '';
}

export function computeDueDate(days: number, now: Date = new Date()): string {
  return addDays(now, days).toISOString();
}
