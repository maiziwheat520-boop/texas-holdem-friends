import solver from 'pokersolver';
import { formatHandNameZh } from './handName.js';
import type { Card, PotInfo, WinnerInfo } from '../types.js';

const { Hand } = solver;

export interface PlayerContribution {
  playerId: string;
  amount: number;
  folded: boolean;
}

export interface ShowdownPlayer {
  playerId: string;
  nickname: string;
  seat: number;
  holeCards: [Card, Card];
}

export function calculatePots(contributions: PlayerContribution[]): PotInfo[] {
  const nonZero = contributions.filter((c) => c.amount > 0);
  if (nonZero.length === 0) return [];

  const activeLevels = Array.from(
    new Set(nonZero.filter((c) => !c.folded).map((c) => c.amount))
  ).sort((a, b) => a - b);

  if (activeLevels.length === 0) {
    const total = nonZero.reduce((sum, c) => sum + c.amount, 0);
    return [{ amount: total, eligiblePlayerIds: [] }];
  }

  const pots: PotInfo[] = [];
  let prevLevel = 0;

  for (const level of activeLevels) {
    let sliceAmount = 0;
    for (const c of nonZero) {
      if (c.amount > prevLevel) {
        sliceAmount += Math.min(c.amount, level) - prevLevel;
      }
    }

    const eligiblePlayerIds = nonZero
      .filter((c) => !c.folded && c.amount >= level)
      .map((c) => c.playerId);

    if (sliceAmount > 0) {
      pots.push({ amount: sliceAmount, eligiblePlayerIds });
    }
    prevLevel = level;
  }

  let excessDeadMoney = 0;
  for (const c of nonZero) {
    if (c.amount > prevLevel) {
      excessDeadMoney += c.amount - prevLevel;
    }
  }
  if (excessDeadMoney > 0 && pots.length > 0) {
    pots[pots.length - 1].amount += excessDeadMoney;
  }

  return pots;
}

export function distributePots(
  pots: PotInfo[],
  communityCards: Card[],
  showdownPlayers: Map<string, ShowdownPlayer>,
  dealerSeat: number,
  maxSeats: number,
  revealAllInShowdown: boolean
): { payouts: Map<string, number>; winnerInfos: WinnerInfo[] } {
  const payouts = new Map<string, number>();
  const winnerInfos: WinnerInfo[] = [];

  for (let potIndex = 0; potIndex < pots.length; potIndex++) {
    const pot = pots[potIndex];
    const eligible = pot.eligiblePlayerIds
      .map((id) => showdownPlayers.get(id))
      .filter((p): p is ShowdownPlayer => p !== undefined);

    if (eligible.length === 0) continue;

    if (eligible.length === 1) {
      const solo = eligible[0];
      payouts.set(solo.playerId, (payouts.get(solo.playerId) ?? 0) + pot.amount);
      winnerInfos.push({
        potIndex,
        potAmount: pot.amount,
        winners: [
          {
            playerId: solo.playerId,
            nickname: solo.nickname,
            amountWon: pot.amount,
            ...(revealAllInShowdown ? { revealedCards: solo.holeCards } : {}),
          },
        ],
      });
      continue;
    }

    const solvedByPlayer = eligible.map((p) => ({
      player: p,
      hand: Hand.solve([...p.holeCards, ...communityCards]),
    }));

    const winningHands = Hand.winners(solvedByPlayer.map((s) => s.hand));
    const winningHandSet = new Set(winningHands);

    const winners = solvedByPlayer
      .filter((s) => winningHandSet.has(s.hand))
      .sort(
        (a, b) =>
          clockwiseDistance(dealerSeat, a.player.seat, maxSeats) -
          clockwiseDistance(dealerSeat, b.player.seat, maxSeats)
      );

    const baseShare = Math.floor(pot.amount / winners.length);
    let oddChips = pot.amount % winners.length;

    const potWinners: WinnerInfo['winners'] = [];
    for (const w of winners) {
      const extra = oddChips > 0 ? 1 : 0;
      if (oddChips > 0) oddChips--;
      const won = baseShare + extra;
      payouts.set(w.player.playerId, (payouts.get(w.player.playerId) ?? 0) + won);
      potWinners.push({
        playerId: w.player.playerId,
        nickname: w.player.nickname,
        amountWon: won,
        handName: formatHandNameZh(w.hand.descr || w.hand.name),
        revealedCards: w.player.holeCards,
      });
    }

    winnerInfos.push({
      potIndex,
      potAmount: pot.amount,
      winners: potWinners,
    });
  }

  return { payouts, winnerInfos };
}

function clockwiseDistance(fromSeat: number, toSeat: number, maxSeats: number): number {
  const diff = (toSeat - fromSeat + maxSeats) % maxSeats;
  return diff === 0 ? maxSeats : diff;
}
