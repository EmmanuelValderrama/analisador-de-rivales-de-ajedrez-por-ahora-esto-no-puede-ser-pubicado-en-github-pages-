import { Chess } from 'chess.js';
import type {
  GameResult,
  NormalizedGame,
  OpeningSummary,
  PsychologicalMetrics,
  TreeMoveStat,
} from '../types/chess';
import { translateOpeningName } from './ecoNamesEs';

export const INITIAL_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export function normalizeFenKey(fen: string): string {
  const parts = fen.split(' ');
  return parts.slice(0, 4).join(' ');
}

export interface ParsedMoveStep {
  ply: number;
  san: string;
  uci: string;
  from: string;
  to: string;
  fenBefore: string;
  fenAfter: string;
  clockSec?: number;
}

export interface ParsedGameData {
  gameId: string;
  moves: ParsedMoveStep[];
  totalPlies: number;
  minPlayerClockSec?: number;
  endPlayerClockSec?: number;
}

function parseClockComments(pgn: string): number[] {
  const clocks: number[] = [];
  const regex = /\[%clk\s+(\d+):(\d+):(\d+(?:\.\d+)?)\]/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(pgn)) !== null) {
    const h = Number(match[1]);
    const m = Number(match[2]);
    const s = Number(match[3]);
    clocks.push(h * 3600 + m * 60 + s);
  }
  return clocks;
}

function extractSanTokensAndCount(pgn: string): { tokens: string[]; totalPlies: number } {
  const cleaned = pgn
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\$\d+/g, ' ')
    .replace(/\d+\.+/g, ' ')
    .replace(/1-0|0-1|1\/2-1\/2|\*/g, ' ')
    .trim();

  if (!cleaned) return { tokens: [], totalPlies: 0 };
  const allTokens = cleaned.split(/\s+/).filter(Boolean);
  return {
    tokens: allTokens,
    totalPlies: allTokens.length,
  };
}

/**
 * Full-game PGN parser used on-demand when viewing a specific game in StudioWorkspace.
 */
export function parseSingleGameFullPgn(game: NormalizedGame): ParsedGameData {
  const chess = new Chess();
  let parsedMoves: ParsedMoveStep[] = [];

  try {
    chess.loadPgn(game.pgn);
    const history = chess.history({ verbose: true });

    let clockValues: number[] = [];
    if (Array.isArray(game.clocks) && game.clocks.length > 0) {
      clockValues = game.clocks.map((cs) => cs / 100);
    } else if (game.pgn.includes('[%clk')) {
      clockValues = parseClockComments(game.pgn);
    }

    let minPlayerClockSec: number | undefined;
    let endPlayerClockSec: number | undefined;

    parsedMoves = history.map((m, idx) => {
      const isPlayerMove =
        (game.playerColor === 'white' && idx % 2 === 0) ||
        (game.playerColor === 'black' && idx % 2 === 1);
      const clockSec = clockValues[idx];

      if (isPlayerMove && typeof clockSec === 'number' && !Number.isNaN(clockSec)) {
        if (minPlayerClockSec === undefined || clockSec < minPlayerClockSec) {
          minPlayerClockSec = clockSec;
        }
        endPlayerClockSec = clockSec;
      }

      return {
        ply: idx + 1,
        san: m.san,
        uci: m.lan,
        from: m.from,
        to: m.to,
        fenBefore: m.before,
        fenAfter: m.after,
        clockSec,
      };
    });

    return {
      gameId: game.id,
      moves: parsedMoves,
      totalPlies: parsedMoves.length,
      minPlayerClockSec,
      endPlayerClockSec,
    };
  } catch {
    const fallbackChess = new Chess();
    const { tokens } = extractSanTokensAndCount(game.pgn);

    for (let i = 0; i < tokens.length; i++) {
      try {
        const res = fallbackChess.move(tokens[i]);
        if (!res) break;
        parsedMoves.push({
          ply: i + 1,
          san: res.san,
          uci: res.lan,
          from: res.from,
          to: res.to,
          fenBefore: res.before,
          fenAfter: res.after,
        });
      } catch {
        break;
      }
    }

    return {
      gameId: game.id,
      moves: parsedMoves,
      totalPlies: parsedMoves.length,
    };
  }
}

