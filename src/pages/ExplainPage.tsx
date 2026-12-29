import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  CircleDot,
  CircleHelp,
  Clock3,
  Compass,
  CornerUpLeft,
  Info,
  Layers,
  ListOrdered,
  MessageSquareText,
  RotateCw,
  ScrollText,
  Sparkles,
  Sprout,
  Star,
  Waypoints,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useAppStore } from '../store';
import { explain } from '../ai/service';
import {
  ConfirmationBadge,
  DepTypeBadge,
  LearningStateBadge,
  MasteryBadge,
} from '../components/badges';
import { Badge } from '../components/ui';
import { MarkdownView } from '../components/MarkdownView';
import { DraftStrip } from '../components/ask/DraftStrip';
import {
  findDraftForStrip,
  findDraftNode,
  findPendingDraft,
} from '../components/ask/draftPreview';
import { findNodeByName, getPathsForTarget, getPrerequisites, normalizeName } from '../lib/graph';
import { masteryRank } from '../lib/mastery';
import { formatMinutes } from '../lib/date';
import type {
  DepStrength,
  DepType,
  KnowledgeNode,
  MasteryLevel,
  PathKind,
  ProviderKind,
  Understanding,
} from '../types';
import '../styles/ask.css';

/* --------------------------------- types --------------------------------- */

interface PrereqItem {
  name: string;
  type: DepType;
  strength: DepStrength;
  skippable: boolean;
  note?: string;
  node?: KnowledgeNode;
}

interface PathStepView {
  key: string;
  title: string;
  detail: string;
  nodeName?: string;
}

interface PathView {
  id: string;
  title: string;
  kind: PathKind;
  description?: string;
  estimatedMinutes?: number;
  recommended?: boolean;
  steps: PathStepView[];
}

interface PlainOverride {
  text: string;
  provider?: ProviderKind;
  fallbackNotice?: string;
  /** 生成通俗版之前，这条知识是否已经是正式知识库中的正式节点 */
  wasFormal: boolean;
}

const UNDERSTANDING_OPTIONS: { intent: Understanding; label: string; desc: string; icon: LucideIcon }[] = [
  { intent: 'understood', label: '理解了', desc: '能用自己的话讲清楚', icon: CircleCheck },
  { intent: 'partial', label: '部分理解', desc: '有印象，但还不够稳', icon: CircleDot },
  { intent: 'unknown', label: '还不懂', desc: '需要从更基础的地方补起', icon: CircleHelp },
];

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function uniqueStrings(items: string[]): string[] {
  return [...new Set(items.map((item) => item.trim()).filter(Boolean))];
}

function intentFromMastery(mastery: MasteryLevel): Understanding | undefined {
  if (mastery === 'unseen') return undefined;
  if (mastery === 'vague') return 'unknown';
  if (mastery === 'recognize') return 'partial';
  return 'understood';
}

/* ------------------------------ route wrapper ------------------------------ */

export function ExplainPage() {
  const stack = useAppStore((s) => s.ui.exploreStack);
  if (stack.length === 0) return <Navigate to="/" replace />;
  return <ExplainView />;
}

/* ---------------------------------- view ---------------------------------- */

