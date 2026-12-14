import { CONFIG } from '../config';
import { Terrain } from './Terrain';
import { Worm, WormInput, EMPTY_INPUT, WormFx, WIZARD_FOOT, FROZEN_ROBE } from './Worm';
import { prepareWizards } from './Sprites';
import { GasCloud } from './GasCloud';
import { has, rulesOf, Rules } from './Mutators';
import { WORLD_ENV } from './Env';
import { CameraFx, FloatingTexts, ScreenFlash, damageColor, hexToRgbString } from './Juice';
import { computeLightning } from './ForceLightning';
import { Projectile, ProjectileWorld } from './Projectile';
import { ParticleManager } from './Particles';
import { sound } from './SoundEffects';
import {
  GameRenderer,
  Corpse,
  Portal,
  GravityZone,
  CORPSE_MS,
  PORTAL_LIFE,
  ZONE_LIFE,
  ZONE_RADIUS
} from './GameRenderer';
import { WeaponDef, WeaponId } from '../weapons/WeaponDef';
import { WEAPON_REGISTRY, DEFAULT_WEAPON, DEFAULT_SECONDARY, PRIMARY_IDS, SECONDARY_IDS, MONEY_KILL, MONEY_DEATH } from '../weapons/WeaponRegistry';
import { NetworkManager } from '../net/NetworkManager';
import {
  NetEvent,
  NetMessage,
  WormNetState,
  ProjectileNetState,
  MatchModifiers,
  DEFAULT_MODIFIERS,
  LobbyPlayerInfo,
  KillCause
} from '../net/Protocol';

export type Role = 'host' | 'client';
export type Phase = 'menu' | 'lobby' | 'playing' | 'over';

export interface MatchResult {
  winnerName: string;
  winnerTeam: number; // -1 when not a team game
  isLocalWinner: boolean;
  standings: Worm[];
}

type StateMessage = Extract<NetMessage, { type: 'STATE' }>;

const HOST_TIMEOUT_MS = 8000;
const RESYNC_RETRY_MS = 3000;
/** Dramatic slow-motion finish duration in 60 Hz ticks (~1.33 s) before showing the victory screen */
const FINISH_TICKS = 80;
const PORTAL_RADIUS = 8;
/** Explosion waiting to happen (powder chain reactions, martyrs) — host only */
interface PendingBlast { x: number; y: number; r: number; damage: number; owner: string; delay: number; color: string }
/** Rising lava: starts after 30 s, rises 4 px every 3 s, stops at 40 % of the map */
const LAVA_START = 1800;
const LAVA_STEP_TICKS = 180;
const LAVA_STEP_PX = 4;
/** Every second, the host sends a fingerprint of its terrain so clients can check they still agree */
const FLUID_CHECK_TICKS = 60;
/** Destroyed crystal pixels per gold coin (a cluster ≈ 100 px ≈ 20 gold) */
const CRYSTAL_PIXELS_PER_GOLD = 5;
const randomSeed = () => Math.floor(Math.random() * 1_000_000) + 1;

/**
 * Game simulation. The host is authoritative: it simulates everything and broadcasts
 * the world state 60×/s. Clients predict their own wizard (with input replay on each
 * host update) and render everything else from the host state.
 */
export class Game implements ProjectileWorld {
  public canvas: HTMLCanvasElement;
  private renderer: GameRenderer;
  public terrain = new Terrain();
  public particles = new ParticleManager();
  public worms: Worm[] = [];
  public projectiles: Projectile[] = [];
  private nextProjectileId = 1;

  public role: Role = 'host';
  public phase: Phase = 'menu';
  public net: NetworkManager;
  public modifiers: MatchModifiers = { ...DEFAULT_MODIFIERS };
  public players: LobbyPlayerInfo[] = [];
  public teamScores: number[] = [0, 0];
  public result: MatchResult | null = null;
  /** Dramatic slow-mo countdown after the winning frag (0 = finished / inactive) */
  private finishTimer = 0;
  private finishFocus: { x: number; y: number } | null = null;

  // Inputs
  public localInput: WormInput = { ...EMPTY_INPUT };
  private remoteInputs = new Map<string, { queue: { seq: number; input: WormInput }[]; last: WormInput; ack: number }>();
  private inputSeq = 0;
  private inputHistory: { seq: number; input: WormInput }[] = [];
  private pendingStates: StateMessage[] = [];
  /** Tick of the flowing materials (lockstep: +1 per host tick, carried by every STATE) */
  private fluidTick = 0;
  /** Client: asked the host for its terrain, waiting for it (retries after RESYNC_RETRY_MS) */
  private resyncAsked = false;
  private resyncAskedAt = 0;
  /** Host: last terrain snapshot sent to each client (rate limit) */
  private resyncSent = new Map<string, number>();
  private lastSizzle = 0;

  // Host → clients event queue
  private pendingEvents: NetEvent[] = [];
  private acidTick = 0;

  // Timing & visual effects
  private lastTickTime = 0;
  private frame = 0;
  // Game feel (local, visual only)
  public readonly cameraFx = new CameraFx();
  private texts = new FloatingTexts();
  private screenFlash = new ScreenFlash();
  /** Health seen at the previous tick, to pop damage / heal numbers */
  private hpTrack = new Map<string, { hp: number; dmg: number; heal: number; first: number; last: number }>();
  private lastLocalMoney = -1;
  /** Fallen wizards playing their death animation (purely visual) */
  private corpses: Corpse[] = [];
  /** Toxic clouds of the Fiole Pestilentielle (host and clients) */
  private gasClouds: GasCloud[] = [];
  /** Curse state seen at the previous tick, to play the transformation effects once */
  private curseSeen = new Map<string, { sheep: boolean; bubble: boolean; drunk: boolean }>();
  private portals: Portal[] = [];
  private zones: GravityZone[] = [];
  private pendingBlasts: PendingBlast[] = [];
  /** Storm mutator: horizontal acceleration (host decides, synced in STATE) */
  public wind = 0;
  private matchTicks = 0;
  private lavaLevel = CONFIG.MAP_HEIGHT;
  /** Combined effect of the active mutators */
  public get rules(): Rules {
    return rulesOf(this.modifiers.mutators);
  }
  public mut(id: Parameters<typeof has>[1]): boolean {
    return has(this.modifiers.mutators, id);
  }

  // UI callbacks
  public onLobbyUpdate?: () => void;
  public onWelcome?: () => void;
  public onMatchStart?: () => void;
  public onMatchOver?: (result: MatchResult) => void;
  public onReturnToLobby?: () => void;
  public onKill?: (killer: string | null, victim: string, cause?: KillCause, killerId?: string, victimId?: string) => void;
  /** The local wizard died (or the match starts): open the grimoire */
  public onLocalDeath?: (worm: Worm) => void;
  /** The connection to the host was lost */
  public onDisconnected?: () => void;

  constructor(canvas: HTMLCanvasElement, net: NetworkManager) {
    this.canvas = canvas;
    this.net = net;
    this.renderer = new GameRenderer(canvas);
    this.setupNetworkCallbacks();
    // Gravity anomalies reverse gravity inside them (for wizards, spells and particles)
    WORLD_ENV.gravityAt = (x, y) => {
      for (const z of this.zones) if ((x - z.x) ** 2 + (y - z.y) ** 2 < ZONE_RADIUS * ZONE_RADIUS) return -0.7;
      return 1;
    };
  }

  // ════════════════════════════════════════════════════════════════════════
  // Graphics & camera facade (delegated to GameRenderer)
  // ════════════════════════════════════════════════════════════════════════

  public get smoothTerrain(): boolean {
    return this.renderer.smoothTerrain;
  }

  public get smoothActive(): boolean {
    return this.renderer.smoothActive;
  }

  public setSmoothTerrain(on: boolean | null): boolean {
    return this.renderer.setSmoothTerrain(on);
  }

  public get camX(): number { return this.renderer.camX; }
  public get camY(): number { return this.renderer.camY; }
  public get camZoom(): number { return this.renderer.camZoom; }

  public resizeCanvas() {
    this.renderer.resizeCanvas();
  }

  public screenToWorld(screenX: number, screenY: number): { x: number; y: number } {
    return this.renderer.screenToWorld(screenX, screenY);
  }

  public worldToScreen(worldX: number, worldY: number): { x: number; y: number } {
    return this.renderer.worldToScreen(worldX, worldY);
  }

  // ════════════════════════════════════════════════════════════════════════
  // Accessors
  // ════════════════════════════════════════════════════════════════════════

  public get localId(): string {
    return this.net.myPeerId;
  }

  public getLocalWorm(): Worm | undefined {
    return this.worms.find(w => w.id === this.localId);
  }

  public isInMatch(): boolean {
    return this.phase === 'playing' || this.phase === 'over';
  }

  public teamOf(id: string): number {
    return this.modifiers.teams[id] ?? 0;
  }

  // ════════════════════════════════════════════════════════════════════════
  // Lobby (host)
  // ════════════════════════════════════════════════════════════════════════

  public openHostLobby(name: string) {
    this.role = 'host';
    this.phase = 'lobby';
    this.modifiers = { ...DEFAULT_MODIFIERS, teams: {}, mapSeed: randomSeed() };
    this.players = [{ id: this.localId, name, color: CONFIG.PLAYER_COLORS[0], isHost: true }];
    this.worms = [];
    this.remoteInputs.clear();
    this.emitLobby();
  }

  public prepareClient() {
    this.role = 'client';
    this.phase = 'lobby';
    this.players = [];
    this.worms = [];
    this.pendingStates = [];
  }

  public setModifiers(partial: Partial<MatchModifiers>) {
    if (this.role !== 'host') return;
    this.modifiers = { ...this.modifiers, ...partial };
    if (this.modifiers.gameMode === 'teams') this.assignMissingTeams();
    this.emitLobby();
  }

  public newMapSeed() {
    this.setModifiers({ mapSeed: randomSeed() });
  }

  public toggleTeam(playerId: string) {
    const teams = { ...this.modifiers.teams, [playerId]: this.teamOf(playerId) === 0 ? 1 : 0 };
    this.setModifiers({ teams });
  }

