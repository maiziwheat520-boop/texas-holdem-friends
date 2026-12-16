import type {
  ActionType,
  Card,
  LedgerEntry,
  LegalActionsInfo,
  PlayerStatus,
  PotInfo,
  PublicPlayerView,
  Rank,
  RoomConfig,
  SquidConfig,
  SquidRoundState,
  Street,
  Suit,
  TableStateView,
  WinnerInfo,
} from '../types.js';
import { calculatePots, distributePots, type ShowdownPlayer } from './pot.js';
import {
  createSquidRound, DEFAULT_SQUID_CONFIG, mergeSquidConfig, prepareSquidHand, resolveSquidHand,
} from './squid.js';

const SUITS: Suit[] = ['s', 'h', 'd', 'c'];
const RANKS: Rank[] = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];

export interface InternalPlayer {
  playerId: string;
  nickname: string;
  seat: number;
  stack: number;
  totalBuyIn: number;
  betThisStreet: number;
  totalBetThisHand: number;
  status: PlayerStatus;
  connected: boolean;
  holeCards: [Card, Card] | null;
  revealedCards: [Card, Card] | null;
  lastAction?: ActionType;
  lastActionAmount?: number;
}

export function getRebuyRules(config: RoomConfig, player: Pick<PublicPlayerView, 'stack' | 'status'>, street: Street) {
  const maxAllowed = Math.max(0, config.maxBuyIn - player.stack);
  const minRebuy = Math.min(config.minBuyIn, maxAllowed);
  const active = street !== 'waiting' && street !== 'showdown' &&
    (player.status === 'playing' || player.status === 'allin');
  const blockedReason = maxAllowed <= 0
    ? `当前筹码已达桌面上限 ${config.maxBuyIn}，无需补码`
    : active ? '当前手牌尚未结束，请在摊牌或弃牌后再补码' : null;
  return { minRebuy, maxAllowed, blockedReason };
}

export function rebuyAmountError(amount: number, rules: ReturnType<typeof getRebuyRules>): string | null {
  const { minRebuy, maxAllowed, blockedReason } = rules;
  if (blockedReason) return blockedReason;
  return Number.isSafeInteger(amount) && amount > 0 && amount >= minRebuy && amount <= maxAllowed
    ? null
    : minRebuy === maxAllowed
      ? `本次只能补 ${maxAllowed} 筹码至桌面上限`
      : `补码金额必须是 ${minRebuy} 到 ${maxAllowed} 之间的整数`;
}

function secureRandomInt(maxExclusive: number): number {
  const arr = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / maxExclusive) * maxExclusive;
  let val = 0;
  do {
    globalThis.crypto.getRandomValues(arr);
    val = arr[0];
  } while (val >= limit);
  return val % maxExclusive;
}

export function createShuffledDeck(): Card[] {
  const deck: Card[] = [];
  for (const r of RANKS) {
    for (const s of SUITS) {
      deck.push(`${r}${s}`);
    }
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = secureRandomInt(i + 1);
    const tmp = deck[i];
    deck[i] = deck[j];
    deck[j] = tmp;
  }
  return deck;
}

export class PokerTable {
  readonly roomCode: string;
  hostPlayerId: string;
  config: RoomConfig;
  squid: SquidRoundState;
  isPaused = false;

  handId = 0;
  actionSeq = 0;
  street: Street = 'waiting';
  communityCards: Card[] = [];
  pots: PotInfo[] = [];
  dealerSeat: number | null = null;
  smallBlindSeat: number | null = null;
  bigBlindSeat: number | null = null;
  currentTurnSeat: number | null = null;
  turnDeadlineMs: number | null = null;
  currentBet = 0;
  minRaise: number;
  lastWinners: WinnerInfo[] = [];

  private seats: (InternalPlayer | null)[];
  private deck: Card[] = [];
  private actedThisStreet = new Set<string>();
  private deckProvider: () => Card[];
  private historicalBuyIns = new Map<string, { nickname: string; totalBuyIn: number; cashedOut: number }>();

