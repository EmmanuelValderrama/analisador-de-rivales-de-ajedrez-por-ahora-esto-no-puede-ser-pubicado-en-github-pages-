import React, { useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import type { GambitsByRole, GambitStat } from '../utils/gambitDetector';
import type { OpeningSummary } from '../types/chess';
import { INITIAL_FEN } from '../utils/chessAnalytics';

interface GambitsTrapsPanelProps {
  playerUsername: string;
  gambits: GambitsByRole;
  onExploreLine: (opening: OpeningSummary) => void;
}

function formatRelativeAgo(unixSeconds: number): string {
  if (!unixSeconds) return 'reciente';
  const diffSec = Math.max(0, Math.floor(Date.now() / 1000) - unixSeconds);
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `hace ${Math.max(1, mins)} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `hace ${days} d`;
  const months = Math.floor(days / 30);
  if (months < 12) return `hace ${months} m`;
  const years = Math.floor(months / 12);
  return `hace ${years} a`;
}

function computeDisplayPercentages(wins: number, draws: number, losses: number) {
  const total = wins + draws + losses;
  if (total === 0) return { w: 0, d: 0, l: 0 };
  const rawW = (wins / total) * 100;
  const rawD = (draws / total) * 100;
  const rawL = (losses / total) * 100;

  let w = wins > 0 ? Math.round(rawW) : 0;
  let d = draws > 0 ? Math.round(rawD) : 0;
  let l = losses > 0 ? Math.round(rawL) : 0;

  // Ensure sum is 100 across active buckets
  const diff = 100 - (w + d + l);
  if (diff !== 0) {
    if (l >= w && l >= d && losses > 0) l += diff;
    else if (w >= d && wins > 0) w += diff;
    else if (draws > 0) d += diff;
  }

  return { w, d, l };
}

export const GambitsTrapsPanel: React.FC<GambitsTrapsPanelProps> = ({
  playerUsername,
  gambits,
  onExploreLine,
}) => {
  const [colorView, setColorView] = useState<'white' | 'black'>('white');

  const usedList = colorView === 'white' ? gambits.usedAsWhite : gambits.usedAsBlack;
  const sufferedList = colorView === 'white' ? gambits.sufferedAsWhite : gambits.sufferedAsBlack;

  const colorLabel = colorView === 'white' ? 'con blancas' : 'con negras';

  const handleOpenInStudio = (item: GambitStat) => {
    onExploreLine({
      key: `gambit-${item.id}-${colorView}`,
      eco: item.eco,
      name: item.name,
      color: colorView,
      games: item.games,
      wins: item.wins,
      draws: item.draws,
      losses: item.losses,
      winRate: item.games > 0 ? (item.wins / item.games) * 100 : 0,
      scoreRate: item.scoreRate,
      avgOpponentRating: 0,
      sampleMoves: item.sampleMoves,
      firstFen: INITIAL_FEN,
    });
  };

  const renderColumn = (
    title: string,
    list: GambitStat[],
    mode: 'used' | 'suffered'
  ) => (
    <div className="p-5 flex flex-col">
      <div className="flex items-baseline gap-2 mb-3">
        <h3 className="text-lg font-display font-bold text-[#f4d8cd]">{title}</h3>
        <span className="text-xs font-medium text-[#f4d8cd]/60">
          {playerUsername} {colorLabel}
        </span>
      </div>

      {list.length === 0 ? (
        <div className="py-8 text-center text-xs text-[#f4d8cd]/55 border-t border-[#f4d8cd]/10">
          {mode === 'used'
            ? `No se detectaron gambitos ni trampas lanzados por ${playerUsername} ${colorLabel}.`
            : `No se detectaron gambitos ni trampas jugados contra ${playerUsername} ${colorLabel}.`}
        </div>
      ) : (
        <div className="w-full">
          {/* Table Header matching reference layout */}
          <div className="grid grid-cols-[minmax(0,1fr)_52px_148px] sm:grid-cols-[minmax(0,1fr)_56px_172px] items-center gap-3 pb-2 border-b border-[#f4d8cd]/12 text-[11px] font-medium text-[#f4d8cd]/55">
            <span>Gambito / trampa</span>
            <span className="text-right">Veces</span>
            <span className="text-center">V · T · D después</span>
          </div>

          <div className="divide-y divide-[#f4d8cd]/10">
            {list.slice(0, 8).map((item) => {
              const pct = computeDisplayPercentages(item.wins, item.draws, item.losses);

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleOpenInStudio(item)}
                  title={`Abrir ${item.name} en Estudio (${item.wins}V - ${item.draws}T - ${item.losses}D)`}
                  className="w-full text-left grid grid-cols-[minmax(0,1fr)_52px_148px] sm:grid-cols-[minmax(0,1fr)_56px_172px] items-center gap-3 py-3 px-1 -mx-1 rounded-md hover:bg-[#151b19]/55 transition-colors group"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-semibold text-[#f4d8cd] truncate group-hover:text-[#edb183] transition-colors">
                        {item.name}
                      </span>
                      <ArrowUpRight className="w-3.5 h-3.5 text-[#f4d8cd]/40 group-hover:text-[#edb183] shrink-0 transition-colors" />
                    </div>
                    <div className="text-xs text-[#f4d8cd]/55 mt-0.5 truncate">
                      {item.kind} · {formatRelativeAgo(item.lastPlayedAt)}
                    </div>
                  </div>

                  <div className="text-right text-sm font-mono font-semibold tabular-nums text-[#f4d8cd]">
                    {item.games}×
                  </div>

                  <div
                    className="h-6 w-full rounded-[4px] overflow-hidden flex bg-[#09090b] border border-[#f4d8cd]/25 font-mono text-[11px] font-bold tabular-nums select-none"
                    aria-label={`${pct.w}% victorias, ${pct.d}% tablas, ${pct.l}% derrotas`}
                  >
                    {item.wins > 0 && (
                      <div
                        style={{ width: `${pct.w}%` }}
                        className="h-full bg-white text-[#09090b] flex items-center justify-center px-1"
                      >
                        {pct.w >= 14 ? `${pct.w}%` : ''}
                      </div>
                    )}
                    {item.draws > 0 && (
                      <div
                        style={{ width: `${pct.d}%` }}
                        className="h-full bg-[#737373] text-white flex items-center justify-center px-1 border-x border-[#09090b]/35"
                      >
                        {pct.d >= 14 ? `${pct.d}%` : ''}
                      </div>
                    )}
                    {item.losses > 0 && (
                      <div
                        style={{ width: `${pct.l}%` }}
                        className="h-full bg-[#09090b] text-white flex items-center justify-center px-1"
                      >
                        {pct.l >= 14 ? `${pct.l}%` : ''}
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <section className="bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl overflow-hidden">
      {/* Top Bar with Explicit White/Black Attribution */}
      <div className="px-5 py-3 bg-[#151b19]/60 border-b border-[#f4d8cd]/12 flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-[#f4d8cd]/70">
          Gambitos y trampas reales de{' '}
          <span className="font-semibold text-[#f4d8cd]">{playerUsername}</span> · haz clic en cualquier fila para abrirla en Estudio
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#151b19] rounded-lg border border-[#f4d8cd]/10">
          <button
            type="button"
            onClick={() => setColorView('white')}
            className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              colorView === 'white'
                ? 'bg-[#f4d8cd] text-[#1c2321]'
                : 'text-[#f4d8cd]/70 hover:text-[#f4d8cd]'
            }`}
          >
            {playerUsername} · Blancas
          </button>
          <button
            type="button"
            onClick={() => setColorView('black')}
            className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              colorView === 'black'
                ? 'bg-[#edb183] text-[#1c2321]'
                : 'text-[#f4d8cd]/70 hover:text-[#f4d8cd]'
            }`}
          >
            {playerUsername} · Negras
          </button>
        </div>
      </div>

      {/* Exact 2-column Split Matching User's Reference Image */}
      <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-[#f4d8cd]/12">
        {renderColumn('Gambitos y trampas usados', usedList, 'used')}
        {renderColumn('Gambitos y trampas sufridos', sufferedList, 'suffered')}
      </div>
    </section>
  );
};
