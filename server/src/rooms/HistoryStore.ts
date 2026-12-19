import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  formatHandNameZh,
  type HistoricalHandSummary,
  type HistoricalPlayerStats,
  type RoomHistoryView,
  type WinnerInfo,
} from '@texas/shared';

interface PersistedData {
  players: Record<string, HistoricalPlayerStats>;
  recentHands: HistoricalHandSummary[];
}

export class HistoryStore {
  private filePath: string | null;
  private data: PersistedData = { players: {}, recentHands: [] };

  constructor(filePath: string | null = process.env.HISTORY_FILE ?? path.resolve(process.cwd(), 'data/history.json')) {
    this.filePath = filePath;
    this.load();
  }

  recordHand(params: {
    handId: number;
    totalPot: number;
    winners: WinnerInfo[];
    participants: { playerId: string; nickname: string; isBot: boolean; netDelta: number; won: boolean }[];
  }): void {
    const now = Date.now();
    const winnerNames = new Set<string>();
    const parts: string[] = [];

    for (const pot of params.winners) {
      for (const w of pot.winners) {
        winnerNames.add(w.playerId);
        parts.push(`${w.nickname} +${w.amountWon}${w.handName ? `(${formatHandNameZh(w.handName)})` : ''}`);
      }
    }

    this.data.recentHands.unshift({
      handId: params.handId,
      timestamp: now,
      totalPot: params.totalPot,
      winnersText: parts.join('，') || '流局',
    });
    if (this.data.recentHands.length > 60) {
      this.data.recentHands = this.data.recentHands.slice(0, 60);
    }

    for (const p of params.participants) {
      const key = `${p.isBot ? 'bot:' : 'human:'}${p.nickname}`;
      const existing = this.data.players[key] ?? {
        nickname: p.nickname,
        isBot: p.isBot,
        handsPlayed: 0,
        handsWon: 0,
        totalNet: 0,
        lastPlayedAt: now,
      };
      existing.handsPlayed += 1;
      if (p.won || winnerNames.has(p.playerId)) {
        existing.handsWon += 1;
      }
      existing.totalNet += p.netDelta;
      existing.lastPlayedAt = now;
      this.data.players[key] = existing;
    }

    this.save();
  }

  clear(): void {
    this.data = { players: {}, recentHands: [] };
    this.save();
  }

  getView(): RoomHistoryView {
    const players = Object.values(this.data.players).sort((a, b) => b.totalNet - a.totalNet);
    return {
      players,
      recentHands: [...this.data.recentHands],
    };
  }

  private load(): void {
    if (!this.filePath || !existsSync(this.filePath)) return;
    try {
      const raw = readFileSync(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw) as PersistedData;
      if (parsed && typeof parsed === 'object') {
        this.data = {
          players: parsed.players ?? {},
          recentHands: Array.isArray(parsed.recentHands) ? parsed.recentHands : [],
        };
      }
    } catch {
      // Corrupt file ignored cleanly; starts fresh on next write
    }
  }

  private save(): void {
    if (!this.filePath) return;
    try {
      mkdirSync(path.dirname(this.filePath), { recursive: true });
      writeFileSync(this.filePath, JSON.stringify(this.data, null, 2), 'utf-8');
    } catch {
      // Ignore disk errors in read-only test environments
    }
  }
}
