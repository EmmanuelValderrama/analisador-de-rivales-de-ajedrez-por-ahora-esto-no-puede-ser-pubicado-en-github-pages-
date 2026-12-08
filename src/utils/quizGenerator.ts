import { Chess, type Move, type PieceSymbol } from 'chess.js';
import type {
  NormalizedGame,
  OpeningSummary,
  TreeMoveStat,
} from '../types/chess';
import { normalizeFenKey, type ParsedGameData } from './chessAnalytics';
import { translateOpeningName } from './ecoNamesEs';
import type { GambitsByRole, GambitStat } from './gambitDetector';

export type QuizCategory = 'gambito' | 'trampa' | 'debilidad' | 'error_real';

export interface QuizPuzzle {
  id: string;
  category: QuizCategory;
  categoryLabel: string;
  title: string;
  prompt: string;
  fen: string;
  userColor: 'white' | 'black';
  rivalLastMove: { from: string; to: string; san: string } | null;
  setupMoves: string[];
  eco: string;
  openingName: string;
  bestMove: {
    san: string;
    uci: string;
    from: string;
    to: string;
    evalCp: number;
  };
  acceptableUcis: string[];
  hint: string;
  explanation: string;
  sourceGame?: NormalizedGame;
  sourcePly?: number;
}

const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 100,
  n: 320,
  b: 330,
  r: 500,
  q: 900,
  k: 20000,
};

type BoardGrid = ReturnType<Chess['board']>;

const KNIGHT_DIRS = [
  [-2, -1],
  [-2, 1],
  [-1, -2],
  [-1, 2],
  [1, -2],
  [1, 2],
  [2, -1],
  [2, 1],
] as const;

const ORTHO_DIRS = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
] as const;

const DIAG_DIRS = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
] as const;

function getLowestAttackerValue(
  board: BoardGrid,
  targetR: number,
  targetC: number,
  byColor: 'w' | 'b'
): number {
  let minVal = Infinity;

  // Pawns attacking (targetR, targetC): white pawns sit below (targetR + 1), black pawns sit above (targetR - 1)
  const pawnR = byColor === 'w' ? targetR + 1 : targetR - 1;
  if (pawnR >= 0 && pawnR < 8) {
    for (const dc of [-1, 1]) {
      const pc = targetC + dc;
      if (pc >= 0 && pc < 8) {
        const sq = board[pawnR][pc];
        if (sq && sq.color === byColor && sq.type === 'p') {
          return PIECE_VALUES.p;
        }
      }
    }
  }

  // Knights
  for (const [dr, dc] of KNIGHT_DIRS) {
    const r = targetR + dr;
    const c = targetC + dc;
    if (r >= 0 && r < 8 && c >= 0 && c < 8) {
      const sq = board[r][c];
      if (sq && sq.color === byColor && sq.type === 'n') {
        if (PIECE_VALUES.n < minVal) minVal = PIECE_VALUES.n;
      }
    }
  }

  // Bishops / Queens on diagonals
  for (const [dr, dc] of DIAG_DIRS) {
    let r = targetR + dr;
    let c = targetC + dc;
    while (r >= 0 && r < 8 && c >= 0 && c < 8) {
      const sq = board[r][c];
      if (sq) {
        if (sq.color === byColor) {
          if (sq.type === 'b' && PIECE_VALUES.b < minVal) minVal = PIECE_VALUES.b;
          else if (sq.type === 'q' && PIECE_VALUES.q < minVal) minVal = PIECE_VALUES.q;
        }
        break;
      }
      r += dr;
      c += dc;
    }
  }

  // Rooks / Queens on orthogonals
  for (const [dr, dc] of ORTHO_DIRS) {
    let r = targetR + dr;
    let c = targetC + dc;
    while (r >= 0 && r < 8 && c >= 0 && c < 8) {
      const sq = board[r][c];
      if (sq) {
        if (sq.color === byColor) {
          if (sq.type === 'r' && PIECE_VALUES.r < minVal) minVal = PIECE_VALUES.r;
          else if (sq.type === 'q' && PIECE_VALUES.q < minVal) minVal = PIECE_VALUES.q;
        }
        break;
      }
      r += dr;
      c += dc;
    }
  }

  // King
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const r = targetR + dr;
      const c = targetC + dc;
      if (r >= 0 && r < 8 && c >= 0 && c < 8) {
        const sq = board[r][c];
        if (sq && sq.color === byColor && sq.type === 'k') {
          if (PIECE_VALUES.k < minVal) minVal = PIECE_VALUES.k;
        }
      }
    }
  }

  return minVal;
}

