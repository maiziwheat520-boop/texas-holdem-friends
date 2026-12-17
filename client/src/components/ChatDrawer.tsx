import { useEffect, useRef, useState } from 'react';
import { Send, X } from 'lucide-react';
import { CHAT_MAX_LENGTH, INTERACTIONS, type ChatMessage, type InteractionId } from '@texas/shared';
import { getSocket } from '../lib/socket';

const STICKERS = [
  '😄 得意', '😎 稳了', '🤔 思考', '😱 惊了', '😭 破产', '🙏 求牌',
  '🔥 冲啊', '👍 厉害', '🐟 摸鱼', '🦈 鲨鱼', '🤡 小丑', '🍻 干杯',
];
const PHRASES = [
  '快点啦，等你呢', '这手稳了', '别偷鸡啦！', 'All-in 搞起来',
  '承让承让', '手气太背了', '老板大气', '思考一下，别催',
];

interface InteractionTarget {
  playerId: string;
  nickname: string;
  isBot?: boolean;
}

interface ChatProps {
  messages: ChatMessage[];
  canSend: boolean;
  targets: InteractionTarget[];
  onClose: () => void;
}

export function ChatDrawer({ messages, canSend, targets, onClose }: ChatProps) {
  const history = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState('');
  const [selectedTarget, setSelectedTarget] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const length = [...draft.trim()].length;
  const tooLong = length > CHAT_MAX_LENGTH;
  const activeTargetId = targets.some(t => t.playerId === selectedTarget)
    ? selectedTarget
    : targets[0]?.playerId ?? '';

  useEffect(() => {
    const list = history.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages]);

  function send(preset?: string) {
    const text = preset ?? draft.trim();
    if (!canSend || pending || !text) return;
    if (!preset && tooLong) return;
    setPending(true);
    setError(null);
    getSocket().timeout(5000).emit('send_chat', { text }, (err, response) => {
      setPending(false);
      if (err) setError('未收到发送确认，请检查网络');
      else if (!response.ok) setError(response.error || '发送失败');
      else if (!preset) setDraft(current => current === draft ? '' : current);
    });
  }

  function sendInteraction(propId: InteractionId) {
    if (!canSend || pending || !activeTargetId) return;
    setPending(true);
    setError(null);
    getSocket().timeout(5000).emit('send_interaction', { targetPlayerId: activeTargetId, propId }, (err, response) => {
      setPending(false);
      if (err) setError('未收到互动确认，请检查网络');
      else if (!response.ok) setError(response.error || '互动失败');
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50"
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
      onKeyDown={e => { if (e.key === 'Escape') onClose(); }}>
      <section role="dialog" aria-modal="true" aria-label="牌桌聊天"
        className="flex h-full w-full max-w-sm flex-col bg-slate-900 border-l border-slate-700 shadow-2xl">
        <header className="flex items-center justify-between pl-4 pr-2 py-2 border-b border-slate-800">
          <h2 className="font-bold text-sm text-white">牌桌聊天</h2>
          <button autoFocus aria-label="关闭聊天" onClick={onClose} className="p-2 text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </header>
        <div ref={history} role="log" aria-label="最近消息" className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2 text-sm">
          {messages.length === 0 && <p className="text-slate-400 text-center py-4">暂无消息</p>}
          {messages.map(m => (
            <div key={m.id} className="rounded-xl bg-slate-800/70 px-3 py-2 break-words">
              <strong className={m.playerId === 'system' ? 'text-amber-300' : 'text-emerald-300'}>{m.nickname}</strong>
              <span className="ml-2 text-slate-100">{m.text}</span>
            </div>
          ))}
        </div>
        {canSend ? (
          <>
            <fieldset disabled={pending} className="min-w-0 max-h-[47dvh] shrink-0 overflow-y-auto border-t border-slate-700 p-3 text-xs">
              <h3 className="mb-2 text-slate-400">表情</h3>
              <div className="grid grid-cols-6 gap-1">
                {STICKERS.map(sticker => {
                  const [emoji, label] = sticker.split(' ');
                  return (
                    <button key={sticker} onClick={() => send(sticker)}
                      className="rounded-lg py-1.5 text-slate-300 hover:bg-slate-700 active:bg-slate-600">
                      <span className="block text-2xl">{emoji}</span>{label}
                    </button>
                  );
                })}
              </div>
              <h3 className="mt-3 mb-2 text-slate-400">常用语</h3>
              <div className="grid grid-cols-2 gap-1.5">
                {PHRASES.map(phrase => (
                  <button key={phrase} onClick={() => send(phrase)}
                    className="rounded-lg bg-slate-800 py-2.5 text-slate-100 hover:bg-slate-700 active:bg-slate-600">
                    {phrase}
                  </button>
                ))}
              </div>
              {targets.length > 0 && (
                <>
                  <h3 className="mt-3 mb-2 text-slate-400">桌面互动</h3>
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {targets.map(t => (
                      <button
                        key={t.playerId}
                        type="button"
                        onClick={() => setSelectedTarget(t.playerId)}
                        className={`px-2 py-1 rounded-lg border text-xs transition ${
                          t.playerId === activeTargetId
                            ? 'bg-amber-500/20 border-amber-400 text-amber-200 font-semibold'
                            : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                        }`}
                      >
                        {t.isBot ? `AI·${t.nickname}` : t.nickname}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {INTERACTIONS.map(prop => (
                      <button
                        key={prop.id}
                        type="button"
                        onClick={() => sendInteraction(prop.id)}
                        className="rounded-lg bg-slate-800 py-2 px-1.5 text-slate-100 hover:bg-slate-700 active:bg-slate-600 flex items-center justify-center gap-1"
                      >
                        <span className="text-base">{prop.emoji}</span>
                        <span>{prop.label}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </fieldset>
            {(error || tooLong) && (
              <p role="alert" className="px-3 py-1 text-xs text-rose-300">
                {error || `消息不能超过 ${CHAT_MAX_LENGTH} 个字符`}
              </p>
            )}
            <form onSubmit={e => { e.preventDefault(); send(); }} className="flex items-center gap-2 border-t border-slate-700 p-3">
              <input type="text" aria-label="聊天消息" aria-invalid={tooLong} placeholder="说点什么…" value={draft}
                onChange={e => { setDraft(e.target.value); setError(null); }}
                className="min-w-0 flex-1 px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-base text-white focus:border-sky-500" />
              <span className={`text-xs tabular-nums ${tooLong ? 'text-rose-300' : 'text-slate-400'}`}>
                {length}/{CHAT_MAX_LENGTH}
              </span>
              <button type="submit" aria-label="发送" disabled={!length || pending || tooLong}
                className="p-3 rounded-xl bg-sky-600 hover:bg-sky-500 text-white disabled:opacity-50">
                <Send className="w-4 h-4" />
              </button>
            </form>
          </>
        ) : (
          <p className="border-t border-slate-700 p-4 text-sm text-slate-400">入座后可以发送消息和表情</p>
        )}
      </section>
    </div>
  );
}