/**
 * Fast opening-focused parser (first 18 plies + full clock/length stats)
 * designed to scale cleanly to thousands of games without lagging.
 */
export function parseGameFastForAnalytics(game: NormalizedGame, maxOpeningPlies = 18): ParsedGameData {
  const { tokens, totalPlies } = extractSanTokensAndCount(game.pgn);
  const chess = new Chess();
  const parsedMoves: ParsedMoveStep[] = [];
  const limit = Math.min(tokens.length, maxOpeningPlies);

  for (let i = 0; i < limit; i++) {
    try {
      const res = chess.move(tokens[i]);
      if (!res) break;
      parsedMoves.push({
        ply: i + 1,
        san: res.san,
        uci: res.lan,
        from: res.from,
        to: res.to,
        fenBefore: res.before,
        fenAfter: res.after,
      });
    } catch {
      break;
    }
  }

  let clockValues: number[] = [];
  if (Array.isArray(game.clocks) && game.clocks.length > 0) {
    clockValues = game.clocks.map((cs) => cs / 100);
  } else if (game.pgn.includes('[%clk')) {
    clockValues = parseClockComments(game.pgn);
  }

  let minPlayerClockSec: number | undefined;
  let endPlayerClockSec: number | undefined;
  if (clockValues.length > 0) {
    const startIdx = game.playerColor === 'white' ? 0 : 1;
    for (let idx = startIdx; idx < clockValues.length; idx += 2) {
      const sec = clockValues[idx];
      if (typeof sec === 'number' && !Number.isNaN(sec)) {
        if (minPlayerClockSec === undefined || sec < minPlayerClockSec) {
          minPlayerClockSec = sec;
        }
        endPlayerClockSec = sec;
      }
    }
  }

  return {
    gameId: game.id,
    moves: parsedMoves,
    totalPlies: totalPlies || parsedMoves.length,
    minPlayerClockSec,
    endPlayerClockSec,
  };
}

export function parseAllGames(games: NormalizedGame[]): Map<string, ParsedGameData> {
  const map = new Map<string, ParsedGameData>();
  for (const g of games) {
    map.set(g.id, parseGameFastForAnalytics(g));
  }
  return map;
}

