import { useState } from 'react';
import { BookOpen, Calculator, X } from 'lucide-react';

interface TutorialDrawerProps {
  open: boolean;
  onClose: () => void;
}

const LESSONS = [
  {
    title: '1. 位置就是力量（Position）',
    tag: '翻前核心',
    body: [
      '行动越靠后，掌握的信息越多。BTN（庄家位）和 CO（关煞位）翻后永远后行动，是全桌最容易盈利的位置。',
      '早位（UTG/MP）收紧范围（只打大对子、AK/AQ、同花大高张）；后位（CO/BTN）可适当放宽范围加注偷盲。',
    ],
  },
  {
    title: '2. 筹码深度与 Push/Fold',
    tag: '筹码管理',
    body: [
      '深筹码（≥80BB）可玩小对子、同花连张博隐含赔率；短码（≤14BB）不要平跟消耗筹码，拿好牌直接全下（Push）或弃牌（Fold）。',
      '翻后 SPR（剩余筹码÷对手下注前的底池）≤ 1.3 时，安全牌面上的强顶对、超对、真两对及以上更容易打光。底对和其他弱对仍应控池，面对重注通常弃牌。',
    ],
  },
  {
    title: '3. 下注目的与牌面结构',
    tag: '翻后思路',
    body: [
      '干燥牌面（如 K-7-2 彩虹）可做 1/3 池高频持续下注；湿润牌面（3 张同花/连牌）注意用 2/3 池保护强牌，也别拿弱单对硬接重注。',
      '切记区分“公共牌白送的公对/公两对”与自己手牌击中的牌型，避免空气牌误打价值。',
    ],
  },
  {
    title: '4. 新手最常犯的 3 个错误',
    tag: '避坑指南',
    body: [
      '① 拿垃圾牌（如 K4o、J6o）硬跟翻前加注，翻后易被大踢脚压制。',
      '② 面对赔率不足的大注硬追听牌。',
      '③ 忽略 4 张同花 / 4 张连顺危险面，拿普通两对或单对打光 100BB。',
    ],
  },
];

const PREFLOP_ODDS = [
  { item: '拿到任意口袋对子（22~AA）', prob: '5.9%（约 17 手 1 次）' },
  { item: '拿到顶级对子（AA / KK / QQ）', prob: '1.4%（约 74 手 1 次）' },
  { item: '拿到 AK（同花或非同花）', prob: '1.2%（约 83 手 1 次）' },
  { item: '拿到两张同花色起手牌', prob: '23.5%（约 4 手 1 次）' },
  { item: '非对子起手在翻牌中至少一对', prob: '32.4%（约 3 次中 1 次）' },
  { item: '口袋对子在翻牌击中暗三（Set）', prob: '11.8%（约 8.5 次中 1 次）' },
];

const DRAW_ODDS = [
  { draw: '卡顺听牌（4 Outs）', turn: '8.5%', river: '16.5%' },
  { draw: '两头顺听牌（8 Outs）', turn: '17.0%', river: '31.5%' },
  { draw: '同花听牌（9 Outs）', turn: '19.1%', river: '35.0%' },
  { draw: '同花 + 卡顺（12 Outs）', turn: '25.5%', river: '45.0%' },
  { draw: '同花 + 两头顺（15 Outs）', turn: '31.9%', river: '54.1%' },
];

const POT_ODDS = [
  { bet: '1/3 底池', need: '20%', note: '25% 胜率以上即可跟注' },
  { bet: '1/2 底池', need: '25%', note: '同花/两头顺翻牌圈都划算' },
  { bet: '2/3 底池', need: '28.6%', note: '卡顺听牌赔率不足' },
  { bet: '1x 满池', need: '33.3%', note: '单张转牌圈同花听牌也不够' },
  { bet: '2x 超池', need: '40.0%', note: '通常需成牌或超级组合听牌' },
];

export function TutorialDrawer({ open, onClose }: TutorialDrawerProps) {
  const [tab, setTab] = useState<'lessons' | 'odds'>('lessons');

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm">
      <div className="w-full max-w-md h-full bg-slate-900 border-l border-slate-700 p-5 overflow-y-auto shadow-2xl flex flex-col">
        <div className="flex items-center justify-between mb-3 pb-3 border-b border-slate-800">
          <div className="flex items-center gap-2 text-lg font-bold text-white">
            <BookOpen className="w-5 h-5 text-emerald-400" />
            <span>德州实战教程 & 概率表</span>
          </div>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-950 border border-slate-800 mb-4 shrink-0">
          <button
            onClick={() => setTab('lessons')}
            className={`py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
              tab === 'lessons' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>核心教程</span>
          </button>
          <button
            onClick={() => setTab('odds')}
            className={`py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
              tab === 'odds' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Calculator className="w-3.5 h-3.5" />
            <span>常见概率表</span>
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto pr-0.5">
          {tab === 'lessons' ? (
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
                  速算：转牌还有 1 张 ≈ Outs × 2%；翻牌还有 2 张 ≈ Outs × 4%
                </p>
                <table className="w-full text-xs text-left">
                  <thead className="text-slate-400 border-b border-slate-700">
                    <tr>
                      <th className="py-1.5">听牌类型</th>
                      <th className="py-1.5 text-right">转/河单张</th>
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
            </>
          )}
        </div>

        <button
          onClick={onClose}
          className="mt-4 w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm shrink-0"
        >
          回到牌桌继续练习
        </button>
      </div>
    </div>
  );
}
