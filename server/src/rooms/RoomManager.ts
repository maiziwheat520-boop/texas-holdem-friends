import { randomBytes, randomInt } from 'node:crypto';
import {
  CHAT_MAX_LENGTH,
  DEEPSTACK_PROS,
  INTERACTIONS,
  decideBotAction,
  estimateBotThinkMs,
  getSeatPositionsMap,
  type ActionType,
  type ChatMessage,
  type DeepStackPro,
  type RoomConfig,
  type SquidConfig,
  type TableStateView,
} from '@texas/shared';
import { PokerTable } from '../engine/table.js';
import { BotReactions } from './BotReactions.js';
import { HistoryStore } from './HistoryStore.js';

export const DEFAULT_ROOM_CONFIG: RoomConfig = {
  smallBlind: 10,
  bigBlind: 20,
  defaultBuyIn: 2000,
  minBuyIn: 200,
  maxBuyIn: 20000,
  turnTimeoutSec: 30,
  maxPlayers: 9,
  autoStartDelaySec: 4,
};

export interface RoomMember {
  playerId: string;
  nickname: string;
  playerToken: string;
  socketId: string | null;
  lastChatAt?: number;
  lastInteractionAt?: number;
}

export interface RoomSession {
  roomCode: string;
  password?: string;
  table: PokerTable;
  members: Map<string, RoomMember>;
  bots: Map<string, DeepStackPro>;
  reactions: BotReactions;
  tokenToPlayerId: Map<string, string>;
  socketToPlayerId: Map<string, string>;
  pendingRebuys: Map<string, { playerId: string; nickname: string; amount: number }>;
  handStartStacks: Map<string, number>;
  preflopAggressorId: string | null;
  lastRecordedHandId: number;
  turnTimer: NodeJS.Timeout | null;
  autoStartTimer: NodeJS.Timeout | null;
}

const ROOM_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CHAT_COOLDOWN_MS = 800;
const INTERACTION_COOLDOWN_MS = 900;

export class RoomManager {
  private rooms = new Map<string, RoomSession>();
  private socketToRoom = new Map<string, string>();
  private onStateChanged: (room: RoomSession) => void;
  private historyStore: HistoryStore;

  constructor(
    onStateChanged: (room: RoomSession) => void,
    historyFilePath?: string | null,
    private readonly onChat: (roomCode: string, message: ChatMessage) => void = () => {}
  ) {
    this.onStateChanged = onStateChanged;
    this.historyStore = new HistoryStore(historyFilePath);
  }

  enterFixedTable(
    socketId: string,
    nickname: string,
    password: string,
    playerToken?: string,
    maxTables = Number(process.env.MAX_TABLES || 5)
  ): { room: RoomSession; member: RoomMember } {
    const tableCode = password.trim().slice(0, 16);

    // If reconnecting via playerToken, locate the existing table that owns this token
    if (playerToken) {
      for (const existingRoom of this.rooms.values()) {
        if (existingRoom.tokenToPlayerId.has(playerToken)) {
          const res = this.joinRoom(socketId, existingRoom.roomCode, nickname, existingRoom.password, playerToken);
          const currentHost = existingRoom.members.get(existingRoom.table.hostPlayerId);
          if (!currentHost || (!currentHost.socketId && !existingRoom.table.getPlayerById(existingRoom.table.hostPlayerId))) {
            existingRoom.table.hostPlayerId = res.member.playerId;
          }
          return res;
        }
      }
      if (!tableCode) {
        throw new Error('会话已过期，请重新输入进桌密码（如 666）');
      }
    }

    if (!tableCode) {
      throw new Error('请输入进桌密码（即桌号，如 666）');
    }

    let room = this.rooms.get(tableCode);
    if (!room) {
      // Reclaim completely idle empty tables (no seated players & no connected members) before enforcing cap
      for (const [code, r] of this.rooms.entries()) {
        const hasSeated = r.table.getSeatedPlayers().length > 0;
        const hasOnline = Array.from(r.members.values()).some((m) => m.socketId !== null);
        if (!hasSeated && !hasOnline) {
          this.clearTurnTimer(r);
          this.clearAutoStartTimer(r);
          r.reactions.reset();
          this.rooms.delete(code);
        }
      }

      if (this.rooms.size >= maxTables) {
        throw new Error(`当前最多同时开放 ${maxTables} 张桌子`);
      }

      const cleanName = nickname.trim().slice(0, 16);
      if (!cleanName) throw new Error('请输入昵称');

      const playerId = this.generateId('p');
      const newToken = randomBytes(16).toString('hex');
      const table = new PokerTable(tableCode, playerId, { ...DEFAULT_ROOM_CONFIG });
      const member: RoomMember = {
        playerId,
        nickname: cleanName,
        playerToken: newToken,
        socketId,
      };
      room = {
        roomCode: tableCode,
        password: tableCode,
        table,
        members: new Map([[playerId, member]]),
        bots: new Map(),
        reactions: new BotReactions(table, this.onChat),
        tokenToPlayerId: new Map([[newToken, playerId]]),
        socketToPlayerId: new Map([[socketId, playerId]]),
        pendingRebuys: new Map(),
        handStartStacks: new Map(),
        preflopAggressorId: null,
        lastRecordedHandId: 0,
        turnTimer: null,
        autoStartTimer: null,
      };
      this.rooms.set(tableCode, room);
      this.socketToRoom.set(socketId, tableCode);
      return { room, member };
    }

    const res = this.joinRoom(socketId, tableCode, nickname, tableCode, playerToken);
    // If current host is disconnected and not seated, transfer host to active joiner
    const currentHost = room.members.get(room.table.hostPlayerId);
    if (!currentHost || (!currentHost.socketId && !room.table.getPlayerById(room.table.hostPlayerId))) {
      room.table.hostPlayerId = res.member.playerId;
    }
    return res;
  }

