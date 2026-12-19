import { describe, expect, it, vi } from 'vitest';
import type { Card, RoomConfig } from '@texas/shared';
import {
  PokerTable,
  calculatePots,
  decideBotAction,
  analyzeSituationForCoach,
  evaluateUserDecision,
  formatHandNameZh,
  formatWinnersTextZh,
} from '@texas/shared';

const DEFAULT_CONFIG: RoomConfig = {
  smallBlind: 10,
  bigBlind: 20,
  defaultBuyIn: 2000,
  minBuyIn: 200,
  maxBuyIn: 20000,
  turnTimeoutSec: 30,
  maxPlayers: 9,
  autoStartDelaySec: 4,
};

function makeDeck(prefixCards: Card[]): Card[] {
  const used = new Set<Card>(prefixCards);
  const suits = ['s', 'h', 'd', 'c'] as const;
  const ranks = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'] as const;
  const rest: Card[] = [];
  for (const r of ranks) {
    for (const s of suits) {
      const c = `${r}${s}` as Card;
      if (!used.has(c)) rest.push(c);
    }
  }
  return [...prefixCards, ...rest];
}

describe('showdown hand labels', () => {
  it('normalizes solver names and descriptions to Chinese categories', () => {
    expect([
      'Royal Flush', 'Straight Flush, Ks High', "Four of a Kind, 9's",
      "Full House, A's over K's", 'Flush, As High', 'Straight, Wheel',
      "Three of a Kind, 8's", "Two Pair, A's & K's", 'Pair', 'High Card', 'A High', '两对',
    ].map(formatHandNameZh)).toEqual([
      '皇家同花顺', '同花顺', '四条', '葫芦', '同花', '顺子', '三条', '两对', '一对', '高牌', '高牌', '两对',
    ]);
  });

  it('localizes old history entries without translating nicknames or adding a hand to refunds', () => {
    expect(formatWinnersTextZh("Flush +120(Two Pair, A's & K's)，小王 +80(10 High)，Bob +20"))
      .toBe('Flush +120(两对)，小王 +80(高牌)，Bob +20');
  });
});

describe('calculatePots', () => {
  it('splits main pot and multiple side pots accurately', () => {
    const pots = calculatePots([
      { playerId: 'p1', amount: 100, folded: false },
      { playerId: 'p2', amount: 300, folded: false },
      { playerId: 'p3', amount: 500, folded: false },
      { playerId: 'p4', amount: 150, folded: true },
    ]);

    expect(pots).toEqual([
      { amount: 400, eligiblePlayerIds: ['p1', 'p2', 'p3'] }, // 100*4
      { amount: 450, eligiblePlayerIds: ['p2', 'p3'] },       // (300-100)*2 + 50(p4)
      { amount: 200, eligiblePlayerIds: ['p3'] },             // 500-300
    ]);
  });
});

