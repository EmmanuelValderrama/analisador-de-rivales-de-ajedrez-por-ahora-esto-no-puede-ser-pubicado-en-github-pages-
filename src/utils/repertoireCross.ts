import { Chess } from 'chess.js';
import type { NormalizedGame, OpeningSummary, PlayerProfile, TreeMoveStat } from '../types/chess';
import { INITIAL_FEN, normalizeFenKey } from './chessAnalytics';

export interface RepertoireCollisionLine {
  id: string;
  eco: string;
  openingName: string;
  movesText: string;
  plyCount: number;
  path: Array<{ san: string; fen: string; from: string; to: string }>;
  myGames: number;
  myWins: number;
  myDraws: number;
  myLosses: number;
  myScoreRate: number;
  mySharePct: number;
  rivalGames: number;
  rivalWins: number;
  rivalDraws: number;
  rivalLosses: number;
  rivalScoreRate: number;
  rivalSharePct: number;
  expectedUserEdge: number; // 0-100 combined score expectation for user
  verdict: 'advantage' | 'slight_advantage' | 'balanced' | 'danger';
}

export interface RepertoireEcoOverlap {
  key: string;
  eco: string;
  name: string;
  myColor: 'white' | 'black';
  rivalColor: 'white' | 'black';
  myOpening: OpeningSummary;
  rivalOpening: OpeningSummary;
  expectedUserEdge: number;
  verdict: 'advantage' | 'slight_advantage' | 'balanced' | 'danger';
}

export interface HourlyWinPrediction {
  hour: number;
  label12h: string;
  myExpectedPct: number;
  myWinPct: number;
  drawPct: number;
  rivalWinPct: number;
  myGames: number;
  myRawRate: number | null;
  rivalGames: number;
  rivalRawRate: number | null;
  favored: 'me' | 'rival' | 'even';
}

export interface MatchupWinPrediction {
  myExpectedPct: number;
  myWinPct: number;
  drawPct: number;
  rivalWinPct: number;
  favored: 'me' | 'rival' | 'even';
  myEffectiveRating: number | null;
  rivalEffectiveRating: number | null;
  eloPct: number | null;
  formPct: number;
  repertoirePct: number | null;
  h2hPct: number | null;
  myColorScorePct: number;
  rivalColorScorePct: number;
  hourlyPredictions: HourlyWinPrediction[];
}

export interface RepertoireCrossScenario {
  myColor: 'white' | 'black';
  rivalColor: 'white' | 'black';
  collisions: RepertoireCollisionLine[];
  ecoOverlaps: RepertoireEcoOverlap[];
  bestMatchup: RepertoireCollisionLine | null;
  dangerMatchup: RepertoireCollisionLine | null;
  totalMyGames: number;
  totalRivalGames: number;
  prediction: MatchupWinPrediction;
}

export interface DirectH2HSummary {
  games: NormalizedGame[];
  myWins: number;
  draws: number;
  rivalWins: number;
  myScoreRate: number;
}