  createRoom(
    socketId: string,
    nickname: string,
    password?: string,
    configOverride?: Partial<RoomConfig>
  ): { room: RoomSession; member: RoomMember } {
    const cleanName = nickname.trim().slice(0, 16);
    if (!cleanName) throw new Error('请输入昵称');

    const config: RoomConfig = {
      ...DEFAULT_ROOM_CONFIG,
      ...configOverride,
    };
    if (config.smallBlind <= 0 || config.bigBlind < config.smallBlind) {
      throw new Error('盲注设置无效');
    }
    if (config.maxPlayers < 2 || config.maxPlayers > 9) {
      throw new Error('人数上限须在 2 到 9 人之间');
    }

    const roomCode = this.generateRoomCode();
    const playerId = this.generateId('p');
    const playerToken = randomBytes(16).toString('hex');
    const table = new PokerTable(roomCode, playerId, config);

    const member: RoomMember = {
      playerId,
      nickname: cleanName,
      playerToken,
      socketId,
    };

    const room: RoomSession = {
      roomCode,
      password: password?.trim() || undefined,
      table,
      members: new Map([[playerId, member]]),
      bots: new Map(),
      reactions: new BotReactions(table, this.onChat),
      tokenToPlayerId: new Map([[playerToken, playerId]]),
      socketToPlayerId: new Map([[socketId, playerId]]),
      pendingRebuys: new Map(),
      handStartStacks: new Map(),
      preflopAggressorId: null,
      lastRecordedHandId: 0,
      turnTimer: null,
      autoStartTimer: null,
    };

    this.rooms.set(roomCode, room);
    this.socketToRoom.set(socketId, roomCode);
    return { room, member };
  }

