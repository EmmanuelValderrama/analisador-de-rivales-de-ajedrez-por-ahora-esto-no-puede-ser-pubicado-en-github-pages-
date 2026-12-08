import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  GitCompareArrows,
  RotateCw,
  Search,
  ShieldAlert,
  Sparkles,
  Swords,
  UserCheck,
} from 'lucide-react';
import type {
  NormalizedGame,
  OpeningSummary,
  Platform,
  PlayerProfile,
  TimeClass,
  TreeMoveStat,
} from '../types/chess';
import {
  computeRepertoireCross,
  type RepertoireCollisionLine,
} from '../utils/repertoireCross';

interface RepertoireCrossViewProps {
  rivalProfile: PlayerProfile;
  rivalGames: NormalizedGame[];
  rivalWhiteTree: Map<string, TreeMoveStat[]>;
  rivalBlackTree: Map<string, TreeMoveStat[]>;
  rivalOpenings: { white: OpeningSummary[]; black: OpeningSummary[] };
  myProfile: PlayerProfile | null;
  myGames: NormalizedGame[];
  myWhiteTree: Map<string, TreeMoveStat[]>;
  myBlackTree: Map<string, TreeMoveStat[]>;
  myOpenings: { white: OpeningSummary[]; black: OpeningSummary[] };
  myLoading: boolean;
  myProgressText: string | null;
  myError: string | null;
  savedMyUsername: string;
  savedMyPlatform: Platform;
  onLoadMyRepertoire: (
    username: string,
    platform: Platform,
    timeClass: TimeClass,
    limit: number
  ) => void;
  onOpenLineInStudio: (
    path: Array<{ san: string; fen: string; from: string; to: string }>,
    color: 'white' | 'black'
  ) => void;
  onWatchGame: (game: NormalizedGame) => void;
}

type VerdictFilter = 'all' | 'advantage' | 'danger' | 'balanced';
type SortKey = 'relevance' | 'best' | 'danger';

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

function renderWdlBar(wins: number, draws: number, losses: number, title: string) {
  const pct = computeDisplayPercentages(wins, draws, losses);
  return (
    <div
      className="h-5 w-full min-w-[126px] rounded-[4px] overflow-hidden flex bg-[#09090b] border border-[#f4d8cd]/25 font-mono text-[10px] font-bold tabular-nums select-none"
      title={title}
    >
      {wins > 0 && (
        <div
          style={{ width: `${pct.w}%` }}
          className="h-full bg-white text-[#09090b] flex items-center justify-center px-1"
        >
          {pct.w >= 18 ? `${pct.w}%` : ''}
        </div>
      )}
      {draws > 0 && (
        <div
          style={{ width: `${pct.d}%` }}
          className="h-full bg-[#737373] text-white flex items-center justify-center px-1 border-x border-[#09090b]/35"
        >
          {pct.d >= 18 ? `${pct.d}%` : ''}
        </div>
      )}
      {losses > 0 && (
        <div
          style={{ width: `${pct.l}%` }}
          className="h-full bg-[#09090b] text-white flex items-center justify-center px-1"
        >
          {pct.l >= 18 ? `${pct.l}%` : ''}
        </div>
      )}
    </div>
  );
}

const VERDICT_META: Record<
  RepertoireCollisionLine['verdict'],
  { label: string; textClass: string }
> = {
  advantage: { label: 'Ventaja clara', textClass: 'text-[#edb183]' },
  slight_advantage: { label: 'Favorable', textClass: 'text-[#edb183]/90' },
  balanced: { label: 'Equilibrada', textClass: 'text-[#f4d8cd]/75' },
  danger: { label: 'Evitar (peligro)', textClass: 'text-[#f15152]' },
};

