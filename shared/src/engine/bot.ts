import solver from 'pokersolver';
import type { ActionType, Card, LegalActionsInfo, Street } from '../types.js';
import type { TablePosition } from './coach.js';
import { squidPressure, type SquidContext } from './squid.js';

const { Hand } = solver;

export type BotStyle = 'tag' | 'lag' | 'calling' | 'tight';

export interface BotProfile {
  playerId: string;
  nickname: string;
  style: BotStyle;
  tagline: string;
}

type ChatterEvent = 'allin' | 'big_win' | 'raise';
type SquidEvent = 'steal' | 'double' | 'bubble';

export interface DeepStackPro extends BotProfile {
  nameZh?: string;
  title: string;
  badge: string;
  themeColor: string;
  looseness: number;
  aggression: number;
  squidDrive: number;
  chatter: Record<ChatterEvent, string>;
  squidChatter: Record<SquidEvent, string>;
}

// Fictional table talk and tuning for practice play.
export const DEEPSTACK_PROS: DeepStackPro[] = [
  {
    playerId: 'bot1', nickname: 'Phil Ivey', nameZh: '菲尔·艾维', title: '传奇鲨鱼',
    style: 'tag', tagline: '顶级读牌与精准施压', badge: 'PI', themeColor: '#258DBE',
    looseness: 0.01, aggression: 0.12, squidDrive: 1,
    chatter: { raise: '你刚才停了一下。', allin: '到你决定了。', big_win: '这条线读对了。' },
    squidChatter: { steal: '你不想跟，这条我拿。', double: '第三条，正好翻倍。', bubble: '还没鱼？这注不好跟吧。' },
  },
  {
    playerId: 'bot2', nickname: 'Tan Xuan', nameZh: '谈轩', title: '华语高额激进大师',
    style: 'lag', tagline: '高频 3-Bet 与重注压迫', badge: 'TX', themeColor: '#EF5146',
    looseness: 0.07, aggression: 0.21, squidDrive: 1.12,
    chatter: { raise: '翻前再加一档。', allin: '一次打满！', big_win: '大池才有意思。' },
    squidChatter: { steal: '想抢鱼？先接个反加。', double: '再抢一条就翻倍！', bubble: '零鱼的，敢接重注吗？' },
  },
  {
    playerId: 'bot3', nickname: 'Elton Tsang', nameZh: '曾杰森', title: '传奇大鳄',
    style: 'calling', tagline: '深筹抓诈与大池博弈', badge: 'ET', themeColor: '#C68A27',
    looseness: 0.05, aggression: 0.04, squidDrive: 0.94,
    chatter: { raise: '筹码还深，慢慢来。', allin: '我看你是空的。', big_win: '这池值得跟到底。' },
    squidChatter: { steal: '这鱼我跟到底。', double: '翻倍的鱼，值得打大池。', bubble: '零鱼急着偷？我来抓。' },
  },
  {
    playerId: 'bot4', nickname: 'Limitless', title: '线上网战大神',
    style: 'tag', tagline: '精准平衡与多街施压', badge: '∞', themeColor: '#8962DC',
    looseness: 0.04, aggression: 0.15, squidDrive: 1.04,
    chatter: { raise: '这张牌适合再打一枪。', allin: '最后一街，推。', big_win: '三街打完。' },
    squidChatter: { steal: '抢鱼也得平衡范围。', double: '翻倍了，重算赔率。', bubble: '泡沫期，零鱼得多防守。' },
  },
  {
    playerId: 'bot5', nickname: 'Aaron Zang', nameZh: '臧书奴', title: '冷静深算派',
    style: 'tight', tagline: '隐蔽慢打与精准价值', badge: 'AZ', themeColor: '#268A78',
    looseness: -0.05, aggression: -0.06, squidDrive: 0.85,
    chatter: { raise: '收一点价值。', allin: '等到河牌才推。', big_win: '过牌果然有用。' },
    squidChatter: { steal: '等你下注，再收鱼。', double: '翻倍的价值算进去了。', bubble: '零鱼也得算跟注成本。' },
  },
  {
    playerId: 'bot6', nickname: 'Wang Ye', nameZh: '王烨', title: '高额娱乐凶手',
    style: 'lag', tagline: '宽范围入池与出其不意诈唬', badge: 'WY', themeColor: '#DA629F',
    looseness: 0.11, aggression: 0.12, squidDrive: 1.1,
    chatter: { raise: '猜猜这把我拿什么？', allin: '来点意外！', big_win: '这牌也能赢。' },
    squidChatter: { steal: '两张牌就能抢鱼！', double: '翻倍啦，继续玩！', bubble: '零鱼可别被我吓跑。' },
  },
  {
    playerId: 'bot7', nickname: 'Tony Lin', nameZh: '林智', title: '灵活抓鸡派',
    style: 'calling', tagline: '桌上活跃与反击高手', badge: 'TL', themeColor: '#E17A32',
    looseness: 0.06, aggression: 0.09, squidDrive: 1.06,
    chatter: { raise: '轮到我反击啦！', allin: '大招来了！', big_win: '抓到啦！' },
    squidChatter: { steal: '抓个诈唬，顺手拿鱼！', double: '这条鱼算双份！', bubble: '零鱼想偷盲？我盯着呢！' },
  },
  {
    playerId: 'bot8', nickname: 'Wesley', nameZh: '韦斯利', title: '无畏行动派',
    style: 'lag', tagline: '爱抢鱿鱼与超池施压', badge: 'W', themeColor: '#4272E6',
    looseness: 0.09, aggression: 0.22, squidDrive: 1.35,
    chatter: { raise: '底池还不够大。', allin: '全推，接吗？', big_win: '超池拿下！' },
    squidChatter: { steal: '超池抢鱼，谁跟？', double: '还有翻倍的鱼？我来！', bubble: '零鱼泡沫，最后一条我也抢！' },
  },
];