  joinRoom(
    socketId: string,
    roomCodeInput: string,
    nickname: string,
    password?: string,
    playerToken?: string
  ): { room: RoomSession; member: RoomMember } {
    const roomCode = roomCodeInput.trim().toUpperCase();
    const room = this.rooms.get(roomCode);
    if (!room) throw new Error('房间不存在或已解散');

    // Reconnect via playerToken if valid
    if (playerToken) {
      const existingId = room.tokenToPlayerId.get(playerToken);
      if (existingId) {
        const member = room.members.get(existingId);
        if (member) {
          if (member.socketId) {
            room.socketToPlayerId.delete(member.socketId);
            this.socketToRoom.delete(member.socketId);
          }
          member.socketId = socketId;
          if (nickname.trim()) {
            member.nickname = nickname.trim().slice(0, 16);
          }
          room.socketToPlayerId.set(socketId, member.playerId);
          this.socketToRoom.set(socketId, roomCode);
          const seated = room.table.getPlayerById(member.playerId);
          if (seated) {
            seated.connected = true;
            seated.nickname = member.nickname;
          }
          return { room, member };
        }
      }
    }

    if (room.password && room.password !== password?.trim()) {
      throw new Error('房间密码错误');
    }

    const cleanName = nickname.trim().slice(0, 16);
    if (!cleanName) throw new Error('请输入昵称');

    // If a member with the same nickname in this table is currently offline, let them seamlessly resume
    const offlineSameName = Array.from(room.members.values()).find(
      (m) => m.nickname === cleanName && m.socketId === null
    );
    if (offlineSameName) {
      offlineSameName.socketId = socketId;
      room.socketToPlayerId.set(socketId, offlineSameName.playerId);
      this.socketToRoom.set(socketId, roomCode);
      const seated = room.table.getPlayerById(offlineSameName.playerId);
      if (seated) {
        seated.connected = true;
      }
      return { room, member: offlineSameName };
    }

    const playerId = this.generateId('p');
    const newToken = randomBytes(16).toString('hex');
    const member: RoomMember = {
      playerId,
      nickname: cleanName,
      playerToken: newToken,
      socketId,
    };

    room.members.set(playerId, member);
    room.tokenToPlayerId.set(newToken, playerId);
    room.socketToPlayerId.set(socketId, playerId);
    this.socketToRoom.set(socketId, roomCode);

    return { room, member };
  }

  getContextBySocket(socketId: string): { room: RoomSession; playerId: string } | null {
    const roomCode = this.socketToRoom.get(socketId);
    if (!roomCode) return null;
    const room = this.rooms.get(roomCode);
    if (!room) return null;
    const playerId = room.socketToPlayerId.get(socketId);
    if (!playerId) return null;
    return { room, playerId };
  }

  handleDisconnect(socketId: string): void {
    const ctx = this.getContextBySocket(socketId);
    if (!ctx) return;
    const { room, playerId } = ctx;

    room.socketToPlayerId.delete(socketId);
    this.socketToRoom.delete(socketId);

    const member = room.members.get(playerId);
    if (member && member.socketId === socketId) {
      member.socketId = null;
    }

    const seated = room.table.getPlayerById(playerId);
    if (seated) {
      seated.connected = false;
    }

    // If host disconnected and is not seated, hand over host to another connected member
    if (room.table.hostPlayerId === playerId && !seated) {
      const nextHost = Array.from(room.members.values()).find((m) => m.socketId !== null);
      if (nextHost) {
        room.table.hostPlayerId = nextHost.playerId;
      }
    }

    this.onStateChanged(room);
  }

  sitDown(socketId: string, seat: number, buyIn?: number): RoomSession {
    const ctx = this.requireContext(socketId);
    const { room, playerId } = ctx;
    const member = room.members.get(playerId)!;
    const amount = buyIn ?? room.table.config.defaultBuyIn;
    room.table.sitDown(playerId, member.nickname, seat, amount);
    this.scheduleAutoStartIfReady(room);
    this.onStateChanged(room);
    return room;
  }

  standUp(socketId: string): RoomSession {
    const ctx = this.requireContext(socketId);
    const { room, playerId } = ctx;
    room.table.standUp(playerId);
    room.pendingRebuys.delete(playerId);
    this.syncTimers(room);
    this.onStateChanged(room);
    return room;
  }

  startHand(socketId: string): RoomSession {
    const ctx = this.requireContext(socketId);
    const { room, playerId } = ctx;
    if (room.table.hostPlayerId !== playerId) {
      throw new Error('只有房主可以手动开始发牌');
    }
    this.clearAutoStartTimer(room);
    this.beginHand(room);
    this.syncTimers(room);
    this.onStateChanged(room);
    return room;
  }

  applyAction(
    socketId: string,
    handId: number,
    actionSeq: number,
    action: ActionType,
    amount?: number
  ): RoomSession {
    const ctx = this.requireContext(socketId);
    const { room, playerId } = ctx;

    if (room.table.handId !== handId || room.table.actionSeq !== actionSeq) {
      throw new Error('牌局状态已更新，请勿重复操作');
    }

    if (room.table.street === 'preflop' && (action === 'raise' || action === 'bet' || action === 'allin')) {
      room.preflopAggressorId = playerId;
    }
    room.table.applyAction(playerId, action, amount);
    this.recordHandIfCompleted(room);
    this.syncTimers(room);
    this.onStateChanged(room);
    return room;
  }