function ExplainView() {
  const navigate = useNavigate();
  const kb = useAppStore((s) => s.kb);
  const stack = useAppStore((s) => s.ui.exploreStack);
  const activeSessionId = useAppStore((s) => s.ui.activeSessionId);
  const activeDraftId = useAppStore((s) => s.ui.activeDraftId);
  const draftModalId = useAppStore((s) => s.ui.draftModalId);
  const settings = useAppStore((s) => s.settings);

  const jumpExplore = useAppStore((s) => s.jumpExplore);
  const openDraftModal = useAppStore((s) => s.openDraftModal);
  const updateSettings = useAppStore((s) => s.updateSettings);

  const currentName = stack[stack.length - 1] ?? '';
  const currentNorm = normalizeName(currentName);
  const depth = stack.length;

  const pendingDraft = findPendingDraft(kb, { activeDraftId, activeSessionId });
  const stripDraft = findDraftForStrip(kb, { activeDraftId, activeSessionId });
  const kbNode = findNodeByName(kb, currentName);
  const draftNode = findDraftNode(pendingDraft, currentName);
  const resolved = Boolean(kbNode || draftNode);
  const displayName = kbNode?.name ?? draftNode?.name ?? currentName;
  const displayNorm = normalizeName(displayName);

  /* ------------------------------ local state ------------------------------ */

  const [picked, setPicked] = useState<{ name: string; intent: Understanding } | null>(null);
  const [plainOverrides, setPlainOverrides] = useState<Record<string, PlainOverride>>({});
  const [plainBusy, setPlainBusy] = useState<Record<string, boolean>>({});
  const [plainErrors, setPlainErrors] = useState<Record<string, string>>({});
  const [notices, setNotices] = useState<Record<string, string>>({});
  const [formalView, setFormalView] = useState<Record<string, boolean>>({});
  const [expandedPaths, setExpandedPaths] = useState<Record<string, boolean>>({});
  const [failedVersion, setFailedVersion] = useState(0);
  const [rerunTick, setRerunTick] = useState(0);

  const inflightRef = useRef<Set<string>>(new Set());
  const failedRef = useRef<Map<string, string>>(new Map());
  const plainInflightRef = useRef<Set<string>>(new Set());

  const requestKey = `${currentNorm}|${depth}`;

  /* --------------------------- 缺失时自动生成解释 --------------------------- */

  const ensureGeneration = useCallback(async () => {
    const state = useAppStore.getState();
    const st = state.ui.exploreStack;
    const name = st[st.length - 1] ?? '';
    if (!name) return;
    const norm = normalizeName(name);
    if (findNodeByName(state.kb, name)) return;
    const pendingNow = findPendingDraft(state.kb, state.ui);
    if (findDraftNode(pendingNow, name)) return;

    const key = `${norm}|${st.length}`;
    if (inflightRef.current.has(key) || failedRef.current.has(key)) return;
    inflightRef.current.add(key);

    try {
      // 先确保有一份待整理小结来承接这次解释；确认前绝不写入知识库。
      let draftId = state.ui.activeDraftId;
      let draft = draftId ? state.kb.drafts.find((d) => d.id === draftId && d.status === 'pending') : undefined;
      if (!draft) {
        draftId = state.beginExploration();
      }
      if (!draftId) throw new Error('无法创建学习小结，请稍后重试。');

      const result = await explain(name, useAppStore.getState().kb, {
        depth: st.length - 1,
        stack: [...st],
        plain: false,
      });

      // 用户已经切到别的关键词：丢弃这次结果，等回到这一层时会重新生成。
      const latest = useAppStore.getState();
      const latestStack = latest.ui.exploreStack;
      const top = latestStack[latestStack.length - 1] ?? '';
      if (normalizeName(top) !== norm) return;

      if (result.fallbackNotice) {
        setNotices((prev) => ({ ...prev, [norm]: result.fallbackNotice as string }));
      }

      // 生成期间小结可能被确认或放弃：addExplanationToDraft 会返回 false。
      // finally 里会触发一次重新评估——若当前层仍没有节点，effect 会创建新的待整理小结并重试。
      latest.addExplanationToDraft(draftId, result);
    } catch (err) {
      const latest = useAppStore.getState();
      const latestStack = latest.ui.exploreStack;
      const top = latestStack[latestStack.length - 1] ?? '';
      if (normalizeName(top) === norm) {
        failedRef.current.set(key, errorMessage(err));
        setFailedVersion((v) => v + 1);
      }
    } finally {
      inflightRef.current.delete(key);
      // 触发一次重新评估：若生成期间小结被替换，effect 会创建新的待整理小结并重试。
      setRerunTick((t) => t + 1);
    }
  }, []);

  useEffect(() => {
    // 小结弹窗打开期间暂停自动生成：用户在弹窗里编辑/改名（甚至暂时改成已有知识名）时，
    // 页面不会在背后误以为“这一层没有解释”而重复生成；关闭弹窗后会重新评估。
    if (draftModalId) return;
    if (!currentName || resolved) return;
    void ensureGeneration();
  }, [
    currentName,
    resolved,
    activeDraftId,
    activeSessionId,
    draftModalId,
    failedVersion,
    rerunTick,
    ensureGeneration,
  ]);

  // 进入新的一层时回到页面顶部。
  useEffect(() => {
    const scroller = document.querySelector('.main-area');
    if (scroller) scroller.scrollTo({ top: 0, behavior: 'smooth' });
  }, [currentName]);

  /* ------------------------------- derived ui ------------------------------- */

  const standardLoading = !resolved && !failedRef.current.has(requestKey);
  const genError = !resolved ? failedRef.current.get(requestKey) ?? null : null;

  const plainOverride = plainOverrides[currentNorm];
  const plainBusyNow = Boolean(plainBusy[currentNorm]);
  const plainErrorNow = plainErrors[currentNorm] ?? null;
  const isFormalView = Boolean(formalView[currentNorm]);
  const showingPlain = Boolean(plainOverride) && (!plainOverride?.wasFormal || !isFormalView);

  const baseSummary = kbNode ? kbNode.summary : draftNode?.summary ?? '';
  const contentText = showingPlain && plainOverride ? plainOverride.text : baseSummary;
  const contentKey = `${displayNorm}|${showingPlain ? 'plain' : 'base'}|${kbNode ? 'kb' : 'draft'}`;

  const fallbackNotice =
    showingPlain && plainOverride?.fallbackNotice ? plainOverride.fallbackNotice : notices[currentNorm];

  const sourceLabel = kbNode
    ? kbNode.sources[0]?.label ?? '个人知识库'
    : draftNode?.sources[0]?.label ?? 'AI 生成';
  const domainName = kbNode
    ? kb.domains.find((d) => d.id === kbNode.domainId)?.name
    : draftNode?.domainName;
  const aliases = uniqueStrings(kbNode?.aliases ?? draftNode?.aliases ?? []).filter(
    (alias) => normalizeName(alias) !== displayNorm,
  );
  const keywords = uniqueStrings(kbNode?.keywords ?? draftNode?.keywords ?? []).filter(
    (keyword) => normalizeName(keyword) !== displayNorm,
  );
  const preface = kbNode?.preface ?? draftNode?.preface;

  /* ------------------------------- prereqs ------------------------------- */

  let prereqs: PrereqItem[] = [];
  if (kbNode) {
    prereqs = getPrerequisites(kb, kbNode.id).map(({ edge, node }) => ({
      name: node.name,
      type: edge.type,
      strength: edge.strength,
      skippable: edge.skippable,
      note: edge.note,
      node,
    }));
  } else if (draftNode && pendingDraft) {
    prereqs = pendingDraft.edges
      .filter((edge) => normalizeName(edge.toName) === currentNorm)
      .map((edge) => ({
        name: edge.fromName,
        type: edge.type,
        strength: edge.strength,
        skippable: edge.skippable,
        note: edge.note,
        node: findNodeByName(kb, edge.fromName),
      }));
  }

  // 硬前置尚未稳固：尚未入库，或掌握度低于「能复述」。
  const weakHard = prereqs.filter(
    (p) => p.type === 'hard' && (!p.node || masteryRank(p.node.mastery) < masteryRank('recall')),
  );
  const weakHardSet = new Set(weakHard);
  const firstExistingWeak = weakHard.find((p) => p.node);
  const firstMissingWeak = weakHard.find((p) => !p.node);
  const showJumpWarning = depth >= 3 || weakHard.length >= 2;

  /* -------------------------------- paths -------------------------------- */

  let paths: PathView[] = [];
  if (kbNode) {
    paths = getPathsForTarget(kb, kbNode.id).map((path) => ({
      id: path.id,
      title: path.title,
      kind: path.kind,
      description: path.description,
      estimatedMinutes: path.estimatedMinutes,
      recommended: path.recommended,
      steps: path.steps.map((step, index) => {
        const stepNode = step.nodeId ? kb.nodes.find((n) => n.id === step.nodeId) : undefined;
        return {
          key: `${path.id}-${index}`,
          title: step.title,
          detail: step.detail,
          nodeName: stepNode?.name,
        };
      }),
    }));
  } else if (draftNode && pendingDraft) {
    paths = pendingDraft.paths
      .filter((path) => normalizeName(path.targetName) === currentNorm)
      .slice()
      .sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === 'standard' ? -1 : 1;
        if (Boolean(a.recommended) !== Boolean(b.recommended)) return a.recommended ? -1 : 1;
        return 0;
      })
      .map((path) => ({
        id: path.tempId,
        title: path.title,
        kind: path.kind,
        description: path.description,
        estimatedMinutes: path.estimatedMinutes,
        recommended: path.recommended,
        steps: path.steps.map((step, index) => ({
          key: `${path.tempId}-${index}`,
          title: step.title,
          detail: step.detail,
          nodeName: step.nodeName?.trim() || undefined,
        })),
      }));
  }
  const defaultPathId = (paths.find((p) => p.kind === 'standard' || p.recommended) ?? paths[0])?.id ?? null;
  const isPathExpanded = (id: string) => expandedPaths[id] ?? id === defaultPathId;
  const togglePath = (id: string) => {
    setExpandedPaths((prev) => {
      const current = prev[id] ?? id === defaultPathId;
      return { ...prev, [id]: !current };
    });
  };

  /* ------------------------- understanding selection ------------------------- */

  const pickedIntent = picked && picked.name === currentNorm ? picked.intent : undefined;
  // 尚未自评过的新节点 / 刚生成的待巩固节点（mastery 默认 vague）不预选任何一项，
  // 避免把「默认状态」误显示成用户选择了「还不懂」。
  const pendingDefaultVague = kbNode?.stage === 'pending_stable' && kbNode.mastery === 'vague';
  const currentIntent: Understanding | undefined =
    pickedIntent ??
    (kbNode
      ? pendingDefaultVague
        ? undefined
        : intentFromMastery(kbNode.mastery)
      : draftNode
        ? draftNode.masteryIntent
        : undefined);
  const markDisabled = standardLoading || plainBusyNow || !resolved;

  /* ------------------------------- handlers ------------------------------- */

  /** 沿关键词继续深入：按需确保有待整理小结承接，然后压栈。 */
  const exploreKeyword = useCallback((keyword: string) => {
    const raw = keyword.trim();
    if (!raw) return;
    const state = useAppStore.getState();
    const activePending = state.ui.activeDraftId
      ? state.kb.drafts.find((d) => d.id === state.ui.activeDraftId && d.status === 'pending')
      : undefined;
    if (!activePending) state.beginExploration();
    useAppStore.getState().pushExplore(raw);
  }, []);

  const handleBack = useCallback(() => {
    const st = useAppStore.getState().ui.exploreStack;
    useAppStore.getState().popExplore();
    if (st.length <= 1) navigate('/');
  }, [navigate]);

  const handleEnd = useCallback(() => {
    useAppStore.getState().closeExplore();
    navigate('/');
  }, [navigate]);

  const retryGenerate = useCallback(() => {
    failedRef.current.delete(requestKey);
    setFailedVersion((v) => v + 1);
  }, [requestKey]);

  const retryGenerateWithMock = useCallback(async () => {
    await updateSettings({ mode: 'mock' });
    useAppStore.getState().toast('已改用演示模式，正在重新生成解释。', 'info');
    failedRef.current.delete(requestKey);
    setFailedVersion((v) => v + 1);
  }, [requestKey, updateSettings]);

  const handleSupplement = useCallback(() => {
    if (firstExistingWeak?.node) {
      navigate(`/knowledge/${firstExistingWeak.node.id}`);
      return;
    }
    if (firstMissingWeak) exploreKeyword(firstMissingWeak.name);
  }, [exploreKeyword, firstExistingWeak, firstMissingWeak, navigate]);

  /** 通俗版：用户主动触发；生成后放入待巩固（正式节点则补充通俗解释），不自动转正。 */
  const handlePlain = useCallback(async () => {
    const state = useAppStore.getState();
    const st = state.ui.exploreStack;
    const name = st[st.length - 1] ?? '';
    if (!name) return;
    const norm = normalizeName(name);
    if (plainInflightRef.current.has(norm)) return;
    plainInflightRef.current.add(norm);
    setPlainBusy((prev) => ({ ...prev, [norm]: true }));
    setPlainErrors((prev) => {
      if (!(norm in prev)) return prev;
      const next = { ...prev };
      delete next[norm];
      return next;
    });
    try {
      const result = await explain(name, useAppStore.getState().kb, {
        depth: st.length - 1,
        stack: [...st],
        plain: true,
      });
      const latest = useAppStore.getState();
      const nodeBefore = findNodeByName(latest.kb, name);
      const wasFormal = nodeBefore?.stage === 'formal';
      latest.createPendingStable(result, {
        reason: '跳级较大：先用通俗版建立初步理解，尚未转入正式知识库。',
      });
      setPlainOverrides((prev) => ({
        ...prev,
        [norm]: {
          text: result.plainSummary || result.summary,
          provider: result.provider,
          fallbackNotice: result.fallbackNotice,
          wasFormal,
        },
      }));
      setFormalView((prev) => ({ ...prev, [norm]: false }));
      if (wasFormal) {
        latest.toast('已生成通俗版，并补充到这条知识的通俗解释中。', 'success');
      } else {
        latest.toast('已生成通俗版，并放入待巩固', 'success');
      }
    } catch (err) {
      setPlainErrors((prev) => ({ ...prev, [norm]: errorMessage(err) }));
    } finally {
      plainInflightRef.current.delete(norm);
      setPlainBusy((prev) => {
        const next = { ...prev };
        delete next[norm];
        return next;
      });
    }
  }, []);

  const handlePlainWithMock = useCallback(async () => {
    await updateSettings({ mode: 'mock' });
    useAppStore.getState().toast('已改用演示模式，正在重新生成通俗版。', 'info');
    await handlePlain();
  }, [handlePlain, updateSettings]);

  const handleUnderstanding = useCallback((intent: Understanding) => {
    const state = useAppStore.getState();
    const st = state.ui.exploreStack;
    const name = st[st.length - 1] ?? '';
    if (!name) return;
    const norm = normalizeName(name);
    const node = findNodeByName(state.kb, name);
    const pendingNow = findPendingDraft(state.kb, state.ui);
    const dNode = findDraftNode(pendingNow, name);

    if (node) {
      state.recordUnderstanding(node.id, intent);
      setPicked({ name: norm, intent });
      if (node.stage === 'pending_stable') {
        if (intent === 'understood') {
          state.toast('已记录：理解了。这条知识还在待巩固中，确认后才会转正。', 'success');
        } else if (intent === 'partial') {
          state.toast('已记录：部分理解。可以到「待巩固」里继续巩固。', 'info');
        } else {
          state.toast('已记录：还不懂。可以看看通俗版，或从它的前置知识补起。', 'info');
        }
      } else if (intent === 'understood') {
        state.toast('已记录：理解了。下次复习会安排在合适的时间。', 'success');
      } else if (intent === 'partial') {
        state.toast('已记录：部分理解。会为你安排更近的复习。', 'info');
      } else {
        state.toast('已记录：还不懂。建议先补一补它的前置知识。', 'info');
      }
      return;
    }

    if (pendingNow && dNode) {
      state.setDraftNodeIntent(pendingNow.id, dNode.tempId, intent);
      setPicked({ name: norm, intent });
      state.toast('已记录，确认入库时会保留这个掌握程度', 'success');
      return;
    }

    state.toast('暂时无法记录：这条知识既没有入库，也没有对应的小结。', 'warning');
  }, []);

  /* --------------------------------- render --------------------------------- */

  return (
    <div className="page page--narrow explain-page">
      <div className="explain-topbar">
        <nav className="explain-breadcrumb" aria-label="探究层级">
          <button
            type="button"
            className="explain-crumb explain-crumb--root"
            onClick={() => navigate('/')}
            title="回到学习问答"
          >
            <MessageSquareText size={13} aria-hidden="true" />
            <span>问答</span>
          </button>
          {stack.map((name, index) => (
            <Fragment key={`${index}-${name}`}>
              <ChevronRight size={13} className="explain-crumb-sep" aria-hidden="true" />
              {index === stack.length - 1 ? (
                <span className="explain-crumb is-current" aria-current="page">
                  <span className="explain-crumb-no mono">第 {index + 1} 层</span>
                  <span className="explain-crumb-name">{name}</span>
                </span>
              ) : (
                <button
                  type="button"
                  className="explain-crumb"
                  onClick={() => jumpExplore(index)}
                  title={`回到第 ${index + 1} 层：${name}`}
                >
                  <span className="explain-crumb-no mono">第 {index + 1} 层</span>
                  <span className="explain-crumb-name">{name}</span>
                </button>
              )}
            </Fragment>
          ))}
        </nav>
        <div className="explain-topbar-actions">
          <button type="button" className="btn btn-ghost btn-sm" onClick={handleBack}>
            <CornerUpLeft size={14} aria-hidden="true" />
            返回上一级
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={handleEnd}>
            <X size={14} aria-hidden="true" />
            结束探究
          </button>
        </div>
      </div>

      <header className="explain-head">
        <div className="explain-head-top">
          <span className="eyebrow">EXPLAIN · 第 {depth} 层解释</span>
          <span className="explain-head-depth mono" aria-hidden="true">
            DEPTH {String(depth).padStart(2, '0')} / {String(stack.length).padStart(2, '0')}
          </span>
        </div>
        <div className="explain-title-row">
          <h1 className="explain-title">{displayName}</h1>
          <div className="explain-badges">
            {kbNode ? (
              <>
                <ConfirmationBadge level={kbNode.confirmation} stage={kbNode.stage} />
                {kbNode.stage === 'formal' && <LearningStateBadge node={kbNode} />}
                <MasteryBadge mastery={kbNode.mastery} prefix />
              </>
            ) : draftNode ? (
              <Badge tone="amber" dot>
                AI 生成 · 尚未入库
              </Badge>
            ) : null}
            {showingPlain && (
              <Badge tone="info">
                <Sparkles size={11} aria-hidden="true" />
                通俗版
              </Badge>
            )}
          </div>
        </div>

        <div className="explain-meta">
          <span className="explain-meta-item">
            <ScrollText size={13} aria-hidden="true" />
            <span className="explain-meta-key">来源</span>
            <span className="explain-meta-val">{sourceLabel}</span>
          </span>
          {domainName && (
            <span className="explain-meta-item">
              <Layers size={13} aria-hidden="true" />
              <span className="explain-meta-key">领域</span>
              <span className="explain-meta-val">{domainName}</span>
            </span>
          )}
          {aliases.length > 0 && (
            <span className="explain-meta-item">
              <span className="explain-meta-key">别名</span>
              <span className="explain-meta-val">{aliases.join('、')}</span>
            </span>
          )}
        </div>

        <div className="explain-actions">
          <button
            type="button"
            className="btn btn-ochre btn-sm"
            onClick={() => void handlePlain()}
            disabled={!resolved || plainBusyNow || standardLoading}
          >
            {plainBusyNow ? (
              <>
                <span className="spinner" />
                正在生成通俗版…
              </>
            ) : (
              <>
                <Sparkles size={14} aria-hidden="true" />
                给我通俗版
              </>
            )}
          </button>
          {kbNode && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => navigate(`/knowledge/${kbNode.id}`)}
            >
              <BookOpen size={14} aria-hidden="true" />
              查看知识页
            </button>
          )}
        </div>
      </header>

      {/* 降级提示 */}
      {fallbackNotice && (
        <div className="explain-notice explain-notice--warn" role="status">
          <AlertTriangle size={15} aria-hidden="true" />
          <span>{fallbackNotice}</span>
        </div>
      )}

      {/* 跳级提醒：不自动标记待巩固，只把选择交给用户 */}
      {resolved && showJumpWarning && (
        <section className="explain-jump" aria-label="跳级提醒">
          <span className="explain-jump-icon" aria-hidden="true">
            <AlertTriangle size={18} />
          </span>
          <div className="explain-jump-main">
            <div className="explain-jump-title">这一步跳得有点大</div>
            <p className="explain-jump-text">
              {depth >= 3 && weakHard.length > 0
                ? `你已经连续深入了 ${depth} 层，当前还有 ${weakHard.length} 个硬前置没有打牢（尚未入库，或掌握度低于「能复述」）。`
                : depth >= 3
                  ? `你已经连续深入了 ${depth} 层。`
                  : `当前有 ${weakHard.length} 个硬前置没有打牢（尚未入库，或掌握度低于「能复述」）。`}
              可以先看看通俗版建立直觉，或者回头把前置补稳；图式生长不会替你自动标记为待巩固。
            </p>
            <div className="explain-jump-actions">
              <button
                type="button"
                className="btn btn-ochre btn-sm"
                onClick={() => void handlePlain()}
                disabled={plainBusyNow}
              >
                {plainBusyNow ? <span className="spinner" /> : <Sparkles size={14} aria-hidden="true" />}
                {plainBusyNow ? '正在生成通俗版…' : '给我通俗版'}
              </button>
              {weakHard.length > 0 ? (
                <button type="button" className="btn btn-secondary btn-sm" onClick={handleSupplement}>
                  <Waypoints size={14} aria-hidden="true" />
                  先补前置
                </button>
              ) : (
                <button type="button" className="btn btn-secondary btn-sm" onClick={handleBack}>
                  <CornerUpLeft size={14} aria-hidden="true" />
                  返回上一级
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {/* 通俗版提示条 */}
      {plainOverride && resolved && (
        <section
          className={`explain-plain-banner${plainOverride.wasFormal ? ' explain-plain-banner--formal' : ''}`}
          aria-label="通俗版说明"
        >
          <span className="explain-plain-banner-icon" aria-hidden="true">
            <Sparkles size={16} />
          </span>
          <div className="explain-plain-banner-main">
            <div className="explain-plain-banner-title">
              {plainOverride.wasFormal ? '通俗版已补充' : '通俗版已进入待巩固'}
            </div>
            <p className="explain-plain-banner-text">
              {plainOverride.wasFormal
                ? '这是这条知识的通俗版，已同步到它的「通俗解释」中；正式内容保持不变。'
                : '通俗版已进入待巩固，不会直接进入正式知识库。'}
            </p>
          </div>
          <div className="explain-plain-banner-actions">
            {plainOverride.wasFormal && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() =>
                  setFormalView((prev) => ({ ...prev, [currentNorm]: !prev[currentNorm] }))
                }
              >
                {isFormalView ? '查看通俗版' : '查看正式解释'}
              </button>
            )}
            {!plainOverride.wasFormal && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => navigate('/pending')}>
                <Sprout size={14} aria-hidden="true" />
                去待巩固
              </button>
            )}
          </div>
        </section>
      )}

      {/* 通俗版失败提示 */}
      {plainErrorNow && (
        <section className="explain-plain-error" role="alert">
          <AlertTriangle size={16} aria-hidden="true" />
          <div className="explain-plain-error-main">
            <div className="explain-plain-error-title">通俗版没有生成成功</div>
            <p className="explain-plain-error-text">{plainErrorNow}</p>
            <div className="explain-plain-error-actions">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => void handlePlain()}
                disabled={plainBusyNow}
              >
                <RotateCw size={14} aria-hidden="true" />
                重试
              </button>
              {settings.mode === 'openai' && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => void handlePlainWithMock()}
                  disabled={plainBusyNow}
                >
                  改用演示模式重试
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {/* 正文 / 加载 / 错误 */}
      {standardLoading ? (
        <section className="explain-panel explain-panel--loading card" aria-live="polite" aria-busy="true">
          <div className="explain-loading">
            <span className="ask-loading-orb" aria-hidden="true">
              <span className="spinner" />
              <Sparkles size={13} />
            </span>
            <div className="explain-loading-text">
              <div className="explain-panel-eyebrow mono">EXPLAINING · 正在梳理</div>
              <div className="explain-panel-title">正在沿你的知识脉络解释「{currentName}」…</div>
              <p className="explain-panel-sub">
                先把这个概念讲清楚，再整理它的前置知识与学习路径。新内容会先进入待整理，不会直接写入知识库。
              </p>
            </div>
          </div>
          <div className="ask-loading-lines" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
        </section>
      ) : genError ? (
        <section className="explain-panel explain-panel--error" role="alert">
          <span className="explain-error-icon" aria-hidden="true">
            <AlertTriangle size={20} />
          </span>
          <div className="explain-error-main">
            <div className="explain-panel-eyebrow mono">GENERATION FAILED · 生成失败</div>
            <div className="explain-panel-title">「{currentName}」的解释没有生成成功</div>
            <p className="explain-error-msg">{genError}</p>
            <p className="explain-panel-sub">你的探究进度还保留着，重试即可继续。</p>
            <div className="explain-error-actions">
              <button type="button" className="btn btn-primary btn-sm" onClick={retryGenerate}>
                <RotateCw size={14} aria-hidden="true" />
                重试
              </button>
              {settings.mode === 'openai' && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => void retryGenerateWithMock()}
                >
                  <Sparkles size={14} aria-hidden="true" />
                  改用演示模式重试
                </button>
              )}
            </div>
          </div>
        </section>
      ) : (
        <>
          <section className="explain-content card" aria-label="解释正文">
            <div className="explain-content-head">
              <span className="explain-content-kicker mono">
                {showingPlain
                  ? 'PLAIN · 通俗版解释'
                  : kbNode
                    ? 'EXPLANATION · 知识库中的解释'
                    : 'EXPLANATION · AI 生成的新解释'}
              </span>
              {showingPlain && plainOverride?.provider && (
                <span className="explain-content-provider">
                  {plainOverride.provider === 'openai' ? 'OpenAI 兼容接口' : '演示模式'}
                </span>
              )}
            </div>
            {preface && !showingPlain && <p className="explain-preface">{preface}</p>}
            <MarkdownView
              key={contentKey}
              text={contentText}
              onKeyword={exploreKeyword}
              className="explain-content-md"
            />
            {keywords.length > 0 && (
              <div className="explain-content-kws">
                <div className="explain-kws-label">
                  <Compass size={14} aria-hidden="true" />
                  <span>想继续了解？点一个关键词往下走</span>
                </div>
                <div className="ask-chips">
                  {keywords.map((keyword) => (
                    <button
                      key={keyword}
                      type="button"
                      className="explain-kw-chip"
                      onClick={() => exploreKeyword(keyword)}
                    >
                      <span>{keyword}</span>
                      <ArrowUpRight size={13} aria-hidden="true" />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* 前置知识 */}
          <section className="explain-section" aria-label="前置知识">
            <div className="explain-section-head">
              <div className="explain-section-title-wrap">
                <span className="explain-section-eyebrow mono">PREREQUISITES</span>
                <h2 className="explain-section-title">前置知识</h2>
              </div>
              <span className="explain-section-count">{prereqs.length > 0 ? `${prereqs.length} 项` : '暂无'}</span>
            </div>
            {prereqs.length === 0 ? (
              <p className="explain-empty-line">这条知识暂时没有记录前置知识。可以从它本身开始，慢慢往下走。</p>
            ) : (
              <div className="explain-prereq-list">
                {prereqs.map((prereq, index) => {
                  const weak = weakHardSet.has(prereq);
                  return (
                    <div
                      className={`explain-prereq${weak ? ' is-weak' : ''}`}
                      key={`${index}-${prereq.name}`}
                    >
                      <button
                        type="button"
                        className="explain-prereq-main"
                        onClick={() => exploreKeyword(prereq.name)}
                        title={`展开「${prereq.name}」`}
                      >
                        <span className="explain-prereq-index mono" aria-hidden="true">
                          {String(index + 1).padStart(2, '0')}
                        </span>
                        <span className="explain-prereq-body">
                          <span className="explain-prereq-top">
                            <span className="explain-prereq-name">{prereq.name}</span>
                            {prereq.node ? (
                              <>
                                <MasteryBadge mastery={prereq.node.mastery} />
                                {prereq.node.stage === 'pending_stable' && (
                                  <Badge tone="amber">待稳定</Badge>
                                )}
                              </>
                            ) : (
                              <Badge tone="muted" dot>
                                尚未入库
                              </Badge>
                            )}
                            {weak && <Badge tone="amber">待补</Badge>}
                          </span>
                          <span className="explain-prereq-meta">
                            <DepTypeBadge
                              type={prereq.type}
                              strength={prereq.strength}
                              skippable={prereq.skippable}
                              compact
                            />
                            {prereq.note && <span className="explain-prereq-note">{prereq.note}</span>}
                          </span>
                        </span>
                      </button>
                      <div className="explain-prereq-side">
                        {prereq.node ? (
                          <button
                            type="button"
                            className="explain-prereq-link"
                            onClick={() => navigate(`/knowledge/${prereq.node!.id}`)}
                            title={`查看「${prereq.node.name}」知识页`}
                          >
                            <BookOpen size={14} aria-hidden="true" />
                            <span>知识页</span>
                          </button>
                        ) : (
                          <span className="explain-prereq-link explain-prereq-link--muted">
                            <Sparkles size={14} aria-hidden="true" />
                            <span>待生成</span>
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* 学习路径 */}
          <section className="explain-section" aria-label="学习路径">
            <div className="explain-section-head">
              <div className="explain-section-title-wrap">
                <span className="explain-section-eyebrow mono">LEARNING PATHS</span>
                <h2 className="explain-section-title">学习路径</h2>
              </div>
              <span className="explain-section-count">
                {paths.length > 0 ? `${paths.length} 条` : '暂无'}
              </span>
            </div>
            {paths.length === 0 ? (
              <p className="explain-empty-line">
                还没有整理好的学习路径。可以先从理解这条知识本身开始，或者点上面的「给我通俗版」建立直觉。
              </p>
            ) : (
              <div className="explain-paths">
                {paths.map((path) => {
                  const open = isPathExpanded(path.id);
                  const minutes = formatMinutes(path.estimatedMinutes);
                  return (
                    <article className={`explain-path${open ? ' is-open' : ''}`} key={path.id}>
                      <button
                        type="button"
                        className="explain-path-head"
                        onClick={() => togglePath(path.id)}
                        aria-expanded={open}
                      >
                        <span className="explain-path-head-main">
                          <span className="explain-path-badges">
                            <Badge tone={path.kind === 'standard' ? 'pine' : 'info'}>
                              {path.kind === 'standard' ? '标准路径' : '替代路径'}
                            </Badge>
                            {path.recommended && (
                              <Badge tone="amber">
                                <Star size={11} fill="currentColor" aria-hidden="true" />
                                推荐
                              </Badge>
                            )}
                          </span>
                          <span className="explain-path-title">
                            {path.title || `学习路径：${displayName}`}
                          </span>
                          {path.description && (
                            <span className="explain-path-desc">{path.description}</span>
                          )}
                          <span className="explain-path-meta">
                            <span className="explain-path-meta-item">
                              <ListOrdered size={13} aria-hidden="true" />
                              {path.steps.length} 步
                            </span>
                            {minutes && (
                              <span className="explain-path-meta-item">
                                <Clock3 size={13} aria-hidden="true" />
                                {minutes}
                              </span>
                            )}
                            <span className="explain-path-meta-more">
                              {open ? '收起步骤' : '具体学习步骤'}
                            </span>
                          </span>
                        </span>
                        <span className="explain-path-toggle" aria-hidden="true">
                          <ChevronDown size={18} />
                        </span>
                      </button>
                      {open && (
                        <div className="explain-path-body">
                          <div className="explain-path-body-label mono">具体学习步骤</div>
                          <ol className="explain-steps">
                            {path.steps.map((step, index) => (
                              <li className="explain-step" key={step.key}>
                                <span className="explain-step-no mono" aria-hidden="true">
                                  {String(index + 1).padStart(2, '0')}
                                </span>
                                <div className="explain-step-main">
                                  <div className="explain-step-title">
                                    {step.title || `第 ${index + 1} 步`}
                                  </div>
                                  {step.detail && <p className="explain-step-detail">{step.detail}</p>}
                                  {step.nodeName && (
                                    <button
                                      type="button"
                                      className="explain-step-node"
                                      onClick={() => exploreKeyword(step.nodeName as string)}
                                      title={`展开「${step.nodeName}」`}
                                    >
                                      <Waypoints size={13} aria-hidden="true" />
                                      <span>{step.nodeName}</span>
                                      <ArrowUpRight size={12} aria-hidden="true" />
                                    </button>
                                  )}
                                </div>
                              </li>
                            ))}
                          </ol>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* 理解自评 */}
          <section className="explain-understand card" aria-label="理解程度自评">
            <div className="explain-understand-head">
              <div>
                <div className="explain-section-eyebrow mono">CHECK-IN · 理解自评</div>
                <h2 className="explain-understand-title">现在理解到哪一步了？</h2>
              </div>
              <p className="explain-understand-sub">
                如实记录即可，它会影响这条知识下次复习的时间；不会自动把任何内容写进知识库。
              </p>
            </div>
            <div className="explain-understand-options" role="group" aria-label="选择理解程度">
              {UNDERSTANDING_OPTIONS.map((option) => {
                const Icon = option.icon;
                const active = currentIntent === option.intent;
                return (
                  <button
                    key={option.intent}
                    type="button"
                    className={`explain-understand-btn${active ? ' is-active' : ''}`}
                    onClick={() => handleUnderstanding(option.intent)}
                    disabled={markDisabled}
                    aria-pressed={active}
                  >
                    <span className="explain-understand-icon" aria-hidden="true">
                      <Icon size={18} />
                    </span>
                    <span className="explain-understand-text">
                      <span className="explain-understand-label">{option.label}</span>
                      <span className="explain-understand-desc">{option.desc}</span>
                    </span>
                    {active && (
                      <span className="explain-understand-check" aria-hidden="true">
                        <CircleCheck size={16} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            {kbNode?.stage === 'pending_stable' && currentIntent === 'understood' && (
              <div className="explain-pending-cta">
                <Info size={14} aria-hidden="true" />
                <span>这条知识还在「待巩固」中。去待巩固，确认是否转正。</span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => navigate('/pending')}
                >
                  <Sprout size={14} aria-hidden="true" />
                  去待巩固，确认转正
                </button>
              </div>
            )}
            {!kbNode && draftNode && currentIntent === 'understood' && (
              <div className="explain-pending-cta explain-pending-cta--draft">
                <Info size={14} aria-hidden="true" />
                <span>已记录。这条知识还没有入库，确认入库时会保留「理解了」这个掌握程度。</span>
              </div>
            )}
          </section>

          {/* 本次学习小结 */}
          {stripDraft && (
            <div className="explain-draft">
              <DraftStrip
                kb={kb}
                draft={stripDraft}
                context="explain"
                note={
                  !kbNode && draftNode ? '这条解释尚未写入知识库，确认后才会入库。' : undefined
                }
                onOpen={openDraftModal}
                onLibrary={() => navigate('/library')}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default ExplainPage;
