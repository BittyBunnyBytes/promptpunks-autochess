import {
  ASSASSIN, BLAST, CLEAVE, DRAIN, EXECUTE, FIGHTER, GROVE, HEAL, HUNTER, MYSTIC, NOVA, QUAKE, RAGE, RALLY, RASCAL, ROLES, Rng,
  SHIELD, SLAM, SNIPE, STAR_POWER, STRIKE, STUN, SWIFT, TANK, TAUNT, TRAITS, UNITS, VANISH, VENOM, VOLLEY, WARDEN, kindOf, starOf, traitCounts, traitLevel,
} from './units.js';

/**
 * One fight on a 5 x 8 hex board. Runs at a fixed 20 ticks a second, reads no
 * clock and uses only exact arithmetic, so the browser and server always agree.
 */
export const COLS = 5, ROWS = 8, CELLS = COLS * ROWS, TICKS = 20;
export const MAX_FIGHTERS = 12;
const LATE = 25 * TICKS, LIMIT = 45 * TICKS, CAP = MAX_FIGHTERS, MANA = 100;

const inside = (c: number, r: number): boolean => c >= 0 && c < COLS && r >= 0 && r < ROWS;
/** Six neighbours per cell; entry i + 3 is always the opposite of entry i. */
const NEAR = new Int8Array(CELLS * 6);
export const DIST = new Uint8Array(CELLS * CELLS);
for (let a = 0; a < CELLS; a++) {
  const r = Math.floor(a / COLS), c = a % COLS, o = r & 1;
  const n = [[c + o, r - 1], [c + 1, r], [c + o, r + 1], [c + o - 1, r + 1], [c - 1, r], [c + o - 1, r - 1]];
  n.forEach(([x, y], i) => { NEAR[a * 6 + i] = inside(x!, y!) ? y! * COLS + x! : -1; });
  for (let b = 0; b < CELLS; b++) {
    const r2 = Math.floor(b / COLS), q = c - (r >> 1), q2 = (b % COLS) - (r2 >> 1);
    const dq = q - q2, dr = r - r2;
    DIST[a * CELLS + b] = (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
  }
}
export const dist = (a: number, b: number): number => DIST[a * CELLS + b]!;
/** Board slot (0 is front left) to cell. The second side is turned half round. */
export const cellOf = (slot: number, side: number): number => (side ? CELLS - 1 - (slot + 20) : slot + 20);

/** Events for drawing, four numbers each: type, unit, other unit, value. */
export const EV_HIT = 0, EV_SHOT = 1, EV_CAST = 2, EV_DEATH = 3, EV_HEAL = 4, EV_DODGE = 5, EV_SWING = 6, EV_LEAP = 7;

export class Battle {
  tick = 0;
  /** -1 while fighting, then the winning side, or 2 for a draw. */
  winner = -1;
  n = 0;
  readonly events: number[] = [];
  /** Optional presentation data keyed by EV_HIT offset in events. Values
   * are HP lost and shield absorbed. The replay and scoring path omit it. */
  impacts?: number[];
  readonly kind = new Uint8Array(CAP); readonly star = new Uint8Array(CAP); readonly side = new Uint8Array(CAP);
  readonly hp = new Float64Array(CAP); readonly maxHp = new Float64Array(CAP); readonly shield = new Float64Array(CAP);
  readonly mana = new Float64Array(CAP); readonly cell = new Int8Array(CAP); readonly from = new Int8Array(CAP);
  readonly moveAt = new Int32Array(CAP); readonly moveFor = new Int32Array(CAP); readonly stun = new Int32Array(CAP);
  readonly target = new Int8Array(CAP);
  /** The ticks when a unit's extra speed, hiding and being provoked end. */
  readonly fast = new Int32Array(CAP); readonly hidden = new Int32Array(CAP); readonly provoked = new Int32Array(CAP);
  readonly #haste = new Float64Array(CAP).fill(1);
  readonly #role = new Uint8Array(CAP);
  readonly #dmg = new Float64Array(CAP); readonly #every = new Int32Array(CAP);
  /** Ticks until the next attack. */
  readonly cool = new Int32Array(CAP);
  readonly #charge = new Float64Array(CAP); readonly #dodge = new Float64Array(CAP);
  readonly #occ = new Int8Array(CELLS).fill(-1);
  readonly #field = new Uint8Array(CELLS); readonly #queue = new Uint8Array(CELLS);
  readonly #regen = [0, 0];
  /** Shots in the air, five numbers each: arrival tick, source, target, damage, skill or -1. */
  #shots: number[] = [];
  readonly #rng: Rng;

  constructor(a: ArrayLike<number>, b: ArrayLike<number>, seed: number) {
    this.#rng = new Rng(seed);
    for (let side = 0; side < 2; side++) {
      const board = side ? b : a, lv = traitCounts(board).map(traitLevel);
      this.#regen[side] = TRAITS[GROVE]!.levels[lv[GROVE]!]!;
      for (let slot = 0; slot < 20; slot++) {
        const v = board[slot]!;
        if (!v || this.n >= CAP) continue;
        const i = this.n++, d = UNITS[kindOf(v)]!, power = STAR_POWER[starOf(v)]!;
        const bonus = (t: number): number => TRAITS[t]!.levels[d.traits.includes(t) ? lv[t]! : 0]!;
        this.#role[i] = d.role;
        this.kind[i] = kindOf(v); this.star[i] = starOf(v); this.side[i] = side;
        this.hp[i] = this.maxHp[i] = Math.round(d.hp * power);
        this.shield[i] = Math.round(this.maxHp[i]! * bonus(WARDEN));
        this.#dmg[i] = d.dmg * power * bonus(HUNTER);
        this.#every[i] = Math.round(d.atk / bonus(SWIFT));
        this.#charge[i] = bonus(MYSTIC);
        this.#dodge[i] = bonus(RASCAL);
        this.cool[i] = 10;
        this.cell[i] = this.from[i] = cellOf(slot, side);
        this.target[i] = -1;
        this.#occ[this.cell[i]!] = i;
      }
    }
    this.#check();
  }

  /** Runs to the end and returns the winner. */
  run(): number {
    while (this.winner < 0) this.step();
    return this.winner;
  }

  survivors(side: number): number {
    let k = 0;
    for (let i = 0; i < this.n; i++) if (this.side[i] === side && this.hp[i]! > 0) k++;
    return k;
  }

  step(): void {
    this.events.length = 0;
    if (this.impacts) this.impacts.length = 0;
    if (this.winner >= 0) return;
    this.tick++;
    this.#land();
    if (this.tick === 8) this.#leaps();
    if (this.tick % TICKS === 0 && this.tick < LATE) {
      for (let i = 0; i < this.n; i++) if (this.hp[i]! > 0) this.#heal(i, this.maxHp[i]! * this.#regen[this.side[i]!]!, false);
    }
    if (this.tick % 10 === 0) for (let i = 0; i < this.n; i++) if (this.hp[i]! > 0) this.#gain(i, ROLES[this.#role[i]!]!.wait / 2);
    // A coin decides who goes first. Simply alternating favours one side, because attack times are often even.
    const forward = this.#rng.next() < 0.5;
    for (let k = 0; k < this.n; k++) this.#act(forward ? k : this.n - 1 - k);
    this.#check();
  }

  #check(): void {
    const a = this.survivors(0), b = this.survivors(1);
    if (a && b && this.tick < LIMIT) return;
    if (a && b) {
      let d = 0;
      for (let i = 0; i < this.n; i++) if (this.hp[i]! > 0) d += (this.side[i] ? -1 : 1) * this.hp[i]!;
      this.winner = d > 0 ? 0 : d < 0 ? 1 : 2;
    } else this.winner = a ? 0 : b ? 1 : 2;
  }

  #emit(type: number, a: number, b: number, v: number): void { this.events.push(type, a, b, v); }

  #act(i: number): void {
    if (this.hp[i]! <= 0) return;
    if (this.stun[i]! > 0) { this.stun[i]!--; return; }
    if (this.cool[i]! > 0) this.cool[i]!--;
    if (this.tick < this.moveAt[i]! + this.moveFor[i]!) return;
    const range = UNITS[this.kind[i]!]!.range, here = this.cell[i]!;
    let t = this.target[i]!;
    const held = t >= 0 && this.hp[t]! > 0 && this.tick < this.provoked[i]!;
    if (!held && (t < 0 || this.hp[t]! <= 0 || this.tick < this.hidden[t]! || dist(here, this.cell[t]!) > range)) t = this.target[i] = this.#nearest(i);
    if (t < 0) return;
    if (dist(here, this.cell[t]!) > range) return this.#walk(i, t);
    if (this.cool[i]! > 0) return;
    this.cool[i] = this.tick < this.fast[i]! ? Math.round(this.#every[i]! / this.#haste[i]!) : this.#every[i]!;
    if (this.mana[i]! >= MANA) return this.#cast(i, t);
    this.#gain(i, ROLES[this.#role[i]!]!.hit);
    if (range > 1) this.#shoot(i, t, this.#dmg[i]!, -1);
    else { this.#emit(EV_SWING, i, t, 0); this.#hurt(i, t, this.#dmg[i]!, true); }
  }

  #nearest(i: number): number {
    let best = -1, bd = 99;
    for (let j = 0; j < this.n; j++) {
      if (this.side[j] === this.side[i] || this.hp[j]! <= 0) continue;
      if (this.tick < this.hidden[j]!) continue;
      // At equal distance tanks draw the attack, then whoever has the least health.
      const d = dist(this.cell[i]!, this.cell[j]!) * 2 - (this.#role[j] === TANK ? 1 : 0);
      if (d < bd || (d === bd && this.hp[j]! < this.hp[best]!)) { bd = d; best = j; }
    }
    return best;
  }

  /** One hex along the shortest free path to the target. */
  #walk(i: number, t: number): void {
    const f = this.#field.fill(99), q = this.#queue, turn = this.side[i]! * 3;
    let head = 0, tail = 0;
    f[this.cell[t]!] = 0; q[tail++] = this.cell[t]!;
    while (head < tail) {
      const c = q[head++]!;
      for (let k = 0; k < 6; k++) {
        const m = NEAR[c * 6 + ((k + turn) % 6)]!;
        if (m < 0 || f[m]! < 99 || this.#occ[m]! >= 0) continue;
        f[m] = f[c]! + 1; q[tail++] = m;
      }
    }
    const here = this.cell[i]!;
    let to = -1, best = 99;
    for (let k = 0; k < 6; k++) {
      const m = NEAR[here * 6 + ((k + turn) % 6)]!;
      if (m < 0 || this.#occ[m]! >= 0) continue;
      // Boxed in: shuffle closer if possible, and otherwise wait.
      const d = f[m]! < 99 ? f[m]! : dist(m, this.cell[t]!) < dist(here, this.cell[t]!) ? 98 : 99;
      if (d < best) { best = d; to = m; }
    }
    if (to >= 0) this.#moveTo(i, to, 9);
    else this.target[i] = -1;
  }

  #moveTo(i: number, to: number, ticks: number): void {
    this.#occ[this.cell[i]!] = -1; this.#occ[to] = i;
    this.from[i] = this.cell[i]!; this.cell[i] = to;
    this.moveAt[i] = this.tick; this.moveFor[i] = ticks;
  }

  /** Assassins jump behind the enemy just after the fight starts. Everyone picks before anyone moves. */
  #leaps(): void {
    const aims = [...this.kind.keys()].map((i) => (i < this.n && this.hp[i]! > 0 && this.#role[i] === ASSASSIN ? this.#furthest(i) : -1)), forward = this.#rng.next() < 0.5;
    for (let k = 0; k < this.n; k++) {
      const i = forward ? k : this.n - 1 - k, far = aims[i]!;
      if (far < 0) continue;
      for (let m = 0; m < 6; m++) {
        const c = NEAR[this.cell[far]! * 6 + ((m + this.side[i]! * 3) % 6)]!;
        if (c < 0 || this.#occ[c]! >= 0) continue;
        this.#moveTo(i, c, 10); this.target[i] = far;
        this.#emit(EV_LEAP, i, far, 0);
        break;
      }
    }
  }

  #furthest(i: number): number {
    let far = -1, fd = -1;
    for (let j = 0; j < this.n; j++) {
      if (this.side[j] === this.side[i] || this.hp[j]! <= 0 || this.tick < this.hidden[j]!) continue;
      const d = dist(this.cell[i]!, this.cell[j]!);
      if (d > fd) { fd = d; far = j; }
    }
    return far;
  }

  /** Hits every enemy within reach, and stuns them for a while if asked. */
  #around(i: number, reach: number, dmg: number, stun: number): void {
    const here = this.cell[i]!;
    for (let j = 0; j < this.n; j++) {
      if (this.side[j] === this.side[i] || this.hp[j]! <= 0 || dist(here, this.cell[j]!) > reach) continue;
      if (stun) this.stun[j] = Math.max(this.stun[j]!, stun);
      this.#hurt(i, j, dmg, false);
    }
  }
  #hurry(i: number, times: number, ticks: number): void { this.#haste[i] = times; this.fast[i] = this.tick + ticks; }

  #cast(i: number, t: number): void {
    const skill = UNITS[this.kind[i]!]!.skill, dmg = this.#dmg[i]!, mine = this.side[i]!;
    this.mana[i] = 0;
    this.#emit(EV_CAST, i, t, skill);
    if (skill === SHIELD) this.shield[i]! += Math.round(this.maxHp[i]! * 0.35);
    else if (skill === STRIKE) this.#hurt(i, t, dmg * 3.2, false);
    else if (skill === EXECUTE) this.#hurt(i, t, dmg * (this.hp[t]! < this.maxHp[t]! * 0.4 ? 4.4 : 2.2), false);
    else if (skill === CLEAVE) this.#around(i, 1, dmg * 2, 0);
    else if (skill === SLAM) this.#around(i, 1, dmg * 1.8, 12);
    else if (skill === QUAKE) this.#around(i, 2, dmg * 1.4, 10);
    else if (skill === RAGE) this.#hurry(i, 1.8, 80);
    else if (skill === VENOM) this.#shoot(i, t, dmg * 1.2, VENOM);
    else if (skill === SNIPE) this.#shoot(i, Math.max(this.#furthest(i), 0), dmg * 3.2, SNIPE);
    else if (skill === DRAIN) { this.#hurt(i, t, dmg * 2.6, false); this.#heal(i, dmg * 1.8, true); }
    else if (skill === VANISH) {
      this.#hurt(i, t, dmg * 2.6, false);
      this.hidden[i] = this.tick + 30;
      for (let j = 0; j < this.n; j++) if (this.target[j] === i) this.target[j] = -1;
    } else if (skill === TAUNT) {
      this.shield[i]! += Math.round(this.maxHp[i]! * 0.25);
      for (let j = 0; j < this.n; j++) {
        if (this.side[j] === mine || this.hp[j]! <= 0 || dist(this.cell[i]!, this.cell[j]!) > 2) continue;
        this.target[j] = i; this.provoked[j] = this.tick + 60;
      }
    } else if (skill === RALLY) {
      for (let j = 0; j < this.n; j++) if (this.side[j] === mine && this.hp[j]! > 0 && dist(this.cell[i]!, this.cell[j]!) <= 2) this.#hurry(j, 1.5, 60);
    } else if (skill === NOVA) {
      for (let j = 0; j < this.n; j++) {
        if (this.hp[j]! <= 0) continue;
        if (this.side[j] === mine) this.#heal(j, dmg * 0.8, true); else this.#hurt(i, j, dmg * 0.9, false);
      }
    }
    else if (skill === STUN) this.#shoot(i, t, dmg * 1.6, STUN);
    else if (skill === BLAST) this.#shoot(i, t, dmg * 2.2, BLAST);
    else if (skill === HEAL) {
      let low = i;
      for (let j = 0; j < this.n; j++) {
        if (this.side[j] === mine && this.hp[j]! > 0 && this.hp[j]! / this.maxHp[j]! < this.hp[low]! / this.maxHp[low]!) low = j;
      }
      this.#heal(low, dmg * 5, true);
    } else if (skill === VOLLEY) {
      let left = 2;
      this.#shoot(i, t, dmg * 1.5, -1);
      for (let j = 0; j < this.n && left; j++) {
        if (j === t || this.side[j] === mine || this.hp[j]! <= 0 || dist(this.cell[i]!, this.cell[j]!) > 5) continue;
        this.#shoot(i, j, dmg * 1.5, -1); left--;
      }
    }
  }

  #shoot(i: number, t: number, dmg: number, skill: number): void {
    const flight = 3 + dist(this.cell[i]!, this.cell[t]!) * 2;
    this.#shots.push(this.tick + flight, i, t, dmg, skill);
    this.#emit(EV_SHOT, i, t, flight * 100 + skill + 1);
  }

  #land(): void {
    const s = this.#shots;
    if (!s.length) return;
    this.#shots = [];
    for (let k = 0; k < s.length; k += 5) {
      if (s[k]! > this.tick) { this.#shots.push(s[k]!, s[k + 1]!, s[k + 2]!, s[k + 3]!, s[k + 4]!); continue; }
      const i = s[k + 1]!, t = s[k + 2]!, dmg = s[k + 3]!, skill = s[k + 4]!;
      if (skill === BLAST) {
        const at = this.cell[t]!;
        for (let j = 0; j < this.n; j++) {
          if (this.side[j] !== this.side[i] && dist(at, this.cell[j]!) <= 1) this.#hurt(i, j, j === t ? dmg : dmg * 0.6, false);
        }
        continue;
      }
      if (skill === STUN && this.hp[t]! > 0) this.stun[t] = Math.max(this.stun[t]!, 25);
      this.#hurt(i, t, skill === VENOM ? dmg + this.maxHp[t]! * 0.12 : dmg, skill < 0);
    }
  }

  #gain(i: number, v: number): void { this.mana[i] = Math.min(MANA, this.mana[i]! + v * this.#charge[i]!); }

  #heal(i: number, v: number, show: boolean): void {
    const add = Math.round(Math.min(v, this.maxHp[i]! - this.hp[i]!));
    if (add <= 0) return;
    this.hp[i]! += add;
    if (show) this.#emit(EV_HEAL, i, i, add);
  }

  #hurt(i: number, t: number, raw: number, canDodge: boolean): void {
    if (this.hp[t]! <= 0) return;
    if (canDodge && this.#dodge[t]! > 0 && this.#rng.next() < this.#dodge[t]!) return this.#emit(EV_DODGE, t, i, 0);
    // Long fights heat up so that they always finish.
    const v = Math.round(this.tick > LATE ? raw * (1 + (this.tick - LATE) / 40) : raw);
    const soak = Math.min(this.shield[t]!, v);
    const healthBefore = this.hp[t]!;
    this.shield[t]! -= soak;
    this.hp[t] = Math.max(0, this.hp[t]! - (v - soak));
    this.#gain(t, (ROLES[this.#role[t]!]!.hurt * v) / this.maxHp[t]!);
    if (this.#role[i] === FIGHTER && this.hp[i]! > 0) this.#heal(i, v * 0.1, false);
    if (this.impacts) {
      this.impacts[this.events.length] = healthBefore - this.hp[t]!;
      this.impacts[this.events.length + 1] = soak;
    }
    this.#emit(EV_HIT, t, i, v);
    if (this.hp[t]! > 0) return;
    this.#occ[this.cell[t]!] = -1;
    this.#emit(EV_DEATH, t, i, 0);
  }
}
