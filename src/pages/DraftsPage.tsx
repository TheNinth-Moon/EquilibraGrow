import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Clock3,
  FileText,
  GitBranch,
  Inbox,
  Lightbulb,
  Link2,
  MessageSquareText,
  Route,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { selectPendingDrafts, useAppStore } from '../store';
import type { LearningDraft } from '../types';
import { ConfirmDialog, EmptyState, PageHeader } from '../components/ui';
import { stripKeywordMarkers } from '../components/MarkdownView';
import { formatDate, formatRelative } from '../lib/date';
import '../styles/review.css';

function draftStats(draft: LearningDraft) {
  const newNodes = draft.nodes.filter((n) => n.selected && !n.existingId);
  const updatedNodes = draft.nodes.filter((n) => n.existingId && n.updateExisting);
  const relatedNames = new Set<string>([
    ...draft.touchedNames,
    ...draft.nodes.filter((n) => n.existingId).map((n) => n.name),
  ]);
  return {
    newNodeCount: newNodes.length,
    newNames: newNodes.map((n) => n.name),
    updatedNames: updatedNodes.map((n) => n.name),
    edgeCount: draft.edges.filter((e) => e.selected).length,
    pathCount: draft.paths.filter((p) => p.selected).length,
    relatedCount: relatedNames.size,
  };
}