/**
 * Pure O(1) 8x8 board evaluator (material + center control + hanging/attacked pieces).
 * Evaluates from the side-to-move's perspective without calling chess.moves().
 */
function evaluateBoardWithThreats(chess: Chess): number {
  const board = chess.board();
  const turn = chess.turn();
  const opp: 'w' | 'b' = turn === 'w' ? 'b' : 'w';

  let whiteMat = 0;
  let blackMat = 0;
  let bestTargetGain = 0;
  let secondTargetGain = 0;

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sq = board[r][c];
      if (!sq) continue;
      let val = PIECE_VALUES[sq.type];
      if (sq.type === 'n' || sq.type === 'b' || sq.type === 'p') {
        const centerDist = Math.abs(3.5 - r) + Math.abs(3.5 - c);
        val += Math.round((7 - centerDist) * 3);
      }
      if (sq.color === 'w') whiteMat += val;
      else blackMat += val;

      // Check hanging / under-defended enemy pieces that the side-to-move can capture next
      if (sq.color === opp && sq.type !== 'k') {
        const pieceVal = PIECE_VALUES[sq.type];
        const minAttacker = getLowestAttackerValue(board, r, c, turn);
        if (minAttacker < Infinity) {
          const isDefended = getLowestAttackerValue(board, r, c, opp) < Infinity;
          const gain = isDefended ? Math.max(0, pieceVal - minAttacker) : Math.round(pieceVal * 0.88);
          if (gain > bestTargetGain) {
            secondTargetGain = bestTargetGain;
            bestTargetGain = gain;
          } else if (gain > secondTargetGain) {
            secondTargetGain = gain;
          }
        }
      }
    }
  }

  const base = turn === 'w' ? whiteMat - blackMat : blackMat - whiteMat;
  return base + bestTargetGain + Math.round(secondTargetGain * 0.25);
}

function staticMaterialScore(chess: Chess): number {
  const board = chess.board();
  let score = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sq = board[r][c];
      if (!sq) continue;
      let val = PIECE_VALUES[sq.type];
      if (sq.type === 'n' || sq.type === 'b' || sq.type === 'p') {
        const centerDist = Math.abs(3.5 - r) + Math.abs(3.5 - c);
        val += Math.round((7 - centerDist) * 3);
      }
      score += sq.color === 'w' ? val : -val;
    }
  }
  return chess.turn() === 'w' ? score : -score;
}

function movePriority(m: Move): number {
  let s = 0;
  if (m.captured) s += 10 * PIECE_VALUES[m.captured] - PIECE_VALUES[m.piece];
  if (m.promotion) s += PIECE_VALUES[m.promotion];
  if (m.san.includes('#')) s += 50000;
  else if (m.san.includes('+')) s += 45;
  return s;
}

function orderMoves(moves: Move[]): Move[] {
  return [...moves].sort((a, b) => movePriority(b) - movePriority(a));
}

interface RankedMove {
  san: string;
  uci: string;
  from: string;
  to: string;
  evalCp: number;
}

/**
 * Ultra-fast 1-ply move evaluation (only 1 chess.moves() call total per position).
 */
