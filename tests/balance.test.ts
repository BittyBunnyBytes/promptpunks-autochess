import { expect, it } from 'vitest';
import { Battle } from '../src/shared/battle.js';
import { spotFor } from '../src/shared/match.js';
import { ASSASSIN, BY_COST, ROLES, Rng, SKILLS, TANK, TRAITS, UNITS, pack } from '../src/shared/units.js';
import { TARGET, measure } from '../tools/balance.js';

it('has a complete roster', () => {
  expect(UNITS).toHaveLength(18);
  expect(new Set(UNITS.map((u) => u.name)).size).toBe(18);
  // Every ability belongs to exactly one unit.
  expect(new Set(UNITS.map((u) => u.skill)).size).toBe(SKILLS.length);
  TRAITS.forEach((_, t) => expect(UNITS.filter((u) => u.traits.includes(t))).toHaveLength(6));
  for (let a = 0; a < 6; a++) for (let b = a + 1; b < 6; b++) expect(UNITS.some((u) => u.traits.includes(a) && u.traits.includes(b))).toBe(true);
  ROLES.forEach((_, r) => expect(UNITS.filter((u) => u.role === r).length).toBeGreaterThanOrEqual(3));
  expect(BY_COST.map((c) => c.length)).toEqual([7, 6, 3, 2]);
});
it('makes units of one price equally strong', () => {
  const m = measure(24_000, 5);
  UNITS.forEach((u, i) => expect(Math.abs(m.units[i]! / TARGET[u.cost]! - 1), `${u.name} is ${m.units[i]!.toFixed(2)}, wanted ${TARGET[u.cost]}`).toBeLessThan(0.12));
  m.traits.forEach(([two, four], t) => { expect(two, TRAITS[t]!.name).toBeGreaterThan(1.02); expect(two).toBeLessThan(1.35); expect(four).toBeGreaterThan(1.3); expect(four).toBeLessThan(2.1); });
}, 20_000);
it('gives neither side an edge, even to teams that leap', () => {
  const r = new Rng(3), kinds = UNITS.map((_, i) => i), divers = kinds.filter((k) => UNITS[k]!.role === ASSASSIN), tanks = kinds.filter((k) => UNITS[k]!.role === TANK);
  const team = (): Uint8Array => { const b = new Uint8Array(20); for (const k of [tanks[r.int(tanks.length)]!, ...divers]) b[spotFor(b, k)] = pack(k, 1 + r.int(2)); return b; };
  let first = 0, all = 0;
  for (let i = 0; i < 1500; i++) { const a = team(), b = team(); for (const [x, y] of [[a, b], [b, a]] as const) { const w = new Battle(x, y, i).run(); if (w < 2) { all++; if (!w) first++; } } }
  expect(first / all).toBeGreaterThan(0.46); expect(first / all).toBeLessThan(0.54);
});