  private assignMissingTeams() {
    const teams = { ...this.modifiers.teams };
    for (const p of this.players) {
      if (teams[p.id] === undefined) {
        const red = this.players.filter(q => teams[q.id] === 0).length;
        const blue = this.players.filter(q => teams[q.id] === 1).length;
        teams[p.id] = red <= blue ? 0 : 1;
      }
    }
    this.modifiers.teams = teams;
  }

  private emitLobby() {
    if (this.role === 'host') {
      this.net.broadcast({ type: 'LOBBY_UPDATE', players: this.players, modifiers: this.modifiers });
    }
    this.onLobbyUpdate?.();
  }

  // ════════════════════════════════════════════════════════════════════════
  // Match flow
  // ════════════════════════════════════════════════════════════════════════

  public startMatch() {
    if (this.role !== 'host') return;
    if (this.modifiers.gameMode === 'teams') this.assignMissingTeams();
    this.setupMatch();
    this.worms = this.players.map(p => this.createWorm(p));
    this.net.broadcast({ type: 'START_MATCH', players: this.players, modifiers: this.modifiers });
    this.onMatchStart?.();
    this.openLocalShop();
  }

  public rematch() {
    if (this.role !== 'host') return;
    this.modifiers.mapSeed = randomSeed();
    this.startMatch();
  }

  public returnToLobby() {
    if (this.role !== 'host') return;
    this.phase = 'lobby';
    this.finishTimer = 0;
    this.finishFocus = null;
    this.worms = [];
    this.projectiles = [];
    this.modifiers.mapSeed = randomSeed();
    this.net.broadcast({ type: 'RETURN_TO_LOBBY' });
    this.emitLobby();
    this.onReturnToLobby?.();
  }

  public leave() {
    this.phase = 'menu';
    this.finishTimer = 0;
    this.finishFocus = null;
    this.worms = [];
    this.projectiles = [];
    this.players = [];
    this.net.close();
  }

  private setupMatch() {
    const m = this.modifiers;
    this.terrain.generateMap(m.mapSeed, m.mapType, rulesOf(m.mutators).hazards, m.gameMode === 'koth' ? CONFIG.KOTH_ZONE_RADIUS : 0);
    this.portals = [];
    this.zones = [];
    this.pendingBlasts = [];
    this.texts.clear();
    this.cameraFx.reset();
    this.hpTrack.clear();
    this.lastLocalMoney = -1;
    this.wind = 0;
    WORLD_ENV.wind = 0;
    this.matchTicks = 0;
    this.fluidTick = 0;
    this.resyncAsked = false;
    this.resyncAskedAt = 0;
    this.resyncSent.clear();
    this.lavaLevel = this.terrain.height - 11;
    this.particles.clear();
    this.corpses = [];
    this.gasClouds = [];
    this.curseSeen.clear();
    this.projectiles = [];
    this.pendingEvents = [];
    this.pendingStates = [];
    this.inputHistory = [];
    this.remoteInputs.clear();
    this.teamScores = [0, 0];
    this.result = null;
    this.finishTimer = 0;
    this.finishFocus = null;
    this.renderer.resetMatchView();
    this.phase = 'playing';
    // Recolour the wizard sprites while the players are in the grimoire (no hitch at spawn)
    setTimeout(() => prepareWizards([...this.players.map(p => p.color), FROZEN_ROBE]), 50);
  }

  private createWorm(p: LobbyPlayerInfo): Worm {
    const w = new Worm(p.id, p.name, p.color);
    w.applyModifiers(this.modifiers);
    return w;
  }

  private openLocalShop() {
    const local = this.getLocalWorm();
    if (local) this.onLocalDeath?.(local);
  }

  /** The local player confirmed a primary and a secondary spell in the grimoire. */
  public chooseWeapon(weaponId: WeaponId, secondaryId: WeaponId = DEFAULT_SECONDARY) {
    if (this.role === 'host') {
      this.applyWeaponChoice(this.localId, weaponId, secondaryId);
    } else {
      this.net.broadcast({ type: 'SELECT_WEAPON', weaponId, secondaryId });
    }
  }

  /** Host: pay for the two spells (what is affordable) and respawn the wizard. */
  private applyWeaponChoice(wormId: string, weaponId: WeaponId, secondaryId: WeaponId = DEFAULT_SECONDARY) {
    const w = this.worms.find(worm => worm.id === wormId);
    if (!w || w.isAlive() || this.phase !== 'playing') return;
    const pick = (id: WeaponId, slot: 'primary' | 'secondary', fallback: WeaponId): WeaponId => {
      const def = WEAPON_REGISTRY[id];
      if (!def || def.slot !== slot) return fallback;
      if (this.rules.freeSpells) return id;
      if (w.money < def.price) return fallback;
      w.money -= def.price;
      return id;
    };
    w.setWeapon(pick(weaponId, 'primary', DEFAULT_WEAPON));
    w.setWeapon(pick(secondaryId, 'secondary', DEFAULT_SECONDARY));
    const others = this.worms.filter(o => o !== w && o.isAlive());
    const spawn = this.terrain.findSpawnPoint(others);
    w.spawn(spawn.x, spawn.y);
  }

  private endMatch(winner: Worm, winnerTeam: number, koX = winner.x, koY = winner.y) {
    if (this.phase !== 'playing') return;
    this.phase = 'over';
    this.net.broadcast({ type: 'MATCH_OVER', winnerId: winner.id, winnerTeam, koX: Math.round(koX), koY: Math.round(koY) });
    this.beginFinish(winner, winnerTeam, koX, koY);
  }

  private beginFinish(winner: Worm | undefined, winnerTeam: number, koX?: number, koY?: number) {
    const local = this.getLocalWorm();
    const isTeams = winnerTeam >= 0;
    const result: MatchResult = {
      winnerName: isTeams ? `${CONFIG.TEAM_NAMES[winnerTeam]} team` : (winner?.name ?? '?'),
      winnerTeam,
      isLocalWinner: isTeams ? !!local && this.teamOf(local.id) === winnerTeam : !!local && local === winner,
      standings: this.getStandings()
    };
    this.result = result;
    this.finishTimer = FINISH_TICKS;
    this.finishFocus = {
      x: koX ?? winner?.x ?? this.terrain.width / 2,
      y: koY ?? winner?.y ?? this.terrain.height / 2
    };
    this.cameraFx.addTrauma(0.5);
    this.screenFlash.flash(0.35, '255, 220, 140');
  }

  public getStandings(): Worm[] {
    const key = (w: Worm) => (this.modifiers.gameMode === 'koth' ? w.score : w.frags);
    return [...this.worms].sort((a, b) => key(b) - key(a) || a.deaths - b.deaths);
  }

  // ════════════════════════════════════════════════════════════════════════
  // Networking
  // ════════════════════════════════════════════════════════════════════════

  private setupNetworkCallbacks() {
    this.net.onMessageReceived = (msg, fromId) => {
      if (this.role === 'host') this.handleHostMessage(msg, fromId);
      else this.handleClientMessage(msg);
    };

    this.net.onPeerLeft = (peerId) => {
      if (this.role === 'host') {
        this.players = this.players.filter(p => p.id !== peerId);
        this.worms = this.worms.filter(w => w.id !== peerId);
        this.remoteInputs.delete(peerId);
        const teams = { ...this.modifiers.teams };
        delete teams[peerId];
        this.modifiers.teams = teams;
        if (this.phase !== 'menu') this.emitLobby();
      } else if (this.phase !== 'menu') {
        this.phase = 'menu';
        this.onDisconnected?.();
      }
    };
  }

  private handleHostMessage(msg: NetMessage, fromId: string) {
    switch (msg.type) {
      case 'JOIN':
        this.handleJoin(fromId, msg.name);
        break;
      case 'INPUT': {
        if (this.phase !== 'playing') break;
        let entry = this.remoteInputs.get(fromId);
        if (!entry) {
          entry = { queue: [], last: { ...EMPTY_INPUT }, ack: 0 };
          this.remoteInputs.set(fromId, entry);
        }
        if (entry.queue.length >= 16) entry.queue.shift();
        entry.queue.push({ seq: msg.seq, input: msg.input });
        break;
      }
      case 'SELECT_WEAPON':
        this.applyWeaponChoice(fromId, msg.weaponId, msg.secondaryId);
        break;
      case 'RESYNC': {
        // A client's terrain drifted: send it ours (taken between two ticks, after the last STATE)
        if (!this.isInMatch()) break;
        const now = performance.now();
        if (now - (this.resyncSent.get(fromId) ?? -1e9) < 2000) break;
        this.resyncSent.set(fromId, now);
        console.warn(`[fluids] resync requested by ${fromId} at tick ${this.fluidTick}`);
        this.net.sendTo(fromId, { type: 'TERRAIN', terrain: this.terrain.encodeMaterials(), awake: this.terrain.fluids.getAwake(), ft: this.fluidTick });
        break;
      }
    }
  }

  private handleJoin(peerId: string, rawName: string) {
    if (this.phase === 'menu') return;
    let player = this.players.find(p => p.id === peerId);
    const isNew = !player;
    if (!player) {
      if (this.players.length >= CONFIG.MAX_PLAYERS) return;
      const used = new Set(this.players.map(p => p.color));
      const color = CONFIG.PLAYER_COLORS.find(c => !used.has(c)) ?? CONFIG.PLAYER_COLORS[0];
      const name = (rawName || '').trim().slice(0, 16) || `Wizard ${this.players.length + 1}`;
      player = { id: peerId, name, color, isHost: false };
      this.players.push(player);
      if (this.modifiers.gameMode === 'teams') this.assignMissingTeams();
    }

    this.net.sendTo(peerId, { type: 'WELCOME', playerId: peerId, players: this.players, modifiers: this.modifiers });

    // Joining a match in progress (not on the game-over screen): send terrain + active fields
    if (isNew && this.phase === 'playing') {
      this.worms.push(this.createWorm(player));
      this.net.sendTo(peerId, {
        type: 'START_MATCH',
        players: this.players,
        modifiers: this.modifiers,
        terrain: this.terrain.encodeMaterials(),
        awake: this.terrain.fluids.getAwake(),
        ft: this.fluidTick,
        portals: this.portals.map(o => ({ o: o.owner, x: o.x, y: o.y, age: o.age })),
        zones: this.zones.map(z => ({ x: z.x, y: z.y, age: z.age })),
        gas: this.gasClouds.map(c => ({ x: c.x, y: c.y, o: c.ownerId, age: c.age })),
        lavaY: this.lavaLevel
      });
    }
    this.emitLobby();
  }

