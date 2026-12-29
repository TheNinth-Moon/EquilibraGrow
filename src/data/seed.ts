/* ------------------------------------------------------------------
 * 图式生长 EquilibraGrow — 示例知识库种子数据
 * 所有日期都相对传入的 now 计算：部分复习立即到期，部分在 2–6 天后到期，
 * 让演示数据一打开就有「今天该复习什么」的真实感。
 * ------------------------------------------------------------------ */
import type {
  AppNotification,
  ConfirmationLevel,
  DependencyEdge,
  Domain,
  KnowledgeBaseState,
  KnowledgeNode,
  LearningPath,
  MasteryLevel,
  NodeSource,
  NodeStage,
  ReviewQuestion,
  ReviewResult,
  ReviewState,
} from '../types';

/** 种子数据版本：将来种子结构发生不兼容变化时递增（可选使用）。 */
export const SEED_VERSION = 1;

/** Ask 页的推荐提问：与演示模式的 6 个内置示例回答一一对应。 */
export const SUGGESTED_QUESTIONS: { question: string; tag: string }[] = [
  { question: '为什么学微积分之前要先理解极限？', tag: '微积分' },
  { question: '力为什么可以合成？', tag: '力学' },
  { question: '梯度下降为什么需要导数？', tag: '机器学习' },
  { question: '什么是函数的连续性？', tag: '微积分' },
  { question: '用面积理解定积分', tag: '微积分' },
  { question: '机器学习里的过拟合是什么？', tag: '机器学习' },
];

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

const EXTRA_AI_LABEL = 'AI 生成 · 演示模式';

/* ------------------------------------------------------------------
 * 测验题库：16 个正式节点各 2 题（1 道选择 + 1 道简答）
 * ------------------------------------------------------------------ */
