import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import { CircleAlert, Link2 } from 'lucide-react';
import { useAppStore } from '../../store';
import { DEP_STRENGTH_META, DEP_TYPE_META, domainColorHex } from '../../lib/graph';
import type { DepStrength, DepType, DependencyEdge, KnowledgeNode } from '../../types';
import { Modal } from '../ui';
import { DomainDot } from '../badges';
import { excerptOf } from './meta';
import '../../styles/library.css';

export interface DependencyModalProps {
  open: boolean;
  mode: 'create' | 'edit';
  /** 当前知识（依赖的目标端） */
  target: KnowledgeNode;
  /** 编辑模式下的原依赖 */
  edge?: DependencyEdge;
  onClose: () => void;
}

const DEP_TYPES: DepType[] = ['hard', 'soft', 'tool', 'background', 'alternative'];
const DEP_STRENGTHS: DepStrength[] = ['must', 'suggest', 'aware'];

const STRENGTH_HINT: Record<DepStrength, string> = {
  must: '没掌握它，目标知识会很难真正学懂；学习路径会把它排在前面。',
  suggest: '掌握它会让学习更顺，但可以边学边补。',
  aware: '知道它是什么就够了，不要求深入掌握。',
};

interface NodeGroup {
  id: string;
  name: string;
  color: string;
  nodes: KnowledgeNode[];
}