  private handleClientMessage(msg: NetMessage) {
    switch (msg.type) {
      case 'WELCOME':
        this.players = msg.players;
        this.modifiers = msg.modifiers;
        this.onWelcome?.();
        this.onLobbyUpdate?.();
        break;
      case 'LOBBY_UPDATE':
        this.players = msg.players;
        this.modifiers = msg.modifiers;
        this.onLobbyUpdate?.();
        break;
      case 'START_MATCH':
        this.players = msg.players;
        this.modifiers = msg.modifiers;
        this.setupMatch();
        if (msg.terrain) {
          this.terrain.loadMaterials(new Uint8Array(msg.terrain), msg.awake ? new Uint8Array(msg.awake) : undefined);
          this.fluidTick = msg.ft ?? 0;
        }
        if (msg.portals) this.portals = msg.portals.map(o => ({ owner: o.o, x: o.x, y: o.y, age: o.age }));
        if (msg.zones) this.zones = msg.zones.map(z => ({ x: z.x, y: z.y, age: z.age }));
        if (msg.gas) this.gasClouds = msg.gas.map(c => new GasCloud(c.x, c.y, this.terrain, c.o, c.age));
        if (msg.lavaY !== undefined) this.lavaLevel = msg.lavaY;
        this.worms = this.players.map(p => this.createWorm(p));
        this.onMatchStart?.();
        this.openLocalShop();
        break;
      case 'STATE':
        if (this.isInMatch()) this.pendingStates.push(msg);
        break;
      case 'TERRAIN':
        if (!this.isInMatch()) break;
        // Every STATE up to the snapshot's tick arrived before it (ordered channel)
        this.flushStates();
        this.terrain.loadMaterials(new Uint8Array(msg.terrain), new Uint8Array(msg.awake));
        this.fluidTick = msg.ft;
        this.resyncAsked = false;
        break;
      case 'MATCH_OVER':
        this.flushStates();
        this.phase = 'over';
        this.beginFinish(this.worms.find(w => w.id === msg.winnerId), msg.winnerTeam, msg.koX, msg.koY);
        break;
      case 'RETURN_TO_LOBBY':
        this.phase = 'lobby';
        this.finishTimer = 0;
        this.finishFocus = null;
        this.worms = [];
        this.projectiles = [];
        this.onReturnToLobby?.();
        break;
    }
  }

  private emit(ev: NetEvent) {
    if (this.role === 'host') this.pendingEvents.push(ev);
  }

  // ════════════════════════════════════════════════════════════════════════
  // Simulation tick (60 Hz)
  // ════════════════════════════════════════════════════════════════════════

  public update() {
    if (!this.isInMatch()) return;

    // Dramatic slow-motion finish on the winning frag (0.25× speed for ~1.3 s)
    if (this.phase === 'over') {
      if (this.finishTimer > 0) {
        this.finishTimer--;
        if (this.finishTimer === 0 && this.result) this.onMatchOver?.(this.result);
        if (this.finishTimer % 4 !== 0) return;
      }
      this.lastTickTime = performance.now();
      this.frame++;
      this.updateCorpses();
      this.updateNumbers();
      this.updateFields();
      this.updateGas();
      this.particles.update(this.terrain);
      return;
    }

    this.lastTickTime = performance.now();
    this.frame++;

    if (this.role === 'client') {
      this.updateClient();
    } else if (this.phase === 'playing') {
      this.updateHost();
    }
    // Burning wizards smoke (host and clients)
    if (this.frame % 2 === 0) {
      for (const w of this.worms) {
        if (w.isAlive() && w.burnTimer > 0) {
          this.particles.spawn(w.x + (Math.random() - 0.5) * 8, w.y + (Math.random() - 0.5) * 8,
            (Math.random() - 0.5) * 0.4, -0.6, 'fire', undefined, 6, 16);
        }
      }
    }
    this.updateCorpses();
    this.updateNumbers();
    this.updateFields();
    this.updateGas();
    this.updateChannelShock();
    this.curseEffects();
    this.particles.update(this.terrain);
  }

  private updateClient() {
    // The host streams 60 states/s during a match: a long silence means it is gone
    if (this.phase === 'playing' && performance.now() - this.net.lastPacketTime > HOST_TIMEOUT_MS) {
      this.leave();
      this.onDisconnected?.();
      return;
    }
    this.flushStates();
    if (this.phase !== 'playing') return;

    // Send the input, then predict our own wizard with it
    const seq = ++this.inputSeq;
    const input = { ...this.localInput };
    this.net.broadcast({ type: 'INPUT', seq, input });

    const local = this.getLocalWorm();
    if (local && local.isAlive()) {
      this.inputHistory.push({ seq, input });
      if (this.inputHistory.length > 120) this.inputHistory.shift();
      local.update(input, this.terrain, this.clientFx);
      this.portalStep(local); // predicted; the host does the same
    }
    for (const p of this.projectiles) p.spawnTrail(this.particles);
  }

  private clientFx: WormFx = {
    particles: this.particles,
    onShoot: (w, weapon, angle) => this.castFX(w, weapon, angle),
    playSounds: true
  };

  private updateHost() {
    const mods = this.modifiers;
    this.updateWorldHost();

    // 1. Wizards
    for (const worm of this.worms) {
      let input: WormInput;
      if (worm.id === this.localId) {
        input = this.localInput;
      } else {
        const entry = this.remoteInputs.get(worm.id);
        if (entry) {
          // One input per tick; drop the backlog if the client got far ahead
          if (entry.queue.length > 6) entry.queue.splice(0, entry.queue.length - 2);
          const next = entry.queue.shift();
          if (next) {
            entry.last = next.input;
            entry.ack = next.seq;
          }
          input = entry.last;
        } else {
          input = EMPTY_INPUT;
        }
      }
      worm.update(input, this.terrain, {
        particles: this.particles,
        onShoot: (w, weapon, angle) => this.hostShoot(w, weapon, angle),
        playSounds: worm.id === this.localId
      });
      this.portalStep(worm);

      // Status effects
      if (worm.shieldTimer > 0) worm.shieldTimer--;
      if (worm.burnTimer > 0) {
        if (!worm.isAlive()) {
          worm.burnTimer = 0;
        } else if (--worm.burnTimer % 10 === 0) {
          this.damageWorm(worm, 2, 0, 0, worm.burnBy, true);
        }
      }
    }

    // 2. Environment: acid corrodes, lava burns, water puts fires out (checked 10×/s)
    if (++this.acidTick >= 6) {
      this.acidTick = 0;
      const t = this.terrain;
      for (const w of this.worms) {
        if (!w.isAlive()) continue;
        const fluid = t.fluidAt(w.x, w.y);
        if (fluid === CONFIG.MAT_WATER) {
          w.burnTimer = 0;
        } else if (fluid === CONFIG.MAT_LAVA || t.fluidAt(w.x, w.y + 5) === CONFIG.MAT_LAVA) {
          w.burnTimer = Math.max(w.burnTimer, 120);
          w.burnBy = 'lava';
          this.damageWorm(w, 4, 0, -0.6, 'lava', true);
          continue;
        }
        if (t.isAcid(w.x, w.y) || t.isAcid(w.x, w.y + 6) || t.isAcid(w.x - 3, w.y + 6) || t.isAcid(w.x + 3, w.y + 6) ||
            t.isAcid(w.x - 6, w.y) || t.isAcid(w.x + 6, w.y)) {
          this.particles.spawn(w.x + (Math.random() - 0.5) * 8, w.y + 4, (Math.random() - 0.5) * 0.5, -0.8, 'spark', '#44ff44', 1.5, 15);
          this.damageWorm(w, 3, 0, 0, 'acid', true);
        }
      }
    }

    // 3. Projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.update(this);
      if (p.alive && !p.weapon.portal && !p.attachedTo && p.portalCooldown <= 0 && this.portals.length >= 2) {
        const exit = this.portalExit(p.x, p.y);
        if (exit) {
          this.portalFX(p.x, p.y, exit);
          p.x = p.prevX = exit.x;
          p.y = p.prevY = exit.y;
          p.portalCooldown = 20;
        }
      }
    }
    this.projectiles = this.projectiles.filter(p => p.alive);

    // 4. King of the hill
    if (mods.gameMode === 'koth' && this.phase === 'playing') this.updateKOTH();

    // 5. Flowing materials: one step, after everything that changed the terrain this tick
    this.fluidTick++;
    this.terrain.stepFluids(this.fluidTick);
    this.fluidFx();