const QUIZ_BANK: Record<string, ReviewQuestion[]> = {
  'n-function': [
    {
      id: 'q-function-1',
      type: 'choice',
      prompt: '下列哪一项最准确地描述了一个函数？',
      options: [
        '输入与输出之间允许一对多的对应',
        '对定义域内每个输入，都有唯一确定的输出',
        '只要画出图像就是函数',
        '函数值必须随输入增大而增大',
      ],
      answerIndex: 1,
      answer: '对定义域内每个输入，都有唯一确定的输出',
      explanation:
        '函数的本质是「一对一的确定对应」：一个输入只能对应一个输出。图像只是表示方式，单调性也不是函数必须满足的性质。',
    },
    {
      id: 'q-function-2',
      type: 'short',
      prompt: '用一句话说明：为什么说函数是研究极限与导数的基础？',
      answer:
        '因为极限研究的是函数值随自变量趋近某一点时的变化趋势，导数衡量的是函数值随自变量变化的快慢，二者都以「输入—输出」的对应关系为研究对象。',
      explanation: '答出「函数描述输入输出的对应关系，极限和导数研究这种对应的变化」即可。',
    },
  ],
  'n-limit': [
    {
      id: 'q-limit-1',
      type: 'choice',
      prompt: '当 x 无限接近 2（但不等于 2）时，f(x) = x² 无限接近 4。关于这个极限，下列说法正确的是？',
      options: [
        '极限值取决于 f(2) 是否有定义',
        'x 必须真正取到 2，极限才存在',
        '只要 x 足够接近 2，f(x) 就可以任意接近 4，与 f(2) 无关',
        '4 只是近似值，不是严格的极限',
      ],
      answerIndex: 2,
      answer: '只要 x 足够接近 2，f(x) 就可以任意接近 4，与 f(2) 无关',
      explanation:
        '极限关注的是「趋近过程」中的趋势，而不是该点处的函数值；即使 f(2) 没有定义，极限仍可能存在。',
    },
    {
      id: 'q-limit-2',
      type: 'short',
      prompt: '用「无限靠近」的语言解释：为什么 0.999… = 1 可以看作一个极限？',
      answer:
        '把 0.999… 看成数列 0.9, 0.99, 0.999, … 的无限延续：项数越多，它与 1 的差 0.1, 0.01, 0.001, … 越小，可以任意接近 0，因此这个数列的极限是 1，0.999… 就是 1 的另一种写法。',
      explanation: '答出「部分和与 1 的差可以任意小、极限为 1」即可。',
    },
  ],
  'n-continuous': [
    {
      id: 'q-continuous-1',
      type: 'choice',
      prompt: '函数 f(x) 在 x = a 处连续，必须满足下列哪个条件？',
      options: [
        'f(a) 存在、极限 lim(x→a) f(x) 存在，且二者相等',
        'f(x) 在 a 附近单调递增',
        'f(x) 在 a 处可导',
        'f(a) = 0',
      ],
      answerIndex: 0,
      answer: 'f(a) 存在、极限 lim(x→a) f(x) 存在，且二者相等',
      explanation:
        '连续的三要素：该点有定义、极限存在、极限值等于函数值。可导能推出连续，但连续推不出可导；单调和取值为零都不是必要条件。',
    },
    {
      id: 'q-continuous-2',
      type: 'short',
      prompt: '判断并说明理由：一个函数在某点连续，它在该点一定可导吗？',
      answer:
        '不一定。例如 f(x) = |x| 在 x = 0 处连续，但图像在该点有一个「尖角」，左右两侧的变化率不同，导数不存在，所以不可导。可导一定连续，连续不一定可导。',
      explanation: '答出「不一定」并给出尖点或绝对值函数的反例即可。',
    },
  ],
  'n-derivative': [
    {
      id: 'q-derivative-1',
      type: 'choice',
      prompt: '导数 f′(x₀) 的定义是下列哪一个极限？',
      options: [
        'lim(h→0) [f(x₀+h) − f(x₀)] / h',
        'lim(h→0) [f(x₀+h) − f(x₀)] × h',
        'lim(h→∞) [f(x₀+h) − f(x₀)] / h',
        'lim(h→0) [f(x₀) − f(x₀−h)] / h²',
      ],
      answerIndex: 0,
      answer: 'lim(h→0) [f(x₀+h) − f(x₀)] / h',
      explanation:
        '导数是函数值增量与自变量增量之比（平均变化率）在 h 趋于 0 时的极限，这正是第一个选项的表达式。',
    },
    {
      id: 'q-derivative-2',
      type: 'short',
      prompt: '一辆车位移 s(t) = t²（s 单位：米，t 单位：秒）。请用导数说明 t = 3 秒时的瞬时速度是多少。',
      answer:
        '由导数定义，s′(t) = lim(h→0) [(t+h)² − t²]/h = lim(h→0) (2t + h) = 2t，所以 t = 3 时瞬时速度为 s′(3) = 6 米/秒。',
      explanation: '答出「求导得 s′(t) = 2t，代入 t = 3 得 6 米/秒」即可。',
    },
  ],
  'n-integral': [
    {
      id: 'q-integral-1',
      type: 'choice',
      prompt: '用矩形面积之和近似曲边梯形面积时，随着分割越来越细，这个和的极限就是？',
      options: ['曲线的切线斜率', '函数在区间上的定积分', '函数的最大值', '函数的导数'],
      answerIndex: 1,
      answer: '函数在区间上的定积分',
      explanation:
        '定积分就是「分割、近似、求和、取极限」的结果：细长矩形面积之和在分割无限变细时收敛到定积分。切线斜率对应的是导数。',
    },
    {
      id: 'q-integral-2',
      type: 'short',
      prompt: '用一句话说明定积分的几何意义（当 f(x) ≥ 0 时）。',
      answer:
        '定积分表示曲线 y = f(x)、x 轴以及两条竖直线 x = a、x = b 所围成的曲边梯形的面积；当 f(x) 在区间上有正有负时，它表示 x 轴上方面积减去下方面积所得的有向面积。',
      explanation: '答出「曲线与 x 轴围成的面积（有向面积）」即可。',
    },
  ],
  'n-ftc': [
    {
      id: 'q-ftc-1',
      type: 'choice',
      prompt: '若 F′(x) = f(x)，则 ∫ₐᵇ f(x) dx 等于？',
      options: ['F(a) − F(b)', 'F(b) − F(a)', 'F(b) · F(a)', 'f(b) − f(a)'],
      answerIndex: 1,
      answer: 'F(b) − F(a)',
      explanation:
        '微积分基本定理（牛顿–莱布尼茨公式）：定积分等于原函数在区间两端点的函数值之差，即 F(b) − F(a)。',
    },
    {
      id: 'q-ftc-2',
      type: 'short',
      prompt: '微积分基本定理为什么重要？请说出它连接了哪两类问题。',
      answer:
        '它把「求曲线下面积」的定积分问题，与「求原函数」的微分问题连接起来：只要找到 f 的一个原函数 F，就能用 F(b) − F(a) 直接算出定积分，而不必每次都用分割求和去逼近。',
      explanation: '答出「把定积分（面积/求和）与导数（原函数）联系起来，使积分可以计算」即可。',
    },
  ],
  'n-vector': [
    {
      id: 'q-vector-1',
      type: 'choice',
      prompt: '关于向量，下列说法正确的是？',
      options: [
        '向量只有大小，没有方向',
        '向量既有大小又有方向，可以平移，但方向不能随意改变',
        '两个向量只要大小相同就相等',
        '向量不能相加',
      ],
      answerIndex: 1,
      answer: '向量既有大小又有方向，可以平移，但方向不能随意改变',
      explanation:
        '向量由大小和方向共同确定，相等向量要求大小相等且方向相同；向量可以平移，也可以按平行四边形定则或三角形法则相加。',
    },
    {
      id: 'q-vector-2',
      type: 'short',
      prompt: '位移、速度、力这三个物理量有什么共同点？',
      answer:
        '它们都是既有大小又有方向的量，都可以用向量表示，并且相加时遵循平行四边形定则（或三角形法则），而不是简单地把数值相加。',
      explanation: '答出「都是既有大小又有方向的量（向量）」即可。',
    },
  ],
  'n-force-add': [
    {
      id: 'q-force-add-1',
      type: 'choice',
      prompt: '两个共点力的大小分别为 3 N 和 4 N，互相垂直，它们的合力大小是？',
      options: ['7 N', '1 N', '5 N', '12 N'],
      answerIndex: 2,
      answer: '5 N',
      explanation:
        '两个互相垂直的力按平行四边形定则合成，合力大小为 √(3² + 4²) = 5 N，而不是直接相加得到 7 N。',
    },
    {
      id: 'q-force-add-2',
      type: 'short',
      prompt: '为什么两个力的合力不一定等于它们大小之和？',
      answer:
        '因为力是向量，合成时既要考虑大小也要考虑方向：两个力方向相同时合力最大，等于大小之和；方向相反时合力最小，等于大小之差；成一定夹角时由平行四边形定则决定，所以合力通常小于大小之和。',
      explanation: '答出「力是向量，合成与方向有关，遵循平行四边形定则」即可。',
    },
  ],
  'n-kinematics': [
    {
      id: 'q-kinematics-1',
      type: 'choice',
      prompt: '物体做匀变速直线运动，初速度 v₀ = 2 m/s，加速度 a = 3 m/s²，2 秒后的速度是？',
      options: ['5 m/s', '6 m/s', '8 m/s', '10 m/s'],
      answerIndex: 2,
      answer: '8 m/s',
      explanation:
        '由 v = v₀ + at，得 v = 2 + 3×2 = 8 m/s。匀变速直线运动的速度随时间均匀变化，每秒增加 3 m/s。',
    },
    {
      id: 'q-kinematics-2',
      type: 'short',
      prompt: '匀变速直线运动的 v–t 图像是一条倾斜直线，它的斜率和图线下的面积分别表示什么？',
      answer:
        '斜率表示加速度，因为 a = Δv/Δt；图线与时间轴围成的面积表示位移，因为位移等于平均速度乘以时间，而平均速度等于初、末速度的平均值。',
      explanation: '答出「斜率是加速度，面积是位移」即可。',
    },
  ],
  'n-newton2': [
    {
      id: 'q-newton2-1',
      type: 'choice',
      prompt: '一个质量为 2 kg 的物体受到 6 N 的合外力，它的加速度是？',
      options: ['3 m/s²', '12 m/s²', '0.33 m/s²', '6 m/s²'],
      answerIndex: 0,
      answer: '3 m/s²',
      explanation: '由牛顿第二定律 F = ma，得 a = F/m = 6/2 = 3 m/s²，方向与合外力方向相同。',
    },
    {
      id: 'q-newton2-2',
      type: 'short',
      prompt: '为什么说牛顿第二定律是连接「力」与「运动」的桥梁？',
      answer:
        '因为它给出了加速度与合外力的定量关系 a = F/m：一方面，已知物体受到的合力就能求出加速度，再结合匀变速直线运动规律得到速度和位移；另一方面，已知运动情况求出加速度，也可以反推物体受到的力。',
      explanation: '答出「F = ma 把合力与加速度定量联系起来，从而连接受力分析与运动规律」即可。',
    },
  ],
  'n-work': [
    {
      id: 'q-work-1',
      type: 'choice',
      prompt: '一个力大小为 10 N，物体沿力的方向位移 2 m，这个力做的功是？',
      options: ['5 J', '12 J', '20 J', '0 J'],
      answerIndex: 2,
      answer: '20 J',
      explanation:
        '力与位移同向时，W = Fs cos 0° = Fs = 10 × 2 = 20 J。功等于力沿位移方向的分量与位移的乘积。',
    },
    {
      id: 'q-work-2',
      type: 'short',
      prompt: '一个人提着水桶水平匀速走了一段路，重力对水桶做功吗？手对水桶的拉力做功吗？',
      answer:
        '重力竖直向下，水桶的位移水平，二者垂直，cos 90° = 0，所以重力不做功；手对水桶的拉力竖直向上，同样与水平位移垂直，所以手的拉力也不做功（不计空气阻力时）。',
      explanation: '答出「力与位移垂直时不做功」即可。',
    },
  ],
  'n-linreg': [
    {
      id: 'q-linreg-1',
      type: 'choice',
      prompt: '线性回归模型 ŷ = wx + b 中，参数 w 和 b 通常通过什么方式确定？',
      options: [
        '让损失函数（如均方误差）尽可能小',
        '让 w 和 b 取尽可能大的值',
        '让每个样本的预测值都等于真实值',
        '随机选取，不需要优化',
      ],
      answerIndex: 0,
      answer: '让损失函数（如均方误差）尽可能小',
      explanation:
        '训练线性回归就是选择使损失函数最小的参数；通常很难让所有样本的预测值都恰好等于真实值，而是让整体误差尽量小。',
    },
    {
      id: 'q-linreg-2',
      type: 'short',
      prompt: '用一句话解释：线性回归中的「线性」指什么？',
      answer:
        '指模型的预测值是输入特征的线性组合，例如 ŷ = wx + b：每个特征的贡献与它的取值成正比，参数只以一次方出现，不含平方、乘积或更复杂的变换。',
      explanation: '答出「预测值是输入特征的线性组合（一次式）」即可。',
    },
  ],
  'n-loss': [
    {
      id: 'q-loss-1',
      type: 'choice',
      prompt: '在线性回归中，均方误差（MSE）损失函数衡量的是什么？',
      options: [
        '预测值与真实值之差的平方的平均值',
        '模型参数的总和',
        '训练样本的数量',
        '预测值的平均值',
      ],
      answerIndex: 0,
      answer: '预测值与真实值之差的平方的平均值',
      explanation:
        '均方误差把每个样本的「预测值减真实值」平方后求平均：差距越大，损失越大；平方还能避免正负误差相互抵消。',
    },
    {
      id: 'q-loss-2',
      type: 'short',
      prompt: '为什么可以用「梯度下降」来最小化损失函数？',
      answer:
        '因为损失函数是参数的函数，它的导数（梯度）指向函数上升最快的方向，那么沿梯度的反方向调整参数，就能让损失下降；不断重复「求梯度、走一小步」的迭代，参数就会逐渐接近使损失最小的位置。',
      explanation: '答出「沿损失函数梯度（导数）的反方向更新参数，使损失下降」即可。',
    },
  ],
  'n-overfit': [
    {
      id: 'q-overfit-1',
      type: 'choice',
      prompt: '下列哪种现象最可能是过拟合？',
      options: [
        '训练集误差 0.02，测试集误差 0.30',
        '训练集误差 0.25，测试集误差 0.27',
        '训练集和测试集误差都很大且接近',
        '测试集误差比训练集误差略小',
      ],
      answerIndex: 0,
      answer: '训练集误差 0.02，测试集误差 0.30',
      explanation:
        '过拟合的典型特征是训练误差很小、测试误差明显更大，说明模型记住了训练数据中的噪声和细节，泛化能力差。',
    },
    {
      id: 'q-overfit-2',
      type: 'short',
      prompt: '举一个防止过拟合的办法，并简述它的原理。',
      answer:
        '例如正则化：在损失函数中加入对参数大小的惩罚，让模型参数不要过大，从而限制模型复杂度、减少对训练数据细节的过度拟合；此外还可以增加训练数据、简化模型或使用验证集早停。',
      explanation: '答出任意一种有效方法并说明「限制模型复杂度 / 提升泛化」即可。',
    },
  ],
  'n-regularization': [
    {
      id: 'q-regularization-1',
      type: 'choice',
      prompt: 'L2 正则化通常如何修改损失函数？',
      options: [
        '在损失函数中加上 λ 乘以参数平方和的惩罚项',
        '从损失函数中减去参数的平方和',
        '只保留训练误差，去掉参数项',
        '把学习率乘以 λ',
      ],
      answerIndex: 0,
      answer: '在损失函数中加上 λ 乘以参数平方和的惩罚项',
      explanation:
        'L2 正则化把 λ·Σw² 加到原损失上：λ 越大，对参数过大的惩罚越强，模型越简单；λ 为 0 时则退化为不加正则化。',
    },
    {
      id: 'q-regularization-2',
      type: 'short',
      prompt: '正则化中的 λ 过大或过小分别会带来什么问题？',
      answer:
        'λ 过大时惩罚过重，参数被压得很小，模型会变得过于简单，可能出现欠拟合、训练误差和测试误差都偏高；λ 过小时正则化几乎不起作用，模型仍可能过拟合。合适的 λ 通常通过验证集来选择。',
      explanation: '答出「λ 过大易欠拟合、过小则正则化不足 / 易过拟合」即可。',
    },
  ],
  'n-dataset': [
    {
      id: 'q-dataset-1',
      type: 'choice',
      prompt: '按 8:2 划分训练集与测试集，主要目的是什么？',
      options: [
        '让测试集完全不参与训练，用来评估模型在未见数据上的表现',
        '让训练更快',
        '减少数据总量',
        '让测试集也参与参数拟合',
      ],
      answerIndex: 0,
      answer: '让测试集完全不参与训练，用来评估模型在未见数据上的表现',
      explanation:
        '测试集模拟「没见过的数据」。如果测试集参与了训练或调参，评估结果会偏乐观，无法反映模型的真实泛化能力。',
    },
    {
      id: 'q-dataset-2',
      type: 'short',
      prompt: '训练集误差很小、测试集误差很大，说明了什么？应该怎么办？',
      answer:
        '说明模型很可能过拟合了：它在训练数据上表现好，但泛化到新数据上的能力差。可以尝试增加数据、简化模型、加入正则化，或从训练集中划出验证集来调整超参数。',
      explanation: '答出「过拟合」并给出至少一条改进措施即可。',
    },
  ],
};

