import { Chess, type Move, type PieceSymbol } from 'chess.js';
import type { PlayerProfile, TreeMoveStat } from '../types/chess';
import { normalizeFenKey } from './chessAnalytics';

export type TwinOpeningMode = 'weighted' | 'mainline';
export type TwinStrengthMode = 'auto' | 'relaxed' | 'competitive' | 'max';

export interface TwinMoveChoice {
  from: string;
  to: string;
  san: string;
  nextFen: string;
  source: 'book' | 'engine';
  bookGames?: number;
  bookFrequency?: number;
  evalCp?: number;
}

const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 100,
  n: 320,
  b: 330,
  r: 500,
  q: 900,
  k: 20000,
};

// Piece-square tables from White's perspective (rank 8 at index 0 -> rank 1 at index 7)
const PST_PAWN = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [50, 50, 50, 50, 50, 50, 50, 50],
  [10, 10, 20, 30, 30, 20, 10, 10],
  [5, 5, 10, 27, 27, 10, 5, 5],
  [0, 0, 0, 24, 24, 0, 0, 0],
  [5, -5, -10, 0, 0, -10, -5, 5],
  [5, 10, 10, -22, -22, 10, 10, 5],
  [0, 0, 0, 0, 0, 0, 0, 0],
];

const PST_KNIGHT = [
  [-50, -40, -30, -30, -30, -30, -40, -50],
  [-40, -20, 0, 0, 0, 0, -20, -40],
  [-30, 0, 12, 16, 16, 12, 0, -30],
  [-30, 5, 16, 22, 22, 16, 5, -30],
  [-30, 0, 16, 22, 22, 16, 0, -30],
  [-30, 5, 12, 16, 16, 12, 5, -30],
  [-40, -20, 0, 5, 5, 0, -20, -40],
  [-50, -40, -30, -30, -30, -30, -40, -50],
];

const PST_BISHOP = [
  [-20, -10, -10, -10, -10, -10, -10, -20],
  [-10, 0, 0, 0, 0, 0, 0, -10],
  [-10, 0, 8, 12, 12, 8, 0, -10],
  [-10, 6, 6, 12, 12, 6, 6, -10],
  [-10, 0, 12, 12, 12, 12, 0, -10],
  [-10, 10, 10, 10, 10, 10, 10, -10],
  [-10, 6, 0, 0, 0, 0, 6, -10],
  [-20, -10, -10, -10, -10, -10, -10, -20],
];

const PST_ROOK = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [8, 14, 14, 14, 14, 14, 14, 8],
  [-5, 0, 0, 0, 0, 0, 0, -5],
  [-5, 0, 0, 0, 0, 0, 0, -5],
  [-5, 0, 0, 0, 0, 0, 0, -5],
  [-5, 0, 0, 0, 0, 0, 0, -5],
  [-5, 0, 0, 0, 0, 0, 0, -5],
  [0, 0, 0, 6, 6, 0, 0, 0],
];

const PST_QUEEN = [
  [-20, -10, -10, -5, -5, -10, -10, -20],
  [-10, 0, 0, 0, 0, 0, 0, -10],
  [-10, 0, 5, 5, 5, 5, 0, -10],
  [-5, 0, 5, 5, 5, 5, 0, -5],
  [0, 0, 5, 5, 5, 5, 0, -5],
  [-10, 5, 5, 5, 5, 5, 0, -10],
  [-10, 0, 5, 0, 0, 0, 0, -10],
  [-20, -10, -10, -5, -5, -10, -10, -20],
];

const PST_KING_MID = [
  [-30, -40, -40, -50, -50, -40, -40, -30],
  [-30, -40, -40, -50, -50, -40, -40, -30],
  [-30, -40, -40, -50, -50, -40, -40, -30],
  [-30, -40, -40, -50, -50, -40, -40, -30],
  [-20, -30, -30, -40, -40, -30, -30, -20],
  [-10, -20, -20, -20, -20, -20, -20, -10],
  [20, 20, 0, 0, 0, 0, 20, 20],
  [20, 32, 10, 0, 0, 10, 32, 20],
];

const PST_MAP: Record<PieceSymbol, number[][]> = {
  p: PST_PAWN,
  n: PST_KNIGHT,
  b: PST_BISHOP,
  r: PST_ROOK,
  q: PST_QUEEN,
  k: PST_KING_MID,
};

function evaluateBoard(chess: Chess): number {
  if (chess.isCheckmate()) {
    return chess.turn() === 'w' ? -99999 : 99999;
  }
  if (chess.isDraw() || chess.isStalemate() || chess.isThreefoldRepetition()) {
    return 0;
  }

  const board = chess.board();
  let score = 0;

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sq = board[r][c];
      if (!sq) continue;
      const base = PIECE_VALUES[sq.type];
      const pstRow = sq.color === 'w' ? r : 7 - r;
      const pstBonus = PST_MAP[sq.type][pstRow][c];
      const total = base + pstBonus;
      score += sq.color === 'w' ? total : -total;
    }
  }

  return chess.turn() === 'w' ? score : -score;
}

function orderMoves(moves: Move[]): Move[] {
  return [...moves].sort((a, b) => {
    const scoreMove = (m: Move) => {
      let s = 0;
      if (m.captured) {
        s += 10 * PIECE_VALUES[m.captured] - PIECE_VALUES[m.piece];
      }
      if (m.promotion) {
        s += PIECE_VALUES[m.promotion];
      }
      if (m.san.includes('+')) s += 45;
      return s;
    };
    return scoreMove(b) - scoreMove(a);
  });
}

