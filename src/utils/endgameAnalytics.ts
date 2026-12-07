import { Chess } from 'chess.js';
import type { GameResult, NormalizedGame } from '../types/chess';
import { translateOpeningName } from './ecoNamesEs';

export type EndgameCategoryId =
  | 'rook'
  | 'pawn'
  | 'minor'
  | 'rook_minor'
  | 'queen'
  | 'heavy'
  | 'imbalanced';

export interface EndgameCategoryMeta {
  id: EndgameCategoryId;
  label: string;
  shortDesc: string;
}

export const ENDGAME_CATEGORIES: Record<EndgameCategoryId, EndgameCategoryMeta> = {
  rook: {
    id: 'rook',
    label: 'Final de Torres',
    shortDesc: 'Solo torres y peones',
  },
  pawn: {
    id: 'pawn',
    label: 'Final de Peones',
    shortDesc: 'Solo reyes y peones',
  },
  minor: {
    id: 'minor',
    label: 'Piezas Menores',
    shortDesc: 'Alfiles y/o caballos sin torres ni damas',
  },
  rook_minor: {
    id: 'rook_minor',
    label: 'Torre + Pieza Menor',
    shortDesc: 'Torres acompañadas de alfil o caballo',
  },
  queen: {
    id: 'queen',
    label: 'Final de Damas',
    shortDesc: 'Dama con peones o pieza menor',
  },
  heavy: {
    id: 'heavy',
    label: 'Final Pesado (Dama + Torre)',
    shortDesc: 'Dama y torre por bando con material reducido',
  },
  imbalanced: {
    id: 'imbalanced',
    label: 'Final Asimétrico',
    shortDesc: 'Material desigual (ej. Dama vs Torres o Torre vs Piezas)',
  },
};

export interface EndgameGameRecord {
  game: NormalizedGame;
  category: EndgameCategoryId;
  entryPly: number;
  entryMoveNumber: number;
  totalMoves: number;
  endgameMoves: number;
  materialLabel: string;
  reachedPawnEndgame: boolean;
  lowClockInEndgame: boolean;
  openingEs: string;
}

export interface EndgameCategoryStat {
  id: EndgameCategoryId;
  label: string;
  shortDesc: string;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  scoreRate: number;
  avgEndgameMoves: number;
}

export interface EndgameSummaryReport {
  totalGamesAnalyzed: number;
  endgameGamesCount: number;
  endgameRate: number;
  wins: number;
  draws: number;
  losses: number;
  scoreRate: number;
  whiteCount: number;
  whiteScoreRate: number;
  blackCount: number;
  blackScoreRate: number;
  avgEntryMove: number;
  avgEndgameMoves: number;
  lowClockCount: number;
  lowClockScoreRate: number | null;
  normalClockCount: number;
  normalClockScoreRate: number | null;
  pawnSimplificationsCount: number;
  pawnSimplificationsScoreRate: number | null;
  checkmateWinsInEndgame: number;
  checkmateLossesInEndgame: number;
  timeoutWinsInEndgame: number;
  timeoutLossesInEndgame: number;
  categories: EndgameCategoryStat[];
  records: EndgameGameRecord[];
}

interface MaterialCounts {
  wQ: number;
  wR: number;
  wB: number;
  wN: number;
  bQ: number;
  bR: number;
  bB: number;
  bN: number;
}

function readMaterialFromBoard(chess: Chess): MaterialCounts {
  const counts: MaterialCounts = {
    wQ: 0,
    wR: 0,
    wB: 0,
    wN: 0,
    bQ: 0,
    bR: 0,
    bB: 0,
    bN: 0,
  };
  const board = chess.board();
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sq = board[r][c];
      if (!sq || sq.type === 'k' || sq.type === 'p') continue;
      if (sq.color === 'w') {
        if (sq.type === 'q') counts.wQ++;
        else if (sq.type === 'r') counts.wR++;
        else if (sq.type === 'b') counts.wB++;
        else if (sq.type === 'n') counts.wN++;
      } else {
        if (sq.type === 'q') counts.bQ++;
        else if (sq.type === 'r') counts.bR++;
        else if (sq.type === 'b') counts.bB++;
        else if (sq.type === 'n') counts.bN++;
      }
    }
  }
  return counts;
}

