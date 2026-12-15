import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  analyzeSituationForCoach, BOT_PROFILES, createSquidRound, decideBotAction, DEEPSTACK_PROS,
  DEFAULT_SQUID_CONFIG, pickBotChatter, PokerTable, squidMultiplier,
  type Card, type SquidConfig,
} from '@texas/shared';
import { DEFAULT_ROOM_CONFIG } from '../../rooms/RoomManager.js';

function makeTable(n = 3, patch: Partial<SquidConfig> = {}, deck?: Card[], stacks: number[] = []) {
  const table = new PokerTable('SQUID', 'p0', { ...DEFAULT_ROOM_CONFIG, minBuyIn: 1 },
    deck && (() => deck));
  table.updateSquidConfig({ enabled: true, ...patch });
  for (let i = 0; i < n; i++) table.sitDown('p' + i, 'Seat ' + i, i, stacks[i] ?? 10000);
  return table;
}

function win(table: PokerTable, seat: number) {
  table.startHand();
  while (table.currentTurnSeat !== null) {
    const actor = table.currentTurnSeat;
    if (actor === seat) table.applyAction('p' + actor, 'raise', 40);
    else table.applyAction('p' + actor, 'fold');
  }
}

const splitBoard: Card[] = ['2d', '3d', '4d', '5d', '6d', '7d', 'As', 'Ks', 'Qs', 'Js', 'Ts'];

function split(table: PokerTable) {
  table.startHand();
  while (table.currentTurnSeat !== null) {
    const id = 'p' + table.currentTurnSeat;
    table.applyAction(id, table.getPlayerView(id).legalActions!.canCheck ? 'check' : 'call');
  }
}

