/**
 * Mutators: on/off switches chosen by the host in the lobby.
 * They are combined into simple numeric rules used by the simulation (`rulesOf`).
 */
export type MutatorId =
  | 'moon' | 'turbo' | 'superJump' | 'infiniteRope' | 'megaBlast' | 'ricochet'
  | 'vampire' | 'martyr' | 'frenzy' | 'chaos' | 'regen'
  | 'ghosts' | 'wind' | 'risingLava' | 'richMode'
  | 'noSelfDamage' | 'noHazards';

export interface MutatorInfo {
  id: MutatorId;
  icon: string;
  name: string;
  desc: string;
  group: 'move' | 'combat' | 'crazy' | 'rules';
}

export const MUTATOR_GROUPS: { id: MutatorInfo['group']; name: string }[] = [
  { id: 'move', name: 'Movement' },
  { id: 'combat', name: 'Combat' },
  { id: 'crazy', name: 'Madness' },
  { id: 'rules', name: 'Rules' }
];

export const MUTATORS: MutatorInfo[] = [
  { id: 'moon', icon: '🌙', name: 'Moon gravity', desc: 'Huge jumps, slow falls.', group: 'move' },
  { id: 'turbo', icon: '⚡', name: 'Turbo', desc: 'Wizards run 50% faster.', group: 'move' },
  { id: 'superJump', icon: '🦘', name: 'Super jumps', desc: 'Kangaroo leaps.', group: 'move' },
  { id: 'infiniteRope', icon: '🪢', name: 'Endless rope', desc: 'The grappling hook catches at any distance.', group: 'move' },

  { id: 'megaBlast', icon: '💥', name: 'Mega blasts', desc: 'Craters and blasts twice as big.', group: 'combat' },
  { id: 'frenzy', icon: '⏩', name: 'Frenzy', desc: 'Spells recharge two and a half times faster.', group: 'combat' },
  { id: 'vampire', icon: '🧛', name: 'Vampirism', desc: 'Half of the damage you deal heals you.', group: 'combat' },
  { id: 'regen', icon: '❤️', name: 'Regeneration', desc: 'Wizards heal 3 HP per second.', group: 'combat' },
  { id: 'ricochet', icon: '🎱', name: 'Ricochets', desc: 'Every spell bounces 3 times before exploding.', group: 'combat' },

  { id: 'chaos', icon: '🎲', name: 'Random spells', desc: 'After each cast, that spell turns into a random one.', group: 'crazy' },
  { id: 'martyr', icon: '💣', name: 'Martyrs', desc: 'Wizards explode when they die. Beware of kamikazes!', group: 'crazy' },
  { id: 'ghosts', icon: '👻', name: 'Ghosts', desc: 'Enemies are invisible… except when they cast or get hit.', group: 'crazy' },
  { id: 'wind', icon: '🌬️', name: 'Storm', desc: 'A shifting wind pushes spells and airborne wizards.', group: 'crazy' },
  { id: 'risingLava', icon: '🌋', name: 'Rising lava', desc: 'After 30 s, lava rises from the bottom of the map. Climb!', group: 'crazy' },

  { id: 'richMode', icon: '💰', name: 'Open Grimoire', desc: 'Every spell is free.', group: 'rules' },
  { id: 'noSelfDamage', icon: '🛡️', name: 'No self-damage', desc: 'Your own spells do not hurt you.', group: 'rules' },
  { id: 'noHazards', icon: '🚫', name: 'No acid or lava', desc: 'Acid is gone and lava turns into water.', group: 'rules' }
];

export const has = (mutators: readonly MutatorId[] | undefined, id: MutatorId) => !!mutators && mutators.includes(id);

/** Numbers the simulation needs (identical on every machine) */
export interface Rules {
  gravity: number;
  wormSpeed: number;
  jump: number;
  ropeReach: 'normal' | 'infinite';
  explosionScale: number;
  regenRate: number;       // HP per second
  cooldownScale: number;
  hazards: boolean;        // acid and lava
  noSelfDamage: boolean;
  freeSpells: boolean;
}

export function rulesOf(mutators: readonly MutatorId[] | undefined): Rules {
  const on = (id: MutatorId) => has(mutators, id);
  return {
    gravity: on('moon') ? 0.4 : 1,
    wormSpeed: on('turbo') ? 1.5 : 1,
    jump: on('superJump') ? 1.55 : 1,
    ropeReach: on('infiniteRope') ? 'infinite' : 'normal',
    explosionScale: on('megaBlast') ? 2 : 1,
    regenRate: on('regen') ? 3 : 0,
    cooldownScale: on('frenzy') ? 0.4 : 1,
    hazards: !on('noHazards'),
    noSelfDamage: on('noSelfDamage'),
    freeSpells: on('richMode')
  };
}
