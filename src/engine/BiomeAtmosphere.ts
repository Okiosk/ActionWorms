import { MapType } from './MapGenerator';
import { WORLD_ENV } from './Env';
import { drawFx } from './Sprites';

interface AmbientMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  phase: number;
  speed: number;
  color: string;
  alpha: number;
  glow: boolean;
}

const MOTE_COUNT = 52;

/**
 * Lightweight biome-specific ambient particles (snowflakes, rising volcano embers,
 * forest fireflies, desert dust, cavern crystal sparkles, citadel arcane wisps…).
 * Purely visual and isolated from gameplay ParticleManager capacity.
 */
export class BiomeAtmosphere {
  private motes: AmbientMote[] = [];
  private currentType: MapType | null = null;
  private width = 800;
  private height = 500;

  private init(type: MapType, width: number, height: number) {
    this.currentType = type;
    this.width = width;
    this.height = height;
    this.motes = [];
    for (let i = 0; i < MOTE_COUNT; i++) {
      this.motes.push(this.makeMote(type, Math.random() * width, Math.random() * height));
    }
  }

  private makeMote(type: MapType, x: number, y: number): AmbientMote {
    const phase = Math.random() * Math.PI * 2;
    switch (type) {
      case 'glacier':
        return {
          x, y,
          vx: (Math.random() - 0.5) * 0.14,
          vy: 0.18 + Math.random() * 0.25,
          size: 0.9 + Math.random() * 1.4,
          phase, speed: 0.002 + Math.random() * 0.002,
          color: Math.random() < 0.7 ? '#ffffff' : '#c8ecff',
          alpha: 0.45 + Math.random() * 0.4,
          glow: false
        };
      case 'volcano':
        return {
          x, y,
          vx: (Math.random() - 0.5) * 0.16,
          vy: -(0.18 + Math.random() * 0.34),
          size: 1.0 + Math.random() * 1.6,
          phase, speed: 0.004 + Math.random() * 0.004,
          color: Math.random() < 0.5 ? '#ff7b24' : '#ffd257',
          alpha: 0.55 + Math.random() * 0.35,
          glow: true
        };
      case 'forest':
        return {
          x, y,
          vx: (Math.random() - 0.5) * 0.12,
          vy: (Math.random() - 0.5) * 0.08,
          size: 1.3 + Math.random() * 1.4,
          phase, speed: 0.003 + Math.random() * 0.003,
          color: Math.random() < 0.7 ? '#d8ff6e' : '#7fffa8',
          alpha: 0.65,
          glow: true
        };
      case 'desert':
        return {
          x, y,
          vx: 0.35 + Math.random() * 0.45,
          vy: (Math.random() - 0.5) * 0.08,
          size: 0.8 + Math.random() * 1.1,
          phase, speed: 0.003,
          color: Math.random() < 0.6 ? '#f5cf88' : '#e0a960',
          alpha: 0.3 + Math.random() * 0.3,
          glow: false
        };
      case 'citadel':
        return {
          x, y,
          vx: (Math.random() - 0.5) * 0.1,
          vy: -(0.06 + Math.random() * 0.14),
          size: 1.0 + Math.random() * 1.3,
          phase, speed: 0.003 + Math.random() * 0.003,
          color: Math.random() < 0.5 ? '#c69cff' : '#7fd4ff',
          alpha: 0.45 + Math.random() * 0.35,
          glow: true
        };
      case 'sky':
        return {
          x, y,
          vx: 0.12 + Math.random() * 0.22,
          vy: (Math.random() - 0.5) * 0.05,
          size: 1.2 + Math.random() * 1.6,
          phase, speed: 0.002,
          color: Math.random() < 0.7 ? '#eef5ff' : '#cfe3ff',
          alpha: 0.35 + Math.random() * 0.3,
          glow: false
        };
      case 'mine':
        return {
          x, y,
          vx: (Math.random() - 0.5) * 0.07,
          vy: -0.04 + (Math.random() - 0.5) * 0.06,
          size: 0.8 + Math.random() * 1.1,
          phase, speed: 0.002 + Math.random() * 0.002,
          color: Math.random() < 0.55 ? '#ffca78' : '#bfa88a',
          alpha: 0.32 + Math.random() * 0.3,
          glow: true
        };
      case 'cave':
      default:
        return {
          x, y,
          vx: (Math.random() - 0.5) * 0.06,
          vy: (Math.random() - 0.5) * 0.06,
          size: 0.9 + Math.random() * 1.2,
          phase, speed: 0.0025 + Math.random() * 0.0025,
          color: Math.random() < 0.45 ? '#d89eff' : '#ccb9a0',
          alpha: 0.35 + Math.random() * 0.3,
          glow: Math.random() < 0.45
        };
    }
  }

  public draw(
    ctx: CanvasRenderingContext2D,
    type: MapType,
    width: number,
    height: number,
    camX: number,
    camY: number,
    halfW: number,
    halfH: number,
    now: number,
    dt: number,
    timeScale = 1
  ) {
    if (this.currentType !== type || this.width !== width || this.height !== height) {
      this.init(type, width, height);
    }

    const step = (dt / 16.6667) * timeScale;
    const windPush = WORLD_ENV.wind * 18;
    const minX = camX - halfW - 12;
    const maxX = camX + halfW + 12;
    const minY = camY - halfH - 12;
    const maxY = camY + halfH + 12;

    ctx.save();
    // 1. Non-glowing motes (snow, desert dust, sky wisps)
    for (const m of this.motes) {
      const sway = Math.sin(now * m.speed + m.phase) * 0.12;
      m.x += (m.vx + sway + windPush) * step;
      m.y += (m.vy + Math.cos(now * m.speed * 0.7 + m.phase) * 0.05) * step;
      if (m.x < -8) m.x += width + 16;
      else if (m.x > width + 8) m.x -= width + 16;
      if (m.y < -8) m.y += height + 16;
      else if (m.y > height + 8) m.y -= height + 16;

      if (m.glow || m.x < minX || m.x > maxX || m.y < minY || m.y > maxY) continue;
      const pulse = 0.65 + 0.35 * Math.sin(now * m.speed * 1.4 + m.phase);
      ctx.globalAlpha = m.alpha * pulse;
      ctx.fillStyle = m.color;
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.size * 0.55, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Glowing motes (embers, fireflies, crystal/arcane sparkles)
    ctx.globalCompositeOperation = 'lighter';
    for (const m of this.motes) {
      if (!m.glow || m.x < minX || m.x > maxX || m.y < minY || m.y > maxY) continue;
      const pulse = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(now * m.speed * 1.6 + m.phase));
      drawFx(ctx, 'circle_05', m.x, m.y, m.size * 4.2, m.color, m.alpha * pulse);
    }
    ctx.restore();
  }
}