  addBot(socketId: string): RoomSession {
    const ctx = this.requireContext(socketId);
    const { room, playerId } = ctx;
    if (room.table.hostPlayerId !== playerId) {
      throw new Error('只有房主可以添加电脑');
    }

    const seatedSeats = new Set(room.table.getSeatedPlayers().map((p) => p.seat));
    let emptySeat: number | null = null;
    for (let s = 0; s < room.table.config.maxPlayers; s++) {
      if (!seatedSeats.has(s)) {
        emptySeat = s;
        break;
      }
    }
    if (emptySeat === null) {
      throw new Error('牌桌已满，没有空座位');
    }

    const availablePro = DEEPSTACK_PROS.find((pro) => !room.bots.has(`bot_${pro.playerId}`));
    if (!availablePro) {
      throw new Error('已达到电脑人数上限');
    }

    const botId = `bot_${availablePro.playerId}`;
    room.bots.set(botId, availablePro);
    room.table.sitDown(botId, availablePro.nickname, emptySeat, room.table.config.defaultBuyIn);
    this.scheduleAutoStartIfReady(room);
    this.onStateChanged(room);
    return room;
  }

  removeBot(socketId: string, botPlayerId: string): RoomSession {
    const ctx = this.requireContext(socketId);
    const { room, playerId } = ctx;
    if (room.table.hostPlayerId !== playerId) {
      throw new Error('只有房主可以移除电脑');
    }
    if (!room.bots.has(botPlayerId)) {
      throw new Error('该玩家不是电脑');
    }

    room.table.standUp(botPlayerId);
    room.bots.delete(botPlayerId);
    room.reactions.remove(botPlayerId);
    this.recordHandIfCompleted(room);
    this.syncTimers(room);
    this.onStateChanged(room);
    return room;
  }

  clearHistory(socketId: string): RoomSession {
    const ctx = this.requireContext(socketId);
    const { room, playerId } = ctx;
    if (room.table.hostPlayerId !== playerId) {
      throw new Error('只有房主可以清空历史战绩');
    }
    this.historyStore.clear();
    room.reactions.reset();
    this.onStateChanged(room);
    return room;
  }

  sendChat(socketId: string, rawText: unknown): void {
    const { room, playerId } = this.requireContext(socketId);
    const member = room.members.get(playerId);
    const player = room.table.getPlayerById(playerId);
    if (!player?.connected || member?.socketId !== socketId) throw new Error('请先入座再发言');

    const text = typeof rawText === 'string' ? rawText.trim() : '';
    if (!text) throw new Error('消息不能为空');
    if ([...text].length > CHAT_MAX_LENGTH) throw new Error(`消息不能超过 ${CHAT_MAX_LENGTH} 个字符`);
    const timestamp = Date.now();
    if (member.lastChatAt !== undefined && timestamp - member.lastChatAt < CHAT_COOLDOWN_MS) {
      throw new Error('发送太快，请稍后再试');
    }
    member.lastChatAt = timestamp;
    this.onChat(room.roomCode, {
      id: randomBytes(8).toString('hex'), playerId, nickname: player.nickname, text, timestamp,
    });
    room.reactions.chat(room.bots, text);
  }

  sendInteraction(socketId: string, targetPlayerId: string, propId: unknown): void {
    const { room, playerId } = this.requireContext(socketId);
    const member = room.members.get(playerId);
    const sender = room.table.getPlayerById(playerId);
    if (!sender?.connected || member?.socketId !== socketId) throw new Error('请先入座再互动');
    if (targetPlayerId === playerId) throw new Error('不能对自己互动');
    const target = room.table.getPlayerById(targetPlayerId);
    if (!target) throw new Error('对方未入座');
    const prop = INTERACTIONS.find(item => item.id === propId);
    if (!prop) throw new Error('无效的互动道具');

    const timestamp = Date.now();
    if (member.lastInteractionAt !== undefined && timestamp - member.lastInteractionAt < INTERACTION_COOLDOWN_MS) {
      throw new Error('互动太快，请稍后再试');
    }
    member.lastInteractionAt = timestamp;
    this.onChat(room.roomCode, {
      id: randomBytes(8).toString('hex'), playerId, nickname: sender.nickname, timestamp,
      text: `${prop.emoji} ${prop.verb} ${target.nickname}`,
      interaction: { targetPlayerId, propId: prop.id },
    });
    if (room.bots.has(targetPlayerId)) room.reactions.interaction(targetPlayerId, prop.id);
  }

