import { CONFIG } from '../config';
import { Terrain } from './Terrain';
import { sound } from './SoundEffects';

export type RopeState = 'idle' | 'flying' | 'attached';

/**
 * Arcane tether (ninja rope). This class only handles the hook (flight, latch, length).
 * The pendulum constraint on the wizard is applied in Worm.resolvePhysics so that
 * the wizard is always moved with collision detection.
 */
export class NinjaRope {
  public state: RopeState = 'idle';
  public hookX: number = 0;
  public hookY: number = 0;
  public hookVx: number = 0;
  public hookVy: number = 0;
  public length: number = 0;
  public maxLength: number = CONFIG.ROPE_MAX_LENGTH;
  /** Visual timestamps (ms) for elastic launch wave and latch twang */
  private shootTime: number = 0;
  private latchTime: number = 0;

  public setReach(reach: 'normal' | 'infinite') {
    this.maxLength = reach === 'infinite' ? 99999 : CONFIG.ROPE_MAX_LENGTH;
  }

  public shoot(originX: number, originY: number, angle: number, playSound: boolean) {
    this.state = 'flying';
    this.hookX = originX;
    this.hookY = originY;
    this.hookVx = Math.cos(angle) * CONFIG.ROPE_HOOK_SPEED;
    this.hookVy = Math.sin(angle) * CONFIG.ROPE_HOOK_SPEED;
    this.length = 0;
    this.shootTime = performance.now();
    if (playSound) sound.playRopeShoot();
  }

  /** Called by client sync when a remote wizard's rope changes state */
  public syncVisualState(next: RopeState) {
    if (next !== this.state) {
      const now = performance.now();
      if (next === 'flying') this.shootTime = now;
      else if (next === 'attached') this.latchTime = now;
    }
    this.state = next;
  }

  public release() {
    this.state = 'idle';
    this.hookVx = 0;
    this.hookVy = 0;
  }

  public isAttached(): boolean {
    return this.state === 'attached';
  }

  /** Returns true on the tick the hook latches onto terrain. */
  public update(wormX: number, wormY: number, terrain: Terrain, reelIn: boolean, reelOut: boolean, playSound: boolean): boolean {
    if (this.state === 'idle') return false;

    if (this.state === 'flying') {
      // 2 px sub-steps so thin walls are never skipped
      const steps = Math.ceil(CONFIG.ROPE_HOOK_SPEED / 2);
      for (let s = 0; s < steps; s++) {
        this.hookX += this.hookVx / steps;
        this.hookY += this.hookVy / steps;

        const dist = Math.hypot(this.hookX - wormX, this.hookY - wormY);
        if (dist > this.maxLength || !terrain.isInBounds(this.hookX, this.hookY)) {
          this.release();
          return false;
        }
        if (terrain.isSolid(this.hookX, this.hookY)) {
          this.state = 'attached';
          this.latchTime = performance.now();
          this.length = Math.max(CONFIG.ROPE_MIN_LENGTH, dist);
          if (playSound) sound.playRopeLatch();
          return true;
        }
      }
      return false;
    }

    // Attached: the anchor was blown away → detach
    if (!terrain.isSolid(this.hookX, this.hookY)) {
      this.release();
      return false;
    }

    const dist = Math.hypot(wormX - this.hookX, wormY - this.hookY);
    if (reelIn) {
      // Never let the length get far below the real distance (e.g. when blocked by a wall),
      // otherwise the wizard gets yanked violently once free.
      this.length = Math.max(CONFIG.ROPE_MIN_LENGTH, Math.min(this.length, dist + 2) - CONFIG.ROPE_REEL_SPEED);
    } else if (reelOut) {
      this.length = Math.min(this.maxLength, this.length + CONFIG.ROPE_REEL_SPEED * 1.1);
    }
    return false;
  }

  /** Draws the arcane tether with a flying wave and a short elastic twang on latch. */
  public draw(ctx: CanvasRenderingContext2D, wormX: number, wormY: number, now: number) {
    if (this.state === 'idle') return;

    ctx.save();
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.009);
    const attached = this.state === 'attached';
    const dx = this.hookX - wormX;
    const dy = this.hookY - wormY;
    const dist = Math.hypot(dx, dy);
    const nx = dist > 0.01 ? -dy / dist : 0;
    const ny = dist > 0.01 ? dx / dist : 0;

    // Elastic curve: rippling wave while flying, damped guitar-string twang right after latching
    const sinceLatch = now - this.latchTime;
    const twang = attached
      ? (sinceLatch >= 0 && sinceLatch < 220 ? Math.sin(sinceLatch * 0.065) * Math.exp(-sinceLatch / 65) * Math.min(4, dist * 0.05) : 0)
      : Math.min(3.2, dist * 0.06);
    const wavePhase = (now - this.shootTime) * 0.035;

    const tracePath = () => {
      ctx.beginPath();
      ctx.moveTo(wormX, wormY);
      if (Math.abs(twang) < 0.08 || dist < 6) {
        ctx.lineTo(this.hookX, this.hookY);
      } else {
        const segs = attached ? 10 : 12;
        for (let i = 1; i < segs; i++) {
          const t = i / segs;
          const env = Math.sin(t * Math.PI);
          const off = attached
            ? env * twang
            : env * twang * Math.sin(t * Math.PI * 3 - wavePhase);
          ctx.lineTo(wormX + dx * t + nx * off, wormY + dy * t + ny * off);
        }
        ctx.lineTo(this.hookX, this.hookY);
      }
    };

    ctx.shadowBlur = 8;
    ctx.shadowColor = attached ? '#55ddff' : '#aa77ff';

    ctx.strokeStyle = attached ? `rgba(60, 200, 255, ${0.7 + pulse * 0.3})` : 'rgba(180, 100, 255, 0.8)';
    ctx.lineWidth = 2.2;
    tracePath();
    ctx.stroke();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.0;
    ctx.stroke();

    if (attached) {
      const flash = sinceLatch >= 0 && sinceLatch < 140 ? 1 - sinceLatch / 140 : 0;
      const runeSize = 3.5 + pulse * 1.5 + flash * 3;
      ctx.fillStyle = '#ffdd44';
      ctx.shadowColor = '#ffaa00';
      ctx.shadowBlur = 10 + flash * 8;
      ctx.beginPath();
      ctx.moveTo(this.hookX, this.hookY - runeSize);
      ctx.lineTo(this.hookX + runeSize * 0.7, this.hookY);
      ctx.lineTo(this.hookX, this.hookY + runeSize);
      ctx.lineTo(this.hookX - runeSize * 0.7, this.hookY);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(this.hookX, this.hookY, 1.5 + flash * 1.2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = '#cc88ff';
      ctx.beginPath();
      ctx.arc(this.hookX, this.hookY, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}
