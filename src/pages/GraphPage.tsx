import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  CircleAlert,
  CircleCheck,
  Clock3,
  Compass,
  Feather,
  Info,
  MousePointerClick,
  Network,
  Route,
  Search,
  Star,
  X,
} from 'lucide-react';
import { useAppStore } from '../store';
import { Badge, EmptyState, PageHeader } from '../components/ui';
import {
  ConfirmationBadge,
  DomainDot,
  LearningStateBadge,
  MasteryBadge,
} from '../components/badges';
import { GraphCanvas } from '../components/graph/GraphCanvas';
import {
  domainColorHex,
  getDependents,
  getNodeById,
  getPathsForTarget,
  getPrerequisites,
} from '../lib/graph';
import { LEARNING_STATE_META, MASTERY_META, learningState, masteryRank } from '../lib/mastery';
import { formatMinutes } from '../lib/date';
import type { KnowledgeBaseState, KnowledgeNode, LearningPath } from '../types';
import { excerptOf } from '../components/knowledge/meta';
import '../styles/graph.css';

type TabKey = 'deps' | 'paths';

function isWeak(node: KnowledgeNode): boolean {
  return node.stage === 'pending_stable' || masteryRank(node.mastery) < masteryRank('recall');
}

/* ------------------------------ 路径卡片（路线图） ------------------------------ */

