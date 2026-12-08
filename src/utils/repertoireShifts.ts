import type { NormalizedGame, OpeningSummary } from '../types/chess';
import { INITIAL_FEN, type ParsedGameData } from './chessAnalytics';
import { translateOpeningName } from './ecoNamesEs';

export type ShiftWindowMode = '30d' | '90d' | 'recent25';
export type ShiftKind = 'new' | 'rising' | 'dropped';

export interface OpeningShiftItem {
  key: string;
  eco: string;
  name: string;
  color: 'white' | 'black';
  kind: ShiftKind;
  recentGames: number;
  recentSharePct: number;
  recentScoreRate: number;
  recentWins: number;
  recentDraws: number;
  recentLosses: number;
  historicalGames: number;
  historicalSharePct: number;
  historicalScoreRate: number;
  shareDeltaPct: number;
  lastPlayedAt: number;
  sampleMoves: string[];
  firstFen: string;
}

export interface RepertoireShiftsReport {
  windowMode: ShiftWindowMode;
  recentGamesCount: number;
  historicalGamesCount: number;
  cutoffTimestamp: number;
  latestTimestamp: number;
  incorporatedWhite: OpeningShiftItem[];
  droppedWhite: OpeningShiftItem[];
  incorporatedBlack: OpeningShiftItem[];
  droppedBlack: OpeningShiftItem[];
  recommendedWindow: ShiftWindowMode;
}

export function detectBestShiftWindow(games: NormalizedGame[]): ShiftWindowMode {
  if (games.length < 16) return 'recent25';
  const latest = Math.max(...games.map((g) => g.endTime || 0));
  const thirtyDaysAgo = latest - 30 * 86400;
  const ninetyDaysAgo = latest - 90 * 86400;
  const in30 = games.filter((g) => g.endTime >= thirtyDaysAgo).length;
  const out30 = games.length - in30;
  if (in30 >= 12 && out30 >= 20) return '30d';

  const in90 = games.filter((g) => g.endTime >= ninetyDaysAgo).length;
  const out90 = games.length - in90;
  if (in90 >= 12 && out90 >= 20) return '90d';

  return 'recent25';
}

function analyzeColorShifts(
  recentGames: NormalizedGame[],
  historicalGames: NormalizedGame[],
  parsedMap: Map<string, ParsedGameData>,
  color: 'white' | 'black'
): { incorporated: OpeningShiftItem[]; dropped: OpeningShiftItem[] } {
  const recentColor = recentGames.filter((g) => g.playerColor === color);
  const histColor = historicalGames.filter((g) => g.playerColor === color);

  if (recentColor.length < 4 || histColor.length < 6) {
    return { incorporated: [], dropped: [] };
  }

  interface Bucket {
    eco: string;
    name: string;
    recentGames: number;
    recentWins: number;
    recentDraws: number;
    recentLosses: number;
    recentPoints: number;
    historicalGames: number;
    historicalPoints: number;
    lastPlayedAt: number;
    sampleMoves: string[];
    firstFen: string;
  }

  const map = new Map<string, Bucket>();

  const ensureBucket = (g: NormalizedGame): Bucket => {
    const nameEs = translateOpeningName(g.openingName || 'Apertura sin clasificar');
    const key = `${g.eco || '—'}|${nameEs}`;
    let b = map.get(key);
    if (!b) {
      const parsed = parsedMap.get(g.id);
      b = {
        eco: g.eco || '—',
        name: nameEs,
        recentGames: 0,
        recentWins: 0,
        recentDraws: 0,
        recentLosses: 0,
        recentPoints: 0,
        historicalGames: 0,
        historicalPoints: 0,
        lastPlayedAt: g.endTime || 0,
        sampleMoves: parsed?.moves.slice(0, 8).map((m) => m.san) || [],
        firstFen: parsed?.moves[0]?.fenAfter || INITIAL_FEN,
      };
      map.set(key, b);
    }
    return b;
  };

  for (const g of recentColor) {
    const b = ensureBucket(g);
    b.recentGames += 1;
    if (g.result === 'win') {
      b.recentWins += 1;
      b.recentPoints += 1;
    } else if (g.result === 'draw') {
      b.recentDraws += 1;
      b.recentPoints += 0.5;
    } else {
      b.recentLosses += 1;
    }
    if (g.endTime > b.lastPlayedAt) {
      b.lastPlayedAt = g.endTime;
      const parsed = parsedMap.get(g.id);
      if (parsed?.moves.length) {
        b.sampleMoves = parsed.moves.slice(0, 8).map((m) => m.san);
        b.firstFen = parsed.moves[0]?.fenAfter || b.firstFen;
      }
    }
  }

  for (const g of histColor) {
    const b = ensureBucket(g);
    b.historicalGames += 1;
    const pts = g.result === 'win' ? 1 : g.result === 'draw' ? 0.5 : 0;
    b.historicalPoints += pts;
  }

  const incorporated: OpeningShiftItem[] = [];
  const dropped: OpeningShiftItem[] = [];

  for (const [key, b] of map.entries()) {
    const recentSharePct = (b.recentGames / recentColor.length) * 100;
    const historicalSharePct = (b.historicalGames / histColor.length) * 100;
    const shareDeltaPct = recentSharePct - historicalSharePct;

    const recentScoreRate =
      b.recentGames > 0 ? (b.recentPoints / b.recentGames) * 100 : 0;
    const historicalScoreRate =
      b.historicalGames > 0 ? (b.historicalPoints / b.historicalGames) * 100 : 0;

    const baseItem = {
      key: `${color}-${key}`,
      eco: b.eco,
      name: b.name,
      color,
      recentGames: b.recentGames,
      recentSharePct,
      recentScoreRate,
      recentWins: b.recentWins,
      recentDraws: b.recentDraws,
      recentLosses: b.recentLosses,
      historicalGames: b.historicalGames,
      historicalSharePct,
      historicalScoreRate,
      shareDeltaPct,
      lastPlayedAt: b.lastPlayedAt,
      sampleMoves: b.sampleMoves,
      firstFen: b.firstFen,
    };

    const isBrandNew =
      b.recentGames >= 2 &&
      (b.historicalGames === 0 || (b.historicalGames === 1 && historicalSharePct < 2.2)) &&
      recentSharePct >= 4.5;

    const isRising =
      !isBrandNew &&
      b.recentGames >= 2 &&
      shareDeltaPct >= 5 &&
      recentSharePct >= historicalSharePct * 1.5;

    if (isBrandNew) {
      incorporated.push({ ...baseItem, kind: 'new' });
    } else if (isRising) {
      incorporated.push({ ...baseItem, kind: 'rising' });
    } else if (
      b.historicalGames >= 3 &&
      historicalSharePct >= 5 &&
      (b.recentGames === 0 || (shareDeltaPct <= -4.5 && recentSharePct <= historicalSharePct * 0.55))
    ) {
      dropped.push({ ...baseItem, kind: 'dropped' });
    }
  }

  incorporated.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'new' ? -1 : 1;
    return b.shareDeltaPct - a.shareDeltaPct || b.recentGames - a.recentGames;
  });

  dropped.sort(
    (a, b) =>
      Math.abs(b.shareDeltaPct) - Math.abs(a.shareDeltaPct) ||
      b.historicalGames - a.historicalGames
  );

  return { incorporated, dropped };
}

