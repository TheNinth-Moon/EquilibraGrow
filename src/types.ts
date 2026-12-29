/* ------------------------------------------------------------------
 * 图式生长 EquilibraGrow — 核心数据模型
 * 所有时间均为 ISO 8601 字符串；本地存储使用 JSON。
 * ------------------------------------------------------------------ */

export type MasteryLevel = 'unseen' | 'vague' | 'recognize' | 'recall' | 'apply' | 'transfer';

export type NodeStage = 'formal' | 'pending_stable';

export type ConfirmationLevel = 'unconfirmed' | 'ai_confirmed' | 'human_confirmed' | 'disputed';

export type DomainColor = 'pine' | 'ochre' | 'indigo' | 'rose' | 'sky' | 'plum' | 'moss';

export type DepType = 'hard' | 'soft' | 'tool' | 'background' | 'alternative';

export type DepStrength = 'must' | 'suggest' | 'aware';

export type PathKind = 'standard' | 'alternative';

export type ReviewResult = 'again' | 'hard' | 'good' | 'easy';

export type Understanding = 'understood' | 'partial' | 'unknown';

export type ProviderKind = 'mock' | 'openai';

export type DraftStatus = 'pending' | 'accepted' | 'rejected';

export interface Domain {
  id: string;
  name: string;
  color: DomainColor;
  description?: string;
  createdAt: string;
}

export interface NodeSource {
  kind: 'builtin' | 'ai' | 'user' | 'import';
  label: string;
  note?: string;
  url?: string;
}

export interface NodeHistoryEntry {
  version: number;
  at: string;
  summary: string;
  by: 'builtin' | 'ai' | 'user' | 'import' | 'system';
}

export interface ReviewState {
  dueAt: string | null;
  intervalDays: number;
  ease: number;
  reps: number;
  lapses: number;
  lastReviewedAt: string | null;
  lastResult: ReviewResult | null;
}

export interface ReviewQuestion {
  id: string;
  type: 'choice' | 'short';
  prompt: string;
  options?: string[];
  /** choice 题的正确答案下标（0 起始） */
  answerIndex?: number;
  /** choice 题为正确选项文本；short 题为参考答案 */
  answer: string;
  explanation?: string;
}

export interface KnowledgeNode {
  id: string;
  name: string;
  aliases: string[];
  domainId: string;
  stage: NodeStage;
  confirmation: ConfirmationLevel;
  /** Markdown，可使用 [[关键词]] 标记可点击词 */
  summary: string;
  plainSummary?: string;
  preface?: string;
  keywords: string[];
  tags: string[];
  sources: NodeSource[];
  version: number;
  history: NodeHistoryEntry[];
  createdAt: string;
  updatedAt: string;
  mastery: MasteryLevel;
  review: ReviewState;
  quiz?: ReviewQuestion[];
  createdBy: 'builtin' | 'ai' | 'user' | 'import';
  pendingReason?: string;
  pendingSince?: string;
}

export interface DependencyEdge {
  id: string;
  /** 前置知识节点 id */
  from: string;
  /** 目标知识节点 id */
  to: string;
  type: DepType;
  strength: DepStrength;
  skippable: boolean;
  note?: string;
  source: 'builtin' | 'ai' | 'user';
  createdAt: string;
}

export interface PathStep {
  nodeId?: string;
  title: string;
  detail: string;
}

export interface LearningPath {
  id: string;
  targetId: string;
  title: string;
  kind: PathKind;
  description?: string;
  steps: PathStep[];
  estimatedMinutes?: number;
  recommended?: boolean;
  source: 'builtin' | 'ai' | 'user';
  createdAt: string;
  updatedAt: string;
}

/* --------------------------- 学习小结（待整理） --------------------------- */

export interface DraftNode {
  tempId: string;
  name: string;
  aliases: string[];
  summary: string;
  plainSummary?: string;
  preface?: string;
  keywords: string[];
  tags: string[];
  domainName: string;
  sources: NodeSource[];
  masteryIntent?: Understanding;
  /** 生成时命中的已有节点 id（接受时会重新核对） */
  existingId?: string | null;
  selected: boolean;
  /** 对已有节点：是否用本次内容覆盖现有简介 */
  updateExisting: boolean;
}

export interface DraftEdge {
  tempId: string;
  fromName: string;
  toName: string;
  type: DepType;
  strength: DepStrength;
  skippable: boolean;
  note?: string;
  selected: boolean;
}

export interface DraftPathStep {
  nodeName?: string;
  title: string;
  detail: string;
}

export interface DraftPath {
  tempId: string;
  targetName: string;
  title: string;
  kind: PathKind;
  description?: string;
  steps: DraftPathStep[];
  estimatedMinutes?: number;
  recommended?: boolean;
  selected: boolean;
}

