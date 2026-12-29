import { useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CircleAlert,
  CircleCheck,
  Clock3,
  FileText,
  Hourglass,
  Map as MapIcon,
  Plus,
  RotateCcw,
  Search,
  SearchX,
  ShieldAlert,
  Unlink,
  Wrench,
  X,
} from 'lucide-react';
import { useAppStore } from '../store';
import { EmptyState, PageHeader } from '../components/ui';
import { ConfirmationBadge, DomainDot, LearningStateBadge } from '../components/badges';
import {
  domainColorHex,
  getPrerequisites,
  isIsolatedNode,
} from '../lib/graph';
import { LEARNING_STATE_META, MASTERY_META, learningState } from '../lib/mastery';
import { formatDate } from '../lib/date';
import type { DomainColor, KnowledgeBaseState, KnowledgeNode } from '../types';
import { KnowledgeFormModal } from '../components/KnowledgeFormModal';
import { excerptOf } from '../components/knowledge/meta';
import '../styles/library.css';

/* ------------------------------------------------------------------ */

type StatusFilter =
  | 'all'
  | 'understood'
  | 'partial'
  | 'due'
  | 'pending'
  | 'isolated'
  | 'disputed'
  | 'unconfirmed';

const STATUS_FILTERS: { id: StatusFilter; label: string; title: string }[] = [
  { id: 'all', label: '全部', title: '显示所有知识' },
  { id: 'understood', label: '已理解', title: '能够复述、应用或迁移的正式知识' },
  { id: 'partial', label: '部分理解', title: '有印象但还不够稳定的正式知识' },
  { id: 'due', label: '待复习', title: '到了复习时间的正式知识' },
  { id: 'pending', label: '待稳定', title: '跳级得到的通俗理解，尚未转正' },
  { id: 'isolated', label: '孤立', title: '还没有任何前置或后继关系的正式知识' },
  { id: 'disputed', label: '争议', title: '收到纠错反馈、等待核对的正式知识' },
  { id: 'unconfirmed', label: '未确认', title: '尚未经你确认的内容（含待稳定与 AI 初检）' },
];

interface DomainLike {
  id: string;
  name: string;
  color: DomainColor;
  description?: string;
}

const UNKNOWN_DOMAIN = '__unknown_domain__';

function nodeMatchesQuery(node: KnowledgeNode, query: string): boolean {
  if (!query) return true;
  const haystack = [
    node.name,
    ...node.aliases,
    node.summary,
    node.plainSummary ?? '',
    ...node.keywords,
    ...node.tags,
  ]
    .join('\n')
    .toLowerCase();
  return query
    .split(/\s+/)
    .filter(Boolean)
    .every((part) => haystack.includes(part));
}

function nodeMatchesStatus(node: KnowledgeNode, status: StatusFilter, isolated: boolean): boolean {
  switch (status) {
    case 'understood':
      return learningState(node) === 'understood';
    case 'partial':
      return learningState(node) === 'partial';
    case 'due':
      return learningState(node) === 'due';
    case 'pending':
      return node.stage === 'pending_stable';
    case 'isolated':
      return node.stage === 'formal' && isolated;
    case 'disputed':
      return node.confirmation === 'disputed';
    case 'unconfirmed':
      return node.confirmation === 'unconfirmed' || node.confirmation === 'ai_confirmed';
    case 'all':
    default:
      return true;
  }
}

/* ------------------------------ 知识卡片 ------------------------------ */

