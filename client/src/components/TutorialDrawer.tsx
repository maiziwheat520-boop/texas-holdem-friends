import { BookOpen, X } from 'lucide-react';

interface TutorialDrawerProps {
  open: boolean;
  onClose: () => void;
}

const LESSONS = [
  {
    title: '1. 位置就是力量（Position）',
    tag: '翻前核心',
    body: [
      '行动越靠后，你掌握的对手信息越多。BTN（庄家位）和 CO（关煞位）在翻后永远最后行动，是全桌最赚钱的位置。',
      '早位（UTG/MP）只玩前 15%~20% 的强牌（大对子、AK/AQ、同花大高张）；后位（CO/BTN）可以放宽范围偷盲。',
    ],
  },
  {
    title: '2. 2-4 法则与底池赔率（Pot Odds）',
    tag: '数学决策',
    body: [
      '快速估算听牌胜率：翻牌圈（还有2张牌）≈ Outs × 4%；转牌圈（还有1张牌）≈ Outs × 2%。例如同花听牌有 9 张 Outs，翻牌圈约 36% 胜率。',
      '跟注门槛 = 跟注额 ÷ (当前底池 + 跟注额)。如果估算胜率 > 跟注门槛，长期就是 +EV 盈利跟注！',
    ],
  },
  {
    title: '3. 下注目的只有两个：价值或诈唬',
    tag: '翻后思路',
    body: [
      '价值下注（Value Bet）：你有强牌，希望比你弱的牌跟注（一般下 1/2 到 2/3 底池）。',
      '半诈唬（Semi-Bluff）：手里有同花/顺子听牌时主动下注，既可能直接逼退对手，被跟注也还有机会击中反超。',
    ],
  },
  {
    title: '4. 新手最常犯的 3 个错误',
    tag: '避坑指南',
    body: [
      '① 玩太多垃圾牌（如 K4o、J6o），翻后击中弱对子却被更大踢脚压制。',
      '② 面对明显赔率不足的大下注硬追听牌。',
      '③ 不分位置和筹码深度，拿顶对弱踢脚打光全部 100BB。',
    ],
  },
];

export function TutorialDrawer({ open, onClose }: TutorialDrawerProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm">
      <div className="w-full max-w-md h-full bg-slate-900 border-l border-slate-700 p-5 overflow-y-auto shadow-2xl">
        <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-800">
          <div className="flex items-center gap-2 text-lg font-bold text-white">
            <BookOpen className="w-5 h-5 text-emerald-400" />
            <span>德州实战核心教程</span>
          </div>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-4">
          {LESSONS.map((lesson) => (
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
          ))}
        </div>

        <button
          onClick={onClose}
          className="mt-5 w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm"
        >
          回到牌桌继续练习
        </button>
      </div>
    </div>
  );
}
