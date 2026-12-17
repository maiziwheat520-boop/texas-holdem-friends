import solver from 'pokersolver';

const { Hand } = solver;
const ranks = '23456789TJQKA';
const rank = (card: string) => ranks.indexOf(card[0]) + 2;
const descending = Array.from({ length: 13 }, (_, i) => 14 - i);
const straights = descending.slice(0, 10).map(high =>
  Array.from({ length: 5 }, (_, i) => high - i === 1 ? 14 : high - i)
);

const pairs = {
  overpair: ['超对', 0.72],
  top_pair_good_kicker: ['顶对强踢脚', 0.67],
  top_pair_weak_kicker: ['顶对弱踢脚', 0.56],
  middle_pair: ['中对', 0.46],
  mid_pocket: ['中间口袋对', 0.43],
  bottom_pair: ['底对', 0.33],
  underpair: ['小口袋对', 0.29],
  board_pair: ['纯公对', 0.21],
} as const;

export type PairClass = keyof typeof pairs;
export type MadeHand = PairClass | 'high_card' | 'set' | 'trips' | 'board_trips'
  | 'strong_two_pair' | 'board_paired_two_pair' | 'board_two_pair'
  | 'straight' | 'flush' | 'full_house_plus';

export interface BoardTexture {
  maxSuitCount: number;
  fourFlush: boolean;
  threeFlush: boolean;
  oneCardStraight: boolean;
  paired: boolean;
  doublePaired: boolean;
  boardTrips: boolean;
  threat: 'low' | 'medium' | 'high';
}

function textureOf(cards: string[], board: number[], pairedRanks: number[]): BoardTexture {
  const maxSuitCount = Math.max(...cards.map(c => cards.filter(b => b[1] === c[1]).length));
  const connected = Math.max(...straights.map(run => run.filter(r => board.includes(r)).length));
  const fourFlush = maxSuitCount >= 4;
  const threeFlush = maxSuitCount === 3;
  const oneCardStraight = connected >= 4;
  const paired = pairedRanks.length > 0;
  const doublePaired = pairedRanks.length >= 2;
  const boardTrips = pairedRanks.some(r => board.filter(b => b === r).length >= 3);
  const threat = fourFlush || oneCardStraight || boardTrips || doublePaired ? 'high'
    : threeFlush || connected === 3 || paired ? 'medium' : 'low';
  return { maxSuitCount, fourFlush, threeFlush, oneCardStraight, paired, doublePaired, boardTrips, threat };
}

function classifyPair(value: number, pocket: boolean, board: number[], goodKicker: boolean): PairClass {
  const high = Math.max(...board);
  const low = Math.min(...board);
  if (pocket) return value > high ? 'overpair' : value < low ? 'underpair' : 'mid_pocket';
  if (value === high) return goodKicker ? 'top_pair_good_kicker' : 'top_pair_weak_kicker';
  return value === low ? 'bottom_pair' : 'middle_pair';
}

const drawLabels = {
  flush_draw: '同花听牌',
  oesd: '两头顺或双卡顺听牌',
  gutshot: '卡顺听牌',
  combo_draw: '组合听牌',
};

export type Draw = keyof typeof drawLabels;

function evaluateDraws(cards: string[], board: number[], handRank: number, texture: BoardTexture) {
  const live = board.length < 5;
  const flushDraw = live && handRank < 6 && !texture.fourFlush &&
    cards.some(h => cards.filter(c => c[1] === h[1]).length === 4);
  const straightRanks = new Set<number>();
  if (live && handRank < 5) {
    const all = cards.map(rank);
    for (const run of straights) {
      const missing = run.filter(r => !all.includes(r));
      if (missing.length !== 1) continue;
      // A board-only straight (or a higher board straight) gives no private out.
      const nextBoard = [...board, missing[0]];
      if (straights.some(b => b[0] >= run[0] && b.every(r => nextBoard.includes(r)))) continue;
      straightRanks.add(missing[0]);
    }
  }
  const draw: Draw | null = flushDraw ? (straightRanks.size ? 'combo_draw' : 'flush_draw')
    : straightRanks.size >= 2 ? 'oesd' : straightRanks.size ? 'gutshot' : null;
  // Exclude both overlaps with flush outs and cards that put a flush on the board.
  const outs = (flushDraw ? 9 : 0) + straightRanks.size * (flushDraw || texture.fourFlush ? 3 : 4);
  return { draw, outs, drawLabelZh: draw ? drawLabels[draw] : '' };
}

export interface PostflopHand {
  draw: Draw | null;
  drawLabelZh: string;
  outs: number;
  madeHand: MadeHand;
  pairClass: PairClass | null;
  kickerClass: 'good' | 'weak' | null;
  flushClass: 'nut' | 'strong' | 'weak' | 'board' | null;
  playsBoard: boolean;
  texture: BoardTexture;
  /** Heuristic for sizing and pot control, not showdown equity. */
  relativeStrength: number;
  canStackOff: boolean;
  labelZh: string;
}

