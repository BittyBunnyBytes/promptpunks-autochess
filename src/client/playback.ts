import { Battle, TICKS } from '../shared/battle.js';
import type { Fight } from '../shared/match.js';
import { Recap } from './recap.js';

// Avoid an additional display frame when repeated subtraction leaves a tiny positive remainder.
const EPS = 1e-9;
type Transition = 'playing' | 'result' | 'done';

/**
 * The rules have already scored this fight. Reproduce its ticks for presentation only.
 * An early skip still observes every tick, without emitting queued sound or animation.
 * Intro and result holds use display seconds, independent of battle speed.
 */
export class Playback {
  readonly battle: Battle;
  readonly recap: Recap;
  #phase: 'intro' | Transition = 'intro';
  #clock = 0;
  #hold: number;
  #skipped = false;

  constructor(readonly fight: Fight, intro = 0.34, readonly resultTime = 1.65) {
    this.battle = new Battle(fight.a, fight.b, fight.seed);
    this.battle.impacts = [];
    this.recap = new Recap(this.battle);
    this.#hold = intro;
  }

  get now(): number { return this.battle.tick + (this.#phase === 'playing' ? this.#clock * TICKS : 0); }
  get skipped(): boolean { return this.#skipped; }
  skip(): void { if (this.#phase === 'intro' || this.#phase === 'playing') this.#skipped = true; }

  /** Report each transition once. Callers may close a displayed result immediately. */
  advance(dt: number, speed: number, react: (battle: Battle) => void): Transition | undefined {
    if (this.#phase === 'done') return;
    if (this.#phase === 'result' || (this.#phase === 'intro' && !this.#skipped)) {
      this.#hold -= dt;
      if (this.#hold > EPS) return;
      this.#phase = this.#phase === 'intro' ? 'playing' : 'done';
      return this.#phase;
    }

    this.#clock += dt * speed;
    const b = this.battle;
    while (b.winner < 0 && (this.#skipped || this.#clock + EPS >= 1 / TICKS)) {
      if (!this.#skipped) this.#clock = Math.max(0, this.#clock - 1 / TICKS);
      b.step();
      this.recap.observe(b);
      if (!this.#skipped) react(b);
    }
    if (b.winner < 0) return;
    this.#phase = 'result';
    this.#hold = this.#skipped ? 0.95 : this.resultTime;
    return this.#phase;
  }
}
