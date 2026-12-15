import { useEffect, useState } from 'react';
import { GraduationCap, Hash, Spade, User } from 'lucide-react';
import { getSocket } from '../lib/socket';

export interface TableSession {
  roomCode: string;
  playerId: string;
  playerToken: string;
  nickname: string;
}

interface EntryGateProps {
  onEntered: (session: TableSession) => void;
  onEnterPractice: () => void;
}

const NICK_KEY = 'texas_nickname';
const LAST_TABLE_KEY = 'texas_last_table';

function tokenKeyForTable(tableCode: string): string {
  return `texas_table_token_${tableCode}`;
}

export function clearSavedTableToken(tableCode?: string) {
  if (tableCode) {
    localStorage.removeItem(tokenKeyForTable(tableCode));
  }
  localStorage.removeItem(LAST_TABLE_KEY);
}

export function EntryGate({ onEntered, onEnterPractice }: EntryGateProps) {
  const [nickname, setNickname] = useState(() => localStorage.getItem(NICK_KEY) || '');
  const [tablePassword, setTablePassword] = useState(() => localStorage.getItem(LAST_TABLE_KEY) || '1');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Auto-reconnect if returning to the page with a saved token
  useEffect(() => {
    const lastTable = localStorage.getItem(LAST_TABLE_KEY);
    const savedNick = localStorage.getItem(NICK_KEY);
    if (!lastTable || !savedNick) return;
    const savedToken = localStorage.getItem(tokenKeyForTable(lastTable));
    if (!savedToken) return;

    const socket = getSocket();
    setLoading(true);
    socket.emit(
      'enter_table',
      { nickname: savedNick, password: lastTable, playerToken: savedToken },
      (res) => {
        setLoading(false);
        if (res.ok) {
          onEntered({
            roomCode: res.roomCode,
            playerId: res.playerId,
            playerToken: res.playerToken,
            nickname: savedNick,
          });
        } else {
          localStorage.removeItem(tokenKeyForTable(lastTable));
          localStorage.removeItem(LAST_TABLE_KEY);
        }
      }
    );
  }, [onEntered]);

  const handleEnter = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNick = nickname.trim();
    const cleanTable = tablePassword.trim();
    if (!cleanNick) {
      setError('请输入你的昵称');
      return;
    }
    if (!cleanTable) {
      setError('请输入或选择桌号（1～5）');
      return;
    }

    localStorage.setItem(NICK_KEY, cleanNick);
    setError(null);
    setLoading(true);

    const savedToken = localStorage.getItem(tokenKeyForTable(cleanTable)) || undefined;
    const socket = getSocket();
    socket.emit(
      'enter_table',
      { nickname: cleanNick, password: cleanTable, playerToken: savedToken },
      (res) => {
        setLoading(false);
        if (!res.ok) {
          if (savedToken) localStorage.removeItem(tokenKeyForTable(cleanTable));
          setError(res.error);
          return;
        }
        localStorage.setItem(LAST_TABLE_KEY, res.roomCode);
        localStorage.setItem(tokenKeyForTable(res.roomCode), res.playerToken);
        onEntered({
          roomCode: res.roomCode,
          playerId: res.playerId,
          playerToken: res.playerToken,
          nickname: cleanNick,
        });
      }
    );
  };

  return (
    <div className="min-h-dvh bg-slate-950 text-slate-100 flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-sm space-y-4">
        <div className="text-center space-y-1.5">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-emerald-600/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 shadow-lg">
            <Spade className="w-6 h-6" />
          </div>
          <h1 className="text-2xl font-black tracking-tight text-white">朋友德州局</h1>
          <p className="text-xs text-slate-400">开放 1～5 号桌 · 桌号即进桌密码</p>
        </div>

        <form
          onSubmit={handleEnter}
          className="rounded-2xl bg-slate-900 border border-slate-800 p-5 shadow-2xl space-y-4"
        >
          <div>
            <label className="block text-xs text-slate-400 mb-1.5 flex items-center gap-1">
              <User className="w-3.5 h-3.5" />
              <span>你的昵称</span>
            </label>
            <input
              type="text"
              maxLength={16}
              placeholder="例如：老张"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1.5 flex items-center gap-1">
              <Hash className="w-3.5 h-3.5" />
              <span>选择桌号 / 密码（1～5）</span>
            </label>
            <div className="grid grid-cols-5 gap-1.5 mb-2">
              {['1', '2', '3', '4', '5'].map((num) => (
                <button
                  type="button"
                  key={num}
                  onClick={() => setTablePassword(num)}
                  className={`py-2 rounded-xl text-sm font-bold border transition ${
                    tablePassword === num
                      ? 'bg-emerald-600 border-emerald-400 text-white'
                      : 'bg-slate-950 border-slate-700 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  {num}桌
                </button>
              ))}
            </div>
            <input
              type="text"
              maxLength={4}
              placeholder="输入桌号密码 1～5"
              value={tablePassword}
              onChange={(e) => setTablePassword(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-500"
            />
          </div>

          {error && (
            <div className="text-xs px-3 py-2 rounded-xl bg-rose-950/75 border border-rose-700 text-rose-200 text-center">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold text-sm shadow-lg transition"
          >
            {loading ? '正在进入牌桌…' : `进入 ${tablePassword || '?'} 号桌`}
          </button>
        </form>

        <button
          onClick={onEnterPractice}
          className="w-full py-2.5 px-4 rounded-xl bg-slate-900/70 hover:bg-slate-900 border border-slate-800 text-xs text-slate-400 hover:text-emerald-300 flex items-center justify-center gap-1.5 transition"
        >
          <GraduationCap className="w-4 h-4" />
          <span>单人练习器（AI 教练模式）</span>
        </button>
      </div>
    </div>
  );
}
