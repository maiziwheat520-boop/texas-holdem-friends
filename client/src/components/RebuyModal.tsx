import { useState } from 'react';
import { X } from 'lucide-react';
import { getRebuyRules, rebuyAmountError, type PublicPlayerView, type RoomConfig, type Street } from '@texas/shared';
import { getSocket } from '../lib/socket';

interface RebuyProps {
  player: PublicPlayerView;
  config: RoomConfig;
  street: Street;
  onClose: () => void;
}

export function RebuyModal({ player, config, street, onClose }: RebuyProps) {
  const rules = getRebuyRules(config, player, street);
  const { minRebuy, maxAllowed, blockedReason } = rules;
  const [input, setInput] = useState(() => String(Math.min(maxAllowed, Math.max(minRebuy, config.defaultBuyIn))));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function changeAmount(value: string) {
    setInput(value);
    setError(null);
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    const amount = Number(input);
    const invalid = rebuyAmountError(amount, rules);
    if (invalid) {
      setError(invalid);
      return;
    }
    setPending(true);
    getSocket().timeout(8000).emit('request_rebuy', { amount }, (err, res) => {
      setPending(false);
      if (err) setError('未收到补码确认，请先核对账单再重试');
      else if (!res.ok) setError(res.error || '补码失败');
      else onClose();
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <form onSubmit={submit} noValidate role="dialog" aria-modal="true" aria-label="自助补码"
        className="w-full max-w-sm max-h-full overflow-y-auto rounded-2xl bg-slate-900 border border-slate-700 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-white">自助补码</h2>
          <button type="button" aria-label="关闭补码" onClick={onClose} className="p-1 text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="flex justify-between text-sm text-slate-300 tabular-nums">
          <span>当前筹码 <strong className="text-amber-300">{player.stack}</strong></span>
          <span>桌面上限 <strong className="text-white">{config.maxBuyIn}</strong></span>
        </div>
        <fieldset disabled={!!blockedReason || pending} className="min-w-0 space-y-3 disabled:opacity-60">
          <label htmlFor="rebuy-amount" className="block text-sm">
            增加筹码
            {maxAllowed > 0 && (
              <span className="ml-2 text-emerald-300">
                {minRebuy === maxAllowed ? `仅可补满（${maxAllowed}）` : `${minRebuy} ~ ${maxAllowed}（整数）`}
              </span>
            )}
          </label>
          <input
            id="rebuy-amount" type="number" inputMode="numeric" required
            min={minRebuy} max={maxAllowed} step={1} autoFocus={!blockedReason}
            onFocus={e => e.currentTarget.select()}
            value={maxAllowed ? input : ''}
            onChange={e => changeAmount(e.target.value)}
            aria-invalid={!!error}
            className="w-full rounded-xl border border-slate-600 bg-slate-950 p-2 text-center text-2xl font-bold text-amber-300 focus:border-emerald-400"
          />
          <div className="grid grid-cols-2 gap-2 text-sm">
            <button type="button" className="rounded-lg bg-slate-800 p-2 hover:bg-slate-700" onClick={() => changeAmount(String(minRebuy))}>最小补码</button>
            <button type="button" className="rounded-lg bg-slate-800 p-2 hover:bg-slate-700" onClick={() => changeAmount(String(maxAllowed))}>补满上限</button>
          </div>
        </fieldset>
        <p className="text-xs leading-relaxed text-slate-400">
          等待发牌、结算、弃牌或未参与本手时可补码。每次至少补 {config.minBuyIn}，不足时只能补满上限。
        </p>
        {(blockedReason || error) && <p role="alert" className="text-sm text-rose-300">{blockedReason || error}</p>}
        <button type="submit" disabled={!!blockedReason || pending}
          className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm disabled:opacity-50">
          {pending ? '补码中…' : '确认补码'}
        </button>
      </form>
    </div>
  );
}
