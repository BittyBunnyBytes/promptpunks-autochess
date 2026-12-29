import { type Battle, EV_CAST, EV_DEATH, EV_DODGE, EV_HIT, EV_LEAP, TICKS } from '../shared/battle.js';
import { UNITS } from '../shared/units.js';

type Moment = { actor: number; other: number; tick: number };
const time = (tick: number): string => `${tick / TICKS}s`;

/** Observe every simulation tick, even when the player skips the animation. */
export class Recap {
  readonly #names: string[];
  readonly #fallen: [number, number] = [0, 0];
  #casts = 0;
  #opening = '';
  #leap = '';
  #first?: Moment;
  #last?: Moment;

  constructor(b: Battle) {
    this.#names = Array.from({ length: b.n }, (_, i) => {
      const kind = b.kind[i]!, side = b.side[i]!;
      const duplicate = b.kind.some((k, j) => j < b.n && j !== i && k === kind && b.side[j] === side);
      return `${side ? 'Their' : 'Your'} ${duplicate ? b.star[i] + '★ ' : ''}${UNITS[kind]!.name}`;
    });
  }

  observe(b: Battle): void {
    const e = b.events;
    for (let k = 0; k < e.length; k += 4) {
      const type = e[k], a = e[k + 1]!, other = e[k + 2]!;
      if (type === EV_CAST) this.#casts++;
      if (type === EV_DEATH) {
        // Death events identify the fallen fighter first, then the source.
        this.#fallen[b.side[a] as 0 | 1]++;
        this.#last = { actor: other, other: a, tick: b.tick };
        this.#first ??= this.#last;
      }
      if (type === EV_LEAP && !this.#leap) this.#leap = this.#line(a, 'leapt to', other, b.tick);
      if (!this.#opening && (type === EV_HIT || type === EV_DODGE)) {
        this.#opening = type === EV_HIT ? this.#line(other, 'hit', a, b.tick) : this.#line(a, 'dodged', other, b.tick);
      }
    }
  }

  #line(a: number, verb: string, other: number, tick: number): string {
    const target = this.#names[other]!.replace(/^[YT]/, c => c.toLowerCase());
    return `${this.#names[a]} ${verb} ${target} at ${time(tick)}`;
  }

  summary(b: Battle) {
    const hp = [0, 0];
    let standing = -1, count = 0;
    for (let i = 0; i < b.n; i++) {
      if (b.hp[i]! <= 0) continue;
      hp[b.side[i]!]! += b.hp[i]!;
      standing = i;
      count++;
    }
    const ko = (m: Moment) => this.#line(m.actor, 'KO’d', m.other, m.tick);
    const first = this.#first ? ko(this.#first) : this.#leap || this.#opening;
    const last = this.#last;
    let lead: string, highlight = -1;
    let detail = this.#leap !== first ? this.#leap : '';
    if (hp[0] && hp[1]) {
      lead = b.winner === 2 ? 'Time up · equal HP' : `Time up · ${b.winner ? 'they' : 'you'} led on HP`;
      detail = `Your team ${hp[0]} HP · Their team ${hp[1]} HP`;
    } else if (!count) {
      lead = b.n ? 'Both teams fell' : 'No fighters on the board';
    } else if (count === 1) {
      highlight = standing;
      lead = `${this.#names[standing]} held on · ${b.hp[standing]} HP`;
    } else {
      // A projectile can finish the fight after its shooter falls.
      if (last && b.hp[last.actor]! > 0 && b.side[last.actor] === b.winner) highlight = last.actor;
      lead = `${b.winner ? 'They' : 'You'} had ${count} fighters left`;
    }
    if (!detail && last && last !== this.#first) detail = ko(last);
    if (!detail && this.#opening !== first) detail = this.#opening;
    if (!detail) detail = b.tick ? `Fight lasted ${time(b.tick)}` : 'No combat';
    const fallen: [number, number] = [...this.#fallen];
    const opening = this.#leap || this.#opening;
    return { lead, detail, first, opening, highlight, at: b.tick, casts: this.#casts, fallen };
  }
}