function isEndgameMaterial(m: MaterialCounts): boolean {
  const wM = m.wB + m.wN;
  const bM = m.bB + m.bN;
  const wPts = m.wQ * 9 + m.wR * 5 + wM * 3;
  const bPts = m.bQ * 9 + m.bR * 5 + bM * 3;

  // Queenless endgames (max ~R+R+minor per side)
  if (m.wQ === 0 && m.bQ === 0 && wPts <= 13 && bPts <= 13) {
    return true;
  }

  // Heavy / Queen endgames with reduced material
  if (m.wQ <= 1 && m.bQ <= 1) {
    if (wPts <= 12 && bPts <= 12) return true;
    // Q+R vs Q+R (14 vs 14, no minors)
    if (m.wR <= 1 && m.bR <= 1 && wM === 0 && bM === 0 && wPts <= 14 && bPts <= 14) {
      return true;
    }
  }

  return false;
}

function classifyEndgame(m: MaterialCounts): EndgameCategoryId {
  const totalQ = m.wQ + m.bQ;
  const totalR = m.wR + m.bR;
  const totalM = m.wB + m.wN + m.bB + m.bN;

  if (totalQ === 0 && totalR === 0 && totalM === 0) return 'pawn';
  if (totalQ === 0 && totalR > 0 && totalM === 0) return 'rook';
  if (totalQ === 0 && totalR === 0 && totalM > 0) return 'minor';

  if (totalQ === 0 && totalR > 0 && totalM > 0) {
    // Check if one side has rook and the other only minors
    if ((m.wR > 0 && m.bR === 0 && m.bB + m.bN > 0) || (m.bR > 0 && m.wR === 0 && m.wB + m.wN > 0)) {
      return 'imbalanced';
    }
    return 'rook_minor';
  }

  // Queens present
  if (m.wQ !== m.bQ) return 'imbalanced';
  if (totalQ > 0 && totalR === 0) return 'queen';
  return 'heavy';
}

function formatSidePieces(q: number, r: number, b: number, n: number): string {
  const parts: string[] = [];
  for (let i = 0; i < q; i++) parts.push('D');
  for (let i = 0; i < r; i++) parts.push('T');
  for (let i = 0; i < b; i++) parts.push('A');
  for (let i = 0; i < n; i++) parts.push('C');
  return parts.length > 0 ? parts.join('+') : 'Rey+Peones';
}

function formatMaterialLabel(m: MaterialCounts): string {
  if (m.wQ + m.wR + m.wB + m.wN + m.bQ + m.bR + m.bB + m.bN === 0) {
    return 'Reyes y Peones';
  }
  const wStr = formatSidePieces(m.wQ, m.wR, m.wB, m.wN);
  const bStr = formatSidePieces(m.bQ, m.bR, m.bB, m.bN);
  return `${wStr} vs ${bStr}`;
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
  const cleaned = pgn
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\$\d+/g, ' ')
    .replace(/\d+\.+/g, ' ')
    .replace(/1-0|0-1|1\/2-1\/2|\*/g, ' ')
    .trim();

  if (!cleaned) return [];
  return cleaned.split(/\s+/).filter(Boolean);
}