describe('Squid rounds at a poker table', () => {
  it('defaults off and requires three eligible seats even when enabled', () => {
    const table = new PokerTable('OFF', 'p0', DEFAULT_ROOM_CONFIG);
    expect(table.squid.config).toEqual({
      enabled: false, variant: 'deepstack', bountyBB: 2, firstHandDouble: true, revealOnMilestones: true,
    });
    const headsUp = makeTable(2);
    win(headsUp, 1);
    expect(headsUp.squid).toMatchObject({ active: false, lastHandAward: null, totalSquids: 0 });
    headsUp.sitDown('p2', 'Seat 2', 2, 1000);
    win(headsUp, 2);
    expect(headsUp.squid).toMatchObject({ active: true, roundNumber: 1, totalSquids: 6, remainingSquids: 4 });
  });

  it('reveals only the uncontested winner at one and three, then clears the reveal', () => {
    const table = makeTable();
    win(table, 0);
    const first = table.getPlayerView('observer');
    expect(first.squid?.lastHandAward).toEqual({
      winnerId: 'p0', awarded: 2, newTotal: 2, forcedReveal: true, multiplier: 1, splitCarryOver: 0,
    });
    const cards = table.getPlayerView('p0').myHoleCards;
    expect(cards).not.toBeNull();
    expect(first.players.map(p => p.revealedCards)).toEqual([cards, null, null]);
    expect(first.lastWinners[0].winners[0].revealedCards).toEqual(cards);
    win(table, 0);
    expect(table.squid.lastHandAward).toMatchObject({ newTotal: 3, forcedReveal: true, multiplier: 2 });
    expect(first.squid?.counts.p0).toBe(2);
    win(table, 0);
    expect(table.getPlayerView('observer').players.every(p => !p.revealedCards)).toBe(true);
    table.startHand();
    expect(table.getPlayerView('observer').players.every(p => !p.revealedCards)).toBe(true);
    expect(table.squid.lastHandAward).toBeNull();
  });

  it('can disable both first-hand doubling and milestone reveals', () => {
    const table = makeTable(3, { firstHandDouble: false, revealOnMilestones: false });
    win(table, 1);
    expect(table.squid.lastHandAward).toMatchObject({ awarded: 1, forcedReveal: false });
    expect(table.getPlayerView('p0').players[1].revealedCards).toBeNull();
    expect(table.lastWinners[0].winners[0].revealedCards).toBeUndefined();
  });

  it('preserves a mid-hand activation through seat changes and locks the bounty at the deal', () => {
    const table = makeTable(3, { enabled: false });
    table.startHand();
    table.updateSquidConfig({ enabled: true });
    table.applyAction('p0', 'fold');
    table.applyAction('p1', 'fold');
    expect(table.squid.lastHandAward).toBeNull();
    table.sitDown('p3', 'Seat 3', 3, 1000);
    win(table, 0);
    expect(table.squid).toMatchObject({ totalSquids: 7, remainingSquids: 5, bountyChips: 40 });
    table.config.bigBlind = 30;
    table.startHand();
    expect(table.squid).toMatchObject({ bountyChips: 40, counts: { p0: 2 } });
  });

  it('starts a fresh round for a different lineup and excludes players with no stack', () => {
    const table = makeTable(4);
    win(table, 1);
    table.standUp('p1');
    win(table, 2);
    expect(table.squid.roundNumber).toBe(2);
    expect(table.squid.counts).toEqual({ p0: 0, p2: 2, p3: 0 });
    table.getPlayerById('p3')!.stack = 0;
    table.startHand();
    expect(table.squid.active).toBe(false);
  });

  it('awards only the main pot despite a different side winner and an uncalled refund', () => {
    const table = makeTable(3, {}, ['Ah', 'Ad', 'Ks', 'Kd', '2c', '3c', '5h', '8d', 'Jc', '9s', '4h'],
      [500, 100, 300]);
    table.startHand();
    for (const id of ['p0', 'p1', 'p2']) table.applyAction(id, 'allin');
    expect(table.lastWinners.map(p => p.winners[0].playerId)).toEqual(['p1', 'p2', 'p0']);
    expect(table.squid.counts).toEqual({ p0: 0, p1: 2, p2: 0 });
  });

  it('carries one per split, uses the first-hand bonus only on hand one and caps the award', () => {
    const table = makeTable(3, {}, splitBoard);
    split(table);
    expect(table.squid.lastHandAward).toMatchObject({ winnerId: null, awarded: 0, splitCarryOver: 1 });
    expect(table.squid.remainingSquids).toBe(6);
    split(table);
    expect(table.squid.pendingBonusSquids).toBe(2);
    win(table, 1);
    expect(table.squid.lastHandAward).toMatchObject({ awarded: 3, forcedReveal: true, multiplier: 2 });
    expect(table.squid.pendingBonusSquids).toBe(0);
    win(table, 1);
    win(table, 1);
    split(table);
    win(table, 1);
    expect(table.squid.lastHandAward).toMatchObject({ awarded: 1, newTotal: 6 });
    expect(table.squid.remainingSquids).toBe(0);
  });

  it('applies every multiplier, conserves chips and preserves buy-ins across rounds and cash-out', () => {
    const table = makeTable(6);
    expect(table.squid.totalSquids).toBe(9);
    for (const [index, multiplier] of [1, 2, 2, 4, 4, 8, 8, 16].entries()) {
      win(table, 0);
      expect(table.squid.counts.p0).toBe(index + 2);
      expect(table.squid.multipliers.p0).toBe(multiplier);
    }
    const settlement = table.squid.lastSettlement!;
    expect(settlement).toMatchObject({
      roundNumber: 1, variant: 'deepstack', allSafe: false, bountyChips: 40,
      losers: ['p1', 'p2', 'p3', 'p4', 'p5'],
    });
    expect(settlement.transfers).toHaveLength(5);
    expect(settlement.transfers[0]).toEqual({
      fromId: 'p1', fromName: 'Seat 1', toId: 'p0', toName: 'Seat 0', squids: 9, multiplier: 16, amount: 5760,
    });
    expect(settlement.netByPlayer.p0).toBe(28800);
    expect(Object.values(settlement.netByPlayer).reduce((a, b) => a + b)).toBe(0);
    const ledger = table.getLedger();
    expect(ledger.every(e => e.totalBuyIn === 10000 && e.net === e.currentStack - 10000)).toBe(true);
    expect(ledger.reduce((sum, e) => sum + e.currentStack, 0)).toBe(60000);
    expect(ledger[0].net).toBeGreaterThan(28800);
    table.standUp('p0');
    expect(table.getLedger()[0].net).toBe(ledger[0].net);
    table.sitDown('p0', 'Seat 0', 0, 1000);
    expect(table.getLedger()[0]).toMatchObject({ net: ledger[0].net, totalBuyIn: 11000 });
    table.startHand();
    expect(table.squid).toMatchObject({ roundNumber: 2, isFirstHand: true, remainingSquids: 9, lastSettlement: settlement });
    expect(Object.values(table.squid.counts).every(n => n === 0)).toBe(true);
  });

  it('caps payments in seat order when a zero-squid stack runs out', () => {
    const table = makeTable(3, {}, undefined, [1000, 1000, 200]);
    for (const seat of [0, 1, 1, 1, 1]) win(table, seat);
    const { transfers, netByPlayer } = table.squid.lastSettlement!;
    expect(transfers[0].amount).toBe(80);
    expect(transfers[1].amount).toBeGreaterThan(0);
    expect(transfers[1].amount).toBeLessThan(320);
    expect(netByPlayer.p2).toBe(-transfers[0].amount - transfers[1].amount);
    expect(table.getPlayerById('p2')!.stack).toBe(0);
    expect(table.getLedger().reduce((sum, e) => sum + e.net, 0)).toBe(0);
  });

  it('waits for the last squid even when everyone is safe', () => {
    const table = makeTable();
    for (const seat of [0, 1, 2, 0]) win(table, seat);
    expect(table.squid.lastSettlement).toBeNull();
    win(table, 2);
    expect(table.squid.lastSettlement).toMatchObject({
      allSafe: true, losers: [], transfers: [], netByPlayer: { p0: 0, p1: 0, p2: 0 },
    });
  });

  it('classic ignores splits and repeat winners, then charges the last zero exactly once per opponent', () => {
    const table = makeTable(3, { variant: 'classic' }, splitBoard);
    expect(table.squid.totalSquids).toBe(2);
    split(table);
    expect(table.squid.pendingBonusSquids).toBe(0);
    win(table, 0);
    expect(table.squid.lastHandAward).toMatchObject({ awarded: 1, forcedReveal: false });
    win(table, 0);
    expect(table.squid.remainingSquids).toBe(1);
    expect(table.squid.lastSettlement).toBeNull();
    win(table, 1);
    expect(table.squid.lastSettlement).toMatchObject({
      variant: 'classic', losers: ['p2'], netByPlayer: { p0: 40, p1: 40, p2: -80 },
    });
    expect(squidMultiplier(9, 'classic')).toBe(1);
  });

  it('classic cannot overdraw the final payer', () => {
    const table = makeTable(3, { variant: 'classic' }, undefined, [1000, 1000, 60]);
    win(table, 0);
    win(table, 1);
    expect(table.squid.lastSettlement!.netByPlayer).toEqual({ p0: 30, p1: 0, p2: -30 });
    expect(table.getPlayerById('p2')!.stack).toBe(0);
    expect(table.getLedger().reduce((sum, e) => sum + e.net, 0)).toBe(0);
  });
});

