import type { AISettings, ExploreContext, KnowledgeNode, PromptOverrides } from '../types';

export type PromptKind = 'answer' | 'explain' | 'quiz' | 'learn';
export type PromptPart = 'system' | 'user';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface PromptTemplate {
  system: string;
  user: string;
}

export interface PromptVariable {
  token: string;
  description: string;
}

/**
 * 默认提示词模板。
 * 注意：问答与解释的提示词都不注入用户的知识库内容，AI 先生成独立的回答，
 * 应用再在本地做要点抽取与知识库匹配，避免“为了兼容知识库而扭曲答案”。
 */
export const DEFAULT_PROMPTS: Record<PromptKind, PromptTemplate> = {
  learn: {
    system: `你是“图式生长 EquilibraGrow”的学习助手。请用简体中文和 Markdown，直接、准确、通俗地回应用户。

回答规则：
1. 把值得进一步查看的关键知识点用 **加粗** 标出，且只加粗这类知识点。
2. 每次正常回答的最后，另起一块写【猜你想问】，下面用短横线列出 2-3 个可以继续推荐给用户的问题。正文中不要出现这个标记。
3. 用户只发来一个知识词时，先用 2-4 句话简短解释它；用户要求展开或详细解释时，再给出完整解释。
4. 用户要求输出 JSON、出题、批改或整理时，只输出用户要求的 JSON 或内容，不要附加【猜你想问】，不要输出任何额外文字。`,
    user: `{{question}}`,
  },
  answer: {
    system: `你是“图式生长 EquilibraGrow”的学习助手。请直接、准确、通俗地回答用户的问题，不要假设或引用用户的知识库，不要迎合某个预设的学科框架；不确定的内容要明确说明，不要编造出处或引用。
严格输出 JSON，不要输出 Markdown 代码块或 JSON 之外的任何文字。
所有面向用户的文字使用简体中文。`,
    user: `用户的问题：
{{question}}

请直接回答这个问题。不要考虑或引用某个知识库，也不要为了匹配已有知识而改变答案。
输出 JSON：
{
  "answer": "Markdown 正文，2-5 段，直接、完整、通俗；不要使用大标题；用 [[知识名]] 标出 2-5 个值得进一步了解的关键词",
  "keywords": ["与正文中 [[...]] 一一对应的关键词"],
  "keyPoints": [
    { "title": "要点名（简短、规范）", "detail": "用 1-2 句话概括这个要点", "domain": "所属领域（如：数学、物理、机器学习）" }
  ],
  "summary": "1-2 句总结这次回答的核心",
  "followUps": ["2-3 个自然的下一步问题"]
}
要求：keyPoints 必须从回答中抽取 2-5 个独立要点，不要把整段回答原样复制；关键词和要点名要规范、通用。`,
  },
  explain: {
    system: `你是“图式生长 EquilibraGrow”的学习助手。请直接、准确、通俗地解释学习者当前遇到的知识词，不假设或引用其个人知识库，不强行套用既有课程或命名体系；不确定时明确说明，不编造出处或引用。
严格输出 JSON，不要输出 Markdown 代码块或 JSON 之外的任何文字。
所有面向用户的文字使用简体中文。`,
    user: `学习者正在沿以下脉络逐层展开：{{path}}。当前解释层级：{{depth}}。需要解释的知识词是：「{{keyword}}」。
{{plainInstruction}}

请直接解释这个概念，并给出必要的学习路线。输出 JSON：
{
  "name": "{{keyword}}",
  "aliases": ["别名，1-2 个即可"],
  "summary": "Markdown 正文，2-4 段，通俗准确；用 [[知识名]] 标出 2-4 个可点击词，这些词必须出现在正文中",
  "plainSummary": "如果适用，给一段更通俗的版本；没有可省略",
  "preface": "一句可选的引言或定位",
  "keywords": ["与 [[...]] 对应的关键词"],
  "domainName": "所属学习领域",
  "tags": ["2-4 个标签"],
  "prerequisites": [
    { "name": "前置知识名", "type": "hard|soft|tool|background|alternative", "strength": "must|suggest|aware", "skippable": false, "note": "为什么需要它，一句话" }
  ],
  "paths": [
    { "title": "路径名，如：从函数到导数", "kind": "standard|alternative", "description": "适合谁或为什么", "steps": [ { "nodeName": "步骤对应的知识名，可留空表示非知识节点的动作", "title": "步骤标题", "detail": "具体怎么做，1-2 句" } ], "estimatedMinutes": 15, "recommended": true }
  ]
}
约束：不要引用或假设某个个人知识库；前置知识和路径步骤可以使用你认为必要的规范概念名；不要编造引用。只输出 JSON。`,
  },
  quiz: {
    system: `你是“图式生长 EquilibraGrow”的学习助手。请根据给定的知识点内容出复习题，内容准确、克制，不编造；严格输出 JSON 数组，不要输出 Markdown 代码块或 JSON 之外的文字；所有面向用户的文字使用简体中文。`,
    user: `请为知识点「{{nodeName}}」出 2 道复习题，用于检验是否真正理解。
知识点简介：
{{nodeSummary}}

输出 JSON 数组（只要数组）：
[
  { "type": "choice", "prompt": "题干", "options": ["A", "B", "C", "D"], "answerIndex": 0, "answer": "正确选项文本", "explanation": "为什么" },
  { "type": "short", "prompt": "简答题题干", "answer": "参考答案", "explanation": "评分要点" }
]
题目要围绕概念理解与应用，不要考死记硬背。只输出 JSON 数组。`,
  },
};