function analyzeSingleGameEndgame(game: NormalizedGame): EndgameGameRecord | null {
  const tokens = extractSanTokens(game.pgn);
  if (tokens.length < 10) return null;

  const chess = new Chess();
  let entryPly: number | null = null;
  let entryMaterial: MaterialCounts | null = null;
  let reachedPawnEndgame = false;

  for (let i = 0; i < tokens.length; i++) {
    let res;
    try {
      res = chess.move(tokens[i]);
    } catch {
      break;
    }
    if (!res) break;

    if (res.captured || res.promotion || entryPly !== null) {
      const m = readMaterialFromBoard(chess);
      if (entryPly === null) {
        if (isEndgameMaterial(m)) {
          entryPly = i + 1;
          entryMaterial = m;
          if (classifyEndgame(m) === 'pawn') {
            reachedPawnEndgame = true;
          }
        }
      } else if (!reachedPawnEndgame && res.captured) {
        if (classifyEndgame(m) === 'pawn') {
          reachedPawnEndgame = true;
        }
      }
    }
  }

  if (entryPly === null || !entryMaterial) return null;

  const totalPlies = tokens.length;
  const pliesInEndgame = totalPlies - entryPly + 1;
  // Require meaningful endgame play (at least 4 plies or decisive endgame finish)
  if (pliesInEndgame < 4 && game.termination !== 'checkmate' && game.result !== 'draw') {
    return null;
  }

  let clockValues: number[] = [];
  if (Array.isArray(game.clocks) && game.clocks.length > 0) {
    clockValues = game.clocks.map((cs) => cs / 100);
  } else if (game.pgn.includes('[%clk')) {
    clockValues = parseClockComments(game.pgn);
  }

  let lowClockInEndgame = false;
  if (clockValues.length > 0) {
    const playerParity = game.playerColor === 'white' ? 0 : 1;
    for (let idx = Math.max(0, entryPly - 1); idx < clockValues.length; idx++) {
      if (idx % 2 !== playerParity) continue;
      const sec = clockValues[idx];
      if (typeof sec === 'number' && !Number.isNaN(sec) && sec <= 15) {
        lowClockInEndgame = true;
        break;
      }
    }
  }

  return {
    game,
    category: classifyEndgame(entryMaterial),
    entryPly,
    entryMoveNumber: Math.ceil(entryPly / 2),
    totalMoves: Math.ceil(totalPlies / 2),
    endgameMoves: Math.max(1, Math.ceil(pliesInEndgame / 2)),
    materialLabel: formatMaterialLabel(entryMaterial),
    reachedPawnEndgame,
    lowClockInEndgame,
    openingEs: translateOpeningName(game.openingName).split(':')[0].split(',')[0].trim(),
  };
}