/* ------------------------------------------------------------------
 * 构造辅助
 * ------------------------------------------------------------------ */

function unseenReview(): ReviewState {
  return {
    dueAt: null,
    intervalDays: 0,
    ease: 2.5,
    reps: 0,
    lapses: 0,
    lastReviewedAt: null,
    lastResult: null,
  };
}

/** 已复习过的节点：lastReviewedAt 由 dueAt 与 intervalDays 反推，保证三者自洽。 */
function reviewedState(opts: {
  dueAt: string;
  intervalDays: number;
  ease: number;
  reps: number;
  lapses?: number;
  lastResult: ReviewResult;
}): ReviewState {
  return {
    dueAt: opts.dueAt,
    intervalDays: opts.intervalDays,
    ease: opts.ease,
    reps: opts.reps,
    lapses: opts.lapses ?? 0,
    lastReviewedAt: new Date(new Date(opts.dueAt).getTime() - opts.intervalDays * DAY_MS).toISOString(),
    lastResult: opts.lastResult,
  };
}

function builtinSource(label: string, note?: string): NodeSource {
  return note ? { kind: 'builtin', label, note } : { kind: 'builtin', label };
}

function cloneQuestion(q: ReviewQuestion): ReviewQuestion {
  return q.options ? { ...q, options: [...q.options] } : { ...q };
}

interface SeedNodeInput {
  id: string;
  name: string;
  aliases: string[];
  domainId: string;
  summary: string;
  plainSummary: string;
  preface: string;
  keywords: string[];
  tags: string[];
  sources: NodeSource[];
  mastery: MasteryLevel;
  review: ReviewState;
  quiz?: ReviewQuestion[];
  createdAt: string;
  createdBy?: 'builtin' | 'ai';
  stage?: NodeStage;
  confirmation?: ConfirmationLevel;
  pendingReason?: string;
  pendingSince?: string;
  historySummary?: string;
}

function buildNode(input: SeedNodeInput): KnowledgeNode {
  const stage: NodeStage = input.stage ?? 'formal';
  const createdBy: 'builtin' | 'ai' = input.createdBy ?? 'builtin';
  const node: KnowledgeNode = {
    id: input.id,
    name: input.name,
    aliases: [...input.aliases],
    domainId: input.domainId,
    stage,
    confirmation: input.confirmation ?? 'human_confirmed',
    summary: input.summary,
    plainSummary: input.plainSummary,
    preface: input.preface,
    keywords: [...input.keywords],
    tags: [...input.tags],
    sources: input.sources.map((s) => ({ ...s })),
    version: 1,
    history: [
      {
        version: 1,
        at: input.createdAt,
        summary:
          input.historySummary ??
          `初始版本：建立「${input.name}」的核心定义、通俗解释、关键词与复习题。`,
        by: createdBy,
      },
    ],
    createdAt: input.createdAt,
    updatedAt: input.createdAt,
    mastery: input.mastery,
    review: { ...input.review },
    createdBy,
  };
  if (input.quiz && input.quiz.length) node.quiz = input.quiz.map(cloneQuestion);
  if (stage === 'pending_stable') {
    node.pendingReason =
      input.pendingReason ?? '该节点为 AI 生成的初稿，尚待学习者确认后再转为正式节点。';
    node.pendingSince = input.pendingSince ?? input.createdAt;
  }
  return node;
}

/* ------------------------------------------------------------------
 * 种子状态
 * ------------------------------------------------------------------ */

/**
 * 生成一份完整的示例知识库。
 * @param now 基准时间（默认当前时间）；所有到期日、通知、历史时间都相对它计算。
 */
