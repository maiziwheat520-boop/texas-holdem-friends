import { useState } from 'react';
import { History, Trash2, Trophy, X } from 'lucide-react';
import { formatWinnersTextZh, type LedgerEntry, type RoomHistoryView } from '@texas/shared';

interface LedgerModalProps {
  open: boolean;
  ledger: LedgerEntry[];
  handCount: number;
  history?: RoomHistoryView;
  isHost?: boolean;
  onClearHistory?: () => void;
  onClose: () => void;
}

export function LedgerModal({
  open,
  ledger,
  handCount,
  history,
  isHost = false,
  onClearHistory,
  onClose,
}: LedgerModalProps) {
  const [tab, setTab] = useState<'session' | 'history'>('session');

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-700 p-5 shadow-2xl flex flex-col max-h-[86dvh]">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2 text-lg font-bold text-white">
            <Trophy className="w-5 h-5 text-amber-400" />
            <span>战绩统计（本场 {handCount} 手）</span>
          </div>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        {history && (
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-950 border border-slate-800 mb-3 shrink-0">
            <button
              onClick={() => setTab('session')}
              className={`py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
                tab === 'session' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Trophy className="w-3.5 h-3.5" />
              <span>本场账单</span>
            </button>
            <button
              onClick={() => setTab('history')}
              className={`py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
                tab === 'history' ? 'bg-amber-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span>历史累计 ({history.players.length})</span>
            </button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto space-y-3">
          {tab === 'session' || !history ? (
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
          ) : (
            <>
              <div className="overflow-hidden rounded-xl border border-slate-800">
                <table className="w-full text-xs sm:text-sm text-left">
                  <thead className="bg-slate-800/80 text-slate-400 text-xs">
                    <tr>
                      <th className="py-2 px-3">玩家</th>
                      <th className="py-2 px-3 text-right">手数</th>
                      <th className="py-2 px-3 text-right">胜场</th>
                      <th className="py-2 px-3 text-right">累计盈亏</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {history.players.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-6 text-center text-slate-500 text-xs">
                          暂无历史记录，打完一手牌后自动保存
                        </td>
                      </tr>
                    ) : (
                      history.players.map((p) => (
                        <tr key={`${p.isBot ? 'bot' : 'h'}-${p.nickname}`}>
                          <td className="py-2 px-3 font-medium text-slate-200">
                            {p.nickname}
                            {p.isBot && (
                              <span className="ml-1.5 text-[10px] px-1 py-0.5 rounded bg-sky-900/60 text-sky-300 border border-sky-700/50">
                                AI
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-right text-slate-400">{p.handsPlayed}</td>
                          <td className="py-2 px-3 text-right text-slate-300">{p.handsWon}</td>
                          <td
                            className={`py-2 px-3 text-right font-bold ${
                              p.totalNet > 0
                                ? 'text-emerald-400'
                                : p.totalNet < 0
                                ? 'text-rose-400'
                                : 'text-slate-400'
                            }`}
                          >
                            {p.totalNet > 0 ? `+${p.totalNet}` : p.totalNet}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {history.recentHands.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>最近对局记录</span>
                    {isHost && onClearHistory && (
                      <button
                        onClick={onClearHistory}
                        className="text-rose-400 hover:text-rose-300 flex items-center gap-1"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>清空历史</span>
                      </button>
                    )}
                  </div>
                  <div className="space-y-1 max-h-36 overflow-y-auto pr-1">
                    {history.recentHands.slice(0, 15).map((h, i) => (
                      <div
                        key={`${h.timestamp}-${i}`}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-800/60 border border-slate-800 text-xs flex items-center justify-between gap-2"
                      >
                        <span className="text-slate-200 shrink-0">
                          #{h.handId} · 池 {h.totalPot}
                        </span>
                        <span className="min-w-0 break-words text-right text-amber-200">{formatWinnersTextZh(h.winnersText)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        <button
          onClick={onClose}
          className="mt-4 w-full py-2.5 rounded-xl bg-slate-800 text-slate-200 font-medium hover:bg-slate-700 shrink-0"
        >
          返回牌桌
        </button>
      </div>
    </div>
  );
}
