import { CONFIG } from '../config';
import { Game, MatchResult } from '../engine/Game';
import { Terrain } from '../engine/Terrain';
import { GameMode, MapType } from '../net/Protocol';
import { MUTATORS, MUTATOR_GROUPS, MutatorId, rulesOf } from '../engine/Mutators';

const MAPS: Record<MapType, { name: string; icon: string; desc: string }> = {
  cave: { name: 'Caves', icon: '💎', desc: 'Organic caverns, underground lakes and crystal veins to blow up for gold.' },
  volcano: { name: 'Volcano', icon: '🌋', desc: 'Lava lake, a cone to drill down to the magma chimney, flammable wooden bridges.' },
  forest: { name: 'Forest', icon: '🌳', desc: 'Giant trees, a river, burrows and trampoline mushrooms.' },
  citadel: { name: 'Citadel', icon: '🏰', desc: 'Two mirrored castles, moats, drawbridges and a treasure room.' },
  glacier: { name: 'Glacier', icon: '🏔️', desc: 'Slippery ice slopes, frozen lakes and ice caves.' },
  sky: { name: 'Archipelago', icon: '☁️', desc: 'Floating islands above the ocean: the grappling hook is a must.' },
  desert: { name: 'Pyramid', icon: '🏜️', desc: 'Sand dunes collapsing into caves, a pyramid with a trapped tomb, an oasis.' },
  mine: { name: 'Mine', icon: '⛏️', desc: 'Timbered tunnels on 4 levels, powder kegs and crystal veins.' }
};

const MODES: { id: GameMode; name: string; desc: string }[] = [
  { id: 'ffa', name: '<span class="sword"></span>Brawl', desc: 'Every wizard for himself' },
  { id: 'teams', name: '<span class="orb fire"></span>Teams', desc: 'Red versus Blue' },
  { id: 'koth', name: '👑 Hill', desc: 'Hold the zone' }
];

const HEALTH_OPTIONS: [number, string][] = [[50, '50'], [100, '100'], [200, '200']];
const DAMAGE_OPTIONS: [number, string][] = [[0.5, '×½'], [1, '×1'], [2, '×2']];

const FRAG_LIMITS = [5, 10, 15, 20, 30];

export interface MenuCallbacks {
  onHost: (name: string) => Promise<string>;
  onJoin: (code: string, name: string) => Promise<void>;
  onLeave: () => void;
}