describe('PokerTable state machine', () => {
  it('enforces heads-up blind & turn order (preflop SB/Dealer first, postflop BB first)', () => {
    const deck = makeDeck([
      'As', 'Ks', // seat 1 (BB on hand 1)
      'Qh', 'Jh', // seat 0 (Dealer/SB on hand 1)
      '2c', '7d', '9s', // flop
      '4c', // turn
      '5d', // river
    ]);
    const table = new PokerTable('ROOM1', 'p0', DEFAULT_CONFIG, () => deck);
    table.sitDown('p0', 'Alice', 0, 1000);
    table.sitDown('p1', 'Bob', 1, 1000);

    table.startHand();
    expect(table.dealerSeat).toBe(0);
    expect(table.smallBlindSeat).toBe(0);
    expect(table.bigBlindSeat).toBe(1);
    // Heads-up preflop: Dealer/SB (seat 0) acts first
    expect(table.currentTurnSeat).toBe(0);

    // Privacy check before showdown
    const viewP0 = table.getPlayerView('p0');
    const p1InView = viewP0.players.find((p) => p.playerId === 'p1')!;
    expect(viewP0.myHoleCards).not.toBeNull();
    expect(p1InView.hasCards).toBe(true);
    expect(p1InView.revealedCards).toBeNull();

    // p0 calls 10 (total 20), p1 checks
    table.applyAction('p0', 'call');
    expect(table.currentTurnSeat).toBe(1);
    table.applyAction('p1', 'check');

    // Postflop: BB (seat 1) acts first
    expect(table.street).toBe('flop');
    expect(table.currentTurnSeat).toBe(1);
  });

  it('handles 3-way all-in with main + side pots and different winners', () => {
    // Dealer will be seat 0 (first seat clockwise from -1)
    // Dealing starts left of dealer: seat 1, seat 2, seat 0
    // Seat 1 (SB): 100 stack, gets Ah Ad (strongest)
    // Seat 2 (BB): 300 stack, gets Ks Kd (beats seat 0, loses to seat 1)
    // Seat 0 (BTN): 500 stack, gets 2c 3c (loses)
    const deck = makeDeck([
      'Ah', 'Ad', // seat 1
      'Ks', 'Kd', // seat 2
      '2c', '3c', // seat 0
      '5h', '8d', 'Jc', '9s', '4h', // board: no straight/flush for 2c3c
    ]);
    const table = new PokerTable('ROOM2', 'p0', { ...DEFAULT_CONFIG, minBuyIn: 50 }, () => deck);
    table.sitDown('p0', 'P0', 0, 500);
    table.sitDown('p1', 'P1', 1, 100);
    table.sitDown('p2', 'P2', 2, 300);

    table.startHand();
    expect(table.dealerSeat).toBe(0);
    expect(table.smallBlindSeat).toBe(1);
    expect(table.bigBlindSeat).toBe(2);
    // UTG is seat 0
    expect(table.currentTurnSeat).toBe(0);

    table.applyAction('p0', 'allin'); // 500
    table.applyAction('p1', 'allin'); // 100
    table.applyAction('p2', 'allin'); // 300

    expect(table.street).toBe('showdown');
    // Main pot: 100*3 = 300 -> p1 wins (total 300)
    // Side pot 1: (300-100)*2 = 400 -> p2 wins (total 400)
    // Side pot 2 (uncalled): 500-300 = 200 -> returned to p0
    expect(table.getPlayerById('p1')!.stack).toBe(300);
    expect(table.getPlayerById('p2')!.stack).toBe(400);
    expect(table.getPlayerById('p0')!.stack).toBe(200);
    expect(table.lastWinners.map(pot => pot.winners[0].handName)).toEqual(['一对', '一对', undefined]);
  });

  it('awards odd chip clockwise from dealer left on tied split', () => {
    const deck = makeDeck([
      '2c', '3d', // seat 1 (SB, folds)
      '4c', '5d', // seat 2 (BB, ties)
      '6c', '7d', // seat 0 (BTN, ties)
      'As', 'Ks', 'Qs', 'Js', 'Ts', // board royal flush
    ]);
    const table = new PokerTable('ROOM4', 'p0', { ...DEFAULT_CONFIG, smallBlind: 1, bigBlind: 2, minBuyIn: 1 }, () => deck);
    table.sitDown('p0', 'P0', 0, 3);   // BTN
    table.sitDown('p1', 'P1', 1, 100); // SB
    table.sitDown('p2', 'P2', 2, 100); // BB

    table.startHand();
    table.applyAction('p0', 'allin'); // 3
    table.applyAction('p1', 'fold');  // put 1
    table.applyAction('p2', 'call');  // put 3 -> pot = 7

    expect(table.street).toBe('showdown');
    // Dealer is seat 0. Seat left of dealer is seat 2 (closest clockwise) vs seat 0 (distance 3).
    // So seat 2 gets 4, seat 0 gets 3!
    expect(table.getPlayerById('p2')!.stack).toBe(101); // 100 - 3 + 4
    expect(table.getPlayerById('p0')!.stack).toBe(3);   // 0 + 3
    expect(table.lastWinners[0].winners.map(w => w.handName)).toEqual(['皇家同花顺', '皇家同花顺']);
  });

  it('does not re-open betting for already-acted players after a short all-in', () => {
    const deck = makeDeck([
      'Ah', 'Kh',
      'Qd', 'Jd',
      'Tc', '9c',
    ]);
    const table = new PokerTable('ROOM5', 'p0', { ...DEFAULT_CONFIG, smallBlind: 10, bigBlind: 20, minBuyIn: 10 }, () => deck);
    table.sitDown('p0', 'P0', 0, 500); // BTN
    table.sitDown('p1', 'P1', 1, 500); // SB
    table.sitDown('p2', 'P2', 2, 50);  // BB (short stack)

    table.startHand();
    // P0 (UTG) raises to 40 (minRaise is 20)
    table.applyAction('p0', 'raise', 40);
    // P1 calls 40
    table.applyAction('p1', 'call');
    // P2 goes all-in for 50 (only +10 over 40, which is < minRaise 20!)
    table.applyAction('p2', 'allin');

    // Now it's back to P0. Because +10 < minRaise(20) and P0 already acted, P0 CANNOT raise!
    expect(table.currentTurnSeat).toBe(0);
    const legalP0 = table.getPlayerView('p0').legalActions!;
    expect(legalP0.canCall).toBe(true);
    expect(legalP0.callAmount).toBe(10);
    expect(legalP0.canRaise).toBe(false);
    expect(() => table.applyAction('p0', 'raise', 100)).toThrow();
  });

  it('only lets the folded seat reveal after an automatic showdown', () => {
    const table = new PokerTable('SHOW', 'p0', DEFAULT_CONFIG);
    for (let i = 0; i < 3; i++) table.sitDown('p' + i, 'Seat ' + i, i, 1000);
    table.startHand();
    table.applyAction('p0', 'fold');
    table.applyAction('p1', 'allin');
    table.applyAction('p2', 'call');
    table.sitDown('late', 'Late', 3, 1000);
    expect(table.getPlayerView('observer').players.map(p => p.cardsPublic)).toEqual([false, true, true, false]);
    expect(() => table.showCards('p1', table.handId)).toThrow('底牌已公开');
    expect(() => table.showCards('late', table.handId)).toThrow('没有可亮的底牌');
    table.showCards('p0', table.handId);
    expect(table.getPlayerView('p2').players[0]).toMatchObject({
      status: 'folded', cardsPublic: true, revealedCards: table.getPlayerView('p0').myHoleCards,
    });
  });

  it('awards pot immediately without revealing hole cards when all others fold', () => {
    const table = new PokerTable('ROOM6', 'p0', DEFAULT_CONFIG);
    table.sitDown('p0', 'Alice', 0, 1000);
    table.sitDown('p1', 'Bob', 1, 1000);

    table.startHand();
    table.applyAction('p0', 'raise', 60);
    table.applyAction('p1', 'fold');

    expect(table.street).toBe('showdown');
    expect(table.getPlayerById('p0')!.stack).toBe(1020);
    expect(table.getPlayerById('p1')!.stack).toBe(980);

    const viewP1 = table.getPlayerView('p1');
    const p0InView = viewP1.players.find((p) => p.playerId === 'p0')!;
    expect(p0InView.revealedCards).toBeNull();
  });
});