export interface LearningDraft {
  id: string;
  sessionId: string | null;
  title: string;
  source: 'qa' | 'explanation';
  createdAt: string;
  updatedAt: string;
  status: DraftStatus;
  summary: string;
  unresolved: string[];
  /** 本次涉及但已在个人知识库中的知识名 */
  touchedNames: string[];
  nodes: DraftNode[];
  edges: DraftEdge[];
  paths: DraftPath[];
  acceptedAt?: string;
}

/* ------------------------------- 问答会话 ------------------------------- */

export interface QASession {
  id: string;
  question: string;
  answer: string;
  keywords: string[];
  summary: string;
  unresolved: string[];
  followUps: string[];
  createdAt: string;
  draftId: string | null;
  provider: ProviderKind;
  fallbackNotice?: string;
}

/* --------------------------- AI 结构化返回类型 --------------------------- */

export interface ExplanationPrereq {
  name: string;
  type: DepType;
  strength: DepStrength;
  skippable: boolean;
  note?: string;
}

export interface ExplanationPathStep {
  nodeName?: string;
  title: string;
  detail: string;
}

export interface ExplanationPath {
  title: string;
  kind: PathKind;
  description?: string;
  steps: ExplanationPathStep[];
  estimatedMinutes?: number;
  recommended?: boolean;
}

export interface ExplanationResult {
  name: string;
  aliases?: string[];
  summary: string;
  plainSummary?: string;
  preface?: string;
  keywords: string[];
  domainName?: string;
  tags?: string[];
  prerequisites: ExplanationPrereq[];
  paths: ExplanationPath[];
  quiz?: ReviewQuestion[];
  sources?: NodeSource[];
  /** 运行时补充：来源与降级提示 */
  provider?: ProviderKind;
  fallbackNotice?: string;
}

export interface AnswerResult {
  answer: string;
  keywords: string[];
  summary: string;
  unresolved: string[];
  followUps?: string[];
}

export interface ExploreContext {
  depth: number;
  stack: string[];
  plain?: boolean;
}

/* ------------------------------ 通知 / 纠错 ------------------------------ */

export type NotificationType = 'review' | 'pending' | 'correction' | 'draft' | 'system';

export interface AppNotification {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  createdAt: string;
  read: boolean;
  link?: string;
  dedupeKey?: string;
}

export type CorrectionKind = 'inaccurate' | 'too_jumpy' | 'wrong' | 'other';

export interface Correction {
  id: string;
  nodeId: string;
  nodeName: string;
  kind: CorrectionKind;
  note: string;
  createdAt: string;
  status: 'open' | 'resolved';
  previousConfirmation: ConfirmationLevel;
}

export interface ReviewLog {
  id: string;
  nodeId: string;
  questionId?: string;
  result: ReviewResult;
  correct?: boolean;
  at: string;
  masteryAfter: MasteryLevel;
}

/* ------------------------------- 导入导出 ------------------------------- */

export interface ExportPayload {
  format: 'equilibragrow-kb';
  formatVersion: 1;
  app: '图式生长 EquilibraGrow';
  exportedAt: string;
  includesProgress: boolean;
  kb: {
    domains: Domain[];
    nodes: KnowledgeNode[];
    edges: DependencyEdge[];
    paths: LearningPath[];
  };
}

export interface KnowledgeBaseState {
  schemaVersion: number;
  profile: {
    name: string;
    createdAt: string;
  };
  domains: Domain[];
  nodes: KnowledgeNode[];
  edges: DependencyEdge[];
  paths: LearningPath[];
  drafts: LearningDraft[];
  qaSessions: QASession[];
  notifications: AppNotification[];
  corrections: Correction[];
  reviewLogs: ReviewLog[];
  createdAt: string;
  updatedAt: string;
}

/* -------------------------------- 设置 -------------------------------- */

export interface AISettings {
  mode: ProviderKind;
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  /** AI 调用失败时是否自动退回演示模式 */
  fallbackToMock: boolean;
  remindersEnabled: boolean;
  userName: string;
}

/* ------------------------------ 运行时 UI 状态 ------------------------------ */

export interface ToastState {
  id: number;
  kind: 'success' | 'info' | 'warning' | 'error';
  message: string;
}

export interface ValidationIssue {
  path: string;
  message: string;
}

export interface ImportResultSummary {
  addedNodes: number;
  updatedNodes: number;
  skippedNodes: number;
  addedEdges: number;
  addedPaths: number;
  addedDomains: number;
}

export interface DraftAcceptSummary {
  addedNodes: number;
  updatedNodes: number;
  addedEdges: number;
  addedPaths: number;
  skipped: string[];
}