export function DraftsPage() {
  const kb = useAppStore((s) => s.kb);
  const openDraftModal = useAppStore((s) => s.openDraftModal);
  const rejectDraft = useAppStore((s) => s.rejectDraft);
  const toast = useAppStore((s) => s.toast);

  const [discardTarget, setDiscardTarget] = useState<LearningDraft | null>(null);

  const drafts = useMemo(() => selectPendingDrafts(kb), [kb]);

  const confirmDiscard = () => {
    if (!discardTarget) return;
    const { id, title } = discardTarget;
    rejectDraft(id);
    setDiscardTarget(null);
    toast(`已放弃「${title || '未命名学习小结'}」，其中的内容不会加入知识库。`, 'info');
  };

  return (
    <div className="page drafts-page">
      <PageHeader
        eyebrow="INBOX · 待整理"
        title="还没整理完的学习"
        subtitle="这里是旧版问答留下的待整理小结。新学习流程不再逐轮生成小结，而是在你结束学习时统一整理、确认入库。"
        actions={
          <Link to="/" className="btn btn-secondary">
            <MessageSquareText size={15} />
            去提问
          </Link>
        }
      />

      <div className="drafts-tip">
        <div className="drafts-tip-icon">
          <Lightbulb size={16} />
        </div>
        <p>
          这些小结来自旧版流程，仍可在这里确认或稍后再整理；新流程的整理与确认都在问答页的「结束本次学习并整理」中完成。
        </p>
      </div>

      {drafts.length === 0 ? (
        <div className="card drafts-empty-card">
          <EmptyState
            icon={<Inbox size={24} />}
            title="没有待整理的学习小结"
            description="新学习流程会在你结束学习时统一整理并让你确认入库；旧版遗留的待整理小结也会继续显示在这里。"
            action={
              <div className="drafts-empty-actions">
                <Link to="/" className="btn btn-primary">
                  <MessageSquareText size={15} />
                  去提问
                </Link>
                <Link to="/library" className="btn btn-ghost">
                  先看看知识库
                  <ArrowRight size={14} />
                </Link>
              </div>
            }
          />
        </div>
      ) : (
        <>
          <div className="drafts-list-head">
            <div>
              <div className="section-label">待整理</div>
              <h2 className="drafts-panel-title serif">这些小结还在等你落笔</h2>
            </div>
            <span className="drafts-list-count">{drafts.length} 份待整理</span>
          </div>

          <div className="drafts-list">
            {drafts.map((draft, index) => {
              const stats = draftStats(draft);
              const title = draft.title?.trim() || '未命名学习小结';
              const summaryText =
                stripKeywordMarkers(draft.summary || '').trim() ||
                `围绕「${title}」的学习小结，确认后会把其中值得留下的内容写入知识库。`;
              const isQA = draft.source === 'qa';
              return (
                <article
                  className={`drafts-card card is-${draft.source}`}
                  key={draft.id}
                  style={{ animationDelay: `${index * 60}ms` }}
                >
                  <div className="drafts-card-top">
                    <span className={`drafts-source ${isQA ? 'is-qa' : 'is-explanation'}`}>
                      {isQA ? <MessageSquareText size={13} /> : <Sparkles size={13} />}
                      {isQA ? '问答' : '关键词解释'}
                    </span>
                    <span className="drafts-card-updated" title={formatDate(draft.updatedAt)}>
                      <Clock3 size={13} />
                      {formatRelative(draft.updatedAt)}更新
                    </span>
                  </div>

                  <h2 className="drafts-card-title serif">{title}</h2>
                  <p className="drafts-card-summary">{summaryText}</p>

                  {(stats.newNames.length > 0 || stats.updatedNames.length > 0) && (
                    <div className="drafts-card-preview">
                      {stats.newNames.length > 0 && (
                        <>
                          <span className="drafts-preview-label is-new">将新增</span>
                          {stats.newNames.slice(0, 4).map((name) => (
                            <span className="tag drafts-preview-tag" key={name}>
                              {name}
                            </span>
                          ))}
                          {stats.newNames.length > 4 && (
                            <span className="drafts-preview-more">+{stats.newNames.length - 4}</span>
                          )}
                        </>
                      )}
                      {stats.updatedNames.length > 0 && (
                        <>
                          <span className="drafts-preview-label is-update">将更新</span>
                          {stats.updatedNames.slice(0, 3).map((name) => (
                            <span className="tag drafts-preview-tag is-update" key={name}>
                              {name}
                            </span>
                          ))}
                          {stats.updatedNames.length > 3 && (
                            <span className="drafts-preview-more">+{stats.updatedNames.length - 3}</span>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  <div className="drafts-counts">
                    <div className="drafts-count">
                      <FileText size={14} />
                      <span className="drafts-count-num serif">{stats.newNodeCount}</span>
                      <span className="drafts-count-label">待新增知识点</span>
                    </div>
                    <div className="drafts-count">
                      <GitBranch size={14} />
                      <span className="drafts-count-num serif">{stats.edgeCount}</span>
                      <span className="drafts-count-label">依赖</span>
                    </div>
                    <div className="drafts-count">
                      <Route size={14} />
                      <span className="drafts-count-num serif">{stats.pathCount}</span>
                      <span className="drafts-count-label">路径</span>
                    </div>
                    <div className="drafts-count">
                      <Link2 size={14} />
                      <span className="drafts-count-num serif">{stats.relatedCount}</span>
                      <span className="drafts-count-label">已有关联</span>
                    </div>
                  </div>

                  <footer className="drafts-card-foot">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm drafts-discard"
                      onClick={() => setDiscardTarget(draft)}
                    >
                      <Trash2 size={14} />
                      放弃
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => openDraftModal(draft.id)}
                    >
                      <FileText size={15} />
                      查看并整理
                      <ArrowRight size={15} />
                    </button>
                  </footer>
                </article>
              );
            })}
          </div>
        </>
      )}

      <ConfirmDialog
        open={Boolean(discardTarget)}
        title="放弃这份学习小结？"
        description={
          discardTarget ? (
            <>
              「{discardTarget.title?.trim() || '未命名学习小结'}」里的待新增知识点、依赖与路径都不会加入知识库，已存在的知识不受影响。放弃后无法恢复。
            </>
          ) : (
            ''
          )
        }
        confirmLabel="放弃小结"
        cancelLabel="再想想"
        tone="danger"
        onClose={() => setDiscardTarget(null)}
        onConfirm={confirmDiscard}
      />
    </div>
  );
}
