import { squidRoundInProgress, type SquidRoundState, type TableStateView } from '@texas/shared';
import { SquidSettlementModal } from './SquidSettlementModal';

export function SquidBadge({ squid, playerId }: { squid?: SquidRoundState; playerId: string }) {
  if (!squid?.active || !Object.hasOwn(squid.counts, playerId)) return null;
  const count = squid.counts[playerId];
  const multiplier = squid.multipliers[playerId];
  return (
    <div className="flex items-center justify-center gap-1 text-[10px] font-semibold leading-[14px] text-emerald-200 tabular-nums">
      🦑×{count}
      {count === 0 && squidRoundInProgress(squid) && (
        <span className="rounded bg-rose-900 px-1 text-rose-100">0鱼</span>
      )}
      {multiplier > 1 && <span className="rounded bg-amber-300 px-1 text-slate-950">{multiplier}x</span>}
    </div>
  );
}

export function SquidBanner({ view }: { view: TableStateView }) {
  const { squid, ledger } = view;
  if (!squid || (!squid.config.enabled && !squid.pendingConfig && !squid.lastSettlement)) return null;

  const { config, active, remainingSquids, totalSquids, pendingBonusSquids, lastSettlement, lastHandAward } = squid;
  const unsafe = Object.values(squid.counts).filter(count => count === 0).length;
  const live = squidRoundInProgress(squid);
  const bubble = live && unsafe > 0 && (unsafe <= 2 || remainingSquids <= 2);
  const deepstack = config.variant === 'deepstack';
  let reveal: string | undefined;
  if (lastHandAward?.forcedReveal) {
    const { winnerId, newTotal, awarded } = lastHandAward;
    const winner = ledger.find(p => p.playerId === winnerId)?.nickname ?? '主池赢家';
    const milestones = [1, 3].filter(n => newTotal - awarded < n && newTotal >= n);
    reveal = winner + ' · 第 ' + milestones.join(' / ') + ' 条鱼触发强制亮牌';
  }

  return (
    <aside className="flex shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-slate-800 bg-slate-900/60 px-2 py-1 text-[11px] text-slate-300 tabular-nums sm:text-xs">
      {config.enabled && (
        <>
          <strong className="text-emerald-300">🦑 {deepstack ? 'DeepStack' : '经典'} · 第 {squid.roundNumber} 轮</strong>
          {active ? (
            <span className={bubble ? 'font-bold text-amber-300' : 'text-white'}>剩 {remainingSquids}/{totalSquids} 鱼</span>
          ) : <span>满 3 人自动开启</span>}
          <span>每条 {config.bountyBB} BB · {squid.bountyChips} 筹码</span>
          {live && deepstack && squid.isFirstHand && config.firstHandDouble && <span className="text-amber-300">首手双鱼</span>}
          {pendingBonusSquids > 0 && <span className="text-amber-300">下池 +{pendingBonusSquids} 鱼</span>}
          {bubble && <strong role="status" className="rounded bg-rose-950 px-1.5 py-0.5 text-rose-200">泡沫预警 · {unsafe} 人 0 鱼</strong>}
          {reveal && <strong role="status" className="break-all text-amber-300">{reveal}</strong>}
        </>
      )}
      {squid.pendingConfig && <span className="text-amber-300">新配置将在下一轮生效</span>}
      {lastSettlement && (
        <SquidSettlementModal key={lastSettlement.roundNumber} settlement={lastSettlement} ledger={ledger}
          reveal={lastSettlement.roundNumber === squid.roundNumber ? reveal : undefined} />
      )}
    </aside>
  );
}
