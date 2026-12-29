import { useCallback, useMemo, type MouseEvent } from 'react';
import MarkdownIt, { type StateInline } from 'markdown-it';

/**
 * MarkdownView —— 图式生长的统一正文渲染器
 *
 * · markdown-it，html:false / breaks:false / linkify:false，绝不输出原始 HTML；
 * · 额外支持 `[[关键词]]` 内联语法：
 *     - 传了 onKeyword 时渲染为 <button class="kw" data-kw="关键词">，点击通过容器事件委托回调；
 *     - 没传 onKeyword 时渲染为 <span class="kw kw--static">，仅作高亮展示。
 * · 其余标准 Markdown（段落、加粗/斜体、列表、引用、行内代码、标题、链接）照常渲染。
 */

export interface MarkdownViewProps {
  text: string;
  onKeyword?: (keyword: string) => void;
  /** 把 Markdown 加粗（**...**）也视为可点击知识词；新学习流程使用 */
  boldKeywords?: boolean;
  className?: string;
}

const ESCAPE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ESCAPE_MAP[ch] ?? ch);
}

function decodeHtml(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec: string) => String.fromCodePoint(Number(dec)));
}

/**
 * 新学习流程中，AI 把知识词直接加粗（**...**）。把每个 strong 转成可点的知识词按钮；
 * 只转换含普通文字的 strong，避免把链接、嵌套结构包坏。
 */
function makeBoldKeywordsInteractive(html: string): string {
  return html.replace(/<strong>([\s\S]*?)<\/strong>/g, (match, inner: string) => {
    if (/<(?:a|button|strong)\b/i.test(inner)) return match;
    const text = decodeHtml(inner.replace(/<[^>]+>/g, ''))
      .replace(/\s+/g, ' ')
      .trim();
    if (!text) return match;
    return `<button type="button" class="kw kw--bold" data-kw="${escapeHtml(text)}">${inner}</button>`;
  });
}

/** `[[关键词]]`：不跨行、不允许嵌套方括号，长度 1–60。 */
const KEYWORD_MARKER_RE = /\[\[([^[\]\n]{1,60}?)\]\]/g;
const KEYWORD_RULE_RE = /^\[\[([^[\]\n]{1,60}?)\]\]/;

interface MarkdownEnv {
  /** 是否渲染为可点击按钮（由 onKeyword 是否存在决定） */
  interactive?: boolean;
}

function keywordInlineRule(state: StateInline, silent: boolean): boolean {
  const start = state.pos;
  if (state.src.charCodeAt(start) !== 0x5b /* [ */ || state.src.charCodeAt(start + 1) !== 0x5b) {
    return false;
  }
  const match = KEYWORD_RULE_RE.exec(state.src.slice(start));
  if (!match) return false;
  const keyword = match[1].trim();
  if (!keyword) return false;

  if (!silent) {
    const token = state.push('kw', 'kw', 0);
    token.content = keyword;
    token.markup = '[[';
    token.info = 'kw';
  }
  state.pos = start + match[0].length;
  return true;
}

function createMarkdown(): MarkdownIt {
  const md = new MarkdownIt({
    html: false,
    breaks: false,
    linkify: false,
    typographer: false,
  });

  // 在普通链接规则之前识别 [[关键词]]；行内代码（backticks）规则排在更前面，
  // 所以 `[[x]]` 仍会被当作代码而不是关键词。
  md.inline.ruler.before('link', 'kw', keywordInlineRule);

  md.renderer.rules.kw = (tokens, idx, _options, env: MarkdownEnv) => {
    const keyword = tokens[idx].content ?? '';
    const safe = escapeHtml(keyword);
    if (env?.interactive) {
      return `<button type="button" class="kw" data-kw="${safe}">${safe}</button>`;
    }
    return `<span class="kw kw--static">${safe}</span>`;
  };

  // 外链统一新窗口打开；非 http(s)/mailto 的链接一律失效，避免 javascript: 等协议。
  md.renderer.rules.link_open = (tokens, idx, options, _env, self) => {
    const token = tokens[idx];
    const href = (token.attrGet('href') ?? '').trim();
    if (/^(https?:\/\/|mailto:)/i.test(href)) {
      token.attrSet('target', '_blank');
      token.attrSet('rel', 'noopener noreferrer nofollow');
    } else {
      token.attrSet('href', '#');
    }
    return self.renderToken(tokens, idx, options);
  };

  // 不加载外部图片：把图片降级为替代文字，保持“无外部资源”的承诺。
  md.renderer.rules.image = (tokens, idx) => {
    const alt = tokens[idx].content ?? '';
    return alt ? `<span class="md-image-alt">${escapeHtml(alt)}</span>` : '';
  };

  return md;
}

const md = createMarkdown();

/** 去掉 `[[关键词]]` 标记，得到适合卡片摘要/纯文本场景的字符串。 */
export function stripKeywordMarkers(text: string): string {
  if (!text) return '';
  return text.replace(/\[\[([^[\]\n]{1,60}?)\]\]/g, '$1');
}

export function MarkdownView({ text, onKeyword, boldKeywords = false, className = '' }: MarkdownViewProps) {
  const interactive = Boolean(onKeyword);
  const html = useMemo(() => {
    const rendered = md.render(text ?? '', { interactive } satisfies MarkdownEnv);
    return interactive && boldKeywords ? makeBoldKeywordsInteractive(rendered) : rendered;
  }, [text, interactive, boldKeywords]);

  const handleClick = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      if (!onKeyword) return;
      const target = event.target as HTMLElement | null;
      const trigger = target?.closest?.('button.kw[data-kw]') as HTMLElement | null;
      if (!trigger || !event.currentTarget.contains(trigger)) return;
      const keyword = trigger.dataset.kw?.trim();
      if (!keyword) return;
      event.preventDefault();
      onKeyword(keyword);
    },
    [onKeyword],
  );

  return (
    <div
      className={`markdown md-view ${className}`.trim()}
      onClick={onKeyword ? handleClick : undefined}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

export default MarkdownView;