function RouteCard({ path, kb }: { path: LearningPath; kb: KnowledgeBaseState }) {
  const navigate = useNavigate();
  const isStandard = path.kind === 'standard';
  const minutes = formatMinutes(path.estimatedMinutes);
  const stepRefs = path.steps.map((step) => ({
    step,
    node: step.nodeId ? getNodeById(kb, step.nodeId) : undefined,
  }));

  const weak: KnowledgeNode[] = [];
  const seen = new Set<string>();
  let hasNode = false;
  for (const ref of stepRefs) {
    if (!ref.node) continue;
    hasNode = true;
    if (isWeak(ref.node) && !seen.has(ref.node.id)) {
      seen.add(ref.node.id);
      weak.push(ref.node);
    }
  }
  const nextNode = weak[0];
  const nextIndex = nextNode
    ? stepRefs.findIndex((ref) => ref.node?.id === nextNode.id)
    : -1;

  return (
    <article
      className={`graph-path-card card${isStandard ? '' : ' graph-path-card--alt'}${
        path.recommended ? ' graph-path-card--rec' : ''
      }`}
      aria-label={`学习路径：${path.title}`}
    >
      <div className="graph-path-card-head">
        <div className="graph-path-card-tags">
          <Badge tone={isStandard ? 'pine' : 'amber'} dot>
            {isStandard ? '标准路径' : '替代路径'}
          </Badge>
          {path.recommended && (
            <span className="graph-path-rec">
              <Star size={12} fill="currentColor" aria-hidden="true" />
              推荐
            </span>
          )}
          {minutes && (
            <span className="graph-path-minutes">
              <Clock3 size={13} aria-hidden="true" />
              {minutes}
            </span>
          )}
          <span className="graph-path-steps-count">
            <Route size={13} aria-hidden="true" />
            {path.steps.length} 步
          </span>
          {weak.length > 0 && (
            <span className="graph-path-weak-count">
              <CircleAlert size={12} aria-hidden="true" />
              {weak.length} 处还没稳握
            </span>
          )}
        </div>
      </div>

      <h3 className="graph-path-title serif">{path.title}</h3>
      {path.description && <p className="graph-path-desc">{path.description}</p>}

      <div className="graph-route-scroll">
        <ol className="graph-route" aria-label={`路径步骤：${path.title}`}>
          {stepRefs.map(({ step, node }, index) => {
            const stepDomain = node ? kb.domains.find((d) => d.id === node.domainId) : undefined;
            const stepState = node ? learningState(node) : null;
            const isLast = index === stepRefs.length - 1;
            const isNext = index === nextIndex;
            return (
              <li
                className={`graph-stop${isNext ? ' is-next' : ''}${isLast ? ' is-last' : ''}`}
                key={`${step.nodeId ?? 'action'}-${index}`}
              >
                <div className="graph-stop-card">
                  <div className="graph-stop-top">
                    <span className="graph-stop-num serif">{String(index + 1).padStart(2, '0')}</span>
                    {node && stepState ? (
                      <Link
                        to={`/knowledge/${node.id}`}
                        className="graph-stop-node"
                        title={`打开知识「${node.name}」`}
                      >
                        <DomainDot color={stepDomain?.color} size={7} />
                        <span className="graph-stop-node-name">{node.name}</span>
                        <span
                          className={`graph-stop-node-state graph-stop-node-state--${LEARNING_STATE_META[stepState].tone}`}
                        >
                          {LEARNING_STATE_META[stepState].label}
                        </span>
                      </Link>
                    ) : (
                      <span className="graph-stop-action">
                        <Feather size={12} aria-hidden="true" />
                        实践动作
                      </span>
                    )}
                    {isNext && <span className="graph-stop-flag">下一站</span>}
                  </div>
                  <div className={`graph-stop-title${step.title ? '' : ' is-placeholder'}`}>
                    {step.title || `第 ${index + 1} 步`}
                  </div>
                  {step.detail && <p className="graph-stop-detail">{step.detail}</p>}
                </div>
                {!isLast && (
                  <span className="graph-stop-link" aria-hidden="true">
                    <span className="graph-stop-link-line" />
                    <ArrowRight size={15} />
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </div>

      <div className="graph-path-card-foot">
        <div className={`graph-path-weak${weak.length > 0 ? '' : ' is-ok'}`}>
          {weak.length > 0 ? (
            <>
              <CircleAlert size={14} aria-hidden="true" />
              <span>
                路径中尚未稳握：
                {weak.map((item, index) => (
                  <span key={item.id}>
                    {index > 0 && '、'}
                    <Link to={`/knowledge/${item.id}`} className="graph-path-weak-link">
                      {item.name}
                    </Link>
                  </span>
                ))}
              </span>
            </>
          ) : hasNode ? (
            <>
              <CircleCheck size={14} aria-hidden="true" />
              <span>路径中的知识都已具备基础，可以按顺序走一遍。</span>
            </>
          ) : (
            <>
              <Info size={14} aria-hidden="true" />
              <span>这是一条以实践动作为主的路线，按步骤完成即可。</span>
            </>
          )}
        </div>
        {nextNode ? (
          <button
            type="button"
            className="btn btn-primary btn-sm graph-path-go"
            onClick={() => navigate(`/knowledge/${nextNode.id}`)}
          >
            去学下一站：{nextNode.name}
            <ArrowRight size={13} />
          </button>
        ) : hasNode ? (
          <button
            type="button"
            className="btn btn-soft btn-sm graph-path-go"
            onClick={() => navigate('/review')}
          >
            <Clock3 size={13} />
            去复习巩固
          </button>
        ) : null}
      </div>
    </article>
  );
}

/* --------------------------------- 页面 --------------------------------- */

export function GraphPage() {
  const navigate = useNavigate();
  const kb = useAppStore((s) => s.kb);
  const [searchParams] = useSearchParams();
  const focusParam = searchParams.get('focus');
  const domainParam = searchParams.get('domain');

  const focusNode = focusParam ? kb.nodes.find((n) => n.id === focusParam) : undefined;

  const [tab, setTab] = useState<TabKey>('deps');
  const [domainFilter, setDomainFilter] = useState<string>(() => {
    // 带 focus 进入时优先定位节点，不套用领域筛选
    if (focusNode) return 'all';
    return domainParam && kb.domains.some((d) => d.id === domainParam) ? domainParam : 'all';
  });
  const [selectedId, setSelectedId] = useState<string | null>(() => (focusNode ? focusNode.id : null));
  const [selectedTargetId, setSelectedTargetId] = useState<string | null>(() => (focusNode ? focusNode.id : null));
  const [targetQuery, setTargetQuery] = useState('');
  const detailRef = useRef<HTMLElement | null>(null);
  const scrollTimerRef = useRef<number | null>(null);

  /**
   * 点选节点时顺带把下方详情卡滚进视野（?focus= 定位时不滚动，保留地图全貌）。
   * 稍作延迟再滚动，给「双击直接打开」留出时间，避免第一次点击后的滚动让节点在第二次点击前移位。
   */
  const handleSelect = (nodeId: string | null) => {
    setSelectedId(nodeId);
    if (scrollTimerRef.current !== null) {
      window.clearTimeout(scrollTimerRef.current);
      scrollTimerRef.current = null;
    }
    if (nodeId) {
      scrollTimerRef.current = window.setTimeout(() => {
        scrollTimerRef.current = null;
        detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 280);
    }
  };

  useEffect(
    () => () => {
      if (scrollTimerRef.current !== null) window.clearTimeout(scrollTimerRef.current);
    },
    [],
  );

  const activeDomain =
    domainFilter === 'all' || kb.domains.some((d) => d.id === domainFilter) ? domainFilter : 'all';
  const activeDomainMeta = kb.domains.find((d) => d.id === activeDomain);

  const visibleNodes = useMemo(
    () => (activeDomain === 'all' ? kb.nodes : kb.nodes.filter((n) => n.domainId === activeDomain)),
    [kb.nodes, activeDomain],
  );
  const visibleIdSet = useMemo(() => new Set(visibleNodes.map((n) => n.id)), [visibleNodes]);
  const visibleEdges = useMemo(
    () => kb.edges.filter((edge) => visibleIdSet.has(edge.from) && visibleIdSet.has(edge.to)),
    [kb.edges, visibleIdSet],
  );

  /* 选中节点被领域筛选隐藏时，取消选中 */
  useEffect(() => {
    if (selectedId && !visibleIdSet.has(selectedId)) setSelectedId(null);
  }, [selectedId, visibleIdSet]);

  /* 地址栏 ?domain= 变化时（例如从知识库某领域进入、或点侧栏「知识地图」回到全部）同步领域筛选 */
  useEffect(() => {
    if (focusParam) return;
    if (domainParam && kb.domains.some((domain) => domain.id === domainParam)) {
      setDomainFilter(domainParam);
    } else if (!domainParam) {
      setDomainFilter('all');
    }
    // 仅在 URL 参数变化时同步；用户在页面内点领域标签不应被 URL 覆盖
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [domainParam, focusParam]);

  /* ?focus=nodeId：定位并选中对应节点 */
  useEffect(() => {
    if (!focusParam) return;
    const live = useAppStore.getState().kb;
    const target = live.nodes.find((n) => n.id === focusParam);
    if (!target) return;
    setSelectedId(target.id);
    setSelectedTargetId(target.id);
    setDomainFilter((prev) => (prev !== 'all' && prev !== target.domainId ? 'all' : prev));
  }, [focusParam]);

  /* 带学习路径的目标知识（按领域顺序） */
  const pathTargets = useMemo(() => {
    const order = new Map(kb.domains.map((domain, index) => [domain.id, index]));
    return kb.nodes
      .filter((node) => kb.paths.some((path) => path.targetId === node.id))
      .sort((a, b) => (order.get(a.domainId) ?? 99) - (order.get(b.domainId) ?? 99));
  }, [kb.nodes, kb.paths, kb.domains]);

  const focusTarget = focusParam ? pathTargets.find((target) => target.id === focusParam) : undefined;
  const selectedTarget =
    pathTargets.find((target) => target.id === selectedTargetId) ?? focusTarget ?? pathTargets[0];
  const selectedTargetDomain = selectedTarget
    ? kb.domains.find((domain) => domain.id === selectedTarget.domainId)
    : undefined;
  const selectedTargetPaths = selectedTarget ? getPathsForTarget(kb, selectedTarget.id) : [];

  const targetQueryTrim = targetQuery.trim().toLowerCase();
  const filteredTargets = useMemo(() => {
    if (!targetQueryTrim) return pathTargets;
    return pathTargets.filter((target) => {
      const haystack = [target.name, ...target.aliases, ...target.keywords].join(' ').toLowerCase();
      return haystack.includes(targetQueryTrim);
    });
  }, [pathTargets, targetQueryTrim]);

  const selectedNode = selectedId ? kb.nodes.find((node) => node.id === selectedId) : undefined;
  const showSelected = Boolean(selectedNode && visibleIdSet.has(selectedNode.id));
  const selectedDomain = selectedNode
    ? kb.domains.find((domain) => domain.id === selectedNode.domainId)
    : undefined;
  const selectedPrereqs = selectedNode ? getPrerequisites(kb, selectedNode.id) : [];
  const selectedDependents = selectedNode ? getDependents(kb, selectedNode.id) : [];

  const selectTab = (next: TabKey) => {
    setTab(next);
    if (next === 'paths' && focusTarget) setSelectedTargetId(focusTarget.id);
    if (next === 'deps') {
      // 从学习路径切回图谱时，把当前学习目标也选中
      if (selectedTarget) {
        const current = useAppStore.getState().kb.nodes.find((n) => n.id === selectedTarget.id);
        if (current) {
          setDomainFilter((prev) => (prev !== 'all' && prev !== current.domainId ? 'all' : prev));
          setSelectedId(current.id);
        }
      }
    }
  };

  const openInGraph = (nodeId: string) => {
    const node = kb.nodes.find((n) => n.id === nodeId);
    setTab('deps');
    if (node) {
      setDomainFilter((prev) => (prev !== 'all' && prev !== node.domainId ? 'all' : prev));
      setSelectedId(node.id);
    }
  };

  return (
    <div className="page graph-page">
      <PageHeader
        eyebrow="ATLAS · 知识地图"
        title="看见知识之间的路"
        subtitle="把知识之间的前置关系画成一张可以漫游的地图：先看依赖，再沿着学习路径，一站一站走过去。"
        actions={
          <button type="button" className="btn btn-secondary" onClick={() => navigate('/library')}>
            <BookOpen size={15} />
            回到知识库
          </button>
        }
      />

      <div className="graph-tabs-row">
        <div className="tabs graph-tabs" role="tablist" aria-label="知识地图视图">
          <button
            type="button"
            role="tab"
            id="graph-tab-deps"
            aria-selected={tab === 'deps'}
            className={`tab${tab === 'deps' ? ' is-active' : ''}`}
            onClick={() => selectTab('deps')}
          >
            <Network size={15} />
            依赖图谱
            <span className="tab-count">{kb.nodes.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            id="graph-tab-paths"
            aria-selected={tab === 'paths'}
            className={`tab${tab === 'paths' ? ' is-active' : ''}`}
            onClick={() => selectTab('paths')}
          >
            <Route size={15} />
            学习路径
            <span className="tab-count">{pathTargets.length}</span>
          </button>
        </div>
        <div className="graph-tabs-side">
          {tab === 'deps' ? (
            <span className="graph-tabs-hint">
              <MousePointerClick size={14} aria-hidden="true" />
              点击节点看详情，双击直接打开知识页
            </span>
          ) : (
            <span className="graph-tabs-hint">
              <Compass size={14} aria-hidden="true" />
              {kb.paths.length} 条路径 · {pathTargets.length} 个学习目标
            </span>
          )}
        </div>
      </div>

      {/* ============================ 依赖图谱 ============================ */}
      {tab === 'deps' && (
        <div
          className="graph-deps"
          role="tabpanel"
          id="graph-panel-deps"
          aria-labelledby="graph-tab-deps"
        >
          <div className="graph-filterbar">
            <div className="graph-domain-chips" role="group" aria-label="按领域筛选图谱">
              <button
                type="button"
                className={`chip graph-chip${activeDomain === 'all' ? ' is-active' : ''}`}
                onClick={() => setDomainFilter('all')}
                aria-pressed={activeDomain === 'all'}
              >
                全部领域
                <span className="graph-chip-count">{kb.nodes.length}</span>
              </button>
              {kb.domains.map((domain) => (
                <button
                  key={domain.id}
                  type="button"
                  className={`chip graph-chip${activeDomain === domain.id ? ' is-active' : ''}`}
                  onClick={() => setDomainFilter(domain.id)}
                  aria-pressed={activeDomain === domain.id}
                >
                  <DomainDot color={domain.color} size={7} />
                  {domain.name}
                  <span className="graph-chip-count">
                    {kb.nodes.filter((n) => n.domainId === domain.id).length}
                  </span>
                </button>
              ))}
            </div>
            <div className="graph-filter-meta">
              <span>
                <Network size={13} aria-hidden="true" />
                {visibleNodes.length} 个节点 · {visibleEdges.length} 条依赖
              </span>
              {activeDomain !== 'all' && activeDomainMeta && (
                <span className="graph-filter-only">
                  <span
                    className="graph-filter-only-dot"
                    style={{ background: domainColorHex(activeDomainMeta.color) }}
                    aria-hidden="true"
                  />
                  仅显示「{activeDomainMeta.name}」
                </span>
              )}
            </div>
          </div>

          {kb.nodes.length === 0 ? (
            <div className="card graph-empty">
              <EmptyState
                icon={<Compass size={24} />}
                title="地图上还没有知识"
                description="先去知识库新建一条知识，它会出现在这里，并随着依赖的添加连成脉络。"
                action={
                  <button type="button" className="btn btn-primary" onClick={() => navigate('/library')}>
                    <BookOpen size={15} />
                    去知识库新建知识
                  </button>
                }
              />
            </div>
          ) : visibleNodes.length === 0 ? (
            <div className="card graph-empty">
              <EmptyState
                icon={<Compass size={24} />}
                title="这个领域还没有知识"
                description="换一个领域看看，或者在知识库里新建一条知识并归入这个领域。"
                action={
                  <button type="button" className="btn btn-secondary" onClick={() => setDomainFilter('all')}>
                    查看全部领域
                  </button>
                }
              />
            </div>
          ) : (
            <>
              <GraphCanvas
                kb={kb}
                nodes={visibleNodes}
                edges={visibleEdges}
                selectedId={selectedId}
                onSelect={handleSelect}
                onOpen={(nodeId) => navigate(`/knowledge/${nodeId}`)}
              />

              {showSelected && selectedNode ? (
                <section
                  className="graph-detail card"
                  aria-label="已选中的知识"
                  aria-live="polite"
                  ref={detailRef}
                >
                  <div className="graph-detail-main">
                    <div className="graph-detail-eyebrow">
                      <span className="eyebrow">{selectedDomain?.name ?? '未归类'}</span>
                      <span className="graph-detail-selected">
                        <span className="graph-detail-selected-dot" aria-hidden="true" />
                        当前选中
                      </span>
                    </div>
                    <h2 className="graph-detail-name serif">{selectedNode.name}</h2>
                    <div className="graph-detail-badges">
                      <LearningStateBadge node={selectedNode} />
                      {selectedNode.stage === 'pending_stable' ? (
                        <Badge tone="amber" dot>
                          尚未转正
                        </Badge>
                      ) : (
                        <ConfirmationBadge
                          level={selectedNode.confirmation}
                          stage={selectedNode.stage}
                        />
                      )}
                      <MasteryBadge mastery={selectedNode.mastery} prefix />
                    </div>
                    <p className="graph-detail-excerpt">
                      {excerptOf(selectedNode.summary, 148) || '还没有简介。'}
                    </p>
                    {selectedNode.stage === 'pending_stable' && selectedNode.pendingReason && (
                      <p className="graph-detail-pending">
                        <CircleAlert size={13} aria-hidden="true" />
                        {selectedNode.pendingReason}
                      </p>
                    )}
                  </div>

                  <div className="graph-detail-side">
                    <div className="graph-detail-counts">
                      <div className="graph-detail-count">
                        <strong className="serif">{selectedPrereqs.length}</strong>
                        <span>前置知识</span>
                      </div>
                      <span className="graph-detail-count-sep" aria-hidden="true" />
                      <div className="graph-detail-count">
                        <strong className="serif">{selectedDependents.length}</strong>
                        <span>后继知识</span>
                      </div>
                    </div>
                    {(selectedPrereqs.length > 0 || selectedDependents.length > 0) && (
                      <div className="graph-detail-relations">
                        {selectedPrereqs.length > 0 && (
                          <div className="graph-detail-rel">
                            <span className="graph-detail-rel-k">前置</span>
                            <span className="graph-detail-rel-v">
                              {selectedPrereqs
                                .slice(0, 3)
                                .map(({ node }) => node.name)
                                .join('、')}
                              {selectedPrereqs.length > 3
                                ? ` 等 ${selectedPrereqs.length} 条`
                                : ''}
                            </span>
                          </div>
                        )}
                        {selectedDependents.length > 0 && (
                          <div className="graph-detail-rel">
                            <span className="graph-detail-rel-k">后继</span>
                            <span className="graph-detail-rel-v">
                              {selectedDependents
                                .slice(0, 3)
                                .map(({ node }) => node.name)
                                .join('、')}
                              {selectedDependents.length > 3
                                ? ` 等 ${selectedDependents.length} 条`
                                : ''}
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                    <div className="graph-detail-actions">
                      <button
                        type="button"
                        className="btn btn-primary graph-detail-open"
                        onClick={() => navigate(`/knowledge/${selectedNode.id}`)}
                      >
                        <BookOpen size={15} />
                        打开知识页
                        <ArrowRight size={14} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setSelectedId(null)}
                      >
                        取消选择
                      </button>
                    </div>
                  </div>
                </section>
              ) : (
                <div className="graph-hint card">
                  <span className="graph-hint-icon" aria-hidden="true">
                    <MousePointerClick size={18} />
                  </span>
                  <div className="graph-hint-main">
                    <strong>点击图中任意节点</strong>
                    <span>查看它的掌握情况与前后知识，再决定要不要打开知识页。</span>
                  </div>
                  <span className="graph-hint-counts">
                    共 {visibleNodes.length} 个知识 · {visibleEdges.length} 条依赖
                  </span>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ============================ 学习路径 ============================ */}
      {tab === 'paths' && (
        <div
          className="graph-paths"
          role="tabpanel"
          id="graph-panel-paths"
          aria-labelledby="graph-tab-paths"
        >
          {pathTargets.length === 0 ? (
            <div className="card graph-empty">
              <EmptyState
                icon={<Route size={24} />}
                title="还没有学习路径"
                description="在知识详情页为主干知识添加前置与学习路径，它们会在这里汇成一条条可走的路线。"
                action={
                  <button type="button" className="btn btn-primary" onClick={() => navigate('/library')}>
                    <BookOpen size={15} />
                    去知识库挑一条知识
                  </button>
                }
              />
            </div>
          ) : (
            <div className="graph-paths-layout">
              {/* 学习目标列表 */}
              <aside className="graph-targets card" aria-label="有学习路径的知识">
                <div className="graph-targets-head">
                  <div>
                    <div className="graph-card-kicker mono">TARGETS</div>
                    <h2 className="graph-card-title serif">学习目标</h2>
                  </div>
                  <span className="graph-targets-count">{pathTargets.length} 个</span>
                </div>
                <div className="graph-targets-search">
                  <Search size={14} aria-hidden="true" />
                  <input
                    type="text"
                    value={targetQuery}
                    onChange={(event) => setTargetQuery(event.target.value)}
                    placeholder="搜索学习目标…"
                    aria-label="搜索学习目标"
                    autoComplete="off"
                  />
                  {targetQuery && (
                    <button
                      type="button"
                      className="graph-targets-search-clear"
                      onClick={() => setTargetQuery('')}
                      aria-label="清空搜索"
                      title="清空搜索"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>

                {filteredTargets.length === 0 ? (
                  <div className="graph-targets-empty">
                    <p>没有匹配的学习目标。</p>
                    <button type="button" className="link-btn" onClick={() => setTargetQuery('')}>
                      清空搜索
                    </button>
                  </div>
                ) : (
                  <ul className="graph-targets-list">
                    {filteredTargets.map((target) => {
                      const count = kb.paths.filter((path) => path.targetId === target.id).length;
                      const hasRecommended = kb.paths.some(
                        (path) => path.targetId === target.id && path.recommended,
                      );
                      const targetDomain = kb.domains.find((domain) => domain.id === target.domainId);
                      const targetState = learningState(target);
                      const active = selectedTarget?.id === target.id;
                      return (
                        <li key={target.id}>
                          <button
                            type="button"
                            className={`graph-target${active ? ' is-active' : ''}`}
                            onClick={() => setSelectedTargetId(target.id)}
                            aria-pressed={active}
                          >
                            <span className="graph-target-top">
                              <span className="graph-target-domain">
                                <DomainDot color={targetDomain?.color} size={7} />
                                {targetDomain?.name ?? '未归类'}
                              </span>
                              <span
                                className={`graph-target-dot graph-target-dot--${LEARNING_STATE_META[targetState].tone}`}
                                title={LEARNING_STATE_META[targetState].label}
                              />
                            </span>
                            <span className="graph-target-name serif">{target.name}</span>
                            <span className="graph-target-meta">
                              <span className="graph-target-meta-item">
                                <Route size={12} aria-hidden="true" />
                                {count} 条路径
                              </span>
                              {hasRecommended && (
                                <span className="graph-target-meta-item graph-target-rec">
                                  <Star size={11} fill="currentColor" aria-hidden="true" />
                                  有推荐
                                </span>
                              )}
                              <span className="graph-target-state">
                                {LEARNING_STATE_META[targetState].label}
                              </span>
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </aside>

              {/* 当前学习目标与路径 */}
              <div className="graph-path-main">
                {selectedTarget && (
                  <>
                    <header className="graph-path-head card">
                      <div className="graph-path-head-main">
                        <div className="eyebrow">
                          {selectedTargetDomain?.name ?? '未归类'} · LEARNING PATH
                        </div>
                        <h2 className="graph-path-head-title serif">{selectedTarget.name}</h2>
                        <div className="graph-path-head-badges">
                          <LearningStateBadge node={selectedTarget} />
                          {selectedTarget.stage === 'pending_stable' ? (
                            <Badge tone="amber" dot>
                              尚未转正
                            </Badge>
                          ) : (
                            <ConfirmationBadge
                              level={selectedTarget.confirmation}
                              stage={selectedTarget.stage}
                            />
                          )}
                          <MasteryBadge mastery={selectedTarget.mastery} prefix />
                          <span className="graph-path-head-count">
                            <Route size={13} aria-hidden="true" />
                            {selectedTargetPaths.length} 条路径
                          </span>
                        </div>
                        <p className="graph-path-head-desc">
                          {excerptOf(selectedTarget.summary, 108) || '还没有简介。'}
                        </p>
                      </div>
                      <div className="graph-path-head-actions">
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={() => navigate(`/knowledge/${selectedTarget.id}`)}
                        >
                          <BookOpen size={15} />
                          打开知识页
                          <ArrowRight size={14} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => openInGraph(selectedTarget.id)}
                        >
                          <Network size={14} />
                          在依赖图谱中查看
                        </button>
                      </div>
                    </header>

                    {selectedTargetPaths.map((path) => (
                      <RouteCard key={path.id} path={path} kb={kb} />
                    ))}

                    <p className="graph-paths-note">
                      <Info size={13} aria-hidden="true" />
                      路径中的先后顺序只是建议，你随时可以跳到任意一站；点击步骤里的知识名可以直接打开它的知识页。
                    </p>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default GraphPage;
