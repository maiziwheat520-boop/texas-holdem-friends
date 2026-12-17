import { evaluatePostflopHand } from './handStrength.js';
import type { ActionType, Card, LegalActionsInfo, PublicPlayerView, Street } from '../types.js';
import { preflopStrength } from './bot.js';
import { squidPressure, type SquidContext } from './squid.js';

export type TablePosition = 'BTN' | 'SB' | 'BB' | 'UTG' | 'MP' | 'CO';

export interface CoachAnalysis {
  position: TablePosition;
  positionLabel: string;
  handNotation: string;
  handTitle: string;
  outs: number;
  estimatedEquityPct: number | null;
  potOddsPct: number | null;
  postflopAction?: ActionType;
  recommendedAction: string;
  recommendation: string;
  verdict: 'good' | 'neutral' | 'caution';
}

export interface ActionFeedback {
  grade: 'good' | 'ok' | 'mistake';
  title: string;
  yourActionLabel: string;
  recommendedActionLabel: string;
  mathSummary: string | null;
  explanation: string;
}

const RANK_ORDER = '23456789TJQKA';
export const POSITION_DESC: Record<TablePosition, string> = {
  UTG: 'UTG（枪口位 · 早位）',
  MP: 'MP（中位）',
  CO: 'CO（关煞位 · 后位）',
  BTN: 'BTN（庄家位 · 最佳位置）',
  SB: 'SB（小盲位 · 翻后不利）',
  BB: 'BB（大盲位 · 防守位）',
};

const ACTION_TEXT: Record<ActionType, string> = {
  fold: '弃牌',
  check: '过牌',
  call: '跟注',
  bet: '下注',
  raise: '加注',
  allin: 'All-in',
};

export function getSeatPositionsMap(
  seatsInOrder: number[],
  dealerSeat: number | null,
  smallBlindSeat: number | null,
  bigBlindSeat: number | null
): Map<number, TablePosition> {
  const result = new Map<number, TablePosition>();
  if (seatsInOrder.length === 0 || dealerSeat === null) return result;

  if (seatsInOrder.length === 2 && smallBlindSeat !== null && bigBlindSeat !== null) {
    result.set(smallBlindSeat, 'BTN');
    result.set(bigBlindSeat, 'BB');
    return result;
  }

  const dealerIdx = seatsInOrder.indexOf(dealerSeat);
  if (dealerIdx === -1) return result;

  const clockwise = [
    ...seatsInOrder.slice(dealerIdx),
    ...seatsInOrder.slice(0, dealerIdx),
  ];

  const n = clockwise.length;
  result.set(clockwise[0], 'BTN');
  if (n > 1) result.set(clockwise[1], 'SB');
  if (n > 2) result.set(clockwise[2], 'BB');

  const remaining = clockwise.slice(3);
  if (remaining.length === 1) {
    result.set(remaining[0], 'CO');
  } else if (remaining.length === 2) {
    result.set(remaining[0], 'UTG');
    result.set(remaining[1], 'CO');
  } else if (remaining.length >= 3) {
    result.set(remaining[0], 'UTG');
    result.set(remaining[remaining.length - 1], 'CO');
    for (let i = 1; i < remaining.length - 1; i++) {
      result.set(remaining[i], 'MP');
    }
  }

  return result;
}

export function formatHandNotation(holeCards: [Card, Card]): string {
  const r1 = holeCards[0][0];
  const r2 = holeCards[1][0];
  const suited = holeCards[0][1] === holeCards[1][1];
  if (r1 === r2) return `${r1}${r2}`;
  const i1 = RANK_ORDER.indexOf(r1);
  const i2 = RANK_ORDER.indexOf(r2);
  const [hi, lo] = i1 >= i2 ? [r1, r2] : [r2, r1];
  return `${hi}${lo}${suited ? 's' : 'o'}`;
}

function squidAdvice(params: SquidContext): string {
  switch (squidPressure(params)) {
    case 'bubble': return ' 鱿鱼泡沫期，你仍是 0 鱼，留意后位抢盲机会，只有独赢主池才能拿鱼。';
    case 'unsafe': return ' 你还在 0 鱼区，优先争取有位置的主池。';
    case 'double': return ' 再拿一条鱼就能翻倍，注意 0 鱼对手可能加大诈唬。';
    case 'safe': return ' 你已有鱼，提防 0 鱼对手为抢主池而诈唬。';
    case 'allSafe': return ' 全桌已有鱼，本轮无需支付鱿鱼赏金。';
    default: return '';
  }
}

