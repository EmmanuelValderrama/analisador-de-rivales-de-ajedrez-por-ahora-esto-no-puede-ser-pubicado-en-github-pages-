import React, { useMemo, useState } from 'react';
import {
  Users,
  Search,
  ChevronDown,
  ChevronUp,
  Play,
  ArrowUpRight,
  ListFilter,
} from 'lucide-react';
import type { NormalizedGame, Platform } from '../types/chess';
import {
  computeFrequentOpponents,
  type FrequentOpponentStat,
} from '../utils/frequentOpponents';
import { translateOpeningName } from '../utils/ecoNamesEs';

interface FrequentOpponentsPanelProps {
  playerUsername: string;
  platform: Platform;
  games: NormalizedGame[];
  onWatchGame: (game: NormalizedGame) => void;
  onScoutOpponent: (username: string, platform: Platform) => void;
  onFilterGamesByOpponent: (opponentName: string) => void;
}

type SortMode = 'games' | 'nemesis' | 'best' | 'recent';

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

function formatShortDate(unixSeconds: number): string {
  if (!unixSeconds) return '—';
  return new Date(unixSeconds * 1000).toLocaleDateString('es-ES', {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
  });
}

function computeDisplayPercentages(wins: number, draws: number, losses: number) {
  const total = wins + draws + losses;
  if (total === 0) return { w: 0, d: 0, l: 0 };
  let w = wins > 0 ? Math.round((wins / total) * 100) : 0;
  let d = draws > 0 ? Math.round((draws / total) * 100) : 0;
  let l = losses > 0 ? Math.round((losses / total) * 100) : 0;

  const diff = 100 - (w + d + l);
  if (diff !== 0) {
    if (l >= w && l >= d && losses > 0) l += diff;
    else if (w >= d && wins > 0) w += diff;
    else if (draws > 0) d += diff;
  }
  return { w, d, l };
}

function isScoutableUsername(name: string): boolean {
  const lower = name.trim().toLowerCase();
  return (
    Boolean(lower) &&
    lower !== '?' &&
    lower !== 'anonymous' &&
    lower !== 'anónimo' &&
    !lower.startsWith('stockfish')
  );
}

