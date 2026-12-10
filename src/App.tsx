import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import {
  Search,
  ArrowRight,
  RotateCw,
  Square,
  ChevronLeft,
  ChevronRight,
  History,
  X,
} from 'lucide-react';
import type {
  NormalizedGame,
  OpeningSummary,
  Platform,
  PlayerProfile,
  ScoutResponse,
  ScoutTimeFilter,
} from './types/chess';
import {
  buildOpeningTree,
  computeOpeningsSummary,
  computePsychologicalMetrics,
  parseGameFastForAnalytics,
  parseGamesChunked,
  type ParsedGameData,
} from './utils/chessAnalytics';
import { ChessBoard } from './components/ChessBoard';
import { PlayerOverview } from './components/PlayerOverview';
import { OpeningsReport } from './components/OpeningsReport';
import { EndgamesReport } from './components/EndgamesReport';
import { StudioWorkspace } from './components/StudioWorkspace';
import { TwinMatch } from './components/TwinMatch';
import { GamesTable } from './components/GamesTable';
import { RepertoireCrossView } from './components/RepertoireCrossView';
import { PreMatchQuiz } from './components/PreMatchQuiz';
import { detectGambitsAndTraps } from './utils/gambitDetector';
import {
  analyzeEndgamesChunked,
  type EndgameSummaryReport,
} from './utils/endgameAnalytics';
import {
  analyzeTimeManagementChunked,
  type TimeManagementReport,
} from './utils/timeAnalytics';
import { startScoutStream, type ScoutStreamHandle } from './utils/clientChessApi';

type ActiveTab =
  | 'overview'
  | 'cross'
  | 'quiz'
  | 'openings'
  | 'endgames'
  | 'studio'
  | 'twin'
  | 'games';

interface QuickPlayer {
  username: string;
  platform: Platform;
  label: string;
}

interface StreamProgress {
  phase: 'connecting' | 'downloading' | 'parsing';
  fetchedCount: number;
  totalExpected: number;
  archiveIndex?: number;
  totalArchives?: number;
  parsedCount: number;
}

interface RecentOpponent {
  username: string;
  platform: Platform;
  rating?: number | null;
  lastSearchedAt: number;
}

const RECENT_OPPONENTS_KEY = 'jaquescout_recent_opponents_v1';

function loadRecentOpponents(): RecentOpponent[] {
  try {
    const raw = window.localStorage.getItem(RECENT_OPPONENTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is RecentOpponent =>
        Boolean(item) &&
        typeof item.username === 'string' &&
        (item.platform === 'chesscom' || item.platform === 'lichess')
    );
  } catch {
    return [];
  }
}

