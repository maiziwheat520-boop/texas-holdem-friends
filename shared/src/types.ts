export type Suit = 's' | 'h' | 'd' | 'c';
export type Rank = '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | 'T' | 'J' | 'Q' | 'K' | 'A';
export type Card = `${Rank}${Suit}`;

export type PlayerStatus = 'waiting' | 'playing' | 'folded' | 'allin' | 'away';
export type ActionType = 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin';
export type Street = 'waiting' | 'preflop' | 'flop' | 'turn' | 'river' | 'showdown';

export interface SquidConfig {
  enabled: boolean;
  variant: 'deepstack' | 'classic';
  bountyBB: number;
  firstHandDouble: boolean;
  revealOnMilestones: boolean;
}

export interface SquidSettlement {
  roundNumber: number;
  variant: SquidConfig['variant'];
  bountyChips: number;
  losers: string[];
  transfers: {
    fromId: string;
    fromName: string;
    toId: string;
    toName: string;
    amount: number;
    squids: number;
    multiplier: number;
  }[];
  netByPlayer: Record<string, number>;
  allSafe: boolean;
}

export interface SquidRoundState {
  config: SquidConfig;
  pendingConfig: SquidConfig | null;
  roundNumber: number;
  active: boolean;
  bountyChips: number;
  totalSquids: number;
  remainingSquids: number;
  pendingBonusSquids: number;
  isFirstHand: boolean;
  counts: Record<string, number>;
  multipliers: Record<string, number>;
  lastHandAward: {
    winnerId: string | null;
    awarded: number;
    splitCarryOver: number;
    forcedReveal: boolean;
    newTotal: number;
    multiplier: number;
  } | null;
  lastSettlement: SquidSettlement | null;
}

export interface RoomConfig {
  smallBlind: number;
  bigBlind: number;
  defaultBuyIn: number;
  minBuyIn: number;
  maxBuyIn: number;
  turnTimeoutSec: number;
  maxPlayers: number;
  autoStartDelaySec: number;
}

export interface PotInfo {
  amount: number;
  eligiblePlayerIds: string[];
}

export interface WinnerInfo {
  potIndex: number;
  potAmount: number;
  winners: {
    playerId: string;
    nickname: string;
    amountWon: number;
    handName?: string;
    revealedCards?: [Card, Card];
  }[];
}

export interface LedgerEntry {
  playerId: string;
  nickname: string;
  totalBuyIn: number;
  currentStack: number;
  net: number;
  isSeated: boolean;
}

export interface PublicPlayerView {
  playerId: string;
  nickname: string;
  seat: number;
  stack: number;
  betThisStreet: number;
  totalBetThisHand: number;
  status: PlayerStatus;
  connected: boolean;
  isBot?: boolean;
  hasCards: boolean;
  /** Unlike revealedCards, this excludes the owner's private view. */
  cardsPublic: boolean;
  revealedCards: [Card, Card] | null;
  lastAction?: ActionType;
  lastActionAmount?: number;
}

export interface HistoricalPlayerStats {
  nickname: string;
  isBot?: boolean;
  handsPlayed: number;
  handsWon: number;
  totalNet: number;
  lastPlayedAt: number;
}

export interface HistoricalHandSummary {
  handId: number;
  timestamp: number;
  totalPot: number;
  winnersText: string;
}

export interface RoomHistoryView {
  players: HistoricalPlayerStats[];
  recentHands: HistoricalHandSummary[];
}

export interface LegalActionsInfo {
  canFold: boolean;
  canCheck: boolean;
  canCall: boolean;
  callAmount: number;
  canBet: boolean;
  canRaise: boolean;
  minBetOrRaiseTo: number;
  maxBetOrRaiseTo: number;
}

export interface TableStateView {
  squid?: SquidRoundState;
  roomCode: string;
  hostPlayerId: string;
  config: RoomConfig;
  handId: number;
  actionSeq: number;
  street: Street;
  communityCards: Card[];
  pots: PotInfo[];
  totalPot: number;
  dealerSeat: number | null;
  smallBlindSeat: number | null;
  bigBlindSeat: number | null;
  currentTurnSeat: number | null;
  turnDeadlineMs: number | null;
  currentBet: number;
  minRaise: number;
  players: PublicPlayerView[];
  myPlayerId: string;
  mySeat: number | null;
  myHoleCards: [Card, Card] | null;
  legalActions: LegalActionsInfo | null;
  lastWinners: WinnerInfo[];
  ledger: LedgerEntry[];
  pendingRebuys: { playerId: string; nickname: string; amount: number }[];
  isPaused: boolean;
  history?: RoomHistoryView;
}