  constructor(
    roomCode: string,
    hostPlayerId: string,
    config: RoomConfig,
    deckProvider: () => Card[] = createShuffledDeck
  ) {
    this.roomCode = roomCode;
    this.hostPlayerId = hostPlayerId;
    this.config = { ...config };
    this.squid = createSquidRound(DEFAULT_SQUID_CONFIG, [], config.bigBlind);
    this.minRaise = config.bigBlind;
    this.seats = Array.from({ length: config.maxPlayers }, () => null);
    this.deckProvider = deckProvider;
  }

  getSeatedPlayers(): InternalPlayer[] {
    return this.seats.filter((p): p is InternalPlayer => p !== null);
  }

  getPlayerById(playerId: string): InternalPlayer | null {
    return this.seats.find((p) => p?.playerId === playerId) ?? null;
  }

  private eligiblePlayers(): InternalPlayer[] {
    return this.getSeatedPlayers().filter(p => p.stack > 0 && p.status !== 'away');
  }

  private refreshWaitingSquid(config?: SquidConfig): void {
    const round = this.squid;
    const waiting = this.street === 'waiting' || (this.street === 'showdown' && round.isFirstHand);
    if (waiting && !round.pendingConfig) {
      this.squid = createSquidRound(config ?? round.config, this.eligiblePlayers(), this.config.bigBlind,
        round.roundNumber, round.lastSettlement);
    } else if (config) {
      round.pendingConfig = config;
    }
  }

  updateSquidConfig(patch: Partial<SquidConfig>): void {
    const round = this.squid;
    this.refreshWaitingSquid(mergeSquidConfig(round.pendingConfig ?? round.config, patch));
  }

  sitDown(playerId: string, nickname: string, seat: number, buyIn: number): void {
    if (seat < 0 || seat >= this.config.maxPlayers) {
      throw new Error('无效的座位号');
    }
    if (this.seats[seat] !== null) {
      throw new Error('该座位已被占用');
    }
    if (this.getPlayerById(playerId) !== null) {
      throw new Error('你已经在座位上了');
    }
    if (buyIn < this.config.minBuyIn || buyIn > this.config.maxBuyIn) {
      throw new Error(`带入筹码必须在 ${this.config.minBuyIn} 到 ${this.config.maxBuyIn} 之间`);
    }

    const hist = this.historicalBuyIns.get(playerId);
    const totalBuyIn = (hist?.totalBuyIn ?? 0) + buyIn;
    this.historicalBuyIns.set(playerId, {
      nickname,
      totalBuyIn,
      cashedOut: hist?.cashedOut ?? 0,
    });

    this.seats[seat] = {
      playerId,
      nickname,
      seat,
      stack: buyIn,
      totalBuyIn,
      betThisStreet: 0,
      totalBetThisHand: 0,
      status: 'waiting',
      connected: true,
      holeCards: null,
      revealedCards: null,
    };
    this.refreshWaitingSquid();
  }

  standUp(playerId: string): void {
    const player = this.getPlayerById(playerId);
    if (!player) return;

    if (this.street !== 'waiting' && this.street !== 'showdown' && (player.status === 'playing' || player.status === 'allin')) {
      if (this.currentTurnSeat === player.seat) {
        this.applyAction(playerId, 'fold');
      } else {
        player.status = 'folded';
        player.holeCards = null;
        this.actedThisStreet.add(player.playerId);
        this.recalculatePots();
        this.checkHandResolution();
      }
    }

    const hist = this.historicalBuyIns.get(playerId);
    if (hist) {
      hist.cashedOut += player.stack;
    }
    this.seats[player.seat] = null;
    this.refreshWaitingSquid();
  }

  addRebuy(playerId: string, amount: number): void {
    const player = this.getPlayerById(playerId);
    if (!player) throw new Error('玩家不在座位上');
    const error = rebuyAmountError(amount, getRebuyRules(this.config, player, this.street));
    if (error) throw new Error(error);

    player.stack += amount;
    player.totalBuyIn += amount;
    const hist = this.historicalBuyIns.get(playerId);
    if (hist) {
      hist.totalBuyIn += amount;
    }
  }

  showCards(playerId: string, handId: number): void {
    if (this.handId !== handId || this.street !== 'showdown') {
      throw new Error('只能在本手结束后、下一手开始前亮牌');
    }
    const player = this.getPlayerById(playerId);
    if (!player?.holeCards) throw new Error('你在本手没有可亮的底牌');
    if (player.revealedCards) throw new Error('底牌已公开');

    player.revealedCards = player.holeCards;
    for (const pot of this.lastWinners) {
      const winner = pot.winners.find(w => w.playerId === playerId);
      if (winner) winner.revealedCards = player.holeCards;
    }
  }

