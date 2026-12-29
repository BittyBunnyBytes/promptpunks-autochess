import { expect, test } from 'vitest';
import { COMMANDERS, lineup } from '../src/shared/commanders.js';

test('dailies share the commanders out evenly', () => {
  const seen = new Set<string>();
  for (let day = 20_000; day < 20_120; day++) {
    const l = lineup(day);
    expect(new Set(l).size).toBe(4);
    expect(l.every((c) => COMMANDERS[c])).toBe(true);
    seen.add(l.join());
    const five = [0, 1, 2, 3, 4].map((k) => lineup(day + k));
    expect(new Set(five.map((f) => f[0])).size).toBe(5);
  }
  expect(seen.size).toBe(120);
  // Whoever is picked leads, and nobody appears twice.
  for (let day = 20_000; day < 20_120; day++) for (let who = 0; who < 5; who++) {
    const l = lineup(day, who);
    expect(l[0]).toBe(who); expect(l).toHaveLength(4); expect(new Set(l).size).toBe(4);
  }
  for (let day = 20_000; day < 20_120; day += 5) {
    const resting = [0, 1, 2, 3, 4].map((k) => [0, 1, 2, 3, 4].find((c) => !lineup(day + k).includes(c)));
    expect(new Set(resting).size).toBe(5);
  }
});
