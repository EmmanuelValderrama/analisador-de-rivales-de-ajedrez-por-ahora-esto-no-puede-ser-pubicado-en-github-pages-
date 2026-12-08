export type Platform = 'chesscom' | 'lichess';

export type TimeClass = 'all' | 'bullet' | 'blitz' | 'rapid' | 'classical';

export type ScoutTimeFilter = TimeClass | 'no_bullet';

export type GameResult = 'win' | 'loss' | 'draw';

export type TerminationType =
  | 'checkmate'
  | 'resign'
  | 'timeout'
  | 'draw'
  | 'abandoned'
  | 'other';

export interface RatingStat {
  rating: number | null;
  best?: number | null;
  games?: number;
  win?: number;
  loss?: number;
  draw?: number;
}

export interface PlayerProfile {
  platform: Platform;
  username: string;
  displayName: string;
  title?: string;
  avatarUrl?: string;
  countryCode?: string;
  profileUrl: string;
  joinedAt?: number;
  lastOnlineAt?: number;
  ratings: {
    bullet: RatingStat;
    blitz: RatingStat;
    rapid: RatingStat;
    classical?: RatingStat;
  };
  totals?: {
    games: number;
    wins: number;
    losses: number;
    draws: number;
  };
}

export interface NormalizedGame {
  id: string;
  url: string;
  platform: Platform;
  endTime: number; // unix seconds
  timeClass: 'bullet' | 'blitz' | 'rapid' | 'classical';
  timeControl: string;
  rated: boolean;
  playerColor: 'white' | 'black';
  playerRating: number;
  opponentName: string;
  opponentRating: number;
  result: GameResult;
  termination: TerminationType;
  eco: string;
  openingName: string;
  pgn: string;
  playerAccuracy?: number;
  opponentAccuracy?: number;
  clocks?: number[]; // centiseconds remaining per ply if provided
}

export interface ScoutResponse {
  profile: PlayerProfile;
  games: NormalizedGame[];
  fetchedAt: number;
  sourceGameCount: number;
}

export interface OpeningSummary {
  key: string;
  eco: string;
  name: string;
  color: 'white' | 'black';
  games: number;
  wins: number;
  draws: number;
  losses: number;
  winRate: number;
  scoreRate: number; // (wins + 0.5*draws) / games
  avgOpponentRating: number;
  sampleMoves: string[];
  firstFen: string;
}

export interface TreeMoveStat {
  san: string;
  uci: string;
  nextFen: string;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  scoreRate: number;
  frequency: number;
  avgRating: number;
  lastPlayed: number;
  eco?: string;
  openingName?: string;
  sampleGameId?: string;
}

export interface PsychologicalMetrics {
  predictabilityScore: number; // 0-100 based on opening concentration
  predictabilityLabel: 'Muy previsible' | 'Moderado' | 'Versátil';
  tiltRisk: 'Alto' | 'Moderado' | 'Bajo';
  postLossWinRate: number | null;
  baseWinRate: number;
  maxLossStreak: number;
  tiltDetails: {
    scope: 'session' | 'all' | 'insufficient';
    postLossGames: number;
    postLossWins: number;
    postLossDraws: number;
    postLossLosses: number;
    postLossScoreRate: number | null;
    baselineNoPriorLossRate: number;
    deltaPct: number | null;
    backToBackLossRate: number | null;
    sessionLossStreaks3Plus: number;
    maxSessionLossStreak: number;
  };
  maxWinStreak: number;
  currentStreak: { type: GameResult; count: number } | null;
  clockTroubleRate: number; // % of losses by timeout or under 15s
  timeoutLosses: number;
  timeoutWins: number;
  lowClockGamesCount: number;
  clocksAnalyzedCount: number;
  avgMovesPerGame: number;
  whiteScoreRate: number;
  blackScoreRate: number;
  whiteGames: number;
  blackGames: number;
  terminationBreakdown: {
    checkmateWins: number;
    checkmateLosses: number;
    resignWins: number;
    resignLosses: number;
    timeoutWins: number;
    timeoutLosses: number;
    draws: number;
  };
  ratingTrend: Array<{
    index: number;
    rating: number;
    date: number;
    timeClass: string;
    result: GameResult;
  }>;
  ratingTrendBySpeed: Record<
    'bullet' | 'blitz' | 'rapid' | 'classical',
    Array<{
      index: number;
      rating: number;
      date: number;
      timeClass: 'bullet' | 'blitz' | 'rapid' | 'classical';
      result: GameResult;
    }>
  >;
  hourlyActivity: Array<{
    hour: number;
    games: number;
    scoreRate: number;
  }>;
  weekdayActivity: Array<{
    day: number;
    label: string;
    fullLabel: string;
    games: number;
    wins: number;
    draws: number;
    losses: number;
    scoreRate: number;
  }>;
}

export interface MasterMoveStat {
  uci: string;
  san: string;
  white: number;
  draws: number;
  black: number;
  averageRating: number;
}
