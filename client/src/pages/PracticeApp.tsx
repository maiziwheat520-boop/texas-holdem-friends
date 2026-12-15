import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Coins,
  Eye,
  EyeOff,
  Play,
  RotateCcw,
  Settings2,
  Sparkles,
  Trophy,
  AlertTriangle,
  ArrowLeft,
} from 'lucide-react';
import {
  analyzeSituationForCoach,
  decideBotAction,
  estimateBotThinkMs,
  evaluateUserDecision,
  getSeatPositionsMap,
  pickBotChatter,
  PokerTable,
  POSITION_DESC,
  type ActionFeedback,
  type ActionType,
  type BotProfile,
  type PublicPlayerView,
  type RoomConfig,
  type TablePosition,
  type TableStateView,
} from '@texas/shared';
import { PlayingCard } from '../components/PlayingCard';
import { PracticeSetupModal, type PracticeSettings } from '../components/PracticeSetupModal';
import { LedgerModal } from '../components/LedgerModal';
import { TutorialDrawer } from '../components/TutorialDrawer';

const BOT_ROSTER: BotProfile[] = [
  { playerId: 'bot1', nickname: '老张 · 紧凶', style: 'tag', tagline: 'TAG' },
  { playerId: 'bot2', nickname: '阿强 · 疯狗', style: 'lag', tagline: 'LAG' },
  { playerId: 'bot3', nickname: '小美 · 稳健', style: 'tight', tagline: '稳健' },
  { playerId: 'bot4', nickname: '大胖 · 开心果', style: 'calling', tagline: '爱跟注' },
  { playerId: 'bot5', nickname: '凯文 · 鲨鱼', style: 'tag', tagline: 'TAG' },
  { playerId: 'bot6', nickname: '莉莉 · 激进', style: 'lag', tagline: 'LAG' },
  { playerId: 'bot7', nickname: '陈哥 · 岩石', style: 'tight', tagline: '紧弱' },
  { playerId: 'bot8', nickname: '阿杰 · 娱乐', style: 'calling', tagline: '跟注站' },
];

const ACTION_LABEL: Record<ActionType, string> = {
  fold: '弃牌',
  check: '过牌',
  call: '跟注',
  bet: '下注',
  raise: '加注',
  allin: 'ALL-IN',
};

const BLIND_MULTIPLIERS = [1, 2, 3, 5, 8, 12, 20];

function computeBlindLevel(
  startingPlayers: number,
  alivePlayers: number,
  nextHandNumber: number
): number {
  // Hand-count progression: bump every 6 hands
  const byHands = Math.floor((Math.max(1, nextHandNumber) - 1) / 6);
  // Elimination progression: faster blinds as table shrinks
  let byElim = 0;
  if (alivePlayers <= 2 && startingPlayers > 2) byElim = 3;
  else if (alivePlayers <= Math.ceil(startingPlayers * 0.5) && startingPlayers >= 6) byElim = 2;
  else if (alivePlayers < startingPlayers) byElim = 1;

  return Math.min(BLIND_MULTIPLIERS.length - 1, Math.max(byHands, byElim));
}

const DEFAULT_SETTINGS: PracticeSettings = {
  playerCount: 6,
  smallBlind: 10,
  bigBlind: 20,
  startingStack: 2000,
  botSpeedMs: 650,
  showHints: true,
};

function createPracticeTable(settings: PracticeSettings): PokerTable {
  const config: RoomConfig = {
    smallBlind: settings.smallBlind,
    bigBlind: settings.bigBlind,
    defaultBuyIn: settings.startingStack,
    minBuyIn: Math.max(100, settings.bigBlind * 10),
    maxBuyIn: settings.startingStack * 10,
    turnTimeoutSec: 60,
    maxPlayers: settings.playerCount,
    autoStartDelaySec: 3,
  };

  const table = new PokerTable('PRACTICE', 'human', config);
  table.sitDown('human', '我', 0, settings.startingStack);

  for (let i = 1; i < settings.playerCount; i++) {
    const bot = BOT_ROSTER[i - 1];
    table.sitDown(bot.playerId, bot.nickname, i, settings.startingStack);
  }
  table.startHand();
  return table;
}