  canStartHand(): boolean {
    if (this.isPaused) return false;
    if (this.street !== 'waiting' && this.street !== 'showdown') return false;
    return this.eligiblePlayers().length >= 2;
  }

  startHand(): void {
    if (this.street !== 'waiting' && this.street !== 'showdown') {
      throw new Error('当前牌局尚未结束');
    }

    const eligible = this.eligiblePlayers();
    if (eligible.length < 2) {
      throw new Error('至少需要 2 名有筹码的玩家才能发牌');
    }

    this.squid = prepareSquidHand(this.squid, eligible, this.config.bigBlind);
    this.handId += 1;
    this.actionSeq = 0;
    this.street = 'preflop';
    this.communityCards = [];
    this.pots = [];
    this.lastWinners = [];
    this.actedThisStreet.clear();
    this.deck = [...this.deckProvider()];

    for (const p of this.getSeatedPlayers()) {
      p.betThisStreet = 0;
      p.totalBetThisHand = 0;
      p.holeCards = null;
      p.revealedCards = null;
      p.lastAction = undefined;
      p.lastActionAmount = undefined;
      if (p.stack > 0 && p.status !== 'away') {
        p.status = 'playing';
      } else {
        p.status = p.status === 'away' ? 'away' : 'waiting';
      }
    }

    this.dealerSeat = this.findNextEligibleSeat(this.dealerSeat ?? -1, (p) => p.status === 'playing');

    const activePlayers = this.getActiveHandPlayers();
    if (activePlayers.length === 2) {
      this.smallBlindSeat = this.dealerSeat;
      this.bigBlindSeat = this.findNextEligibleSeat(this.smallBlindSeat!, (p) => p.status === 'playing');
    } else {
      this.smallBlindSeat = this.findNextEligibleSeat(this.dealerSeat!, (p) => p.status === 'playing');
      this.bigBlindSeat = this.findNextEligibleSeat(this.smallBlindSeat!, (p) => p.status === 'playing');
    }

    this.postBlind(this.smallBlindSeat!, this.config.smallBlind);
    this.postBlind(this.bigBlindSeat!, this.config.bigBlind);

    this.currentBet = this.config.bigBlind;
    this.minRaise = this.config.bigBlind;
    this.recalculatePots();

    let dealSeat = this.dealerSeat!;
    for (let i = 0; i < activePlayers.length; i++) {
      dealSeat = this.findNextEligibleSeat(dealSeat, (p) => p.status === 'playing' || p.status === 'allin')!;
      const p = this.seats[dealSeat]!;
      p.holeCards = [this.drawCard(), this.drawCard()];
    }

    if (activePlayers.length === 2) {
      this.currentTurnSeat =
        this.seats[this.smallBlindSeat!]!.status === 'playing'
          ? this.smallBlindSeat
          : this.findNextSeatToAct(this.smallBlindSeat!);
    } else {
      this.currentTurnSeat = this.findNextSeatToAct(this.bigBlindSeat!);
    }

    this.checkHandResolution();
  }

