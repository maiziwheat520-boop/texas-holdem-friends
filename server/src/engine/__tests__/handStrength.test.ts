import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  evaluatePostflopHand, PokerTable, analyzeSituationForCoach, decideBotAction, evaluateHandHint, evaluateUserDecision,
  type Card, type LegalActionsInfo,
} from '@texas/shared';

const flop: Card[] = ['Ks', '8h', '2d'];
const bottom: [Card, Card] = ['2c', '7d'];

function legalFor(stack: number, callAmount = 0): LegalActionsInfo {
  return {
    canFold: callAmount > 0, canCheck: !callAmount, canCall: callAmount > 0,
    canBet: !callAmount, canRaise: callAmount > 0 && stack > callAmount,
    callAmount, minBetOrRaiseTo: Math.min(stack, Math.max(20, 2 * callAmount)), maxBetOrRaiseTo: stack,
  };
}

function coach(holeCards: [Card, Card], stack = 130, callAmount = 0, communityCards = flop) {
  return analyzeSituationForCoach({
    holeCards, communityCards, position: 'BTN', street: communityCards.length === 3 ? 'flop' : 'turn',
    legal: legalFor(stack, callAmount), stack, potSize: 100 + callAmount, currentBet: callAmount, bigBlind: 20,
  })!;
}

describe('postflop coach', () => {
  it('reserves low-SPR shoves for value hands on safe boards', () => {
    for (const cards of [bottom, ['8c', '7d'], ['Kc', '7d']] as [Card, Card][]) {
      expect(coach(cards).recommendedAction).toContain('过牌');
      expect(coach(cards, 130, 130).recommendedAction).toContain('弃牌');
    }
    for (const cards of [['Ac', 'Ad'], ['Kc', '8d'], ['Kc', 'Ad']] as [Card, Card][]) {
      expect(coach(cards).recommendedAction).toContain('全下');
      expect(coach(cards, 131).recommendedAction).not.toContain('全下');
      expect(coach(cards, 200, 100).recommendedAction).not.toContain('全下');
    }
    expect(coach(['Ac', 'Ad'], 100, 100, ['Ks', '8s', '2s', '4s']).recommendedAction).toContain('弃牌');
    expect(coach(['Kc', '7d'], 100, 100, ['Ks', 'Qs', 'Js', 'Th']).recommendedAction).toContain('弃牌');
  });

  it('respects a smaller opposing shove even when hero covers it', () => {
    const state = { myPlayerId: 'hero', players: [{ status: 'allin' as const, betThisStreet: 20 }] };
    const analysis = analyzeSituationForCoach({
      state, holeCards: bottom, communityCards: flop, position: 'BTN', street: 'flop',
      legal: legalFor(130, 20), stack: 130, potSize: 120, currentBet: 20, bigBlind: 20,
    });
    expect(analysis?.recommendedAction).toContain('弃牌');
  });

  it('checks weak pairs, calls cheaply and folds to half pot', () => {
    expect(coach(bottom, 200, 10).recommendedAction).toContain('跟注');
    expect(coach(bottom, 200, 50).recommendedAction).toContain('弃牌');
    const analysis = coach(bottom);
    const review = evaluateUserDecision({
      analysis, action: 'allin', legal: legalFor(130), street: 'flop', holeCards: bottom,
    });
    expect(review.grade).toBe('mistake');
    expect(review.explanation).toContain('底对');
  });

  it('does not promise profit from a draw', () => {
    const holeCards: [Card, Card] = ['As', '7s'];
    const analysis = coach(holeCards, 200, 20, ['Ks', '8s', '2d']);
    expect(analysis.outs).toBe(9);
    expect(analysis.recommendedAction).toContain('跟注');
    const review = evaluateUserDecision({
      analysis, action: 'call', legal: legalFor(200, 20), street: 'flop', holeCards,
    });
    expect([analysis.recommendedAction, analysis.recommendation, review.title, review.explanation].join(' '))
      .not.toMatch(/\+EV|长期盈利/);
  });

  it('folds bottom pair to a 200 shove into 100 and rewards the fold', () => {
    const table = new PokerTable('TEST', 'hero', {
      smallBlind: 10, bigBlind: 20, defaultBuyIn: 250, minBuyIn: 200, maxBuyIn: 2000,
      turnTimeoutSec: 30, maxPlayers: 9, autoStartDelaySec: 4,
    }, () => ['As', 'Ah', ...bottom, ...flop, '4c', '5c']);
    table.sitDown('hero', 'Hero', 0, 250);
    table.sitDown('bb', 'BB', 1, 250);
    table.startHand();
    table.applyAction('hero', 'raise', 50);
    table.applyAction('bb', 'call');
    expect(table.getPlayerView('hero').totalPot).toBe(100);
    table.applyAction('bb', 'allin');
    const view = table.getPlayerView('hero');
    const stack = view.players.find(p => p.playerId === 'hero')!.stack;
    expect(view).toMatchObject({ street: 'flop', totalPot: 300, myHoleCards: bottom, communityCards: flop });
    expect(stack).toBe(200);
    const legal = view.legalActions!;
    const spot = {
      holeCards: view.myHoleCards, street: view.street, communityCards: view.communityCards,
      legal, stack, currentBet: view.currentBet, potSize: view.totalPot, bigBlind: view.config.bigBlind,
    };
    const analysis = analyzeSituationForCoach({ ...spot, position: 'BTN' })!;
    expect(analysis.recommendedAction).toContain('弃牌');
    expect(analysis.recommendedAction).not.toMatch(/全下|all-in/i);
    expect(analysis.handTitle).toContain('底对');
    expect(analysis.potOddsPct).toBe(40);
    const review = (action: 'fold' | 'call' | 'allin') => evaluateUserDecision({ ...spot, analysis, action });
    expect(review('fold').grade).toBe('good');
    for (const action of ['call', 'allin'] as const) {
      expect(review(action).grade).toBe('mistake');
      expect(review(action).explanation).toContain('底对');
    }
  });
});