export const PROMPT_VARIABLES: Record<PromptKind, PromptVariable[]> = {
  learn: [{ token: '{{question}}', description: '用户本轮输入的问题或关键词' }],
  answer: [{ token: '{{question}}', description: '用户输入的原始问题' }],
  explain: [
    { token: '{{keyword}}', description: '当前要解释的知识词' },
    { token: '{{path}}', description: '本次逐层展开的脉络（如：问题 → 极限）' },
    { token: '{{depth}}', description: '当前解释层级（从 1 开始）' },
    { token: '{{plainInstruction}}', description: '标准解释或通俗版的说明文字' },
  ],
  quiz: [
    { token: '{{nodeName}}', description: '知识点名称' },
    { token: '{{nodeSummary}}', description: '知识点简介（已去除 [[...]] 标记）' },
  ],
};

export const PROMPT_KIND_META: Record<PromptKind, { label: string; description: string }> = {
  learn: {
    label: '原生问答与学习整理',
    description:
      '新学习流程的主提示词：原生回答、关键词简释/详解、结束后的整理与问卷共用这一 System；User 模板用于普通提问与关键词输入。',
  },
  answer: { label: '旧版问答回答（兼容）', description: '旧版整理流程使用的回答提示词；新问答页不再调用。' },
  explain: { label: '旧版关键词解释（兼容）', description: '旧版解释页使用的解释提示词；新问答页不再调用。' },
  quiz: { label: '复习出题', description: '复习页为单个知识点生成复习题时发送给 AI 的提示词。' },
};

export const DEFAULT_SYSTEM_PROMPT = DEFAULT_PROMPTS.answer.system;

export function promptOverride(
  kind: PromptKind,
  part: PromptPart,
  settings: AISettings,
): string {
  const overrides: PromptOverrides = settings.promptOverrides ?? {};
  const key = `${kind}${part === 'system' ? 'System' : 'User'}` as keyof PromptOverrides;
  const custom = overrides[key];
  if (typeof custom === 'string' && custom.trim()) return custom;
  return DEFAULT_PROMPTS[kind][part];
}

export function renderTemplate(template: string, variables: Record<string, string>): string {
  return template.replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (match, name: string) => {
    if (Object.prototype.hasOwnProperty.call(variables, name)) return variables[name];
    return match;
  });
}

export function buildAnswerMessages(question: string, settings: AISettings): ChatMessage[] {
  return [
    { role: 'system', content: promptOverride('answer', 'system', settings) },
    {
      role: 'user',
      content: renderTemplate(promptOverride('answer', 'user', settings), { question }),
    },
  ];
}

export function buildExplainMessages(
  keyword: string,
  ctx: ExploreContext,
  settings: AISettings,
): ChatMessage[] {
  const path = ctx.stack.length ? ctx.stack.join(' → ') : '（本次探究的起点）';
  const plainInstruction = ctx.plain
    ? '本次需要一份“通俗版”解释：尽量少依赖前置知识，用类比和例子先建立直觉；它会被标记为待稳定，不进入正式知识库。'
    : '本次需要一份标准的解释与学习路径。';
  return [
    { role: 'system', content: promptOverride('explain', 'system', settings) },
    {
      role: 'user',
      content: renderTemplate(promptOverride('explain', 'user', settings), {
        keyword,
        path,
        depth: String(ctx.depth + 1),
        plainInstruction,
      }),
    },
  ];
}

export function buildQuizMessages(node: KnowledgeNode, settings: AISettings): ChatMessage[] {
  return [
    { role: 'system', content: promptOverride('quiz', 'system', settings) },
    {
      role: 'user',
      content: renderTemplate(promptOverride('quiz', 'user', settings), {
        nodeName: node.name,
        nodeSummary: node.summary.replace(/\[\[|\]\]/g, ''),
      }),
    },
  ];
}

export function resetPromptOverride(
  overrides: PromptOverrides,
  kind: PromptKind,
  part?: PromptPart,
): PromptOverrides {
  const next: PromptOverrides = { ...overrides };
  const keys = part
    ? ([`${kind}${part === 'system' ? 'System' : 'User'}`] as (keyof PromptOverrides)[])
    : ([
        `${kind}System`,
        `${kind}User`,
      ] as (keyof PromptOverrides)[]);
  for (const key of keys) delete next[key];
  return next;
}
