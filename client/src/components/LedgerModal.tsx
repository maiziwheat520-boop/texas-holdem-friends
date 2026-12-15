import { Trophy, X } from 'lucide-react';
import type { LedgerEntry } from '@texas/shared';

interface LedgerModalProps {
  open: boolean;
  ledger: LedgerEntry[];
  handCount: number;
  onClose: () => void;
}

export function LedgerModal({ open, ledger, handCount, onClose }: LedgerModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-700 p-5 shadow-2xl">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2 text-lg font-bold text-white">
            <Trophy className="w-5 h-5 text-amber-400" />
            <span>本场战绩统计（已打 {handCount} 手）</span>
          </div>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-hidden rounded-xl border border-slate-800">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-800/80 text-slate-400 text-xs">
              <tr>
                <th className="py-2.5 px-3">玩家</th>
                <th className="py-2.5 px-3 text-right">总带入</th>
                <th className="py-2.5 px-3 text-right">当前筹码</th>
                <th className="py-2.5 px-3 text-right">净盈亏</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {ledger.map((row) => (
                <tr key={row.playerId} className={row.playerId === 'human' ? 'bg-emerald-950/30' : ''}>
                  <td className="py-2.5 px-3 font-medium text-slate-200">
                    {row.nickname}
                    {row.playerId === 'human' && (
                      <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-emerald-600/30 text-emerald-300">
                        我
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-400">{row.totalBuyIn}</td>
                  <td className="py-2.5 px-3 text-right text-slate-200">{row.currentStack}</td>
                  <td
                    className={`py-2.5 px-3 text-right font-bold ${
                      row.net > 0 ? 'text-emerald-400' : row.net < 0 ? 'text-rose-400' : 'text-slate-400'
                    }`}
                  >
                    {row.net > 0 ? `+${row.net}` : row.net}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <button
          onClick={onClose}
          className="mt-4 w-full py-2.5 rounded-xl bg-slate-800 text-slate-200 font-medium hover:bg-slate-700"
        >
          返回牌桌
        </button>
      </div>
    </div>
  );
}
