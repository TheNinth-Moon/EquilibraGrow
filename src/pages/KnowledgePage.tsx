import { useMemo, useState, type CSSProperties } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Clock3,
  Feather,
  FileQuestion,
  Flag,
  History,
  Hourglass,
  Info,
  Layers,
  Lightbulb,
  Link2,
  Map as MapIcon,
  PencilLine,
  Plus,
  Route,
  ShieldAlert,
  Star,
  Trash2,
} from 'lucide-react';
import { useAppStore } from '../store';
import { Badge, ConfirmDialog, EmptyState } from '../components/ui';
import {
  ConfirmationBadge,
  DepTypeBadge,
  DomainDot,
  LearningStateBadge,
  MasteryBadge,
} from '../components/badges';
import { MarkdownView } from '../components/MarkdownView';
import {
  domainColorHex,
  domainColorSoft,
  findNodeByName,
  getDependents,
  getNodeById,
  getNodeDomain,
  getPathsForTarget,
  getPrerequisites,
  getWeakPrerequisites,
} from '../lib/graph';
import {
  LEARNING_STATE_META,
  MASTERY_META,
  MASTERY_ORDER,
  learningState,
  masteryRank,
} from '../lib/mastery';
import { formatDate, formatDateTime, formatDue, formatMinutes } from '../lib/date';
import type {
  Correction,
  DependencyEdge,
  KnowledgeBaseState,
  KnowledgeNode,
  LearningPath,
  MasteryLevel,
} from '../types';
import { KnowledgeFormModal } from '../components/KnowledgeFormModal';
import { DependencyModal } from '../components/knowledge/DependencyModal';
import { PathModal } from '../components/knowledge/PathModal';
import { CorrectionModal } from '../components/knowledge/CorrectionModal';
import {
  CORRECTION_KIND_META,
  HISTORY_BY_LABEL,
  SOURCE_KIND_META,
  excerptOf,
} from '../components/knowledge/meta';
import '../styles/library.css';

/* ------------------------------ 小工具 ------------------------------ */

function isWeakNode(node: KnowledgeNode): boolean {
  return node.stage === 'pending_stable' || masteryRank(node.mastery) < masteryRank('recall');
}

function depStatusHint(prereq: KnowledgeNode, edge: DependencyEdge, weak: boolean): { ok: boolean; text: string } {
  if (!weak) return { ok: true, text: '已具备基础，可以放心往下学' };
  const label = MASTERY_META[prereq.mastery].label;
  if (prereq.stage === 'pending_stable') return { ok: false, text: '这条前置还没转正，建议先把它稳定下来' };
  if (edge.skippable) return { ok: false, text: `还没稳握（${label}），必要时可以先跳过` };
  if (edge.strength === 'must') return { ok: false, text: `需要先掌握：当前「${label}」，建议先补这一条` };
  if (edge.strength === 'suggest') return { ok: false, text: `建议先了解：当前「${label}」，可以边学边补` };
  return { ok: false, text: `了解即可：当前「${label}」` };
}

/* ------------------------------ 路径卡片 ------------------------------ */

