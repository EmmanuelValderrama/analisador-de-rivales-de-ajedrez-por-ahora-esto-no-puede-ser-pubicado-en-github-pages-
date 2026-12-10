import type { NormalizedGame, TimeClass } from '../types/chess';
import { fastReplayMaterial } from './chessAnalytics';
import { translateOpeningName } from './ecoNamesEs';

export interface OpeningTheoryExitStat {
  eco: string;
  name: string;
  games: number;
  avgExitMove: number;
}

export interface TimeManagementSpeedStats {
  speed: TimeClass;
  totalGames: number;
  clockGames: number;
  clockCoveragePct: number;
  avgTheoryExitMove: number;
  lowClockRatePct: number;
  lowClockGamesCount: number;
  avgLowClockEntryMove: number | null;
  normalClockErrorRatePct: number;
  lowClockErrorRatePct: number;
  errorMultiplier: number;
  timeoutLosses: number;
  timeoutWins: number;
  instantOutOfTheoryPct: number;
  instantAfterOppThinkPct: number;
  errorsUnder5sPct: number;
  phaseClockPct: {
    opening: number;
    middlegame: number;
    endgame: number;
  };
  avgEndgameEntryClockSec: number | null;
  openingsWhite: OpeningTheoryExitStat[];
  openingsBlack: OpeningTheoryExitStat[];
}

export interface TimeManagementReport {
  bySpeed: Record<TimeClass, TimeManagementSpeedStats | null>;
  availableSpeeds: TimeClass[];
}

const PIECE_VALUES: Record<string, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

function parseTimeControl(tc: string): { initialSec: number; incrementSec: number } | null {
  const m = tc.trim().match(/^(\d+)(?:\+(\d+))?$/);
  if (!m) return null;
  const initialSec = Number(m[1]);
  const incrementSec = m[2] ? Number(m[2]) : 0;
  if (!Number.isFinite(initialSec) || initialSec <= 0) return null;
  return { initialSec, incrementSec };
}

function parseClockComments(pgn: string): number[] {
  const clocks: number[] = [];
  const regex = /\[%clk\s+(\d+):(\d+):(\d+(?:\.\d+)?)\]/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(pgn)) !== null) {
    clocks.push(Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]));
  }
  return clocks;
}

function extractSanTokens(pgn: string): string[] {
  if (!pgn) return [];
  let body = pgn;
  if (body.charCodeAt(0) === 91 /* '[' */) {
    const dblLf = body.indexOf('\n\n');
    const dblCrLf = body.indexOf('\r\n\r\n');
    if (dblLf !== -1) body = body.slice(dblLf + 2);
    else if (dblCrLf !== -1) body = body.slice(dblCrLf + 4);
    else {
      const lastBracket = body.lastIndexOf(']');
      if (lastBracket !== -1) body = body.slice(lastBracket + 1);
    }
  }

  if (!body.includes('{') && !body.includes('(') && !body.includes('.') && !body.includes('$')) {
    const trimmed = body.trim();
    if (!trimmed) return [];
    const tokens = trimmed.split(/\s+/);
    const last = tokens[tokens.length - 1];
    if (last === '1-0' || last === '0-1' || last === '1/2-1/2' || last === '*') {
      tokens.pop();
    }
    return tokens;
  }

  const cleaned = body
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\$\d+/g, ' ')
    .replace(/\d+\.+/g, ' ')
    .replace(/1-0|0-1|1\/2-1\/2|\*/g, ' ')
    .trim();

  if (!cleaned) return [];
  return cleaned.split(/\s+/).filter(Boolean);
}

