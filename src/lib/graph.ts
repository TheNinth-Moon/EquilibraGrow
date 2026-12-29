import type {
  DepStrength,
  DepType,
  DependencyEdge,
  DomainColor,
  KnowledgeBaseState,
  KnowledgeNode,
  LearningPath,
  MasteryLevel,
  PathStep,
} from '../types';
import { masteryRank } from './mastery';

export const DEP_TYPE_META: Record<
  DepType,
  { label: string; short: string; description: string; dash?: string }
> = {
  hard: { label: '硬依赖', short: '硬', description: '不懂它，就很难真正理解目标知识', dash: '' },
  soft: { label: '软依赖', short: '软', description: '了解它有助于理解，但可以先跳过', dash: '7 5' },
  tool: { label: '工具依赖', short: '工具', description: '只需要会用一个方法或结论，不必掌握整个学科', dash: '2 4' },
  background: { label: '背景依赖', short: '背景', description: '知道背景即可，不要求掌握', dash: '10 6' },
  alternative: { label: '替代路径', short: '替代', description: '可用另一条路线绕开或补充标准依赖', dash: '12 4 2 4' },
};

export const DEP_STRENGTH_META: Record<DepStrength, { label: string; short: string }> = {
  must: { label: '必须掌握', short: '必须' },
  suggest: { label: '建议掌握', short: '建议' },
  aware: { label: '了解即可', short: '了解' },
};

export const DOMAIN_COLOR_META: Record<DomainColor, { hex: string; soft: string; ink: string }> = {
  pine: { hex: '#2F6F5E', soft: '#E4EFE9', ink: '#1F4B3F' },
  ochre: { hex: '#BF7D38', soft: '#F7EAD8', ink: '#7C4F1D' },
  indigo: { hex: '#54629F', soft: '#E8EBF6', ink: '#333E6D' },
  rose: { hex: '#B25C62', soft: '#F7E5E6', ink: '#71353A' },
  sky: { hex: '#3F7F9E', soft: '#E3F0F5', ink: '#28566B' },
  plum: { hex: '#7C5A8C', soft: '#EFE7F4', ink: '#4E355A' },
  moss: { hex: '#6F7F3F', soft: '#EEF1DE', ink: '#485425' },
};

export const DOMAIN_PALETTE: DomainColor[] = ['pine', 'ochre', 'indigo', 'rose', 'sky', 'plum', 'moss'];

export function domainColorHex(color: DomainColor | string | undefined): string {
  return DOMAIN_COLOR_META[(color as DomainColor) ?? 'pine']?.hex ?? '#2F6F5E';
}

export function domainColorSoft(color: DomainColor | string | undefined): string {
  return DOMAIN_COLOR_META[(color as DomainColor) ?? 'pine']?.soft ?? '#E4EFE9';
}

export function normalizeName(name: string): string {
  return name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\u3000·・,，。.、;；:：'"“”‘’（）()\[\]【】《》<>_-]/g, '');
}

export function getNodeById(kb: KnowledgeBaseState, id: string | null | undefined): KnowledgeNode | undefined {
  if (!id) return undefined;
  return kb.nodes.find((n) => n.id === id);
}

export function findNodeByName(kb: KnowledgeBaseState, name: string): KnowledgeNode | undefined {
  const target = normalizeName(name);
  if (!target) return undefined;
  return kb.nodes.find(
    (n) => normalizeName(n.name) === target || n.aliases.some((a) => normalizeName(a) === target),
  );
}

export function getDomainById(kb: KnowledgeBaseState, id: string | null | undefined) {
  if (!id) return undefined;
  return kb.domains.find((d) => d.id === id);
}

export function getNodeDomain(kb: KnowledgeBaseState, node: KnowledgeNode) {
  return kb.domains.find((d) => d.id === node.domainId);
}

export interface PrereqInfo {
  edge: DependencyEdge;
  node: KnowledgeNode;
}

export function getPrerequisites(kb: KnowledgeBaseState, nodeId: string): PrereqInfo[] {
  return kb.edges
    .filter((e) => e.to === nodeId)
    .map((edge) => {
      const node = getNodeById(kb, edge.from);
      return node ? { edge, node } : null;
    })
    .filter((x): x is PrereqInfo => Boolean(x));
}

export function getDependents(kb: KnowledgeBaseState, nodeId: string): PrereqInfo[] {
  return kb.edges
    .filter((e) => e.from === nodeId)
    .map((edge) => {
      const node = getNodeById(kb, edge.to);
      return node ? { edge, node } : null;
    })
    .filter((x): x is PrereqInfo => Boolean(x));
}

export function getPathsForTarget(kb: KnowledgeBaseState, targetId: string): LearningPath[] {
  return kb.paths
    .filter((p) => p.targetId === targetId)
    .slice()
    .sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'standard' ? -1 : 1;
      if (Boolean(a.recommended) !== Boolean(b.recommended)) return a.recommended ? -1 : 1;
      return a.createdAt.localeCompare(b.createdAt);
    });
}

export function getWeakPrerequisites(
  kb: KnowledgeBaseState,
  nodeId: string,
  threshold: MasteryLevel = 'recall',
): PrereqInfo[] {
  const minRank = masteryRank(threshold);
  return getPrerequisites(kb, nodeId)
    .filter(({ node }) => node.stage === 'pending_stable' || masteryRank(node.mastery) < minRank)
    .sort((a, b) => {
      const rankDiff = masteryRank(a.node.mastery) - masteryRank(b.node.mastery);
      if (rankDiff !== 0) return rankDiff;
      const mustDiff = Number(b.edge.strength === 'must') - Number(a.edge.strength === 'must');
      return mustDiff;
    });
}

export function getPathStepNode(kb: KnowledgeBaseState, step: PathStep): KnowledgeNode | undefined {
  return getNodeById(kb, step.nodeId);
}

export function getPathStepNodes(kb: KnowledgeBaseState, path: LearningPath): KnowledgeNode[] {
  return path.steps
    .map((s) => getNodeById(kb, s.nodeId))
    .filter((n): n is KnowledgeNode => Boolean(n));
}

/** 无向连通分量：用于判断知识群组是否穩定、是否孤立 */
export function getConnectedComponent(kb: KnowledgeBaseState, startId: string): string[] {
  const seen = new Set<string>([startId]);
  const queue = [startId];
  while (queue.length) {
    const id = queue.shift()!;
    for (const e of kb.edges) {
      const other = e.from === id ? e.to : e.to === id ? e.from : null;
      if (other && !seen.has(other) && getNodeById(kb, other)) {
        seen.add(other);
        queue.push(other);
      }
    }
  }
  return [...seen];
}

export function isIsolatedNode(kb: KnowledgeBaseState, nodeId: string): boolean {
  return !kb.edges.some((e) => e.to === nodeId || e.from === nodeId);
}

export function getDomainNodeCount(kb: KnowledgeBaseState, domainId: string): number {
  return kb.nodes.filter((n) => n.domainId === domainId).length;
}

export function countNodesByStage(kb: KnowledgeBaseState): { formal: number; pending: number } {
  let formal = 0;
  let pending = 0;
  for (const n of kb.nodes) {
    if (n.stage === 'pending_stable') pending += 1;
    else formal += 1;
  }
  return { formal, pending };
}
