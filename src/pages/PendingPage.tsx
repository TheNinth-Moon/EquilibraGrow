import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Info,
  Layers,
  Sprout,
} from 'lucide-react';
import { selectPendingStable, useAppStore } from '../store';
import type { KnowledgeNode } from '../types';
import { ConfirmDialog, EmptyState, PageHeader } from '../components/ui';
import { ConfirmationBadge, DepTypeBadge, DomainDot, MasteryBadge } from '../components/badges';
import { MarkdownView } from '../components/MarkdownView';
import { findNodeByName, getNodeDomain, getPrerequisites } from '../lib/graph';
import { formatDate, formatRelative } from '../lib/date';
import { MASTERY_META, MASTERY_ORDER, masteryRank } from '../lib/mastery';
import '../styles/review.css';

export function PendingPage() {
  const navigate = useNavigate();
  const kb = useAppStore((s) => s.kb);
  const toast = useAppStore((s) => s.toast);
  const promotePending = useAppStore((s) => s.promotePending);

  const [promoteTarget, setPromoteTarget] = useState<KnowledgeNode | null>(null);

  const pendingNodes = useMemo(() => selectPendingStable(kb), [kb]);

  const earliest = useMemo(() => {
    if (!pendingNodes.length) return null;
    return pendingNodes.reduce((min, node) => {
      const a = node.pendingSince ?? node.createdAt;
      const b = min.pendingSince ?? min.createdAt;
      return a < b ? node : min;
    }, pendingNodes[0]);
  }, [pendingNodes]);

  const avgLevel = useMemo(() => {
    if (!pendingNodes.length) return null;
    const avg = pendingNodes.reduce((sum, n) => sum + masteryRank(n.mastery), 0) / pendingNodes.length;
    const idx = Math.max(0, Math.min(MASTERY_ORDER.length - 1, Math.round(avg)));
    return MASTERY_ORDER[idx];
  }, [pendingNodes]);

  const handleKeyword = (word: string) => {
    const target = findNodeByName(kb, word);
    if (target) {
      navigate(`/knowledge/${target.id}`);
      return;
    }
    toast(`「${word}」还没有进入知识库，可以通过学习问答继续展开。`, 'info');
  };

  const confirmPromote = () => {
    if (!promoteTarget) return;
    const { id, name } = promoteTarget;
    promotePending(id);
    setPromoteTarget(null);
    toast(`「${name}」已转入正式知识库，并安排了第一次复习。`, 'success');
  };

  return (
    <div className="page pending-page">
      <PageHeader
        eyebrow="PENDING · 待稳定知识"
        title="先把理解养稳"
        subtitle="有些知识是借「通俗版」跳级进来的：先在这里用更浅的方式养稳理解，等你确认或通过诊断，再把它们请进正式知识库。"
      />

      <section className="pending-stats" aria-label="待巩固概览">
        <div className="pending-stat card">
          <div className="pending-stat-icon is-amber">
            <Sprout size={18} />
          </div>
          <div className="pending-stat-body">
            <div className="pending-stat-label">待巩固</div>
            <div className="pending-stat-value">
              <span className="serif">{pendingNodes.length}</span>
              <span className="pending-stat-unit">条</span>
            </div>
            <div className="pending-stat-note">尚未进入正式知识库与复习计划</div>
          </div>
        </div>
        <div className="pending-stat card">
          <div className="pending-stat-icon is-pine">
            <Clock size={18} />
          </div>
          <div className="pending-stat-body">
            <div className="pending-stat-label">最早加入</div>
            <div className="pending-stat-value is-small">
              <span className="serif">
                {earliest ? formatRelative(earliest.pendingSince ?? earliest.createdAt) : '—'}
              </span>
            </div>
            <div className="pending-stat-note">
              {earliest
                ? `「${earliest.name}」· ${formatDate(earliest.pendingSince ?? earliest.createdAt)}`
                : '暂时没有待巩固的知识'}
            </div>
          </div>
        </div>
        <div className="pending-stat card">
          <div className="pending-stat-icon is-blue">
            <Layers size={18} />
          </div>
          <div className="pending-stat-body">
            <div className="pending-stat-label">平均掌握</div>
            <div className="pending-stat-value is-small">
              <span className="serif">{avgLevel ? MASTERY_META[avgLevel].label : '—'}</span>
            </div>
            <div className="pending-stat-note">待巩固知识的平均掌握层级</div>
          </div>
        </div>
      </section>

      {pendingNodes.length === 0 ? (
        <div className="card pending-empty-card">
          <EmptyState
            icon={<Sprout size={24} />}
            title="暂时没有待巩固的知识"
            description={
              <>
                当你在解释页选择「给我通俗版」，跨过较大的知识跨度时，新知识会先以待稳定状态暂存在这里；等你读懂、确认后，再转入正式知识库。
              </>
            }
            action={
              <div className="pending-empty-actions">
                <Link to="/library" className="btn btn-primary">
                  <BookOpen size={15} />
                  去知识库看看
                </Link>
                <Link to="/review" className="btn btn-ghost">
                  去复习今天到期的内容
                  <ArrowRight size={14} />
                </Link>
              </div>
            }
          />
        </div>
      ) : (
        <>
          <div className="pending-list-head">
            <div>
              <div className="section-label">待你确认</div>
              <h2 className="pending-panel-title serif">这些理解还在「养稳」中</h2>
            </div>
            <span className="pending-list-count">
              <Info size={13} />
              点一下通俗版里的关键词，可以顺着已有知识继续走
            </span>
          </div>

          <div className="pending-list">
            {pendingNodes.map((node, index) => {
              const domain = getNodeDomain(kb, node);
              const prereqs = getPrerequisites(kb, node.id);
              const pendingSince = node.pendingSince ?? node.createdAt;
              const plainText = node.plainSummary?.trim() || node.summary;
              return (
                <article
                  className="pending-card card"
                  key={node.id}
                  style={{ animationDelay: `${index * 70}ms` }}
                >
                  <div className="pending-card-top">
                    <div className="pending-card-meta">
                      <span className="pending-card-domain">
                        <DomainDot color={domain?.color} size={8} />
                        {domain?.name ?? '未分组'}
                      </span>
                      <span className="pending-card-since" title={formatDate(pendingSince)}>
                        <Clock size={13} />
                        {formatRelative(pendingSince)}加入
                      </span>
                    </div>
                    <div className="pending-card-badges">
                      <ConfirmationBadge level={node.confirmation} stage={node.stage} />
                      <MasteryBadge mastery={node.mastery} />
                    </div>
                  </div>

                  <h2 className="pending-card-name serif">{node.name}</h2>
                  {node.preface && <p className="pending-card-preface">{node.preface}</p>}

                  {node.pendingReason && (
                    <div className="pending-reason">
                      <div className="pending-reason-icon">
                        <Info size={15} />
                      </div>
                      <div className="pending-reason-body">
                        <div className="pending-reason-label">为什么先放在这里</div>
                        <p>{node.pendingReason}</p>
                      </div>
                    </div>
                  )}

                  <div className="pending-plain">
                    <div className="pending-section-label">
                      <span className="pending-section-label-main">
                        <BookOpen size={14} />
                        通俗版
                      </span>
                      <span className="pending-section-label-hint">先读懂它，再决定要不要转正</span>
                    </div>
                    <div className="pending-plain-body">
                      <MarkdownView text={plainText} onKeyword={handleKeyword} />
                    </div>
                  </div>

                  {prereqs.length > 0 && (
                    <div className="pending-prereqs">
                      <div className="pending-section-label">
                        <span className="pending-section-label-main">
                          <Layers size={14} />
                          它依赖的前置知识
                        </span>
                        <span className="pending-section-label-hint">转正后会正式纳入依赖关系</span>
                      </div>
                      <div className="pending-prereq-list">
                        {prereqs.map(({ node: prereq, edge }) => {
                          const prereqDomain = getNodeDomain(kb, prereq);
                          return (
                            <div className="pending-prereq" key={prereq.id}>
                              <div className="pending-prereq-main">
                                <DomainDot color={prereqDomain?.color} size={7} />
                                {prereq.stage === 'formal' ? (
                                  <Link
                                    to={`/knowledge/${prereq.id}`}
                                    className="pending-prereq-name is-link"
                                    title={`查看「${prereq.name}」`}
                                  >
                                    {prereq.name}
                                    <ChevronRight size={13} />
                                  </Link>
                                ) : (
                                  <span className="pending-prereq-name">{prereq.name}</span>
                                )}
                                <DepTypeBadge type={edge.type} strength={edge.strength} compact />
                              </div>
                              <div className="pending-prereq-state">
                                {prereq.stage === 'pending_stable' ? (
                                  <span className="pending-state-tag is-pending">待稳定</span>
                                ) : prereq.mastery === 'unseen' ? (
                                  <span className="pending-state-tag is-unseen">未接触</span>
                                ) : (
                                  <MasteryBadge mastery={prereq.mastery} />
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <footer className="pending-card-foot">
                    <div className="pending-foot-note">
                      <Sprout size={14} />
                      确认后，会从待巩固移入正式知识库，并安排第一次复习。
                    </div>
                    <div className="pending-actions">
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => navigate(`/review?pending=${encodeURIComponent(node.id)}`)}
                      >
                        <ClipboardCheck size={15} />
                        先做诊断题
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => setPromoteTarget(node)}
                      >
                        <CheckCircle2 size={15} />
                        确认已理解，转为正式知识
                      </button>
                    </div>
                  </footer>
                </article>
              );
            })}
          </div>
        </>
      )}

      <ConfirmDialog
        open={Boolean(promoteTarget)}
        title={promoteTarget ? `将「${promoteTarget.name}」转为正式知识？` : '转为正式知识？'}
        description="转正后这条知识会进入正式知识库，并安排第一次复习。"
        confirmLabel="确认转正"
        cancelLabel="再想想"
        tone="primary"
        onClose={() => setPromoteTarget(null)}
        onConfirm={confirmPromote}
      />
    </div>
  );
}
