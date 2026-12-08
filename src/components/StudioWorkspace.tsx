import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Copy,
  Check,
  FlipVertical2,
  RotateCcw,
  BookOpen,
  GitBranch,
  ExternalLink,
} from 'lucide-react';
import type { MasterMoveStat, NormalizedGame, TreeMoveStat } from '../types/chess';
import {
  INITIAL_FEN,
  normalizeFenKey,
  parseSingleGameFullPgn,
  type ParsedGameData,
} from '../utils/chessAnalytics';
import { translateOpeningName } from '../utils/ecoNamesEs';
import { fetchMastersOpening } from '../utils/clientChessApi';
import { ChessBoard } from './ChessBoard';

interface StudioWorkspaceProps {
  playerUsername: string;
  whiteTree: Map<string, TreeMoveStat[]>;
  blackTree: Map<string, TreeMoveStat[]>;
  selectedGame: NormalizedGame | null;
  parsedMap: Map<string, ParsedGameData>;
  initialRepertoireColor?: 'white' | 'black';
  initialPath?: Array<{ san: string; fen: string; from: string; to: string }>;
  initialGamePly?: number;
  onClearSelectedGame: () => void;
  onSelectGameById: (gameId: string) => void;
}

function formatClock(sec?: number): string {
  if (typeof sec !== 'number' || Number.isNaN(sec)) return '—';
  const total = Math.max(0, Math.floor(sec));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export const StudioWorkspace: React.FC<StudioWorkspaceProps> = ({
  playerUsername,
  whiteTree,
  blackTree,
  selectedGame,
  parsedMap,
  initialRepertoireColor = 'white',
  initialPath,
  initialGamePly = 0,
  onClearSelectedGame,
  onSelectGameById,
}) => {
  const [studioTab, setStudioTab] = useState<'tree' | 'game'>(selectedGame ? 'game' : 'tree');
  const [repertoireColor, setRepertoireColor] = useState<'white' | 'black'>(initialRepertoireColor);
  const [orientation, setOrientation] = useState<'white' | 'black'>(initialRepertoireColor);

  const [treePath, setTreePath] = useState<Array<{ san: string; fen: string; from: string; to: string }>>(
    initialPath || []
  );
  const [treeRedoStack, setTreeRedoStack] = useState<
    Array<{ san: string; fen: string; from: string; to: string }>
  >([]);

  const [gamePly, setGamePly] = useState<number>(initialGamePly);
  const activeMoveRef = useRef<HTMLButtonElement | null>(null);

  const [showMasters, setShowMasters] = useState<boolean>(false);
  const [mastersMoves, setMastersMoves] = useState<MasterMoveStat[]>([]);
  const [mastersOpening, setMastersOpening] = useState<string | null>(null);
  const [loadingMasters, setLoadingMasters] = useState<boolean>(false);
  const [copiedFen, setCopiedFen] = useState<boolean>(false);

  useEffect(() => {
    if (selectedGame) {
      setStudioTab('game');
      setOrientation(selectedGame.playerColor);
      setGamePly(initialGamePly);
    }
  }, [selectedGame, initialGamePly]);

  useEffect(() => {
    if (initialPath && initialPath.length > 0) {
      setStudioTab('tree');
      setRepertoireColor(initialRepertoireColor);
      setOrientation(initialRepertoireColor);
      setTreePath(initialPath);
      setTreeRedoStack([]);
    }
  }, [initialPath, initialRepertoireColor]);

  const parsedSelectedGame = useMemo(() => {
    if (!selectedGame) return null;
    return parseSingleGameFullPgn(selectedGame);
  }, [selectedGame]);

  const currentFen = useMemo(() => {
    if (studioTab === 'game' && parsedSelectedGame) {
      if (gamePly === 0) return INITIAL_FEN;
      return parsedSelectedGame.moves[gamePly - 1]?.fenAfter || INITIAL_FEN;
    }
    if (treePath.length === 0) return INITIAL_FEN;
    return treePath[treePath.length - 1].fen;
  }, [studioTab, parsedSelectedGame, gamePly, treePath]);

  const currentLastMove = useMemo(() => {
    if (studioTab === 'game' && parsedSelectedGame) {
      if (gamePly === 0) return null;
      const m = parsedSelectedGame.moves[gamePly - 1];
      return m ? { from: m.from, to: m.to } : null;
    }
    if (treePath.length === 0) return null;
    const last = treePath[treePath.length - 1];
    return { from: last.from, to: last.to };
  }, [studioTab, parsedSelectedGame, gamePly, treePath]);

  const activeTree = repertoireColor === 'white' ? whiteTree : blackTree;
  const currentTreeMoves = useMemo(() => {
    const key = normalizeFenKey(currentFen);
    return activeTree.get(key) || [];
  }, [activeTree, currentFen]);

  useEffect(() => {
    if (!showMasters) return;
    let cancelled = false;
    setLoadingMasters(true);
    fetchMastersOpening(currentFen)
      .then((data) => {
        if (cancelled) return;
        setMastersMoves(data.moves);
        setMastersOpening(data.openingName ? translateOpeningName(data.openingName) : null);
      })
      .catch(() => {
        if (!cancelled) setMastersMoves([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingMasters(false);
      });
    return () => {
      cancelled = true;
    };
  }, [showMasters, currentFen]);

  const handleTreeStepBack = () => {
    setTreePath((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setTreeRedoStack((stack) => [last, ...stack]);
      return prev.slice(0, -1);
    });
  };

  const handleTreeStepForward = () => {
    if (treeRedoStack.length > 0) {
      const [nextMove, ...rest] = treeRedoStack;
      setTreeRedoStack(rest);
      setTreePath((prev) => [...prev, nextMove]);
      return;
    }
    if (currentTreeMoves.length > 0) {
      const top = currentTreeMoves[0];
      const from = top.uci.slice(0, 2);
      const to = top.uci.slice(2, 4);
      setTreePath((prev) => [...prev, { san: top.san, fen: top.nextFen, from, to }]);
    }
  };

  useEffect(() => {
    if (studioTab === 'game') {
      activeMoveRef.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [studioTab, gamePly]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (studioTab === 'game' && parsedSelectedGame) {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          setGamePly((p) => Math.max(0, p - 1));
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          setGamePly((p) => Math.min(parsedSelectedGame.moves.length, p + 1));
        } else if (e.key === 'Home' || e.key === 'ArrowUp') {
          e.preventDefault();
          setGamePly(0);
        } else if (e.key === 'End' || e.key === 'ArrowDown') {
          e.preventDefault();
          setGamePly(parsedSelectedGame.moves.length);
        }
      } else if (studioTab === 'tree') {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          handleTreeStepBack();
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          handleTreeStepForward();
        } else if (e.key === 'Home' || e.key === 'ArrowUp') {
          e.preventDefault();
          if (treePath.length > 0) {
            setTreeRedoStack((stack) => [...treePath, ...stack]);
            setTreePath([]);
          }
        } else if (e.key === 'End' || e.key === 'ArrowDown') {
          e.preventDefault();
          if (treeRedoStack.length > 0) {
            setTreePath((prev) => [...prev, ...treeRedoStack]);
            setTreeRedoStack([]);
          }
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [studioTab, parsedSelectedGame, treePath, treeRedoStack, currentTreeMoves]);

  const handleBoardMoveAttempt = (from: string, to: string, san: string, nextFen: string) => {
    if (studioTab === 'game' && parsedSelectedGame) {
      const baseMoves = parsedSelectedGame.moves.slice(0, gamePly).map((m) => ({
        san: m.san,
        fen: m.fenAfter,
        from: m.from,
        to: m.to,
      }));
      setStudioTab('tree');
      onClearSelectedGame();
      setTreeRedoStack([]);
      setTreePath([...baseMoves, { san, fen: nextFen, from, to }]);
      return;
    }
    setTreeRedoStack([]);
    setTreePath((prev) => [...prev, { san, fen: nextFen, from, to }]);
  };

  const handleTreeMoveClick = (move: TreeMoveStat) => {
    const from = move.uci.slice(0, 2);
    const to = move.uci.slice(2, 4);
    setTreeRedoStack([]);
    setTreePath((prev) => [...prev, { san: move.san, fen: move.nextFen, from, to }]);
  };

  const handleCopyFen = () => {
    navigator.clipboard?.writeText(currentFen);
    setCopiedFen(true);
    setTimeout(() => setCopiedFen(false), 1800);
  };

  const movePairs = useMemo(() => {
    if (!parsedSelectedGame) return [];
    const pairs: Array<{
      num: number;
      white?: ParsedGameData['moves'][number];
      black?: ParsedGameData['moves'][number];
    }> = [];
    for (let i = 0; i < parsedSelectedGame.moves.length; i += 2) {
      pairs.push({
        num: Math.floor(i / 2) + 1,
        white: parsedSelectedGame.moves[i],
        black: parsedSelectedGame.moves[i + 1],
      });
    }
    return pairs;
  }, [parsedSelectedGame]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left Column: Board & Transport Controls */}
      <div className="lg:col-span-5 bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl p-4 sm:p-5">
        <ChessBoard
          fen={currentFen}
          orientation={orientation}
          lastMove={currentLastMove}
          interactive={true}
          onMoveAttempt={handleBoardMoveAttempt}
        />

        {/* Board Controls */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#f4d8cd]/12">
          {studioTab === 'game' && parsedSelectedGame ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setGamePly(0)}
                disabled={gamePly === 0}
                className="p-2 rounded-lg text-[#f4d8cd] hover:bg-[#1c2321] disabled:opacity-35 transition-colors"
                title="Inicio"
              >
                <ChevronsLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setGamePly((p) => Math.max(0, p - 1))}
                disabled={gamePly === 0}
                className="p-2 rounded-lg text-[#f4d8cd] hover:bg-[#1c2321] disabled:opacity-35 transition-colors"
                title="Jugada anterior (←)"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-2.5 text-xs font-mono tabular-nums text-[#f4d8cd]/70">
                {gamePly} / {parsedSelectedGame.moves.length}
              </span>
              <button
                type="button"
                onClick={() => setGamePly((p) => Math.min(parsedSelectedGame.moves.length, p + 1))}
                disabled={gamePly >= parsedSelectedGame.moves.length}
                className="p-2 rounded-lg text-[#f4d8cd] hover:bg-[#1c2321] disabled:opacity-35 transition-colors"
                title="Jugada siguiente (→)"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setGamePly(parsedSelectedGame.moves.length)}
                disabled={gamePly >= parsedSelectedGame.moves.length}
                className="p-2 rounded-lg text-[#f4d8cd] hover:bg-[#1c2321] disabled:opacity-35 transition-colors"
                title="Final"
              >
                <ChevronsRight className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleTreeStepBack}
                disabled={treePath.length === 0}
                title="Retroceder jugada (←)"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#f4d8cd] bg-[#151b19] hover:bg-[#1c2321] border border-[#f4d8cd]/10 disabled:opacity-35 transition-colors whitespace-nowrap shrink-0"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Atrás
              </button>
              <button
                type="button"
                onClick={handleTreeStepForward}
                disabled={treeRedoStack.length === 0 && currentTreeMoves.length === 0}
                title="Avanzar jugada (→)"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#f4d8cd] bg-[#151b19] hover:bg-[#1c2321] border border-[#f4d8cd]/10 disabled:opacity-35 transition-colors whitespace-nowrap shrink-0"
              >
                Adelante
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setTreePath([]);
                  setTreeRedoStack([]);
                }}
                disabled={treePath.length === 0 && treeRedoStack.length === 0}
                title="Reiniciar tablero"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#f4d8cd] bg-[#151b19] hover:bg-[#1c2321] border border-[#f4d8cd]/10 disabled:opacity-35 transition-colors whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[#f4d8cd] bg-[#151b19] hover:bg-[#1c2321] border border-[#f4d8cd]/10 transition-colors whitespace-nowrap shrink-0"
              title="Girar tablero"
            >
              <FlipVertical2 className="w-3.5 h-3.5" />
              Girar
            </button>
            <button
              type="button"
              onClick={handleCopyFen}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[#f4d8cd] bg-[#151b19] hover:bg-[#1c2321] border border-[#f4d8cd]/10 transition-colors whitespace-nowrap shrink-0"
              title="Copiar FEN"
            >
              {copiedFen ? <Check className="w-3.5 h-3.5 text-[#edb183]" /> : <Copy className="w-3.5 h-3.5" />}
              FEN
            </button>
          </div>
        </div>
      </div>

      {/* Right Column: Repertoire Explorer or Match Viewer */}
      <div className="lg:col-span-7 bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl p-4 sm:p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#f4d8cd]/12">
          <div className="flex items-center gap-1 p-1 bg-[#151b19] rounded-lg border border-[#f4d8cd]/10 overflow-x-auto no-scrollbar max-w-full">
            <button
              type="button"
              onClick={() => setStudioTab('tree')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                studioTab === 'tree'
                  ? 'bg-[#e75a7c] text-[#1c2321]'
                  : 'text-[#f4d8cd]/70 hover:text-[#f4d8cd]'
              }`}
            >
              <GitBranch className="w-3.5 h-3.5" />
              Árbol de aperturas
            </button>
            <button
              type="button"
              onClick={() => setStudioTab('game')}
              disabled={!selectedGame}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 ${
                studioTab === 'game'
                  ? 'bg-[#e75a7c] text-[#1c2321]'
                  : 'text-[#f4d8cd]/70 hover:text-[#f4d8cd]'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              Visor de partida
            </button>
          </div>

          {studioTab === 'tree' && (
            <div className="flex flex-wrap items-center gap-2 max-w-full">
              <div className="flex items-center gap-1 p-1 bg-[#151b19] rounded-lg border border-[#f4d8cd]/10 overflow-x-auto no-scrollbar max-w-full">
                <button
                  type="button"
                  onClick={() => {
                    setRepertoireColor('white');
                    setOrientation('white');
                    setTreePath([]);
                    setTreeRedoStack([]);
                  }}
                  className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 max-w-[160px] sm:max-w-[200px] truncate ${
                    repertoireColor === 'white'
                      ? 'bg-[#f4d8cd] text-[#1c2321]'
                      : 'text-[#f4d8cd]/70 hover:text-[#f4d8cd]'
                  }`}
                  title={`Repertorio de ${playerUsername} con Blancas`}
                >
                  {playerUsername} · Blancas
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRepertoireColor('black');
                    setOrientation('black');
                    setTreePath([]);
                    setTreeRedoStack([]);
                  }}
                  className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 max-w-[160px] sm:max-w-[200px] truncate ${
                    repertoireColor === 'black'
                      ? 'bg-[#edb183] text-[#1c2321]'
                      : 'text-[#f4d8cd]/70 hover:text-[#f4d8cd]'
                  }`}
                  title={`Repertorio de ${playerUsername} con Negras`}
                >
                  {playerUsername} · Negras
                </button>
              </div>

              <button
                type="button"
                onClick={() => setShowMasters((v) => !v)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                  showMasters
                    ? 'bg-[#edb183]/15 border-[#edb183]/45 text-[#edb183]'
                    : 'bg-[#151b19] border-[#f4d8cd]/15 text-[#f4d8cd]/80 hover:text-[#f4d8cd]'
                }`}
              >
                Libro Maestros
              </button>
            </div>
          )}
        </div>

        {studioTab === 'tree' ? (
          <div className="flex flex-col gap-4">
            {/* Move Sequence Breadcrumbs */}
            <div className="flex flex-wrap items-center gap-1.5 text-xs font-mono bg-[#151b19] px-3 py-2.5 rounded-lg border border-[#f4d8cd]/10 min-h-[40px]">
              <button
                type="button"
                onClick={() => {
                  if (treePath.length > 0) {
                    setTreeRedoStack((stack) => [...treePath, ...stack]);
                    setTreePath([]);
                  }
                }}
                className={`px-1.5 py-0.5 rounded hover:bg-[#232b29] transition-colors ${
                  treePath.length === 0 ? 'text-[#edb183] font-semibold' : 'text-[#f4d8cd]/70'
                }`}
              >
                Inicio
              </button>
              {treePath.map((step, idx) => {
                const moveNumber = Math.floor(idx / 2) + 1;
                const isWhiteMove = idx % 2 === 0;
                return (
                  <React.Fragment key={`${step.san}-${idx}`}>
                    <span className="text-[#f4d8cd]/30">/</span>
                    <button
                      type="button"
                      onClick={() => {
                        setTreeRedoStack((stack) => [...treePath.slice(idx + 1), ...stack]);
                        setTreePath((prev) => prev.slice(0, idx + 1));
                      }}
                      className={`px-1.5 py-0.5 rounded hover:bg-[#232b29] transition-colors ${
                        idx === treePath.length - 1
                          ? 'bg-[#e75a7c]/20 text-[#f4d8cd] font-semibold'
                          : 'text-[#f4d8cd]/80'
                      }`}
                    >
                      {isWhiteMove ? `${moveNumber}. ` : `${moveNumber}... `}
                      {step.san}
                    </button>
                  </React.Fragment>
                );
              })}
            </div>

            {/* Opponent Real Repertoire Table */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-sm font-semibold text-[#f4d8cd]">
                  Jugadas de {playerUsername} ({repertoireColor === 'white' ? 'Blancas' : 'Negras'})
                </h3>
                <span className="text-xs text-[#f4d8cd]/60">
                  Haz clic en una jugada o mueve en el tablero
                </span>
              </div>

              {currentTreeMoves.length === 0 ? (
                <div className="py-10 text-center border border-dashed border-[#f4d8cd]/15 rounded-lg">
                  <p className="text-sm text-[#f4d8cd]/70">
                    No hay partidas registradas para esta posición exacta en la muestra.
                  </p>
                  <button
                    type="button"
                    onClick={() => setTreePath((p) => p.slice(0, -1))}
                    disabled={treePath.length === 0}
                    className="mt-3 px-3 py-1.5 text-xs font-semibold text-[#1c2321] bg-[#edb183] rounded-lg hover:bg-[#f4d8cd] disabled:opacity-40"
                  >
                    Volver a la jugada anterior
                  </button>
                </div>
              ) : (
                <div className="overflow-x-auto border border-[#f4d8cd]/12 rounded-lg">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#f4d8cd]/12 bg-[#151b19] text-[11px] font-medium text-[#f4d8cd]/65">
                        <th className="py-2.5 px-3">Jugada</th>
                        <th className="py-2.5 px-3 text-right">Partidas</th>
                        <th className="py-2.5 px-3 w-44">Resultado (V / E / D)</th>
                        <th className="py-2.5 px-3 text-right">Efectividad</th>
                        <th className="py-2.5 px-3 text-right">Partida</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#f4d8cd]/10 text-sm">
                      {currentTreeMoves.slice(0, 12).map((m) => {
                        const wPct = (m.wins / m.games) * 100;
                        const dPct = (m.draws / m.games) * 100;
                        const lPct = (m.losses / m.games) * 100;

                        return (
                          <tr
                            key={m.uci}
                            onClick={() => handleTreeMoveClick(m)}
                            className="hover:bg-[#1c2321]/60 cursor-pointer transition-colors"
                          >
                            <td className="py-2.5 px-3 font-mono font-semibold text-[#f4d8cd]">
                              {m.san}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-xs text-[#f4d8cd]/85">
                              {m.games}{' '}
                              <span className="text-[#f4d8cd]/50">({m.frequency.toFixed(0)}%)</span>
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="flex h-3 w-full rounded-sm overflow-hidden bg-[#09090b] border border-[#f4d8cd]/25">
                                {wPct > 0 && (
                                  <div
                                    style={{ width: `${wPct}%` }}
                                    className="bg-white"
                                    title={`Victorias: ${m.wins} (${wPct.toFixed(0)}%)`}
                                  />
                                )}
                                {dPct > 0 && (
                                  <div
                                    style={{ width: `${dPct}%` }}
                                    className="bg-[#737373]"
                                    title={`Tablas: ${m.draws} (${dPct.toFixed(0)}%)`}
                                  />
                                )}
                                {lPct > 0 && (
                                  <div
                                    style={{ width: `${lPct}%` }}
                                    className="bg-[#09090b]"
                                    title={`Derrotas: ${m.losses} (${lPct.toFixed(0)}%)`}
                                  />
                                )}
                              </div>
                              <div className="mt-1.5 flex items-center justify-between text-[10px] font-mono tabular-nums text-[#f4d8cd]/75">
                                <span className="inline-flex items-center gap-1">
                                  <span className="w-2 h-2 rounded-[2px] bg-white border border-[#f4d8cd]/40 inline-block" />
                                  {m.wins}V
                                </span>
                                <span className="inline-flex items-center gap-1">
                                  <span className="w-2 h-2 rounded-[2px] bg-[#737373] border border-[#f4d8cd]/30 inline-block" />
                                  {m.draws}E
                                </span>
                                <span className="inline-flex items-center gap-1">
                                  <span className="w-2 h-2 rounded-[2px] bg-[#09090b] border border-[#f4d8cd]/45 inline-block" />
                                  {m.losses}D
                                </span>
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-xs font-medium">
                              <span
                                className={
                                  m.scoreRate >= 55
                                    ? 'text-[#edb183]'
                                    : m.scoreRate < 45
                                    ? 'text-[#f15152]'
                                    : 'text-[#f4d8cd]'
                                }
                              >
                                {m.scoreRate.toFixed(1)}%
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              {m.sampleGameId && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onSelectGameById(m.sampleGameId!);
                                  }}
                                  className="text-xs text-[#e75a7c] hover:text-[#f4d8cd] font-medium"
                                >
                                  Ver
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {showMasters && (
              <div className="pt-3 border-t border-[#f4d8cd]/12">
                <div className="flex items-center justify-between mb-2">
                  <h4 className="text-xs font-semibold text-[#edb183]">
                    Referencia Teórica de Maestros {mastersOpening ? `· ${mastersOpening}` : ''}
                  </h4>
                  {loadingMasters && (
                    <span className="text-xs text-[#f4d8cd]/60">Consultando base FIDE...</span>
                  )}
                </div>
                {mastersMoves.length > 0 ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {mastersMoves.slice(0, 4).map((mm) => {
                      const totalM = mm.white + mm.draws + mm.black;
                      return (
                        <div
                          key={mm.uci}
                          className="p-2.5 rounded-lg bg-[#151b19] border border-[#f4d8cd]/10 text-xs"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-mono font-semibold text-[#f4d8cd]">{mm.san}</span>
                            <span className="font-mono tabular-nums text-[#f4d8cd]/60">
                              {totalM.toLocaleString('es-ES')}
                            </span>
                          </div>
                          <div className="mt-1.5 flex h-2 rounded-sm overflow-hidden bg-[#09090b] border border-[#f4d8cd]/25">
                            <div
                              style={{ width: `${(mm.white / totalM) * 100}%` }}
                              className="bg-white"
                              title={`Blancas: ${mm.white}`}
                            />
                            <div
                              style={{ width: `${(mm.draws / totalM) * 100}%` }}
                              className="bg-[#737373]"
                              title={`Tablas: ${mm.draws}`}
                            />
                            <div
                              style={{ width: `${(mm.black / totalM) * 100}%` }}
                              className="bg-[#09090b]"
                              title={`Negras: ${mm.black}`}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : !loadingMasters ? (
                  <p className="text-xs text-[#f4d8cd]/55">Sin registros de maestros en esta posición.</p>
                ) : null}
              </div>
            )}
          </div>
        ) : selectedGame && parsedSelectedGame ? (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-[#151b19] px-3.5 py-2.5 rounded-lg border border-[#f4d8cd]/10">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#f4d8cd]/80">
                <span className="text-[#f4d8cd]/55">Blancas:</span>
                <span className="font-semibold text-[#f4d8cd]">
                  {selectedGame.playerColor === 'white' ? playerUsername : selectedGame.opponentName}
                </span>
                <span className="font-mono text-[#f4d8cd]/55">
                  ({selectedGame.playerColor === 'white' ? selectedGame.playerRating : selectedGame.opponentRating})
                </span>
                <span className="mx-1 text-[#f4d8cd]/40">vs</span>
                <span className="text-[#f4d8cd]/55">Negras:</span>
                <span className="font-semibold text-[#f4d8cd]">
                  {selectedGame.playerColor === 'black' ? playerUsername : selectedGame.opponentName}
                </span>
                <span className="font-mono text-[#f4d8cd]/55">
                  ({selectedGame.playerColor === 'black' ? selectedGame.playerRating : selectedGame.opponentRating})
                </span>
              </div>
              <div className="flex items-center gap-3 text-xs">
                <span
                  className={`font-medium ${
                    selectedGame.result === 'win'
                      ? 'text-[#edb183]'
                      : selectedGame.result === 'loss'
                      ? 'text-[#f15152]'
                      : 'text-[#f4d8cd]/80'
                  }`}
                >
                  {selectedGame.result === 'win'
                    ? 'Victoria'
                    : selectedGame.result === 'loss'
                    ? 'Derrota'
                    : 'Tablas'}
                </span>
                <a
                  href={selectedGame.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[#f4d8cd]/70 hover:text-[#f4d8cd] transition-colors"
                >
                  Original
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>

            <div className="text-xs text-[#f4d8cd]/65">
              {selectedGame.eco} · {translateOpeningName(selectedGame.openingName)} ·{' '}
              <span className="font-mono">{selectedGame.timeControl}</span>
            </div>

            <div className="max-h-[360px] overflow-y-auto border border-[#f4d8cd]/12 rounded-lg bg-[#151b19] divide-y divide-[#f4d8cd]/8">
              {movePairs.map((pair) => (
                <div
                  key={pair.num}
                  className="grid grid-cols-12 items-center text-xs font-mono hover:bg-[#1c2321]/60"
                >
                  <div className="col-span-2 py-1.5 px-3 text-[#f4d8cd]/45 tabular-nums border-r border-[#f4d8cd]/10">
                    {pair.num}.
                  </div>
                  <button
                    type="button"
                    ref={pair.white && gamePly === pair.white.ply ? activeMoveRef : undefined}
                    onClick={() => pair.white && setGamePly(pair.white.ply)}
                    className={`col-span-5 py-1.5 px-3 text-left flex items-center justify-between transition-colors ${
                      pair.white && gamePly === pair.white.ply
                        ? 'bg-[#e75a7c]/25 text-[#f4d8cd] font-semibold'
                        : 'text-[#f4d8cd]/85 hover:bg-[#232b29]'
                    }`}
                  >
                    <span>{pair.white?.san || ''}</span>
                    {pair.white?.clockSec !== undefined && (
                      <span className="text-[11px] text-[#f4d8cd]/50 tabular-nums">
                        {formatClock(pair.white.clockSec)}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    ref={pair.black && gamePly === pair.black.ply ? activeMoveRef : undefined}
                    onClick={() => pair.black && setGamePly(pair.black.ply)}
                    disabled={!pair.black}
                    className={`col-span-5 py-1.5 px-3 text-left flex items-center justify-between transition-colors ${
                      pair.black && gamePly === pair.black.ply
                        ? 'bg-[#e75a7c]/25 text-[#f4d8cd] font-semibold'
                        : 'text-[#f4d8cd]/85 hover:bg-[#232b29] disabled:hover:bg-transparent'
                    }`}
                  >
                    <span>{pair.black?.san || ''}</span>
                    {pair.black?.clockSec !== undefined && (
                      <span className="text-[11px] text-[#f4d8cd]/50 tabular-nums">
                        {formatClock(pair.black.clockSec)}
                      </span>
                    )}
                  </button>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="py-12 text-center text-sm text-[#f4d8cd]/65">
            Selecciona una partida del historial para reproducirla jugada por jugada.
          </div>
        )}
      </div>
    </div>
  );
};
