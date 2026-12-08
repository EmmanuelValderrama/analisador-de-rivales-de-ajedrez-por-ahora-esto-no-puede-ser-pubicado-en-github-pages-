import React, { useEffect, useMemo, useState } from 'react';
import {
  ExternalLink,
  ArrowUpRight,
  Clock,
  ShieldAlert,
  Target,
  Flame,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Download,
  Check,
} from 'lucide-react';
import type {
  NormalizedGame,
  OpeningSummary,
  Platform,
  PlayerProfile,
  PsychologicalMetrics,
} from '../types/chess';
import { PreMatchChecklist } from './PreMatchChecklist';
import { GambitsTrapsPanel } from './GambitsTrapsPanel';
import { TimeManagementPanel } from './TimeManagementPanel';
import { FrequentOpponentsPanel } from './FrequentOpponentsPanel';
import { RepertoireShiftsPanel } from './RepertoireShiftsPanel';
import type { GambitsByRole } from '../utils/gambitDetector';
import type { TimeManagementReport } from '../utils/timeAnalytics';
import type { ParsedGameData } from '../utils/chessAnalytics';
import { downloadOpponentPgn } from '../utils/pgnExport';

function formatHour12h(hour: number): string {
  const normalized = ((hour % 24) + 24) % 24;
  const period = normalized >= 12 ? 'PM' : 'AM';
  const h12 = normalized % 12 === 0 ? 12 : normalized % 12;
  return `${h12} ${period}`;
}

const MONTH_NAMES_ES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

const WEEKDAY_SHORT_ES = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

interface DailyActivityStat {
  dateKey: string;
  day: number;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  points: number;
  scoreRate: number;
}

interface PlayerOverviewProps {
  profile: PlayerProfile;
  games: NormalizedGame[];
  parsedMap: Map<string, ParsedGameData>;
  metrics: PsychologicalMetrics;
  weaknesses: OpeningSummary[];
  strengths: OpeningSummary[];
  gambits: GambitsByRole;
  timeReport: TimeManagementReport | null;
  timeAnalyzing: boolean;
  analyzedCount: number;
  onExploreOpening: (opening: OpeningSummary) => void;
  onWatchGame: (game: NormalizedGame) => void;
  onScoutOpponent: (username: string, platform: Platform) => void;
  onFilterGamesByOpponent: (opponentName: string) => void;
  onPlayTwin?: () => void;
  onOpenQuiz?: () => void;
}