function saveRecentOpponents(items: RecentOpponent[]) {
  try {
    window.localStorage.setItem(RECENT_OPPONENTS_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

const MY_PLAYER_KEY = 'jaquescout_my_player_v1';

function loadSavedMyPlayer(): { username: string; platform: Platform } {
  try {
    const raw = window.localStorage.getItem(MY_PLAYER_KEY);
    if (!raw) return { username: '', platform: 'chesscom' };
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed.username === 'string' &&
      (parsed.platform === 'chesscom' || parsed.platform === 'lichess')
    ) {
      return { username: parsed.username, platform: parsed.platform };
    }
  } catch {
    // Ignore
  }
  return { username: '', platform: 'chesscom' };
}

function saveMyPlayer(username: string, platform: Platform) {
  try {
    window.localStorage.setItem(MY_PLAYER_KEY, JSON.stringify({ username, platform }));
  } catch {
    // Ignore
  }
}

const QUICK_PLAYERS: QuickPlayer[] = [
  { username: 'Hikaru', platform: 'chesscom', label: 'Hikaru · Chess.com' },
  { username: 'DanielNaroditsky', platform: 'chesscom', label: 'DanielNaroditsky · Chess.com' },
  { username: 'GothamChess', platform: 'chesscom', label: 'GothamChess · Chess.com' },
  { username: 'DrNykterstein', platform: 'lichess', label: 'DrNykterstein · Lichess' },
  { username: 'penguingim1', platform: 'lichess', label: 'penguingim1 · Lichess' },
  { username: 'EricRosen', platform: 'lichess', label: 'EricRosen · Lichess' },
];

const HERO_DEMO_FEN = 'r1bqkb1r/1p2pppp/p1np1n2/8/3NP3/2N1B3/PPP2PPP/R2QKB1R w KQkq - 2 7';

export default function App() {
  const [platform, setPlatform] = useState<Platform>('chesscom');
  const [username, setUsername] = useState('');
  const [timeClass, setTimeClass] = useState<ScoutTimeFilter>('all');
  // 0 = Todas las partidas (sin límite)
  const [limit, setLimit] = useState<number>(0);

  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<StreamProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [scoutData, setScoutData] = useState<ScoutResponse | null>(null);
  const [parsedMap, setParsedMap] = useState<Map<string, ParsedGameData>>(new Map());

  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [selectedGame, setSelectedGame] = useState<NormalizedGame | null>(null);
  const [gamesOpponentFilter, setGamesOpponentFilter] = useState<string>('');
  const [studioInitGamePly, setStudioInitGamePly] = useState<number>(0);
  const [studioInitColor, setStudioInitColor] = useState<'white' | 'black'>('white');
  const [studioInitPath, setStudioInitPath] = useState<
    Array<{ san: string; fen: string; from: string; to: string }> | undefined
  >(undefined);

  const [endgameReport, setEndgameReport] = useState<EndgameSummaryReport | null>(null);
  const [endgameAnalyzing, setEndgameAnalyzing] = useState<boolean>(false);
  const [endgameProgress, setEndgameProgress] = useState<{ processed: number; total: number } | null>(
    null
  );
  const [timeReport, setTimeReport] = useState<TimeManagementReport | null>(null);
  const [timeAnalyzing, setTimeAnalyzing] = useState<boolean>(false);

  const [demoHistory, setDemoHistory] = useState<
    Array<{ fen: string; lastMove: { from: string; to: string } | null }>
  >([{ fen: HERO_DEMO_FEN, lastMove: { from: 'c1', to: 'e3' } }]);
  const [demoIndex, setDemoIndex] = useState<number>(0);

  const demoFen = demoHistory[demoIndex]?.fen ?? HERO_DEMO_FEN;
  const demoLastMove = demoHistory[demoIndex]?.lastMove ?? null;

  const [recentOpponents, setRecentOpponents] = useState<RecentOpponent[]>(() =>
    loadRecentOpponents()
  );
  const [showRecentDropdown, setShowRecentDropdown] = useState<boolean>(false);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchWrapperRef = useRef<HTMLDivElement>(null);
  const eventSourceRef = useRef<ScoutStreamHandle | null>(null);
  const activeRunIdRef = useRef<number>(0);
  const partialGamesRef = useRef<NormalizedGame[]>([]);
  const partialProfileRef = useRef<PlayerProfile | null>(null);
  const partialParsedMapRef = useRef<Map<string, ParsedGameData>>(new Map());
  const partialParseCursorRef = useRef<number>(0);
  const partialParseRunningRef = useRef<boolean>(false);

  const [savedMyPlayer, setSavedMyPlayer] = useState<{ username: string; platform: Platform }>(
    () => loadSavedMyPlayer()
  );
  const [myScoutData, setMyScoutData] = useState<ScoutResponse | null>(null);
  const [myParsedMap, setMyParsedMap] = useState<Map<string, ParsedGameData>>(new Map());
  const [myLoading, setMyLoading] = useState<boolean>(false);
  const [myProgressText, setMyProgressText] = useState<string | null>(null);
  const [myError, setMyError] = useState<string | null>(null);
  const myEventSourceRef = useRef<ScoutStreamHandle | null>(null);
  const myRunIdRef = useRef<number>(0);
  const myPartialGamesRef = useRef<NormalizedGame[]>([]);
  const myPartialProfileRef = useRef<PlayerProfile | null>(null);
  const myPartialParsedMapRef = useRef<Map<string, ParsedGameData>>(new Map());
  const myPartialParseCursorRef = useRef<number>(0);
  const myPartialParseRunningRef = useRef<boolean>(false);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (searchWrapperRef.current && !searchWrapperRef.current.contains(e.target as Node)) {
        setShowRecentDropdown(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  const recordRecentOpponent = (profile: PlayerProfile) => {
    const rating =
      profile.ratings.blitz?.rating ??
      profile.ratings.rapid?.rating ??
      profile.ratings.bullet?.rating ??
      profile.ratings.classical?.rating ??
      null;
    setRecentOpponents((prev) => {
      const filtered = prev.filter(
        (item) =>
          !(
            item.platform === profile.platform &&
            item.username.toLowerCase() === profile.username.toLowerCase()
          )
      );
      const next: RecentOpponent[] = [
        {
          username: profile.username,
          platform: profile.platform,
          rating,
          lastSearchedAt: Date.now(),
        },
        ...filtered,
      ].slice(0, 10);
      saveRecentOpponents(next);
      return next;
    });
  };

  const removeRecentOpponent = (target: RecentOpponent) => {
    setRecentOpponents((prev) => {
      const next = prev.filter(
        (item) =>
          !(
            item.platform === target.platform &&
            item.username.toLowerCase() === target.username.toLowerCase()
          )
      );
      saveRecentOpponents(next);
      return next;
    });
  };

  const clearRecentOpponents = () => {
    setRecentOpponents([]);
    saveRecentOpponents([]);
    setShowRecentDropdown(false);
  };

  const pumpBackgroundParse = async (
    runId: number,
    gamesRef: React.MutableRefObject<NormalizedGame[]>,
    parsedMapRef: React.MutableRefObject<Map<string, ParsedGameData>>,
    cursorRef: React.MutableRefObject<number>,
    runningRef: React.MutableRefObject<boolean>,
    runIdRef: React.MutableRefObject<number>
  ) => {
    if (runningRef.current || runIdRef.current !== runId) return;
    runningRef.current = true;
    try {
      while (runIdRef.current === runId && cursorRef.current < gamesRef.current.length) {
        const sliceStart = performance.now();
        while (cursorRef.current < gamesRef.current.length) {
          const g = gamesRef.current[cursorRef.current++];
          if (g && !parsedMapRef.current.has(g.id)) {
            parsedMapRef.current.set(g.id, parseGameFastForAnalytics(g));
          }
          if ((cursorRef.current & 15) === 0 && performance.now() - sliceStart >= 8) {
            break;
          }
        }
        if (runIdRef.current === runId && cursorRef.current < gamesRef.current.length) {
          await new Promise((r) => setTimeout(r, 0));
        }
      }
    } finally {
      runningRef.current = false;
    }
  };

  const finalizeAnalysis = async (
    runId: number,
    profile: PlayerProfile,
    collectedGames: NormalizedGame[]
  ) => {
    if (activeRunIdRef.current !== runId) return;

    const orderedGames =
      collectedGames.length > 1
        ? [...collectedGames].sort((a, b) => b.endTime - a.endTime)
        : collectedGames;

    if (orderedGames.length === 0) {
      setError(
        `El jugador "${profile.username}" existe, pero no tiene partidas estándar en el ritmo seleccionado.`
      );
      setScoutData({
        profile,
        games: [],
        fetchedAt: Date.now(),
        sourceGameCount: 0,
      });
      setParsedMap(new Map());
      setLoading(false);
      setProgress(null);
      return;
    }

    setProgress((prev) => ({
      phase: 'parsing',
      fetchedCount: orderedGames.length,
      totalExpected: prev?.totalExpected || orderedGames.length,
      archiveIndex: prev?.archiveIndex,
      totalArchives: prev?.totalArchives,
      parsedCount: Math.min(orderedGames.length, partialParsedMapRef.current.size),
    }));

    const parsed = await parseGamesChunked(
      orderedGames,
      partialParsedMapRef.current,
      (done) => {
        if (activeRunIdRef.current !== runId) return;
        setProgress((prev) =>
          prev ? { ...prev, phase: 'parsing', parsedCount: done } : null
        );
      },
      () => activeRunIdRef.current !== runId
    );

    if (activeRunIdRef.current !== runId) return;

    recordRecentOpponent(profile);

    setParsedMap(parsed);
    setScoutData({
      profile,
      games: orderedGames,
      fetchedAt: Date.now(),
      sourceGameCount: orderedGames.length,
    });
    setActiveTab('overview');
    setSelectedGame(null);
    setGamesOpponentFilter('');
    setStudioInitPath(undefined);
    setLoading(false);
    setProgress(null);
  };

  const handleStopAndAnalyzeLoaded = () => {
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
    const profile = partialProfileRef.current;
    const collected = [...partialGamesRef.current];
    if (profile && collected.length > 0) {
      finalizeAnalysis(activeRunIdRef.current, profile, collected);
    } else {
      setLoading(false);
      setProgress(null);
    }
  };

  const runScout = async (
    targetUsername: string,
    targetPlatform: Platform,
    targetTimeClass: ScoutTimeFilter = timeClass,
    targetLimit: number = limit
  ) => {
    const clean = targetUsername.trim();
    if (!clean) {
      setError('Introduce el nombre de usuario de tu rival para comenzar.');
      searchInputRef.current?.focus();
      return;
    }

    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }

    const runId = Date.now();
    activeRunIdRef.current = runId;
    partialGamesRef.current = [];
    partialProfileRef.current = null;
    partialParsedMapRef.current = new Map();
    partialParseCursorRef.current = 0;
    partialParseRunningRef.current = false;

    setShowRecentDropdown(false);
    setLoading(true);
    setError(null);
    setProgress({
      phase: 'connecting',
      fetchedCount: 0,
      totalExpected: targetLimit > 0 ? targetLimit : 0,
      parsedCount: 0,
    });

    const handle = startScoutStream(
      {
        platform: targetPlatform,
        username: clean,
        timeClass: targetTimeClass,
        limit: targetLimit,
      },
      {
        onProfile: (msg) => {
          if (activeRunIdRef.current !== runId) {
            handle.close();
            return;
          }
          partialProfileRef.current = msg.profile;
          setProgress({
            phase: 'downloading',
            fetchedCount: 0,
            totalExpected: msg.totalExpected || 0,
            archiveIndex: 0,
            totalArchives: msg.totalArchives,
            parsedCount: 0,
          });
        },
        onGames: (msg) => {
          if (activeRunIdRef.current !== runId) {
            handle.close();
            return;
          }
          if (msg.games.length > 0) {
            partialGamesRef.current.push(...msg.games);
            pumpBackgroundParse(
              runId,
              partialGamesRef,
              partialParsedMapRef,
              partialParseCursorRef,
              partialParseRunningRef,
              activeRunIdRef
            );
          }
          setProgress((prev) => ({
            phase: 'downloading',
            fetchedCount: partialGamesRef.current.length,
            totalExpected: msg.totalExpected || prev?.totalExpected || 0,
            archiveIndex: msg.archiveIndex ?? prev?.archiveIndex,
            totalArchives: msg.totalArchives ?? prev?.totalArchives,
            parsedCount: 0,
          }));
        },
        onDone: () => {
          if (activeRunIdRef.current !== runId) return;
          eventSourceRef.current = null;
          if (partialProfileRef.current) {
            finalizeAnalysis(runId, partialProfileRef.current, [...partialGamesRef.current]);
          } else {
            setLoading(false);
            setProgress(null);
          }
        },
        onError: (message) => {
          if (activeRunIdRef.current !== runId) return;
          eventSourceRef.current = null;
          if (partialProfileRef.current && partialGamesRef.current.length > 0) {
            finalizeAnalysis(runId, partialProfileRef.current, [...partialGamesRef.current]);
          } else {
            setError(message || 'No pudimos obtener los datos del jugador.');
            setLoading(false);
            setProgress(null);
          }
        },
      }
    );
    eventSourceRef.current = handle;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runScout(username, platform, timeClass, limit);
  };

  const handleQuickSelect = (qp: QuickPlayer) => {
    setPlatform(qp.platform);
    setUsername(qp.username);
    runScout(qp.username, qp.platform, timeClass, limit);
  };

  const finalizeMyRepertoire = async (
    runId: number,
    profile: PlayerProfile,
    collectedGames: NormalizedGame[]
  ) => {
    if (myRunIdRef.current !== runId) return;
    const orderedGames =
      collectedGames.length > 1
        ? [...collectedGames].sort((a, b) => b.endTime - a.endTime)
        : collectedGames;

    if (orderedGames.length === 0) {
      setMyError(
        `El usuario "${profile.username}" existe, pero no tiene partidas estándar en ese ritmo.`
      );
      setMyLoading(false);
      setMyProgressText(null);
      return;
    }

    setMyProgressText(`Analizando tus ${orderedGames.length.toLocaleString('es-ES')} partidas...`);
    const parsed = await parseGamesChunked(
      orderedGames,
      myPartialParsedMapRef.current,
      (done) => {
        if (myRunIdRef.current !== runId) return;
        setMyProgressText(
          `Analizando tu repertorio: ${done.toLocaleString('es-ES')} / ${orderedGames.length.toLocaleString('es-ES')} partidas`
        );
      },
      () => myRunIdRef.current !== runId
    );
    if (myRunIdRef.current !== runId) return;

    saveMyPlayer(profile.username, profile.platform);
    setSavedMyPlayer({ username: profile.username, platform: profile.platform });
    setMyParsedMap(parsed);
    setMyScoutData({
      profile,
      games: orderedGames,
      fetchedAt: Date.now(),
      sourceGameCount: orderedGames.length,
    });
    setMyLoading(false);
    setMyProgressText(null);
  };

  const loadMyRepertoire = (
    targetUsername: string,
    targetPlatform: Platform,
    targetTimeClass: ScoutTimeFilter,
    targetLimit: number
  ) => {
    const clean = targetUsername.trim();
    if (!clean) return;

    if (myEventSourceRef.current) {
      myEventSourceRef.current.close();
      myEventSourceRef.current = null;
    }

    const runId = Date.now();
    myRunIdRef.current = runId;
    myPartialGamesRef.current = [];
    myPartialProfileRef.current = null;
    myPartialParsedMapRef.current = new Map();
    myPartialParseCursorRef.current = 0;
    myPartialParseRunningRef.current = false;

    setMyLoading(true);
    setMyError(null);
    setMyProgressText(`Conectando con ${targetPlatform === 'chesscom' ? 'Chess.com' : 'Lichess'}...`);

    const handle = startScoutStream(
      {
        platform: targetPlatform,
        username: clean,
        timeClass: targetTimeClass,
        limit: targetLimit,
      },
      {
        onProfile: (msg) => {
          if (myRunIdRef.current !== runId) {
            handle.close();
            return;
          }
          myPartialProfileRef.current = msg.profile;
          setMyProgressText(`Descargando partidas de ${msg.profile.username}...`);
        },
        onGames: (msg) => {
          if (myRunIdRef.current !== runId) {
            handle.close();
            return;
          }
          if (msg.games.length > 0) {
            myPartialGamesRef.current.push(...msg.games);
            pumpBackgroundParse(
              runId,
              myPartialGamesRef,
              myPartialParsedMapRef,
              myPartialParseCursorRef,
              myPartialParseRunningRef,
              myRunIdRef
            );
          }
          setMyProgressText(
            `Descargando tu historial: ${myPartialGamesRef.current.length.toLocaleString('es-ES')} partidas`
          );
        },
        onDone: () => {
          if (myRunIdRef.current !== runId) return;
          myEventSourceRef.current = null;
          if (myPartialProfileRef.current) {
            finalizeMyRepertoire(
              runId,
              myPartialProfileRef.current,
              [...myPartialGamesRef.current]
            );
          } else {
            setMyLoading(false);
            setMyProgressText(null);
          }
        },
        onError: (message) => {
          if (myRunIdRef.current !== runId) return;
          myEventSourceRef.current = null;
          if (myPartialProfileRef.current && myPartialGamesRef.current.length > 0) {
            finalizeMyRepertoire(
              runId,
              myPartialProfileRef.current,
              [...myPartialGamesRef.current]
            );
          } else {
            setMyError(message || 'No se pudo cargar tu historial.');
            setMyLoading(false);
            setMyProgressText(null);
          }
        },
      }
    );
    myEventSourceRef.current = handle;
  };

  const handleResetToSearch = () => {
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
    setLoading(false);
    setProgress(null);
    setScoutData(null);
    setParsedMap(new Map());
    setError(null);
    setSelectedGame(null);
    setGamesOpponentFilter('');
    setStudioInitGamePly(0);
    setStudioInitPath(undefined);
    setEndgameReport(null);
    setEndgameAnalyzing(false);
    setEndgameProgress(null);
    setTimeReport(null);
    setTimeAnalyzing(false);
    setTimeout(() => searchInputRef.current?.focus(), 50);
  };

  useEffect(() => {
    if (!scoutData?.games || scoutData.games.length === 0) {
      setEndgameReport(null);
      setEndgameAnalyzing(false);
      setEndgameProgress(null);
      setTimeReport(null);
      setTimeAnalyzing(false);
      return;
    }

    let cancelled = false;
    setEndgameAnalyzing(true);
    setEndgameProgress({ processed: 0, total: scoutData.games.length });
    setTimeAnalyzing(true);

    analyzeEndgamesChunked(
      scoutData.games,
      (processed, total, partial) => {
        if (cancelled) return;
        setEndgameProgress({ processed, total });
        if (processed === total || processed % 90 === 0 || processed <= 45) {
          setEndgameReport(partial);
        }
      },
      () => cancelled
    ).then((finalReport) => {
      if (cancelled) return;
      setEndgameReport(finalReport);
      setEndgameAnalyzing(false);
      setEndgameProgress(null);
    });

    analyzeTimeManagementChunked(
      scoutData.games,
      (partialTime) => {
        if (cancelled) return;
        setTimeReport(partialTime);
      },
      () => cancelled
    ).then((finalTime) => {
      if (cancelled) return;
      setTimeReport(finalTime);
      setTimeAnalyzing(false);
    });

    return () => {
      cancelled = true;
    };
  }, [scoutData]);

  const whiteTree = useMemo(() => {
    if (!scoutData?.games) return new Map();
    return buildOpeningTree(scoutData.games, parsedMap, 'white');
  }, [scoutData, parsedMap]);

  const blackTree = useMemo(() => {
    if (!scoutData?.games) return new Map();
    return buildOpeningTree(scoutData.games, parsedMap, 'black');
  }, [scoutData, parsedMap]);

  const openingsSummary = useMemo(() => {
    if (!scoutData?.games) {
      return { white: [], black: [], weaknesses: [], strengths: [] };
    }
    return computeOpeningsSummary(scoutData.games, parsedMap);
  }, [scoutData, parsedMap]);

  const myWhiteTree = useMemo(() => {
    if (!myScoutData?.games) return new Map();
    return buildOpeningTree(myScoutData.games, myParsedMap, 'white');
  }, [myScoutData, myParsedMap]);

  const myBlackTree = useMemo(() => {
    if (!myScoutData?.games) return new Map();
    return buildOpeningTree(myScoutData.games, myParsedMap, 'black');
  }, [myScoutData, myParsedMap]);

  const myOpeningsSummary = useMemo(() => {
    if (!myScoutData?.games) {
      return { white: [], black: [], weaknesses: [], strengths: [] };
    }
    return computeOpeningsSummary(myScoutData.games, myParsedMap);
  }, [myScoutData, myParsedMap]);

  const psychMetrics = useMemo(() => {
    if (!scoutData?.games) return null;
    return computePsychologicalMetrics(scoutData.games, parsedMap);
  }, [scoutData, parsedMap]);

  const gambitsByRole = useMemo(() => {
    if (!scoutData?.games) {
      return {
        usedAsWhite: [],
        sufferedAsWhite: [],
        usedAsBlack: [],
        sufferedAsBlack: [],
      };
    }
    return detectGambitsAndTraps(scoutData.games, parsedMap);
  }, [scoutData, parsedMap]);

  const handleExploreOpening = (opening: OpeningSummary) => {
    const chess = new Chess();
    const path: Array<{ san: string; fen: string; from: string; to: string }> = [];
    for (const san of opening.sampleMoves) {
      try {
        const res = chess.move(san);
        if (!res) break;
        path.push({ san: res.san, fen: res.after, from: res.from, to: res.to });
      } catch {
        break;
      }
    }
    setSelectedGame(null);
    setStudioInitColor(opening.color);
    setStudioInitPath(path);
    setActiveTab('studio');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleWatchGame = (game: NormalizedGame) => {
    setStudioInitGamePly(0);
    setSelectedGame(game);
    setActiveTab('studio');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleInspectEndgameInStudio = (game: NormalizedGame, entryPly: number) => {
    setStudioInitGamePly(entryPly);
    setSelectedGame(game);
    setActiveTab('studio');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectGameById = (gameId: string) => {
    const found = scoutData?.games.find((g) => g.id === gameId);
    if (found) {
      handleWatchGame(found);
    }
  };

  const hasDossier = Boolean(scoutData && scoutData.games.length > 0 && psychMetrics);

  const filteredRecent = useMemo(() => {
    const q = username.trim().toLowerCase();
    if (!q) return recentOpponents;
    return recentOpponents.filter((r) => r.username.toLowerCase().includes(q));
  }, [recentOpponents, username]);

  const handleSelectRecent = (item: RecentOpponent) => {
    setShowRecentDropdown(false);
    setPlatform(item.platform);
    setUsername(item.username);
    runScout(item.username, item.platform, timeClass, limit);
  };

  const renderRecentDropdown = () => {
    if (!showRecentDropdown || filteredRecent.length === 0) return null;
    return (
      <div className="absolute left-0 right-0 top-full mt-1.5 z-40 bg-[#232b29] border border-[#f4d8cd]/20 rounded-xl shadow-xl overflow-hidden">
        <div className="px-3 py-2 bg-[#151b19] border-b border-[#f4d8cd]/10 flex items-center justify-between text-[11px] text-[#f4d8cd]/60">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <History className="w-3 h-3 text-[#edb183]" />
            Oponentes recientes
          </span>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={clearRecentOpponents}
            className="text-[#f4d8cd]/55 hover:text-[#f15152] transition-colors"
          >
            Limpiar
          </button>
        </div>
        <div className="max-h-60 overflow-y-auto divide-y divide-[#f4d8cd]/8">
          {filteredRecent.map((item) => (
            <div
              key={`${item.platform}-${item.username.toLowerCase()}`}
              className="flex items-center justify-between gap-2 px-3 py-2 hover:bg-[#151b19]/75 transition-colors"
            >
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleSelectRecent(item)}
                className="flex-1 min-w-0 text-left flex items-center justify-between gap-3"
              >
                <div className="min-w-0 flex items-center gap-2">
                  <span className="text-xs font-semibold text-[#f4d8cd] truncate">
                    {item.username}
                  </span>
                  <span className="text-[11px] text-[#edb183]/90 shrink-0">
                    {item.platform === 'chesscom' ? 'Chess.com' : 'Lichess'}
                  </span>
                </div>
                {item.rating ? (
                  <span className="text-[11px] font-mono tabular-nums text-[#f4d8cd]/55 shrink-0">
                    {item.rating}
                  </span>
                ) : null}
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.stopPropagation();
                  removeRecentOpponent(item);
                }}
                aria-label={`Quitar a ${item.username} de recientes`}
                className="p-1 text-[#f4d8cd]/40 hover:text-[#f15152] transition-colors shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>
    );
  };

  useEffect(() => {
    if (hasDossier) return;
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
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setDemoIndex((i) => Math.max(0, i - 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setDemoIndex((i) => Math.min(demoHistory.length - 1, i + 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hasDossier, demoHistory.length]);

  const renderProgressBanner = () => {
    if (!loading || !progress) return null;
    const pct =
      progress.phase === 'parsing' && progress.fetchedCount > 0
        ? Math.min(100, Math.round((progress.parsedCount / progress.fetchedCount) * 100))
        : progress.totalArchives && progress.totalArchives > 0 && progress.archiveIndex !== undefined
        ? Math.min(100, Math.round((progress.archiveIndex / progress.totalArchives) * 100))
        : progress.totalExpected > 0
        ? Math.min(100, Math.round((progress.fetchedCount / progress.totalExpected) * 100))
        : 0;

    return (
      <div className="mt-6 bg-[#232b29] border border-[#edb183]/35 rounded-xl p-5 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-sm font-medium text-[#f4d8cd]">
            <RotateCw className="w-4 h-4 text-[#edb183] animate-spin shrink-0" />
            {progress.phase === 'connecting' && <span>Conectando con la plataforma...</span>}
            {progress.phase === 'downloading' && (
              <span>
                Descargando historial:{' '}
                <span className="font-mono font-semibold tabular-nums text-[#edb183]">
                  {progress.fetchedCount.toLocaleString('es-ES')}
                </span>{' '}
                partidas encontradas
                {progress.totalArchives
                  ? ` (mes ${progress.archiveIndex ?? 0} de ${progress.totalArchives})`
                  : progress.totalExpected > 0
                  ? ` de ~${progress.totalExpected.toLocaleString('es-ES')}`
                  : ''}
              </span>
            )}
            {progress.phase === 'parsing' && (
              <span>
                Analizando aperturas y relojes:{' '}
                <span className="font-mono font-semibold tabular-nums text-[#edb183]">
                  {progress.parsedCount.toLocaleString('es-ES')}
                </span>{' '}
                / {progress.fetchedCount.toLocaleString('es-ES')} partidas
              </span>
            )}
          </div>

          {progress.phase === 'downloading' && progress.fetchedCount >= 20 && (
            <button
              type="button"
              onClick={handleStopAndAnalyzeLoaded}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#1c2321] bg-[#e75a7c] hover:bg-[#f4d8cd] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Square className="w-3 h-3 fill-current" />
              Analizar las {progress.fetchedCount.toLocaleString('es-ES')} cargadas
            </button>
          )}
        </div>

        <div className="h-2 w-full rounded-full overflow-hidden bg-[#151b19]">
          <div
            style={{ width: `${Math.max(4, pct)}%` }}
            className="h-full bg-[#edb183] transition-all duration-200"
          />
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#1c2321] text-[#f4d8cd] flex flex-col overflow-x-hidden">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-30 bg-[#1c2321]/95 backdrop-blur-md border-b border-[#f4d8cd]/12">
        <div className="max-w-[1320px] mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3 sm:gap-8">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={handleResetToSearch}
            className="text-base sm:text-lg font-display font-bold tracking-tight text-[#f4d8cd] hover:text-[#edb183] transition-colors whitespace-nowrap shrink-0"
          >
            JaqueScout
          </button>

          {/* Zone 2: 4-5 clean single-line nav links */}
          {hasDossier ? (
            <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
              {(
                [
                  { id: 'overview', label: 'Resumen' },
                  { id: 'cross', label: 'Tú vs. Rival' },
                  { id: 'quiz', label: 'Quiz' },
                  { id: 'openings', label: 'Aperturas' },
                  { id: 'endgames', label: 'Finales' },
                  { id: 'studio', label: 'Estudio' },
                  { id: 'twin', label: 'Gemelo' },
                  { id: 'games', label: 'Partidas' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === tab.id
                      ? 'border-[#e75a7c] text-[#f4d8cd]'
                      : 'border-transparent text-[#f4d8cd]/65 hover:text-[#f4d8cd]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </nav>
          ) : (
            <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#f4d8cd]/70">
              <a
                href="#buscador"
                className="hover:text-[#f4d8cd] transition-colors whitespace-nowrap shrink-0"
              >
                Buscador
              </a>
              <a
                href="#capacidades"
                className="hover:text-[#f4d8cd] transition-colors whitespace-nowrap shrink-0"
              >
                Capacidades
              </a>
              <a
                href="#plataformas"
                className="hover:text-[#f4d8cd] transition-colors whitespace-nowrap shrink-0"
              >
                Plataformas
              </a>
              <a
                href="#ejemplos"
                className="hover:text-[#f4d8cd] transition-colors whitespace-nowrap shrink-0"
              >
                Jugadores
              </a>
            </nav>
          )}

          {/* Zone 3: 1 primary action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={handleResetToSearch}
              className="px-4 py-2 text-xs font-semibold text-[#1c2321] bg-[#edb183] hover:bg-[#f4d8cd] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Nuevo análisis
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-[1320px] mx-auto px-3 sm:px-6 py-4 sm:py-8">
        {hasDossier ? (
          <div className="mb-5 sm:mb-6 flex flex-col gap-3 sm:gap-4">
            <form
              onSubmit={handleSubmit}
              className="bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl p-3 grid grid-cols-2 lg:flex lg:flex-wrap items-center gap-2 sm:gap-2.5"
            >
              <div className="col-span-2 lg:w-auto flex items-center gap-1 p-1 bg-[#151b19] rounded-lg border border-[#f4d8cd]/10">
                <button
                  type="button"
                  onClick={() => setPlatform('chesscom')}
                  className={`flex-1 lg:flex-initial px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    platform === 'chesscom'
                      ? 'bg-[#e75a7c] text-[#1c2321]'
                      : 'text-[#f4d8cd]/70 hover:text-[#f4d8cd]'
                  }`}
                >
                  Chess.com
                </button>
                <button
                  type="button"
                  onClick={() => setPlatform('lichess')}
                  className={`flex-1 lg:flex-initial px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    platform === 'lichess'
                      ? 'bg-[#e75a7c] text-[#1c2321]'
                      : 'text-[#f4d8cd]/70 hover:text-[#f4d8cd]'
                  }`}
                >
                  Lichess
                </button>
              </div>

              <div ref={searchWrapperRef} className="col-span-2 lg:flex-1 relative min-w-0 lg:min-w-[180px]">
                <Search className="w-4 h-4 text-[#f4d8cd]/45 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  autoComplete="off"
                  value={username}
                  onFocus={() => setShowRecentDropdown(true)}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    setShowRecentDropdown(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') setShowRecentDropdown(false);
                  }}
                  placeholder="Usuario del rival..."
                  className="w-full pl-9 pr-3 py-2 text-sm bg-[#151b19] border border-[#f4d8cd]/15 rounded-lg text-[#f4d8cd] placeholder:text-[#f4d8cd]/40 focus:outline-none focus:border-[#e75a7c]"
                />
                {renderRecentDropdown()}
              </div>

              <select
                value={timeClass}
                onChange={(e) => {
                  const nextTime = e.target.value as ScoutTimeFilter;
                  setTimeClass(nextTime);
                  if (
                    !loading &&
                    scoutData &&
                    username.trim().toLowerCase() === scoutData.profile.username.toLowerCase() &&
                    platform === scoutData.profile.platform
                  ) {
                    runScout(username, platform, nextTime, limit);
                  }
                }}
                aria-label="Ritmo de juego"
                className="w-full lg:w-auto px-2.5 sm:px-3 py-2 text-xs bg-[#151b19] border border-[#f4d8cd]/15 rounded-lg text-[#f4d8cd] focus:outline-none focus:border-[#e75a7c]"
              >
                <option value="all">Todos los ritmos</option>
                <option value="no_bullet">Todos menos Bullet</option>
                <option value="bullet">Bullet</option>
                <option value="blitz">Blitz</option>
                <option value="rapid">Rápidas</option>
                <option value="classical">Clásicas</option>
              </select>

              <select
                value={limit}
                onChange={(e) => setLimit(Number(e.target.value))}
                aria-label="Cantidad de partidas"
                className="w-full lg:w-auto px-2.5 sm:px-3 py-2 text-xs bg-[#151b19] border border-[#f4d8cd]/15 rounded-lg text-[#f4d8cd] focus:outline-none focus:border-[#e75a7c]"
              >
                <option value={0}>Todas las partidas (sin límite)</option>
                <option value={100}>Últimas 100</option>
                <option value={300}>Últimas 300</option>
                <option value={1000}>Últimas 1.000</option>
                <option value={3000}>Últimas 3.000</option>
                <option value={10000}>Últimas 10.000</option>
                <option value={15000}>Últimas 15.000</option>
                <option value={25000}>Últimas 25.000</option>
              </select>

              <button
                type="submit"
                disabled={loading}
                className="col-span-2 lg:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#1c2321] bg-[#edb183] hover:bg-[#f4d8cd] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {loading ? (
                  <>
                    <RotateCw className="w-3.5 h-3.5 animate-spin" />
                    Analizando...
                  </>
                ) : (
                  'Actualizar'
                )}
              </button>
            </form>

            {/* Mobile Tab Switcher */}
            <div className="flex md:hidden items-center gap-1.5 p-1.5 bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl overflow-x-auto no-scrollbar">
              {(
                [
                  { id: 'overview', label: 'Resumen' },
                  { id: 'cross', label: 'Tú vs. Rival' },
                  { id: 'quiz', label: 'Quiz' },
                  { id: 'openings', label: 'Aperturas' },
                  { id: 'endgames', label: 'Finales' },
                  { id: 'studio', label: 'Estudio' },
                  { id: 'twin', label: 'Gemelo' },
                  { id: 'games', label: 'Partidas' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === tab.id
                      ? 'bg-[#e75a7c] text-[#1c2321]'
                      : 'text-[#f4d8cd]/75 hover:text-[#f4d8cd]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-12">
            <section
              id="buscador"
              className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch pt-2"
            >
              <div className="lg:col-span-7 flex flex-col justify-center gap-6">
                <div>
                  <p className="text-xs font-medium text-[#edb183] mb-2">
                    Inteligencia de aperturas y patrones de juego
                  </p>
                  <h1
                    className="text-3xl sm:text-5xl font-display font-bold tracking-tight text-[#f4d8cd] leading-[1.1]"
                    style={{ textWrap: 'balance' }}
                  >
                    Prepara cada partida con ventaja real sobre el tablero
                  </h1>
                  <p className="mt-4 text-base text-[#f4d8cd]/75 leading-relaxed max-w-2xl">
                    Introduce el usuario de cualquier rival en Chess.com o Lichess para
                    analizar su historial completo línea por línea, sus puntos débiles con Blancas y
                    Negras, su gestión del reloj y su propensión al tilt.
                  </p>
                </div>

                {/* Search Card */}
                <form
                  onSubmit={handleSubmit}
                  className="bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl p-4 sm:p-5 flex flex-col gap-3.5 sm:gap-4"
                >
                  <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5 sm:gap-3">
                    <div className="flex items-center gap-1 p-1 bg-[#151b19] rounded-lg border border-[#f4d8cd]/10 w-full sm:w-auto">
                      <button
                        type="button"
                        onClick={() => setPlatform('chesscom')}
                        className={`flex-1 sm:flex-initial px-4 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                          platform === 'chesscom'
                            ? 'bg-[#e75a7c] text-[#1c2321]'
                            : 'text-[#f4d8cd]/70 hover:text-[#f4d8cd]'
                        }`}
                      >
                        Chess.com
                      </button>
                      <button
                        type="button"
                        onClick={() => setPlatform('lichess')}
                        className={`flex-1 sm:flex-initial px-4 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                          platform === 'lichess'
                            ? 'bg-[#e75a7c] text-[#1c2321]'
                            : 'text-[#f4d8cd]/70 hover:text-[#f4d8cd]'
                        }`}
                      >
                        Lichess
                      </button>
                    </div>

                    <div className="grid grid-cols-2 sm:flex items-center gap-2 w-full sm:w-auto">
                      <select
                        value={timeClass}
                        onChange={(e) => setTimeClass(e.target.value as ScoutTimeFilter)}
                        aria-label="Filtrar por ritmo"
                        className="w-full sm:w-auto px-2.5 sm:px-3 py-2 sm:py-1.5 text-xs bg-[#151b19] border border-[#f4d8cd]/15 rounded-lg text-[#f4d8cd] focus:outline-none focus:border-[#e75a7c]"
                      >
                        <option value="all">Todos los ritmos</option>
                        <option value="no_bullet">Todos menos Bullet</option>
                        <option value="bullet">Bullet</option>
                        <option value="blitz">Blitz</option>
                        <option value="rapid">Rápidas</option>
                        <option value="classical">Clásicas</option>
                      </select>
                      <select
                        value={limit}
                        onChange={(e) => setLimit(Number(e.target.value))}
                        aria-label="Número de partidas"
                        className="w-full sm:w-auto px-2.5 sm:px-3 py-2 sm:py-1.5 text-xs bg-[#151b19] border border-[#f4d8cd]/15 rounded-lg text-[#f4d8cd] focus:outline-none focus:border-[#e75a7c]"
                      >
                        <option value={0}>Todas las partidas (sin límite)</option>
                        <option value={100}>Últimas 100</option>
                        <option value={300}>Últimas 300</option>
                        <option value={1000}>Últimas 1.000</option>
                        <option value={3000}>Últimas 3.000</option>
                        <option value={10000}>Últimas 10.000</option>
                        <option value={15000}>Últimas 15.000</option>
                        <option value={25000}>Últimas 25.000</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <div ref={searchWrapperRef} className="relative flex-1">
                      <Search className="w-4 h-4 text-[#f4d8cd]/45 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        ref={searchInputRef}
                        type="text"
                        autoComplete="off"
                        value={username}
                        onFocus={() => setShowRecentDropdown(true)}
                        onChange={(e) => {
                          setUsername(e.target.value);
                          setShowRecentDropdown(true);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') setShowRecentDropdown(false);
                        }}
                        placeholder={
                          platform === 'chesscom'
                            ? 'Nombre de usuario en Chess.com (ej. Hikaru)...'
                            : 'Nombre de usuario en Lichess (ej. DrNykterstein)...'
                        }
                        className="w-full pl-10 pr-4 py-3 text-sm bg-[#151b19] border border-[#f4d8cd]/15 rounded-lg text-[#f4d8cd] placeholder:text-[#f4d8cd]/40 focus:outline-none focus:border-[#e75a7c]"
                      />
                      {renderRecentDropdown()}
                    </div>
                    <button
                      type="submit"
                      disabled={loading}
                      className="inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold text-[#1c2321] bg-[#edb183] hover:bg-[#f4d8cd] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      {loading ? (
                        <>
                          <RotateCw className="w-4 h-4 animate-spin" />
                          Analizando...
                        </>
                      ) : (
                        <>
                          Analizar rival
                          <ArrowRight className="w-4 h-4" />
                        </>
                      )}
                    </button>
                  </div>

                  {error && (
                    <div
                      role="alert"
                      className="px-3.5 py-2.5 text-xs text-[#f4d8cd] bg-[#f15152]/15 border border-[#f15152]/40 rounded-lg"
                    >
                      {error}
                    </div>
                  )}

                  {recentOpponents.length > 0 && (
                    <div className="pt-2 border-t border-[#f4d8cd]/12">
                      <div className="flex items-center justify-between mb-2">
                        <span className="inline-flex items-center gap-1.5 text-xs text-[#f4d8cd]/65">
                          <History className="w-3.5 h-3.5 text-[#edb183]" />
                          Oponentes recientes:
                        </span>
                        <button
                          type="button"
                          onClick={clearRecentOpponents}
                          className="text-[11px] text-[#f4d8cd]/50 hover:text-[#f15152] transition-colors"
                        >
                          Limpiar
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {recentOpponents.slice(0, 6).map((item) => (
                          <div
                            key={`${item.platform}-${item.username.toLowerCase()}`}
                            className="inline-flex items-center bg-[#151b19] border border-[#edb183]/25 hover:border-[#edb183]/60 rounded-lg overflow-hidden transition-colors"
                          >
                            <button
                              type="button"
                              disabled={loading}
                              onClick={() => handleSelectRecent(item)}
                              className="px-2.5 py-1.5 text-xs font-medium text-[#f4d8cd] hover:text-[#edb183] transition-colors whitespace-nowrap disabled:opacity-50"
                            >
                              {item.username} ·{' '}
                              <span className="text-[#edb183]/85">
                                {item.platform === 'chesscom' ? 'Chess.com' : 'Lichess'}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => removeRecentOpponent(item)}
                              aria-label={`Eliminar a ${item.username}`}
                              className="pr-2 py-1.5 text-[#f4d8cd]/40 hover:text-[#f15152] transition-colors"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Quick Try Real Players */}
                  <div id="ejemplos" className="pt-2 border-t border-[#f4d8cd]/12">
                    <div className="text-xs text-[#f4d8cd]/65 mb-2">
                      Prueba con jugadores reales al instante:
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {QUICK_PLAYERS.map((qp) => (
                        <button
                          key={`${qp.platform}-${qp.username}`}
                          type="button"
                          disabled={loading}
                          onClick={() => handleQuickSelect(qp)}
                          className="px-3 py-1.5 text-xs font-medium text-[#f4d8cd]/90 bg-[#151b19] hover:bg-[#1c2321] hover:border-[#edb183]/50 border border-[#f4d8cd]/15 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                        >
                          {qp.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </form>
              </div>

              {/* Right Column: Interactive Chessboard Preview */}
              <div className="lg:col-span-5 bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#f4d8cd]/65">
                  <span>Tablero de estudio interactivo</span>
                  <div className="flex items-center gap-2">
                    <div className="flex items-center gap-0.5 bg-[#151b19] border border-[#f4d8cd]/12 rounded-md p-0.5">
                      <button
                        type="button"
                        onClick={() => setDemoIndex((i) => Math.max(0, i - 1))}
                        disabled={demoIndex === 0}
                        title="Retroceder jugada (←)"
                        className="p-1 text-[#f4d8cd] hover:bg-[#1c2321] rounded disabled:opacity-35 transition-colors"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDemoIndex((i) => Math.min(demoHistory.length - 1, i + 1))}
                        disabled={demoIndex >= demoHistory.length - 1}
                        title="Avanzar jugada (→)"
                        className="p-1 text-[#f4d8cd] hover:bg-[#1c2321] rounded disabled:opacity-35 transition-colors"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setDemoHistory([{ fen: HERO_DEMO_FEN, lastMove: { from: 'c1', to: 'e3' } }]);
                        setDemoIndex(0);
                      }}
                      className="text-[#edb183] hover:text-[#f4d8cd] transition-colors"
                    >
                      Restablecer posición
                    </button>
                  </div>
                </div>
                <ChessBoard
                  fen={demoFen}
                  orientation="white"
                  lastMove={demoLastMove}
                  interactive={true}
                  onMoveAttempt={(from, to, _san, nextFen) => {
                    setDemoHistory((prev) => [
                      ...prev.slice(0, demoIndex + 1),
                      { fen: nextFen, lastMove: { from, to } },
                    ]);
                    setDemoIndex((i) => i + 1);
                  }}
                />
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#f4d8cd]/65 pt-2 border-t border-[#f4d8cd]/12">
                  <span>Siciliana Najdorf · B90</span>
                  <span className="font-mono text-[#f4d8cd]/50">Toca o arrastra para mover</span>
                </div>
              </div>
            </section>

            {renderProgressBanner()}

            {/* 3-Column Capabilities Overview */}
            <section
              id="capacidades"
              className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-4 border-t border-[#f4d8cd]/12"
            >
              <div className="bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl p-6">
                <div className="text-xs font-mono text-[#edb183] mb-2">01. Repertorio</div>
                <h2 className="text-lg font-display font-semibold text-[#f4d8cd]">
                  Árbol de aperturas y puntos débiles
                </h2>
                <p className="mt-2 text-sm text-[#f4d8cd]/70 leading-relaxed">
                  Agrupa todas sus partidas con Blancas y Negras por código ECO y
                  transposición exacta, señalando las variantes donde pierde más puntos.
                </p>
              </div>

              <div className="bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl p-6">
                <div className="text-xs font-mono text-[#e75a7c] mb-2">02. Psicología</div>
                <h2 className="text-lg font-display font-semibold text-[#f4d8cd]">
                  Previsibilidad, tilt y reloj
                </h2>
                <p className="mt-2 text-sm text-[#f4d8cd]/70 leading-relaxed">
                  Calcula su índice de previsibilidad, si su rendimiento cae después de perder una
                  partida y con qué frecuencia entra en apuros de tiempo por debajo de 15 segundos.
                </p>
              </div>

              <div id="plataformas" className="bg-[#232b29] border border-[#f4d8cd]/12 rounded-xl p-6">
                <div className="text-xs font-mono text-[#f15152] mb-2">03. Gemelo y Estudio</div>
                <h2 className="text-lg font-display font-semibold text-[#f4d8cd]">
                  Practica contra el gemelo de tu rival
                </h2>
                <p className="mt-2 text-sm text-[#f4d8cd]/70 leading-relaxed">
                  Juega partidas contra un bot entrenado con su repertorio real y su nivel Elo, o
                  revisa sus líneas frente al Libro de Maestros.
                </p>
              </div>
            </section>
          </div>
        )}

        {/* Live streaming progress when refreshing inside an existing dossier */}
        {hasDossier && renderProgressBanner()}

        {/* Inline error on populated workspace */}
        {hasDossier && error && (
          <div
            role="alert"
            className="mb-6 px-4 py-3 text-xs text-[#f4d8cd] bg-[#f15152]/15 border border-[#f15152]/40 rounded-lg"
          >
            {error}
          </div>
        )}

        {/* Populated Dossier Views */}
        {!loading && hasDossier && scoutData && psychMetrics && (
          <div>
            {activeTab === 'overview' && (
              <PlayerOverview
                profile={scoutData.profile}
                games={scoutData.games}
                parsedMap={parsedMap}
                metrics={psychMetrics}
                weaknesses={openingsSummary.weaknesses}
                strengths={openingsSummary.strengths}
                gambits={gambitsByRole}
                timeReport={timeReport}
                timeAnalyzing={timeAnalyzing}
                analyzedCount={scoutData.games.length}
                onExploreOpening={handleExploreOpening}
                onWatchGame={handleWatchGame}
                onScoutOpponent={(oppUsername, oppPlatform) => {
                  setPlatform(oppPlatform);
                  setUsername(oppUsername);
                  runScout(oppUsername, oppPlatform, timeClass, limit);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onFilterGamesByOpponent={(oppName) => {
                  setGamesOpponentFilter(oppName);
                  setActiveTab('games');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onPlayTwin={() => {
                  setActiveTab('twin');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onOpenQuiz={() => {
                  setActiveTab('quiz');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              />
            )}

            {activeTab === 'cross' && (
              <RepertoireCrossView
                rivalProfile={scoutData.profile}
                rivalGames={scoutData.games}
                rivalWhiteTree={whiteTree}
                rivalBlackTree={blackTree}
                rivalOpenings={openingsSummary}
                myProfile={myScoutData?.profile ?? null}
                myGames={myScoutData?.games ?? []}
                myWhiteTree={myWhiteTree}
                myBlackTree={myBlackTree}
                myOpenings={myOpeningsSummary}
                myLoading={myLoading}
                myProgressText={myProgressText}
                myError={myError}
                savedMyUsername={savedMyPlayer.username}
                savedMyPlatform={savedMyPlayer.platform}
                onLoadMyRepertoire={loadMyRepertoire}
                onOpenLineInStudio={(path, userColor) => {
                  setSelectedGame(null);
                  setStudioInitColor(userColor === 'white' ? 'black' : 'white');
                  setStudioInitPath(path);
                  setActiveTab('studio');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onWatchGame={handleWatchGame}
              />
            )}

            {activeTab === 'quiz' && (
              <PreMatchQuiz
                profile={scoutData.profile}
                games={scoutData.games}
                parsedMap={parsedMap}
                gambits={gambitsByRole}
                weaknesses={openingsSummary.weaknesses}
                whiteTree={whiteTree}
                blackTree={blackTree}
                onInspectGameInStudio={handleInspectEndgameInStudio}
                onPlayTwin={() => {
                  setActiveTab('twin');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              />
            )}

            {activeTab === 'openings' && (
              <OpeningsReport
                playerUsername={scoutData.profile.username}
                whiteOpenings={openingsSummary.white}
                blackOpenings={openingsSummary.black}
                onExploreOpening={handleExploreOpening}
              />
            )}

            {activeTab === 'endgames' && (
              <EndgamesReport
                playerUsername={scoutData.profile.username}
                report={endgameReport}
                analyzing={endgameAnalyzing}
                progress={endgameProgress}
                onInspectEndgameInStudio={handleInspectEndgameInStudio}
              />
            )}

            {activeTab === 'studio' && (
              <StudioWorkspace
                playerUsername={scoutData.profile.username}
                whiteTree={whiteTree}
                blackTree={blackTree}
                selectedGame={selectedGame}
                parsedMap={parsedMap}
                initialRepertoireColor={studioInitColor}
                initialPath={studioInitPath}
                initialGamePly={studioInitGamePly}
                onClearSelectedGame={() => {
                  setSelectedGame(null);
                  setStudioInitGamePly(0);
                }}
                onSelectGameById={handleSelectGameById}
              />
            )}

            {activeTab === 'twin' && (
              <TwinMatch
                profile={scoutData.profile}
                whiteTree={whiteTree}
                blackTree={blackTree}
                onOpenInStudio={(playedMoves, twinColor) => {
                  setSelectedGame(null);
                  setStudioInitColor(twinColor);
                  setStudioInitPath(playedMoves);
                  setActiveTab('studio');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              />
            )}

            {activeTab === 'games' && (
              <GamesTable
                games={scoutData.games}
                playerUsername={scoutData.profile.username}
                platform={scoutData.profile.platform}
                initialSearchFilter={gamesOpponentFilter}
                onWatchGame={handleWatchGame}
              />
            )}
          </div>
        )}
      </main>

      <footer className="border-t border-[#f4d8cd]/12 py-6 mt-12">
        <div className="max-w-[1320px] mx-auto px-3 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-2 sm:gap-4 text-center sm:text-left text-xs text-[#f4d8cd]/50">
          <span>JaqueScout · Análisis público de partidas en Chess.com y Lichess</span>
          <span>Datos obtenidos en tiempo real mediante APIs públicas oficiales</span>
        </div>
      </footer>
    </div>
  );
}