function KnowledgeCard({
  node,
  kb,
  domainColor,
}: {
  node: KnowledgeNode;
  kb: KnowledgeBaseState;
  domainColor: DomainColor;
}) {
  const state = learningState(node);
  const pending = node.stage === 'pending_stable';
  const disputed = node.confirmation === 'disputed';
  const isolated = node.stage === 'formal' && isIsolatedNode(kb, node.id);
  const prereqCount = getPrerequisites(kb, node.id).length;
  const accent = pending ? '#b97b34' : disputed ? '#b15044' : domainColorHex(domainColor);
  const summary = excerptOf(node.summary || node.plainSummary || '', 120);
  const showConfirm = !pending && node.confirmation !== 'human_confirmed';

  const classes = [
    'lib-card',
    pending ? 'lib-card--pending' : '',
    disputed ? 'lib-card--disputed' : '',
    isolated ? 'lib-card--isolated' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <Link
      to={`/knowledge/${node.id}`}
      className={classes}
      style={{ '--lib-accent': accent } as CSSProperties}
      aria-label={`打开知识「${node.name}」，${LEARNING_STATE_META[state].label}`}
    >
      <span className="lib-card-rule" aria-hidden="true" />
      <span className="lib-card-top">
        <span className="lib-card-badges">
          <LearningStateBadge node={node} />
          {showConfirm && <ConfirmationBadge level={node.confirmation} stage={node.stage} />}
          {isolated && (
            <span className="badge badge--outline lib-card-iso" title="还没有任何前置或后继关系">
              孤立
            </span>
          )}
        </span>
        <span className="lib-card-go" aria-hidden="true">
          <ArrowUpRight size={15} />
        </span>
      </span>

      <span className="lib-card-body">
        <span className="lib-card-name serif">{node.name}</span>
        {node.aliases.length > 0 && (
          <span className="lib-card-aliases truncate">{node.aliases.join(' / ')}</span>
        )}
        <span className={`lib-card-summary clamp-2${summary ? '' : ' is-empty'}`}>
          {summary || '还没有简介，点开补充这条知识的说明。'}
        </span>
      </span>

      {pending && (
        <span className="lib-card-pending-note">
          <Hourglass size={12} />
          跳级得到的通俗理解，尚未转正
        </span>
      )}

      <span className="lib-card-meta">
        <span className="lib-card-meta-item">
          <span className="lib-card-meta-k">掌握</span>
          {MASTERY_META[node.mastery].label}
        </span>
        <span className="lib-card-meta-item">
          <span className="lib-card-meta-k">前置</span>
          {prereqCount > 0 ? `${prereqCount} 条` : '暂无'}
        </span>
        <span className="lib-card-date">
          <Clock3 size={12} />
          {formatDate(node.updatedAt)}
        </span>
      </span>
    </Link>
  );
}

/* ------------------------------- 页面 ------------------------------- */

