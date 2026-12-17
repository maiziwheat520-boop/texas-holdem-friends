import { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Bot,
  Check,
  Coins,
  LogOut,
  MessageSquare,
  Pause,
  Play,
  Plus,
  Settings,
  Trophy,
  UserMinus,
  X,
} from 'lucide-react';
import {
  DEFAULT_SQUID_CONFIG,
  INTERACTIONS,
  type ActionType,
  type ChatMessage,
  type InteractionId,
  type PublicPlayerView,
  type SquidConfig,
  type TableStateView,
} from '@texas/shared';
import { getSeatPositions } from '../lib/seatPositions';
import { SquidBadge, SquidBanner } from '../components/SquidBanner';
import { SquidSettings } from '../components/SquidSettings';
import { getSocket } from '../lib/socket';
import { PlayingCard } from '../components/PlayingCard';
import { LedgerModal } from '../components/LedgerModal';
import { RebuyModal } from '../components/RebuyModal';
import { ChatDrawer } from '../components/ChatDrawer';
import { clearSavedTableToken, type TableSession } from './EntryGate';

const ACTION_LABEL: Record<ActionType, string> = {
  fold: '弃牌',
  check: '过牌',
  call: '跟注',
  bet: '下注',
  raise: '加注',
  allin: 'ALL-IN',
};

interface OnlineTableProps {
  session: TableSession;
  onLeave: () => void;
}

