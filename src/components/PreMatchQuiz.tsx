import React, { useEffect, useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import {
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Eye,
  Flame,
  HelpCircle,
  Lightbulb,
  RotateCcw,
  RotateCw,
  Swords,
  Trophy,
  XCircle,
} from 'lucide-react';
import type {
  NormalizedGame,
  OpeningSummary,
  PlayerProfile,
  TreeMoveStat,
} from '../types/chess';
import { normalizeFenKey, type ParsedGameData } from '../utils/chessAnalytics';
import type { GambitsByRole } from '../utils/gambitDetector';
import {
  buildInstantQuizPuzzles,
  extractBlunderQuizPuzzlesChunked,
  type QuizPuzzle,
} from '../utils/quizGenerator';
import { ChessBoard } from './ChessBoard';

interface PreMatchQuizProps {
  profile: PlayerProfile;
  games: NormalizedGame[];
  parsedMap: Map<string, ParsedGameData>;
  gambits: GambitsByRole;
  weaknesses: OpeningSummary[];
  whiteTree: Map<string, TreeMoveStat[]>;
  blackTree: Map<string, TreeMoveStat[]>;
  onInspectGameInStudio: (game: NormalizedGame, ply: number) => void;
  onPlayTwin: () => void;
}

type CategoryFilter = 'all' | 'gambits' | 'weaknesses' | 'blunders';
type ColorFilter = 'all' | 'white' | 'black';

export const PreMatchQuiz: React.FC<PreMatchQuizProps> = ({
  profile,
  games,
  parsedMap,
  gambits,
  weaknesses,
  whiteTree,
  blackTree,
  onInspectGameInStudio,
  onPlayTwin,
}) => {
  const instantPuzzles = useMemo(
    () =>
      buildInstantQuizPuzzles({
        rivalUsername: profile.username,
        gambits,
        weaknesses,
        whiteTree,
        blackTree,
      }),
    [profile.username, gambits, weaknesses, whiteTree, blackTree]
  );

  const [blunderPuzzles, setBlunderPuzzles] = useState<QuizPuzzle[]>([]);
  const [scanningBlunders, setScanningBlunders] = useState<boolean>(false);

  useEffect(() => {
    let cancelled = false;
    setScanningBlunders(true);
    setBlunderPuzzles([]);

    const existingFens = new Set(instantPuzzles.map((p) => normalizeFenKey(p.fen)));

    extractBlunderQuizPuzzlesChunked({
      games,
      parsedMap,
      rivalUsername: profile.username,
      existingFens,
      onProgress: (partial) => {
        if (!cancelled) setBlunderPuzzles(partial);
      },
      isCancelled: () => cancelled,
    })
      .then((finalList) => {
        if (!cancelled) {
          setBlunderPuzzles(finalList);
          setScanningBlunders(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setScanningBlunders(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [games, parsedMap, profile.username, instantPuzzles]);

  const allPuzzles = useMemo(() => {
    // Interleave gambits/weaknesses with real blunders for variety
    const merged: QuizPuzzle[] = [];
    const maxLen = Math.max(instantPuzzles.length, blunderPuzzles.length);
    for (let i = 0; i < maxLen; i++) {
      if (i < instantPuzzles.length) merged.push(instantPuzzles[i]);
      if (i < blunderPuzzles.length) merged.push(blunderPuzzles[i]);
    }
    return merged;
  }, [instantPuzzles, blunderPuzzles]);

  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [colorFilter, setColorFilter] = useState<ColorFilter>('all');
  const [currentIndex, setCurrentIndex] = useState<number>(0);

  const [resultsById, setResultsById] = useState<
    Record<string, 'solved_clean' | 'solved_hint' | 'revealed'>
  >({});
  const [currentStreak, setCurrentStreak] = useState<number>(0);
  const [bestStreak, setBestStreak] = useState<number>(0);

  const [boardFen, setBoardFen] = useState<string>('');
  const [boardLastMove, setBoardLastMove] = useState<{ from: string; to: string } | null>(null);
  const [status, setStatus] = useState<'playing' | 'wrong' | 'solved' | 'revealed'>('playing');
  const [wrongSan, setWrongSan] = useState<string>('');
  const [showHint, setShowHint] = useState<boolean>(false);

  const filteredPuzzles = useMemo(() => {
    return allPuzzles.filter((p) => {
      if (categoryFilter === 'gambits' && p.category !== 'gambito' && p.category !== 'trampa') {
        return false;
      }
      if (categoryFilter === 'weaknesses' && p.category !== 'debilidad') {
        return false;
      }
      if (categoryFilter === 'blunders' && p.category !== 'error_real') {
        return false;
      }
      if (colorFilter !== 'all' && p.userColor !== colorFilter) {
        return false;
      }
      return true;
    });
  }, [allPuzzles, categoryFilter, colorFilter]);

  const safeIndex = Math.min(currentIndex, Math.max(0, filteredPuzzles.length - 1));
  const activePuzzle: QuizPuzzle | null = filteredPuzzles[safeIndex] || null;

  useEffect(() => {
    setCurrentIndex(0);
  }, [categoryFilter, colorFilter, profile.username]);

  useEffect(() => {
    if (!activePuzzle) return;
    setBoardFen(activePuzzle.fen);
    setBoardLastMove(
      activePuzzle.rivalLastMove
        ? { from: activePuzzle.rivalLastMove.from, to: activePuzzle.rivalLastMove.to }
        : null
    );
    setStatus('playing');
    setWrongSan('');
    setShowHint(false);
  }, [activePuzzle?.id]);

  const handleMoveAttempt = (from: string, to: string, san: string, nextFen: string) => {
    if (!activePuzzle) return;
    if (status === 'solved' || status === 'revealed') return;

    const uciBase = `${from}${to}`;
    const isCorrect =
      activePuzzle.acceptableUcis.some((u) => u === uciBase || u.startsWith(uciBase)) &&
      (san === activePuzzle.bestMove.san ||
        activePuzzle.acceptableUcis.some((u) => {
          try {
            const ch = new Chess(activePuzzle.fen);
            const mv = ch.move({
              from: u.slice(0, 2),
              to: u.slice(2, 4),
              promotion: u.length > 4 ? u[4] : undefined,
            });
            return mv?.san === san;
          } catch {
            return false;
          }
        }));

    if (isCorrect) {
      setBoardFen(nextFen);
      setBoardLastMove({ from, to });
      setStatus('solved');
      setWrongSan('');

      setResultsById((prev) => {
        if (prev[activePuzzle.id]) return prev;
        return {
          ...prev,
          [activePuzzle.id]: showHint ? 'solved_hint' : 'solved_clean',
        };
      });

      if (!showHint && status !== 'wrong') {
        setCurrentStreak((s) => {
          const next = s + 1;
          setBestStreak((b) => Math.max(b, next));
          return next;
        });
      }
    } else {
      setWrongSan(san);
      setStatus('wrong');
      setCurrentStreak(0);
    }
  };

  const handleRevealSolution = () => {
    if (!activePuzzle) return;
    try {
      const ch = new Chess(activePuzzle.fen);
      const m = ch.move({
        from: activePuzzle.bestMove.from,
        to: activePuzzle.bestMove.to,
        promotion:
          activePuzzle.bestMove.uci.length > 4
            ? activePuzzle.bestMove.uci[4]
            : undefined,
      });
      if (m) {
        setBoardFen(ch.fen());
        setBoardLastMove({ from: m.from, to: m.to });
      }
    } catch {
      // Ignore
    }
    setStatus('revealed');
    setCurrentStreak(0);
    setResultsById((prev) => ({ ...prev, [activePuzzle.id]: 'revealed' }));
  };

  const handleNext = () => {
    if (safeIndex + 1 < filteredPuzzles.length) {
      setCurrentIndex(safeIndex + 1);
    } else {
      setCurrentIndex(0);
    }
  };

  const handleResetQuiz = () => {
    setResultsById({});
    setCurrentStreak(0);
    setCurrentIndex(0);
    if (activePuzzle) {
      setBoardFen(activePuzzle.fen);
      setBoardLastMove(
        activePuzzle.rivalLastMove
          ? { from: activePuzzle.rivalLastMove.from, to: activePuzzle.rivalLastMove.to }
          : null
      );
      setStatus('playing');
      setWrongSan('');
      setShowHint(false);
    }
  };

  const solvedCount = Object.values(resultsById).filter(
    (v) => v === 'solved_clean' || v === 'solved_hint'
  ).length;
  const completedCount = Object.keys(resultsById).length;

  return (
    <div className="flex flex-col gap-6">
      {/* Top Quiz Header & Filters */}
      <section className="bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl p-4 sm:p-5 flex flex-col gap-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-3 border-b border-[#f4d8cd]/12">
          <div>
            <div className="flex items-center gap-2">
              <Swords className="w-4 h-4 text-[#e75a7c]" />
              <h2 className="text-lg font-display font-bold text-[#f4d8cd]">
                Quiz pre-partida vs. {profile.username}: Acierta la refutación
              </h2>
            </div>
            <p className="text-xs text-[#f4d8cd]/65 mt-0.5">
              Entrena sobre el tablero cómo castigar los gambitos, trampas, debilidades y errores
              reales de {profile.username} antes de jugar.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums">
            <div className="px-3 py-1.5 rounded-lg bg-[#151b19] border border-[#f4d8cd]/12 flex items-center gap-1.5">
              <Trophy className="w-3.5 h-3.5 text-[#edb183]" />
              <span className="text-[#f4d8cd]">
                {solvedCount}/{Math.max(completedCount, filteredPuzzles.length)}
              </span>
              <span className="text-[#f4d8cd]/55">aciertos</span>
            </div>
            <div className="px-3 py-1.5 rounded-lg bg-[#151b19] border border-[#f4d8cd]/12 flex items-center gap-1.5">
              <Flame className="w-3.5 h-3.5 text-[#e75a7c]" />
              <span className="text-[#f4d8cd]">{currentStreak}</span>
              <span className="text-[#f4d8cd]/55">racha (máx {bestStreak})</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 max-w-full">
            <div className="flex items-center gap-1 p-1 bg-[#151b19] rounded-lg border border-[#f4d8cd]/10 overflow-x-auto no-scrollbar max-w-full">
              {(
                [
                  { id: 'all', label: `Todos (${allPuzzles.length})` },
                  { id: 'gambits', label: 'Gambitos y trampas' },
                  { id: 'weaknesses', label: 'Debilidades' },
                  { id: 'blunders', label: 'Errores reales' },
                ] as const
              ).map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategoryFilter(cat.id)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    categoryFilter === cat.id
                      ? 'bg-[#e75a7c] text-[#1c2321]'
                      : 'text-[#f4d8cd]/70 hover:text-[#f4d8cd]'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 p-1 bg-[#151b19] rounded-lg border border-[#f4d8cd]/10 overflow-x-auto no-scrollbar max-w-full">
              {(
                [
                  { id: 'all', label: 'Ambos colores' },
                  { id: 'white', label: 'Tú: Blancas' },
                  { id: 'black', label: 'Tú: Negras' },
                ] as const
              ).map((col) => (
                <button
                  key={col.id}
                  type="button"
                  onClick={() => setColorFilter(col.id)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    colorFilter === col.id
                      ? 'bg-[#edb183] text-[#1c2321]'
                      : 'text-[#f4d8cd]/70 hover:text-[#f4d8cd]'
                  }`}
                >
                  {col.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {scanningBlunders && (
              <span className="inline-flex items-center gap-1.5 text-[11px] text-[#edb183] font-mono">
                <RotateCw className="w-3 h-3 animate-spin" />
                Buscando errores reales...
              </span>
            )}
            <button
              type="button"
              onClick={handleResetQuiz}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#f4d8cd] bg-[#151b19] hover:bg-[#1c2321] border border-[#f4d8cd]/15 rounded-lg transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reiniciar sesión
            </button>
          </div>
        </div>
      </section>

      {!activePuzzle ? (
        <section className="bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl p-10 text-center flex flex-col items-center gap-3">
          {scanningBlunders ? (
            <>
              <RotateCw className="w-6 h-6 text-[#edb183] animate-spin" />
              <p className="text-sm text-[#f4d8cd]">
                Extrayendo ejercicios tácticos de las partidas de {profile.username}...
              </p>
            </>
          ) : (
            <>
              <HelpCircle className="w-7 h-7 text-[#f4d8cd]/50" />
              <p className="text-sm text-[#f4d8cd]">
                No hay ejercicios disponibles en este filtro. Prueba seleccionar{' '}
                <strong className="text-[#edb183]">Todos</strong> o ambos colores.
              </p>
            </>
          )}
        </section>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Interactive Quiz Chessboard */}
          <div className="lg:col-span-5 bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl p-4 sm:p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-[#151b19] border border-[#f4d8cd]/10 text-xs">
              <span className="font-semibold text-[#f4d8cd]">
                {profile.username} ·{' '}
                {activePuzzle.userColor === 'white' ? 'Negras' : 'Blancas'}
              </span>
              {activePuzzle.rivalLastMove && (
                <span className="font-mono text-[#edb183]">
                  Última jugada: {activePuzzle.rivalLastMove.san}
                </span>
              )}
            </div>

            <ChessBoard
              fen={boardFen || activePuzzle.fen}
              orientation={activePuzzle.userColor}
              lastMove={boardLastMove}
              interactive={status === 'playing' || status === 'wrong'}
              allowedColor={activePuzzle.userColor === 'white' ? 'w' : 'b'}
              onMoveAttempt={handleMoveAttempt}
            />

            <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-[#151b19] border border-[#f4d8cd]/10 text-xs">
              <span className="font-semibold text-[#f4d8cd]">
                Tú · {activePuzzle.userColor === 'white' ? 'Blancas' : 'Negras'}
              </span>
              <span className="text-[#f4d8cd]/60">
                {status === 'playing' || status === 'wrong'
                  ? 'Mueve una pieza para responder'
                  : 'Ejercicio completado'}
              </span>
            </div>
          </div>

          {/* Right: Exercise Prompt, Hint, Feedback & Deck Navigation */}
          <div className="lg:col-span-7 bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl p-4 sm:p-5 flex flex-col gap-5">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#f4d8cd]/12">
              <div className="flex items-center gap-2 text-xs">
                <span className="font-mono text-[#e75a7c] font-semibold">
                  {activePuzzle.categoryLabel}
                </span>
                <span aria-hidden="true" className="text-[#f4d8cd]/35">
                  ·
                </span>
                <span className="font-mono text-[#edb183]">{activePuzzle.eco}</span>
              </div>
              <span className="text-xs font-mono tabular-nums text-[#f4d8cd]/65">
                Ejercicio {safeIndex + 1} de {filteredPuzzles.length}
              </span>
            </div>

            <div>
              <h3 className="text-lg font-display font-bold text-[#f4d8cd]">
                {activePuzzle.title}
              </h3>
              <p className="mt-2 text-sm text-[#f4d8cd]/80 leading-relaxed">
                {activePuzzle.prompt}
              </p>

              {activePuzzle.setupMoves.length > 0 && (
                <div className="mt-3 px-3 py-2 rounded-lg bg-[#151b19] border border-[#f4d8cd]/10 text-xs font-mono text-[#f4d8cd]/70 overflow-x-auto whitespace-nowrap">
                  {activePuzzle.setupMoves
                    .slice(-10)
                    .join(' ')}
                </div>
              )}
            </div>

            {/* Feedback States */}
            {status === 'wrong' && (
              <div className="p-4 rounded-xl bg-[#f15152]/12 border border-[#f15152]/40 flex items-start gap-3">
                <XCircle className="w-5 h-5 text-[#f15152] shrink-0 mt-0.5" />
                <div className="text-xs text-[#f4d8cd]">
                  <div className="font-semibold text-[#f15152]">
                    {wrongSan} no es la refutación óptima.
                  </div>
                  <p className="mt-1 text-[#f4d8cd]/80">
                    Vuelve a intentarlo directamente sobre el tablero, o pide una pista.
                  </p>
                </div>
              </div>
            )}

            {showHint && status !== 'solved' && status !== 'revealed' && (
              <div className="p-3.5 rounded-xl bg-[#151b19] border border-[#edb183]/40 flex items-start gap-2.5 text-xs text-[#f4d8cd]">
                <Lightbulb className="w-4 h-4 text-[#edb183] shrink-0 mt-0.5" />
                <span>{activePuzzle.hint}</span>
              </div>
            )}

            {(status === 'solved' || status === 'revealed') && (
              <div
                className={`p-4 rounded-xl border flex flex-col gap-3 ${
                  status === 'solved'
                    ? 'bg-[#edb183]/12 border-[#edb183]/45'
                    : 'bg-[#151b19] border-[#f4d8cd]/20'
                }`}
              >
                <div className="flex items-start gap-3">
                  <CheckCircle2
                    className={`w-5 h-5 shrink-0 mt-0.5 ${
                      status === 'solved' ? 'text-[#edb183]' : 'text-[#e75a7c]'
                    }`}
                  />
                  <div>
                    <div className="text-sm font-semibold text-[#f4d8cd]">
                      {status === 'solved'
                        ? `¡Correcto! Jugada clave: ${activePuzzle.bestMove.san}`
                        : `Solución recomendada: ${activePuzzle.bestMove.san}`}
                    </div>
                    <p className="mt-1 text-xs text-[#f4d8cd]/80 leading-relaxed">
                      {activePuzzle.explanation}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleNext}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#1c2321] bg-[#edb183] hover:bg-[#f4d8cd] rounded-lg transition-colors whitespace-nowrap"
                  >
                    {safeIndex + 1 < filteredPuzzles.length
                      ? 'Siguiente ejercicio'
                      : 'Volver al primero'}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>

                  {activePuzzle.sourceGame && (
                    <button
                      type="button"
                      onClick={() =>
                        onInspectGameInStudio(
                          activePuzzle.sourceGame!,
                          activePuzzle.sourcePly || 0
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#f4d8cd] bg-[#151b19] hover:bg-[#1c2321] border border-[#f4d8cd]/15 rounded-lg transition-colors whitespace-nowrap"
                    >
                      Ver partida real en Estudio
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={onPlayTwin}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#e75a7c] hover:text-[#f4d8cd] transition-colors whitespace-nowrap"
                  >
                    Practicar vs. Gemelo
                  </button>
                </div>
              </div>
            )}

            {/* Action Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#f4d8cd]/12">
              <div className="flex items-center gap-2">
                {(status === 'playing' || status === 'wrong') && (
                  <>
                    <button
                      type="button"
                      onClick={() => setShowHint(true)}
                      disabled={showHint}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#f4d8cd] bg-[#151b19] hover:bg-[#1c2321] border border-[#f4d8cd]/15 rounded-lg disabled:opacity-45 transition-colors whitespace-nowrap"
                    >
                      <Lightbulb className="w-3.5 h-3.5 text-[#edb183]" />
                      Pista
                    </button>
                    <button
                      type="button"
                      onClick={handleRevealSolution}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#f4d8cd] bg-[#151b19] hover:bg-[#1c2321] border border-[#f4d8cd]/15 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <Eye className="w-3.5 h-3.5 text-[#e75a7c]" />
                      Ver solución
                    </button>
                  </>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safeIndex === 0}
                  onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                  className="px-3 py-1.5 text-xs font-medium text-[#f4d8cd] bg-[#151b19] hover:bg-[#1c2321] border border-[#f4d8cd]/15 rounded-lg disabled:opacity-40 transition-colors"
                >
                  Anterior
                </button>
                <button
                  type="button"
                  disabled={filteredPuzzles.length <= 1}
                  onClick={handleNext}
                  className="px-3 py-1.5 text-xs font-medium text-[#f4d8cd] bg-[#151b19] hover:bg-[#1c2321] border border-[#f4d8cd]/15 rounded-lg disabled:opacity-40 transition-colors"
                >
                  Saltar
                </button>
              </div>
            </div>

            {/* Exercise Dot Strip */}
            <div className="flex flex-wrap gap-1.5 pt-1">
              {filteredPuzzles.map((p, idx) => {
                const res = resultsById[p.id];
                const isCurrent = idx === safeIndex;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setCurrentIndex(idx)}
                    title={p.title}
                    className={`w-7 h-7 rounded-md text-xs font-mono font-semibold transition-colors ${
                      isCurrent
                        ? 'bg-[#e75a7c] text-[#1c2321]'
                        : res === 'solved_clean' || res === 'solved_hint'
                        ? 'bg-[#edb183]/25 text-[#edb183] border border-[#edb183]/45'
                        : res === 'revealed'
                        ? 'bg-[#151b19] text-[#f4d8cd]/50 border border-[#f4d8cd]/15'
                        : 'bg-[#151b19] text-[#f4d8cd]/75 border border-[#f4d8cd]/12 hover:border-[#f4d8cd]/35'
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