describe('DeepStack practice', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  const spot: Parameters<typeof decideBotAction>[0] = {
    holeCards: ['Ts', '7d'], street: 'preflop', position: 'MP', communityCards: [],
    style: 'tag', stack: 2000, bigBlind: 20, currentBet: 60, potSize: 90,
    legal: { canFold: true, canCall: true, canBet: false, canCheck: false, canRaise: true,
      callAmount: 60, minBetOrRaiseTo: 100, maxBetOrRaiseTo: 2000 },
  };
  function bubble() {
    const squid = createSquidRound({ ...DEFAULT_SQUID_CONFIG, enabled: true },
      DEEPSTACK_PROS.slice(0, 3).map(p => ({ ...p, stack: 2000 })), 20);
    squid.isFirstHand = false;
    squid.counts.bot2 = 2;
    squid.counts.bot3 = 2;
    squid.remainingSquids = 2;
    return { squid, myPlayerId: 'bot1' };
  }

  it('exports eight distinct profiles with normal and squid-specific chatter', () => {
    expect(BOT_PROFILES.map(p => p.nickname)).toEqual([
      'Phil Ivey', 'Tan Xuan', 'Elton Tsang', 'Limitless', 'Aaron Zang', 'Wang Ye', 'Tony Lin', 'Wesley',
    ]);
    vi.spyOn(Math, 'random').mockReturnValue(0);
    for (const pro of DEEPSTACK_PROS) {
      expect(pro.themeColor).toMatch(/^#[0-9A-F]{6}$/);
      expect(pro.title && pro.badge && pro.tagline).toBeTruthy();
      expect(pickBotChatter(pro, 'raise')).toBe(pro.chatter.raise);
      for (const event of ['steal', 'double', 'bubble'] as const) {
        expect(pickBotChatter(pro, event)).toBe(pro.squidChatter[event]);
      }
    }
  });

  it('widens steals, light 3-bets, calls and postflop bluffs under bubble pressure', () => {
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.35);
    const state = bubble();
    const baseline = { ...spot, playerId: 'bot1' };
    expect(decideBotAction(baseline).action).toBe('fold');
    expect(decideBotAction({ ...baseline, state }).action).toBe('raise');
    random.mockReturnValue(0.9);
    expect(decideBotAction({ ...baseline, state }).action).toBe('call');
    const steal = { ...baseline, currentBet: 20, legal: { ...spot.legal, callAmount: 20, minBetOrRaiseTo: 40 } };
    expect(decideBotAction(steal).action).toBe('call');
    expect(decideBotAction({ ...steal, state }).action).toBe('raise');
    random.mockReturnValue(0.3);
    const flop = { ...baseline, street: 'flop' as const, communityCards: ['As', '4c', '2h'] as Card[],
      currentBet: 0, legal: { ...spot.legal, canCheck: true, canBet: true, canCall: false, canRaise: false,
        callAmount: 0, minBetOrRaiseTo: 20 } };
    expect(decideBotAction(flop).action).toBe('check');
    expect(decideBotAction({ ...flop, state }).action).toBe('bet');
  });

  it('contests a multiplier threshold and coaches both sides of the bubble', () => {
    const state = bubble();
    vi.spyOn(Math, 'random').mockReturnValue(0.4);
    const actor = { ...spot, playerId: 'bot2', style: 'lag' as const };
    expect(decideBotAction(actor).action).toBe('fold');
    expect(decideBotAction({ ...actor, state }).action).toBe('raise');
    const coach = { ...spot, position: 'MP' as const, state };
    expect(analyzeSituationForCoach(coach)?.recommendation).toContain('0 鱼');
    expect(analyzeSituationForCoach({ ...coach, playerId: 'bot2' })?.recommendation).toContain('诈唬');
  });
});
