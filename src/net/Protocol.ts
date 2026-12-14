import { WeaponId } from '../weapons/WeaponDef';
import { WormInput } from '../engine/Worm';
import { RopeState } from '../engine/NinjaRope';
import { MapType } from '../engine/Terrain';
import { MutatorId } from '../engine/Mutators';

export type { MapType };
export type GameMode = 'ffa' | 'teams' | 'koth';

export interface MatchModifiers {
  gameMode: GameMode;
  mapType: MapType;
  mapSeed: number;          // the lobby preview and the match use the same seed
  fragLimit: number;        // frags (FFA), team kills (Teams) or ×12 s in the zone (KOTH)
  teams: Record<string, number>; // playerId -> team index (0 = rouge, 1 = bleu)
  maxHealth: number;        // 50, 100, 200
  damageScale: number;      // 0.5, 1, 2
  mutators: MutatorId[];    // active mutators (see engine/Mutators.ts)
}

export const DEFAULT_MODIFIERS: MatchModifiers = {
  gameMode: 'ffa',
  mapType: 'cave',
  mapSeed: 123456,
  fragLimit: 10,
  teams: {},
  maxHealth: 100,
  damageScale: 1.0,
  mutators: []
};

export interface LobbyPlayerInfo {
  id: string;
  name: string;
  color: string;
  isHost: boolean;
}

export interface WormNetState {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  hp: number;
  frags: number;
  deaths: number;
  score: number;
  money: number;
  aim: number;
  weapon: WeaponId;   // primary spell
  w2: WeaponId;       // secondary spell
  frozen: number;
  shield: number;
  burn: number;
  sh?: number;  // curses: sheep / bubble / drunk ticks left
  bu?: number;
  dr?: number;
  ch?: 1;       // channelling the Mains Foudroyantes
  jh?: number;  // variable jump: ticks of thrust left while the key is held
  cy?: number;  // coyote time ticks left
  jb?: number;  // jump buffer ticks left
  pc?: number;  // portal cooldown ticks
  rope: RopeState;
  hx: number;
  hy: number;
  hvx?: number; // flying rope hook velocity (for client reconciliation)
  hvy?: number;
  rl: number;   // rope length
  ack: number;  // last input sequence number processed for this player
}

export interface ProjectileNetState {
  id: number;
  w: WeaponId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  sub?: 1;
  armed?: 1;
  o?: string;   // caster (decoys: drawn with his colour and name)
  at?: string;  // hot potato: wizard carrying it
  fu?: number;  // hot potato: ticks before it blows up
}

export type NetEvent =
  | { t: 'crater'; x: number; y: number; r: number; f?: 1 }   // f = fire spell (burns wood)
  | { t: 'line'; x0: number; y0: number; x1: number; y1: number; r: number; f?: 1 }
  | { t: 'ice'; x: number; y: number; r: number }
  | { t: 'boom'; x: number; y: number; r: number; c?: string; f?: 1 }   // f = fire spell (flames)
  | { t: 'blood'; x: number; y: number; n: number; dx?: number; dy?: number }   // (dx, dy) = hit direction
  | { t: 'shot'; id: string; w: WeaponId }
  | { t: 'fill'; x: number; y: number; r: number; keep: number[] }
  | { t: 'tp'; x0: number; y0: number; x1: number; y1: number }
  | { t: 'gas'; x: number; y: number; o: string }   // toxic cloud (o = caster)
  | { t: 'portal'; o: string; x: number; y: number }   // new portal of the caster o
  | { t: 'zone'; x: number; y: number }   // gravity anomaly
  | { t: 'lava'; y: number; w?: 1 }   // rising lava reached y (w = water when hazards are off)
  | { t: 'kill'; killer: string | null; victim: string; cause?: KillCause; ki?: string; vi?: string };

export type KillCause = 'acid' | 'lava' | 'self';

export type NetMessage =
  | { type: 'JOIN'; name: string }
  | { type: 'WELCOME'; playerId: string; players: LobbyPlayerInfo[]; modifiers: MatchModifiers }
  | { type: 'LOBBY_UPDATE'; players: LobbyPlayerInfo[]; modifiers: MatchModifiers }
  | {
      type: 'START_MATCH';
      players: LobbyPlayerInfo[];
      modifiers: MatchModifiers;
      terrain?: Uint8Array; // RLE snapshot, only sent to players joining a match in progress…
      awake?: Uint8Array;   // …with the flowing materials' awake chunks…
      ft?: number;          // …and the tick of the automaton it was taken at
      portals?: { o: string; x: number; y: number; age: number }[];
      zones?: { x: number; y: number; age: number }[];
      gas?: { x: number; y: number; o: string; age: number }[];
      lavaY?: number;
    }
  | { type: 'SELECT_WEAPON'; weaponId: WeaponId; secondaryId?: WeaponId }
  | { type: 'INPUT'; seq: number; input: WormInput }
  | {
      type: 'STATE'; worms: WormNetState[]; projectiles: ProjectileNetState[]; events: NetEvent[]; teamScores: number[]; wind?: number;
      ft: number;   // tick of the flowing materials: the client steps them once, after the events
      th?: number;  // every second: fingerprint of the terrain after that step
    }
  | { type: 'RESYNC' }   // client → host: my terrain differs from yours
  | { type: 'TERRAIN'; terrain: Uint8Array; awake: Uint8Array; ft: number }   // host → client: here is mine
  | { type: 'MATCH_OVER'; winnerId: string; winnerTeam: number; koX?: number; koY?: number }
  | { type: 'RETURN_TO_LOBBY' }
  | { type: 'PING'; time: number }
  | { type: 'PONG'; time: number };

const VALID_TYPES = new Set<NetMessage['type']>([
  'JOIN', 'WELCOME', 'LOBBY_UPDATE', 'START_MATCH', 'SELECT_WEAPON', 'INPUT',
  'STATE', 'RESYNC', 'TERRAIN', 'MATCH_OVER', 'RETURN_TO_LOBBY', 'PING', 'PONG'
]);

/** Runtime guard against malformed or non-object PeerJS payloads. */
export function isNetMessage(data: unknown): data is NetMessage {
  if (typeof data !== 'object' || data === null) return false;
  const type = (data as { type?: unknown }).type;
  return typeof type === 'string' && VALID_TYPES.has(type as NetMessage['type']);
}