interface AnalyzedGameTimeRecord {
  speed: Exclude<TimeClass, 'all'>;
  playerColor: 'white' | 'black';
  eco: string;
  openingName: string;
  hasClockData: boolean;
  timeoutLoss: boolean;
  timeoutWin: boolean;
  theoryExitMove: number;
  hitLowClock: boolean;
  lowClockEntryMove: number | null;
  openingTimeSec: number;
  middlegameTimeSec: number;
  endgameTimeSec: number;
  endgameEntryClockSec: number | null;
  outOfTheoryMoves: number;
  instantOutOfTheoryMoves: number;
  oppLongThinkOpportunities: number;
  instantAfterOppThinkMoves: number;
  normalClockMoves: number;
  normalClockErrors: number;
  lowClockMoves: number;
  lowClockErrors: number;
  totalErrors: number;
  errorsUnder5s: number;
}

function analyzeSingleGameTime(game: NormalizedGame): AnalyzedGameTimeRecord {
  const base: AnalyzedGameTimeRecord = {
    speed: game.timeClass,
    playerColor: game.playerColor,
    eco: game.eco || '?',
    openingName: translateOpeningName(game.openingName).split(':')[0].split(',')[0].trim(),
    hasClockData: false,
    timeoutLoss: game.result === 'loss' && game.termination === 'timeout',
    timeoutWin: game.result === 'win' && game.termination === 'timeout',
    theoryExitMove: 6,
    hitLowClock: false,
    lowClockEntryMove: null,
    openingTimeSec: 0,
    middlegameTimeSec: 0,
    endgameTimeSec: 0,
    endgameEntryClockSec: null,
    outOfTheoryMoves: 0,
    instantOutOfTheoryMoves: 0,
    oppLongThinkOpportunities: 0,
    instantAfterOppThinkMoves: 0,
    normalClockMoves: 0,
    normalClockErrors: 0,
    lowClockMoves: 0,
    lowClockErrors: 0,
    totalErrors: 0,
    errorsUnder5s: 0,
  };

  let clockValues: number[] = [];
  if (Array.isArray(game.clocks) && game.clocks.length > 0) {
    clockValues = game.clocks.map((cs) => cs / 100);
  } else if (game.pgn.includes('[%clk')) {
    clockValues = parseClockComments(game.pgn);
  }

  const tc = parseTimeControl(game.timeControl);
  const tokens = extractSanTokens(game.pgn);
  if (clockValues.length < 4 || !tc || tokens.length < 4) {
    return base;
  }

  base.hasClockData = true;
  let wMat = 39;
  let bMat = 39;
  let wNonPawn = 31;
  let bNonPawn = 31;
  let wQueens = 1;
  let bQueens = 1;

  // Replay moves to track material balance after each ply and endgame entry ply
  const balanceAfterPly: number[] = [0]; // index 0 = start (white - black)
  const isMateAfterPly: boolean[] = [false];
  let endgameStartPly: number | null = null;

  const limitPlies = Math.min(tokens.length, clockValues.length);
  fastReplayMaterial(tokens, limitPlies, (i, captured, promotion, isMate) => {
    const isWhite = i % 2 === 0;
    if (captured) {
      const capVal = PIECE_VALUES[captured] ?? 0;
      if (isWhite) {
        bMat -= capVal;
        if (captured !== 'p') bNonPawn -= capVal;
        if (captured === 'q') bQueens = Math.max(0, bQueens - 1);
      } else {
        wMat -= capVal;
        if (captured !== 'p') wNonPawn -= capVal;
        if (captured === 'q') wQueens = Math.max(0, wQueens - 1);
      }
    }
    if (promotion) {
      const promoVal = PIECE_VALUES[promotion] ?? 0;
      if (isWhite) {
        wMat += promoVal - 1;
        wNonPawn += promoVal;
        if (promotion === 'q') wQueens++;
      } else {
        bMat += promoVal - 1;
        bNonPawn += promoVal;
        if (promotion === 'q') bQueens++;
      }
    }

    balanceAfterPly.push(wMat - bMat);
    isMateAfterPly.push(isMate);

    if (
      endgameStartPly === null &&
      ((wQueens === 0 && bQueens === 0 && wNonPawn <= 13 && bNonPawn <= 13) ||
        (wQueens <= 1 && bQueens <= 1 && wNonPawn <= 12 && bNonPawn <= 12))
    ) {
      endgameStartPly = i + 1;
    }
  });

  const playedPlies = balanceAfterPly.length - 1;
  if (playedPlies < 4) {
    base.hasClockData = false;
    return base;
  }

  const playerParity = game.playerColor === 'white' ? 0 : 1;
  const thinkThresholdSec = Math.min(8, Math.max(3, tc.initialSec * 0.03));

  let prevPlayerClock = tc.initialSec;
  let prevOppClock = tc.initialSec;
  let lastOppSpentSec = 0;

  let theoryExitMove: number | null = null;
  let maxPlayerMoveNum = 1;

  for (let i = 0; i < playedPlies; i++) {
    const ply = i + 1;
    const moveNum = Math.ceil(ply / 2);
    const currClock = clockValues[i];
    if (typeof currClock !== 'number' || Number.isNaN(currClock)) continue;

    if (i % 2 !== playerParity) {
      // Opponent move
      const oppSpent =
        ply <= 2
          ? Math.max(0, tc.initialSec - currClock)
          : Math.max(0, prevOppClock + tc.incrementSec - currClock);
      lastOppSpentSec = Math.min(tc.initialSec, oppSpent);
      prevOppClock = currClock;
      continue;
    }

    // Player move
    maxPlayerMoveNum = moveNum;
    const spent =
      ply <= 2
        ? Math.max(0, tc.initialSec - currClock)
        : Math.max(0, prevPlayerClock + tc.incrementSec - currClock);
    const clampedSpent = Math.min(tc.initialSec, spent);
    prevPlayerClock = currClock;

    // 1. Theory exit detection: first move where player pauses to think
    if (theoryExitMove === null) {
      if (clampedSpent >= thinkThresholdSec || moveNum >= 14) {
        theoryExitMove = moveNum;
      }
    }

    // 2. Clock phase time accumulation
    if (endgameStartPly !== null && ply >= endgameStartPly) {
      base.endgameTimeSec += clampedSpent;
      if (base.endgameEntryClockSec === null) {
        base.endgameEntryClockSec = currClock;
      }
    } else if (moveNum <= 10) {
      base.openingTimeSec += clampedSpent;
    } else {
      base.middlegameTimeSec += clampedSpent;
    }

    // 3. Low clock (< 30s) tracking
    const isLowClock = currClock < 30;
    if (isLowClock && !base.hitLowClock) {
      base.hitLowClock = true;
      base.lowClockEntryMove = moveNum;
    }

    // 4. Out-of-theory impulsivity & opponent-think responses
    const isOutOfTheory = theoryExitMove !== null && moveNum >= theoryExitMove;
    if (isOutOfTheory) {
      base.outOfTheoryMoves += 1;
      if (clampedSpent < 2) {
        base.instantOutOfTheoryMoves += 1;
      }
    }

    if (ply > 2 && lastOppSpentSec >= 10) {
      base.oppLongThinkOpportunities += 1;
      if (clampedSpent < 2) {
        base.instantAfterOppThinkMoves += 1;
      }
    }

    // 5. Real tactical error detection (2-ply material drop >= 2 pawns or mate allowed on next ply)
    let isError = false;
    if (moveNum >= 5) {
      const sign = game.playerColor === 'white' ? 1 : -1;
      const balBefore = balanceAfterPly[i] * sign;
      const nextOppMate = i + 2 <= playedPlies && isMateAfterPly[i + 2];
      const settleIdx = Math.min(playedPlies, i + 3);
      const balAfterExchange = balanceAfterPly[settleIdx] * sign;
      if (nextOppMate || balAfterExchange <= balBefore - 2) {
        isError = true;
      }
    }

    if (isLowClock) {
      base.lowClockMoves += 1;
      if (isError) base.lowClockErrors += 1;
    } else {
      base.normalClockMoves += 1;
      if (isError) base.normalClockErrors += 1;
    }

    if (isError) {
      base.totalErrors += 1;
      if (clampedSpent < 5) {
        base.errorsUnder5s += 1;
      }
    }
  }

  base.theoryExitMove = theoryExitMove ?? Math.min(10, maxPlayerMoveNum);
  return base;
}

