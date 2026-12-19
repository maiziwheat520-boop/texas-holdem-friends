import { useState } from 'react';
import { BookOpen, Calculator, Grid3X3, X } from 'lucide-react';

interface TutorialDrawerProps {
  open: boolean;
  onClose: () => void;
}

const TABS = [
  { id: 'ranges', label: '范围表', icon: Grid3X3 },
  { id: 'lessons', label: '核心教程', icon: BookOpen },
  { id: 'odds', label: '概率与术语', icon: Calculator },
] as const;

const RANKS = ['A', 'K', 'Q', 'J', 'T', '9', '8', '7', '6', '5', '4', '3', '2'];
const HANDS = RANKS.flatMap((rowRank, row) =>
  RANKS.map((colRank, col) => {
    if (row === col) return rowRank + colRank;
    return row < col ? rowRank + colRank + 's' : colRank + rowRank + 'o';
  }),
);

const TIERS = {
  premium: { label: '强牌开池', color: 'bg-amber-300 text-slate-950', action: '加注开池，面对宽范围加注可考虑价值 3-Bet。' },
  open: { label: '标准开池', color: 'bg-emerald-300 text-slate-950', action: '前面都弃牌时，正常加注开池。' },
  mixed: { label: '混合开池', color: 'bg-sky-200 text-slate-950', action: '后面的人常弃牌时可偷盲，常被再加注时收紧。' },
  fold: { label: '常规弃牌', color: 'bg-slate-800 text-slate-100', action: '通常直接弃牌，等更好的机会。' },
};
type Tier = keyof typeof TIERS;

// 按范围从紧到宽排列。上一级的混合牌在下一级全部转为标准开池。
function widenRange(previous: ReadonlySet<string>, extra: string) {
  return new Set([...previous, ...extra.split(' ')]);
}

const utg = new Set(
  'AA KK QQ JJ TT 99 88 77 66 55 AKs AQs AJs ATs A9s A5s A4s KQs KJs KTs K9s QJs QTs Q9s JTs J9s T9s 98s AKo AQo AJo KQo'.split(' '),
);
const utgMix = '44 A8s A7s A6s A3s A2s T8s 87s 76s';
const mp = widenRange(utg, utgMix + ' ATo KJo QJo');
const mpMix = '33 22 K8s K7s 97s 65s';
const co = widenRange(mp, mpMix + ' A9o A8o KTo QTo JTo K6s K5s K4s Q8s J8s T7s 86s 54s');
const coMix = 'A7o K3s K2s Q7s 75s 64s';
const sb = widenRange(co, coMix + ' A6o A5o A4o A3o A2o K9o Q9o J9o Q6s Q5s J7s 96s 85s 74s 53s');
const sbMix = 'K8o T9o Q4s J6s';
const btn = widenRange(sb, sbMix);
const btnMix = '98o K7o Q8o J8o';

const premium = new Set('AA KK QQ JJ AKs AQs AKo'.split(' '));
const latePremium = widenRange(premium, 'TT AJs KQs');

function makeRange(open: Set<string>, mixedHands: string, strong: Set<string>) {
  const mixed = new Set(mixedHands.split(' '));
  let combos = 0;
  const tiers = HANDS.map((hand): Tier => {
    const weight = hand.length === 2 ? 6 : hand.endsWith('s') ? 4 : 12;
    if (open.has(hand)) {
      combos += weight;
      return strong.has(hand) ? 'premium' : 'open';
    }
    if (mixed.has(hand)) {
      combos += weight / 2;
      return 'mixed';
    }
    return 'fold';
  });
  return { tiers, percent: Math.round((combos / 1326) * 100) };
}

const POSITIONS = [
  { id: 'UTG', name: '枪口', tip: '身后玩家最多，优先开强高张和中大对子。', ...makeRange(utg, utgMix, premium) },
  { id: 'MP', name: '中位', tip: '可多开一些同花牌，留意后位再加注。', ...makeRange(mp, mpMix, premium) },
  { id: 'CO', name: '关煞', tip: '庄位偏紧时，可多用同花牌偷盲。', ...makeRange(co, coMix, latePremium) },
  { id: 'BTN', name: '庄位', tip: '翻后最后行动，两盲偏紧时可积极偷盲。', ...makeRange(btn, btnMix, latePremium) },
  { id: 'SB', name: '小盲', tip: '只剩大盲，但翻后先行动，比庄位略收紧。', ...makeRange(sb, sbMix, latePremium) },
];