export const RepertoireCrossView: React.FC<RepertoireCrossViewProps> = ({
  rivalProfile,
  rivalGames,
  rivalWhiteTree,
  rivalBlackTree,
  rivalOpenings,
  myProfile,
  myGames,
  myWhiteTree,
  myBlackTree,
  myOpenings,
  myLoading,
  myProgressText,
  myError,
  savedMyUsername,
  savedMyPlatform,
  onLoadMyRepertoire,
  onOpenLineInStudio,
  onWatchGame,
}) => {
  const [myInputUsername, setMyInputUsername] = useState<string>(savedMyUsername);
  const [myInputPlatform, setMyInputPlatform] = useState<Platform>(savedMyPlatform);
  const [myTimeClass, setMyTimeClass] = useState<TimeClass>('all');
  const [myLimit, setMyLimit] = useState<number>(500);

  const [scenarioColor, setScenarioColor] = useState<'white' | 'black'>('white');
  const [verdictFilter, setVerdictFilter] = useState<VerdictFilter>('all');
  const [sortKey, setSortKey] = useState<SortKey>('relevance');
  const [searchText, setSearchText] = useState<string>('');
  const [showAllCollisions, setShowAllCollisions] = useState<boolean>(false);

  const hasMyData = Boolean(myProfile && myGames.length > 0);

  const crossData = useMemo(() => {
    if (!myProfile || myGames.length === 0) return null;
    return computeRepertoireCross({
      myUsername: myProfile.username,
      rivalUsername: rivalProfile.username,
      myGames,
      rivalGames,
      myWhiteTree,
      myBlackTree,
      rivalWhiteTree,
      rivalBlackTree,
      myOpenings,
      rivalOpenings,
    });
  }, [
    myProfile,
    myGames,
    rivalProfile.username,
    rivalGames,
    myWhiteTree,
    myBlackTree,
    rivalWhiteTree,
    rivalBlackTree,
    myOpenings,
    rivalOpenings,
  ]);

  const activeScenario = crossData
    ? scenarioColor === 'white'
      ? crossData.asWhite
      : crossData.asBlack
    : null;

  const filteredCollisions = useMemo(() => {
    if (!activeScenario) return [];
    const q = searchText.trim().toLowerCase();
    const list = activeScenario.collisions.filter((c) => {
      if (verdictFilter === 'advantage') {
        if (c.verdict !== 'advantage' && c.verdict !== 'slight_advantage') return false;
      } else if (verdictFilter === 'danger') {
        if (c.verdict !== 'danger') return false;
      } else if (verdictFilter === 'balanced') {
        if (c.verdict !== 'balanced') return false;
      }
      if (q) {
        if (
          !c.openingName.toLowerCase().includes(q) &&
          !c.eco.toLowerCase().includes(q) &&
          !c.movesText.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortKey === 'best') return b.expectedUserEdge - a.expectedUserEdge;
      if (sortKey === 'danger') return a.expectedUserEdge - b.expectedUserEdge;
      const relA = Math.min(a.myGames, a.rivalGames) * 2 + a.plyCount;
      const relB = Math.min(b.myGames, b.rivalGames) * 2 + b.plyCount;
      return relB - relA;
    });
  }, [activeScenario, verdictFilter, sortKey, searchText]);

  const visibleCollisions = showAllCollisions
    ? filteredCollisions
    : filteredCollisions.slice(0, 14);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!myInputUsername.trim()) return;
    onLoadMyRepertoire(myInputUsername.trim(), myInputPlatform, myTimeClass, myLimit);
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Top Connector: Enter Your Own Username */}
      <section className="bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl p-5 flex flex-col gap-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-[#f4d8cd]/12">
          <div>
            <div className="flex items-center gap-2">
              <GitCompareArrows className="w-4 h-4 text-[#e75a7c]" />
              <h2 className="text-lg font-display font-bold text-[#f4d8cd]">
                Cruce de repertorios: Tú vs. {rivalProfile.username}
              </h2>
            </div>
            <p className="text-xs text-[#f4d8cd]/65 mt-0.5">
              Introduce tu propio usuario para cruzar tus aperturas contra las de{' '}
              <span className="text-[#f4d8cd] font-medium">{rivalProfile.username}</span>, detectar
              variantes en común y descubrir dónde tienes mayor ventaja estadística.
            </p>
          </div>

          {hasMyData && myProfile && (
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#151b19] border border-[#edb183]/35 text-xs shrink-0">
              <UserCheck className="w-3.5 h-3.5 text-[#edb183]" />
              <span className="text-[#f4d8cd] font-semibold">{myProfile.username}</span>
              <span className="text-[#f4d8cd]/55 font-mono tabular-nums">
                · {myGames.length.toLocaleString('es-ES')} p.
              </span>
            </div>
          )}
        </div>

        <form onSubmit={handleSubmit} className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1 p-1 bg-[#151b19] rounded-lg border border-[#f4d8cd]/10">
            <button
              type="button"
              onClick={() => setMyInputPlatform('chesscom')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                myInputPlatform === 'chesscom'
                  ? 'bg-[#e75a7c] text-[#1c2321]'
                  : 'text-[#f4d8cd]/70 hover:text-[#f4d8cd]'
              }`}
            >
              Chess.com
            </button>
            <button
              type="button"
              onClick={() => setMyInputPlatform('lichess')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                myInputPlatform === 'lichess'
                  ? 'bg-[#e75a7c] text-[#1c2321]'
                  : 'text-[#f4d8cd]/70 hover:text-[#f4d8cd]'
              }`}
            >
              Lichess
            </button>
          </div>

          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-[#f4d8cd]/45 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={myInputUsername}
              onChange={(e) => setMyInputUsername(e.target.value)}
              placeholder={`Tu usuario en ${myInputPlatform === 'chesscom' ? 'Chess.com' : 'Lichess'}...`}
              className="w-full pl-9 pr-3 py-2 text-sm bg-[#151b19] border border-[#f4d8cd]/15 rounded-lg text-[#f4d8cd] placeholder:text-[#f4d8cd]/40 focus:outline-none focus:border-[#e75a7c]"
            />
          </div>

          <select
            value={myTimeClass}
            onChange={(e) => setMyTimeClass(e.target.value as TimeClass)}
            aria-label="Tu ritmo de juego"
            className="px-3 py-2 text-xs bg-[#151b19] border border-[#f4d8cd]/15 rounded-lg text-[#f4d8cd] focus:outline-none focus:border-[#e75a7c]"
          >
            <option value="all">Todos los ritmos</option>
            <option value="bullet">Bullet</option>
            <option value="blitz">Blitz</option>
            <option value="rapid">Rápidas</option>
            <option value="classical">Clásicas</option>
          </select>

          <select
            value={myLimit}
            onChange={(e) => setMyLimit(Number(e.target.value))}
            aria-label="Tus partidas a analizar"
            className="px-3 py-2 text-xs bg-[#151b19] border border-[#f4d8cd]/15 rounded-lg text-[#f4d8cd] focus:outline-none focus:border-[#e75a7c]"
          >
            <option value={300}>Tus últimas 300</option>
            <option value={500}>Tus últimas 500</option>
            <option value={1000}>Tus últimas 1.000</option>
            <option value={0}>Todas tus partidas</option>
          </select>

          <button
            type="submit"
            disabled={myLoading || !myInputUsername.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#1c2321] bg-[#edb183] hover:bg-[#f4d8cd] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {myLoading ? (
              <>
                <RotateCw className="w-3.5 h-3.5 animate-spin" />
                Cargando tu historial...
              </>
            ) : hasMyData ? (
              'Actualizar cruce'
            ) : (
              'Cruzar repertorios'
            )}
          </button>
        </form>

        {myLoading && myProgressText && (
          <div className="px-3.5 py-2.5 rounded-lg bg-[#151b19] border border-[#edb183]/30 flex items-center gap-2.5 text-xs text-[#f4d8cd]">
            <RotateCw className="w-3.5 h-3.5 text-[#edb183] animate-spin shrink-0" />
            <span>{myProgressText}</span>
          </div>
        )}

        {myError && (
          <div
            role="alert"
            className="px-3.5 py-2.5 rounded-lg bg-[#f15152]/15 border border-[#f15152]/40 text-xs text-[#f4d8cd]"
          >
            {myError}
          </div>
        )}
      </section>

      {!hasMyData || !crossData || !activeScenario ? (
        <section className="bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl p-10 text-center flex flex-col items-center gap-3">
          <Swords className="w-8 h-8 text-[#edb183]/80" />
          <div className="max-w-lg">
            <h3 className="text-base font-display font-semibold text-[#f4d8cd]">
              Conecta tu cuenta para descubrir dónde chocan sus repertorios
            </h3>
            <p className="mt-1.5 text-xs text-[#f4d8cd]/65 leading-relaxed">
              Calcularemos jugada a jugada qué variantes coinciden cuando llevas Blancas contra las
              Negras de {rivalProfile.username} (y viceversa), combinando tu efectividad con sus
              debilidades reales.
            </p>
          </div>
        </section>
      ) : (
        <>
          {/* Scenario Color Toggle (Explicit Attribution) */}
          <section className="bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-[#f4d8cd]/75">
              Escenario activo:{' '}
              <strong className="text-[#f4d8cd]">
                {scenarioColor === 'white'
                  ? `${myProfile!.username} con Blancas vs. ${rivalProfile.username} con Negras`
                  : `${myProfile!.username} con Negras vs. ${rivalProfile.username} con Blancas`}
              </strong>
            </div>

            <div className="flex items-center gap-1 p-1 bg-[#151b19] rounded-lg border border-[#f4d8cd]/10">
              <button
                type="button"
                onClick={() => setScenarioColor('white')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  scenarioColor === 'white'
                    ? 'bg-[#f4d8cd] text-[#1c2321]'
                    : 'text-[#f4d8cd]/70 hover:text-[#f4d8cd]'
                }`}
              >
                Tú: Blancas · {rivalProfile.username}: Negras ({crossData.asWhite.collisions.length})
              </button>
              <button
                type="button"
                onClick={() => setScenarioColor('black')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  scenarioColor === 'black'
                    ? 'bg-[#edb183] text-[#1c2321]'
                    : 'text-[#f4d8cd]/70 hover:text-[#f4d8cd]'
                }`}
              >
                Tú: Negras · {rivalProfile.username}: Blancas ({crossData.asBlack.collisions.length})
              </button>
            </div>
          </section>

          {/* 4 Matchup KPI Cards */}
          <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl p-5 flex flex-col justify-between gap-2.5">
              <div className="flex items-center justify-between text-xs text-[#f4d8cd]/65">
                <span>Variantes coincidentes</span>
                <GitCompareArrows className="w-4 h-4 text-[#edb183]/75" />
              </div>
              <div>
                <div className="text-2xl font-mono font-bold tabular-nums text-[#f4d8cd]">
                  {activeScenario.collisions.length}
                </div>
                <p className="mt-1 text-xs text-[#f4d8cd]/65">
                  Líneas exactas compartidas ({activeScenario.ecoOverlaps.length} familias ECO en común).
                </p>
              </div>
            </div>

            <div className="bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl p-5 flex flex-col justify-between gap-2.5">
              <div className="flex items-center justify-between text-xs text-[#f4d8cd]/65">
                <span>Tu mejor cruce</span>
                <Sparkles className="w-4 h-4 text-[#edb183]" />
              </div>
              {activeScenario.bestMatchup ? (
                <div>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xl font-mono font-bold tabular-nums text-[#edb183]">
                      {activeScenario.bestMatchup.expectedUserEdge.toFixed(0)}% índice
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onOpenLineInStudio(activeScenario.bestMatchup!.path, scenarioColor)
                      }
                      className="text-[11px] font-semibold text-[#e75a7c] hover:text-[#f4d8cd] inline-flex items-center gap-0.5"
                    >
                      Estudio <ArrowUpRight className="w-3 h-3" />
                    </button>
                  </div>
                  <p className="mt-1 text-xs text-[#f4d8cd]/80 truncate">
                    {activeScenario.bestMatchup.movesText}
                  </p>
                  <p className="text-[11px] text-[#f4d8cd]/55 font-mono">
                    Tú {activeScenario.bestMatchup.myScoreRate.toFixed(0)}% vs{' '}
                    {rivalProfile.username} {activeScenario.bestMatchup.rivalScoreRate.toFixed(0)}%
                  </p>
                </div>
              ) : (
                <p className="text-xs text-[#f4d8cd]/55">Sin cruces suficientes con este color.</p>
              )}
            </div>

            <div className="bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl p-5 flex flex-col justify-between gap-2.5">
              <div className="flex items-center justify-between text-xs text-[#f4d8cd]/65">
                <span>Cruce a evitar</span>
                <ShieldAlert className="w-4 h-4 text-[#f15152]" />
              </div>
              {activeScenario.dangerMatchup ? (
                <div>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xl font-mono font-bold tabular-nums text-[#f15152]">
                      {activeScenario.dangerMatchup.expectedUserEdge.toFixed(0)}% índice
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onOpenLineInStudio(activeScenario.dangerMatchup!.path, scenarioColor)
                      }
                      className="text-[11px] font-semibold text-[#edb183] hover:text-[#f4d8cd] inline-flex items-center gap-0.5"
                    >
                      Revisar <ArrowUpRight className="w-3 h-3" />
                    </button>
                  </div>
                  <p className="mt-1 text-xs text-[#f4d8cd]/80 truncate">
                    {activeScenario.dangerMatchup.movesText}
                  </p>
                  <p className="text-[11px] text-[#f4d8cd]/55 font-mono">
                    Tú {activeScenario.dangerMatchup.myScoreRate.toFixed(0)}% vs{' '}
                    {rivalProfile.username} {activeScenario.dangerMatchup.rivalScoreRate.toFixed(0)}%
                  </p>
                </div>
              ) : (
                <p className="text-xs text-[#f4d8cd]/60">
                  No hay líneas compartidas claramente desfavorables en este color.
                </p>
              )}
            </div>

            <div className="bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl p-5 flex flex-col justify-between gap-2.5">
              <div className="flex items-center justify-between text-xs text-[#f4d8cd]/65">
                <span>Duelos previos directos</span>
                <Swords className="w-4 h-4 text-[#e75a7c]" />
              </div>
              {crossData.directH2H.games.length > 0 ? (
                <div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-mono font-bold tabular-nums text-[#f4d8cd]">
                      {crossData.directH2H.myWins}-{crossData.directH2H.draws}-
                      {crossData.directH2H.rivalWins}
                    </span>
                    <span className="text-xs font-mono text-[#edb183]">
                      ({crossData.directH2H.myScoreRate.toFixed(0)}%)
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-[#f4d8cd]/60">
                      {crossData.directH2H.games.length} partidas previas entre ustedes
                    </span>
                    <button
                      type="button"
                      onClick={() => onWatchGame(crossData.directH2H.games[0])}
                      className="text-[11px] font-semibold text-[#edb183] hover:text-[#f4d8cd] shrink-0"
                    >
                      Ver última
                    </button>
                  </div>
                </div>
              ) : (
                <div>
                  <div className="text-xl font-mono font-bold text-[#f4d8cd]">0 partidas</div>
                  <p className="mt-1 text-xs text-[#f4d8cd]/60">
                    Sin enfrentamientos previos en las muestras cargadas.
                  </p>
                </div>
              )}
            </div>
          </section>

          {/* Exact Move-Tree Collisions Table */}
          <section className="bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl p-5 flex flex-col gap-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-[#f4d8cd]/12">
              <div>
                <h3 className="text-base font-display font-bold text-[#f4d8cd]">
                  Variantes exactas donde coinciden sus repertorios
                </h3>
                <p className="text-xs text-[#f4d8cd]/60 mt-0.5">
                  Compara tu efectividad ({myProfile!.username}) frente a la de {rivalProfile.username}{' '}
                  en cada posición exacta compartida
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 p-1 bg-[#151b19] rounded-lg border border-[#f4d8cd]/10">
                  {(
                    [
                      { id: 'all', label: 'Todas' },
                      { id: 'advantage', label: 'Ventaja para ti' },
                      { id: 'balanced', label: 'Equilibradas' },
                      { id: 'danger', label: 'Evitar' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setVerdictFilter(f.id)}
                      className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap ${
                        verdictFilter === f.id
                          ? 'bg-[#e75a7c] text-[#1c2321]'
                          : 'text-[#f4d8cd]/70 hover:text-[#f4d8cd]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <select
                  value={sortKey}
                  onChange={(e) => setSortKey(e.target.value as SortKey)}
                  aria-label="Ordenar cruces"
                  className="px-2.5 py-1.5 text-xs bg-[#151b19] border border-[#f4d8cd]/15 rounded-lg text-[#f4d8cd] focus:outline-none focus:border-[#e75a7c]"
                >
                  <option value="relevance">Más frecuentes</option>
                  <option value="best">Mayor ventaja para ti</option>
                  <option value="danger">Mayor riesgo</option>
                </select>

                <div className="relative w-full sm:w-52">
                  <Search className="w-3.5 h-3.5 text-[#f4d8cd]/45 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    placeholder="Filtrar apertura o jugada..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#151b19] border border-[#f4d8cd]/15 rounded-lg text-[#f4d8cd] placeholder:text-[#f4d8cd]/40 focus:outline-none focus:border-[#e75a7c]"
                  />
                </div>
              </div>
            </div>

            {filteredCollisions.length === 0 ? (
              <div className="py-10 text-center text-xs text-[#f4d8cd]/60">
                No se encontraron variantes exactas en común con este filtro. Prueba cambiar el
                color o ampliar tu muestra de partidas.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#f4d8cd]/12 text-[11px] font-medium text-[#f4d8cd]/60">
                      <th className="pb-2.5 pr-3">Línea y apertura</th>
                      <th className="pb-2.5 px-3 w-[180px]">
                        Tú ({scenarioColor === 'white' ? 'Blancas' : 'Negras'})
                      </th>
                      <th className="pb-2.5 px-3 w-[180px]">
                        {rivalProfile.username} ({scenarioColor === 'white' ? 'Negras' : 'Blancas'})
                      </th>
                      <th className="pb-2.5 px-3 text-right">Cruce</th>
                      <th className="pb-2.5 pl-3 text-right">Estudio</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#f4d8cd]/10 text-xs">
                    {visibleCollisions.map((col) => {
                      const vMeta = VERDICT_META[col.verdict];
                      return (
                        <tr key={col.id} className="hover:bg-[#151b19]/45 transition-colors">
                          <td className="py-3 pr-3 min-w-[230px]">
                            <div className="font-mono text-xs font-semibold text-[#f4d8cd]">
                              {col.movesText}
                            </div>
                            <div className="text-[11px] text-[#f4d8cd]/60 mt-0.5 truncate max-w-[340px]">
                              <span className="font-mono text-[#edb183] mr-1.5">{col.eco}</span>
                              {col.openingName}
                            </div>
                          </td>

                          <td className="py-3 px-3">
                            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums mb-1">
                              <span className="text-[#f4d8cd]">{col.myGames} p.</span>
                              <span className="text-[#edb183]">{col.myScoreRate.toFixed(0)}% pts</span>
                            </div>
                            {renderWdlBar(
                              col.myWins,
                              col.myDraws,
                              col.myLosses,
                              `Tú: ${col.myWins}V - ${col.myDraws}E - ${col.myLosses}D`
                            )}
                          </td>

                          <td className="py-3 px-3">
                            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums mb-1">
                              <span className="text-[#f4d8cd]">{col.rivalGames} p.</span>
                              <span className="text-[#f4d8cd]/75">
                                {col.rivalScoreRate.toFixed(0)}% pts
                              </span>
                            </div>
                            {renderWdlBar(
                              col.rivalWins,
                              col.rivalDraws,
                              col.rivalLosses,
                              `${rivalProfile.username}: ${col.rivalWins}V - ${col.rivalDraws}E - ${col.rivalLosses}D`
                            )}
                          </td>

                          <td className="py-3 px-3 text-right whitespace-nowrap">
                            <div className={`font-semibold ${vMeta.textClass}`}>{vMeta.label}</div>
                            <div className="text-[11px] font-mono tabular-nums text-[#f4d8cd]/55">
                              {col.expectedUserEdge.toFixed(0)}% esperado
                            </div>
                          </td>

                          <td className="py-3 pl-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => onOpenLineInStudio(col.path, scenarioColor)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#1c2321] bg-[#e75a7c] hover:bg-[#f4d8cd] rounded-lg transition-colors"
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
            )}

            {filteredCollisions.length > 14 && (
              <div className="pt-2 border-t border-[#f4d8cd]/10 flex items-center justify-between text-xs">
                <span className="text-[#f4d8cd]/55 font-mono tabular-nums">
                  Mostrando {visibleCollisions.length} de {filteredCollisions.length} variantes
                </span>
                <button
                  type="button"
                  onClick={() => setShowAllCollisions((v) => !v)}
                  className="px-3 py-1.5 text-xs font-medium text-[#f4d8cd] bg-[#151b19] hover:bg-[#1c2321] border border-[#f4d8cd]/15 rounded-lg transition-colors"
                >
                  {showAllCollisions
                    ? 'Ver menos'
                    : `Ver todas (${filteredCollisions.length})`}
                </button>
              </div>
            )}
          </section>

          {/* Broader ECO Family Overlaps */}
          {activeScenario.ecoOverlaps.length > 0 && (
            <section className="bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl p-5 flex flex-col gap-4">
              <div className="pb-3 border-b border-[#f4d8cd]/12">
                <h3 className="text-base font-display font-bold text-[#f4d8cd]">
                  Coincidencias por apertura (ECO)
                </h3>
                <p className="text-xs text-[#f4d8cd]/60 mt-0.5">
                  Esquemas generales donde coinciden aunque cambie el orden exacto de jugadas
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {activeScenario.ecoOverlaps.slice(0, 8).map((ov) => {
                  const vMeta = VERDICT_META[ov.verdict];
                  return (
                    <div
                      key={ov.key}
                      className="p-4 rounded-xl bg-[#151b19]/70 border border-[#f4d8cd]/10 flex flex-col gap-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-xs">
                            <span className="font-mono text-[#edb183]">{ov.eco}</span>
                            <span className={`font-semibold ${vMeta.textClass}`}>{vMeta.label}</span>
                          </div>
                          <div className="text-sm font-semibold text-[#f4d8cd] truncate mt-0.5">
                            {ov.name}
                          </div>
                        </div>
                        <span className="font-mono text-xs font-bold tabular-nums text-[#f4d8cd] shrink-0">
                          {ov.expectedUserEdge.toFixed(0)}%
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <div className="flex items-center justify-between text-[11px] font-mono mb-1 text-[#f4d8cd]/75">
                            <span>Tú ({ov.myColor === 'white' ? 'B' : 'N'})</span>
                            <span>
                              {ov.myOpening.games} p. · {ov.myOpening.scoreRate.toFixed(0)}%
                            </span>
                          </div>
                          {renderWdlBar(
                            ov.myOpening.wins,
                            ov.myOpening.draws,
                            ov.myOpening.losses,
                            `Tú: ${ov.myOpening.wins}V-${ov.myOpening.draws}E-${ov.myOpening.losses}D`
                          )}
                        </div>
                        <div>
                          <div className="flex items-center justify-between text-[11px] font-mono mb-1 text-[#f4d8cd]/75">
                            <span>
                              {rivalProfile.username} ({ov.rivalColor === 'white' ? 'B' : 'N'})
                            </span>
                            <span>
                              {ov.rivalOpening.games} p. · {ov.rivalOpening.scoreRate.toFixed(0)}%
                            </span>
                          </div>
                          {renderWdlBar(
                            ov.rivalOpening.wins,
                            ov.rivalOpening.draws,
                            ov.rivalOpening.losses,
                            `${rivalProfile.username}: ${ov.rivalOpening.wins}V-${ov.rivalOpening.draws}E-${ov.rivalOpening.losses}D`
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
};
