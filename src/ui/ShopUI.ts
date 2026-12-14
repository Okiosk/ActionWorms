import { WEAPON_REGISTRY, PRIMARY_IDS, SECONDARY_IDS, DEFAULT_WEAPON, DEFAULT_SECONDARY, MONEY_KILL, MONEY_DEATH } from '../weapons/WeaponRegistry';
import { SpellSlot, WeaponId } from '../weapons/WeaponDef';
import { Worm } from '../engine/Worm';
import { spellIconStyle } from '../engine/Sprites';

const byPrice = (ids: WeaponId[]) => [...ids].sort((a, b) => WEAPON_REGISTRY[a].price - WEAPON_REGISTRY[b].price);
const PRIMARIES = byPrice(PRIMARY_IDS);
const SECONDARIES = byPrice(SECONDARY_IDS);

/**
 * Grimoire: before each (re)spawn, pick a primary spell (left click, the ones that kill)
 * and a secondary spell (right click, utility). The last choices are pre-selected, so
 * respawning is a single click / Enter.
 */
export class ShopUI {
  private el: HTMLElement;
  private worm: Worm | null = null;
  private selected: Record<SpellSlot, WeaponId> = { primary: DEFAULT_WEAPON, secondary: DEFAULT_SECONDARY };
  private lastChoice: Record<SpellSlot, WeaponId> = { primary: DEFAULT_WEAPON, secondary: DEFAULT_SECONDARY };
  /** Spell shown in the detail bar (the last one clicked) */
  private focus: WeaponId = DEFAULT_WEAPON;
  private onChoose: ((primary: WeaponId, secondary: WeaponId) => void) | null = null;
  private canConfirm: () => boolean;
  private visible = false;
  /** Open Grimoire mutator: everything is free */
  private free = false;

  constructor(container: HTMLElement, canConfirm: () => boolean = () => true) {
    this.canConfirm = canConfirm;
    this.el = document.createElement('div');
    this.el.id = 'shop-overlay';
    container.appendChild(this.el);

    window.addEventListener('keydown', (e) => {
      if (!this.visible || e.repeat || !this.canConfirm()) return;
      if (e.code === 'Enter' || e.code === 'NumpadEnter') {
        e.preventDefault();
        this.confirm();
      }
    });
  }

  public show(worm: Worm, onChoose: (primary: WeaponId, secondary: WeaponId) => void, free = false) {
    this.worm = worm;
    this.free = free;
    this.onChoose = onChoose;
    this.selected = { ...this.lastChoice };
    // Keep the last pair if it is still affordable, otherwise fall back to the free spells
    if (this.total() > this.money()) {
      if (this.price(this.selected.primary) <= this.money()) this.selected.secondary = DEFAULT_SECONDARY;
      else this.selected = { primary: DEFAULT_WEAPON, secondary: DEFAULT_SECONDARY };
    }
    this.focus = this.selected.primary;
    this.visible = true;
    this.el.classList.add('open');
    this.render();
  }

  public hide() {
    this.visible = false;
    this.el.classList.remove('open');
    this.worm = null;
  }

  public isVisible() {
    return this.visible;
  }

  private money(): number {
    return this.free ? Infinity : this.worm?.money ?? 0;
  }

  private price(id: WeaponId): number {
    return this.free ? 0 : WEAPON_REGISTRY[id].price;
  }

  private total(): number {
    return this.price(this.selected.primary) + this.price(this.selected.secondary);
  }

  private canAfford(id: WeaponId): boolean {
    return !!this.worm && this.price(id) <= this.money();
  }

  /** Picks a spell for its slot; if the pair is now too expensive, the other slot goes back to its free spell */
  private pick(id: WeaponId) {
    if (!this.canAfford(id)) return;
    const slot = WEAPON_REGISTRY[id].slot;
    const other: SpellSlot = slot === 'primary' ? 'secondary' : 'primary';
    this.selected[slot] = id;
    if (this.total() > this.money()) this.selected[other] = other === 'primary' ? DEFAULT_WEAPON : DEFAULT_SECONDARY;
    this.focus = id;
  }

  private cards(ids: WeaponId[]): string {
    return ids.map(id => {
      const d = WEAPON_REGISTRY[id];
      const sel = this.selected[d.slot] === id;
      const cls = [sel ? 'selected sel-corners' : '', !this.canAfford(id) ? 'locked' : ''].join(' ');
      const free = d.price === 0 || this.free;
      return `
        <button class="spell ${cls}" data-id="${id}" style="--spell-color:${d.elementColor}">
          <span class="sicon" style="${spellIconStyle(id)}" aria-hidden="true"></span>
          <span class="sname">${d.name}</span>
          <span class="price ${free ? 'free' : ''}">${free ? 'Free' : `<span class="ico ico-gold"></span>${d.price}`}</span>
        </button>`;
    }).join('');
  }