export function analyzeSituationForCoach(params: SquidContext & {
  state?: { players?: Pick<PublicPlayerView, 'status' | 'betThisStreet'>[] };
  holeCards: [Card, Card] | null;
  communityCards: Card[];
  street: Street;
  position: TablePosition;
  legal: LegalActionsInfo | null;
  potSize: number;
  currentBet: number;
  bigBlind: number;
  stack?: number;
}): CoachAnalysis | null {
  const { holeCards, communityCards, street, position, legal, potSize, currentBet, bigBlind } = params;
  if (!holeCards || street === 'waiting' || street === 'showdown') return null;

  const resolvedStack = params.stack ?? bigBlind * 100;
  const stackBB = Math.round((resolvedStack / Math.max(1, bigBlind)) * 10) / 10;

  const notation = formatHandNotation(holeCards);
  const positionLabel = POSITION_DESC[position];

  const potOddsPct =
    legal && legal.canCall && legal.callAmount > 0
      ? Math.round((legal.callAmount / (potSize + legal.callAmount)) * 100)
      : null;

  if (street === 'preflop') {
    const score = preflopStrength(holeCards);
    const isLate = position === 'BTN' || position === 'CO';
    const isBlinds = position === 'SB' || position === 'BB';
    const facingRaise = currentBet > bigBlind;

    let recommendation = '';
    let recommendedAction = '过牌 / 弃牌';
    let verdict: CoachAnalysis['verdict'] = 'neutral';

    if (stackBB <= 14) {
      const pushThreshold = isLate || position === 'SB' ? 0.50 : 0.58;
      if (score >= pushThreshold) {
        verdict = 'good';
        recommendedAction = `全下 (Push ${stackBB}BB)`;
        recommendation = `当前仅剩 ${stackBB}BB（短码 Push/Fold 区间），${notation} 建议直接全下最大化弃牌率与收益。`;
      } else if (legal?.canCheck) {
        verdict = 'neutral';
        recommendedAction = '免费过牌';
        recommendation = `仅剩 ${stackBB}BB，${notation} 免费过牌看翻牌即可，避免平跟套池。`;
      } else {
        verdict = 'caution';
        recommendedAction = '弃牌 (保留短码)';
        recommendation = `仅剩 ${stackBB}BB，${notation} 牌力不足以推全下，不要平跟消耗宝贵筹码，直接弃牌。`;
      }
    } else if (score >= 0.78) {
      verdict = 'good';
      recommendedAction = facingRaise ? '3-Bet 加注' : '加注（2.5~3BB）';
      recommendation = facingRaise
        ? `${notation} 属于顶级强牌，面对加注建议 3-Bet 反加建立底池。`
        : `${notation} 属于顶级起手牌，任何位置都应主动加注（2.5~3BB）。`;
    } else if (score >= 0.6) {
      verdict = 'good';
      recommendedAction = facingRaise ? '跟注或 3-Bet' : '加注进池';
      recommendation = facingRaise
        ? `${notation} 牌力较强，有位置时可跟注看翻牌或适度 3-Bet。`
        : `${notation} 在 ${position} 位完全在标准开池范围内，建议加注进池。`;
    } else if (score >= 0.46) {
      verdict = isLate || isBlinds ? 'good' : 'neutral';
      recommendedAction = isLate
        ? '后位加注偷盲'
        : isBlinds && potOddsPct !== null && potOddsPct <= 28
        ? '便宜跟注防守'
        : legal?.canCheck
        ? '过牌'
        : '谨慎弃牌';
      const deepNote = stackBB >= 80 ? `（深筹码 ${stackBB}BB 隐含赔率充足）` : '';
      recommendation = isLate
        ? `${notation} 在后位（${position}）可主动加注偷盲；面对前位大加注需谨慎。`
        : isBlinds && potOddsPct !== null && potOddsPct <= 28
        ? `${notation} 在大盲/小盲赔率较好（需 ${potOddsPct}% 胜率）${deepNote}，可便宜防守看翻牌。`
        : `${notation} 属于边缘牌，在早位（UTG/MP）面对加注建议直接弃牌。`;
    } else {
      verdict = 'caution';
      recommendedAction = legal?.canCheck ? '免费过牌' : '弃牌';
      recommendation = legal?.canCheck
        ? `${notation} 起手较弱，免费过牌看翻牌即可，不要主动造大底池。`
        : `${notation} 长期盈利能力差，遵守翻前纪律直接弃牌是最佳选择。`;
    }

    return {
      position,
      positionLabel,
      handNotation: notation,
      handTitle: `起手牌 ${notation}`,
      outs: 0,
      estimatedEquityPct: null,
      potOddsPct,
      recommendedAction,
      recommendation: recommendation + squidAdvice(params),
      verdict,
    };
  }

  const hand = evaluatePostflopHand(holeCards, communityCards);
  const { texture, labelZh, drawLabelZh, outs, relativeStrength, canStackOff } = hand;
  const handTitle = drawLabelZh ? `${labelZh} · ${drawLabelZh}` : labelZh;
  const callAmount = legal?.callAmount ?? 0;
  const potBeforeCall = Math.max(1, potSize - callAmount);
  const spr = resolvedStack / potBeforeCall;
  const facingShove = callAmount > 0 && (callAmount >= resolvedStack ||
    params.state?.players?.some(p => p.status === 'allin' && p.betThisStreet === currentBet));
  const heavy = callAmount >= potBeforeCall / 2;
  const boardNote = texture.fourFlush ? `公牌已有${texture.maxSuitCount}张同花`
    : texture.oneCardStraight ? '警惕单张成顺'
    : texture.boardTrips ? '公牌已有三条'
    : texture.paired ? '公牌有对子，留意三条和葫芦'
    : texture.threeFlush ? '公牌已有3张同花'
    : texture.threat === 'medium' ? '公牌连张，留意顺子' : '牌面较安全';

  // The rule of four assumes we can see both remaining cards.
  const estimatedEquityPct = outs ? outs * (street === 'flop' && facingShove ? 4 : 2) : null;
  const drawNote = outs ? `约有 ${outs} 张补牌，${street === 'flop' && facingShove ? '到河牌' : '下一张'}命中率约 ${estimatedEquityPct}%，命中也可能落后。` : '';

  function advice(action: ActionType, recommendedAction: string, reason: string,
    verdict: CoachAnalysis['verdict'] = 'neutral'): CoachAnalysis {
    return {
      position, positionLabel, handNotation: notation, handTitle, outs, estimatedEquityPct, potOddsPct,
      postflopAction: action, recommendedAction, verdict,
      recommendation: `${handTitle}，${boardNote}。${drawNote}${reason}${squidAdvice(params)}`,
    };
  }

  if (canStackOff && spr <= 1.3 && !facingShove && (legal?.canBet || legal?.canRaise)) {
    return advice('allin', '全下拿价值 (All-in)', `SPR 为 ${spr.toFixed(2)}，当前成牌够强，可以主动打光。`, 'good');
  }
  if (!callAmount) {
    if (canStackOff && legal?.canBet) {
      return advice('bet', '价值下注（1/2～2/3 池）', '让较弱的成牌和听牌付费。', 'good');
    }
    return advice('check', '过牌控池', outs ? '免费争取改善牌力。' : '控制底池，避免投入过多筹码。');
  }

  if (canStackOff && (relativeStrength >= 0.78 || callAmount <= potBeforeCall || spr <= 1.3)) {
    if (relativeStrength >= 0.78 && !facingShove && legal?.canRaise) {
      return advice('raise', '价值加注', '强成牌可以向较弱的牌争取更多价值。', 'good');
    }
    return advice('call', '跟注', '当前牌力足以继续，跟注保留对方的诈唬。', 'good');
  }

  if (estimatedEquityPct !== null && potOddsPct !== null && estimatedEquityPct >= potOddsPct &&
      (outs >= 8 || (!heavy && !facingShove))) {
    return advice('call', '考虑跟注', `跟注门槛为 ${potOddsPct}%，还要考虑对手范围和后续下注。`);
  }

  const weak = relativeStrength < 0.36;
  const cheap = potOddsPct !== null && potOddsPct <= (weak ? 15 : relativeStrength >= 0.54 ? 26 : 21);
  const showdownValue = relativeStrength >= 0.25 || (hand.pairClass === 'board_pair' && !hand.playsBoard);
  if (!facingShove && cheap && showdownValue && (weak ? !heavy : callAmount <= potBeforeCall / 2)) {
    return advice('call', '谨慎跟注', '跟注成本较低，可以抓诈唬，遇到进一步施压要重新评估。');
  }
  return advice('fold', '弃牌', '当前牌力不足以承担这次下注，保留筹码。', 'caution');
}

