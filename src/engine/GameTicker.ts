import { CONFIG } from '../config';

const MAX_CATCHUP_TICKS = 4;

/**
 * Fixed 60 Hz ticker driven by a Web Worker wakeup + performance.now() accumulator.
 *
 * Unlike requestAnimationFrame, worker timers keep running when the tab is in the
 * background, so a host in a hidden tab keeps simulating and broadcasting the game.
 * Using a fixed-timestep accumulator prevents OS/browser setInterval drift (e.g. 58.8 vs 62.5 Hz).
 */
export class GameTicker {
  private onTick: () => void;
  private worker: Worker | null = null;
  private fallbackId: number | null = null;
  private lastTime = 0;
  private accum = 0;

  constructor(onTick: () => void) {
    this.onTick = onTick;
  }

  public start() {
    this.stop();
    this.lastTime = performance.now();
    this.accum = 0;
    try {
      const code = `setInterval(() => postMessage(0), 8);`;
      const url = URL.createObjectURL(new Blob([code], { type: 'application/javascript' }));
      const worker = new Worker(url);
      URL.revokeObjectURL(url);
      this.worker = worker;
      worker.onmessage = () => this.step();
      worker.onerror = () => {
        worker.terminate();
        if (this.worker === worker) this.worker = null;
        this.startFallback();
      };
    } catch {
      this.startFallback();
    }
  }

  public stop() {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    if (this.fallbackId !== null) {
      clearInterval(this.fallbackId);
      this.fallbackId = null;
    }
  }

  private step() {
    const now = performance.now();
    const dt = now - this.lastTime;
    this.lastTime = now;
    // Cap elapsed time to avoid spiral-of-death after tab sleep / long GC pauses
    this.accum = Math.min(this.accum + Math.max(0, dt), CONFIG.TICK_MS * MAX_CATCHUP_TICKS);
    let steps = 0;
    while (this.accum >= CONFIG.TICK_MS && steps < MAX_CATCHUP_TICKS) {
      this.accum -= CONFIG.TICK_MS;
      this.onTick();
      steps++;
    }
  }

  private startFallback() {
    if (this.fallbackId !== null) return;
    this.fallbackId = window.setInterval(() => this.step(), 8);
  }
}