export function evaluatePostflopHand(holeCards: string[], communityCards: string[]): PostflopHand {
  const cards = [...holeCards, ...communityCards];
  const solved = Hand.solve(cards);
  const playsBoard = communityCards.length === 5 &&
    Hand.winners([solved, Hand.solve(communityCards)]).length === 2;
  const board = communityCards.map(rank);
  const hole = holeCards.map(rank);
  const pairedRanks = descending.filter(r => board.filter(b => b === r).length >= 2);
  const texture = textureOf(communityCards, board, pairedRanks);
  const dangerous = texture.threat === 'high';
  const pocket = hole[0] === hole[1];
  let pairClass: PairClass | null = null;
  let kickerClass: PostflopHand['kickerClass'] = null;
  let flushClass: PostflopHand['flushClass'] = null;

  function result(madeHand: MadeHand, label: string, score: number): PostflopHand {
    const labelZh = playsBoard ? label + '（公牌成牌）' : label;
    const relativeStrength = playsBoard ? 0.15 : score;
    return {
      madeHand, pairClass, kickerClass, flushClass, playsBoard, texture, labelZh, relativeStrength,
      ...evaluateDraws(cards, board, solved.rank, texture),
      canStackOff: relativeStrength >= 0.66,
    };
  }

  if (solved.rank >= 7) {
    const label = solved.rank === 7 ? '葫芦' : solved.rank === 8 ? '四条' :
      solved.descr.startsWith('Royal') ? '皇家同花顺' : '同花顺';
    return result('full_house_plus', label, 0.97);
  }
  if (solved.rank === 6) {
    const suit = communityCards.find(c => communityCards.filter(b => b[1] === c[1]).length >= 3)![1];
    const suitedBoard = communityCards.filter(c => c[1] === suit).map(rank);
    const best = Math.max(...holeCards.filter(c => c[1] === suit).map(rank));
    const higher = descending.filter(r => r > best && !suitedBoard.includes(r)).length;
    flushClass = playsBoard ? 'board' : higher === 0 ? 'nut' : higher <= 2 ? 'strong' : 'weak';
    if (playsBoard) return result('flush', '同花', 0);
    if (flushClass === 'weak') return result('flush', '弱同花', texture.fourFlush || texture.paired ? 0.53 : 0.65);
    return result('flush', higher === 0 ? '坚果同花' : '强同花', texture.paired ? 0.78 : 0.92);
  }
  if (solved.rank === 5) {
    const run = straights.find(run => run.every(r => board.includes(r) || hole.includes(r)))!;
    const lowEnd = !board.includes(run[4]) && straights.some(higher =>
      higher[0] > run[0] && higher.filter(r => board.includes(r)).length >= 3
    );
    return result('straight', lowEnd ? '低端顺子' : '顺子',
      texture.fourFlush ? 0.5 : texture.threeFlush || texture.paired ? 0.63
        : lowEnd ? (texture.oneCardStraight ? 0.61 : 0.76) : 0.88);
  }
  if (solved.rank === 4) {
    if (texture.boardTrips) return result('board_trips', '公共三条', 0.24);
    return pocket ? result('set', '暗三', dangerous ? 0.62 : 0.87)
      : result('trips', '明三', dangerous ? 0.57 : 0.79);
  }
  if (solved.rank === 3 || solved.rank === 2) {
    // Only the two highest pairs count. A small pocket pair can be counterfeited.
    const all = [...hole, ...board];
    const bestPairs = descending.filter(r => all.filter(c => c === r).length === 2).slice(0, 2);
    const personal = bestPairs.filter(r => !pairedRanks.includes(r));
    if (personal.length === 2) return result('strong_two_pair', '真两对', dangerous ? 0.55 : 0.8);
    if (personal.length === 0) {
      if (solved.rank === 3) return result('board_two_pair', '双公对', 0.22);
      pairClass = 'board_pair';
      return result(pairClass, ...pairs.board_pair);
    }
    const kicker = hole.find(r => r !== personal[0]);
    if (kicker !== undefined) {
      const bestAvailable = descending.find(r => !board.includes(r));
      const slots = 5 - 2 * bestPairs.length;
      const plays = board.filter(r => !bestPairs.includes(r) && r >= kicker).length < slots;
      kickerClass = plays && (kicker >= 12 || kicker === bestAvailable) ? 'good' : 'weak';
    }
    pairClass = classifyPair(personal[0], pocket, board, kickerClass === 'good');
    const [label, score] = pairs[pairClass];
    if (solved.rank === 3) {
      return result('board_paired_two_pair', '公对弱两对（' + label + '）',
        Math.min(0.56, score) - (dangerous ? 0.12 : 0.04));
    }
    const penalty = dangerous ? 0.16 : texture.threat === 'medium' ? 0.07 : 0;
    return result(pairClass, label, score - penalty);
  }
  return result('high_card', '高牌', Math.max(...hole) > Math.max(...board) ? 0.24 : 0.16);
}