function evaluateFast1Ply(fen: string): RankedMove[] {
  const chess = new Chess(fen);
  const legal = orderMoves(chess.moves({ verbose: true }));
  const ranked: RankedMove[] = [];

  for (const m of legal) {
    if (m.san.includes('#')) {
      ranked.push({
        san: m.san,
        uci: `${m.from}${m.to}${m.promotion || ''}`,
        from: m.from,
        to: m.to,
        evalCp: 99000,
      });
      continue;
    }
    chess.move(m);
    // Score from opponent's turn negated = mover's perspective after opponent's threat check
    const evalCp = -evaluateBoardWithThreats(chess);
    chess.undo();
    ranked.push({
      san: m.san,
      uci: `${m.from}${m.to}${m.promotion || ''}`,
      from: m.from,
      to: m.to,
      evalCp: Math.round(evalCp),
    });
  }

  ranked.sort((a, b) => b.evalCp - a.evalCp);
  return ranked;
}

/**
 * Verifies the top candidate moves with exact 2-ply tactical reply check.
 */
function verifyTopCandidates2Ply(fen: string, fastRanked: RankedMove[], topK = 4): RankedMove[] {
  const chess = new Chess(fen);
  const subset = fastRanked.slice(0, topK);
  const verified: RankedMove[] = [];

  for (const cand of subset) {
    if (cand.evalCp >= 90000) {
      verified.push(cand);
      continue;
    }
    try {
      const m = chess.move({
        from: cand.from,
        to: cand.to,
        promotion: cand.uci.length > 4 ? cand.uci[4] : undefined,
      });
      if (!m) continue;

      const replies = orderMoves(chess.moves({ verbose: true }));
      let worstForMover = Infinity;

      if (replies.length === 0) {
        worstForMover = chess.inCheck() ? 99000 : 0;
      } else {
        const cappedReplies = replies.slice(0, 14);
        for (const r of cappedReplies) {
          if (r.san.includes('#')) {
            worstForMover = -98000;
            break;
          }
          chess.move(r);
          const scoreForMover = evaluateBoardWithThreats(chess);
          chess.undo();
          if (scoreForMover < worstForMover) {
            worstForMover = scoreForMover;
          }
        }
      }

      chess.undo();
      verified.push({
        ...cand,
        evalCp: Math.round(worstForMover === Infinity ? cand.evalCp : worstForMover),
      });
    } catch {
      // Ignore illegal candidate
    }
  }

  verified.sort((a, b) => b.evalCp - a.evalCp);
  return verified.length > 0 ? verified : fastRanked;
}

function evaluateCandidateMoves(fen: string, verify2Ply = false): RankedMove[] {
  try {
    const fast = evaluateFast1Ply(fen);
    if (!verify2Ply || fast.length === 0) return fast;
    return verifyTopCandidates2Ply(fen, fast, 4);
  } catch {
    return [];
  }
}

function buildHintForMove(
  san: string,
  from: string,
  move: { captured?: boolean; san: string }
): string {
  const pieceMap: Record<string, string> = {
    N: 'un salto de caballo',
    B: 'un movimiento de alfil',
    R: 'una jugada de torre',
    Q: 'una jugada de dama',
    K: 'una jugada de rey',
    O: 'el enroque',
  };
  const firstChar = san[0];
  const pieceHint = pieceMap[firstChar] || 'un avance o captura de peón';
  const actionHint = san.includes('#')
    ? 'para dar jaque mate'
    : san.includes('+')
    ? 'con jaque directo'
    : move.captured || san.includes('x')
    ? 'con captura táctica'
    : 'para ganar iniciativa y controlar el centro';
  return `Busca ${pieceHint} desde la casilla ${from} ${actionHint}.`;
}

