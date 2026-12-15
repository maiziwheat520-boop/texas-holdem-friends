import { useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardCheck, RotateCcw, Trophy, X } from 'lucide-react';
import type { ActionFeedback } from '@texas/shared';

export interface SessionDecisionItem {
  handId: number;
  street: string;
  feedback: ActionFeedback;
}

export interface PracticeLifetimeStats {
  sessions: number;
  hands: number;
  good: number;
  mistake: number;
  totalNet: number;
}

interface SessionReviewModalProps {
  open: boolean;
  isCleared: boolean;
  isBusted: boolean;
  handCount: number;
  netChips: number;
  decisions: SessionDecisionItem[];
  lifetimeStats?: PracticeLifetimeStats;
  onClose: () => void;
  onRestart: () => void;
}

export function SessionReviewModal({
  open,
  isCleared,
  isBusted,
  handCount,
  netChips,
  decisions,
  lifetimeStats,
  onClose,
  onRestart,
}: SessionReviewModalProps) {
  const [filter, setFilter] = useState<'mistakes' | 'all'>('mistakes');

  if (!open) return null;

  const goodCount = decisions.filter((d) => d.feedback.grade === 'good').length;
  const mistakeCount = decisions.filter((d) => d.feedback.grade === 'mistake').length;
  const totalCount = decisions.length;
  const accuracy = totalCount > 0 ? Math.round(((totalCount - mistakeCount) / totalCount) * 100) : 100;

  const gradeRank =
    accuracy >= 90 ? 'S' : accuracy >= 78 ? 'A' : accuracy >= 62 ? 'B' : 'C';

  const displayed =
    filter === 'mistakes'
      ? decisions.filter((d) => d.feedback.grade === 'mistake')
      : decisions;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg rounded-2xl bg-slate-900 border border-slate-700 p-5 shadow-2xl flex flex-col max-h-[88dvh]">
        {/* Header */}
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2 text-lg font-bold text-white">
            {isCleared ? (
              <Trophy className="w-5 h-5 text-amber-400" />
            ) : (
              <ClipboardCheck className="w-5 h-5 text-emerald-400" />
            )}
            <span>
              {isCleared
                ? '对局结束 · 恭喜清台！'
                : isBusted
                ? '对局结束 · 筹码归零'
                : '本场对局复盘'}
            </span>
          </div>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Summary KPIs */}
        <div className="grid grid-cols-4 gap-2 mb-4 text-center">
          <div className="rounded-xl bg-slate-800/80 border border-slate-700 p-2.5">
            <div className="text-[11px] text-slate-400">综合评级</div>
            <div className="text-xl font-black text-amber-300">{gradeRank}</div>
          </div>
          <div className="rounded-xl bg-slate-800/80 border border-slate-700 p-2.5">
            <div className="text-[11px] text-slate-400">共打手数</div>
            <div className="text-lg font-bold text-white">{handCount}</div>
          </div>
          <div className="rounded-xl bg-slate-800/80 border border-slate-700 p-2.5">
            <div className="text-[11px] text-slate-400">决策准确率</div>
            <div className="text-lg font-bold text-emerald-400">{accuracy}%</div>
          </div>
          <div className="rounded-xl bg-slate-800/80 border border-slate-700 p-2.5">
            <div className="text-[11px] text-slate-400">净盈亏</div>
            <div
              className={`text-lg font-bold ${
                netChips > 0 ? 'text-emerald-400' : netChips < 0 ? 'text-rose-400' : 'text-slate-300'
              }`}
            >
              {netChips > 0 ? `+${netChips}` : netChips}
            </div>
          </div>
        </div>

        {/* Filter Tabs */}
        <div className="flex items-center justify-between mb-2">
          <div className="flex gap-1.5">
            <button
              onClick={() => setFilter('mistakes')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                filter === 'mistakes'
                  ? 'bg-rose-600 text-white'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-750'
              }`}
            >
              仅看失误 ({mistakeCount})
            </button>
            <button
              onClick={() => setFilter('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                filter === 'all'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-750'
              }`}
            >
              全部决策 ({totalCount})
            </button>
          </div>
          <span className="text-xs text-slate-400">+EV {goodCount} · 失误 {mistakeCount}</span>
        </div>

        {/* Decision List */}
        <div className="flex-1 overflow-y-auto space-y-2 pr-1">
          {displayed.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-400">
              {filter === 'mistakes'
                ? '本场暂无明显失误决策，打得非常稳健！'
                : '本场尚未记录到决策。'}
            </div>
          ) : (
            displayed.map((item, idx) => (
              <div
                key={idx}
                className={`p-3 rounded-xl border text-xs space-y-1 ${
                  item.feedback.grade === 'good'
                    ? 'bg-emerald-950/45 border-emerald-800/60 text-emerald-200'
                    : item.feedback.grade === 'mistake'
                    ? 'bg-rose-950/45 border-rose-800/60 text-rose-200'
                    : 'bg-slate-800/70 border-slate-700 text-slate-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2 font-bold">
                  <span className="flex items-center gap-1.5">
                    {item.feedback.grade === 'mistake' ? (
                      <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
                    )}
                    <span>
                      第 {item.handId} 手 [{item.street}] · {item.feedback.title}
                    </span>
                  </span>
                  <span className="shrink-0 text-[11px] opacity-90">
                    你选: {item.feedback.yourActionLabel} / 推荐: {item.feedback.recommendedActionLabel}
                  </span>
                </div>
                {item.feedback.mathSummary && (
                  <div className="text-[11px] opacity-75">{item.feedback.mathSummary}</div>
                )}
                {item.feedback.explanation && (
                  <div className="opacity-90 leading-relaxed">{item.feedback.explanation}</div>
                )}
              </div>
            ))
          )}
        </div>

        {/* Lifetime Stats */}
        {lifetimeStats && lifetimeStats.sessions > 0 && (
          <div className="mt-3 px-3 py-2 rounded-xl bg-slate-950/80 border border-slate-800 text-[11px] text-slate-400 flex items-center justify-between">
            <span>
              历史累计：<strong className="text-slate-200">{lifetimeStats.sessions}</strong> 场 ·{' '}
              <strong className="text-slate-200">{lifetimeStats.hands}</strong> 手
            </span>
            <span>
              总盈亏{' '}
              <strong
                className={
                  lifetimeStats.totalNet >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }
              >
                {lifetimeStats.totalNet >= 0
                  ? `+${lifetimeStats.totalNet}`
                  : lifetimeStats.totalNet}
              </strong>
            </span>
          </div>
        )}

        {/* Footer Actions */}
        <div className="mt-4 flex gap-2">
          <button
            onClick={onClose}
            className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-semibold"
          >
            关闭
          </button>
          {(isCleared || isBusted) && (
            <button
              onClick={() => {
                onClose();
                onRestart();
              }}
              className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold flex items-center justify-center gap-1.5"
            >
              <RotateCcw className="w-4 h-4" />
              <span>新开一桌</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