function PathCard({
  path,
  kb,
  onEdit,
  onDelete,
}: {
  path: LearningPath;
  kb: KnowledgeBaseState;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const navigate = useNavigate();
  const isStandard = path.kind === 'standard';
  const minutes = formatMinutes(path.estimatedMinutes);
  const stepNodes = path.steps.map((step) => (step.nodeId ? getNodeById(kb, step.nodeId) : undefined));

  const weakNodes: KnowledgeNode[] = [];
  const seen = new Set<string>();
  let hasNodeSteps = false;
  for (const stepNode of stepNodes) {
    if (!stepNode) continue;
    hasNodeSteps = true;
    if (isWeakNode(stepNode) && !seen.has(stepNode.id)) {
      seen.add(stepNode.id);
      weakNodes.push(stepNode);
    }
  }
  const nextNode = weakNodes[0];

  return (
    <article
      className={`kp-path${isStandard ? '' : ' kp-path--alt'}${path.recommended ? ' kp-path--rec' : ''}`}
      aria-label={`学习路径：${path.title}`}
    >
      <div className="kp-path-top">
        <div className="kp-path-tags">
          <Badge tone={isStandard ? 'pine' : 'amber'} dot>
            {isStandard ? '标准路径' : '替代路径'}
          </Badge>
          {path.recommended && (
            <span className="kp-path-rec">
              <Star size={12} fill="currentColor" aria-hidden="true" />
              推荐
            </span>
          )}
          {minutes && (
            <span className="kp-path-minutes">
              <Clock3 size={13} />
              {minutes}
            </span>
          )}
          <span className="kp-path-stepcount">{path.steps.length} 步</span>
        </div>
        <div className="kp-path-actions">
          <button
            type="button"
            className="icon-btn is-bordered kp-icon-btn"
            onClick={onEdit}
            aria-label={`编辑学习路径「${path.title}」`}
            title="编辑路径"
          >
            <PencilLine size={15} />
          </button>
          <button
            type="button"
            className="icon-btn is-bordered is-danger kp-icon-btn"
            onClick={onDelete}
            aria-label={`删除学习路径「${path.title}」`}
            title="删除路径"
          >
            <Trash2 size={15} />
          </button>
        </div>
      </div>

      <h3 className="kp-path-title serif">{path.title}</h3>
      {path.description && <p className="kp-path-desc">{path.description}</p>}

      <ol className="kp-steps">
        {path.steps.map((step, index) => {
          const stepNode = step.nodeId ? getNodeById(kb, step.nodeId) : undefined;
          const stepDomain = stepNode ? kb.domains.find((d) => d.id === stepNode.domainId) : undefined;
          const stepState = stepNode ? learningState(stepNode) : null;
          return (
            <li className="kp-step" key={`${step.nodeId ?? 'action'}-${index}`}>
              <div className="kp-step-rail" aria-hidden="true">
                <span className="kp-step-num serif">{index + 1}</span>
                {index < path.steps.length - 1 && <span className="kp-step-line" />}
              </div>
              <div className="kp-step-body">
                <div className="kp-step-head">
                  <span className={`kp-step-title${step.title ? '' : ' is-placeholder'}`}>
                    {step.title || `第 ${index + 1} 步`}
                  </span>
                  {stepNode && stepState ? (
                    <Link
                      to={`/knowledge/${stepNode.id}`}
                      className="kp-step-node"
                      title={`打开知识「${stepNode.name}」`}
                    >
                      <DomainDot color={stepDomain?.color} size={7} />
                      <span className="kp-step-node-name">{stepNode.name}</span>
                      <span
                        className={`kp-step-node-state kp-step-node-state--${LEARNING_STATE_META[stepState].tone}`}
                      >
                        {LEARNING_STATE_META[stepState].label}
                      </span>
                      <ArrowUpRight size={12} aria-hidden="true" />
                    </Link>
                  ) : (
                    <span className="kp-step-action">
                      <Feather size={12} aria-hidden="true" />
                      实践动作
                    </span>
                  )}
                </div>
                {step.detail && <p className="kp-step-detail">{step.detail}</p>}
              </div>
            </li>
          );
        })}
      </ol>

      {(weakNodes.length > 0 || hasNodeSteps) && (
        <div className="kp-path-foot">
          <div className={`kp-path-weak${weakNodes.length > 0 ? '' : ' is-ok'}`}>
            {weakNodes.length > 0 ? (
              <>
                <CircleAlert size={14} aria-hidden="true" />
                <span>
                  路径中还没稳握：
                  {weakNodes.map((weakNode, index) => (
                    <span key={weakNode.id}>
                      {index > 0 && '、'}
                      <Link to={`/knowledge/${weakNode.id}`} className="kp-path-weak-link">
                        {weakNode.name}
                      </Link>
                    </span>
                  ))}
                </span>
              </>
            ) : (
              <>
                <CircleCheck size={14} aria-hidden="true" />
                <span>路径中的知识都已具备基础，可以按顺序走一遍。</span>
              </>
            )}
          </div>
          {nextNode ? (
            <button
              type="button"
              className="btn btn-primary btn-sm kp-path-go"
              onClick={() => navigate(`/knowledge/${nextNode.id}`)}
            >
              去学下一站：{nextNode.name}
              <ArrowRight size={13} />
            </button>
          ) : hasNodeSteps ? (
            <button
              type="button"
              className="btn btn-soft btn-sm kp-path-go"
              onClick={() => navigate('/review')}
            >
              <Clock3 size={13} />
              去复习巩固
            </button>
          ) : null}
        </div>
      )}
    </article>
  );
}

/* ------------------------------- 页面 ------------------------------- */

export function KnowledgePage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const kb = useAppStore((s) => s.kb);
  const deleteNode = useAppStore((s) => s.deleteNode);
  const updateNode = useAppStore((s) => s.updateNode);
  const updateNodeMastery = useAppStore((s) => s.updateNodeMastery);
  const promotePending = useAppStore((s) => s.promotePending);
  const resolveCorrection = useAppStore((s) => s.resolveCorrection);
  const removeDependency = useAppStore((s) => s.removeDependency);
  const removePath = useAppStore((s) => s.removePath);
  const toast = useAppStore((s) => s.toast);

  const node = useMemo(() => kb.nodes.find((n) => n.id === id), [kb.nodes, id]);

  /* ----------------------------- 本地状态 ----------------------------- */
  const [editOpen, setEditOpen] = useState(false);
  const [depModal, setDepModal] = useState<{ mode: 'create' | 'edit'; edge?: DependencyEdge } | null>(null);
  const [pathModal, setPathModal] = useState<{ mode: 'create' | 'edit'; path?: LearningPath } | null>(null);
  const [correctionOpen, setCorrectionOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [promoteOpen, setPromoteOpen] = useState(false);
  const [depToDelete, setDepToDelete] = useState<{ edge: DependencyEdge; fromName: string } | null>(null);
  const [pathToDelete, setPathToDelete] = useState<LearningPath | null>(null);
  const [showAllHistory, setShowAllHistory] = useState(false);

  /* ----------------------------- 派生数据 ----------------------------- */
  const domain = node ? getNodeDomain(kb, node) : undefined;
  const prereqs = useMemo(() => (node ? getPrerequisites(kb, node.id) : []), [kb, node]);
  const weakPrereqIds = useMemo(
    () => new Set(node ? getWeakPrerequisites(kb, node.id).map((item) => item.node.id) : []),
    [kb, node],
  );
  const dependents = useMemo(() => (node ? getDependents(kb, node.id) : []), [kb, node]);
  const paths = useMemo(() => (node ? getPathsForTarget(kb, node.id) : []), [kb, node]);
  const corrections = useMemo(
    () => (node ? kb.corrections.filter((c) => c.nodeId === node.id) : []),
    [kb.corrections, node],
  );
  const openCorrections = useMemo(() => corrections.filter((c) => c.status === 'open'), [corrections]);
  const resolvedCorrections = useMemo(
    () => corrections.filter((c) => c.status === 'resolved'),
    [corrections],
  );
  const siblingNodes = useMemo(
    () => (node ? kb.nodes.filter((n) => n.id !== node.id && n.domainId === node.domainId) : []),
    [kb.nodes, node],
  );

  if (!node) {
    return (
      <div className="page kp-page">
        <div className="card kp-notfound">
          <EmptyState
            icon={<FileQuestion size={24} />}
            title="没有找到这条知识"
            description="它可能已被删除，或者链接不太完整。回到知识库，看看版图里还有哪些知识。"
            action={
              <div className="lib-empty-actions">
                <Link to="/library" className="btn btn-primary">
                  <ArrowLeft size={15} />
                  返回知识库
                </Link>
                <Link to="/graph" className="btn btn-secondary">
                  <MapIcon size={15} />
                  打开知识地图
                </Link>
              </div>
            }
          />
        </div>
      </div>
    );
  }

  /* ----------------------------- 当前节点信息 ----------------------------- */
  const state = learningState(node);
  const pending = node.stage === 'pending_stable';
  const domainHex = domainColorHex(domain?.color);
  const domainSoft = domainColorSoft(domain?.color);
  const weakPrereqCount = weakPrereqIds.size;
  const sourceLabels = Array.from(
    new Set(node.sources.map((source) => SOURCE_KIND_META[source.kind]?.label ?? source.kind)),
  );
  const sourcesSummary = sourceLabels.length > 0 ? sourceLabels.join(' / ') : '暂未记录';
  const showDisputeBanner = node.confirmation === 'disputed' || openCorrections.length > 0;
  const canReport = node.confirmation !== 'disputed' && openCorrections.length === 0;

  const summaryText = (node.summary ?? '').trim();
  const plainText = (node.plainSummary ?? '').trim();
  const showPlain = Boolean(plainText) && plainText !== summaryText;
  const summaryPlaceholder = '还没有填写简介，点击右上角「编辑」补充这条知识的说明。';

  const historyAll = [...node.history].reverse();
  const visibleHistory = showAllHistory ? historyAll : historyAll.slice(0, 3);

  /* ----------------------------- 动作 ----------------------------- */
  const handleKeyword = (keyword: string) => {
    const found = findNodeByName(kb, keyword);
    if (found) {
      if (found.id === node.id) {
        toast(`「${keyword}」就是当前这条知识`, 'info');
      } else {
        navigate(`/knowledge/${found.id}`);
      }
      return;
    }
    toast('这个关键词还没有独立条目，可以在学习问答里展开它', 'info');
  };

  const handleMastery = (next: MasteryLevel) => {
    if (next === node.mastery) return;
    updateNodeMastery(node.id, next, { reschedule: true });
    if (pending) {
      toast(`已更新掌握程度为「${MASTERY_META[next].label}」，转为正式知识后会按它安排复习`);
    } else if (next === 'unseen') {
      toast('已标记为「未接触」，不再安排复习', 'info');
    } else {
      toast(`已更新掌握程度为「${MASTERY_META[next].label}」，并按新程度重新安排复习`);
    }
  };

  const handlePromote = () => {
    promotePending(node.id);
    setPromoteOpen(false);
    toast(`「${node.name}」已转入正式知识库，并安排了第一次复习`);
  };

  const handleDelete = () => {
    const name = node.name;
    deleteNode(node.id);
    setDeleteOpen(false);
    toast(`已删除「${name}」`);
    navigate('/library');
  };

  const handleResolve = (correction: Correction) => {
    resolveCorrection(correction.id);
  };

  const handleResolveStale = () => {
    updateNode(node.id, { confirmation: 'human_confirmed' });
    toast('已核对，恢复为「已确认」');
  };

  const confirmRemoveDep = () => {
    if (!depToDelete) return;
    removeDependency(depToDelete.edge.id);
    toast(`已移除前置依赖「${depToDelete.fromName}」`);
    setDepToDelete(null);
  };

  const confirmRemovePath = () => {
    if (!pathToDelete) return;
    removePath(pathToDelete.id);
    toast(`已删除学习路径「${pathToDelete.title}」`);
    setPathToDelete(null);
  };

  return (
    <div className="page kp-page">
      {/* 面包屑 */}
      <nav className="kp-crumbs" aria-label="面包屑">
        <Link to="/library" className="kp-crumb">
          <ArrowLeft size={13} />
          知识库
        </Link>
        <ChevronRight size={13} className="kp-crumb-sep" aria-hidden="true" />
        <Link to={domain ? `/graph?domain=${domain.id}` : '/graph'} className="kp-crumb">
          {domain?.name ?? '未归类'}
        </Link>
        <ChevronRight size={13} className="kp-crumb-sep" aria-hidden="true" />
        <span className="kp-crumb kp-crumb--current" aria-current="page">
          {node.name}
        </span>
      </nav>

      {/* 头部 */}
      <header
        className="kp-hero"
        style={{ '--kp-domain': domainHex, '--kp-domain-soft': domainSoft } as CSSProperties}
      >
        <span className="kp-hero-wash" aria-hidden="true" />
        <div className="kp-hero-main">
          <div className="eyebrow kp-hero-eyebrow">
            <DomainDot color={domain?.color} size={7} />
            {domain?.name ?? '未归类'}
          </div>
          <h1 className="kp-title serif">{node.name}</h1>
          {node.aliases.length > 0 && (
            <p className="kp-aliases">
              <span className="kp-aliases-k">又名</span>
              {node.aliases.join(' · ')}
            </p>
          )}
          <div className="kp-badges">
            <LearningStateBadge node={node} />
            {pending ? (
              <Badge tone="amber" dot title="跳级得到的通俗理解，尚未转为正式知识">
                尚未转正
              </Badge>
            ) : (
              <ConfirmationBadge level={node.confirmation} stage={node.stage} />
            )}
            <MasteryBadge mastery={node.mastery} prefix />
          </div>
          <div className="kp-meta">
            <span className="kp-meta-item">
              <Clock3 size={13} aria-hidden="true" />
              更新于 {formatDateTime(node.updatedAt)}
            </span>
            <span className="kp-meta-item">
              <History size={13} aria-hidden="true" />
              版本 v{node.version}
            </span>
            <span className="kp-meta-item">
              <Layers size={13} aria-hidden="true" />
              来源 · {sourcesSummary}
            </span>
          </div>
        </div>
        <div className="kp-hero-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => navigate(`/graph?focus=${node.id}`)}
          >
            <MapIcon size={15} />
            在知识地图中查看
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => setEditOpen(true)}>
            <PencilLine size={15} />
            编辑
          </button>
          <button
            type="button"
            className="btn btn-ghost kp-btn-danger"
            onClick={() => setDeleteOpen(true)}
          >
            <Trash2 size={15} />
            删除
          </button>
        </div>
      </header>

      {/* 待稳定提示 */}
      {pending && (
        <section className="kp-banner kp-banner--amber" aria-label="待稳定提示">
          <span className="kp-banner-icon" aria-hidden="true">
            <Hourglass size={18} />
          </span>
          <div className="kp-banner-main">
            <h2 className="kp-banner-title serif">这条知识还处于「待稳定」状态</h2>
            <p className="kp-banner-text">
              {node.pendingReason ||
                '它来自一次跳级得到的通俗理解，还没有进入正式知识库，也尚未安排复习。'}
            </p>
            <p className="kp-banner-sub">
              它已保存在「待巩固」里：不计入正式知识，也不会出现在复习题中。确认已理解后可以把它转为正式知识——转正后掌握程度不低于「能复述」，并安排第一次复习。
            </p>
            <div className="kp-banner-actions">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => navigate('/pending')}>
                去待巩固
                <ArrowRight size={13} />
              </button>
              <button type="button" className="btn btn-ochre btn-sm" onClick={() => setPromoteOpen(true)}>
                <CircleCheck size={14} />
                确认已理解，转为正式知识
              </button>
            </div>
          </div>
        </section>
      )}

      {/* 争议提示 */}
      {showDisputeBanner && (
        <section className="kp-banner kp-banner--rose" aria-label="纠错提醒">
          <span className="kp-banner-icon" aria-hidden="true">
            <ShieldAlert size={18} />
          </span>
          <div className="kp-banner-main">
            <h2 className="kp-banner-title serif">这条内容收到了纠错反馈，正在等待核对</h2>
            <p className="kp-banner-text">
              先对照下面的反馈核对内容；确认无误后恢复为已确认状态。如果内容确实需要修改，可以先用右上角的「编辑」改好，再回来恢复。
            </p>
            {openCorrections.length > 0 ? (
              <ul className="kp-corr-list">
                {openCorrections.map((correction) => (
                  <li className="kp-corr" key={correction.id}>
                    <div className="kp-corr-head">
                      <Badge tone="rose">{CORRECTION_KIND_META[correction.kind]?.label ?? '其他'}</Badge>
                      <span className="kp-corr-date">{formatDateTime(correction.createdAt)}</span>
                      <span className="kp-corr-status">待核对</span>
                    </div>
                    <p className="kp-corr-note">
                      {correction.note?.trim() ? correction.note : '（提交时没有填写补充说明）'}
                    </p>
                    <div className="kp-corr-actions">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => handleResolve(correction)}
                      >
                        <CircleCheck size={14} />
                        已核对，恢复
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="kp-banner-actions">
                <button type="button" className="btn btn-secondary btn-sm" onClick={handleResolveStale}>
                  <CircleCheck size={14} />
                  已核对，恢复为已确认
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      <div className="kp-grid">
        {/* ---------------------------- 主栏 ---------------------------- */}
        <div className="kp-main">
          {/* 知识简介 */}
          <section className="kp-card card" aria-labelledby="kp-about-title">
            <div className="kp-card-head">
              <div>
                <div className="kp-card-kicker mono">ABOUT</div>
                <h2 className="kp-card-title serif" id="kp-about-title">
                  知识简介
                </h2>
              </div>
              {pending && (
                <span className="kp-card-side-note">
                  <Hourglass size={13} aria-hidden="true" />
                  先读通俗版，转正后再按正式内容复习
                </span>
              )}
            </div>
            <div className="kp-card-body">
              {node.preface && <p className="kp-preface serif">「{node.preface}」</p>}

              {pending && showPlain ? (
                <>
                  <div className="kp-plain kp-plain--pending">
                    <div className="kp-plain-label">
                      <Hourglass size={13} aria-hidden="true" />
                      通俗版理解（待稳定）
                    </div>
                    <MarkdownView
                      text={plainText}
                      onKeyword={handleKeyword}
                      className="kp-markdown"
                    />
                    <p className="kp-plain-note">
                      这是为了跨过跳级门槛先给出的通俗解释；转正后，它会成为正式内容的一部分。
                    </p>
                  </div>
                  {summaryText && (
                    <>
                      <div className="kp-section-sub">更完整的解释</div>
                      <MarkdownView
                        text={summaryText}
                        onKeyword={handleKeyword}
                        className="kp-markdown"
                      />
                    </>
                  )}
                </>
              ) : (
                <MarkdownView
                  text={summaryText || (plainText || summaryPlaceholder)}
                  onKeyword={handleKeyword}
                  className="kp-markdown"
                />
              )}

              {!pending && showPlain && (
                <details className="kp-plain-details">
                  <summary>
                    <span className="kp-plain-summary-label">
                      <Lightbulb size={14} aria-hidden="true" />
                      换一种说法 · 通俗版理解
                    </span>
                    <ChevronDown size={14} className="kp-plain-chevron" aria-hidden="true" />
                  </summary>
                  <div className="kp-plain-details-body">
                    <MarkdownView text={plainText} onKeyword={handleKeyword} className="kp-markdown" />
                  </div>
                </details>
              )}

              {(node.keywords.length > 0 || node.tags.length > 0) && (
                <div className="kp-taxonomy">
                  {node.keywords.length > 0 && (
                    <div className="kp-tax-row">
                      <span className="kp-tax-label">关键词</span>
                      <div className="kp-tax-tags">
                        {node.keywords.map((keyword) => (
                          <span className="tag kp-kw-tag" key={keyword}>
                            {keyword}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  {node.tags.length > 0 && (
                    <div className="kp-tax-row">
                      <span className="kp-tax-label">标签</span>
                      <div className="kp-tax-tags">
                        {node.tags.map((tag) => (
                          <span className="tag" key={tag}>
                            {tag}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* 前置知识 */}
          <section className="kp-card card" aria-labelledby="kp-prereq-title">
            <div className="kp-card-head">
              <div>
                <div className="kp-card-kicker mono">PREREQUISITES</div>
                <h2 className="kp-card-title serif" id="kp-prereq-title">
                  前置知识
                  <span className="kp-count">{prereqs.length}</span>
                </h2>
              </div>
              <button
                type="button"
                className="btn btn-soft btn-sm"
                onClick={() => setDepModal({ mode: 'create' })}
              >
                <Plus size={14} />
                添加前置
              </button>
            </div>
            <div className="kp-card-body">
              <p className="kp-card-lead">
                先学什么、再学什么——这些依赖决定学习路径与跳级提示。
                {weakPrereqCount > 0 && (
                  <span className="kp-card-lead-warn">
                    <CircleAlert size={13} aria-hidden="true" />
                    其中 {weakPrereqCount} 条还没稳握。
                  </span>
                )}
              </p>

              {prereqs.length === 0 ? (
                <div className="kp-empty-inline">
                  <span className="kp-empty-inline-icon" aria-hidden="true">
                    <Link2 size={18} />
                  </span>
                  <div className="kp-empty-inline-text">
                    <strong>还没有记录前置知识</strong>
                    <span>为它补上一条前置，学习路径和跳级提示会更准确。</span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setDepModal({ mode: 'create' })}
                  >
                    <Plus size={14} />
                    添加前置知识
                  </button>
                </div>
              ) : (
                <ul className="kp-deps">
                  {prereqs.map(({ edge, node: prereq }) => {
                    const weak = weakPrereqIds.has(prereq.id);
                    const hint = depStatusHint(prereq, edge, weak);
                    return (
                      <li key={edge.id} className={`kp-dep${weak ? ' kp-dep--weak' : ''}`}>
                        <div className="kp-dep-main">
                          <div className="kp-dep-top">
                            <Link to={`/knowledge/${prereq.id}`} className="kp-dep-name serif">
                              {prereq.name}
                              <ArrowUpRight size={13} aria-hidden="true" />
                            </Link>
                            <DepTypeBadge
                              type={edge.type}
                              strength={edge.strength}
                              skippable={edge.skippable}
                            />
                            {prereq.stage === 'pending_stable' ? (
                              <Badge tone="amber" dot>
                                待稳定
                              </Badge>
                            ) : (
                              <MasteryBadge mastery={prereq.mastery} />
                            )}
                          </div>
                          {edge.note && <p className="kp-dep-note">{edge.note}</p>}
                          <div className={`kp-dep-hint${hint.ok ? ' kp-dep-hint--ok' : ' kp-dep-hint--weak'}`}>
                            {hint.ok ? (
                              <CircleCheck size={13} aria-hidden="true" />
                            ) : (
                              <CircleAlert size={13} aria-hidden="true" />
                            )}
                            <span>{hint.text}</span>
                          </div>
                        </div>
                        <div className="kp-dep-actions">
                          <button
                            type="button"
                            className="icon-btn is-bordered kp-row-btn"
                            onClick={() => setDepModal({ mode: 'edit', edge })}
                            aria-label={`编辑前置「${prereq.name}」`}
                            title="编辑前置依赖"
                          >
                            <PencilLine size={15} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn is-bordered is-danger kp-row-btn"
                            onClick={() => setDepToDelete({ edge, fromName: prereq.name })}
                            aria-label={`删除前置「${prereq.name}」`}
                            title="移除前置依赖"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}

              <p className="kp-card-footnote">
                <Info size={13} aria-hidden="true" />
                「可跳过」的前置不会拦住你，但跳级学习时仍会给出提示；这些依赖决定学习路径与跳级提示。
              </p>
            </div>
          </section>

          {/* 学习路径 */}
          <section className="kp-card card" aria-labelledby="kp-paths-title">
            <div className="kp-card-head">
              <div>
                <div className="kp-card-kicker mono">LEARNING PATHS</div>
                <h2 className="kp-card-title serif" id="kp-paths-title">
                  学习路径
                  <span className="kp-count">{paths.length}</span>
                </h2>
              </div>
              <button
                type="button"
                className="btn btn-soft btn-sm"
                onClick={() => setPathModal({ mode: 'create' })}
              >
                <Plus size={14} />
                添加路径
              </button>
            </div>
            <div className="kp-card-body">
              <p className="kp-card-lead">
                同一目标可以有标准路线，也可以有绕行的替代路线；把步骤排好，学习时就知道下一站在哪。
              </p>
              {paths.length === 0 ? (
                <div className="kp-empty-inline">
                  <span className="kp-empty-inline-icon" aria-hidden="true">
                    <Route size={18} />
                  </span>
                  <div className="kp-empty-inline-text">
                    <strong>还没有学习路径</strong>
                    <span>从起点到这条知识，整理一条属于你的路线吧。</span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setPathModal({ mode: 'create' })}
                  >
                    <Plus size={14} />
                    添加学习路径
                  </button>
                </div>
              ) : (
                <div className="kp-paths">
                  {paths.map((path) => (
                    <PathCard
                      key={path.id}
                      path={path}
                      kb={kb}
                      onEdit={() => setPathModal({ mode: 'edit', path })}
                      onDelete={() => setPathToDelete(path)}
                    />
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* 来源与确认 */}
          <section className="kp-card card" aria-labelledby="kp-source-title">
            <div className="kp-card-head">
              <div>
                <div className="kp-card-kicker mono">SOURCES &amp; CONFIRMATION</div>
                <h2 className="kp-card-title serif" id="kp-source-title">
                  来源与确认
                </h2>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setCorrectionOpen(true)}
                disabled={!canReport}
                title={
                  canReport
                    ? '发现内容问题？反馈给我们'
                    : '已有待核对的纠错反馈，请先核对上面的反馈'
                }
              >
                <Flag size={14} />
                报告内容问题
              </button>
            </div>
            <div className="kp-card-body">
              <div className="kp-sources">
                {node.sources.length === 0 ? (
                  <p className="kp-muted-line">暂无来源记录。</p>
                ) : (
                  node.sources.map((source, index) => {
                    const meta = SOURCE_KIND_META[source.kind];
                    return (
                      <div className="kp-source" key={`${source.kind}-${index}`}>
                        <span className={`kp-source-kind kp-source-kind--${source.kind}`}>
                          {meta?.label ?? source.kind}
                        </span>
                        <div className="kp-source-main">
                          <div className="kp-source-label">
                            {source.url ? (
                              <a
                                href={source.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="link"
                              >
                                {source.label}
                              </a>
                            ) : (
                              source.label
                            )}
                          </div>
                          {source.note && <p className="kp-source-note">{source.note}</p>}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="kp-facts">
                <div className="kp-fact">
                  <span className="kp-fact-k">当前版本</span>
                  <span className="kp-fact-v mono">v{node.version}</span>
                </div>
                <div className="kp-fact">
                  <span className="kp-fact-k">确认状态</span>
                  <span className="kp-fact-v">
                    {pending ? (
                      <Badge tone="amber" dot>
                        待稳定 · 未转正
                      </Badge>
                    ) : (
                      <ConfirmationBadge level={node.confirmation} stage={node.stage} />
                    )}
                  </span>
                </div>
                <div className="kp-fact">
                  <span className="kp-fact-k">最近更新</span>
                  <span className="kp-fact-v">{formatDateTime(node.updatedAt)}</span>
                </div>
                <div className="kp-fact">
                  <span className="kp-fact-k">首次收录</span>
                  <span className="kp-fact-v">{formatDate(node.createdAt)}</span>
                </div>
              </div>

              <div className="kp-history">
                <div className="kp-history-head">
                  <h3 className="kp-subtitle serif">
                    <History size={15} aria-hidden="true" />
                    版本记录
                  </h3>
                  <span className="kp-history-count">共 {node.history.length} 条</span>
                </div>
                {historyAll.length === 0 ? (
                  <p className="kp-muted-line">还没有版本记录。</p>
                ) : (
                  <ol className="kp-timeline">
                    {visibleHistory.map((entry) => (
                      <li className="kp-timeline-item" key={`${entry.version}-${entry.at}`}>
                        <span className="kp-timeline-dot" aria-hidden="true" />
                        <div className="kp-timeline-main">
                          <div className="kp-timeline-top">
                            <span className="kp-timeline-version mono">v{entry.version}</span>
                            <span className="kp-timeline-summary">{entry.summary}</span>
                          </div>
                          <div className="kp-timeline-meta">
                            {HISTORY_BY_LABEL[entry.by] ?? entry.by} · {formatDateTime(entry.at)}
                          </div>
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
                {historyAll.length > 3 && (
                  <button
                    type="button"
                    className="link-btn kp-history-toggle"
                    onClick={() => setShowAllHistory((value) => !value)}
                    aria-expanded={showAllHistory}
                  >
                    {showAllHistory ? '收起较早的记录' : `展开全部 ${historyAll.length} 条记录`}
                    <ChevronDown
                      size={13}
                      className={showAllHistory ? 'kp-rotate' : ''}
                      aria-hidden="true"
                    />
                  </button>
                )}
              </div>

              {resolvedCorrections.length > 0 && (
                <details className="kp-plain-details kp-corr-history">
                  <summary>
                    <span className="kp-plain-summary-label">
                      <ShieldAlert size={14} aria-hidden="true" />
                      已处理的纠错记录（{resolvedCorrections.length}）
                    </span>
                    <ChevronDown size={14} className="kp-plain-chevron" aria-hidden="true" />
                  </summary>
                  <div className="kp-plain-details-body">
                    <ul className="kp-corr-list kp-corr-list--resolved">
                      {resolvedCorrections.map((correction) => (
                        <li className="kp-corr kp-corr--resolved" key={correction.id}>
                          <div className="kp-corr-head">
                            <Badge tone="muted">
                              {CORRECTION_KIND_META[correction.kind]?.label ?? '其他'}
                            </Badge>
                            <span className="kp-corr-date">{formatDateTime(correction.createdAt)}</span>
                            <span className="kp-corr-status kp-corr-status--done">
                              <CircleCheck size={12} aria-hidden="true" />
                              已核对
                            </span>
                          </div>
                          <p className="kp-corr-note">
                            {correction.note?.trim() ? correction.note : '（未填写补充说明）'}
                          </p>
                        </li>
                      ))}
                    </ul>
                  </div>
                </details>
              )}
            </div>
          </section>
        </div>

        {/* ---------------------------- 侧栏 ---------------------------- */}
        <aside className="kp-aside" aria-label="知识侧栏">
          {/* 掌握程度 */}
          <section className="kp-card kp-side-card card" aria-labelledby="kp-mastery-title">
            <div className="kp-card-head">
              <div>
                <div className="kp-card-kicker mono">MASTERY</div>
                <h2 className="kp-card-title serif" id="kp-mastery-title">
                  掌握程度
                </h2>
              </div>
              {pending ? (
                <Badge tone="amber" dot>
                  待稳定
                </Badge>
              ) : (
                <LearningStateBadge node={node} />
              )}
            </div>
            <div className="kp-card-body">
              <div className="kp-mastery-now">
                <span className="kp-mastery-current serif">{MASTERY_META[node.mastery].label}</span>
                <p className="kp-mastery-desc">{MASTERY_META[node.mastery].description}。</p>
              </div>
              <div className="kp-mastery-grid" role="group" aria-label="调整掌握程度">
                {MASTERY_ORDER.map((level, rank) => {
                  const active = node.mastery === level;
                  return (
                    <button
                      key={level}
                      type="button"
                      className={`kp-mastery-btn${active ? ' is-active' : ''}`}
                      onClick={() => handleMastery(level)}
                      aria-pressed={active}
                      title={MASTERY_META[level].description}
                    >
                      <span className={`kp-mastery-pip kp-mastery-pip--${rank}`} aria-hidden="true" />
                      <span className="kp-mastery-btn-label">{MASTERY_META[level].label}</span>
                      {active && <Check size={13} className="kp-mastery-check" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
              <p className="kp-side-hint">
                <Info size={13} aria-hidden="true" />
                {pending
                  ? '这条知识还在待稳定，转正后才会按这里的掌握程度安排复习。'
                  : node.mastery === 'unseen'
                    ? '标记为「未接触」时不会安排复习；选一个更高的程度就会开始安排。'
                    : '调整掌握程度后，会按新程度重新安排下一次复习。'}
              </p>

              {pending ? (
                <div className="kp-side-cta">
                  <button
                    type="button"
                    className="btn btn-ochre btn-block"
                    onClick={() => setPromoteOpen(true)}
                  >
                    <CircleCheck size={15} />
                    确认已理解，转入正式知识库
                  </button>
                  <span className="kp-side-cta-note">
                    转正后掌握程度至少为「能复述」，并安排第一次复习。
                  </span>
                </div>
              ) : state === 'due' ? (
                <div className="kp-side-cta">
                  <button
                    type="button"
                    className="btn btn-primary btn-block"
                    onClick={() => navigate('/review')}
                  >
                    <Clock3 size={15} />
                    去复习
                    <ArrowRight size={14} />
                  </button>
                  <span className="kp-side-cta-note">今天到期：{formatDue(node.review.dueAt)}</span>
                </div>
              ) : null}
            </div>
          </section>

          {/* 后继知识 */}
          <section className="kp-card kp-side-card card" aria-labelledby="kp-next-title">
            <div className="kp-card-head">
              <div>
                <div className="kp-card-kicker mono">UNLOCKS</div>
                <h2 className="kp-card-title serif" id="kp-next-title">
                  后继知识
                  <span className="kp-count">{dependents.length}</span>
                </h2>
              </div>
            </div>
            <div className="kp-card-body">
              {dependents.length === 0 ? (
                <p className="kp-muted-line">还没有知识把它作为前置，它是这条脉络的「叶子」。</p>
              ) : (
                <ul className="kp-dependents">
                  {dependents.map(({ edge, node: dependent }) => {
                    const dependentState = learningState(dependent);
                    return (
                      <li key={edge.id}>
                        <Link to={`/knowledge/${dependent.id}`} className="kp-dependent">
                          <span className="kp-dependent-main">
                            <span className="kp-dependent-name serif">{dependent.name}</span>
                            <span className="kp-dependent-meta">
                              <DepTypeBadge type={edge.type} strength={edge.strength} compact />
                              {edge.skippable && <span className="kp-dependent-skip">可跳过</span>}
                            </span>
                          </span>
                          {dependent.stage === 'pending_stable' ? (
                            <Badge tone="amber">待稳定</Badge>
                          ) : (
                            <span
                              className={`kp-sibling-state kp-sibling-state--${LEARNING_STATE_META[dependentState].tone}`}
                            >
                              {LEARNING_STATE_META[dependentState].label}
                            </span>
                          )}
                          <ChevronRight size={13} className="kp-sibling-arrow" aria-hidden="true" />
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
              <p className="kp-side-hint">
                <Info size={13} aria-hidden="true" />
                后继知识会用到这条知识；把它学扎实，后面的条目会更容易。
              </p>
            </div>
          </section>

          {/* 所属领域 */}
          <section className="kp-card kp-side-card card" aria-labelledby="kp-domain-title">
            <div className="kp-card-head">
              <div>
                <div className="kp-card-kicker mono">DOMAIN</div>
                <h2 className="kp-card-title serif" id="kp-domain-title">
                  所属领域
                </h2>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm kp-side-edit"
                onClick={() => setEditOpen(true)}
                title="在编辑知识时调整所属领域"
              >
                <PencilLine size={13} />
                调整
              </button>
            </div>
            <div className="kp-card-body">
              <div
                className="kp-domain-now"
                style={{ '--kp-domain': domainHex, '--kp-domain-soft': domainSoft } as CSSProperties}
              >
                <div className="kp-domain-now-top">
                  <span className="kp-domain-chip">
                    <DomainDot color={domain?.color} size={9} />
                    <span className="serif">{domain?.name ?? '未归类'}</span>
                  </span>
                  <span className="kp-domain-total">
                    {domain
                      ? `领域内共 ${kb.nodes.filter((n) => n.domainId === domain.id).length} 条知识`
                      : '尚未归入任何领域'}
                  </span>
                </div>
                {domain?.description && <p className="kp-domain-desc">{domain.description}</p>}
              </div>

              <div className="kp-siblings">
                <div className="kp-siblings-title">
                  同领域知识
                  <span>{siblingNodes.length}</span>
                </div>
                {siblingNodes.length === 0 ? (
                  <p className="kp-muted-line">这个领域暂时只有这一条知识。</p>
                ) : (
                  <ul className="kp-sibling-list">
                    {siblingNodes.map((sibling) => {
                      const siblingState = learningState(sibling);
                      return (
                        <li key={sibling.id}>
                          <Link to={`/knowledge/${sibling.id}`} className="kp-sibling">
                            <span className="kp-sibling-main">
                              <DomainDot color={domain?.color} size={6} />
                              <span className="kp-sibling-name">{sibling.name}</span>
                            </span>
                            <span
                              className={`kp-sibling-state kp-sibling-state--${LEARNING_STATE_META[siblingState].tone}`}
                            >
                              {LEARNING_STATE_META[siblingState].label}
                            </span>
                            <ChevronRight size={13} className="kp-sibling-arrow" aria-hidden="true" />
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          </section>

          {/* 学习数据 */}
          <section className="kp-card kp-side-card card" aria-labelledby="kp-data-title">
            <div className="kp-card-head">
              <div>
                <div className="kp-card-kicker mono">STUDY DATA</div>
                <h2 className="kp-card-title serif" id="kp-data-title">
                  学习数据
                </h2>
              </div>
            </div>
            <div className="kp-card-body">
              <dl className="kp-data">
                <div className="kp-data-row">
                  <dt>学习状态</dt>
                  <dd>
                    <LearningStateBadge node={node} />
                  </dd>
                </div>
                <div className="kp-data-row">
                  <dt>掌握程度</dt>
                  <dd>{MASTERY_META[node.mastery].label}</dd>
                </div>
                <div className="kp-data-row">
                  <dt>下次复习</dt>
                  <dd className={!pending && state === 'due' ? 'is-due' : ''}>
                    {pending ? '转正后安排' : formatDue(node.review.dueAt)}
                  </dd>
                </div>
                <div className="kp-data-row">
                  <dt>上次复习</dt>
                  <dd>
                    {node.review.lastReviewedAt
                      ? formatDate(node.review.lastReviewedAt)
                      : '还没有复习记录'}
                  </dd>
                </div>
                <div className="kp-data-row">
                  <dt>复习节奏</dt>
                  <dd>
                    {pending
                      ? '暂不参与复习'
                      : node.mastery === 'unseen'
                        ? '尚未开始'
                        : `间隔 ${node.review.intervalDays} 天 · 已复习 ${node.review.reps} 次`}
                  </dd>
                </div>
                <div className="kp-data-row">
                  <dt>前置 / 后继</dt>
                  <dd>
                    {prereqs.length} 条前置 · {dependents.length} 条后继
                  </dd>
                </div>
                <div className="kp-data-row">
                  <dt>来源</dt>
                  <dd>{sourcesSummary}</dd>
                </div>
                <div className="kp-data-row">
                  <dt>版本</dt>
                  <dd className="mono">v{node.version}</dd>
                </div>
              </dl>

              {pending && (
                <div className="kp-side-pending">
                  <Hourglass size={14} aria-hidden="true" />
                  <span>待稳定内容暂不参与复习，转正后才会进入复习计划。</span>
                </div>
              )}
              {!pending && state === 'due' && (
                <button
                  type="button"
                  className="btn btn-soft btn-sm btn-block kp-data-cta"
                  onClick={() => navigate('/review')}
                >
                  <Clock3 size={14} />
                  去复习，巩固这条知识
                </button>
              )}
            </div>
          </section>
        </aside>
      </div>

      {/* ------------------------------ 弹窗 ------------------------------ */}
      <KnowledgeFormModal
        open={editOpen}
        mode="edit"
        node={node}
        onClose={() => setEditOpen(false)}
        onSaved={(savedId) => {
          setEditOpen(false);
          if (savedId !== node.id) navigate(`/knowledge/${savedId}`);
        }}
      />

      <DependencyModal
        open={depModal !== null}
        mode={depModal?.mode ?? 'create'}
        edge={depModal?.edge}
        target={node}
        onClose={() => setDepModal(null)}
      />

      <PathModal
        open={pathModal !== null}
        mode={pathModal?.mode ?? 'create'}
        path={pathModal?.path}
        target={node}
        onClose={() => setPathModal(null)}
      />

      <CorrectionModal open={correctionOpen} node={node} onClose={() => setCorrectionOpen(false)} />

      <ConfirmDialog
        open={deleteOpen}
        title={`删除「${node.name}」？`}
        description="删除后会一并清理与它相关的前置依赖、学习路径、纠错记录与复习记录，且无法恢复。如果只是暂时不想看到它，可以先保留，或把掌握程度调回「未接触」。"
        confirmLabel="删除知识"
        tone="danger"
        onConfirm={handleDelete}
        onClose={() => setDeleteOpen(false)}
      />

      <ConfirmDialog
        open={promoteOpen}
        title={`把「${node.name}」转为正式知识？`}
        description="转正后，它会进入正式知识库并安排第一次复习；掌握程度不低于「能复述」。之后仍可以随时修改、调整掌握程度或删除它。"
        confirmLabel="确认已理解，转为正式"
        cancelLabel="再想想"
        tone="ochre"
        onConfirm={handlePromote}
        onClose={() => setPromoteOpen(false)}
      />

      <ConfirmDialog
        open={depToDelete !== null}
        title="移除这条前置依赖？"
        description={
          depToDelete
            ? `将移除「${depToDelete.fromName} → ${node.name}」的前置关系，两条知识本身都不会被删除。`
            : ''
        }
        confirmLabel="移除依赖"
        tone="danger"
        onConfirm={confirmRemoveDep}
        onClose={() => setDepToDelete(null)}
      />

      <ConfirmDialog
        open={pathToDelete !== null}
        title="删除这条学习路径？"
        description={
          pathToDelete
            ? `将删除学习路径「${pathToDelete.title}」，其中的步骤与说明会一并移除；不会删除任何知识条目。`
            : ''
        }
        confirmLabel="删除路径"
        tone="danger"
        onConfirm={confirmRemovePath}
        onClose={() => setPathToDelete(null)}
      />
    </div>
  );
}

export default KnowledgePage;