/**
 * Evaluates the user's chosen action AFTER they make a decision, returning a detailed coaching review.
 */
export function evaluateUserDecision(params: {
  action: ActionType;
  amount?: number;
  analysis: CoachAnalysis | null;
  legal: LegalActionsInfo;
  street: Street;
  holeCards: [Card, Card] | null;
}): ActionFeedback {
  const { action, amount, analysis, legal, street, holeCards } = params;
  const yourActionLabel =
    amount && (action === 'bet' || action === 'raise')
      ? `${ACTION_TEXT[action]} ${amount}`
      : ACTION_TEXT[action];

  if (!analysis || !holeCards) {
    return {
      grade: 'ok',
      title: '操作已记录',
      yourActionLabel,
      recommendedActionLabel: '-',
      mathSummary: null,
      explanation: '',
    };
  }

  const mathParts: string[] = [];
  if (analysis.handTitle) mathParts.push(`牌力：${analysis.handTitle}`);
  if (analysis.estimatedEquityPct !== null) mathParts.push(`听牌命中率 ≈ ${analysis.estimatedEquityPct}%`);
  if (analysis.potOddsPct !== null) mathParts.push(`跟注门槛 ${analysis.potOddsPct}%`);
  const mathSummary = mathParts.length > 0 ? mathParts.join(' · ') : null;
  const betOrRaise = action === 'bet' || action === 'raise';
  const committing = action === 'allin' || (betOrRaise && amount === legal.maxBetOrRaiseTo);

  if (street === 'preflop') {
    const score = preflopStrength(holeCards);
    if (score >= 0.72 && action === 'fold') {
      return {
        grade: 'mistake',
        title: '漏掉价值：强牌过早弃牌',
        yourActionLabel,
        recommendedActionLabel: analysis.recommendedAction,
        mathSummary,
        explanation: `${analysis.handNotation} 属于强起手牌，翻前弃牌会损失大量长期收益。`,
      };
    }
    if (score < 0.45 && (betOrRaise || action === 'allin')) {
      const canSteal = ['CO', 'BTN', 'SB'].includes(analysis.position) && !committing;
      return {
        grade: canSteal ? 'ok' : 'mistake',
        title: canSteal ? '偷盲 / 诈唬加注' : committing ? '弱牌全下风险过高' : '范围过松：弱牌非最佳位加注',
        yourActionLabel,
        recommendedActionLabel: analysis.recommendedAction,
        mathSummary,
        explanation: canSteal
          ? `在 ${analysis.position} 位用 ${analysis.handNotation} 加注，像是在利用位置偷盲或轻度诈唬。留意对手的防守倾向，控制频率。`
          : committing
          ? `${analysis.handNotation} 牌力较弱，全下被跟注时往往落后，不宜冒险打光筹码。`
          : `在 ${analysis.position} 位用 ${analysis.handNotation} 主动加注容易在翻后陷入被动。`,
      };
    }
    if (score < 0.45 && action === 'call' && (analysis.potOddsPct === null || analysis.potOddsPct >= 22)) {
      return {
        grade: 'mistake',
        title: '-EV 跟注：起手牌过弱',
        yourActionLabel,
        recommendedActionLabel: analysis.recommendedAction,
        mathSummary,
        explanation: `${analysis.handNotation} 在 ${analysis.position} 位面对下注长期亏损，建议直接弃牌。`,
      };
    }
    if (score >= 0.56 && action === 'allin' && analysis.recommendedAction.includes('Push')) {
      return {
        grade: 'good',
        title: '+EV 决策：标准短码全下',
        yourActionLabel,
        recommendedActionLabel: analysis.recommendedAction,
        mathSummary,
        explanation: analysis.recommendation,
      };
    }
    if (score >= 0.62 && (action === 'raise' || action === 'bet')) {
      return {
        grade: 'good',
        title: '+EV 决策：标准主动加注',
        yourActionLabel,
        recommendedActionLabel: analysis.recommendedAction,
        mathSummary,
        explanation: `${analysis.position} 位用 ${analysis.handNotation} 加注进池，有效争夺主动权。`,
      };
    }
    if (score < 0.45 && action === 'fold') {
      return {
        grade: 'good',
        title: '+EV 纪律：果断弃掉弱牌',
        yourActionLabel,
        recommendedActionLabel: analysis.recommendedAction,
        mathSummary,
        explanation: '省下的筹码就是赚到的，耐心等待更好的起手牌和位置。',
      };
    }
    return {
      grade: 'ok',
      title: '合理选择',
      yourActionLabel,
      recommendedActionLabel: analysis.recommendedAction,
      mathSummary,
      explanation: analysis.recommendation,
    };
  }

  // Postflop evaluation
  if (action === 'fold' && legal.canCheck) {
    return {
      grade: 'mistake',
      title: '不建议弃牌：可以免费过牌',
      yourActionLabel,
      recommendedActionLabel: '过牌',
      mathSummary,
      explanation: '无需额外投入筹码时，应始终选择过牌免费看下一张牌。',
    };
  }

  const recommended = analysis.postflopAction;
  const facingAllIn = legal.callAmount > 0 && !legal.canRaise;
  const callsAllIn = recommended === 'call' && facingAllIn;
  if (committing && recommended !== 'allin' && !callsAllIn) {
    const pushing = legal.canBet || legal.canRaise;
    return {
      grade: 'mistake',
      title: pushing ? '高风险诈唬全下' : '不宜用弱牌接全下',
      yourActionLabel,
      recommendedActionLabel: analysis.recommendedAction,
      mathSummary,
      explanation: pushing
        ? `用${analysis.handTitle}主动全下，即便意图诈唬，也需要极高的弃牌率。被跟注时容易撞上强牌，建议${analysis.recommendedAction}。`
        : `当前是${analysis.handTitle}，不宜用弱牌接全下。跟注无法迫使对手弃牌，建议${analysis.recommendedAction}。`,
    };
  }
  if (recommended === 'fold' && action === 'call') {
    return {
      grade: 'mistake',
      title: '跟注投入过多',
      yourActionLabel,
      recommendedActionLabel: analysis.recommendedAction,
      mathSummary,
      explanation: `${analysis.handTitle} 难以承担这次跟注。${facingAllIn ? '不宜用弱牌接全下。' : ''}跟注无法迫使对手弃牌，建议弃牌。`,
    };
  }
  const semiBluff = analysis.estimatedEquityPct !== null && analysis.estimatedEquityPct >= 15;
  if (betOrRaise && !committing &&
      (recommended === 'check' || recommended === 'fold' || (recommended === 'call' && semiBluff))) {
    return {
      grade: 'ok',
      title: semiBluff ? '半诈唬施压' : '诈唬施压',
      yourActionLabel,
      recommendedActionLabel: analysis.recommendedAction,
      mathSummary,
      explanation: semiBluff
        ? `这次${ACTION_TEXT[action]}既有机会让对手弃牌，被跟注后也有听牌作为退路，预计命中率约为 ${analysis.estimatedEquityPct}%。`
        : '这次进攻更像纯诈唬，主要靠牌桌形象和对手的弃牌率获利。考虑你的下注路线在这个牌面上能否代表强牌，并控制诈唬频率。',
    };
  }

  const matched = action === recommended || (committing && (recommended === 'allin' || callsAllIn));
  return {
    grade: matched ? 'good' : 'ok',
    title: matched ? (action === 'fold' ? '合理弃牌' : '合理选择') : '决策复盘',
    yourActionLabel,
    recommendedActionLabel: analysis.recommendedAction,
    mathSummary,
    explanation: analysis.recommendation,
  };
}