describe('made hands', () => {
  it.each([
    ['2c 7d', 'bottom_pair', '底对'],
    ['8c 7d', 'middle_pair', '中对'],
    ['Kc 7d', 'top_pair_weak_kicker', '顶对弱踢脚'],
    ['Kc Ad', 'top_pair_good_kicker', '顶对强踢脚'],
    ['Ac Ad', 'overpair', '超对'],
    ['6c 6d', 'mid_pocket', '中间口袋对'],
    ['8c 8d', 'set', '暗三'],
    ['Kc 8d', 'strong_two_pair', '真两对'],
    ['Qc 7d', 'high_card', '高牌'],
  ])('classifies %s on K82', (cards, madeHand, labelZh) => {
    expect(evaluatePostflopHand(cards.split(' '), flop)).toMatchObject({ madeHand, labelZh });
  });

  it.each([
    ['2c 2s', 'Ks 8h 3d', 'underpair'],
    ['Ac 7s', 'Ks Kh 2d', 'board_pair'],
    ['Kc 7s', 'Ks Kh 2d', 'trips'],
    ['Ac 7s', 'Ks Kh Kd', 'board_trips'],
    ['2c 2s', 'Ks Kh 8h 8d 4c', 'board_two_pair'],
    ['8c 8s', 'Ks Kh 8h', 'full_house_plus'],
    ['Ac 5s', '2s 3h 4d', 'straight'],
  ])('distinguishes %s on %s', (cards, board, madeHand) => {
    expect(evaluatePostflopHand(cards.split(' '), board.split(' ')).madeHand).toBe(madeHand);
  });

  it('recognizes the highest available kicker below Q', () => {
    expect(evaluatePostflopHand(['As', 'Jd'], ['Ac', 'Kh', 'Qs'])).toMatchObject({
      pairClass: 'top_pair_good_kicker', kickerClass: 'good',
    });
  });

  it('uses the two best pairs and distinguishes top from bottom on a paired board', () => {
    const board = ['Ks', '8h', '8s', '2d'];
    const low = evaluatePostflopHand(bottom, board);
    const high = evaluatePostflopHand(['Kc', '7d'], board);
    expect(low).toMatchObject({ madeHand: 'board_paired_two_pair', pairClass: 'bottom_pair', canStackOff: false });
    expect(high.pairClass).toBe('top_pair_weak_kicker');
    expect(high.relativeStrength).toBeGreaterThan(low.relativeStrength);
    expect(evaluatePostflopHand(['Kc', '2c'], board).madeHand).toBe('board_paired_two_pair');
    expect(evaluatePostflopHand(['Ac', '2c'], [...board, '2s']).texture.doublePaired).toBe(true);
  });

  it.each([
    ['2s 3c 4h 5s 6d', 'straight'],
    ['As Ks 9s 6s 5s', 'flush'],
    ['Ks Kh Kd 8s 8c', 'full_house_plus'],
    ['Ks Kh Kd Kc As', 'full_house_plus'],
    ['As Ks Qs Js Ts', 'full_house_plus'],
  ])('does not stack off with the board on %s', (board, madeHand) => {
    expect(evaluatePostflopHand(['2c', '3d'], board.split(' '))).toMatchObject({
      madeHand, playsBoard: true, canStackOff: false,
    });
  });

  it('discounts the bottom end of a flopped straight', () => {
    const board = ['5c', '6h', '7d'];
    const low = evaluatePostflopHand(['3d', '4c'], board);
    const high = evaluatePostflopHand(['8d', '9c'], board);
    expect(low.relativeStrength).toBeLessThan(high.relativeStrength);
    expect(high.canStackOff).toBe(true);
  });

  it('compares straights and flushes against the actual board', () => {
    const board = ['Ks', '9s', '6s', '4s'];
    expect(evaluatePostflopHand(['As', '3d'], board)).toMatchObject({
      flushClass: 'nut', canStackOff: true, texture: { fourFlush: true, threat: 'high' },
    });
    expect(evaluatePostflopHand(['2s', '3d'], board)).toMatchObject({ flushClass: 'weak', canStackOff: false });
    const run = ['3s', '4c', '5h', '6s'];
    expect(evaluatePostflopHand(['2c', 'Kd'], run).canStackOff).toBe(false);
    expect(evaluatePostflopHand(['8c', 'Kd'], [...run, '7h']).playsBoard).toBe(false);
    expect(evaluatePostflopHand(['Ac', 'Ad'], run).texture.oneCardStraight).toBe(true);
    expect(evaluatePostflopHand(['Ac', 'Ad'], board.slice(0, 3)).texture.threeFlush).toBe(true);
  });
});