function buildGambitPuzzle(
  gambit: GambitStat,
  rivalColor: 'white' | 'black',
  rivalUsername: string,
  rivalTree: Map<string, TreeMoveStat[]>
): QuizPuzzle | null {
  if (!Array.isArray(gambit.sampleMoves) || gambit.sampleMoves.length === 0) return null;

  const userColor: 'white' | 'black' = rivalColor === 'white' ? 'black' : 'white';
  const chess = new Chess();
  const setupMoves: string[] = [];
  let lastMoveObj: { from: string; to: string; san: string } | null = null;

  for (const san of gambit.sampleMoves) {
    try {
      const m = chess.move(san);
      if (!m) return null;
      setupMoves.push(m.san);
      lastMoveObj = { from: m.from, to: m.to, san: m.san };
    } catch {
      return null;
    }
  }

  const sideToMove = chess.turn() === 'w' ? 'white' : 'black';
  if (sideToMove !== userColor) {
    const undone = chess.undo();
    if (!undone) return null;
    setupMoves.pop();
    const prev = chess.history({ verbose: true }).slice(-1)[0];
    lastMoveObj = prev ? { from: prev.from, to: prev.to, san: prev.san } : null;
  }

  const fen = chess.fen();
  const ranked = evaluateCandidateMoves(fen, true);
  if (ranked.length === 0) return null;

  const treeMoves = rivalTree.get(normalizeFenKey(fen)) || [];
  let chosen = ranked[0];

  const practicalWinner = treeMoves.find((tm) => {
    if (tm.games < 2 || tm.scoreRate > 44) return false;
    const eng = ranked.find((r) => r.uci === tm.uci);
    return eng && eng.evalCp >= ranked[0].evalCp - 45;
  });

  if (practicalWinner) {
    const eng = ranked.find((r) => r.uci === practicalWinner.uci);
    if (eng) chosen = eng;
  }

  const acceptableUcis = ranked
    .filter((r) => r.evalCp >= chosen.evalCp - 25)
    .slice(0, 2)
    .map((r) => r.uci);

  if (!acceptableUcis.includes(chosen.uci)) {
    acceptableUcis.unshift(chosen.uci);
  }

  const rivalStatsNote =
    gambit.games >= 2
      ? ` Lo ha empleado ${gambit.games} veces (${gambit.scoreRate.toFixed(0)}% de efectividad).`
      : ' Aparece en su historial reciente.';

  return {
    id: `quiz-gambit-${gambit.id}-${rivalColor}`,
    category: gambit.kind === 'Trampa' ? 'trampa' : 'gambito',
    categoryLabel: gambit.kind === 'Trampa' ? 'Castigar trampa' : 'Refutar gambito',
    title: `${gambit.kind === 'Trampa' ? 'Evita o castiga' : 'Refuta'}: ${gambit.name}`,
    prompt: `${rivalUsername} jugó ${lastMoveObj?.san || 'esta línea'} con ${
      rivalColor === 'white' ? 'Blancas' : 'Negras'
    }.${rivalStatsNote} Encuentra la mejor respuesta con ${
      userColor === 'white' ? 'Blancas' : 'Negras'
    }.`,
    fen,
    userColor,
    rivalLastMove: lastMoveObj,
    setupMoves,
    eco: gambit.eco,
    openingName: gambit.name,
    bestMove: chosen,
    acceptableUcis,
    hint: buildHintForMove(chosen.san, chosen.from, { san: chosen.san }),
    explanation: `La mejor réplica es ${chosen.san}, manteniendo ventaja posicional y neutralizando la iniciativa de ${gambit.name}.`,
  };
}

