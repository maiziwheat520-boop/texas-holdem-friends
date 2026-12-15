import solver from 'pokersolver';
import type { ActionType, Card, LegalActionsInfo, Street } from '../types.js';
import { preflopStrength } from './bot.js';
import { squidPressure, type SquidContext } from './squid.js';

const { Hand } = solver;

export type TablePosition = 'BTN' | 'SB' | 'BB' | 'UTG' | 'MP' | 'CO';

export interface CoachAnalysis {
  position: TablePosition;
  positionLabel: string;
  handNotation: string;
  handTitle: string;
  outs: number;
  estimatedEquityPct: number | null;
  potOddsPct: number | null;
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
const RANK_VALUE: Record<string, number> = {
  '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8,
  '9': 9, T: 10, J: 11, Q: 12, K: 13, A: 14,
};

const HAND_NAME_ZH: Record<string, string> = {
  'Royal Flush': '皇家同花顺',
  'Straight Flush': '同花顺',
  'Four of a Kind': '四条（金刚）',
  'Full House': '葫芦',
  'Flush': '同花',
  'Straight': '顺子',
  'Three of a Kind': '三条',
  'Two Pair': '两对',
  'Pair': '一对',
  'High Card': '高牌',
};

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

function estimateOuts(holeCards: [Card, Card], communityCards: Card[]): { outs: number; drawDesc: string[] } {
  if (communityCards.length < 3 || communityCards.length >= 5) {
    return { outs: 0, drawDesc: [] };
  }

  const all = [...holeCards, ...communityCards];
  const solved = Hand.solve(all);
  let outs = 0;
  const drawDesc: string[] = [];

  const suitCount: Record<string, number> = {};
  for (const c of all) suitCount[c[1]] = (suitCount[c[1]] ?? 0) + 1;
  if (Object.values(suitCount).some((cnt) => cnt === 4)) {
    outs += 9;
    drawDesc.push('同花听牌(9 Outs)');
  }

  const ranks = Array.from(new Set(all.map((c) => RANK_VALUE[c[0]]))).sort((a, b) => a - b);
  let hasOESD = false;
  for (let i = 0; i <= ranks.length - 4; i++) {
    if (ranks[i + 3] - ranks[i] === 3 && ranks[i] >= 3 && ranks[i + 3] <= 13) {
      hasOESD = true;
      break;
    }
  }
  if (hasOESD && solved.rank < 5) {
    outs += outs > 0 ? 6 : 8;
    drawDesc.push('两头顺听牌(8 Outs)');
  }

  if (solved.rank === 1) {
    const maxBoard = Math.max(...communityCards.map((c) => RANK_VALUE[c[0]]));
    const overcards = holeCards.filter((c) => RANK_VALUE[c[0]] > maxBoard).length;
    if (overcards > 0) {
      outs += overcards * 3;
      drawDesc.push(`${overcards}张高牌(${overcards * 3} Outs)`);
    }
  }

  return { outs, drawDesc };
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
  const spr = potSize > 0 ? resolvedStack / potSize : 99;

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

  const solved = Hand.solve([...holeCards, ...communityCards]);
  const rawHandNameZh = HAND_NAME_ZH[solved.name] ?? solved.name;
  const { outs, drawDesc } = estimateOuts(holeCards, communityCards);
  const multiplier = street === 'flop' ? 4 : street === 'turn' ? 2 : 0;
  const estimatedEquityPct = outs > 0 && multiplier > 0 ? Math.min(65, outs * multiplier) : null;

  // Detect board-gifted pairs/trips/full-house so coach never misleads player into overvaluing board cards
  const boardRanks = communityCards.map((c) => RANK_VALUE[c[0]]);
  const holeRanks = [RANK_VALUE[holeCards[0][0]], RANK_VALUE[holeCards[1][0]]];
  const isPocketPair = holeRanks[0] === holeRanks[1];
  const hitHole0 = boardRanks.includes(holeRanks[0]);
  const hitHole1 = boardRanks.includes(holeRanks[1]);

  const boardRankCounts: Record<number, number> = {};
  for (const r of boardRanks) boardRankCounts[r] = (boardRankCounts[r] ?? 0) + 1;
  const boardPairRanks = Object.entries(boardRankCounts)
    .filter(([, cnt]) => cnt >= 2)
    .map(([r]) => Number(r));
  const boardTripsRank = Object.entries(boardRankCounts).find(([, cnt]) => cnt >= 3)?.[0];

  let effectiveRank = solved.rank;
  let handNameZh = rawHandNameZh;
  if (solved.rank === 2 && boardPairRanks.length >= 1 && !hitHole0 && !hitHole1 && !isPocketPair) {
    effectiveRank = 1;
    handNameZh = '仅高牌（牌面公对）';
  } else if (solved.rank === 3 && boardPairRanks.length >= 2 && !hitHole0 && !hitHole1 && !isPocketPair) {
    effectiveRank = 1;
    handNameZh = '仅高牌（牌面双公对）';
  } else if (solved.rank === 3 && boardPairRanks.length === 1) {
    const pRank = boardPairRanks[0];
    const pairedOther = (hitHole0 && holeRanks[0] !== pRank) || (hitHole1 && holeRanks[1] !== pRank) || isPocketPair;
    if (!pairedOther) {
      effectiveRank = 1;
      handNameZh = '仅高牌（牌面公对）';
    }
  } else if (solved.rank === 4 && boardTripsRank !== undefined && !isPocketPair && !hitHole0 && !hitHole1) {
    effectiveRank = 1;
    handNameZh = '仅高牌（牌面自带三条）';
  }

  // Board texture analysis (flush & straight threats)
  const boardSuits: Record<string, number> = {};
  for (const c of communityCards) boardSuits[c[1]] = (boardSuits[c[1]] ?? 0) + 1;
  const maxBoardSuit = Math.max(...Object.values(boardSuits));
  const uniqueBoardRanks = Array.from(new Set(boardRanks)).sort((a, b) => a - b);
  if (uniqueBoardRanks.includes(14) && !uniqueBoardRanks.includes(1)) uniqueBoardRanks.unshift(1);
  let maxConn = 1;
  for (let i = 0; i < uniqueBoardRanks.length; i++) {
    let cnt = 1;
    for (let j = i + 1; j < uniqueBoardRanks.length; j++) {
      if (uniqueBoardRanks[j] - uniqueBoardRanks[i] <= 4) cnt++;
    }
    if (cnt > maxConn) maxConn = cnt;
  }

  const boardWarnings: string[] = [];
  if (maxBoardSuit >= 4) boardWarnings.push('牌面4张同花极危险');
  else if (maxBoardSuit === 3) boardWarnings.push('牌面有3张同花听牌/成花可能');
  if (maxConn >= 4) boardWarnings.push('牌面4张连顺威胁极大');
  else if (maxConn === 3) boardWarnings.push('牌面连张成顺威胁');
  if (boardPairRanks.length >= 1) boardWarnings.push('牌面有公对需防葫芦/三条');
  const boardNote = boardWarnings.length > 0 ? `（${boardWarnings[0]}）` : '（干燥牌面）';
  const highBoardThreat = maxBoardSuit >= 4 || maxConn >= 4;

  let recommendation = '';
  let recommendedAction = '过牌';
  let verdict: CoachAnalysis['verdict'] = 'neutral';

  const sprNote = spr <= 1.3 ? `（低 SPR=${spr.toFixed(1)} 已套池）` : '';

  if (effectiveRank >= 6) {
    verdict = 'good';
    recommendedAction = spr <= 1.3 ? '全下拿价值 (All-in)' : legal?.canBet ? '价值下注 (1/2~2/3池)' : '加注 / 跟注拿价值';
    recommendation = `你已击中 ${handNameZh}${boardNote}${sprNote}，属极强成牌。${spr <= 1.3 ? '筹码底池比很低，直接全下即可。' : '建议主动构建底池拿价值。'}`;
  } else if (effectiveRank >= 3) {
    if (highBoardThreat && spr > 1.3) {
      verdict = 'neutral';
      recommendedAction = legal?.canCheck ? '过牌控池' : '谨慎跟注 / 防守';
      recommendation = `你有 ${handNameZh}，但${boardWarnings.join('且')}，面对重注切勿盲目打光。`;
    } else {
      verdict = 'good';
      recommendedAction = spr <= 1.3 ? '全下 (All-in)' : legal?.canBet ? '价值下注 (1/2~2/3池)' : '加注 / 跟注拿价值';
      recommendation = `你已击中 ${handNameZh}${boardNote}${sprNote}，属强成牌。${spr <= 1.3 ? '已套池，直接全下获取价值。' : '建议主动下 1/2~2/3 底池拿价值。'}`;
    }
  } else if (effectiveRank === 2) {
    verdict = highBoardThreat && spr > 1.3 ? 'neutral' : 'good';
    recommendedAction =
      spr <= 1.3
        ? '直接全下 / 接全下 (已套池)'
        : legal?.canCheck
        ? '过牌控池或小注试探'
        : highBoardThreat
        ? '谨慎跟注或弃牌'
        : '适度跟注';
    const extra = drawDesc.length ? ` + ${drawDesc.join('、')}` : '';
    recommendation = `当前为 ${handNameZh}${extra}${boardNote}${sprNote}。${
      spr <= 1.3
        ? '剩余筹码不足 1.3 倍底池，成对已有足够权益直接打光。'
        : highBoardThreat
        ? '危险牌面单对子价值大降，避免面对重注硬跟。'
        : '有摊牌价值，控制好底池大小。'
    }`;
  } else if (estimatedEquityPct !== null && potOddsPct !== null) {
    if (estimatedEquityPct >= potOddsPct) {
      verdict = 'good';
      recommendedAction = '跟注 (+EV)';
      recommendation = `你有 ${drawDesc.join('、')}${boardNote}，估算胜率约 ${estimatedEquityPct}% > 所需底池赔率 ${potOddsPct}%，跟注期望为正（+EV）。`;
    } else {
      verdict = 'caution';
      recommendedAction = '弃牌 (赔率不足)';
      recommendation = `估算听牌胜率约 ${estimatedEquityPct}% < 所需底池赔率 ${potOddsPct}%${boardNote}，直接跟注赔率不足。`;
    }
  } else if (drawDesc.length > 0) {
    verdict = 'neutral';
    recommendedAction = legal?.canCheck ? '免费过牌或半诈唬' : '结合赔率决定';
    recommendation = `目前有 ${drawDesc.join('、')}${boardNote}（约 ${estimatedEquityPct ?? 0}% 概率击中），可尝试半诈唬或免费看下一张牌。`;
  } else {
    verdict = 'caution';
    recommendedAction = legal?.canCheck ? '过牌控池' : '弃牌止损';
    recommendation = legal?.canCheck
      ? `当前仅 ${handNameZh}${boardNote}，切勿误当成牌打价值，过牌即可。`
      : `当前仅 ${handNameZh}${boardNote}，面对对手下注建议果断弃牌止损。`;
  }

  return {
    position,
    positionLabel,
    handNotation: notation,
    handTitle: drawDesc.length > 0 && effectiveRank <= 2 ? `${handNameZh} · ${drawDesc[0]}` : handNameZh,
    outs,
    estimatedEquityPct,
    potOddsPct,
    recommendedAction,
    recommendation: recommendation + squidAdvice(params),
    verdict,
  };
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
  if (analysis.estimatedEquityPct !== null) mathParts.push(`估算胜率 ≈ ${analysis.estimatedEquityPct}%`);
  if (analysis.potOddsPct !== null) mathParts.push(`跟注门槛 ${analysis.potOddsPct}%`);
  const mathSummary = mathParts.length > 0 ? mathParts.join(' · ') : null;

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
    if (score < 0.45 && (action === 'raise' || action === 'bet' || action === 'allin') && analysis.position !== 'BTN') {
      return {
        grade: 'mistake',
        title: '范围过松：弱牌非最佳位加注',
        yourActionLabel,
        recommendedActionLabel: analysis.recommendedAction,
        mathSummary,
        explanation: `在 ${analysis.position} 位用 ${analysis.handNotation} 主动加注容易在翻后陷入被动。`,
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

  if (action === 'call' && analysis.potOddsPct !== null && analysis.estimatedEquityPct !== null) {
    if (analysis.estimatedEquityPct >= analysis.potOddsPct) {
      return {
        grade: 'good',
        title: '+EV 跟注：底池赔率划算',
        yourActionLabel,
        recommendedActionLabel: analysis.recommendedAction,
        mathSummary,
        explanation: `胜率估算 ${analysis.estimatedEquityPct}% 高于跟注门槛 ${analysis.potOddsPct}%，长期盈利。`,
      };
    }
    return {
      grade: 'mistake',
      title: '-EV 跟注：赔率不足',
      yourActionLabel,
      recommendedActionLabel: analysis.recommendedAction,
      mathSummary,
      explanation: `需要 ${analysis.potOddsPct}% 胜率才能回本，当前听牌胜率约 ${analysis.estimatedEquityPct}%，不划算。`,
    };
  }

  if (action === 'call' && analysis.verdict === 'caution' && (analysis.potOddsPct === null || analysis.potOddsPct >= 18)) {
    return {
      grade: 'mistake',
      title: '-EV 跟注：牌力与赔率均不足',
      yourActionLabel,
      recommendedActionLabel: analysis.recommendedAction,
      mathSummary,
      explanation: `目前缺乏成牌与有效听牌，面对下注跟注（需 ${analysis.potOddsPct ?? ''}% 胜率）长期亏损。`,
    };
  }

  if (analysis.verdict === 'caution' && action === 'fold') {
    return {
      grade: 'good',
      title: '+EV 止损：合理弃牌',
      yourActionLabel,
      recommendedActionLabel: analysis.recommendedAction,
      mathSummary,
      explanation: '牌力与赔率不足时果断弃牌，避免继续流血。',
    };
  }

  if (analysis.verdict === 'good' && (action === 'bet' || action === 'raise')) {
    return {
      grade: 'good',
      title: '+EV 价值下注',
      yourActionLabel,
      recommendedActionLabel: analysis.recommendedAction,
      mathSummary,
      explanation: '手持强牌主动下注，让对手的听牌或弱对子付出代价。',
    };
  }

  return {
    grade: 'ok',
    title: '决策复盘',
    yourActionLabel,
    recommendedActionLabel: analysis.recommendedAction,
    mathSummary,
    explanation: analysis.recommendation,
  };
}
