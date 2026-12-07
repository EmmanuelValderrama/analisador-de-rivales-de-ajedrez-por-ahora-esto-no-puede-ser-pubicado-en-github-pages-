import type { NormalizedGame } from '../types/chess';
import { translateOpeningName } from './ecoNamesEs';

export interface FrequentOpponentStat {
  key: string;
  opponentName: string;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  scoreRate: number;
  whiteGames: number;
  whiteWins: number;
  whiteDraws: number;
  whiteLosses: number;
  blackGames: number;
  blackWins: number;
  blackDraws: number;
  blackLosses: number;
  avgOpponentRating: number;
  lastOpponentRating: number;
  lastPlayedAt: number;
  topOpening: { eco: string; name: string; count: number } | null;
  recentGames: NormalizedGame[];
}

export interface FrequentOpponentsSummary {
  opponents: FrequentOpponentStat[];
  uniqueOpponentsCount: number;
  repeatOpponentsCount: number;
  totalRepeatGames: number;
  mostFaced: FrequentOpponentStat | null;
  nemesis: FrequentOpponentStat | null;
  favorite: FrequentOpponentStat | null;
}

export function computeFrequentOpponents(
  games: NormalizedGame[],
  colorFilter: 'all' | 'white' | 'black' = 'all'
): FrequentOpponentsSummary {
  const scoped =
    colorFilter === 'all' ? games : games.filter((g) => g.playerColor === colorFilter);

  const grouped = new Map<
    string,
    {
      opponentName: string;
      games: NormalizedGame[];
      wins: number;
      draws: number;
      losses: number;
      whiteGames: number;
      whiteWins: number;
      whiteDraws: number;
      whiteLosses: number;
      blackGames: number;
      blackWins: number;
      blackDraws: number;
      blackLosses: number;
      ratingSum: number;
      ratingCount: number;
      lastPlayedAt: number;
      lastOpponentRating: number;
      openings: Map<string, { eco: string; name: string; count: number }>;
    }
  >();

  for (const g of scoped) {
    const rawName = (g.opponentName || '').trim();
    if (!rawName) continue;
    const key = rawName.toLowerCase();

    let bucket = grouped.get(key);
    if (!bucket) {
      bucket = {
        opponentName: rawName,
        games: [],
        wins: 0,
        draws: 0,
        losses: 0,
        whiteGames: 0,
        whiteWins: 0,
        whiteDraws: 0,
        whiteLosses: 0,
        blackGames: 0,
        blackWins: 0,
        blackDraws: 0,
        blackLosses: 0,
        ratingSum: 0,
        ratingCount: 0,
        lastPlayedAt: 0,
        lastOpponentRating: g.opponentRating || 0,
        openings: new Map(),
      };
      grouped.set(key, bucket);
    }

    bucket.games.push(g);
    if (g.result === 'win') bucket.wins += 1;
    else if (g.result === 'draw') bucket.draws += 1;
    else bucket.losses += 1;

    if (g.playerColor === 'white') {
      bucket.whiteGames += 1;
      if (g.result === 'win') bucket.whiteWins += 1;
      else if (g.result === 'draw') bucket.whiteDraws += 1;
      else bucket.whiteLosses += 1;
    } else {
      bucket.blackGames += 1;
      if (g.result === 'win') bucket.blackWins += 1;
      else if (g.result === 'draw') bucket.blackDraws += 1;
      else bucket.blackLosses += 1;
    }

    if (g.opponentRating > 0) {
      bucket.ratingSum += g.opponentRating;
      bucket.ratingCount += 1;
    }

    if (g.endTime >= bucket.lastPlayedAt) {
      bucket.lastPlayedAt = g.endTime;
      bucket.opponentName = rawName;
      if (g.opponentRating > 0) {
        bucket.lastOpponentRating = g.opponentRating;
      }
    }

    const opName = translateOpeningName(g.openingName || 'Apertura sin clasificar');
    const opKey = `${g.eco || '—'}|${opName}`;
    const existingOp = bucket.openings.get(opKey);
    if (existingOp) {
      existingOp.count += 1;
    } else {
      bucket.openings.set(opKey, {
        eco: g.eco || '—',
        name: opName,
        count: 1,
      });
    }
  }

  const allStats: FrequentOpponentStat[] = [];
  for (const [key, b] of grouped.entries()) {
    const count = b.games.length;
    const scoreRate = count > 0 ? ((b.wins + 0.5 * b.draws) / count) * 100 : 0;
    const recentGames = [...b.games].sort((a, c) => c.endTime - a.endTime);

    let topOpening: { eco: string; name: string; count: number } | null = null;
    for (const op of b.openings.values()) {
      if (!topOpening || op.count > topOpening.count) {
        topOpening = op;
      }
    }

    allStats.push({
      key,
      opponentName: b.opponentName,
      games: count,
      wins: b.wins,
      draws: b.draws,
      losses: b.losses,
      scoreRate,
      whiteGames: b.whiteGames,
      whiteWins: b.whiteWins,
      whiteDraws: b.whiteDraws,
      whiteLosses: b.whiteLosses,
      blackGames: b.blackGames,
      blackWins: b.blackWins,
      blackDraws: b.blackDraws,
      blackLosses: b.blackLosses,
      avgOpponentRating:
        b.ratingCount > 0 ? Math.round(b.ratingSum / b.ratingCount) : b.lastOpponentRating,
      lastOpponentRating: b.lastOpponentRating,
      lastPlayedAt: b.lastPlayedAt,
      topOpening,
      recentGames,
    });
  }

  allStats.sort((a, b) => {
    if (b.games !== a.games) return b.games - a.games;
    return b.lastPlayedAt - a.lastPlayedAt;
  });

  const repeatOpponents = allStats.filter((o) => o.games >= 2);
  const totalRepeatGames = repeatOpponents.reduce((sum, o) => sum + o.games, 0);

  const mostFaced = repeatOpponents[0] || allStats[0] || null;

  const minHighlightGames = repeatOpponents.some((o) => o.games >= 3) ? 3 : 2;
  const highlightPool = repeatOpponents.filter((o) => o.games >= minHighlightGames);

  const nemesis =
    [...highlightPool]
      .filter((o) => o.scoreRate < 50)
      .sort((a, b) => {
        if (a.scoreRate !== b.scoreRate) return a.scoreRate - b.scoreRate;
        return b.games - a.games;
      })[0] || null;

  const favorite =
    [...highlightPool]
      .filter((o) => o.scoreRate > 50)
      .sort((a, b) => {
        if (b.scoreRate !== a.scoreRate) return b.scoreRate - a.scoreRate;
        return b.games - a.games;
      })[0] || null;

  return {
    opponents: allStats,
    uniqueOpponentsCount: allStats.length,
    repeatOpponentsCount: repeatOpponents.length,
    totalRepeatGames,
    mostFaced,
    nemesis,
    favorite,
  };
}