function aggregateSpeedStats(
  speed: TimeClass,
  allRecords: AnalyzedGameTimeRecord[]
): TimeManagementSpeedStats | null {
  const subset = speed === 'all' ? allRecords : allRecords.filter((r) => r.speed === speed);
  if (subset.length === 0) return null;

  const clockSubset = subset.filter((r) => r.hasClockData);
  const totalGames = subset.length;
  const clockGames = clockSubset.length;
  const clockCoveragePct = totalGames > 0 ? Math.round((clockGames / totalGames) * 100) : 0;

  let theoryExitSum = 0;
  let lowClockGamesCount = 0;
  let lowClockEntrySum = 0;
  let lowClockEntryCount = 0;

  let normalClockMoves = 0;
  let normalClockErrors = 0;
  let lowClockMoves = 0;
  let lowClockErrors = 0;

  let timeoutLosses = 0;
  let timeoutWins = 0;

  let outOfTheoryMoves = 0;
  let instantOutOfTheoryMoves = 0;
  let oppLongThinkOpportunities = 0;
  let instantAfterOppThinkMoves = 0;

  let totalErrors = 0;
  let errorsUnder5s = 0;

  let openingTimeSec = 0;
  let middlegameTimeSec = 0;
  let endgameTimeSec = 0;
  let endgameClockSum = 0;
  let endgameClockCount = 0;

  const whiteOpenings = new Map<string, { eco: string; name: string; games: number; exitSum: number }>();
  const blackOpenings = new Map<string, { eco: string; name: string; games: number; exitSum: number }>();

  for (const r of subset) {
    if (r.timeoutLoss) timeoutLosses++;
    if (r.timeoutWin) timeoutWins++;
  }

  for (const r of clockSubset) {
    theoryExitSum += r.theoryExitMove;
    if (r.hitLowClock) {
      lowClockGamesCount++;
      if (r.lowClockEntryMove !== null) {
        lowClockEntrySum += r.lowClockEntryMove;
        lowClockEntryCount++;
      }
    }

    normalClockMoves += r.normalClockMoves;
    normalClockErrors += r.normalClockErrors;
    lowClockMoves += r.lowClockMoves;
    lowClockErrors += r.lowClockErrors;

    outOfTheoryMoves += r.outOfTheoryMoves;
    instantOutOfTheoryMoves += r.instantOutOfTheoryMoves;
    oppLongThinkOpportunities += r.oppLongThinkOpportunities;
    instantAfterOppThinkMoves += r.instantAfterOppThinkMoves;

    totalErrors += r.totalErrors;
    errorsUnder5s += r.errorsUnder5s;

    openingTimeSec += r.openingTimeSec;
    middlegameTimeSec += r.middlegameTimeSec;
    endgameTimeSec += r.endgameTimeSec;
    if (r.endgameEntryClockSec !== null) {
      endgameClockSum += r.endgameEntryClockSec;
      endgameClockCount++;
    }

    const opMap = r.playerColor === 'white' ? whiteOpenings : blackOpenings;
    const opKey = `${r.eco}::${r.openingName}`;
    let entry = opMap.get(opKey);
    if (!entry) {
      entry = { eco: r.eco, name: r.openingName, games: 0, exitSum: 0 };
      opMap.set(opKey, entry);
    }
    entry.games++;
    entry.exitSum += r.theoryExitMove;
  }

  const totalPhaseSec = openingTimeSec + middlegameTimeSec + endgameTimeSec;
  let opPct = 0;
  let midPct = 0;
  let endPct = 0;
  if (totalPhaseSec > 0) {
    opPct = Math.round((openingTimeSec / totalPhaseSec) * 100);
    midPct = Math.round((middlegameTimeSec / totalPhaseSec) * 100);
    endPct = Math.max(0, 100 - opPct - midPct);
  }

  const normalRate = normalClockMoves > 0 ? (normalClockErrors / normalClockMoves) * 100 : 0;
  const lowRate = lowClockMoves > 0 ? (lowClockErrors / lowClockMoves) * 100 : 0;
  const multiplier =
    normalRate > 0.2 ? Number((lowRate / normalRate).toFixed(1)) : lowRate > 0 ? 1.5 : 1.0;

  const formatOpenings = (m: Map<string, { eco: string; name: string; games: number; exitSum: number }>) =>
    Array.from(m.values())
      .map((v) => ({
        eco: v.eco,
        name: v.name,
        games: v.games,
        avgExitMove: Math.round(v.exitSum / v.games),
      }))
      .sort((a, b) => b.games - a.games || a.avgExitMove - b.avgExitMove);

  return {
    speed,
    totalGames,
    clockGames,
    clockCoveragePct,
    avgTheoryExitMove: clockGames > 0 ? Number((theoryExitSum / clockGames).toFixed(1)) : 0,
    lowClockRatePct: clockGames > 0 ? Math.round((lowClockGamesCount / clockGames) * 100) : 0,
    lowClockGamesCount,
    avgLowClockEntryMove:
      lowClockEntryCount > 0 ? Math.round(lowClockEntrySum / lowClockEntryCount) : null,
    normalClockErrorRatePct: Number(normalRate.toFixed(1)),
    lowClockErrorRatePct: Number(lowRate.toFixed(1)),
    errorMultiplier: multiplier,
    timeoutLosses,
    timeoutWins,
    instantOutOfTheoryPct:
      outOfTheoryMoves > 0 ? Math.round((instantOutOfTheoryMoves / outOfTheoryMoves) * 100) : 0,
    instantAfterOppThinkPct:
      oppLongThinkOpportunities > 0
        ? Math.round((instantAfterOppThinkMoves / oppLongThinkOpportunities) * 100)
        : 0,
    errorsUnder5sPct: totalErrors > 0 ? Math.round((errorsUnder5s / totalErrors) * 100) : 0,
    phaseClockPct: {
      opening: opPct,
      middlegame: midPct,
      endgame: endPct,
    },
    avgEndgameEntryClockSec:
      endgameClockCount > 0 ? Math.round(endgameClockSum / endgameClockCount) : null,
    openingsWhite: formatOpenings(whiteOpenings),
    openingsBlack: formatOpenings(blackOpenings),
  };
}