function classifyVerdict(
  expectedUserEdge: number
): 'advantage' | 'slight_advantage' | 'balanced' | 'danger' {
  if (expectedUserEdge >= 58) return 'advantage';
  if (expectedUserEdge >= 53) return 'slight_advantage';
  if (expectedUserEdge <= 44) return 'danger';
  return 'balanced';
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function formatHour12h(hour: number): string {
  const normalized = ((hour % 24) + 24) % 24;
  const period = normalized >= 12 ? 'PM' : 'AM';
  const h12 = normalized % 12 === 0 ? 12 : normalized % 12;
  return `${h12} ${period}`;
}

function formatMoveSequence(sans: string[]): string {
  const parts: string[] = [];
  for (let i = 0; i < sans.length; i++) {
    if (i % 2 === 0) {
      parts.push(`${Math.floor(i / 2) + 1}.${sans[i]}`);
    } else {
      parts.push(sans[i]);
    }
  }
  return parts.join(' ');
}

function buildPathFromSans(
  sans: string[]
): Array<{ san: string; fen: string; from: string; to: string }> {
  const chess = new Chess();
  const path: Array<{ san: string; fen: string; from: string; to: string }> = [];
  for (const san of sans) {
    try {
      const m = chess.move(san);
      if (!m) break;
      path.push({ san: m.san, fen: m.after, from: m.from, to: m.to });
    } catch {
      break;
    }
  }
  return path;
}

interface BfsNode {
  fenKey: string;
  sans: string[];
  myShare: number;
  rivalShare: number;
  lastMyMove: TreeMoveStat | null;
  lastRivalMove: TreeMoveStat | null;
  eco: string;
  openingName: string;
}

function computeScenarioCollisions(
  myTree: Map<string, TreeMoveStat[]>,
  rivalTree: Map<string, TreeMoveStat[]>,
  myColor: 'white' | 'black',
  myOpenings: OpeningSummary[],
  rivalOpenings: OpeningSummary[]
): Omit<RepertoireCrossScenario, 'prediction'> {
  const rivalColor: 'white' | 'black' = myColor === 'white' ? 'black' : 'white';
  const totalMyGames = myOpenings.reduce((s, o) => s + o.games, 0);
  const totalRivalGames = rivalOpenings.reduce((s, o) => s + o.games, 0);

  const initKey = normalizeFenKey(INITIAL_FEN);
  const queue: BfsNode[] = [
    {
      fenKey: initKey,
      sans: [],
      myShare: 1,
      rivalShare: 1,
      lastMyMove: null,
      lastRivalMove: null,
      eco: '—',
      openingName: 'Posición inicial',
    },
  ];

  const visited = new Set<string>([`${initKey}|0`]);
  const rawCollisions: RepertoireCollisionLine[] = [];
  const maxPly = 12;

  let cursor = 0;
  while (cursor < queue.length && cursor < 600) {
    const node = queue[cursor++];
    const ply = node.sans.length;
    const isWhiteTurn = ply % 2 === 0;
    const isMyTurn =
      (myColor === 'white' && isWhiteTurn) || (myColor === 'black' && !isWhiteTurn);

    const myMoves = myTree.get(node.fenKey) || [];
    const rivalMoves = rivalTree.get(node.fenKey) || [];

    const myByUci = new Map(myMoves.map((m) => [m.uci, m]));
    const rivalByUci = new Map(rivalMoves.map((m) => [m.uci, m]));

    // Check overlapping moves from this exact position
    let expandedShared = false;
    for (const myM of myMoves.slice(0, 6)) {
      const rivalM = rivalByUci.get(myM.uci);
      if (!rivalM) continue;
      if (myM.games < 1 || rivalM.games < 1) continue;

      expandedShared = true;
      const nextSans = [...node.sans, myM.san];
      const nextFenKey = normalizeFenKey(myM.nextFen);
      const nextMyShare = isMyTurn ? node.myShare * (myM.frequency / 100) : node.myShare;
      const nextRivalShare = !isMyTurn
        ? node.rivalShare * (rivalM.frequency / 100)
        : node.rivalShare;

      const eco = myM.eco || rivalM.eco || node.eco;
      const openingName = myM.openingName || rivalM.openingName || node.openingName;

      // Record collision once both sides have played at least 1 move (>= 2 plies)
      if (nextSans.length >= 2 && myM.games >= 2 && rivalM.games >= 2) {
        const rivalConcededRate = 100 - rivalM.scoreRate;
        const expectedUserEdge = (myM.scoreRate + rivalConcededRate) / 2;

        rawCollisions.push({
          id: `${myColor}-${nextSans.join('_')}`,
          eco,
          openingName,
          movesText: formatMoveSequence(nextSans),
          plyCount: nextSans.length,
          path: [],
          myGames: myM.games,
          myWins: myM.wins,
          myDraws: myM.draws,
          myLosses: myM.losses,
          myScoreRate: myM.scoreRate,
          mySharePct: Math.round(nextMyShare * 1000) / 10,
          rivalGames: rivalM.games,
          rivalWins: rivalM.wins,
          rivalDraws: rivalM.draws,
          rivalLosses: rivalM.losses,
          rivalScoreRate: rivalM.scoreRate,
          rivalSharePct: Math.round(nextRivalShare * 1000) / 10,
          expectedUserEdge,
          verdict: classifyVerdict(expectedUserEdge),
        });
      }

      if (nextSans.length < maxPly && (myM.games >= 2 || rivalM.games >= 2)) {
        const visitKey = `${nextFenKey}|${nextSans.length}`;
        if (!visited.has(visitKey)) {
          visited.add(visitKey);
          queue.push({
            fenKey: nextFenKey,
            sans: nextSans,
            myShare: nextMyShare,
            rivalShare: nextRivalShare,
            lastMyMove: myM,
            lastRivalMove: rivalM,
            eco,
            openingName,
          });
        }
      }
    }

    // Also inspect if a top move in either tree is missing from the other only at depth 0? No, keep shared lines.
    void expandedShared;
    void rivalByUci;
  }

  // Deduplicate redundant prefixes when a child extension has almost the same game counts,
  // while keeping distinct meaningful branches (>= 3 plies preferred over 2-ply stubs if extended)
  const sortedByDepthAndFreq = [...rawCollisions].sort((a, b) => {
    const jointA = Math.min(a.myGames, a.rivalGames) * (1 + a.plyCount * 0.15);
    const jointB = Math.min(b.myGames, b.rivalGames) * (1 + b.plyCount * 0.15);
    return jointB - jointA;
  });

  const kept: RepertoireCollisionLine[] = [];
  for (const item of sortedByDepthAndFreq) {
    // Skip ultra-short 2-ply if we already have deeper extensions of the same line with >= 50% of its games
    const hasDeeperChild = sortedByDepthAndFreq.some(
      (other) =>
        other.id !== item.id &&
        other.plyCount > item.plyCount &&
        other.movesText.startsWith(item.movesText) &&
        Math.min(other.myGames, other.rivalGames) >=
          Math.min(item.myGames, item.rivalGames) * 0.45
    );
    if (hasDeeperChild && item.plyCount <= 4) continue;

    // Avoid exact duplicate move texts
    if (kept.some((k) => k.movesText === item.movesText)) continue;

    const sans = item.id.replace(`${myColor}-`, '').split('_');
    kept.push({
      ...item,
      path: buildPathFromSans(sans),
    });

    if (kept.length >= 40) break;
  }

  // Sort final kept lines by combined relevance (sample size + ply depth)
  kept.sort((a, b) => {
    const scoreA = Math.min(a.myGames, a.rivalGames) * 2 + a.plyCount;
    const scoreB = Math.min(b.myGames, b.rivalGames) * 2 + b.plyCount;
    return scoreB - scoreA;
  });

  // Layer B: ECO / Opening Name overlaps
  const myByColor = myOpenings.filter((o) => o.color === myColor);
  const rivalByColor = rivalOpenings.filter((o) => o.color === rivalColor);
  const rivalByEcoName = new Map<string, OpeningSummary>();
  for (const ro of rivalByColor) {
    rivalByEcoName.set(`${ro.eco}|${ro.name.toLowerCase()}`, ro);
  }

  const ecoOverlaps: RepertoireEcoOverlap[] = [];
  for (const mo of myByColor) {
    const exactMatch = rivalByEcoName.get(`${mo.eco}|${mo.name.toLowerCase()}`);
    const ecoOnlyMatch =
      exactMatch ||
      rivalByColor.find(
        (ro) => ro.eco !== '—' && ro.eco === mo.eco && ro.games >= 2
      );
    if (!ecoOnlyMatch) continue;
    if (mo.games < 2 || ecoOnlyMatch.games < 2) continue;

    const expectedUserEdge = (mo.scoreRate + (100 - ecoOnlyMatch.scoreRate)) / 2;
    ecoOverlaps.push({
      key: `${myColor}-${mo.eco}-${mo.name}`,
      eco: mo.eco,
      name: mo.name,
      myColor,
      rivalColor,
      myOpening: mo,
      rivalOpening: ecoOnlyMatch,
      expectedUserEdge,
      verdict: classifyVerdict(expectedUserEdge),
    });
  }

  ecoOverlaps.sort(
    (a, b) =>
      Math.min(b.myOpening.games, b.rivalOpening.games) -
      Math.min(a.myOpening.games, a.rivalOpening.games)
  );

  const candidatesForHighlights = kept.filter(
    (c) => c.plyCount >= 3 && Math.min(c.myGames, c.rivalGames) >= 2
  );
  const pool = candidatesForHighlights.length > 0 ? candidatesForHighlights : kept;

  const bestMatchup =
    [...pool].sort((a, b) => {
      if (b.expectedUserEdge !== a.expectedUserEdge) {
        return b.expectedUserEdge - a.expectedUserEdge;
      }
      return Math.min(b.myGames, b.rivalGames) - Math.min(a.myGames, a.rivalGames);
    })[0] || null;

  const dangerMatchup =
    [...pool]
      .filter((c) => c.expectedUserEdge < 50)
      .sort((a, b) => {
        if (a.expectedUserEdge !== b.expectedUserEdge) {
          return a.expectedUserEdge - b.expectedUserEdge;
        }
        return Math.min(b.myGames, b.rivalGames) - Math.min(a.myGames, a.rivalGames);
      })[0] || null;

  return {
    myColor,
    rivalColor,
    collisions: kept,
    ecoOverlaps,
    bestMatchup,
    dangerMatchup,
    totalMyGames,
    totalRivalGames,
  };
}

function getEffectiveRating(
  games: NormalizedGame[],
  profile?: PlayerProfile | null
): number | null {
  const recentRated = [...games]
    .filter((g) => g.playerRating > 0)
    .sort((a, b) => b.endTime - a.endTime)
    .slice(0, 30);

  if (recentRated.length > 0) {
    const sum = recentRated.reduce((acc, g) => acc + g.playerRating, 0);
    return Math.round(sum / recentRated.length);
  }

  const r =
    profile?.ratings.blitz?.rating ??
    profile?.ratings.rapid?.rating ??
    profile?.ratings.bullet?.rating ??
    profile?.ratings.classical?.rating ??
    null;
  return typeof r === 'number' && r > 0 ? Math.round(r) : null;
}

function computeScoreStats(games: NormalizedGame[]): {
  overallRate: number;
  recentRate: number;
  drawRate: number;
  whiteRate: number;
  blackRate: number;
  hourly: Array<{ games: number; points: number }>;
} {
  const hourly = Array.from({ length: 24 }, () => ({ games: 0, points: 0 }));
  if (games.length === 0) {
    return {
      overallRate: 50,
      recentRate: 50,
      drawRate: 12,
      whiteRate: 50,
      blackRate: 50,
      hourly,
    };
  }

  let totalPts = 0;
  let totalDraws = 0;
  let whiteGames = 0;
  let whitePts = 0;
  let blackGames = 0;
  let blackPts = 0;

  for (const g of games) {
    const pts = g.result === 'win' ? 1 : g.result === 'draw' ? 0.5 : 0;
    totalPts += pts;
    if (g.result === 'draw') totalDraws += 1;

    if (g.playerColor === 'white') {
      whiteGames += 1;
      whitePts += pts;
    } else {
      blackGames += 1;
      blackPts += pts;
    }

    if (g.endTime > 0) {
      const hour = new Date(g.endTime * 1000).getHours();
      hourly[hour].games += 1;
      hourly[hour].points += pts;
    }
  }

  const overallRate = (totalPts / games.length) * 100;
  const drawRate = (totalDraws / games.length) * 100;

  const recent30 = [...games].sort((a, b) => b.endTime - a.endTime).slice(0, 30);
  const recentPts = recent30.reduce(
    (sum, g) => sum + (g.result === 'win' ? 1 : g.result === 'draw' ? 0.5 : 0),
    0
  );
  const recentRate = recent30.length > 0 ? (recentPts / recent30.length) * 100 : overallRate;

  const whiteRate = whiteGames > 0 ? (whitePts / whiteGames) * 100 : overallRate;
  const blackRate = blackGames > 0 ? (blackPts / blackGames) * 100 : overallRate;

  return { overallRate, recentRate, drawRate, whiteRate, blackRate, hourly };
}

function splitWdlPercentages(
  myExpectedPct: number,
  avgDrawRate: number
): { myWinPct: number; drawPct: number; rivalWinPct: number } {
  const safeExpected = clamp(myExpectedPct, 2, 98);
  const maxDraw = 2 * Math.min(safeExpected, 100 - safeExpected) * 0.85;
  const drawPct = clamp(Math.min(avgDrawRate, maxDraw), 0, 35);
  const myWinPct = clamp(safeExpected - 0.5 * drawPct, 0, 100);
  const rivalWinPct = clamp(100 - safeExpected - 0.5 * drawPct, 0, 100);
  return { myWinPct, drawPct, rivalWinPct };
}

function computeMatchupPrediction(params: {
  myColor: 'white' | 'black';
  myGames: NormalizedGame[];
  rivalGames: NormalizedGame[];
  myProfile?: PlayerProfile | null;
  rivalProfile?: PlayerProfile | null;
  collisions: RepertoireCollisionLine[];
  directH2H: DirectH2HSummary;
}): MatchupWinPrediction {
  const myStats = computeScoreStats(params.myGames);
  const rivalStats = computeScoreStats(params.rivalGames);

  const myEffectiveRating = getEffectiveRating(params.myGames, params.myProfile);
  const rivalEffectiveRating = getEffectiveRating(params.rivalGames, params.rivalProfile);

  let eloPct: number | null = null;
  if (myEffectiveRating !== null && rivalEffectiveRating !== null) {
    const colorAdv = params.myColor === 'white' ? 25 : -25;
    const eloDiff = myEffectiveRating + colorAdv - rivalEffectiveRating;
    eloPct = 100 / (1 + Math.pow(10, -eloDiff / 400));
  }

  const myColorScorePct =
    params.myColor === 'white' ? myStats.whiteRate : myStats.blackRate;
  const rivalColorScorePct =
    params.myColor === 'white' ? rivalStats.blackRate : rivalStats.whiteRate;

  const myForm = 0.5 * myStats.recentRate + 0.5 * myColorScorePct;
  const rivalForm = 0.5 * rivalStats.recentRate + 0.5 * rivalColorScorePct;
  const formPct = (myForm + (100 - rivalForm)) / 2;

  let repertoirePct: number | null = null;
  if (params.collisions.length > 0) {
    let weightedSum = 0;
    let totalWeight = 0;
    for (const c of params.collisions) {
      const w = Math.max(1, Math.min(c.myGames, c.rivalGames));
      weightedSum += c.expectedUserEdge * w;
      totalWeight += w;
    }
    if (totalWeight > 0) {
      repertoirePct = weightedSum / totalWeight;
    }
  }

  const h2hPct =
    params.directH2H.games.length >= 2 ? params.directH2H.myScoreRate : null;

  const factors: Array<{ value: number; weight: number }> = [
    { value: formPct, weight: 0.25 },
  ];
  if (eloPct !== null) factors.push({ value: eloPct, weight: 0.55 });
  if (repertoirePct !== null) factors.push({ value: repertoirePct, weight: 0.15 });
  if (h2hPct !== null) factors.push({ value: h2hPct, weight: 0.1 });

  const totalWeight = factors.reduce((s, f) => s + f.weight, 0);
  const rawExpected =
    totalWeight > 0
      ? factors.reduce((s, f) => s + f.value * f.weight, 0) / totalWeight
      : 50;
  const myExpectedPct = clamp(rawExpected, 4, 96);

  const avgDrawRate = clamp((myStats.drawRate + rivalStats.drawRate) / 2, 8, 26);
  const overallWdl = splitWdlPercentages(myExpectedPct, avgDrawRate);
  const favored: MatchupWinPrediction['favored'] =
    myExpectedPct >= 52.5 ? 'me' : myExpectedPct <= 47.5 ? 'rival' : 'even';

  const priorK = 4;
  const hourlyPredictions: HourlyWinPrediction[] = Array.from({ length: 24 }, (_, hour) => {
    const myBucket = myStats.hourly[hour];
    const rivalBucket = rivalStats.hourly[hour];

    const mySmoothed =
      ((myBucket.points + priorK * (myStats.overallRate / 100)) /
        (myBucket.games + priorK)) *
      100;
    const rivalSmoothed =
      ((rivalBucket.points + priorK * (rivalStats.overallRate / 100)) /
        (rivalBucket.games + priorK)) *
      100;

    const myShift = mySmoothed - myStats.overallRate;
    const rivalShift = rivalSmoothed - rivalStats.overallRate;
    const netShift = clamp(myShift - rivalShift, -18, 18);
    const hourExpected = clamp(myExpectedPct + netShift, 5, 95);
    const wdl = splitWdlPercentages(hourExpected, avgDrawRate);

    const hourFavored: HourlyWinPrediction['favored'] =
      hourExpected >= 53 ? 'me' : hourExpected < 47 ? 'rival' : 'even';

    return {
      hour,
      label12h: formatHour12h(hour),
      myExpectedPct: hourExpected,
      myWinPct: wdl.myWinPct,
      drawPct: wdl.drawPct,
      rivalWinPct: wdl.rivalWinPct,
      myGames: myBucket.games,
      myRawRate: myBucket.games > 0 ? (myBucket.points / myBucket.games) * 100 : null,
      rivalGames: rivalBucket.games,
      rivalRawRate:
        rivalBucket.games > 0 ? (rivalBucket.points / rivalBucket.games) * 100 : null,
      favored: hourFavored,
    };
  });

  return {
    myExpectedPct,
    myWinPct: overallWdl.myWinPct,
    drawPct: overallWdl.drawPct,
    rivalWinPct: overallWdl.rivalWinPct,
    favored,
    myEffectiveRating,
    rivalEffectiveRating,
    eloPct,
    formPct,
    repertoirePct,
    h2hPct,
    myColorScorePct,
    rivalColorScorePct,
    hourlyPredictions,
  };
}

export function computeRepertoireCross(params: {
  myUsername: string;
  rivalUsername: string;
  myProfile?: PlayerProfile | null;
  rivalProfile?: PlayerProfile | null;
  myGames: NormalizedGame[];
  rivalGames: NormalizedGame[];
  myWhiteTree: Map<string, TreeMoveStat[]>;
  myBlackTree: Map<string, TreeMoveStat[]>;
  rivalWhiteTree: Map<string, TreeMoveStat[]>;
  rivalBlackTree: Map<string, TreeMoveStat[]>;
  myOpenings: { white: OpeningSummary[]; black: OpeningSummary[] };
  rivalOpenings: { white: OpeningSummary[]; black: OpeningSummary[] };
}): {
  asWhite: RepertoireCrossScenario;
  asBlack: RepertoireCrossScenario;
  directH2H: DirectH2HSummary;
} {
  const asWhiteBase = computeScenarioCollisions(
    params.myWhiteTree,
    params.rivalBlackTree,
    'white',
    params.myOpenings.white,
    params.rivalOpenings.black
  );

  const asBlackBase = computeScenarioCollisions(
    params.myBlackTree,
    params.rivalWhiteTree,
    'black',
    params.myOpenings.black,
    params.rivalOpenings.white
  );

  const rivalLower = params.rivalUsername.trim().toLowerCase();
  const h2hGames = params.myGames
    .filter((g) => g.opponentName.trim().toLowerCase() === rivalLower)
    .sort((a, b) => b.endTime - a.endTime);

  let myWins = 0;
  let draws = 0;
  let rivalWins = 0;
  for (const g of h2hGames) {
    if (g.result === 'win') myWins += 1;
    else if (g.result === 'draw') draws += 1;
    else rivalWins += 1;
  }
  const myScoreRate =
    h2hGames.length > 0 ? ((myWins + 0.5 * draws) / h2hGames.length) * 100 : 0;

  const directH2H: DirectH2HSummary = {
    games: h2hGames,
    myWins,
    draws,
    rivalWins,
    myScoreRate,
  };

  const asWhite: RepertoireCrossScenario = {
    ...asWhiteBase,
    prediction: computeMatchupPrediction({
      myColor: 'white',
      myGames: params.myGames,
      rivalGames: params.rivalGames,
      myProfile: params.myProfile,
      rivalProfile: params.rivalProfile,
      collisions: asWhiteBase.collisions,
      directH2H,
    }),
  };

  const asBlack: RepertoireCrossScenario = {
    ...asBlackBase,
    prediction: computeMatchupPrediction({
      myColor: 'black',
      myGames: params.myGames,
      rivalGames: params.rivalGames,
      myProfile: params.myProfile,
      rivalProfile: params.rivalProfile,
      collisions: asBlackBase.collisions,
      directH2H,
    }),
  };

  return {
    asWhite,
    asBlack,
    directH2H,
  };
}
