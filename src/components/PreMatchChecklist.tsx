import React, { useMemo, useState } from 'react';
import { Check, Copy, ArrowUpRight, RotateCcw, Swords } from 'lucide-react';
import type {
  OpeningSummary,
  PlayerProfile,
  PsychologicalMetrics,
} from '../types/chess';

function formatHour12h(hour: number): string {
  const normalized = ((hour % 24) + 24) % 24;
  const period = normalized >= 12 ? 'PM' : 'AM';
  const h12 = normalized % 12 === 0 ? 12 : normalized % 12;
  return `${h12} ${period}`;
}

interface PreMatchChecklistProps {
  profile: PlayerProfile;
  metrics: PsychologicalMetrics;
  weaknesses: OpeningSummary[];
  strengths: OpeningSummary[];
  onExploreOpening: (opening: OpeningSummary) => void;
  onPlayTwin?: () => void;
}

interface ChecklistItem {
  id: string;
  category: 'openings' | 'behavior';
  title: string;
  detail: string;
  severity: 'target' | 'warning' | 'neutral';
  openingRef?: OpeningSummary;
}

export const PreMatchChecklist: React.FC<PreMatchChecklistProps> = ({
  profile,
  metrics,
  weaknesses,
  strengths,
  onExploreOpening,
  onPlayTwin,
}) => {
  const [checkedIds, setCheckedIds] = useState<Record<string, boolean>>({});
  const [copied, setCopied] = useState(false);

  const items = useMemo<ChecklistItem[]>(() => {
    const list: ChecklistItem[] = [];
    const name = profile.username;

    const weakBlack = weaknesses.filter((w) => w.color === 'black');
    const weakWhite = weaknesses.filter((w) => w.color === 'white');
    const topStrength = strengths[0];

    // 1. Opening target when user has White (vs rival Black)
    if (weakBlack.length > 0) {
      const target = weakBlack[0];
      list.push({
        id: 'op-vs-black',
        category: 'openings',
        severity: 'target',
        title: `Si llevas Blancas: busca ${target.eco} · ${target.name}`,
        detail: `${name} con Negras solo logra un ${target.scoreRate.toFixed(1)}% aquí (${target.wins}V-${target.draws}E-${target.losses}D en ${target.games} partidas).`,
        openingRef: target,
      });
    } else {
      list.push({
        id: 'op-vs-black-fallback',
        category: 'openings',
        severity: 'neutral',
        title: `Si llevas Blancas: revisa sus defensas con Negras`,
        detail: `No se detectó una línea con <50% y muestra alta. Revisa el árbol de ${name} con Negras en Estudio antes de elegir apertura.`,
      });
    }

    // 2. Opening target when user has Black (vs rival White)
    if (weakWhite.length > 0) {
      const target = weakWhite[0];
      list.push({
        id: 'op-vs-white',
        category: 'openings',
        severity: 'target',
        title: `Si llevas Negras: llévalo hacia ${target.eco} · ${target.name}`,
        detail: `${name} con Blancas cae al ${target.scoreRate.toFixed(1)}% de efectividad en esta línea (${target.wins}V-${target.draws}E-${target.losses}D).`,
        openingRef: target,
      });
    } else {
      list.push({
        id: 'op-vs-white-fallback',
        category: 'openings',
        severity: 'neutral',
        title: `Si llevas Negras: prepara respuesta contra su esquema principal`,
        detail: `${name} mantiene números sólidos con Blancas (${metrics.whiteScoreRate.toFixed(1)}%). Consulta sus primeras jugadas en Estudio.`,
      });
    }

    // 3. Opening to avoid
    if (topStrength) {
      list.push({
        id: 'op-avoid',
        category: 'openings',
        severity: 'warning',
        title: `Evita entrar en ${topStrength.eco} · ${topStrength.name}`,
        detail: `Es su arma más peligrosa (${topStrength.color === 'white' ? `${name} con Blancas` : `${name} con Negras`}): suma ${topStrength.scoreRate.toFixed(1)}% en ${topStrength.games} partidas.`,
        openingRef: topStrength,
      });
    }

    // 4. Predictability / Repertoire concentration
    list.push({
      id: 'op-predictability',
      category: 'openings',
      severity: metrics.predictabilityScore >= 62 ? 'target' : 'neutral',
      title:
        metrics.predictabilityScore >= 62
          ? `Repertorio muy previsible (${metrics.predictabilityScore}%): prepara 2 líneas concretas`
          : metrics.predictabilityScore >= 36
          ? `Previsibilidad moderada (${metrics.predictabilityScore}%): ten lista una alternativa`
          : `Repertorio versátil (${metrics.predictabilityScore}%): prioriza principios sólidos`,
      detail:
        metrics.predictabilityScore >= 62
          ? `Repite casi siempre sus jugadas iniciales favoritas; es muy probable que juegue exactamente lo que entrenes en el Gemelo.`
          : `Combina varias respuestas iniciales, así que enfócate en planes típicos más que en memorizar una sola trampa.`,
    });

    // 5. Clock management
    const hasClockWeakness = metrics.clockTroubleRate >= 25 || metrics.timeoutLosses >= 3;
    list.push({
      id: 'beh-clock',
      category: 'behavior',
      severity: hasClockWeakness ? 'target' : 'neutral',
      title: hasClockWeakness
        ? `Explota su presión de reloj (${metrics.clockTroubleRate.toFixed(0)}% bajo ≤15s)`
        : `Gestión del reloj estable (${metrics.clockTroubleRate.toFixed(0)}% bajo ≤15s)`,
      detail: hasClockWeakness
        ? `Acumula ${metrics.timeoutLosses} derrotas por tiempo. Complica la posición en el medio juego y evita cambios masivos de piezas.`
        : `Rara vez pierde por tiempo (${metrics.timeoutLosses} veces). Busca ventaja posicional o táctica en el tablero en lugar de jugar rápido sin plan.`,
    });

    // 6. Tilt & Streak vulnerability
    const hasTilt = metrics.tiltRisk === 'Alto' || metrics.tiltRisk === 'Moderado';
    const td = metrics.tiltDetails;
    const scopeText = td.scope === 'session' ? 'jugando en la misma sesión' : 'en la partida siguiente';
    const tiltDetail =
      td.deltaPct !== null && td.postLossScoreRate !== null
        ? td.deltaPct <= -1
          ? `Su efectividad baja del ${td.baselineNoPriorLossRate.toFixed(1)}% al ${td.postLossScoreRate.toFixed(1)}% (${td.deltaPct.toFixed(1)} pts) ${scopeText} (${td.postLossWins}V-${td.postLossDraws}E-${td.postLossLosses}D; racha máx. en sesión: ${td.maxSessionLossStreak}D).`
          : `Mantiene un ${td.postLossScoreRate.toFixed(1)}% tras derrota frente al ${td.baselineNoPriorLossRate.toFixed(1)}% sin derrota previa ${scopeText} (${td.postLossWins}V-${td.postLossDraws}E-${td.postLossLosses}D; peor racha global: ${metrics.maxLossStreak}D).`
        : `Muestra reducida tras derrota (${td.postLossGames} partidas); peor racha registrada: ${metrics.maxLossStreak} derrotas seguidas.`;

    list.push({
      id: 'beh-tilt',
      category: 'behavior',
      severity: hasTilt ? 'target' : 'neutral',
      title: hasTilt
        ? `Riesgo de tilt ${metrics.tiltRisk.toLowerCase()} tras derrota`
        : `Control emocional estable tras perder`,
      detail: tiltDetail,
    });

    // 7. Color vulnerability & game length
    const colorDiff = Math.abs(metrics.whiteScoreRate - metrics.blackScoreRate);
    const weakerColor =
      metrics.whiteScoreRate < metrics.blackScoreRate ? 'Blancas' : 'Negras';
    const weakerRate = Math.min(metrics.whiteScoreRate, metrics.blackScoreRate);

    list.push({
      id: 'beh-color-length',
      category: 'behavior',
      severity: colorDiff >= 6 || weakerRate < 47 ? 'target' : 'neutral',
      title:
        colorDiff >= 4
          ? `Más vulnerable cuando ${name} juega con ${weakerColor} (${weakerRate.toFixed(1)}%)`
          : `Rendimiento equilibrado entre Blancas y Negras`,
      detail: `Blancas: ${metrics.whiteScoreRate.toFixed(1)}% · Negras: ${metrics.blackScoreRate.toFixed(1)}%. Duración media: ${metrics.avgMovesPerGame} jugadas (${metrics.avgMovesPerGame >= 38 ? 'suele llegar a finales largos' : 'partidas que se deciden rápido en el medio juego'}).`,
    });

    // 8. Weakest hour if statistically meaningful
    const qualifiedHours = metrics.hourlyActivity.filter((h) => h.games >= 4);
    if (qualifiedHours.length >= 2) {
      const worstHour = [...qualifiedHours].sort((a, b) => a.scoreRate - b.scoreRate)[0];
      if (worstHour.scoreRate < metrics.baseWinRate - 4) {
        list.push({
          id: 'beh-hour',
          category: 'behavior',
          severity: 'neutral',
          title: `Franja horaria más floja: ${formatHour12h(worstHour.hour)}`,
          detail: `En ${worstHour.games} partidas jugadas a esa hora su efectividad cae al ${worstHour.scoreRate.toFixed(1)}%.`,
        });
      }
    }

    return list;
  }, [profile.username, metrics, weaknesses, strengths]);

  const toggleItem = (id: string) => {
    setCheckedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const completedCount = items.filter((item) => checkedIds[item.id]).length;

  const openingItems = items.filter((i) => i.category === 'openings');
  const behaviorItems = items.filter((i) => i.category === 'behavior');

  const handleCopyChecklist = () => {
    const lines = [
      `Checklist Pre-Partida contra ${profile.username} (${profile.platform === 'chesscom' ? 'Chess.com' : 'Lichess'})`,
      '',
      'APERTURAS:',
      ...openingItems.map(
        (i) => `${checkedIds[i.id] ? '[x]' : '[ ]'} ${i.title} — ${i.detail}`
      ),
      '',
      'PSICOLOGÍA, RELOJ Y HÁBITOS:',
      ...behaviorItems.map(
        (i) => `${checkedIds[i.id] ? '[x]' : '[ ]'} ${i.title} — ${i.detail}`
      ),
    ];
    navigator.clipboard?.writeText(lines.join('\n'));
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const renderRow = (item: ChecklistItem) => {
    const isChecked = Boolean(checkedIds[item.id]);
    const indicatorColor =
      item.severity === 'target'
        ? 'text-[#edb183]'
        : item.severity === 'warning'
        ? 'text-[#f15152]'
        : 'text-[#f4d8cd]/65';

    return (
      <div
        key={item.id}
        className={`py-3.5 flex items-start justify-between gap-3 transition-opacity ${
          isChecked ? 'opacity-55' : 'opacity-100'
        }`}
      >
        <div className="flex items-start gap-3 min-w-0">
          <button
            type="button"
            role="checkbox"
            aria-checked={isChecked}
            onClick={() => toggleItem(item.id)}
            className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
              isChecked
                ? 'bg-[#edb183] border-[#edb183] text-[#1c2321]'
                : 'bg-[#151b19] border-[#f4d8cd]/25 hover:border-[#e75a7c]'
            }`}
            aria-label={`Marcar: ${item.title}`}
          >
            {isChecked && <Check className="w-3.5 h-3.5 stroke-[2.5]" />}
          </button>

          <div className="min-w-0">
            <button
              type="button"
              onClick={() => toggleItem(item.id)}
              className={`text-left text-sm font-medium leading-snug ${
                isChecked ? 'line-through text-[#f4d8cd]/60' : 'text-[#f4d8cd]'
              }`}
            >
              <span className={`mr-1.5 font-mono text-xs ${indicatorColor}`}>
                {item.severity === 'target'
                  ? 'Objetivo'
                  : item.severity === 'warning'
                  ? 'Evitar'
                  : 'Nota'}
                {' ·'}
              </span>
              {item.title}
            </button>
            <p className="mt-1 text-xs text-[#f4d8cd]/65 leading-relaxed">{item.detail}</p>
          </div>
        </div>

        {item.openingRef && (
          <button
            type="button"
            onClick={() => onExploreOpening(item.openingRef!)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#1c2321] bg-[#e75a7c] hover:bg-[#f4d8cd] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Estudio
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    );
  };

  return (
    <section className="bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl p-6 flex flex-col gap-5">
      {/* Header & Actions */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-[#f4d8cd]/12">
        <div>
          <div className="flex items-center gap-3 flex-wrap">
            <h3 className="text-lg font-display font-semibold text-[#f4d8cd]">
              Checklist pre-partida contra {profile.username}
            </h3>
            <span className="text-xs font-mono tabular-nums text-[#edb183]">
              {completedCount} / {items.length} completados
            </span>
          </div>
          <p className="text-xs text-[#f4d8cd]/65 mt-1">
            Resumen táctico de sus debilidades en aperturas, reloj, psicología y hábitos antes de jugar.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {completedCount > 0 && (
            <button
              type="button"
              onClick={() => setCheckedIds({})}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#f4d8cd]/80 bg-[#151b19] hover:bg-[#1c2321] border border-[#f4d8cd]/15 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Limpiar
            </button>
          )}
          <button
            type="button"
            onClick={handleCopyChecklist}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#f4d8cd] bg-[#151b19] hover:bg-[#1c2321] border border-[#f4d8cd]/15 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-[#edb183]" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            {copied ? 'Copiado' : 'Copiar plan'}
          </button>
          {onPlayTwin && (
            <button
              type="button"
              onClick={onPlayTwin}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[#1c2321] bg-[#edb183] hover:bg-[#f4d8cd] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Swords className="w-3.5 h-3.5" />
              Practicar vs Gemelo
            </button>
          )}
        </div>
      </div>

      {/* Two-Column Checklist Body */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        <div>
          <h4 className="text-xs font-mono font-semibold text-[#edb183] pb-2 border-b border-[#f4d8cd]/12">
            01. Debilidades en aperturas y preparación
          </h4>
          <div className="divide-y divide-[#f4d8cd]/10">
            {openingItems.map(renderRow)}
          </div>
        </div>

        <div>
          <h4 className="text-xs font-mono font-semibold text-[#e75a7c] pb-2 border-b border-[#f4d8cd]/12">
            02. Reloj, psicología y hábitos de juego
          </h4>
          <div className="divide-y divide-[#f4d8cd]/10">
            {behaviorItems.map(renderRow)}
          </div>
        </div>
      </div>
    </section>
  );
};