export const BOT_PROFILES = DEEPSTACK_PROS;

export interface HandHint {
  labelZh: string;
  tier: 'monster' | 'strong' | 'medium' | 'draw' | 'weak';
  detail: string;
}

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

/**
 * Computes a 0..1 preflop hand strength score (Chen-inspired + playable suited/broadway tuning).
 */
export function preflopStrength(holeCards: [Card, Card]): number {
  const r1 = RANK_VALUE[holeCards[0][0]];
  const r2 = RANK_VALUE[holeCards[1][0]];
  const high = Math.max(r1, r2);
  const low = Math.min(r1, r2);
  const suited = holeCards[0][1] === holeCards[1][1];
  const isPair = r1 === r2;
  const gap = high - low;

  if (isPair) {
    // 22 -> 0.56, 77 -> 0.72, JJ -> 0.87, AA -> 0.99
    return Math.min(0.99, 0.49 + (high / 14) * 0.5);
  }

  // Premium broadways (AK, AQ, KQ)
  let score = 0.14 + (high / 14) * 0.34 + (low / 14) * 0.22;
  if (high === 14 && low >= 12) score += 0.12; // AK / AQ
  if (high === 13 && low === 12) score += 0.06; // KQ
  if (suited) score += 0.08;
  if (gap === 1 && low >= 5) score += 0.06; // suited/offsuit connectors
  else if (gap === 2 && low >= 6) score += 0.03;
  else if (gap >= 4) score -= 0.08; // trashy disconnected hands like K4o, Q3o

  return Math.max(0.05, Math.min(0.93, score));
}

function detectFlushDraw(cards: Card[]): boolean {
  if (cards.length < 5 || cards.length >= 7) return false;
  const counts: Record<string, number> = {};
  for (const c of cards) {
    counts[c[1]] = (counts[c[1]] ?? 0) + 1;
    if (counts[c[1]] === 4) return true;
  }
  return false;
}

function detectOpenEndedStraightDraw(cards: Card[]): boolean {
  if (cards.length < 5 || cards.length >= 7) return false;
  const unique = Array.from(new Set(cards.map((c) => RANK_VALUE[c[0]]))).sort((a, b) => a - b);
  for (let i = 0; i <= unique.length - 4; i++) {
    if (unique[i + 3] - unique[i] === 3 && unique[i] >= 3 && unique[i + 3] <= 13) {
      return true;
    }
  }
  return false;
}