export const CHAT_MAX_LENGTH = 80;

export const INTERACTIONS = [
  { id: 'flower', emoji: '🌹', label: '送花', effect: '收到鲜花', verb: '送花给' },
  { id: 'egg', emoji: '🥚', label: '扔鸡蛋', effect: '被扔鸡蛋', verb: '扔鸡蛋给' },
  { id: 'tomato', emoji: '🍅', label: '砸番茄', effect: '番茄命中', verb: '用番茄砸了' },
  { id: 'cheers', emoji: '🍻', label: '干杯', effect: '干杯！', verb: '举杯敬' },
  { id: 'clap', emoji: '👏', label: '鼓掌', effect: '掌声响起', verb: '鼓掌致敬' },
  { id: 'sweat', emoji: '💧', label: '擦汗', effect: '擦擦汗', verb: '递了毛巾给' },
] as const;

export type InteractionId = typeof INTERACTIONS[number]['id'];

export interface TableInteraction {
  targetPlayerId: string;
  propId: InteractionId;
}

export interface ChatMessage {
  id: string;
  playerId: string;
  nickname: string;
  text: string;
  timestamp: number;
  interaction?: TableInteraction;
}

export interface ClientToServerEvents {
  enter_table: (
    payload: {
      nickname: string;
      password: string;
      playerToken?: string;
    },
    ack: (res: { ok: true; roomCode: string; playerId: string; playerToken: string } | { ok: false; error: string }) => void
  ) => void;

  create_room: (
    payload: {
      nickname: string;
      password?: string;
      config?: Partial<RoomConfig>;
    },
    ack: (res: { ok: true; roomCode: string; playerId: string; playerToken: string } | { ok: false; error: string }) => void
  ) => void;

  join_room: (
    payload: {
      roomCode: string;
      nickname: string;
      password?: string;
      playerToken?: string;
    },
    ack: (res: { ok: true; roomCode: string; playerId: string; playerToken: string } | { ok: false; error: string }) => void
  ) => void;

  sit_down: (
    payload: { seat: number; buyIn?: number },
    ack?: (res: { ok: boolean; error?: string }) => void
  ) => void;

  stand_up: (ack?: (res: { ok: boolean; error?: string }) => void) => void;

  start_hand: (ack?: (res: { ok: boolean; error?: string }) => void) => void;

  player_action: (
    payload: { handId: number; actionSeq: number; action: ActionType; amount?: number },
    ack?: (res: { ok: boolean; error?: string }) => void
  ) => void;

  show_cards: (
    payload: { handId: number },
    ack?: (res: { ok: boolean; error?: string }) => void
  ) => void;

  request_rebuy: (
    payload: { amount: number },
    ack: (res: { ok: boolean; error?: string }) => void
  ) => void;

  approve_rebuy: (
    payload: { playerId: string; approve: boolean },
    ack?: (res: { ok: boolean; error?: string }) => void
  ) => void;

  update_config: (
    payload: Partial<RoomConfig> & { isPaused?: boolean },
    ack?: (res: { ok: boolean; error?: string }) => void
  ) => void;

  'room:update_squid': (
    payload: Partial<SquidConfig>,
    ack?: (res: { ok: boolean; error?: string }) => void
  ) => void;

  kick_player: (
    payload: { playerId: string },
    ack?: (res: { ok: boolean; error?: string }) => void
  ) => void;

  add_bot: (ack?: (res: { ok: boolean; error?: string }) => void) => void;

  remove_bot: (
    payload: { playerId: string },
    ack?: (res: { ok: boolean; error?: string }) => void
  ) => void;

  clear_history: (ack?: (res: { ok: boolean; error?: string }) => void) => void;

  send_chat: (
    payload: { text: string },
    ack: (res: { ok: boolean; error?: string }) => void
  ) => void;

  send_interaction: (
    payload: TableInteraction,
    ack: (res: { ok: boolean; error?: string }) => void
  ) => void;
}

export interface ServerToClientEvents {
  table_state: (state: TableStateView) => void;
  chat_message: (msg: ChatMessage) => void;
  room_kicked: (reason: string) => void;
}
