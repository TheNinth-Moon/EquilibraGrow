import type { CorrectionKind, NodeHistoryEntry, NodeSource } from '../../types';
import { stripKeywordMarkers } from '../MarkdownView';

/* ------------------------------------------------------------------
 * 知识库 / 知识详情 / 知识地图共用的小工具与中文文案
 * ------------------------------------------------------------------ */

export const CORRECTION_KINDS: CorrectionKind[] = ['inaccurate', 'too_jumpy', 'wrong', 'other'];

export const CORRECTION_KIND_META: Record<CorrectionKind, { label: string; hint: string }> = {
  inaccurate: { label: '不准确', hint: '表述有偏差，容易让人误解' },
  too_jumpy: { label: '太跳跃', hint: '中间少了关键步骤，不太好懂' },
  wrong: { label: '有错误', hint: '知识性错误，需要更正' },
  other: { label: '其他', hint: '其他想反馈的问题' },
};

export const SOURCE_KIND_META: Record<NodeSource['kind'], { label: string; hint: string }> = {
  builtin: { label: '内置示例', hint: '来自图式生长示例库' },
  ai: { label: 'AI 生成', hint: '由 AI 整理生成' },
  user: { label: '用户创建', hint: '由你手动创建或确认' },
  import: { label: '导入', hint: '随知识库一并导入' },
};

export const HISTORY_BY_LABEL: Record<NodeHistoryEntry['by'], string> = {
  builtin: '示例库',
  ai: 'AI 整理',
  user: '我',
  import: '导入',
  system: '系统',
};

/** 去掉 `[[关键词]]` 标记与常见 Markdown 记号，得到适合卡片摘要的纯文本。 */
export function plainText(text: string | undefined | null): string {
  if (!text) return '';
  return stripKeywordMarkers(text)
    .replace(/```[\s\S]*?```/g, (block) =>
      block
        .replace(/```[a-zA-Z0-9_+-]*\n?/g, '')
        .replace(/\n+/g, ' ')
        .trim(),
    )
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/^\s{0,3}(?:[-*+]|\d+\.)\s+/gm, '')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/~~(.*?)~~/g, '$1')
    .replace(/(^|[\s(])([*_])([^*_\n]+)\2(?=[\s).,，。；;:：!?！？]|$)/g, '$1$3')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 纯文本摘要：超长时截断并追加省略号。 */
export function excerptOf(text: string | undefined | null, limit = 140): string {
  const plain = plainText(text);
  if (plain.length <= limit) return plain;
  return `${plain.slice(0, Math.max(0, limit - 1)).trimEnd()}…`;
}

/** 解析中英文逗号、顿号、分号分隔的列表输入。 */
export function splitTokens(value: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of value.split(/[,，、;；\n]/)) {
    const token = raw.trim();
    if (!token) continue;
    const key = token.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(token);
  }
  return out;
}

/** 把字符串数组拼回输入框文本（使用中文逗号，便于继续编辑）。 */
export function joinTokens(list: string[] | undefined | null): string {
  return (list ?? []).join('，');
}

/** 合并去重（忽略英文大小写）。 */
export function uniqTokens(...lists: string[][]): string[] {
  return splitTokens(lists.flat().join('，'));
}

/** 取名称首字符（兼容代理对与中文）。 */
export function firstGlyph(name: string): string {
  const chars = Array.from(name.trim());
  return chars[0] ?? '知';
}

/** 截断显示名称（按字符而非字节）。 */
export function truncateName(name: string, max = 8): { text: string; truncated: boolean } {
  const chars = Array.from(name.trim());
  if (chars.length <= max) return { text: name.trim(), truncated: false };
  return { text: `${chars.slice(0, max).join('')}…`, truncated: true };
}