    // 6. Broadcast
    this.broadcastState();
  }

  private updateKOTH() {
    const zx = this.terrain.width / 2;
    const zy = this.terrain.height / 2;
    const inZone = this.worms.filter(w => w.isAlive() && Math.hypot(w.x - zx, w.y - zy) <= CONFIG.KOTH_ZONE_RADIUS);
    if (inZone.length !== 1) return; // contested or empty
    const holder = inZone[0];
    holder.score++;
    if (holder.score >= this.modifiers.fragLimit * CONFIG.KOTH_SECONDS_PER_POINT * 60) {
      this.endMatch(holder, -1);
    }
  }

  private hostShoot(worm: Worm, weapon: WeaponDef, angle: number) {
    if (weapon.channel) {
      this.lightningTick(worm, weapon);
      this.castFX(worm, weapon, angle);
      worm.channelCasts++;
      // In Random Spells mode, let lightning channel for a short burst (~1 s) before swapping
      if (worm.channelCasts >= 15) {
        worm.channelCasts = 0;
        this.chaosSwap(worm, weapon);
      }
      return; // the arcs are drawn from the synced "channelling" flag, no event needed
    }
    if (weapon.shieldDuration) {
      worm.shieldTimer = weapon.shieldDuration;
      this.castFX(worm, weapon, angle);
      this.emit({ t: 'shot', id: worm.id, w: weapon.id });
      this.chaosSwap(worm, weapon);
      return;
    }
    const ox = worm.x + Math.cos(angle) * 9;
    const oy = worm.y + Math.sin(angle) * 9;
    const count = weapon.pelletCount ?? 1;
    for (let i = 0; i < count; i++) {
      const a = angle + (Math.random() - 0.5) * weapon.spread;
      const speed = weapon.projectileSpeed * (count > 1 ? 0.9 + Math.random() * 0.2 : 1);
      this.spawnProjectile(worm.id, weapon, ox, oy, Math.cos(a) * speed, Math.sin(a) * speed);
    }
    this.castFX(worm, weapon, angle);
    this.emit({ t: 'shot', id: worm.id, w: weapon.id });
    this.chaosSwap(worm, weapon);
  }

  /** Random Spells: the spell just cast is replaced by a random one of the same kind (the cooldown stays) */
  private chaosSwap(worm: Worm, cast: WeaponDef) {
    if (!this.mut('chaos')) return;
    const ids = cast.slot === 'secondary' ? SECONDARY_IDS : PRIMARY_IDS;
    const next = WEAPON_REGISTRY[ids[Math.floor(Math.random() * ids.length)]];
    if (cast.slot === 'secondary') worm.weapon2 = next;
    else worm.weapon = next;
  }

  // ── ProjectileWorld: small helpers ────────────────────────────────────────

  public isEnemyId(ownerId: string, targetId: string): boolean {
    if (ownerId === targetId) return false;
    if (this.modifiers.gameMode === 'teams') return this.teamOf(ownerId) !== this.teamOf(targetId);
    return true;
  }

  public hurt(w: Worm, dmg: number, ownerId: string) {
    this.damageWorm(w, dmg, 0, 0, ownerId, true);
  }

  public pass(_p: Projectile, to: Worm) {
    sound.playBouncy();
    for (let i = 0; i < 6; i++) {
      this.particles.spawn(to.x, to.y - 14, (Math.random() - 0.5) * 1.5, -Math.random() * 1.5, 'spark', '#ffd27a', 1, 14);
    }
  }

  /** Casting sound + staff sparkle */
  private castFX(worm: Worm, weapon: WeaponDef, angle: number) {
    if (weapon.channel) {
      worm.channelTimer = 6;
      if (worm.id === this.localId) this.cameraFx.addTrauma(0.04);
      return; // crackling sound and arcs are handled while rendering
    }
    sound.playSpellForWeapon(weapon.id);
    worm.onCast();
    if (worm.id === this.localId) {
      // Recoil: the camera jolts backwards, harder for heavy spells
      const k = 1.2 + Math.min(4, weapon.damage / 14);
      this.cameraFx.kick(-Math.cos(angle) * k, -Math.sin(angle) * k);
      if (weapon.damage >= 45) this.cameraFx.addTrauma(0.12);
    }
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const x = worm.x + worm.facing * 1.5 + c * 10;
    const y = worm.y - 5 + s * 10;
    this.particles.spawn(x, y, c * 0.3, s * 0.3, 'flash', weapon.elementColor, 9, 8).sprite = 'magic_05';
    for (let i = 0; i < 4; i++) {
      const a = angle + (Math.random() - 0.5) * 0.9;
      const sp = 1 + Math.random() * 1.5;
      this.particles.spawn(x, y, Math.cos(a) * sp, Math.sin(a) * sp, 'spark', weapon.elementColor, 0.9, 10 + Math.floor(Math.random() * 8));
    }
  }

  // ── ProjectileWorld implementation (host) ────────────────────────────────

  public explode(p: Projectile, directHit: Worm | null) {
    const weapon = p.weapon;
    const x = p.x;
    const y = p.y;
    const q = Math.round;

    // Rempart: builds terrain instead of blasting it
    if (weapon.buildRadius) {
      const keep = this.worms.filter(w => w.isAlive()).flatMap(w => [q(w.x), q(w.y)]);
      this.terrain.addDirt(q(x), q(y), weapon.buildRadius, keep);
      this.emit({ t: 'fill', x: q(x), y: q(y), r: weapon.buildRadius, keep });
      this.particles.spawnExplosionFX(x, y, 8, '#c08040');
      sound.playGrenadeBounce();
      return;
    }

    // Portails Jumeaux: a portal opens just before the impact point
    if (weapon.portal) {
      const sp = Math.hypot(p.vx, p.vy) || 1;
      let px = x - (p.vx / sp) * 6;
      let py = y - (p.vy / sp) * 6;
      for (let k = 0; k < 8 && this.terrain.isSolid(px, py); k++) py -= 2;
      px = q(px);
      py = q(py);
      this.addPortal(p.ownerId, px, py);
      this.emit({ t: 'portal', o: p.ownerId, x: px, y: py });
      return;
    }
    // Anomalie gravitationnelle
    if (weapon.antigravity) {
      this.addZone(q(x), q(y));
      this.emit({ t: 'zone', x: q(x), y: q(y) });
      return;
    }
    // Tornade: dissipates and flings everyone it was carrying
    if (weapon.tornado) {
      for (const w of this.worms) {
        if (!w.isAlive()) continue;
        if (w.id === p.ownerId && p.age < 35) continue;
        if (w.id !== p.ownerId && !this.isEnemyId(p.ownerId, w.id)) continue;
        if (Math.abs(w.x - x) < 18 && w.y - y < 8 && w.y - y > -50) {
          w.vx += (p.vx >= 0 ? 1 : -1) * 2.5;
          w.vy = Math.min(w.vy, -3.5);
        }
      }
      this.explosionFX(x, y - 10, 6, '#dfe9f2');
      this.emit({ t: 'boom', x: q(x), y: q(y - 10), r: 6, c: '#dfe9f2' });
      return;
    }

    const r = weapon.craterRadius * this.rules.explosionScale;
    this.carveCrater(x, y, r, !!weapon.fire, p.ownerId);

    // Translocation: the caster appears where the orb stopped
    if (weapon.teleport) {
      const owner = this.worms.find(w => w.id === p.ownerId && w.isAlive());
      if (owner) {
        const from = { x: owner.x, y: owner.y };
        owner.x = owner.prevX = x;
        owner.y = owner.prevY = y;
        owner.vx = owner.vy = 0;
        owner.rope.release();
        this.teleportFX(from.x, from.y, x, y);
        this.emit({ t: 'tp', x0: q(from.x), y0: q(from.y), x1: q(x), y1: q(y) });
      }
      return;
    }

    // Permutation: the caster and the wizard hit swap places
    if (weapon.swap) {
      const owner = this.worms.find(w => w.id === p.ownerId && w.isAlive());
      const target = directHit ?? this.nearestWizard(x, y, 14, p.ownerId);
      if (owner && target && target !== owner) {
        const a = { x: owner.x, y: owner.y };
        owner.x = owner.prevX = target.x;
        owner.y = owner.prevY = target.y;
        target.x = target.prevX = a.x;
        target.y = target.prevY = a.y;
        for (const w of [owner, target]) {
          w.vx = w.vy = 0;
          w.rope.release();
        }
        this.teleportFX(a.x, a.y, owner.x, owner.y);
        this.emit({ t: 'tp', x0: q(a.x), y0: q(a.y), x1: q(owner.x), y1: q(owner.y) });
      } else {
        this.explosionFX(x, y, 4, weapon.elementColor);
        this.emit({ t: 'boom', x: q(x), y: q(y), r: 4, c: weapon.elementColor });
      }
      return;
    }

    // Curses (sheep, bubble, drunk): enemies hit, or enemies right next to the impact
    if (weapon.status) {
      const candidates = directHit ? [directHit] : this.worms.filter(w => w.isAlive() && Math.hypot(w.x - x, w.y - y) < 20);
      const victims = candidates.filter(w => w.isAlive() && this.isEnemyId(p.ownerId, w.id));
      for (const w of victims) {
        if (weapon.damage > 0) this.damageWorm(w, weapon.damage, 0, -0.5, p.ownerId, true);
        if (w.isAlive()) w.curse(weapon.status, weapon.statusDuration ?? 300);
      }
      this.explosionFX(x, y, 6, weapon.elementColor);
      this.emit({ t: 'boom', x: q(x), y: q(y), r: 6, c: weapon.elementColor });
      return;
    }

    // Fiole Pestilentielle: the toxic cloud
    if (weapon.gasCloud) {
      this.gasClouds.push(new GasCloud(q(x), q(y), this.terrain, p.ownerId));
      this.emit({ t: 'gas', x: q(x), y: q(y), o: p.ownerId });
      sound.playGas();
    }

    this.blast(x, y, r, weapon.damage, p.ownerId, weapon.elementColor, !!weapon.fire, directHit, p);
    this.afterBlast(p, x, y, r);
  }

  /**
   * Carves a crater with exactly the (rounded) values sent to the clients so the terrains
   * stay identical. Breaking crystals pays gold, breaking blasting powder sets it off.
   */
  private carveCrater(x: number, y: number, r: number, fire: boolean, ownerId: string) {
    const q = Math.round;
    const cr = Math.round(r * 10) / 10;
    if (cr <= 0) return;
    const carved = this.terrain.carveCircle(q(x), q(y), cr, fire);
    if (!carved.modified) return;
    this.emit({ t: 'crater', x: q(x), y: q(y), r: cr, ...(fire ? { f: 1 as const } : {}) });
    this.crystalReward(x, y, carved.crystals, ownerId);
    this.ignitePowder(carved.powder, ownerId);
  }

  /** Blasting powder that was hit goes off a moment later (and sets off the powder next to it) */
  private ignitePowder(pts: number[], ownerId: string) {
    const n = pts.length / 2;
    if (n < 4 || this.pendingBlasts.length > 40) return;
    const picks = n < 40 ? [0] : n < 120 ? [0, n - 1] : [0, Math.floor(n / 2), n - 1];
    picks.forEach((i, k) => {
      this.pendingBlasts.push({
        x: pts[i * 2], y: pts[i * 2 + 1], r: Math.min(22, 11 + Math.sqrt(n) * 0.9), damage: 38,
        owner: ownerId, delay: 7 + k * 4 + Math.floor(Math.random() * 5), color: '#ff7a1a'
      });
    });
  }

  /** Delayed explosions (powder chains, martyrs) — host */
  private updatePendingBlasts() {
    for (const b of this.pendingBlasts) b.delay--;
    const ready = this.pendingBlasts.filter(b => b.delay <= 0);
    if (ready.length === 0) return;
    this.pendingBlasts = this.pendingBlasts.filter(b => b.delay > 0);
    for (const b of ready) {
      this.carveCrater(b.x, b.y, b.r, true, b.owner);
      this.blast(b.x, b.y, b.r, b.damage, b.owner, b.color, true, null, null);
    }
  }

  /**
   * Explosion FX + damage with falloff (full damage on a direct hit) + knock-back.
   * Decoys caught in it go off too.
   */
  private blast(x: number, y: number, r: number, damage: number, ownerId: string, color: string, fire: boolean,
    directHit: Worm | null, p: Projectile | null) {
    const q = Math.round;
    this.explosionFX(x, y, r, color, fire);
    this.emit({ t: 'boom', x: q(x), y: q(y), r: q(r), c: color, ...(fire ? { f: 1 as const } : {}) });

    for (const d of this.projectiles) {
      if (d.alive && d.weapon.decoy && d !== p && Math.hypot(d.x - x, d.y - y) < r + 6) d.detonate(this, null);
    }

    const reach = Math.max(r * 1.5, 6);
    const knockScale = Math.min(5, 0.5 + damage / 12);
    for (const w of this.worms) {
      if (!w.isAlive() || (p && w.id === p.reflectedBy)) continue;
      const dx = w.x - x;
      const dy = w.y - y;
      const dist = Math.hypot(dx, dy);
      let falloff: number;
      if (w === directHit) {
        falloff = 1;
      } else {
        falloff = 1 - Math.max(0, dist - w.radius) / reach;
        if (falloff <= 0) continue;
      }
      let kx = 0;
      let ky = -1;
      if (dist > 0.5) {
        kx = dx / dist;
        ky = dy / dist;
      } else if (p) {
        const sp = Math.hypot(p.vx, p.vy) || 1;
        kx = p.vx / sp;
        ky = p.vy / sp;
      }
      const forceHotPotato = !!p?.weapon.hotPotato && w === directHit;
      const dealt = this.damageWorm(w, Math.round(damage * falloff), kx * knockScale * falloff, ky * knockScale * falloff, ownerId, false, forceHotPotato);
      if (p) this.applyHitEffects(p, w, dealt);
    }
  }

  /** Extra effects of some spells once they went off */
  private afterBlast(p: Projectile, x: number, y: number, r: number) {
    const weapon = p.weapon;
    const q = Math.round;

    if (weapon.freezeDuration) {
      const ir = Math.round(r * 3);
      if (this.terrain.freezeWater(q(x), q(y), ir)) this.emit({ t: 'ice', x: q(x), y: q(y), r: ir });
      for (const w of this.worms) {
        if (w.isAlive() && this.isEnemyId(p.ownerId, w.id) && Math.hypot(w.x - x, w.y - y) <= r * 2.5) {
          w.freeze(weapon.freezeDuration);
        }
      }
    }

    // Comète: splits into bouncing star shards
    if (weapon.splitCount && !p.isSubCluster) {
      const shard: WeaponDef = { ...weapon, damage: 20, craterRadius: 12, bounces: 2, splitCount: undefined };
      for (let i = 0; i < weapon.splitCount; i++) {
        const a = (Math.PI * 2 * i) / weapon.splitCount + (Math.random() - 0.5) * 0.4;
        const speed = 2.5 + Math.random() * 3.5;
        this.spawnProjectile(p.ownerId, { ...shard, fuseFrames: 30 + Math.floor(Math.random() * 25) },
          x, y - 2, Math.cos(a) * speed, Math.sin(a) * speed - 1.5, true);
      }
    }

    // Pluie de météores: rocks fall from the ceiling above the beacon
    if (weapon.meteorCount && !p.isSubCluster) {
      const rock: WeaponDef = {
        ...weapon, damage: 32, craterRadius: 14, fuseFrames: 240, gravityScale: 1, meteorCount: undefined
      };
      for (let i = 0; i < weapon.meteorCount; i++) {
        const sx = x + (i - (weapon.meteorCount - 1) / 2) * 14 + (Math.random() - 0.5) * 6;
        let sy = y - 4;
        while (sy > y - 170 && sy > 14 && !this.terrain.isSolid(sx, sy - 1)) sy--;
        this.spawnProjectile(p.ownerId, rock, sx, sy + 2, (Math.random() - 0.5) * 0.4, 0.3 + Math.random() * 1.2, true);
      }
    }
  }

  /** Per-hit effects of the spell that touched a wizard (burning, life steal). */
  private applyHitEffects(p: Projectile, w: Worm, dealt: number) {
    if (dealt <= 0) return;
    const weapon = p.weapon;
    if (weapon.burnDuration && w.id !== p.ownerId) {
      w.burnTimer = Math.max(w.burnTimer, weapon.burnDuration);
      w.burnBy = p.ownerId;
    }
    if (weapon.lifesteal) {
      const caster = this.worms.find(c => c.id === p.ownerId && c.isAlive());
      if (caster && caster !== w) caster.health = Math.min(caster.maxHealth, caster.health + Math.round(dealt * weapon.lifesteal));
    }
  }

  private spawnProjectile(ownerId: string, weapon: WeaponDef, x: number, y: number, vx: number, vy: number, isSubCluster = false) {
    // Ricochets: ordinary spells bounce a few times before exploding
    if (this.mut('ricochet') && !weapon.piercing && !weapon.sticky && !weapon.hopper && !weapon.tornado && !weapon.decoy && !weapon.hotPotato) {
      weapon = { ...weapon, bounces: weapon.bounces + 3 };
    }
    this.projectiles.push(new Projectile({ id: this.nextProjectileId++, ownerId, weapon, x, y, vx, vy, isSubCluster }));
  }

  public pierce(p: Projectile, x0: number, y0: number, x1: number, y1: number) {
    const r = Math.round(p.weapon.craterRadius * this.rules.explosionScale * 10) / 10;
    const fire = !!p.weapon.fire;
    const q = Math.round;
    const carved = this.terrain.carveLine(q(x0), q(y0), q(x1), q(y1), r, fire);
    if (carved.modified) {
      this.emit({ t: 'line', x0: q(x0), y0: q(y0), x1: q(x1), y1: q(y1), r, ...(fire ? { f: 1 as const } : {}) });
      this.crystalReward(x1, y1, carved.crystals, p.ownerId);
      this.ignitePowder(carved.powder, p.ownerId);
    }
  }

  // ── Portals, gravity anomalies, storm and rising lava ─────────────────────

  private addPortal(owner: string, x: number, y: number) {
    const mine = this.portals.filter(o => o.owner === owner);
    if (mine.length >= 2) this.portals.splice(this.portals.indexOf(mine[0]), 1);
    this.portals.push({ owner, x, y, age: 0 });
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      this.particles.spawn(x + Math.cos(a) * 9, y + Math.sin(a) * 9, Math.cos(a) * 0.6, Math.sin(a) * 0.6, 'spark', '#4fd8ff', 1, 20);
    }
    sound.playVortex();
  }

  /** The other end of a linked pair, if (x, y) is inside a portal */
  private portalExit(x: number, y: number): Portal | null {
    for (const a of this.portals) {
      if ((x - a.x) ** 2 + (y - a.y) ** 2 > PORTAL_RADIUS * PORTAL_RADIUS) continue;
      const b = this.portals.find(o => o !== a && o.owner === a.owner);
      if (b) return b;
    }
    return null;
  }

  /** Wizards and spells going through a portal come out of its twin, same speed */
  private portalStep(w: Worm, fx = true) {
    if (!w.isAlive() || w.portalCooldown > 0 || this.portals.length < 2) return;
    const exit = this.portalExit(w.x, w.y);
    if (!exit) return;
    if (fx) this.portalFX(w.x, w.y, exit);
    w.x = w.prevX = exit.x;
    w.y = w.prevY = exit.y;
    w.portalCooldown = 30;
    w.rope.release();
  }

  private portalFX(x: number, y: number, exit: Portal) {
    for (const [px, py] of [[x, y], [exit.x, exit.y]]) {
      for (let i = 0; i < 8; i++) {
        const a = Math.random() * Math.PI * 2;
        this.particles.spawn(px, py, Math.cos(a) * 1.2, Math.sin(a) * 1.2, 'spark', i % 2 ? '#4fd8ff' : '#ff9a3c', 1, 16);
      }
    }
    sound.playDart();
  }

  private addZone(x: number, y: number) {
    this.zones.push({ x, y, age: 0 });
    sound.playVortex();
  }

  /** Common to host and clients: ageing of portals / zones, zone sparkles */
  private updateFields() {
    for (const o of this.portals) o.age++;
    this.portals = this.portals.filter(o => o.age < PORTAL_LIFE);
    for (const z of this.zones) {
      z.age++;
      if (this.frame % 2 === 0) {
        const a = Math.random() * Math.PI * 2;
        const d = Math.random() * ZONE_RADIUS;
        this.particles.spawn(z.x + Math.cos(a) * d, z.y + Math.sin(a) * d, 0, -0.4, 'spark', '#c9a8ff', 0.8, 30);
      }
    }
    this.zones = this.zones.filter(z => z.age < ZONE_LIFE);
  }

  /** Host: storm direction changes, lava rises, delayed explosions go off */
  private updateWorldHost() {
    this.matchTicks++;
    if (this.mut('wind') && this.matchTicks % 900 === 1) {
      this.wind = Math.random() < 0.15 ? 0 : (Math.random() < 0.5 ? -1 : 1) * (0.008 + Math.random() * 0.017);
    }
    WORLD_ENV.wind = this.mut('wind') ? this.wind : 0;
    if (this.mut('risingLava') && this.matchTicks >= LAVA_START && this.matchTicks % LAVA_STEP_TICKS === 0
      && this.lavaLevel > this.terrain.height * 0.4) {
      const water = !this.rules.hazards;
      this.lavaLevel -= LAVA_STEP_PX;
      this.terrain.flood(this.lavaLevel, water);
      this.emit({ t: 'lava', y: this.lavaLevel, ...(water ? { w: 1 as const } : {}) });
    }
    this.updatePendingBlasts();
  }

  /** Breaking mana crystals: sparkles for everyone, gold for the caster (host). */
  private crystalReward(x: number, y: number, crystals: number, ownerId: string) {
    if (crystals <= 0) return;
    for (let i = 0; i < Math.min(24, crystals / 3); i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 0.5 + Math.random() * 2;
      this.particles.spawn(x, y, Math.cos(a) * sp, Math.sin(a) * sp - 1, 'spark', Math.random() < 0.5 ? '#d68cff' : '#ffffff', 2, 35);
    }
    if (this.role !== 'host') return;
    const owner = this.worms.find(w => w.id === ownerId);
    if (owner) owner.money += Math.ceil(crystals / CRYSTAL_PIXELS_PER_GOLD);
  }

  public bounce() {
    sound.playGrenadeBounce();
  }

  public reflect() {
    sound.playBouncy();
  }

  private lastCroak = 0;
  public hop() {
    const now = performance.now();
    if (now - this.lastCroak > 180) {
      this.lastCroak = now;
      sound.playCroak();
    }
  }

  /** Applies match rules (self damage, friendly fire, scale) and returns the damage dealt. */
  private damageWorm(w: Worm, damage: number, kx: number, ky: number, attackerId: string, quiet = false, ignoreFriendlyRules = false): number {
    const mods = this.modifiers;
    const self = attackerId === w.id;
    let dmg = damage;
    if (!ignoreFriendlyRules && self && this.rules.noSelfDamage) dmg = 0;
    const environment = attackerId === 'acid' || attackerId === 'lava';
    if (!ignoreFriendlyRules && !self && !environment && mods.gameMode === 'teams' && this.teamOf(attackerId) === this.teamOf(w.id)) dmg = 0;
    dmg = Math.round(dmg * mods.damageScale);

    w.takeDamage(dmg, kx, ky);
    // Vampirism: the attacker drinks half of the damage
    if (dmg > 0 && !self && this.mut('vampire')) {
      const a = this.worms.find(o => o.id === attackerId && o.isAlive());
      if (a) a.health = Math.min(a.maxHealth, a.health + Math.ceil(dmg / 2));
    }
    if (dmg > 0 && !quiet) {
      const n = Math.max(5, Math.min(32, Math.round(dmg * 0.7)));
      const k = Math.hypot(kx, ky);
      const dx = k > 0.05 ? Math.round((kx / k) * 10) / 10 : 0;
      const dy = k > 0.05 ? Math.round((ky / k) * 10) / 10 : 0;
      this.bloodFX(Math.round(w.x), Math.round(w.y), n, dx, dy);
      this.emit({ t: 'blood', x: Math.round(w.x), y: Math.round(w.y), n, ...(k > 0.05 ? { dx, dy } : {}) });
      sound.playHurt();
    }
    if (!w.isAlive()) this.onWormKilled(w, attackerId);
    return dmg;
  }

  private onWormKilled(victim: Worm, attackerId: string) {
    if (victim.waitingForShop) return;
    victim.health = 0;
    victim.waitingForShop = true;
    victim.deaths++;
    victim.money += MONEY_DEATH;
    victim.rope.release();
    this.addCorpse(victim);
    sound.playDie();
    if (this.mut('martyr')) {
      this.pendingBlasts.push({ x: victim.x, y: victim.y, r: 26, damage: 50, owner: victim.id, delay: 24, color: '#ff4a2a' });
    }

    const killer = this.worms.find(k => k.id === attackerId);
    let cause: KillCause | undefined;
    if (attackerId === 'acid' || attackerId === 'lava') cause = attackerId;
    else if (!killer || killer === victim) cause = 'self';

    const validKill = killer && killer !== victim;
    this.emit({ t: 'kill', killer: validKill ? killer.name : null, victim: victim.name, cause, ...(validKill ? { ki: killer.id } : {}), vi: victim.id });
    this.onKill?.(validKill ? killer.name : null, victim.name, cause, validKill ? killer.id : undefined, victim.id);

    if (validKill) {
      killer.money += MONEY_KILL;
      killer.frags++;
      if (this.modifiers.gameMode === 'ffa' && killer.frags >= this.modifiers.fragLimit) {
        this.endMatch(killer, -1, victim.x, victim.y);
      } else if (this.modifiers.gameMode === 'teams') {
        const team = this.teamOf(killer.id);
        this.teamScores[team]++;
        if (this.teamScores[team] >= this.modifiers.fragLimit) this.endMatch(killer, team, victim.x, victim.y);
      }
    }

    if (victim.id === this.localId && this.phase === 'playing') this.onLocalDeath?.(victim);
  }

  /** Closest living wizard (any team) other than `exceptId` */
  private nearestWizard(x: number, y: number, range: number, exceptId: string): Worm | null {
    let best: Worm | null = null;
    let bestDist = range;
    for (const w of this.worms) {
      if (!w.isAlive() || w.id === exceptId) continue;
      const d = Math.hypot(w.x - x, w.y - y);
      if (d < bestDist) {
        bestDist = d;
        best = w;
      }
    }
    return best;
  }

  private isEnemyOf(caster: Worm) {
    return (w: Worm) => this.isEnemyId(caster.id, w.id);
  }

  /** Updates shockedAt visual timestamps during simulation (host and clients) so rendering stays pure. */
  private updateChannelShock() {
    const now = performance.now();
    for (const w of this.worms) {
      if (!w.isAlive() || w.channelTimer <= 0) continue;
      const shape = computeLightning(w, this.worms, this.terrain, this.isEnemyOf(w));
      for (const h of shape.hits) {
        if (h.worm) h.worm.shockedAt = now;
      }
      if (shape.chain?.to.worm) shape.chain.to.worm.shockedAt = now;
    }
  }

  /**
   * Mains Foudroyantes (host, every few ticks while the button is held): damages and lifts
   * the wizards caught in the arcs. A mirror shield sends the current back to the caster.
   */
  private lightningTick(caster: Worm, weapon: WeaponDef) {
    const shape = computeLightning(caster, this.worms, this.terrain, this.isEnemyOf(caster));
    const struck = shape.hits.filter(h => h.worm).map(h => h.worm!);
    if (shape.chain) struck.push(shape.chain.to.worm!);
    for (const [i, w] of struck.entries()) {
      const dmg = i === struck.length - 1 && shape.chain ? 1 : weapon.damage;
      if (w.shieldTimer > 0) {
        this.damageWorm(caster, dmg, -Math.cos(shape.angle) * 0.3, -0.2, w.id, true);
        continue;
      }
      // Lifted off the ground and held there, shaking, while the current flows
      w.vx *= 0.6;
      this.damageWorm(w, dmg, 0, w.vy > -0.9 ? -0.55 : 0, caster.id, true);
    }
  }

  /** Gas clouds: spread, bubbles, and (host) poison every quarter second */
  private updateGas() {
    if (this.gasClouds.length === 0) return;
    const hostTick = this.role === 'host' && this.frame % 15 === 0;
    for (const c of this.gasClouds) {
      c.update();
      if (this.frame % 4 === 0) {
        const pt = c.randomPoint();
        if (pt) this.particles.spawn(pt.x, pt.y, (Math.random() - 0.5) * 0.2, -0.15, 'glow', '#9be84a', 3 + Math.random() * 2, 40);
      }
      if (!hostTick) continue;
      for (const w of this.worms) {
        if (!w.isAlive() || c.densityAt(w.x, w.y - 3) < 0.25) continue;
        this.damageWorm(w, 3, 0, 0, c.ownerId, true);
        this.particles.spawn(w.x, w.y - 8, (Math.random() - 0.5) * 0.4, -0.4, 'smoke', '#7fc23a', 5, 25);
      }
    }
    this.gasClouds = this.gasClouds.filter(c => c.alive);
  }

  /** Poofs, bleats and pops when a curse starts or ends (host and clients) */
  private curseEffects() {
    for (const w of this.worms) {
      const now = { sheep: w.isAlive() && w.sheepTimer > 0, bubble: w.isAlive() && w.bubbleTimer > 0, drunk: w.isAlive() && w.drunkTimer > 0 };
      const was = this.curseSeen.get(w.id) ?? { sheep: false, bubble: false, drunk: false };
      if (now.sheep !== was.sheep) {
        for (let i = 0; i < 10; i++) {
          const a = Math.random() * Math.PI * 2;
          this.particles.spawn(w.x, w.y - 3, Math.cos(a) * 0.8, Math.sin(a) * 0.8 - 0.3, 'smoke', '#f2e6ff', 7, 30);
        }
        this.particles.spawn(w.x, w.y - 3, 0, 0, 'flash', '#ff7ad9', 22, 10).sprite = 'star_09';
        if (now.sheep) sound.playBleat();
      }
      if (now.bubble && !was.bubble) sound.playBubble();
      if (!now.bubble && was.bubble && w.isAlive()) {
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          this.particles.spawn(w.x + Math.cos(a) * 12, w.y - 4 + Math.sin(a) * 12, Math.cos(a) * 0.6, Math.sin(a) * 0.6, 'spark', '#dff4ff', 1, 16);
        }
        sound.playPop();
      }
      if (now.drunk && !was.drunk) sound.playHiccup();
      this.curseSeen.set(w.id, now);
    }
  }

  /** Spray of blood in the direction of the hit (from the wizard's body, not his feet). */
  private bloodFX(x: number, y: number, n: number, dx: number, dy: number) {
    this.particles.spawnBloodBurst(x + dx * 2, y - 3 + dy * 2, n, dx, dy, 2.2 + Math.min(2, n / 12));
  }

  // ── Corpses ──────────────────────────────────────────────────────────────

  private addCorpse(w: Worm) {
    this.texts.add(w.x, w.y - 40, 'K.O.!', '#ff5a4a', 10, 1300);
    if (w.id === this.localId) this.cameraFx.addTrauma(0.6);
    this.particles.spawnGibs(w.x, w.y - 3);
    this.corpses.push({ x: w.x, y: w.y, vx: w.vx * 0.5, vy: Math.min(0, w.vy), facing: w.facing, color: w.color, born: performance.now() });
    if (this.corpses.length > 12) this.corpses.shift();
  }

  /** The body falls to the ground (simple gravity), then fades away. */
  private updateCorpses() {
    const now = performance.now();
    this.corpses = this.corpses.filter(c => now - c.born < CORPSE_MS);
    for (const c of this.corpses) {
      c.vy = Math.min(c.vy + CONFIG.GRAVITY, CONFIG.MAX_FALL_SPEED);
      c.vx *= 0.9;
      if (!this.terrain.isSolid(c.x + c.vx, c.y)) c.x += c.vx;
      const steps = Math.ceil(Math.abs(c.vy));
      for (let i = 0; i < steps; i++) {
        const dy = c.vy / steps;
        if (this.terrain.isSolid(c.x, c.y + WIZARD_FOOT + dy)) {
          c.vy = 0;
          break;
        }
        c.y += dy;
      }
      if (this.terrain.fluidAt(c.x, c.y)) c.vy *= 0.5;
    }
  }

  private teleportFX(x0: number, y0: number, x1: number, y1: number) {
    for (const [x, y] of [[x0, y0], [x1, y1]]) {
      for (let i = 0; i < 14; i++) {
        const a = Math.random() * Math.PI * 2;
        this.particles.spawn(x, y, Math.cos(a) * 1.5, Math.sin(a) * 1.5, 'spark', '#b48cff', 2, 25);
      }
    }
    sound.playVortex();
  }

  private explosionFX(x: number, y: number, r: number, color?: string, fiery = false) {
    if (r >= 10) {
      this.particles.spawnExplosionFX(x, y, r, color, fiery);
      sound.playExplosion(r);
    } else {
      // Small impact: a little flash and a few embers
      this.particles.spawn(x, y, 0, 0, 'flash', color, 10, 8).sprite = 'star_06';
      for (let i = 0; i < 5; i++) {
        const a = Math.random() * Math.PI * 2;
        this.particles.spawn(x, y, Math.cos(a) * 1.2, Math.sin(a) * 1.2 - 0.5, 'spark', color, 0.8, 14);
      }
      if (r >= 6) sound.playExplosion(r);
    }
    // Camera shake and a flash of light, stronger when it's close to you
    if (r >= 8) {
      const d = Math.hypot(x - this.camX, y - this.camY);
      const near = Math.max(0, 1 - d / 280);
      this.cameraFx.addTrauma(Math.min(0.7, r / 38) * near);
      if (r >= 16 && near > 0.3) {
        this.screenFlash.flash(Math.min(0.32, r / 90) * near, fiery || !color ? '255, 190, 120' : hexToRgbString(color));
      }
    }
  }

  /**
   * Floating numbers: damage (merged while a wizard keeps taking hits), heals, gold.
   * Works the same for host and clients since it only watches the health values.
   */
  private updateNumbers() {
    for (const w of this.worms) {
      let t = this.hpTrack.get(w.id);
      if (!t) {
        t = { hp: w.health, dmg: 0, heal: 0, first: 0, last: 0 };
        this.hpTrack.set(w.id, t);
      }
      const d = w.health - t.hp;
      const wasDead = t.hp <= 0;
      t.hp = w.health;
      if (!w.isAlive() && !wasDead && d < 0) {
        // Final blow: show it now
        t.dmg += -d;
        t.last = this.frame - 100;
      } else if (wasDead) {
        t.dmg = t.heal = 0; // respawn: not a heal
        continue;
      } else if (d < 0) {
        if (t.dmg === 0) t.first = this.frame;
        t.dmg += -d;
        t.last = this.frame;
        if (w.id === this.localId) this.cameraFx.addTrauma(Math.min(0.5, -d / 50));
      } else if (d > 0) {
        if (t.heal === 0) t.first = this.frame;
        t.heal += d;
        t.last = this.frame;
      }
      const quiet = this.frame - t.last > 8;
      const long = this.frame - t.first > 40;
      if (t.dmg > 0 && (quiet || long)) {
        const big = t.dmg >= 45;
        this.texts.add(w.x, w.y - 22, `-${t.dmg}`, damageColor(t.dmg), 6 + Math.min(6, t.dmg / 9), big ? 1100 : 850);
        t.dmg = 0;
        t.first = this.frame;
      }
      if (t.heal > 0 && (quiet || long)) {
        if (t.heal >= 4) this.texts.add(w.x, w.y - 22, `+${t.heal}`, '#5dff8a', 6.5, 900);
        t.heal = 0;
      }
    }
    // Gold earned by the local player
    const me = this.getLocalWorm();
    if (me) {
      if (this.lastLocalMoney >= 0 && me.money > this.lastLocalMoney && me.isAlive()) {
        this.texts.add(me.x, me.y - 30, `+${me.money - this.lastLocalMoney} gold`, '#ffd34d', 6.5, 1100);
      }
      this.lastLocalMoney = me.money;
    }
  }

  private broadcastState() {
    const r1 = (v: number) => Math.round(v * 10) / 10;
    const r2 = (v: number) => Math.round(v * 100) / 100;
    const worms: WormNetState[] = this.worms.map(w => ({
      id: w.id,
      x: r2(w.x),
      y: r2(w.y),
      vx: r2(w.vx),
      vy: r2(w.vy),
      hp: w.health,
      frags: w.frags,
      deaths: w.deaths,
      score: w.score,
      money: w.money,
      aim: r2(w.aimAngle),
      weapon: w.weapon.id,
      w2: w.weapon2.id,
      frozen: w.freezeTimer,
      shield: w.shieldTimer,
      burn: w.burnTimer,
      ...(w.sheepTimer > 0 ? { sh: w.sheepTimer } : {}),
      ...(w.bubbleTimer > 0 ? { bu: w.bubbleTimer } : {}),
      ...(w.drunkTimer > 0 ? { dr: w.drunkTimer } : {}),
      ...(w.channelTimer > 0 ? { ch: 1 as const } : {}),
      ...(w.jumpHold > 0 ? { jh: w.jumpHold } : {}),
      ...(w.coyoteTimer > 0 ? { cy: w.coyoteTimer } : {}),
      ...(w.jumpBuffer > 0 ? { jb: w.jumpBuffer } : {}),
      ...(w.portalCooldown > 0 ? { pc: w.portalCooldown } : {}),
      rope: w.rope.state,
      hx: r1(w.rope.hookX),
      hy: r1(w.rope.hookY),
      ...(w.rope.state === 'flying' ? { hvx: r1(w.rope.hookVx), hvy: r1(w.rope.hookVy) } : {}),
      rl: r1(w.rope.length),
      ack: this.remoteInputs.get(w.id)?.ack ?? 0
    }));

    const projectiles: ProjectileNetState[] = this.projectiles.map(p => {
      const s: ProjectileNetState = { id: p.id, w: p.weapon.id, x: r1(p.x), y: r1(p.y), vx: r1(p.vx), vy: r1(p.vy) };
      if (p.isSubCluster) s.sub = 1;
      if (p.armed) s.armed = 1;
      if (p.weapon.decoy) s.o = p.ownerId;
      if (p.attachedTo) s.at = p.attachedTo;
      if (p.weapon.hotPotato) s.fu = p.fuse;
      return s;
    });

    this.net.broadcast({ type: 'STATE', worms, projectiles, events: this.pendingEvents, teamScores: this.teamScores,
      ...(this.wind !== 0 ? { wind: Math.round(this.wind * 1e4) / 1e4 } : {}),
      ft: this.fluidTick,
      ...(this.fluidTick % FLUID_CHECK_TICKS === 0 ? { th: this.terrain.fluidHash() } : {}) });
    this.pendingEvents = [];
  }

  // ════════════════════════════════════════════════════════════════════════
  // Client: applying the host state
  // ════════════════════════════════════════════════════════════════════════

  private flushStates() {
    if (this.pendingStates.length === 0) return;
    const states = this.pendingStates;
    this.pendingStates = [];
    for (const s of states) {
      for (const ev of s.events) this.applyEvent(ev);
      this.stepFluids(s);
    }
    this.applyWorldState(states[states.length - 1]);
  }

  /**
   * Client: the flowing materials advance exactly like on the host — one step per host tick,
   * after that tick's events. The host's fingerprint tells whether we still agree.
   */
  private stepFluids(s: StateMessage) {
    if (s.ft === undefined) return;
    if (s.ft !== this.fluidTick + 1) this.askResync(`tick ${this.fluidTick} → ${s.ft}`);
    this.fluidTick = s.ft;
    this.terrain.stepFluids(s.ft);
    this.fluidFx();
    if (s.th !== undefined) {
      const mine = this.terrain.fluidHash();
      if (mine !== s.th) this.askResync(`hash ${mine} ≠ ${s.th} at tick ${s.ft}`);
    }
  }

  private askResync(why: string) {
    const now = performance.now();
    if (this.resyncAsked && now - this.resyncAskedAt < RESYNC_RETRY_MS) return;
    this.resyncAsked = true;
    this.resyncAskedAt = now;
    console.warn(`[fluids] terrain out of sync (${why}), asking the host`);
    this.net.broadcast({ type: 'RESYNC' });
  }

  /** Steam, acid fumes, embers where the flowing materials reacted (visual only) */
  private fluidFx() {
    const r = this.terrain.fluids.reactions;
    if (r.length === 0) return;
    let steam = 0;
    const p = this.particles;
    for (let k = 0; k < r.length; k += 3) {
      const x = r[k + 1];
      const y = r[k + 2];
      switch (r[k]) {
        case 0: // lava + water → obsidian
          steam++;
          if (steam <= 12) {
            p.spawn(x, y - 1, (Math.random() - 0.5) * 0.6, -0.4 - Math.random() * 0.5, 'smoke', '#e8eef2', 7 + Math.random() * 5, 50 + Math.random() * 30);
            if (Math.random() < 0.4) p.spawn(x, y, (Math.random() - 0.5) * 1.2, -1 - Math.random(), 'spark', '#ffb060', 1.2, 14);
          }
          break;
        case 1: // acid ate something
          if (Math.random() < 0.6) p.spawn(x, y - 1, (Math.random() - 0.5) * 0.3, -0.35, 'smoke', '#9cff6a', 4, 30);
          break;
        case 2: // lava burns wood
          p.spawn(x, y - 1, (Math.random() - 0.5) * 0.4, -0.7, 'fire', undefined, 5, 18);
          break;
        case 3: // lava melts ice
          if (Math.random() < 0.5) p.spawn(x, y - 1, 0, -0.3, 'smoke', '#dfefff', 5, 30);
          break;
      }
    }
    r.length = 0;
    if (steam > 0) {
      const now = performance.now();
      if (now - this.lastSizzle > 220) {
        this.lastSizzle = now;
        sound.playSizzle(steam);
      }
    }
  }

  private applyEvent(ev: NetEvent) {
    switch (ev.t) {
      case 'crater':
        this.crystalReward(ev.x, ev.y, this.terrain.carveCircle(ev.x, ev.y, ev.r, !!ev.f).crystals, '');
        break;
      case 'line':
        this.crystalReward(ev.x1, ev.y1, this.terrain.carveLine(ev.x0, ev.y0, ev.x1, ev.y1, ev.r, !!ev.f).crystals, '');
        break;
      case 'ice':
        this.terrain.freezeWater(ev.x, ev.y, ev.r);
        break;
      case 'boom':
        this.explosionFX(ev.x, ev.y, ev.r, ev.c, !!ev.f);
        break;
      case 'blood':
        this.bloodFX(ev.x, ev.y, ev.n, ev.dx ?? 0, ev.dy ?? 0);
        sound.playHurt();
        break;
      case 'shot': {
        if (ev.id === this.localId) break; // already played by our own prediction
        const w = this.worms.find(o => o.id === ev.id);
        if (w) this.castFX(w, WEAPON_REGISTRY[ev.w], w.aimAngle);
        break;
      }
      case 'fill':
        this.terrain.addDirt(ev.x, ev.y, ev.r, ev.keep);
        this.particles.spawnExplosionFX(ev.x, ev.y, 8, '#c08040');
        sound.playGrenadeBounce();
        break;
      case 'tp':
        this.teleportFX(ev.x0, ev.y0, ev.x1, ev.y1);
        break;
      case 'gas':
        this.gasClouds.push(new GasCloud(ev.x, ev.y, this.terrain, ev.o));
        sound.playGas();
        break;
      case 'portal':
        this.addPortal(ev.o, ev.x, ev.y);
        break;
      case 'zone':
        this.addZone(ev.x, ev.y);
        break;
      case 'lava':
        this.lavaLevel = ev.y;
        this.terrain.flood(ev.y, !!ev.w);
        break;
      case 'kill':
        this.onKill?.(ev.killer, ev.victim, ev.cause, ev.ki, ev.vi);
        break;
    }
  }

  private applyWorldState(msg: StateMessage) {
    this.teamScores = msg.teamScores;
    this.wind = msg.wind ?? 0;
    WORLD_ENV.wind = this.wind;
    const seen = new Set<string>();

    for (const ws of msg.worms) {
      seen.add(ws.id);
      let worm = this.worms.find(w => w.id === ws.id);
      if (!worm) {
        const info = this.players.find(p => p.id === ws.id);
        worm = this.createWorm(info ?? { id: ws.id, name: '?', color: '#ffffff', isHost: false });
        this.worms.push(worm);
      }

      const wasAlive = worm.isAlive();
      const isLocal = worm.id === this.localId;

      if (wasAlive && ws.hp <= 0) {
        this.addCorpse(worm);
        sound.playDie();
      }

      worm.frags = ws.frags;
      worm.deaths = ws.deaths;
      worm.score = ws.score;
      worm.money = ws.money;
      worm.health = ws.hp;
      worm.shieldTimer = ws.shield;
      worm.burnTimer = ws.burn;
      worm.sheepTimer = ws.sh ?? 0;
      worm.bubbleTimer = ws.bu ?? 0;
      worm.drunkTimer = ws.dr ?? 0;
      worm.jumpHold = ws.jh ?? 0;
      worm.coyoteTimer = ws.cy ?? 0;
      worm.jumpBuffer = ws.jb ?? 0;
      if (!isLocal) worm.channelTimer = ws.ch ? 6 : 0;

      if (ws.hp <= 0) {
        worm.rope.release();
        if (isLocal) {
          this.inputHistory = [];
          if (wasAlive && this.phase === 'playing') {
            worm.waitingForShop = true;
            this.onLocalDeath?.(worm);
          }
        }
        continue;
      }

      const respawned = !wasAlive;
      if (respawned || worm.weapon.id !== ws.weapon) {
        if (!isLocal || respawned) worm.setWeapon(ws.weapon);
        else if (this.mut('chaos')) worm.weapon = WEAPON_REGISTRY[ws.weapon] ?? worm.weapon; // random spells
      }
      if (ws.w2 && (respawned || worm.weapon2.id !== ws.w2)) {
        if (!isLocal || respawned) worm.setWeapon(ws.w2);
        else if (this.mut('chaos')) worm.weapon2 = WEAPON_REGISTRY[ws.w2] ?? worm.weapon2;
      }
      if (respawned) worm.waitingForShop = false;

      if (isLocal && !respawned) {
        this.reconcileLocal(worm, ws);
      } else {
        worm.prevX = respawned ? ws.x : worm.x;
        worm.prevY = respawned ? ws.y : worm.y;
        worm.x = ws.x;
        worm.y = ws.y;
        worm.vx = ws.vx;
        worm.vy = ws.vy;
        worm.freezeTimer = ws.frozen;
        if (!isLocal) {
          worm.aimAngle = ws.aim;
          worm.facing = Math.cos(ws.aim) >= 0 ? 1 : -1;
        }
        worm.rope.syncVisualState(ws.rope);
        worm.rope.hookX = ws.hx;
        worm.rope.hookY = ws.hy;
        worm.rope.hookVx = ws.hvx ?? 0;
        worm.rope.hookVy = ws.hvy ?? 0;
        worm.rope.length = ws.rl;
        worm.portalCooldown = ws.pc ?? 0;
        worm.grounded = false;
      }
    }

    this.worms = this.worms.filter(w => seen.has(w.id));

    // Projectiles (keep the objects to interpolate their motion)
    const existing = new Map(this.projectiles.map(p => [p.id, p]));
    this.projectiles = msg.projectiles.map(ps => {
      let p = existing.get(ps.id);
      if (p) {
        p.prevX = p.x;
        p.prevY = p.y;
        if (p.weapon.hopper && ps.vy < -2 && p.vy > -0.5) this.hop(); // a frog jumped
      } else {
        p = new Projectile({
          id: ps.id, ownerId: '', weapon: WEAPON_REGISTRY[ps.w] ?? WEAPON_REGISTRY[DEFAULT_WEAPON],
          x: ps.x, y: ps.y, vx: ps.vx, vy: ps.vy, isSubCluster: !!ps.sub
        });
      }
      p.x = ps.x;
      p.y = ps.y;
      p.vx = ps.vx;
      p.vy = ps.vy;
      p.armed = !!ps.armed;
      p.attachedTo = ps.at ?? '';
      if (ps.o) p.ownerId = ps.o;
      if (ps.fu !== undefined) p.fuse = ps.fu;
      p.resting = ps.vx === 0 && ps.vy === 0;
      return p;
    });
  }

  /**
   * Client-side prediction: take the authoritative host state for our wizard and replay
   * the inputs the host has not processed yet. No more rubber-banding when moving.
   */
  private reconcileLocal(worm: Worm, ws: WormNetState) {
    const acked = this.inputHistory.find(h => h.seq === ws.ack);
    this.inputHistory = this.inputHistory.filter(h => h.seq > ws.ack);

    const keepPrevX = worm.prevX;
    const keepPrevY = worm.prevY;
    const predictedX = worm.x;
    const predictedY = worm.y;

    worm.x = ws.x;
    worm.y = ws.y;
    worm.vx = ws.vx;
    worm.vy = ws.vy;
    worm.freezeTimer = ws.frozen;
    worm.portalCooldown = ws.pc ?? 0;
    worm.rope.syncVisualState(ws.rope);
    worm.rope.hookX = ws.hx;
    worm.rope.hookY = ws.hy;
    worm.rope.hookVx = ws.hvx ?? 0;
    worm.rope.hookVy = ws.hvy ?? 0;
    worm.rope.length = ws.rl;
    if (acked) {
      worm.setRopeHeld(acked.input.rope);
      worm.setJumpHeld(acked.input.jump);
    }

    for (const h of this.inputHistory) {
      worm.update(h.input, this.terrain, null);
      this.portalStep(worm, false);
    }

    // Small residual errors are smoothed instead of snapped
    const err = Math.hypot(worm.x - predictedX, worm.y - predictedY);
    if (err < 3) {
      worm.x = predictedX + (worm.x - predictedX) * 0.3;
      worm.y = predictedY + (worm.y - predictedY) * 0.3;
    }
    worm.prevX = keepPrevX;
    worm.prevY = keepPrevY;
  }

  // ════════════════════════════════════════════════════════════════════════
  // Rendering (delegated to GameRenderer)
  // ════════════════════════════════════════════════════════════════════════

  public render(now: number) {
    if (!this.isInMatch()) return;
    this.renderer.render({
      terrain: this.terrain,
      particles: this.particles,
      worms: this.worms,
      projectiles: this.projectiles,
      players: this.players,
      corpses: this.corpses,
      portals: this.portals,
      zones: this.zones,
      gasClouds: this.gasClouds,
      modifiers: this.modifiers,
      localId: this.localId,
      frame: this.frame,
      lastTickTime: this.lastTickTime,
      finishFocus: this.finishFocus,
      finishSlowMo: this.finishTimer > 0,
      cameraFx: this.cameraFx,
      texts: this.texts,
      screenFlash: this.screenFlash,
      getLocalWorm: () => this.getLocalWorm(),
      teamOf: (id) => this.teamOf(id),
      isEnemyOf: (caster) => this.isEnemyOf(caster)
    }, now);
  }
}