function negamax(
  chess: Chess,
  depth: number,
  alpha: number,
  beta: number,
  plyFromRoot: number
): number {
  if (chess.isCheckmate()) {
    return -99000 + plyFromRoot;
  }
  if (chess.isDraw() || chess.isStalemate() || chess.isThreefoldRepetition()) {
    return 0;
  }
  if (depth <= 0) {
    return evaluateBoard(chess);
  }

  const moves = orderMoves(chess.moves({ verbose: true }));
  let best = -Infinity;

  for (const move of moves) {
    chess.move(move);
    const val = -negamax(chess, depth - 1, -beta, -alpha, plyFromRoot + 1);
    chess.undo();
    if (val > best) best = val;
    if (val > alpha) alpha = val;
    if (alpha >= beta) break;
  }

  return best;
}

export function getEffectivePlayerElo(profile: PlayerProfile): number {
  const candidates = [
    profile.ratings.blitz?.rating,
    profile.ratings.rapid?.rating,
    profile.ratings.bullet?.rating,
    profile.ratings.classical?.rating,
  ].filter((v): v is number => typeof v === 'number' && v > 0);

  if (candidates.length === 0) return 1500;
  return Math.max(...candidates);
}

export function chooseTwinMove(
  fen: string,
  openingTree: Map<string, TreeMoveStat[]>,
  openingMode: TwinOpeningMode,
  effectiveElo: number,
  strengthMode: TwinStrengthMode
): TwinMoveChoice | null {
  const chess = new Chess(fen);
  const legalMoves = chess.moves({ verbose: true });
  if (legalMoves.length === 0) return null;

  // 1. Check opponent's real opening tree
  const fenKey = normalizeFenKey(fen);
  const bookMoves = openingTree.get(fenKey);

  if (bookMoves && bookMoves.length > 0) {
    let picked = bookMoves[0];
    if (openingMode === 'weighted' && bookMoves.length > 1) {
      const totalWeight = bookMoves.reduce((sum, m) => sum + m.games, 0);
      let roll = Math.random() * totalWeight;
      for (const candidate of bookMoves) {
        roll -= candidate.games;
        if (roll <= 0) {
          picked = candidate;
          break;
        }
      }
    }

    const from = picked.uci.slice(0, 2);
    const to = picked.uci.slice(2, 4);
    const promo = picked.uci.length > 4 ? (picked.uci[4] as PieceSymbol) : undefined;
    try {
      const res = chess.move({ from, to, promotion: promo });
      if (res) {
        return {
          from: res.from,
          to: res.to,
          san: res.san,
          nextFen: chess.fen(),
          source: 'book',
          bookGames: picked.games,
          bookFrequency: picked.frequency,
        };
      }
    } catch {
      // Fallback to engine if book move fails validation
    }
  }

  // 2. Calibrate engine depth and human inaccuracy noise to rival's Elo & strength setting
  const pieceCount = chess
    .board()
    .flat()
    .filter(Boolean).length;

  let depth = 2;
  let noiseCp = 35;

  if (strengthMode === 'relaxed') {
    depth = 2;
    noiseCp = 95;
  } else if (strengthMode === 'competitive') {
    depth = pieceCount <= 10 ? 3 : 2;
    noiseCp = 25;
  } else if (strengthMode === 'max') {
    depth = pieceCount <= 10 ? 4 : 3;
    noiseCp = 0;
  } else {
    // Auto calibrated to opponent's real rating
    if (effectiveElo >= 2000) {
      depth = pieceCount <= 10 ? 4 : 3;
      noiseCp = 8;
    } else if (effectiveElo >= 1550) {
      depth = pieceCount <= 10 ? 3 : 2;
      noiseCp = 24;
    } else if (effectiveElo >= 1150) {
      depth = 2;
      noiseCp = 65;
    } else {
      depth = 1;
      noiseCp = 120;
    }
  }

  const ordered = orderMoves(legalMoves);
  const scoredMoves: Array<{ move: Move; score: number }> = [];

  for (const move of ordered) {
    chess.move(move);
    const rawEval = -negamax(chess, depth - 1, -100000, 100000, 1);
    chess.undo();

    // Never add noise that throws away mate-in-1 or takes obvious mate
    const jitter =
      rawEval > 90000 || rawEval < -90000 || noiseCp === 0
        ? 0
        : (Math.random() - 0.5) * 2 * noiseCp;
    scoredMoves.push({ move, score: rawEval + jitter });
  }

  scoredMoves.sort((a, b) => b.score - a.score);
  const best = scoredMoves[0];

  const played = chess.move(best.move);
  return {
    from: played.from,
    to: played.to,
    san: played.san,
    nextFen: chess.fen(),
    source: 'engine',
    evalCp: Math.round(best.score),
  };
}

export function computeMaterialAdvantage(fen: string): { whiteLead: number } {
  const chess = new Chess(fen);
  const board = chess.board();
  let whiteMat = 0;
  let blackMat = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sq = board[r][c];
      if (!sq || sq.type === 'k') continue;
      const val = Math.round(PIECE_VALUES[sq.type] / 100);
      if (sq.color === 'w') whiteMat += val;
      else blackMat += val;
    }
  }
  return { whiteLead: whiteMat - blackMat };
}