function buildWeaknessPuzzle(
  op: OpeningSummary,
  rivalUsername: string,
  rivalTree: Map<string, TreeMoveStat[]>
): QuizPuzzle | null {
  if (!Array.isArray(op.sampleMoves) || op.sampleMoves.length < 3) return null;

  const userColor: 'white' | 'black' = op.color === 'white' ? 'black' : 'white';
  const chess = new Chess();
  const setupMoves: string[] = [];
  let lastMoveObj: { from: string; to: string; san: string } | null = null;

  let bestTarget: {
    fen: string;
    setupMoves: string[];
    lastMove: { from: string; to: string; san: string } | null;
    chosen: RankedMove;
    rivalScoreAfter: number;
    sampleGames: number;
  } | null = null;

  for (let i = 0; i < Math.min(op.sampleMoves.length, 10); i++) {
    const turnColor = chess.turn() === 'w' ? 'white' : 'black';
    if (turnColor === userColor && i >= 2) {
      const fen = chess.fen();
      const treeMoves = rivalTree.get(normalizeFenKey(fen)) || [];
      const weakCandidates = treeMoves.filter((tm) => tm.games >= 2 && tm.scoreRate <= 46);

      if (weakCandidates.length > 0) {
        const ranked = evaluateCandidateMoves(fen, false);
        if (ranked.length > 0) {
          const punishingTreeMove = weakCandidates.find((tm) => {
            const eng = ranked.find((r) => r.uci === tm.uci);
            return eng && eng.evalCp >= ranked[0].evalCp - 40;
          });
          if (punishingTreeMove) {
            const eng = ranked.find((r) => r.uci === punishingTreeMove.uci);
            if (eng) {
              bestTarget = {
                fen,
                setupMoves: [...setupMoves],
                lastMove: lastMoveObj,
                chosen: eng,
                rivalScoreAfter: punishingTreeMove.scoreRate,
                sampleGames: punishingTreeMove.games,
              };
            }
          }
        }
      }
    }

    try {
      const m = chess.move(op.sampleMoves[i]);
      if (!m) break;
      setupMoves.push(m.san);
      lastMoveObj = { from: m.from, to: m.to, san: m.san };
    } catch {
      break;
    }
  }

  if (!bestTarget) return null;

  return {
    id: `quiz-weak-${op.key}`,
    category: 'debilidad',
    categoryLabel: 'Explotar debilidad',
    title: `Explota su punto débil en ${op.eco} · ${op.name}`,
    prompt: `${rivalUsername} solo suma ${op.scoreRate.toFixed(0)}% en ${
      op.name
    } cuando lleva ${op.color === 'white' ? 'Blancas' : 'Negras'}. Elige la jugada que lo lleva a su peor variante (${bestTarget.rivalScoreAfter.toFixed(
      0
    )}% en ${bestTarget.sampleGames} p.).`,
    fen: bestTarget.fen,
    userColor,
    rivalLastMove: bestTarget.lastMove,
    setupMoves: bestTarget.setupMoves,
    eco: op.eco,
    openingName: op.name,
    bestMove: bestTarget.chosen,
    acceptableUcis: [bestTarget.chosen.uci],
    hint: buildHintForMove(bestTarget.chosen.san, bestTarget.chosen.from, {
      san: bestTarget.chosen.san,
    }),
    explanation: `Con ${bestTarget.chosen.san} entras en la línea donde ${rivalUsername} apenas logra un ${bestTarget.rivalScoreAfter.toFixed(
      0
    )}% de puntos (${bestTarget.sampleGames} partidas).`,
  };
}

export function buildInstantQuizPuzzles(params: {
  rivalUsername: string;
  gambits: GambitsByRole;
  weaknesses: OpeningSummary[];
  whiteTree: Map<string, TreeMoveStat[]>;
  blackTree: Map<string, TreeMoveStat[]>;
}): QuizPuzzle[] {
  const puzzles: QuizPuzzle[] = [];
  const seenFens = new Set<string>();

  const pushUnique = (p: QuizPuzzle | null) => {
    if (!p) return;
    const fk = normalizeFenKey(p.fen);
    if (seenFens.has(fk)) return;
    seenFens.add(fk);
    puzzles.push(p);
  };

  try {
    for (const g of params.gambits.usedAsWhite.slice(0, 3)) {
      pushUnique(buildGambitPuzzle(g, 'white', params.rivalUsername, params.whiteTree));
    }
    for (const g of params.gambits.usedAsBlack.slice(0, 3)) {
      pushUnique(buildGambitPuzzle(g, 'black', params.rivalUsername, params.blackTree));
    }

    for (const w of params.weaknesses.slice(0, 4)) {
      const tree = w.color === 'white' ? params.whiteTree : params.blackTree;
      pushUnique(buildWeaknessPuzzle(w, params.rivalUsername, tree));
    }
  } catch {
    // Keep any valid puzzles extracted
  }

  return puzzles;
}

