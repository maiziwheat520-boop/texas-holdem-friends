import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { SquidSettlement, TableStateView } from '@texas/shared';

interface SettlementProps {
  settlement: SquidSettlement;
  ledger: TableStateView['ledger'];
  reveal?: string;
}

// The banner keys this component by round so later snapshots keep the dismissal.
export function SquidSettlementModal({ settlement, ledger, reveal }: SettlementProps) {
  const [open, setOpen] = useState(true);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    if (!open || !el) return;
    el.showModal();
    return () => el.close();
  }, [open]);

  const { roundNumber, variant, bountyChips, losers, transfers, netByPlayer, allSafe } = settlement;
  const names = new Map(ledger.map(p => [p.playerId, p.nickname]));
  for (const t of transfers) {
    names.set(t.fromId, t.fromName);
    names.set(t.toId, t.toName);
  }
  const name = (id: string) => names.get(id) ?? id;
  return (
    <>
      <button className="min-h-7 text-emerald-300 underline underline-offset-4 hover:text-white"
        onClick={() => setOpen(true)}>查看上轮结算</button>
      <dialog ref={dialog} onCancel={() => setOpen(false)} aria-labelledby="squid-result-title"
        className="m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-0 text-left text-sm text-slate-100 shadow-2xl backdrop:bg-black/70">
        <header className="sticky top-0 flex items-center justify-between border-b border-slate-700 bg-slate-900 px-4 py-3">
          <div>
            <h2 id="squid-result-title" className="text-base font-bold">鱿鱼结算 · 第 {roundNumber} 轮</h2>
            <p className="mt-1 text-xs text-slate-400">{variant === 'deepstack' ? 'DeepStack 阶梯翻倍' : '经典站立'} · 每条 {bountyChips} 筹码</p>
          </div>
          <button aria-label="关闭结算" onClick={() => setOpen(false)} className="rounded-lg bg-slate-800 p-2 hover:bg-slate-700">
            <X className="size-4" />
          </button>
        </header>
        <div className="space-y-4 break-words p-4">
          {reveal && <p className="text-xs text-amber-300">{reveal}</p>}
          {allSafe ? (
            <p className="text-emerald-300">全员上岸，本轮无罚金</p>
          ) : (
            <p className="text-rose-300">0 鱼受罚玩家　{losers.map(name).join('、')}</p>
          )}
          <section>
            <h3 className="mb-2 text-xs text-slate-400">本轮净盈亏（筹码）</h3>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5">
              {Object.entries(netByPlayer).map(([id, net]) => (
                <div key={id} className="flex min-w-0 justify-between gap-1">
                  <dt className="min-w-0">{name(id)}</dt>
                  <dd className={net > 0 ? 'text-emerald-300' : net < 0 ? 'text-rose-300' : 'text-slate-400'}>
                    {net > 0 ? '+' : ''}{net}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
          {!allSafe && (
            <section>
              <h3 className="mb-1 text-xs text-slate-400">支付明细（实际支付）</h3>
              {!transfers.length && <p>无可支付筹码</p>}
              <ul className="divide-y divide-slate-800">
                {transfers.map(t => (
                  <li key={t.fromId + '-' + t.toId} className="py-2">
                    {t.fromName} → {t.toName}：<strong className="text-amber-300">{t.amount}</strong>
                    <span className="text-xs text-slate-400">（{t.squids} 条 × {t.multiplier} 倍{t.amount < t.squids * t.multiplier * bountyChips && '，筹码不足'}）</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </dialog>
    </>
  );
}
