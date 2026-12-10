import type { NormalizedGame, Platform } from '../types/chess';

function formatPgnDate(endTimeSec: number): string {
  if (!endTimeSec) return '????.??.??';
  const d = new Date(endTimeSec * 1000);
  if (Number.isNaN(d.getTime())) return '????.??.??';
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}.${m}.${day}`;
}

function escapeHeaderValue(val: string): string {
  return String(val || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function getPgnResultToken(game: NormalizedGame): '1-0' | '0-1' | '1/2-1/2' {
  if (game.result === 'draw') return '1/2-1/2';
  if (game.result === 'win') {
    return game.playerColor === 'white' ? '1-0' : '0-1';
  }
  return game.playerColor === 'white' ? '0-1' : '1-0';
}

export function formatGameAsPgn(game: NormalizedGame, playerUsername: string): string {
  const raw = (game.pgn || '').trim();
  if (raw.startsWith('[')) {
    return raw;
  }

  const whiteName = game.playerColor === 'white' ? playerUsername : game.opponentName;
  const blackName = game.playerColor === 'black' ? playerUsername : game.opponentName;
  const whiteElo = game.playerColor === 'white' ? game.playerRating : game.opponentRating;
  const blackElo = game.playerColor === 'black' ? game.playerRating : game.opponentRating;
  const resultToken = getPgnResultToken(game);
  const platformName = game.platform === 'chesscom' ? 'Chess.com' : 'Lichess';

  const headers: string[] = [
    `[Event "${escapeHeaderValue(`Partida ${platformName} (${game.timeClass})`)}"]`,
    `[Site "${escapeHeaderValue(game.url || platformName)}"]`,
    `[Date "${formatPgnDate(game.endTime)}"]`,
    `[Round "-"]`,
    `[White "${escapeHeaderValue(whiteName)}"]`,
    `[Black "${escapeHeaderValue(blackName)}"]`,
    `[Result "${resultToken}"]`,
    `[WhiteElo "${whiteElo || '?'}"]`,
    `[BlackElo "${blackElo || '?'}"]`,
    `[TimeControl "${escapeHeaderValue(game.timeControl || '-')}"]`,
  ];

  if (game.eco && game.eco !== '?') {
    headers.push(`[ECO "${escapeHeaderValue(game.eco)}"]`);
  }
  if (game.openingName) {
    headers.push(`[Opening "${escapeHeaderValue(game.openingName)}"]`);
  }

  let movetext = raw;
  if (movetext && !/^1\./.test(movetext)) {
    const tokens = movetext.split(/\s+/).filter(Boolean);
    const formatted: string[] = [];
    for (let i = 0; i < tokens.length; i++) {
      if (i % 2 === 0) {
        formatted.push(`${Math.floor(i / 2) + 1}. ${tokens[i]}`);
      } else {
        formatted.push(tokens[i]);
      }
    }
    movetext = formatted.join(' ');
  }
  if (
    movetext &&
    !/\b(1-0|0-1|1\/2-1\/2|\*)\s*$/.test(movetext)
  ) {
    movetext = `${movetext} ${resultToken}`;
  } else if (!movetext) {
    movetext = resultToken;
  }

  return `${headers.join('\n')}\n\n${movetext}`;
}

export function buildOpponentPgnBundle(
  games: NormalizedGame[],
  playerUsername: string
): string {
  if (games.length === 0) return '';
  return games
    .map((g) => formatGameAsPgn(g, playerUsername))
    .filter(Boolean)
    .join('\n\n\n');
}

export function downloadOpponentPgn(
  games: NormalizedGame[],
  playerUsername: string,
  platform?: Platform,
  suffix?: string
): number {
  const bundle = buildOpponentPgnBundle(games, playerUsername);
  if (!bundle) return 0;

  const safeUser = playerUsername
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'oponente';
  const plat = platform || games[0]?.platform || 'ajedrez';
  const cleanSuffix = suffix
    ? `_${suffix.replace(/[^a-zA-Z0-9_-]+/g, '_')}`
    : '';
  const filename = `${safeUser}_${plat}${cleanSuffix}_partidas.pgn`;

  const blob = new Blob([bundle], { type: 'application/x-chess-pgn;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);

  return games.length;
}