export const PlayerOverview: React.FC<PlayerOverviewProps> = ({
  profile,
  games,
  parsedMap,
  metrics,
  weaknesses,
  strengths,
  gambits,
  timeReport,
  timeAnalyzing,
  analyzedCount,
  onExploreOpening,
  onWatchGame,
  onScoutOpponent,
  onFilterGamesByOpponent,
  onPlayTwin,
  onOpenQuiz,
}) => {
  const [imgError, setImgError] = useState(false);
  const [pgnExportedCount, setPgnExportedCount] = useState<number | null>(null);
  const [eloSpeedView, setEloSpeedView] = useState<
    'all' | 'bullet' | 'blitz' | 'rapid' | 'classical'
  >('all');

  const monthlyCalendar = useMemo(() => {
    const dayMap = new Map<string, DailyActivityStat>();
    const monthSet = new Set<string>();

    for (const g of games) {
      if (!g.endTime) continue;
      const dt = new Date(g.endTime * 1000);
      const y = dt.getFullYear();
      const m = dt.getMonth() + 1;
      const d = dt.getDate();
      const monthKey = `${y}-${String(m).padStart(2, '0')}`;
      const dateKey = `${monthKey}-${String(d).padStart(2, '0')}`;
      monthSet.add(monthKey);

      let entry = dayMap.get(dateKey);
      if (!entry) {
        entry = {
          dateKey,
          day: d,
          games: 0,
          wins: 0,
          draws: 0,
          losses: 0,
          points: 0,
          scoreRate: 0,
        };
        dayMap.set(dateKey, entry);
      }

      entry.games += 1;
      if (g.result === 'win') {
        entry.wins += 1;
        entry.points += 1;
      } else if (g.result === 'draw') {
        entry.draws += 1;
        entry.points += 0.5;
      } else {
        entry.losses += 1;
      }
      entry.scoreRate = (entry.points / entry.games) * 100;
    }

    const months = Array.from(monthSet).sort();
    if (months.length === 0) {
      const now = new Date();
      months.push(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`);
    }

    return { dayMap, months };
  }, [games]);

  const [selectedMonthKey, setSelectedMonthKey] = useState<string>(
    () => monthlyCalendar.months[monthlyCalendar.months.length - 1]
  );
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);

  useEffect(() => {
    const latest = monthlyCalendar.months[monthlyCalendar.months.length - 1];
    setSelectedMonthKey(latest);
    setSelectedDayKey(null);
  }, [profile.username, monthlyCalendar.months]);

  const activeMonthKey = monthlyCalendar.months.includes(selectedMonthKey)
    ? selectedMonthKey
    : monthlyCalendar.months[monthlyCalendar.months.length - 1];

  const activeMonthData = useMemo(() => {
    const [yearStr, monthStr] = activeMonthKey.split('-');
    const year = Number(yearStr);
    const monthIndex = Number(monthStr) - 1;
    const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
    const startOffset = (new Date(year, monthIndex, 1).getDay() + 6) % 7;

    const days: DailyActivityStat[] = [];
    let totalGames = 0;
    let totalWins = 0;
    let totalDraws = 0;
    let totalLosses = 0;
    let totalPoints = 0;
    let activeDays = 0;
    let maxDayGames = 0;
    let peakDay: DailyActivityStat | null = null;

    for (let d = 1; d <= daysInMonth; d++) {
      const dateKey = `${activeMonthKey}-${String(d).padStart(2, '0')}`;
      const existing = monthlyCalendar.dayMap.get(dateKey);
      const stat: DailyActivityStat = existing ?? {
        dateKey,
        day: d,
        games: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        points: 0,
        scoreRate: 0,
      };
      days.push(stat);
      if (stat.games > 0) {
        activeDays += 1;
        totalGames += stat.games;
        totalWins += stat.wins;
        totalDraws += stat.draws;
        totalLosses += stat.losses;
        totalPoints += stat.points;
        if (stat.games > maxDayGames) {
          maxDayGames = stat.games;
          peakDay = stat;
        }
      }
    }

    return {
      year,
      monthIndex,
      label: `${MONTH_NAMES_ES[monthIndex]} ${year}`,
      startOffset,
      days,
      totalGames,
      totalWins,
      totalDraws,
      totalLosses,
      scoreRate: totalGames > 0 ? (totalPoints / totalGames) * 100 : 0,
      activeDays,
      maxDayGames,
      peakDay,
    };
  }, [activeMonthKey, monthlyCalendar.dayMap]);

  const ratingEntries = [
    { key: 'bullet', label: 'Bullet', data: profile.ratings.bullet },
    { key: 'blitz', label: 'Blitz', data: profile.ratings.blitz },
    { key: 'rapid', label: 'Rápidas', data: profile.ratings.rapid },
    { key: 'classical', label: 'Clásicas', data: profile.ratings.classical },
  ];

  const speedConfigs: Array<{
    key: 'bullet' | 'blitz' | 'rapid' | 'classical';
    label: string;
    color: string;
  }> = [
    { key: 'bullet', label: 'Bullet', color: '#f15152' },
    { key: 'blitz', label: 'Blitz', color: '#edb183' },
    { key: 'rapid', label: 'Rápidas', color: '#e75a7c' },
    { key: 'classical', label: 'Clásicas', color: '#f4d8cd' },
  ];

  const availableEloSpeeds = speedConfigs.filter(
    (sp) => (metrics.ratingTrendBySpeed?.[sp.key]?.length ?? 0) > 0
  );

  const activeEloView =
    eloSpeedView !== 'all' && (metrics.ratingTrendBySpeed?.[eloSpeedView]?.length ?? 0) === 0
      ? 'all'
      : eloSpeedView;

  const chartWidth = 520;
  const chartHeight = 136;

  const activeSpeedSeries =
    activeEloView === 'all'
      ? availableEloSpeeds.map((sp) => ({
          ...sp,
          points: metrics.ratingTrendBySpeed[sp.key],
        }))
      : speedConfigs
          .filter((sp) => sp.key === activeEloView)
          .map((sp) => ({
            ...sp,
            points: metrics.ratingTrendBySpeed[sp.key],
          }));

  const allDisplayedPoints = activeSpeedSeries.flatMap((s) => s.points);
  const ratingsOnly = allDisplayedPoints.map((p) => p.rating);
  const minR = ratingsOnly.length > 0 ? Math.min(...ratingsOnly) - 15 : 1000;
  const maxR = ratingsOnly.length > 0 ? Math.max(...ratingsOnly) + 15 : 2000;
  const spanR = Math.max(10, maxR - minR);

  const datesOnly = allDisplayedPoints.map((p) => p.date);
  const minDate = datesOnly.length > 0 ? Math.min(...datesOnly) : 0;
  const maxDate = datesOnly.length > 0 ? Math.max(...datesOnly) : 1;
  const spanDate = maxDate - minDate;

  const renderedSpeedSeries = activeSpeedSeries.map((series) => {
    const pts = series.points;
    const coords = pts.map((pt, idx) => {
      const x =
        activeEloView === 'all' && spanDate > 0
          ? ((pt.date - minDate) / spanDate) * (chartWidth - 24) + 12
          : pts.length > 1
          ? (idx / (pts.length - 1)) * (chartWidth - 24) + 12
          : chartWidth / 2;
      const y = chartHeight - 16 - ((pt.rating - minR) / spanR) * (chartHeight - 32);
      return { x, y, rating: pt.rating };
    });

    const firstRating = pts[0]?.rating ?? null;
    const lastRating = pts[pts.length - 1]?.rating ?? null;
    const delta =
      firstRating !== null && lastRating !== null ? lastRating - firstRating : 0;

    return {
      ...series,
      coords,
      polyline: coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' '),
      firstRating,
      lastRating,
      delta,
    };
  });

  const weakAsBlack = weaknesses.filter((w) => w.color === 'black');
  const weakAsWhite = weaknesses.filter((w) => w.color === 'white');

  const maxHourGames = Math.max(1, ...metrics.hourlyActivity.map((h) => h.games));
  const weekdayList = metrics.weekdayActivity || [];
  const maxWeekdayGames = Math.max(1, ...weekdayList.map((d) => d.games));
  const totalWeekdayGames = weekdayList.reduce((sum, d) => sum + d.games, 0);
  const mostActiveWeekday =
    [...weekdayList].sort((a, b) => b.games - a.games)[0] || null;
  const bestWeekday =
    [...weekdayList]
      .filter((d) => d.games >= 2)
      .sort((a, b) => b.scoreRate - a.scoreRate)[0] || null;
  const weekendGames = weekdayList
    .filter((d) => d.day >= 5)
    .reduce((sum, d) => sum + d.games, 0);
  const weekendPct =
    totalWeekdayGames > 0 ? Math.round((weekendGames / totalWeekdayGames) * 100) : 0;

  const term = metrics.terminationBreakdown;
  const totalWins = term.checkmateWins + term.resignWins + term.timeoutWins;
  const totalLosses = term.checkmateLosses + term.resignLosses + term.timeoutLosses;

  return (
    <div className="flex flex-col gap-6">
      {/* Player Identity & Ratings Strip */}
      <section className="bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl p-4 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5 sm:gap-6">
          <div className="flex items-start sm:items-center gap-3.5 sm:gap-4 min-w-0">
            {profile.avatarUrl && !imgError ? (
              <img
                src={profile.avatarUrl}
                alt={`Avatar de ${profile.username}`}
                referrerPolicy="no-referrer"
                onError={() => setImgError(true)}
                className="w-12 h-12 sm:w-16 sm:h-16 rounded-xl object-cover border border-[#f4d8cd]/20 shrink-0 bg-[#151b19]"
              />
            ) : (
              <div className="w-12 h-12 sm:w-16 sm:h-16 rounded-xl bg-[#151b19] border border-[#f4d8cd]/20 flex items-center justify-center text-base sm:text-xl font-display font-bold text-[#edb183] shrink-0">
                {profile.username.slice(0, 2).toUpperCase()}
              </div>
            )}

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                {profile.title && (
                  <span className="font-mono text-xs font-semibold text-[#edb183]">
                    {profile.title}
                  </span>
                )}
                <h2 className="text-xl sm:text-2xl font-display font-bold text-[#f4d8cd] truncate">
                  {profile.username}
                </h2>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#f4d8cd]/65">
                <span>{profile.platform === 'chesscom' ? 'Chess.com' : 'Lichess'}</span>
                {profile.countryCode && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{profile.countryCode}</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{analyzedCount} partidas analizadas</span>
                <span aria-hidden="true">·</span>
                <a
                  href={profile.profileUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[#edb183] hover:text-[#f4d8cd] transition-colors"
                >
                  Perfil oficial
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              {(onPlayTwin || onOpenQuiz || games.length > 0) && (
                <div className="mt-3 flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2">
                  {onPlayTwin && (
                    <button
                      type="button"
                      onClick={onPlayTwin}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 sm:py-1.5 text-xs font-semibold text-[#1c2321] bg-[#e75a7c] hover:bg-[#f4d8cd] rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      Jugar contra su gemelo
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {onOpenQuiz && (
                    <button
                      type="button"
                      onClick={onOpenQuiz}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 sm:py-1.5 text-xs font-semibold text-[#1c2321] bg-[#edb183] hover:bg-[#f4d8cd] rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      Quiz: Acierta la refutación
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {games.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const count = downloadOpponentPgn(games, profile.username, profile.platform);
                        if (count > 0) {
                          setPgnExportedCount(count);
                          window.setTimeout(() => setPgnExportedCount(null), 2500);
                        }
                      }}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 sm:py-1.5 text-xs font-semibold text-[#f4d8cd] bg-[#151b19] hover:bg-[#1c2321] border border-[#f4d8cd]/20 hover:border-[#edb183]/60 rounded-lg transition-colors whitespace-nowrap shrink-0"
                      title={`Descargar las ${games.length.toLocaleString('es-ES')} partidas cargadas de ${profile.username} en un archivo .pgn`}
                    >
                      {pgnExportedCount !== null ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                          PGN descargado ({pgnExportedCount.toLocaleString('es-ES')})
                        </>
                      ) : (
                        <>
                          <Download className="w-3.5 h-3.5 text-[#edb183]" />
                          Descargar PGN ({games.length.toLocaleString('es-ES')})
                        </>
                      )}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4 lg:gap-6 pt-4 lg:pt-0 border-t lg:border-t-0 lg:border-l border-[#f4d8cd]/12 lg:pl-6">
            {ratingEntries.map((entry) => (
              <div key={entry.key} className="min-w-[84px]">
                <div className="text-xs text-[#f4d8cd]/65">{entry.label}</div>
                <div className="mt-0.5 text-xl font-mono font-semibold tabular-nums text-[#f4d8cd]">
                  {entry.data?.rating ?? '—'}
                </div>
                {entry.data?.best ? (
                  <div className="text-[11px] font-mono tabular-nums text-[#f4d8cd]/45">
                    Máx {entry.data.best}
                  </div>
                ) : entry.data?.games ? (
                  <div className="text-[11px] font-mono tabular-nums text-[#f4d8cd]/45">
                    {entry.data.games.toLocaleString('es-ES')} p.
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 4 Behavioral & Psychological Scouting Metrics */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between text-xs text-[#f4d8cd]/65">
            <span>Índice de previsibilidad</span>
            <Target className="w-4 h-4 text-[#edb183]/70" />
          </div>
          <div>
            <div className="flex items-baseline gap-2.5">
              <span className="text-2xl font-mono font-bold tabular-nums text-[#f4d8cd]">
                {metrics.predictabilityScore}%
              </span>
              <span
                className={`text-xs font-medium ${
                  metrics.predictabilityScore >= 62
                    ? 'text-[#edb183]'
                    : metrics.predictabilityScore >= 36
                    ? 'text-[#e75a7c]'
                    : 'text-[#f4d8cd]/80'
                }`}
              >
                {metrics.predictabilityLabel}
              </span>
            </div>
            <p className="mt-1.5 text-xs text-[#f4d8cd]/65 leading-relaxed">
              {metrics.predictabilityScore >= 62
                ? 'Repite casi siempre las mismas líneas iniciales. Muy fácil preparar variantes concretas.'
                : metrics.predictabilityScore >= 36
                ? 'Alterna un repertorio principal con algunas desviaciones secundarias.'
                : 'Repertorio amplio y difícil de encasillar en una sola apertura.'}
            </p>
          </div>
        </div>

        <div className="bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl p-5 flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between text-xs text-[#f4d8cd]/65">
            <span>Riesgo de tilt tras derrota</span>
            <Flame className="w-4 h-4 text-[#e75a7c]/80" />
          </div>
          {(() => {
            const td = metrics.tiltDetails;
            const riskColor =
              metrics.tiltRisk === 'Alto'
                ? 'text-[#f15152]'
                : metrics.tiltRisk === 'Moderado'
                ? 'text-[#edb183]'
                : 'text-[#f4d8cd]';
            const deltaColor =
              td.deltaPct === null
                ? 'text-[#f4d8cd]/55'
                : td.deltaPct <= -3.5
                ? 'text-[#f15152]'
                : td.deltaPct >= 0.5
                ? 'text-[#edb183]'
                : 'text-[#f4d8cd]/70';

            return (
              <div className="space-y-2">
                <div className="flex items-baseline justify-between gap-2">
                  <span className={`text-2xl font-mono font-bold tabular-nums ${riskColor}`}>
                    {metrics.tiltRisk}
                  </span>
                  {td.deltaPct !== null ? (
                    <span className={`text-xs font-mono font-medium tabular-nums ${deltaColor}`}>
                      {td.deltaPct >= 0 ? '+' : ''}
                      {td.deltaPct.toFixed(1)} pts vs. normal
                    </span>
                  ) : (
                    <span className="text-[11px] font-mono tabular-nums text-[#f4d8cd]/55">
                      Muestra reducida ({td.postLossGames}p)
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2 bg-[#1c2321]/75 border border-[#f4d8cd]/10 rounded-lg px-2.5 py-1.5">
                  <div>
                    <div className="text-[10px] text-[#f4d8cd]/55">Sin derrota previa</div>
                    <div className="text-xs font-mono font-semibold tabular-nums text-[#f4d8cd]">
                      {td.baselineNoPriorLossRate.toFixed(1)}%
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[#f4d8cd]/55">
                      Tras perder ({td.scope === 'session' ? 'sesión' : 'sig.'} · {td.postLossGames}p)
                    </div>
                    <div className="text-xs font-mono font-semibold tabular-nums text-[#f4d8cd]">
                      {td.postLossScoreRate !== null ? `${td.postLossScoreRate.toFixed(1)}%` : '—'}
                    </div>
                  </div>
                </div>

                <p className="text-xs text-[#f4d8cd]/65 leading-relaxed">
                  {td.postLossGames > 0 ? (
                    <>
                      <span className="font-mono text-[#f4d8cd]/85">
                        {td.postLossWins}V·{td.postLossDraws}E·{td.postLossLosses}D
                      </span>{' '}
                      · Racha máx:{' '}
                      <span className="font-mono text-[#f4d8cd]/85">
                        {td.maxSessionLossStreak > 0
                          ? `${td.maxSessionLossStreak}D en sesión`
                          : `${metrics.maxLossStreak}D`}
                      </span>
                      {metrics.maxLossStreak > td.maxSessionLossStreak && td.maxSessionLossStreak > 0
                        ? ` (${metrics.maxLossStreak}D global)`
                        : ''}
                      .{' '}
                      {td.scope === 'insufficient'
                        ? 'Aún faltan partidas tras derrota para confirmarlo.'
                        : metrics.tiltRisk === 'Alto'
                        ? 'Empeora claramente en caliente; aprieta si le ganas.'
                        : metrics.tiltRisk === 'Moderado'
                        ? 'Cede algo de nivel tras perder en la misma sesión.'
                        : td.deltaPct !== null && td.deltaPct >= 1
                        ? 'Se recupera bien: no baja su nivel tras perder.'
                        : 'Mantiene casi intacto su rendimiento tras perder.'}
                    </>
                  ) : (
                    'Sin derrotas previas en esta muestra para evaluar tilt.'
                  )}
                </p>
              </div>
            );
          })()}
        </div>

        <div className="bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between text-xs text-[#f4d8cd]/65">
            <span>Presión de reloj (&le;15s)</span>
            <Clock className="w-4 h-4 text-[#edb183]/70" />
          </div>
          <div>
            <div className="flex items-baseline gap-2.5">
              <span className="text-2xl font-mono font-bold tabular-nums text-[#f4d8cd]">
                {metrics.clockTroubleRate.toFixed(0)}%
              </span>
              <span className="text-xs text-[#f4d8cd]/65 font-mono tabular-nums">
                {metrics.timeoutLosses} caídas por tiempo
              </span>
            </div>
            <p className="mt-1.5 text-xs text-[#f4d8cd]/65 leading-relaxed">
              {metrics.clocksAnalyzedCount > 0
                ? `Mide con qué frecuencia baja a 15 s o menos (${metrics.lowClockGamesCount} de ${metrics.clocksAnalyzedCount} partidas). Un valor alto indica que sufre en apuros de tiempo.`
                : `Porcentaje de derrotas por tiempo (${metrics.timeoutLosses} perdidas y ${metrics.timeoutWins} ganadas así). Indica si suele quedarse sin segundos al final.`}
            </p>
          </div>
        </div>

        <div className="bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between text-xs text-[#f4d8cd]/65">
            <span>Rendimiento de {profile.username} por color</span>
            <ShieldAlert className="w-4 h-4 text-[#e75a7c]/80" />
          </div>
          <div>
            <div className="flex items-baseline gap-4">
              <div>
                <span className="text-xs text-[#f4d8cd]/65">Blancas </span>
                <span className="text-xl font-mono font-bold tabular-nums text-[#f4d8cd]">
                  {metrics.whiteScoreRate.toFixed(1)}%
                </span>
              </div>
              <div>
                <span className="text-xs text-[#f4d8cd]/65">Negras </span>
                <span className="text-xl font-mono font-bold tabular-nums text-[#f4d8cd]">
                  {metrics.blackScoreRate.toFixed(1)}%
                </span>
              </div>
            </div>
            <p className="mt-1.5 text-xs text-[#f4d8cd]/65 leading-relaxed">
              Duración media de sus partidas:{' '}
              <span className="font-mono text-[#f4d8cd]">{metrics.avgMovesPerGame}</span> jugadas ({metrics.whiteGames}B / {metrics.blackGames}N).
            </p>
          </div>
        </div>
      </section>

      {/* Pre-Match Tactical Checklist */}
      <PreMatchChecklist
        profile={profile}
        metrics={metrics}
        weaknesses={weaknesses}
        strengths={strengths}
        onExploreOpening={onExploreOpening}
        onPlayTwin={onPlayTwin}
      />

      {/* Strategic Preparation: Weaknesses to Exploit vs Strengths to Avoid */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl p-5">
          <div className="flex items-center justify-between pb-3 border-b border-[#f4d8cd]/12">
            <div>
              <h3 className="text-base font-display font-semibold text-[#f4d8cd]">
                Puntos débiles a explotar
              </h3>
              <p className="text-xs text-[#f4d8cd]/65 mt-0.5">
                Líneas donde <span className="text-[#f4d8cd] font-medium">{profile.username}</span>{' '}
                puntúa peor (el % es suyo; si él juega con Negras, búscala tú con Blancas)
              </p>
            </div>
          </div>

          {weaknesses.length === 0 ? (
            <p className="py-8 text-sm text-[#f4d8cd]/65 text-center">
              Aún no hay suficientes repeticiones con &lt;50% de efectividad en esta muestra. Prueba ampliar a 150 partidas.
            </p>
          ) : (
            <div className="divide-y divide-[#f4d8cd]/10 mt-1">
              {[...weakAsBlack.slice(0, 3), ...weakAsWhite.slice(0, 3)].slice(0, 5).map((op) => (
                <div
                  key={op.key}
                  className="py-3 flex items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#f4d8cd]/65">
                      <span className="font-mono text-[#edb183]">{op.eco}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {op.color === 'white'
                          ? `${profile.username} con Blancas`
                          : `${profile.username} con Negras`}
                      </span>
                      <span className="text-[#edb183]/90 font-medium">
                        ({op.color === 'white' ? 'tú con Negras' : 'tú con Blancas'})
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{op.games} p.</span>
                    </div>
                    <div className="text-sm font-medium text-[#f4d8cd] truncate mt-0.5">
                      {op.name}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <div
                      className="text-right"
                      title={`Rendimiento de ${profile.username}: ${op.wins} victorias, ${op.draws} tablas, ${op.losses} derrotas`}
                    >
                      <div className="text-sm font-mono font-semibold tabular-nums text-[#f15152]">
                        {op.scoreRate.toFixed(1)}%
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-[#f4d8cd]/50">
                        {op.wins}V-{op.draws}E-{op.losses}D ({profile.username})
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onExploreOpening(op)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#1c2321] bg-[#e75a7c] hover:bg-[#f4d8cd] rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      Estudio
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl p-5">
          <div className="flex items-center justify-between pb-3 border-b border-[#f4d8cd]/12">
            <div>
              <h3 className="text-base font-display font-semibold text-[#f4d8cd]">
                Sus armas más peligrosas (evitar)
              </h3>
              <p className="text-xs text-[#f4d8cd]/65 mt-0.5">
                Esquemas donde <span className="text-[#f4d8cd] font-medium">{profile.username}</span>{' '}
                domina (evítalos cuando te toque el color opuesto)
              </p>
            </div>
          </div>

          {strengths.length === 0 ? (
            <p className="py-8 text-sm text-[#f4d8cd]/65 text-center">
              Sin aperturas destacadas por encima del 52% con muestra mínima suficiente.
            </p>
          ) : (
            <div className="divide-y divide-[#f4d8cd]/10 mt-1">
              {strengths.slice(0, 5).map((op) => (
                <div
                  key={op.key}
                  className="py-3 flex items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#f4d8cd]/65">
                      <span className="font-mono text-[#edb183]">{op.eco}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {op.color === 'white'
                          ? `${profile.username} con Blancas`
                          : `${profile.username} con Negras`}
                      </span>
                      <span className="text-[#e75a7c] font-medium">
                        ({op.color === 'white' ? 'tú con Negras' : 'tú con Blancas'})
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{op.games} p.</span>
                    </div>
                    <div className="text-sm font-medium text-[#f4d8cd] truncate mt-0.5">
                      {op.name}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <div
                      className="text-right"
                      title={`Rendimiento de ${profile.username}: ${op.wins} victorias, ${op.draws} tablas, ${op.losses} derrotas`}
                    >
                      <div className="text-sm font-mono font-semibold tabular-nums text-[#edb183]">
                        {op.scoreRate.toFixed(1)}%
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-[#f4d8cd]/50">
                        {op.wins}V-{op.draws}E-{op.losses}D ({profile.username})
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onExploreOpening(op)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#f4d8cd] bg-[#151b19] hover:bg-[#1c2321] border border-[#f4d8cd]/15 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      Revisar
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Gambits & Traps Used / Suffered */}
      <GambitsTrapsPanel
        playerUsername={profile.username}
        gambits={gambits}
        onExploreLine={onExploreOpening}
      />

      {/* Recent Repertoire Shifts Detector */}
      <RepertoireShiftsPanel
        playerUsername={profile.username}
        games={games}
        parsedMap={parsedMap}
        onExploreOpening={onExploreOpening}
      />

      {/* Detailed Time Management & Impulsivity */}
      <TimeManagementPanel
        playerUsername={profile.username}
        report={timeReport}
        analyzing={timeAnalyzing}
      />

      {/* Frequent Opponents Head-to-Head */}
      <FrequentOpponentsPanel
        playerUsername={profile.username}
        platform={profile.platform}
        games={games}
        onWatchGame={onWatchGame}
        onScoutOpponent={onScoutOpponent}
        onFilterGamesByOpponent={onFilterGamesByOpponent}
      />

      {/* Elo Trajectory & Terminations */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl p-5 flex flex-col justify-between gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-display font-semibold text-[#f4d8cd]">
                Tendencia de Elo por velocidad
              </h3>
              <p className="text-[11px] text-[#f4d8cd]/55 mt-0.5">
                {activeEloView === 'all'
                  ? 'Comparativa de todos los ritmos en la muestra'
                  : `Evolución en ${speedConfigs.find((s) => s.key === activeEloView)?.label || ''}`}
              </p>
            </div>

            {availableEloSpeeds.length > 1 && (
              <div className="flex items-center gap-0.5 p-0.5 bg-[#151b19] rounded-md border border-[#f4d8cd]/10">
                <button
                  type="button"
                  onClick={() => setEloSpeedView('all')}
                  className={`px-2 py-1 text-[11px] font-semibold rounded transition-colors whitespace-nowrap ${
                    activeEloView === 'all'
                      ? 'bg-[#e75a7c] text-[#1c2321]'
                      : 'text-[#f4d8cd]/65 hover:text-[#f4d8cd]'
                  }`}
                >
                  Todas
                </button>
                {availableEloSpeeds.map((sp) => (
                  <button
                    key={sp.key}
                    type="button"
                    onClick={() => setEloSpeedView(sp.key)}
                    className={`px-2 py-1 text-[11px] font-semibold rounded transition-colors whitespace-nowrap ${
                      activeEloView === sp.key
                        ? 'bg-[#edb183] text-[#1c2321]'
                        : 'text-[#f4d8cd]/65 hover:text-[#f4d8cd]'
                    }`}
                  >
                    {sp.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {allDisplayedPoints.length > 0 ? (
            <>
              <div className="relative">
                <svg
                  viewBox={`0 0 ${chartWidth} ${chartHeight}`}
                  className="w-full h-36 overflow-visible"
                >
                  <line
                    x1="12"
                    y1={16}
                    x2={chartWidth - 12}
                    y2={16}
                    stroke="rgba(244,216,205,0.10)"
                    strokeDasharray="3 3"
                  />
                  <line
                    x1="12"
                    y1={chartHeight / 2}
                    x2={chartWidth - 12}
                    y2={chartHeight / 2}
                    stroke="rgba(244,216,205,0.08)"
                    strokeDasharray="3 3"
                  />
                  <line
                    x1="12"
                    y1={chartHeight - 16}
                    x2={chartWidth - 12}
                    y2={chartHeight - 16}
                    stroke="rgba(244,216,205,0.14)"
                    strokeDasharray="3 3"
                  />

                  <text
                    x="12"
                    y="12"
                    fill="rgba(244,216,205,0.45)"
                    fontSize="10"
                    fontFamily="monospace"
                  >
                    {Math.round(maxR)}
                  </text>
                  <text
                    x="12"
                    y={chartHeight - 3}
                    fill="rgba(244,216,205,0.45)"
                    fontSize="10"
                    fontFamily="monospace"
                  >
                    {Math.round(minR)}
                  </text>

                  {renderedSpeedSeries.map((series) =>
                    series.coords.length > 1 ? (
                      <polyline
                        key={series.key}
                        fill="none"
                        stroke={series.color}
                        strokeWidth={activeEloView === 'all' ? '2.1' : '2.5'}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        opacity={activeEloView === 'all' ? 0.92 : 1}
                        points={series.polyline}
                      />
                    ) : series.coords.length === 1 ? (
                      <circle
                        key={series.key}
                        cx={series.coords[0].x}
                        cy={series.coords[0].y}
                        r="3.5"
                        fill={series.color}
                      />
                    ) : null
                  )}
                </svg>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-[#f4d8cd]/10">
                {availableEloSpeeds.map((sp) => {
                  const pts = metrics.ratingTrendBySpeed[sp.key];
                  const first = pts[0]?.rating ?? 0;
                  const last = pts[pts.length - 1]?.rating ?? 0;
                  const diff = last - first;
                  const isFocused = activeEloView === sp.key;

                  return (
                    <button
                      key={sp.key}
                      type="button"
                      onClick={() =>
                        setEloSpeedView((prev) => (prev === sp.key ? 'all' : sp.key))
                      }
                      className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-left transition-colors ${
                        isFocused
                          ? 'bg-[#151b19] border-[#edb183]/45'
                          : 'bg-[#151b19]/60 border-[#f4d8cd]/8 hover:border-[#f4d8cd]/20'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#f4d8cd]/85 truncate">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: sp.color }}
                        />
                        {sp.label}
                      </span>
                      <span className="font-mono text-[11px] tabular-nums shrink-0">
                        <span className="text-[#f4d8cd]">{last}</span>
                        {pts.length > 1 && (
                          <span
                            className={`ml-1 ${
                              diff > 0
                                ? 'text-[#edb183]'
                                : diff < 0
                                ? 'text-[#f15152]'
                                : 'text-[#f4d8cd]/50'
                            }`}
                          >
                            {diff > 0 ? `+${diff}` : diff}
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="h-36 flex items-center justify-center text-xs text-[#f4d8cd]/50">
              Datos de Elo insuficientes.
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl p-5 flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-display font-semibold text-[#f4d8cd] mb-1">
              Finalización de partidas
            </h3>
            <p className="text-[11px] text-[#f4d8cd]/55 mb-4">
              Desglose de victorias y derrotas de {profile.username} según el desenlace
            </p>
          </div>
          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[#f4d8cd]/65">Mate (V / D)</span>
              <span className="font-mono tabular-nums text-[#f4d8cd]">
                <span className="text-[#edb183]">{term.checkmateWins}</span> /{' '}
                <span className="text-[#f15152]">{term.checkmateLosses}</span>
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#f4d8cd]/65">Abandono (V / D)</span>
              <span className="font-mono tabular-nums text-[#f4d8cd]">
                <span className="text-[#edb183]">{term.resignWins}</span> /{' '}
                <span className="text-[#f15152]">{term.resignLosses}</span>
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#f4d8cd]/65">Por tiempo (V / D)</span>
              <span className="font-mono tabular-nums text-[#f4d8cd]">
                <span className="text-[#edb183]">{term.timeoutWins}</span> /{' '}
                <span className="text-[#f15152]">{term.timeoutLosses}</span>
              </span>
            </div>
            <div className="flex items-center justify-between pt-3 border-t border-[#f4d8cd]/12">
              <span className="text-[#f4d8cd]/65">Total V / E / D</span>
              <span className="font-mono tabular-nums text-[#f4d8cd] font-semibold">
                {totalWins} / {term.draws} / {totalLosses}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Weekday & Hourly Activity */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-display font-semibold text-[#f4d8cd]">
                Actividad por día de la semana
              </h3>
              <p className="text-[11px] text-[#f4d8cd]/55 mt-0.5">
                Días con mayor volumen de partidas y efectividad de {profile.username}
              </p>
            </div>
            {mostActiveWeekday && mostActiveWeekday.games > 0 && (
              <span className="text-xs font-mono tabular-nums text-[#edb183]">
                Pico: {mostActiveWeekday.fullLabel} ({mostActiveWeekday.games} p.)
              </span>
            )}
          </div>

          <div className="grid grid-cols-7 gap-1 sm:gap-2 items-end h-36 pt-5">
            {weekdayList.map((day) => {
              const heightPct =
                day.games > 0 ? Math.max(14, (day.games / maxWeekdayGames) * 100) : 4;
              const isPeak = mostActiveWeekday?.day === day.day && day.games > 0;
              const barColor =
                day.games === 0
                  ? 'bg-[#151b19]'
                  : day.scoreRate >= 55
                  ? 'bg-[#edb183]'
                  : day.scoreRate < 45
                  ? 'bg-[#f15152]'
                  : 'bg-[#e75a7c]';

              return (
                <div
                  key={day.day}
                  className="flex flex-col items-center justify-end h-full gap-1.5"
                  title={`${day.fullLabel}: ${day.games} partidas (${day.wins}V-${day.draws}E-${day.losses}D · ${day.scoreRate.toFixed(0)}% pts)`}
                >
                  <span className="text-[10px] font-mono tabular-nums text-[#f4d8cd]/70">
                    {day.games > 0 ? day.games : '0'}
                  </span>
                  <div className="w-full flex-1 flex items-end">
                    <div
                      style={{ height: `${heightPct}%` }}
                      className={`w-full rounded-t-sm transition-all ${barColor} ${
                        isPeak ? 'ring-1 ring-[#f4d8cd]/65' : ''
                      }`}
                    />
                  </div>
                  <div className="text-center">
                    <div
                      className={`text-[10px] sm:text-[11px] font-medium ${
                        isPeak ? 'text-[#edb183]' : 'text-[#f4d8cd]/80'
                      }`}
                    >
                      {day.label}
                    </div>
                    <div className="text-[9px] sm:text-[10px] font-mono tabular-nums text-[#f4d8cd]/45">
                      {day.games > 0 ? `${Math.round(day.scoreRate)}%` : '—'}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pt-3 border-t border-[#f4d8cd]/10 flex flex-wrap items-center justify-between gap-2 text-xs text-[#f4d8cd]/70">
            <span>
              Fin de semana (Sáb–Dom):{' '}
              <strong className="font-mono text-[#f4d8cd]">{weekendPct}%</strong> de sus partidas
            </span>
            {bestWeekday && (
              <span>
                Mejor rendimiento:{' '}
                <strong className="text-[#edb183]">
                  {bestWeekday.fullLabel} ({bestWeekday.scoreRate.toFixed(0)}%)
                </strong>
              </span>
            )}
          </div>
        </div>

        <div className="lg:col-span-6 bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-display font-semibold text-[#f4d8cd]">
                Actividad por hora (local)
              </h3>
              <p className="text-[11px] text-[#f4d8cd]/55 mt-0.5">
                Franjas horarias donde más juega y rinde {profile.username}
              </p>
            </div>
            <span className="text-xs text-[#f4d8cd]/60 font-mono shrink-0">12 AM – 11 PM</span>
          </div>
          <div>
            <div className="h-36 flex items-end gap-0.5 sm:gap-1 pt-4">
              {metrics.hourlyActivity.map((bucket) => {
                const heightPct =
                  bucket.games > 0 ? Math.max(12, (bucket.games / maxHourGames) * 100) : 4;
                const barColor =
                  bucket.games === 0
                    ? 'bg-[#151b19]'
                    : bucket.scoreRate >= 55
                    ? 'bg-emerald-500'
                    : bucket.scoreRate < 45
                    ? 'bg-red-500'
                    : 'bg-yellow-400';

                return (
                  <div
                    key={bucket.hour}
                    className="flex-1 flex flex-col items-center justify-end h-full group relative"
                    title={`${formatHour12h(bucket.hour)} — ${bucket.games} partidas (${bucket.scoreRate.toFixed(0)}% efectividad)`}
                  >
                    <div
                      style={{ height: `${heightPct}%` }}
                      className={`w-full rounded-t-sm transition-opacity ${barColor}`}
                    />
                  </div>
                );
              })}
            </div>
            <div className="mt-1.5 flex justify-between text-[10px] font-mono text-[#f4d8cd]/45">
              <span>12 AM</span>
              <span>6 AM</span>
              <span>12 PM</span>
              <span>6 PM</span>
              <span>11 PM</span>
            </div>
          </div>

          <div className="pt-3 border-t border-[#f4d8cd]/10 flex flex-wrap items-center gap-4 text-[11px] text-[#f4d8cd]/60">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" />
              &ge;55% pts
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-yellow-400" />
              45–54% pts
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-red-500" />
              &lt;45% pts
            </span>
          </div>
        </div>
      </section>

      {/* Monthly Daily Activity Squares Grid */}
      {(() => {
        const monthIdxInList = monthlyCalendar.months.indexOf(activeMonthKey);
        const canPrevMonth = monthIdxInList > 0;
        const canNextMonth =
          monthIdxInList >= 0 && monthIdxInList < monthlyCalendar.months.length - 1;

        const displayedDay =
          (selectedDayKey &&
            activeMonthData.days.find((d) => d.dateKey === selectedDayKey)) ||
          activeMonthData.peakDay ||
          activeMonthData.days[0];

        const getSquareClass = (day: DailyActivityStat) => {
          if (day.games === 0) {
            return 'bg-[#151b19] border-[#f4d8cd]/8 text-[#f4d8cd]/35 hover:border-[#f4d8cd]/25';
          }
          const ratio =
            activeMonthData.maxDayGames > 0 ? day.games / activeMonthData.maxDayGames : 0;
          if (ratio >= 0.75) {
            return 'bg-emerald-400 border-emerald-200/80 text-[#0c1612]';
          }
          if (ratio >= 0.5) {
            return 'bg-emerald-500/85 border-emerald-300/60 text-[#0c1612]';
          }
          if (ratio >= 0.25) {
            return 'bg-emerald-700/75 border-emerald-500/50 text-[#f4d8cd]';
          }
          return 'bg-emerald-950/90 border-emerald-700/45 text-[#f4d8cd]';
        };

        return (
          <section className="bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl p-4 sm:p-5 flex flex-col gap-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#f4d8cd]/10">
              <div>
                <div className="flex items-center gap-2">
                  <CalendarDays className="w-4 h-4 text-emerald-400" />
                  <h3 className="text-sm font-display font-semibold text-[#f4d8cd]">
                    Actividad mensual día a día
                  </h3>
                </div>
                <p className="text-[11px] text-[#f4d8cd]/55 mt-0.5">
                  Cada cuadro muestra un día del mes de {profile.username}. Toca un día para ver su detalle.
                </p>
              </div>

              <div className="flex items-center justify-between sm:justify-end gap-1.5">
                <button
                  type="button"
                  disabled={!canPrevMonth}
                  onClick={() => {
                    if (canPrevMonth) {
                      setSelectedMonthKey(monthlyCalendar.months[monthIdxInList - 1]);
                      setSelectedDayKey(null);
                    }
                  }}
                  aria-label="Mes anterior"
                  className="p-1.5 rounded-lg bg-[#151b19] border border-[#f4d8cd]/15 text-[#f4d8cd] hover:border-[#edb183]/50 disabled:opacity-35 transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>

                <select
                  value={activeMonthKey}
                  onChange={(e) => {
                    setSelectedMonthKey(e.target.value);
                    setSelectedDayKey(null);
                  }}
                  aria-label="Seleccionar mes"
                  className="px-3 py-1.5 text-xs font-semibold bg-[#151b19] border border-[#f4d8cd]/15 rounded-lg text-[#f4d8cd] focus:outline-none focus:border-[#e75a7c]"
                >
                  {[...monthlyCalendar.months].reverse().map((mk) => {
                    const [yy, mm] = mk.split('-');
                    return (
                      <option key={mk} value={mk}>
                        {MONTH_NAMES_ES[Number(mm) - 1]} {yy}
                      </option>
                    );
                  })}
                </select>

                <button
                  type="button"
                  disabled={!canNextMonth}
                  onClick={() => {
                    if (canNextMonth) {
                      setSelectedMonthKey(monthlyCalendar.months[monthIdxInList + 1]);
                      setSelectedDayKey(null);
                    }
                  }}
                  aria-label="Mes siguiente"
                  className="p-1.5 rounded-lg bg-[#151b19] border border-[#f4d8cd]/15 text-[#f4d8cd] hover:border-[#edb183]/50 disabled:opacity-35 transition-colors"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Monthly KPIs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <div className="bg-[#151b19]/75 border border-[#f4d8cd]/10 rounded-lg px-3 py-2">
                <div className="text-[11px] text-[#f4d8cd]/55">Partidas en {MONTH_NAMES_ES[activeMonthData.monthIndex]}</div>
                <div className="font-mono font-bold text-sm sm:text-base tabular-nums text-[#f4d8cd] mt-0.5">
                  {activeMonthData.totalGames.toLocaleString('es-ES')}
                </div>
              </div>
              <div className="bg-[#151b19]/75 border border-[#f4d8cd]/10 rounded-lg px-3 py-2">
                <div className="text-[11px] text-[#f4d8cd]/55">Días con actividad</div>
                <div className="font-mono font-bold text-sm sm:text-base tabular-nums text-[#edb183] mt-0.5">
                  {activeMonthData.activeDays} / {activeMonthData.days.length}
                </div>
              </div>
              <div className="bg-[#151b19]/75 border border-[#f4d8cd]/10 rounded-lg px-3 py-2">
                <div className="text-[11px] text-[#f4d8cd]/55">Balance del mes</div>
                <div className="font-mono font-bold text-sm sm:text-base tabular-nums text-[#f4d8cd] mt-0.5">
                  {activeMonthData.totalWins}V · {activeMonthData.totalDraws}E · {activeMonthData.totalLosses}D
                </div>
              </div>
              <div className="bg-[#151b19]/75 border border-[#f4d8cd]/10 rounded-lg px-3 py-2">
                <div className="text-[11px] text-[#f4d8cd]/55">Día pico</div>
                <div className="font-mono font-bold text-sm sm:text-base tabular-nums text-emerald-400 mt-0.5">
                  {activeMonthData.peakDay
                    ? `Día ${activeMonthData.peakDay.day} (${activeMonthData.peakDay.games} p.)`
                    : '—'}
                </div>
              </div>
            </div>

            {/* Weekday Header + Day Squares Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              <div className="lg:col-span-8">
                <div className="grid grid-cols-7 gap-1 sm:gap-1.5 mb-1.5 text-center text-[10px] sm:text-[11px] font-medium text-[#f4d8cd]/55">
                  {WEEKDAY_SHORT_ES.map((wd) => (
                    <div key={wd}>{wd}</div>
                  ))}
                </div>

                <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
                  {Array.from({ length: activeMonthData.startOffset }, (_, idx) => (
                    <div
                      key={`empty-${idx}`}
                      className="aspect-square rounded-md bg-[#151b19]/25 border border-transparent"
                      aria-hidden="true"
                    />
                  ))}

                  {activeMonthData.days.map((dayStat) => {
                    const isSelected = displayedDay?.dateKey === dayStat.dateKey;
                    return (
                      <button
                        key={dayStat.dateKey}
                        type="button"
                        onClick={() => setSelectedDayKey(dayStat.dateKey)}
                        onMouseEnter={() => setSelectedDayKey(dayStat.dateKey)}
                        title={
                          dayStat.games > 0
                            ? `${dayStat.day} de ${activeMonthData.label}: ${dayStat.games} partidas (${dayStat.wins}V-${dayStat.draws}E-${dayStat.losses}D · ${dayStat.scoreRate.toFixed(0)}%)`
                            : `${dayStat.day} de ${activeMonthData.label}: sin partidas`
                        }
                        className={`aspect-square rounded-md border p-1 sm:p-1.5 flex flex-col justify-between text-left transition-all focus:outline-none ${getSquareClass(
                          dayStat
                        )} ${isSelected ? 'ring-2 ring-white z-10' : ''}`}
                      >
                        <span className="text-[9px] sm:text-[10px] font-mono leading-none opacity-80">
                          {dayStat.day}
                        </span>
                        <span className="self-end text-[10px] sm:text-xs font-mono font-bold tabular-nums leading-none">
                          {dayStat.games > 0 ? dayStat.games : ''}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Selected Day Detail + Intensity Legend */}
              <div className="lg:col-span-4 flex flex-col gap-3">
                {displayedDay && (
                  <div className="bg-[#151b19] border border-[#f4d8cd]/12 rounded-xl p-3.5 flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#f4d8cd]">
                        {displayedDay.day} de {activeMonthData.label}
                      </span>
                      <span className="text-xs font-mono font-bold tabular-nums text-emerald-400">
                        {displayedDay.games}{' '}
                        {displayedDay.games === 1 ? 'partida' : 'partidas'}
                      </span>
                    </div>

                    {displayedDay.games > 0 ? (
                      <>
                        <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#f4d8cd]/75">
                          <span>
                            {displayedDay.wins}V · {displayedDay.draws}E · {displayedDay.losses}D
                          </span>
                          <span className="text-[#edb183] font-semibold">
                            {displayedDay.scoreRate.toFixed(0)}% pts
                          </span>
                        </div>
                        <div className="h-2.5 w-full rounded-sm overflow-hidden flex bg-[#09090b] border border-[#f4d8cd]/20">
                          {displayedDay.wins > 0 && (
                            <div
                              style={{
                                width: `${(displayedDay.wins / displayedDay.games) * 100}%`,
                              }}
                              className="bg-white"
                            />
                          )}
                          {displayedDay.draws > 0 && (
                            <div
                              style={{
                                width: `${(displayedDay.draws / displayedDay.games) * 100}%`,
                              }}
                              className="bg-[#737373]"
                            />
                          )}
                          {displayedDay.losses > 0 && (
                            <div
                              style={{
                                width: `${(displayedDay.losses / displayedDay.games) * 100}%`,
                              }}
                              className="bg-[#09090b]"
                            />
                          )}
                        </div>
                      </>
                    ) : (
                      <p className="text-[11px] text-[#f4d8cd]/50">
                        Sin partidas registradas en esta fecha dentro de la muestra cargada.
                      </p>
                    )}
                  </div>
                )}

                <div className="bg-[#151b19]/60 border border-[#f4d8cd]/10 rounded-xl p-3 flex items-center justify-between text-[11px] text-[#f4d8cd]/65">
                  <span>Menos</span>
                  <div className="flex items-center gap-1.5">
                    <span className="w-3.5 h-3.5 rounded-[3px] bg-[#151b19] border border-[#f4d8cd]/15" title="0 partidas" />
                    <span className="w-3.5 h-3.5 rounded-[3px] bg-emerald-950/90 border border-emerald-700/45" title="Actividad baja" />
                    <span className="w-3.5 h-3.5 rounded-[3px] bg-emerald-700/75 border border-emerald-500/50" title="Actividad media" />
                    <span className="w-3.5 h-3.5 rounded-[3px] bg-emerald-500/85 border border-emerald-300/60" title="Actividad alta" />
                    <span className="w-3.5 h-3.5 rounded-[3px] bg-emerald-400 border border-white/60" title="Día pico" />
                  </div>
                  <span>Más</span>
                </div>
              </div>
            </div>
          </section>
        );
      })()}
    </div>
  );
};
