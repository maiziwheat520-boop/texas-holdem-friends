import { useState } from 'react';
import { Settings2, X } from 'lucide-react';

export interface PracticeSettings {
  playerCount: 2 | 6 | 9;
  smallBlind: number;
  bigBlind: number;
  startingStack: number;
  botSpeedMs: number;
  showHints: boolean;
}

interface PracticeSetupModalProps {
  open: boolean;
  current: PracticeSettings;
  onClose: () => void;
  onApply: (next: PracticeSettings) => void;
}

export function PracticeSetupModal({ open, current, onClose, onApply }: PracticeSetupModalProps) {
  const [draft, setDraft] = useState<PracticeSettings>(current);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-700 p-5 shadow-2xl">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2 text-lg font-bold text-white">
            <Settings2 className="w-5 h-5 text-emerald-400" />
            <span>牌桌设置</span>
          </div>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-4 text-sm">
          <div>
            <label className="block text-slate-300 mb-1.5 font-medium">桌型人数</label>
            <div className="grid grid-cols-3 gap-2">
              {([2, 6, 9] as const).map((cnt) => (
                <button
                  key={cnt}
                  onClick={() => setDraft({ ...draft, playerCount: cnt })}
                  className={`py-2 rounded-lg font-medium border transition ${
                    draft.playerCount === cnt
                      ? 'bg-emerald-600 border-emerald-400 text-white'
                      : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-750'
                  }`}
                >
                  {cnt === 2 ? '2人 单挑' : `${cnt}人桌`}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-slate-300 mb-1.5 font-medium">盲注级别 (SB / BB)</label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { sb: 5, bb: 10, stack: 1000 },
                { sb: 10, bb: 20, stack: 2000 },
                { sb: 25, bb: 50, stack: 5000 },
              ].map((b) => (
                <button
                  key={b.bb}
                  onClick={() =>
                    setDraft({
                      ...draft,
                      smallBlind: b.sb,
                      bigBlind: b.bb,
                      startingStack: b.stack,
                    })
                  }
                  className={`py-2 rounded-lg font-medium border transition ${
                    draft.bigBlind === b.bb
                      ? 'bg-emerald-600 border-emerald-400 text-white'
                      : 'bg-slate-800 border-slate-700 text-slate-300'
                  }`}
                >
                  {b.sb} / {b.bb}
                </button>
              ))}
            </div>
            <p className="text-xs text-slate-400 mt-1">起始筹码：{draft.startingStack}（100 BB）</p>
          </div>

          <div>
            <label className="block text-slate-300 mb-1.5 font-medium">AI 出牌节奏</label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { label: '极速', ms: 250 },
                { label: '标准', ms: 650 },
                { label: '拟真', ms: 1100 },
              ].map((spd) => (
                <button
                  key={spd.ms}
                  onClick={() => setDraft({ ...draft, botSpeedMs: spd.ms })}
                  className={`py-2 rounded-lg font-medium border transition ${
                    draft.botSpeedMs === spd.ms
                      ? 'bg-emerald-600 border-emerald-400 text-white'
                      : 'bg-slate-800 border-slate-700 text-slate-300'
                  }`}
                >
                  {spd.label}
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-center justify-between bg-slate-800/70 p-3 rounded-xl border border-slate-700 cursor-pointer">
            <div>
              <div className="font-medium text-slate-200">显示实时牌型提示</div>
              <div className="text-xs text-slate-400">帮你快速识别成牌、听牌与起手牌强弱</div>
            </div>
            <input
              type="checkbox"
              checked={draft.showHints}
              onChange={(e) => setDraft({ ...draft, showHints: e.target.checked })}
              className="w-5 h-5 accent-emerald-500"
            />
          </label>
        </div>

        <div className="mt-6 flex gap-2">
          <button
            onClick={onClose}
            className="flex-1 py-2.5 rounded-xl bg-slate-800 text-slate-300 font-medium hover:bg-slate-700"
          >
            取消
          </button>
          <button
            onClick={() => {
              onApply(draft);
              onClose();
            }}
            className="flex-1 py-2.5 rounded-xl bg-emerald-600 text-white font-semibold hover:bg-emerald-500"
          >
            应用并重开牌桌
          </button>
        </div>
      </div>
    </div>
  );
}
