import { Battle } from './battle.js';
import { ASSASSIN, BY_COST, MAX_STAR, Rng, UNITS, kindOf, pack, starOf, traitCounts } from './units.js';

/**
 * A whole match: four players, shops, merging and rounds. The player's moves
 * are whole numbers, so a match is just a seed and a list. The server replays
 * that list to work out the score and never trusts one sent by the browser.
 */
export const SLOTS = 25, BENCH = 20, START_HP = 10, INCOME = 5, RIVAL_INCOME = 4, REROLL_COST = 1;
export const READY = 0, BUY = 1, REROLL = 4, SELL = 5, MOVE = 30, MAX_ACTIONS = 1500;
export const moveCode = (from: number, to: number): number => MOVE + from * SLOTS + to;
const PLACE_SCORE = [0, 1000, 600, 350, 150];

export type Player = {
  hp: number; credits: number; wins: number;
  /** 0-19 board (front row first), 20-24 bench. */
  slots: Uint8Array; shop: number[]; rng: Rng;
};
export type Fight = { a: Uint8Array; b: Uint8Array; seed: number; rival: number; winner: number; loss: number; round: number };
export type Merge = { slot: number; value: number };

export const teamCap = (round: number): number => Math.min(6, round + 1);
export const boardCount = (p: Player): number => {
  let n = 0;
  for (let i = 0; i < BENCH; i++) if (p.slots[i]) n++;
  return n;
};
export const sellValue = (v: number): number => Math.max(1, (UNITS[kindOf(v)]!.cost - 1) * (1 << (starOf(v) - 1)));

/** Preview and purchase follow the same chain. Only a real buy needs all spent positions. */
export function placement(p: Player, round: number, kind: number, path?: Uint8Array) {
  let slot = -1, star = 1;
  while (star < MAX_STAR) {
    const twin = p.slots.indexOf(pack(kind, star));
    if (twin < 0) break;
    if (path) path[star - 1] = twin;
    slot = twin;
    star++;
  }
  if (slot < 0) slot = boardCount(p) < teamCap(round) ? spotFor(p.slots, kind) : p.slots.indexOf(0, BENCH);
  return { slot, star };
}

export class Match {
  round = 1;
  over = false;
  place = 0;
  score = 0;
  readonly log: number[] = [];
  readonly players: Player[];
  /** Rival the player meets this round. */
  rival = 1;
  /** Merges caused by the latest action, for drawing. */
  merges: Merge[] = [];
  readonly #path = new Uint8Array(MAX_STAR - 1);

  constructor(readonly seed: number) {
    this.players = [0, 1, 2, 3].map((i) => ({
      hp: START_HP, credits: 6, wins: 0, slots: new Uint8Array(SLOTS), shop: [], rng: new Rng((seed ^ Math.imul(i + 1, 0x9e3779b1)) | 0),
    }));
    this.#beginRound();
  }

  static replay(seed: number, log: readonly number[]): Match {
    const m = new Match(seed);
    for (const code of log) if (m.act(code) === false) throw new Error('illegal move');
    return m;
  }

  get me(): Player { return this.players[0]!; }

  /** Plays one move. Returns false if it is not allowed, or the fight when the round starts. */
  act(code: number): boolean | Fight {
    if (this.over || !Number.isInteger(code) || code < 0 || code >= MOVE + SLOTS * SLOTS || this.log.length >= MAX_ACTIONS) return false;
    this.merges = [];
    const p = this.me;
    let ok: boolean | Fight;
    if (code === READY) ok = this.#fight();
    else if (code < REROLL) ok = this.#buy(p, code - BUY);
    else if (code === REROLL) ok = this.#reroll(p);
    else if (code < MOVE) ok = this.#sell(p, code - SELL);
    else ok = this.#move(p, Math.floor((code - MOVE) / SLOTS), (code - MOVE) % SLOTS);
    if (ok) this.log.push(code);
    return ok;
  }

  canBuy(i: number): boolean {
    const p = this.me, kind = p.shop[i];
    return kind !== undefined && this.#canBuy(p, kind);
  }

  #canBuy(p: Player, kind: number): boolean {
    return p.credits >= UNITS[kind]!.cost && (p.slots.includes(pack(kind, 1)) || p.slots.indexOf(0, BENCH) >= 0 || this.#room(p));
  }
  #room(p: Player): boolean { return boardCount(p) < teamCap(this.round); }

