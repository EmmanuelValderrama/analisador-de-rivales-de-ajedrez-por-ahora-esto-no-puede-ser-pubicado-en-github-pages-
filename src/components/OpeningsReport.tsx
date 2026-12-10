import React, { useMemo, useState } from 'react';
import { Search, ArrowUpRight } from 'lucide-react';
import type { OpeningSummary } from '../types/chess';

interface OpeningsReportProps {
  playerUsername: string;
  whiteOpenings: OpeningSummary[];
  blackOpenings: OpeningSummary[];
  onExploreOpening: (opening: OpeningSummary) => void;
}

export const OpeningsReport: React.FC<OpeningsReportProps> = ({
  playerUsername,
  whiteOpenings,
  blackOpenings,
  onExploreOpening,
}) => {
  const [colorTab, setColorTab] = useState<'white' | 'black'>('white');
  const [sortBy, setSortBy] = useState<'games' | 'worst' | 'best'>('games');
  const [query, setQuery] = useState('');
  const [showAllRows, setShowAllRows] = useState(false);

  const rows = useMemo(() => {
    const source = colorTab === 'white' ? whiteOpenings : blackOpenings;
    const q = query.trim().toLowerCase();
    const filtered = q
      ? source.filter(
          (o) =>
            o.name.toLowerCase().includes(q) ||
            o.eco.toLowerCase().includes(q) ||
            o.sampleMoves.join(' ').toLowerCase().includes(q)
        )
      : source;

    return [...filtered].sort((a, b) => {
      if (sortBy === 'worst') return a.scoreRate - b.scoreRate || b.games - a.games;
      if (sortBy === 'best') return b.scoreRate - a.scoreRate || b.games - a.games;
      return b.games - a.games;
    });
  }, [colorTab, whiteOpenings, blackOpenings, sortBy, query]);

  const visibleRows = showAllRows ? rows : rows.slice(0, 100);

  return (
    <div className="bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl p-4 sm:p-5 flex flex-col gap-4">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-[#f4d8cd]/12">
        <div className="flex items-center gap-2 flex-wrap max-w-full">
          <div className="flex items-center gap-1 p-1 bg-[#151b19] rounded-lg border border-[#f4d8cd]/10 overflow-x-auto no-scrollbar max-w-full">
            <button
              type="button"
              onClick={() => setColorTab('white')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 max-w-[230px] truncate ${
                colorTab === 'white'
                  ? 'bg-[#f4d8cd] text-[#1c2321]'
                  : 'text-[#f4d8cd]/70 hover:text-[#f4d8cd]'
              }`}
              title={`${playerUsername} jugando con Blancas`}
            >
              {playerUsername} con Blancas ({whiteOpenings.length})
            </button>
            <button
              type="button"
              onClick={() => setColorTab('black')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 max-w-[230px] truncate ${
                colorTab === 'black'
                  ? 'bg-[#edb183] text-[#1c2321]'
                  : 'text-[#f4d8cd]/70 hover:text-[#f4d8cd]'
              }`}
              title={`${playerUsername} jugando con Negras`}
            >
              {playerUsername} con Negras ({blackOpenings.length})
            </button>
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#151b19] rounded-lg border border-[#f4d8cd]/10 overflow-x-auto no-scrollbar max-w-full">
            <button
              type="button"
              onClick={() => setSortBy('games')}
              className={`px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                sortBy === 'games' ? 'bg-[#e75a7c] text-[#1c2321]' : 'text-[#f4d8cd]/70 hover:text-[#f4d8cd]'
              }`}
            >
              Frecuencia
            </button>
            <button
              type="button"
              onClick={() => setSortBy('worst')}
              className={`px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                sortBy === 'worst' ? 'bg-[#f15152] text-[#1c2321]' : 'text-[#f4d8cd]/70 hover:text-[#f4d8cd]'
              }`}
            >
              Puntos débiles
            </button>
            <button
              type="button"
              onClick={() => setSortBy('best')}
              className={`px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                sortBy === 'best' ? 'bg-[#edb183] text-[#1c2321]' : 'text-[#f4d8cd]/70 hover:text-[#f4d8cd]'
              }`}
            >
              Más sólidas
            </button>
          </div>
        </div>

        <div className="relative w-full md:w-64">
          <Search className="w-3.5 h-3.5 text-[#f4d8cd]/45 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filtrar apertura o código ECO..."
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#151b19] border border-[#f4d8cd]/15 rounded-lg text-[#f4d8cd] placeholder:text-[#f4d8cd]/40 focus:outline-none focus:border-[#e75a7c]"
          />
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="py-12 text-center text-sm text-[#f4d8cd]/60">
          No se encontraron aperturas con ese criterio.
        </div>
      ) : (
        <>
          {/* Mobile Card List */}
          <div className="md:hidden flex flex-col divide-y divide-[#f4d8cd]/10">
            {visibleRows.map((op) => {
              const wPct = (op.wins / op.games) * 100;
              const dPct = (op.draws / op.games) * 100;
              const lPct = (op.losses / op.games) * 100;

              return (
                <div key={op.key} className="py-3.5 flex flex-col gap-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-xs text-[#edb183] shrink-0">{op.eco}</span>
                        <span className="text-sm font-medium text-[#f4d8cd] truncate">{op.name}</span>
                      </div>
                      {op.sampleMoves.length > 0 && (
                        <div className="mt-0.5 text-[11px] font-mono text-[#f4d8cd]/50 truncate">
                          {op.sampleMoves.join(' ')}
                        </div>
                      )}
                    </div>

                    <div className="text-right shrink-0">
                      <div
                        className={`text-sm font-mono tabular-nums font-bold ${
                          op.scoreRate >= 55
                            ? 'text-[#edb183]'
                            : op.scoreRate < 45
                            ? 'text-[#f15152]'
                            : 'text-[#f4d8cd]'
                        }`}
                      >
                        {op.scoreRate.toFixed(1)}%
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-[#f4d8cd]/55">
                        {op.games} p. {op.avgOpponentRating ? `· ${op.avgOpponentRating}` : ''}
                      </div>
                    </div>
                  </div>

                  <div className="flex h-3 w-full rounded-sm overflow-hidden bg-[#09090b] border border-[#f4d8cd]/25">
                    {wPct > 0 && <div style={{ width: `${wPct}%` }} className="bg-white" />}
                    {dPct > 0 && <div style={{ width: `${dPct}%` }} className="bg-[#737373]" />}
                    {lPct > 0 && <div style={{ width: `${lPct}%` }} className="bg-[#09090b]" />}
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums text-[#f4d8cd]/75">
                      <span>{op.wins}V</span>
                      <span>{op.draws}E</span>
                      <span>{op.losses}D</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onExploreOpening(op)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#1c2321] bg-[#e75a7c] hover:bg-[#f4d8cd] rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      Estudio
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#f4d8cd]/12 text-[11px] font-medium text-[#f4d8cd]/60">
                  <th className="py-2.5 px-3">ECO</th>
                  <th className="py-2.5 px-3">Apertura y primeras jugadas</th>
                  <th className="py-2.5 px-3 text-right">Partidas</th>
                  <th className="py-2.5 px-3 text-right">Elo medio rival</th>
                  <th className="py-2.5 px-3 w-52">
                    <div>Distribución V / E / D</div>
                  </th>
                  <th className="py-2.5 px-3 text-right">Efectividad</th>
                  <th className="py-2.5 px-3 text-right">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f4d8cd]/10 text-sm">
                {visibleRows.map((op) => {
                  const wPct = (op.wins / op.games) * 100;
                  const dPct = (op.draws / op.games) * 100;
                  const lPct = (op.losses / op.games) * 100;

                  return (
                    <tr key={op.key} className="hover:bg-[#1c2321]/55 transition-colors">
                      <td className="py-3 px-3 font-mono text-xs text-[#edb183] align-top">
                        {op.eco}
                      </td>
                      <td className="py-3 px-3 align-top">
                        <div className="font-medium text-[#f4d8cd]">{op.name}</div>
                        {op.sampleMoves.length > 0 && (
                          <div className="mt-0.5 text-xs font-mono text-[#f4d8cd]/50">
                            {op.sampleMoves.join(' ')}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-[#f4d8cd] align-top">
                        {op.games}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-[#f4d8cd]/65 align-top">
                        {op.avgOpponentRating || '—'}
                      </td>
                      <td className="py-3 px-3 align-top">
                        <div className="flex h-3 w-full rounded-sm overflow-hidden bg-[#09090b] border border-[#f4d8cd]/25 mt-1">
                          {wPct > 0 && (
                            <div
                              style={{ width: `${wPct}%` }}
                              className="bg-white"
                              title={`Victorias: ${op.wins} (${wPct.toFixed(0)}%)`}
                            />
                          )}
                          {dPct > 0 && (
                            <div
                              style={{ width: `${dPct}%` }}
                              className="bg-[#737373]"
                              title={`Empates: ${op.draws} (${dPct.toFixed(0)}%)`}
                            />
                          )}
                          {lPct > 0 && (
                            <div
                              style={{ width: `${lPct}%` }}
                              className="bg-[#09090b]"
                              title={`Derrotas: ${op.losses} (${lPct.toFixed(0)}%)`}
                            />
                          )}
                        </div>
                        <div className="mt-1.5 flex items-center justify-between text-[11px] font-mono tabular-nums text-[#f4d8cd]/75">
                          <span className="inline-flex items-center gap-1">
                            <span className="w-2 h-2 rounded-[2px] bg-white border border-[#f4d8cd]/40 inline-block" />
                            {op.wins}V
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <span className="w-2 h-2 rounded-[2px] bg-[#737373] border border-[#f4d8cd]/30 inline-block" />
                            {op.draws}E
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <span className="w-2 h-2 rounded-[2px] bg-[#09090b] border border-[#f4d8cd]/45 inline-block" />
                            {op.losses}D
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold align-top">
                        <span
                          className={
                            op.scoreRate >= 55
                              ? 'text-[#edb183]'
                              : op.scoreRate < 45
                              ? 'text-[#f15152]'
                              : 'text-[#f4d8cd]'
                          }
                        >
                          {op.scoreRate.toFixed(1)}%
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right align-top">
                        <button
                          type="button"
                          onClick={() => onExploreOpening(op)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#1c2321] bg-[#e75a7c] hover:bg-[#f4d8cd] rounded-lg transition-colors whitespace-nowrap shrink-0"
                        >
                          Estudio
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {rows.length > 100 && (
            <div className="pt-3 border-t border-[#f4d8cd]/12 flex items-center justify-between gap-3 text-xs text-[#f4d8cd]/70">
              <span className="font-mono tabular-nums">
                Mostrando {visibleRows.length} de {rows.length} aperturas
              </span>
              <button
                type="button"
                onClick={() => setShowAllRows((v) => !v)}
                className="px-3 py-1.5 rounded-lg bg-[#151b19] border border-[#f4d8cd]/15 text-[#f4d8cd] hover:bg-[#1c2321] transition-colors"
              >
                {showAllRows ? 'Ver menos' : `Ver todas (${rows.length})`}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};
