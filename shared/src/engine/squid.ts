import type { SquidConfig, SquidRoundState, SquidSettlement, WinnerInfo } from '../types.js';

export const DEFAULT_SQUID_CONFIG: Readonly<SquidConfig> = Object.freeze({
  enabled: false,
  variant: 'deepstack',
  bountyBB: 2,
  firstHandDouble: true,
  revealOnMilestones: true,
});

type Participant = { playerId: string; nickname: string; stack: number };

export function mergeSquidConfig(base: SquidConfig, patch: Partial<SquidConfig>): SquidConfig {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch) ||
      !Object.keys(patch).length || Object.keys(patch).some(k => !Object.hasOwn(DEFAULT_SQUID_CONFIG, k))) {
    throw new Error('无效的鱿鱼设置');
  }
  const config = { ...base, ...patch };
  if (config.variant !== 'deepstack' && config.variant !== 'classic') throw new Error('无效的鱿鱼模式');
  if (!Number.isFinite(config.bountyBB) || config.bountyBB < 1 || config.bountyBB > 20) {
    throw new Error('鱿鱼面值须在 1 到 20 BB 之间');
  }
  if ([config.enabled, config.firstHandDouble, config.revealOnMilestones].some(v => typeof v !== 'boolean')) {
    throw new Error('鱿鱼开关须为布尔值');
  }
  return config;
}

export function squidMultiplier(count: number, variant: SquidConfig['variant'] = 'deepstack'): number {
  if (variant === 'classic' || count < 3) return 1;
  return count < 5 ? 2 : count < 7 ? 4 : count < 9 ? 8 : 16;
}

export function createSquidRound(
  config: SquidConfig, players: Participant[], bigBlind: number,
  roundNumber = 1, lastSettlement: SquidSettlement | null = null
): SquidRoundState {
  const active = config.enabled && players.length >= 3;
  const totalSquids = active ? players.length + (config.variant === 'deepstack' ? 3 : -1) : 0;
  const ids = active ? players.map(p => p.playerId) : [];
  return {
    config: { ...config }, pendingConfig: null, roundNumber, active,
    bountyChips: Math.round(config.bountyBB * bigBlind),
    totalSquids, remainingSquids: totalSquids, pendingBonusSquids: 0, isFirstHand: true,
    counts: Object.fromEntries(ids.map(id => [id, 0])),
    multipliers: Object.fromEntries(ids.map(id => [id, 1])),
    lastHandAward: null, lastSettlement,
  };
}

export function squidRoundInProgress(round: SquidRoundState): boolean {
  return round.active && round.lastSettlement?.roundNumber !== round.roundNumber;
}

export interface SquidContext {
  state?: { squid?: SquidRoundState; myPlayerId?: string };
  playerId?: string;
}

export function squidPressure({ state, playerId = state?.myPlayerId }: SquidContext) {
  const round = state?.squid;
  if (!round || !squidRoundInProgress(round) || !playerId) return null;
  const count = round.counts[playerId];
  if (count === undefined) return null;
  const unsafe = Object.values(round.counts).filter(n => n === 0).length;
  if (count === 0) {
    const bubble = round.config.variant === 'classic'
      ? unsafe === 2
      : round.remainingSquids <= Math.max(2, unsafe);
    return bubble ? 'bubble' : 'unsafe';
  }
  if (round.config.variant === 'deepstack' && unsafe > 0 &&
      squidMultiplier(count + 1) > squidMultiplier(count)) return 'double';
  return unsafe > 0 ? 'safe' : 'allSafe';
}

// Lock the roster and chip value for a round. A changed lineup starts fresh
// before dealing, so nobody inherits another player's liabilities.
export function prepareSquidHand(
  round: SquidRoundState, eligible: Participant[], bigBlind: number
): SquidRoundState {
  if (squidRoundInProgress(round) && !round.isFirstHand &&
      eligible.length === Object.keys(round.counts).length &&
      eligible.every(p => Object.hasOwn(round.counts, p.playerId))) {
    return { ...round, lastHandAward: null };
  }
  const advance = round.active && !round.isFirstHand;
  return createSquidRound(round.pendingConfig ?? round.config, eligible, bigBlind,
    round.roundNumber + Number(advance), round.lastSettlement);
}

function settle(round: SquidRoundState, players: Participant[]): SquidSettlement {
  const { roundNumber, bountyChips, config: { variant }, counts, multipliers } = round;
  const losers = Object.keys(counts).filter(id => counts[id] === 0);
  const payers = players.filter(p => counts[p.playerId] === 0);
  const winners = players.filter(p => counts[p.playerId] > 0);
  const netByPlayer = Object.fromEntries(Object.keys(counts).map(id => [id, 0]));
  const transfers: SquidSettlement['transfers'] = [];
  // Seat order breaks ties when a payer cannot cover every transfer.
  for (const from of payers) {
    for (const to of winners) {
      if (from.stack <= 0) break;
      const squids = counts[to.playerId];
      const multiplier = multipliers[to.playerId];
      const amount = Math.min(from.stack, squids * bountyChips * multiplier);
      from.stack -= amount;
      to.stack += amount;
      netByPlayer[from.playerId] -= amount;
      netByPlayer[to.playerId] += amount;
      transfers.push({
        fromId: from.playerId, fromName: from.nickname, toId: to.playerId, toName: to.nickname,
        amount, squids, multiplier,
      });
    }
  }
  return {
    roundNumber, variant, bountyChips, losers,
    transfers, netByPlayer, allSafe: losers.length === 0,
  };
}

/** Resolve once after normal poker payouts. Only settlement changes stacks. */
export function resolveSquidHand(
  round: SquidRoundState, pots: WinnerInfo[], players: Participant[]
): void {
  if (!squidRoundInProgress(round) || round.lastHandAward) return;
  const main = pots.find(p => p.potIndex === 0);
  if (!main?.winners.length) return;
  const { config, counts, multipliers, isFirstHand } = round;
  const deepstack = config.variant === 'deepstack';
  round.isFirstHand = false;
  if (main.winners.length > 1) {
    if (deepstack) round.pendingBonusSquids++;
    round.lastHandAward = {
      winnerId: null, awarded: 0, splitCarryOver: round.pendingBonusSquids,
      forcedReveal: false, newTotal: 0, multiplier: 1,
    };
    return;
  }

  const winnerId = main.winners[0].playerId;
  const before = counts[winnerId];
  if (before === undefined) return;
  // Classic is stand-up: an already safe player never consumes another squid.
  const due = deepstack
    ? (isFirstHand && config.firstHandDouble ? 2 : 1) + round.pendingBonusSquids
    : before === 0 ? 1 : 0;
  const awarded = Math.min(due, round.remainingSquids);
  const newTotal = before + awarded;
  const multiplier = squidMultiplier(newTotal, config.variant);
  const forcedReveal = deepstack && config.revealOnMilestones &&
    [1, 3].some(n => before < n && newTotal >= n);
  counts[winnerId] = newTotal;
  multipliers[winnerId] = multiplier;
  round.remainingSquids -= awarded;
  round.pendingBonusSquids = 0;
  round.lastHandAward = { winnerId, awarded, splitCarryOver: 0, forcedReveal, newTotal, multiplier };
  if (round.remainingSquids === 0) round.lastSettlement = settle(round, players);
}
