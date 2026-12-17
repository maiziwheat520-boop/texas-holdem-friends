import { evaluatePostflopHand } from './handStrength.js';
import type { ActionType, Card, LegalActionsInfo, Street } from '../types.js';
import type { TablePosition } from './coach.js';
import { squidPressure, type SquidContext } from './squid.js';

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

function analyzePostflopStrength(holeCards: [Card, Card], communityCards: Card[]) {
  const hand = evaluatePostflopHand(holeCards, communityCards);
  const { relativeStrength, texture, outs, madeHand } = hand;
  return {
    ...hand,
    strength: Math.max(relativeStrength, outs >= 12 ? 0.6 : outs >= 8 ? 0.48 : 0),
    isMonster: relativeStrength >= 0.8,
    isStrongDraw: outs >= 8,
    canBluff: madeHand === 'high_card' && !hand.playsBoard,
    scareFactor: texture.threat === 'high' ? 0.14 : texture.threat === 'medium' ? 0.06 : 0,
  };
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

  const hand = evaluatePostflopHand(holeCards, communityCards);
  const { relativeStrength, outs, drawLabelZh } = hand;
  const labelZh = drawLabelZh ? `${hand.labelZh} · ${drawLabelZh}` : hand.labelZh;
  if (hand.canStackOff) {
    return { labelZh, tier: relativeStrength >= 0.85 ? 'monster' : 'strong', detail: '可以主动下注获取价值' };
  }
  if (outs) {
    return { labelZh, tier: 'draw', detail: `约有 ${outs} 张补牌，结合底池赔率判断跟注成本` };
  }
  if (relativeStrength >= 0.36) {
    return { labelZh, tier: 'medium', detail: '控制底池，谨慎面对重注' };
  }
  return { labelZh, tier: 'weak', detail: '优先过牌，面对重注通常弃牌' };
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

export function getStackVpipAdjustment(stackBB: number, style: BotStyle): number {
  if (stackBB < 15) return 0; // Preserve the short-stack push/fold strategy.
  if (stackBB < 25) return -0.045;
  if (stackBB < 40) return -0.02;
  if (stackBB < 80) return 0;

  const bonus = stackBB >= 180 ? 0.07 : stackBB >= 120 ? 0.045 : 0.02;
  const factor = style === 'tight' ? 0.75 : style === 'tag' ? 1 : 1.15;
  return bonus * factor;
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
  const stackVpipAdj = getStackVpipAdjustment(stackBB, style);

  // Style modifiers (kept balanced so calling stations don't bust in 3 hands)
  const playerId = params.playerId ?? params.state?.myPlayerId;
  const pro = DEEPSTACK_PROS.find(p => p.playerId === playerId);
  const pressure = squidPressure(params);
  const drive = (pressure === 'bubble' ? 0.18 : pressure === 'double' ? 0.09 : 0) * (pro?.squidDrive ?? 1);
  const looseness = pro?.looseness ?? (style === 'lag' ? 0.06 : style === 'calling' ? 0.04 : style === 'tight' ? -0.07 : 0);
  const baseAggression = (pro?.aggression ?? (style === 'lag' ? 0.16 : style === 'tag' ? 0.08 : style === 'calling' ? -0.18 : -0.04)) + drive;

  // === PREFLOP STRATEGY ===
  if (street === 'preflop') {
    const base = preflopStrength(holeCards);
    const posBonus =
      position === 'BTN' ? 0.09 : position === 'CO' ? 0.05 : position === 'UTG' ? -0.06 : 0;
    const eff = base + posBonus + looseness + stackVpipAdj + drive;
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
      const baseLight3BetChance =
        style === 'lag' ? 0.30 : style === 'tag' ? 0.18 : style === 'calling' ? 0.06 : 0.02;
      const light3BetChance = Math.max(0, baseLight3BetChance + (stackVpipAdj + drive) * 1.5);
      const isValue3Bet = eff >= 0.73 && r < (eff >= 0.88 ? 0.96 : 0.72 + baseAggression);
      const isLight3Bet = eff >= 0.54 && eff < 0.73 && r < light3BetChance;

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
      const isValue4Bet = eff >= 0.85 && r < (eff >= 0.92 ? 0.95 : 0.70 + baseAggression);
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
  const aggression = baseAggression + Math.max(0, stackVpipAdj) * 0.5;
  const hand = analyzePostflopStrength(holeCards, communityCards);
  const { strength, isMonster, isStrongDraw, canBluff, scareFactor, canStackOff } = hand;
  const effStrength = Math.max(0, Math.min(1, strength + looseness * 0.5));
  const potBeforeCall = Math.max(1, potSize - legal.callAmount);
  const spr = stack / potBeforeCall;
  const callRatio = legal.callAmount / Math.max(1, potSize + legal.callAmount);

  // Bet/raise amounts are street totals. Guard the new chips committed after rounding and clamping.
  function sizedAction(target: number): { action: ActionType; amount?: number } | null {
    const amount = clampAmount(Math.round(target), legal.minBetOrRaiseTo, legal.maxBetOrRaiseTo);
    const alreadyBet = legal.maxBetOrRaiseTo - stack;
    if (amount - alreadyBet >= stack * 0.65 && !canStackOff && hand.draw !== 'combo_draw') return null;
    if (amount >= legal.maxBetOrRaiseTo) return { action: 'allin' };
    return { action: legal.canBet ? 'bet' : 'raise', amount };
  }

  if (spr <= 1.3 && canStackOff) {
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
    const wantsCBet = street === 'flop' && isPreflopAggressor && !hand.texture.paired && r < cbetFreq;

    const wantsValueBet = effStrength >= 0.60 && r < 0.78 + aggression;
    const wantsSemiBluff = isStrongDraw && r < semiBluffFreq + drive;
    const wantsPureBluff = canBluff && effStrength < 0.32 && r < bluffFreq + drive * 1.5;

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
      return sizedAction(roundedTarget) ?? { action: 'check' };
    }
    return { action: 'check' };
  }

  // Facing a bet/raise postflop
  if ((isMonster || effStrength >= 0.78) && legal.canRaise && r < 0.72 + aggression) {
    const raise = sizedAction(currentBet * 2.5 + potSize * 0.3);
    if (raise) return raise;
  }

  // Facing a heavy bet / all-in commitment (>= 45% of remaining stack): require two-pair+ or selective bluff-catch
  const isHeavyCommitment = legal.callAmount >= stack * 0.45 || legal.callAmount >= bigBlind * 12;
  if (isHeavyCommitment) {
    if (canStackOff && effStrength >= 0.75 && legal.canCall) {
      return { action: 'call' };
    }
    // Single-pair / overpair (0.64..0.74) bluff-catches selectively; scary wet boards fold more often
    const baseCatch = style === 'calling' ? 0.55 : style === 'lag' ? 0.38 : style === 'tag' ? 0.25 : 0.10;
    const bluffCatchChance = Math.max(0.05, baseCatch + drive - scareFactor * 1.2);
    if (canStackOff && effStrength >= 0.64 && legal.canCall && r < bluffCatchChance) {
      return { action: 'call' };
    }
    const hitRate = hand.outs * (street === 'flop' && legal.callAmount >= stack ? 0.04 : 0.02);
    if (isStrongDraw && callRatio <= hitRate && legal.canCall) {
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
    ((isStrongDraw && r < bluffRaiseFreq * 2) || (canBluff && effStrength < 0.30 && r < bluffRaiseFreq))
  ) {
    const raise = sizedAction(currentBet * 2.4);
    if (raise) return raise;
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
