import type { NormalizedGame } from '../types/chess';
import type { ParsedGameData } from './chessAnalytics';
import { translateOpeningName } from './ecoNamesEs';

export type GambitKind = 'Gambito' | 'Trampa';

export interface GambitDefinition {
  id: string;
  name: string;
  eco: string;
  kind: GambitKind;
  initiator: 'white' | 'black';
  sequences: string[][];
}

export interface GambitStat {
  id: string;
  name: string;
  eco: string;
  kind: GambitKind;
  initiator: 'white' | 'black';
  games: number;
  wins: number;
  draws: number;
  losses: number;
  scoreRate: number;
  lastPlayedAt: number; // unix seconds
  sampleMoves: string[];
  sampleGameId: string;
}

export interface GambitsByRole {
  usedAsWhite: GambitStat[];
  sufferedAsWhite: GambitStat[];
  usedAsBlack: GambitStat[];
  sufferedAsBlack: GambitStat[];
}

const GAMBIT_CATALOG: GambitDefinition[] = [
  // White-initiated gambits & traps (longest/most specific sequences first)
  {
    id: 'fried-liver',
    name: 'Ataque Fried Liver (Fegatello)',
    eco: 'C57',
    kind: 'Trampa',
    initiator: 'white',
    sequences: [['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng5', 'd5', 'exd5', 'Nxd5', 'Nxf7']],
  },
  {
    id: 'italian-knight-attack',
    name: 'Ataque Caballo Italiano (Ng5)',
    eco: 'C57',
    kind: 'Trampa',
    initiator: 'white',
    sequences: [['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng5']],
  },
  {
    id: 'legal-trap',
    name: 'Trampa de Légal',
    eco: 'C41',
    kind: 'Trampa',
    initiator: 'white',
    sequences: [
      ['e4', 'e5', 'Nf3', 'd6', 'Bc4', 'Bg4', 'Nc3', 'g6', 'Nxe5'],
      ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'd6', 'Nc3', 'Bg4', 'Nxe5'],
    ],
  },
  {
    id: 'jerome-gambit',
    name: 'Gambito Jerome',
    eco: 'C50',
    kind: 'Gambito',
    initiator: 'white',
    sequences: [['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'Bxf7+']],
  },
  {
    id: 'halloween-gambit',
    name: 'Gambito Halloween',
    eco: 'C47',
    kind: 'Gambito',
    initiator: 'white',
    sequences: [['e4', 'e5', 'Nf3', 'Nc6', 'Nc3', 'Nf6', 'Nxe5']],
  },
  {
    id: 'belgrade-gambit',
    name: 'Gambito Belgrado',
    eco: 'C47',
    kind: 'Gambito',
    initiator: 'white',
    sequences: [['e4', 'e5', 'Nf3', 'Nc6', 'Nc3', 'Nf6', 'd4', 'exd4', 'Nd5']],
  },
  {
    id: 'evans-gambit',
    name: 'Gambito Evans',
    eco: 'C51',
    kind: 'Gambito',
    initiator: 'white',
    sequences: [['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'b4']],
  },
  {
    id: 'scotch-gambit',
    name: 'Gambito Escocés',
    eco: 'C44',
    kind: 'Gambito',
    initiator: 'white',
    sequences: [['e4', 'e5', 'Nf3', 'Nc6', 'd4', 'exd4', 'Bc4']],
  },
  {
    id: 'danish-gambit',
    name: 'Gambito Danés',
    eco: 'C21',
    kind: 'Gambito',
    initiator: 'white',
    sequences: [['e4', 'e5', 'd4', 'exd4', 'c3']],
  },
  {
    id: 'urusov-gambit',
    name: 'Gambito Urusov',
    eco: 'C24',
    kind: 'Gambito',
    initiator: 'white',
    sequences: [['e4', 'e5', 'Bc4', 'Nf6', 'd4', 'exd4', 'Nf3']],
  },
  {
    id: 'tennison-gambit',
    name: 'Gambito Tennison',
    eco: 'A06',
    kind: 'Gambito',
    initiator: 'white',
    sequences: [
      ['e4', 'd5', 'Nf3', 'dxe4', 'Ng5'],
      ['Nf3', 'd5', 'e4', 'dxe4', 'Ng5'],
    ],
  },
  {
    id: 'smith-morra',
    name: 'Gambito Smith-Morra',
    eco: 'B21',
    kind: 'Gambito',
    initiator: 'white',
    sequences: [['e4', 'c5', 'd4', 'cxd4', 'c3']],
  },
  {
    id: 'sicilian-wing-gambit',
    name: 'Gambito de Ala (Siciliana)',
    eco: 'B20',
    kind: 'Gambito',
    initiator: 'white',
    sequences: [['e4', 'c5', 'b4']],
  },
  {
    id: 'vienna-gambit',
    name: 'Gambito Vienés',
    eco: 'C25',
    kind: 'Gambito',
    initiator: 'white',
    sequences: [
      ['e4', 'e5', 'Nc3', 'Nf6', 'f4'],
      ['e4', 'e5', 'Nc3', 'Nc6', 'f4'],
    ],
  },
  {
    id: 'kings-gambit',
    name: 'Gambito de Rey',
    eco: 'C30',
    kind: 'Gambito',
    initiator: 'white',
    sequences: [['e4', 'e5', 'f4']],
  },
  {
    id: 'blackmar-diemer',
    name: 'Gambito Blackmar-Diemer',
    eco: 'D00',
    kind: 'Gambito',
    initiator: 'white',
    sequences: [
      ['d4', 'd5', 'e4', 'dxe4', 'Nc3'],
      ['d4', 'Nf6', 'Nc3', 'd5', 'e4'],
    ],
  },
  {
    id: 'staunton-gambit',
    name: 'Gambito Staunton',
    eco: 'A82',
    kind: 'Gambito',
    initiator: 'white',
    sequences: [['d4', 'f5', 'e4']],
  },
  {
    id: 'milner-barry-gambit',
    name: 'Gambito Milner-Barry (Francesa)',
    eco: 'C02',
    kind: 'Gambito',
    initiator: 'white',
    sequences: [['e4', 'e6', 'd4', 'd5', 'e5', 'c5', 'c3', 'Nc6', 'Nf3', 'Qb6', 'Bd3']],
  },
  {
    id: 'queens-gambit',
    name: 'Gambito de Dama',
    eco: 'D06',
    kind: 'Gambito',
    initiator: 'white',
    sequences: [['d4', 'd5', 'c4']],
  },

  // Black-initiated gambits & traps
  {
    id: 'traxler-counterattack',
    name: 'Contraataque Traxler',
    eco: 'C57',
    kind: 'Trampa',
    initiator: 'black',
    sequences: [['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng5', 'Bc5']],
  },
  {
    id: 'blackburne-shilling',
    name: 'Trampa Blackburne-Shilling',
    eco: 'C50',
    kind: 'Trampa',
    initiator: 'black',
    sequences: [['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nd4']],
  },
  {
    id: 'fishing-pole-trap',
    name: 'Trampa Caña de Pescar (Fishing Pole)',
    eco: 'C65',
    kind: 'Trampa',
    initiator: 'black',
    sequences: [['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'Nf6', 'O-O', 'Ng4']],
  },
  {
    id: 'noahs-ark-trap',
    name: 'Trampa Arca de Noé',
    eco: 'C77',
    kind: 'Trampa',
    initiator: 'black',
    sequences: [['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'd6', 'd4', 'b5', 'Bb3', 'Nxd4']],
  },
  {
    id: 'stafford-gambit',
    name: 'Gambito Stafford',
    eco: 'C42',
    kind: 'Gambito',
    initiator: 'black',
    sequences: [['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'Nc6']],
  },
  {
    id: 'rousseau-gambit',
    name: 'Gambito Rousseau',
    eco: 'C50',
    kind: 'Gambito',
    initiator: 'black',
    sequences: [['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'f5']],
  },
  {
    id: 'schliemann-gambit',
    name: 'Gambito Schliemann / Jaenisch',
    eco: 'C63',
    kind: 'Gambito',
    initiator: 'black',
    sequences: [['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'f5']],
  },
  {
    id: 'latvian-gambit',
    name: 'Gambito Letón',
    eco: 'C40',
    kind: 'Gambito',
    initiator: 'black',
    sequences: [['e4', 'e5', 'Nf3', 'f5']],
  },
  {
    id: 'elephant-gambit',
    name: 'Gambito Elefante',
    eco: 'C40',
    kind: 'Gambito',
    initiator: 'black',
    sequences: [['e4', 'e5', 'Nf3', 'd5']],
  },
  {
    id: 'portuguese-gambit',
    name: 'Gambito Portugués (Escandinava)',
    eco: 'B01',
    kind: 'Gambito',
    initiator: 'black',
    sequences: [['e4', 'd5', 'exd5', 'Nf6', 'd4', 'Bg4']],
  },
  {
    id: 'icelandic-gambit',
    name: 'Gambito Islandés (Escandinava)',
    eco: 'B01',
    kind: 'Gambito',
    initiator: 'black',
    sequences: [['e4', 'd5', 'exd5', 'Nf6', 'c4', 'e6']],
  },
  {
    id: 'benko-gambit',
    name: 'Gambito Benko / Volga',
    eco: 'A57',
    kind: 'Gambito',
    initiator: 'black',
    sequences: [['d4', 'Nf6', 'c4', 'c5', 'd5', 'b5']],
  },
  {
    id: 'budapest-gambit',
    name: 'Gambito Budapest',
    eco: 'A51',
    kind: 'Gambito',
    initiator: 'black',
    sequences: [['d4', 'Nf6', 'c4', 'e5']],
  },
  {
    id: 'albin-countergambit',
    name: 'Contragambito Albin',
    eco: 'D08',
    kind: 'Gambito',
    initiator: 'black',
    sequences: [['d4', 'd5', 'c4', 'e5']],
  },
  {
    id: 'lasker-trap',
    name: 'Trampa Lasker (Albin)',
    eco: 'D08',
    kind: 'Trampa',
    initiator: 'black',
    sequences: [['d4', 'd5', 'c4', 'e5', 'dxe5', 'd4', 'e3', 'Bb4+', 'Bd2', 'dxe3']],
  },
  {
    id: 'englund-gambit',
    name: 'Gambito Englund',
    eco: 'A40',
    kind: 'Gambito',
    initiator: 'black',
    sequences: [['d4', 'e5']],
  },
  {
    id: 'from-gambit',
    name: 'Gambito From (vs Bird)',
    eco: 'A02',
    kind: 'Gambito',
    initiator: 'black',
    sequences: [['f4', 'e5']],
  },
];

function matchesPrefix(sans: string[], prefix: string[]): boolean {
  if (sans.length < prefix.length) return false;
  for (let i = 0; i < prefix.length; i++) {
    if (sans[i] !== prefix[i]) return false;
  }
  return true;
}

export function detectGambitsAndTraps(
  games: NormalizedGame[],
  parsedMap: Map<string, ParsedGameData>
): GambitsByRole {
  const buckets: Record<
    keyof GambitsByRole,
    Map<
      string,
      {
        id: string;
        name: string;
        eco: string;
        kind: GambitKind;
        initiator: 'white' | 'black';
        games: number;
        wins: number;
        draws: number;
        losses: number;
        lastPlayedAt: number;
        sampleMoves: string[];
        sampleGameId: string;
      }
    >
  > = {
    usedAsWhite: new Map(),
    sufferedAsWhite: new Map(),
    usedAsBlack: new Map(),
    sufferedAsBlack: new Map(),
  };

  for (const game of games) {
    const parsed = parsedMap.get(game.id);
    const sans = parsed ? parsed.moves.map((m) => m.san) : [];

    let matchedWhite: {
      id: string;
      name: string;
      eco: string;
      kind: GambitKind;
      initiator: 'white';
      moves: string[];
    } | null = null;
    let matchedBlack: {
      id: string;
      name: string;
      eco: string;
      kind: GambitKind;
      initiator: 'black';
      moves: string[];
    } | null = null;

    for (const def of GAMBIT_CATALOG) {
      if (def.initiator === 'white' && matchedWhite) continue;
      if (def.initiator === 'black' && matchedBlack) continue;

      for (const seq of def.sequences) {
        if (matchesPrefix(sans, seq)) {
          if (def.initiator === 'white') {
            matchedWhite = {
              id: def.id,
              name: def.name,
              eco: def.eco,
              kind: def.kind,
              initiator: 'white',
              moves: seq,
            };
          } else {
            matchedBlack = {
              id: def.id,
              name: def.name,
              eco: def.eco,
              kind: def.kind,
              initiator: 'black',
              moves: seq,
            };
          }
          break;
        }
      }
    }

    // Fallback: catch named gambits from opening header if not already matched
    if (!matchedWhite && !matchedBlack && /gambit|trap|trampa/i.test(game.openingName)) {
      const translated = translateOpeningName(game.openingName).split(':')[0].split(',')[0].trim();
      const inferredKind: GambitKind = /trap|trampa/i.test(game.openingName) ? 'Trampa' : 'Gambito';
      const inferredInitiator: 'white' | 'black' =
        /countergambit|contragambito|englund|budapest|albin|stafford|benko|latvian|let[oó]n|elephant|elefante|traxler|rousseau|blackburne/i.test(
          game.openingName
        )
          ? 'black'
          : 'white';
      if (inferredInitiator === 'white') {
        matchedWhite = {
          id: `named-${game.eco}-${translated.toLowerCase()}`,
          name: translated,
          eco: game.eco,
          kind: inferredKind,
          initiator: 'white',
          moves: sans.slice(0, 6),
        };
      } else {
        matchedBlack = {
          id: `named-${game.eco}-${translated.toLowerCase()}`,
          name: translated,
          eco: game.eco,
          kind: inferredKind,
          initiator: 'black',
          moves: sans.slice(0, 6),
        };
      }
    }

    const recordMatch = (
      bucketKey: keyof GambitsByRole,
      item: {
        id: string;
        name: string;
        eco: string;
        kind: GambitKind;
        initiator: 'white' | 'black';
        moves: string[];
      }
    ) => {
      const bucket = buckets[bucketKey];
      let entry = bucket.get(item.id);
      if (!entry) {
        entry = {
          id: item.id,
          name: item.name,
          eco: item.eco,
          kind: item.kind,
          initiator: item.initiator,
          games: 0,
          wins: 0,
          draws: 0,
          losses: 0,
          lastPlayedAt: game.endTime,
          sampleMoves: item.moves,
          sampleGameId: game.id,
        };
        bucket.set(item.id, entry);
      }
      entry.games += 1;
      if (game.endTime > entry.lastPlayedAt) {
        entry.lastPlayedAt = game.endTime;
        entry.sampleGameId = game.id;
      }
      if (game.result === 'win') entry.wins += 1;
      else if (game.result === 'draw') entry.draws += 1;
      else entry.losses += 1;
    };

    if (game.playerColor === 'white') {
      if (matchedWhite) recordMatch('usedAsWhite', matchedWhite);
      if (matchedBlack) recordMatch('sufferedAsWhite', matchedBlack);
    } else {
      if (matchedBlack) recordMatch('usedAsBlack', matchedBlack);
      if (matchedWhite) recordMatch('sufferedAsBlack', matchedWhite);
    }
  }

  const finalize = (map: Map<string, any>): GambitStat[] =>
    Array.from(map.values())
      .map((v) => ({
        ...v,
        scoreRate: v.games > 0 ? ((v.wins + 0.5 * v.draws) / v.games) * 100 : 0,
      }))
      .sort((a, b) => b.games - a.games || b.lastPlayedAt - a.lastPlayedAt);

  return {
    usedAsWhite: finalize(buckets.usedAsWhite),
    sufferedAsWhite: finalize(buckets.sufferedAsWhite),
    usedAsBlack: finalize(buckets.usedAsBlack),
    sufferedAsBlack: finalize(buckets.sufferedAsBlack),
  };
}
