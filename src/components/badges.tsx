import type { ConfirmationLevel, DepStrength, DepType, DomainColor, KnowledgeNode, MasteryLevel, NodeStage } from '../types';
import {
  DEP_STRENGTH_META,
  DEP_TYPE_META,
  DOMAIN_COLOR_META,
} from '../lib/graph';
import {
  LEARNING_STATE_META,
  MASTERY_META,
  learningState,
  type LearningState,
} from '../lib/mastery';
import { Badge, type Tone } from './ui';

const MASTERY_TONE: Record<MasteryLevel, Tone> = {
  unseen: 'muted',
  vague: 'amber',
  recognize: 'info',
  recall: 'pine',
  apply: 'pine',
  transfer: 'moss',
};

export function MasteryBadge({ mastery, prefix = false }: { mastery: MasteryLevel; prefix?: boolean }) {
  const meta = MASTERY_META[mastery];
  return (
    <Badge tone={MASTERY_TONE[mastery]} dot title={meta.description}>
      {prefix ? `掌握 · ${meta.label}` : meta.label}
    </Badge>
  );
}

export function LearningStateBadge({
  node,
  now = new Date(),
}: {
  node: Pick<KnowledgeNode, 'stage' | 'mastery' | 'review'>;
  now?: string | number | Date;
}) {
  const state: LearningState = learningState(node, now);
  const meta = LEARNING_STATE_META[state];
  return (
    <Badge tone={meta.tone} dot title={meta.description}>
      {meta.label}
    </Badge>
  );
}

const CONFIRM_TONE: Record<ConfirmationLevel, Tone> = {
  unconfirmed: 'muted',
  ai_confirmed: 'info',
  human_confirmed: 'pine',
  disputed: 'rose',
};

const CONFIRM_LABEL: Record<ConfirmationLevel, string> = {
  unconfirmed: '未确认',
  ai_confirmed: 'AI 初检',
  human_confirmed: '已确认',
  disputed: '争议中',
};

export function ConfirmationBadge({
  level,
  stage,
}: {
  level: ConfirmationLevel;
  stage?: NodeStage;
}) {
  if (stage === 'pending_stable') return <Badge tone="amber">待稳定</Badge>;
  if (level === 'disputed') return <Badge tone="rose">争议中</Badge>;
  return (
    <Badge tone={CONFIRM_TONE[level]} title={level === 'human_confirmed' ? '内容已由你或示例库确认' : undefined}>
      {CONFIRM_LABEL[level]}
    </Badge>
  );
}

const DEP_TONE: Record<DepType, Tone> = {
  hard: 'rose',
  soft: 'info',
  tool: 'plum',
  background: 'muted',
  alternative: 'amber',
};

export function DepTypeBadge({
  type,
  strength,
  skippable,
  compact = false,
}: {
  type: DepType;
  strength?: DepStrength;
  skippable?: boolean;
  compact?: boolean;
}) {
  const meta = DEP_TYPE_META[type];
  const parts = [meta.label];
  if (strength) parts.push(DEP_STRENGTH_META[strength].short);
  if (!compact && skippable) parts.push('可跳过');
  return (
    <Badge tone={DEP_TONE[type]} title={meta.description}>
      {parts.join(' · ')}
    </Badge>
  );
}

export function DomainDot({ color, size = 8 }: { color: DomainColor | string | undefined; size?: number }) {
  const hex = DOMAIN_COLOR_META[(color as DomainColor) ?? 'pine']?.hex ?? '#2F6F5E';
  return (
    <span
      style={{
        display: 'inline-block',
        width: size,
        height: size,
        borderRadius: '50%',
        background: hex,
        flex: '0 0 auto',
      }}
    />
  );
}