describe('draws with private card contribution', () => {
  it.each([
    ['As 7s', 'Ks 8s 2d', 'flush_draw', 9],
    ['6s 7c', '4h 5d Ks', 'oesd', 8],
    ['6s 8c', '4h 7d Ts', 'oesd', 8],
    ['Ac 2s', '3h 4c Kd', 'gutshot', 4],
    ['2s 3d', '4h 5c Kd', 'oesd', 8],
    ['6s 7s', '4s 5s Kd', 'combo_draw', 15],
    ['As 2s', '3s 4s Kd', 'combo_draw', 12],
    ['Ac 7d', 'Ks 8s 2s 4s', null, 0],
    ['Ac Kd', '6s 7h 8c 9d', null, 0],
    ['6c Kd', '6s 7h 8c 9d', null, 0],
    ['6s 7s', '4s 5s Kd Qc 2d', null, 0],
  ])('counts %s on %s', (cards, board, draw, outs) => {
    expect(evaluatePostflopHand(cards.split(' '), board.split(' '))).toMatchObject({ draw, outs });
  });
});

describe('postflop bot and hints', () => {
  afterEach(() => vi.restoreAllMocks());

  function act(holeCards: [Card, Card], communityCards: Card[], stack: number, call = 0) {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    return decideBotAction({
      holeCards, communityCards, stack, style: 'lag', isPreflopAggressor: true,
      street: communityCards.length === 3 ? 'flop' : communityCards.length === 4 ? 'turn' : 'river',
      legal: legalFor(stack, call), currentBet: call, potSize: 100 + call, bigBlind: 20,
    });
  }

  it('checks instead of c-betting all or almost all the stack', () => {
    for (const stack of [30, 34, 40]) {
      expect(act(bottom, flop, stack).action).toBe('check');
      expect(act(['8c', '7d'], flop, stack).action).toBe('check');
      expect(act(['Qc', '7d'], flop, stack).action).toBe('check');
    }
    expect(act(['Ac', 'Ad'], flop, 34).action).toBe('allin');
  });

  it('guards value bets and bluff raises that hit the stack limit', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    expect(decideBotAction({
      holeCards: ['Ac', 'Ad'], communityCards: ['Ks', '8s', '2s'], street: 'flop',
      stack: 40, potSize: 100, bigBlind: 20, currentBet: 0, style: 'lag', legal: legalFor(40),
    }).action).toBe('check');
    expect(decideBotAction({
      holeCards: ['Qc', '7d'], communityCards: flop, street: 'flop', style: 'lag',
      stack: 200, potSize: 180, bigBlind: 20, currentBet: 80, legal: legalFor(200, 80),
    }).action).toBe('fold');
  });

  it('protects showdown value on paired and dangerous boards', () => {
    expect(act(bottom, ['Ks', 'Kh', '2d'], 100).action).toBe('check');
    expect(act(bottom, [...flop, '8s'], 100, 100).action).toBe('fold');
    expect(act(bottom, ['Ks', '8s', '2d', '5s', 'Js'], 100).action).toBe('check');
    expect(act(bottom, flop, 200, 200).action).toBe('fold');
  });

  it('does not call off on four suited or connected community cards alone', () => {
    expect(act(['Ac', '7d'], ['Ks', '8s', '2s', '4s'], 50, 50).action).toBe('fold');
    expect(act(['Ac', 'Kd'], ['6s', '7h', '8c', '9d'], 50, 50).action).toBe('fold');
  });

  it('shares the precise hand and draw labels with the coach', () => {
    expect(evaluateHandHint(bottom, flop)?.labelZh).toBe('底对');
    expect(evaluateHandHint(['8c', '7d'], flop)?.labelZh).toBe('中对');
    expect(evaluateHandHint(['As', '7s'], ['Ks', '8s', '2d'])?.labelZh).toContain('同花听牌');
    expect(evaluateHandHint(['Ac', '7d'], ['Ks', '8s', '2s', '4s'])?.tier).toBe('weak');
  });
});

