import { formatHandNameZh, type WinnerInfo } from '@texas/shared';

export function ShowdownBanner({ pots }: { pots: WinnerInfo[] }) {
  if (!pots.length) return null;
  return (
    <div className="pot-winners mx-auto rounded-xl border border-amber-300/60 bg-slate-950/95 px-3 py-2 text-center text-xs font-medium leading-4 text-amber-100 shadow-lg sm:text-sm">
      {pots.map(pot => (
        <div key={pot.potIndex}>
          {pot.winners.map(w => (
            <div key={w.playerId}>
              <strong className="text-amber-300">{w.nickname}</strong>{' '}
              <span className="whitespace-nowrap">赢 {w.amountWon}</span>
              {w.handName && <span className="whitespace-nowrap">（{formatHandNameZh(w.handName)}）</span>}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