  showCards(socketId: string, handId: number) {
    const { room, playerId } = this.requireContext(socketId);
    room.table.showCards(playerId, handId);
    room.reactions.show(room.bots, playerId);
    this.onStateChanged(room);
    return { room, nickname: room.members.get(playerId)!.nickname };
  }

  requestRebuy(socketId: string, amount: number): RoomSession {
    const { room, playerId } = this.requireContext(socketId);
    this.applyRebuy(room, playerId, amount);
    this.onStateChanged(room);
    return room;
  }

  private applyRebuy(room: RoomSession, playerId: string, amount: number): void {
    // The table validates the live stack and timing for both self-service and approvals.
    room.table.addRebuy(playerId, amount);
    // A folded player can rebuy before settlement. Exclude that deposit from hand profit.
    const startStack = room.handStartStacks.get(playerId);
    if (startStack !== undefined && room.table.street !== 'showdown' && room.table.street !== 'waiting') {
      room.handStartStacks.set(playerId, startStack + amount);
    }
    this.scheduleAutoStartIfReady(room);
  }

  approveRebuy(socketId: string, targetPlayerId: string, approve: boolean): RoomSession {
    const ctx = this.requireContext(socketId);
    const { room, playerId } = ctx;
    if (room.table.hostPlayerId !== playerId) {
      throw new Error('只有房主可以审批补码');
    }

    const req = room.pendingRebuys.get(targetPlayerId);
    if (!req) throw new Error('补码申请不存在');
    if (approve) this.applyRebuy(room, targetPlayerId, req.amount);
    room.pendingRebuys.delete(targetPlayerId);
    this.onStateChanged(room);
    return room;
  }

  updateSquid(socketId: string, patch: Partial<SquidConfig>): RoomSession {
    const { room, playerId } = this.requireContext(socketId);
    if (room.table.hostPlayerId !== playerId) {
      throw new Error('只有房主可以修改鱿鱼设置');
    }
    room.table.updateSquidConfig(patch);
    this.onStateChanged(room);
    return room;
  }

  updateConfig(socketId: string, patch: Partial<RoomConfig> & { isPaused?: boolean }): RoomSession {
    const ctx = this.requireContext(socketId);
    const { room, playerId } = ctx;
    if (room.table.hostPlayerId !== playerId) {
      throw new Error('只有房主可以修改房间设置');
    }

    if (typeof patch.isPaused === 'boolean') {
      room.table.isPaused = patch.isPaused;
    }
    if (patch.smallBlind !== undefined && patch.smallBlind > 0) {
      room.table.config.smallBlind = patch.smallBlind;
    }
    if (patch.bigBlind !== undefined && patch.bigBlind >= room.table.config.smallBlind) {
      room.table.config.bigBlind = patch.bigBlind;
    }
    if (patch.turnTimeoutSec !== undefined && patch.turnTimeoutSec >= 10) {
      room.table.config.turnTimeoutSec = patch.turnTimeoutSec;
    }

    if (room.table.isPaused) {
      this.clearAutoStartTimer(room);
    } else {
      this.scheduleAutoStartIfReady(room);
    }
    this.onStateChanged(room);
    return room;
  }

  kickPlayer(socketId: string, targetPlayerId: string): { room: RoomSession; kickedSocketId: string | null } {
    const ctx = this.requireContext(socketId);
    const { room, playerId } = ctx;
    if (room.table.hostPlayerId !== playerId) {
      throw new Error('只有房主可以移除玩家');
    }
    if (targetPlayerId === playerId) {
      throw new Error('不能移除自己');
    }

    room.table.standUp(targetPlayerId);
    if (room.bots.delete(targetPlayerId)) room.reactions.remove(targetPlayerId);
    room.pendingRebuys.delete(targetPlayerId);
    const targetMember = room.members.get(targetPlayerId);
    const kickedSocketId = targetMember?.socketId ?? null;
    if (kickedSocketId) {
      room.socketToPlayerId.delete(kickedSocketId);
      this.socketToRoom.delete(kickedSocketId);
    }
    if (targetMember) {
      room.tokenToPlayerId.delete(targetMember.playerToken);
      room.members.delete(targetPlayerId);
    }

    this.syncTimers(room);
    this.onStateChanged(room);
    return { room, kickedSocketId };
  }