function analyzeBoardTexture(communityCards: Card[]): {
  flushThreat: 0 | 1 | 2;
  straightThreat: 0 | 1 | 2;
  scareFactor: number;
} {
  if (communityCards.length < 3) {
    return { flushThreat: 0, straightThreat: 0, scareFactor: 0 };
  }

  const boardSuits: Record<string, number> = {};
  for (const c of communityCards) boardSuits[c[1]] = (boardSuits[c[1]] ?? 0) + 1;
  const maxSuit = Math.max(...Object.values(boardSuits));
  const flushThreat: 0 | 1 | 2 = maxSuit >= 4 ? 2 : maxSuit === 3 ? 1 : 0;

  const uniqueRanks = Array.from(new Set(communityCards.map((c) => RANK_VALUE[c[0]]))).sort((a, b) => a - b);
  // Check Ace-low wheel connectivity as well
  if (uniqueRanks.includes(14) && !uniqueRanks.includes(1)) uniqueRanks.unshift(1);

  let maxInWindow = 1;
  for (let i = 0; i < uniqueRanks.length; i++) {
    let count = 1;
    for (let j = i + 1; j < uniqueRanks.length; j++) {
      if (uniqueRanks[j] - uniqueRanks[i] <= 4) count++;
    }
    if (count > maxInWindow) maxInWindow = count;
  }
  const straightThreat: 0 | 1 | 2 = maxInWindow >= 4 ? 2 : maxInWindow === 3 ? 1 : 0;

  const scareFactor =
    (flushThreat === 2 ? 0.14 : flushThreat === 1 ? 0.06 : 0) +
    (straightThreat === 2 ? 0.12 : straightThreat === 1 ? 0.05 : 0);

  return { flushThreat, straightThreat, scareFactor };
}

/**
 * Evaluates board wetness (flush/straight threats) and relative pair quality.
 */