describe('bluff-aware review', () => {
  it('distinguishes late steals from early opens, weak shoves and expensive calls', () => {
    function review(position: 'CO' | 'BTN' | 'SB' | 'UTG' | 'MP', action: 'raise' | 'allin' | 'call') {
      const currentBet = action === 'call' ? 120 : 20;
      const spot = {
        holeCards: bottom, street: 'preflop' as const, position, communityCards: [],
        legal: legalFor(2000, currentBet), stack: 2000, bigBlind: 20, currentBet, potSize: 30 + currentBet,
      };
      return evaluateUserDecision({
        ...spot, analysis: analyzeSituationForCoach(spot), action, amount: action === 'raise' ? 60 : undefined,
      });
    }
    for (const position of ['CO', 'BTN', 'SB'] as const) {
      expect(review(position, 'raise')).toMatchObject({ grade: 'ok', title: '偷盲 / 诈唬加注' });
    }
    expect(review('UTG', 'raise').grade).toBe('mistake');
    expect(review('MP', 'raise').grade).toBe('mistake');
    expect(review('BTN', 'allin').grade).toBe('mistake');
    expect(review('SB', 'call').grade).toBe('mistake');
  });

  it('recognizes a bluff bet with air and a bluff raise facing a bet', () => {
    const holeCards: [Card, Card] = ['Qc', '7d'];
    for (const action of ['bet', 'raise'] as const) {
      const call = action === 'bet' ? 0 : 50;
      expect(evaluateUserDecision({
        holeCards, street: 'flop', action, amount: 120, legal: legalFor(400, call),
        analysis: coach(holeCards, 400, call),
      })).toMatchObject({ grade: 'ok', title: '诈唬施压' });
    }
  });

  it('recognizes a semi-bluff with a flush draw', () => {
    const holeCards: [Card, Card] = ['As', '7s'];
    for (const action of ['bet', 'raise'] as const) {
      const call = action === 'bet' ? 0 : 20;
      expect(evaluateUserDecision({
        holeCards, street: 'flop', action, amount: 50, legal: legalFor(200, call),
        analysis: coach(holeCards, 200, call, ['Ks', '8s', '2d']),
      })).toMatchObject({ grade: 'ok', title: '半诈唬施压' });
    }
  });

  it('flags expensive bottom-pair calls and distinguishes calling off from shoving', () => {
    function review(action: 'call' | 'allin' | 'bet', call: number) {
      return evaluateUserDecision({
        holeCards: bottom, street: 'flop', action, amount: action === 'bet' ? 200 : undefined,
        legal: legalFor(200, call), analysis: coach(bottom, 200, call),
      });
    }
    expect(review('call', 100)).toMatchObject({ grade: 'mistake', title: '跟注投入过多' });
    for (const action of ['call', 'allin'] as const) {
      expect(review(action, 200)).toMatchObject({ grade: 'mistake', explanation: expect.stringContaining('不宜用弱牌接全下') });
    }
    for (const action of ['allin', 'bet'] as const) {
      expect(review(action, 0)).toMatchObject({ grade: 'mistake', title: '高风险诈唬全下' });
    }
  });
});

describe('stack depth and bot VPIP', () => {
  afterEach(() => vi.restoreAllMocks());

  it('light 3-bets 65s at 200 BB but folds at 20 BB against the same open', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.22);
    const act = (stack: number) => decideBotAction({
      holeCards: ['6s', '5s'], communityCards: [], street: 'preflop', position: 'MP', style: 'tag',
      bigBlind: 20, stack, currentBet: 50, potSize: 80, legal: legalFor(stack, 50),
    });
    expect(act(400).action).toBe('fold');
    expect(act(4000).action).toBe('raise');
  });

  it('still rejects a stack-sized continuation bet with bottom pair at 200 BB', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    expect(decideBotAction({
      holeCards: bottom, communityCards: flop, street: 'flop', style: 'lag', isPreflopAggressor: true,
      bigBlind: 20, stack: 4000, currentBet: 0, potSize: 12000, legal: legalFor(4000),
    }).action).toBe('check');
  });
});
