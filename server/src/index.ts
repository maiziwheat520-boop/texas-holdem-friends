import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import { Server } from 'socket.io';
import type { ClientToServerEvents, ServerToClientEvents } from '@texas/shared';
import { RoomManager, type RoomSession } from './rooms/RoomManager.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3001);

const app = express();
app.use(cors());
app.get('/health', (_req, res) => {
  res.json({ ok: true });
});

const httpServer = createServer(app);
const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
  cors: {
    origin: true,
    credentials: true,
  },
});

function broadcastRoomState(room: RoomSession): void {
  for (const member of room.members.values()) {
    if (member.socketId) {
      io.to(member.socketId).emit('table_state', roomManager.buildPlayerView(room, member.playerId));
    }
  }
}

const roomManager = new RoomManager(broadcastRoomState, undefined, (roomCode, message) => {
  io.to(roomCode).emit('chat_message', message);
});

io.on('connection', (socket) => {
  socket.on('enter_table', (payload, ack) => {
    try {
      const { room, member } = roomManager.enterFixedTable(
        socket.id,
        payload.nickname,
        payload.password,
        payload.playerToken
      );
      socket.join(room.roomCode);
      ack({
        ok: true,
        roomCode: room.roomCode,
        playerId: member.playerId,
        playerToken: member.playerToken,
      });
      broadcastRoomState(room);
    } catch (err) {
      ack({ ok: false, error: err instanceof Error ? err.message : '进入牌桌失败' });
    }
  });

  socket.on('create_room', (payload, ack) => {
    try {
      const { room, member } = roomManager.createRoom(
        socket.id,
        payload.nickname,
        payload.password,
        payload.config
      );
      socket.join(room.roomCode);
      ack({
        ok: true,
        roomCode: room.roomCode,
        playerId: member.playerId,
        playerToken: member.playerToken,
      });
      broadcastRoomState(room);
    } catch (err) {
      ack({ ok: false, error: err instanceof Error ? err.message : '创建房间失败' });
    }
  });

  socket.on('join_room', (payload, ack) => {
    try {
      const { room, member } = roomManager.joinRoom(
        socket.id,
        payload.roomCode,
        payload.nickname,
        payload.password,
        payload.playerToken
      );
      socket.join(room.roomCode);
      ack({
        ok: true,
        roomCode: room.roomCode,
        playerId: member.playerId,
        playerToken: member.playerToken,
      });
      broadcastRoomState(room);
    } catch (err) {
      ack({ ok: false, error: err instanceof Error ? err.message : '加入房间失败' });
    }
  });

  socket.on('sit_down', (payload, ack) => {
    try {
      roomManager.sitDown(socket.id, payload.seat, payload.buyIn);
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err instanceof Error ? err.message : '入座失败' });
    }
  });

  socket.on('stand_up', (ack) => {
    try {
      roomManager.standUp(socket.id);
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err instanceof Error ? err.message : '离座失败' });
    }
  });

  socket.on('start_hand', (ack) => {
    try {
      roomManager.startHand(socket.id);
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err instanceof Error ? err.message : '开始失败' });
    }
  });

  socket.on('player_action', (payload, ack) => {
    try {
      roomManager.applyAction(socket.id, payload.handId, payload.actionSeq, payload.action, payload.amount);
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err instanceof Error ? err.message : '操作失败' });
    }
  });

  socket.on('show_cards', (payload, ack) => {
    try {
      const { room, nickname } = roomManager.showCards(socket.id, payload?.handId);
      io.to(room.roomCode).emit('chat_message', {
        id: randomBytes(4).toString('hex'),
        playerId: 'system',
        nickname: '系统',
        text: `${nickname} 主动亮出了底牌`,
        timestamp: Date.now(),
      });
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err instanceof Error ? err.message : '亮牌失败' });
    }
  });

  socket.on('request_rebuy', (payload, ack) => {
    try {
      roomManager.requestRebuy(socket.id, payload?.amount);
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err instanceof Error ? err.message : '补码申请失败' });
    }
  });

  socket.on('approve_rebuy', (payload, ack) => {
    try {
      roomManager.approveRebuy(socket.id, payload.playerId, payload.approve);
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err instanceof Error ? err.message : '审批失败' });
    }
  });

  socket.on('update_config', (payload, ack) => {
    try {
      roomManager.updateConfig(socket.id, payload);
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err instanceof Error ? err.message : '更新设置失败' });
    }
  });

  socket.on('room:update_squid', (payload, ack) => {
    try {
      const room = roomManager.updateSquid(socket.id, payload);
      const { config, pendingConfig, active } = room.table.squid;
      const next = pendingConfig ?? config;
      const mode = next.variant === 'deepstack'
        ? `DeepStack，首手双鱼${next.firstHandDouble ? '开' : '关'}，首条和第三条亮牌${next.revealOnMilestones ? '开' : '关'}`
        : '经典站立';
      const setting = next.enabled ? `${mode}，每条 ${next.bountyBB} BB` : '关闭';
      const when = pendingConfig ? (active ? '下轮生效' : '下一手生效') : '立即生效';
      io.to(room.roomCode).emit('chat_message', {
        id: randomBytes(4).toString('hex'),
        playerId: 'system',
        nickname: '系统',
        text: `房主更新了鱿鱼设置（${setting}），${when}。`,
        timestamp: Date.now(),
      });
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err instanceof Error ? err.message : '更新鱿鱼设置失败' });
    }
  });

  socket.on('kick_player', (payload, ack) => {
    try {
      const { kickedSocketId } = roomManager.kickPlayer(socket.id, payload.playerId);
      if (kickedSocketId) {
        io.to(kickedSocketId).emit('room_kicked', '你已被房主移出房间');
      }
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err instanceof Error ? err.message : '移除失败' });
    }
  });

  socket.on('add_bot', (ack) => {
    try {
      roomManager.addBot(socket.id);
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err instanceof Error ? err.message : '添加电脑失败' });
    }
  });

  socket.on('remove_bot', (payload, ack) => {
    try {
      roomManager.removeBot(socket.id, payload.playerId);
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err instanceof Error ? err.message : '移除电脑失败' });
    }
  });

  socket.on('clear_history', (ack) => {
    try {
      roomManager.clearHistory(socket.id);
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err instanceof Error ? err.message : '清空历史失败' });
    }
  });

  socket.on('send_chat', (payload, ack) => {
    try {
      roomManager.sendChat(socket.id, payload?.text);
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err instanceof Error ? err.message : '发送失败' });
    }
  });

  socket.on('send_interaction', (payload, ack) => {
    try {
      roomManager.sendInteraction(socket.id, payload?.targetPlayerId, payload?.propId);
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err instanceof Error ? err.message : '互动失败' });
    }
  });

  socket.on('disconnect', () => {
    roomManager.handleDisconnect(socket.id);
  });
});

// Serve built client in production
const clientDistDir = path.resolve(__dirname, '../../client/dist');
if (existsSync(clientDistDir)) {
  app.use(express.static(clientDistDir));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(clientDistDir, 'index.html'));
  });
}

httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`Texas Hold'em server listening on http://0.0.0.0:${PORT}`);
});
