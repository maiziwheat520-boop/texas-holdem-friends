import type { Card } from '@texas/shared';

const SUIT_SYMBOL: Record<string, string> = {
  s: '♠',
  h: '♥',
  d: '♦',
  c: '♣',
};

const SUIT_COLOR: Record<string, string> = {
  s: 'text-slate-900',
  c: 'text-slate-900',
  h: 'text-rose-600',
  d: 'text-rose-600',
};

interface PlayingCardProps {
  card?: Card | null;
  faceDown?: boolean;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  highlight?: boolean;
}

const SIZE_CLASS = {
  xs: 'w-8 h-11 text-sm rounded',
  sm: 'w-10 h-14 text-base rounded-md',
  md: 'w-13 h-[74px] sm:w-14 sm:h-20 text-lg sm:text-xl rounded-lg',
  lg: 'w-14 h-20 sm:w-16 sm:h-[90px] text-xl sm:text-2xl rounded-lg',
};

export function PlayingCard({ card, faceDown = false, size = 'md', highlight = false }: PlayingCardProps) {
  const sizeCls = SIZE_CLASS[size];

  if (faceDown || !card) {
    return (
      <div
        className={`${sizeCls} bg-gradient-to-br from-indigo-700 via-indigo-800 to-slate-900 border border-indigo-400/50 shadow-md flex items-center justify-center select-none`}
      >
        <div className="w-4/5 h-4/5 rounded-sm border border-indigo-300/25 bg-[radial-gradient(#818cf8_1px,transparent_1px)] [background-size:6px_6px] opacity-60" />
      </div>
    );
  }

  const rank = card[0] === 'T' ? '10' : card[0];
  const suit = card[1];

  return (
    <div
      className={`${sizeCls} bg-white border ${
        highlight ? 'border-amber-400 ring-2 ring-amber-400/70' : 'border-slate-300'
      } shadow-md flex flex-col justify-between p-1 font-bold select-none ${SUIT_COLOR[suit]}`}
    >
      <div className="leading-none flex flex-col items-center self-start">
        <span>{rank}</span>
        <span className="text-[0.75em] leading-none">{SUIT_SYMBOL[suit]}</span>
      </div>
      <div className="self-center text-[1.25em] leading-none opacity-90">{SUIT_SYMBOL[suit]}</div>
    </div>
  );
}
