import { spellIconStyle } from '../engine/Sprites';
import { CONFIG } from '../config';
import { Game } from '../engine/Game';
import { sound } from '../engine/SoundEffects';
import { KillCause } from '../net/Protocol';
import { MUTATORS } from '../engine/Mutators';

function esc(str: string): string {
  return str.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

function safeColor(color: string): string {
  return /^#[0-9a-fA-F]{3,8}$/.test(color) ? color : '#ffffff';
}

/** In-game overlay: objective, kill feed, scoreboard and the local wizard's status. */
export class HUD {
  private root: HTMLElement;
  private objective: HTMLElement;
  private killfeed: HTMLElement;
  private scoreboard: HTMLElement;
  private status: HTMLElement;
  private hpFill: HTMLElement;
  private hpVal: HTMLElement;
  /** Primary (left click) and secondary (right click) spell rows */
  private slots: { icon: HTMLElement; name: HTMLElement; state: HTMLElement; fill: HTMLElement; lastCooldown: number }[] = [];
  private money: HTMLElement;
  private net: HTMLElement;
  private mutators: HTMLElement;
  private windEl: HTMLElement;
  private lastScoreHtml = '';
  private lastMutKey = '';
  private vignette!: HTMLElement;
  private hitFlash!: HTMLElement;
  private announce!: HTMLElement;
  private lastHp = -1;
  private lastMoney = -1;
  private streak: number[] = [];
  private lastObjective = '';
  /** The gear button (opens the pause menu) */
  public onMenu: (() => void) | null = null;

  constructor(container: HTMLElement) {
    this.root = container;
    const hud = document.createElement('div');
    hud.className = 'hud';
    hud.innerHTML = `
      <div class="hud-vignette" id="hud-vignette"></div>
      <div class="hud-hitflash" id="hud-hitflash"></div>
      <div class="hud-announce" id="hud-announce"></div>
      <div class="hud-tools">
        <button class="icon-btn" id="hud-menu" title="Menu (Esc)"><span class="ico ico-gear"></span></button>
        <button class="icon-btn" id="hud-mute" title="Sound (M)"><span class="ico ico-sound"></span></button>
        <button class="icon-btn" id="hud-fs" title="Fullscreen (F11)"><span class="ico ico-full"></span></button>
        <div class="hud-box net-pill" id="hud-net"><span class="led"></span><span></span></div>
      </div>
      <div class="hud-objective-wrap">
        <div class="hud-objective" id="hud-objective"></div>
        <div class="hud-mutators" id="hud-mutators"></div>
        <div class="hud-wind" id="hud-wind"></div>
      </div>
      <div class="killfeed" id="hud-killfeed"></div>
      <div class="studded scoreboard" id="hud-scoreboard"></div>
      <div class="studded status-box" id="hud-status">
        <div class="hp-row">
          <div class="dragon-bar"><div id="hud-hp"></div></div>
          <span class="hp-val" id="hud-hp-val"></span>
        </div>
        ${['LMB', 'RMB'].map((key, i) => `
        <div class="spell-slot slot${i}">
          <div class="weapon-row">
            <span class="mouse-key">${key}</span>
            <span class="sicon small"></span>
            <span class="wname"></span>
            <span class="ammo"></span>
          </div>
          <div class="reload"><div></div></div>
        </div>`).join('')}
        <div class="money" id="hud-money"><span class="ico ico-gold"></span><span></span></div>
      </div>
    `;
    container.appendChild(hud);

    const q = (id: string) => hud.querySelector(id) as HTMLElement;
    this.objective = q('#hud-objective');
    this.killfeed = q('#hud-killfeed');
    this.scoreboard = q('#hud-scoreboard');
    this.status = q('#hud-status');
    this.hpFill = q('#hud-hp');
    this.hpVal = q('#hud-hp-val');
    this.slots = [...hud.querySelectorAll<HTMLElement>('.spell-slot')].map(el => ({
      icon: el.querySelector('.sicon') as HTMLElement,
      name: el.querySelector('.wname') as HTMLElement,
      state: el.querySelector('.ammo') as HTMLElement,
      fill: el.querySelector('.reload > div') as HTMLElement,
      lastCooldown: 0
    }));
    this.money = q('#hud-money');
    this.net = q('#hud-net');
    this.mutators = q('#hud-mutators');
    this.vignette = q('#hud-vignette');
    this.hitFlash = q('#hud-hitflash');
    this.announce = q('#hud-announce');
    this.windEl = q('#hud-wind');

    const muteBtn = q('#hud-mute');
    const muteIcon = muteBtn.firstElementChild as HTMLElement;
    const syncMute = () => { muteIcon.className = `ico ${sound.enabled ? 'ico-sound' : 'ico-mute'}`; };
    syncMute();
    muteBtn.addEventListener('click', () => { sound.toggleMuted(); syncMute(); });
    window.addEventListener('keydown', (e) => {
      const inForm = e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement;
      if (e.code === 'KeyM' && !inForm) { sound.toggleMuted(); syncMute(); }
    });
    q('#hud-menu').addEventListener('click', () => this.onMenu?.());
    q('#hud-fs').addEventListener('click', () => {
      if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
      else document.exitFullscreen().catch(() => {});
    });

    this.setVisible(false);
  }

  public setVisible(visible: boolean) {
    this.root.classList.toggle('hidden', !visible);
  }

  public clearKills() {
    this.killfeed.innerHTML = '';
    this.streak = [];
    this.lastHp = -1;
    this.lastMoney = -1;
    this.lastObjective = '';
    this.lastScoreHtml = '';
    this.lastMutKey = '';
    for (const s of this.slots) s.lastCooldown = 0;
    this.vignette.classList.remove('low');
    this.hitFlash.classList.remove('on');
    this.announce.className = 'hud-announce';
  }

  /** Restarts a CSS animation class on an element */
  private bump(el: HTMLElement, cls: string) {
    el.classList.remove(cls);
    void el.offsetWidth; // reflow so the animation plays again
    el.classList.add(cls);
  }

  /** Big centred text: kill streaks, being knocked out */
  private shout(text: string, kind: 'kill' | 'streak' | 'dead') {
    this.announce.textContent = text;
    this.announce.className = `hud-announce ${kind}`;
    this.bump(this.announce, 'show');
  }

  public showKill(killer: string | null, victim: string, cause?: KillCause, byMe = false, onMe = false) {
    if (byMe) {
      const now = performance.now();
      this.streak = this.streak.filter(t => now - t < 4500);
      this.streak.push(now);
      const n = this.streak.length;
      const words = ['', 'Eliminated!', 'Double kill!', 'Triple kill!', 'Carnage!', 'Unstoppable!'];
      this.shout(words[Math.min(n, words.length - 1)], n > 1 ? 'streak' : 'kill');
    } else if (onMe) {
      this.shout(killer ? `Killed by ${killer}` : 'K.O.', 'dead');
    }
    const line = document.createElement('div');
    line.className = 'kill';
    if (killer) line.innerHTML = `<b>${esc(killer)}</b><span class="sword flat"></span>${esc(victim)}`;
    else if (cause === 'acid') line.innerHTML = `<b>${esc(victim)}</b> dissolved in acid`;
    else if (cause === 'lava') line.innerHTML = `<b>${esc(victim)}</b> melted in lava`;
    else line.innerHTML = `<b>${esc(victim)}</b> blew themselves up`;
    this.killfeed.prepend(line);
    while (this.killfeed.children.length > 4) this.killfeed.lastElementChild?.remove();
    setTimeout(() => line.classList.add('fade'), 4000);
    setTimeout(() => line.remove(), 4500);
  }

  public update(game: Game) {
    const mods = game.modifiers;
    const local = game.getLocalWorm();

    // Objective / score
    let objective: string;
    if (mods.gameMode === 'teams') {
      const [r, b] = game.teamScores;
      objective = `<span class="orb fire"></span><span class="t0">Red ${r}</span>&nbsp;—&nbsp;<span class="t1">${b} Blue</span><span class="orb ice"></span> · goal ${mods.fragLimit}`;
    } else if (mods.gameMode === 'koth') {
      const goal = mods.fragLimit * CONFIG.KOTH_SECONDS_PER_POINT;
      const mine = local ? Math.floor(local.score / 60) : 0;
      objective = `👑&nbsp;Hold the central zone alone · you: ${mine} / ${goal} s`;
    } else {
      objective = `<span class="sword"></span>&nbsp;First to ${mods.fragLimit} frags`;
    }
    if (objective !== this.lastObjective) {
      this.lastObjective = objective;
      this.objective.innerHTML = objective;
    }

    // Active mutators (icons, name on hover) and the storm
    const mutKey = mods.mutators.join(',');
    if (mutKey !== this.lastMutKey) {
      this.lastMutKey = mutKey;
      this.mutators.innerHTML = MUTATORS.filter(m => mods.mutators.includes(m.id))
        .map(m => `<span title="${esc(m.name)} — ${esc(m.desc)}">${m.icon}</span>`).join('');
    }
    const w = mods.mutators.includes('wind') ? game.wind : 0;
    const strength = Math.min(3, Math.ceil(Math.abs(w) / 0.009));
    this.windEl.textContent = w === 0 ? '' : `🌬️ ${w < 0 ? '←'.repeat(strength) : '→'.repeat(strength)}`;

    // Network status
    const netText = this.net.lastElementChild as HTMLElement;
    const stalled = game.role === 'client' && performance.now() - game.net.lastPacketTime > 1500;
    this.net.classList.toggle('bad', !game.net.isConnected);
    this.net.classList.toggle('warn', game.net.isConnected && stalled);
    if (!game.net.isConnected) netText.textContent = 'Disconnected';
    else if (stalled) netText.textContent = 'Host not responding…';
    else if (game.role === 'host' && game.net.guestCount === 0) netText.textContent = 'Alone in the lobby';
    else netText.textContent = game.net.pingMs ? `${game.net.pingMs} ms` : 'Connected';

    // Scoreboard
    const koth = mods.gameMode === 'koth';
    const html = game.getStandings().map(w => {
      const col = safeColor(w.color);
      const team = mods.gameMode === 'teams' ? CONFIG.TEAM_COLORS[game.teamOf(w.id)] : null;
      const val = koth ? `${Math.floor(w.score / 60)} s` : `${w.frags}`;
      return `<div class="sb-row ${w === local ? 'me' : ''} ${w.isAlive() ? '' : 'dead'}">
        <span class="dot" style="background:${col};color:${team ?? col}"></span>
        <span class="name">${esc(w.name)}</span>
        <span class="val">${val}</span>
      </div>`;
    }).join('');
    if (html !== this.lastScoreHtml) {
      this.scoreboard.innerHTML = html;
      this.lastScoreHtml = html;
    }

    // Local wizard
    this.status.style.display = local && local.isAlive() ? '' : 'none';
    if (!local || !local.isAlive()) {
      this.lastHp = -1;
      this.vignette.classList.remove('low');
      return;
    }
    const pct = Math.max(0, Math.min(100, (local.health / local.maxHealth) * 100));
    // Hurt: red flash on the screen edges + shaking health bar; low health: pulsing vignette
    if (this.lastHp >= 0 && local.health < this.lastHp - 1) {
      this.hitFlash.style.setProperty('--hit', String(Math.min(1, 0.35 + (this.lastHp - local.health) / 40)));
      this.bump(this.hitFlash, 'on');
      this.bump(this.status, 'shake');
    }
    this.lastHp = local.health;
    this.vignette.classList.toggle('low', pct < 30);
    this.hpFill.style.width = `${pct}%`;
    this.hpFill.className = pct < 30 ? 'crit' : pct < 60 ? 'warn' : '';
    this.hpVal.textContent = String(Math.ceil(local.health));

    // Primary and secondary spells: icon, name, cooldown
    const spells = [
      { weapon: local.weapon, cooldown: local.shotCooldown },
      { weapon: local.weapon2, cooldown: local.shotCooldown2 }
    ];
    spells.forEach(({ weapon, cooldown }, i) => {
      const slot = this.slots[i];
      if (!slot) return;
      if (slot.icon.dataset.id !== weapon.id) {
        slot.icon.dataset.id = weapon.id;
        slot.icon.setAttribute('style', spellIconStyle(weapon.id));
        slot.name.textContent = weapon.name;
      }
      if (local.sheepTimer > 0) {
        slot.state.textContent = 'Baaa!';
        slot.fill.style.width = '0%';
        return;
      }
      const ready = cooldown <= 0;
      slot.state.textContent = ready ? 'Ready' : `${(cooldown / 60).toFixed(1)} s`;
      const total = Math.max(1, Math.round(weapon.cooldown * local.rules.cooldownScale));
      slot.fill.style.width = ready ? '100%' : `${100 - (cooldown / total) * 100}%`;
      // Ready again after a long cooldown: the icon pulses
      slot.lastCooldown = Math.max(slot.lastCooldown, cooldown);
      if (ready) {
        if (slot.lastCooldown > 30) this.bump(slot.icon, 'ready');
        slot.lastCooldown = 0;
      }
    });
    (this.money.lastElementChild as HTMLElement).textContent = game.rules.freeSpells ? 'Open Grimoire' : `${local.money} gold`;
    if (this.lastMoney >= 0 && local.money > this.lastMoney) this.bump(this.money, 'pop');
    this.lastMoney = local.money;
  }
}