export function buildTimeManagementReport(records: AnalyzedGameTimeRecord[]): TimeManagementReport {
  const speeds: TimeClass[] = ['all', 'bullet', 'blitz', 'rapid', 'classical'];
  const bySpeed: Record<TimeClass, TimeManagementSpeedStats | null> = {
    all: null,
    bullet: null,
    blitz: null,
    rapid: null,
    classical: null,
  };
  const availableSpeeds: TimeClass[] = [];

  for (const sp of speeds) {
    const stats = aggregateSpeedStats(sp, records);
    bySpeed[sp] = stats;
    if (stats && stats.clockGames > 0) {
      availableSpeeds.push(sp);
    }
  }

  return { bySpeed, availableSpeeds };
}

export async function analyzeTimeManagementChunked(
  games: NormalizedGame[],
  onPartial?: (report: TimeManagementReport) => void,
  shouldCancel?: () => boolean
): Promise<TimeManagementReport> {
  const records: AnalyzedGameTimeRecord[] = [];
  const total = games.length;
  let i = 0;
  let lastReportAt = 0;

  while (i < total) {
    if (shouldCancel?.()) break;
    const sliceStart = performance.now();

    while (i < total) {
      records.push(analyzeSingleGameTime(games[i]));
      i += 1;
      if ((i & 15) === 0 && performance.now() - sliceStart >= 12) {
        break;
      }
    }

    const now = performance.now();
    if (onPartial && (i === total || lastReportAt === 0 || now - lastReportAt >= 500)) {
      lastReportAt = now;
      onPartial(buildTimeManagementReport(records));
    }

    if (i < total && !shouldCancel?.()) {
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  return buildTimeManagementReport(records);
}