  buildPlayerView(room: RoomSession, playerId: string): TableStateView {
    const view = room.table.getPlayerView(playerId);
    view.pendingRebuys = Array.from(room.pendingRebuys.values());
    view.players = view.players.map((p) => ({
      ...p,
      isBot: room.bots.has(p.playerId),
    }));
    view.history = this.historyStore.getView();
    return view;
  }

  private beginHand(room: RoomSession): void {
    // Auto-stand-up disconnected human players once the previous hand has finished
    for (const p of room.table.getSeatedPlayers()) {
      if (!room.bots.has(p.playerId) && !p.connected) {
        room.table.standUp(p.playerId);
        room.pendingRebuys.delete(p.playerId);
      }
    }

    // Auto-rebuy busted bots when starting a new hand if they stayed seated
    for (const p of room.table.getSeatedPlayers()) {
      if (room.bots.has(p.playerId) && p.stack <= 0) {
        room.table.addRebuy(p.playerId, room.table.config.defaultBuyIn);
      }
    }

    room.handStartStacks.clear();
    for (const p of room.table.getSeatedPlayers()) {
      if (p.stack > 0 && p.status !== 'away') {
        room.handStartStacks.set(p.playerId, p.stack);
      }
    }
    room.preflopAggressorId = null;
    room.table.startHand();
    room.reactions.startHand();
  }

  private recordHandIfCompleted(room: RoomSession): void {
    if (room.table.street !== 'showdown' || room.table.handId <= room.lastRecordedHandId) return;
    room.lastRecordedHandId = room.table.handId;

    const winnerSet = new Set<string>();
    for (const pot of room.table.lastWinners) {
      for (const w of pot.winners) winnerSet.add(w.playerId);
    }

    const participants: {
      playerId: string;
      nickname: string;
      isBot: boolean;
      netDelta: number;
      won: boolean;
    }[] = [];

    for (const [playerId, startStack] of room.handStartStacks.entries()) {
      const p = room.table.getPlayerById(playerId);
      if (!p) continue;
      participants.push({
        playerId,
        nickname: p.nickname,
        isBot: room.bots.has(playerId),
        netDelta: p.stack - startStack,
        won: winnerSet.has(playerId),
      });
    }

    const totalPot = room.table.pots.reduce((sum, pot) => sum + pot.amount, 0);
    this.historyStore.recordHand({
      handId: room.table.handId,
      totalPot,
      winners: room.table.lastWinners,
      participants,
    });

    // Auto-stand-up any offline human players as soon as the hand finishes
    for (const p of room.table.getSeatedPlayers()) {
      if (!room.bots.has(p.playerId) && !p.connected) {
        room.table.standUp(p.playerId);
        room.pendingRebuys.delete(p.playerId);
      }
    }
  }

