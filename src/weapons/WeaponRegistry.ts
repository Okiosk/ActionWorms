import { WeaponDef, WeaponId } from './WeaponDef';

// ─── Grimoire: one spell = one unique effect ─────────────────────────────────
// Every wizard carries a PRIMARY spell (left click: the ones that kill) and a
// SECONDARY spell (right click: utility, control, movement, little or no damage).
// Price 0 = free starting spell (3 of each kind) · 50–150 minor · 175–275 mid · 300+ major
// ─────────────────────────────────────────────────────────────────────────────

export const WEAPON_REGISTRY: Record<WeaponId, WeaponDef> = {
  bazooka: {
    id: 'bazooka',
    name: 'Fireball',
    slot: 'primary',
    price: 0, cooldown: 40,
    projectileSpeed: 6.8, spread: 0.02, damage: 48, craterRadius: 20,
    bounces: 0, fuseFrames: 180, gravityScale: 0.25,
    fire: true,
    elementColor: '#ff5500', spellSchool: 'Pyromancy'
  },
  frogs: {
    id: 'frogs',
    name: 'Kamikaze Toads',
    slot: 'primary',
    price: 0, cooldown: 70,
    projectileSpeed: 3.2, spread: 0.5, damage: 24, craterRadius: 11,
    bounces: 99, fuseFrames: 300, gravityScale: 1, pelletCount: 3, hopper: true,
    elementColor: '#5ed13a', spellSchool: 'Batrachomancy'
  },
  boomerang: {
    id: 'boomerang',
    name: 'Bewitched Chakram',
    slot: 'primary',
    price: 0, cooldown: 35,
    projectileSpeed: 7.0, spread: 0.02, damage: 32, craterRadius: 10,
    bounces: 0, fuseFrames: 90, gravityScale: 0.15, boomerang: true,
    elementColor: '#ffaa33', spellSchool: 'Enchantment'
  },
  flamer: {
    id: 'flamer',
    name: "Dragon's Breath",
    slot: 'primary',
    price: 75, cooldown: 4,
    projectileSpeed: 4.6, spread: 0.25, damage: 2, craterRadius: 2,
    bounces: 0, fuseFrames: 32, gravityScale: -0.15, burnDuration: 180, fire: true,
    elementColor: '#ff3300', spellSchool: 'Draconic'
  },
  earth_wall: {
    id: 'earth_wall',
    name: 'Earth Rampart',
    slot: 'secondary',
    price: 0, cooldown: 45,
    projectileSpeed: 5.0, spread: 0.02, damage: 0, craterRadius: 0,
    bounces: 0, fuseFrames: 120, gravityScale: 0.6, buildRadius: 15,
    elementColor: '#c08040', spellSchool: 'Geomancy'
  },
  swap: {
    id: 'swap',
    name: 'Swap Orb',
    slot: 'secondary',
    price: 0, cooldown: 60,
    projectileSpeed: 8.0, spread: 0, damage: 0, craterRadius: 0,
    bounces: 0, fuseFrames: 70, gravityScale: 0.1, swap: true,
    elementColor: '#38d6ff', spellSchool: 'Distortion'
  },
  mine: {
    id: 'mine',
    name: 'Rune Trap',
    slot: 'primary',
    price: 100, cooldown: 50,
    projectileSpeed: 3.5, spread: 0.08, damage: 55, craterRadius: 24,
    bounces: 0, fuseFrames: 900, gravityScale: 0.8, sticky: true,
    elementColor: '#e08833', spellSchool: 'Runes'
  },
  drunk: {
    id: 'drunk',
    name: 'Drunken Draught',
    slot: 'secondary',
    price: 100, cooldown: 70,
    projectileSpeed: 6.0, spread: 0.03, damage: 5, craterRadius: 0,
    bounces: 0, fuseFrames: 120, gravityScale: 0.5, status: 'drunk', statusDuration: 360,
    elementColor: '#c7e04a', spellSchool: 'Occult brewing'
  },
  bubble: {
    id: 'bubble',
    name: 'Prank Bubble',
    slot: 'secondary',
    price: 125, cooldown: 70,
    projectileSpeed: 4.5, spread: 0.02, damage: 0, craterRadius: 0,
    bounces: 0, fuseFrames: 140, gravityScale: 0.08, status: 'bubble', statusDuration: 200,
    elementColor: '#9fdcff', spellSchool: 'Aeromancy'
  },
  leech: {
    id: 'leech',
    name: 'Scarlet Leech',
    slot: 'primary',
    price: 125, cooldown: 36,
    projectileSpeed: 7.5, spread: 0.03, damage: 28, craterRadius: 6,
    bounces: 0, fuseFrames: 120, gravityScale: 0.05, lifesteal: 1,
    elementColor: '#e0103a', spellSchool: 'Hemomancy'
  },
  teleport: {
    id: 'teleport',
    name: 'Translocation',
    slot: 'secondary',
    price: 0, cooldown: 70,
    projectileSpeed: 6.0, spread: 0, damage: 0, craterRadius: 9,
    bounces: 0, fuseFrames: 75, gravityScale: 0.45, teleport: true,
    elementColor: '#9d6bff', spellSchool: 'Distortion'
  },
  chiquita: {
    id: 'chiquita',
    name: 'Star Comet',
    slot: 'primary',
    price: 150, cooldown: 60,
    projectileSpeed: 5.0, spread: 0.04, damage: 25, craterRadius: 16,
    bounces: 3, fuseFrames: 75, gravityScale: 0.65, splitCount: 6,
    elementColor: '#ffe044', spellSchool: 'Star magic'
  },
  polymorph: {
    id: 'polymorph',
    name: 'Sheepify',
    slot: 'secondary',
    price: 175, cooldown: 90,
    projectileSpeed: 6.5, spread: 0.02, damage: 0, craterRadius: 0,
    bounces: 0, fuseFrames: 120, gravityScale: 0.12, status: 'sheep', statusDuration: 360,
    elementColor: '#ff7ad9', spellSchool: 'Transmutation'
  },
  toxic_cloud: {
    id: 'toxic_cloud',
    name: 'Plague Flask',
    slot: 'secondary',
    price: 175, cooldown: 75,
    projectileSpeed: 6.0, spread: 0.05, damage: 10, craterRadius: 5,
    bounces: 1, fuseFrames: 90, gravityScale: 0.6, gasCloud: true,
    elementColor: '#7be03a', spellSchool: 'Alchemy'
  },
  homing_missile: {
    id: 'homing_missile',
    name: 'Stalking Wisp',
    slot: 'primary',
    price: 200, cooldown: 50,
    projectileSpeed: 5.5, spread: 0.05, damage: 46, craterRadius: 20,
    bounces: 0, fuseFrames: 180, gravityScale: 0.1, homing: true,
    elementColor: '#33ffcc', spellSchool: 'Spiritism'
  },
  freeze_bomb: {
    id: 'freeze_bomb',
    name: 'Frost Orb',
    slot: 'secondary',
    price: 225, cooldown: 60,
    projectileSpeed: 5.5, spread: 0.05, damage: 20, craterRadius: 8,
    bounces: 1, fuseFrames: 100, gravityScale: 0.5, freezeDuration: 180,
    elementColor: '#66eeff', spellSchool: 'Cryomancy'
  },
  shield: {
    id: 'shield',
    name: 'Mirror Aegis',
    slot: 'secondary',
    price: 250, cooldown: 300,
    projectileSpeed: 0, spread: 0, damage: 0, craterRadius: 0,
    bounces: 0, fuseFrames: 1, gravityScale: 0, shieldDuration: 150,
    elementColor: '#7fd4ff', spellSchool: 'Abjuration'
  },
  force_lightning: {
    id: 'force_lightning',
    name: 'Lightning Hands',
    slot: 'primary',
    price: 275, cooldown: 4,
    projectileSpeed: 0, spread: 0, damage: 2, craterRadius: 0,
    bounces: 0, fuseFrames: 1, gravityScale: 0, channel: true,
    elementColor: '#8fc4ff', spellSchool: 'Fulmination'
  },
  meteor: {
    id: 'meteor',
    name: 'Meteor Shower',
    slot: 'primary',
    price: 300, cooldown: 80,
    projectileSpeed: 6.0, spread: 0.03, damage: 8, craterRadius: 4,
    bounces: 0, fuseFrames: 150, gravityScale: 0.6, meteorCount: 5, fire: true,
    elementColor: '#ff7a1a', spellSchool: 'Cosmic'
  },
  railgun: {
    id: 'railgun',
    name: 'Divine Bolt',
    slot: 'primary',
    price: 350, cooldown: 60,
    projectileSpeed: 38.0, spread: 0.0, damage: 70, craterRadius: 7,
    bounces: 0, fuseFrames: 25, gravityScale: 0.0, piercing: true,
    elementColor: '#ffff66', spellSchool: 'Holy thunder'
  },
  hot_potato: {
    id: 'hot_potato',
    name: 'Hot Potato',
    slot: 'primary',
    price: 100, cooldown: 90,
    projectileSpeed: 4.5, spread: 0.02, damage: 65, craterRadius: 24,
    bounces: 99, fuseFrames: 420, gravityScale: 0.8, hotPotato: true, fire: true,
    elementColor: '#ff8c2a', spellSchool: 'Infernal cooking'
  },
  decoy: {
    id: 'decoy',
    name: 'Trapped Double',
    slot: 'primary',
    price: 125, cooldown: 80,
    projectileSpeed: 2.6, spread: 0, damage: 45, craterRadius: 18,
    bounces: 0, fuseFrames: 600, gravityScale: 1, decoy: true,
    elementColor: '#ffd76a', spellSchool: 'Illusion'
  },
  portal: {
    id: 'portal',
    name: 'Twin Portals',
    slot: 'secondary',
    price: 150, cooldown: 40,
    projectileSpeed: 7.0, spread: 0, damage: 0, craterRadius: 0,
    bounces: 0, fuseFrames: 120, gravityScale: 0.3, portal: true,
    elementColor: '#4fd8ff', spellSchool: 'Distortion'
  },
  tornado: {
    id: 'tornado',
    name: 'Tornado',
    slot: 'secondary',
    price: 175, cooldown: 100,
    projectileSpeed: 1.7, spread: 0, damage: 0, craterRadius: 0,
    bounces: 0, fuseFrames: 300, gravityScale: 0, tornado: true,
    elementColor: '#d8e6f0', spellSchool: 'Aeromancy'
  },
  antigravity: {
    id: 'antigravity',
    name: 'Gravity Anomaly',
    slot: 'secondary',
    price: 200, cooldown: 120,
    projectileSpeed: 5.5, spread: 0, damage: 0, craterRadius: 0,
    bounces: 0, fuseFrames: 90, gravityScale: 0.4, antigravity: true,
    elementColor: '#b07cff', spellSchool: 'Gravimancy'
  },
  vortex: {
    id: 'vortex',
    name: 'Void Singularity',
    slot: 'primary',
    price: 400, cooldown: 80,
    projectileSpeed: 4.5, spread: 0.02, damage: 35, craterRadius: 28,
    bounces: 1, fuseFrames: 85, gravityScale: 0.35, vortex: true,
    elementColor: '#7700ee', spellSchool: 'Void'
  }
};

export const ALL_WEAPON_IDS = Object.keys(WEAPON_REGISTRY) as WeaponId[];

export const PRIMARY_IDS = ALL_WEAPON_IDS.filter(id => WEAPON_REGISTRY[id].slot === 'primary');
export const SECONDARY_IDS = ALL_WEAPON_IDS.filter(id => WEAPON_REGISTRY[id].slot === 'secondary');

/** Spells used when nothing else was chosen */
export const DEFAULT_WEAPON: WeaponId = 'bazooka';
export const DEFAULT_SECONDARY: WeaponId = 'earth_wall';

/** Gold rewards */
export const MONEY_KILL = 75;     // per kill
export const MONEY_DEATH = 25;    // consolation per death
export const MONEY_START = 100;   // starting gold (the Open Grimoire mutator makes every spell free)
