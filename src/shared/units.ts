/** The roster. All balance numbers live here. Times are in ticks (20 per second). */

/** What each trait gives with no bonus, with two and with four different units. */
export const TRAITS = [
  { name: 'Guard', color: '#ff2fa0', levels: [0, 0.25, 0.65], info: 'Guards start with a shield: 25% / 65% of health' },
  { name: 'Swift', color: '#ffc02e', levels: [1, 1.25, 1.45], info: 'Swifts attack 25% / 45% faster' },
  { name: 'Hunter', color: '#ff6a3d', levels: [1, 1.2, 1.35], info: 'Hunters deal 20% / 35% more damage' },
  { name: 'Chem', color: '#2be8c8', levels: [1, 1.5, 2.2], info: 'Chems charge skills 50% / 120% faster' },
  { name: 'Medic', color: '#7cf26b', levels: [0, 0.015, 0.045], info: 'Your whole team heals 1.5% / 4.5% each second' },
  { name: 'Rogue', color: '#b35cff', levels: [0, 0.2, 0.36], info: 'Rogues dodge 20% / 36% of attacks' },
] as const;
export const WARDEN = 0, SWIFT = 1, HUNTER = 2, MYSTIC = 3, GROVE = 4, RASCAL = 5;

/**
 * A role is the job a unit does, and decides how it charges its skill (100 energy). Tanks charge by
 * being hit, casters by waiting and everyone else by attacking, so each is rewarded for its own job.
 */
export const TANK = 0, FIGHTER = 1, ASSASSIN = 2, MARKSMAN = 3, CASTER = 4;
export const ROLES = [
  { name: 'Tank', hit: 10, hurt: 90, wait: 0, info: 'Charges by taking damage. Enemies hit tanks first' },
  { name: 'Fighter', hit: 20, hurt: 0, wait: 0, info: 'Heals for 10% of the damage it deals' },
  { name: 'Assassin', hit: 20, hurt: 0, wait: 0, info: 'Leaps behind the enemy when the fight starts' },
  { name: 'Marksman', hit: 20, hurt: 0, wait: 0, info: 'Shoots from far away' },
  { name: 'Caster', hit: 12, hurt: 0, wait: 9, info: 'Charges by itself over time' },
] as const;

export const SHIELD = 0, SLAM = 1, STRIKE = 2, VOLLEY = 3, HEAL = 4, STUN = 5, BLAST = 6, TAUNT = 7, QUAKE = 8, CLEAVE = 9,
  RAGE = 10, DRAIN = 11, RALLY = 12, EXECUTE = 13, VANISH = 14, VENOM = 15, SNIPE = 16, NOVA = 17;
export const SKILLS = [
  'Raises a shield worth 35% of its health',
  'Slams everyone next to it and stuns briefly',
  'Lands one very heavy strike',
  'Fires at up to three enemies at once',
  'Heals its most wounded friend',
  'Hits its target and stuns it for 1.25 seconds',
  'Throws a blast that also burns neighbours',
  'Raises a shield and taunts enemies',
  'Hits and stuns all within two tiles',
  'Swings at everyone next to it',
  'Attacks 80% faster for four seconds',
  'Bites hard and heals for most of the damage',
  'Speeds up nearby friends',
  'Hits twice as hard below 40% health',
  'Strikes, then hides for 1.5 seconds',
  'Poisons for 12% of full health',
  'Snipes the furthest enemy',
  'Hits all enemies, heals all friends',
] as const;

export type Unit = {
  name: string; color: string; cost: number; role: number; traits: readonly [number, number];
  /** Health, damage, ticks between attacks and reach in tiles, at one star. */
  hp: number; dmg: number; atk: number; range: number; skill: number;
};
const u = (
  name: string, color: string, cost: number, role: number, t1: number, t2: number,
  hp: number, dmg: number, atk: number, range: number, skill: number,
): Unit => ({ name, color, cost, role, traits: [t1, t2], hp, dmg, atk, range, skill });

/**
 * Cheapest first. Every trait has six units and every pair of traits meets in at least one of them.
 * Health and damage come from `npm run balance`, which plays thousands of fights: units of one price
 * should be equally strong, and each extra credit should buy about a fifth more.
 */