function describeHand(hand: string) {
  const high = RANKS.indexOf(hand[0]);
  const low = RANKS.indexOf(hand[1]);
  if (high === low) {
    return high <= 4
      ? '大口袋对。翻牌出现更高牌或多张连牌时，重新评估一对的强度。'
      : '中小口袋对。想靠暗三赢大池，要先看双方还剩多少筹码。';
  }
  const suited = hand.endsWith('s');
  const suit = suited ? '同花' : '杂色';
  if (low <= 4) return suit + '大高张。容易击中强顶对，没中牌时别只凭高牌硬跟。';
  if (high === 0) {
    return suited
      ? '同花 Ax。有机会做成最大同花，单中一张 A 时小心踢脚落后。'
      : '杂色 Ax。中 A 也可能输给更大的踢脚，别轻易打大池。';
  }
  if (low === high + 1) {
    return suited
      ? '同花连张。能听顺也能听花，追牌前先算跟注成本。'
      : '杂色连张。主要靠顺子潜力，击中弱对时尽量控池。';
  }
  if (low === high + 2) return suit + '隔张。组成顺子的路径比连张少，别高估卡顺的胜率。';
  return suited
    ? '同花散牌。做成小同花也可能输给更大的同花，尤其要小心多人池。'
    : '杂色散牌。点数相隔较远，难成顺子，单对也容易被压制。';
}

const ARROW_STEPS: Record<string, number> = {
  ArrowUp: -RANKS.length,
  ArrowDown: RANKS.length,
  ArrowLeft: -1,
  ArrowRight: 1,
};