function analyzePostflopStrength(holeCards: [Card, Card], communityCards: Card[]): {
  strength: number;
  isMonster: boolean;
  isStrongDraw: boolean;
  scareFactor: number;
} {
  const allCards = [...holeCards, ...communityCards];
  const solved = Hand.solve(allCards);

  const boardRanks = communityCards.map((c) => RANK_VALUE[c[0]]);
  const maxBoardRank = Math.max(...boardRanks);
  const holeRanks = [RANK_VALUE[holeCards[0][0]], RANK_VALUE[holeCards[1][0]]];
  const isPocketPair = holeRanks[0] === holeRanks[1];

  const { flushThreat, straightThreat, scareFactor } = analyzeBoardTexture(communityCards);
  const fourFlushBoard = flushThreat === 2;
  const threeFlushBoard = flushThreat === 1;
  const fourStraightBoard = straightThreat === 2;
  const threeStraightBoard = straightThreat === 1;

  const hasFlushDraw = detectFlushDraw(allCards);
  const hasOESD = detectOpenEndedStraightDraw(allCards);
  const isStrongDraw = (hasFlushDraw || hasOESD) && solved.rank < 5;

  // Rank 6+ (Flush, Full House, Quads, Straight Flush)
  if (solved.rank >= 6) {
    // Check if board itself already has a Full House (rank 7) or Four of a Kind (rank 8)
    if (solved.rank === 7) {
      const counts: Record<number, number> = {};
      for (const r of boardRanks) counts[r] = (counts[r] ?? 0) + 1;
      const vals = Object.values(counts);
      const boardHasFullHouse = vals.includes(3) && vals.includes(2);
      if (boardHasFullHouse) {
        const hitBoard = boardRanks.includes(holeRanks[0]) || boardRanks.includes(holeRanks[1]);
        const higherPocket = isPocketPair && holeRanks[0] > Math.min(...boardRanks);
        if (!hitBoard && !higherPocket) {
          return { strength: 0.25, isMonster: false, isStrongDraw: false, scareFactor };
        }
      }
    }
    return { strength: 0.92 + (solved.rank - 6) * 0.02, isMonster: true, isStrongDraw: false, scareFactor };
  }
  // Straight / Trips
  if (solved.rank === 5) {
    return { strength: fourFlushBoard ? 0.68 : 0.88, isMonster: !fourFlushBoard, isStrongDraw: false, scareFactor };
  }
  if (solved.rank === 4) {
    const boardRankCounts: Record<number, number> = {};
    for (const r of boardRanks) boardRankCounts[r] = (boardRankCounts[r] ?? 0) + 1;
    const boardTripsRank = Object.entries(boardRankCounts).find(([, cnt]) => cnt >= 3)?.[0];

    if (boardTripsRank !== undefined) {
      // Board itself has Trips (e.g. 6-T-K-T-T)! Without a pocket pair or board kicker, player only holds high-card kicker
      const tripsVal = Number(boardTripsRank);
      const maxHole = Math.max(...holeRanks);
      const hasAceKicker = maxHole === 14;
      const beatsOtherBoard = maxHole > Math.max(...boardRanks.filter((r) => r !== tripsVal));
      const s = hasAceKicker ? 0.45 : beatsOtherBoard ? 0.36 : 0.22;
      return { strength: s, isMonster: false, isStrongDraw: false, scareFactor };
    }

    const isSet = isPocketPair && boardRanks.includes(holeRanks[0]);
    let s = isSet ? 0.87 : 0.79;
    if (fourFlushBoard || fourStraightBoard) s -= 0.14;
    return { strength: s, isMonster: isSet && !fourFlushBoard && !fourStraightBoard, isStrongDraw: false, scareFactor };
  }
  // Two Pair
  if (solved.rank === 3) {
    const boardRankCounts: Record<number, number> = {};
    for (const r of boardRanks) boardRankCounts[r] = (boardRankCounts[r] ?? 0) + 1;
    const boardPairRanks = Object.entries(boardRankCounts)
      .filter(([, cnt]) => cnt >= 2)
      .map(([r]) => Number(r));

    const hitHole0 = boardRanks.includes(holeRanks[0]);
    const hitHole1 = boardRanks.includes(holeRanks[1]);

    let s = 0.74;
    if (boardPairRanks.length >= 2) {
      const minBoardPair = Math.min(...boardPairRanks);
      const beatsWithPocket = isPocketPair && holeRanks[0] > minBoardPair;
      const tripsWithBoard = hitHole0 || hitHole1;
      s = tripsWithBoard ? 0.76 : beatsWithPocket ? 0.56 : 0.22;
    } else if (boardPairRanks.length === 1) {
      const pairRank = boardPairRanks[0];
      const pairedNonBoardPair =
        (hitHole0 && holeRanks[0] !== pairRank) ||
        (hitHole1 && holeRanks[1] !== pairRank) ||
        isPocketPair;
      s = pairedNonBoardPair ? 0.62 : 0.24;
    } else {
      s = hitHole0 && hitHole1 ? 0.80 : 0.70;
    }

    if (fourFlushBoard) s -= 0.16;
    else if (threeFlushBoard) s -= 0.06;
    if (fourStraightBoard) s -= 0.14;
    else if (threeStraightBoard) s -= 0.05;
    return {
      strength: Math.max(0.18, s),
      isMonster: s >= 0.78 && !fourFlushBoard && !fourStraightBoard,
      isStrongDraw: false,
      scareFactor,
    };
  }
  // One Pair
  if (solved.rank === 2) {
    let s = 0.34;
    if (isPocketPair && holeRanks[0] > maxBoardRank) {
      s = 0.72;
    } else if (holeRanks.includes(maxBoardRank)) {
      const kicker = holeRanks[0] === maxBoardRank ? holeRanks[1] : holeRanks[0];
      s = kicker >= 12 ? 0.66 : kicker >= 9 ? 0.58 : 0.51;
    } else if (boardRanks.includes(holeRanks[0]) || boardRanks.includes(holeRanks[1])) {
      s = 0.42;
    } else {
      s = 0.25;
    }

    if (fourFlushBoard) s -= 0.18;
    else if (threeFlushBoard) s -= 0.06;
    if (fourStraightBoard) s -= 0.14;
    else if (threeStraightBoard) s -= 0.05;
    if (hasFlushDraw || hasOESD) s = Math.max(s, 0.58);

    return { strength: Math.max(0.16, s), isMonster: false, isStrongDraw, scareFactor };
  }

  // High card + draws
  let highCardStrength = 0.16;
  if (hasFlushDraw && hasOESD) highCardStrength = 0.62;
  else if (hasFlushDraw) highCardStrength = 0.48;
  else if (hasOESD) highCardStrength = 0.45;
  else if (Math.max(...holeRanks) > maxBoardRank) highCardStrength = 0.24;

  return { strength: highCardStrength, isMonster: false, isStrongDraw, scareFactor };
}