export const UNITS: readonly Unit[] = [
  u('Aegis', '#ff5fb4', 2, TANK, WARDEN, SWIFT, 810, 46, 22, 1, SHIELD),
  u('Breaker', '#ff7a50', 2, FIGHTER, WARDEN, HUNTER, 770, 60, 22, 1, CLEAVE),
  u('Fury', '#ffb03a', 2, FIGHTER, HUNTER, SWIFT, 710, 61, 18, 1, RAGE),
  u('Flicker', '#ffd84a', 2, ASSASSIN, SWIFT, RASCAL, 450, 54, 14, 1, STRIKE),
  u('Volley', '#ffa42e', 2, MARKSMAN, HUNTER, SWIFT, 530, 62, 18, 4, VOLLEY),
  u('Sting', '#b8f03c', 2, MARKSMAN, RASCAL, MYSTIC, 510, 56, 15, 3, VENOM),
  u('Remedy', '#7dffa0', 2, CASTER, WARDEN, GROVE, 640, 54, 20, 3, HEAL),
  u('Bastion', '#c9d3f0', 3, TANK, WARDEN, RASCAL, 1020, 60, 24, 1, TAUNT),
  u('Vandal', '#ff5a78', 3, FIGHTER, SWIFT, GROVE, 790, 70, 18, 1, DRAIN),
  u('Shade', '#8f7bff', 3, ASSASSIN, RASCAL, HUNTER, 650, 86, 18, 1, EXECUTE),
  u('Longshot', '#6fb7ff', 3, MARKSMAN, HUNTER, GROVE, 720, 112, 26, 5, SNIPE),
  u('Hex', '#d06bff', 3, CASTER, MYSTIC, SWIFT, 720, 79, 20, 4, STUN),
  u('Blaze', '#ff4d3a', 3, CASTER, MYSTIC, HUNTER, 740, 86, 22, 3, BLAST),
  u('Titan', '#ffcf8a', 4, TANK, WARDEN, MYSTIC, 1290, 80, 26, 1, SLAM),
  u('Catalyst', '#5ce0ff', 4, FIGHTER, RASCAL, MYSTIC, 1200, 92, 20, 1, RALLY),
  u('Phantom', '#c65cff', 4, ASSASSIN, GROVE, MYSTIC, 710, 85, 16, 1, VANISH),
  u('Colossus', '#ff9ad0', 5, TANK, WARDEN, GROVE, 1560, 96, 28, 1, QUAKE),
  u('Nova', '#45ffe0', 5, CASTER, GROVE, RASCAL, 1050, 105, 20, 4, NOVA),
];
/** The units of each price, for the shop. */
export const BY_COST: readonly number[][] = [2, 3, 4, 5].map((c) => UNITS.flatMap((x, i) => (x.cost === c ? [i] : [])));

export const MAX_STAR = 4;
export const STAR_POWER = [0, 1, 1.55, 2.4, 3.72] as const;

/** A unit packed into one number: 0 is empty. */
export const pack = (kind: number, star: number): number => 1 + kind * 4 + star - 1;
export const kindOf = (v: number): number => (v - 1) >> 2;
export const starOf = (v: number): number => ((v - 1) & 3) + 1;

/** Trait levels (0, 1 or 2) from the different units on a board. */
export function traitCounts(board: ArrayLike<number>, out: number[] = [0, 0, 0, 0, 0, 0]): number[] {
  out.fill(0);
  let seen = 0;
  for (let i = 0; i < 20; i++) {
    const v = board[i]!;
    if (!v || seen & (1 << kindOf(v))) continue;
    seen |= 1 << kindOf(v);
    for (const t of UNITS[kindOf(v)]!.traits) out[t]!++;
  }
  return out;
}
export const traitLevel = (count: number): number => (count >= 4 ? 2 : count >= 2 ? 1 : 0);

/** Small seeded random source. Integer maths only, so every device agrees. */
export class Rng {
  constructor(public s: number) {}
  next(): number {
    this.s = (this.s + 0x6d2b79f5) | 0;
    let t = Math.imul(this.s ^ (this.s >>> 15), 1 | this.s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  int(n: number): number { return Math.floor(this.next() * n); }
}
