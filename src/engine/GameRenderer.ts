import { CONFIG } from '../config';
import { Terrain } from './Terrain';
import { TerrainGL } from './TerrainGL';
import { Worm, WormFxEvent, WIZARD_FOOT, WIZARD_HEIGHT } from './Worm';
import { drawWizard, animFrames, drawFx } from './Sprites';
import { GasCloud } from './GasCloud';
import { CameraFx, FloatingTexts, ScreenFlash } from './Juice';
import { computeLightning, drawLightning } from './ForceLightning';
import { Projectile } from './Projectile';
import { ParticleManager } from './Particles';
import { BiomeAtmosphere } from './BiomeAtmosphere';
import { sound } from './SoundEffects';
import { LobbyPlayerInfo, MatchModifiers } from '../net/Protocol';
import { has } from './Mutators';

export const CORPSE_MS = 4000;
export const PORTAL_LIFE = 1500;
export const ZONE_LIFE = 360;
export const ZONE_RADIUS = 58;

export interface Corpse {
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: number;
  color: string;
  born: number;
}

export interface Portal {
  owner: string;
  x: number;
  y: number;
  age: number;
}

export interface GravityZone {
  x: number;
  y: number;
  age: number;
}

/** Read-only view of the game state needed for rendering a frame. */
export interface RenderContext {
  terrain: Terrain;
  particles: ParticleManager;
  worms: Worm[];
  projectiles: Projectile[];
  players: LobbyPlayerInfo[];
  corpses: Corpse[];
  portals: Portal[];
  zones: GravityZone[];
  gasClouds: GasCloud[];
  modifiers: MatchModifiers;
  localId: string;
  frame: number;
  lastTickTime: number;
  finishFocus: { x: number; y: number } | null;
  finishSlowMo: boolean;
  cameraFx: CameraFx;
  texts: FloatingTexts;
  screenFlash: ScreenFlash;
  getLocalWorm(): Worm | undefined;
  teamOf(id: string): number;
  isEnemyOf(caster: Worm): (w: Worm) => boolean;
}

/**
 * Handles the 2D canvas, optional WebGL2 terrain layers, camera tracking,
 * world entities, effects, and off-screen indicators.
 */
export class GameRenderer {
  public readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private glSolid: TerrainGL | null = null;
  private glLiquid: TerrainGL | null = null;
  public smoothActive = false;

  public camX = CONFIG.MAP_WIDTH / 2;
  public camY = CONFIG.MAP_HEIGHT / 2;
  public camZoom = 3.5;
  private baseZoom = 3.5;
  private finishZoom = 1;
  private camFollowing = false;