export function OnlineTable({ session, onLeave }: OnlineTableProps) {
  const [view, setView] = useState<TableStateView | null>(null);
  const [raiseInput, setRaiseInput] = useState(40);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Modals
  const [buyInSeat, setBuyInSeat] = useState<number | null>(null);
  const [buyInAmount, setBuyInAmount] = useState(2000);
  const [rebuyOpen, setRebuyOpen] = useState(false);
  const [ledgerOpen, setLedgerOpen] = useState(false);
  const [hostOpen, setHostOpen] = useState(false);
  const [squidError, setSquidError] = useState<string | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [messages, setMessages] = useState<(ChatMessage & { expiresAt: number; propExpiresAt: number })[]>([]);
  const [unreadChat, setUnreadChat] = useState(0);
  const [interactionTargetId, setInteractionTargetId] = useState<string | null>(null);

  useEffect(() => {
    const socket = getSocket();

    const onState = (next: TableStateView) => {
      setView(next);
      if (next.legalActions) {
        setRaiseInput(next.legalActions.minBetOrRaiseTo);
      }
      setBuyInAmount((prev) =>
        prev < next.config.minBuyIn || prev > next.config.maxBuyIn ? next.config.defaultBuyIn : prev
      );
    };

    const onKicked = (reason: string) => {
      clearSavedTableToken(session.roomCode);
      alert(reason || '你已被移出牌桌');
      onLeave();
    };

    const onConnect = () => {
      socket.emit(
        'enter_table',
        { nickname: session.nickname, password: session.roomCode, playerToken: session.playerToken },
        (res) => {
          if (!res.ok) {
            clearSavedTableToken(session.roomCode);
            onLeave();
          }
        }
      );
    };

    socket.on('table_state', onState);
    socket.on('room_kicked', onKicked);
    socket.on('connect', onConnect);

    return () => {
      socket.off('table_state', onState);
      socket.off('room_kicked', onKicked);
      socket.off('connect', onConnect);
    };
  }, [session.nickname, session.playerToken, onLeave]);

  useEffect(() => {
    const socket = getSocket();
    const onChat = (msg: ChatMessage) => {
      // Time bubbles locally so a difference between client and server clocks doesn't affect them.
      const now = Date.now();
      const received = { ...msg, expiresAt: now + 4500, propExpiresAt: now + 3200 };
      setMessages(prev => [...prev.slice(-49), received]);
      if (!chatOpen && msg.playerId !== session.playerId) setUnreadChat(n => n + 1);
    };
    socket.on('chat_message', onChat);
    return () => { socket.off('chat_message', onChat); };
  }, [chatOpen, session.playerId]);

  // Countdown tick for turn timer and chat bubble expiry
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, []);

  const showError = (msg: string) => {
    setErrorMsg(msg);
    window.setTimeout(() => setErrorMsg((cur) => (cur === msg ? null : cur)), 3000);
  };

  const handleSitDown = () => {
    if (buyInSeat === null) return;
    getSocket().emit('sit_down', { seat: buyInSeat, buyIn: buyInAmount }, (res) => {
      if (!res.ok) showError(res.error || '入座失败');
      else setBuyInSeat(null);
    });
  };

  const handleStandUp = () => {
    getSocket().emit('stand_up', (res) => {
      if (!res.ok) showError(res.error || '离座失败');
    });
  };

  const updateSquid = (patch: Partial<SquidConfig>) => {
    setSquidError(null);
    getSocket().emit('room:update_squid', patch, res => {
      if (!res.ok) setSquidError(res.error || '鱿鱼设置保存失败');
    });
  };

  const handleAction = (action: ActionType, amount?: number) => {
    if (!view) return;
    getSocket().emit(
      'player_action',
      { handId: view.handId, actionSeq: view.actionSeq, action, amount },
      (res) => {
        if (!res.ok) showError(res.error || '操作失败');
      }
    );
  };

  const handleExit = () => {
    clearSavedTableToken(session.roomCode);
    getSocket().disconnect();
    getSocket().connect();
    onLeave();
  };

  const winnerIds = useMemo(() => {
    const set = new Set<string>();
    if (!view) return set;
    for (const pot of view.lastWinners) {
      for (const w of pot.winners) set.add(w.playerId);
    }
    return set;
  }, [view]);

  if (!view) {
    return (
      <div className="h-dvh bg-slate-950 text-slate-300 flex items-center justify-center text-sm">
        正在同步牌桌状态…
      </div>
    );
  }

  const isHost = view.hostPlayerId === view.myPlayerId;
  const maxSeats = view.config.maxPlayers;
  const seatPositions = getSeatPositions(maxSeats);
  const rotateOffset = view.mySeat ?? 0;
  const isMyTurn = view.currentTurnSeat !== null && view.currentTurnSeat === view.mySeat && view.legalActions !== null;
  const legal = view.legalActions;
  const myPlayer = view.players.find((p) => p.playerId === view.myPlayerId);
  const botPlayers = view.players.filter((p) => p.isBot);
  const handleRemoveLastBot = () => {
    const target = botPlayers[botPlayers.length - 1];
    if (!target) return;
    getSocket().emit('remove_bot', { playerId: target.playerId }, (res) => {
      if (!res.ok) showError(res.error || '移除电脑失败');
    });
  };
  const turnSecondsLeft =
    view.turnDeadlineMs !== null ? Math.max(0, Math.ceil((view.turnDeadlineMs - nowMs) / 1000)) : null;

  return (
    <div className="h-dvh flex flex-col bg-slate-950 text-slate-100 overflow-y-auto">
      {/* Top Bar */}
      <header className="shrink-0 flex flex-wrap gap-y-1 items-center justify-between px-3 py-2 bg-slate-900/90 border-b border-slate-800">
        <div className="flex items-center gap-2">
          <span className="font-bold text-emerald-400 text-base sm:text-lg">
            朋友德州 · {view.roomCode}号桌
          </span>
          <span className="text-xs sm:text-sm px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-200 border border-slate-700">
            {view.config.smallBlind}/{view.config.bigBlind} · #{view.handId}
          </span>
          {view.isPaused && (
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-950 text-amber-300 border border-amber-700">
              已暂停
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {isHost && (
            <>
              <button
                onClick={() =>
                  getSocket().emit('add_bot', (res) => {
                    if (!res.ok) showError(res.error || '添加电脑失败');
                  })
                }
                title="添加 AI 电脑入座"
                className="px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold flex items-center gap-1"
              >
                <Bot className="w-3.5 h-3.5" />
                <span className="sm:hidden">+AI</span>
                <span className="hidden sm:inline">+ 加电脑</span>
              </button>
              {botPlayers.length > 0 && (
                <button
                  onClick={handleRemoveLastBot}
                  title="移除一位 AI 电脑"
                  className="px-2 py-1.5 rounded-lg bg-rose-900/80 hover:bg-rose-800 border border-rose-700/60 text-rose-100 text-xs font-semibold flex items-center gap-1"
                >
                  <span className="sm:hidden">-AI</span>
                  <span className="hidden sm:inline">- 减电脑</span>
                </button>
              )}
            </>
          )}

          {myPlayer && (
            <button
              onClick={() => setRebuyOpen(true)}
              className="px-2.5 py-1.5 rounded-lg bg-emerald-950/70 border border-emerald-700/60 text-emerald-300 text-xs font-medium flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>补码</span>
            </button>
          )}

          <button
            onClick={() => setLedgerOpen(true)}
            className="p-2 rounded-lg bg-slate-800 border border-slate-700 text-amber-300 flex items-center gap-1 text-xs"
          >
            <Trophy className="w-4 h-4" />
            <span className="hidden sm:inline">账单</span>
          </button>

          <button
            aria-label="聊天和表情"
            aria-expanded={chatOpen}
            onClick={() => {
              setChatOpen(true);
              setUnreadChat(0);
            }}
            className="relative p-2 rounded-lg bg-slate-800 border border-slate-700 text-sky-300 flex items-center gap-1 text-xs"
          >
            <MessageSquare className="w-4 h-4" />
            <span className="hidden sm:inline">聊天 / 表情</span>
            {unreadChat > 0 && (
              <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center">
                {unreadChat > 99 ? '99+' : unreadChat}
              </span>
            )}
          </button>

          {isHost && (
            <button
              onClick={() => setHostOpen(true)}
              aria-label="房主管理"
              className="relative p-2 rounded-lg bg-slate-800 border border-slate-700 text-slate-200 flex items-center gap-1 text-xs"
            >
              <Settings className="w-4 h-4" />
              {view.pendingRebuys.length > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-amber-500 text-slate-950 text-[10px] font-black flex items-center justify-center">
                  {view.pendingRebuys.length}
                </span>
              )}
            </button>
          )}

          <button
            onClick={handleExit}
            title="退出牌桌"
            className="p-2 rounded-lg bg-slate-800 border border-slate-700 text-slate-400 hover:text-rose-300"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>
      <SquidBanner view={view} />

      {/* Felt Table */}
      <main className="relative min-h-[412px] flex-1 flex items-center justify-center px-2 py-2">
        <div className="table-layout relative w-full max-w-4xl h-full max-h-[600px] flex items-center justify-center">
          <div className="w-[82%] h-[68%] rounded-[999px] bg-gradient-to-b from-emerald-800 to-emerald-950 border-[10px] border-amber-950/90 shadow-[inset_0_0_50px_rgba(0,0,0,0.6),0_15px_40px_rgba(0,0,0,0.7)] flex flex-col items-center justify-center gap-2 px-4">
            <div className="flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-black/50 border border-amber-500/35 text-amber-300 text-sm sm:text-base font-bold">
              <Coins className="w-4 h-4" />
              <span>底池: {view.totalPot}</span>
            </div>

            <div className="board-cards flex items-center justify-center gap-1.5 sm:gap-2 min-h-[82px]">
              {Array.from({ length: 5 }).map((_, idx) => {
                const card = view.communityCards[idx];
                return card ? (
                  <PlayingCard key={`${idx}-${card}`} card={card} size="md" />
                ) : (
                  <div
                    key={idx}
                    className="w-13 h-[74px] sm:w-14 sm:h-20 rounded-lg border border-emerald-600/30 bg-emerald-950/35"
                  />
                );
              })}
            </div>

            {view.street === 'showdown' && view.lastWinners.length > 0 && (
              <div className="pot-winners mt-1 px-3.5 py-1.5 rounded-xl bg-black/70 border border-amber-400/45 text-center max-w-sm">
                {view.lastWinners.map((pot, i) => (
                  <div key={i} className="text-xs sm:text-sm text-amber-200 leading-snug">
                    {pot.winners.map((w) => (
                      <span key={w.playerId} className="mx-1">
                        <strong className="text-amber-400">{w.nickname}</strong> 赢 {w.amountWon}
                        {w.handName ? ` (${w.handName})` : ''}
                      </span>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 9 Seats rotated so current player sits at bottom */}
          {Array.from({ length: maxSeats }).map((_, realSeat) => {
            const visualIdx = (realSeat - rotateOffset + maxSeats) % maxSeats;
            const pos = seatPositions[visualIdx] ?? seatPositions[0];
            const player = view.players.find((p) => p.seat === realSeat);

            if (!player) {
              if (view.mySeat !== null) return null;
              return (
                <button
                  key={`empty-${realSeat}`}
                  style={pos}
                  data-anchor={pos.top}
                  onClick={() => {
                    setBuyInAmount(view.config.defaultBuyIn);
                    setBuyInSeat(realSeat);
                  }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 px-3 py-2 rounded-xl border border-dashed border-emerald-500/50 bg-slate-900/75 hover:bg-emerald-950/80 text-emerald-300 text-xs font-semibold shadow-lg transition z-10"
                >
                  + 坐下
                </button>
              );
            }

            const isTurn = view.currentTurnSeat === realSeat;
            const activeProp = messages
              .filter(m => m.interaction?.targetPlayerId === player.playerId && m.propExpiresAt > nowMs)
              .at(-1)?.interaction?.propId;
            const canInteract = !!myPlayer?.connected && player.playerId !== view.myPlayerId;
            return (
              <OnlineSeatBadge
                key={player.playerId}
                player={player}
                bubble={messages.filter(m => !m.interaction && m.playerId === player.playerId && m.expiresAt > nowMs).at(-1)}
                activeProp={activeProp}
                canInteract={canInteract}
                interactionOpen={canInteract && interactionTargetId === player.playerId}
                onToggleInteraction={() =>
                  setInteractionTargetId(cur => (cur === player.playerId ? null : player.playerId))
                }
                onSendInteraction={(propId) => {
                  setInteractionTargetId(null);
                  getSocket().emit('send_interaction', { targetPlayerId: player.playerId, propId }, (res) => {
                    if (!res.ok) showError(res.error || '互动失败');
                  });
                }}
                squid={view.squid}
                pos={pos}
                side={visualIdx <= maxSeats / 2 ? 'left' : 'right'}
                isSelf={player.playerId === view.myPlayerId}
                isTurn={isTurn}
                turnSecondsLeft={isTurn ? turnSecondsLeft : null}
                isWinner={winnerIds.has(player.playerId)}
                isDealer={view.dealerSeat === realSeat}
                isSB={view.smallBlindSeat === realSeat}
                isBB={view.bigBlindSeat === realSeat}
                bigBlind={view.config.bigBlind}
                onRemoveBot={
                  isHost && player.isBot
                    ? () =>
                        getSocket().emit('remove_bot', { playerId: player.playerId }, (res) => {
                          if (!res.ok) showError(res.error || '移除电脑失败');
                        })
                    : undefined
                }
              />
            );
          })}
        </div>
      </main>

      {/* Error Strip */}
      {errorMsg && (
        <div className="shrink-0 px-3 pb-1 flex justify-center">
          <div className="text-xs px-3 py-1 rounded-lg bg-rose-950/85 border border-rose-700 text-rose-200">
            {errorMsg}
          </div>
        </div>
      )}

      {/* Bottom Action Dock */}
      <footer className="shrink-0 bg-slate-900/95 border-t border-slate-800 px-3 py-2.5">
        <div className="max-w-2xl mx-auto">
          {view.street === 'showdown' && view.myHoleCards && myPlayer && !myPlayer.cardsPublic && (
            <div className="mb-2 flex items-center justify-center gap-3">
              <div className="flex gap-1">
                {view.myHoleCards.map(card => <PlayingCard key={card} card={card} size="xs" />)}
              </div>
              <span className="text-xs text-slate-300">仅自己可见</span>
              <button
                type="button"
                onClick={() => getSocket().emit('show_cards', { handId: view.handId }, (res) => {
                  if (!res.ok) showError(res.error || '亮牌失败');
                })}
                className="rounded-xl bg-amber-400 hover:bg-amber-300 px-5 py-3 text-sm font-bold text-slate-950"
              >
                亮牌
              </button>
            </div>
          )}
          {view.mySeat === null ? (
            <div className="py-2 text-center text-xs text-slate-400">
              点击桌边任意 <span className="text-emerald-300 font-semibold">+ 坐下</span> 空位加入牌局
            </div>
          ) : view.street === 'waiting' || view.street === 'showdown' ? (
            <div className="flex items-center gap-2">
              <button
                onClick={handleStandUp}
                className="px-4 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold"
              >
                站起离座
              </button>
              {isHost ? (
                <>
                  <button
                    onClick={() =>
                      getSocket().emit('add_bot', (res) => {
                        if (!res.ok) showError(res.error || '添加电脑失败');
                      })
                    }
                    className="px-3 py-3 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-semibold text-sm flex items-center gap-1 shrink-0"
                  >
                    <Bot className="w-4 h-4" />
                    <span>+ 加电脑</span>
                  </button>
                  {botPlayers.length > 0 && (
                    <button
                      onClick={handleRemoveLastBot}
                      className="px-3 py-3 rounded-xl bg-rose-900/80 hover:bg-rose-800 border border-rose-700/60 text-rose-100 font-semibold text-sm shrink-0"
                    >
                      - 减电脑
                    </button>
                  )}
                  <button
                    onClick={() =>
                      getSocket().emit('start_hand', (res) => {
                        if (!res.ok) showError(res.error || '无法开始');
                      })
                    }
                    className="flex-1 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm flex items-center justify-center gap-2"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>{view.street === 'waiting' ? '开始发牌' : '立即开始下一手'}</span>
                  </button>
                </>
              ) : (
                <div className="flex-1 py-3 text-center text-xs text-slate-400">
                  {view.players.filter((p) => p.stack > 0).length < 2
                    ? '等待至少 2 位有筹码的玩家入座…'
                    : view.isPaused
                    ? '房主已暂停发牌'
                    : '即将自动开始下一手…'}
                </div>
              )}
            </div>
          ) : isMyTurn && legal ? (
            <div className="space-y-2">
              {(legal.canBet || legal.canRaise) && legal.maxBetOrRaiseTo > legal.minBetOrRaiseTo && (
                <div className="flex items-center gap-2">
                  <div className="flex gap-1 shrink-0">
                    {[
                      { label: '最小', val: legal.minBetOrRaiseTo },
                      {
                        label: '1/2池',
                        val: Math.min(
                          legal.maxBetOrRaiseTo,
                          Math.max(legal.minBetOrRaiseTo, Math.round(view.currentBet + view.totalPot * 0.5))
                        ),
                      },
                      {
                        label: '满池',
                        val: Math.min(
                          legal.maxBetOrRaiseTo,
                          Math.max(legal.minBetOrRaiseTo, view.currentBet + view.totalPot)
                        ),
                      },
                      { label: 'All-in', val: legal.maxBetOrRaiseTo },
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        onClick={() => setRaiseInput(preset.val)}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs sm:text-sm font-medium text-slate-200"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                  <input
                    type="range"
                    min={legal.minBetOrRaiseTo}
                    max={legal.maxBetOrRaiseTo}
                    step={view.config.smallBlind}
                    value={raiseInput}
                    onChange={(e) => setRaiseInput(Number(e.target.value))}
                    className="min-w-0 flex-1 accent-emerald-500"
                  />
                  <span className="w-16 text-right text-sm sm:text-base font-bold text-amber-300">
                    {raiseInput}
                  </span>
                </div>
              )}

              <div className="grid grid-cols-3 gap-2">
                <button
                  disabled={!legal.canFold}
                  onClick={() => handleAction('fold')}
                  className="py-3.5 rounded-xl font-bold text-base bg-rose-900/70 hover:bg-rose-800 disabled:opacity-35 text-rose-100 border border-rose-700/60"
                >
                  弃牌
                </button>

                {legal.canCheck ? (
                  <button
                    onClick={() => handleAction('check')}
                    className="py-3.5 rounded-xl font-bold text-base bg-sky-700 hover:bg-sky-600 text-white"
                  >
                    过牌
                  </button>
                ) : (
                  <button
                    disabled={!legal.canCall}
                    onClick={() => handleAction('call')}
                    className="py-3.5 rounded-xl font-bold text-base bg-sky-700 hover:bg-sky-600 disabled:opacity-35 text-white"
                  >
                    跟注 {legal.callAmount}
                  </button>
                )}

                {legal.canBet || legal.canRaise ? (
                  <button
                    onClick={() => {
                      if (raiseInput >= legal.maxBetOrRaiseTo) handleAction('allin');
                      else handleAction(legal.canBet ? 'bet' : 'raise', raiseInput);
                    }}
                    className="py-3.5 rounded-xl font-bold text-base bg-emerald-600 hover:bg-emerald-500 text-white"
                  >
                    {raiseInput >= legal.maxBetOrRaiseTo
                      ? `All-in ${legal.maxBetOrRaiseTo}`
                      : `${legal.canBet ? '下注' : '加注'} ${raiseInput}`}
                  </button>
                ) : (
                  <button
                    disabled
                    className="py-3.5 rounded-xl font-bold text-base bg-slate-800 text-slate-500 border border-slate-700"
                  >
                    不可加注
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="py-2.5 text-center text-xs text-slate-400">
              等待其他玩家行动中…
            </div>
          )}
        </div>
      </footer>

      {/* Sit-down Buy-in Modal */}
      {buyInSeat !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-xs rounded-2xl bg-slate-900 border border-slate-700 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <span className="font-bold text-white">选择带入筹码</span>
              <button onClick={() => setBuyInSeat(null)} className="text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="text-center text-2xl font-black text-amber-300">{buyInAmount}</div>
            <input
              type="range"
              min={view.config.minBuyIn}
              max={view.config.maxBuyIn}
              step={view.config.bigBlind * 5}
              value={buyInAmount}
              onChange={(e) => setBuyInAmount(Number(e.target.value))}
              className="w-full accent-emerald-500"
            />
            <button
              onClick={handleSitDown}
              className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm"
            >
              确认入座
            </button>
          </div>
        </div>
      )}

      {rebuyOpen && myPlayer && (
        <RebuyModal player={myPlayer} config={view.config} street={view.street} onClose={() => setRebuyOpen(false)} />
      )}

      {/* Host Controls Modal */}
      {hostOpen && isHost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-700 p-5 space-y-4 max-h-[85dvh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <span className="font-bold text-white flex items-center gap-2">
                <Settings className="w-4 h-4 text-emerald-400" />
                <span>房主管理</span>
              </span>
              <button onClick={() => setHostOpen(false)} className="text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Pending Rebuys */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-400 flex items-center gap-1">
                <Bell className="w-3.5 h-3.5 text-amber-400" />
                <span>待审批补码 ({view.pendingRebuys.length})</span>
              </div>
              {view.pendingRebuys.length === 0 ? (
                <div className="text-xs text-slate-500 py-2">暂无补码申请</div>
              ) : (
                view.pendingRebuys.map((req) => (
                  <div
                    key={req.playerId}
                    className="flex items-center justify-between p-2.5 rounded-xl bg-slate-800 border border-slate-700 text-xs"
                  >
                    <span>
                      <strong>{req.nickname}</strong> 申请补码{' '}
                      <strong className="text-amber-300">{req.amount}</strong>
                    </span>
                    <div className="flex gap-1.5">
                      <button
                        onClick={() =>
                          getSocket().emit('approve_rebuy', { playerId: req.playerId, approve: true })
                        }
                        className="p-1.5 rounded-lg bg-emerald-600 text-white"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() =>
                          getSocket().emit('approve_rebuy', { playerId: req.playerId, approve: false })
                        }
                        className="p-1.5 rounded-lg bg-rose-700 text-white"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Pause & Blinds */}
            <div className="space-y-2 border-t border-slate-800 pt-3">
              <div className="text-xs font-semibold text-slate-400">盲注与节奏（下局生效）</div>
              <div className="grid grid-cols-4 gap-1.5">
                {[10, 20, 50, 100].map((bb) => (
                  <button
                    key={bb}
                    onClick={() =>
                      getSocket().emit('update_config', { smallBlind: bb / 2, bigBlind: bb })
                    }
                    className={`py-1.5 rounded-lg text-xs font-semibold border ${
                      view.config.bigBlind === bb
                        ? 'bg-emerald-600 border-emerald-400 text-white'
                        : 'bg-slate-800 border-slate-700 text-slate-300'
                    }`}
                  >
                    {bb / 2}/{bb}
                  </button>
                ))}
              </div>

              <button
                onClick={() => getSocket().emit('update_config', { isPaused: !view.isPaused })}
                className="w-full py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                {view.isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                <span>{view.isPaused ? '恢复自动连局' : '暂停自动连局'}</span>
              </button>
            </div>

            <div className="space-y-2">
              <SquidSettings
                config={view.squid?.pendingConfig ?? view.squid?.config ?? DEFAULT_SQUID_CONFIG}
                onChange={updateSquid}
              />
              {view.squid?.pendingConfig && (
                <p role="status" className="text-xs text-amber-300">新配置将在下一轮生效</p>
              )}
              {squidError && <p role="alert" className="text-xs text-rose-300">{squidError}</p>}
            </div>

            {/* Bot Controls */}
            <div className="space-y-2 border-t border-slate-800 pt-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-400 flex items-center gap-1">
                  <Bot className="w-3.5 h-3.5 text-sky-400" />
                  <span>电脑陪练 (AI)</span>
                </span>
                <button
                  onClick={() =>
                    getSocket().emit('add_bot', (res) => {
                      if (!res.ok) showError(res.error || '添加电脑失败');
                    })
                  }
                  className="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>添加电脑</span>
                </button>
              </div>
            </div>

            {/* Kick Seated Players */}
            <div className="space-y-2 border-t border-slate-800 pt-3">
              <div className="text-xs font-semibold text-slate-400">在座玩家</div>
              {view.players
                .filter((p) => p.playerId !== view.myPlayerId)
                .map((p) => (
                  <div
                    key={p.playerId}
                    className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-800/70 text-xs"
                  >
                    <span className="flex items-center gap-1.5">
                      <span>
                        {p.nickname} ({p.stack})
                      </span>
                      {p.isBot && (
                        <span className="text-[10px] px-1 py-0.5 rounded bg-sky-900/70 text-sky-300 border border-sky-700/60">
                          AI
                        </span>
                      )}
                    </span>
                    <button
                      onClick={() => {
                        if (p.isBot) {
                          getSocket().emit('remove_bot', { playerId: p.playerId });
                        } else {
                          getSocket().emit('kick_player', { playerId: p.playerId });
                        }
                      }}
                      className="text-rose-400 hover:text-rose-300 flex items-center gap-1"
                    >
                      <UserMinus className="w-3.5 h-3.5" />
                      <span>{p.isBot ? '移除电脑' : '移出'}</span>
                    </button>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {chatOpen && (
        <ChatDrawer
          messages={messages}
          canSend={!!myPlayer?.connected}
          targets={view.players
            .filter(p => p.playerId !== view.myPlayerId)
            .map(p => ({ playerId: p.playerId, nickname: p.nickname, isBot: p.isBot }))}
          onClose={() => setChatOpen(false)}
        />
      )}

      <LedgerModal
        open={ledgerOpen}
        ledger={view.ledger}
        handCount={view.handId}
        history={view.history}
        isHost={isHost}
        onClearHistory={() => {
          getSocket().emit('clear_history', (res) => {
            if (!res.ok) showError(res.error || '清空失败');
          });
        }}
        onClose={() => setLedgerOpen(false)}
      />
    </div>
  );
}

function OnlineSeatBadge({
  player,
  bubble,
  activeProp,
  canInteract,
  interactionOpen,
  onToggleInteraction,
  onSendInteraction,
  side,
  squid,
  pos,
  isSelf,
  isTurn,
  turnSecondsLeft,
  isWinner,
  isDealer,
  isSB,
  isBB,
  bigBlind,
  onRemoveBot,
}: {
  player: PublicPlayerView;
  bubble?: ChatMessage;
  activeProp?: InteractionId;
  canInteract?: boolean;
  interactionOpen?: boolean;
  onToggleInteraction?: () => void;
  onSendInteraction?: (propId: InteractionId) => void;
  side: 'left' | 'right';
  squid: TableStateView['squid'];
  pos: { top: string; left: string };
  isSelf: boolean;
  isTurn: boolean;
  turnSecondsLeft: number | null;
  isWinner: boolean;
  isDealer: boolean;
  isSB: boolean;
  isBB: boolean;
  bigBlind: number;
  onRemoveBot?: () => void;
}) {
  const isFolded = player.status === 'folded';
  const cardsToShow = player.revealedCards;
  const propMeta = activeProp ? INTERACTIONS.find(item => item.id === activeProp) : undefined;

  return (
    <div
      style={pos}
      data-anchor={pos.top}
      data-side={side}
      className="table-seat absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-0.5 z-10"
    >
      {player.hasCards && (!isFolded || player.cardsPublic) && (
        <div className={`seat-cards flex ${cardsToShow ? 'face-up' : 'face-down'} ${isSelf ? 'gap-1' : '-space-x-2'}`}>
          {cardsToShow ? (
            <>
              <PlayingCard card={cardsToShow[0]} size={isSelf ? 'lg' : 'xs'} highlight={isWinner} />
              <PlayingCard card={cardsToShow[1]} size={isSelf ? 'lg' : 'xs'} highlight={isWinner} />
            </>
          ) : (
            <>
              <PlayingCard faceDown size="xs" />
              <PlayingCard faceDown size="xs" />
            </>
          )}
        </div>
      )}

      <div
        onClick={canInteract ? onToggleInteraction : undefined}
        title={canInteract ? '点击发送互动道具' : undefined}
        className={`relative w-full min-w-[104px] sm:min-w-[132px] px-2.5 py-1.5 rounded-xl border text-center shadow-lg transition ${
          canInteract ? 'cursor-pointer hover:border-amber-400/70' : ''
        } ${
          isFolded
            ? 'bg-slate-900/70 border-slate-800'
            : isWinner
            ? 'bg-amber-950/90 border-amber-400 ring-2 ring-amber-400/50'
            : isTurn
            ? 'bg-slate-900 border-emerald-400 ring-2 ring-emerald-400/50'
            : 'bg-slate-900/90 border-slate-700'
        }`}
      >
        {propMeta && (
          <div
            className="pointer-events-none absolute -top-9 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/95 text-slate-950 text-xs font-bold shadow-lg animate-bounce whitespace-nowrap"
            role="status"
          >
            <span className="text-base leading-none">{propMeta.emoji}</span>
            <span>{propMeta.effect}</span>
          </div>
        )}
        {interactionOpen && onSendInteraction && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute -bottom-11 left-1/2 -translate-x-1/2 z-40 flex items-center gap-1 px-2 py-1 rounded-full bg-slate-900/95 border border-amber-400/70 shadow-xl whitespace-nowrap"
          >
            {INTERACTIONS.map(prop => (
              <button
                key={prop.id}
                type="button"
                title={prop.label}
                onClick={() => onSendInteraction(prop.id)}
                className="w-7 h-7 rounded-full hover:bg-slate-700 active:scale-90 flex items-center justify-center text-base transition"
              >
                {prop.emoji}
              </button>
            ))}
          </div>
        )}
        {bubble && (
          <div key={bubble.id} className="seat-chat-bubble" role="status" aria-label={player.nickname}>
            <span className="block truncate">{bubble.text}</span>
          </div>
        )}
        {onRemoveBot && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRemoveBot();
            }}
            title="移除此电脑"
            className="absolute -top-2 -left-2 w-5 h-5 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center justify-center shadow-md"
          >
            ×
          </button>
        )}
        <div className="text-xs sm:text-sm font-semibold text-slate-100 truncate max-w-[116px] mx-auto">
          {player.isBot && (
            <span className="mr-1 text-[10px] px-1 py-0.2 rounded bg-sky-900/80 text-sky-300 border border-sky-700/60">
              AI
            </span>
          )}
          {player.nickname}
          {!player.connected && !player.isBot && (
            <span className="ml-1 text-[10px] text-rose-400">(离线)</span>
          )}
        </div>
        <div className="text-sm sm:text-base font-bold text-amber-300">
          {player.stack > 0 ? (
            <>
              {player.stack}{' '}
              <span className="text-xs font-normal text-slate-400">
                ({Math.round(player.stack / Math.max(1, bigBlind))}BB)
              </span>
            </>
          ) : player.status === 'allin' ? (
            <span className="text-amber-400">ALL-IN</span>
          ) : (
            <span className="text-rose-400">0</span>
          )}
        </div>

        <SquidBadge squid={squid} playerId={player.playerId} />
        <div className="absolute -top-2 -right-1 flex gap-0.5">
          {isDealer && (
            <span className="w-4 h-4 rounded-full bg-white text-slate-900 text-[10px] font-black flex items-center justify-center shadow">
              D
            </span>
          )}
          {isSB && !isDealer && (
            <span className="px-1 h-4 rounded-full bg-sky-500 text-white text-[9px] font-bold flex items-center justify-center">
              SB
            </span>
          )}
          {isBB && (
            <span className="px-1 h-4 rounded-full bg-purple-600 text-white text-[9px] font-bold flex items-center justify-center">
              BB
            </span>
          )}
        </div>
      </div>

      {(!cardsToShow || isSelf) && (player.betThisStreet > 0 || player.lastAction || turnSecondsLeft !== null) && (
        <div className="px-2.5 py-0.5 rounded-full bg-black/75 border border-slate-700 text-xs font-medium text-slate-100 whitespace-nowrap flex items-center gap-1.5">
          {(player.betThisStreet > 0 || player.lastAction) && (
            <span>
              {player.lastAction ? ACTION_LABEL[player.lastAction] : ''}
              {player.betThisStreet > 0 ? ` ${player.betThisStreet}` : ''}
            </span>
          )}
          {turnSecondsLeft !== null && (
            <span className="text-emerald-400 font-bold">{turnSecondsLeft}s</span>
          )}
        </div>
      )}
    </div>
  );
}
