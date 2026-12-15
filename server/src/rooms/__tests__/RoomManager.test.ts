import { describe, expect, it, vi } from 'vitest';
import { RoomManager } from '../RoomManager.js';

describe('RoomManager multiplayer flow', () => {
  it('supports room creation, password check, seating, token reconnect, and rebuy approval', () => {
    const broadcastSpy = vi.fn();
    const mgr = new RoomManager(broadcastSpy);

    const { room, member: host } = mgr.createRoom('sock1', '房主小王', '1234', {
      smallBlind: 10,
      bigBlind: 20,
      defaultBuyIn: 2000,
    });

    expect(room.roomCode).toHaveLength(6);

    // Wrong password rejected
    expect(() => mgr.joinRoom('sock2', room.roomCode, '老李', '9999')).toThrow('房间密码错误');

    // Correct password succeeds
    const { member: p2 } = mgr.joinRoom('sock2', room.roomCode, '老李', '1234');

    mgr.sitDown('sock1', 0, 2000);
    mgr.sitDown('sock2', 1, 2000);
    mgr.startHand('sock1');

    const hostView = mgr.buildPlayerView(room, host.playerId);
    const p2View = mgr.buildPlayerView(room, p2.playerId);
    expect(hostView.myHoleCards).not.toBeNull();
    expect(p2View.myHoleCards).not.toBeNull();
    // Host cannot see p2's hole cards
    expect(hostView.players.find((p) => p.playerId === p2.playerId)!.revealedCards).toBeNull();

    // Simulate p2 disconnect & reconnect with token on new socket
    mgr.handleDisconnect('sock2');
    expect(room.table.getPlayerById(p2.playerId)!.connected).toBe(false);

    mgr.joinRoom('sock2_new', room.roomCode, '老李', undefined, p2.playerToken);
    expect(room.table.getPlayerById(p2.playerId)!.connected).toBe(true);
    const reconnectedView = mgr.buildPlayerView(room, p2.playerId);
    expect(reconnectedView.myHoleCards).toEqual(p2View.myHoleCards);

    // Rebuy approval flow
    mgr.requestRebuy('sock2_new', 1000);
    expect(mgr.buildPlayerView(room, host.playerId).pendingRebuys).toHaveLength(1);
    mgr.approveRebuy('sock1', p2.playerId, true);
    expect(mgr.buildPlayerView(room, host.playerId).pendingRebuys).toHaveLength(0);
    expect(room.table.getPlayerById(p2.playerId)!.stack).toBeGreaterThan(2000);
  });

  it('rejects duplicate action with stale actionSeq', () => {
    const mgr = new RoomManager(() => {});
    const { room } = mgr.createRoom('s1', 'A');
    mgr.joinRoom('s2', room.roomCode, 'B');
    mgr.sitDown('s1', 0, 2000);
    mgr.sitDown('s2', 1, 2000);
    mgr.startHand('s1');

    // Seat 0 (Dealer/SB) acts first heads-up
    mgr.applyAction('s1', 1, 0, 'call');
    // Replaying same (handId=1, actionSeq=0) must throw
    expect(() => mgr.applyAction('s1', 1, 0, 'call')).toThrow('牌局状态已更新');
  });

  it('supports single fixed table with password 666 and token reconnect', () => {
    const mgr = new RoomManager(() => {});
    expect(() => mgr.enterFixedTable('s1', '老张', '123')).toThrow('密码错误');

    const { room: r1, member: m1 } = mgr.enterFixedTable('s1', '老张', '666');
    const { room: r2, member: m2 } = mgr.enterFixedTable('s2', '阿强', '666');
    expect(r1).toBe(r2);
    expect(r1.table.hostPlayerId).toBe(m1.playerId);

    // Reconnect via token without typing password again
    mgr.handleDisconnect('s2');
    const { member: m2Back } = mgr.enterFixedTable('s2_new', '阿强', '', m2.playerToken);
    expect(m2Back.playerId).toBe(m2.playerId);
  });
});