describe('Upgraded Bot AI', () => {
  it('folds 72o from UTG facing a raise', () => {
    const res = decideBotAction({
      holeCards: ['7s', '2d'],
      communityCards: [],
      street: 'preflop',
      legal: {
        canFold: true,
        canCheck: false,
        canCall: true,
        callAmount: 60,
        canBet: false,
        canRaise: true,
        minBetOrRaiseTo: 120,
        maxBetOrRaiseTo: 2000,
      },
      potSize: 90,
      currentBet: 60,
      stack: 2000,
      bigBlind: 20,
      style: 'tag',
      position: 'UTG',
    });
    expect(res.action).toBe('fold');
  });

  it('3-bets AA facing a preflop open', () => {
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0.2);
    try {
      const res = decideBotAction({
        holeCards: ['As', 'Ah'],
        communityCards: [],
        street: 'preflop',
        legal: {
          canFold: true,
          canCheck: false,
          canCall: true,
          callAmount: 60,
          canBet: false,
          canRaise: true,
          minBetOrRaiseTo: 120,
          maxBetOrRaiseTo: 2000,
        },
        potSize: 90,
        currentBet: 60,
        stack: 2000,
        bigBlind: 20,
        style: 'tag',
        position: 'BTN',
      });
      expect(res.action).toBe('raise');
      expect(res.amount).toBeGreaterThanOrEqual(120);
    } finally {
      spy.mockRestore();
    }
  });

  it('shoves all-in short-stacked (< 14BB) with AKs', () => {
    const res = decideBotAction({
      holeCards: ['As', 'Ks'],
      communityCards: [],
      street: 'preflop',
      legal: {
        canFold: true,
        canCheck: false,
        canCall: true,
        callAmount: 20,
        canBet: false,
        canRaise: true,
        minBetOrRaiseTo: 40,
        maxBetOrRaiseTo: 220,
      },
      potSize: 30,
      currentBet: 20,
      stack: 220, // 11 BB
      bigBlind: 20,
      style: 'tag',
      position: 'CO',
    });
    expect(res.action).toBe('allin');
  });

  it('folds J6o on double-paired board (Ks 5h Kc 5c 3d) facing heavy bet', () => {
    const res = decideBotAction({
      holeCards: ['Js', '6d'],
      communityCards: ['Ks', '5h', 'Kc', '5c', '3d'],
      street: 'river',
      legal: {
        canFold: true,
        canCheck: false,
        canCall: true,
        callAmount: 1000,
        canBet: false,
        canRaise: false,
        minBetOrRaiseTo: 1000,
        maxBetOrRaiseTo: 1000,
      },
      potSize: 3500,
      currentBet: 1000,
      stack: 1000,
      bigBlind: 20,
      style: 'lag',
      position: 'BB',
    });
    expect(res.action).toBe('fold');
  });

  it('folds middle pair on river facing a pot-sized bluff bet', () => {
    const res = decideBotAction({
      holeCards: ['Th', '9h'], // middle pair (9s) on K-9-4-2-7 rainbow
      communityCards: ['Ks', '9d', '4c', '2h', '7s'],
      street: 'river',
      legal: {
        canFold: true,
        canCheck: false,
        canCall: true,
        callAmount: 300,
        canBet: false,
        canRaise: false,
        minBetOrRaiseTo: 300,
        maxBetOrRaiseTo: 1200,
      },
      potSize: 300,
      currentBet: 300,
      stack: 1200,
      bigBlind: 20,
      style: 'tag',
      position: 'BB',
    });
    expect(res.action).toBe('fold');
  });

  it('4-bets KK facing a preflop 3-bet', () => {
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0.2);
    try {
      const res = decideBotAction({
        holeCards: ['Ks', 'Kh'],
        communityCards: [],
        street: 'preflop',
        legal: {
          canFold: true,
          canCheck: false,
          canCall: true,
          callAmount: 180,
          canBet: false,
          canRaise: true,
          minBetOrRaiseTo: 300,
          maxBetOrRaiseTo: 2000,
        },
        potSize: 270,
        currentBet: 180, // 9 BB (3-bet)
        stack: 2000,
        bigBlind: 20,
        style: 'tag',
        position: 'CO',
      });
      expect(res.action).toBe('raise');
      expect(res.amount).toBeGreaterThanOrEqual(300);
    } finally {
      spy.mockRestore();
    }
  });

  it('folds 72o on board trips (6h Th Kh Tc Ts) facing heavy bet', () => {
    const res = decideBotAction({
      holeCards: ['7s', '2d'],
      communityCards: ['6h', 'Th', 'Kh', 'Tc', 'Ts'],
      street: 'river',
      legal: {
        canFold: true,
        canCheck: false,
        canCall: true,
        callAmount: 1710,
        canBet: false,
        canRaise: false,
        minBetOrRaiseTo: 1710,
        maxBetOrRaiseTo: 1710,
      },
      potSize: 2300,
      currentBet: 1710,
      stack: 1710,
      bigBlind: 40,
      style: 'tight',
      position: 'BB',
    });
    expect(res.action).toBe('fold');
  });

  it('flags preflop call with trash hand (72o) and postflop air call as mistakes', () => {
    const preLegal = {
      canFold: true,
      canCheck: false,
      canCall: true,
      callAmount: 60,
      canBet: false,
      canRaise: true,
      minBetOrRaiseTo: 120,
      maxBetOrRaiseTo: 2000,
    };
    const preAnalysis = analyzeSituationForCoach({
      holeCards: ['7s', '2d'],
      communityCards: [],
      street: 'preflop',
      position: 'MP',
      legal: preLegal,
      potSize: 90,
      currentBet: 60,
      bigBlind: 20,
    });
    const preFeedback = evaluateUserDecision({
      action: 'call',
      analysis: preAnalysis,
      legal: preLegal,
      street: 'preflop',
      holeCards: ['7s', '2d'],
    });
    expect(preFeedback.grade).toBe('mistake');

    const postLegal = {
      canFold: true,
      canCheck: false,
      canCall: true,
      callAmount: 200,
      canBet: false,
      canRaise: false,
      minBetOrRaiseTo: 200,
      maxBetOrRaiseTo: 1800,
    };
    const postAnalysis = analyzeSituationForCoach({
      holeCards: ['8s', '3d'],
      communityCards: ['Kh', 'Jc', '4s'],
      street: 'flop',
      position: 'MP',
      legal: postLegal,
      potSize: 200,
      currentBet: 200,
      bigBlind: 20,
    });
    const postFeedback = evaluateUserDecision({
      action: 'call',
      analysis: postAnalysis,
      legal: postLegal,
      street: 'flop',
      holeCards: ['8s', '3d'],
    });
    expect(postFeedback.grade).toBe('mistake');
  });

  it('does not treat board-gifted pair/two-pair as player made hand and warns on 4-flush board', () => {
    const legal = {
      canFold: true,
      canCheck: false,
      canCall: true,
      callAmount: 100,
      canBet: false,
      canRaise: false,
      minBetOrRaiseTo: 100,
      maxBetOrRaiseTo: 1000,
    };

    // Board has Ks-Kh-7c-4d-2s, player holds 8s-3d (pure air)
    const boardPairAnalysis = analyzeSituationForCoach({
      holeCards: ['8s', '3d'],
      communityCards: ['Ks', 'Kh', '7c', '4d', '2s'],
      street: 'river',
      position: 'BTN',
      legal,
      potSize: 200,
      currentBet: 100,
      bigBlind: 20,
    })!;
    expect(boardPairAnalysis.verdict).toBe('caution');
    expect(boardPairAnalysis.handTitle).toContain('公对');

    // 4-flush board As-9s-4s-2s-Kc, player holds Kd-9d (two pair, no spade)
    const fourFlushAnalysis = analyzeSituationForCoach({
      holeCards: ['Kd', '9d'],
      communityCards: ['As', '9s', '4s', '2s', 'Kc'],
      street: 'river',
      position: 'CO',
      legal,
      potSize: 300,
      currentBet: 100,
      bigBlind: 20,
    })!;
    expect(fourFlushAnalysis.verdict).toBe('neutral');
    expect(fourFlushAnalysis.recommendation).toContain('4张同花');
  });

  it('recommends short-stack Push (All-in) when <= 14BB preflop', () => {
    const shortAnalysis = analyzeSituationForCoach({
      holeCards: ['As', 'Kd'],
      communityCards: [],
      street: 'preflop',
      position: 'CO',
      legal: {
        canFold: true,
        canCheck: false,
        canCall: true,
        callAmount: 20,
        canBet: false,
        canRaise: true,
        minBetOrRaiseTo: 40,
        maxBetOrRaiseTo: 200,
      },
      potSize: 30,
      currentBet: 20,
      bigBlind: 20,
      stack: 200, // 10BB
    })!;
    expect(shortAnalysis.verdict).toBe('good');
    expect(shortAnalysis.recommendedAction).toContain('Push');
  });
});