  applyAction(playerId: string, action: ActionType, amount?: number): void {
    if (this.street === 'waiting' || this.street === 'showdown') {
      throw new Error('当前不在下注阶段');
    }

    const player = this.getPlayerById(playerId);
    if (!player || player.seat !== this.currentTurnSeat) {
      throw new Error('当前不是你的行动回合');
    }
    if (player.status !== 'playing') {
      throw new Error('当前状态无法行动');
    }

    const legal = this.getLegalActions(player);
    this.actionSeq += 1;

    switch (action) {
      case 'fold': {
        player.status = 'folded';
        player.lastAction = 'fold';
        player.lastActionAmount = undefined;
        this.actedThisStreet.add(player.playerId);
        break;
      }

      case 'check': {
        if (!legal.canCheck) {
          throw new Error('当前需要跟注，不能过牌');
        }
        player.lastAction = 'check';
        player.lastActionAmount = undefined;
        this.actedThisStreet.add(player.playerId);
        break;
      }

      case 'call': {
        if (!legal.canCall) {
          throw new Error('当前无需跟注');
        }
        const paid = this.commitChips(player, legal.callAmount);
        player.lastAction = player.stack === 0 ? 'allin' : 'call';
        player.lastActionAmount = paid;
        if (player.stack === 0) player.status = 'allin';
        this.actedThisStreet.add(player.playerId);
        break;
      }

      case 'bet':
      case 'raise': {
        const isBet = this.currentBet === 0;
        if (isBet && !legal.canBet) throw new Error('当前无法下注');
        if (!isBet && !legal.canRaise) throw new Error('当前无法加注');
        if (amount === undefined || !Number.isInteger(amount)) {
          throw new Error('无效的下注金额');
        }
        if (amount < legal.minBetOrRaiseTo && amount < legal.maxBetOrRaiseTo) {
          throw new Error(`最小${isBet ? '下注' : '加注'}到 ${legal.minBetOrRaiseTo}`);
        }
        if (amount > legal.maxBetOrRaiseTo) {
          throw new Error('超出可用筹码');
        }

        const toPay = amount - player.betThisStreet;
        if (toPay <= 0) throw new Error('下注金额必须大于当前已投入');

        const prevCurrentBet = this.currentBet;
        this.commitChips(player, toPay);
        const newBet = player.betThisStreet;
        const raiseDelta = newBet - prevCurrentBet;

        if (newBet > prevCurrentBet) {
          this.currentBet = newBet;
          if (prevCurrentBet === 0 || raiseDelta >= this.minRaise) {
            if (raiseDelta > this.minRaise) {
              this.minRaise = raiseDelta;
            }
            this.actedThisStreet.clear();
          }
        }

        this.actedThisStreet.add(player.playerId);
        if (player.stack === 0) {
          player.status = 'allin';
          player.lastAction = 'allin';
        } else {
          player.lastAction = isBet ? 'bet' : 'raise';
        }
        player.lastActionAmount = newBet;
        break;
      }

      case 'allin': {
        const toPay = player.stack;
        if (toPay <= 0) throw new Error('没有可用筹码');
        const prevCurrentBet = this.currentBet;
        this.commitChips(player, toPay);
        player.status = 'allin';
        player.lastAction = 'allin';
        player.lastActionAmount = player.betThisStreet;

        if (player.betThisStreet > prevCurrentBet) {
          const raiseDelta = player.betThisStreet - prevCurrentBet;
          this.currentBet = player.betThisStreet;
          if (prevCurrentBet === 0 || raiseDelta >= this.minRaise) {
            if (raiseDelta > this.minRaise) {
              this.minRaise = raiseDelta;
            }
            this.actedThisStreet.clear();
          }
        }
        this.actedThisStreet.add(player.playerId);
        break;
      }
    }

    this.recalculatePots();
    this.advanceTurnOrStreet();
  }

  getLegalActions(player: InternalPlayer): LegalActionsInfo {
    const callNeeded = Math.max(0, this.currentBet - player.betThisStreet);
    const maxBetOrRaiseTo = player.betThisStreet + player.stack;
    const canCheck = callNeeded === 0;
    const canCall = callNeeded > 0 && player.stack > 0;

    const hasActedOnCurrentLevel = this.actedThisStreet.has(player.playerId);
    const canIncreaseBet = !hasActedOnCurrentLevel && player.stack > callNeeded;

    const minBetOrRaiseTo =
      this.currentBet === 0
        ? Math.min(maxBetOrRaiseTo, this.config.bigBlind)
        : Math.min(maxBetOrRaiseTo, this.currentBet + this.minRaise);

    return {
      canFold: callNeeded > 0,
      canCheck,
      canCall,
      callAmount: Math.min(callNeeded, player.stack),
      canBet: this.currentBet === 0 && canIncreaseBet,
      canRaise: this.currentBet > 0 && canIncreaseBet,
      minBetOrRaiseTo,
      maxBetOrRaiseTo,
    };
  }

