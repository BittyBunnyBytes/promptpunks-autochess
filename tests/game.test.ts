import { describe, expect, it } from 'vitest';
import { Battle } from '../src/shared/battle.js';
import { BENCH, BUY, Match, READY, REROLL, SELL, boardCount, moveCode, teamCap } from '../src/shared/match.js';
import { Rng, UNITS, kindOf, pack, starOf } from '../src/shared/units.js';

/** Plays legal random moves, always ending the round eventually. */
function randomMatch(seed: number): Match {
  const m = new Match(seed), r = new Rng(seed * 7 + 1);
  for (let i = 0; !m.over && i < 1400; i++) {
    const x = r.next();
    m.act(x < 0.55 ? BUY + r.int(3) : x < 0.62 ? REROLL : x < 0.65 ? SELL + r.int(25) : x < 0.85 ? moveCode(r.int(25), r.int(25)) : READY);
  }
  return m;
}
/** Buys twins first and never rearranges. */
export function simpleMatch(seed: number): Match {
  const m = new Match(seed);
  while (!m.over) {
    for (;;) {
      const opts = [0, 1, 2].filter((i) => m.canBuy(i));
      if (!opts.length) break;
      const twin = opts.find((i) => m.me.slots.includes(pack(m.me.shop[i]!, 1)));
      m.act(BUY + (twin ?? opts[0]!));
    }
    m.act(READY);
  }
  return m;
}
const randomBoard = (r: Rng, n: number): Uint8Array => {
  const b = new Uint8Array(20);
  while (n) { const s = r.int(20); if (!b[s]) { b[s] = pack(r.int(UNITS.length), 1 + r.int(3)); n--; } }
  return b;
};

describe('battle', () => {
  it('always ends, and gives the same result every time', () => {
    const r = new Rng(5);
    for (let i = 0; i < 300; i++) {
      const a = randomBoard(r, 1 + r.int(6)), b = randomBoard(r, 1 + r.int(6));
      const x = new Battle(a, b, i), y = new Battle(a, b, i);
      expect(x.run()).toBe(y.run());
      expect([...x.hp, x.tick]).toEqual([...y.hp, y.tick]);
      const cells = [...x.cell].filter((_, k) => k < x.n && x.hp[k]! > 0);
      expect(new Set(cells).size).toBe(cells.length);
    }
  });
  it('does not favour a side', () => {
    const r = new Rng(9);
    let first = 0, second = 0;
    for (let i = 0; i < 1500; i++) {
      const a = randomBoard(r, 5), b = randomBoard(r, 5);
      const x = new Battle(a, b, i).run(), y = new Battle(b, a, i).run();
      first += Number(x === 0) + Number(y === 0); second += Number(x === 1) + Number(y === 1);
    }
    console.log('side wins', first, second);
    expect(first / (first + second)).toBeGreaterThan(0.47);
    expect(first / (first + second)).toBeLessThan(0.53);
  });
  it('an empty board loses', () => {
    const a = new Uint8Array(20), b = new Uint8Array(20); b[2] = pack(0, 1);
    expect(new Battle(a, b, 1).run()).toBe(1);
  });
});

describe('match', () => {
  it('replays to exactly the same score', () => {
    for (let s = 1; s < 60; s++) {
      const m = randomMatch(s), n = Match.replay(s, m.log);
      expect(m.over).toBe(true);
      expect([n.score, n.place, n.round, n.me.credits, ...n.me.slots]).toEqual([m.score, m.place, m.round, m.me.credits, ...m.me.slots]);
    }
  });
  it('keeps to the rules under random play', () => {
    for (let s = 1; s < 40; s++) {
      const m = new Match(s), r = new Rng(s);
      for (let i = 0; !m.over && i < 600; i++) {
        m.act(r.next() < 0.1 ? READY : r.int(655));
        for (const p of m.players) {
          expect(p.credits).toBeGreaterThanOrEqual(0);
          if (p.hp > 0) expect(boardCount(p)).toBeLessThanOrEqual(teamCap(m.round));
          for (const v of p.slots) if (v) expect(kindOf(v) < UNITS.length && starOf(v) <= 4).toBe(true);
        }
      }
    }
  });
  it('merges two of a kind into the next star', () => {
    const m = new Match(3);
    m.me.slots.fill(0); m.me.credits = 50;
    m.me.slots[7] = pack(4, 1); m.me.slots[BENCH] = pack(4, 2);
    m.me.shop = [4, 0, 0];
    expect(m.act(BUY)).toBe(true);
    expect([...m.me.slots].filter(Boolean)).toEqual([pack(4, 3)]);
    expect(m.merges.length).toBe(2);
    expect(m.me.credits).toBe(50 - 2 + 2);
  });
  it('refuses illegal moves without changing anything', () => {
    const m = new Match(4); m.me.credits = 0;
    for (const bad of [BUY, REROLL, SELL + 3, moveCode(0, 1), -1, 655, 1.5, NaN]) expect(m.act(bad)).toBe(false);
    expect(m.log).toEqual([]);
  });
  it('is winnable but not automatic', () => {
    const places = [0, 0, 0, 0, 0], N = 300; let rounds = 0, slow = 0;
    const picks = new Array(UNITS.length).fill(0);
    for (let s = 1; s <= N; s++) {
      const t = performance.now(), m = simpleMatch(s * 977);
      slow = Math.max(slow, performance.now() - t);
      places[m.place]!++; rounds += m.round;
      for (const p of m.players) if (p.hp > 0) for (const v of p.slots.slice(0, 20)) if (v) picks[kindOf(v)]++;
    }
    console.log('places', places.slice(1), 'mean rounds', rounds / N, 'slowest match ms', slow.toFixed(1), 'on winning boards', UNITS.map((u, i) => `${u.name}:${picks[i]}`).join(' '));
    expect(places[1]! / N).toBeGreaterThan(0.1);
    expect(places[1]! / N).toBeLessThan(0.6);
  });
});
