import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { RoomManager } from '../RoomManager.js';

describe('RoomManager multiplayer flow', () => {
  it('broadcasts host squid changes immediately and rejects unauthorized or invalid patches atomically', () => {
    const broadcast = vi.fn();
    const mgr = new RoomManager(broadcast);
    const { room } = mgr.createRoom('h', 'Host');
    const { member } = mgr.joinRoom('g', room.roomCode, 'Guest');
    expect(() => mgr.updateSquid('g', { enabled: true })).toThrow('只有房主');
    for (const patch of [{ bountyBB: 0 }, { bountyBB: 21 }, { bountyBB: NaN },
      { enabled: 1 }, { variant: 'invalid' }, { firstHandDouble: 'yes' },
      { revealOnMilestones: 0 }, { extra: true }, {}, null]) {
      expect(() => mgr.updateSquid('h', patch as Parameters<typeof mgr.updateSquid>[1])).toThrow();
    }
    expect(broadcast).not.toHaveBeenCalled();
    mgr.updateSquid('h', { enabled: true, bountyBB: 20 });
    expect(broadcast).toHaveBeenCalledTimes(1);
    expect(broadcast).toHaveBeenCalledWith(room);
    expect(mgr.buildPlayerView(room, member.playerId).squid).toMatchObject({
      active: false, config: { enabled: true, variant: 'deepstack', bountyBB: 20 }, pendingConfig: null,
    });
  });

  it('queues settings until the next round and preserves the current bounty in the ledger', () => {
    vi.useFakeTimers();
    try {
      const mgr = new RoomManager(vi.fn());
      const { room, member: host } = mgr.createRoom('h', 'Host');
      const { member: guest } = mgr.joinRoom('g', room.roomCode, 'Guest');
      mgr.joinRoom('b', room.roomCode, 'BB');
      mgr.updateSquid('h', { enabled: true, variant: 'classic' });
      ['h', 'g', 'b'].forEach((id, i) => mgr.sitDown(id, i));
      expect(room.table.squid.active).toBe(true);
      mgr.startHand('h');
      mgr.updateSquid('h', { variant: 'deepstack' });
      mgr.updateSquid('h', { bountyBB: 1 });
      expect(mgr.buildPlayerView(room, guest.playerId).squid).toMatchObject({
        config: { variant: 'classic', bountyBB: 2 }, pendingConfig: { variant: 'deepstack', bountyBB: 1 },
      });
      mgr.applyAction('h', 1, 0, 'fold');
      mgr.applyAction('g', 1, 1, 'fold');
      mgr.startHand('h');
      mgr.applyAction('g', 2, 0, 'fold');
      mgr.applyAction('b', 2, 1, 'fold');
      const view = mgr.buildPlayerView(room, host.playerId);
      expect(view.squid?.lastSettlement?.netByPlayer[guest.playerId]).toBe(-80);
      expect(view.ledger.find(p => p.playerId === guest.playerId)).toMatchObject({
        currentStack: 1910, totalBuyIn: 2000, net: -90,
      });
      mgr.startHand('h');
      expect(room.table.squid).toMatchObject({
        roundNumber: 2, config: { variant: 'deepstack', bountyBB: 1 }, pendingConfig: null, totalSquids: 6,
      });
    } finally {
      vi.useRealTimers();
    }
  });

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

  it('uses password directly as table id (e.g. 666) with up to 5 concurrent tables', () => {
    const mgr = new RoomManager(() => {}, null);
    expect(() => mgr.enterFixedTable('s0', '老张', '')).toThrow('进桌密码');

    const { room: r666, member: m1 } = mgr.enterFixedTable('s1', '老张', '666');
    const { room: r666b, member: m2 } = mgr.enterFixedTable('s2', '阿强', '666');
    expect(r666).toBe(r666b);
    expect(r666.roomCode).toBe('666');
    expect(r666.table.hostPlayerId).toBe(m1.playerId);

    // Create 4 more distinct tables (total 5)
    mgr.enterFixedTable('s3', 'P3', '888');
    mgr.enterFixedTable('s4', 'P4', '999');
    mgr.enterFixedTable('s5', 'P5', '111');
    mgr.enterFixedTable('s6', 'P6', '222');

    // 6th table rejected when 5 tables are active
    expect(() => mgr.enterFixedTable('s7', 'P7', '333')).toThrow('最多同时开放 5 张桌子');

    // Reconnect via token without typing password again
    mgr.handleDisconnect('s2');
    const { room: r2Back, member: m2Back } = mgr.enterFixedTable('s2_new', '阿强', '', m2.playerToken);
    expect(r2Back).toBe(r666);
    expect(m2Back.playerId).toBe(m2.playerId);
  });

  it('supports adding/removing AI bots and persists hand history across restarts', () => {
    const tempDir = mkdtempSync(path.join(tmpdir(), 'texas-history-'));
    const historyFile = path.join(tempDir, 'history.json');

    try {
      const mgr1 = new RoomManager(() => {}, historyFile);
      const { room } = mgr1.enterFixedTable('s1', '房主', '2');
      mgr1.sitDown('s1', 0, 2000);
      mgr1.addBot('s1');

      const botPlayer = room.table.getSeatedPlayers().find((p) => p.playerId.startsWith('bot_'));
      expect(botPlayer).toBeDefined();

      mgr1.startHand('s1');
      mgr1.applyAction('s1', room.table.handId, room.table.actionSeq, 'fold');
      expect(room.table.street).toBe('showdown');

      const view1 = mgr1.buildPlayerView(room, room.table.hostPlayerId);
      expect(view1.history?.recentHands).toHaveLength(1);
      expect(view1.history?.players.length).toBe(2);

      mgr1.removeBot('s1', botPlayer!.playerId);
      expect(room.table.getSeatedPlayers().some((p) => p.playerId === botPlayer!.playerId)).toBe(false);

      const mgr2 = new RoomManager(() => {}, historyFile);
      const { room: r2, member: m2 } = mgr2.enterFixedTable('s2', '房主', '2');
      const view2 = mgr2.buildPlayerView(r2, m2.playerId);
      expect(view2.history?.recentHands).toHaveLength(1);
      expect(view2.history?.players.length).toBe(2);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('auto-stands-up offline players before next hand and resumes same-nickname offline player without token', () => {
    const mgr = new RoomManager(() => {}, null);
    const { room, member: m1 } = mgr.enterFixedTable('s1', '老张', '666');
    const { member: m2 } = mgr.enterFixedTable('s2', '阿强', '666');
    mgr.enterFixedTable('s3', '小美', '666');
    mgr.sitDown('s1', 0, 2000);
    mgr.sitDown('s2', 1, 2000);
    mgr.sitDown('s3', 2, 2000);

    // m2 disconnects, then re-enters with same nickname & password without token -> resumes m2's identity & seat
    mgr.handleDisconnect('s2');
    const { member: resumed } = mgr.enterFixedTable('s2_rejoin', '阿强', '666');
    expect(resumed.playerId).toBe(m2.playerId);
    expect(room.table.getPlayerById(m2.playerId)!.connected).toBe(true);

    // Play hand 1: m1 (Dealer) calls, then disconnects; m2 & s3 fold -> showdown -> offline m1 auto-stands-up
    mgr.startHand('s1');
    mgr.applyAction('s1', room.table.handId, room.table.actionSeq, 'call');
    mgr.handleDisconnect('s1');
    // Still seated mid-hand while offline
    expect(room.table.getPlayerById(m1.playerId)).not.toBeNull();

    mgr.applyAction('s2_rejoin', room.table.handId, room.table.actionSeq, 'fold');
    mgr.applyAction('s3', room.table.handId, room.table.actionSeq, 'fold');
    expect(room.table.street).toBe('showdown');
    expect(room.table.getPlayerById(m1.playerId)).toBeNull();
    expect(room.table.getPlayerById(m2.playerId)).not.toBeNull();
  });
});