  getPlayerView(viewerPlayerId: string): TableStateView {
    const viewer = this.getPlayerById(viewerPlayerId);
    const players: PublicPlayerView[] = this.getSeatedPlayers().map((p) => {
      const isSelf = p.playerId === viewerPlayerId;
      return {
        playerId: p.playerId,
        nickname: p.nickname,
        seat: p.seat,
        stack: p.stack,
        betThisStreet: p.betThisStreet,
        totalBetThisHand: p.totalBetThisHand,
        status: p.status,
        connected: p.connected,
        hasCards: p.holeCards !== null,
        cardsPublic: p.revealedCards !== null,
        revealedCards: p.revealedCards ?? (isSelf ? p.holeCards : null),
        lastAction: p.lastAction,
        lastActionAmount: p.lastActionAmount,
      };
    });

    let legalActions: LegalActionsInfo | null = null;
    if (
      viewer &&
      viewer.seat === this.currentTurnSeat &&
      viewer.status === 'playing' &&
      this.street !== 'waiting' &&
      this.street !== 'showdown'
    ) {
      legalActions = this.getLegalActions(viewer);
    }

    const totalPot = this.pots.reduce((sum, pot) => sum + pot.amount, 0);

    return {
      roomCode: this.roomCode,
      hostPlayerId: this.hostPlayerId,
      config: { ...this.config },
      squid: structuredClone(this.squid),
      handId: this.handId,
      actionSeq: this.actionSeq,
      street: this.street,
      communityCards: [...this.communityCards],
      pots: this.pots.map((p) => ({ ...p, eligiblePlayerIds: [...p.eligiblePlayerIds] })),
      totalPot,
      dealerSeat: this.dealerSeat,
      smallBlindSeat: this.smallBlindSeat,
      bigBlindSeat: this.bigBlindSeat,
      currentTurnSeat: this.currentTurnSeat,
      turnDeadlineMs: this.turnDeadlineMs,
      currentBet: this.currentBet,
      minRaise: this.minRaise,
      players,
      myPlayerId: viewerPlayerId,
      mySeat: viewer?.seat ?? null,
      myHoleCards: viewer?.holeCards ? ([...viewer.holeCards] as [Card, Card]) : null,
      legalActions,
      lastWinners: structuredClone(this.lastWinners),
      ledger: this.getLedger(),
      pendingRebuys: [],
      isPaused: this.isPaused,
    };
  }

  getLedger(): LedgerEntry[] {
    const seatedMap = new Map<string, InternalPlayer>();
    for (const p of this.getSeatedPlayers()) {
      seatedMap.set(p.playerId, p);
    }

    const entries: LedgerEntry[] = [];
    for (const [playerId, hist] of this.historicalBuyIns.entries()) {
      const seated = seatedMap.get(playerId);
      const currentValue = seated ? seated.stack + hist.cashedOut : hist.cashedOut;
      entries.push({
        playerId,
        nickname: seated?.nickname ?? hist.nickname,
        totalBuyIn: hist.totalBuyIn,
        currentStack: seated?.stack ?? 0,
        net: currentValue - hist.totalBuyIn,
        isSeated: seated !== undefined,
      });
    }
    return entries.sort((a, b) => b.net - a.net);
  }

  private postBlind(seat: number, blindAmount: number): void {
    const player = this.seats[seat];
    if (!player) return;
    const paid = this.commitChips(player, blindAmount);
    if (player.stack === 0) {
      player.status = 'allin';
      player.lastAction = 'allin';
    }
    player.lastActionAmount = paid;
  }

  private commitChips(player: InternalPlayer, requested: number): number {
    const actual = Math.min(player.stack, requested);
    player.stack -= actual;
    player.betThisStreet += actual;
    player.totalBetThisHand += actual;
    return actual;
  }

  private recalculatePots(): void {
    const contributions = this.getSeatedPlayers()
      .filter((p) => p.totalBetThisHand > 0)
      .map((p) => ({
        playerId: p.playerId,
        amount: p.totalBetThisHand,
        folded: p.status === 'folded' || p.status === 'waiting' || p.status === 'away',
      }));
    this.pots = calculatePots(contributions);
  }

  private advanceTurnOrStreet(): void {
    if (this.checkHandResolution()) return;

    const playing = this.getSeatedPlayers().filter((p) => p.status === 'playing');
    const allMatched = playing.every(
      (p) => this.actedThisStreet.has(p.playerId) && p.betThisStreet === this.currentBet
    );

    if (allMatched) {
      this.advanceStreet();
      return;
    }

    const nextSeat = this.findNextSeatToAct(this.currentTurnSeat!);
    if (nextSeat === null) {
      this.advanceStreet();
    } else {
      this.currentTurnSeat = nextSeat;
    }
  }

