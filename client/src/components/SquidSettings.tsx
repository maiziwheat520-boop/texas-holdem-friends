import type { SquidConfig } from '@texas/shared';

interface SquidSettingsProps {
  config: SquidConfig;
  onChange: (patch: Partial<SquidConfig>) => void;
}

export function SquidSettings({ config, onChange }: SquidSettingsProps) {
  const deepstack = config.variant === 'deepstack';
  return (
    <section className="rounded-xl border border-slate-700 bg-slate-800/60 px-3 text-sm">
      <label className="flex cursor-pointer items-center justify-between py-3 font-semibold">
        鱿鱼模式
        <input type="checkbox" className="size-5 accent-emerald-500" checked={config.enabled}
          onChange={e => onChange({ enabled: e.target.checked })} />
      </label>
      {config.enabled && (
        <div className="space-y-2 border-t border-slate-700 pb-3 pt-2 text-xs text-slate-200">
          <div className="grid grid-cols-[3fr_2fr] gap-1.5">
            {(['deepstack', 'classic'] as const).map(variant => (
              <button type="button" key={variant} aria-pressed={config.variant === variant}
                onClick={() => config.variant !== variant && onChange({ variant })}
                className="rounded-lg border border-slate-600 bg-slate-900 py-2 aria-pressed:border-emerald-500 aria-pressed:bg-emerald-950 aria-pressed:text-emerald-200">
                {variant === 'deepstack' ? 'DeepStack 阶梯翻倍' : '经典站立'}
              </button>
            ))}
          </div>
          <label className="flex items-center justify-between">
            单条基础面值
            <select className="rounded-lg border border-slate-600 bg-slate-900 px-2 py-1.5 tabular-nums"
              value={config.bountyBB} onChange={e => onChange({ bountyBB: Number(e.target.value) })}>
              {Array.from({ length: 20 }, (_, i) => <option key={i} value={i + 1}>{i + 1} BB</option>)}
            </select>
          </label>
          {deepstack ? (
            <>
              <label className="flex cursor-pointer items-center justify-between py-1">
                首手双鱼
                <input type="checkbox" className="size-4 accent-emerald-500" checked={config.firstHandDouble}
                  onChange={e => onChange({ firstHandDouble: e.target.checked })} />
              </label>
              <label className="flex cursor-pointer items-center justify-between py-1">
                第 1 / 3 条鱼强制亮牌
                <input type="checkbox" className="size-4 accent-emerald-500" checked={config.revealOnMilestones}
                  onChange={e => onChange({ revealOnMilestones: e.target.checked })} />
              </label>
            </>
          ) : (
            <p className="text-slate-400">每人最多拿 1 条鱼，最后 1 位零鱼玩家支付罚金。</p>
          )}
        </div>
      )}
    </section>
  );
}
