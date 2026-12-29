import { expect, test } from 'vitest';
import { trace } from '../src/client/opening.js';
import { predictOffer, rehearsal } from '../src/client/planning.js';
import { compare } from '../src/client/results.js';
import { Recap } from '../src/client/recap.js';
import { Battle, EV_HIT } from '../src/shared/battle.js';
import { BUY, Match, READY, REROLL, moveCode, type Fight } from '../src/shared/match.js';
import { kindOf, starOf, UNITS } from '../src/shared/units.js';

function play(m: Match): Fight {
  const f = m.act(READY);
  if (typeof f !== 'object') throw Error('Expected a fight');
  return f;
}

test('a cross-bench chain previews the final twin and refunds every step', () => {
  const m = Match.replay(638121633, [1, 3, 1, 0, 1, 3, 1, 3, 0, 2, 1]);
  const kind = m.me.shop[1]!;
  expect(predictOffer(m, kind)).toEqual({ slot: 7, star: 4 });
  expect(m.me.credits).toBe(2);
  expect(m.act(BUY + 1)).toBe(true);
  expect(m.merges.map(x => x.slot)).toEqual([20, 6, 7]);
  expect(m.me.credits).toBe(3);
  expect(m.me.slots[20] || m.me.slots[6]).toBe(0);
  expect(starOf(m.me.slots[7]!)).toBe(4);
  expect(kindOf(m.me.slots[7]!)).toBe(kind);
  expect(predictOffer(m, kind).star).toBe(1);
});

test('a shop preview is read-only and agrees with the actual purchase on each card', () => {
  for (let seed = 1; seed <= 24; seed++) {
    const live = new Match(seed);
    for (let step = 0; step < 8; step++) {
      const before = JSON.stringify(live);
      for (const [i, kind] of live.me.shop.entries()) {
        const { slot, star } = predictOffer(live, kind);
        const copy = Match.replay(seed, live.log);
        expect(copy.act(BUY + i)).toBe(live.canBuy(i));
        if (!live.canBuy(i)) continue;
        const value = copy.me.slots[slot]!;
        expect([kindOf(value), starOf(value)]).toEqual([kind, star]);
        expect(copy.me.credits).toBe(live.me.credits - UNITS[kind]!.cost + star - 1);
      }
      expect(JSON.stringify(live)).toBe(before);
      const pick = live.me.shop.findIndex((_, i) => live.canBuy(i));
      if (pick < 0 || !live.act(BUY + pick)) break;
    }
  }
});

test('recap comparison uses actual hearts lost even if the nominal hit was larger', () => {
  const f = play(Match.replay(18, [1, 1]));
  const b = new Battle(f.a, f.b, f.seed), r = new Recap(b);
  while (b.winner < 0) { b.step(); r.observe(b); }
  const original = { f, story: r.summary(b), cost: '', lost: 2 };
  expect(compare(original, { ...original, lost: 1 })).toBe('Your hearts lost · 2 → 1');
  expect(compare(original, { ...original, f: { ...f, loss: f.loss + 1 } })).toMatch(/^Same recap/);
});

test('one opening trace and one rehearsal agree on the leap and preserve real play', () => {
  const live = Match.replay(18, [1, 1]);
  const before = JSON.stringify(live);
  expect(trace(live)?.text).toBe('Their Shade leaps toward your Volley');
  expect(JSON.stringify(live)).toBe(before);
  const prev = play(live);
  expect(prev.winner).toBe(1);
  expect(live.act(BUY)).toBe(true);
  expect(live.act(REROLL)).toBe(true);
  const saved = JSON.stringify(live);
  expect(play(rehearsal(live, prev))).toEqual(prev);
  const trial = rehearsal(live, prev);
  expect(trial.act(moveCode(17, 2))).toBe(true);
  expect(trace(trial)?.text).toBe('Their Shade leaps toward your Aegis');
  const f = play(trial);
  expect([f.seed, f.b, f.rival, f.winner]).toEqual([prev.seed, prev.b, prev.rival, 0]);
  expect(JSON.stringify(live)).toBe(saved);
});

test('rehearsal uses the filled board even when Ready deployed a reserve', () => {
  const m = Match.replay(18, [1, 1]);
  expect(m.act(moveCode(17, 20))).toBe(true);
  const before = m.me.slots.slice();
  const peek = m.opening();
  expect(m.me.slots).toEqual(before);
  expect(peek.survivors(0)).toBe(2);
  const prev = play(m);
  expect(play(rehearsal(m, prev))).toEqual(prev);
});

test('full blocks, split contacts and health hits remain distinct in a single battle', () => {
  const a = [1, 5], b = new Battle(a, a, 1), ref = new Battle(a, a, 1);
  b.impacts = [];
  const seen = new Set<string>();
  while (b.winner < 0) {
    b.step(); ref.step();
    expect(b.events).toEqual(ref.events);
    for (let k = 0; k < b.events.length; k += 4) if (b.events[k] === EV_HIT)
      seen.add([b.events[k + 3], b.impacts[k], b.impacts[k + 1]].join('/'));
  }
  for (const triple of ['60/0/60', '60/47/13', '60/60/0']) expect(seen.has(triple)).toBe(true);
  expect(b.winner).toBe(ref.winner);
});

test('a fallen shooter can win the last exchange without becoming a camera target', () => {
  const b = new Battle([30,38,50,37,9,14], [41,57,15,53,23,49], 330), r = new Recap(b);
  while (b.winner < 0) { b.step(); r.observe(b); }
  expect(r.summary(b).highlight).toBe(-1);
});

test('a close result survives a full fast-forward', () => {
  const f = play(Match.replay(1891477712, [1,3]));
  const b = new Battle(f.a, f.b, f.seed), r = new Recap(b);
  while (b.winner < 0) { b.step(); r.observe(b); }
  expect(r.summary(b)).toMatchObject({ at: 227, lead: 'Your Longshot held on · 7 HP', casts: 5 });
});