  private checkHandResolution(): boolean {
    const contenders = this.getSeatedPlayers().filter(
      (p) => p.status === 'playing' || p.status === 'allin'
    );

    if (contenders.length <= 1) {
      this.finishShowdown(false);
      return true;
    }

    const canAct = contenders.filter((p) => p.status === 'playing');
    const pendingCall = canAct.some((p) => p.betThisStreet < this.currentBet);
    if (canAct.length === 0 || (canAct.length === 1 && !pendingCall)) {
      while (this.communityCards.length < 5) {
        this.communityCards.push(this.drawCard());
      }
      this.finishShowdown(true);
      return true;
    }

    return false;
  }

  private advanceStreet(): void {
    for (const p of this.getSeatedPlayers()) {
      p.betThisStreet = 0;
      if (p.status === 'playing') {
        p.lastAction = undefined;
        p.lastActionAmount = undefined;
      }
    }
    this.currentBet = 0;
    this.minRaise = this.config.bigBlind;
    this.actedThisStreet.clear();

    if (this.street === 'preflop') {
      this.street = 'flop';
      this.communityCards.push(this.drawCard(), this.drawCard(), this.drawCard());
    } else if (this.street === 'flop') {
      this.street = 'turn';
      this.communityCards.push(this.drawCard());
    } else if (this.street === 'turn') {
      this.street = 'river';
      this.communityCards.push(this.drawCard());
    } else if (this.street === 'river') {
      this.finishShowdown(true);
      return;
    }

    if (this.checkHandResolution()) return;

    this.currentTurnSeat = this.findNextSeatToAct(this.dealerSeat!);
  }

  private finishShowdown(revealCards: boolean): void {
    this.street = 'showdown';
    this.currentTurnSeat = null;
    this.turnDeadlineMs = null;
    this.recalculatePots();

    const contenders = this.getSeatedPlayers().filter(
      (p) => (p.status === 'playing' || p.status === 'allin') && p.holeCards !== null
    );

    const showdownMap = new Map<string, ShowdownPlayer>();
    for (const p of contenders) {
      if (revealCards) {
        p.revealedCards = p.holeCards;
      }
      showdownMap.set(p.playerId, {
        playerId: p.playerId,
        nickname: p.nickname,
        seat: p.seat,
        holeCards: p.holeCards!,
      });
    }

    const { payouts, winnerInfos } = distributePots(
      this.pots,
      this.communityCards,
      showdownMap,
      this.dealerSeat ?? 0,
      this.config.maxPlayers,
      revealCards
    );

    for (const [playerId, amount] of payouts.entries()) {
      const player = this.getPlayerById(playerId);
      if (player) {
        player.stack += amount;
      }
    }

    this.lastWinners = winnerInfos;
    resolveSquidHand(this.squid, winnerInfos, this.getSeatedPlayers());
    const award = this.squid.lastHandAward;
    if (award?.forcedReveal && award.winnerId) {
      const winner = this.getPlayerById(award.winnerId);
      if (winner?.holeCards) {
        winner.revealedCards = winner.holeCards;
        const mainWinner = winnerInfos[0].winners[0];
        mainWinner.revealedCards = winner.holeCards;
      }
    }
  }

  private getActiveHandPlayers(): InternalPlayer[] {
    return this.getSeatedPlayers().filter((p) => p.status === 'playing' || p.status === 'allin');
  }

  private findNextEligibleSeat(
    fromSeat: number,
    predicate: (p: InternalPlayer) => boolean
  ): number | null {
    const n = this.config.maxPlayers;
    for (let offset = 1; offset <= n; offset++) {
      const idx = (fromSeat + offset + n) % n;
      const p = this.seats[idx];
      if (p && predicate(p)) return idx;
    }
    return null;
  }

  private findNextSeatToAct(fromSeat: number): number | null {
    return this.findNextEligibleSeat(
      fromSeat,
      (p) => p.status === 'playing' && (!this.actedThisStreet.has(p.playerId) || p.betThisStreet < this.currentBet)
    );
  }

  private drawCard(): Card {
    const card = this.deck.shift();
    if (!card) throw new Error('牌堆已空');
    return card;
  }
}
