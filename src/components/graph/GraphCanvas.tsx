import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
} from 'd3-force';
import { Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import type {
  DepStrength,
  DepType,
  DependencyEdge,
  DomainColor,
  KnowledgeBaseState,
  KnowledgeNode,
} from '../../types';
import { Badge } from '../ui';
import {
  ConfirmationBadge,
  DepTypeBadge,
  DomainDot,
  LearningStateBadge,
  MasteryBadge,
} from '../badges';
import {
  DEP_STRENGTH_META,
  DEP_TYPE_META,
  DOMAIN_COLOR_META,
  domainColorHex,
  domainColorSoft,
  getDependents,
  getPrerequisites,
} from '../../lib/graph';
import { LEARNING_STATE_META, MASTERY_META, learningState } from '../../lib/mastery';
import { excerptOf, firstGlyph, truncateName } from '../knowledge/meta';
import '../../styles/graph.css';

/* ------------------------------------------------------------------ */

export interface GraphCanvasProps {
  kb: KnowledgeBaseState;
  /** 当前可见的知识节点（已按领域过滤） */
  nodes: KnowledgeNode[];
  /** 当前可见的依赖边（两端都在 nodes 中） */
  edges: DependencyEdge[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onOpen: (id: string) => void;
}

type EdgeColorKey = DepType | 'cross';

const EDGE_COLOR: Record<DepType, string> = {
  hard: '#b15044',
  soft: '#4f6f8f',
  tool: '#755a8c',
  background: '#7f8b84',
  alternative: '#b97c38',
};
const CROSS_COLOR = '#a4681f';
const CROSS_DASH = '1.4 4.4';
const UNKNOWN_GROUP = '__unknown_domain__';
const UNKNOWN_COLOR: DomainColor = 'moss';

const MARKER_ITEMS: { key: EdgeColorKey; color: string }[] = [
  { key: 'hard', color: EDGE_COLOR.hard },
  { key: 'soft', color: EDGE_COLOR.soft },
  { key: 'tool', color: EDGE_COLOR.tool },
  { key: 'background', color: EDGE_COLOR.background },
  { key: 'alternative', color: EDGE_COLOR.alternative },
  { key: 'cross', color: CROSS_COLOR },
];

const STRENGTH_WIDTH: Record<DepStrength, number> = { must: 2.05, suggest: 1.5, aware: 1.1 };

interface SimNode {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
}

interface SimLink {
  source: string | SimNode;
  target: string | SimNode;
  type: DepType;
  strength: DepStrength;
}

interface Blob {
  id: string;
  name: string;
  hex: string;
  soft: string;
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  labelY: number;
}

interface Layout {
  positions: Map<string, { x: number; y: number }>;
  radii: Map<string, number>;
  blobs: Blob[];
  domainByNode: Map<string, { id: string; name: string; color: DomainColor }>;
  viewBox: { x: number; y: number; w: number; h: number };
}

interface EdgeGeo {
  edge: DependencyEdge;
  from: KnowledgeNode;
  to: KnowledgeNode;
  cross: boolean;
  d: string;
  color: string;
  dash: string | undefined;
  width: number;
  opacity: number;
  marker: EdgeColorKey;
  dim: boolean;
  active: boolean;
  hovered: boolean;
}

type TipState =
  | { kind: 'node'; id: string; x: number; y: number }
  | { kind: 'edge'; id: string; x: number; y: number };

interface ViewState {
  scale: number;
  tx: number;
  ty: number;
}

const IDENTITY_VIEW: ViewState = { scale: 1, tx: 0, ty: 0 };

function pillWidth(label: string): number {
  let width = 0;
  for (const ch of Array.from(label)) {
    if (/[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/.test(ch)) width += 12.1;
    else if (ch === '…') width += 8;
    else if (ch === ' ') width += 3.6;
    else width += 6.8;
  }
  return Math.max(36, Math.ceil(width) + 20);
}

/** 确定性布局：域聚类初始位置 + 同步 force 迭代，不依赖随机数。 */
function computeLayout(
  nodes: KnowledgeNode[],
  edges: DependencyEdge[],
  domains: KnowledgeBaseState['domains'],
): Layout {
  const domainIds = domains.map((d) => d.id);
  const known = new Set(domainIds);
  const groupOf = (node: KnowledgeNode) => (known.has(node.domainId) ? node.domainId : UNKNOWN_GROUP);
  const groupIds = domainIds.filter((id) => nodes.some((node) => node.domainId === id));
  if (nodes.some((node) => !known.has(node.domainId))) groupIds.push(UNKNOWN_GROUP);

  const groupCount = groupIds.length;
  const spacing = groupCount >= 3 ? 330 : groupCount === 2 ? 300 : 0;
  const centers = new Map<string, { x: number; y: number }>();
  groupIds.forEach((groupId, index) => {
    const x = groupCount <= 1 ? 0 : (index - (groupCount - 1) / 2) * spacing;
    const y = groupCount >= 3 ? (index % 2 === 1 ? 58 : -38) : 0;
    centers.set(groupId, { x, y });
  });

  const counter = new Map<string, number>();
  const groupByNodeId = new Map<string, string>();
  const centerByNodeId = new Map<string, { x: number; y: number }>();
  const simNodes: SimNode[] = nodes.map((node, index) => {
    const group = groupOf(node);
    groupByNodeId.set(node.id, group);
    const center = centers.get(group) ?? { x: 0, y: 0 };
    centerByNodeId.set(node.id, center);
    const k = counter.get(group) ?? 0;
    counter.set(group, k + 1);
    const angle = k * 2.399963229728653 + (index % 3) * 0.42;
    const radius = 22 + Math.sqrt(k + 0.35) * 31;
    return {
      id: node.id,
      x: center.x + Math.cos(angle) * radius,
      y: center.y + Math.sin(angle) * radius * 0.84,
      vx: 0,
      vy: 0,
    };
  });

  const simLinks: SimLink[] = edges.map((edge) => ({
    source: edge.from,
    target: edge.to,
    type: edge.type,
    strength: edge.strength,
  }));

  const endpointId = (end: string | SimNode) => (typeof end === 'string' ? end : end.id);

  const linkDistance = (link: SimLink): number => {
    const fromId = endpointId(link.source);
    const toId = endpointId(link.target);
    const cross = groupByNodeId.get(fromId) !== groupByNodeId.get(toId);
    if (cross) return 196;
    switch (link.type) {
      case 'hard':
        return 112;
      case 'soft':
        return 142;
      case 'tool':
        return 152;
      case 'background':
        return 168;
      case 'alternative':
        return 160;
      default:
        return 130;
    }
  };

  const linkStrength = (link: SimLink): number => {
    const fromId = endpointId(link.source);
    const toId = endpointId(link.target);
    const cross = groupByNodeId.get(fromId) !== groupByNodeId.get(toId);
    const base =
      link.type === 'hard' ? 0.46 : link.type === 'soft' ? 0.32 : link.type === 'tool' ? 0.24 : 0.17;
    return cross ? base * 0.5 : base;
  };

  if (simNodes.length > 0) {
    const simulation = forceSimulation<SimNode>(simNodes)
      .force(
        'link',
        forceLink<SimNode, SimLink>(simLinks)
          .id((d) => d.id)
          .distance(linkDistance)
          .strength(linkStrength),
      )
      .force('charge', forceManyBody<SimNode>().strength(-430).distanceMax(500))
      .force('collide', forceCollide<SimNode>(46).strength(0.95).iterations(2))
      .force(
        'x',
        forceX<SimNode>((d) => centerByNodeId.get(d.id)?.x ?? 0).strength(0.085),
      )
      .force(
        'y',
        forceY<SimNode>((d) => centerByNodeId.get(d.id)?.y ?? 0).strength(0.085),
      )
      .stop();
    simulation.tick(300);
  }

  const positions = new Map<string, { x: number; y: number }>();
  for (const simNode of simNodes) {
    positions.set(simNode.id, {
      x: Number.isFinite(simNode.x) ? simNode.x : 0,
      y: Number.isFinite(simNode.y) ? simNode.y : 0,
    });
  }

  /* 度数 → 半径 */
  const degree = new Map<string, number>();
  for (const edge of edges) {
    degree.set(edge.from, (degree.get(edge.from) ?? 0) + 1);
    degree.set(edge.to, (degree.get(edge.to) ?? 0) + 1);
  }
  const radii = new Map<string, number>();
  for (const node of nodes) {
    const deg = degree.get(node.id) ?? 0;
    radii.set(node.id, 18.5 + Math.min(9.5, deg * 1.65));
  }

  /* 每个领域的柔色「岛屿」+ 顶部标签 */
  const domainMeta = new Map<string, { id: string; name: string; color: DomainColor }>();
  for (const domain of domains) {
    domainMeta.set(domain.id, { id: domain.id, name: domain.name, color: domain.color });
  }
  const domainByNode = new Map<string, { id: string; name: string; color: DomainColor }>();
  for (const node of nodes) {
    const group = groupOf(node);
    domainByNode.set(
      node.id,
      domainMeta.get(group) ?? { id: UNKNOWN_GROUP, name: '未归类', color: UNKNOWN_COLOR },
    );
  }

  const blobs: Blob[] = [];
  for (const groupId of groupIds) {
    const members = nodes.filter((node) => groupByNodeId.get(node.id) === groupId);
    if (members.length === 0) continue;
    const points = members
      .map((node) => {
        const pos = positions.get(node.id);
        const r = radii.get(node.id) ?? 20;
        const halfLabel = pillWidth(truncateName(node.name, 8).text) / 2;
        return pos ? { x: pos.x, y: pos.y, r, halfLabel } : null;
      })
      .filter((point): point is { x: number; y: number; r: number; halfLabel: number } => Boolean(point));
    if (points.length === 0) continue;

    const nodeTop = Math.min(...points.map((p) => p.y - p.r));
    const nodeBottom = Math.max(...points.map((p) => p.y + p.r + 40));
    const nodeLeft = Math.min(...points.map((p) => p.x - Math.max(p.r + 8, p.halfLabel + 6)));
    const nodeRight = Math.max(...points.map((p) => p.x + Math.max(p.r + 8, p.halfLabel + 6)));

    const top = nodeTop - 58;
    const bottom = nodeBottom + 16;
    const cx = (nodeLeft + nodeRight) / 2;
    const cy = (top + bottom) / 2;
    const rx = Math.max(96, (nodeRight - nodeLeft) / 2 + 30);
    const ry = Math.max(74, (bottom - top) / 2);
    const meta = domainMeta.get(groupId) ?? { id: UNKNOWN_GROUP, name: '未归类', color: UNKNOWN_COLOR };
    blobs.push({
      id: groupId,
      name: meta.name,
      hex: domainColorHex(meta.color),
      soft: domainColorSoft(meta.color),
      cx,
      cy,
      rx,
      ry,
      labelY: top + 23,
    });
  }

  /* 视图边界：包含所有领域岛屿、节点与名称标签 */
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const blob of blobs) {
    minX = Math.min(minX, blob.cx - blob.rx);
    maxX = Math.max(maxX, blob.cx + blob.rx);
    minY = Math.min(minY, blob.cy - blob.ry);
    maxY = Math.max(maxY, blob.cy + blob.ry);
  }
  if (!Number.isFinite(minX)) {
    minX = -120;
    maxX = 120;
    minY = -90;
    maxY = 90;
  }
  const pad = 14;
  const viewBox = {
    x: minX - pad,
    y: minY - pad,
    w: Math.max(240, maxX - minX + pad * 2),
    h: Math.max(180, maxY - minY + pad * 2),
  };

  return { positions, radii, blobs, domainByNode, viewBox };
}

/* ------------------------------- 图例小样 ------------------------------- */

function NodeSample({ variant }: { variant: 'pending' | 'disputed' | 'due' | 'understood' }) {
  if (variant === 'pending') {
    return (
      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
        <circle cx="10" cy="10" r="5.6" fill="#fbf3e6" stroke="#b97b34" strokeWidth="1.8" strokeDasharray="3.4 2.6" />
        <circle cx="10" cy="10" r="8.8" fill="none" stroke="#b97b34" strokeWidth="1" strokeOpacity="0.45" />
      </svg>
    );
  }
  if (variant === 'disputed') {
    return (
      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
        <circle cx="10" cy="10" r="5.4" fill="#f7e5e6" stroke="#b25c62" strokeWidth="1.6" />
        <circle cx="10" cy="10" r="8.6" fill="none" stroke="#b15044" strokeWidth="1.7" />
      </svg>
    );
  }
  if (variant === 'due') {
    return (
      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
        <circle cx="10" cy="10" r="5.4" fill="#E4EFE9" stroke="#2F6F5E" strokeWidth="1.6" />
        <circle cx="15.2" cy="5.2" r="3" fill="#b15044" stroke="#fffdf8" strokeWidth="1.4" />
      </svg>
    );
  }
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="10" cy="10" r="5.4" fill="#E4EFE9" stroke="#2F6F5E" strokeWidth="1.6" />
      <circle cx="15.2" cy="5.2" r="3" fill="#2f6f5e" stroke="#fffdf8" strokeWidth="1.4" />
    </svg>
  );
}

function EdgeSample({ type }: { type: DepType }) {
  const color = EDGE_COLOR[type];
  const dash = DEP_TYPE_META[type].dash || undefined;
  return (
    <svg width="30" height="10" viewBox="0 0 30 10" aria-hidden="true">
      <line x1="1" y1="5" x2="27" y2="5" stroke={color} strokeWidth="1.8" strokeDasharray={dash} strokeLinecap="round" />
      <path d="M 22 1.6 L 28 5 L 22 8.4 Z" fill={color} />
    </svg>
  );
}

/* ------------------------------- 画布 ------------------------------- */

export function GraphCanvas({
  kb,
  nodes,
  edges,
  selectedId,
  onSelect,
  onOpen,
}: GraphCanvasProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const [view, setView] = useState<ViewState>(IDENTITY_VIEW);
  const viewRef = useRef(view);
  viewRef.current = view;
  const [panning, setPanning] = useState(false);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startTx: number;
    startTy: number;
    moved: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);

  const [hoverId, setHoverId] = useState<string | null>(null);
  const [hoverEdgeId, setHoverEdgeId] = useState<string | null>(null);
  const [tip, setTip] = useState<TipState | null>(null);

  const layout = useMemo(
    () => computeLayout(nodes, edges, kb.domains),
    [nodes, edges, kb.domains],
  );

  const nodeById = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);
  const fullNodeById = useMemo(() => new Map(kb.nodes.map((node) => [node.id, node])), [kb.nodes]);
  const domainById = useMemo(() => new Map(kb.domains.map((domain) => [domain.id, domain])), [kb.domains]);

  const activeId = hoverId ?? selectedId;
  const activeEdgeId = hoverEdgeId;

  const neighborIds = useMemo(() => {
    const set = new Set<string>();
    if (!activeId) return set;
    for (const edge of edges) {
      if (edge.from === activeId) set.add(edge.to);
      if (edge.to === activeId) set.add(edge.from);
    }
    return set;
  }, [edges, activeId]);

  /* 领域过滤 / 数据变化时，复位视图与浮层 */
  const dataKey = `${nodes.map((n) => n.id).join('|')}::${edges.map((e) => e.id).join('|')}`;
  useEffect(() => {
    setView(IDENTITY_VIEW);
    setTip(null);
    setHoverId(null);
    setHoverEdgeId(null);
    dragRef.current = null;
    setPanning(false);
  }, [dataKey]);

  /* 选中 / 悬浮对象被过滤掉时，收起 tooltip */
  useEffect(() => {
    if (tip?.kind === 'node' && !nodeById.has(tip.id)) setTip(null);
    if (tip?.kind === 'edge' && !edges.some((edge) => edge.id === tip.id)) setTip(null);
    if (hoverId && !nodeById.has(hoverId)) setHoverId(null);
    if (hoverEdgeId && !edges.some((edge) => edge.id === hoverEdgeId)) setHoverEdgeId(null);
  }, [tip, hoverId, hoverEdgeId, nodeById, edges]);

  /* ------------------------------ 缩放 / 平移 ------------------------------ */
  const clampView = (next: ViewState): ViewState => {
    const vb = layout.viewBox;
    const limX = vb.w * next.scale + 120;
    const limY = vb.h * next.scale + 120;
    return {
      scale: next.scale,
      tx: Math.max(-limX, Math.min(limX, next.tx)),
      ty: Math.max(-limY, Math.min(limY, next.ty)),
    };
  };

  const zoomAt = (factor: number, clientX?: number, clientY?: number) => {
    const vb = layout.viewBox;
    const current = viewRef.current;
    const nextScale = Math.max(0.55, Math.min(3.4, Number((current.scale * factor).toFixed(3))));
    const ratio = nextScale / current.scale;
    if (Math.abs(ratio - 1) < 0.0005) return;
    const center = { x: vb.x + vb.w / 2, y: vb.y + vb.h / 2 };
    let anchor = center;
    const svg = svgRef.current;
    if (svg && clientX !== undefined && clientY !== undefined) {
      const rect = svg.getBoundingClientRect();
      const k = Math.min(rect.width / vb.w, rect.height / vb.h) || 1;
      anchor = {
        x: center.x + (clientX - (rect.left + rect.width / 2)) / k,
        y: center.y + (clientY - (rect.top + rect.height / 2)) / k,
      };
    }
    const next: ViewState = {
      scale: nextScale,
      tx: anchor.x - ratio * (anchor.x - current.tx),
      ty: anchor.y - ratio * (anchor.y - current.ty),
    };
    setView(clampView(next));
  };
  const zoomAtRef = useRef(zoomAt);
  zoomAtRef.current = zoomAt;

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return undefined;
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      const factor = Math.max(0.82, Math.min(1.22, Math.exp(-event.deltaY * 0.0016)));
      zoomAtRef.current(factor, event.clientX, event.clientY);
    };
    svg.addEventListener('wheel', handleWheel, { passive: false });
    return () => svg.removeEventListener('wheel', handleWheel);
  }, []);

  const resetView = () => setView(IDENTITY_VIEW);

  const handlePointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) return;
    const target = event.target as Element | null;
    if (target?.closest?.('[data-graph-node]')) return;
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startTx: viewRef.current.tx,
      startTy: viewRef.current.ty,
      moved: false,
    };
    suppressClickRef.current = false;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* 某些环境不支持 pointer capture，忽略即可 */
    }
    setPanning(true);
    setTip(null);
  };

  const handlePointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) > 3) drag.moved = true;
    if (!drag.moved) return;
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const vb = layout.viewBox;
    const k = Math.min(rect.width / vb.w, rect.height / vb.h) || 1;
    setView((current) =>
      clampView({
        scale: current.scale,
        tx: drag.startTx + dx / k,
        ty: drag.startTy + dy / k,
      }),
    );
  };

  const endPan = (event: ReactPointerEvent<SVGSVGElement>, cancelled: boolean) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setPanning(false);
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      /* noop */
    }
    if (!cancelled && !drag.moved) {
      // 点击空白处：取消选中
      onSelect(null);
      setTip(null);
    }
  };

  /* ------------------------------ tooltip 定位 ------------------------------ */
  const positionTip = (clientX: number, clientY: number, kind: 'node' | 'edge', id: string) => {
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    const tipW = 262;
    const tipH = kind === 'edge' ? 132 : 156;
    let x = px + 18;
    if (x + tipW > rect.width - 8) x = px - tipW - 16;
    x = Math.max(8, x);
    let y = py + 16;
    if (y + tipH > rect.height - 8) y = py - tipH - 12;
    y = Math.max(8, y);
    setTip({ kind, id, x, y });
  };

  /* ------------------------------ 悬浮处理 ------------------------------ */
  const handleNodeEnter = (event: ReactPointerEvent<SVGGElement>, nodeId: string) => {
    if (dragRef.current?.moved) return;
    setHoverId(nodeId);
    setHoverEdgeId(null);
    positionTip(event.clientX, event.clientY, 'node', nodeId);
  };
  const handleNodeLeave = (nodeId: string) => {
    setHoverId((current) => (current === nodeId ? null : current));
    setTip((current) => (current?.kind === 'node' && current.id === nodeId ? null : current));
  };
  const handleEdgeEnter = (event: ReactPointerEvent<SVGPathElement>, edgeId: string) => {
    if (dragRef.current?.moved) return;
    setHoverEdgeId(edgeId);
    setHoverId(null);
    positionTip(event.clientX, event.clientY, 'edge', edgeId);
  };
  const handleEdgeLeave = (edgeId: string) => {
    setHoverEdgeId((current) => (current === edgeId ? null : current));
    setTip((current) => (current?.kind === 'edge' && current.id === edgeId ? null : current));
  };

  const handleNodeClick = (event: React.MouseEvent<SVGGElement>, nodeId: string) => {
    event.stopPropagation();
    if (suppressClickRef.current) return;
    onSelect(nodeId);
    setTip(null);
  };
  const handleNodeKeyDown = (event: React.KeyboardEvent<SVGGElement>, nodeId: string) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelect(nodeId);
    }
  };

  /* ------------------------------ 几何计算 ------------------------------ */
  const edgeGeos = useMemo<EdgeGeo[]>(() => {
    const list: EdgeGeo[] = [];
    for (const edge of edges) {
      const from = nodeById.get(edge.from);
      const to = nodeById.get(edge.to);
      const fromPos = layout.positions.get(edge.from);
      const toPos = layout.positions.get(edge.to);
      if (!from || !to || !fromPos || !toPos) continue;
      const fromDomain = domainById.get(from.domainId);
      const toDomain = domainById.get(to.domainId);
      const cross = (fromDomain?.id ?? 'unknown') !== (toDomain?.id ?? 'unknown');

      const dx = toPos.x - fromPos.x;
      const dy = toPos.y - fromPos.y;
      const dist = Math.hypot(dx, dy) || 1;
      const ux = dx / dist;
      const uy = dy / dist;
      const nx = -uy;
      const ny = ux;
      const bend = Math.min(26, 9 + dist * 0.032) * (edge.from < edge.to ? 1 : -1);
      const cpx = (fromPos.x + toPos.x) / 2 + nx * bend * 2;
      const cpy = (fromPos.y + toPos.y) / 2 + ny * bend * 2;

      const rFrom = layout.radii.get(edge.from) ?? 20;
      const rTo = layout.radii.get(edge.to) ?? 20;

      const sdx = cpx - fromPos.x;
      const sdy = cpy - fromPos.y;
      const sLen = Math.hypot(sdx, sdy) || 1;
      const sx = fromPos.x + (sdx / sLen) * (rFrom + 3);
      const sy = fromPos.y + (sdy / sLen) * (rFrom + 3);

      const tdx = cpx - toPos.x;
      const tdy = cpy - toPos.y;
      const tLen = Math.hypot(tdx, tdy) || 1;
      const ex = toPos.x + (tdx / tLen) * (rTo + 8);
      const ey = toPos.y + (tdy / tLen) * (rTo + 8);

      const d = `M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${cpx.toFixed(1)} ${cpy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`;

      const isActive = Boolean(activeId) && (edge.from === activeId || edge.to === activeId);
      const dim = Boolean(activeId) && !isActive;
      const hovered = activeEdgeId === edge.id;
      const color = cross ? CROSS_COLOR : EDGE_COLOR[edge.type];
      const dash = cross ? CROSS_DASH : DEP_TYPE_META[edge.type].dash || undefined;
      const baseWidth = STRENGTH_WIDTH[edge.strength] ?? 1.4;
      let width = cross ? Math.max(1.1, baseWidth - 0.25) : baseWidth;
      if (isActive) width += 0.5;
      if (hovered) width += 0.6;
      let opacity = cross ? 0.74 : 0.84;
      if (dim) opacity = 0.1;
      else if (isActive) opacity = 1;
      if (hovered) opacity = 1;

      list.push({
        edge,
        from,
        to,
        cross,
        d,
        color,
        dash,
        width,
        opacity,
        marker: cross ? 'cross' : edge.type,
        dim,
        active: isActive,
        hovered,
      });
    }
    /* 暗化的先画、激活的后画，保证高亮边压在最上层 */
    return list.sort((a, b) => Number(a.active || a.hovered) - Number(b.active || b.hovered) || Number(a.dim) - Number(b.dim));
  }, [edges, nodeById, layout, domainById, activeId, activeEdgeId]);

  /* 节点绘制顺序：暗化的先画，激活 / 选中的后画 */
  const orderedNodes = useMemo(() => {
    if (!activeId) return nodes;
    const rank = (node: KnowledgeNode) => {
      if (node.id === activeId) return 3;
      if (neighborIds.has(node.id)) return 2;
      return 1;
    };
    return [...nodes].sort((a, b) => rank(a) - rank(b));
  }, [nodes, activeId, neighborIds]);

  const tipNode = tip?.kind === 'node' ? nodeById.get(tip.id) : undefined;
  const tipNodeDomain = tipNode ? domainById.get(tipNode.domainId) : undefined;
  const tipEdge = tip?.kind === 'edge' ? edges.find((edge) => edge.id === tip.id) : undefined;
  const tipEdgeFrom = tipEdge ? fullNodeById.get(tipEdge.from) : undefined;
  const tipEdgeTo = tipEdge ? fullNodeById.get(tipEdge.to) : undefined;
  const tipEdgeCross = Boolean(
    tipEdgeFrom &&
      tipEdgeTo &&
      (tipEdgeFrom.domainId !== tipEdgeTo.domainId),
  );

  return (
    <div className="graph-canvas-wrap">
      <div
        className={`graph-canvas${panning ? ' is-panning' : ''}`}
        ref={containerRef}
      >
        <svg
          ref={svgRef}
          className="graph-svg"
          viewBox={`${layout.viewBox.x.toFixed(1)} ${layout.viewBox.y.toFixed(1)} ${layout.viewBox.w.toFixed(1)} ${layout.viewBox.h.toFixed(1)}`}
          preserveAspectRatio="xMidYMid meet"
          role="img"
          aria-label={`知识依赖图谱，共 ${nodes.length} 个知识节点、${edges.length} 条依赖`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={(event) => endPan(event, false)}
          onPointerCancel={(event) => endPan(event, true)}
        >
          <defs>
            {MARKER_ITEMS.map((item) => (
              <marker
                key={item.key}
                id={`${uid}-arrow-${item.key}`}
                viewBox="0 0 10 10"
                refX="8.6"
                refY="5"
                markerWidth="6.4"
                markerHeight="6.4"
                orient="auto-start-reverse"
              >
                <path d="M 0 0.6 L 9.4 5 L 0 9.4 Z" fill={item.color} />
              </marker>
            ))}
          </defs>

          <g
            className="graph-viewport"
            transform={`translate(${view.tx.toFixed(2)} ${view.ty.toFixed(2)}) scale(${view.scale.toFixed(3)})`}
          >
            {/* 领域岛屿 */}
            <g className="graph-blobs" aria-hidden="true">
              {layout.blobs.map((blob) => (
                <g key={blob.id} className="graph-blob">
                  <ellipse
                    cx={blob.cx}
                    cy={blob.cy}
                    rx={blob.rx}
                    ry={blob.ry}
                    fill={blob.soft}
                    stroke={blob.hex}
                    strokeOpacity="0.16"
                    strokeWidth="1"
                    strokeDasharray="2 6"
                  />
                  <text
                    x={blob.cx}
                    y={blob.labelY}
                    textAnchor="middle"
                    fill={blob.hex}
                    fontSize="11.5"
                    fontWeight="700"
                    letterSpacing="0.16em"
                    opacity="0.78"
                  >
                    {blob.name}
                  </text>
                </g>
              ))}
            </g>

            {/* 依赖边 */}
            <g className="graph-edges" aria-hidden="true">
              {edgeGeos.map((geo) => (
                <path
                  key={geo.edge.id}
                  className={`graph-edge${geo.active ? ' is-active' : ''}${geo.dim ? ' is-dim' : ''}${geo.hovered ? ' is-hover' : ''}${geo.cross ? ' graph-edge--cross' : ''}`}
                  d={geo.d}
                  fill="none"
                  stroke={geo.color}
                  strokeWidth={geo.width}
                  strokeDasharray={geo.dash}
                  strokeLinecap="round"
                  opacity={geo.opacity}
                  markerEnd={`url(#${uid}-arrow-${geo.marker})`}
                  data-edge-id={geo.edge.id}
                />
              ))}
            </g>

            {/* 命中区域（不参与视觉） */}
            <g className="graph-edge-hits">
              {edgeGeos.map((geo) => (
                <path
                  key={geo.edge.id}
                  d={geo.d}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={18}
                  strokeLinecap="round"
                  className="graph-edge-hit"
                  data-edge-hit={geo.edge.id}
                  onPointerEnter={(event) => handleEdgeEnter(event, geo.edge.id)}
                  onPointerLeave={() => handleEdgeLeave(geo.edge.id)}
                />
              ))}
            </g>

            {/* 知识节点 */}
            <g className="graph-nodes">
              {orderedNodes.map((node) => {
                const pos = layout.positions.get(node.id);
                if (!pos) return null;
                const r = layout.radii.get(node.id) ?? 20;
                const domain = layout.domainByNode.get(node.id) ?? {
                  id: UNKNOWN_GROUP,
                  name: '未归类',
                  color: UNKNOWN_COLOR,
                };
                const hex = domainColorHex(domain.color);
                const soft = domainColorSoft(domain.color);
                const ink = DOMAIN_COLOR_META[domain.color]?.ink ?? '#1F4B3F';
                const state = learningState(node);
                const pending = node.stage === 'pending_stable';
                const disputed = node.confirmation === 'disputed';
                const selected = selectedId === node.id;
                const hovered = hoverId === node.id;
                const isActive = selected || hovered;
                const neighbor = Boolean(activeId) && node.id !== activeId && neighborIds.has(node.id);
                const dim = Boolean(activeId) && node.id !== activeId && !neighbor;
                const label = truncateName(node.name, 8);
                const width = pillWidth(label.text);
                const glyph = firstGlyph(node.name);

                const ariaLabel = `${node.name}，${domain.name}，${LEARNING_STATE_META[state].label}，掌握程度${MASTERY_META[node.mastery].label}${pending ? '，尚未转正' : ''}${disputed ? '，争议中' : ''}`;

                return (
                  <g
                    key={node.id}
                    className={`graph-node${selected ? ' is-selected' : ''}${hovered ? ' is-hover' : ''}${dim ? ' is-dim' : ''}${neighbor ? ' is-neighbor' : ''}${pending ? ' is-pending' : ''}`}
                    transform={`translate(${pos.x.toFixed(1)} ${pos.y.toFixed(1)})`}
                    data-graph-node={node.id}
                    data-node-id={node.id}
                    data-node-name={node.name}
                    role="button"
                    tabIndex={0}
                    aria-label={ariaLabel}
                    aria-pressed={selected}
                    onClick={(event) => handleNodeClick(event, node.id)}
                    onDoubleClick={(event) => {
                      event.stopPropagation();
                      onOpen(node.id);
                    }}
                    onKeyDown={(event) => handleNodeKeyDown(event, node.id)}
                    onPointerEnter={(event) => handleNodeEnter(event, node.id)}
                    onPointerLeave={() => handleNodeLeave(node.id)}
                  >
                    <title>{label.truncated ? `${node.name}（名称已截断）` : node.name}</title>

                    {/* 选中 / 悬浮光晕 */}
                    <circle
                      className="graph-node-halo"
                      r={r + 9}
                      fill={selected ? 'rgba(185, 124, 56, 0.12)' : 'none'}
                      stroke={selected ? '#b97c38' : hovered ? hex : 'transparent'}
                      strokeOpacity={hovered && !selected ? 0.45 : 1}
                      strokeWidth={selected ? 2.4 : 1.6}
                    />
                    {/* 键盘焦点圈 */}
                    <circle
                      className="graph-node-focus"
                      r={r + 12.5}
                      fill="none"
                      stroke="#b97c38"
                      strokeWidth="1.6"
                      strokeDasharray="2 3"
                    />
                    {/* 待稳定：赭色虚线外环 */}
                    {pending && (
                      <circle
                        r={r + 5}
                        fill="none"
                        stroke="#b97b34"
                        strokeWidth="1.3"
                        strokeDasharray="3 3.4"
                        opacity="0.7"
                      />
                    )}
                    {/* 争议中：玫红外圈 */}
                    {disputed && (
                      <circle
                        r={r + 5.2}
                        fill="none"
                        stroke="#b15044"
                        strokeWidth="2"
                      />
                    )}
                    {/* 节点主体 */}
                    <circle
                      className="graph-node-base"
                      r={r}
                      fill={pending ? '#fbf3e6' : soft}
                      stroke={pending ? '#b97b34' : hex}
                      strokeWidth={isActive ? 2.7 : 2.1}
                      strokeDasharray={pending ? '5 3.6' : undefined}
                    />
                    <text
                      className="graph-node-glyph"
                      textAnchor="middle"
                      dy="0.36em"
                      fontSize={r * 0.86}
                      fontWeight="700"
                      fill={pending ? '#8a5a20' : ink}
                      style={{ fontFamily: 'var(--font-serif)' }}
                      aria-hidden="true"
                    >
                      {glyph}
                    </text>

                    {/* 状态圆点：红点 = 待复习；绿点 = 已理解 */}
                    {state === 'due' && (
                      <circle
                        className="graph-node-dot graph-node-dot--due"
                        cx={r * 0.72}
                        cy={-r * 0.72}
                        r={5}
                        fill="#b15044"
                        stroke="#fffdf8"
                        strokeWidth="1.8"
                      />
                    )}
                    {state === 'understood' && (
                      <circle
                        className="graph-node-dot graph-node-dot--ok"
                        cx={r * 0.72}
                        cy={-r * 0.72}
                        r={4.6}
                        fill="#2f6f5e"
                        stroke="#fffdf8"
                        strokeWidth="1.8"
                      />
                    )}

                    {/* 名称药丸 */}
                    <g transform={`translate(0 ${(r + 21).toFixed(1)})`} className="graph-node-pill">
                      <rect
                        x={-width / 2}
                        y={-11.5}
                        width={width}
                        height={23}
                        rx={11.5}
                        fill="#fffdf8"
                        stroke={selected ? '#b97c38' : '#e0d8c6'}
                        strokeWidth={selected ? 1.5 : 1}
                      />
                      <text
                        textAnchor="middle"
                        dy="0.35em"
                        fontSize="11.5"
                        fontWeight="600"
                        fill="#1c2a24"
                        style={{ fontFamily: 'var(--font-sans)' }}
                      >
                        {label.text}
                      </text>
                    </g>
                  </g>
                );
              })}
            </g>
          </g>
        </svg>

        {/* 画布工具 */}
        <div className="graph-tools" role="group" aria-label="画布操作">
          <button
            type="button"
            className="graph-tool"
            onClick={() => zoomAt(1.24)}
            aria-label="放大"
            title="放大"
          >
            <ZoomIn size={16} />
          </button>
          <span className="graph-zoom mono" aria-live="off" title="当前缩放比例">
            {Math.round(view.scale * 100)}%
          </span>
          <button
            type="button"
            className="graph-tool"
            onClick={() => zoomAt(1 / 1.24)}
            aria-label="缩小"
            title="缩小"
          >
            <ZoomOut size={16} />
          </button>
          <span className="graph-tool-sep" aria-hidden="true" />
          <button
            type="button"
            className="graph-tool graph-tool--wide"
            onClick={resetView}
            aria-label="适应画布"
            title="适应画布（重置缩放与平移）"
          >
            <Maximize2 size={14} />
            <span>适应画布</span>
          </button>
        </div>

        {nodes.length > 0 && (
          <div className="graph-view-hint" aria-hidden="true">
            <span>拖拽平移</span>
            <span className="graph-view-hint-dot" />
            <span>滚轮缩放</span>
            <span className="graph-view-hint-dot" />
            <span>点击选中 · 双击打开</span>
          </div>
        )}

        {/* 节点 / 依赖 tooltip */}
        {tip && tipNode && (
          <div
            className="graph-tip"
            role="tooltip"
            style={{ left: tip.x, top: tip.y, width: 262 }}
          >
            <div className="graph-tip-head">
              <span className="graph-tip-name serif">{tipNode.name}</span>
              <span className="graph-tip-domain">
                <DomainDot color={tipNodeDomain?.color} size={7} />
                {tipNodeDomain?.name ?? '未归类'}
              </span>
            </div>
            <div className="graph-tip-badges">
              <LearningStateBadge node={tipNode} />
              {tipNode.stage === 'pending_stable' ? (
                <Badge tone="amber" dot>
                  尚未转正
                </Badge>
              ) : (
                <ConfirmationBadge level={tipNode.confirmation} stage={tipNode.stage} />
              )}
              <MasteryBadge mastery={tipNode.mastery} prefix />
            </div>
            <p className="graph-tip-excerpt">
              {excerptOf(tipNode.summary, 78) || '还没有简介。'}
            </p>
            <div className="graph-tip-foot">
              <span>
                前置 {getPrerequisites(kb, tipNode.id).length} · 后继{' '}
                {getDependents(kb, tipNode.id).length}
              </span>
              <span>点击选中 · 双击打开</span>
            </div>
          </div>
        )}

        {tip && tipEdge && tipEdgeFrom && tipEdgeTo && (
          <div
            className="graph-tip graph-tip--edge"
            role="tooltip"
            style={{ left: tip.x, top: tip.y, width: 262 }}
          >
            <div className="graph-tip-route">
              <span className="graph-tip-route-node serif">{tipEdgeFrom.name}</span>
              <span className="graph-tip-route-arrow" aria-hidden="true">
                →
              </span>
              <span className="graph-tip-route-node serif">{tipEdgeTo.name}</span>
            </div>
            <div className="graph-tip-badges">
              <DepTypeBadge
                type={tipEdge.type}
                strength={tipEdge.strength}
                skippable={tipEdge.skippable}
              />
              {tipEdgeCross && (
                <Badge tone="amber" dot>
                  跨领域依赖
                </Badge>
              )}
            </div>
            {tipEdge.note && <p className="graph-tip-excerpt">{tipEdge.note}</p>}
            <div className="graph-tip-foot">
              <span>
                {DEP_TYPE_META[tipEdge.type].label} · {DEP_STRENGTH_META[tipEdge.strength].label}
              </span>
              <span>{tipEdgeCross ? '赭色点线' : '同领域'}</span>
            </div>
          </div>
        )}
      </div>

      {/* 图例 */}
      <div className="graph-legend" aria-label="图例">
        <div className="graph-legend-group">
          <span className="graph-legend-title mono">DOMAINS</span>
          <div className="graph-legend-items">
            {kb.domains.map((domain) => (
              <span className="graph-legend-item" key={domain.id}>
                <DomainDot color={domain.color} size={8} />
                {domain.name}
              </span>
            ))}
            {nodes.some((node) => !kb.domains.some((domain) => domain.id === node.domainId)) && (
              <span className="graph-legend-item">
                <DomainDot color="moss" size={8} />
                未归类
              </span>
            )}
          </div>
        </div>

        <div className="graph-legend-group">
          <span className="graph-legend-title mono">NODES</span>
          <div className="graph-legend-items">
            <span className="graph-legend-item">
              <NodeSample variant="pending" />
              虚线圆 = 待稳定
            </span>
            <span className="graph-legend-item">
              <NodeSample variant="disputed" />
              玫红外圈 = 争议中
            </span>
            <span className="graph-legend-item">
              <NodeSample variant="due" />
              红点 = 待复习
            </span>
            <span className="graph-legend-item">
              <NodeSample variant="understood" />
              绿点 = 已理解
            </span>
          </div>
        </div>

        <div className="graph-legend-group graph-legend-group--edges">
          <span className="graph-legend-title mono">EDGES</span>
          <div className="graph-legend-items">
            {(['hard', 'soft', 'tool', 'background', 'alternative'] as DepType[]).map((type) => (
              <span className="graph-legend-item" key={type} title={DEP_TYPE_META[type].description}>
                <EdgeSample type={type} />
                {DEP_TYPE_META[type].label}
              </span>
            ))}
            <span className="graph-legend-item" title="跨领域的依赖会以赭色点线显示">
              <svg width="30" height="10" viewBox="0 0 30 10" aria-hidden="true">
                <line
                  x1="1"
                  y1="5"
                  x2="27"
                  y2="5"
                  stroke={CROSS_COLOR}
                  strokeWidth="1.6"
                  strokeDasharray={CROSS_DASH}
                  strokeLinecap="round"
                />
                <path d="M 22 1.6 L 28 5 L 22 8.4 Z" fill={CROSS_COLOR} />
              </svg>
              跨领域依赖
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

export default GraphCanvas;