export function computeRepertoireShifts(
  games: NormalizedGame[],
  parsedMap: Map<string, ParsedGameData>,
  windowMode: ShiftWindowMode
): RepertoireShiftsReport {
  const recommendedWindow = detectBestShiftWindow(games);
  if (games.length === 0) {
    return {
      windowMode,
      recentGamesCount: 0,
      historicalGamesCount: 0,
      cutoffTimestamp: 0,
      latestTimestamp: 0,
      incorporatedWhite: [],
      droppedWhite: [],
      incorporatedBlack: [],
      droppedBlack: [],
      recommendedWindow,
    };
  }

  const newestFirst = [...games].sort((a, b) => b.endTime - a.endTime);
  const latestTimestamp = newestFirst[0].endTime;

  let recentGames: NormalizedGame[] = [];
  let historicalGames: NormalizedGame[] = [];
  let cutoffTimestamp = latestTimestamp;

  if (windowMode === '30d') {
    cutoffTimestamp = latestTimestamp - 30 * 86400;
    recentGames = newestFirst.filter((g) => g.endTime >= cutoffTimestamp);
    historicalGames = newestFirst.filter((g) => g.endTime < cutoffTimestamp);
  } else if (windowMode === '90d') {
    cutoffTimestamp = latestTimestamp - 90 * 86400;
    recentGames = newestFirst.filter((g) => g.endTime >= cutoffTimestamp);
    historicalGames = newestFirst.filter((g) => g.endTime < cutoffTimestamp);
  } else {
    const splitIdx = Math.max(8, Math.min(newestFirst.length - 8, Math.round(newestFirst.length * 0.25)));
    recentGames = newestFirst.slice(0, splitIdx);
    historicalGames = newestFirst.slice(splitIdx);
    cutoffTimestamp = recentGames[recentGames.length - 1]?.endTime || latestTimestamp;
  }

  const whiteShifts = analyzeColorShifts(recentGames, historicalGames, parsedMap, 'white');
  const blackShifts = analyzeColorShifts(recentGames, historicalGames, parsedMap, 'black');

  return {
    windowMode,
    recentGamesCount: recentGames.length,
    historicalGamesCount: historicalGames.length,
    cutoffTimestamp,
    latestTimestamp,
    incorporatedWhite: whiteShifts.incorporated,
    droppedWhite: whiteShifts.dropped,
    incorporatedBlack: blackShifts.incorporated,
    droppedBlack: blackShifts.dropped,
    recommendedWindow,
  };
}

export function shiftItemToOpeningSummary(item: OpeningShiftItem): OpeningSummary {
  const total = item.recentGames;
  return {
    key: item.key,
    eco: item.eco,
    name: item.name,
    color: item.color,
    games: total > 0 ? total : item.historicalGames,
    wins: item.recentWins,
    draws: item.recentDraws,
    losses: item.recentLosses,
    winRate: total > 0 ? (item.recentWins / total) * 100 : 0,
    scoreRate: total > 0 ? item.recentScoreRate : item.historicalScoreRate,
    avgOpponentRating: 0,
    sampleMoves: item.sampleMoves,
    firstFen: item.firstFen,
  };
}