export function buildEndgameSummaryReport(
  records: EndgameGameRecord[],
  totalGamesAnalyzed: number
): EndgameSummaryReport {
  let wins = 0;
  let draws = 0;
  let losses = 0;

  let whiteCount = 0;
  let whitePts = 0;
  let blackCount = 0;
  let blackPts = 0;

  let entryMoveSum = 0;
  let endgameMovesSum = 0;

  let lowClockCount = 0;
  let lowClockPts = 0;
  let normalClockCount = 0;
  let normalClockPts = 0;

  let pawnSimplificationsCount = 0;
  let pawnSimplificationsPts = 0;

  let checkmateWinsInEndgame = 0;
  let checkmateLossesInEndgame = 0;
  let timeoutWinsInEndgame = 0;
  let timeoutLossesInEndgame = 0;

  const catBuckets = new Map<
    EndgameCategoryId,
    { games: number; wins: number; draws: number; losses: number; movesSum: number }
  >();

  const ptsOf = (r: GameResult) => (r === 'win' ? 1 : r === 'draw' ? 0.5 : 0);

  for (const rec of records) {
    const { game } = rec;
    const pts = ptsOf(game.result);

    if (game.result === 'win') wins++;
    else if (game.result === 'draw') draws++;
    else losses++;

    if (game.playerColor === 'white') {
      whiteCount++;
      whitePts += pts;
    } else {
      blackCount++;
      blackPts += pts;
    }

    entryMoveSum += rec.entryMoveNumber;
    endgameMovesSum += rec.endgameMoves;

    const hasClocks =
      (Array.isArray(game.clocks) && game.clocks.length > 0) || game.pgn.includes('[%clk');
    if (hasClocks) {
      if (rec.lowClockInEndgame) {
        lowClockCount++;
        lowClockPts += pts;
      } else {
        normalClockCount++;
        normalClockPts += pts;
      }
    }

    if (rec.reachedPawnEndgame) {
      pawnSimplificationsCount++;
      pawnSimplificationsPts += pts;
    }

    if (game.result === 'win') {
      if (game.termination === 'checkmate') checkmateWinsInEndgame++;
      else if (game.termination === 'timeout') timeoutWinsInEndgame++;
    } else if (game.result === 'loss') {
      if (game.termination === 'checkmate') checkmateLossesInEndgame++;
      else if (game.termination === 'timeout') timeoutLossesInEndgame++;
    }

    let bucket = catBuckets.get(rec.category);
    if (!bucket) {
      bucket = { games: 0, wins: 0, draws: 0, losses: 0, movesSum: 0 };
      catBuckets.set(rec.category, bucket);
    }
    bucket.games++;
    bucket.movesSum += rec.endgameMoves;
    if (game.result === 'win') bucket.wins++;
    else if (game.result === 'draw') bucket.draws++;
    else bucket.losses++;
  }

  const count = records.length;
  const categories: EndgameCategoryStat[] = (
    Object.keys(ENDGAME_CATEGORIES) as EndgameCategoryId[]
  )
    .map((id) => {
      const b = catBuckets.get(id);
      if (!b || b.games === 0) return null;
      return {
        id,
        label: ENDGAME_CATEGORIES[id].label,
        shortDesc: ENDGAME_CATEGORIES[id].shortDesc,
        games: b.games,
        wins: b.wins,
        draws: b.draws,
        losses: b.losses,
        scoreRate: ((b.wins + 0.5 * b.draws) / b.games) * 100,
        avgEndgameMoves: Math.round(b.movesSum / b.games),
      };
    })
    .filter((x): x is EndgameCategoryStat => x !== null)
    .sort((a, b) => b.games - a.games);

  const sortedRecords = [...records].sort((a, b) => b.game.endTime - a.game.endTime);

  return {
    totalGamesAnalyzed,
    endgameGamesCount: count,
    endgameRate: totalGamesAnalyzed > 0 ? (count / totalGamesAnalyzed) * 100 : 0,
    wins,
    draws,
    losses,
    scoreRate: count > 0 ? ((wins + 0.5 * draws) / count) * 100 : 0,
    whiteCount,
    whiteScoreRate: whiteCount > 0 ? (whitePts / whiteCount) * 100 : 0,
    blackCount,
    blackScoreRate: blackCount > 0 ? (blackPts / blackCount) * 100 : 0,
    avgEntryMove: count > 0 ? Math.round(entryMoveSum / count) : 0,
    avgEndgameMoves: count > 0 ? Math.round(endgameMovesSum / count) : 0,
    lowClockCount,
    lowClockScoreRate: lowClockCount >= 2 ? (lowClockPts / lowClockCount) * 100 : null,
    normalClockCount,
    normalClockScoreRate: normalClockCount >= 2 ? (normalClockPts / normalClockCount) * 100 : null,
    pawnSimplificationsCount,
    pawnSimplificationsScoreRate:
      pawnSimplificationsCount >= 2
        ? (pawnSimplificationsPts / pawnSimplificationsCount) * 100
        : null,
    checkmateWinsInEndgame,
    checkmateLossesInEndgame,
    timeoutWinsInEndgame,
    timeoutLossesInEndgame,
    categories,
    records: sortedRecords,
  };
}

export async function analyzeEndgamesChunked(
  games: NormalizedGame[],
  onProgress?: (processed: number, total: number, partialReport: EndgameSummaryReport) => void,
  shouldCancel?: () => boolean
): Promise<EndgameSummaryReport> {
  const records: EndgameGameRecord[] = [];
  const chunkSize = 45;

  for (let i = 0; i < games.length; i += chunkSize) {
    if (shouldCancel?.()) break;
    const end = Math.min(i + chunkSize, games.length);
    for (let j = i; j < end; j++) {
      const rec = analyzeSingleGameEndgame(games[j]);
      if (rec) records.push(rec);
    }

    if (onProgress) {
      onProgress(end, games.length, buildEndgameSummaryReport(records, end));
    }

    if (end < games.length) {
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  return buildEndgameSummaryReport(records, games.length);
}