  private lastRenderTime = 0;
  private lastFxTime = 0;
  private lastCrackle = 0;
  private wormFx: WormFxEvent[] = [];
  private atmosphere = new BiomeAtmosphere();

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.resizeCanvas();
    window.addEventListener('resize', () => this.resizeCanvas());
    this.setSmoothTerrain(GameRenderer.loadSmoothPreference());
  }

  private static loadSmoothPreference(): boolean | null {
    try {
      const v = localStorage.getItem('arcane_worms_smooth');
      return v === null ? null : v === '1';
    } catch {
      return null;
    }
  }

  public get smoothTerrain(): boolean {
    return !!this.glSolid?.ok && !!this.glLiquid?.ok;
  }

  /**
   * Turns the smooth renderer on/off. `null` = automatic: on only with a real GPU.
   * Recreates WebGL contexts cleanly if they were previously lost.
   */
  public setSmoothTerrain(on: boolean | null): boolean {
    const want = on !== false;
    if (want && !this.smoothTerrain) {
      // Dispose stale/lost WebGL contexts before recreating
      this.glSolid?.dispose();
      this.glLiquid?.dispose();
      this.glSolid = TerrainGL.create('solid', on === true);
      this.glLiquid = this.glSolid ? TerrainGL.create('liquid', on === true) : null;
      if (this.glSolid && this.glLiquid) {
        // Layers: [GL background + solids] < [2D wizards & spells] < [GL water & lava]
        this.canvas.before(this.glSolid.canvas);
        this.canvas.after(this.glLiquid.canvas);
      } else {
        this.glSolid?.dispose();
        this.glLiquid?.dispose();
        this.glSolid = this.glLiquid = null;
      }
    }
    const active = want && this.smoothTerrain;
    for (const gl of [this.glSolid, this.glLiquid]) {
      if (gl) gl.canvas.style.display = active ? '' : 'none';
    }
    this.canvas.classList.toggle('over-terrain', active);
    if (on !== null) {
      try {
        localStorage.setItem('arcane_worms_smooth', on ? '1' : '0');
      } catch {
        // storage unavailable
      }
    }
    this.smoothActive = active;
    return active;
  }

  public resetMatchView() {
    this.camFollowing = false;
    this.finishZoom = 1;
    this.camZoom = this.baseZoom;
    this.camX = CONFIG.MAP_WIDTH / 2;
    this.camY = CONFIG.MAP_HEIGHT / 2;
    this.wormFx.length = 0;
  }

  public resizeCanvas() {
    this.canvas.width = window.innerWidth;
    this.canvas.height = window.innerHeight;
    // Show roughly the same slice of the world whatever the screen size
    this.baseZoom = Math.max(this.canvas.width / 560, this.canvas.height / 350);
    this.camZoom = this.baseZoom * this.finishZoom;
  }

  public screenToWorld(screenX: number, screenY: number): { x: number; y: number } {
    return {
      x: (screenX - this.canvas.width / 2) / this.camZoom + this.camX,
      y: (screenY - this.canvas.height / 2) / this.camZoom + this.camY
    };
  }

  public worldToScreen(worldX: number, worldY: number): { x: number; y: number } {
    return {
      x: (worldX - this.camX) * this.camZoom + this.canvas.width / 2,
      y: (worldY - this.camY) * this.camZoom + this.canvas.height / 2
    };
  }

  private renderAlpha(now: number, lastTickTime: number): number {
    return Math.max(0, Math.min(1, (now - lastTickTime) / CONFIG.TICK_MS));
  }

  private updateCamera(rc: RenderContext, now: number, alpha: number) {
    const dt = Math.min(100, now - (this.lastRenderTime || now));
    this.lastRenderTime = now;

    // Smooth dramatic zoom-in on the winning K.O.
    const zoomTarget = rc.finishFocus ? 1.38 : 1;
    this.finishZoom += (zoomTarget - this.finishZoom) * (1 - Math.exp(-dt / 220));
    this.camZoom = this.baseZoom * this.finishZoom;

    if (rc.finishFocus) {
      const k = 1 - Math.exp(-dt / 150);
      this.camX += (rc.finishFocus.x - this.camX) * k;
      this.camY += (rc.finishFocus.y - this.camY) * k;
    } else {
      const target = rc.getLocalWorm();
      if (target && target.isAlive()) {
        // Look a little ahead, where you aim
        const tx = target.prevX + (target.x - target.prevX) * alpha + Math.cos(target.aimAngle) * 22;
        const ty = target.prevY + (target.y - target.prevY) * alpha + Math.sin(target.aimAngle) * 14;
        if (!this.camFollowing) {
          this.camX = tx;
          this.camY = ty;
          this.camFollowing = true;
        } else {
          // Frame-rate independent smoothing
          const k = 1 - Math.exp(-dt / 90);
          this.camX += (tx - this.camX) * k;
          this.camY += (ty - this.camY) * k;
        }
      } else {
        this.camFollowing = false;
      }
    }

    const halfW = this.canvas.width / (2 * this.camZoom);
    const halfH = this.canvas.height / (2 * this.camZoom);
    const W = rc.terrain.width;
    const H = rc.terrain.height;
    this.camX = halfW * 2 >= W ? W / 2 : Math.max(halfW, Math.min(W - halfW, this.camX));
    this.camY = halfH * 2 >= H ? H / 2 : Math.max(halfH, Math.min(H - halfH, this.camY));
  }

  public render(rc: RenderContext, now: number) {
    const ctx = this.ctx;
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    const alpha = this.renderAlpha(now, rc.lastTickTime);
    this.updateCamera(rc, now, alpha);

    const dt = Math.min(100, now - (this.lastFxTime || now));
    this.lastFxTime = now;
    const shake = rc.cameraFx.offset(now, dt);
    const sx = -shake.x;
    const sy = -shake.y;
    if (this.smoothActive && !this.smoothTerrain) {
      // GPU context lost (driver reset…): fall back to the pixel renderer
      for (const gl of [this.glSolid, this.glLiquid]) if (gl) gl.canvas.style.display = 'none';
      this.canvas.classList.remove('over-terrain');
      this.smoothActive = false;
    }
    const smooth = this.smoothActive;
    rc.terrain.flushRender(!smooth);
    const view = { camX: this.camX - sx, camY: this.camY - sy, zoom: this.camZoom, time: rc.frame };

    if (smooth) {
      // GPU layers below (terrain) and above (liquids); this canvas only holds the entities
      this.glSolid!.render(rc.terrain, view, cw, ch);
      this.glLiquid!.render(rc.terrain, view, cw, ch);
      ctx.clearRect(0, 0, cw, ch);
    } else {
      ctx.imageSmoothingEnabled = false;
      ctx.fillStyle = '#0a0a0a';
      ctx.fillRect(0, 0, cw, ch);
    }

    ctx.save();
    ctx.translate(cw / 2, ch / 2);
    ctx.scale(this.camZoom, this.camZoom);
    ctx.translate(-this.camX + sx, -this.camY + sy);

    if (!smooth) rc.terrain.draw(ctx, this.camX - sx, this.camY - sy);
    ctx.imageSmoothingEnabled = true; // painted sprites
    const halfW = cw / (2 * this.camZoom);
    const halfH = ch / (2 * this.camZoom);
    this.atmosphere.draw(
      ctx, rc.terrain.mapType, rc.terrain.width, rc.terrain.height,
      this.camX - sx, this.camY - sy, halfW, halfH, now, dt, rc.finishSlowMo ? 0.25 : 1
    );
    if (rc.modifiers.gameMode === 'koth') this.drawKothZone(ctx, rc);
    this.drawCorpses(ctx, rc.corpses, now);
    this.drawZones(ctx, rc.zones, now);
    this.drawPortals(ctx, rc.portals, now);
    this.drawDecoys(ctx, rc, alpha, now);
    const ghosts = has(rc.modifiers.mutators, 'ghosts');
    const local = rc.getLocalWorm();
    for (const w of rc.worms) {
      const isLocal = w.id === rc.localId;
      const hidden = ghosts && !isLocal && (rc.modifiers.gameMode !== 'teams' || !local || rc.teamOf(w.id) !== rc.teamOf(local.id));
      w.draw(ctx, alpha, isLocal, rc.terrain, now, hidden, this.wormFx);
    }
    for (const c of rc.gasClouds) c.draw(ctx, now);
    this.drawChannels(ctx, rc, now);
    this.spawnWormDust(rc);
    rc.particles.draw(ctx);
    for (const p of rc.projectiles) p.draw(ctx, alpha, now);
    if (!smooth) rc.terrain.drawLiquids(ctx, rc.frame);
    rc.texts.draw(ctx, now);
    ctx.restore();
    rc.screenFlash.draw(ctx, cw, ch, dt);

    this.drawOffScreenIndicators(rc);
  }

  private drawCorpses(ctx: CanvasRenderingContext2D, corpses: Corpse[], now: number) {
    for (const c of corpses) {
      const t = now - c.born;
      const frames = animFrames('die');
      const frame = Math.min(frames - 1, Math.floor(t / 85));
      ctx.globalAlpha = Math.max(0, Math.min(1, (CORPSE_MS - t) / 700));
      drawWizard(ctx, c.color, 'die', frame, c.x, c.y + WIZARD_FOOT, c.facing, WIZARD_HEIGHT);
    }
    ctx.globalAlpha = 1;
  }

  /** Dust kicked up by the wizards: landings, jumps and footsteps */
  private spawnWormDust(rc: RenderContext) {
    for (const e of this.wormFx) {
      const dir = e.up ? 1 : -1; // away from the floor
      const mat = rc.terrain.materialAt(e.x, e.y - dir * 1.5);
      const color = mat === CONFIG.MAT_SAND ? '#d9bf86' : mat === CONFIG.MAT_ICE ? '#dff2ff' : mat === CONFIG.MAT_ROCK ? '#9a98a0' : '#a8927a';
      if (e.type === 'step') {
        rc.particles.spawn(e.x, e.y + dir, (Math.random() - 0.5) * 0.4, dir * 0.15, 'smoke', color, 3 + Math.random() * 2, 18);
        continue;
      }
      const n = e.type === 'land' ? Math.min(10, 3 + Math.round(e.power * 1.5)) : 4;
      for (let i = 0; i < n; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const sp = 0.3 + Math.random() * (e.type === 'land' ? 0.25 * e.power : 0.5);
        rc.particles.spawn(e.x + side * 2, e.y + dir, side * sp, dir * Math.random() * 0.3, 'smoke', color, 4 + Math.random() * 3, 22 + Math.floor(Math.random() * 10));
      }
      if (e.type === 'land' && e.power > 3) {
        for (let i = 0; i < 4; i++) {
          rc.particles.spawn(e.x, e.y + dir, (Math.random() - 0.5) * 2, dir * (0.8 + Math.random()), 'dirt', color, 1, 25);
        }
        if (e.power > 4.5) rc.cameraFx.addTrauma(0.15);
      }
    }
    this.wormFx.length = 0;
  }

  /** Portals: a swirling ring per portal, cyan for the 1st and orange for the 2nd of each caster */
  private drawPortals(ctx: CanvasRenderingContext2D, portals: Portal[], now: number) {
    if (portals.length === 0) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const o of portals) {
      const mine = portals.filter(x => x.owner === o.owner);
      const first = mine[0] === o;
      const linked = mine.length === 2;
      const color = first ? '#4fd8ff' : '#ff9a3c';
      const fade = Math.min(1, (PORTAL_LIFE - o.age) / 90) * Math.min(1, o.age / 10);
      const pulse = 1 + Math.sin(now * 0.006 + o.x) * 0.06;
      drawFx(ctx, 'circle_05', o.x, o.y, 30 * pulse, color, 0.45 * fade);
      drawFx(ctx, 'twirl_01', o.x, o.y, 24 * pulse, color, (linked ? 1 : 0.5) * fade, now * (first ? 0.004 : -0.004));
      drawFx(ctx, 'circle_02', o.x, o.y, 20, '#ffffff', 0.7 * fade);
    }
    ctx.restore();
  }

  /** Gravity anomalies: a slowly turning violet circle */
  private drawZones(ctx: CanvasRenderingContext2D, zones: GravityZone[], now: number) {
    if (zones.length === 0) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const z of zones) {
      const fade = Math.min(1, (ZONE_LIFE - z.age) / 60) * Math.min(1, z.age / 15);
      drawFx(ctx, 'circle_05', z.x, z.y, ZONE_RADIUS * 2.4, '#5b2fa0', 0.35 * fade);
      drawFx(ctx, 'magic_02', z.x, z.y, ZONE_RADIUS * 2.1, '#b07cff', 0.5 * fade, now * 0.0006);
      drawFx(ctx, 'circle_02', z.x, z.y, ZONE_RADIUS * 2.05, '#d9c2ff', 0.45 * fade);
    }
    ctx.restore();
  }

  /** Decoys look exactly like their caster: same robe, same name, same health bar */
  private drawDecoys(ctx: CanvasRenderingContext2D, rc: RenderContext, alpha: number, now: number) {
    for (const p of rc.projectiles) {
      if (!p.alive || !p.weapon.decoy) continue;
      const owner = rc.worms.find(w => w.id === p.ownerId) ?? rc.players.find(o => o.id === p.ownerId);
      const color = owner?.color ?? '#ffffff';
      const name = owner?.name ?? '?';
      const hp = owner instanceof Worm && owner.isAlive() ? owner.health / owner.maxHealth : 1;
      const x = p.prevX + (p.x - p.prevX) * alpha;
      const y = p.prevY + (p.y - p.prevY) * alpha;
      const f = p.vx >= 0 ? 1 : -1;
      const foot = y + WIZARD_FOOT;
      drawWizard(ctx, color, 'run', Math.floor(now / 70 + p.id) % 13, x, foot, f, WIZARD_HEIGHT);
      // Fake spell orb, health bar and name
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      drawFx(ctx, 'circle_05', x + f * 10, y - 5, 10, '#ffd76a', 0.9);
      ctx.restore();
      const barY = foot - WIZARD_HEIGHT - 5;
      ctx.fillStyle = 'rgba(15, 10, 8, 0.75)';
      ctx.fillRect(x - 10.75, barY - 0.75, 21.5, 3.5);
      ctx.fillStyle = hp > 0.5 ? '#2bd461' : hp > 0.25 ? '#ffaa22' : '#ee2b2b';
      ctx.fillRect(x - 10, barY, 20 * hp, 2);
      ctx.font = '600 5.5px "Pixelify Sans", Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.75)';
      ctx.strokeText(name, x, barY - 2);
      ctx.fillStyle = '#ffecb3';
      ctx.fillText(name, x, barY - 2);
    }
  }

  /** Mains Foudroyantes: arcs from every wizard who keeps the button held */
  private drawChannels(ctx: CanvasRenderingContext2D, rc: RenderContext, now: number) {
    let crackling = false;
    for (const w of rc.worms) {
      if (!w.isAlive() || w.channelTimer <= 0) continue;
      drawLightning(ctx, computeLightning(w, rc.worms, rc.terrain, rc.isEnemyOf(w)));
      crackling = true;
    }
    if (crackling && now - this.lastCrackle > 110) {
      this.lastCrackle = now;
      sound.playCrackle();
    }
  }

  private drawKothZone(ctx: CanvasRenderingContext2D, rc: RenderContext) {
    const zx = rc.terrain.width / 2;
    const zy = rc.terrain.height / 2;
    const r = CONFIG.KOTH_ZONE_RADIUS;
    const pulse = 0.5 + 0.5 * Math.sin(rc.frame * 0.05);
    ctx.save();
    ctx.strokeStyle = `rgba(255, 215, 0, ${0.5 + pulse * 0.5})`;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.arc(zx, zy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = `rgba(255, 215, 0, ${0.04 + pulse * 0.06})`;
    ctx.fill();
    ctx.font = '14px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('👑', zx, zy);
    ctx.restore();
  }

  /** Arrows on the screen edge pointing to wizards outside the view. */
  private drawOffScreenIndicators(rc: RenderContext) {
    const ctx = this.ctx;
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    const local = rc.getLocalWorm();
    const margin = 30;
    const size = 12;

    for (const worm of rc.worms) {
      if (!worm.isAlive() || worm === local) continue;
      const { x: sx, y: sy } = this.worldToScreen(worm.x, worm.y);
      const bodyR = worm.radius * this.camZoom + 4;
      if (sx >= bodyR && sx <= cw - bodyR && sy >= bodyR && sy <= ch - bodyR) continue;

      const angle = Math.atan2(sy - ch / 2, sx - cw / 2);
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      let t = Infinity;
      if (Math.abs(cos) > 0.0001) t = Math.min(t, Math.abs((cw / 2 - margin) / cos));
      if (Math.abs(sin) > 0.0001) t = Math.min(t, Math.abs((ch / 2 - margin) / sin));
      const ex = cw / 2 + cos * t;
      const ey = ch / 2 + sin * t;

      ctx.save();
      ctx.translate(ex, ey);
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.moveTo(size, 0);
      ctx.lineTo(-size * 0.6, -size * 0.55);
      ctx.lineTo(-size * 0.6, size * 0.55);
      ctx.closePath();
      ctx.fillStyle = worm.color;
      ctx.globalAlpha = 0.9;
      ctx.fill();
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();

      const label = worm.name;
      const lx = Math.max(50, Math.min(cw - 50, ex - cos * (size + 14)));
      const ly = Math.max(14, Math.min(ch - 10, ey - sin * (size + 14)));
      ctx.save();
      ctx.font = '600 12px "Pixelify Sans", Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(0,0,0,0.7)';
      ctx.fillText(label, lx + 1, ly + 1);
      ctx.fillStyle = worm.color;
      ctx.fillText(label, lx, ly);
      ctx.restore();
    }
  }
}