export function evaluateHandHint(holeCards: [Card, Card] | null, communityCards: Card[]): HandHint | null {
  if (!holeCards) return null;

  if (communityCards.length === 0) {
    const s = preflopStrength(holeCards);
    if (s >= 0.82) return { labelZh: '顶级起手牌', tier: 'monster', detail: '适合积极加注隔离对手' };
    if (s >= 0.65) return { labelZh: '强起手牌', tier: 'strong', detail: '有位置时可主动加注或跟注' };
    if (s >= 0.48) return { labelZh: '中等可玩牌', tier: 'medium', detail: '便宜看翻牌为主，注意位置' };
    return { labelZh: '弱起手牌', tier: 'weak', detail: '面对加注通常建议弃牌' };
  }

  const allCards = [...holeCards, ...communityCards];
  const solved = Hand.solve(allCards);
  const labelZh = HAND_NAME_ZH[solved.name] ?? solved.name;
  const hasFlushDraw = detectFlushDraw(allCards);
  const hasOESD = detectOpenEndedStraightDraw(allCards);

  if (solved.rank >= 6) {
    return { labelZh, tier: 'monster', detail: '成牌极强，注意构建底池获取价值' };
  }
  if (solved.rank >= 3) {
    return { labelZh, tier: 'strong', detail: '强牌力，警惕公共牌同花/顺子危险面' };
  }
  if (solved.rank === 2) {
    const pairBonus = hasFlushDraw ? ' + 同花听牌' : hasOESD ? ' + 两头顺听牌' : '';
    return {
      labelZh: `${labelZh}${pairBonus}`,
      tier: 'medium',
      detail: pairBonus ? '成对带听牌，具备不错发展潜力' : '中对或顶对，控制底池大小',
    };
  }
  if (hasFlushDraw || hasOESD) {
    return {
      labelZh: hasFlushDraw ? '同花听牌' : '两头顺听牌',
      tier: 'draw',
      detail: '约 32%~36% 概率击中成牌，留意底池赔率',
    };
  }
  return { labelZh, tier: 'weak', detail: '目前仅高牌，谨慎跟注大额下注' };
}

export function estimateBotThinkMs(params: {
  baseMs: number;
  street: Street;
  callAmount: number;
  bigBlind: number;
  stack: number;
}): number {
  const { baseMs, street, callAmount, bigBlind, stack } = params;
  const jitter = 0.8 + Math.random() * 0.45;
  // Heavy pressure or 3-bet+ spots trigger longer "tank" thinking
  if (callAmount >= stack * 0.35 || callAmount >= bigBlind * 6) {
    return Math.round(baseMs * (1.75 + Math.random() * 0.9));
  }
  if (street === 'preflop' && callAmount <= bigBlind) {
    return Math.round(baseMs * (0.55 + Math.random() * 0.45));
  }
  return Math.round(baseMs * jitter);
}

export function pickBotChatter(
  style: BotStyle | DeepStackPro,
  event: ChatterEvent | SquidEvent
): string | null {
  // Keep chatter occasional (~18% on big moments) so it feels natural, not noisy
  if (Math.random() > 0.22) return null;
  if (event === 'steal' || event === 'double' || event === 'bubble') {
    return typeof style === 'string' ? null : style.squidChatter[event];
  }
  if (typeof style !== 'string') return style.chatter[event];
  const pool: Record<BotStyle, Record<ChatterEvent, string[]>> = {
    lag: {
      allin: ['来吧，接不接？', '这把拼了！', '头铁推了'],
      big_win: ['轻松拿下~', '节奏舒服', '谢了老板'],
      raise: ['再加点压力', '这么便宜可不行'],
    },
    tag: {
      allin: ['算好赔率了', 'All-in'],
      big_win: ['Nice hand', '稳稳收池'],
      raise: ['隔离一下', '这池我想要'],
    },
    tight: {
      allin: ['实在没办法，推了', '这牌得打光'],
      big_win: ['终于等来一把', '稳扎稳打'],
      raise: ['尊重一下位置'],
    },
    calling: {
      allin: ['豁出去了！', '冲冲冲'],
      big_win: ['哈哈运气不错！', '开心收米'],
      raise: ['我也来凑个热闹'],
    },
  };
  const choices = pool[style][event];
  return choices[Math.floor(Math.random() * choices.length)] ?? null;
}