  #deal(p: Player): void {
    // Better units turn up more often as the match goes on.
    const best = Math.min(0.1, Math.max(0, this.round - 2) * 0.02), rare = Math.min(0.2, 0.04 + this.round * 0.02), mid = 0.34;
    p.shop = [0, 0, 0].map(() => {
      const r = p.rng.next(), tier = BY_COST[r < best ? 3 : r < best + rare ? 2 : r < best + rare + mid ? 1 : 0]!;
      return tier[p.rng.int(tier.length)]!;
    });
  }

  #buy(p: Player, i: number): boolean {
    const kind = p.shop[i]!;
    if (!this.#canBuy(p, kind)) return false;
    const { slot, star } = placement(p, this.round, kind, this.#path);
    for (let i = 0; i < star - 1; i++) {
      const spent = this.#path[i]!;
      p.slots[spent] = 0;
      if (p === this.me) this.merges.push({ slot: spent, value: pack(kind, i + 2) });
    }
    p.credits += star - 1 - UNITS[kind]!.cost;
    p.slots[slot] = pack(kind, star);
    this.#deal(p);
    return true;
  }

  #reroll(p: Player): boolean {
    if (p.credits < REROLL_COST) return false;
    p.credits -= REROLL_COST;
    this.#deal(p);
    return true;
  }

  #sell(p: Player, slot: number): boolean {
    const v = p.slots[slot];
    if (!v) return false;
    p.slots[slot] = 0;
    p.credits += sellValue(v);
    return true;
  }

  canMove(from: number, to: number): boolean {
    return !this.over && this.log.length < MAX_ACTIONS && this.#legal(this.me, from, to);
  }
  #legal(p: Player, from: number, to: number): boolean {
    return Number.isInteger(from) && from >= 0 && from < SLOTS && Number.isInteger(to) && to >= 0 && to < SLOTS && !!p.slots[from] && from !== to &&
      (from < BENCH || to >= BENCH || !!p.slots[to] || this.#room(p));
  }
  #move(p: Player, from: number, to: number): boolean {
    if (!this.#legal(p, from, to)) return false;
    const a = p.slots[from]!, b = p.slots[to]!;
    p.slots[to] = a; p.slots[from] = b;
    return true;
  }

  /** Sends out anyone waiting on the bench while there is room. */
  #fill(p: Player): void {
    while (this.#room(p)) {
      let best = -1;
      for (let i = BENCH; i < SLOTS; i++) if (p.slots[i] && (best < 0 || power(p.slots[i]!) > power(p.slots[best]!))) best = i;
      if (best < 0) return;
      const v = p.slots[best]!;
      p.slots[best] = 0;
      p.slots[spotFor(p.slots, kindOf(v))] = v;
    }
  }

  #beginRound(): void {
    this.players.forEach((p, i) => {
      if (p.hp <= 0) return;
      if (this.round > 1) p.credits += i ? RIVAL_INCOME : INCOME;
      this.#deal(p);
      if (i) this.#rivalTurn(p);
    });
    // Meet each living rival in turn.
    const alive = [1, 2, 3].filter((i) => this.players[i]!.hp > 0);
    this.rival = alive[(this.round - 1) % alive.length] ?? 0;
  }

  /** Rivals follow the player's rules and prices, on a slightly smaller income. */
  #rivalTurn(p: Player): void {
    for (let guard = 0; guard < 40; guard++) {
      const counts = traitCounts(p.slots);
      let best = -1, value = 0;
      p.shop.forEach((kind, i) => {
        if (!this.#canBuy(p, kind)) return;
        const u = UNITS[kind]!, twin = p.slots.includes(pack(kind, 1));
        const v = (twin ? 9 : 0) + (this.#room(p) ? 5 : 0) + u.cost + counts[u.traits[0]]! + counts[u.traits[1]]! + p.rng.next() * 3;
        if (v > value) { value = v; best = i; }
      });
      if (best >= 0 && (value > 7.5 || p.credits > 7)) this.#buy(p, best);
      else if (p.slots.indexOf(0, BENCH) < 0) this.#sell(p, weakest(p, BENCH, SLOTS));
      else if (p.credits >= 4) this.#reroll(p);
      else break;
    }
    // Swap stronger units in from the bench, then line everyone up.
    for (;;) {
      let b = -1;
      for (let i = BENCH; i < SLOTS; i++) if (p.slots[i] && (b < 0 || power(p.slots[i]!) > power(p.slots[b]!))) b = i;
      const w = weakest(p, 0, BENCH);
      if (b < 0 || w < 0 || this.#room(p) || power(p.slots[b]!) <= power(p.slots[w]!)) break;
      this.#move(p, b, w);
    }
    this.#fill(p);
    const team = [...p.slots.slice(0, BENCH)].filter(Boolean).sort((a, b) => b - a);
    p.slots.fill(0, 0, BENCH);
    for (const v of team) p.slots[spotFor(p.slots, kindOf(v))] = v;
  }

  get battleSeed(): number { return (this.seed ^ Math.imul(this.round, 0x85ebca6b)) | 0; }

  /** Read-only peek for the local Focus comparison. Fill a copy of the player's board. */
  opening(): Battle {
    const p = { ...this.me, slots: this.me.slots.slice() };
    this.#fill(p);
    return new Battle(p.slots, this.players[this.rival]!.slots, this.battleSeed);
  }

  #fight(): Fight {
    const me = this.me, round = this.round, foe = this.players[this.rival]!;
    this.#fill(me);
    const seed = this.battleSeed;
    const fight = { a: me.slots.slice(0, BENCH), b: foe.slots.slice(0, BENCH), seed, rival: this.rival, round };
    const r = this.#resolve(me, foe, seed, true);
    // The other rivals fight each other. An odd one out meets a copy of the player's rival.
    const rest = [1, 2, 3].filter((i) => i !== this.rival && this.players[i]!.hp > 0).map((i) => this.players[i]!);
    if (rest.length === 2) this.#resolve(rest[0]!, rest[1]!, seed + 1, true);
    else if (rest.length === 1) this.#resolve(rest[0]!, foe, seed + 1, false);

    const alive = this.players.filter((p) => p.hp > 0).length;
    if (me.hp <= 0 || alive === 1) {
      this.over = true;
      this.place = me.hp > 0 ? 1 : alive + 1;
      this.score = PLACE_SCORE[this.place]! + Math.max(0, me.hp) * 25 + me.wins * 10;
    } else {
      this.round++;
      this.#beginRound();
    }
    return { ...fight, ...r };
  }

  /** Runs a fight and takes hearts from the loser. `both` is false when the second team is a copy. */
  #resolve(a: Player, b: Player, seed: number, both: boolean): { winner: number; loss: number } {
    const fight = new Battle(a.slots, b.slots, seed), winner = fight.run();
    const loss = winner > 1 ? 1 : 1 + Math.ceil(fight.survivors(winner) / 2) + (this.round > 7 ? 1 : 0);
    if (winner !== 0) a.hp = Math.max(0, a.hp - loss);
    if (winner !== 1 && both) b.hp = Math.max(0, b.hp - loss);
    if (winner === 0) a.wins++;
    if (winner === 1 && both) b.wins++;
    return { winner, loss };
  }
}

/** A sensible free place: tanks and fighters in front, assassins behind them, shooters at the back. */
export function spotFor(slots: ArrayLike<number>, kind: number): number {
  const u = UNITS[kind]!, rows = u.range > 1 ? [3, 2, 1, 0] : u.role === ASSASSIN ? [1, 2, 0, 3] : [0, 1, 2, 3];
  for (const r of rows) for (const c of [2, 1, 3, 0, 4]) if (!slots[r * 5 + c]) return r * 5 + c;
  return -1;
}
const power = (v: number): number => (1 << starOf(v)) * UNITS[kindOf(v)]!.cost;
function weakest(p: Player, from: number, to: number): number {
  let w = -1;
  for (let i = from; i < to; i++) if (p.slots[i] && (w < 0 || power(p.slots[i]!) < power(p.slots[w]!))) w = i;
  return w;
}

/** The day number (UTC) and its seed. Both sides can work these out, so play starts without waiting. */
export { dayOf } from './commanders.js';
export const seedOf = (day: number): number => new Rng(Math.imul(day, 0x9e3779b1)).int(0x7fffffff);