  private syncTimers(room: RoomSession): void {
    this.clearTurnTimer(room);

    if (
      room.table.street !== 'waiting' &&
      room.table.street !== 'showdown' &&
      room.table.currentTurnSeat !== null
    ) {
      const turnSeat = room.table.currentTurnSeat;
      const actor = room.table.getSeatedPlayers().find((p) => p.seat === turnSeat);
      const botPro = actor ? room.bots.get(actor.playerId) : undefined;

      if (actor && botPro) {
        const expectedHandId = room.table.handId;
        const expectedSeq = room.table.actionSeq;
        const legal = room.table.getLegalActions(actor);
        const delayMs = estimateBotThinkMs({
          baseMs: 750,
          street: room.table.street,
          callAmount: legal.callAmount,
          bigBlind: room.table.config.bigBlind,
          stack: actor.stack,
        });
        room.table.turnDeadlineMs = Date.now() + delayMs;

        room.turnTimer = setTimeout(() => {
          if (room.table.handId !== expectedHandId || room.table.actionSeq !== expectedSeq) return;
          if (room.table.currentTurnSeat !== actor.seat || !actor.holeCards) return;

          const activeSeats = room.table
            .getSeatedPlayers()
            .filter((p) => p.holeCards !== null || p.seat === room.table.dealerSeat)
            .map((p) => p.seat)
            .sort((a, b) => a - b);
          const posMap = getSeatPositionsMap(
            activeSeats,
            room.table.dealerSeat,
            room.table.smallBlindSeat,
            room.table.bigBlindSeat
          );
          const botView = room.table.getPlayerView(actor.playerId);
          const decision = decideBotAction({
            state: botView,
            playerId: actor.playerId,
            holeCards: actor.holeCards,
            communityCards: room.table.communityCards,
            street: room.table.street,
            legal: room.table.getLegalActions(actor),
            potSize: botView.totalPot,
            currentBet: room.table.currentBet,
            stack: actor.stack,
            bigBlind: room.table.config.bigBlind,
            style: botPro.style,
            position: posMap.get(actor.seat),
            isPreflopAggressor: room.preflopAggressorId === actor.playerId,
          });

          if (
            room.table.street === 'preflop' &&
            (decision.action === 'raise' || decision.action === 'bet' || decision.action === 'allin')
          ) {
            room.preflopAggressorId = actor.playerId;
          }
          room.table.applyAction(actor.playerId, decision.action, decision.amount);
          this.recordHandIfCompleted(room);
          this.syncTimers(room);
          this.onStateChanged(room);
        }, delayMs);
        return;
      }

      const timeoutMs = room.table.config.turnTimeoutSec * 1000;
      room.table.turnDeadlineMs = Date.now() + timeoutMs;
      const expectedHandId = room.table.handId;
      const expectedSeq = room.table.actionSeq;

      room.turnTimer = setTimeout(() => {
        if (room.table.handId !== expectedHandId || room.table.actionSeq !== expectedSeq) return;
        const curSeat = room.table.currentTurnSeat;
        if (curSeat === null) return;
        const curActor = room.table.getSeatedPlayers().find((p) => p.seat === curSeat);
        if (!curActor) return;

        const legal = room.table.getLegalActions(curActor);
        const autoAction: ActionType = legal.canCheck ? 'check' : 'fold';
        room.table.applyAction(curActor.playerId, autoAction);
        this.recordHandIfCompleted(room);
        this.syncTimers(room);
        this.onStateChanged(room);
      }, timeoutMs);
    } else {
      room.table.turnDeadlineMs = null;
      this.scheduleAutoStartIfReady(room);
    }
  }

  private scheduleAutoStartIfReady(room: RoomSession): void {
    this.clearAutoStartTimer(room);
    if (!room.table.canStartHand()) return;

    // Require at least one connected human player so bot-only tables don't spin indefinitely
    const hasConnectedHuman = room.table
      .getSeatedPlayers()
      .some((p) => !room.bots.has(p.playerId) && p.connected);
    if (!hasConnectedHuman) return;

    const delayMs = room.table.config.autoStartDelaySec * 1000;
    room.autoStartTimer = setTimeout(() => {
      if (!room.table.canStartHand()) return;
      this.beginHand(room);
      this.syncTimers(room);
      this.onStateChanged(room);
    }, delayMs);
  }

  private clearTurnTimer(room: RoomSession): void {
    if (room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = null;
    }
  }

  private clearAutoStartTimer(room: RoomSession): void {
    if (room.autoStartTimer) {
      clearTimeout(room.autoStartTimer);
      room.autoStartTimer = null;
    }
  }

  private requireContext(socketId: string): { room: RoomSession; playerId: string } {
    const ctx = this.getContextBySocket(socketId);
    if (!ctx) throw new Error('未加入房间或连接已断开');
    return ctx;
  }

  private generateRoomCode(): string {
    for (let attempt = 0; attempt < 20; attempt++) {
      let code = '';
      for (let i = 0; i < 6; i++) {
        code += ROOM_ALPHABET[randomInt(0, ROOM_ALPHABET.length)];
      }
      if (!this.rooms.has(code)) return code;
    }
    throw new Error('生成房间号失败');
  }

  private generateId(prefix: string): string {
    return `${prefix}_${randomBytes(6).toString('hex')}`;
  }
}
