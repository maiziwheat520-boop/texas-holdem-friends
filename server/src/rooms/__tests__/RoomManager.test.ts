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

  it('validates integer rebuys against the live gap and minimum without changing net', () => {
    const broadcast = vi.fn();
    const mgr = new RoomManager(broadcast, null);
    const { room } = mgr.createRoom('h', 'Host', undefined, { maxBuyIn: 2500 });
    mgr.sitDown('h', 0);
    broadcast.mockClear();
    for (const invalid of [0, -1, 1, 199, 200.5, NaN, Infinity, 501, '250', null]) {
      expect(() => mgr.requestRebuy('h', invalid as number)).toThrow('200 到 500 之间的整数');
    }
    expect(broadcast).not.toHaveBeenCalled();
    mgr.requestRebuy('h', 200);
    expect(() => mgr.requestRebuy('h', 301)).toThrow('200 到 300');
    mgr.requestRebuy('h', 300);
    expect(() => mgr.requestRebuy('h', 200)).toThrow('当前筹码已达桌面上限 2500，无需补码');
    expect(broadcast).toHaveBeenCalledTimes(2);
    expect(room.table.getLedger()[0]).toMatchObject({ currentStack: 2500, totalBuyIn: 2500, net: 0 });
  });

  it('allows only an exact top-up when the gap is below the minimum', () => {
    const mgr = new RoomManager(vi.fn(), null);
    const { room } = mgr.createRoom('h', 'Host', undefined, { minBuyIn: 350, maxBuyIn: 2500 });
    mgr.sitDown('h', 0);
    mgr.requestRebuy('h', 363);
    for (const invalid of [1, 136, 138, 350]) {
      expect(() => mgr.requestRebuy('h', invalid)).toThrow('只能补 137');
    }
    mgr.requestRebuy('h', 137);
    expect(room.table.getLedger()[0]).toMatchObject({ currentStack: 2500, totalBuyIn: 2500, net: 0 });
  });

  it('blocks all-in rebuys, allows waiting seats and preserves winnings over the cap', () => {
    vi.useFakeTimers();
    try {
      const mgr = new RoomManager(vi.fn(), null);
      const { room, member } = mgr.createRoom('h', 'Host', undefined, { maxBuyIn: 2000 });
      mgr.joinRoom('g', room.roomCode, 'Guest');
      mgr.joinRoom('w', room.roomCode, 'Waiting');
      mgr.sitDown('h', 0);
      mgr.sitDown('g', 1);
      mgr.startHand('h');
      mgr.applyAction('h', 1, 0, 'allin');
      expect(() => mgr.requestRebuy('h', 200)).toThrow('当前手牌尚未结束');
      mgr.sitDown('w', 2, 1000);
      mgr.requestRebuy('w', 500);
      mgr.applyAction('g', 1, 1, 'fold');
      expect(() => mgr.requestRebuy('h', 200)).toThrow('已达桌面上限');
      expect(room.table.getPlayerById(member.playerId)?.stack).toBe(2020);
      mgr.requestRebuy('g', 20);
    } finally {
      vi.useRealTimers();
    }
  });

  it('allows a rebuy after folding and excludes it from the profit recorded at settlement', () => {
    vi.useFakeTimers();
    try {
      const mgr = new RoomManager(vi.fn(), null);
      const { room, member } = mgr.createRoom('h', 'Host');
      mgr.joinRoom('s', room.roomCode, 'Small');
      mgr.joinRoom('b', room.roomCode, 'Big');
      ['h', 's', 'b'].forEach((id, i) => mgr.sitDown(id, i));
      mgr.startHand('h');
      expect(() => mgr.requestRebuy('s', 255)).toThrow('当前手牌尚未结束');
      mgr.applyAction('h', 1, 0, 'call');
      mgr.applyAction('s', 1, 1, 'fold');
      mgr.requestRebuy('s', 255);
      mgr.applyAction('b', 1, 2, 'fold');
      const view = mgr.buildPlayerView(room, member.playerId);
      expect(view.ledger.find(p => p.nickname === 'Small')).toMatchObject({
        currentStack: 2245, totalBuyIn: 2255, net: -10,
      });
      expect(view.history?.players.find(p => p.nickname === 'Small')?.totalNet).toBe(-10);
    } finally {
      vi.useRealTimers();
    }
  });

  it('broadcasts trimmed chat only for connected seats using the server-side identity', () => {
    const chat = vi.fn();
    const mgr = new RoomManager(vi.fn(), null, chat);
    const { room, member } = mgr.createRoom('h', 'Host');
    expect(() => mgr.sendChat('h', '旁观')).toThrow('请先入座');
    mgr.sitDown('h', 0);
    mgr.sendChat('h', '  😄 得意  ');
    expect(chat).toHaveBeenCalledWith(room.roomCode, {
      id: expect.any(String), timestamp: expect.any(Number),
      playerId: member.playerId, nickname: 'Host', text: '😄 得意',
    });
    mgr.handleDisconnect('h');
    expect(() => mgr.sendChat('h', '离线')).toThrow('连接已断开');
    expect(chat).toHaveBeenCalledTimes(1);
  });

  it('rejects malformed, empty and overlong text without consuming the chat cooldown', () => {
    const chat = vi.fn();
    const mgr = new RoomManager(vi.fn(), null, chat);
    mgr.createRoom('h', 'Host');
    mgr.sitDown('h', 0);
    for (const text of ['', '  \n ', null, 123, {}]) {
      expect(() => mgr.sendChat('h', text)).toThrow('消息不能为空');
    }
    expect(() => mgr.sendChat('h', '鱼'.repeat(81))).toThrow('80 个字符');
    expect(chat).not.toHaveBeenCalled();
    const text = '🐟'.repeat(80);
    mgr.sendChat('h', ' ' + text + ' ');
    expect(chat.mock.calls[0][1].text).toBe(text);
  });

  it('rate limits each player independently for 800ms even across reconnects', () => {
    vi.useFakeTimers();
    try {
      const chat = vi.fn();
      const mgr = new RoomManager(vi.fn(), null, chat);
      const { room } = mgr.createRoom('h', 'Host');
      mgr.joinRoom('g', room.roomCode, 'Guest');
      mgr.sitDown('h', 0);
      mgr.sitDown('g', 1);
      mgr.sendChat('h', '老板大气');
      mgr.sendChat('g', '🍻 干杯');
      mgr.handleDisconnect('h');
      mgr.joinRoom('new', room.roomCode, 'Host');
      vi.advanceTimersByTime(799);
      expect(() => mgr.sendChat('new', '再次发送')).toThrow('发送太快');
      vi.advanceTimersByTime(1);
      mgr.sendChat('new', '承让承让');
      expect(chat.mock.calls.map(([, msg]) => msg.text)).toEqual(['老板大气', '🍻 干杯', '承让承让']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('broadcasts voluntary reveals after a fold win without resettling or delaying the next hand', () => {
    vi.useFakeTimers();
    try {
      const broadcast = vi.fn();
      const mgr = new RoomManager(broadcast, null);
      const { room, member: host } = mgr.createRoom('h', 'Host');
      const { member: guest } = mgr.joinRoom('g', room.roomCode, 'Guest');
      const { member: observer } = mgr.joinRoom('o', room.roomCode, 'Observer');
      const watch = () => mgr.buildPlayerView(room, observer.playerId);
      mgr.sitDown('h', 0);
      mgr.sitDown('g', 1);
      expect(() => mgr.showCards('h', 0)).toThrow('本手结束后');
      mgr.startHand('h');
      expect(() => mgr.showCards('g', 1)).toThrow('本手结束后');
      mgr.applyAction('h', 1, 0, 'fold');
      const before = watch();
      const hostView = mgr.buildPlayerView(room, host.playerId);
      const guestView = mgr.buildPlayerView(room, guest.playerId);
      expect(hostView.players[0]).toMatchObject({ cardsPublic: false, revealedCards: hostView.myHoleCards });
      expect(before.players.map(p => p.revealedCards)).toEqual([null, null]);
      broadcast.mockClear();
      expect(() => mgr.showCards('o', 1)).toThrow('没有可亮的底牌');
      vi.advanceTimersByTime(1000);
      expect(mgr.showCards('g', 1).nickname).toBe('Guest');
      expect(watch().players.map(p => p.revealedCards)).toEqual([null, guestView.myHoleCards]);
      expect(watch().lastWinners[0].winners[0].revealedCards).toEqual(guestView.myHoleCards);
      expect(before.lastWinners[0].winners[0].revealedCards).toBeUndefined();
      expect(() => mgr.showCards('g', 1)).toThrow('底牌已公开');
      mgr.showCards('h', 1);
      expect(broadcast).toHaveBeenCalledTimes(2);
      const after = watch();
      expect(after.players.map(p => p.revealedCards)).toEqual([hostView.myHoleCards, guestView.myHoleCards]);
      expect(after.players.every(p => p.cardsPublic)).toBe(true);
      expect(after).toMatchObject({
        pots: before.pots, ledger: before.ledger, history: before.history, squid: before.squid,
        lastWinners: before.lastWinners, actionSeq: before.actionSeq,
      });

      vi.advanceTimersByTime(room.table.config.autoStartDelaySec * 1000 - 1000);
      expect(watch()).toMatchObject({ handId: 2, street: 'preflop', lastWinners: [] });
      expect(watch().players.every(p => !p.cardsPublic && !p.revealedCards)).toBe(true);
      mgr.applyAction('g', 2, 0, 'fold');
      expect(() => mgr.showCards('h', 1)).toThrow('本手结束后');
      expect(watch().players.every(p => !p.cardsPublic && !p.revealedCards)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('supports room creation, password check, seating, token reconnect, and self-service rebuy', () => {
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

    // Self-service rebuy works immediately when player folds or between hands
    mgr.applyAction('sock1', room.table.handId, room.table.actionSeq, 'fold');
    mgr.requestRebuy('sock2_new', 1000);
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

  it('supports table interactions with cooldown and triggers AI emotional reactions on props, chat, and showCards', () => {
    vi.useFakeTimers();
    try {
      const chats: { roomCode: string; msg: { playerId: string; text: string; interaction?: { targetPlayerId: string; propId: string } } }[] = [];
      const mgr = new RoomManager(() => {}, null, (roomCode, msg) => {
        chats.push({ roomCode, msg });
      });

      const { room, member: host } = mgr.enterFixedTable('s1', '老张', '666');
      mgr.sitDown('s1', 0, 2000);
      mgr.addBot('s1');
      const bot = room.table.getSeatedPlayers().find((p) => p.playerId.startsWith('bot_'))!;

      // Validation checks
      expect(() => mgr.sendInteraction('s1', host.playerId, 'flower')).toThrow('不能对自己互动');
      expect(() => mgr.sendInteraction('s1', bot.playerId, 'bad_prop')).toThrow('无效的互动道具');

      // Send flower to AI bot -> immediate broadcast + delayed happy AI reply
      mgr.sendInteraction('s1', bot.playerId, 'flower');
      expect(chats).toHaveLength(1);
      expect(chats[0].msg.interaction).toEqual({ targetPlayerId: bot.playerId, propId: 'flower' });

      // Cooldown blocks rapid second interaction
      expect(() => mgr.sendInteraction('s1', bot.playerId, 'egg')).toThrow('互动太快');

      vi.advanceTimersByTime(2000);
      expect(chats.some((c) => c.msg.playerId === bot.playerId && c.msg.text.includes('开心'))).toBe(true);

      // Send egg to AI bot after cooldown -> tilted AI reply
      mgr.sendInteraction('s1', bot.playerId, 'egg');
      vi.advanceTimersByTime(2000);
      expect(chats.some((c) => c.msg.playerId === bot.playerId && c.msg.text.includes('蛋'))).toBe(true);

      // Chat triggers AI reply
      mgr.sendChat('s1', '别偷鸡啦！');
      vi.advanceTimersByTime(2000);
      expect(chats.some((c) => c.msg.playerId === bot.playerId && c.msg.text.includes('抓'))).toBe(true);

      // Post-hand showCards with weak bluff hand when host won uncontested -> AI reacts to bluff
      if (room.table.street === 'waiting' || room.table.street === 'showdown') {
        mgr.startHand('s1');
      }
      const currentSeatPlayer = room.table.getSeatedPlayers().find((p) => p.seat === room.table.currentTurnSeat);
      if (currentSeatPlayer?.playerId === host.playerId) {
        mgr.applyAction('s1', room.table.handId, room.table.actionSeq, 'raise', 120);
      }
      if (room.table.street !== 'showdown') {
        room.table.applyAction(bot.playerId, 'fold');
      }
      expect(room.table.street).toBe('showdown');
      // Set host hole cards to weak 7-2 offsuit to verify bluff reaction
      const hostSeat = room.table.getPlayerById(host.playerId)!;
      hostSeat.holeCards = ['7s', '2h'];
      const beforeShowCount = chats.length;
      mgr.showCards('s1', room.table.handId);
      vi.advanceTimersByTime(2000);
      const afterShowBotMsgs = chats.slice(beforeShowCount).filter((c) => c.msg.playerId === bot.playerId);
      expect(afterShowBotMsgs.some((c) => c.msg.text.includes('偷鸡'))).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
