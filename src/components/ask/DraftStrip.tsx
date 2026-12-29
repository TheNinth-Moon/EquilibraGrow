import { useMemo } from 'react';
import {
  Archive,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Info,
  NotebookPen,
} from 'lucide-react';
import type { KnowledgeBaseState, LearningDraft } from '../../types';
import { Badge } from '../ui';
import { DRAFT_STATUS_META, collectTouchedNames, computeDraftPreview } from './draftPreview';
import { findNodeByName } from '../../lib/graph';

export interface DraftStripProps {
  kb: KnowledgeBaseState;
  draft: LearningDraft;
  /** ask：放在回答下方；explain：放在解释页底部 */
  context: 'ask' | 'explain';
  /** 额外说明（解释页用于提示“这条解释尚未写入知识库”） */
  note?: string;
  onOpen: (draftId: string) => void;
  onLibrary: () => void;
}

function joinedCounts(parts: string[]): string {
  return parts.join(' · ');
}

export function DraftStrip({ kb, draft, context, note, onOpen, onLibrary }: DraftStripProps) {
  const status = draft.status;
  const meta = DRAFT_STATUS_META[status];
  const preview = useMemo(
    () => (status === 'pending' ? computeDraftPreview(kb, draft) : null),
    [kb, draft, status],
  );
  const touched = useMemo(
    () => (status === 'pending' ? collectTouchedNames(kb, draft) : []),
    [kb, draft, status],
  );

  const lead = context === 'ask' ? '本次学习小结已生成' : '本次学习小结';
  let headline: string;
  if (status === 'pending' && preview) {
    const newN = preview.newNodes.length;
    const edgeN = preview.addedEdgeCount;
    const pathN = preview.addedPathCount;
    const updN = preview.updateNodes.length;
    const counts = joinedCounts([
      `新增 ${newN} 个知识点`,
      `${edgeN} 条依赖`,
      `${pathN} 条路径`,
      ...(updN > 0 ? [`更新 ${updN} 条简介`] : []),
    ]);
    const hasUnselectedNew = draft.nodes.some(
      (node) => !node.selected && !findNodeByName(kb, node.name),
    );
    if (newN > 0) {
      headline = `${lead}：${counts}`;
    } else if (hasUnselectedNew) {
      headline =
        context === 'ask'
          ? '本次学习小结已生成：暂未勾选要新增的知识点，可查看并整理。'
          : '本次学习小结：暂未勾选要新增的知识点。';
    } else if (updN > 0 || edgeN > 0 || pathN > 0) {
      headline =
        context === 'ask'
          ? `本次涉及的已有知识已整理：${joinedCounts([
              ...(updN > 0 ? [`更新 ${updN} 条简介`] : []),
              `添加 ${edgeN} 条依赖`,
              `${pathN} 条路径`,
            ])}`
          : `本次学习小结：涉及的已有知识已整理（${joinedCounts([
              ...(updN > 0 ? [`更新 ${updN} 条简介`] : []),
              `添加 ${edgeN} 条依赖`,
              `${pathN} 条路径`,
            ])}）`;
    } else {
      headline =
        context === 'ask'
          ? '本次涉及的已有知识已在你的知识库中，无需新增条目。'
          : '本次学习小结：涉及的已有知识已在你的知识库中，无需新增条目。';
    }
  } else if (status === 'accepted') {
    headline =
      context === 'ask'
        ? '已确认入库：本次学习小结已归入你的个人知识库。'
        : '已入库：本次学习小结已归入你的个人知识库。';
  } else {
    headline = '本次整理已放弃：小结没有写入知识库，你的知识库保持原样。';
  }

  const touchedPreview = touched.slice(0, 6);
  const touchedRest = touched.length - touchedPreview.length;

  const Icon = status === 'accepted' ? CheckCircle2 : status === 'rejected' ? Archive : NotebookPen;

  return (
    <section
      className={`ask-draft-strip ask-draft-strip--${status}`}
      aria-label={status === 'accepted' ? '本次学习小结：已入库' : status === 'rejected' ? '本次学习小结：已放弃' : '本次学习小结：待整理'}
    >
      <div className="ask-draft-strip-lead">
        <span className="ask-draft-strip-icon" aria-hidden="true">
          <Icon size={17} />
        </span>
        <div className="ask-draft-strip-text">
          <div className="ask-draft-strip-kicker">
            <span className="ask-draft-strip-label">{context === 'ask' ? '学习小结' : '本次学习小结'}</span>
            <Badge tone={meta.tone} dot>
              {status === 'rejected' ? '已放弃' : meta.label}
            </Badge>
          </div>
          <p className="ask-draft-strip-headline">{headline}</p>
          {status === 'pending' && touchedPreview.length > 0 && (
            <p className="ask-draft-strip-touched">
              <span className="ask-draft-strip-touched-label">关联已有知识</span>
              <span className="ask-draft-strip-touched-names">
                {touchedPreview.join('、')}
                {touchedRest > 0 ? ` 等 ${touched.length} 个` : ''}
              </span>
            </p>
          )}
          {note && status === 'pending' && (
            <p className="ask-draft-strip-note">
              <Info size={13} />
              <span>{note}</span>
            </p>
          )}
        </div>
      </div>
      <div className="ask-draft-strip-actions">
        {status === 'pending' && (
          <button
            type="button"
            className="btn btn-primary btn-sm ask-draft-strip-cta"
            onClick={() => onOpen(draft.id)}
          >
            查看并整理
            <ArrowRight size={14} />
          </button>
        )}
        {status === 'accepted' && (
          <>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onOpen(draft.id)}>
              查看小结
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onLibrary}>
              查看知识库
              <ArrowUpRight size={14} />
            </button>
          </>
        )}
        {status === 'rejected' && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onOpen(draft.id)}>
            查看小结
          </button>
        )}
      </div>
    </section>
  );
}
