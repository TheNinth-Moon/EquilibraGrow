import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookMarked,
  Check,
  CheckCircle2,
  CircleHelp,
  CircleX,
  ListOrdered,
  NotebookPen,
  Pencil,
  Sparkles,
  Star,
} from 'lucide-react';
import type { LearningDraft, Understanding } from '../types';
import { useAppStore } from '../store';
import { Badge, ConfirmDialog, Modal } from './ui';
import { DepTypeBadge, MasteryBadge } from './badges';
import { stripKeywordMarkers } from './MarkdownView';
import {
  collectTouchedNames,
  computeDraftPreview,
  endpointOk,
  isSameText,
} from './ask/draftPreview';
import { formatDateTime, formatMinutes } from '../lib/date';
import { findNodeByName, normalizeName } from '../lib/graph';
import '../styles/ask.css';

const INTENT_OPTIONS: { value: '' | Understanding; label: string }[] = [
  { value: '', label: '未标记' },
  { value: 'understood', label: '理解了' },
  { value: 'partial', label: '部分理解' },
  { value: 'unknown', label: '还不懂' },
];

function truncate(text: string, max = 42): string {
  const clean = (text ?? '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

/* ------------------------------ global wrapper ------------------------------ */

export function DraftReviewModal() {
  const draftId = useAppStore((s) => s.ui.draftModalId);
  const draft = useAppStore((s) =>
    s.ui.draftModalId ? s.kb.drafts.find((d) => d.id === s.ui.draftModalId) : undefined,
  );
  if (!draftId || !draft) return null;
  return <DraftReviewInner key={draft.id} draft={draft} />;
}

/* ---------------------------------- inner ---------------------------------- */

function DraftReviewInner({ draft }: { draft: LearningDraft }) {
  const kb = useAppStore((s) => s.kb);
  const closeDraftModal = useAppStore((s) => s.closeDraftModal);
  const acceptDraft = useAppStore((s) => s.acceptDraft);
  const rejectDraft = useAppStore((s) => s.rejectDraft);
  const updateDraftNode = useAppStore((s) => s.updateDraftNode);
  const updateDraftEdge = useAppStore((s) => s.updateDraftEdge);
  const updateDraftPath = useAppStore((s) => s.updateDraftPath);
  const toast = useAppStore((s) => s.toast);

  const [confirmReject, setConfirmReject] = useState(false);
  const [editingIds, setEditingIds] = useState<Set<string>>(new Set());

  const preview = useMemo(() => computeDraftPreview(kb, draft), [kb, draft]);
  const touched = useMemo(() => collectTouchedNames(kb, draft), [kb, draft]);

  // 确认框打开时，主弹窗不响应 Esc / 点击遮罩，避免两个弹窗一起关闭。
  const handleClose = () => {
    if (confirmReject) return;
    closeDraftModal();
  };

  /* ------------------------------ read-only states ------------------------------ */

  if (draft.status === 'accepted') {
    const acceptedAt = draft.acceptedAt ? formatDateTime(draft.acceptedAt) : '—';
    // 已入库后，新加入的节点也在 KB 里了；这里只展示“当时就已存在、本次被关联”的知识。
    const acceptedTouched = [...new Set(draft.touchedNames)].filter((name) =>
      Boolean(findNodeByName(kb, name)),
    );
    return (
      <>
        <Modal
          open
          onClose={handleClose}
          size="lg"
          className="draft-modal"
          icon={<CheckCircle2 size={20} />}
          title="已加入个人知识库"
          subtitle={
            <>
              {draft.title} · 确认于 {acceptedAt}
            </>
          }
          footer={
            <button type="button" className="btn btn-primary" onClick={handleClose}>
              关闭
            </button>
          }
        >
          <div className="draft-result">
            <div className="draft-result-hero">
              <span className="draft-result-seal" aria-hidden="true">
                <CheckCircle2 size={22} />
              </span>
              <div>
                <div className="draft-result-title">这次整理已经完成</div>
                <p className="draft-result-text">
                  小结里勾选的新增内容已经进入你的个人知识库。你可以在「知识库」里继续查看、复习，或回到问答继续追问。
                </p>
              </div>
            </div>

            <section className="draft-intro">
              <div className="draft-intro-kicker">
                <span className="mono">整理说明</span>
              </div>
              <p className="draft-intro-summary">{stripKeywordMarkers(draft.summary) || '本次学习小结已确认入库。'}</p>
              {acceptedTouched.length > 0 && (
                <div className="draft-intro-touched">
                  <span className="draft-intro-label">本次关联已有知识</span>
                  <span className="draft-intro-touched-names">{acceptedTouched.join('、')}</span>
                </div>
              )}
            </section>

            {draft.nodes.length > 0 && (
              <section className="draft-section">
                <div className="draft-section-head">
                  <h3 className="draft-section-title">知识点</h3>
                  <span className="draft-section-count">{draft.nodes.length} 项</span>
                </div>
                <div className="draft-ro-list">
                  {draft.nodes.map((node) => {
                    const live = findNodeByName(kb, node.name);
                    const included = Boolean(live) && node.selected;
                    return (
                      <div className="draft-ro-row" key={node.tempId}>
                        {live ? (
                          <CheckCircle2 size={15} className="draft-ro-ok" aria-hidden="true" />
                        ) : (
                          <CircleX size={15} className="draft-ro-skip" aria-hidden="true" />
                        )}
                        <div className="draft-ro-main">
                          <div className="draft-ro-title">{node.name || '未命名知识点'}</div>
                          <div className="draft-ro-badges">
                            {live ? (
                              <>
                                <Badge tone="pine">
                                  {node.updateExisting ? '已更新简介' : included ? '已入库' : '已在知识库'}
                                </Badge>
                                <MasteryBadge mastery={live.mastery} />
                              </>
                            ) : (
                              <Badge tone="muted">未入库</Badge>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {draft.edges.length > 0 && (
              <section className="draft-section">
                <div className="draft-section-head">
                  <h3 className="draft-section-title">依赖关系</h3>
                  <span className="draft-section-count">{draft.edges.length} 条</span>
                </div>
                <div className="draft-ro-list">
                  {draft.edges.map((edge) => {
                    const ok =
                      edge.selected &&
                      Boolean(findNodeByName(kb, edge.fromName)) &&
                      Boolean(findNodeByName(kb, edge.toName));
                    return (
                      <div className="draft-ro-row" key={edge.tempId}>
                        {ok ? (
                          <CheckCircle2 size={15} className="draft-ro-ok" aria-hidden="true" />
                        ) : (
                          <CircleX size={15} className="draft-ro-skip" aria-hidden="true" />
                        )}
                        <div className="draft-ro-main">
                          <div className="draft-ro-title draft-ro-title--edge">
                            <span>{edge.fromName}</span>
                            <ArrowRight size={14} aria-hidden="true" />
                            <span>{edge.toName}</span>
                          </div>
                          <div className="draft-ro-badges">
                            <DepTypeBadge
                              type={edge.type}
                              strength={edge.strength}
                              skippable={edge.skippable}
                            />
                            <Badge tone={ok ? 'pine' : 'muted'}>{ok ? '已添加' : edge.selected ? '未添加' : '未纳入'}</Badge>
                          </div>
                          {edge.note && <p className="draft-ro-note">{edge.note}</p>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {draft.paths.length > 0 && (
              <section className="draft-section">
                <div className="draft-section-head">
                  <h3 className="draft-section-title">学习路径</h3>
                  <span className="draft-section-count">{draft.paths.length} 条</span>
                </div>
                <div className="draft-ro-list">
                  {draft.paths.map((path) => {
                    const targetLive = Boolean(findNodeByName(kb, path.targetName));
                    const stepsLive = path.steps.every(
                      (step) => !step.nodeName || Boolean(findNodeByName(kb, step.nodeName)),
                    );
                    const ok = path.selected && targetLive && stepsLive;
                    return (
                      <div className="draft-ro-row" key={path.tempId}>
                        {ok ? (
                          <CheckCircle2 size={15} className="draft-ro-ok" aria-hidden="true" />
                        ) : (
                          <CircleX size={15} className="draft-ro-skip" aria-hidden="true" />
                        )}
                        <div className="draft-ro-main">
                          <div className="draft-ro-title">{path.title || `学习路径：${path.targetName}`}</div>
                          <div className="draft-ro-badges">
                            <Badge tone={path.kind === 'standard' ? 'pine' : 'info'}>
                              {path.kind === 'standard' ? '标准路径' : '替代路径'}
                            </Badge>
                            {path.recommended && (
                              <Badge tone="amber">
                                <Star size={11} fill="currentColor" aria-hidden="true" />
                                推荐
                              </Badge>
                            )}
                            <Badge tone={ok ? 'pine' : 'muted'}>
                              {ok ? '已添加' : path.selected ? '未添加' : '未纳入'}
                            </Badge>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        </Modal>
      </>
    );
  }

  if (draft.status === 'rejected') {
    return (
      <Modal
        open
        onClose={handleClose}
        size="md"
        className="draft-modal"
        icon={<CircleX size={20} />}
        title="本次整理已放弃"
        subtitle={
          <>
            {draft.title} · 创建于 {formatDateTime(draft.createdAt)}
          </>
        }
        footer={
          <button type="button" className="btn btn-primary" onClick={handleClose}>
            关闭
          </button>
        }
      >
        <div className="draft-result draft-result--rejected">
          <div className="draft-result-hero">
            <span className="draft-result-seal draft-result-seal--muted" aria-hidden="true">
              <CircleX size={22} />
            </span>
            <div>
              <div className="draft-result-title">这次学习小结没有写入知识库</div>
              <p className="draft-result-text">
                小结里的 {draft.nodes.length} 个知识点、{draft.edges.length} 条依赖与 {draft.paths.length} 条路径均未进入你的个人知识库，知识库保持原样。若之后想重新整理，可以再次提问或展开关键词。
              </p>
            </div>
          </div>
        </div>
      </Modal>
    );
  }

  /* --------------------------------- pending --------------------------------- */

  // “没有需要新增的条目”指小结本身就没有可入库的候选（与用户是否暂时取消勾选无关）；
  // 若只是把新增项都取消勾选，仍展示列表，并在页脚提示“当前没有勾选任何可入库的内容”。
  const hasNewCandidate = draft.nodes.some((node) => !findNodeByName(kb, node.name));
  const nothingToAdd =
    !hasNewCandidate && preview.updateCandidates.length === 0 && draft.edges.length === 0 && draft.paths.length === 0;

  const unresolvedTotal = preview.unresolvedEdgeCount + preview.unresolvedPathCount;
  const hasEmptySelectedName = draft.nodes.some(
    (node) => node.selected && !findNodeByName(kb, node.name) && !node.name.trim(),
  );
  const previewTotal =
    preview.newNodes.length +
    preview.updateNodes.length +
    preview.addedEdgeCount +
    preview.addedPathCount;
  const canAccept = nothingToAdd ? true : previewTotal > 0 && !hasEmptySelectedName;
  const acceptLabel = nothingToAdd ? '完成整理' : '确认入库';

  const toggleEditing = (tempId: string) => {
    setEditingIds((prev) => {
      const next = new Set(prev);
      if (next.has(tempId)) next.delete(tempId);
      else next.add(tempId);
      return next;
    });
  };

  const handleAccept = () => {
    if (!canAccept) return;
    const summary = acceptDraft(draft.id);
    const parts: string[] = [];
    if (summary.addedNodes > 0) parts.push(`新增 ${summary.addedNodes} 个知识点`);
    if (summary.updatedNodes > 0) parts.push(`更新 ${summary.updatedNodes} 条简介`);
    if (summary.addedEdges > 0) parts.push(`添加 ${summary.addedEdges} 条依赖`);
    if (summary.addedPaths > 0) parts.push(`添加 ${summary.addedPaths} 条路径`);
    const skipped = summary.skipped.length;
    let message: string;
    if (parts.length > 0) {
      message = `已加入知识库：${parts.join(' · ')}${skipped > 0 ? `；另有 ${skipped} 项已跳过` : ''}`;
    } else if (skipped > 0) {
      message = `本次没有可入库的条目，已跳过 ${skipped} 项；小结已标记为整理完成。`;
    } else {
      message = '本次内容均已在知识库中，已标记为整理完成。';
    }
    toast(message, skipped > 0 ? 'warning' : 'success');
    // acceptDraft 已清空 draftModalId，弹窗会自动关闭。
  };

  const handleReject = () => {
    rejectDraft(draft.id);
    setConfirmReject(false);
    toast('已放弃本次整理，知识库保持原样。', 'info');
  };

  const footLeft = (
    <div className="foot-left draft-foot-summary">
      {nothingToAdd ? (
        <span className="draft-foot-simple">没有需要新增的条目</span>
      ) : (
        <>
          <div className="draft-foot-counts" aria-live="polite">
            <span>
              将新增 <b>{preview.newNodes.length}</b> 个知识点
            </span>
            <span className="draft-foot-dot">·</span>
            <span>
              更新 <b>{preview.updateNodes.length}</b> 条
            </span>
            <span className="draft-foot-dot">·</span>
            <span>
              添加 <b>{preview.addedEdgeCount}</b> 条依赖
            </span>
            <span className="draft-foot-dot">·</span>
            <span>
              <b>{preview.addedPathCount}</b> 条路径
            </span>
          </div>
          {unresolvedTotal > 0 && (
            <div className="draft-foot-warn">
              <AlertTriangle size={12} aria-hidden="true" />
              <span>另有 {unresolvedTotal} 项因端点/目标未入库将被跳过</span>
            </div>
          )}
          {hasEmptySelectedName && (
            <div className="draft-foot-warn">
              <AlertTriangle size={12} aria-hidden="true" />
              <span>有勾选的新增知识点还没有填写名称</span>
            </div>
          )}
          {!hasEmptySelectedName && previewTotal === 0 && (
            <div className="draft-foot-hint">当前没有勾选任何可入库的内容；勾选条目后再确认，或放弃本次整理。</div>
          )}
        </>
      )}
    </div>
  );

  return (
    <>
      <Modal
        open
        onClose={handleClose}
        size="xl"
        className="draft-modal"
        icon={<NotebookPen size={20} />}
        title="本次学习小结"
        subtitle={
          <>
            {draft.title} · 创建于 {formatDateTime(draft.createdAt)}
          </>
        }
        footer={
          <>
            {footLeft}
            <button
              type="button"
              className="btn btn-ghost draft-reject-btn"
              onClick={() => setConfirmReject(true)}
            >
              放弃本次整理
            </button>
            <button type="button" className="btn btn-secondary" onClick={handleClose}>
              稍后再说
            </button>
            <button type="button" className="btn btn-primary" onClick={handleAccept} disabled={!canAccept}>
              <Check size={15} aria-hidden="true" />
              {acceptLabel}
            </button>
          </>
        }
      >
        <div className="draft-modal-body">
          {/* 整理说明 */}
          <section className="draft-intro">
            <div className="draft-intro-kicker">
              <span className="mono">AI 整理说明</span>
              <span className="draft-intro-status">
                <Sparkles size={12} aria-hidden="true" />
                以下内容尚未写入知识库，确认后才会入库
              </span>
            </div>
            <p className="draft-intro-summary">
              {stripKeywordMarkers(draft.summary) || '本次学习小结已整理好，请确认要入库的内容。'}
            </p>
            {draft.unresolved.length > 0 && (
              <div className="draft-intro-unresolved">
                <div className="draft-intro-label">
                  <CircleHelp size={13} aria-hidden="true" />
                  <span>还没讲清</span>
                </div>
                <ul>
                  {draft.unresolved.map((item, index) => (
                    <li key={`${index}-${item}`}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
            {touched.length > 0 && (
              <div className="draft-intro-touched">
                <span className="draft-intro-label">本次关联已有知识</span>
                <span className="draft-intro-touched-names">{touched.join('、')}</span>
              </div>
            )}
          </section>

          {nothingToAdd ? (
            <div className="draft-empty">
              <span className="draft-empty-icon" aria-hidden="true">
                <CheckCircle2 size={22} />
              </span>
              <div className="draft-empty-main">
                <div className="draft-empty-title">这次的内容已经在你的知识库里，没有需要新增的条目。</div>
                <p className="draft-empty-desc">
                  可以直接「完成整理」关闭这次小结，或「稍后再说」先把它留在待整理里。
                </p>
              </div>
            </div>
          ) : (
            <>
              {/* 知识点 */}
              {draft.nodes.length > 0 && (
                <section className="draft-section" aria-label="待新增知识点">
                  <div className="draft-section-head">
                    <h3 className="draft-section-title">待新增知识点</h3>
                    <span className="draft-section-count">{draft.nodes.length} 项</span>
                  </div>
                  <p className="draft-section-note">
                    已在知识库里的条目不会重复新增，可选择是否用本次内容更新简介；编辑名称后若与已有知识同名，也会按更新处理。
                  </p>
                  <div className="draft-nodes">
                    {draft.nodes.map((node) => {
                      const existing = findNodeByName(kb, node.name);
                      const editing = editingIds.has(node.tempId);
                      const summaryDiffers = Boolean(existing) && !isSameText(node.summary, existing?.summary);
                      const hasName = Boolean(normalizeName(node.name));
                      return (
                        <article
                          className={`draft-node${existing ? ' draft-node--existing' : ''}${
                            !existing && !node.selected ? ' is-unselected' : ''
                          }${editing ? ' is-editing' : ''}`}
                          key={node.tempId}
                        >
                          <div className="draft-node-gutter">
                            {existing ? (
                              <span
                                className="draft-node-lib"
                                title={existing.stage === 'pending_stable' ? '已在待巩固中' : '已在知识库中'}
                              >
                                <BookMarked size={16} aria-hidden="true" />
                              </span>
                            ) : (
                              <input
                                type="checkbox"
                                className="draft-check"
                                checked={node.selected}
                                onChange={(event) =>
                                  updateDraftNode(draft.id, node.tempId, { selected: event.target.checked })
                                }
                                aria-label={`将「${node.name || '未命名知识点'}」加入知识库`}
                              />
                            )}
                          </div>
                          <div className="draft-node-main">
                            <div className="draft-node-head">
                              {editing ? (
                                <input
                                  className="input input-sm draft-node-name-input"
                                  value={node.name}
                                  placeholder="知识点名称"
                                  onChange={(event) =>
                                    updateDraftNode(draft.id, node.tempId, { name: event.target.value })
                                  }
                                  aria-label="知识点名称"
                                  autoFocus
                                />
                              ) : (
                                <span className="draft-node-name">
                                  {node.name || <em className="draft-node-unnamed">未命名知识点</em>}
                                </span>
                              )}
                              <span className="draft-node-badges">
                                {existing ? (
                                  <>
                                    <Badge tone="pine">
                                      <BookMarked size={11} aria-hidden="true" />
                                      已在知识库
                                    </Badge>
                                    {existing.stage === 'pending_stable' ? (
                                      <Badge tone="amber" dot>
                                        已在待巩固
                                      </Badge>
                                    ) : (
                                      <MasteryBadge mastery={existing.mastery} />
                                    )}
                                  </>
                                ) : (
                                  <Badge tone="solid-pine">新增</Badge>
                                )}
                              </span>
                              <button
                                type="button"
                                className="draft-node-edit-toggle"
                                onClick={() => toggleEditing(node.tempId)}
                              >
                                {editing ? (
                                  <>
                                    <Check size={13} aria-hidden="true" /> 完成
                                  </>
                                ) : (
                                  <>
                                    <Pencil size={13} aria-hidden="true" /> 编辑
                                  </>
                                )}
                              </button>
                            </div>

                            {editing ? (
                              <div className="draft-node-edit">
                                <div className="field">
                                  <label className="field-label">
                                    简介
                                    <span className="optional">支持 [[关键词]] 标记，可保留</span>
                                  </label>
                                  <textarea
                                    className="textarea draft-node-textarea"
                                    value={node.summary}
                                    rows={5}
                                    placeholder="用一段话把这个知识点讲清楚…"
                                    onChange={(event) =>
                                      updateDraftNode(draft.id, node.tempId, {
                                        summary: event.target.value,
                                      })
                                    }
                                    aria-label="知识点简介"
                                  />
                                </div>
                                {node.keywords.length > 0 && (
                                  <div className="draft-node-keywords">
                                    <span className="draft-node-keywords-label">关键词</span>
                                    <span className="draft-node-keywords-list">
                                      {node.keywords.map((keyword) => (
                                        <span className="tag" key={keyword}>
                                          {keyword}
                                        </span>
                                      ))}
                                    </span>
                                    <span className="draft-node-keywords-hint">
                                      关键词随本次内容一并保留，可在入库后继续编辑
                                    </span>
                                  </div>
                                )}
                              </div>
                            ) : (
                              <p className="draft-node-summary">
                                {stripKeywordMarkers(node.summary) || '（暂无简介）'}
                              </p>
                            )}

                            {existing && (
                              <div className="draft-node-existing-actions">
                                {summaryDiffers ? (
                                  <label className="checkbox-row draft-node-update">
                                    <input
                                      type="checkbox"
                                      checked={node.updateExisting}
                                      onChange={(event) =>
                                        updateDraftNode(draft.id, node.tempId, {
                                          updateExisting: event.target.checked,
                                        })
                                      }
                                    />
                                    <span>用本次内容更新现有简介</span>
                                  </label>
                                ) : (
                                  <span className="draft-node-same">简介与现有内容一致，无需更新。</span>
                                )}
                                {existing.stage === 'pending_stable' && (
                                  <span className="draft-node-hint">
                                    该知识目前在「待巩固」中，更新简介不会让它自动转正。
                                  </span>
                                )}
                              </div>
                            )}

                            {existing && editing && (
                              <p className="draft-node-collision">
                                <AlertTriangle size={13} aria-hidden="true" />
                                <span>
                                  该名称已存在于知识库，保存后会作为对现有知识的更新处理，不会重复新增；只有勾选「用本次内容更新现有简介」才会修改它。
                                </span>
                              </p>
                            )}

                            {!existing && (
                              <>
                                <div className="draft-node-new-actions">
                                  <label className="draft-node-intent">
                                    <span className="draft-node-intent-label">入库掌握程度</span>
                                    <select
                                      className="select input-sm draft-node-intent-select"
                                      value={node.masteryIntent ?? ''}
                                      onChange={(event) =>
                                        updateDraftNode(draft.id, node.tempId, {
                                          masteryIntent:
                                            (event.target.value || undefined) as Understanding | undefined,
                                        })
                                      }
                                      aria-label="入库掌握程度"
                                    >
                                      {INTENT_OPTIONS.map((option) => (
                                        <option key={option.value || 'none'} value={option.value}>
                                          {option.label}
                                        </option>
                                      ))}
                                    </select>
                                  </label>
                                  {node.selected && !hasName && (
                                    <span className="draft-node-warn">
                                      <AlertTriangle size={13} aria-hidden="true" />
                                      请填写知识点名称，否则不会被入库
                                    </span>
                                  )}
                                  {node.selected && hasName && (
                                    <span className="draft-node-origin">
                                      <span className="mono">来源</span>
                                      {node.sources[0]?.label ?? 'AI 生成'}
                                      {node.domainName ? ` · ${node.domainName}` : ''}
                                    </span>
                                  )}
                                </div>
                              </>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* 依赖关系 */}
              {draft.edges.length > 0 && (
                <section className="draft-section" aria-label="依赖关系">
                  <div className="draft-section-head">
                    <h3 className="draft-section-title">依赖关系</h3>
                    <span className="draft-section-count">{draft.edges.length} 条</span>
                  </div>
                  <p className="draft-section-note">
                    勾选的依赖会在两端知识都入库后建立；若端点尚未入库，确认时会跳过这一条。
                  </p>
                  <div className="draft-edges">
                    {draft.edges.map((edge) => {
                      const fromOk = endpointOk(edge.fromName, preview.resolvable);
                      const toOk = endpointOk(edge.toName, preview.resolvable);
                      const unresolved = !fromOk || !toOk;
                      const missing = [fromOk ? '' : edge.fromName, toOk ? '' : edge.toName].filter(Boolean);
                      const needsNew = !findNodeByName(kb, edge.fromName) || !findNodeByName(kb, edge.toName);
                      return (
                        <div
                          className={`draft-edge${edge.selected ? '' : ' is-unselected'}${
                            unresolved ? ' is-unresolved' : ''
                          }`}
                          key={edge.tempId}
                        >
                          <input
                            type="checkbox"
                            className="draft-check"
                            checked={edge.selected}
                            onChange={(event) =>
                              updateDraftEdge(draft.id, edge.tempId, { selected: event.target.checked })
                            }
                            aria-label={`添加依赖：${edge.fromName} 到 ${edge.toName}`}
                          />
                          <div className="draft-edge-main">
                            <div className="draft-edge-line">
                              <span className={`draft-edge-node${fromOk ? '' : ' is-missing'}`}>
                                {edge.fromName || '（空）'}
                              </span>
                              <ArrowRight size={15} className="draft-edge-arrow" aria-hidden="true" />
                              <span className={`draft-edge-node${toOk ? '' : ' is-missing'}`}>
                                {edge.toName || '（空）'}
                              </span>
                              <DepTypeBadge
                                type={edge.type}
                                strength={edge.strength}
                                skippable={edge.skippable}
                              />
                              {needsNew && !unresolved && (
                                <span className="draft-edge-tag">含新增知识点</span>
                              )}
                            </div>
                            {edge.note && <p className="draft-edge-note">{edge.note}</p>}
                            {unresolved && (
                              <p className="draft-warn">
                                <AlertTriangle size={13} aria-hidden="true" />
                                <span>
                                  端点未入库，将跳过
                                  {missing.length > 0 ? `（${missing.join('、')}）` : ''}
                                </span>
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* 学习路径 */}
              {draft.paths.length > 0 && (
                <section className="draft-section" aria-label="学习路径">
                  <div className="draft-section-head">
                    <h3 className="draft-section-title">学习路径</h3>
                    <span className="draft-section-count">{draft.paths.length} 条</span>
                  </div>
                  <p className="draft-section-note">
                    路径的终点和每一步提到的知识都必须入库，否则整条路径会被跳过。
                  </p>
                  <div className="draft-paths">
                    {draft.paths.map((path) => {
                      const targetOk = endpointOk(path.targetName, preview.resolvable);
                      const badSteps = path.steps
                        .filter((step) => step.nodeName && !endpointOk(step.nodeName, preview.resolvable))
                        .map((step) => step.nodeName as string);
                      const unresolved = !targetOk || badSteps.length > 0;
                      const minutes = formatMinutes(path.estimatedMinutes);
                      return (
                        <div
                          className={`draft-path${path.selected ? '' : ' is-unselected'}${
                            unresolved ? ' is-unresolved' : ''
                          }`}
                          key={path.tempId}
                        >
                          <input
                            type="checkbox"
                            className="draft-check"
                            checked={path.selected}
                            onChange={(event) =>
                              updateDraftPath(draft.id, path.tempId, { selected: event.target.checked })
                            }
                            aria-label={`添加学习路径：${path.title || path.targetName}`}
                          />
                          <div className="draft-path-main">
                            <div className="draft-path-head">
                              <span className="draft-path-title">
                                {path.title || `学习路径：${path.targetName}`}
                              </span>
                              <span className="draft-path-badges">
                                <Badge tone={path.kind === 'standard' ? 'pine' : 'info'}>
                                  {path.kind === 'standard' ? '标准路径' : '替代路径'}
                                </Badge>
                                {path.recommended && (
                                  <Badge tone="amber">
                                    <Star size={11} fill="currentColor" aria-hidden="true" />
                                    推荐
                                  </Badge>
                                )}
                                <span className="draft-path-meta">
                                  <ListOrdered size={13} aria-hidden="true" />
                                  {path.steps.length} 步{minutes ? ` · ${minutes}` : ''}
                                </span>
                              </span>
                            </div>
                            {path.description && <p className="draft-path-desc">{path.description}</p>}
                            {path.steps.length > 0 && (
                              <ol className="draft-path-steps">
                                {path.steps.map((step, index) => {
                                  const stepOk = !step.nodeName || endpointOk(step.nodeName, preview.resolvable);
                                  return (
                                    <li key={`${path.tempId}-${index}`}>
                                      <span className="draft-path-step-no mono" aria-hidden="true">
                                        {String(index + 1).padStart(2, '0')}
                                      </span>
                                      <span className="draft-path-step-title">{step.title}</span>
                                      {step.nodeName && (
                                        <span
                                          className={`draft-path-step-node${stepOk ? '' : ' is-missing'}`}
                                        >
                                          <BookMarked size={11} aria-hidden="true" />
                                          {step.nodeName}
                                        </span>
                                      )}
                                    </li>
                                  );
                                })}
                              </ol>
                            )}
                            <p className="draft-path-target">
                              <span className="mono">目标</span>
                              <span>{path.targetName || '（未指定）'}</span>
                              {!targetOk && <span className="draft-path-target-missing">尚未入库</span>}
                            </p>
                            {unresolved && (
                              <p className="draft-warn">
                                <AlertTriangle size={13} aria-hidden="true" />
                                <span>
                                  目标/步骤未入库，将跳过
                                  {!targetOk
                                    ? `（目标「${path.targetName || '未指定'}」尚未入库）`
                                    : `（步骤「${badSteps.join('、')}」尚未入库）`}
                                </span>
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmReject}
        title="放弃本次整理？"
        description="放弃后，本次学习小结不会进入知识库。已生成的其他小结与已有知识不受影响。"
        confirmLabel="放弃整理"
        cancelLabel="再想想"
        tone="danger"
        onConfirm={handleReject}
        onClose={() => setConfirmReject(false)}
      />
    </>
  );
}

export default DraftReviewModal;
