import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import type { NormalizedGame, Platform, PlayerProfile, TerminationType, GameResult } from './src/types/chess.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const CHESSCOM_HEADERS = {
  'User-Agent': 'JaqueScout/1.0 (https://jaquescout.app; contact@jaquescout.app)',
  Accept: 'application/json',
};

const LICHESS_HEADERS = {
  'User-Agent': 'JaqueScout/1.0',
};

function extractPgnHeader(pgn: string, header: string): string {
  const head = pgn.length > 900 ? pgn.slice(0, 900) : pgn;
  const regex = new RegExp(`\\[${header}\\s+"([^"]*)"\\]`, 'i');
  const match = head.match(regex);
  return match ? match[1] : '';
}

function cleanOpeningFromUrl(url: string): string {
  if (!url) return 'Apertura desconocida';
  const slug = url.split('/openings/')[1] || url.split('/').pop() || '';
  if (!slug) return 'Apertura desconocida';
  return slug
    .replace(/-\d+\..*$/, '')
    .replace(/-/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

function mapChessComResult(
  myResult: string,
  oppResult: string
): { result: GameResult; termination: TerminationType } {
  if (myResult === 'win') {
    if (oppResult === 'checkmated') return { result: 'win', termination: 'checkmate' };
    if (oppResult === 'resigned') return { result: 'win', termination: 'resign' };
    if (oppResult === 'timeout') return { result: 'win', termination: 'timeout' };
    if (oppResult === 'abandoned') return { result: 'win', termination: 'abandoned' };
    return { result: 'win', termination: 'other' };
  }

  const drawCodes = new Set([
    'agreed',
    'repetition',
    'stalemate',
    'insufficient',
    '50move',
    'timevsinsufficient',
  ]);
  if (drawCodes.has(myResult)) {
    return { result: 'draw', termination: 'draw' };
  }

  if (myResult === 'checkmated') return { result: 'loss', termination: 'checkmate' };
  if (myResult === 'resigned') return { result: 'loss', termination: 'resign' };
  if (myResult === 'timeout') return { result: 'loss', termination: 'timeout' };
  if (myResult === 'abandoned') return { result: 'loss', termination: 'abandoned' };
  return { result: 'loss', termination: 'other' };
}

function mapLichessTermination(status: string): TerminationType {
  switch (status) {
    case 'mate':
      return 'checkmate';
    case 'resign':
      return 'resign';
    case 'outoftime':
    case 'timeout':
      return 'timeout';
    case 'stalemate':
    case 'draw':
    case 'insufficientMaterial':
    case 'fiftyMoves':
    case 'threefoldRepetition':
      return 'draw';
    default:
      return 'other';
  }
}

async function fetchWithRetry(url: string, init: RequestInit, retries = 3): Promise<Response> {
  let attempt = 0;
  while (true) {
    const res = await fetch(url, init);
    if ((res.status === 429 || res.status === 503) && attempt < retries) {
      attempt += 1;
      const retryAfter = Number(res.headers.get('retry-after'));
      const waitMs =
        Number.isFinite(retryAfter) && retryAfter > 0
          ? Math.min(retryAfter * 1000, 4000)
          : 550 * attempt + Math.floor(Math.random() * 250);
      await new Promise((r) => setTimeout(r, waitMs));
      continue;
    }
    return res;
  }
}

async function getChessComProfileAndArchives(username: string, signal?: AbortSignal) {
  const cleanUser = username.trim().toLowerCase();
  const profileRes = await fetchWithRetry(
    `https://api.chess.com/pub/player/${encodeURIComponent(cleanUser)}`,
    { headers: CHESSCOM_HEADERS, signal }
  );

  if (profileRes.status === 404) {
    throw { status: 404, message: `No se encontró el jugador "${username}" en Chess.com.` };
  }
  if (!profileRes.ok) {
    throw { status: 502, message: `Chess.com respondió con error (${profileRes.status}). Inténtalo de nuevo.` };
  }

  const profileData: any = await profileRes.json();

  const [statsRes, archivesRes] = await Promise.all([
    fetchWithRetry(`https://api.chess.com/pub/player/${encodeURIComponent(cleanUser)}/stats`, {
      headers: CHESSCOM_HEADERS,
      signal,
    }),
    fetchWithRetry(`https://api.chess.com/pub/player/${encodeURIComponent(cleanUser)}/games/archives`, {
      headers: CHESSCOM_HEADERS,
      signal,
    }),
  ]);

  const statsData: any = statsRes.ok ? await statsRes.json() : {};
  const archivesData: any = archivesRes.ok ? await archivesRes.json() : { archives: [] };

  const countryCode = profileData.country ? String(profileData.country).split('/').pop() : undefined;

  const extractStat = (key: string) => {
    const entry = statsData?.[key];
    if (!entry) return { rating: null };
    const win = entry.record?.win ?? 0;
    const loss = entry.record?.loss ?? 0;
    const draw = entry.record?.draw ?? 0;
    return {
      rating: entry.last?.rating ?? null,
      best: entry.best?.rating ?? null,
      win,
      loss,
      draw,
      games: win + loss + draw,
    };
  };

  const bullet = extractStat('chess_bullet');
  const blitz = extractStat('chess_blitz');
  const rapid = extractStat('chess_rapid');
  const classical = extractStat('chess_daily');

  const totalWins = (bullet.win ?? 0) + (blitz.win ?? 0) + (rapid.win ?? 0);
  const totalLosses = (bullet.loss ?? 0) + (blitz.loss ?? 0) + (rapid.loss ?? 0);
  const totalDraws = (bullet.draw ?? 0) + (blitz.draw ?? 0) + (rapid.draw ?? 0);

  const profile: PlayerProfile = {
    platform: 'chesscom',
    username: profileData.username || cleanUser,
    displayName: profileData.name || profileData.username || username,
    title: profileData.title,
    avatarUrl: profileData.avatar,
    countryCode,
    profileUrl: profileData.url || `https://www.chess.com/member/${cleanUser}`,
    joinedAt: profileData.joined,
    lastOnlineAt: profileData.last_online,
    ratings: { bullet, blitz, rapid, classical },
    totals: {
      games: totalWins + totalLosses + totalDraws,
      wins: totalWins,
      losses: totalLosses,
      draws: totalDraws,
    },
  };

  const archives: string[] = Array.isArray(archivesData.archives)
    ? [...archivesData.archives].reverse()
    : [];

  return { cleanUser, profile, archives };
}

function normalizeChessComArchiveGames(
  gamesList: any[],
  cleanUser: string,
  timeClassFilter: string
): NormalizedGame[] {
  const out: NormalizedGame[] = [];
  for (const g of gamesList) {
    if (g.rules !== 'chess' || !g.pgn) continue;
    const mappedClass: NormalizedGame['timeClass'] =
      g.time_class === 'daily'
        ? 'classical'
        : g.time_class === 'bullet' || g.time_class === 'blitz' || g.time_class === 'rapid'
        ? g.time_class
        : 'blitz';

    if (timeClassFilter === 'no_bullet') {
      if (mappedClass === 'bullet') continue;
    } else if (timeClassFilter !== 'all' && mappedClass !== timeClassFilter) {
      continue;
    }

    const isWhite = g.white?.username?.toLowerCase() === cleanUser;
    const playerSide = isWhite ? g.white : g.black;
    const oppSide = isWhite ? g.black : g.white;

    const { result, termination } = mapChessComResult(playerSide?.result, oppSide?.result);
    const eco = extractPgnHeader(g.pgn, 'ECO') || '?';
    const ecoUrl = extractPgnHeader(g.pgn, 'ECOUrl') || g.eco || '';
    const openingName = cleanOpeningFromUrl(ecoUrl);

    out.push({
      id: g.uuid || g.url || `${g.end_time}-${out.length}`,
      url: g.url,
      platform: 'chesscom',
      endTime: g.end_time,
      timeClass: mappedClass,
      timeControl: String(g.time_control || ''),
      rated: Boolean(g.rated),
      playerColor: isWhite ? 'white' : 'black',
      playerRating: Number(playerSide?.rating || 0),
      opponentName: oppSide?.username || 'Rival',
      opponentRating: Number(oppSide?.rating || 0),
      result,
      termination,
      eco,
      openingName,
      pgn: g.pgn,
      playerAccuracy: isWhite ? g.accuracies?.white : g.accuracies?.black,
      opponentAccuracy: isWhite ? g.accuracies?.black : g.accuracies?.white,
    });
  }
  return out;
}

async function getLichessProfile(username: string, signal?: AbortSignal) {
  const cleanUser = username.trim();
  const profileRes = await fetchWithRetry(
    `https://lichess.org/api/user/${encodeURIComponent(cleanUser)}`,
    { headers: { ...LICHESS_HEADERS, Accept: 'application/json' }, signal }
  );

  if (profileRes.status === 404) {
    throw { status: 404, message: `No se encontró el jugador "${username}" en Lichess.` };
  }
  if (!profileRes.ok) {
    throw { status: 502, message: `Lichess respondió con error (${profileRes.status}). Inténtalo de nuevo.` };
  }

  const profileData: any = await profileRes.json();

  const extractPerf = (key: string) => {
    const p = profileData.perfs?.[key];
    if (!p) return { rating: null };
    return {
      rating: p.rating ?? null,
      games: p.games ?? 0,
    };
  };

  const profile: PlayerProfile = {
    platform: 'lichess',
    username: profileData.username || cleanUser,
    displayName:
      profileData.profile?.firstName || profileData.profile?.lastName
        ? `${profileData.profile?.firstName || ''} ${profileData.profile?.lastName || ''}`.trim()
        : profileData.username || cleanUser,
    title: profileData.title,
    countryCode: profileData.profile?.country,
    profileUrl: profileData.url || `https://lichess.org/@/${cleanUser}`,
    joinedAt: profileData.createdAt ? Math.floor(profileData.createdAt / 1000) : undefined,
    lastOnlineAt: profileData.seenAt ? Math.floor(profileData.seenAt / 1000) : undefined,
    ratings: {
      bullet: extractPerf('bullet'),
      blitz: extractPerf('blitz'),
      rapid: extractPerf('rapid'),
      classical: extractPerf('classical'),
    },
    totals: profileData.count
      ? {
          games: profileData.count.all ?? 0,
          wins: profileData.count.win ?? 0,
          losses: profileData.count.loss ?? 0,
          draws: profileData.count.draw ?? 0,
        }
      : undefined,
  };

  return {
    userId: String(profileData.id || cleanUser),
    profile,
  };
}

function parseLichessGameLine(line: string, userIdLower: string): NormalizedGame | null {
  try {
    const g = JSON.parse(line);
    if (g.variant && g.variant !== 'standard') return null;

    const whiteId = (g.players?.white?.user?.id || g.players?.white?.user?.name || '').toLowerCase();
    const isWhite = whiteId === userIdLower;
    const playerSide = isWhite ? g.players?.white : g.players?.black;
    const oppSide = isWhite ? g.players?.black : g.players?.white;

    let result: GameResult = 'draw';
    if (g.winner) {
      result = (g.winner === 'white' && isWhite) || (g.winner === 'black' && !isWhite) ? 'win' : 'loss';
    }

    const termination = mapLichessTermination(g.status);
    const speed: NormalizedGame['timeClass'] =
      g.speed === 'ultraBullet' || g.speed === 'bullet'
        ? 'bullet'
        : g.speed === 'correspondence'
        ? 'classical'
        : g.speed === 'blitz' || g.speed === 'rapid' || g.speed === 'classical'
        ? g.speed
        : 'blitz';

    const tc = g.clock ? `${g.clock.initial}+${g.clock.increment}` : g.daysPerTurn ? `${g.daysPerTurn}d` : speed;

    return {
      id: g.id,
      url: `https://lichess.org/${g.id}`,
      platform: 'lichess',
      endTime: Math.floor((g.lastMoveAt || g.createdAt || Date.now()) / 1000),
      timeClass: speed,
      timeControl: tc,
      rated: Boolean(g.rated),
      playerColor: isWhite ? 'white' : 'black',
      playerRating: Number(playerSide?.rating || 0),
      opponentName: oppSide?.user?.name || 'Anónimo',
      opponentRating: Number(oppSide?.rating || 0),
      result,
      termination,
      eco: g.opening?.eco || '?',
      openingName: g.opening?.name || 'Apertura estándar',
      pgn: g.pgn || g.moves || '',
      clocks: Array.isArray(g.clocks) ? g.clocks : undefined,
    };
  } catch {
    return null;
  }
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Streaming SSE endpoint supporting unlimited games with real-time progress
  app.get('/api/scout-stream', async (req, res) => {
    const platform = String(req.query.platform || 'chesscom') as Platform;
    const username = String(req.query.username || '').trim();
    const rawLimit = Number(req.query.limit ?? 100);
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : 0; // 0 = all games
    const timeClass = String(req.query.timeClass || 'all');

    if (!username || username.length > 50 || !/^[a-zA-Z0-9_.-]+$/.test(username)) {
      return res.status(400).json({ error: 'Introduce un nombre de usuario válido.' });
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const abortController = new AbortController();
    let closed = false;
    req.on('close', () => {
      closed = true;
      abortController.abort();
    });

    const sendEvent = (payload: unknown) => {
      if (closed) return;
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      if (platform === 'lichess') {
        const { userId, profile } = await getLichessProfile(username, abortController.signal);
        const totalExpected =
          limit > 0
            ? Math.min(limit, profile.totals?.games || limit)
            : profile.totals?.games || 0;

        sendEvent({ type: 'profile', profile, totalExpected });

        const params = new URLSearchParams({
          pgnInJson: 'false',
          opening: 'true',
          clocks: 'true',
          evals: 'false',
          moves: 'true',
        });
        if (limit > 0) {
          params.set('max', String(limit));
        }
        if (timeClass === 'no_bullet') {
          params.set('perfType', 'blitz,rapid,classical');
        } else if (timeClass !== 'all') {
          params.set('perfType', timeClass);
        } else {
          params.set('perfType', 'bullet,blitz,rapid,classical');
        }

        const gamesRes = await fetchWithRetry(
          `https://lichess.org/api/games/user/${encodeURIComponent(userId)}?${params.toString()}`,
          {
            headers: { ...LICHESS_HEADERS, Accept: 'application/x-ndjson' },
            signal: abortController.signal,
          }
        );

        if (!gamesRes.ok || !gamesRes.body) {
          sendEvent({
            type: 'error',
            error: `Error al descargar partidas de Lichess (${gamesRes.status}).`,
          });
          return res.end();
        }

        const reader = gamesRes.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let batch: NormalizedGame[] = [];
        let totalFetched = 0;
        const userIdLower = userId.toLowerCase();

        while (!closed) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) continue;
            const parsed = parseLichessGameLine(trimmed, userIdLower);
            if (
              parsed &&
              !(timeClass === 'no_bullet' && parsed.timeClass === 'bullet') &&
              !(timeClass !== 'all' && timeClass !== 'no_bullet' && parsed.timeClass !== timeClass)
            ) {
              batch.push(parsed);
              totalFetched += 1;
              if (batch.length >= 120) {
                sendEvent({ type: 'games', games: batch, totalFetched, totalExpected });
                batch = [];
              }
            }
          }
        }

        if (buffer.trim() && !closed) {
          const parsed = parseLichessGameLine(buffer.trim(), userIdLower);
          if (
            parsed &&
            !(timeClass === 'no_bullet' && parsed.timeClass === 'bullet') &&
            !(timeClass !== 'all' && timeClass !== 'no_bullet' && parsed.timeClass !== timeClass)
          ) {
            batch.push(parsed);
            totalFetched += 1;
          }
        }

        if (batch.length > 0 && !closed) {
          sendEvent({ type: 'games', games: batch, totalFetched, totalExpected });
        }

        sendEvent({ type: 'done', totalFetched });
        return res.end();
      } else {
        // Chess.com monthly archives streaming with rolling concurrent worker pool
        const { cleanUser, profile, archives } = await getChessComProfileAndArchives(
          username,
          abortController.signal
        );

        sendEvent({
          type: 'profile',
          profile,
          totalArchives: archives.length,
          totalExpected: limit > 0 ? limit : profile.totals?.games || 0,
        });

        let totalFetched = 0;
        let nextArchiveIdx = 0;
        let completedArchives = 0;
        const workerCount = Math.min(6, Math.max(1, archives.length));

        const runWorker = async () => {
          while (!closed) {
            if (limit > 0 && totalFetched >= limit) break;
            const idx = nextArchiveIdx++;
            if (idx >= archives.length) break;

            const archiveUrl = archives[idx];
            let archiveGames: NormalizedGame[] = [];
            try {
              const archiveRes = await fetchWithRetry(archiveUrl, {
                headers: CHESSCOM_HEADERS,
                signal: abortController.signal,
              });
              if (archiveRes.ok) {
                const data: any = await archiveRes.json();
                const rawList: any[] = Array.isArray(data.games) ? [...data.games].reverse() : [];
                archiveGames = normalizeChessComArchiveGames(rawList, cleanUser, timeClass);
              }
            } catch {
              archiveGames = [];
            }

            completedArchives += 1;
            if (closed) break;

            let accepted = archiveGames;
            if (limit > 0) {
              const remaining = limit - totalFetched;
              if (remaining <= 0) break;
              if (accepted.length > remaining) {
                accepted = accepted.slice(0, remaining);
              }
            }

            totalFetched += accepted.length;

            // Emit in bounded slices so SSE frames stay fast and responsive on huge months
            if (accepted.length === 0) {
              sendEvent({
                type: 'games',
                games: [],
                totalFetched,
                archiveIndex: completedArchives,
                totalArchives: archives.length,
              });
            } else {
              for (let off = 0; off < accepted.length && !closed; off += 250) {
                const slice = accepted.slice(off, off + 250);
                sendEvent({
                  type: 'games',
                  games: slice,
                  totalFetched,
                  archiveIndex: completedArchives,
                  totalArchives: archives.length,
                });
              }
            }
          }
        };

        await Promise.all(Array.from({ length: workerCount }, () => runWorker()));

        sendEvent({ type: 'done', totalFetched });
        return res.end();
      }
    } catch (err: any) {
      if (!closed) {
        const message =
          typeof err?.message === 'string'
            ? err.message
            : 'No pudimos conectar con la plataforma de ajedrez. Inténtalo de nuevo.';
        sendEvent({ type: 'error', error: message });
        res.end();
      }
    }
  });

  // Legacy single-request endpoint kept for compatibility
  app.get('/api/scout', async (req, res) => {
    const platform = String(req.query.platform || 'chesscom') as Platform;
    const username = String(req.query.username || '').trim();
    const rawLimit = Number(req.query.limit ?? 100);
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 50000) : 100;
    const timeClass = String(req.query.timeClass || 'all');

    if (!username || username.length > 50 || !/^[a-zA-Z0-9_.-]+$/.test(username)) {
      return res.status(400).json({ error: 'Introduce un nombre de usuario válido.' });
    }

    try {
      if (platform === 'lichess') {
        const { userId, profile } = await getLichessProfile(username);
        const params = new URLSearchParams({
          max: String(limit),
          pgnInJson: 'false',
          opening: 'true',
          clocks: 'true',
          evals: 'false',
          moves: 'true',
          perfType:
            timeClass === 'no_bullet'
              ? 'blitz,rapid,classical'
              : timeClass !== 'all'
              ? timeClass
              : 'bullet,blitz,rapid,classical',
        });
        const gamesRes = await fetchWithRetry(
          `https://lichess.org/api/games/user/${encodeURIComponent(userId)}?${params.toString()}`,
          { headers: { ...LICHESS_HEADERS, Accept: 'application/x-ndjson' } }
        );
        const rawText = await gamesRes.text();
        const userIdLower = userId.toLowerCase();
        const games = rawText
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean)
          .map((l) => parseLichessGameLine(l, userIdLower))
          .filter((g): g is NormalizedGame => {
            if (!g) return false;
            if (timeClass === 'no_bullet') return g.timeClass !== 'bullet';
            if (timeClass !== 'all') return g.timeClass === timeClass;
            return true;
          });
        return res.json({ profile, games, fetchedAt: Date.now(), sourceGameCount: games.length });
      } else {
        const { cleanUser, profile, archives } = await getChessComProfileAndArchives(username);
        const collected: NormalizedGame[] = [];
        for (const archiveUrl of archives) {
          if (collected.length >= limit) break;
          const archiveRes = await fetchWithRetry(archiveUrl, { headers: CHESSCOM_HEADERS });
          if (!archiveRes.ok) continue;
          const data: any = await archiveRes.json();
          const rawList: any[] = Array.isArray(data.games) ? [...data.games].reverse() : [];
          const normalized = normalizeChessComArchiveGames(rawList, cleanUser, timeClass);
          for (const g of normalized) {
            collected.push(g);
            if (collected.length >= limit) break;
          }
        }
        return res.json({
          profile,
          games: collected,
          fetchedAt: Date.now(),
          sourceGameCount: collected.length,
        });
      }
    } catch (err: any) {
      const status = typeof err?.status === 'number' ? err.status : 500;
      const message =
        typeof err?.message === 'string'
          ? err.message
          : 'No pudimos conectar con la plataforma de ajedrez. Inténtalo de nuevo.';
      return res.status(status).json({ error: message });
    }
  });

  app.get('/api/masters', async (req, res) => {
    const fen = String(req.query.fen || '').trim();
    if (!fen) {
      return res.status(400).json({ error: 'FEN requerido' });
    }
    try {
      const url = `https://explorer.lichess.ovh/masters?fen=${encodeURIComponent(fen)}&moves=8`;
      const response = await fetch(url, { headers: LICHESS_HEADERS });
      if (!response.ok) {
        return res.json({ moves: [], opening: null });
      }
      const data: any = await response.json();
      return res.json({
        opening: data.opening || null,
        moves: Array.isArray(data.moves) ? data.moves : [],
      });
    } catch {
      return res.json({ moves: [], opening: null });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`JaqueScout server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