export function normalizeRoomId(raw: string): string {
  let id = (raw || '').trim();
  const m = id.match(/room=([^&?/#\s]+)/);
  if (m) id = m[1];
  return id.split(/[&?/#\s]/)[0].trim().toLowerCase();
}

function esc(str: string): string {
  return str.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

function safeColor(color: string): string {
  return /^#[0-9a-fA-F]{3,8}$/.test(color) ? color : '#ffffff';
}

/** Main menu, lobby, game over and pause screens. */
export class LobbyUI {
  private el: HTMLElement;
  private game: Game;
  private cb: MenuCallbacks;
  public playerName: string;
  public roomCode = '';
  private screen: 'main' | 'connecting' | 'lobby' | 'over' | 'pause' | 'disconnected' | 'hidden' = 'main';
  private previewKey = '';
  private previewTerrain: Terrain | null = null;

  constructor(container: HTMLElement, game: Game, callbacks: MenuCallbacks) {
    this.el = container;
    this.game = game;
    this.cb = callbacks;
    let saved = '';
    try {
      saved = localStorage.getItem('arcane_worms_nickname') || localStorage.getItem('action_worms_nickname') || '';
    } catch {
      // storage unavailable
    }
    this.playerName = saved || 'Wizard';
  }

  public get currentScreen() {
    return this.screen;
  }

  private setName(name: string) {
    this.playerName = name.trim().slice(0, 16) || 'Wizard';
    try {
      localStorage.setItem('arcane_worms_nickname', this.playerName);
    } catch {
      // storage unavailable
    }
  }

  private show(html: string, screen: typeof this.screen, transparent = false) {
    this.screen = screen;
    this.el.style.display = 'flex';
    this.el.classList.toggle('transparent', transparent);
    this.el.innerHTML = html;
  }

  public hide() {
    this.screen = 'hidden';
    this.el.style.display = 'none';
    this.el.innerHTML = '';
  }

  private $(sel: string): HTMLElement | null {
    return this.el.querySelector(sel);
  }

  private on(sel: string, event: string, fn: (e: Event) => void) {
    this.$(sel)?.addEventListener(event, fn);
  }

  // ════════════════════════════════════════════════════════════════════════
  // Main menu
  // ════════════════════════════════════════════════════════════════════════

  public showMainMenu(error?: string) {
    this.show(`
      <div class="card hanging">
        <div>
          <div class="title-row">
            <span class="candle red"></span>
            <div class="title">ARCANE WORMS</div>
            <span class="candle blue"></span>
          </div>
          <p class="tagline">Tiny wizard duels · up to 8 players</p>
        </div>

        <label class="field">
          <span>Your name</span>
          <input type="text" id="name" maxlength="16" value="${esc(this.playerName)}" placeholder="e.g. Merlin" />
        </label>

        <button class="btn btn-primary btn-big" id="host"><span class="ico ico-play"></span>Create a game</button>

        <div class="divider">or join a friend</div>

        <div class="row">
          <input type="text" id="code" placeholder="Room code or invite link" />
          <button class="btn" id="join">Join</button>
        </div>

        ${error ? `<div class="error">${esc(error)}</div>` : ''}

        <div class="controls">
          <span><kbd>A</kbd> <kbd>D</kbd></span><b>Move <small>(Q D on AZERTY)</small></b>
          <span><kbd>W</kbd> / <kbd>Space</kbd></span><b>Jump (hold to jump higher)</b>
          <span>Mouse</span><b>Aim</b>
          <span>Left click</span><b>Primary spell</b>
          <span>Right click</span><b>Secondary spell</b>
          <span><kbd>Shift</kbd> / <kbd>E</kbd> (hold)</span><b>Grappling hook — <kbd>W</kbd>/<kbd>S</kbd> climb, <kbd>Space</kbd> jump off</b>
          <span><kbd>Esc</kbd></span><b>Menu</b>
        </div>
      </div>
    `, 'main');

    const nameInput = this.$('#name') as HTMLInputElement;
    const codeInput = this.$('#code') as HTMLInputElement;
    nameInput.addEventListener('input', () => this.setName(nameInput.value));

    this.on('#host', 'click', () => this.host());
    const join = () => {
      const code = normalizeRoomId(codeInput.value);
      if (!code) {
        this.showMainMenu('Enter the room code (e.g. liero-ab12cd) or paste the invite link.');
        return;
      }
      this.join(code);
    };
    this.on('#join', 'click', join);
    codeInput.addEventListener('keydown', (e) => {
      if ((e as KeyboardEvent).key === 'Enter') join();
    });
  }

  private async host() {
    this.showStatus('Creating the lobby…');
    try {
      this.roomCode = await this.cb.onHost(this.playerName);
      this.showLobby();
    } catch (err) {
      this.cb.onLeave();
      this.showMainMenu(err instanceof Error ? err.message : String(err));
    }
  }

  public async join(code: string) {
    this.roomCode = code;
    this.showStatus(`Joining room <b>${esc(code)}</b>…`);
    try {
      await this.cb.onJoin(code, this.playerName);
      if (this.screen === 'connecting') this.showLobby();
    } catch (err) {
      if (this.screen !== 'connecting') return; // cancelled
      this.cb.onLeave();
      this.showMainMenu(err instanceof Error ? err.message : String(err));
    }
  }

  private showStatus(html: string) {
    this.show(`
      <div class="card hanging">
        <div class="status"><div class="spinner"></div><span>${html}</span></div>
        <button class="btn btn-ghost" id="cancel">Cancel</button>
      </div>
    `, 'connecting');
    this.on('#cancel', 'click', () => {
      this.cb.onLeave();
      this.showMainMenu();
    });
  }

  // ════════════════════════════════════════════════════════════════════════
  // Lobby (same screen for host and guests; guests see read-only settings)
  // ════════════════════════════════════════════════════════════════════════

  public showLobby() {
    const isHost = this.game.role === 'host';
    const dis = isHost ? '' : 'disabled';

    this.show(`
      <div class="card wide">
        <div class="lobby-head">
          <h2><span class="candle"></span>Lobby</h2>
          <div class="room-code">
            <span class="hint">Code</span>
            <code>${esc(this.roomCode)}</code>
            <button class="btn btn-sm btn-primary" id="copy">Copy invite link</button>
          </div>
        </div>

        <div class="lobby-grid">
          <div class="stack">
            <div class="panel">
              <div class="label">Players <span id="count"></span></div>
              <div class="players" id="players"></div>
              <div class="hint" id="team-hint"></div>
            </div>
            <div class="panel">
              <div class="label">Game mode</div>
              <div class="segmented" id="modes">
                ${MODES.map(m => `<button class="seg" data-mode="${m.id}" ${dis}>${m.name}<small>${m.desc}</small></button>`).join('')}
              </div>
              <label class="field">
                <span id="goal-label">Goal</span>
                <div class="select-wrap"><select id="fragLimit" ${dis}></select></div>
              </label>
            </div>
          </div>

          <div class="stack">
            <div class="panel">
              <div class="label">Map</div>
              <div class="segmented maps" id="maps">
                ${(Object.keys(MAPS) as MapType[]).map(k => `<button class="seg" data-map="${k}" ${dis}><span>${MAPS[k].icon}</span>${MAPS[k].name}</button>`).join('')}
              </div>
              <div class="preview">
                <canvas id="preview" width="400" height="250"></canvas>
                ${isHost ? '<button class="btn btn-sm" id="reroll" title="Generate another map"><span class="ico ico-help"></span>New map</button>' : ''}
              </div>
              <div class="hint" id="map-desc"></div>
            </div>
          </div>
        </div>

        <div class="panel mutators-panel">
          <div class="mut-head">
            <div class="label">Mutators <span class="mut-count" id="mut-count"></span></div>
            <div class="mut-rules">
              <span>HP</span>
              <div class="mini-seg" id="hp">${HEALTH_OPTIONS.map(([v, l]) => `<button data-hp="${v}" ${dis}>${l}</button>`).join('')}</div>
              <span><span class="sword"></span> Damage</span>
              <div class="mini-seg" id="dmg">${DAMAGE_OPTIONS.map(([v, l]) => `<button data-dmg="${v}" ${dis}>${l}</button>`).join('')}</div>
            </div>
            ${isHost ? `<div class="mut-actions">
              <button class="btn btn-sm" id="mut-random" title="Turn on 3 random mutators"><span class="ico ico-help"></span>Surprise me</button>
              <button class="btn btn-sm btn-ghost" id="mut-clear"><span class="ico ico-x"></span>Turn all off</button>
            </div>` : ''}
          </div>
          <div class="hint">${isHost ? 'Click a card to turn it on or off.' : 'Chosen by the host.'}</div>
          ${MUTATOR_GROUPS.map(gr => `
            <div class="mut-group">
              <div class="mut-group-name">${gr.name}</div>
              <div class="mut-grid">
                ${MUTATORS.filter(m => m.group === gr.id).map(m => `
                  <button class="mut" data-mut="${m.id}" ${dis} aria-pressed="false">
                    <span class="mut-icon">${m.icon}</span>
                    <span class="mut-text"><b>${m.name}</b><small>${m.desc}</small></span>
                    <span class="mut-switch"></span>
                  </button>`).join('')}
              </div>
            </div>`).join('')}
        </div>

        <div class="lobby-foot">
          <button class="btn btn-ghost" id="leave">Leave the lobby</button>
          ${isHost
            ? '<button class="btn btn-primary btn-big" id="start"><span class="ico ico-play"></span>Start the game</button>'
            : `<div class="status"><div class="spinner"></div><span>Waiting for the host…</span></div>`}
        </div>
      </div>
    `, 'lobby');

    this.on('#copy', 'click', (e) => {
      const btn = e.currentTarget as HTMLButtonElement;
      const url = `${location.origin}${location.pathname}#room=${this.roomCode}`;
      navigator.clipboard?.writeText(url).then(
        () => { btn.textContent = 'Link copied ✓'; },
        () => { btn.textContent = url; }
      );
      setTimeout(() => { btn.textContent = 'Copy invite link'; }, 2000);
    });
    this.on('#leave', 'click', () => {
      this.cb.onLeave();
      this.showMainMenu();
    });

    if (isHost) {
      this.on('#start', 'click', () => this.game.startMatch());
      this.on('#reroll', 'click', () => this.game.newMapSeed());
      this.el.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach(b =>
        b.addEventListener('click', () => this.game.setModifiers({ gameMode: b.dataset.mode as GameMode })));
      this.el.querySelectorAll<HTMLButtonElement>('[data-map]').forEach(b =>
        b.addEventListener('click', () => this.game.setModifiers({ mapType: b.dataset.map as MapType })));
      this.on('#fragLimit', 'change', (e) =>
        this.game.setModifiers({ fragLimit: Number((e.target as HTMLSelectElement).value) }));
      this.el.querySelectorAll<HTMLButtonElement>('[data-mut]').forEach(b =>
        b.addEventListener('click', () => {
          const id = b.dataset.mut as MutatorId;
          const cur = this.game.modifiers.mutators;
          this.game.setModifiers({ mutators: cur.includes(id) ? cur.filter(m => m !== id) : [...cur, id] });
        }));
      this.el.querySelectorAll<HTMLButtonElement>('[data-hp]').forEach(b =>
        b.addEventListener('click', () => this.game.setModifiers({ maxHealth: Number(b.dataset.hp) })));
      this.el.querySelectorAll<HTMLButtonElement>('[data-dmg]').forEach(b =>
        b.addEventListener('click', () => this.game.setModifiers({ damageScale: Number(b.dataset.dmg) })));
      this.on('#mut-clear', 'click', () => this.game.setModifiers({ mutators: [] }));
      this.on('#mut-random', 'click', () => {
        const fun = MUTATORS.filter(m => m.group !== 'rules').map(m => m.id);
        const picked: MutatorId[] = [];
        while (picked.length < 3) {
          const id = fun[Math.floor(Math.random() * fun.length)];
          if (!picked.includes(id)) picked.push(id);
        }
        this.game.setModifiers({ mutators: picked });
      });
      this.$('#players')?.addEventListener('click', (e) => {
        const chip = (e.target as HTMLElement).closest<HTMLElement>('[data-team]');
        if (chip) this.game.toggleTeam(chip.dataset.team!);
      });
    }

    this.previewKey = '';
    this.refreshLobby();
  }

  /** Updates the lobby in place (keeps open dropdowns and the advanced section state). */
  public refreshLobby() {
    if (this.screen !== 'lobby') return;
    const g = this.game;
    const mods = g.modifiers;
    const isHost = g.role === 'host';
    const teams = mods.gameMode === 'teams';

    (this.$('#count') as HTMLElement).textContent = `(${g.players.length}/${CONFIG.MAX_PLAYERS})`;
    (this.$('#players') as HTMLElement).innerHTML = g.players.map(p => {
      const t = g.teamOf(p.id);
      const orb = `<span class="orb ${t === 0 ? 'fire' : 'ice'}"></span>`;
      const chip = !teams ? '' : isHost
        ? `<button class="team-chip t${t}" data-team="${esc(p.id)}">${orb}${CONFIG.TEAM_NAMES[t]}</button>`
        : `<span class="team-chip t${t}">${orb}${CONFIG.TEAM_NAMES[t]}</span>`;
      const col = safeColor(p.color);
      return `
        <div class="player ${p.id === g.localId ? 'me' : ''}">
          <span class="dot" style="background:${col};color:${col}"></span>
          <span class="name">${esc(p.name)}</span>
          ${p.isHost ? '<span class="badge">Host</span>' : ''}
          ${p.id === g.localId ? '<span class="badge">You</span>' : ''}
          ${chip}
        </div>`;
    }).join('');
    (this.$('#team-hint') as HTMLElement).textContent =
      g.players.length < 2 ? 'Share the link to invite friends.'
        : teams && isHost ? "Click a player's team to move them to the other side." : '';

    this.el.querySelectorAll<HTMLElement>('[data-mode]').forEach(b => {
      b.classList.toggle('active', b.dataset.mode === mods.gameMode);
      b.classList.toggle('sel-corners', b.dataset.mode === mods.gameMode);
    });
    this.el.querySelectorAll<HTMLElement>('[data-map]').forEach(b => {
      b.classList.toggle('active', b.dataset.map === mods.mapType);
      b.classList.toggle('sel-corners', b.dataset.map === mods.mapType);
    });

    // Objective depends on the mode
    const goal = this.$('#fragLimit') as HTMLSelectElement;
    const koth = mods.gameMode === 'koth';
    (this.$('#goal-label') as HTMLElement).textContent =
      koth ? 'Time to hold the zone' : teams ? 'Team frags to win' : 'Frags to win';
    goal.innerHTML = FRAG_LIMITS.map(v =>
      `<option value="${v}">${koth ? `${(v * CONFIG.KOTH_SECONDS_PER_POINT) / 60} min` : v}</option>`).join('');
    goal.value = String(mods.fragLimit);

    const active = mods.mutators ?? [];
    this.el.querySelectorAll<HTMLElement>('[data-mut]').forEach(b => {
      const on = active.includes(b.dataset.mut as MutatorId);
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    (this.$('#mut-count') as HTMLElement).textContent = active.length ? `${active.length} on` : 'none: classic game';
    this.el.querySelectorAll<HTMLElement>('[data-hp]').forEach(b => b.classList.toggle('active', Number(b.dataset.hp) === mods.maxHealth));
    this.el.querySelectorAll<HTMLElement>('[data-dmg]').forEach(b => b.classList.toggle('active', Number(b.dataset.dmg) === mods.damageScale));

    (this.$('#map-desc') as HTMLElement).textContent = MAPS[mods.mapType]?.desc ?? '';
    this.drawPreview();
  }

  private drawPreview() {
    const mods = this.game.modifiers;
    const zone = mods.gameMode === 'koth' ? CONFIG.KOTH_ZONE_RADIUS : 0;
    const hazards = rulesOf(mods.mutators).hazards;
    const key = `${mods.mapSeed}|${mods.mapType}|${hazards}|${zone}`;
    if (key === this.previewKey) return;
    this.previewKey = key;
    const canvas = this.$('#preview') as HTMLCanvasElement | null;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    this.previewTerrain ??= new Terrain();
    this.previewTerrain.generateMap(mods.mapSeed, mods.mapType, hazards, zone);
    this.previewTerrain.drawPreview(ctx, canvas.width, canvas.height);
  }

  // ════════════════════════════════════════════════════════════════════════
  // In-game screens
  // ════════════════════════════════════════════════════════════════════════

  public showGameOver(result: MatchResult) {
    const g = this.game;
    const isHost = g.role === 'host';
    const koth = g.modifiers.gameMode === 'koth';
    const rows = result.standings.map((w, i) => `
      <tr class="${w.id === g.localId ? 'me' : ''}">
        <td>${i + 1}</td>
        <td><span class="dot" style="background:${safeColor(w.color)}"></span>${esc(w.name)}</td>
        <td class="num">${koth ? `${Math.floor(w.score / 60)} s` : w.frags}</td>
        <td class="num">${w.deaths}</td>
      </tr>`).join('');

    this.show(`
      <div class="card hanging">
        <div class="title-row">
          <span class="candle ${result.isLocalWinner ? 'green' : 'red'}"></span>
          <div class="result-title ${result.isLocalWinner ? 'win' : 'lose'}">${result.isLocalWinner ? 'Victory!' : 'Defeat'}</div>
          <span class="candle ${result.isLocalWinner ? 'green' : 'red'}"></span>
        </div>
        <p class="tagline"><b>${esc(result.winnerName)}</b> wins the game</p>
        <div class="plate standings-wrap"><table class="standings">
          <tr><th>#</th><th>Wizard</th><th class="num">${koth ? 'Zone' : 'Frags'}</th><th class="num">Deaths</th></tr>
          ${rows}
        </table></div>
        ${isHost ? `
          <div class="stack">
            <button class="btn btn-primary btn-big" id="rematch"><span class="ico ico-play"></span>Rematch</button>
            <div class="row">
              <button class="btn" id="lobby" style="flex:1"><span class="ico ico-home"></span>Back to lobby</button>
              <button class="btn btn-ghost" id="leave" style="flex:1">Quit</button>
            </div>
          </div>` : `
          <div class="status"><div class="spinner"></div><span>The host is choosing what's next…</span></div>
          <button class="btn btn-ghost" id="leave">Quit</button>`}
      </div>
    `, 'over', true);

    this.on('#rematch', 'click', () => g.rematch());
    this.on('#lobby', 'click', () => g.returnToLobby());
    this.on('#leave', 'click', () => {
      this.cb.onLeave();
      this.showMainMenu();
    });
  }

  public showPause() {
    this.show(`
      <div class="card hanging">
        <h2>Pause</h2>
        <p class="tagline">The game goes on for the other players.</p>
        <button class="btn btn-primary btn-big" id="resume"><span class="ico ico-play"></span>Resume</button>
        <button class="btn" id="gfx">Graphics: ${this.game.smoothActive ? 'smooth' : 'pixel'}</button>
        <button class="btn" id="shake">Screen shake: ${this.game.cameraFx.shakeEnabled ? 'on' : 'off'}</button>
        ${this.game.role === 'host' ? '<button class="btn" id="lobby"><span class="ico ico-home"></span>Stop and go back to the lobby</button>' : ''}
        <button class="btn btn-ghost" id="leave">Leave the game</button>
      </div>
    `, 'pause', true);
    this.on('#resume', 'click', () => this.hide());
    this.on('#gfx', 'click', (e) => {
      const smooth = this.game.setSmoothTerrain(!this.game.smoothActive);
      (e.currentTarget as HTMLButtonElement).textContent = `Graphics: ${smooth ? 'smooth' : 'pixel'}`;
    });
    this.on('#shake', 'click', (e) => {
      const fx = this.game.cameraFx;
      fx.setShake(!fx.shakeEnabled);
      (e.currentTarget as HTMLButtonElement).textContent = `Screen shake: ${fx.shakeEnabled ? 'on' : 'off'}`;
    });
    this.on('#lobby', 'click', () => this.game.returnToLobby());
    this.on('#leave', 'click', () => {
      this.cb.onLeave();
      this.showMainMenu();
    });
  }

  public showDisconnected() {
    this.show(`
      <div class="card hanging">
        <h2>Connection lost</h2>
        <p class="tagline">The host left the game or the connection was interrupted.</p>
        <button class="btn btn-primary" id="menu"><span class="ico ico-home"></span>Back to menu</button>
      </div>
    `, 'disconnected');
    this.on('#menu', 'click', () => {
      this.cb.onLeave();
      this.showMainMenu();
    });
  }
}