export function createSeedState(now: Date = new Date()): KnowledgeBaseState {
  const base = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
  const ago = (days: number = 0, hours: number = 0): string =>
    new Date(base.getTime() - days * DAY_MS - hours * HOUR_MS).toISOString();
  const later = (days: number = 0, hours: number = 0): string =>
    new Date(base.getTime() + days * DAY_MS + hours * HOUR_MS).toISOString();

  /* ----------------------------- 领域 ----------------------------- */
  const domains: Domain[] = [
    {
      id: 'dom-calculus',
      name: '微积分入门',
      color: 'pine',
      description: '从函数、极限到导数与定积分，搭建微积分的第一层直觉。',
      createdAt: ago(13),
    },
    {
      id: 'dom-mechanics',
      name: '力与向量',
      color: 'ochre',
      description: '用向量理解力、运动与功，串起牛顿力学的骨架。',
      createdAt: ago(13),
    },
    {
      id: 'dom-ml',
      name: '机器学习基础',
      color: 'indigo',
      description: '从线性回归、损失函数到过拟合与梯度下降，理解模型如何学习。',
      createdAt: ago(13),
    },
  ];

  /* ----------------------------- 节点 ----------------------------- */
  const nodes: KnowledgeNode[] = [
    /* ---------------------------- 微积分 ---------------------------- */
    buildNode({
      id: 'n-function',
      name: '函数',
      aliases: ['function', '映射'],
      domainId: 'dom-calculus',
      summary:
        '[[函数]]描述两个变量之间的对应关系：对定义域中的每一个输入 x，都有唯一确定的输出 y 与之对应。可以把函数想成一台「加工机器」——[[极限]]研究输入逼近某一点时输出趋向哪里，[[导数]]则衡量输出随输入变化的快慢。理解函数图像与变化趋势，是后面所有微积分概念的起点。',
      plainSummary:
        '[[函数]]就像一台「加工机器」：你放进去一个输入 x，它吐出唯一确定的输出 y。研究微积分，其实就是研究这台机器在输入变化时，输出会怎样变化。',
      preface: '先别急着算，先看懂「输入怎么决定输出」。',
      keywords: ['函数', '极限', '导数'],
      tags: ['微积分', '基础概念'],
      sources: [builtinSource('图式生长示例库 · 微积分基础')],
      mastery: 'recognize',
      review: reviewedState({ dueAt: later(2), intervalDays: 4, ease: 2.5, reps: 4, lastResult: 'good' }),
      quiz: QUIZ_BANK['n-function'],
      createdAt: ago(12),
    }),
    buildNode({
      id: 'n-limit',
      name: '极限',
      aliases: ['limit', '趋近'],
      domainId: 'dom-calculus',
      summary:
        '[[极限]]刻画的是「无限靠近」的趋势：当自变量 x 越来越接近某个值（或趋于无穷）时，函数值 f(x) 会稳定地逼近一个确定的数 A，这个数就是极限。它不关心 x 是否真的到达那一点，只关心靠近的过程中函数怎样变化。[[无穷小]]是极限为零的变量，是计算极限的有力工具；[[连续]]、[[导数]]和[[定积分]]都建立在极限之上。',
      plainSummary:
        '[[极限]]说的是「越来越靠近」：当 x 一步步靠近某个值时，如果 f(x) 也越来越靠近一个确定的数，这个数就是极限。x 不用真的走到那里，极限只看趋势。',
      preface: '微积分里所有「无限」的说法，都从这里开始。',
      keywords: ['极限', '无穷小', '连续', '导数'],
      tags: ['微积分', '核心概念'],
      sources: [
        builtinSource('图式生长示例库 · 微积分基础'),
        builtinSource('图式生长示例库 · 高等数学概念脉络', '按「概念—定理—应用」整理的脉络笔记'),
      ],
      mastery: 'vague',
      review: reviewedState({
        dueAt: ago(1),
        intervalDays: 2,
        ease: 2.3,
        reps: 3,
        lapses: 1,
        lastResult: 'hard',
      }),
      quiz: QUIZ_BANK['n-limit'],
      createdAt: ago(12),
    }),
    buildNode({
      id: 'n-continuous',
      name: '连续',
      aliases: ['连续性', 'continuous', 'continuity'],
      domainId: 'dom-calculus',
      summary:
        '如果[[函数]]在一点处的极限值恰好等于它在该点的函数值，就说函数在这点[[连续]]。直观上，连续意味着图像在该点没有断裂：x 稍微动一点，f(x) 也只跟着动一点点。连续是[[极限]]概念的直接应用，也是[[导数]]存在的必要前提——可导一定连续，但连续不一定可导。',
      plainSummary:
        '[[连续]]就是图像「没有断开」：x 离 a 很近时，f(x) 也离 f(a) 很近。用[[极限]]的话说，就是 x 靠近 a 时 f(x) 的极限正好等于 f(a)。',
      preface: '图像什么时候是「连成一片」的？',
      keywords: ['连续', '极限', '函数', '导数'],
      tags: ['微积分', '基础概念'],
      sources: [builtinSource('图式生长示例库 · 微积分基础')],
      mastery: 'unseen',
      review: unseenReview(),
      quiz: QUIZ_BANK['n-continuous'],
      createdAt: ago(12),
    }),
    buildNode({
      id: 'n-derivative',
      name: '导数',
      aliases: ['derivative', '微商', '瞬时变化率'],
      domainId: 'dom-calculus',
      summary:
        '[[导数]]衡量函数在某一点变化的快慢：它是函数值增量与自变量增量之比在增量趋于零时的[[极限]]，几何上就是曲线切线的斜率，也常被称为瞬时变化率。若这个极限存在，就说函数在该点可导，而可导一定[[连续]]。导数把「瞬时变化」变成可以精确计算的对象，是求最值、研究单调性以及[[梯度]]下降的核心工具。',
      plainSummary:
        '[[导数]]就是「某一瞬间的变化快慢」：把一小段时间内的平均变化率不断取极限，就得到这一瞬间的瞬时变化率，也就是图像上切线的斜率。',
      preface: '想知道某一瞬间有多快，就要请出导数。',
      keywords: ['导数', '极限', '连续', '梯度'],
      tags: ['微积分', '核心概念'],
      sources: [
        builtinSource('图式生长示例库 · 微积分基础'),
        builtinSource('图式生长示例库 · 高等数学概念脉络', '按「概念—定理—应用」整理的脉络笔记'),
      ],
      mastery: 'recall',
      review: reviewedState({ dueAt: later(3), intervalDays: 6, ease: 2.6, reps: 5, lastResult: 'good' }),
      quiz: QUIZ_BANK['n-derivative'],
      createdAt: ago(12),
    }),
    buildNode({
      id: 'n-integral',
      name: '定积分',
      aliases: ['definite integral', '黎曼积分', '积分'],
      domainId: 'dom-calculus',
      summary:
        '[[定积分]]把「弯曲的面积」化成可以计算的和：把区间切成许多小段，用细长矩形近似每一小段上的面积，再让分割越来越细，这些矩形面积之和的[[极限]]就是定积分。它的几何意义是曲线与横轴围成的有向面积。[[分割求和]]是理解积分最朴素的方法，而[[微积分基本定理]]则把定积分与[[导数]]联系起来。',
      plainSummary:
        '[[定积分]]就是「曲线下的面积」：把面积切成一小条一小条，用矩形近似，再把它们加起来，切得越细越准；取极限，就得到精确的面积。',
      preface: '弯曲的面积，怎么算才精确？',
      keywords: ['定积分', '分割求和', '导数', '微积分基本定理'],
      tags: ['微积分', '核心概念'],
      sources: [
        builtinSource('图式生长示例库 · 微积分基础'),
        builtinSource('图式生长示例库 · 高等数学概念脉络', '按「概念—定理—应用」整理的脉络笔记'),
      ],
      mastery: 'vague',
      review: reviewedState({
        dueAt: ago(2),
        intervalDays: 3,
        ease: 2.35,
        reps: 4,
        lapses: 1,
        lastResult: 'hard',
      }),
      quiz: QUIZ_BANK['n-integral'],
      createdAt: ago(12),
    }),
    buildNode({
      id: 'n-ftc',
      name: '微积分基本定理',
      aliases: ['牛顿-莱布尼茨公式', '牛顿–莱布尼茨公式', 'FTC', '基本定理'],
      domainId: 'dom-calculus',
      summary:
        '[[微积分基本定理]]（牛顿–莱布尼茨公式）指出：如果 F 的[[导数]]是 f，那么 f 在区间 [a, b] 上的[[定积分]]等于 F(b) − F(a)。它把「求面积」这种求和问题，转化成了「找原函数再相减」的简单运算，是微积分最核心的桥梁。没有它，定积分就只能靠[[分割求和]]一点点逼近。',
      plainSummary:
        '[[微积分基本定理]]是一句很省力的话：只要找到 F，让它的导数是 f，那么 f 的[[定积分]]就等于 F(b) − F(a)。求面积从此不用每次慢慢切、慢慢加。',
      preface: '为什么求面积可以变成找原函数？答案在这里。',
      keywords: ['微积分基本定理', '定积分', '导数'],
      tags: ['微积分', '核心定理'],
      sources: [
        builtinSource('图式生长示例库 · 微积分基础'),
        builtinSource('图式生长示例库 · 高等数学概念脉络', '按「概念—定理—应用」整理的脉络笔记'),
      ],
      mastery: 'unseen',
      review: unseenReview(),
      quiz: QUIZ_BANK['n-ftc'],
      createdAt: ago(12),
    }),

    /* ----------------------------- 力学 ----------------------------- */
    buildNode({
      id: 'n-vector',
      name: '向量',
      aliases: ['矢量', 'vector'],
      domainId: 'dom-mechanics',
      summary:
        '[[向量]]是既有大小又有方向的量，可以用带箭头的有向线段表示，也可以用坐标 (x, y) 来刻画。物理中的位移、速度、加速度和力都是向量。向量可以相加、数乘，还能用点积衡量「两个方向有多一致」——这正是[[力的合成]]与计算[[功]]的基础。',
      plainSummary:
        '[[向量]]就是「带方向的量」：像位移、速度、力，它们不光有大小，还有指向。向量相加时，方向也要一起考虑。',
      preface: '有方向的量，才是物理世界的真实语言。',
      keywords: ['向量', '力的合成', '功'],
      tags: ['力学', '基础概念'],
      sources: [builtinSource('图式生长示例库 · 力学基础')],
      mastery: 'recognize',
      review: reviewedState({
        dueAt: ago(0, 2),
        intervalDays: 3,
        ease: 2.45,
        reps: 3,
        lapses: 0,
        lastResult: 'hard',
      }),
      quiz: QUIZ_BANK['n-vector'],
      createdAt: ago(10),
    }),
    buildNode({
      id: 'n-force-add',
      name: '力的合成',
      aliases: ['合力', 'vector addition', '力的合成与分解'],
      domainId: 'dom-mechanics',
      summary:
        '几个力作用在同一物体上时，可以等效地用一个合力代替，求合力就叫[[力的合成]]。两个共点力的合成遵循[[平行四边形定则]]：以两个力为邻边作平行四边形，对角线就是合力；也可以把力分解到坐标轴上，用[[向量]]加法直接计算。合力的大小与方向共同决定物体运动的改变，是通向[[牛顿第二定律]]的关键一步。',
      plainSummary:
        '几个力一起作用，效果常常可以用一个力来代替，这个力叫合力。求合力的办法是[[平行四边形定则]]：以两个力为邻边画平行四边形，对角线就是合力。',
      preface: '好几个力一起拉，效果到底等于什么？',
      keywords: ['力的合成', '向量', '平行四边形定则', '牛顿第二定律'],
      tags: ['力学', '核心方法'],
      sources: [builtinSource('图式生长示例库 · 力学基础')],
      mastery: 'recall',
      review: reviewedState({ dueAt: later(4), intervalDays: 5, ease: 2.55, reps: 4, lastResult: 'good' }),
      quiz: QUIZ_BANK['n-force-add'],
      createdAt: ago(10),
    }),
    buildNode({
      id: 'n-kinematics',
      name: '匀变速直线运动',
      aliases: ['匀加速直线运动', 'uniformly accelerated motion', '匀变速运动'],
      domainId: 'dom-mechanics',
      summary:
        '[[匀变速直线运动]]是加速度保持不变的直线运动，速度随时间均匀变化，常用公式有 v = v₀ + at、x = v₀t + ½at² 和 v² − v₀² = 2ax。它用[[函数]]的眼光描述运动：把速度、位移看作时间的函数，图像的斜率对应加速度。[[牛顿第二定律]]则进一步解释：是什么让加速度保持不变。',
      plainSummary:
        '[[匀变速直线运动]]就是加速度不变的直线运动：速度每秒都按同样的大小增加或减少。用 v = v₀ + at 和位移公式，就能算出任意时刻的速度与位置。',
      preface: '先学会用公式描述「怎么动」，再问「为什么这样动」。',
      keywords: ['匀变速直线运动', '牛顿第二定律', '函数'],
      tags: ['力学', '运动学'],
      sources: [builtinSource('图式生长示例库 · 力学基础')],
      mastery: 'vague',
      review: reviewedState({
        dueAt: ago(1),
        intervalDays: 2,
        ease: 2.3,
        reps: 2,
        lapses: 1,
        lastResult: 'hard',
      }),
      quiz: QUIZ_BANK['n-kinematics'],
      createdAt: ago(10),
    }),
    buildNode({
      id: 'n-newton2',
      name: '牛顿第二定律',
      aliases: ['F=ma', '牛顿第二运动定律', "Newton's second law", 'Newton second law'],
      domainId: 'dom-mechanics',
      summary:
        '物体加速度的大小跟它受到的合外力成正比、跟它的质量成反比，加速度的方向与合外力的方向相同，这就是[[牛顿第二定律]]：F = ma。它把「力」和「运动状态的变化」定量地连在一起——求加速度要用[[力的合成]]得到合力，而分析运动过程则常用[[匀变速直线运动]]的规律。[[功]]和能量、动量的问题，也都从这里出发。',
      plainSummary:
        '[[牛顿第二定律]]说：物体的加速度由它受到的合力和质量决定，a = F/m，也就是 F = ma。合力越大，加速度越大；质量越大，越难被推动。',
      preface: '力不是维持运动的原因，而是改变运动的原因。',
      keywords: ['牛顿第二定律', '力的合成', '匀变速直线运动', '功'],
      tags: ['力学', '核心定律'],
      sources: [
        builtinSource('图式生长示例库 · 力学基础'),
        builtinSource('图式生长示例库 · 力与运动专题', '向量、受力分析与运动定律的串联'),
      ],
      mastery: 'apply',
      review: reviewedState({ dueAt: later(5), intervalDays: 8, ease: 2.65, reps: 6, lastResult: 'easy' }),
      quiz: QUIZ_BANK['n-newton2'],
      createdAt: ago(10),
    }),
    buildNode({
      id: 'n-work',
      name: '功',
      aliases: ['机械功', 'work'],
      domainId: 'dom-mechanics',
      summary:
        '在物理学中，[[功]]描述力在空间上的累积效果：恒力 F 与位移 s 的点积 W = Fs cos θ，等于力沿位移方向的分量乘以位移大小。当力与位移同向时做正功，垂直时不做功，反向时做负功。[[向量]]的点积让「方向」参与计算，根据[[牛顿第二定律]]分析受力，就能算出合力做的功，并进一步通向动能定理。',
      plainSummary:
        '[[功]]看的是力在位移上「累积」了多少：W = Fs cos θ。力与位移同向时做正功，垂直时不做功，反向时做负功。方向不同，功劳就不同。',
      preface: '力在空间上的累积，会带来什么？',
      keywords: ['功', '向量', '牛顿第二定律'],
      tags: ['力学', '核心概念'],
      sources: [
        builtinSource('图式生长示例库 · 力学基础'),
        builtinSource('图式生长示例库 · 力与运动专题', '向量、受力分析与运动定律的串联'),
      ],
      mastery: 'unseen',
      review: unseenReview(),
      quiz: QUIZ_BANK['n-work'],
      createdAt: ago(10),
    }),

    /* --------------------------- 机器学习 --------------------------- */
    buildNode({
      id: 'n-linreg',
      name: '线性回归',
      aliases: ['linear regression', '一元线性回归'],
      domainId: 'dom-ml',
      summary:
        '[[线性回归]]用一条直线（或超平面）去拟合数据，用特征 x 的线性组合 ŷ = wx + b 来预测目标 y。训练的目标是找到合适的参数 w 和 b，使预测值与真实值之间的差距尽可能小——这个差距用[[损失函数]]来衡量。模型越复杂越容易[[过拟合]]，所以要用[[训练集与测试集]]来检验它是否真的学到了规律。',
      plainSummary:
        '[[线性回归]]想用一条直线去逼近数据：给一个输入 x，用 wx + b 来猜输出 y。训练就是调整 w 和 b，让猜出来的值和真实值差得尽量少。',
      preface: '机器学习的第一个模型，从一条直线开始。',
      keywords: ['线性回归', '损失函数', '过拟合', '训练集与测试集'],
      tags: ['机器学习', '基础模型'],
      sources: [
        builtinSource('图式生长示例库 · 机器学习基础'),
        builtinSource('图式生长示例库 · 统计学习入门', '用直观例子理解模型、损失与泛化'),
      ],
      mastery: 'recognize',
      review: reviewedState({ dueAt: later(3), intervalDays: 4, ease: 2.5, reps: 3, lastResult: 'good' }),
      quiz: QUIZ_BANK['n-linreg'],
      createdAt: ago(7),
    }),
    buildNode({
      id: 'n-loss',
      name: '损失函数',
      aliases: ['代价函数', 'loss function', 'cost function'],
      domainId: 'dom-ml',
      summary:
        '[[损失函数]]衡量模型预测值与真实值之间的差距，是训练时要最小化的目标。在[[线性回归]]中，最常用的是均方误差：把每个样本的预测误差平方后求平均，误差越大损失越大。损失函数的形状决定了优化往哪里走——沿[[导数]]（也就是[[梯度]]）相反的方向调整参数，就是[[梯度下降]]；拟合得太好，也可能滑向[[过拟合]]。',
      plainSummary:
        '[[损失函数]]就是给模型的「错误程度」打分：预测和真实答案差得越多，分数越高。训练模型，就是想方设法让这个分数降到最低。',
      preface: '模型怎么知道自己错了？靠损失函数打分。',
      keywords: ['损失函数', '线性回归', '梯度下降', '导数'],
      tags: ['机器学习', '优化目标'],
      sources: [
        builtinSource('图式生长示例库 · 机器学习基础'),
        builtinSource('图式生长示例库 · 统计学习入门', '用直观例子理解模型、损失与泛化'),
      ],
      mastery: 'vague',
      review: reviewedState({
        dueAt: ago(3),
        intervalDays: 2,
        ease: 2.2,
        reps: 2,
        lapses: 2,
        lastResult: 'again',
      }),
      quiz: QUIZ_BANK['n-loss'],
      createdAt: ago(7),
    }),
    buildNode({
      id: 'n-overfit',
      name: '过拟合',
      aliases: ['overfitting', '过度拟合'],
      domainId: 'dom-ml',
      summary:
        '[[过拟合]]是指模型把[[训练集]]里的噪声和偶然细节也「背」了下来，在训练集上表现很好，换到没见过的数据上却明显变差。常见信号是训练误差很小、验证误差或[[测试集]]误差却很大。[[训练集与测试集]]的划分能帮我们及早发现它；[[线性回归]]模型过于复杂时同样会过拟合，此时可以用[[正则化]]限制模型复杂度。',
      plainSummary:
        '[[过拟合]]就是模型「死记硬背」：把练习数据（[[训练集]]）背得很熟，一换没见过的题（[[测试集]]）就不会做。它记住的是噪声和细节，而不是真正的规律。',
      preface: '考得好，不等于学得好。',
      keywords: ['过拟合', '训练集', '测试集', '正则化', '训练集与测试集'],
      tags: ['机器学习', '核心问题'],
      sources: [
        builtinSource('图式生长示例库 · 机器学习基础'),
        builtinSource('图式生长示例库 · 统计学习入门', '用直观例子理解模型、损失与泛化'),
      ],
      mastery: 'vague',
      review: reviewedState({
        dueAt: ago(0, 2),
        intervalDays: 2,
        ease: 2.45,
        reps: 3,
        lapses: 0,
        lastResult: 'hard',
      }),
      quiz: QUIZ_BANK['n-overfit'],
      createdAt: ago(7),
    }),
    buildNode({
      id: 'n-regularization',
      name: '正则化',
      aliases: ['regularization', 'L2 正则化', 'L2正则化'],
      domainId: 'dom-ml',
      summary:
        '[[正则化]]是在[[损失函数]]里加一项惩罚，限制模型参数不要过大，从而缓解[[过拟合]]。例如 L2 正则化把参数的平方和 λ·Σw² 加进损失，让模型在「拟合数据」和「保持简单」之间取得平衡。λ 越大，惩罚越重、模型越简单。[[梯度下降]]更新参数时，也会因为这一项而多出一个把参数往零拉的小衰减。',
      plainSummary:
        '[[正则化]]就是给模型「减负」：在[[损失函数]]里加一项惩罚，参数越大罚得越多，逼着模型别把参数调得太夸张，从而不容易[[过拟合]]。',
      preface: '给模型一点约束，反而学得更好。',
      keywords: ['正则化', '过拟合', '损失函数', '梯度下降'],
      tags: ['机器学习', '核心方法'],
      sources: [builtinSource('图式生长示例库 · 机器学习基础')],
      mastery: 'unseen',
      review: unseenReview(),
      quiz: QUIZ_BANK['n-regularization'],
      createdAt: ago(7),
    }),
    buildNode({
      id: 'n-dataset',
      name: '训练集与测试集',
      aliases: ['数据集划分', 'train-test split', '训练集/测试集', '数据划分'],
      domainId: 'dom-ml',
      summary:
        '为了判断模型是真的学到了规律，还是只是记住了数据，[[训练集与测试集]]的划分必不可少：[[训练集]]用来拟合参数，[[测试集]]只在最后用来评估效果。常见的划分比例是 8:2 或 7:3，划分时要保证两部分的数据分布相近。如果模型在训练集上表现很好、在测试集上却很差，往往说明发生了[[过拟合]]；更严格的做法还会从训练集中再划出验证集来调参。',
      plainSummary:
        '[[训练集]]是给模型「做练习」的数据，[[测试集]]是「期末考试」的数据。练习时反复看答案不稀奇，考试没见过的题考得好，才说明真的学会了。',
      preface: '为什么不能拿练习题当期末考试？',
      keywords: ['训练集与测试集', '训练集', '测试集', '过拟合'],
      tags: ['机器学习', '实践基础'],
      sources: [builtinSource('图式生长示例库 · 机器学习基础')],
      mastery: 'recognize',
      review: reviewedState({ dueAt: later(2), intervalDays: 4, ease: 2.5, reps: 2, lastResult: 'good' }),
      quiz: QUIZ_BANK['n-dataset'],
      createdAt: ago(7),
    }),
    buildNode({
      id: 'n-gradient',
      name: '梯度下降',
      aliases: ['gradient descent', '最速下降法', 'GD'],
      domainId: 'dom-ml',
      stage: 'pending_stable',
      confirmation: 'unconfirmed',
      summary:
        '[[梯度下降]]是训练模型时最常用的「下山」方法：[[损失函数]]告诉我们当前参数下错得有多离谱，[[导数]]（在多参数时是梯度）告诉我们往哪个方向走能让损失下降得最快，[[学习率]]则决定每一步迈多大。每一步都沿着最陡的下坡方向挪一小步，反复迭代，损失就会逐渐变小，直到接近谷底。',
      plainSummary:
        '你可以把梯度下降想成蒙着眼下山：[[损失函数]]是脚下的高度，你只能感受到哪边更陡；[[导数]]就是脚下最陡那个方向的坡度，告诉你该往哪边迈；[[学习率]]是你每步迈多大——迈太小下山很慢，迈太大可能一脚跨过谷底。每走一步都重新感受一次坡度，再决定下一步，直到走到平坦的谷底附近。',
      preface: '把「下山」变成一套可以照着做的算法。',
      keywords: ['损失函数', '导数', '学习率'],
      tags: ['机器学习', '优化算法', '待稳定'],
      sources: [
        {
          kind: 'ai',
          label: EXTRA_AI_LABEL,
          note: '由演示回答「梯度下降为什么需要导数？」整理，等待学习者确认后转为正式节点',
        },
      ],
      mastery: 'vague',
      review: unseenReview(),
      createdAt: ago(0, 20),
      createdBy: 'ai',
      pendingReason:
        '跨领域跳级：「梯度下降」同时依赖「损失函数」（机器学习）和「导数」（微积分），按常规顺序需要先补不少微积分内容。因此先以待稳定状态保存——确认接受这条跨领域前置后，再转为正式节点并纳入复习计划。',
      pendingSince: ago(0, 20),
      historySummary: '由演示模式回答「梯度下降为什么需要导数？」整理生成初稿，跨领域前置尚待确认。',
    }),
  ];

  /* ----------------------------- 依赖边 ----------------------------- */
  const edges: DependencyEdge[] = [
    /* 微积分 */
    {
      id: 'e-function-limit',
      from: 'n-function',
      to: 'n-limit',
      type: 'hard',
      strength: 'must',
      skippable: false,
      note: '没有函数作为研究对象，极限就无从谈起。',
      source: 'builtin',
      createdAt: ago(12),
    },
    {
      id: 'e-limit-continuous',
      from: 'n-limit',
      to: 'n-continuous',
      type: 'hard',
      strength: 'must',
      skippable: false,
      note: '连续是用极限定义的：极限值必须等于函数值。',
      source: 'builtin',
      createdAt: ago(12),
    },
    {
      id: 'e-limit-derivative',
      from: 'n-limit',
      to: 'n-derivative',
      type: 'hard',
      strength: 'must',
      skippable: false,
      note: '导数本身就是「增量比的极限」，极限是它的直接前提。',
      source: 'builtin',
      createdAt: ago(12),
    },
    {
      id: 'e-continuous-derivative',
      from: 'n-continuous',
      to: 'n-derivative',
      type: 'soft',
      strength: 'suggest',
      skippable: true,
      note: '连续是可导的必要条件，但不必先严格掌握；知道「可导必连续」即可。',
      source: 'builtin',
      createdAt: ago(12),
    },
    {
      id: 'e-derivative-integral',
      from: 'n-derivative',
      to: 'n-integral',
      type: 'soft',
      strength: 'suggest',
      skippable: true,
      note: '定积分可以先用面积和极限独立理解；有导数基础会更顺。',
      source: 'builtin',
      createdAt: ago(12),
    },
    {
      id: 'e-integral-ftc',
      from: 'n-integral',
      to: 'n-ftc',
      type: 'hard',
      strength: 'must',
      skippable: false,
      note: '基本定理用定积分来表述，先理解积分再学定理。',
      source: 'builtin',
      createdAt: ago(12),
    },
    {
      id: 'e-derivative-ftc',
      from: 'n-derivative',
      to: 'n-ftc',
      type: 'hard',
      strength: 'must',
      skippable: false,
      note: '定理把定积分与原函数（导数）连接起来。',
      source: 'builtin',
      createdAt: ago(12),
    },

    /* 力学 */
    {
      id: 'e-vector-force-add',
      from: 'n-vector',
      to: 'n-force-add',
      type: 'hard',
      strength: 'must',
      skippable: false,
      note: '力的合成本质是向量加法，先要会表示和分解向量。',
      source: 'builtin',
      createdAt: ago(10),
    },
    {
      id: 'e-force-add-newton2',
      from: 'n-force-add',
      to: 'n-newton2',
      type: 'hard',
      strength: 'must',
      skippable: false,
      note: '牛顿第二定律中的 F 是合力，先用力的合成求出它。',
      source: 'builtin',
      createdAt: ago(10),
    },
    {
      id: 'e-kinematics-newton2',
      from: 'n-kinematics',
      to: 'n-newton2',
      type: 'soft',
      strength: 'suggest',
      skippable: true,
      note: '运动学的加速度概念能帮你理解 F = ma；也可以先学定律再回看运动学。',
      source: 'builtin',
      createdAt: ago(10),
    },
    {
      id: 'e-vector-work',
      from: 'n-vector',
      to: 'n-work',
      type: 'tool',
      strength: 'aware',
      skippable: true,
      note: '功的计算用到向量点积；不了解点积也能先用 W = Fs cos θ 计算。',
      source: 'builtin',
      createdAt: ago(10),
    },
    {
      id: 'e-newton2-work',
      from: 'n-newton2',
      to: 'n-work',
      type: 'hard',
      strength: 'must',
      skippable: false,
      note: '理解力如何改变运动，才能把力与位移的累积效果说清楚。',
      source: 'builtin',
      createdAt: ago(10),
    },

    /* 机器学习 */
    {
      id: 'e-linreg-loss',
      from: 'n-linreg',
      to: 'n-loss',
      type: 'hard',
      strength: 'must',
      skippable: false,
      note: '损失函数就是用来衡量线性回归预测好坏的。',
      source: 'builtin',
      createdAt: ago(7),
    },
    {
      id: 'e-loss-gradient',
      from: 'n-loss',
      to: 'n-gradient',
      type: 'hard',
      strength: 'must',
      skippable: false,
      note: '梯度下降优化的对象就是损失函数。',
      source: 'builtin',
      createdAt: ago(0, 20),
    },
    {
      id: 'e-derivative-gradient',
      from: 'n-derivative',
      to: 'n-gradient',
      type: 'hard',
      strength: 'must',
      skippable: false,
      note: '跨领域链接：梯度下降的「方向」由导数（梯度）给出。',
      source: 'builtin',
      createdAt: ago(0, 20),
    },
    {
      id: 'e-overfit-regularization',
      from: 'n-overfit',
      to: 'n-regularization',
      type: 'hard',
      strength: 'must',
      skippable: false,
      note: '正则化是为了缓解过拟合才被引入的。',
      source: 'builtin',
      createdAt: ago(7),
    },
    {
      id: 'e-linreg-overfit',
      from: 'n-linreg',
      to: 'n-overfit',
      type: 'soft',
      strength: 'suggest',
      skippable: true,
      note: '模型复杂度一高，线性回归也可能过拟合；可以先把过拟合当作延伸话题。',
      source: 'builtin',
      createdAt: ago(7),
    },
    {
      id: 'e-loss-regularization',
      from: 'n-loss',
      to: 'n-regularization',
      type: 'background',
      strength: 'suggest',
      skippable: true,
      note: '正则化就是在损失函数里加惩罚项，知道损失函数后更容易理解。',
      source: 'builtin',
      createdAt: ago(7),
    },
    {
      id: 'e-dataset-overfit',
      from: 'n-dataset',
      to: 'n-overfit',
      type: 'hard',
      strength: 'must',
      skippable: false,
      note: '只有对比训练集与测试集上的表现，才能判断是否过拟合。',
      source: 'builtin',
      createdAt: ago(7),
    },
  ];

  /* ----------------------------- 学习路径 ----------------------------- */
  const paths: LearningPath[] = [
    {
      id: 'p-function-derivative',
      targetId: 'n-derivative',
      title: '从函数到导数',
      kind: 'standard',
      description: '先用极限把「无限靠近」说清楚，再顺势得到导数；这是最稳的一条微积分入门路线。',
      steps: [
        {
          nodeId: 'n-function',
          title: '函数：先看懂输入与输出的对应',
          detail:
            '回顾函数的定义、图像与变化趋势：给一个输入 x，函数给出唯一的输出 y。后面研究极限和导数，其实都是在研究「x 变化时 y 怎么跟着变」。',
        },
        {
          nodeId: 'n-limit',
          title: '极限：把「无限靠近」变成精确语言',
          detail:
            '理解当 x 越来越接近某一点时，f(x) 会稳定地逼近哪个值。极限不关心该点是否取到，只关心靠近过程中的趋势，这是导数的直接地基。',
        },
        {
          nodeId: 'n-derivative',
          title: '导数：从平均变化率到瞬时变化率',
          detail:
            '把函数值增量与自变量增量之比取极限，就得到导数。对照图像理解「切线斜率」，再挑几个具体函数动手求导。',
        },
      ],
      estimatedMinutes: 45,
      recommended: true,
      source: 'builtin',
      createdAt: ago(12),
      updatedAt: ago(12),
    },
    {
      id: 'p-derivative-integral',
      targetId: 'n-ftc',
      title: '从导数到定积分',
      kind: 'standard',
      description: '先有导数与极限的底子，再学定积分，最后用微积分基本定理把两者接起来。',
      steps: [
        {
          nodeId: 'n-derivative',
          title: '导数：确认你会用极限算变化率',
          detail:
            '能说出导数是「增量比的极限」，并会求简单函数的导数，后面理解原函数会轻松很多。',
        },
        {
          nodeId: 'n-integral',
          title: '定积分：用分割求和理解面积',
          detail:
            '把曲边梯形切成许多细长矩形，近似、求和、再让分割无限变细，得到定积分。先建立「积分是面积」的几何直觉。',
        },
        {
          nodeId: 'n-ftc',
          title: '微积分基本定理：让积分变得可算',
          detail:
            '如果 F 的导数是 f，那么 f 的定积分等于 F(b) − F(a)。它把求和问题转化为找原函数，是整门微积分的枢纽。',
        },
      ],
      estimatedMinutes: 40,
      recommended: true,
      source: 'builtin',
      createdAt: ago(12),
      updatedAt: ago(12),
    },
    {
      id: 'p-area-integral',
      targetId: 'n-ftc',
      title: '用面积理解定积分',
      kind: 'alternative',
      description: '暂时绕开导数，直接从面积和极限出发理解定积分，最后再与导数会合。',
      steps: [
        {
          nodeId: 'n-function',
          title: '函数：认识曲线与自变量',
          detail:
            '从函数图像出发，知道曲线 y = f(x) 在区间上是什么样子，为求「曲线下的面积」做准备。',
        },
        {
          nodeId: 'n-integral',
          title: '定积分：把面积拆成细长矩形',
          detail:
            '用分割求和的办法逼近曲边梯形面积：区间越分越细，矩形面积之和越接近真实的面积，其极限就是定积分。',
        },
        {
          nodeId: 'n-ftc',
          title: '微积分基本定理：连接面积与导数',
          detail:
            '虽然这条路线先绕开了导数，但定理会告诉你：面积函数的变化率恰好就是原来的函数 f。两条线索在这里汇合。',
        },
      ],
      estimatedMinutes: 30,
      recommended: false,
      source: 'builtin',
      createdAt: ago(12),
      updatedAt: ago(12),
    },
    {
      id: 'p-function-continuous',
      targetId: 'n-continuous',
      title: '从函数到连续',
      kind: 'standard',
      description: '从函数图像出发，经过极限，最后用「极限值等于函数值」刻画连续。',
      steps: [
        {
          nodeId: 'n-function',
          title: '函数：先会看图像',
          detail: '回顾函数值与自变量的一一对应关系，能看懂图像在一点附近的变化。',
        },
        {
          nodeId: 'n-limit',
          title: '极限：看 x 靠近时 f(x) 趋向哪里',
          detail: '理解「无限靠近」的趋势：讨论极限时不需要 x 真的到达那一点。',
        },
        {
          nodeId: 'n-continuous',
          title: '连续：极限值恰好等于函数值',
          detail:
            '当 x → a 时 f(x) 的极限等于 f(a)，图像在这一点就没有断裂；再对比 |x| 这类连续但不可导的例子。',
        },
      ],
      estimatedMinutes: 30,
      recommended: true,
      source: 'builtin',
      createdAt: ago(12),
      updatedAt: ago(12),
    },
    {
      id: 'p-vector-newton2',
      targetId: 'n-newton2',
      title: '从向量到牛顿第二定律',
      kind: 'standard',
      description: '从向量与力的合成出发，把「力」写成可以计算的量，再自然过渡到 F = ma。',
      steps: [
        {
          nodeId: 'n-vector',
          title: '向量：让「方向」可以参与运算',
          detail: '掌握向量的大小、方向表示与加法，知道位移、速度、力都是向量。',
        },
        {
          nodeId: 'n-force-add',
          title: '力的合成：用平行四边形定则求合力',
          detail:
            '把几个共点力等效成一个合力：平行四边形定则、坐标系分解都可以，关键是方向和大小一起考虑。',
        },
        {
          nodeId: 'n-newton2',
          title: '牛顿第二定律：合力决定加速度',
          detail:
            'F = ma 把合力与加速度定量联系起来。尝试用它求加速度，再结合匀变速直线运动规律算速度和位移。',
        },
      ],
      estimatedMinutes: 40,
      recommended: true,
      source: 'builtin',
      createdAt: ago(10),
      updatedAt: ago(10),
    },
    {
      id: 'p-kinematics-newton2',
      targetId: 'n-newton2',
      title: '从运动学到牛顿第二定律',
      kind: 'alternative',
      description: '从熟悉的运动学公式出发，反向追问「为什么加速度会变」，再补上力的合成。',
      steps: [
        {
          nodeId: 'n-kinematics',
          title: '匀变速直线运动：先会用 a 描述运动',
          detail:
            '回顾 v = v₀ + at 与位移公式，理解加速度 a 表示速度变化的快慢；v–t 图像的斜率就是 a。',
        },
        {
          nodeId: 'n-force-add',
          title: '力的合成：多个力变成一个合力',
          detail:
            '物体往往同时受好几个力，先用平行四边形定则把它们合成一个合力，才能判断加速度的方向和大小。',
        },
        {
          nodeId: 'n-newton2',
          title: '牛顿第二定律：给运动学一个「力」的解释',
          detail:
            '把运动学里的加速度 a 与合力 F 对应起来：a = F/m。从此已知受力可以求运动，已知运动也可以反推受力。',
        },
      ],
      estimatedMinutes: 35,
      recommended: false,
      source: 'builtin',
      createdAt: ago(10),
      updatedAt: ago(10),
    },
    {
      id: 'p-work',
      targetId: 'n-work',
      title: '从力到功',
      kind: 'standard',
      description: '把向量、受力分析和运动连起来，理解「力在空间上的累积效果」。',
      steps: [
        {
          nodeId: 'n-vector',
          title: '向量：方向与大小缺一不可',
          detail: '回顾向量的表示与加法，为用点积计算功做准备。',
        },
        {
          nodeId: 'n-force-add',
          title: '力的合成：先求物体受到的合力',
          detail: '多个力同时作用时，先用平行四边形定则或坐标分解求出合力。',
        },
        {
          nodeId: 'n-newton2',
          title: '牛顿第二定律：力如何改变运动',
          detail: '用 F = ma 把受力与加速度联系起来，知道物体在合力作用下如何运动。',
        },
        {
          nodeId: 'n-work',
          title: '功：力乘以沿力方向的位移',
          detail:
            '用 W = Fs cos θ 计算功，理解力与位移垂直时不做功、反向时做负功，并试着求合力做的总功。',
        },
      ],
      estimatedMinutes: 45,
      recommended: true,
      source: 'builtin',
      createdAt: ago(10),
      updatedAt: ago(10),
    },
    {
      id: 'p-linreg-gradient',
      targetId: 'n-gradient',
      title: '从线性回归到梯度下降',
      kind: 'standard',
      description: '沿着「模型 → 损失 → 优化」的主线，从线性回归一路走到梯度下降。',
      steps: [
        {
          nodeId: 'n-linreg',
          title: '线性回归：用直线拟合数据',
          detail: '理解预测值 ŷ = wx + b 的含义，知道训练的目标是找到合适的 w 与 b。',
        },
        {
          nodeId: 'n-loss',
          title: '损失函数：给「预测得差」一个分数',
          detail:
            '用均方误差把预测值与真实值的差距量化。损失越小，模型拟合得越好；训练就是想办法让损失降下去。',
        },
        {
          nodeId: 'n-gradient',
          title: '梯度下降：沿最陡的下坡方向迭代',
          detail:
            '计算损失对参数的导数（梯度），沿反方向按学习率迈出一步，反复迭代直到损失接近最小。',
        },
      ],
      estimatedMinutes: 45,
      recommended: true,
      source: 'builtin',
      createdAt: ago(7),
      updatedAt: ago(7),
    },
    {
      id: 'p-derivative-gradient',
      targetId: 'n-gradient',
      title: '从导数到梯度下降',
      kind: 'alternative',
      description: '如果你更熟悉微积分，可以先掌握导数，再通过损失函数进入优化。',
      steps: [
        {
          nodeId: 'n-derivative',
          title: '导数：变化率的精确刻画',
          detail:
            '知道导数衡量函数在某点的变化快慢，并会求简单函数的导数——这是理解梯度下降的数学前提。',
        },
        {
          nodeId: 'n-loss',
          title: '损失函数：把优化目标写成一个函数',
          detail:
            '明确损失函数是参数的函数：给一组参数，它返回一个误差值；我们要找的就是让这个值最小的参数。',
        },
        {
          nodeId: 'n-gradient',
          title: '梯度下降：用导数决定往哪走',
          detail:
            '损失对参数的导数告诉我们上升最快的方向，反着走就能下降。学习率决定每次走多远，迭代直到收敛。',
        },
      ],
      estimatedMinutes: 35,
      recommended: false,
      source: 'builtin',
      createdAt: ago(7),
      updatedAt: ago(7),
    },
    {
      id: 'p-overfit',
      targetId: 'n-overfit',
      title: '从线性回归到过拟合',
      kind: 'standard',
      description: '从线性回归模型出发，借助数据划分，看清过拟合的信号与成因。',
      steps: [
        {
          nodeId: 'n-linreg',
          title: '线性回归：从简单模型开始',
          detail:
            '回顾线性回归如何用参数拟合数据，以及模型复杂度如何随着特征或多项式次数增加而上升。',
        },
        {
          nodeId: 'n-dataset',
          title: '训练集与测试集：用两份数据做对比',
          detail: '知道训练集用于拟合、测试集用于评估，两边的误差差距是判断过拟合的重要依据。',
        },
        {
          nodeId: 'n-overfit',
          title: '过拟合：背下训练数据，却不会举一反三',
          detail:
            '训练误差很小、测试误差很大就是过拟合的典型信号。想一想：模型太复杂、数据太少时为什么更容易发生？',
        },
      ],
      estimatedMinutes: 35,
      recommended: true,
      source: 'builtin',
      createdAt: ago(7),
      updatedAt: ago(7),
    },
    {
      id: 'p-linreg-regularization',
      targetId: 'n-regularization',
      title: '从线性回归到正则化',
      kind: 'standard',
      description: '先看清过拟合是什么，再学如何用正则化给模型「减负」。',
      steps: [
        {
          nodeId: 'n-linreg',
          title: '线性回归：先有一个会过拟合的模型',
          detail: '回顾用直线或多项式拟合数据的做法，知道模型复杂度是可以调节的。',
        },
        {
          nodeId: 'n-overfit',
          title: '过拟合：训练集很好，测试集很差',
          detail:
            '认识过拟合的典型信号：模型记住了训练数据里的噪声。用训练集与测试集的误差对比来发现它。',
        },
        {
          nodeId: 'n-regularization',
          title: '正则化：给参数加上「紧箍咒」',
          detail:
            '在损失函数中加入对参数大小的惩罚（如 L2 正则化），限制模型复杂度，在拟合与简单之间取得平衡。',
        },
      ],
      estimatedMinutes: 40,
      recommended: true,
      source: 'builtin',
      createdAt: ago(7),
      updatedAt: ago(7),
    },
    {
      id: 'p-dataset-regularization',
      targetId: 'n-regularization',
      title: '从数据划分到正则化',
      kind: 'alternative',
      description: '从「怎样判断模型是否过拟合」入手，先学数据划分，再进入正则化。',
      steps: [
        {
          nodeId: 'n-dataset',
          title: '训练集与测试集：给模型留一场「期末考试」',
          detail:
            '理解为什么要留出一部分数据不参与训练：测试集上的误差才能反映模型的真实泛化能力。',
        },
        {
          nodeId: 'n-overfit',
          title: '过拟合：先学会识别它',
          detail: '当训练误差很小而测试误差明显更大时，就要警惕过拟合。',
        },
        {
          nodeId: 'n-regularization',
          title: '正则化：限制模型复杂度',
          detail:
            '通过 L2 等惩罚项让参数不要过大，缓解过拟合；同时知道 λ 需要靠验证集来选。',
        },
      ],
      estimatedMinutes: 35,
      recommended: false,
      source: 'builtin',
      createdAt: ago(7),
      updatedAt: ago(7),
    },
  ];

  /* ----------------------------- 通知 ----------------------------- */
  const notifications: AppNotification[] = [
    {
      id: 'n-pending-gradient',
      type: 'pending',
      title: '「梯度下降」正在等待你确认',
      body: '「梯度下降」由演示问答整理而来，同时依赖「损失函数」与「导数」，属于跨领域跳级。确认接受这条前置后，它才会转为正式节点并进入复习计划。',
      createdAt: ago(0, 20),
      read: false,
      link: '/pending',
      dedupeKey: 'pending-n-gradient',
    },
    {
      id: 'n-welcome',
      type: 'system',
      title: '欢迎来到图式生长 EquilibraGrow',
      body: '这里已经为你准备好微积分、力学与机器学习三块示例知识。可以先从「今日待复习」开始，或者去「提问」页体验演示模式：提一个问题，把它整理成自己的知识网络。',
      createdAt: ago(13),
      read: false,
      dedupeKey: 'welcome',
    },
  ];

  return {
    schemaVersion: 1,
    profile: {
      name: '学习者',
      createdAt: ago(13),
    },
    domains,
    nodes,
    edges,
    paths,
    drafts: [],
    qaSessions: [],
    learningProcesses: [],
    notifications,
    corrections: [],
    reviewLogs: [],
    createdAt: ago(13),
    updatedAt: base.toISOString(),
  };
}
