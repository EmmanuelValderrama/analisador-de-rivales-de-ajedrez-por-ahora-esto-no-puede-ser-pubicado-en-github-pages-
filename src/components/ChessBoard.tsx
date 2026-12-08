import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import { ChessPieceSvg } from './ChessPieces';

interface ChessBoardProps {
  fen: string;
  orientation?: 'white' | 'black';
  lastMove?: { from: string; to: string } | null;
  interactive?: boolean;
  allowedColor?: 'w' | 'b' | 'both';
  onMoveAttempt?: (from: string, to: string, san: string, nextFen: string) => void;
}

interface DragState {
  from: Square;
  piece: string;
  startX: number;
  startY: number;
  x: number;
  y: number;
  isDragging: boolean;
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];

export const ChessBoard: React.FC<ChessBoardProps> = ({
  fen,
  orientation = 'white',
  lastMove = null,
  interactive = true,
  allowedColor = 'both',
  onMoveAttempt,
}) => {
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const justDraggedRef = useRef<boolean>(false);

  useEffect(() => {
    setSelectedSquare(null);
    setDragState(null);
    dragRef.current = null;
  }, [fen]);

  const chess = useMemo(() => {
    const instance = new Chess();
    try {
      instance.load(fen);
    } catch {
      // Fallback to default board if FEN is malformed
    }
    return instance;
  }, [fen]);

  const canMoveNow = interactive && (allowedColor === 'both' || chess.turn() === allowedColor);
  const activeSourceSquare = dragState?.isDragging ? dragState.from : selectedSquare;

  const legalTargets = useMemo(() => {
    if (!canMoveNow || !activeSourceSquare) return new Map<string, { san: string }>();
    const moves = chess.moves({ square: activeSourceSquare, verbose: true });
    const map = new Map<string, { san: string }>();
    for (const m of moves) {
      map.set(m.to, { san: m.san });
    }
    return map;
  }, [chess, canMoveNow, activeSourceSquare]);

  const checkedKingSquare = useMemo(() => {
    if (!chess.inCheck()) return null;
    const turn = chess.turn();
    const boardGrid = chess.board();
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const sqPiece = boardGrid[r][c];
        if (sqPiece && sqPiece.type === 'k' && sqPiece.color === turn) {
          return `${FILES[c]}${8 - r}`;
        }
      }
    }
    return null;
  }, [chess]);

  const board = chess.board();
  const displayRanks = orientation === 'white' ? RANKS : [...RANKS].reverse();
  const displayFiles = orientation === 'white' ? FILES : [...FILES].reverse();

  const tryExecuteMove = (from: Square, to: Square) => {
    const copy = new Chess(chess.fen());
    try {
      const res = copy.move({ from, to, promotion: 'q' });
      if (res && onMoveAttempt) {
        setSelectedSquare(null);
        onMoveAttempt(res.from, res.to, res.san, copy.fen());
        return true;
      }
    } catch {
      // Illegal move
    }
    return false;
  };

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const cur = dragRef.current;
      if (!cur) return;
      const dist = Math.hypot(e.clientX - cur.startX, e.clientY - cur.startY);
      const next: DragState = {
        ...cur,
        x: e.clientX,
        y: e.clientY,
        isDragging: cur.isDragging || dist > 5,
      };
      dragRef.current = next;
      if (next.isDragging) {
        setDragState(next);
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      const cur = dragRef.current;
      if (!cur) return;
      dragRef.current = null;
      setDragState(null);

      if (cur.isDragging) {
        justDraggedRef.current = true;
        setTimeout(() => {
          justDraggedRef.current = false;
        }, 80);

        const rect = boardRef.current?.getBoundingClientRect();
        if (rect) {
          const relX = e.clientX - rect.left;
          const relY = e.clientY - rect.top;
          const col = Math.floor((relX / rect.width) * 8);
          const row = Math.floor((relY / rect.height) * 8);
          if (col >= 0 && col < 8 && row >= 0 && row < 8) {
            const targetSq = `${displayFiles[col]}${displayRanks[row]}` as Square;
            if (targetSq !== cur.from) {
              tryExecuteMove(cur.from, targetSq);
            }
          }
        }
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [chess, displayFiles, displayRanks]);

  const handlePointerDown = (sq: Square, e: React.PointerEvent) => {
    if (!canMoveNow || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const piece = chess.get(sq);
    if (piece && piece.color === chess.turn()) {
      dragRef.current = {
        from: sq,
        piece: `${piece.color}${piece.type}`,
        startX: e.clientX,
        startY: e.clientY,
        x: e.clientX,
        y: e.clientY,
        isDragging: false,
      };
    }
  };

  const handleSquareClick = (sq: Square) => {
    if (!canMoveNow || justDraggedRef.current) return;

    if (selectedSquare && legalTargets.has(sq)) {
      tryExecuteMove(selectedSquare, sq);
      return;
    }

    const piece = chess.get(sq);
    if (piece && piece.color === chess.turn()) {
      setSelectedSquare(selectedSquare === sq ? null : sq);
    } else {
      setSelectedSquare(null);
    }
  };

  return (
    <div
      ref={boardRef}
      className={`relative w-full aspect-square max-w-[460px] mx-auto select-none rounded-sm overflow-hidden border border-[#141715] shadow-lg ${
        canMoveNow ? 'touch-none' : ''
      }`}
      role="grid"
      aria-label="Tablero de ajedrez interactivo"
    >
      <div className="grid grid-cols-8 grid-rows-8 w-full h-full">
        {displayRanks.map((rank, rIdx) =>
          displayFiles.map((file, fIdx) => {
            const sq = `${file}${rank}` as Square;
            const boardRow = 8 - Number(rank);
            const boardCol = FILES.indexOf(file);
            const piece = board[boardRow]?.[boardCol];

            const isLight = (boardRow + boardCol) % 2 === 0;
            const isSelected = activeSourceSquare === sq;
            const isLastMove = lastMove && (lastMove.from === sq || lastMove.to === sq);
            const isLegalTarget = legalTargets.has(sq);
            const isInCheck = checkedKingSquare === sq;
            const isBeingDraggedOrigin = dragState?.isDragging && dragState.from === sq;

            let bgClass = isLight ? 'bg-[#f0d9b5]' : 'bg-[#b58863]';
            if (isSelected) {
              bgClass = 'bg-[#829769]';
            } else if (isLastMove) {
              bgClass = isLight ? 'bg-[#cdd26a]' : 'bg-[#aaa23a]';
            }

            const showRankLabel = fIdx === 7;
            const showFileLabel = rIdx === 7;
            const coordColor = isLight ? 'text-[#b58863]' : 'text-[#f0d9b5]';

            return (
              <button
                key={sq}
                type="button"
                onPointerDown={(e) => handlePointerDown(sq, e)}
                onClick={() => handleSquareClick(sq)}
                className={`relative flex items-center justify-center p-0.5 transition-colors duration-75 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#e75a7c] ${
                  canMoveNow && piece && piece.color === chess.turn()
                    ? 'cursor-grab active:cursor-grabbing'
                    : isLegalTarget
                    ? 'cursor-pointer'
                    : 'cursor-default'
                } ${bgClass}`}
                aria-label={`Casilla ${sq}${piece ? ` con ${piece.color === 'w' ? 'blanca' : 'negra'} ${piece.type}` : ''}`}
              >
                {isInCheck && (
                  <span
                    className="absolute inset-0 pointer-events-none"
                    style={{
                      background:
                        'radial-gradient(ellipse at center, rgba(241,81,82,0.92) 0%, rgba(241,81,82,0.45) 55%, rgba(241,81,82,0) 78%)',
                    }}
                  />
                )}

                {showRankLabel && (
                  <span
                    className={`absolute top-0.5 right-1 text-[10px] font-semibold leading-none pointer-events-none z-10 ${coordColor}`}
                  >
                    {rank}
                  </span>
                )}
                {showFileLabel && (
                  <span
                    className={`absolute bottom-0.5 left-1 text-[10px] font-semibold leading-none pointer-events-none z-10 ${coordColor}`}
                  >
                    {file}
                  </span>
                )}

                {piece && !isBeingDraggedOrigin && (
                  <ChessPieceSvg
                    piece={`${piece.color}${piece.type}`}
                    className="relative z-10 w-[88%] h-[88%] pointer-events-none"
                  />
                )}

                {isLegalTarget && !piece && (
                  <span className="relative z-10 w-[28%] h-[28%] rounded-full bg-[#14551e]/40 pointer-events-none" />
                )}
                {isLegalTarget && piece && (
                  <span className="absolute inset-0.5 z-10 rounded-full border-[3px] border-[#14551e]/45 pointer-events-none" />
                )}
              </button>
            );
          })
        )}
      </div>

      {/* Floating Dragged Piece */}
      {dragState?.isDragging && (
        <div
          className="fixed z-50 pointer-events-none -translate-x-1/2 -translate-y-1/2"
          style={{
            left: dragState.x,
            top: dragState.y,
            width: boardRef.current ? boardRef.current.clientWidth / 8 : 54,
            height: boardRef.current ? boardRef.current.clientWidth / 8 : 54,
          }}
        >
          <ChessPieceSvg piece={dragState.piece} className="w-full h-full drop-shadow-md" />
        </div>
      )}
    </div>
  );
};