  private renderDetailHtml(): string {
    const sel = WEAPON_REGISTRY[this.focus];
    const total = this.total();
    const stats = [
      sel.spellSchool,
      sel.damage > 0 ? `Damage ${sel.damage}${sel.pelletCount ? ` × ${sel.pelletCount}` : ''}` : 'No damage',
      sel.channel ? 'Continuous (hold)' : `Cooldown ${(sel.cooldown / 60).toFixed(1)} s`
    ].join(' · ');
    return `
      <span class="sicon big" style="${spellIconStyle(sel.id)}" aria-hidden="true"></span>
      <div class="txt">
        <b>${sel.name}</b>
        <div class="stats">${sel.slot === 'primary' ? 'Primary' : 'Secondary'} · ${stats}</div>
        <div class="loadout">
          <span class="sicon small" style="${spellIconStyle(this.selected.primary)}"></span>${WEAPON_REGISTRY[this.selected.primary].name}
          <span class="plus">+</span>
          <span class="sicon small" style="${spellIconStyle(this.selected.secondary)}"></span>${WEAPON_REGISTRY[this.selected.secondary].name}
          <span class="cost">${this.free || total === 0 ? 'Free' : `<span class="ico ico-gold"></span>${total}`}</span>
        </div>
      </div>
      <button class="btn btn-primary btn-big" id="shop-go"><span class="ico ico-play"></span>Enter the arena</button>`;
  }

  private render() {
    if (!this.worm) return;
    const money = this.worm.money;

    this.el.innerHTML = `
      <div class="shop">
        <div class="shop-head">
          <h2>Pick your spells</h2>
          <span class="money"><span class="ico ico-gold"></span>${this.free ? 'Open Grimoire' : `${money} gold`}</span>
        </div>
        <div class="shop-body">
          <div class="slot-title"><span class="mouse-key">LMB</span>Primary spell <small>deals the damage</small></div>
          <div class="spell-grid">${this.cards(PRIMARIES)}</div>
          <div class="slot-title"><span class="mouse-key">RMB</span>Secondary spell <small>utility, control, movement</small></div>
          <div class="spell-grid">${this.cards(SECONDARIES)}</div>
        </div>
        <div class="spell-detail" id="shop-detail">${this.renderDetailHtml()}</div>
        <div class="hint">Double-click or <kbd>Enter</kbd> to confirm · +${MONEY_KILL} gold per wizard defeated, +${MONEY_DEATH} gold per death</div>
      </div>`;

    this.el.querySelectorAll<HTMLElement>('.spell').forEach(btn => {
      const id = btn.dataset.id as WeaponId;
      btn.addEventListener('click', () => {
        if (!this.canAfford(id)) return;
        this.pick(id);
        this.updateSelection();
      });
      btn.addEventListener('dblclick', () => {
        if (!this.canAfford(id)) return;
        this.pick(id);
        this.confirm();
      });
    });
    this.bindConfirmButton();
  }

  /** Updates selected cards and the detail footer in place (keeps buttons alive so dblclick works). */
  private updateSelection() {
    if (!this.worm) return;
    this.el.querySelectorAll<HTMLElement>('.spell').forEach(btn => {
      const id = btn.dataset.id as WeaponId;
      const slot = WEAPON_REGISTRY[id].slot;
      const sel = this.selected[slot] === id;
      btn.classList.toggle('selected', sel);
      btn.classList.toggle('sel-corners', sel);
      btn.classList.toggle('locked', !this.canAfford(id));
    });
    const detail = this.el.querySelector('#shop-detail');
    if (detail) {
      detail.innerHTML = this.renderDetailHtml();
      this.bindConfirmButton();
    }
  }

  private bindConfirmButton() {
    this.el.querySelector('#shop-go')?.addEventListener('click', () => this.confirm());
  }

  private confirm() {
    if (!this.worm || !this.onChoose) return;
    if (this.total() > this.money()) this.selected = { primary: DEFAULT_WEAPON, secondary: DEFAULT_SECONDARY };
    this.lastChoice = { ...this.selected };
    const cb = this.onChoose;
    const { primary, secondary } = this.selected;
    this.hide();
    cb(primary, secondary);
  }
}