function RangeChart() {
  const [position, setPosition] = useState(POSITIONS[0]);
  const [selected, setSelected] = useState(HANDS.indexOf('AKs'));
  const hand = HANDS[selected];
  const tier = TIERS[position.tiers[selected]];

  return (
    <section className="space-y-2.5 text-xs text-slate-200">
      <div className="flex items-center justify-between">
        <h3 className="font-bold text-sm text-white">翻前开池范围</h3>
        <span className="text-xs text-slate-200">6–9 人桌 · 100BB · 前面都弃牌</span>
      </div>
      <div className="grid grid-cols-5 gap-1" role="group" aria-label="选择位置">
        {POSITIONS.map((seat) => (
          <button
            type="button"
            key={seat.id}
            aria-pressed={position === seat}
            onClick={() => setPosition(seat)}
            className={`rounded-lg border py-1.5 leading-tight transition-colors ${
              position === seat
                ? 'border-emerald-400 bg-emerald-950 text-emerald-300'
                : 'border-slate-700 bg-slate-800 hover:border-slate-500'
            }`}
          >
            <span className="block font-bold">{seat.id}</span>
            <span className="text-xs">{seat.name} {seat.percent}%</span>
          </button>
        ))}
      </div>
      <p className="leading-relaxed">
        <strong className="text-emerald-300">{position.id} 约开 {position.percent}%</strong>
        <span className="ml-2">{position.tip}</span>
      </p>
      <div className="flex flex-wrap justify-between gap-1 text-xs">
        {Object.values(TIERS).map(({ label, color }) => (
          <span key={label} className="flex items-center gap-1">
            <span className={`h-2.5 w-2.5 rounded-sm ${color}`} />
            {label}
          </span>
        ))}
      </div>
      <p className="text-center text-xs text-emerald-200 min-[480px]:hidden">左右滑动查看完整矩阵</p>
      <div className="overflow-x-auto pb-1">
        <div
          role="group"
          aria-label="起手牌，使用方向键切换"
          className="grid w-full min-w-[440px] grid-cols-[repeat(13,minmax(0,1fr))] gap-px sm:gap-0.5"
        >
          {HANDS.map((code, index) => {
            const { color, label } = TIERS[position.tiers[index]];
            return (
              <button
                type="button"
                key={code}
                aria-label={`${code}，${label}`}
                aria-pressed={selected === index}
                tabIndex={selected === index ? 0 : -1}
                onClick={() => setSelected(index)}
                onKeyDown={(event) => {
                  const step = ARROW_STEPS[event.key];
                  if (!step) return;
                  event.preventDefault();
                  const next = index + step;
                  const target = event.currentTarget.parentElement?.children[next];
                  if (target instanceof HTMLButtonElement) {
                    setSelected(next);
                    target.focus();
                  }
                }}
                className={`aspect-square w-full min-w-0 rounded-[3px] text-[11px] sm:text-xs leading-none font-semibold ${color} ${
                  selected === index ? 'ring-2 ring-inset ring-white outline outline-1 outline-slate-950 z-10' : 'hover:brightness-125'
                }`}
              >
                {code}
              </button>
            );
          })}
        </div>
      </div>
      <div aria-live="polite" className="rounded-xl border border-slate-700 bg-slate-800/70 p-3 space-y-1.5 leading-relaxed">
        <div className="flex items-center gap-2">
          <strong className="text-base text-white">{hand}</strong>
          <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${tier.color}`}>{tier.label}</span>
          <span className="ml-auto text-slate-200">{position.id} · {position.name}</span>
        </div>
        <p className="text-slate-100">{tier.action}</p>
        <p>{describeHand(hand)}</p>
      </div>
      <p className="text-xs leading-relaxed text-slate-200">
        点格子查建议。T 代表 10，s 同花，o 杂色，对角线是口袋对。开池率按组合数估算，混合牌按一半频率计入。已有加注时需另作判断。
      </p>
    </section>
  );
}

const LESSONS = [
  {
    title: '1. 位置就是力量（Position）',
    tag: '翻前核心',
    body: [
      '翻后越晚行动，能看到的对手动作越多。庄位（BTN）最后行动，关煞位（CO）要等庄位弃牌才有这个优势。',
      '枪口位身后还有多人，开池要紧。轮到庄位还没人入池时，可以放宽范围偷盲。',
    ],
  },
  {
    title: '2. 翻前行动原则：Open、3-Bet 与隔离',
    tag: '翻前核心',
    body: [
      '前面都弃牌时，率先加注叫 Open。常规桌可从加到 2–2.5BB 练起，小盲位可加到 3BB。',
      '有人开池后再加注叫 3-Bet。先用强牌争取价值，对手开池越紧，你的价值范围也要越紧。',
      '有人只跟大盲时，可用领先其范围的牌加注隔离，争取单挑。跟入的人越多，通常要加得越大。',
    ],
  },
  {
    title: '3. 筹码深度、SPR 与短码 Push/Fold',
    tag: '筹码管理',
    body: [
      '单挑时，双方筹码较少的那一份是有效筹码。筹码深时，小对子、同花连张击中强牌才有机会赢大池。',
      '翻牌时底池 20BB，有效后手 30BB，SPR 就是 1.5。比值越低，安全牌面上的超对越能承受重注。',
      '锦标赛只剩约 10BB 时，先评估直接全下（Push）或弃牌（Fold）。结合位置、前注和奖金压力，别照搬深筹码表。',
    ],
  },
  {
    title: '4. 翻后牌力分层：超对、顶对、中对与底对',
    tag: '牌力判断',
    body: [
      '翻牌 Q-8-3 时，KK 是超对，AQ 是顶对，A8 是中对，A3 是底对。顶对还要比踢脚，AQ 领先 KQ。',
      '超对、强顶对可向弱对收取价值。中对、底对多控池，遇到连续大注时重新评估。',
      '公共牌自己成对时，人人都能用这对。先找出自己的最佳五张牌，再判断手牌有没有带来优势。',
    ],
  },
  {
    title: '5. 牌面结构与持续下注（C-Bet）尺度',
    tag: '翻后思路',
    body: [
      '你翻前加注，只有大盲跟注。翻牌 K-7-2 三种花色，听牌少，可常用 1/3 池小注。',
      '翻牌 J-10-8 带两张同花，顺子和听牌都多。可多过牌，强牌要向听牌收费时可下约 2/3 池。',
      '多人底池更容易有人击中，减少拿空气牌持续下注的次数。',
    ],
  },
  {
    title: '6. 诈唬与半诈唬：什么时候该偷池',
    tag: '进阶技巧',
    body: [
      '先问自己，哪些比我强的牌会弃掉？对手爱跟到底或池里还有多人时，少做纯诈唬。',
      '拿同花听牌或两头顺听牌下注是常见的半诈唬。对手弃牌能直接赢，被跟注还有机会反超。',
      '河牌已没有补牌机会。纯诈唬下注半池，忽略抽水时要让对手弃牌超过 1/3 才能盈利。',
    ],
  },
  {
    title: '7. 听牌赔率与隐含赔率怎么权衡',
    tag: '数学基础',
    body: [
      '原池 100，对手下 50。跟 50 后总池为 200，跟注需要 50 ÷ 200 = 25% 的胜率。',
      '翻牌听花有 9 张补牌，转牌击中约 19%。只有能看到河牌且不用再付钱时，才适合用两张合计约 35% 来比较。',
      '直接赔率不够时，估算击中后对手还肯付多少。对手剩得少，或你成牌仍可能输，就别高估隐含赔率。',
    ],
  },
  {
    title: '8. 新手最常犯的 4 个致命错误',
    tag: '避坑指南',
    body: [
      '① 用 K4o 硬跟早位加注，中 K 也常输踢脚。② 轮到自己就自动跟注，没看身后还有谁能再加注。',
      '③ 赔率不够还追卡顺，把下一张的机会算成两张。④ 公共牌已有四张同花或四连张，还拿普通两对打光 100BB。',
    ],
  },
];

const GLOSSARY = [
  ['VPIP（入池率）', '每 100 手里，你有多少手在翻前主动投入筹码，强制交盲注不算。'],
  ['PFR（翻前加注率）', '每 100 手里，你有多少手在翻前至少加注过一次。'],
  ['3-Bet / 4-Bet', '翻前有人开池后再加注叫 3-Bet，接着再加一次就是 4-Bet。'],
  ['C-Bet（持续下注）', '翻前最后加注的人在翻牌圈率先下注，就是持续下注。'],
  ['SPR（筹码底池比）', '用本轮开始时的有效剩余筹码除以底池，就知道后手还能下几个满池。'],
  ['IP / OOP（有利/不利位置）', '翻后你比对手晚行动是 IP，得先行动就是 OOP。'],
  ['EV（期望收益）', '同样的局面重复很多次，你每次决策平均能赢或输多少筹码。'],
  ['隐含赔率（Implied Odds）', '算跟注值不值时，把成牌后有望从对手那里多赢的筹码也算进去。'],
  ['阻断牌（Blocker）', '你拿着一张 A，对手能拿到 AA 的组合就从 6 种减到 3 种。'],
  ['控池（Pot Control）', '手牌有摊牌价值但不想打大池时，用过牌或小注控制底池大小。'],
];

const PREFLOP_ODDS = [
  { item: '拿到任意口袋对子（22~AA）', prob: '5.9%（约 17 手 1 次）' },
  { item: '拿到顶级对子（AA / KK / QQ）', prob: '1.4%（约 74 手 1 次）' },
  { item: '拿到 AK（同花或非同花）', prob: '1.2%（约 83 手 1 次）' },
  { item: '拿到两张同花色起手牌', prob: '23.5%（约 4 手 1 次）' },
  { item: '非对子在翻牌配中至少一张底牌', prob: '32.4%（约 3 次中 1 次）' },
  { item: '口袋对子在翻牌中暗三或更强（同点数补牌）', prob: '11.8%（约 8.5 次中 1 次）' },
];

const DRAW_ODDS = [
  { draw: '卡顺听牌（4 Outs）', turn: '8.5%', river: '16.5%' },
  { draw: '两头顺听牌（8 Outs）', turn: '17.0%', river: '31.5%' },
  { draw: '同花听牌（9 Outs）', turn: '19.1%', river: '35.0%' },
  { draw: '同花 + 卡顺（12 Outs）', turn: '25.5%', river: '45.0%' },
  { draw: '同花 + 两头顺（15 Outs）', turn: '31.9%', river: '54.1%' },
];

const POT_ODDS = [
  { bet: '1/3 底池', need: '20%', note: '胜率达 20% 即保本' },
  { bet: '1/2 底池', need: '25%', note: '仅看一张，听花也不够' },
  { bet: '2/3 底池', need: '28.6%', note: '卡顺听牌赔率不足' },
  { bet: '1x 满池', need: '33.3%', note: '两头顺看两张仍不足' },
  { bet: '2x 超池', need: '40.0%', note: '普通听花看两张也不够' },
];

export function TutorialDrawer({ open, onClose }: TutorialDrawerProps) {
  if (!open) return null;
  return <TutorialContent onClose={onClose} />;
}

function TutorialContent({ onClose }: Pick<TutorialDrawerProps, 'onClose'>) {
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('ranges');

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm">
      <div className="w-full min-w-0 max-w-lg h-full bg-slate-900 border-l border-slate-700 p-3 sm:p-5 shadow-2xl flex flex-col">
        <div className="flex items-center justify-between mb-2 pb-2 border-b border-slate-800">
          <h2 className="flex items-center gap-2 text-base sm:text-lg font-bold text-white">
            <BookOpen className="w-5 h-5 text-emerald-400" />
            德州实战教程 &amp; 范围表
          </h2>
          <button type="button" aria-label="关闭教程" onClick={onClose} className="p-2 text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div role="group" aria-label="教程分类" className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-950 border border-slate-800 mb-3 shrink-0">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              type="button"
              key={id}
              aria-pressed={tab === id}
              onClick={() => setTab(id)}
              className={`py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition-colors ${
                tab === id ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
        </div>

        <div key={tab} className="flex-1 min-h-0 space-y-4 overflow-y-auto overscroll-contain pr-0.5">
          {tab === 'ranges' ? (
            <RangeChart />
          ) : tab === 'lessons' ? (
            LESSONS.map((lesson) => (
              <div
                key={lesson.title}
                className="rounded-xl bg-slate-800/70 border border-slate-700/80 p-4 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-bold text-emerald-300 text-sm">{lesson.title}</h3>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-700/60 shrink-0">
                    {lesson.tag}
                  </span>
                </div>
                {lesson.body.map((p, idx) => (
                  <p key={idx} className="text-xs text-slate-300 leading-relaxed">
                    {p}
                  </p>
                ))}
              </div>
            ))
          ) : (
            <>
              <div className="rounded-xl bg-slate-800/70 border border-slate-700/80 p-3.5 space-y-2">
                <h3 className="font-bold text-emerald-300 text-xs">1. 2-4 法则听牌成牌概率</h3>
                <p className="text-[11px] text-slate-400">
                  补牌数（Outs）× 2% 估算下一张命中率，× 4% 估算翻牌到河牌的命中率。补牌越多，速算误差越大。
                </p>
                <table className="w-full text-xs text-left">
                  <thead className="text-slate-400 border-b border-slate-700">
                    <tr>
                      <th className="py-1.5">听牌类型</th>
                      <th className="py-1.5 text-right">翻牌到转牌</th>
                      <th className="py-1.5 text-right">翻牌到河牌</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-700/60 text-slate-200">
                    {DRAW_ODDS.map((r) => (
                      <tr key={r.draw}>
                        <td className="py-1.5">{r.draw}</td>
                        <td className="py-1.5 text-right text-sky-300">{r.turn}</td>
                        <td className="py-1.5 text-right font-semibold text-emerald-300">{r.river}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="rounded-xl bg-slate-800/70 border border-slate-700/80 p-3.5 space-y-2">
                <h3 className="font-bold text-amber-300 text-xs">2. 底池赔率跟注门槛表</h3>
                <p className="text-[11px] text-slate-400">
                  所需胜率 = 跟注额 ÷ 跟注后总池。假设单挑、无抽水且无需再付钱，听牌命中率不一定等于胜率。
                </p>
                <table className="w-full text-xs text-left">
                  <thead className="text-slate-400 border-b border-slate-700">
                    <tr>
                      <th className="py-1.5">对手下注</th>
                      <th className="py-1.5 text-right">所需胜率</th>
                      <th className="py-1.5 pl-3">实战参考</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-700/60 text-slate-200">
                    {POT_ODDS.map((r) => (
                      <tr key={r.bet}>
                        <td className="py-1.5 font-medium">{r.bet}</td>
                        <td className="py-1.5 text-right font-bold text-amber-300">{r.need}</td>
                        <td className="py-1.5 pl-3 text-[11px] text-slate-400">{r.note}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="rounded-xl bg-slate-800/70 border border-slate-700/80 p-3.5 space-y-2">
                <h3 className="font-bold text-sky-300 text-xs">3. 常见发牌与击中概率</h3>
                <div className="divide-y divide-slate-700/60 text-xs">
                  {PREFLOP_ODDS.map((r) => (
                    <div key={r.item} className="py-1.5 flex items-center justify-between gap-2">
                      <span className="text-slate-300">{r.item}</span>
                      <span className="text-sky-300 font-medium shrink-0">{r.prob}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-xl bg-slate-800/70 border border-slate-700/80 p-3.5 space-y-2">
                <h3 className="font-bold text-emerald-300 text-xs">4. 德州高频术语速查</h3>
                <dl className="divide-y divide-slate-700/60 text-xs">
                  {GLOSSARY.map(([term, meaning]) => (
                    <div key={term} className="py-2 space-y-1">
                      <dt className="font-semibold text-slate-100">{term}</dt>
                      <dd className="leading-relaxed text-slate-300">{meaning}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={onClose}
          className="mt-4 w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm shrink-0"
        >
          回到牌桌继续练习
        </button>
      </div>
    </div>
  );
}
