export type Suit = 's' | 'h' | 'd' | 'c';
export type Rank = '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | 'T' | 'J' | 'Q' | 'K' | 'A';
export type Card = `${Rank}${Suit}`;

export type PlayerStatus = 'waiting' | 'playing' | 'folded' | 'allin' | 'away';
export type ActionType = 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin';
export type Street = 'waiting' | 'preflop' | 'flop' | 'turn' | 'river' | 'showdown';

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
  hasCards: boolean;
  revealedCards: [Card, Card] | null;
  lastAction?: ActionType;
  lastActionAmount?: number;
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
}

export interface ChatMessage {
  id: string;
  playerId: string;
  nickname: string;
  text: string;
  timestamp: number;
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

  request_rebuy: (
    payload: { amount: number },
    ack?: (res: { ok: boolean; error?: string }) => void
  ) => void;

  approve_rebuy: (
    payload: { playerId: string; approve: boolean },
    ack?: (res: { ok: boolean; error?: string }) => void
  ) => void;

  update_config: (
    payload: Partial<RoomConfig> & { isPaused?: boolean },
    ack?: (res: { ok: boolean; error?: string }) => void
  ) => void;

  kick_player: (
    payload: { playerId: string },
    ack?: (res: { ok: boolean; error?: string }) => void
  ) => void;

  send_chat: (payload: { text: string }) => void;
}

export interface ServerToClientEvents {
  table_state: (state: TableStateView) => void;
  chat_message: (msg: ChatMessage) => void;
  room_kicked: (reason: string) => void;
}