export function DependencyModal({ open, mode, target, edge, onClose }: DependencyModalProps) {
  const kb = useAppStore((s) => s.kb);
  const addDependency = useAppStore((s) => s.addDependency);
  const updateDependency = useAppStore((s) => s.updateDependency);
  const removeDependency = useAppStore((s) => s.removeDependency);
  const toast = useAppStore((s) => s.toast);

  const uid = useId();
  const formId = `${uid}-form`;
  const isEdit = mode === 'edit';

  const [from, setFrom] = useState('');
  const [type, setType] = useState<DepType>('hard');
  const [strength, setStrength] = useState<DepStrength>('must');
  const [skippable, setSkippable] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (mode === 'edit' && edge) {
      setFrom(edge.from);
      setType(edge.type);
      setStrength(edge.strength);
      setSkippable(Boolean(edge.skippable));
      setNote(edge.note ?? '');
    } else {
      setFrom('');
      setType('hard');
      setStrength('must');
      setSkippable(false);
      setNote('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, edge?.id, target.id]);

  const groups = useMemo<NodeGroup[]>(() => {
    const list: NodeGroup[] = [];
    for (const domain of kb.domains) {
      const nodes = kb.nodes.filter((n) => n.id !== target.id && n.domainId === domain.id);
      if (nodes.length) {
        list.push({ id: domain.id, name: domain.name, color: domainColorHex(domain.color), nodes });
      }
    }
    const known = new Set(kb.domains.map((d) => d.id));
    const unknown = kb.nodes.filter((n) => n.id !== target.id && !known.has(n.domainId));
    if (unknown.length) {
      list.push({ id: '__unknown', name: '未归类', color: domainColorHex('moss'), nodes: unknown });
    }
    return list;
  }, [kb.domains, kb.nodes, target.id]);

  const fromNode = from ? kb.nodes.find((n) => n.id === from) : undefined;
  const fromDomain = fromNode ? kb.domains.find((d) => d.id === fromNode.domainId) : undefined;

  /** 当前选择是否与已有依赖完全重复（用于提前提示，不阻断编辑端点） */
  const duplicatePreview = useMemo(() => {
    if (!from) return undefined;
    return kb.edges.find(
      (e) =>
        e.id !== edge?.id &&
        e.from === from &&
        e.to === target.id &&
        e.type === type &&
        e.strength === strength,
    );
  }, [kb.edges, from, target.id, type, strength, edge?.id]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    if (!from) {
      setError('请选择一条前置知识。');
      return;
    }
    if (from === target.id) {
      setError('前置知识不能是当前知识自己。');
      return;
    }
    const live = useAppStore.getState().kb;
    if (!live.nodes.some((n) => n.id === from)) {
      setError('所选的前置知识已不存在，请重新选择。');
      return;
    }
    const noteText = note.trim() || undefined;

    if (isEdit && edge) {
      if (!live.edges.some((e) => e.id === edge.id)) {
        setError('这条依赖已被移除，可能刚被删除。');
        return;
      }
      if (from === edge.from) {
        const clash = live.edges.find(
          (e) =>
            e.id !== edge.id &&
            e.from === from &&
            e.to === target.id &&
            e.type === type &&
            e.strength === strength,
        );
        if (clash) {
          setError(
            `已经有一条相同的前置依赖（${DEP_TYPE_META[type].label} · ${DEP_STRENGTH_META[strength].label}），无需重复。`,
          );
          return;
        }
        updateDependency(edge.id, { type, strength, skippable, note: noteText });
        toast('已更新前置依赖');
      } else {
        // 更换前置知识：先移除旧依赖，再按新端点添加，并同步本次选择的类型 / 强度 / 备注
        removeDependency(edge.id);
        const newId = addDependency({ from, to: target.id, type, strength, skippable, note: noteText });
        if (!newId) {
          setError('保存失败：请确认前置知识存在，且不是当前知识本身。');
          return;
        }
        updateDependency(newId, { type, strength, skippable, note: noteText });
        toast('已更新前置依赖');
      }
      onClose();
      return;
    }

    const newId = addDependency({ from, to: target.id, type, strength, skippable, note: noteText });
    if (!newId) {
      setError('添加失败：请确认前置知识与当前知识都存在，且不是同一条。');
      return;
    }
    if (live.edges.some((e) => e.id === newId)) {
      toast('这条前置依赖已经存在，没有重复添加', 'info');
    } else {
      toast(`已添加前置知识「${fromNode?.name ?? ''}」`);
    }
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="md"
      className="kdep-modal"
      icon={<Link2 size={18} />}
      title={isEdit ? '编辑前置依赖' : '添加前置知识'}
      subtitle={
        isEdit
          ? `调整「${target.name}」的前置关系：可以修改类型、强度、是否可跳过与备注。`
          : `为「${target.name}」补充一条必须先学或建议先了解的知识，学习路径与跳级提示会参考它。`
      }
      footer={
        <>
          <div className="foot-left kform-foot-left">
            {duplicatePreview && !error ? (
              <span className="kform-foot-hint kform-foot-warn">
                <CircleAlert size={13} />
                这条依赖已存在，保存时不会重复添加
              </span>
            ) : null}
          </div>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            取消
          </button>
          <button type="submit" form={formId} className="btn btn-primary">
            {isEdit ? '保存修改' : '添加前置'}
          </button>
        </>
      }
    >
      <form id={formId} className="kdep-form" onSubmit={handleSubmit} noValidate>
        <div className="field">
          <label className="field-label" htmlFor={`${uid}-from`}>
            前置知识 <span className="kform-req">必填</span>
          </label>
          <select
            id={`${uid}-from`}
            className="select"
            value={from}
            onChange={(event) => {
              setFrom(event.target.value);
              if (error) setError(null);
            }}
            autoFocus
          >
            <option value="">请选择一条前置知识…</option>
            {groups.map((group) => (
              <optgroup key={group.id} label={group.name}>
                {group.nodes.map((node) => (
                  <option key={node.id} value={node.id}>
                    {node.name}
                    {node.stage === 'pending_stable' ? '（待稳定）' : ''}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          {fromNode ? (
            <div className="kdep-preview">
              <span className="kdep-preview-node">
                <DomainDot color={fromDomain?.color ?? 'moss'} size={7} />
                {fromNode.name}
              </span>
              <span className="kdep-preview-arrow" aria-hidden="true">
                →
              </span>
              <span className="kdep-preview-node is-target">{target.name}</span>
              <span className="kdep-preview-note">先学左边，再学右边</span>
              {fromNode.stage === 'pending_stable' && (
                <span className="kdep-preview-warn">前置知识目前待稳定，转正后会更有保障</span>
              )}
            </div>
          ) : (
            <span className="field-hint">
              选一条要先于「{target.name}」学习的知识；跨领域的知识也可以选，地图上会显示为赭色点线。
            </span>
          )}
        </div>

        <div className="kdep-row">
          <div className="field">
            <label className="field-label" htmlFor={`${uid}-type`}>
              依赖类型
            </label>
            <select
              id={`${uid}-type`}
              className="select"
              value={type}
              onChange={(event) => setType(event.target.value as DepType)}
            >
              {DEP_TYPES.map((item) => (
                <option key={item} value={item}>
                  {DEP_TYPE_META[item].label}
                </option>
              ))}
            </select>
            <span className="field-hint">
              <strong>{DEP_TYPE_META[type].label}</strong>：{DEP_TYPE_META[type].description}。
            </span>
          </div>
          <div className="field">
            <span className="field-label" id={`${uid}-strength-label`}>
              依赖强度
            </span>
            <div className="segmented kdep-seg" role="group" aria-labelledby={`${uid}-strength-label`}>
              {DEP_STRENGTHS.map((item) => (
                <button
                  key={item}
                  type="button"
                  className={strength === item ? 'is-active' : ''}
                  aria-pressed={strength === item}
                  onClick={() => setStrength(item)}
                >
                  {DEP_STRENGTH_META[item].label}
                </button>
              ))}
            </div>
            <span className="field-hint">{STRENGTH_HINT[strength]}</span>
          </div>
        </div>

        <label className="checkbox-row kdep-check">
          <input
            type="checkbox"
            checked={skippable}
            onChange={(event) => setSkippable(event.target.checked)}
          />
          <span>
            允许跳过这条前置
            <span className="kdep-check-hint">
              勾选后，即使还没掌握它，也可以先学「{target.name}」；学习路径会标注「可跳过」，跳级时也会少一些拦阻。
            </span>
          </span>
        </label>

        <div className="field">
          <label className="field-label" htmlFor={`${uid}-note`}>
            备注 <span className="optional">选填，说明为什么需要它</span>
          </label>
          <textarea
            id={`${uid}-note`}
            className="textarea"
            rows={3}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="例如：导数本身就是「增量比的极限」，极限是它的直接前提。"
          />
          {fromNode && excerptOf(fromNode.summary, 70) && (
            <span className="field-hint kdep-from-summary">
              「{fromNode.name}」简介：{excerptOf(fromNode.summary, 70)}
            </span>
          )}
        </div>

        {error && (
          <div className="kform-inline-error" role="alert">
            <CircleAlert size={15} />
            {error}
          </div>
        )}
      </form>
    </Modal>
  );
}

export default DependencyModal;