function getSeatPositions(count: number): { top: string; left: string }[] {
  if (count === 2) {
    return [
      { top: '87%', left: '50%' },
      { top: '13%', left: '50%' },
    ];
  }
  if (count === 6) {
    return [
      { top: '87%', left: '50%' },
      { top: '66%', left: '13%' },
      { top: '24%', left: '15%' },
      { top: '10%', left: '50%' },
      { top: '24%', left: '85%' },
      { top: '66%', left: '87%' },
    ];
  }
  return [
    { top: '87%', left: '50%' },
    { top: '76%', left: '16%' },
    { top: '48%', left: '9%' },
    { top: '20%', left: '18%' },
    { top: '8%', left: '38%' },
    { top: '8%', left: '62%' },
    { top: '20%', left: '82%' },
    { top: '48%', left: '91%' },
    { top: '76%', left: '84%' },
  ];
}

export default function PracticeApp({ onExit }: { onExit?: () => void }) {
  const [settings, setSettings] = useState<PracticeSettings>(DEFAULT_SETTINGS);
  const tableRef = useRef<PokerTable | null>(null);
  if (!tableRef.current) {
    tableRef.current = createPracticeTable(DEFAULT_SETTINGS);
  }

  const [view, setView] = useState<TableStateView>(() => tableRef.current!.getPlayerView('human'));
  const [raiseInput, setRaiseInput] = useState<number>(DEFAULT_SETTINGS.bigBlind * 2);
  const [setupOpen, setSetupOpen] = useState(false);
  const [ledgerOpen, setLedgerOpen] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastFeedback, setLastFeedback] = useState<ActionFeedback | null>(null);
  const [handDecisions, setHandDecisions] = useState<{ street: string; feedback: ActionFeedback }[]>([]);
  const [trainingStats, setTrainingStats] = useState({ good: 0, mistake: 0 });
  const [blindLevelIdx, setBlindLevelIdx] = useState(0);
  const [blindNotice, setBlindNotice] = useState<string | null>(null);
  const [actionFeed, setActionFeed] = useState<string[]>([]);
  const [preflopAggressorId, setPreflopAggressorId] = useState<string | null>(null);
  const [chatterMap, setChatterMap] = useState<Record<string, string>>({});

  const triggerChatter = useCallback((playerId: string, style: BotProfile['style'], event: 'allin' | 'big_win' | 'raise') => {
    const text = pickBotChatter(style, event);
    if (!text) return;
    setChatterMap((prev) => ({ ...prev, [playerId]: text }));
    window.setTimeout(() => {
      setChatterMap((prev) => {
        if (prev[playerId] !== text) return prev;
        const next = { ...prev };
        delete next[playerId];
        return next;
      });
    }, 2400);
  }, []);

  const syncView = useCallback(() => {
    const t = tableRef.current!;
    const next = t.getPlayerView('human');
    setView(next);
    if (next.legalActions) {
      setRaiseInput(next.legalActions.minBetOrRaiseTo);
    }
  }, []);

  const resetTable = useCallback((nextSettings: PracticeSettings) => {
    setSettings(nextSettings);
    tableRef.current = createPracticeTable(nextSettings);
    setErrorMsg(null);
    setLastFeedback(null);
    setHandDecisions([]);
    setTrainingStats({ good: 0, mistake: 0 });
    setBlindLevelIdx(0);
    setBlindNotice(null);
    setActionFeed([]);
    setPreflopAggressorId(null);
    setChatterMap({});
    syncView();
  }, [syncView]);

  const positionMap = useMemo(() => {
    const activeSeats = view.players
      .filter((p) => p.hasCards || p.seat === view.dealerSeat)
      .map((p) => p.seat)
      .sort((a, b) => a - b);
    return getSeatPositionsMap(activeSeats, view.dealerSeat, view.smallBlindSeat, view.bigBlindSeat);
  }, [view.players, view.dealerSeat, view.smallBlindSeat, view.bigBlindSeat]);

  const myPosition: TablePosition = positionMap.get(view.mySeat ?? 0) ?? 'BTN';

  const coachAnalysis = useMemo(() => {
    if (!settings.showHints) return null;
    return analyzeSituationForCoach({
      holeCards: view.myHoleCards,
      communityCards: view.communityCards,
      street: view.street,
      position: myPosition,
      legal: view.legalActions,
      potSize: view.totalPot,
      currentBet: view.currentBet,
      bigBlind: view.config.bigBlind,
    });
  }, [
    settings.showHints,
    view.config.bigBlind,
    view.myHoleCards,
    view.communityCards,
    view.street,
    myPosition,
    view.legalActions,
    view.totalPot,
    view.currentBet,
  ]);

  const handleStartNextHand = useCallback(() => {
    const t = tableRef.current!;
    const human = t.getPlayerById('human');
    if (human && human.stack <= 0) {
      setErrorMsg('你的筹码已用完，请点击下方「新开一桌」重新开始');
      return;
    }
    const aliveCount = t.getSeatedPlayers().filter((p) => p.stack > 0).length;
    if (aliveCount < 2) {
      setErrorMsg('桌上所有对手已被你淘汰！点击下方「新开一桌」开始新挑战');
      return;
    }

    const nextLevel = computeBlindLevel(settings.playerCount, aliveCount, t.handId + 1);
    if (nextLevel > blindLevelIdx) {
      const mult = BLIND_MULTIPLIERS[nextLevel];
      t.config.smallBlind = settings.smallBlind * mult;
      t.config.bigBlind = settings.bigBlind * mult;
      setBlindLevelIdx(nextLevel);
      setBlindNotice(
        `⚡ 涨盲至 Lv.${nextLevel + 1}：${t.config.smallBlind} / ${t.config.bigBlind}（当前剩余 ${aliveCount} 人）`
      );
    } else {
      setBlindNotice(null);
    }

    setErrorMsg(null);
    setLastFeedback(null);
    setHandDecisions([]);
    setActionFeed([]);
    setPreflopAggressorId(null);
    t.startHand();
    syncView();
  }, [blindLevelIdx, settings.bigBlind, settings.playerCount, settings.smallBlind, syncView]);

  const handleHumanAction = (action: ActionType, amount?: number) => {
    try {
      setErrorMsg(null);
      if (view.legalActions) {
        const feedback = evaluateUserDecision({
          action,
          amount,
          analysis: coachAnalysis,
          legal: view.legalActions,
          street: view.street,
          holeCards: view.myHoleCards,
        });
        setLastFeedback(feedback);
        const streetLabel: Record<string, string> = {
          preflop: '翻前',
          flop: '翻牌',
          turn: '转牌',
          river: '河牌',
        };
        setHandDecisions((prev) => [
          ...prev,
          { street: streetLabel[view.street] ?? view.street, feedback },
        ]);
        if (feedback.grade === 'good') {
          setTrainingStats((s) => ({ ...s, good: s.good + 1 }));
        } else if (feedback.grade === 'mistake') {
          setTrainingStats((s) => ({ ...s, mistake: s.mistake + 1 }));
        }
      }
      if (view.street === 'preflop' && (action === 'raise' || action === 'bet' || action === 'allin')) {
        setPreflopAggressorId('human');
      }
      tableRef.current!.applyAction('human', action, amount);
      const posTag = positionMap.get(view.mySeat ?? 0) ?? '';
      const amtText = amount && (action === 'bet' || action === 'raise') ? ` ${amount}` : '';
      setActionFeed((prev) => [...prev.slice(-2), `我(${posTag}) ${ACTION_LABEL[action]}${amtText}`]);
      syncView();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '操作失败');
    }
  };

  useEffect(() => {
    if (view.street === 'waiting' || view.street === 'showdown') return;
    if (view.currentTurnSeat === null || view.currentTurnSeat === view.mySeat) return;

    const actor = view.players.find((p) => p.seat === view.currentTurnSeat);
    if (!actor) return;

    const t = tableRef.current!;
    const internalActor = t.getPlayerById(actor.playerId);
    if (!internalActor) return;
    const legalNow = t.getLegalActions(internalActor);
    const delayMs = estimateBotThinkMs({
      baseMs: settings.botSpeedMs,
      street: view.street,
      callAmount: legalNow.callAmount,
      bigBlind: view.config.bigBlind,
      stack: internalActor.stack,
    });

    const timer = window.setTimeout(() => {
      const table = tableRef.current!;
      const internal = table.getPlayerById(actor.playerId);
      if (!internal || table.currentTurnSeat !== internal.seat || !internal.holeCards) return;

      const botMeta = BOT_ROSTER.find((b) => b.playerId === actor.playerId);
      const style = botMeta?.style ?? 'tag';
      const decision = decideBotAction({
        holeCards: internal.holeCards,
        communityCards: table.communityCards,
        street: table.street,
        legal: table.getLegalActions(internal),
        potSize: view.totalPot,
        currentBet: table.currentBet,
        stack: internal.stack,
        bigBlind: view.config.bigBlind,
        style,
        position: positionMap.get(internal.seat),
        isPreflopAggressor: preflopAggressorId === internal.playerId,
      });

      if (table.street === 'preflop' && (decision.action === 'raise' || decision.action === 'bet' || decision.action === 'allin')) {
        setPreflopAggressorId(internal.playerId);
      }
      if (decision.action === 'allin') {
        triggerChatter(internal.playerId, style, 'allin');
      } else if (decision.action === 'raise') {
        triggerChatter(internal.playerId, style, 'raise');
      }

      table.applyAction(internal.playerId, decision.action, decision.amount);
      if (table.street === 'showdown' && table.lastWinners.length > 0) {
        for (const w of table.lastWinners[0].winners) {
          if (w.playerId !== 'human' && w.amountWon >= view.config.bigBlind * 12) {
            const winBot = BOT_ROSTER.find((b) => b.playerId === w.playerId);
            if (winBot) triggerChatter(w.playerId, winBot.style, 'big_win');
          }
        }
      }
      const botPos = positionMap.get(internal.seat) ?? '';
      const shortName = actor.nickname.split(' ')[0];
      const amtText =
        decision.amount && (decision.action === 'bet' || decision.action === 'raise')
          ? ` ${decision.amount}`
          : '';
      setActionFeed((prev) => [
        ...prev.slice(-2),
        `${shortName}(${botPos}) ${ACTION_LABEL[decision.action]}${amtText}`,
      ]);
      syncView();
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [
    view.handId,
    view.actionSeq,
    view.street,
    view.currentTurnSeat,
    view.mySeat,
    view.players,
    view.totalPot,
    view.config.bigBlind,
    settings.botSpeedMs,
    preflopAggressorId,
    positionMap,
    triggerChatter,
    syncView,
  ]);

  const seatPositions = useMemo(() => getSeatPositions(settings.playerCount), [settings.playerCount]);
  const humanPlayer = view.players.find((p) => p.playerId === 'human');
  const alivePlayersCount = view.players.filter((p) => p.stack > 0).length;
  const isTableCleared = (view.street === 'showdown' || view.street === 'waiting') && alivePlayersCount < 2 && (humanPlayer?.stack ?? 0) > 0;
  const isHumanBusted = (view.street === 'showdown' || view.street === 'waiting') && (humanPlayer?.stack ?? 0) <= 0;
  const winnerIds = useMemo(() => {
    const set = new Set<string>();
    for (const pot of view.lastWinners) {
      for (const w of pot.winners) set.add(w.playerId);
    }
    return set;
  }, [view.lastWinners]);

  const isMyTurn = view.currentTurnSeat !== null && view.currentTurnSeat === view.mySeat && view.legalActions !== null;
  const legal = view.legalActions;

  // Desktop keyboard shortcuts: F = Fold, C = Check/Call, R = Bet/Raise, Space = Next hand
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (setupOpen || ledgerOpen || tutorialOpen) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const key = e.key.toLowerCase();

      if (key === ' ' && (view.street === 'showdown' || view.street === 'waiting')) {
        e.preventDefault();
        if (isHumanBusted || isTableCleared) resetTable(settings);
        else handleStartNextHand();
        return;
      }

      if (!isMyTurn || !legal) return;
      if (key === 'f' && legal.canFold) {
        handleHumanAction('fold');
      } else if (key === 'c') {
        if (legal.canCheck) handleHumanAction('check');
        else if (legal.canCall) handleHumanAction('call');
      } else if (key === 'r' && (legal.canBet || legal.canRaise)) {
        if (raiseInput >= legal.maxBetOrRaiseTo) handleHumanAction('allin');
        else handleHumanAction(legal.canBet ? 'bet' : 'raise', raiseInput);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <div className="h-dvh flex flex-col bg-slate-950 text-slate-100 overflow-hidden">
      {/* Top Bar */}
      <header className="shrink-0 flex items-center justify-between px-3 py-2 bg-slate-900/90 border-b border-slate-800">
        <div className="flex items-center gap-2">
          {onExit && (
            <button
              onClick={onExit}
              title="返回联机入口"
              className="p-1.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-300 hover:text-white"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <span className="font-bold text-emerald-400 tracking-tight text-sm sm:text-base">
            德州练习器
          </span>
          <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
            {alivePlayersCount}/{settings.playerCount}人 · Lv.{blindLevelIdx + 1} ({view.config.smallBlind}/{view.config.bigBlind}) · #{view.handId}
          </span>
          {(trainingStats.good > 0 || trainingStats.mistake > 0) && (
            <span className="inline-flex items-center gap-1.5 text-[11px] px-2 py-0.5 rounded-full bg-slate-800/80 border border-slate-700">
              <span className="text-emerald-400">+EV {trainingStats.good}</span>
              <span className="text-slate-600">/</span>
              <span className="text-rose-400">失误 {trainingStats.mistake}</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setTutorialOpen(true)}
            className="p-2 rounded-lg bg-emerald-950/70 border border-emerald-700/60 text-emerald-300 hover:bg-emerald-900/60 flex items-center gap-1 text-xs"
          >
            <BookOpen className="w-4 h-4" />
            <span className="hidden sm:inline">教程</span>
          </button>

          <button
            onClick={() => setSettings((s) => ({ ...s, showHints: !s.showHints }))}
            title="切换教练分析"
            className={`p-2 rounded-lg border text-xs flex items-center gap-1 transition ${
              settings.showHints
                ? 'bg-sky-950/60 border-sky-700 text-sky-300'
                : 'bg-slate-800 border-slate-700 text-slate-400'
            }`}
          >
            {settings.showHints ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
            <span className="hidden sm:inline">教练</span>
          </button>

          <button
            onClick={() => setLedgerOpen(true)}
            className="p-2 rounded-lg bg-slate-800 border border-slate-700 text-amber-300 hover:bg-slate-750 flex items-center gap-1 text-xs"
          >
            <Trophy className="w-4 h-4" />
            <span className="hidden sm:inline">战绩</span>
          </button>

          <button
            onClick={() => setSetupOpen(true)}
            className="p-2 rounded-lg bg-slate-800 border border-slate-700 text-slate-200 hover:bg-slate-750 flex items-center gap-1 text-xs"
          >
            <Settings2 className="w-4 h-4" />
            <span className="hidden sm:inline">设置</span>
          </button>
        </div>
      </header>

      {/* Main Felt Table */}
      <main className="relative flex-1 flex items-center justify-center px-2 py-2 overflow-hidden">
        <div className="relative w-full max-w-4xl h-full max-h-[520px] flex items-center justify-center">
          <div className="w-[82%] h-[68%] rounded-[999px] bg-gradient-to-b from-emerald-800 to-emerald-950 border-[10px] border-amber-950/90 shadow-[inset_0_0_50px_rgba(0,0,0,0.6),0_15px_40px_rgba(0,0,0,0.7)] flex flex-col items-center justify-center gap-2 px-4">
            <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/45 border border-amber-500/30 text-amber-300 text-xs sm:text-sm font-semibold">
              <Coins className="w-3.5 h-3.5" />
              <span>底池: {view.totalPot}</span>
            </div>

            {actionFeed.length > 0 && view.street !== 'showdown' && (
              <div className="text-[10px] text-emerald-200/80 bg-black/30 px-2.5 py-0.5 rounded-full truncate max-w-full">
                {actionFeed.join('  →  ')}
              </div>
            )}

            <div className="flex items-center justify-center gap-1.5 sm:gap-2 min-h-[70px]">
              {Array.from({ length: 5 }).map((_, idx) => {
                const card = view.communityCards[idx];
                return card ? (
                  <PlayingCard key={`${idx}-${card}`} card={card} size="md" />
                ) : (
                  <div
                    key={idx}
                    className="w-12 h-[68px] rounded-lg border border-emerald-600/30 bg-emerald-950/35"
                  />
                );
              })}
            </div>

            {view.street === 'showdown' && view.lastWinners.length > 0 && (
              <div className="mt-1 px-3 py-1 rounded-xl bg-black/65 border border-amber-400/40 text-center max-w-xs">
                {view.lastWinners.map((pot, i) => (
                  <div key={i} className="text-xs text-amber-200 leading-snug">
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

          {seatPositions.map((pos, seatIdx) => {
            const player = view.players.find((p) => p.seat === seatIdx);
            if (!player) return null;

            return (
              <SeatBadge
                key={player.playerId}
                player={player}
                pos={pos}
                positionTag={positionMap.get(seatIdx)}
                bigBlind={view.config.bigBlind}
                chatter={chatterMap[player.playerId]}
                isBusted={
                  player.stack <= 0 &&
                  (view.street === 'showdown' ||
                    view.street === 'waiting' ||
                    player.status === 'waiting' ||
                    player.status === 'folded')
                }
                isHuman={player.playerId === 'human'}
                isTurn={view.currentTurnSeat === seatIdx}
                isWinner={winnerIds.has(player.playerId)}
                isDealer={view.dealerSeat === seatIdx}
                isSB={view.smallBlindSeat === seatIdx}
                isBB={view.bigBlindSeat === seatIdx}
              />
            );
          })}
        </div>
      </main>

      {/* Objective Context Strip (Pre-decision) & Post-decision Coaching Feedback */}
      <div className="shrink-0 px-3 pb-1.5 flex flex-col items-center gap-1 max-w-2xl mx-auto w-full">
        {errorMsg && (
          <div className="w-full text-center text-xs px-3 py-1 rounded-lg bg-rose-950/80 border border-rose-700 text-rose-200">
            {errorMsg}
          </div>
        )}

        {blindNotice && (
          <div className="w-full text-center text-xs px-3 py-1 rounded-lg bg-amber-950/80 border border-amber-600/70 text-amber-200 font-semibold">
            {blindNotice}
          </div>
        )}

        {settings.showHints && view.street === 'showdown' && handDecisions.length > 0 ? (
          <div className="w-full text-xs px-3 py-2 rounded-xl border border-slate-700 bg-slate-900/95 text-slate-200 flex flex-col gap-1.5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-1">
              <span className="font-bold text-emerald-300">
                本手动作总评（共 {handDecisions.length} 步）
              </span>
              <span className="text-[11px] text-slate-400">
                +EV {handDecisions.filter((d) => d.feedback.grade === 'good').length} · 失误{' '}
                {handDecisions.filter((d) => d.feedback.grade === 'mistake').length}
              </span>
            </div>
            <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
              {handDecisions.map((item, idx) => (
                <div
                  key={idx}
                  className={`px-2 py-1.5 rounded-lg border text-[11px] ${
                    item.feedback.grade === 'good'
                      ? 'bg-emerald-950/50 border-emerald-800/60 text-emerald-200'
                      : item.feedback.grade === 'mistake'
                      ? 'bg-rose-950/50 border-rose-800/60 text-rose-200'
                      : 'bg-slate-800/60 border-slate-700/60 text-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 font-semibold">
                    <span>
                      [{item.street}] {item.feedback.title}
                    </span>
                    <span className="shrink-0 opacity-90">
                      你选: {item.feedback.yourActionLabel} / 推荐: {item.feedback.recommendedActionLabel}
                    </span>
                  </div>
                  {item.feedback.explanation && (
                    <div className="opacity-85 mt-0.5">{item.feedback.explanation}</div>
                  )}
                </div>
              ))}
            </div>
          </div>
        ) : (
          settings.showHints &&
          lastFeedback && (
            <div
              className={`w-full text-xs px-3 py-2 rounded-xl border flex flex-col gap-1 ${
                lastFeedback.grade === 'good'
                  ? 'bg-emerald-950/80 border-emerald-700/70 text-emerald-200'
                  : lastFeedback.grade === 'mistake'
                  ? 'bg-rose-950/80 border-rose-700/70 text-rose-200'
                  : 'bg-slate-800/90 border-slate-700 text-slate-200'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-bold">
                  {lastFeedback.grade === 'mistake' ? (
                    <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
                  )}
                  <span>{lastFeedback.title}</span>
                </div>
                <div className="flex items-center gap-1.5 text-[11px] shrink-0">
                  <span className="px-1.5 py-0.5 rounded bg-black/35">
                    你选: {lastFeedback.yourActionLabel}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-black/35 text-amber-300">
                    推荐: {lastFeedback.recommendedActionLabel}
                  </span>
                </div>
              </div>
              {lastFeedback.mathSummary && (
                <div className="text-[11px] opacity-80">{lastFeedback.mathSummary}</div>
              )}
              {lastFeedback.explanation && (
                <div className="opacity-95 leading-snug">{lastFeedback.explanation}</div>
              )}
            </div>
          )
        )}

        {isMyTurn && view.myHoleCards && (
          <div className="w-full text-xs px-3 py-1 rounded-xl border border-slate-800 bg-slate-900/80 text-slate-300 flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
              <span>你的位置：{POSITION_DESC[myPosition]}</span>
            </span>
            <span className="text-[11px] text-slate-400">
              {settings.showHints ? '做出选择后将自动评分' : '教练评分已关闭'}
            </span>
          </div>
        )}
      </div>

      {/* Bottom Action Dock */}
      <footer className="shrink-0 bg-slate-900/95 border-t border-slate-800 px-3 py-2.5">
        <div className="max-w-2xl mx-auto">
          {view.street === 'showdown' || view.street === 'waiting' ? (
            <div className="flex items-center gap-2">
              {isHumanBusted ? (
                <button
                  onClick={() => resetTable(settings)}
                  className="flex-1 py-3 rounded-xl bg-rose-700 hover:bg-rose-600 text-white font-bold flex items-center justify-center gap-2 shadow-lg"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>筹码归零（已淘汰）· 新开一桌</span>
                </button>
              ) : isTableCleared ? (
                <button
                  onClick={() => resetTable(settings)}
                  className="flex-1 py-3 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold flex items-center justify-center gap-2 shadow-lg"
                >
                  <Trophy className="w-4 h-4" />
                  <span>恭喜清台！所有对手已淘汰 · 新开一桌</span>
                </button>
              ) : (
                <button
                  onClick={handleStartNextHand}
                  className="flex-1 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center justify-center gap-2 shadow-lg"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>下一手牌（剩余 {alivePlayersCount} 人）</span>
                </button>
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
                        className="px-2 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-medium text-slate-200"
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
                    className="flex-1 accent-emerald-500"
                  />
                  <span className="w-14 text-right text-xs font-bold text-amber-300">
                    {raiseInput}
                  </span>
                </div>
              )}

              <div className="grid grid-cols-3 gap-2">
                <button
                  disabled={!legal.canFold}
                  onClick={() => handleHumanAction('fold')}
                  className="py-3 rounded-xl font-bold text-sm bg-rose-900/70 hover:bg-rose-800 disabled:opacity-35 text-rose-100 border border-rose-700/60"
                >
                  弃牌
                </button>

                {legal.canCheck ? (
                  <button
                    onClick={() => handleHumanAction('check')}
                    className="py-3 rounded-xl font-bold text-sm bg-sky-700 hover:bg-sky-600 text-white"
                  >
                    过牌
                  </button>
                ) : (
                  <button
                    disabled={!legal.canCall}
                    onClick={() => handleHumanAction('call')}
                    className="py-3 rounded-xl font-bold text-sm bg-sky-700 hover:bg-sky-600 disabled:opacity-35 text-white"
                  >
                    跟注 {legal.callAmount}
                  </button>
                )}

                {legal.canBet || legal.canRaise ? (
                  <button
                    onClick={() => {
                      if (raiseInput >= legal.maxBetOrRaiseTo) {
                        handleHumanAction('allin');
                      } else {
                        handleHumanAction(legal.canBet ? 'bet' : 'raise', raiseInput);
                      }
                    }}
                    className="py-3 rounded-xl font-bold text-sm bg-emerald-600 hover:bg-emerald-500 text-white"
                  >
                    {raiseInput >= legal.maxBetOrRaiseTo
                      ? `All-in ${legal.maxBetOrRaiseTo}`
                      : `${legal.canBet ? '下注' : '加注'} ${raiseInput}`}
                  </button>
                ) : (
                  <button
                    disabled
                    className="py-3 rounded-xl font-bold text-sm bg-slate-800 text-slate-500 border border-slate-700"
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

      <PracticeSetupModal
        open={setupOpen}
        current={settings}
        onClose={() => setSetupOpen(false)}
        onApply={resetTable}
      />

      <LedgerModal
        open={ledgerOpen}
        ledger={view.ledger}
        handCount={view.handId}
        onClose={() => setLedgerOpen(false)}
      />

      <TutorialDrawer
        open={tutorialOpen}
        onClose={() => setTutorialOpen(false)}
      />
    </div>
  );
}

interface SeatBadgeProps {
  player: PublicPlayerView;
  pos: { top: string; left: string };
  positionTag?: TablePosition;
  bigBlind: number;
  chatter?: string;
  isBusted: boolean;
  isHuman: boolean;
  isTurn: boolean;
  isWinner: boolean;
  isDealer: boolean;
  isSB: boolean;
  isBB: boolean;
}

function SeatBadge({
  player,
  pos,
  positionTag,
  bigBlind,
  chatter,
  isBusted,
  isHuman,
  isTurn,
  isWinner,
  isDealer,
  isSB,
  isBB,
}: SeatBadgeProps) {
  const isFolded = player.status === 'folded';
  const cardsToShow = player.revealedCards;

  return (
    <div
      style={{ top: pos.top, left: pos.left }}
      className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-1 z-10"
    >
      {chatter && (
        <div className="px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-bold shadow-md whitespace-nowrap animate-bounce">
          {chatter}
        </div>
      )}
      {player.hasCards && !isFolded && (
        <div className={`flex ${isHuman ? 'gap-1' : '-space-x-2'}`}>
          {cardsToShow ? (
            <>
              <PlayingCard card={cardsToShow[0]} size={isHuman ? 'md' : 'xs'} highlight={isWinner} />
              <PlayingCard card={cardsToShow[1]} size={isHuman ? 'md' : 'xs'} highlight={isWinner} />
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
        className={`relative min-w-[96px] sm:min-w-[116px] px-2.5 py-1 rounded-xl border text-center shadow-lg transition ${
          isFolded
            ? 'bg-slate-900/60 border-slate-800 opacity-55'
            : isWinner
            ? 'bg-amber-950/90 border-amber-400 ring-2 ring-amber-400/50'
            : isTurn
            ? 'bg-slate-900 border-emerald-400 ring-2 ring-emerald-400/50'
            : 'bg-slate-900/90 border-slate-700'
        }`}
      >
        <div className="text-[11px] font-semibold text-slate-200 truncate max-w-[104px] mx-auto">
          {positionTag && (
            <span className="mr-1 text-[9px] px-1 py-0.2 rounded bg-slate-800 text-emerald-300 border border-slate-700">
              {positionTag}
            </span>
          )}
          {player.nickname}
        </div>
        <div className="text-xs font-bold text-amber-300">
          {player.stack > 0 ? (
            <>
              {player.stack}{' '}
              <span className="text-[10px] font-normal text-slate-400">
                ({Math.round(player.stack / Math.max(1, bigBlind))}BB)
              </span>
            </>
          ) : isBusted ? (
            <span className="text-rose-400">已淘汰</span>
          ) : (
            <span className="text-amber-400">ALL-IN</span>
          )}
        </div>

        <div className="absolute -top-2 -right-2 flex gap-0.5">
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

      {(player.betThisStreet > 0 || player.lastAction) && (
        <div className="px-2 py-0.5 rounded-full bg-black/70 border border-slate-700 text-[10px] font-medium text-slate-200 whitespace-nowrap">
          {player.lastAction ? ACTION_LABEL[player.lastAction] : ''}
          {player.betThisStreet > 0 ? ` ${player.betThisStreet}` : ''}
        </div>
      )}
    </div>
  );
}
