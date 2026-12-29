import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { AlertCircle, ArrowRight, BookPlus, FolderPlus, Info, PencilLine } from 'lucide-react';
import { useAppStore, type NodePatch } from '../store';
import { findNodeByName } from '../lib/graph';
import {
  LEARNING_STATE_META,
  MASTERY_META,
  MASTERY_ORDER,
  learningState,
} from '../lib/mastery';
import type { KnowledgeNode, MasteryLevel } from '../types';
import { Modal } from './ui';
import { joinTokens, splitTokens } from './knowledge/meta';
import '../styles/library.css';

const NEW_DOMAIN = '__new_domain__';

export interface KnowledgeFormModalProps {
  open: boolean;
  mode: 'create' | 'edit';
  /** 编辑模式下的目标知识 */
  node?: KnowledgeNode;
  onClose: () => void;
  /** 创建成功 / 保存成功 / 选择打开已有知识时回调（参数为知识 id） */
  onSaved?: (id: string) => void;
  /** 创建模式下预填的名称（例如从空搜索「用 xxx 新建知识」进入） */
  initialName?: string;
}

export function KnowledgeFormModal({
  open,
  mode,
  node,
  onClose,
  onSaved,
  initialName,
}: KnowledgeFormModalProps) {
  const kb = useAppStore((s) => s.kb);
  const createNode = useAppStore((s) => s.createNode);
  const updateNode = useAppStore((s) => s.updateNode);
  const createDomain = useAppStore((s) => s.createDomain);
  const toast = useAppStore((s) => s.toast);

  const uid = useId();
  const fid = (key: string) => `${uid}-${key}`;
  const formId = `${uid}-form`;
  const nameRef = useRef<HTMLInputElement>(null);
  const isEdit = mode === 'edit';

  const [name, setName] = useState('');
  const [aliases, setAliases] = useState('');
  const [domainChoice, setDomainChoice] = useState<string>(NEW_DOMAIN);
  const [newDomainName, setNewDomainName] = useState('');
  const [summary, setSummary] = useState('');
  const [preface, setPreface] = useState('');
  const [keywords, setKeywords] = useState('');
  const [tags, setTags] = useState('');
  const [mastery, setMastery] = useState<MasteryLevel>('unseen');
  const [error, setError] = useState<string | null>(null);

  /* 每次打开、切换模式或切换知识时，用最新数据重置表单 */
  useEffect(() => {
    if (!open) return;
    setError(null);
    if (mode === 'edit' && node) {
      setName(node.name);
      setAliases(joinTokens(node.aliases));
      const hasDomain = kb.domains.some((d) => d.id === node.domainId);
      setDomainChoice(hasDomain ? node.domainId : (kb.domains[0]?.id ?? NEW_DOMAIN));
      setNewDomainName('');
      setSummary(node.summary ?? '');
      setPreface(node.preface ?? '');
      setKeywords(joinTokens(node.keywords));
      setTags(joinTokens(node.tags));
      setMastery(node.mastery);
    } else {
      setName(initialName ?? '');
      setAliases('');
      setDomainChoice(kb.domains[0]?.id ?? NEW_DOMAIN);
      setNewDomainName('');
      setSummary('');
      setPreface('');
      setKeywords('');
      setTags('');
      setMastery('unseen');
    }
    // 只在打开 / 切换目标时重置；领域列表的变化不应覆盖用户正在输入的内容
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, node?.id, initialName]);

  const trimmedName = name.trim();

  /* 同名 / 同别名检测（忽略标点、空白与大小写） */
  const existing = useMemo(() => {
    if (!open || !trimmedName) return undefined;
    const found = findNodeByName(kb, trimmedName);
    if (!found) return undefined;
    if (isEdit && node && found.id === node.id) return undefined;
    return found;
  }, [open, trimmedName, kb, isEdit, node]);

  const existingDomainName = existing
    ? (kb.domains.find((d) => d.id === existing.domainId)?.name ?? '未归类')
    : '';
  const existingStateLabel = existing ? LEARNING_STATE_META[learningState(existing)].label : '';

  const keywordTokens = useMemo(() => splitTokens(keywords), [keywords]);
  const tagTokens = useMemo(() => splitTokens(tags), [tags]);

  const handleOpenExisting = () => {
    if (!existing) return;
    const id = existing.id;
    onClose();
    onSaved?.(id);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    if (!trimmedName) {
      setError('请先填写知识名称。');
      nameRef.current?.focus();
      return;
    }
    if (existing) {
      setError(`知识库中已有「${existing.name}」，请直接打开已有知识，或换一个名称。`);
      return;
    }

    let domainId = domainChoice;
    if (domainChoice === NEW_DOMAIN) {
      const fresh = newDomainName.trim();
      if (!fresh) {
        setError('请填写新领域的名称，或改选一个已有领域。');
        return;
      }
      domainId = createDomain(fresh);
    } else if (!kb.domains.some((d) => d.id === domainChoice)) {
      setError('请选择一个学习领域。');
      return;
    }

    const aliasList = splitTokens(aliases);
    const keywordList = splitTokens(keywords);
    const tagList = splitTokens(tags);
    const summaryText = summary.trim();
    const prefaceText = preface.trim();

    if (isEdit && node) {
      if (!useAppStore.getState().kb.nodes.some((n) => n.id === node.id)) {
        setError('这条知识已经不存在，可能刚被删除。');
        return;
      }
      const patch: NodePatch = {};
      if (node.name !== trimmedName) patch.name = trimmedName;
      if (joinTokens(node.aliases) !== joinTokens(aliasList)) patch.aliases = aliasList;
      if (node.domainId !== domainId) patch.domainId = domainId;
      if ((node.summary ?? '') !== summaryText) patch.summary = summaryText;
      if ((node.preface ?? '') !== prefaceText) patch.preface = prefaceText;
      if (joinTokens(node.keywords) !== joinTokens(keywordList)) patch.keywords = keywordList;
      if (joinTokens(node.tags) !== joinTokens(tagList)) patch.tags = tagList;

      if (Object.keys(patch).length === 0) {
        toast('没有需要保存的修改', 'info');
        onClose();
        return;
      }
      updateNode(node.id, patch);
      toast(`已保存「${trimmedName}」的修改`);
      onSaved?.(node.id);
      onClose();
      return;
    }

    const id = createNode({
      name: trimmedName,
      aliases: aliasList,
      domainId,
      summary: summaryText,
      preface: prefaceText || undefined,
      keywords: keywordList,
      tags: tagList,
      mastery,
    });
    if (!id) {
      setError('创建失败，请稍后再试。');
      return;
    }
    toast(
      mastery === 'unseen'
        ? `已收录「${trimmedName}」`
        : `已收录「${trimmedName}」，并按「${MASTERY_META[mastery].label}」安排了首次复习`,
    );
    onSaved?.(id);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      className="kform-modal"
      icon={isEdit ? <PencilLine size={18} /> : <BookPlus size={18} />}
      title={isEdit ? '编辑知识' : '新建知识'}
      subtitle={
        isEdit
          ? '调整名称、别名、领域或简介；保存后会在版本记录里留下一条「手动编辑」。'
          : '把一条新知识收进你的版图。前置依赖与学习路径，可以在知识详情里继续补充。'
      }
      footer={
        <>
          <div className="foot-left kform-foot-left">
            {error ? (
              <span className="kform-foot-error" role="alert">
                <AlertCircle size={14} />
                {error}
              </span>
            ) : (
              <span className="kform-foot-hint">
                {isEdit ? '只保存你改动过的字段' : '带 [[关键词]] 的简介会显示为可点击词'}
              </span>
            )}
          </div>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            取消
          </button>
          <button
            type="submit"
            form={formId}
            className="btn btn-primary"
            disabled={Boolean(existing)}
            title={existing ? '已存在同名知识，请打开已有条目或修改名称' : undefined}
          >
            {isEdit ? '保存修改' : '创建知识'}
          </button>
        </>
      }
    >
      <form id={formId} className="kform" onSubmit={handleSubmit} noValidate>
        <div className="field">
          <div className="field-label">
            <label htmlFor={fid('name')}>
              名称 <span className="kform-req">必填</span>
            </label>
            <span className="optional">{isEdit ? '修改名称会记入版本历史' : '一个清晰、简短的知识名'}</span>
          </div>
          <input
            ref={nameRef}
            id={fid('name')}
            className="input"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              if (error) setError(null);
            }}
            placeholder="例如：梯度下降"
            autoComplete="off"
            autoFocus
            aria-invalid={existing ? true : undefined}
            aria-describedby={existing ? fid('dup') : undefined}
          />
        </div>

        {existing && (
          <div className="kform-dup" id={fid('dup')} role="status">
            <span className="kform-dup-icon">
              <Info size={17} />
            </span>
            <div className="kform-dup-main">
              <div className="kform-dup-title">知识库里已经有「{existing.name}」了</div>
              <div className="kform-dup-desc">
                它属于「{existingDomainName}」，当前状态是「{existingStateLabel}」。同名或别名相同的知识不会重复创建——你可以直接打开已有条目，或换一个名称。
              </div>
            </div>
            <button type="button" className="btn btn-sm btn-ochre kform-dup-btn" onClick={handleOpenExisting}>
              打开已有知识
              <ArrowRight size={13} />
            </button>
          </div>
        )}

        <div className="kform-row">
          <div className="field">
            <label className="field-label" htmlFor={fid('aliases')}>
              别名 <span className="optional">选填，逗号分隔</span>
            </label>
            <input
              id={fid('aliases')}
              className="input"
              value={aliases}
              onChange={(event) => setAliases(event.target.value)}
              placeholder="例如：limit，趋近"
              autoComplete="off"
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor={fid('domain')}>
              所属领域
            </label>
            <select
              id={fid('domain')}
              className="select"
              value={domainChoice}
              onChange={(event) => {
                setDomainChoice(event.target.value);
                if (error) setError(null);
              }}
            >
              {kb.domains.map((domain) => (
                <option key={domain.id} value={domain.id}>
                  {domain.name}
                </option>
              ))}
              <option value={NEW_DOMAIN}>＋ 新建领域…</option>
            </select>
          </div>
        </div>

        {domainChoice === NEW_DOMAIN && (
          <div className="kform-newdomain">
            <span className="kform-newdomain-icon">
              <FolderPlus size={15} />
            </span>
            <input
              className="input"
              value={newDomainName}
              onChange={(event) => {
                setNewDomainName(event.target.value);
                if (error) setError(null);
              }}
              placeholder="输入新领域名称，例如：概率论"
              aria-label="新领域名称"
              autoComplete="off"
            />
            <span className="field-hint">保存时创建，并把这条知识归入其中。</span>
          </div>
        )}

        <div className="field">
          <div className="field-label">
            <label htmlFor={fid('summary')}>简介</label>
            <span className="optional">支持 [[关键词]] 标记</span>
          </div>
          <textarea
            id={fid('summary')}
            className="textarea kform-summary"
            rows={5}
            value={summary}
            onChange={(event) => setSummary(event.target.value)}
            placeholder="用自己的话讲清楚这条知识：它是什么、为什么重要、和哪些知识有关联。用 [[关键词]] 可以让它变成可点击的链接。"
          />
          <span className="field-hint">
            例如写 <code className="kform-code">[[极限]]</code>，阅读时会链到已有知识；尚未收录的词也可以点击。
          </span>
        </div>

        <div className="field">
          <label className="field-label" htmlFor={fid('preface')}>
            前言 / 引子 <span className="optional">选填，一句话勾起兴趣</span>
          </label>
          <input
            id={fid('preface')}
            className="input"
            value={preface}
            onChange={(event) => setPreface(event.target.value)}
            placeholder="例如：想知道某一瞬间有多快，就要请出导数。"
            autoComplete="off"
          />
        </div>

        <div className="kform-row">
          <div className="field">
            <label className="field-label" htmlFor={fid('keywords')}>
              关键词 <span className="optional">选填，逗号分隔</span>
            </label>
            <input
              id={fid('keywords')}
              className="input"
              value={keywords}
              onChange={(event) => setKeywords(event.target.value)}
              placeholder="例如：导数，极限，连续"
              autoComplete="off"
            />
            {keywordTokens.length > 0 && (
              <div className="kform-tokens" aria-label="已识别的关键词">
                {keywordTokens.slice(0, 8).map((token) => (
                  <span className="tag" key={token}>
                    {token}
                  </span>
                ))}
                {keywordTokens.length > 8 && (
                  <span className="kform-more">+{keywordTokens.length - 8}</span>
                )}
              </div>
            )}
          </div>
          <div className="field">
            <label className="field-label" htmlFor={fid('tags')}>
              标签 <span className="optional">选填，逗号分隔</span>
            </label>
            <input
              id={fid('tags')}
              className="input"
              value={tags}
              onChange={(event) => setTags(event.target.value)}
              placeholder="例如：微积分，核心概念"
              autoComplete="off"
            />
            {tagTokens.length > 0 && (
              <div className="kform-tokens" aria-label="已识别的标签">
                {tagTokens.slice(0, 8).map((token) => (
                  <span className="tag kform-tag" key={token}>
                    {token}
                  </span>
                ))}
                {tagTokens.length > 8 && (
                  <span className="kform-more">+{tagTokens.length - 8}</span>
                )}
              </div>
            )}
          </div>
        </div>

        {!isEdit && (
          <div className="field">
            <label className="field-label" htmlFor={fid('mastery')}>
              初始掌握程度
            </label>
            <select
              id={fid('mastery')}
              className="select kform-mastery"
              value={mastery}
              onChange={(event) => setMastery(event.target.value as MasteryLevel)}
            >
              {MASTERY_ORDER.map((level) => (
                <option key={level} value={level}>
                  {MASTERY_META[level].label} · {MASTERY_META[level].description}
                </option>
              ))}
            </select>
            <span className="field-hint">
              {mastery === 'unseen'
                ? '先收进来、以后再说：不会安排复习，随时可以在知识详情里调整。'
                : '选择「未接触」以外的程度，会按该程度自动安排第一次复习。'}
            </span>
          </div>
        )}
      </form>
    </Modal>
  );
}

export default KnowledgeFormModal;
