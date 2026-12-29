/* ------------------------------------------------------------------
 * 图式生长 EquilibraGrow — 演示模式（Mock Provider）
 * 不联网、不读写文件；所有内容为内置示例，UI 会标注「演示模式」。
 * 这里只负责生成内容本身：provider / fallbackNotice 由 service 层补充。
 * ------------------------------------------------------------------ */
import type {
  AnswerResult,
  ExploreContext,
  ExplanationPath,
  ExplanationPathStep,
  ExplanationPrereq,
  ExplanationResult,
  KnowledgeBaseState,
  KnowledgeNode,
  NodeSource,
  ReviewQuestion,
} from '../types';

const EXTRA_AI_LABEL = 'AI 生成 · 演示模式';

/* ==================================================================
 * 一、通用小工具
 * ================================================================== */

function str(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return '';
  return String(value);
}

/** 用于名称/别名精确匹配：NFKC 归一化后去掉 [[ ]]、空白，忽略大小写。 */
function lookupKey(text: string): string {
  return str(text)
    .normalize('NFKC')
    .replace(/\[\[|\]\]/g, '')
    .replace(/\s+/g, '')
    .toLowerCase();
}

/** 用于在问题里做宽松匹配：NFKC 归一化后只保留文字与数字，去掉标点、空白与包裹符号。 */
function compactText(text: string): string {
  return str(text)
    .normalize('NFKC')
    .replace(/\[\[|\]\]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

/** 去掉 [[ ]] 标记与轻量 Markdown 强调符号，用于参考答案与摘要句。 */
function stripMarkers(text: string): string {
  return str(text)
    .replace(/\[\[([^\[\]]+)\]\]/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 取第一句，作为「相关概念」的一句话说明。 */
function firstSentence(text: string, maxLen: number = 86): string {
  const clean = str(text).replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const match = clean.match(/^[\s\S]*?[。！？!?]/);
  const sentence = match ? match[0] : clean;
  return sentence.length > maxLen ? `${sentence.slice(0, maxLen)}…` : sentence;
}

/** 按出现顺序取出 markdown 中所有 [[...]] 里的名称（去重）。 */
function namesInMarkers(markdown: string): string[] {
  const out: string[] = [];
  const re = /\[\[([^\[\]]+)\]\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(str(markdown))) !== null) {
    const name = m[1].trim();
    if (name && !out.includes(name)) out.push(name);
  }
  return out;
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let from = 0;
  for (;;) {
    const idx = haystack.indexOf(needle, from);
    if (idx === -1) break;
    count += 1;
    from = idx + needle.length;
  }
  return count;
}

/** 短名字是否只出现在更长的命中名字内部（如「损失函数」里的「函数」）。 */
function isCoveredByLonger(q: string, key: string, longerKeys: string[]): boolean {
  const total = countOccurrences(q, key);
  if (total === 0) return true;
  let covered = 0;
  for (const longer of longerKeys) covered += countOccurrences(q, longer);
  return covered >= total;
}

function cloneQuestion(q: ReviewQuestion): ReviewQuestion {
  return q.options ? { ...q, options: [...q.options] } : { ...q };
}

/* ==================================================================
 * 二、拓展概念语料（演示模式内置，可能尚未进入个人知识库）
 * ================================================================== */

interface ExtraConcept {
  name: string;
  aliases: string[];
  domainName: string;
  summary: string;
  plainSummary: string;
  keywords: string[];
  tags: string[];
  prerequisites: ExplanationPrereq[];
  paths: ExplanationPath[];
  sources: NodeSource[];
}

function extraSources(): NodeSource[] {
  return [
    {
      kind: 'ai',
      label: EXTRA_AI_LABEL,
      note: '演示模式内置的拓展概念讲解，接入真实 AI 后可获得更完整的推导与例子',
    },
  ];
}

const EXTRA_CONCEPTS: ExtraConcept[] = [
  {
    name: '无穷小',
    aliases: ['无穷小量', 'infinitesimal'],
    domainName: '微积分入门',
    summary:
      '[[无穷小]]是指在某个变化过程中，极限为零的变量。例如当 x → 0 时，x、x²、sin x 都是无穷小。它不是一个很小的固定数，而是一种「无限趋近于 0」的趋势。[[极限]]是定义无穷小的前提；在求[[导数]]时，我们正是让自变量的增量成为无穷小，再看函数值增量与它的比值趋向哪里。',
    plainSummary:
      '[[无穷小]]可以理解成「正在逼近 0 的量」：它不是 0，也不是一个特别小的数，而是随着过程推进，可以变得比任何给定的正数都小。比如 x 越来越接近 0 时，x² 就缩得比 x 还快。学[[导数]]时，我们让自变量的变化量变成无穷小，看函数值的变化量与它的比值稳定在哪里。',
    keywords: ['无穷小', '极限', '导数'],
    tags: ['微积分', '极限', '拓展概念'],
    prerequisites: [
      {
        name: '极限',
        type: 'hard',
        strength: 'must',
        skippable: false,
        note: '无穷小是用极限定义的：在某个变化过程中极限为零的变量。',
      },
      {
        name: '函数',
        type: 'soft',
        strength: 'suggest',
        skippable: true,
        note: '先能看懂「x → 0 时 f(x) 怎么变」，会更容易接受无穷小的说法。',
      },
    ],
    paths: [
      {
        title: '从函数到无穷小',
        kind: 'standard',
        description: '沿着「函数 → 极限 → 无穷小」的顺序，理解「无限趋近于 0」这件事。',
        steps: [
          {
            nodeName: '函数',
            title: '函数：先会看「x 靠近 0 时 y 怎么变」',
            detail:
              '回顾函数值与自变量的对应关系，重点关注自变量越来越接近 0 时，函数值的变化趋势。',
          },
          {
            nodeName: '极限',
            title: '极限：理解「无限靠近」',
            detail:
              '极限只关心靠近过程中的趋势，不要求自变量真的到达那一点——这正是描述无穷小的语言。',
          },
          {
            nodeName: '无穷小',
            title: '无穷小：极限为零的变量',
            detail:
              '当 x → 0 时，x、x²、sin x 都趋于 0，它们都是无穷小。注意：无穷小不是一个很小的固定数，而是一种趋势。',
          },
        ],
        estimatedMinutes: 20,
        recommended: true,
      },
    ],
    sources: extraSources(),
  },
  {
    name: '平行四边形定则',
    aliases: ['力的平行四边形定则', '平行四边形法则'],
    domainName: '力与向量',
    summary:
      '[[平行四边形定则]]是向量相加的几何法则：把两个共点[[向量]]的起点放在一起作为邻边，作平行四边形，从共同起点出发的对角线就表示它们的和。[[力的合成]]正是按这个定则进行的。定则同时适用于位移、速度等所有向量；当两个向量互相垂直时，合力大小可以用勾股定理直接求出。',
    plainSummary:
      '想象你同时用两根绳子拉一个箱子，两个力方向不同。它们合起来的效果，可以用一个「对角线方向」的力来代替：以两个力为邻边画一个平行四边形，对角线就是合力。这就是[[平行四边形定则]]，它把「方向」也纳入了加法。',
    keywords: ['平行四边形定则', '向量', '力的合成'],
    tags: ['力学', '向量', '拓展概念'],
    prerequisites: [
      {
        name: '向量',
        type: 'hard',
        strength: 'must',
        skippable: false,
        note: '定则的本质是向量加法，先要理解向量的大小与方向。',
      },
      {
        name: '力的合成',
        type: 'soft',
        strength: 'suggest',
        skippable: true,
        note: '也可以在学习力的合成时一并掌握这条定则。',
      },
    ],
    paths: [
      {
        title: '从向量到平行四边形定则',
        kind: 'standard',
        description: '从向量的表示与加法出发，把定则用到力的合成上。',
        steps: [
          {
            nodeName: '向量',
            title: '向量：有大小，也有方向',
            detail: '会用有向线段或坐标表示向量，知道向量可以平移，但方向不能随意改变。',
          },
          {
            nodeName: '力的合成',
            title: '力的合成：找一个等效的合力',
            detail: '几个力共同作用的效果可以用一个合力代替；接下来要解决的就是「合力怎么画」。',
          },
          {
            nodeName: '平行四边形定则',
            title: '平行四边形定则：对角线就是合力',
            detail:
              '以两个共点力为邻边作平行四边形，从共同起点出发的对角线就表示合力；两个力垂直时还可以用勾股定理求大小。',
          },
        ],
        estimatedMinutes: 25,
        recommended: true,
      },
    ],
    sources: extraSources(),
  },
  {
    name: '学习率',
    aliases: ['步长', 'learning rate'],
    domainName: '机器学习基础',
    summary:
      '[[学习率]]是[[梯度下降]]中控制每一步更新幅度的超参数：参数沿着负[[梯度]]方向移动时，每次移动的距离等于学习率乘以梯度的大小。学习率太小，[[损失函数]]下降得很慢，要走很多步；太大，则可能在谷底两侧来回振荡甚至发散。它通常需要根据训练情况手动调节或按计划衰减。',
    plainSummary:
      '回到「蒙眼下山」的比喻：[[梯度]]告诉你哪边最陡，[[学习率]]就是你每一步迈多大。步子太小，天黑前下不了山；步子太大，可能一脚跨过谷底又跑到对面山坡上。先迈小一点、感觉稳了再慢慢加大，是常见的做法。',
    keywords: ['学习率', '梯度下降', '梯度', '损失函数'],
    tags: ['机器学习', '优化算法', '拓展概念'],
    prerequisites: [
      {
        name: '梯度下降',
        type: 'hard',
        strength: 'must',
        skippable: false,
        note: '学习率出现在梯度下降的每一步更新里，先知道「沿梯度反方向走一步」。',
      },
      {
        name: '导数',
        type: 'soft',
        strength: 'suggest',
        skippable: true,
        note: '理解「步长乘以坡度」需要一点导数直觉。',
      },
    ],
    paths: [
      {
        title: '从梯度下降到学习率',
        kind: 'standard',
        description: '先知道梯度下降怎么走一步，再看学习率如何决定这一步的大小。',
        steps: [
          {
            nodeName: '损失函数',
            title: '损失函数：先知道在往哪座「山」下走',
            detail: '损失函数是参数的函数，训练的目标就是让它尽可能小。',
          },
          {
            nodeName: '梯度下降',
            title: '梯度下降：沿最陡的下坡方向走',
            detail: '每一步先算梯度确定方向，再沿反方向迈出一步；反复迭代，损失逐渐下降。',
          },
          {
            nodeName: '学习率',
            title: '学习率：每一步到底迈多大',
            detail:
              '学习率太小，收敛很慢；太大，可能振荡甚至发散。通常从较小的值开始试，并借助验证集调节。',
          },
        ],
        estimatedMinutes: 25,
        recommended: true,
      },
    ],
    sources: extraSources(),
  },
  {
    name: '分割求和',
    aliases: ['黎曼和', '分割近似求和'],
    domainName: '微积分入门',
    summary:
      '[[分割求和]]是用「先切碎、再相加」的办法逼近总量的思想：把一段区间分成许多小区间，在每个小区间上取一个近似值（例如用矩形代替弯曲的图形），把结果加起来，再让分割越来越细。当小区间长度都趋于零时，这个和的[[极限]]就是[[定积分]]。它是微积分从「近似」走向「精确」的典型套路，定积分的定义正是建立在这一思想之上。',
    plainSummary:
      '想算一片形状不规则的地有多大？可以先把它切成很多细长的长方形，把每块面积加起来，得到一个近似值；切得越细，小块越接近真实形状，加起来就越准。取「越切越细」时的[[极限]]，得到的就是精确值——这就是[[分割求和]]的想法，也是[[定积分]]的来源。',
    keywords: ['分割求和', '定积分', '极限'],
    tags: ['微积分', '积分', '拓展概念'],
    prerequisites: [
      {
        name: '极限',
        type: 'hard',
        strength: 'must',
        skippable: false,
        note: '分割求和的最后一步是取极限：让分割无限变细。',
      },
      {
        name: '函数',
        type: 'soft',
        strength: 'suggest',
        skippable: true,
        note: '要能在区间上取值并想象它的图像。',
      },
    ],
    paths: [
      {
        title: '从极限到分割求和',
        kind: 'standard',
        description: '用极限的眼光看「先切碎、再相加」。',
        steps: [
          {
            nodeName: '函数',
            title: '函数：先有一条曲线',
            detail: '知道函数在区间上的取值，能想象曲线 y = f(x) 与 x 轴围成的图形。',
          },
          {
            nodeName: '极限',
            title: '极限：让分割越来越细',
            detail:
              '「分割越来越细」在数学上就是让每个小区间的长度趋于 0；先接受「无限变细」的说法，再谈和的极限。',
          },
          {
            nodeName: '分割求和',
            title: '分割求和：先近似，再取极限',
            detail:
              '分割区间、用矩形近似、把面积加起来，再让分割无限变细——得到的极限就是定积分。',
          },
        ],
        estimatedMinutes: 25,
        recommended: true,
      },
    ],
    sources: extraSources(),
  },
  {
    name: '梯度',
    aliases: ['gradient'],
    domainName: '机器学习基础',
    summary:
      '[[梯度]]是多元函数对各个自变量的[[偏导数]]排成的[[向量]]，它指向函数在该点增长最快的方向，长度表示这个方向上的变化率。对于单变量函数，梯度就退化为[[导数]]；对于多变量函数，梯度把「往哪边调、调多快」一并告诉了我们。[[梯度下降]]正是让参数沿着梯度的反方向移动，从而让[[损失函数]]下降。',
    plainSummary:
      '如果[[导数]]回答的是「一个变量变化时，函数变多快」，那么[[梯度]]回答的是「好几个变量一起变时，往哪个方向走，函数升得最快」。它把各个方向的[[偏导数]]收集成一个[[向量]]，像一根指向「上坡最陡处」的箭头；下山时反着它走，就是[[梯度下降]]。',
    keywords: ['梯度', '偏导数', '导数', '向量', '梯度下降'],
    tags: ['机器学习', '优化算法', '拓展概念'],
    prerequisites: [
      {
        name: '偏导数',
        type: 'hard',
        strength: 'must',
        skippable: false,
        note: '梯度就是把各个自变量的偏导数排成一个向量。',
      },
      {
        name: '导数',
        type: 'soft',
        strength: 'suggest',
        skippable: true,
        note: '梯度是一元导数在多元情形下的推广。',
      },
      {
        name: '向量',
        type: 'soft',
        strength: 'suggest',
        skippable: true,
        note: '梯度是一个向量，理解它需要方向与分量的概念。',
      },
    ],
    paths: [
      {
        title: '从导数到梯度',
        kind: 'standard',
        description: '把一元导数推广到多个变量，再把各个方向的变化率合成一个向量。',
        steps: [
          {
            nodeName: '导数',
            title: '导数：一个方向上的变化率',
            detail:
              '先确认导数是函数对自变量的变化率，知道它描述函数上升最快的方向。',
          },
          {
            nodeName: '偏导数',
            title: '偏导数：固定其他变量，只看一个方向',
            detail: '多元函数里，先按住其他变量不动，只求对某一个变量的导数。',
          },
          {
            nodeName: '梯度',
            title: '梯度：把各个方向的变化率排成向量',
            detail:
              '梯度由所有偏导数组成，指向函数增长最快的方向，长度是这个方向上的变化率。',
          },
        ],
        estimatedMinutes: 30,
        recommended: true,
      },
      {
        title: '从函数到梯度（先补基础）',
        kind: 'alternative',
        description: '如果导数还不太熟，可以先从函数开始，把一元基础补牢再进入多元。',
        steps: [
          {
            nodeName: '函数',
            title: '函数：多元函数长什么样',
            detail: '先回顾函数与图像，再想象 z = f(x, y) 这样有两个自变量的函数。',
          },
          {
            nodeName: '导数',
            title: '导数：一元情形先过关',
            detail: '会求简单函数的导数，并理解导数作为变化率与切线斜率的含义。',
          },
          {
            nodeName: '偏导数',
            title: '偏导数：一次只让一个变量动',
            detail: '把其他变量当常数，对其中一个变量求导。',
          },
          {
            nodeName: '梯度',
            title: '梯度：合起来看方向',
            detail: '把所有偏导数排成向量，得到函数增长最快的方向。',
          },
        ],
        estimatedMinutes: 45,
        recommended: false,
      },
    ],
    sources: extraSources(),
  },
  {
    name: '偏导数',
    aliases: ['partial derivative', '偏导'],
    domainName: '微积分入门',
    summary:
      '[[偏导数]]是多元函数的[[导数]]：研究多个自变量时，先固定其他变量不变，只看函数对其中一个变量的变化率。例如 z = f(x, y) 对 x 的偏导数，就是把 y 当作常数、只对 x 求导。它把一元导数的思想带进了多变量世界，是定义[[梯度]]和做多变量优化的基础。',
    plainSummary:
      '如果函数里有两个变量，比如「房价」同时受「面积」和「房龄」影响，那怎么研究它变化得快不快？办法是：先按住一个变量别动，只看另一个变量变化时函数怎么变。这样得到的变化率就是[[偏导数]]——一次只盯一个方向的[[导数]]。',
    keywords: ['偏导数', '导数', '梯度'],
    tags: ['微积分', '多元微分', '拓展概念'],
    prerequisites: [
      {
        name: '导数',
        type: 'hard',
        strength: 'must',
        skippable: false,
        note: '偏导数就是把其他变量当常数的一元导数。',
      },
      {
        name: '函数',
        type: 'soft',
        strength: 'suggest',
        skippable: true,
        note: '需要能读懂含两个自变量的函数表达式与图像。',
      },
    ],
    paths: [
      {
        title: '从导数到偏导数',
        kind: 'standard',
        description: '从一元导数出发，学会「固定其他变量、只对一个变量求导」。',
        steps: [
          {
            nodeName: '函数',
            title: '函数：从一元到多元',
            detail: '先认识 z = f(x, y) 这样的多元函数：输入有两个，输出仍是一个数。',
          },
          {
            nodeName: '导数',
            title: '导数：熟悉一元求导',
            detail: '回顾导数的定义与常见求导法则，这是偏导数的直接工具。',
          },
          {
            nodeName: '偏导数',
            title: '偏导数：把别的变量当常数',
            detail:
              '求对 x 的偏导数时，把 y 看作常数，只对 x 求导；几何上相当于沿一个坐标方向看曲面的坡度。',
          },
        ],
        estimatedMinutes: 25,
        recommended: true,
      },
    ],
    sources: extraSources(),
  },
  {
    name: '训练集',
    aliases: ['training set', '训练数据'],
    domainName: '机器学习基础',
    summary:
      '[[训练集]]是用来拟合模型参数的那部分数据：模型在它上面计算[[损失函数]]，再通过[[梯度下降]]等方法调整参数，让预测更贴近真实答案。它通常从完整数据中按一定比例划出，和[[测试集]]一起构成[[训练集与测试集]]的划分。训练集不是越大越好——如果它不能代表真实场景的数据分布，模型学到的规律就难以推广。',
    plainSummary:
      '[[训练集]]就像平时做练习题的那本习题册：模型一边看答案、一边改自己的参数，练得越多越熟。但考试考的是没见过的题，所以还要留出一部分数据当[[测试集]]不给它看。习题册如果太偏、太简单，考试照样可能考砸。',
    keywords: ['训练集', '训练集与测试集', '测试集', '损失函数', '梯度下降'],
    tags: ['机器学习', '数据', '拓展概念'],
    prerequisites: [
      {
        name: '训练集与测试集',
        type: 'soft',
        strength: 'suggest',
        skippable: true,
        note: '划分数据时就会同时遇到训练集和测试集，可以对照着学。',
      },
      {
        name: '线性回归',
        type: 'soft',
        strength: 'suggest',
        skippable: true,
        note: '知道模型要靠数据学习参数，会更容易理解训练集的作用。',
      },
    ],
    paths: [
      {
        title: '从线性回归到训练集',
        kind: 'standard',
        description: '先知道模型要学什么，再看训练集在其中的角色。',
        steps: [
          {
            nodeName: '线性回归',
            title: '线性回归：模型要从数据里学参数',
            detail: '回顾线性回归如何通过数据确定 w 和 b，数据就是它的「学习材料」。',
          },
          {
            nodeName: '训练集与测试集',
            title: '训练集与测试集：先划分数据',
            detail: '把数据分成两部分：一部分用来学，一部分留着考；训练集就是「用来学」的那部分。',
          },
          {
            nodeName: '训练集',
            title: '训练集：模型做练习的那本习题册',
            detail:
              '模型在训练集上计算损失、更新参数。训练集要尽量代表真实场景的数据分布，否则学到的规律难以推广。',
          },
        ],
        estimatedMinutes: 20,
        recommended: true,
      },
    ],
    sources: extraSources(),
  },
  {
    name: '测试集',
    aliases: ['test set', '测试数据'],
    domainName: '机器学习基础',
    summary:
      '[[测试集]]是[[训练集与测试集]]划分中留出来「考试」的那部分数据，不参与模型训练，专门用来检验模型在没见过的数据上的表现。模型在[[训练集]]上把[[损失函数]]降得再低，如果测试集上的误差仍然很大，就说明它可能[[过拟合]]了。因此测试集只能在最后评估时使用，不能拿来调参，否则评估结果会偏乐观。',
    plainSummary:
      '[[测试集]]就是「期末考试」：平时做练习题（[[训练集]]）时能看到答案、反复订正，但期末的题必须是没做过的，成绩才说明你真学会了。如果练习题做得又快又对、期末却考砸了，那就是[[过拟合]]——记住了题，没学会方法。',
    keywords: ['测试集', '训练集', '过拟合', '训练集与测试集'],
    tags: ['机器学习', '数据', '拓展概念'],
    prerequisites: [
      {
        name: '训练集与测试集',
        type: 'soft',
        strength: 'suggest',
        skippable: true,
        note: '测试集是数据划分中的「考试部分」，可以对照着学。',
      },
      {
        name: '过拟合',
        type: 'soft',
        strength: 'suggest',
        skippable: true,
        note: '测试集的真正价值，在发现过拟合时体现得最清楚。',
      },
    ],
    paths: [
      {
        title: '从过拟合到测试集',
        kind: 'standard',
        description: '从「怎么发现模型死记硬背」入手，理解测试集为什么不能拿来调参。',
        steps: [
          {
            nodeName: '训练集与测试集',
            title: '训练集与测试集：先有「留出来的数据」',
            detail: '把数据分成用来训练和用来评估的两部分，测试集就是留出来评估的那部分。',
          },
          {
            nodeName: '过拟合',
            title: '过拟合：训练好、考试差',
            detail: '当训练误差很小而测试误差明显更大时，就要怀疑模型过拟合了。',
          },
          {
            nodeName: '测试集',
            title: '测试集：模拟一次「期末考试」',
            detail:
              '测试集不参与训练，也不应该拿来调参；它只在最后评估时使用，衡量模型在未见数据上的表现。',
          },
        ],
        estimatedMinutes: 25,
        recommended: true,
      },
    ],
    sources: extraSources(),
  },
];

/* ==================================================================
 * 三、知识库 / 语料查询
 * ================================================================== */

function kbNodes(kb: KnowledgeBaseState): KnowledgeNode[] {
  return Array.isArray(kb?.nodes) ? kb.nodes : [];
}

function kbDomains(kb: KnowledgeBaseState): KnowledgeBaseState['domains'] {
  return Array.isArray(kb?.domains) ? kb.domains : [];
}

function findNodeByKeyword(kb: KnowledgeBaseState, keyword: string): KnowledgeNode | undefined {
  const key = lookupKey(keyword);
  if (!key) return undefined;
  const nodes = kbNodes(kb);
  return (
    nodes.find((n) => lookupKey(n.name) === key) ??
    nodes.find((n) => (Array.isArray(n.aliases) ? n.aliases : []).some((a) => lookupKey(a) === key))
  );
}

function findExtraByKeyword(keyword: string): ExtraConcept | undefined {
  const key = lookupKey(keyword);
  if (!key) return undefined;
  return (
    EXTRA_CONCEPTS.find((c) => lookupKey(c.name) === key) ??
    EXTRA_CONCEPTS.find((c) => c.aliases.some((a) => lookupKey(a) === key))
  );
}

function isKnownName(kb: KnowledgeBaseState, name: string): boolean {
  const key = lookupKey(name);
  if (!key) return false;
  if (kbNodes(kb).some((n) => lookupKey(n.name) === key)) return true;
  return EXTRA_CONCEPTS.some((c) => lookupKey(c.name) === key);
}

function domainNameOf(kb: KnowledgeBaseState, domainId: string | undefined): string | undefined {
  if (!domainId) return undefined;
  return kbDomains(kb).find((d) => d.id === domainId)?.name;
}

function digestOfNode(node: KnowledgeNode): string {
  return firstSentence(stripMarkers(node.plainSummary || node.summary));
}

function digestOfExtra(concept: ExtraConcept): string {
  return firstSentence(stripMarkers(concept.plainSummary || concept.summary));
}

/* ==================================================================
 * 四、演示回答（mockAnswer）
 * ================================================================== */

const ANSWER_DEMO_NOTE =
  '*演示模式：以上为内置的示例回答，用来展示「提问 → 整理成学习草稿」的完整流程；接入真实 AI 后，可以得到更完整的推导、例子与追问。*';

const GENERIC_DEMO_NOTE =
  '*演示模式：以上内容整理自你知识库里的已有笔记，不是实时生成的新讲解；接入真实 AI 后可获得更有针对性的完整回答。*';

function bodyWithDemoNote(paragraphs: string[]): string {
  return [...paragraphs, ANSWER_DEMO_NOTE].join('\n\n');
}

/** 1. 为什么学微积分之前要先理解极限？ */
function buildWhyLimitAnswer(): AnswerResult {
  const answer = bodyWithDemoNote([
    '因为微积分研究的两件事——「瞬间有多快」和「面积有多大」——本质上都是「无限靠近时会发生什么」，而把这句话说清楚的语言正是[[极限]]。',
    '先看[[导数]]。平均速度是「路程变化 ÷ 时间变化」，但到了「某一瞬间」，时间变化量变成了 0，直接相除没有意义。课本上的做法是让时间变化量越来越小、越来越接近 0，再看比值稳定地逼近哪个数——这个数就是瞬时速度。这里「越来越接近 0 的量」就是[[无穷小]]，而「稳定地逼近某个数」就是极限。',
    '再看[[连续]]和积分。判断函数图像在一点有没有断裂，靠的是「x 靠近 a 时，f(x) 是否靠近 f(a)」；把曲边梯形切成许多细长矩形、让分割越来越细，最后求的也是矩形面积之和的极限。可以说，[[极限]]是整个微积分的地基：地基没打牢，后面每个概念都会变成死记公式。',
  ]);
  return {
    answer,
    keywords: ['极限', '无穷小', '导数', '连续'],
    summary:
      '极限是微积分的地基：导数是「增量比的极限」，连续是「极限值等于函数值」，定积分是「面积和的极限」。先理解极限，后面的概念才不是死记公式。',
    unresolved: [
      '「ε–δ 语言」的严格定义还没有展开，它解释了为什么极限不能只凭直觉。',
      '无穷小与「很小的数」有什么区别，还需要结合更多例子体会。',
    ],
    followUps: ['用极限的观点重新看导数定义', '连续和可导有什么区别？', '为什么 0.999… = 1？'],
  };
}

/** 2. 力为什么可以合成？ */
function buildForceAddAnswer(): AnswerResult {
  const answer = bodyWithDemoNote([
    '因为力是[[向量]]：它既有大小，也有方向。向量相加不是简单地把数值加起来，而是按方向「首尾相接」或「共起点作平行四边形」。所以几个力作用在同一物体上时，总能找到一个「效果相同」的力——这就是[[力的合成]]，而具体的作图法则叫[[平行四边形定则]]。',
    '想象两个小朋友从不同方向拉一个箱子：箱子实际运动的方向，既不是第一个力的方向，也不是第二个力的方向，而是介于两者之间。以两个力为邻边画平行四边形，对角线就表示它们的共同效果：对角线的长度是合力大小，方向是合力方向。两个力方向相同时合力最大，方向相反时合力最小，垂直时还能用勾股定理直接算。',
    '为什么物理上可以这样做？因为力对物体运动的影响，最终体现在「合力产生的加速度」上。合力与[[牛顿第二定律]] F = ma 中的 a 方向一致、大小成正比——只要合力相同，物体运动状态的变化就相同，所以可以用一个力去等效替代好几个力。',
  ]);
  return {
    answer,
    keywords: ['力的合成', '平行四边形定则', '向量', '牛顿第二定律'],
    summary:
      '力是向量，向量的加法遵循平行四边形定则，所以多个力可以用一个合力等效替代；合力决定加速度，这正是牛顿第二定律的内容。',
    unresolved: [
      '力的正交分解与坐标系选取技巧，还需要配几道题练习。',
      '当物体做曲线运动或受力随时间变化时，合力与运动的关系会更复杂，这里没有展开。',
    ],
    followUps: [
      '平行四边形定则和三角形定则是一回事吗？',
      '为什么两个力方向相反时合力最小？',
      '牛顿第二定律里的 F 指的是合力吗？',
    ],
  };
}

/** 3. 梯度下降为什么需要导数？ */
function buildGradientDescentAnswer(): AnswerResult {
  const answer = bodyWithDemoNote([
    '因为[[梯度下降]]要回答两个问题：「往哪走」和「这一步走多大」，而「往哪走」的答案就藏在[[导数]]里。[[损失函数]]是参数的函数：给一组参数，它返回一个误差值。我们想找到让损失最小的参数，可参数成千上万，不可能一个个试。导数告诉我们：在当前位置，参数往哪个方向变一点，损失上升得最快；那么沿着相反方向调整，损失就下降得最快。',
    '把单变量的[[导数]]推广到多个参数，就得到「[[梯度]]」——它指向损失上升最快的方向，每个分量是损失对对应参数的[[偏导数]]。梯度下降的每一步都是同一个动作：算梯度，沿反方向走一步，再重新算。',
    '走多大则由[[学习率]]决定。学习率太小，损失下降得很慢；太大，可能一步跨过谷底，在两侧来回振荡甚至发散。所以整个算法的核心，其实就是用导数给「下山方向」指路，用学习率控制步子。',
  ]);
  return {
    answer,
    keywords: ['梯度下降', '导数', '损失函数', '学习率'],
    summary:
      '损失函数告诉我们错在哪，导数（梯度）告诉我们往哪个方向走能让损失下降最快，学习率决定每一步迈多大；三者配合，就是梯度下降。',
    unresolved: [
      '多参数时「梯度」是怎么算出来的，需要先补偏导数。',
      '学习率如何自动调整（如学习率衰减、Adam 等优化器），这里没有展开。',
    ],
    followUps: ['什么是偏导数？', '学习率设多大合适？', '为什么梯度指向上升最快的方向？'],
  };
}

/** 4. 什么是函数的连续性？ */
function buildContinuityAnswer(): AnswerResult {
  const answer = bodyWithDemoNote([
    '直观地说，一个函数在一点[[连续]]，就是它的图像在这一点没有断开：当自变量 x 越来越接近 a 时，函数值 f(x) 也越来越接近 f(a)。用[[极限]]的语言写出来就是：lim(x→a) f(x) = f(a)。这句话包含三层意思——函数在 a 处有定义、极限存在、并且极限值恰好等于函数值。',
    '也可以换个说法：如果 x 的变化量是一个[[无穷小]]，那么函数值的变化量也是无穷小，函数在这一点就是连续的。注意极限只关心 x「靠近」a 时 f(x) 的趋势，不要求 x 真的等于 a；而连续要求这个趋势恰好「接上」a 点的函数值。',
    '连续是[[导数]]存在的必要前提：可导一定连续，连续却不一定可导。比如 f(x) = |x| 在 x = 0 处图像连成一片，但那里有一个尖角，左右两侧的变化率不同，所以不可导。这也说明连续只保证「不断」，不保证「光滑」。',
  ]);
  return {
    answer,
    keywords: ['连续', '极限', '无穷小', '导数'],
    summary:
      '连续就是用极限刻画的「图像不断开」：x 趋近 a 时 f(x) 的极限等于 f(a)。可导一定连续，但连续不一定可导（例如 |x| 在 0 处）。',
    unresolved: [
      '「一致连续」与连续的区别没有涉及。',
      '间断点的几种类型（可去、跳跃、无穷）可以之后再学。',
    ],
    followUps: ['可导和连续是什么关系？', '为什么 |x| 在 0 处不可导？', '怎么判断一个函数在一点连不连续？'],
  };
}

/** 5. 用面积理解定积分 */
function buildIntegralAreaAnswer(): AnswerResult {
  const answer = bodyWithDemoNote([
    '先看最简单的情形：f(x) ≥ 0 时，[[定积分]] ∫ₐᵇ f(x) dx 就是曲线 y = f(x)、x 轴和两条竖线 x = a、x = b 围成的曲边梯形的面积。之所以要「积分」，是因为曲边没法直接用长乘宽来算。',
    '办法是[[分割求和]]：把区间 [a, b] 切成 n 个小区间，每个小区间上用一个细长矩形近似曲边梯形的小条，把 n 个矩形面积加起来，就得到面积的近似值。切得越细，矩形越贴合曲线，近似值越准；当所有小区间都无限缩小，这个面积之和的极限就是定积分。用符号写就是 ∫ₐᵇ f(x) dx = lim Σ f(ξᵢ)Δxᵢ。',
    '光靠分割求和，每次都要算一个很复杂的极限。[[微积分基本定理]]给了我们一条捷径：只要找到 f 的一个原函数 F（也就是[[导数]]为 f 的函数），定积分就等于 F(b) − F(a)。于是「求面积」变成了「找原函数再相减」，这是微积分里最漂亮的一步。可以先记住两个画面：积分是「面积的累积」，导数是「变化率」，而基本定理说这两件事互为逆运算。',
  ]);
  return {
    answer,
    keywords: ['定积分', '分割求和', '微积分基本定理', '导数'],
    summary:
      '当 f(x) ≥ 0 时，定积分是曲线与 x 轴围成的面积，它由「分割、近似、求和、取极限」得到；微积分基本定理进一步把求面积转化为找原函数，让定积分可以轻松计算。',
    unresolved: [
      '变上限积分函数与「原函数存在」的条件没有展开。',
      '定积分在物理中的应用（如变力做功）可以结合「功」继续探索。',
    ],
    followUps: ['微积分基本定理为什么成立？', '定积分和不定积分有什么区别？', '怎么用定积分求变速运动的位移？'],
  };
}

/** 6. 机器学习里的过拟合是什么？ */
function buildOverfitAnswer(): AnswerResult {
  const answer = bodyWithDemoNote([
    '[[过拟合]]是指模型把[[训练集]]里的噪声和偶然细节也「背」了下来：在训练数据上表现非常好，换到没见过的数据上却明显变差。一个典型信号是：训练集上的误差很小，[[测试集]]上的误差却大得多。',
    '打个比方：一个学生把练习册的每道题连同答案的排版都记住了，练习时几乎全对，可考试题目稍作变化就不会做——他学到的是「这道题的答案」，而不是「这类题的方法」。模型太复杂、参数太多、训练数据太少时，最容易发生这种情况。',
    '所以我们要做[[训练集与测试集]]的划分：用训练集拟合参数，用测试集检验泛化能力。发现过拟合后，常见对策有：增加训练数据、降低模型复杂度、早停，以及[[正则化]]——在损失函数里加一项对参数大小的惩罚，让模型别为了迁就个别样本而把参数调得过大。',
  ]);
  return {
    answer,
    keywords: ['过拟合', '训练集与测试集', '训练集', '测试集', '正则化'],
    summary:
      '过拟合是模型记住了训练集的噪声和细节，导致训练误差很小、测试误差很大。用训练集与测试集对比可以识别它，增加数据、简化模型或正则化都能缓解。',
    unresolved: [
      '偏差–方差权衡的定量分析没有展开。',
      '交叉验证、早停等更多实践方法可以继续了解。',
    ],
    followUps: ['正则化是怎么防止过拟合的？', '训练集与测试集应该怎么划分？', '模型越复杂越容易过拟合吗？'],
  };
}

/** 命中内置示例时返回对应的回答构造器；问题按「去标点后的连续文本」匹配。 */
function matchScenario(q: string): (() => AnswerResult) | null {
  if (!q) return null;
  const has = (...terms: string[]): boolean => terms.every((t) => q.includes(t));
  const any = (...terms: string[]): boolean => terms.some((t) => q.includes(t));

  // 1. 为什么学微积分之前要先理解极限？
  if (has('极限', '微积分') && any('为什么', '为何', '先', '意义', '重要')) return buildWhyLimitAnswer;
  // 2. 力为什么可以合成？
  if (any('为什么', '为何', '凭什么') && has('合成') && any('力', '合力', '分力')) return buildForceAddAnswer;
  // 3. 梯度下降为什么需要导数？
  if (has('梯度下降') && any('导数', '求导')) return buildGradientDescentAnswer;
  // 4. 什么是函数的连续性？
  if (has('连续') && any('什么是', '是什么', '什么叫', '啥是', '啥叫', '定义', '含义', '连续性')) {
    return buildContinuityAnswer;
  }
  // 5. 用面积理解定积分
  if (has('面积', '定积分')) return buildIntegralAreaAnswer;
  // 6. 机器学习里的过拟合是什么？
  if (has('过拟合') && any('什么是', '是什么', '什么叫', '啥是', '啥叫', '含义', '理解')) {
    return buildOverfitAnswer;
  }
  return null;
}

/* ---------------------- 任意问题的宽松关键词提示 ---------------------- */

/** 问题里没有直接出现节点名时，用这些常见说法做宽松匹配。 */
const LOOSE_KB_HINTS: { tests: string[]; nodeId: string }[] = [
  {
    tests: ['什么是功', '什么叫功', '做功', '机械功', '功是', '功的', '功和', '功与', '功怎么', '功如何', '功等于', '求功', '计算功'],
    nodeId: 'n-work',
  },
  { tests: ['求导', '变化率', '瞬时', '切线', '斜率', '可导'], nodeId: 'n-derivative' },
  { tests: ['积分', '面积'], nodeId: 'n-integral' },
  { tests: ['趋近', '逼近'], nodeId: 'n-limit' },
  { tests: ['间断', '断开', '连成一片', '可导'], nodeId: 'n-continuous' },
  { tests: ['原函数', '牛顿莱布尼茨', '基本定理'], nodeId: 'n-ftc' },
  { tests: ['矢量'], nodeId: 'n-vector' },
  { tests: ['合力', '分力', '合成'], nodeId: 'n-force-add' },
  { tests: ['加速度', '运动学', '匀加速'], nodeId: 'n-kinematics' },
  {
    tests: ['牛顿', '什么是力', '什么叫力', '力是什么', '力与运动', '力和运动', '力的作用', '力为什么', '力怎么', '力可以'],
    nodeId: 'n-newton2',
  },
  { tests: ['回归', '拟合'], nodeId: 'n-linreg' },
  { tests: ['损失', '误差', '均方误差', '代价'], nodeId: 'n-loss' },
  { tests: ['泛化', '欠拟合', '死记硬背'], nodeId: 'n-overfit' },
  { tests: ['正则', '惩罚项', 'l2'], nodeId: 'n-regularization' },
  { tests: ['数据集', '数据划分', '训练数据', '测试数据'], nodeId: 'n-dataset' },
  { tests: ['下山', '最速下降', '优化', '梯度'], nodeId: 'n-gradient' },
];

interface KbHit {
  node: KnowledgeNode;
  score: number;
  pos: number;
}

interface ExtraHit {
  concept: ExtraConcept;
  score: number;
  pos: number;
}

/** 从问题出发，用宽松匹配找出最相关的已有笔记 / 拓展概念，并给出结构化回答。 */
function buildGenericAnswer(kb: KnowledgeBaseState, rawQuestion: string): AnswerResult | null {
  const q = compactText(rawQuestion);
  if (!q) return null;
  const nodes = kbNodes(kb);

  /* --- 1) 知识库节点：直接命中名称或别名 --- */
  const kbDirect: { node: KnowledgeNode; key: string; pos: number; byName: boolean }[] = [];
  for (const node of nodes) {
    const nameKey = compactText(node.name);
    if (nameKey.length >= 2 && q.includes(nameKey)) {
      kbDirect.push({ node, key: nameKey, pos: q.indexOf(nameKey), byName: true });
      continue;
    }
    let aliasPos = -1;
    let aliasKey = '';
    for (const alias of Array.isArray(node.aliases) ? node.aliases : []) {
      const k = compactText(alias);
      if (k.length < 2) continue;
      const idx = q.indexOf(k);
      if (idx >= 0 && (aliasPos === -1 || idx < aliasPos)) {
        aliasPos = idx;
        aliasKey = k;
      }
    }
    if (aliasPos >= 0) kbDirect.push({ node, key: aliasKey, pos: aliasPos, byName: false });
  }
  const kbDirectNameKeys = kbDirect.filter((h) => h.byName).map((h) => h.key);
  const kbHits: KbHit[] = kbDirect
    .filter((h) => {
      if (!h.byName) return true;
      const longer = kbDirectNameKeys.filter((k) => k.length > h.key.length && k.includes(h.key));
      return !isCoveredByLonger(q, h.key, longer);
    })
    .map((h) => ({ node: h.node, score: h.byName ? 3 : 2, pos: h.pos }));

  /* --- 2) 宽松关键词提示（例如「做功」「求导」「优化」） --- */
  for (const hint of LOOSE_KB_HINTS) {
    if (kbHits.some((h) => h.node.id === hint.nodeId)) continue;
    let pos = -1;
    for (const t of hint.tests) {
      const idx = q.indexOf(t);
      if (idx >= 0 && (pos === -1 || idx < pos)) pos = idx;
    }
    if (pos === -1) continue;
    const node = nodes.find((n) => n.id === hint.nodeId);
    if (node) kbHits.push({ node, score: 1, pos });
  }

  /* --- 3) 拓展概念：直接命中名称或别名 --- */
  const extraDirect: { concept: ExtraConcept; key: string; pos: number; byName: boolean }[] = [];
  for (const concept of EXTRA_CONCEPTS) {
    const nameKey = compactText(concept.name);
    if (nameKey.length >= 2 && q.includes(nameKey)) {
      extraDirect.push({ concept, key: nameKey, pos: q.indexOf(nameKey), byName: true });
      continue;
    }
    let aliasPos = -1;
    let aliasKey = '';
    for (const alias of concept.aliases) {
      const k = compactText(alias);
      if (k.length < 2) continue;
      const idx = q.indexOf(k);
      if (idx >= 0 && (aliasPos === -1 || idx < aliasPos)) {
        aliasPos = idx;
        aliasKey = k;
      }
    }
    if (aliasPos >= 0) extraDirect.push({ concept, key: aliasKey, pos: aliasPos, byName: false });
  }
  const extraNameKeys = extraDirect.filter((h) => h.byName).map((h) => h.key);
  const extraHits: ExtraHit[] = extraDirect
    .filter((h) => {
      if (!h.byName) return true;
      const longer = extraNameKeys.filter((k) => k.length > h.key.length && k.includes(h.key));
      return !isCoveredByLonger(q, h.key, longer);
    })
    .map((h) => ({ concept: h.concept, score: h.byName ? 3 : 2, pos: h.pos }));

  if (kbHits.length === 0 && extraHits.length === 0) return null;

  kbHits.sort((a, b) => b.score - a.score || a.pos - b.pos);
  extraHits.sort((a, b) => b.score - a.score || a.pos - b.pos);

  /* --- 4) 选主概念：先看命中强度，再看问题里出现的先后 --- */
  const kbFirst = kbHits[0];
  const extraFirst = extraHits[0];
  const primaryIsKb =
    Boolean(kbFirst) &&
    (!extraFirst || kbFirst.score > extraFirst.score || (kbFirst.score === extraFirst.score && kbFirst.pos <= extraFirst.pos));

  let primaryName: string;
  let primarySummary: string;
  const related: { name: string; digest: string }[] = [];
  const seenRelated = new Set<string>();
  const addRelated = (name: string, digest: string): void => {
    if (related.length >= 4 || seenRelated.has(name)) return;
    seenRelated.add(name);
    related.push({ name, digest });
  };

  if (primaryIsKb && kbFirst) {
    primaryName = kbFirst.node.name;
    primarySummary = kbFirst.node.summary;
    seenRelated.add(primaryName);
    for (const h of kbHits.slice(1)) addRelated(h.node.name, digestOfNode(h.node));
    for (const h of extraHits) addRelated(h.concept.name, digestOfExtra(h.concept));
  } else if (extraFirst) {
    primaryName = extraFirst.concept.name;
    primarySummary = extraFirst.concept.summary;
    seenRelated.add(primaryName);
    for (const h of extraHits.slice(1)) addRelated(h.concept.name, digestOfExtra(h.concept));
    for (const h of kbHits) addRelated(h.node.name, digestOfNode(h.node));
  } else {
    return null;
  }

  /* --- 5) 组装回答：引入 → 相关笔记 → 串起其他概念 → 演示模式说明 --- */
  const paragraphs: string[] = [
    `你问的这个问题，可以从「[[${primaryName}]]」讲起。演示模式下，我先用已有的笔记帮你把它串起来：`,
    primarySummary,
  ];
  if (related.length) {
    paragraphs.push(
      `顺着这个问题，还可以把下面这些概念一起串起来：\n\n${related
        .map((r) => `- **[[${r.name}]]**：${r.digest}`)
        .join('\n')}`,
    );
  } else {
    paragraphs.push(
      `演示模式下先讲到这里。想继续深入，可以追问「${primaryName}」的前置知识或常见误区；接入真实 AI 后，还能得到针对你当前掌握程度的完整讲解。`,
    );
  }
  paragraphs.push(GENERIC_DEMO_NOTE);

  /* --- 6) 关键词：只能从回答里已用 [[ ]] 标出的已知概念中选（先主概念，再直接命中的相关概念，最后是简介里提到的） --- */
  const keywordNames: string[] = [];
  const pushKeyword = (name: string): void => {
    if (keywordNames.length >= 5) return;
    if (!name || keywordNames.includes(name)) return;
    if (isKnownName(kb, name)) keywordNames.push(name);
  };
  pushKeyword(primaryName);
  for (const r of related) pushKeyword(r.name);
  for (const name of namesInMarkers(primarySummary)) pushKeyword(name);

  return {
    answer: paragraphs.join('\n\n'),
    keywords: keywordNames,
    summary: `已从已有笔记里找出与这个问题最相关的「[[${primaryName}]]」并做了串联；演示模式只做笔记整理，完整、有针对性的讲解需要接入真实 AI。`,
    unresolved: [
      '演示模式只做了知识库笔记的串联，没有针对这个问题重新推导或举例。',
      `如果问题涉及「${primaryName}」之外的细节，建议切换到真实 AI 模式继续追问。`,
    ],
    followUps: [
      `能用一个生活中的例子解释「${primaryName}」吗？`,
      `「${primaryName}」和它的前置知识有什么联系？`,
      `学习「${primaryName}」时最容易踩什么坑？`,
    ],
  };
}

/** 什么都没命中时的礼貌兜底：引用 2–3 条已有笔记，并说明演示模式的边界。 */
function buildFallbackAnswer(kb: KnowledgeBaseState, rawQuestion: string = ''): AnswerResult {
  const nodes = kbNodes(kb);
  const q = compactText(rawQuestion);
  // 尽量让举例和问题沾边：按提问里出现的学科线索挑选同领域的已有笔记
  const wantsMechanics = ['力', '运动', '速度', '加速度', '牛顿', '做功', '功', '能量', '动量', '向量', '位移', '物理'].some((t) => q.includes(t));
  const wantsMl = ['机器', '模型', '数据', '训练', '拟合', '预测', '神经网络', '回归', '算法', '分类', '聚类'].some((t) => q.includes(t));
  const wantsCalculus = ['函数', '微积分', '求导', '导数', '极限', '连续', '积分', '面积', '变化率', '切线', '数学', '无穷'].some((t) => q.includes(t));
  const preferredIds = wantsMechanics
    ? ['n-newton2', 'n-work', 'n-kinematics']
    : wantsMl
      ? ['n-linreg', 'n-loss', 'n-overfit']
      : wantsCalculus
        ? ['n-limit', 'n-derivative', 'n-integral']
        : ['n-limit', 'n-derivative', 'n-gradient'];
  const picks: KnowledgeNode[] = [];
  for (const id of preferredIds) {
    const node = nodes.find((n) => n.id === id);
    if (node && !picks.some((p) => p.id === node.id)) picks.push(node);
  }
  for (const node of nodes) {
    if (picks.length >= 3) break;
    if (!picks.some((p) => p.id === node.id)) picks.push(node);
  }
  const examples = picks.slice(0, 3);
  const names = examples.map((n) => n.name);
  const markedNames = names.map((n) => `[[${n}]]`).join('、');

  const paragraphs: string[] = [
    '演示模式暂时没有覆盖这个问题。现在还没有接入真实的大语言模型，我没办法像真实 AI 那样为你准确讲解它，也不想编造一个看起来权威的答案。',
  ];
  if (examples.length) {
    paragraphs.push(
      `不过，你可以先用知识库里已有的内容热热身，比如：\n\n${examples
        .map((n) => `- **[[${n.name}]]**：${digestOfNode(n)}`)
        .join('\n')}`,
    );
  }
  paragraphs.push(
    '换个更具体的问法（例如「什么是函数的连续性」「梯度下降为什么需要导数」）可以触发对应的内置示例；如果想要针对这个问题的完整回答，请到设置里切换到真实 AI 模式。也可以先把问题记下来，稍后整理成学习草稿。',
  );
  paragraphs.push(GENERIC_DEMO_NOTE);

  return {
    answer: paragraphs.join('\n\n'),
    keywords: names, // 兜底：只引用知识库里真实存在的节点名
    summary: names.length
      ? `演示模式暂时没有覆盖这个问题。可以先用知识库里的 ${markedNames} 作为例子继续练习，或切换到真实 AI 模式获得完整回答。`
      : '演示模式暂时没有覆盖这个问题，当前知识库里也没有可关联的笔记；切换到真实 AI 模式后再来问一次吧。',
    unresolved: [
      '这个问题需要真实 AI 的推理与检索才能可靠回答，演示模式只能提供已有笔记的串联。',
      '可以换一个关键词或更具体的问法，先体验内置示例回答。',
    ],
    followUps: ['什么是函数的连续性？', '梯度下降为什么需要导数？', '力为什么可以合成？'],
  };
}

/** 异常兜底：保证 mockAnswer 永远不抛错。 */
function safeAnswer(kb: KnowledgeBaseState): AnswerResult {
  try {
    return buildFallbackAnswer(kb);
  } catch {
    return {
      answer: '演示模式暂时无法回答这个问题，请换一个问题再试，或切换到真实 AI 模式。',
      keywords: [],
      summary: '演示模式暂时无法生成回答。',
      unresolved: ['可以换一个更具体的问题再试一次。'],
      followUps: [],
    };
  }
}

/**
 * 演示模式问答：命中 6 个内置示例时返回精心编写的回答；
 * 否则按宽松关键词从知识库笔记 / 拓展语料里串联出回答；都没命中则礼貌兜底。
 * 无论输入什么都不会抛错。
 */
export async function mockAnswer(question: string, kb: KnowledgeBaseState): Promise<AnswerResult> {
  try {
    const raw = str(question);
    const q = compactText(raw);
    if (!q) return safeAnswer(kb);

    const scenario = matchScenario(q);
    if (scenario) return scenario();

    const generic = buildGenericAnswer(kb, raw);
    if (generic) return generic;

    return buildFallbackAnswer(kb, raw);
  } catch {
    return safeAnswer(kb);
  }
}

/* ==================================================================
 * 五、概念解释（mockExplain）
 * ================================================================== */

const STRENGTH_RANK: Record<string, number> = { must: 0, suggest: 1, aware: 2 };
const TYPE_RANK: Record<string, number> = { hard: 0, soft: 1, tool: 2, background: 3, alternative: 4 };

function sortPrerequisites(list: ExplanationPrereq[]): ExplanationPrereq[] {
  return list.slice().sort((a, b) => {
    const s = (STRENGTH_RANK[a.strength] ?? 9) - (STRENGTH_RANK[b.strength] ?? 9);
    if (s !== 0) return s;
    return (TYPE_RANK[a.type] ?? 9) - (TYPE_RANK[b.type] ?? 9);
  });
}

function sortPaths(list: ExplanationPath[]): ExplanationPath[] {
  return list
    .slice()
    .sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'standard' ? -1 : 1;
      if (Boolean(a.recommended) !== Boolean(b.recommended)) return a.recommended ? -1 : 1;
      return 0;
    });
}

/** 知识库里已有的节点：原样返回其内容，前置来自入边，路径来自指向它的学习路径。 */
function explainFromNode(node: KnowledgeNode, kb: KnowledgeBaseState, ctx: ExploreContext | undefined): ExplanationResult {
  const plain = Boolean(ctx?.plain);
  const nodes = kbNodes(kb);
  const edges = Array.isArray(kb?.edges) ? kb.edges : [];
  const pathsForKb = Array.isArray(kb?.paths) ? kb.paths : [];
  const nameOf = (id: string): string | undefined => nodes.find((n) => n.id === id)?.name;

  const prerequisites: ExplanationPrereq[] = [];
  for (const edge of edges) {
    if (edge.to !== node.id) continue;
    const fromName = nameOf(edge.from);
    if (!fromName) continue;
    prerequisites.push({
      name: fromName,
      type: edge.type,
      strength: edge.strength,
      skippable: Boolean(edge.skippable),
      ...(edge.note ? { note: edge.note } : {}),
    });
  }

  const paths: ExplanationPath[] = [];
  for (const path of pathsForKb) {
    if (path.targetId !== node.id) continue;
    const steps: ExplanationPathStep[] = (Array.isArray(path.steps) ? path.steps : []).map((step) => {
      const stepName = step.nodeId ? nameOf(step.nodeId) : undefined;
      return {
        ...(stepName ? { nodeName: stepName } : {}),
        title: step.title,
        detail: step.detail,
      };
    });
    paths.push({
      title: path.title,
      kind: path.kind,
      ...(path.description ? { description: path.description } : {}),
      steps,
      ...(typeof path.estimatedMinutes === 'number' ? { estimatedMinutes: path.estimatedMinutes } : {}),
      ...(typeof path.recommended === 'boolean' ? { recommended: path.recommended } : {}),
    });
  }

  const cleanSummary = stripMarkers(node.summary);
  const simplified = node.plainSummary && node.plainSummary.trim() ? node.plainSummary : cleanSummary;
  const domainName = domainNameOf(kb, node.domainId);

  return {
    name: node.name,
    aliases: Array.isArray(node.aliases) ? [...node.aliases] : [],
    summary: plain ? simplified : node.summary,
    plainSummary: simplified,
    ...(node.preface ? { preface: node.preface } : {}),
    keywords: Array.isArray(node.keywords) ? [...node.keywords] : [],
    ...(domainName ? { domainName } : {}),
    tags: Array.isArray(node.tags) ? [...node.tags] : [],
    prerequisites: sortPrerequisites(prerequisites),
    paths: sortPaths(paths),
    ...(Array.isArray(node.quiz) && node.quiz.length ? { quiz: node.quiz.map(cloneQuestion) } : {}),
    sources: Array.isArray(node.sources) ? node.sources.map((s) => ({ ...s })) : [],
  };
}

/** 演示模式内置的拓展概念：与知识库节点同样结构，但来源标注为 AI 生成 · 演示模式。 */
function explainFromExtra(concept: ExtraConcept, ctx: ExploreContext | undefined): ExplanationResult {
  const plain = Boolean(ctx?.plain);
  const simplified = concept.plainSummary || stripMarkers(concept.summary);
  return {
    name: concept.name,
    aliases: [...concept.aliases],
    summary: plain ? simplified : concept.summary,
    plainSummary: simplified,
    keywords: [...concept.keywords],
    domainName: concept.domainName,
    tags: [...concept.tags],
    prerequisites: sortPrerequisites(concept.prerequisites.map((p) => ({ ...p }))),
    paths: sortPaths(
      concept.paths.map((p) => ({
        ...p,
        steps: p.steps.map((s) => ({ ...s })),
      })),
    ),
    sources: concept.sources.map((s) => ({ ...s })),
  };
}

/** 未收录的关键词：只给结构化占位说明，不编造知识。 */
function buildScaffold(rawKeyword: string, kb: KnowledgeBaseState, ctx: ExploreContext | undefined): ExplanationResult {
  const plain = Boolean(ctx?.plain);
  const name = str(rawKeyword).replace(/[[\]]/g, '').replace(/\s+/g, ' ').trim() || '未命名概念';

  // 在当前探索栈里找一个还能定位到的「锚点」（优先知识库节点，其次拓展概念）
  const stack = Array.isArray(ctx?.stack) ? ctx!.stack : [];
  let anchorName: string | undefined;
  for (let i = stack.length - 1; i >= 0; i -= 1) {
    const item = str(stack[i]);
    if (!item || lookupKey(item) === lookupKey(name)) continue;
    const anchorNode = findNodeByKeyword(kb, item);
    if (anchorNode) {
      anchorName = anchorNode.name;
      break;
    }
    const anchorExtra = findExtraByKeyword(item);
    if (anchorExtra && lookupKey(anchorExtra.name) !== lookupKey(name)) {
      anchorName = anchorExtra.name;
      break;
    }
  }

  const summary =
    `「[[${name}]]」暂时不在图式生长示例知识库的讲解范围内。当前是演示模式，没有接入真实的大语言模型，我无法为它给出可靠的定义、推导和例子，也不想编造看似权威的内容。\n\n` +
    `建议先回顾相近的已有知识${anchorName ? `（比如此刻的「[[${anchorName}]]」）` : ''}，或者切换到真实 AI 模式后再探索「${name}」。接入真实 AI 后，这里会给出准确的中文讲解、可点击的关键词与学习路径。`;
  const plainSummary = `[[${name}]]还没有收录在示例知识库里。这是演示模式的占位说明，不是关于它的真实讲解；接入真实 AI 模式后，才能得到准确的定义、例子和学习路径。`;

  const prerequisites: ExplanationPrereq[] = anchorName
    ? [
        {
          name: anchorName,
          type: 'soft',
          strength: 'suggest',
          skippable: true,
          note: '演示模式：暂未收录这个概念，先把它和你正在看的「' + anchorName + '」联系起来。',
        },
      ]
    : [];

  const steps: ExplanationPathStep[] = [];
  if (anchorName) {
    steps.push({
      nodeName: anchorName,
      title: `回顾「${anchorName}」`,
      detail: '先确认你当前正在看的内容，把新问题挂到已有的知识上。',
    });
  }
  steps.push({
    nodeName: name,
    title: `了解「${name}」`,
    detail: '演示模式暂未收录它的可靠讲解；接入真实 AI 后，这里会补全定义、例子与常见误区。',
  });

  const path: ExplanationPath = {
    title: anchorName ? `从「${anchorName}」到「${name}」` : `了解「${name}」`,
    kind: 'standard',
    description: '演示模式生成的占位学习路径，接入真实 AI 后会自动补全前置与步骤。',
    steps,
    estimatedMinutes: anchorName ? 10 : 5,
    recommended: false,
  };

  return {
    name,
    aliases: [],
    summary: plain ? plainSummary : summary,
    plainSummary,
    keywords: [name],
    tags: ['演示模式', '待补充'],
    prerequisites,
    paths: [path],
    sources: [
      {
        kind: 'ai',
        label: '演示模式占位说明',
        note: '未收录该概念，仅给出结构占位，未生成知识性内容（AI 生成 · 演示模式）',
      },
    ],
  };
}

/** 异常兜底：保证 mockExplain 永远不抛错。 */
function safeScaffold(keyword: string, ctx: ExploreContext | undefined): ExplanationResult {
  let name = '未命名概念';
  try {
    name = str(keyword).replace(/[[\]]/g, '').trim() || '未命名概念';
  } catch {
    name = '未命名概念';
  }
  const plain = Boolean(ctx?.plain);
  const summary = `「[[${name}]]」的讲解暂时无法生成。这是演示模式的占位说明，不是关于它的真实知识；请稍后重试，或切换到真实 AI 模式。`;
  return {
    name,
    aliases: [],
    summary,
    plainSummary: summary,
    keywords: [name],
    tags: ['演示模式', '待补充'],
    prerequisites: [],
    paths: [
      {
        title: `了解「${name}」`,
        kind: 'standard',
        description: '演示模式生成的占位学习路径。',
        steps: [
          {
            nodeName: name,
            title: `了解「${name}」`,
            detail: '演示模式暂未收录该概念的讲解，接入真实 AI 后可补全。',
          },
        ],
        estimatedMinutes: 5,
        recommended: false,
      },
    ],
    sources: [
      {
        kind: 'ai',
        label: '演示模式占位说明',
        note: '演示模式占位说明（AI 生成 · 演示模式）',
      },
    ],
  };
}

/**
 * 解释一个关键词：
 * 1) 知识库里有同名节点或别名 → 返回节点内容（前置来自依赖边，路径来自指向它的学习路径）；
 * 2) 命中演示模式拓展语料 → 返回内置拓展讲解；
 * 3) 都没有 → 返回明确标注的占位说明（不编造知识）。
 * ctx.plain 为真时用通俗版 summary，仍然保留前置与路径。不会抛错。
 */
export async function mockExplain(
  keyword: string,
  kb: KnowledgeBaseState,
  ctx: ExploreContext,
): Promise<ExplanationResult> {
  try {
    const raw = str(keyword);
    if (!raw.trim()) {
      // 空关键词也给出结构化占位，而不是抛错
      return buildScaffold('未命名概念', kb, ctx);
    }

    // 1) 知识库优先（名称、别名）
    const node = findNodeByKeyword(kb, raw);
    if (node) return explainFromNode(node, kb, ctx);

    // 2) 拓展概念语料（名称、别名）
    const extra = findExtraByKeyword(raw);
    if (extra) return explainFromExtra(extra, ctx);

    // 3) 未收录：占位说明
    return buildScaffold(raw, kb, ctx);
  } catch {
    return safeScaffold(keyword, ctx);
  }
}

/* ==================================================================
 * 六、自动出题（mockQuiz）
 * ================================================================== */

/** 没有预置 quiz 的节点（例如「待稳定」节点）：用节点名 + 简介生成 2 道简答题。 */
function buildAutoQuiz(node: KnowledgeNode): ReviewQuestion[] {
  const idBase = str(node.id).trim() || 'node';
  const name = str(node.name).trim() || '这个知识点';
  const summary = stripMarkers(node.summary);
  const plain = stripMarkers(node.plainSummary || node.summary);
  const keywords = (Array.isArray(node.keywords) ? node.keywords : []).map((k) => str(k).trim()).filter(Boolean);

  const plainAnswer = plain || summary || `能用自己的话说清「${name}」的核心含义即可。`;
  const summaryAnswer = summary || plain || `能抓住「${name}」的主要意思，并和至少一个相关概念建立联系即可。`;
  const linkHint = keywords.length
    ? `请试着联系${keywords
        .slice(0, 2)
        .map((k) => `「${k}」`)
        .join('、')}中的至少一个概念来说明。`
    : '请结合一个例子或相关知识来说明。';

  return [
    {
      id: `${idBase}-auto-1`,
      type: 'short',
      prompt: `请用自己的话解释「${name}」的核心含义。`,
      answer: plainAnswer,
      explanation: '答出核心即可：说清它是什么、用来解决什么问题，不必逐字复述。',
    },
    {
      id: `${idBase}-auto-2`,
      type: 'short',
      prompt: `「${name}」的关键要点有哪些？${linkHint}`,
      answer: summaryAnswer,
      explanation: '答出核心即可：抓住主要意思，并能和至少一个相关概念建立联系。',
    },
  ];
}

/**
 * 生成复习题：节点自带 quiz 时原样返回（做一次浅拷贝，避免外部改动种子数据）；
 * 否则用节点名 + 简介稳定生成 2 道简答题（id 基于节点 id，结果确定、无随机）。
 */
export async function mockQuiz(node: KnowledgeNode, kb: KnowledgeBaseState): Promise<ReviewQuestion[]> {
  // kb 预留给未来按知识库补充关联题；当前自动出题只依赖节点本身。
  void kb;
  try {
    if (node && Array.isArray(node.quiz) && node.quiz.length) {
      return node.quiz.map(cloneQuestion);
    }
    if (node) return buildAutoQuiz(node);
    return buildAutoQuiz({
      id: 'unknown-node',
      name: '这个知识点',
      summary: '能用自己的话说清它的核心含义即可。',
      plainSummary: '',
      keywords: [],
    } as unknown as KnowledgeNode);
  } catch {
    let name = '这个知识点';
    let idBase = 'node';
    try {
      name = str(node?.name).trim() || '这个知识点';
      idBase = str(node?.id).trim() || 'node';
    } catch {
      // 保持默认值
    }
    return [
      {
        id: `${idBase}-auto-1`,
        type: 'short',
        prompt: `请用自己的话解释「${name}」的核心含义。`,
        answer: '能说清它是什么、用来解决什么问题即可。',
        explanation: '答出核心即可。',
      },
      {
        id: `${idBase}-auto-2`,
        type: 'short',
        prompt: `「${name}」的关键要点有哪些？请结合一个例子或相关知识来说明。`,
        answer: '能抓住主要意思，并和至少一个相关概念建立联系即可。',
        explanation: '答出核心即可。',
      },
    ];
  }
}