/**
 * Upgraded position-, stack-, texture-, and aggressor-aware Bot AI decision maker.
 */
export function decideBotAction(params: SquidContext & {
  holeCards: [Card, Card];
  communityCards: Card[];
  street: Street;
  legal: LegalActionsInfo;
  potSize: number;
  currentBet: number;
  stack: number;
  bigBlind: number;
  style: BotStyle;
  position?: TablePosition;
  isPreflopAggressor?: boolean;
}): { action: ActionType; amount?: number } {
  const {
    holeCards,
    communityCards,
    street,
    legal,
    potSize,
    currentBet,
    stack,
    bigBlind,
    style,
    position = 'MP',
    isPreflopAggressor = false,
  } = params;

  const r = Math.random();
  const stackBB = stack / Math.max(1, bigBlind);

  // Style modifiers (kept balanced so calling stations don't bust in 3 hands)
  const playerId = params.playerId ?? params.state?.myPlayerId;
  const pro = DEEPSTACK_PROS.find(p => p.playerId === playerId);
  const pressure = squidPressure(params);
  const drive = (pressure === 'bubble' ? 0.18 : pressure === 'double' ? 0.09 : 0) * (pro?.squidDrive ?? 1);
  const looseness = pro?.looseness ?? (style === 'lag' ? 0.06 : style === 'calling' ? 0.04 : style === 'tight' ? -0.07 : 0);
  const aggression = (pro?.aggression ?? (style === 'lag' ? 0.16 : style === 'tag' ? 0.08 : style === 'calling' ? -0.18 : -0.04)) + drive;

  // === PREFLOP STRATEGY ===
  if (street === 'preflop') {
    const base = preflopStrength(holeCards);
    const posBonus =
      position === 'BTN' ? 0.09 : position === 'CO' ? 0.05 : position === 'UTG' ? -0.06 : 0;
    const eff = base + posBonus + looseness + drive;
    const facingRaise = currentBet > bigBlind;
    const callBB = legal.callAmount / Math.max(1, bigBlind);

    // Short-stack Push/Fold (< 14 BB)
    if (stackBB <= 14) {
      if (eff >= 0.64 || (position === 'BTN' && eff >= 0.56)) {
        return { action: 'allin' };
      }
      if (legal.canCheck) return { action: 'check' };
      if (legal.canCall && callBB <= 1.2 && eff >= 0.48) return { action: 'call' };
      return legal.canFold ? { action: 'fold' } : { action: 'check' };
    }

    // Unopened or facing limps
    if (!facingRaise) {
      if (eff >= 0.56 && (legal.canRaise || legal.canBet)) {
        const openSize = clampAmount(
          Math.round(bigBlind * 2.5 + Math.max(0, potSize - bigBlind * 1.5) * 0.5),
          legal.minBetOrRaiseTo,
          legal.maxBetOrRaiseTo
        );
        if (openSize >= legal.maxBetOrRaiseTo) return { action: 'allin' };
        return { action: legal.canBet ? 'bet' : 'raise', amount: openSize };
      }
      if (legal.canCheck) return { action: 'check' };
      // Small blind / button cheap limp with playable suited/pair
      if (legal.canCall && callBB <= 1 && eff >= 0.44) {
        return { action: 'call' };
      }
      return legal.canFold ? { action: 'fold' } : { action: 'check' };
    }

    // Facing a raise preflop: distinguish Facing Open (<= 4.5BB) vs Facing 3-Bet (> 4.5BB)
    const isFacing3BetOrMore = currentBet > bigBlind * 4.5;

    if (!isFacing3BetOrMore) {
      // Facing Open Raise -> 3-Bet (Value: TT+/AQ+/KQs, Light Bluff: suited Ax / connectors)
      const light3BetChance =
        style === 'lag' ? 0.30 : style === 'tag' ? 0.18 : style === 'calling' ? 0.06 : 0.02;
      const isValue3Bet = eff >= 0.73 && r < (eff >= 0.88 ? 0.96 : 0.72 + aggression);
      const isLight3Bet = eff >= 0.54 && eff < 0.73 && r < light3BetChance + drive * 1.5;

      if ((isValue3Bet || isLight3Bet) && legal.canRaise) {
        const threeBet = clampAmount(
          Math.round(currentBet * 3.1 + Math.max(0, potSize - currentBet * 1.5) * 0.35),
          legal.minBetOrRaiseTo,
          legal.maxBetOrRaiseTo
        );
        if (threeBet >= legal.maxBetOrRaiseTo * 0.65) {
          if (eff >= 0.82) return { action: 'allin' };
        } else {
          return { action: 'raise', amount: threeBet };
        }
      }
    } else {
      // Facing 3-Bet -> 4-Bet (Value: QQ+/AK, Light 4-Bet Bluff with blockers)
      const light4BetChance = style === 'lag' ? 0.18 : style === 'tag' ? 0.10 : 0;
      const isValue4Bet = eff >= 0.85 && r < (eff >= 0.92 ? 0.95 : 0.70 + aggression);
      const isLight4Bet = eff >= 0.72 && eff < 0.85 && r < light4BetChance;

      if ((isValue4Bet || isLight4Bet) && legal.canRaise) {
        const fourBet = clampAmount(
          Math.round(currentBet * 2.4),
          legal.minBetOrRaiseTo,
          legal.maxBetOrRaiseTo
        );
        if (fourBet >= legal.maxBetOrRaiseTo * 0.55) {
          if (eff >= 0.85) return { action: 'allin' };
        } else {
          return { action: 'raise', amount: fourBet };
        }
      }
    }

    // Defend vs reasonable raise (especially from BB/IP)
    const defendThreshold = Math.min(0.84, 0.50 + callBB * 0.045 - (position === 'BB' ? 0.05 : 0));
    if (eff >= defendThreshold && legal.canCall) {
      return { action: 'call' };
    }
    return legal.canFold ? { action: 'fold' } : { action: 'check' };
  }

  // === POSTFLOP STRATEGY ===
  const { strength, isMonster, isStrongDraw, scareFactor } = analyzePostflopStrength(holeCards, communityCards);
  const effStrength = Math.max(0, Math.min(1, strength + looseness * 0.5));
  const spr = potSize > 0 ? stack / potSize : 10;
  const callRatio = potSize > 0 ? legal.callAmount / (potSize + legal.callAmount) : 0;

  // Low SPR commitment with strong hands
  if (spr <= 1.2 && effStrength >= 0.64) {
    if (legal.canBet || legal.canRaise) return { action: 'allin' };
    if (legal.canCall) return { action: 'call' };
  }

  // Facing no bet (can check or bet)
  if (legal.canCheck) {
    const bluffFreq =
      style === 'lag' ? 0.32 : style === 'tag' ? (position === 'BTN' || position === 'CO' ? 0.20 : 0.12) : style === 'calling' ? 0.12 : 0.04;
    const semiBluffFreq =
      style === 'lag' ? 0.68 : style === 'tag' ? 0.56 : style === 'calling' ? 0.32 : 0.28;

    // Preflop aggressor continuation bet (C-Bet) on flop, especially on drier boards
    const cbetFreq = scareFactor === 0 ? 0.72 : 0.48;
    const wantsCBet = street === 'flop' && isPreflopAggressor && r < cbetFreq;

    const wantsValueBet = effStrength >= 0.60 && r < 0.78 + aggression;
    const wantsSemiBluff = isStrongDraw && r < semiBluffFreq + drive;
    const wantsPureBluff = effStrength < 0.32 && r < bluffFreq + drive * 1.5;

    if ((wantsValueBet || wantsSemiBluff || wantsPureBluff || wantsCBet) && legal.canBet) {
      // Polarized overbet occasionally on river with monsters or pure bluffs
      const wantsOverbet =
        street === 'river' && (isMonster || wantsPureBluff) && style === 'lag' && Math.random() < 0.25;
      const sizingFactor = wantsOverbet
        ? 1.15
        : wantsCBet && !wantsValueBet
        ? 0.34
        : isMonster
        ? 0.66
        : wantsSemiBluff
        ? 0.58
        : wantsPureBluff
        ? 0.52
        : 0.45;
      const rawTarget = Math.max(bigBlind, potSize * sizingFactor);
      const step = Math.max(1, Math.round(bigBlind / 2));
      const roundedTarget = Math.round(rawTarget / step) * step;
      const target = clampAmount(roundedTarget, legal.minBetOrRaiseTo, legal.maxBetOrRaiseTo);
      if (target >= legal.maxBetOrRaiseTo) return { action: 'allin' };
      return { action: 'bet', amount: target };
    }
    return { action: 'check' };
  }

  // Facing a bet/raise postflop
  if ((isMonster || effStrength >= 0.78) && legal.canRaise && r < 0.72 + aggression) {
    const raiseTo = clampAmount(
      Math.round(currentBet * 2.5 + potSize * 0.3),
      legal.minBetOrRaiseTo,
      legal.maxBetOrRaiseTo
    );
    if (raiseTo >= legal.maxBetOrRaiseTo) return { action: 'allin' };
    return { action: 'raise', amount: raiseTo };
  }

  // Facing a heavy bet / all-in commitment (>= 45% of remaining stack): require two-pair+ or selective bluff-catch
  const isHeavyCommitment = legal.callAmount >= stack * 0.45 || legal.callAmount >= bigBlind * 12;
  if (isHeavyCommitment) {
    if (effStrength >= 0.75 && legal.canCall) {
      return { action: 'call' };
    }
    // Single-pair / overpair (0.64..0.74) bluff-catches selectively; scary wet boards fold more often
    const baseCatch = style === 'calling' ? 0.55 : style === 'lag' ? 0.38 : style === 'tag' ? 0.25 : 0.10;
    const bluffCatchChance = Math.max(0.05, baseCatch + drive - scareFactor * 1.2);
    if (effStrength >= 0.64 && legal.canCall && r < bluffCatchChance) {
      return { action: 'call' };
    }
    if (isStrongDraw && street !== 'river' && callRatio <= 0.34 && legal.canCall) {
      return { action: 'call' };
    }
    return legal.canFold ? { action: 'fold' } : { action: 'check' };
  }

  // Semi-bluff or pure bluff-raise vs non-heavy bet (adds real pressure!)
  const bluffRaiseFreq = (style === 'lag' ? 0.16 : style === 'tag' ? 0.08 : 0.02) + drive;
  if (
    legal.canRaise &&
    spr > 1.8 &&
    callRatio <= 0.36 &&
    ((isStrongDraw && r < bluffRaiseFreq * 2) || (effStrength < 0.30 && r < bluffRaiseFreq))
  ) {
    const raiseTo = clampAmount(
      Math.round(currentBet * 2.4),
      legal.minBetOrRaiseTo,
      legal.maxBetOrRaiseTo
    );
    if (raiseTo < legal.maxBetOrRaiseTo * 0.65) {
      return { action: 'raise', amount: raiseTo };
    }
  }

  // Pot-odds disciplined call check with street pressure + board texture threat
  const streetPressure = street === 'river' ? 0.14 : street === 'turn' ? 0.08 : 0;
  const raisePressure = legal.callAmount >= potSize * 0.65 ? 0.06 : 0;
  const callThreshold = Math.max(0.36, callRatio * 1.12 + 0.19 + streetPressure + raisePressure + scareFactor * 0.5);
  if (effStrength + drive * 0.7 >= callThreshold && legal.canCall) {
    return { action: 'call' };
  }

  // Calling station is sticky on the flop with medium/weak pairs, but slows down on turn/river
  if (
    style === 'calling' &&
    street === 'flop' &&
    effStrength >= 0.38 &&
    callRatio <= 0.25 &&
    legal.canCall &&
    r < 0.35
  ) {
    return { action: 'call' };
  }

  return legal.canFold ? { action: 'fold' } : { action: 'check' };
}

function clampAmount(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}