export async function extractBlunderQuizPuzzlesChunked(params: {
  games: NormalizedGame[];
  parsedMap: Map<string, ParsedGameData>;
  rivalUsername: string;
  existingFens: Set<string>;
  onProgress?: (puzzles: QuizPuzzle[]) => void;
  isCancelled?: () => boolean;
}): Promise<QuizPuzzle[]> {
  const losses = [...params.games]
    .filter((g) => g.result === 'loss')
    .sort((a, b) => b.endTime - a.endTime)
    .slice(0, 14);

  const found: QuizPuzzle[] = [];
  const seenFens = new Set(params.existingFens);

  for (let i = 0; i < losses.length; i++) {
    if (params.isCancelled?.()) break;
    const g = losses[i];
    const parsed = params.parsedMap.get(g.id);
    if (!parsed || parsed.moves.length < 10) continue;

    const userColor: 'white' | 'black' = g.playerColor === 'white' ? 'black' : 'white';
    const maxPly = Math.min(parsed.moves.length - 1, 24);
    const setupSans: string[] = [];

    for (let ply = 0; ply < maxPly; ply++) {
      if (params.isCancelled?.()) break;
      const m = parsed.moves[ply];
      setupSans.push(m.san);

      const moverIsRival =
        (g.playerColor === 'white' && ply % 2 === 0) ||
        (g.playerColor === 'black' && ply % 2 === 1);

      if (!moverIsRival || ply < 5) continue;

      try {
        const fenAfterRival = m.fenAfter;
        const fk = normalizeFenKey(fenAfterRival);
        if (seenFens.has(fk)) continue;

        const evalBeforeRival = staticMaterialScore(new Chess(m.fenBefore));
        if (evalBeforeRival < -320) continue;

        const fastRanked = evaluateCandidateMoves(fenAfterRival, false);
        if (fastRanked.length < 2) continue;

        const fastBest = fastRanked[0];
        const fastSecond = fastRanked[1];
        if (fastBest.evalCp < 190 || fastBest.evalCp - fastSecond.evalCp < 65) continue;

        const verified = verifyTopCandidates2Ply(fenAfterRival, fastRanked, 4);
        if (verified.length < 2) continue;

        const best = verified[0];
        const second = verified[1];
        const userGainFromEqual = best.evalCp + evalBeforeRival;

        if (best.evalCp >= 210 && userGainFromEqual >= 190 && best.evalCp - second.evalCp >= 95) {
          const openingName = translateOpeningName(g.openingName || 'Partida real');
          const moveNum = Math.floor(ply / 2) + 1;
          const notation = ply % 2 === 0 ? `${moveNum}.${m.san}` : `${moveNum}...${m.san}`;

          const chessCheck = new Chess(fenAfterRival);
          const moveDetail = chessCheck
            .moves({ verbose: true })
            .find((lm) => `${lm.from}${lm.to}${lm.promotion || ''}` === best.uci);

          const gainLabel =
            best.evalCp >= 90000
              ? 'da jaque mate forzado'
              : `gana ventaja decisiva (+${(best.evalCp / 100).toFixed(1)} peones)`;

          seenFens.add(fk);
          found.push({
            id: `quiz-blunder-${g.id}-${ply}`,
            category: 'error_real',
            categoryLabel: 'Castigar error real',
            title: `Castiga su error en ${g.eco} · ${openingName}`,
            prompt: `Partida real vs ${g.opponentName}: ${params.rivalUsername} acaba de jugar ${notation}??. Encuentra el golpe táctico con ${
              userColor === 'white' ? 'Blancas' : 'Negras'
            }.`,
            fen: fenAfterRival,
            userColor,
            rivalLastMove: { from: m.from, to: m.to, san: m.san },
            setupMoves: [...setupSans],
            eco: g.eco || '—',
            openingName,
            bestMove: best,
            acceptableUcis: [best.uci],
            hint: buildHintForMove(best.san, best.from, {
              captured: Boolean(moveDetail?.captured),
              san: best.san,
            }),
            explanation: `Tras ${notation}, la jugada ${best.san} ${gainLabel} sobre la posición de ${params.rivalUsername}.`,
            sourceGame: g,
            sourcePly: ply + 1,
          });

          break;
        }
      } catch {
        // Skip malformed game move safely
      }

      if (ply % 4 === 3) {
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    params.onProgress?.([...found]);
    if (found.length >= 8) break;

    await new Promise((r) => setTimeout(r, 8));
  }

  return found;
}