export async function parseGamesChunked(
  games: NormalizedGame[],
  existingMap?: Map<string, ParsedGameData>,
  onProgress?: (processed: number, total: number) => void
): Promise<Map<string, ParsedGameData>> {
  const map = existingMap ? new Map(existingMap) : new Map<string, ParsedGameData>();
  const chunkSize = 150;

  for (let i = 0; i < games.length; i += chunkSize) {
    const end = Math.min(i + chunkSize, games.length);
    for (let j = i; j < end; j++) {
      const g = games[j];
      if (!map.has(g.id)) {
        map.set(g.id, parseGameFastForAnalytics(g));
      }
    }
    onProgress?.(end, games.length);
    if (end < games.length) {
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  return map;
}

export function buildOpeningTree(
  games: NormalizedGame[],
  parsedMap: Map<string, ParsedGameData>,
  colorFilter: 'white' | 'black',
  maxPly = 18
): Map<string, TreeMoveStat[]> {
  const treeMap = new Map<
    string,
    Map<
      string,
      {
        san: string;
        uci: string;
        nextFen: string;
        games: number;
        wins: number;
        draws: number;
        losses: number;
        ratingSum: number;
        lastPlayed: number;
        eco?: string;
        openingName?: string;
        sampleGameId?: string;
      }
    >
  >();

  for (const game of games) {
    if (game.playerColor !== colorFilter) continue;
    const parsed = parsedMap.get(game.id);
    if (!parsed || parsed.moves.length === 0) continue;

    const limit = Math.min(parsed.moves.length, maxPly);
    for (let i = 0; i < limit; i++) {
      const move = parsed.moves[i];
      const fenKey = normalizeFenKey(move.fenBefore);

      let branches = treeMap.get(fenKey);
      if (!branches) {
        branches = new Map();
        treeMap.set(fenKey, branches);
      }

      let stat = branches.get(move.uci);
      if (!stat) {
        stat = {
          san: move.san,
          uci: move.uci,
          nextFen: move.fenAfter,
          games: 0,
          wins: 0,
          draws: 0,
          losses: 0,
          ratingSum: 0,
          lastPlayed: game.endTime,
          eco: game.eco,
          openingName: translateOpeningName(game.openingName),
          sampleGameId: game.id,
        };
        branches.set(move.uci, stat);
      }

      stat.games += 1;
      if (game.result === 'win') stat.wins += 1;
      else if (game.result === 'draw') stat.draws += 1;
      else stat.losses += 1;

      stat.ratingSum += game.opponentRating || 0;
      if (game.endTime > stat.lastPlayed) {
        stat.lastPlayed = game.endTime;
        stat.sampleGameId = game.id;
      }
    }
  }

  const finalMap = new Map<string, TreeMoveStat[]>();
  for (const [fenKey, branches] of treeMap.entries()) {
    const list = Array.from(branches.values());
    const totalHere = list.reduce((acc, item) => acc + item.games, 0);

    const formatted: TreeMoveStat[] = list
      .map((item) => ({
        san: item.san,
        uci: item.uci,
        nextFen: item.nextFen,
        games: item.games,
        wins: item.wins,
        draws: item.draws,
        losses: item.losses,
        scoreRate: item.games > 0 ? ((item.wins + item.draws * 0.5) / item.games) * 100 : 0,
        frequency: totalHere > 0 ? (item.games / totalHere) * 100 : 0,
        avgRating: item.games > 0 ? Math.round(item.ratingSum / item.games) : 0,
        lastPlayed: item.lastPlayed,
        eco: item.eco,
        openingName: item.openingName,
        sampleGameId: item.sampleGameId,
      }))
      .sort((a, b) => b.games - a.games);

    finalMap.set(fenKey, formatted);
  }

  return finalMap;
}

export function computeOpeningsSummary(
  games: NormalizedGame[],
  parsedMap: Map<string, ParsedGameData>
): { white: OpeningSummary[]; black: OpeningSummary[]; weaknesses: OpeningSummary[]; strengths: OpeningSummary[] } {
  const groups = new Map<
    string,
    {
      eco: string;
      name: string;
      color: 'white' | 'black';
      games: number;
      wins: number;
      draws: number;
      losses: number;
      oppRatingSum: number;
      sampleMoves: string[];
      firstFen: string;
    }
  >();

  for (const g of games) {
    const translated = translateOpeningName(g.openingName);
    const baseName = translated.split(':')[0].split(',')[0].trim();
    const key = `${g.playerColor}::${g.eco}::${baseName}`;

    let entry = groups.get(key);
    if (!entry) {
      const parsed = parsedMap.get(g.id);
      const sampleMoves = parsed ? parsed.moves.slice(0, 6).map((m) => m.san) : [];
      const firstFen = parsed && parsed.moves.length >= 4 ? parsed.moves[3].fenAfter : INITIAL_FEN;
      entry = {
        eco: g.eco,
        name: baseName,
        color: g.playerColor,
        games: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        oppRatingSum: 0,
        sampleMoves,
        firstFen,
      };
      groups.set(key, entry);
    }

    entry.games += 1;
    if (g.result === 'win') entry.wins += 1;
    else if (g.result === 'draw') entry.draws += 1;
    else entry.losses += 1;
    entry.oppRatingSum += g.opponentRating || 0;
  }

  const allSummaries: OpeningSummary[] = Array.from(groups.entries()).map(([key, v]) => ({
    key,
    eco: v.eco,
    name: v.name,
    color: v.color,
    games: v.games,
    wins: v.wins,
    draws: v.draws,
    losses: v.losses,
    winRate: v.games > 0 ? (v.wins / v.games) * 100 : 0,
    scoreRate: v.games > 0 ? ((v.wins + 0.5 * v.draws) / v.games) * 100 : 0,
    avgOpponentRating: v.games > 0 ? Math.round(v.oppRatingSum / v.games) : 0,
    sampleMoves: v.sampleMoves,
    firstFen: v.firstFen,
  }));

  const white = allSummaries
    .filter((o) => o.color === 'white')
    .sort((a, b) => b.games - a.games);

  const black = allSummaries
    .filter((o) => o.color === 'black')
    .sort((a, b) => b.games - a.games);

  const minSample = games.length >= 200 ? 5 : games.length >= 30 ? 3 : 2;
  const qualified = allSummaries.filter((o) => o.games >= minSample);

  const weaknesses = [...qualified]
    .filter((o) => o.scoreRate < 50)
    .sort((a, b) => a.scoreRate - b.scoreRate || b.games - a.games)
    .slice(0, 6);

  const strengths = [...qualified]
    .filter((o) => o.scoreRate >= 52)
    .sort((a, b) => b.scoreRate - a.scoreRate || b.games - a.games)
    .slice(0, 6);

  return { white, black, weaknesses, strengths };
}

export function computePsychologicalMetrics(
  games: NormalizedGame[],
  parsedMap: Map<string, ParsedGameData>
): PsychologicalMetrics {
  const chronological = [...games].sort((a, b) => a.endTime - b.endTime);
  const total = chronological.length;

  let whiteWins = 0;
  let whiteDraws = 0;
  let whiteGames = 0;
  let blackWins = 0;
  let blackDraws = 0;
  let blackGames = 0;

  let checkmateWins = 0;
  let checkmateLosses = 0;
  let resignWins = 0;
  let resignLosses = 0;
  let timeoutWins = 0;
  let timeoutLosses = 0;
  let draws = 0;

  let totalMoves = 0;
  let clocksAnalyzedCount = 0;
  let lowClockGamesCount = 0;

  const firstMoveWhite = new Map<string, number>();
  const firstMoveBlack = new Map<string, number>();

  let maxLossStreak = 0;
  let maxWinStreak = 0;
  let curLossStreak = 0;
  let curWinStreak = 0;

  let curSessionLossStreak = 0;
  let maxSessionLossStreak = 0;
  let sessionLossStreaks3Plus = 0;

  const allPostLoss = { games: 0, wins: 0, draws: 0, losses: 0, points: 0 };
  const nonAllPostLoss = { games: 0, points: 0 };
  const sessionPostLoss = { games: 0, wins: 0, draws: 0, losses: 0, points: 0 };
  const nonSessionPostLoss = { games: 0, points: 0 };
  let totalPoints = 0;

  const hourBuckets = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    games: 0,
    points: 0,
  }));

  const WEEKDAY_META = [
    { label: 'Lun', fullLabel: 'Lunes' },
    { label: 'Mar', fullLabel: 'Martes' },
    { label: 'Mié', fullLabel: 'Miércoles' },
    { label: 'Jue', fullLabel: 'Jueves' },
    { label: 'Vie', fullLabel: 'Viernes' },
    { label: 'Sáb', fullLabel: 'Sábado' },
    { label: 'Dom', fullLabel: 'Domingo' },
  ];

  const weekdayBuckets = WEEKDAY_META.map((meta, day) => ({
    day,
    label: meta.label,
    fullLabel: meta.fullLabel,
    games: 0,
    wins: 0,
    draws: 0,
    losses: 0,
    points: 0,
  }));

  const ratingTrendRaw: PsychologicalMetrics['ratingTrend'] = [];
  const ratingTrendBySpeedRaw: PsychologicalMetrics['ratingTrendBySpeed'] = {
    bullet: [],
    blitz: [],
    rapid: [],
    classical: [],
  };

  for (let i = 0; i < chronological.length; i++) {
    const g = chronological[i];
    const parsed = parsedMap.get(g.id);
    const pts = g.result === 'win' ? 1 : g.result === 'draw' ? 0.5 : 0;
    totalPoints += pts;

    if (g.playerColor === 'white') {
      whiteGames += 1;
      if (g.result === 'win') whiteWins += 1;
      else if (g.result === 'draw') whiteDraws += 1;
    } else {
      blackGames += 1;
      if (g.result === 'win') blackWins += 1;
      else if (g.result === 'draw') blackDraws += 1;
    }

    if (g.result === 'draw') {
      draws += 1;
    } else if (g.result === 'win') {
      if (g.termination === 'checkmate') checkmateWins += 1;
      else if (g.termination === 'resign') resignWins += 1;
      else if (g.termination === 'timeout') timeoutWins += 1;
    } else {
      if (g.termination === 'checkmate') checkmateLosses += 1;
      else if (g.termination === 'resign') resignLosses += 1;
      else if (g.termination === 'timeout') timeoutLosses += 1;
    }

    if (parsed) {
      totalMoves += Math.ceil(parsed.totalPlies / 2);
      if (typeof parsed.minPlayerClockSec === 'number') {
        clocksAnalyzedCount += 1;
        if (parsed.minPlayerClockSec <= 15) {
          lowClockGamesCount += 1;
        }
      }

      if (g.playerColor === 'white' && parsed.moves[0]) {
        const m = parsed.moves[0].san;
        firstMoveWhite.set(m, (firstMoveWhite.get(m) || 0) + 1);
      } else if (g.playerColor === 'black' && parsed.moves[1]) {
        const key = `${parsed.moves[0].san} ${parsed.moves[1].san}`;
        firstMoveBlack.set(key, (firstMoveBlack.get(key) || 0) + 1);
      }
    }

    const prevGame = i > 0 ? chronological[i - 1] : null;
    const isSameSession =
      prevGame !== null &&
      prevGame.endTime > 0 &&
      g.endTime > 0 &&
      g.endTime - prevGame.endTime >= 0 &&
      g.endTime - prevGame.endTime <= 45 * 60;

    if (prevGame && prevGame.result === 'loss') {
      allPostLoss.games += 1;
      allPostLoss.points += pts;
      if (g.result === 'win') allPostLoss.wins += 1;
      else if (g.result === 'draw') allPostLoss.draws += 1;
      else allPostLoss.losses += 1;

      if (isSameSession) {
        sessionPostLoss.games += 1;
        sessionPostLoss.points += pts;
        if (g.result === 'win') sessionPostLoss.wins += 1;
        else if (g.result === 'draw') sessionPostLoss.draws += 1;
        else sessionPostLoss.losses += 1;
      } else {
        nonSessionPostLoss.games += 1;
        nonSessionPostLoss.points += pts;
      }
    } else {
      nonAllPostLoss.games += 1;
      nonAllPostLoss.points += pts;
      nonSessionPostLoss.games += 1;
      nonSessionPostLoss.points += pts;
    }

    if (g.result === 'loss') {
      curLossStreak += 1;
      curWinStreak = 0;
      if (curLossStreak > maxLossStreak) maxLossStreak = curLossStreak;

      curSessionLossStreak = isSameSession ? curSessionLossStreak + 1 : 1;
      if (curSessionLossStreak > maxSessionLossStreak) {
        maxSessionLossStreak = curSessionLossStreak;
      }
      if (curSessionLossStreak === 3) {
        sessionLossStreaks3Plus += 1;
      }
    } else if (g.result === 'win') {
      curWinStreak += 1;
      curLossStreak = 0;
      curSessionLossStreak = 0;
      if (curWinStreak > maxWinStreak) maxWinStreak = curWinStreak;
    } else {
      curWinStreak = 0;
      curLossStreak = 0;
      curSessionLossStreak = 0;
    }

    if (g.playerRating > 0) {
      const point = {
        index: i + 1,
        rating: g.playerRating,
        date: g.endTime,
        timeClass: g.timeClass,
        result: g.result,
      };
      ratingTrendRaw.push(point);
      ratingTrendBySpeedRaw[g.timeClass].push(point);
    }

    const dt = new Date(g.endTime * 1000);
    const hour = dt.getHours();
    hourBuckets[hour].games += 1;
    hourBuckets[hour].points += pts;

    // Map JS Sunday(0)..Saturday(6) -> Monday(0)..Sunday(6)
    const weekdayIdx = (dt.getDay() + 6) % 7;
    const wb = weekdayBuckets[weekdayIdx];
    wb.games += 1;
    wb.points += pts;
    if (g.result === 'win') wb.wins += 1;
    else if (g.result === 'draw') wb.draws += 1;
    else wb.losses += 1;
  }

  const downsampleSeries = <T,>(arr: T[], maxLen: number): T[] => {
    if (arr.length <= maxLen) return arr;
    const out: T[] = [];
    for (let k = 0; k < maxLen; k++) {
      const idx = Math.round((k / (maxLen - 1)) * (arr.length - 1));
      out.push(arr[idx]);
    }
    return out;
  };

  // Downsample ratingTrend to at most 240 points for crisp SVG rendering on huge histories
  const ratingTrend = downsampleSeries(ratingTrendRaw, 240);
  const ratingTrendBySpeed: PsychologicalMetrics['ratingTrendBySpeed'] = {
    bullet: downsampleSeries(ratingTrendBySpeedRaw.bullet, 180),
    blitz: downsampleSeries(ratingTrendBySpeedRaw.blitz, 180),
    rapid: downsampleSeries(ratingTrendBySpeedRaw.rapid, 180),
    classical: downsampleSeries(ratingTrendBySpeedRaw.classical, 180),
  };

  let currentStreak: PsychologicalMetrics['currentStreak'] = null;
  if (chronological.length > 0) {
    const lastRes: GameResult = chronological[chronological.length - 1].result;
    let count = 0;
    for (let i = chronological.length - 1; i >= 0; i--) {
      if (chronological[i].result === lastRes) count += 1;
      else break;
    }
    currentStreak = { type: lastRes, count };
  }

  const calcHhi = (map: Map<string, number>, count: number) => {
    if (count === 0) return 0.5;
    let hhi = 0;
    for (const v of map.values()) {
      const share = v / count;
      hhi += share * share;
    }
    return hhi;
  };

  const wHhi = calcHhi(firstMoveWhite, whiteGames);
  const bHhi = calcHhi(firstMoveBlack, blackGames);
  const avgHhi = (wHhi + bHhi) / 2;
  const predictabilityScore = Math.min(99, Math.max(12, Math.round(avgHhi * 100)));
  const predictabilityLabel: PsychologicalMetrics['predictabilityLabel'] =
    predictabilityScore >= 62
      ? 'Muy previsible'
      : predictabilityScore >= 36
      ? 'Moderado'
      : 'Versátil';

  const baseWinRate = total > 0 ? (totalPoints / total) * 100 : 0;

  const scope: PsychologicalMetrics['tiltDetails']['scope'] =
    sessionPostLoss.games >= 5
      ? 'session'
      : allPostLoss.games >= 5
      ? 'all'
      : 'insufficient';

  const activePostLoss = scope === 'session' ? sessionPostLoss : allPostLoss;
  const activeBaseline = scope === 'session' ? nonSessionPostLoss : nonAllPostLoss;

  const baselineNoPriorLossRate =
    activeBaseline.games >= 3
      ? (activeBaseline.points / activeBaseline.games) * 100
      : baseWinRate;

  const postLossScoreRate =
    activePostLoss.games > 0
      ? (activePostLoss.points / activePostLoss.games) * 100
      : null;

  const postLossWinRate = scope === 'insufficient' ? null : postLossScoreRate;
  const deltaPct =
    scope !== 'insufficient' && postLossScoreRate !== null
      ? postLossScoreRate - baselineNoPriorLossRate
      : null;
  const backToBackLossRate =
    activePostLoss.games > 0
      ? (activePostLoss.losses / activePostLoss.games) * 100
      : null;

  let tiltRisk: PsychologicalMetrics['tiltRisk'] = 'Bajo';
  if (scope === 'insufficient') {
    if (maxSessionLossStreak >= 5) tiltRisk = 'Moderado';
  } else if (deltaPct !== null && backToBackLossRate !== null) {
    const drop = -deltaPct; // positive = worsens after losing
    if (drop <= 0.5 && sessionLossStreaks3Plus <= 1) {
      tiltRisk = 'Bajo';
    } else if (
      (drop >= 8 && activePostLoss.games >= 6) ||
      (drop >= 5 && backToBackLossRate >= 58 && activePostLoss.games >= 6) ||
      (sessionLossStreaks3Plus >= 2 && drop >= 4)
    ) {
      tiltRisk = 'Alto';
    } else if (
      drop >= 3.5 ||
      (drop >= 1.5 && backToBackLossRate >= 54 && activePostLoss.games >= 6) ||
      (sessionLossStreaks3Plus >= 2 && drop >= 1)
    ) {
      tiltRisk = 'Moderado';
    }
  }

  const totalLosses = checkmateLosses + resignLosses + timeoutLosses;
  const clockTroubleRate =
    clocksAnalyzedCount > 0
      ? (lowClockGamesCount / clocksAnalyzedCount) * 100
      : totalLosses > 0
      ? (timeoutLosses / totalLosses) * 100
      : 0;

  return {
    predictabilityScore,
    predictabilityLabel,
    tiltRisk,
    postLossWinRate,
    baseWinRate,
    maxLossStreak,
    tiltDetails: {
      scope,
      postLossGames: activePostLoss.games,
      postLossWins: activePostLoss.wins,
      postLossDraws: activePostLoss.draws,
      postLossLosses: activePostLoss.losses,
      postLossScoreRate,
      baselineNoPriorLossRate,
      deltaPct,
      backToBackLossRate,
      sessionLossStreaks3Plus,
      maxSessionLossStreak,
    },
    maxWinStreak,
    currentStreak,
    clockTroubleRate,
    timeoutLosses,
    timeoutWins,
    lowClockGamesCount,
    clocksAnalyzedCount,
    avgMovesPerGame: total > 0 ? Math.round(totalMoves / total) : 0,
    whiteScoreRate: whiteGames > 0 ? ((whiteWins + whiteDraws * 0.5) / whiteGames) * 100 : 0,
    blackScoreRate: blackGames > 0 ? ((blackWins + blackDraws * 0.5) / blackGames) * 100 : 0,
    whiteGames,
    blackGames,
    terminationBreakdown: {
      checkmateWins,
      checkmateLosses,
      resignWins,
      resignLosses,
      timeoutWins,
      timeoutLosses,
      draws,
    },
    ratingTrend,
    ratingTrendBySpeed,
    hourlyActivity: hourBuckets.map((b) => ({
      hour: b.hour,
      games: b.games,
      scoreRate: b.games > 0 ? (b.points / b.games) * 100 : 0,
    })),
    weekdayActivity: weekdayBuckets.map((b) => ({
      day: b.day,
      label: b.label,
      fullLabel: b.fullLabel,
      games: b.games,
      wins: b.wins,
      draws: b.draws,
      losses: b.losses,
      scoreRate: b.games > 0 ? (b.points / b.games) * 100 : 0,
    })),
  };
}