export function LibraryPage() {
  const kb = useAppStore((s) => s.kb);
  const navigate = useNavigate();

  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [domainFilter, setDomainFilter] = useState<string>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [prefillName, setPrefillName] = useState('');
  const listRef = useRef<HTMLDivElement | null>(null);

  /* ---------- 领域（含未归类兜底） ---------- */
  const domainsForDisplay = useMemo<DomainLike[]>(() => {
    const list: DomainLike[] = kb.domains.map((d) => ({
      id: d.id,
      name: d.name,
      color: d.color,
      description: d.description,
    }));
    const hasUnknown = kb.nodes.some((n) => !kb.domains.some((d) => d.id === n.domainId));
    if (hasUnknown) {
      list.push({
        id: UNKNOWN_DOMAIN,
        name: '未归类',
        color: 'moss',
        description: '这些知识还没有归入任何领域，可以点开条目，在「所属领域」里调整。',
      });
    }
    return list;
  }, [kb.domains, kb.nodes]);

  const activeDomain =
    domainFilter === 'all' || domainsForDisplay.some((d) => d.id === domainFilter)
      ? domainFilter
      : 'all';

  const nodeInDomain = (node: KnowledgeNode, domainId: string): boolean => {
    if (domainId === 'all') return true;
    if (domainId === UNKNOWN_DOMAIN) return !kb.domains.some((d) => d.id === node.domainId);
    return node.domainId === domainId;
  };

  const isolatedIds = useMemo(() => {
    const set = new Set<string>();
    for (const n of kb.nodes) {
      if (n.stage === 'formal' && isIsolatedNode(kb, n.id)) set.add(n.id);
    }
    return set;
  }, [kb]);

  /* ---------- 统计 ---------- */
  const stats = useMemo(() => {
    let formal = 0;
    let understood = 0;
    let due = 0;
    let pending = 0;
    let disputed = 0;
    let unconfirmedFormal = 0;
    for (const n of kb.nodes) {
      if (n.stage === 'pending_stable') pending += 1;
      else formal += 1;
      const state = learningState(n);
      if (state === 'understood') understood += 1;
      if (state === 'due') due += 1;
      if (n.confirmation === 'disputed') disputed += 1;
      if (n.stage === 'formal' && (n.confirmation === 'unconfirmed' || n.confirmation === 'ai_confirmed')) {
        unconfirmedFormal += 1;
      }
    }
    return {
      total: kb.nodes.length,
      formal,
      understood,
      due,
      pending,
      disputed,
      unconfirmedFormal,
      isolated: isolatedIds.size,
      pendingDrafts: kb.drafts.filter((d) => d.status === 'pending').length,
    };
  }, [kb, isolatedIds]);

  /* ---------- 搜索与筛选 ---------- */
  const q = search.trim().toLowerCase();

  const statusCounts = useMemo(() => {
    const counts = Object.fromEntries(STATUS_FILTERS.map((f) => [f.id, 0])) as Record<StatusFilter, number>;
    for (const n of kb.nodes) {
      if (!nodeInDomain(n, activeDomain)) continue;
      if (!nodeMatchesQuery(n, q)) continue;
      for (const f of STATUS_FILTERS) {
        if (nodeMatchesStatus(n, f.id, isolatedIds.has(n.id))) counts[f.id] += 1;
      }
    }
    return counts;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kb, activeDomain, q, isolatedIds]);

  const domainCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const d of domainsForDisplay) counts[d.id] = 0;
    let all = 0;
    for (const n of kb.nodes) {
      if (!nodeMatchesStatus(n, status, isolatedIds.has(n.id))) continue;
      if (!nodeMatchesQuery(n, q)) continue;
      const key = kb.domains.some((d) => d.id === n.domainId) ? n.domainId : UNKNOWN_DOMAIN;
      counts[key] = (counts[key] ?? 0) + 1;
      all += 1;
    }
    return { counts, all };
  }, [kb, domainsForDisplay, status, q, isolatedIds]);

  const matched = useMemo(
    () =>
      kb.nodes.filter(
        (n) =>
          nodeInDomain(n, activeDomain) &&
          nodeMatchesStatus(n, status, isolatedIds.has(n.id)) &&
          nodeMatchesQuery(n, q),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [kb, activeDomain, status, q, isolatedIds],
  );

  const groups = useMemo(
    () =>
      domainsForDisplay
        .map((domain) => ({
          domain,
          nodes: matched.filter((n) => nodeInDomain(n, domain.id)),
        }))
        .filter((group) => group.nodes.length > 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [domainsForDisplay, matched, kb.domains],
  );

  const filtersActive = status !== 'all' || activeDomain !== 'all' || q.length > 0;
  const activeStatusMeta = STATUS_FILTERS.find((f) => f.id === status);
  const activeDomainMeta = domainsForDisplay.find((d) => d.id === activeDomain);

  const scrollToList = () => {
    window.requestAnimationFrame(() => {
      listRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const resetFilters = () => {
    setSearch('');
    setStatus('all');
    setDomainFilter('all');
  };

  /** 从统计卡 / 维护提示进入某个状态：清掉其他筛选并切换，若已是该状态则还原为全部 */
  const focusStatus = (next: StatusFilter) => {
    setSearch('');
    setDomainFilter('all');
    setStatus((prev) => (prev === next ? 'all' : next));
    scrollToList();
  };

  const focusAll = () => {
    resetFilters();
    scrollToList();
  };

  const openCreate = (name = '') => {
    setPrefillName(name);
    setCreateOpen(true);
  };

  /* ---------- 顶部统计卡 ---------- */
  const statCards: {
    key: string;
    label: string;
    kicker: string;
    value: number;
    unit: string;
    tone: 'pine' | 'moss' | 'rose' | 'ochre';
    icon: ReactNode;
    note: string;
    active: boolean;
    onClick: () => void;
    title: string;
  }[] = [
    {
      key: 'formal',
      label: '正式知识',
      kicker: 'FORMAL',
      value: stats.formal,
      unit: '条',
      tone: 'pine',
      icon: <BookOpen size={17} />,
      note:
        stats.total === 0
          ? '先收录第一条知识，版图就会亮起来'
          : stats.pending > 0
            ? `另有 ${stats.pending} 条待稳定尚未转正`
            : '所有知识都已转入正式知识库',
      active: status === 'all' && activeDomain === 'all' && q.length === 0,
      onClick: focusAll,
      title: '查看全部知识',
    },
    {
      key: 'understood',
      label: '已理解',
      kicker: 'UNDERSTOOD',
      value: stats.understood,
      unit: '条',
      tone: 'moss',
      icon: <CircleCheck size={17} />,
      note: '能复述、能应用或能迁移的正式知识',
      active: status === 'understood',
      onClick: () => focusStatus('understood'),
      title: '筛选已理解的知识',
    },
    {
      key: 'due',
      label: '待复习',
      kicker: 'DUE',
      value: stats.due,
      unit: '条',
      tone: 'rose',
      icon: <Clock3 size={17} />,
      note: stats.due > 0 ? '到了复习时间，花几分钟回顾一下' : '今天没有到期的复习',
      active: status === 'due',
      onClick: () => focusStatus('due'),
      title: '筛选待复习的知识',
    },
    {
      key: 'pending',
      label: '待稳定',
      kicker: 'PENDING',
      value: stats.pending,
      unit: '条',
      tone: 'ochre',
      icon: <Hourglass size={17} />,
      note: stats.pending > 0 ? '跳级得到的通俗理解，尚未转正' : '没有等待转正的内容',
      active: status === 'pending',
      onClick: () => focusStatus('pending'),
      title: '筛选待稳定的知识',
    },
  ];

  const showMaintenance =
    stats.pending > 0 || stats.pendingDrafts > 0 || stats.disputed > 0 || stats.isolated > 0;

  /* ---------- 头部副标题 ---------- */
  const subtitle =
    stats.total === 0 ? (
      '从第一条知识开始，慢慢画出属于你的知识版图。'
    ) : (
      <>
        共收录 <strong>{stats.total}</strong> 条知识，分布在 <strong>{kb.domains.length}</strong> 个领域；
        <strong>{stats.formal}</strong> 条已转正、<strong>{stats.pending}</strong> 条待稳定，
        <strong>{stats.understood}</strong> 条已理解，<strong>{stats.due}</strong> 条到了复习时间。
      </>
    );

  return (
    <div className="page lib-page">
      <PageHeader
        eyebrow="LIBRARY · 个人知识库"
        title="你的知识版图"
        subtitle={subtitle}
        actions={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => navigate('/graph')}>
              <MapIcon size={15} />
              打开知识地图
            </button>
            <button type="button" className="btn btn-primary" onClick={() => openCreate()}>
              <Plus size={16} />
              新建知识
            </button>
          </>
        }
      />

      {/* 统计行 */}
      <div className="lib-stats" role="group" aria-label="知识库概览">
        {statCards.map((card) => (
          <button
            key={card.key}
            type="button"
            className={`lib-stat${card.active ? ' is-active' : ''}`}
            data-tone={card.tone}
            onClick={card.onClick}
            aria-pressed={card.active}
            title={card.title}
          >
            <span className="lib-stat-top">
              <span className="lib-stat-icon">{card.icon}</span>
              <span className="lib-stat-kicker mono">{card.kicker}</span>
            </span>
            <span className="lib-stat-value serif">
              {card.value}
              <span className="lib-stat-unit">{card.unit}</span>
            </span>
            <span className="lib-stat-label">{card.label}</span>
            <span className="lib-stat-note">{card.note}</span>
          </button>
        ))}
      </div>

      {/* 基础维护提示 */}
      {showMaintenance && (
        <section className="lib-maint" aria-label="基础维护提示">
          <div className="lib-maint-lead">
            <span className="lib-maint-icon" aria-hidden="true">
              <Wrench size={17} />
            </span>
            <div className="lib-maint-copy">
              <div className="lib-maint-title">
                需要留意
                <span className="lib-maint-kicker mono">MAINTENANCE</span>
              </div>
              <p className="lib-maint-desc">
                有几处内容还可以再照看。维护动作都由你确认，不会自动改写或删除你的知识。
              </p>
            </div>
          </div>
          <div className="lib-maint-items">
            {stats.pending > 0 && (
              <button
                type="button"
                className="lib-maint-chip"
                data-kind="amber"
                onClick={() => focusStatus('pending')}
              >
                <Hourglass size={13} />
                待稳定
                <b>{stats.pending}</b>
                <ArrowRight size={12} />
              </button>
            )}
            {stats.pendingDrafts > 0 && (
              <button
                type="button"
                className="lib-maint-chip"
                data-kind="pine"
                onClick={() => navigate('/drafts')}
              >
                <FileText size={13} />
                待整理
                <b>{stats.pendingDrafts}</b>
                <ArrowRight size={12} />
              </button>
            )}
            {stats.disputed > 0 && (
              <button
                type="button"
                className="lib-maint-chip"
                data-kind="rose"
                onClick={() => focusStatus('disputed')}
              >
                <ShieldAlert size={13} />
                争议中
                <b>{stats.disputed}</b>
                <ArrowRight size={12} />
              </button>
            )}
            {stats.isolated > 0 && (
              <button
                type="button"
                className="lib-maint-chip"
                data-kind="muted"
                onClick={() => focusStatus('isolated')}
              >
                <Unlink size={13} />
                孤立知识
                <b>{stats.isolated}</b>
                <ArrowRight size={12} />
              </button>
            )}
            {stats.unconfirmedFormal > 0 && (
              <button
                type="button"
                className="lib-maint-chip"
                data-kind="muted"
                onClick={() => focusStatus('unconfirmed')}
              >
                <CircleAlert size={13} />
                未确认
                <b>{stats.unconfirmedFormal}</b>
                <ArrowRight size={12} />
              </button>
            )}
            {stats.pending > 0 && (
              <button type="button" className="lib-maint-link" onClick={() => navigate('/pending')}>
                去待巩固处理
                <ArrowRight size={13} />
              </button>
            )}
          </div>
        </section>
      )}

      {/* 搜索与筛选 */}
      <section className="lib-toolbar" aria-label="搜索与筛选">
        <div className="lib-search">
          <Search size={17} className="lib-search-icon" aria-hidden="true" />
          <input
            type="text"
            inputMode="search"
            className="lib-search-input"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="搜索知识名称、别名、简介或关键词…"
            aria-label="搜索知识"
            autoComplete="off"
          />
          {search && (
            <button
              type="button"
              className="lib-search-clear"
              onClick={() => setSearch('')}
              aria-label="清空搜索"
              title="清空搜索"
            >
              <X size={14} />
            </button>
          )}
          <span className="lib-search-count" aria-live="polite">
            {filtersActive ? `${matched.length} / ${stats.total}` : `${stats.total} 条`}
          </span>
        </div>

        <div className="lib-filter-row">
          <span className="lib-filter-label">状态</span>
          <div className="lib-chips" role="group" aria-label="按学习状态筛选">
            {STATUS_FILTERS.map((filter) => (
              <button
                key={filter.id}
                type="button"
                className={`chip lib-chip${status === filter.id ? ' is-active' : ''}`}
                onClick={() => setStatus(filter.id)}
                aria-pressed={status === filter.id}
                title={filter.title}
              >
                {filter.label}
                <span className="lib-chip-count">{statusCounts[filter.id] ?? 0}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="lib-filter-row">
          <span className="lib-filter-label">领域</span>
          <div className="lib-chips" role="group" aria-label="按领域筛选">
            <button
              type="button"
              className={`chip lib-chip lib-chip--domain${activeDomain === 'all' ? ' is-active' : ''}`}
              onClick={() => setDomainFilter('all')}
              aria-pressed={activeDomain === 'all'}
            >
              全部领域
              <span className="lib-chip-count">{domainCounts.all}</span>
            </button>
            {domainsForDisplay.map((domain) => (
              <button
                key={domain.id}
                type="button"
                className={`chip lib-chip lib-chip--domain${activeDomain === domain.id ? ' is-active' : ''}`}
                onClick={() => setDomainFilter(domain.id)}
                aria-pressed={activeDomain === domain.id}
              >
                <DomainDot color={domain.color} size={7} />
                {domain.name}
                <span className="lib-chip-count">{domainCounts.counts[domain.id] ?? 0}</span>
              </button>
            ))}
          </div>
        </div>

        {filtersActive && (
          <div className="lib-toolbar-foot">
            <span className="lib-toolbar-foot-text">
              正在筛选：
              {activeDomainMeta && activeDomain !== 'all' && <>领域「{activeDomainMeta.name}」</>}
              {status !== 'all' && activeStatusMeta && <>状态「{activeStatusMeta.label}」</>}
              {q && <>搜索「{search.trim()}」</>}
            </span>
            <button type="button" className="link-btn lib-reset" onClick={resetFilters}>
              <RotateCcw size={13} />
              重置筛选
            </button>
          </div>
        )}
      </section>

      {/* 内容 */}
      <div className="lib-list" ref={listRef}>
        {stats.total === 0 ? (
          <div className="card lib-empty-card">
            <EmptyState
              icon={<BookOpen size={24} />}
              title="知识版图还是一张白纸"
              description="新建一条知识，或者去学习问答里提一个问题，把回答整理成自己的第一条知识。"
              action={
                <div className="lib-empty-actions">
                  <button type="button" className="btn btn-primary" onClick={() => openCreate()}>
                    <Plus size={15} />
                    新建知识
                  </button>
                  <button type="button" className="btn btn-secondary" onClick={() => navigate('/')}>
                    去学习问答
                    <ArrowRight size={14} />
                  </button>
                </div>
              }
            />
          </div>
        ) : matched.length === 0 ? (
          <div className="card lib-empty-card">
            <EmptyState
              icon={<SearchX size={24} />}
              title="没有找到匹配的知识"
              description={`当前筛选下没有知识。可以换个关键词，或清除筛选查看全部 ${stats.total} 条知识。`}
              action={
                <div className="lib-empty-actions">
                  <button type="button" className="btn btn-secondary" onClick={resetFilters}>
                    <RotateCcw size={14} />
                    清除筛选
                  </button>
                  {q && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => openCreate(search.trim())}
                    >
                      <Plus size={15} />
                      用「{search.trim()}」新建知识
                    </button>
                  )}
                </div>
              }
            />
          </div>
        ) : (
          <>
            <div className="lib-result">
              <span className="lib-result-text">
                {filtersActive ? (
                  <>
                    筛选结果 <strong>{matched.length}</strong> 条
                    {activeDomain !== 'all' && activeDomainMeta && <> · 领域「{activeDomainMeta.name}」</>}
                    {status !== 'all' && activeStatusMeta && <> · 状态「{activeStatusMeta.label}」</>}
                    {q && <> · 搜索「{search.trim()}」</>}
                  </>
                ) : (
                  <>
                    全部知识 <strong>{matched.length}</strong> 条 · 按 {groups.length} 个领域分组
                  </>
                )}
              </span>
              <span className="lib-result-hint">
                <span className="lib-result-line" aria-hidden="true" />
                点击卡片查看知识详情
              </span>
            </div>

            {groups.map(({ domain, nodes }) => (
              <section className="lib-domain" key={domain.id} aria-label={`${domain.name}领域`}>
                <div className="lib-domain-head">
                  <div className="lib-domain-title-wrap">
                    <span
                      className="lib-domain-bar"
                      style={{ background: domainColorHex(domain.color) }}
                      aria-hidden="true"
                    />
                    <div className="lib-domain-text">
                      <h2 className="lib-domain-name serif">
                        {domain.name}
                        <span
                          className="lib-domain-count"
                          style={{ color: domainColorHex(domain.color) }}
                        >
                          {nodes.length} 条
                        </span>
                      </h2>
                      {domain.description && <p className="lib-domain-desc">{domain.description}</p>}
                    </div>
                  </div>
                  <Link
                    to={domain.id === UNKNOWN_DOMAIN ? '/graph' : `/graph?domain=${domain.id}`}
                    className="lib-domain-link"
                  >
                    在知识地图中查看
                    <ArrowUpRight size={14} />
                  </Link>
                </div>
                <div className="lib-grid">
                  {nodes.map((node) => (
                    <KnowledgeCard key={node.id} node={node} kb={kb} domainColor={domain.color} />
                  ))}
                </div>
              </section>
            ))}
          </>
        )}
      </div>

      <KnowledgeFormModal
        open={createOpen}
        mode="create"
        initialName={prefillName}
        onClose={() => {
          setCreateOpen(false);
          setPrefillName('');
        }}
        onSaved={(id) => {
          setCreateOpen(false);
          navigate(`/knowledge/${id}`);
        }}
      />
    </div>
  );
}

export default LibraryPage;
