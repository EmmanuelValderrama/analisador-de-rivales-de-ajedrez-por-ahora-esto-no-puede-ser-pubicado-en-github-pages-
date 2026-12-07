import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Clock, Zap, Timer, BookOpen } from 'lucide-react';
import type { TimeClass } from '../types/chess';
import type { TimeManagementReport } from '../utils/timeAnalytics';

interface TimeManagementPanelProps {
  playerUsername: string;
  report: TimeManagementReport | null;
  analyzing: boolean;
}

const SPEED_LABELS: Record<TimeClass, string> = {
  all: 'Todos',
  bullet: 'Bullet',
  blitz: 'Blitz',
  rapid: 'Rápidas',
  classical: 'Clásicas',
};

export const TimeManagementPanel: React.FC<TimeManagementPanelProps> = ({
  playerUsername,
  report,
  analyzing,
}) => {
  const [expanded, setExpanded] = useState<boolean>(true);
  const [selectedSpeed, setSelectedSpeed] = useState<TimeClass>('all');
  const [openingColor, setOpeningColor] = useState<'white' | 'black'>('white');

  useEffect(() => {
    if (!report) return;
    if (report.bySpeed[selectedSpeed]?.clockGames) return;
    const preferredOrder: TimeClass[] = ['rapid', 'blitz', 'bullet', 'all', 'classical'];
    const firstValid = preferredOrder.find((sp) => (report.bySpeed[sp]?.clockGames ?? 0) > 0);
    if (firstValid) setSelectedSpeed(firstValid);
  }, [report, selectedSpeed]);

  if (!report && !analyzing) return null;

  const activeStats = report?.bySpeed[selectedSpeed] ?? report?.bySpeed.all ?? null;

  if (!activeStats || activeStats.clockGames === 0) {
    if (!analyzing) return null;
    return (
      <section className="bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl p-5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-lg font-display font-bold text-[#f4d8cd]">Gestión del tiempo</h3>
            <p className="text-xs text-[#f4d8cd]/60 mt-0.5">
              Analizando marcas de reloj e impulsividad de {playerUsername}...
            </p>
          </div>
        </div>
      </section>
    );
  }

  const openingList =
    openingColor === 'white' ? activeStats.openingsWhite : activeStats.openingsBlack;
  const visibleOpenings = openingList.slice(0, 6);
  const colorLabel = openingColor === 'white' ? 'con blancas' : 'con negras';

  // Dynamic insight for Theory Exit
  const bestPrep = [...visibleOpenings].sort((a, b) => b.avgExitMove - a.avgExitMove)[0];
  const worstPrep = [...visibleOpenings].sort((a, b) => a.avgExitMove - b.avgExitMove)[0];

  return (
    <section className="bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl overflow-hidden">
      {/* Header Strip */}
      <div className="px-5 py-4 bg-[#151b19]/60 border-b border-[#f4d8cd]/12 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h3 className="text-lg font-display font-bold text-[#f4d8cd]">Gestión del tiempo</h3>
            <span className="text-xs font-mono tabular-nums text-[#edb183]">
              {SPEED_LABELS[activeStats.speed]}
            </span>
          </div>
          <p className="text-xs text-[#f4d8cd]/65 font-mono tabular-nums mt-0.5">
            {activeStats.totalGames.toLocaleString('es-ES')} partidas · datos de reloj en{' '}
            {activeStats.clockCoveragePct}%
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {report && report.availableSpeeds.length > 1 && (
            <div className="flex items-center gap-1 p-1 bg-[#151b19] rounded-lg border border-[#f4d8cd]/10">
              {report.availableSpeeds.map((sp) => (
                <button
                  key={sp}
                  type="button"
                  onClick={() => setSelectedSpeed(sp)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    selectedSpeed === sp
                      ? 'bg-[#e75a7c] text-[#1c2321]'
                      : 'text-[#f4d8cd]/70 hover:text-[#f4d8cd]'
                  }`}
                >
                  {SPEED_LABELS[sp]}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#f4d8cd] bg-[#151b19] hover:bg-[#1c2321] border border-[#f4d8cd]/15 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {expanded ? (
              <>
                Ver menos
                <ChevronUp className="w-3.5 h-3.5" />
              </>
            ) : (
              <>
                Ver más
                <ChevronDown className="w-3.5 h-3.5" />
              </>
            )}
          </button>
        </div>
      </div>

      {/* Top 4 KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#f4d8cd]/12 border-b border-[#f4d8cd]/12">
        <div className="p-4">
          <div className="text-xl font-mono font-bold tabular-nums text-[#f4d8cd]">
            {activeStats.avgTheoryExitMove} jugadas
          </div>
          <div className="text-xs text-[#f4d8cd]/65 mt-0.5">sale de teoría (media)</div>
        </div>

        <div className="p-4">
          <div className="text-xl font-mono font-bold tabular-nums text-[#f4d8cd]">
            {activeStats.lowClockRatePct}%
          </div>
          <div className="text-xs text-[#f4d8cd]/65 mt-0.5">partidas bajo 0:30</div>
        </div>

        <div className="p-4">
          <div
            className={`text-xl font-mono font-bold tabular-nums ${
              activeStats.errorMultiplier >= 1.3 ? 'text-[#f15152]' : 'text-[#edb183]'
            }`}
          >
            ×{activeStats.errorMultiplier.toFixed(1)}
          </div>
          <div className="text-xs text-[#f4d8cd]/65 mt-0.5">tasa de errores en apuros</div>
        </div>

        <div className="p-4">
          <div className="text-xl font-mono font-bold tabular-nums text-[#e75a7c]">
            {activeStats.instantOutOfTheoryPct}%
          </div>
          <div className="text-xs text-[#f4d8cd]/65 mt-0.5">jugadas instantáneas fuera de teoría</div>
        </div>
      </div>

      {expanded && (
        <div className="p-5 grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Card 1: Salida de teoría por apertura */}
          <div className="bg-[#151b19]/75 border border-[#f4d8cd]/10 rounded-xl p-4 flex flex-col justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#f4d8cd]/10">
                <div className="flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-[#edb183]" />
                  <h4 className="text-sm font-display font-bold text-[#f4d8cd]">
                    Salida de teoría por apertura
                  </h4>
                </div>

                <div className="flex items-center gap-1 p-0.5 bg-[#1c2321] rounded-md border border-[#f4d8cd]/10">
                  <button
                    type="button"
                    onClick={() => setOpeningColor('white')}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded transition-colors whitespace-nowrap ${
                      openingColor === 'white'
                        ? 'bg-[#f4d8cd] text-[#1c2321]'
                        : 'text-[#f4d8cd]/65 hover:text-[#f4d8cd]'
                    }`}
                  >
                    {playerUsername} · con blancas
                  </button>
                  <button
                    type="button"
                    onClick={() => setOpeningColor('black')}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded transition-colors whitespace-nowrap ${
                      openingColor === 'black'
                        ? 'bg-[#edb183] text-[#1c2321]'
                        : 'text-[#f4d8cd]/65 hover:text-[#f4d8cd]'
                    }`}
                  >
                    {playerUsername} · con negras
                  </button>
                </div>
              </div>

              {visibleOpenings.length === 0 ? (
                <p className="py-6 text-xs text-[#f4d8cd]/55 text-center">
                  Sin datos suficientes de reloj {colorLabel}.
                </p>
              ) : (
                <div className="divide-y divide-[#f4d8cd]/8 mt-1">
                  {visibleOpenings.map((op) => (
                    <div
                      key={`${op.eco}-${op.name}`}
                      className="py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#f4d8cd] truncate">{op.name}</div>
                        <div className="text-[11px] text-[#f4d8cd]/55 font-mono">
                          {op.eco} · {op.games} {op.games === 1 ? 'partida' : 'partidas'}
                        </div>
                      </div>
                      <span className="font-mono text-xs font-semibold tabular-nums text-[#edb183] shrink-0">
                        jug. {op.avgExitMove}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {visibleOpenings.length > 0 && (
              <div className="pt-3 border-t border-[#f4d8cd]/10 text-xs text-[#f4d8cd]/75 leading-relaxed">
                <div className="text-[11px] font-mono text-[#f4d8cd]/50 mb-1">
                  {openingList.length} {openingList.length === 1 ? 'apertura' : 'aperturas'} {colorLabel}
                </div>
                {bestPrep && worstPrep && bestPrep.name !== worstPrep.name ? (
                  <p>
                    En <span className="text-[#f4d8cd] font-medium">{bestPrep.name}</span> juega de
                    memoria hasta la jugada{' '}
                    <span className="font-mono text-[#edb183]">{bestPrep.avgExitMove}</span>. En{' '}
                    <span className="text-[#f4d8cd] font-medium">{worstPrep.name}</span> piensa desde la
                    jugada <span className="font-mono text-[#f15152]">{worstPrep.avgExitMove}</span>: su
                    terreno menos preparado.
                  </p>
                ) : (
                  <p>
                    En <span className="text-[#f4d8cd] font-medium">{visibleOpenings[0].name}</span>{' '}
                    empieza a pensar en torno a la jugada{' '}
                    <span className="font-mono text-[#edb183]">{visibleOpenings[0].avgExitMove}</span>.
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Card 2: Reloj por fase */}
          <div className="bg-[#151b19]/75 border border-[#f4d8cd]/10 rounded-xl p-4 flex flex-col justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 pb-3 border-b border-[#f4d8cd]/10">
                <Timer className="w-4 h-4 text-[#edb183]" />
                <h4 className="text-sm font-display font-bold text-[#f4d8cd]">Reloj por fase</h4>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-3">
                <div className="p-3 rounded-lg bg-[#232b29] border border-[#f4d8cd]/10">
                  <div className="text-xl font-mono font-bold tabular-nums text-[#f4d8cd]">
                    {activeStats.phaseClockPct.opening}%
                  </div>
                  <div className="text-xs text-[#f4d8cd]/65 mt-0.5">Apertura</div>
                </div>
                <div className="p-3 rounded-lg bg-[#232b29] border border-[#f4d8cd]/10">
                  <div className="text-xl font-mono font-bold tabular-nums text-[#edb183]">
                    {activeStats.phaseClockPct.middlegame}%
                  </div>
                  <div className="text-xs text-[#f4d8cd]/65 mt-0.5">Medio juego</div>
                </div>
                <div className="p-3 rounded-lg bg-[#232b29] border border-[#f4d8cd]/10">
                  <div className="text-xl font-mono font-bold tabular-nums text-[#e75a7c]">
                    {activeStats.phaseClockPct.endgame}%
                  </div>
                  <div className="text-xs text-[#f4d8cd]/65 mt-0.5">Final</div>
                </div>
              </div>

              {/* Phase visual bar */}
              <div className="mt-4 h-3 w-full rounded-sm overflow-hidden flex bg-[#1c2321] border border-[#f4d8cd]/15">
                {activeStats.phaseClockPct.opening > 0 && (
                  <div
                    style={{ width: `${activeStats.phaseClockPct.opening}%` }}
                    className="bg-[#f4d8cd]"
                    title={`Apertura: ${activeStats.phaseClockPct.opening}%`}
                  />
                )}
                {activeStats.phaseClockPct.middlegame > 0 && (
                  <div
                    style={{ width: `${activeStats.phaseClockPct.middlegame}%` }}
                    className="bg-[#edb183]"
                    title={`Medio juego: ${activeStats.phaseClockPct.middlegame}%`}
                  />
                )}
                {activeStats.phaseClockPct.endgame > 0 && (
                  <div
                    style={{ width: `${activeStats.phaseClockPct.endgame}%` }}
                    className="bg-[#e75a7c]"
                    title={`Final: ${activeStats.phaseClockPct.endgame}%`}
                  />
                )}
              </div>
            </div>

            <p className="pt-3 border-t border-[#f4d8cd]/10 text-xs text-[#f4d8cd]/75 leading-relaxed">
              Quema el{' '}
              <span className="font-mono text-[#edb183] font-semibold">
                {activeStats.phaseClockPct.middlegame}%
              </span>{' '}
              del reloj en el medio juego
              {activeStats.avgEndgameEntryClockSec !== null
                ? ` y llega a los finales con ~${activeStats.avgEndgameEntryClockSec}s.`
                : '.'}{' '}
              {activeStats.phaseClockPct.middlegame >= 65
                ? 'Alargar la partida juega a tu favor.'
                : 'Dosifica su reloj de forma equilibrada entre fases.'}
            </p>
          </div>

          {/* Card 3: Bajo presión */}
          <div className="bg-[#151b19]/75 border border-[#f4d8cd]/10 rounded-xl p-4 flex flex-col justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 pb-3 border-b border-[#f4d8cd]/10">
                <Clock className="w-4 h-4 text-[#f15152]" />
                <h4 className="text-sm font-display font-bold text-[#f4d8cd]">Bajo presión</h4>
              </div>

              <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-2.5 rounded-lg bg-[#232b29] border border-[#f4d8cd]/10">
                  <div className="text-base font-mono font-bold tabular-nums text-[#f4d8cd]">
                    {activeStats.lowClockRatePct}%
                  </div>
                  <div className="text-[11px] text-[#f4d8cd]/60 mt-0.5">partidas bajo 0:30</div>
                </div>
                <div className="p-2.5 rounded-lg bg-[#232b29] border border-[#f4d8cd]/10">
                  <div className="text-base font-mono font-bold tabular-nums text-[#f4d8cd]">
                    {activeStats.avgLowClockEntryMove !== null
                      ? `jug. ${activeStats.avgLowClockEntryMove}`
                      : '—'}
                  </div>
                  <div className="text-[11px] text-[#f4d8cd]/60 mt-0.5">entrada media en apuros</div>
                </div>
                <div className="p-2.5 rounded-lg bg-[#232b29] border border-[#f4d8cd]/10">
                  <div className="text-base font-mono font-bold tabular-nums text-[#edb183]">
                    {activeStats.normalClockErrorRatePct}%
                  </div>
                  <div className="text-[11px] text-[#f4d8cd]/60 mt-0.5">errores con tiempo</div>
                </div>
                <div className="p-2.5 rounded-lg bg-[#232b29] border border-[#f4d8cd]/10">
                  <div className="text-base font-mono font-bold tabular-nums text-[#f15152]">
                    {activeStats.lowClockErrorRatePct}%
                  </div>
                  <div className="text-[11px] text-[#f4d8cd]/60 mt-0.5">errores en apuros</div>
                </div>
              </div>

              <div className="mt-3 flex items-center gap-6 text-xs">
                <span className="text-[#f4d8cd]/70">
                  Pierde por bandera{' '}
                  <strong className="font-mono text-[#f15152]">{activeStats.timeoutLosses}</strong>
                </span>
                <span className="text-[#f4d8cd]/70">
                  Gana por bandera{' '}
                  <strong className="font-mono text-[#edb183]">{activeStats.timeoutWins}</strong>
                </span>
              </div>
            </div>

            <p className="pt-3 border-t border-[#f4d8cd]/10 text-xs text-[#f4d8cd]/75 leading-relaxed">
              {activeStats.errorMultiplier <= 1.15 ? (
                <>
                  Aguanta bien la presión: por debajo de 0:30 su tasa de errores apenas cambia (
                  <span className="font-mono text-[#edb183]">×{activeStats.errorMultiplier.toFixed(1)}</span>
                  ). No cuentes con que el reloj le haga fallar.
                </>
              ) : (
                <>
                  Sufre bajo presión: por debajo de 0:30 sus errores se multiplican por{' '}
                  <span className="font-mono text-[#f15152]">×{activeStats.errorMultiplier.toFixed(1)}</span>
                  . Complicar la posición para gastar su reloj es muy efectivo.
                </>
              )}
            </p>
          </div>

          {/* Card 4: Impulsividad */}
          <div className="bg-[#151b19]/75 border border-[#f4d8cd]/10 rounded-xl p-4 flex flex-col justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 pb-3 border-b border-[#f4d8cd]/10">
                <Zap className="w-4 h-4 text-[#e75a7c]" />
                <h4 className="text-sm font-display font-bold text-[#f4d8cd]">Impulsividad</h4>
              </div>

              <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-3 rounded-lg bg-[#232b29] border border-[#f4d8cd]/10">
                  <div className="text-xl font-mono font-bold tabular-nums text-[#e75a7c]">
                    {activeStats.instantOutOfTheoryPct}%
                  </div>
                  <div className="text-[11px] text-[#f4d8cd]/65 mt-0.5">
                    jugadas &lt;2s (fuera de teoría)
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-[#232b29] border border-[#f4d8cd]/10">
                  <div className="text-xl font-mono font-bold tabular-nums text-[#f4d8cd]">
                    {activeStats.instantAfterOppThinkPct}%
                  </div>
                  <div className="text-[11px] text-[#f4d8cd]/65 mt-0.5">
                    respuestas instantáneas tras tu reflexión
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-[#232b29] border border-[#f4d8cd]/10">
                  <div className="text-xl font-mono font-bold tabular-nums text-[#f15152]">
                    {activeStats.errorsUnder5sPct}%
                  </div>
                  <div className="text-[11px] text-[#f4d8cd]/65 mt-0.5">
                    de sus errores en &lt;5s
                  </div>
                </div>
              </div>
            </div>

            <p className="pt-3 border-t border-[#f4d8cd]/10 text-xs text-[#f4d8cd]/75 leading-relaxed">
              El{' '}
              <span className="font-mono text-[#e75a7c] font-semibold">
                {activeStats.instantOutOfTheoryPct}%
              </span>{' '}
              de sus jugadas fuera de teoría llegan en menos de 2 segundos, y ahí vive el{' '}
              <span className="font-mono text-[#f15152] font-semibold">
                {activeStats.errorsUnder5sPct}%
              </span>{' '}
              de sus errores graves.{' '}
              {activeStats.instantOutOfTheoryPct >= 20
                ? 'Provoca respuestas rápidas con jugadas inesperadas.'
                : 'Tiende a calcular antes de responder fuera de libro.'}
            </p>
          </div>
        </div>
      )}
    </section>
  );
};
