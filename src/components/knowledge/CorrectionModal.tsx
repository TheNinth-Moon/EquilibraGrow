import { useEffect, useId, useState, type FormEvent } from 'react';
import { Flag } from 'lucide-react';
import { useAppStore } from '../../store';
import type { CorrectionKind, KnowledgeNode } from '../../types';
import { Modal } from '../ui';
import { CORRECTION_KINDS, CORRECTION_KIND_META } from './meta';
import '../../styles/library.css';

export interface CorrectionModalProps {
  open: boolean;
  node: KnowledgeNode;
  onClose: () => void;
}

export function CorrectionModal({ open, node, onClose }: CorrectionModalProps) {
  const addCorrection = useAppStore((s) => s.addCorrection);
  const toast = useAppStore((s) => s.toast);
  const uid = useId();
  const formId = `${uid}-form`;

  const [kind, setKind] = useState<CorrectionKind>('inaccurate');
  const [note, setNote] = useState('');

  useEffect(() => {
    if (!open) return;
    setKind('inaccurate');
    setNote('');
  }, [open]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    addCorrection({ nodeId: node.id, kind, note: note.trim() });
    toast('已反馈，内容已标记为有争议，等待你核对');
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="md"
      className="kcorr-modal"
      icon={<Flag size={18} />}
      title="报告内容问题"
      subtitle={`这条反馈会记入「${node.name}」的纠错记录，并把它标记为「争议中」，直到你核对后恢复。`}
      footer={
        <>
          <div className="foot-left kform-foot-left">
            <span className="kform-foot-hint">核对完成后，可在知识页顶部选择「已核对，恢复」</span>
          </div>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            取消
          </button>
          <button type="submit" form={formId} className="btn btn-ochre">
            提交反馈
          </button>
        </>
      }
    >
      <form id={formId} className="kcorr-form" onSubmit={handleSubmit} noValidate>
        <div className="field">
          <span className="field-label" id={`${uid}-kind-label`}>
            问题类型
          </span>
          <div
            className="kcorr-kinds"
            role="radiogroup"
            aria-labelledby={`${uid}-kind-label`}
          >
            {CORRECTION_KINDS.map((item) => {
              const meta = CORRECTION_KIND_META[item];
              const active = kind === item;
              return (
                <button
                  key={item}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`kcorr-kind${active ? ' is-active' : ''}`}
                  onClick={() => setKind(item)}
                >
                  <span className="kcorr-kind-dot" aria-hidden="true" />
                  <span className="kcorr-kind-main">
                    <span className="kcorr-kind-label">{meta.label}</span>
                    <span className="kcorr-kind-hint">{meta.hint}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="field">
          <label className="field-label" htmlFor={`${uid}-note`}>
            补充说明 <span className="optional">选填，写下你注意到的具体位置</span>
          </label>
          <textarea
            id={`${uid}-note`}
            className="textarea kcorr-note"
            rows={4}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="例如：第二段说「连续一定可导」，这里好像说反了；或者：从极限直接跳到导数，中间少了一步。"
          />
          <span className="field-hint">
            反馈只保存在本机，不会发送到网络；提交后可以在「通知」里看到这条纠错提醒。
          </span>
        </div>
      </form>
    </Modal>
  );
}

export default CorrectionModal;