export const FrequentOpponentsPanel: React.FC<FrequentOpponentsPanelProps> = ({
  playerUsername,
  platform,
  games,
  onWatchGame,
  onScoutOpponent,
  onFilterGamesByOpponent,
}) => {
  const [colorFilter, setColorFilter] = useState<'all' | 'white' | 'black'>('all');
  const [sortMode, setSortMode] = useState<SortMode>('games');
  const [onlyRepeat, setOnlyRepeat] = useState<boolean>(true);
  const [searchText, setSearchText] = useState<string>('');
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [showAllRows, setShowAllRows] = useState<boolean>(false);

  const summary = useMemo(
    () => computeFrequentOpponents(games, colorFilter),
    [games, colorFilter]
  );

  const effectiveOnlyRepeat = onlyRepeat && summary.repeatOpponentsCount > 0;

  const filteredList = useMemo<FrequentOpponentStat[]>(() => {
    const q = searchText.trim().toLowerCase();
    const base = summary.opponents.filter((opp) => {
      if (effectiveOnlyRepeat && opp.games < 2) return false;
      if (q && !opp.opponentName.toLowerCase().includes(q)) return false;
      return true;
    });

    const sorted = [...base].sort((a, b) => {
      if (sortMode === 'nemesis') {
        if (a.scoreRate !== b.scoreRate) return a.scoreRate - b.scoreRate;
        return b.games - a.games;
      }
      if (sortMode === 'best') {
        if (b.scoreRate !== a.scoreRate) return b.scoreRate - a.scoreRate;
        return b.games - a.games;
      }
      if (sortMode === 'recent') {
        return b.lastPlayedAt - a.lastPlayedAt;
      }
      if (b.games !== a.games) return b.games - a.games;
      return b.lastPlayedAt - a.lastPlayedAt;
    });

    return sorted;
  }, [summary.opponents, effectiveOnlyRepeat, searchText, sortMode]);

  const visibleRows = showAllRows ? filteredList : filteredList.slice(0, 8);

  if (summary.uniqueOpponentsCount === 0) return null;

  const colorDescription =
    colorFilter === 'all'
      ? 'Blancas y Negras'
      : colorFilter === 'white'
      ? `${playerUsername} con Blancas`
      : `${playerUsername} con Negras`;

  return (
    <section className="bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl overflow-hidden">
      {/* Header Strip */}
      <div className="px-5 py-4 bg-[#151b19]/60 border-b border-[#f4d8cd]/12 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[#edb183]" />
            <h3 className="text-lg font-display font-bold text-[#f4d8cd]">
              Rivales frecuentes
            </h3>
            <span className="text-xs font-mono tabular-nums text-[#edb183]">
              · {colorDescription}
            </span>
          </div>
          <p className="text-xs text-[#f4d8cd]/65 mt-0.5 font-mono tabular-nums">
            {summary.repeatOpponentsCount > 0
              ? `${summary.repeatOpponentsCount} rivales repetidos (2+ partidas, ${summary.totalRepeatGames} enfrentamientos) de ${summary.uniqueOpponentsCount.toLocaleString('es-ES')} oponentes`
              : `${summary.uniqueOpponentsCount.toLocaleString('es-ES')} oponentes únicos en esta muestra`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-[#151b19] rounded-lg border border-[#f4d8cd]/10">
            <button
              type="button"
              onClick={() => setColorFilter('all')}
              className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                colorFilter === 'all'
                  ? 'bg-[#e75a7c] text-[#1c2321]'
                  : 'text-[#f4d8cd]/70 hover:text-[#f4d8cd]'
              }`}
            >
              Todos
            </button>
            <button
              type="button"
              onClick={() => setColorFilter('white')}
              className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                colorFilter === 'white'
                  ? 'bg-[#f4d8cd] text-[#1c2321]'
                  : 'text-[#f4d8cd]/70 hover:text-[#f4d8cd]'
              }`}
            >
              {playerUsername} · Blancas
            </button>
            <button
              type="button"
              onClick={() => setColorFilter('black')}
              className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                colorFilter === 'black'
                  ? 'bg-[#edb183] text-[#1c2321]'
                  : 'text-[#f4d8cd]/70 hover:text-[#f4d8cd]'
              }`}
            >
              {playerUsername} · Negras
            </button>
          </div>
        </div>
      </div>

      {/* Highlights Strip (Most Faced, Nemesis, Favorite) */}
      {(summary.mostFaced || summary.nemesis || summary.favorite) && (
        <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[#f4d8cd]/12 border-b border-[#f4d8cd]/12 bg-[#151b19]/35">
          <div className="p-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[11px] text-[#f4d8cd]/55">Rival más habitual</div>
              {summary.mostFaced ? (
                <>
                  <div className="text-sm font-semibold text-[#f4d8cd] truncate mt-0.5">
                    {summary.mostFaced.opponentName}{' '}
                    {summary.mostFaced.lastOpponentRating > 0 && (
                      <span className="font-mono text-xs font-normal text-[#f4d8cd]/55">
                        ({summary.mostFaced.lastOpponentRating})
                      </span>
                    )}
                  </div>
                  <div className="text-xs font-mono tabular-nums text-[#edb183] mt-0.5">
                    {summary.mostFaced.games}× · {summary.mostFaced.wins}V-
                    {summary.mostFaced.draws}E-{summary.mostFaced.losses}D (
                    {summary.mostFaced.scoreRate.toFixed(0)}%)
                  </div>
                </>
              ) : (
                <div className="text-xs text-[#f4d8cd]/50 mt-1">Sin datos suficientes</div>
              )}
            </div>
            {summary.mostFaced && isScoutableUsername(summary.mostFaced.opponentName) && (
              <button
                type="button"
                onClick={() => onScoutOpponent(summary.mostFaced!.opponentName, platform)}
                className="px-2.5 py-1 text-[11px] font-semibold text-[#1c2321] bg-[#edb183] hover:bg-[#f4d8cd] rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                Analizar
              </button>
            )}
          </div>

          <div className="p-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[11px] text-[#f4d8cd]/55">
                Némesis frecuente de {playerUsername}
              </div>
              {summary.nemesis ? (
                <>
                  <div className="text-sm font-semibold text-[#f4d8cd] truncate mt-0.5">
                    {summary.nemesis.opponentName}{' '}
                    {summary.nemesis.lastOpponentRating > 0 && (
                      <span className="font-mono text-xs font-normal text-[#f4d8cd]/55">
                        ({summary.nemesis.lastOpponentRating})
                      </span>
                    )}
                  </div>
                  <div className="text-xs font-mono tabular-nums text-[#f15152] mt-0.5">
                    {summary.nemesis.scoreRate.toFixed(0)}% pts · {summary.nemesis.wins}V-
                    {summary.nemesis.draws}E-{summary.nemesis.losses}D ({summary.nemesis.games} p.)
                  </div>
                </>
              ) : (
                <div className="text-xs text-[#f4d8cd]/50 mt-1">
                  Sin némesis repetida (&lt;50%) en esta muestra
                </div>
              )}
            </div>
            {summary.nemesis && isScoutableUsername(summary.nemesis.opponentName) && (
              <button
                type="button"
                onClick={() => onScoutOpponent(summary.nemesis!.opponentName, platform)}
                className="px-2.5 py-1 text-[11px] font-semibold text-[#f4d8cd] bg-[#151b19] hover:bg-[#1c2321] border border-[#f4d8cd]/15 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                Analizar
              </button>
            )}
          </div>

          <div className="p-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[11px] text-[#f4d8cd]/55">
                Rival más favorable para {playerUsername}
              </div>
              {summary.favorite ? (
                <>
                  <div className="text-sm font-semibold text-[#f4d8cd] truncate mt-0.5">
                    {summary.favorite.opponentName}{' '}
                    {summary.favorite.lastOpponentRating > 0 && (
                      <span className="font-mono text-xs font-normal text-[#f4d8cd]/55">
                        ({summary.favorite.lastOpponentRating})
                      </span>
                    )}
                  </div>
                  <div className="text-xs font-mono tabular-nums text-[#edb183] mt-0.5">
                    {summary.favorite.scoreRate.toFixed(0)}% pts · {summary.favorite.wins}V-
                    {summary.favorite.draws}E-{summary.favorite.losses}D ({summary.favorite.games} p.)
                  </div>
                </>
              ) : (
                <div className="text-xs text-[#f4d8cd]/50 mt-1">
                  Sin rivales repetidos &gt;50% en esta muestra
                </div>
              )}
            </div>
            {summary.favorite && isScoutableUsername(summary.favorite.opponentName) && (
              <button
                type="button"
                onClick={() => onScoutOpponent(summary.favorite!.opponentName, platform)}
                className="px-2.5 py-1 text-[11px] font-semibold text-[#f4d8cd] bg-[#151b19] hover:bg-[#1c2321] border border-[#f4d8cd]/15 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                Analizar
              </button>
            )}
          </div>
        </div>
      )}

      {/* Filter & Sort Controls */}
      <div className="px-4 sm:px-5 py-3 border-b border-[#f4d8cd]/10 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 max-w-full">
          {summary.repeatOpponentsCount > 0 && (
            <div className="flex items-center gap-1 p-1 bg-[#151b19] rounded-lg border border-[#f4d8cd]/10 overflow-x-auto no-scrollbar max-w-full">
              <button
                type="button"
                onClick={() => setOnlyRepeat(true)}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap ${
                  onlyRepeat
                    ? 'bg-[#e75a7c] text-[#1c2321]'
                    : 'text-[#f4d8cd]/70 hover:text-[#f4d8cd]'
                }`}
              >
                Repetidos 2+ ({summary.repeatOpponentsCount})
              </button>
              <button
                type="button"
                onClick={() => setOnlyRepeat(false)}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap ${
                  !onlyRepeat
                    ? 'bg-[#e75a7c] text-[#1c2321]'
                    : 'text-[#f4d8cd]/70 hover:text-[#f4d8cd]'
                }`}
              >
                Todos ({summary.uniqueOpponentsCount})
              </button>
            </div>
          )}

          <select
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as SortMode)}
            aria-label="Ordenar rivales"
            className="px-2.5 py-1.5 text-xs bg-[#151b19] border border-[#f4d8cd]/15 rounded-lg text-[#f4d8cd] focus:outline-none focus:border-[#e75a7c]"
          >
            <option value="games">Más partidas</option>
            <option value="nemesis">Peor balance (némesis)</option>
            <option value="best">Mejor balance</option>
            <option value="recent">Más recientes</option>
          </select>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-[#f4d8cd]/45 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Buscar rival..."
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#151b19] border border-[#f4d8cd]/15 rounded-lg text-[#f4d8cd] placeholder:text-[#f4d8cd]/40 focus:outline-none focus:border-[#e75a7c]"
          />
        </div>
      </div>

      {/* Opponents List */}
      {filteredList.length === 0 ? (
        <div className="py-10 px-5 text-center text-xs text-[#f4d8cd]/55">
          No hay rivales que coincidan con los filtros actuales.
        </div>
      ) : (
        <div className="p-4 sm:p-5">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#f4d8cd]/12 text-[11px] font-medium text-[#f4d8cd]/60">
                  <th className="pb-2.5 pr-3">Rival</th>
                  <th className="pb-2.5 px-3 text-right">Elo</th>
                  <th className="pb-2.5 px-3 text-right">Partidas</th>
                  <th className="pb-2.5 px-3 text-center w-[176px]">
                    V · E · D ({playerUsername})
                  </th>
                  <th className="pb-2.5 pl-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f4d8cd]/10 text-xs">
                {visibleRows.map((opp) => {
                  const pct = computeDisplayPercentages(opp.wins, opp.draws, opp.losses);
                  const isExpanded = expandedKey === opp.key;
                  const canScout = isScoutableUsername(opp.opponentName);

                  return (
                    <React.Fragment key={opp.key}>
                      <tr
                        onClick={() =>
                          setExpandedKey((prev) => (prev === opp.key ? null : opp.key))
                        }
                        className={`cursor-pointer transition-colors ${
                          isExpanded ? 'bg-[#151b19]/70' : 'hover:bg-[#151b19]/45'
                        }`}
                      >
                        <td className="py-3 pr-3 min-w-[200px]">
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm font-semibold text-[#f4d8cd]">
                              {opp.opponentName}
                            </span>
                            {isExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5 text-[#edb183]" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5 text-[#f4d8cd]/40" />
                            )}
                          </div>
                          <div className="text-[11px] text-[#f4d8cd]/55 mt-0.5 truncate max-w-[340px]">
                            {opp.topOpening
                              ? `${opp.topOpening.eco} ${opp.topOpening.name}`
                              : 'Sin apertura'}
                            {' · '}
                            {formatRelativeAgo(opp.lastPlayedAt)}
                          </div>
                        </td>

                        <td className="py-3 px-3 text-right font-mono tabular-nums text-[#f4d8cd]/80 whitespace-nowrap">
                          {opp.lastOpponentRating > 0 ? opp.lastOpponentRating : '—'}
                        </td>

                        <td className="py-3 px-3 text-right whitespace-nowrap">
                          <div className="font-mono font-semibold tabular-nums text-[#f4d8cd]">
                            {opp.games}×
                          </div>
                          {colorFilter === 'all' && (
                            <div className="text-[10px] font-mono tabular-nums text-[#f4d8cd]/50">
                              {opp.whiteGames}B / {opp.blackGames}N
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-3 w-[176px]">
                          <div
                            className="h-6 w-full min-w-[144px] rounded-[4px] overflow-hidden flex bg-[#09090b] border border-[#f4d8cd]/25 font-mono text-[11px] font-bold tabular-nums select-none"
                            title={`${playerUsername}: ${opp.wins} victorias, ${opp.draws} tablas, ${opp.losses} derrotas (${opp.scoreRate.toFixed(1)}% pts)`}
                          >
                            {opp.wins > 0 && (
                              <div
                                style={{ width: `${pct.w}%` }}
                                className="h-full bg-white text-[#09090b] flex items-center justify-center px-1"
                              >
                                {pct.w >= 15 ? `${pct.w}%` : ''}
                              </div>
                            )}
                            {opp.draws > 0 && (
                              <div
                                style={{ width: `${pct.d}%` }}
                                className="h-full bg-[#737373] text-white flex items-center justify-center px-1 border-x border-[#09090b]/35"
                              >
                                {pct.d >= 15 ? `${pct.d}%` : ''}
                              </div>
                            )}
                            {opp.losses > 0 && (
                              <div
                                style={{ width: `${pct.l}%` }}
                                className="h-full bg-[#09090b] text-white flex items-center justify-center px-1"
                              >
                                {pct.l >= 15 ? `${pct.l}%` : ''}
                              </div>
                            )}
                          </div>
                        </td>

                        <td className="py-3 pl-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onFilterGamesByOpponent(opp.opponentName);
                              }}
                              title={`Ver partidas contra ${opp.opponentName}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#f4d8cd] bg-[#151b19] hover:bg-[#1c2321] border border-[#f4d8cd]/15 rounded-md transition-colors"
                            >
                              <ListFilter className="w-3 h-3" />
                              Partidas
                            </button>
                            {canScout && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onScoutOpponent(opp.opponentName, platform);
                                }}
                                title={`Abrir informe completo de ${opp.opponentName}`}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#1c2321] bg-[#e75a7c] hover:bg-[#f4d8cd] rounded-md transition-colors"
                              >
                                Analizar
                                <ArrowUpRight className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-[#151b19]/85">
                          <td colSpan={5} className="px-4 py-3">
                            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 mb-2 border-b border-[#f4d8cd]/10 text-[11px] text-[#f4d8cd]/70">
                              <span>
                                Cara a cara de{' '}
                                <strong className="text-[#f4d8cd]">{playerUsername}</strong> vs{' '}
                                <strong className="text-[#edb183]">{opp.opponentName}</strong>:{' '}
                                <span className="font-mono">
                                  {opp.wins}V · {opp.draws}E · {opp.losses}D
                                </span>{' '}
                                ({opp.scoreRate.toFixed(1)}% efectividad)
                              </span>
                              <span className="font-mono text-[#f4d8cd]/55">
                                {opp.whiteGames > 0 &&
                                  `Con Blancas: ${opp.whiteWins}V-${opp.whiteDraws}E-${opp.whiteLosses}D`}
                                {opp.whiteGames > 0 && opp.blackGames > 0 ? ' · ' : ''}
                                {opp.blackGames > 0 &&
                                  `Con Negras: ${opp.blackWins}V-${opp.blackDraws}E-${opp.blackLosses}D`}
                              </span>
                            </div>

                            <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                              {opp.recentGames.map((g) => (
                                <div
                                  key={g.id}
                                  className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-md bg-[#232b29]/75 border border-[#f4d8cd]/8 text-xs"
                                >
                                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                                    <span
                                      className={`font-semibold w-14 shrink-0 ${
                                        g.result === 'win'
                                          ? 'text-[#edb183]'
                                          : g.result === 'loss'
                                          ? 'text-[#f15152]'
                                          : 'text-[#f4d8cd]/75'
                                      }`}
                                    >
                                      {g.result === 'win'
                                        ? 'Victoria'
                                        : g.result === 'loss'
                                        ? 'Derrota'
                                        : 'Tablas'}
                                    </span>
                                    <span className="text-[#f4d8cd]/70 shrink-0">
                                      {g.playerColor === 'white'
                                        ? `${playerUsername}: Blancas`
                                        : `${playerUsername}: Negras`}
                                    </span>
                                    <span className="text-[#f4d8cd]/40">·</span>
                                    <span className="text-[#f4d8cd]/85 truncate max-w-[260px]">
                                      <span className="font-mono text-[#edb183] mr-1">
                                        {g.eco}
                                      </span>
                                      {translateOpeningName(g.openingName)}
                                    </span>
                                    <span className="text-[#f4d8cd]/45 font-mono text-[11px] shrink-0">
                                      {formatShortDate(g.endTime)}
                                    </span>
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() => onWatchGame(g)}
                                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#1c2321] bg-[#edb183] hover:bg-[#f4d8cd] rounded transition-colors shrink-0"
                                  >
                                    <Play className="w-3 h-3" />
                                    Estudio
                                  </button>
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          {filteredList.length > 8 && (
            <div className="mt-4 pt-3 border-t border-[#f4d8cd]/10 flex items-center justify-between text-xs">
              <span className="text-[#f4d8cd]/55 font-mono tabular-nums">
                Mostrando {visibleRows.length} de {filteredList.length} rivales
              </span>
              <button
                type="button"
                onClick={() => setShowAllRows((v) => !v)}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#f4d8cd] bg-[#151b19] hover:bg-[#1c2321] border border-[#f4d8cd]/15 rounded-lg transition-colors"
              >
                {showAllRows ? (
                  <>
                    Ver menos
                    <ChevronUp className="w-3.5 h-3.5" />
                  </>
                ) : (
                  <>
                    Ver todos ({filteredList.length})
                    <ChevronDown className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
