import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { restore, SAVE, save } from '../src/client/save.js';
import { BUY, Match, MAX_ACTIONS, READY, seedOf } from '../src/shared/match.js';

const today = 20500, seed = seedOf(today);
const files = new Map<string, string>();
beforeEach(() => {
  files.clear();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => files.get(key) ?? null,
    setItem: (key: string, s: string) => files.set(key, s),
    removeItem: (key: string) => files.delete(key),
  });
});
afterEach(() => vi.unstubAllGlobals());

it('reads existing daily saves and keeps practice independent of the date', () => {
  const m = Match.replay(seed, [BUY]);
  save(m, today, true);
  expect(restore(today)).toEqual({ daily: true, match: m });
  expect(restore(today + 1)).toBeUndefined();
  save(m, today, false);
  expect(restore(today + 1)).toEqual({ daily: false, match: m });
  while (!m.over) m.act(READY);
  save(m, today, true);
  expect(files.has(SAVE)).toBe(false);
  files.set(SAVE, JSON.stringify({ day: today, daily: true, seed, log: m.log }));
  expect(restore(today)).toBeUndefined();
});

it('rejects mismatched seeds, unusable logs and malformed storage without changing live rules', () => {
  const valid = { daily: true, day: today, seed, log: [BUY] };
  const replay = vi.spyOn(Match, 'replay');
  try {
    for (const bad of [{ seed: seed + 1 }, { seed: -1, daily: false }, { daily: 1 },
        { log: new Array(MAX_ACTIONS).fill(0) }, { log: '1' }, { log: {} }]) {
      files.set(SAVE, JSON.stringify({ ...valid, ...bad }));
      expect(restore(today)).toBeUndefined();
    }
    expect(replay).not.toHaveBeenCalled();
    files.set(SAVE, JSON.stringify({ ...valid, log: [5000] }));
    expect(restore(today)).toBeUndefined();
    files.set(SAVE, '{');
    expect(restore(today)).toBeUndefined();
  } finally { replay.mockRestore(); }
});

it('allows play with blocked storage', () => {
  vi.stubGlobal('localStorage', undefined);
  expect(restore(today)).toBeUndefined();
  expect(() => save(new Match(seed), today, true)).not.toThrow();
});
