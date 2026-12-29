import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, CircleAlert, Plus, Route, Trash2 } from 'lucide-react';
import { useAppStore } from '../../store';
import { domainColorHex } from '../../lib/graph';
import type { KnowledgeNode, LearningPath, PathKind } from '../../types';
import { Modal } from '../ui';
import '../../styles/library.css';

export interface PathModalProps {
  open: boolean;
  mode: 'create' | 'edit';
  /** 路径的目标知识 */
  target: KnowledgeNode;
  /** 编辑模式下的原路径 */
  path?: LearningPath;
  onClose: () => void;
}

interface StepDraft {
  key: number;
  nodeId: string;
  title: string;
  detail: string;
}

interface NodeGroup {
  id: string;
  name: string;
  color: string;
  nodes: KnowledgeNode[];
}

const PATH_KIND_META: Record<PathKind, { label: string; hint: string }> = {
  standard: { label: '标准路径', hint: '按常规先修顺序一步步走到目标' },
  alternative: { label: '替代路径', hint: '绕开某条主线，用另一条路线理解同一个目标' },
};

export function PathModal({ open, mode, target, path, onClose }: PathModalProps) {
  const kb = useAppStore((s) => s.kb);
  const addPath = useAppStore((s) => s.addPath);
  const updatePath = useAppStore((s) => s.updatePath);
  const toast = useAppStore((s) => s.toast);

  const uid = useId();
  const formId = `${uid}-form`;
  const isEdit = mode === 'edit';
  const stepSeq = useRef(0);
  const nextKey = () => {
    stepSeq.current += 1;
    return stepSeq.current;
  };

  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<PathKind>('standard');
  const [description, setDescription] = useState('');
  const [minutes, setMinutes] = useState('');
  const [recommended, setRecommended] = useState(false);
  const [steps, setSteps] = useState<StepDraft[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (mode === 'edit' && path) {
      setTitle(path.title);
      setKind(path.kind);
      setDescription(path.description ?? '');
      setMinutes(path.estimatedMinutes && path.estimatedMinutes > 0 ? String(path.estimatedMinutes) : '');
      setRecommended(Boolean(path.recommended));
      setSteps(
        path.steps.map((step) => ({
          key: nextKey(),
          nodeId: step.nodeId ?? '',
          title: step.title,
          detail: step.detail,
        })),
      );
    } else {
      setTitle('');
      setKind('standard');
      setDescription('');
      setMinutes('');
      setRecommended(false);
      setSteps([{ key: nextKey(), nodeId: '', title: '', detail: '' }]);
    }
    // 只在打开 / 切换目标时重置
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, path?.id, target.id]);

  const groups = useMemo<NodeGroup[]>(() => {
    const list: NodeGroup[] = [];
    for (const domain of kb.domains) {
      const nodes = kb.nodes.filter((n) => n.domainId === domain.id);
      if (nodes.length) {
        list.push({ id: domain.id, name: domain.name, color: domainColorHex(domain.color), nodes });
      }
    }
    const known = new Set(kb.domains.map((d) => d.id));
    const unknown = kb.nodes.filter((n) => !known.has(n.domainId));
    if (unknown.length) {
      list.push({ id: '__unknown', name: '未归类', color: domainColorHex('moss'), nodes: unknown });
    }
    return list;
  }, [kb.domains, kb.nodes]);

  const updateStep = (key: number, patch: Partial<Omit<StepDraft, 'key'>>) => {
    setSteps((prev) => prev.map((step) => (step.key === key ? { ...step, ...patch } : step)));
    if (error) setError(null);
  };

  const addStep = () => {
    setSteps((prev) => [...prev, { key: nextKey(), nodeId: '', title: '', detail: '' }]);
    if (error) setError(null);
  };

  const removeStep = (key: number) => {
    setSteps((prev) => prev.filter((step) => step.key !== key));
  };

  const moveStep = (index: number, direction: -1 | 1) => {
    setSteps((prev) => {
      const targetIndex = index + direction;
      if (targetIndex < 0 || targetIndex >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[targetIndex]] = [next[targetIndex], next[index]];
      return next;
    });
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    const titleText = title.trim();
    if (!titleText) {
      setError('请填写路径标题。');
      return;
    }
    if (steps.length === 0) {
      setError('至少添加一个学习步骤。');
      return;
    }
    for (let index = 0; index < steps.length; index += 1) {
      const step = steps[index];
      if (!step.title.trim() && !step.detail.trim()) {
        setError(`第 ${index + 1} 步还是空的：请填写步骤标题或说明。`);
        return;
      }
    }
    let estimatedMinutes: number | undefined;
    if (minutes.trim() !== '') {
      const parsed = Number(minutes);
      if (!Number.isFinite(parsed) || parsed < 0) {
        setError('预计用时请填写一个不小于 0 的分钟数。');
        return;
      }
      if (parsed > 0) estimatedMinutes = Math.round(parsed);
    }

    const payload = {
      title: titleText,
      kind,
      description: description.trim() || undefined,
      steps: steps.map((step) => ({
        nodeId: step.nodeId || undefined,
        title: step.title.trim(),
        detail: step.detail.trim(),
      })),
      estimatedMinutes,
      recommended,
    };

    if (isEdit && path) {
      if (!useAppStore.getState().kb.paths.some((p) => p.id === path.id)) {
        setError('这条学习路径已被移除，可能刚被删除。');
        return;
      }
      updatePath(path.id, payload);
      toast(`已保存学习路径「${titleText}」的修改`);
      onClose();
      return;
    }

    addPath({ targetId: target.id, ...payload });
    toast(`已为「${target.name}」添加学习路径「${titleText}」`);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      className="kpath-modal"
      icon={<Route size={18} />}
      title={isEdit ? '编辑学习路径' : '添加学习路径'}
      subtitle={
        isEdit
          ? `调整「${target.name}」的学习路线：标题、类型、步骤顺序或每步的说明。`
          : `为「${target.name}」安排一条从起点到终点的路线；步骤可以关联知识，也可以是练习、阅读等动作。`
      }
      footer={
        <>
          <div className="foot-left kform-foot-left">
            {error ? (
              <span className="kform-foot-error" role="alert">
                <CircleAlert size={14} />
                {error}
              </span>
            ) : (
              <span className="kform-foot-hint">
                共 {steps.length} 步 · 关联了{' '}
                {steps.filter((step) => Boolean(step.nodeId)).length} 个知识
              </span>
            )}
          </div>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            取消
          </button>
          <button type="submit" form={formId} className="btn btn-primary">
            {isEdit ? '保存修改' : '添加路径'}
          </button>
        </>
      }
    >
      <form id={formId} className="kpath-form" onSubmit={handleSubmit} noValidate>
        <div className="kpath-top">
          <div className="field">
            <label className="field-label" htmlFor={`${uid}-title`}>
              路径标题 <span className="kform-req">必填</span>
            </label>
            <input
              id={`${uid}-title`}
              className="input"
              value={title}
              onChange={(event) => {
                setTitle(event.target.value);
                if (error) setError(null);
              }}
              placeholder="例如：从函数到导数"
              autoComplete="off"
              autoFocus
            />
          </div>

          <div className="kpath-meta-row">
            <div className="field">
              <span className="field-label" id={`${uid}-kind-label`}>
                路径类型
              </span>
              <div className="segmented kpath-kind" role="group" aria-labelledby={`${uid}-kind-label`}>
                {(['standard', 'alternative'] as PathKind[]).map((item) => (
                  <button
                    key={item}
                    type="button"
                    className={kind === item ? 'is-active' : ''}
                    aria-pressed={kind === item}
                    onClick={() => setKind(item)}
                  >
                    {PATH_KIND_META[item].label}
                  </button>
                ))}
              </div>
              <span className="field-hint">{PATH_KIND_META[kind].hint}。</span>
            </div>
            <div className="field kpath-minutes-field">
              <label className="field-label" htmlFor={`${uid}-minutes`}>
                预计用时 <span className="optional">分钟，选填</span>
              </label>
              <input
                id={`${uid}-minutes`}
                className="input"
                type="number"
                min={0}
                step={5}
                inputMode="numeric"
                value={minutes}
                onChange={(event) => {
                  setMinutes(event.target.value);
                  if (error) setError(null);
                }}
                placeholder="例如：45"
              />
            </div>
          </div>

          <div className="field">
            <label className="field-label" htmlFor={`${uid}-desc`}>
              路径简介 <span className="optional">选填，一两句话说明这条路线怎么走</span>
            </label>
            <textarea
              id={`${uid}-desc`}
              className="textarea"
              rows={2}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="例如：先用极限把「无限靠近」说清楚，再顺势得到导数；这是最稳的一条微积分入门路线。"
            />
          </div>

          <label className="checkbox-row kpath-rec">
            <input
              type="checkbox"
              checked={recommended}
              onChange={(event) => setRecommended(event.target.checked)}
            />
            <span>
              设为推荐路径
              <span className="kpath-rec-hint">在知识详情与知识地图中会优先展示，并带上「推荐」标记。</span>
            </span>
          </label>
        </div>

        <div className="kpath-steps-head">
          <div>
            <div className="kpath-steps-title">
              学习步骤 <span className="kform-req">至少 1 步</span>
            </div>
            <p className="kpath-steps-desc">
              按学习顺序排列。每一步都可以关联一条知识（之后可在知识地图里点击进入），也可以只写一个动作，例如「做三道求导练习」；每一步的标题与说明至少填写一项。
            </p>
          </div>
          <button type="button" className="btn btn-secondary btn-sm kpath-add-step" onClick={addStep}>
            <Plus size={14} />
            添加步骤
          </button>
        </div>

        {steps.length === 0 ? (
          <div className="kpath-steps-empty">
            <span>还没有步骤。</span>
            <button type="button" className="link-btn" onClick={addStep}>
              <Plus size={13} />
              添加第一步
            </button>
          </div>
        ) : (
          <ol className="kpath-steps">
            {steps.map((step, index) => (
              <li className="kpath-step" key={step.key}>
                <div className="kpath-step-rail" aria-hidden="true">
                  <span className="kpath-step-num serif">{index + 1}</span>
                  {index < steps.length - 1 && <span className="kpath-step-line" />}
                </div>
                <div className="kpath-step-card">
                  <div className="kpath-step-head">
                    <span className="kpath-step-caption">步骤 {index + 1}</span>
                    <div className="kpath-step-tools">
                      <button
                        type="button"
                        className="icon-btn is-bordered kpath-tool"
                        onClick={() => moveStep(index, -1)}
                        disabled={index === 0}
                        aria-label={`上移步骤 ${index + 1}`}
                        title="上移"
                      >
                        <ArrowUp size={14} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn is-bordered kpath-tool"
                        onClick={() => moveStep(index, 1)}
                        disabled={index === steps.length - 1}
                        aria-label={`下移步骤 ${index + 1}`}
                        title="下移"
                      >
                        <ArrowDown size={14} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn is-bordered is-danger kpath-tool"
                        onClick={() => removeStep(step.key)}
                        aria-label={`删除步骤 ${index + 1}`}
                        title="删除这一步"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>

                  <div className="kpath-step-grid">
                    <div className="field kpath-step-node">
                      <label className="field-label" htmlFor={`${uid}-step-${step.key}-node`}>
                        关联知识 <span className="optional">选填</span>
                      </label>
                      <select
                        id={`${uid}-step-${step.key}-node`}
                        className="select"
                        value={step.nodeId}
                        onChange={(event) => updateStep(step.key, { nodeId: event.target.value })}
                      >
                        <option value="">不关联知识（动作 / 练习 / 阅读）</option>
                        {groups.map((group) => (
                          <optgroup key={group.id} label={group.name}>
                            {group.nodes.map((node) => (
                              <option key={node.id} value={node.id}>
                                {node.name}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                    </div>
                    <div className="field kpath-step-title">
                      <label className="field-label" htmlFor={`${uid}-step-${step.key}-title`}>
                        步骤标题 <span className="optional">选填</span>
                      </label>
                      <input
                        id={`${uid}-step-${step.key}-title`}
                        className="input"
                        value={step.title}
                        onChange={(event) => updateStep(step.key, { title: event.target.value })}
                        placeholder="例如：极限：把「无限靠近」变成精确语言"
                        autoComplete="off"
                      />
                    </div>
                    <div className="field kpath-step-detail">
                      <label className="field-label" htmlFor={`${uid}-step-${step.key}-detail`}>
                        步骤说明 <span className="optional">选填</span>
                      </label>
                      <textarea
                        id={`${uid}-step-${step.key}-detail`}
                        className="textarea"
                        rows={2}
                        value={step.detail}
                        onChange={(event) => updateStep(step.key, { detail: event.target.value })}
                        placeholder="这一步具体做什么、要理解到什么程度…"
                      />
                    </div>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        )}

        <button type="button" className="kpath-add-step kpath-add-step--bottom" onClick={addStep}>
          <Plus size={14} />
          添加步骤
        </button>
      </form>
    </Modal>
  );
}

export default PathModal;
