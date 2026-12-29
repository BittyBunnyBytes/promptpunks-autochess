import { describe, expect, it } from 'vitest';
import { Playback } from '../src/client/playback.js';
import { Recap } from '../src/client/recap.js';
import { Battle } from '../src/shared/battle.js';
import { Match, READY, type Fight } from '../src/shared/match.js';

function fixture(): Fight {
  const f = Match.replay(1891477712, [1, 3]).act(READY);
  if (typeof f !== 'object') throw Error('Invalid test position');
  return f;
}

describe('playback', () => {
  it.each([
    { speed: 1, dt: 1 / 60, skipAt: Infinity },
    { speed: 2, dt: 1 / 30, skipAt: Infinity },
    { speed: 2, dt: 0.1, skipAt: Infinity },
    { speed: 1, dt: 1 / 30, skipAt: 0 },
    { speed: 2, dt: 0.1, skipAt: 80 },
  ])('matches the original at $speed×, frame $dt, skip tick $skipAt', ({ speed, dt, skipAt }) => {
    const f = fixture(), ref = new Battle(f.a, f.b, f.seed), recap = new Recap(ref);
    while (ref.winner < 0) { ref.step(); recap.observe(ref); }
    const replay = new Playback(f), changes: string[] = [];
    let heard = 0, atResult = 0, i = 0;
    for (; i < 1500; i++) {
      if (replay.battle.tick >= skipAt) replay.skip();
      const change = replay.advance(dt, speed, () => { heard++; });
      if (change) changes.push(change);
      if (change === 'result') {
        atResult = i;
        expect(replay.now).toBe(ref.tick);
        replay.skip(); // A second tap cannot replay the result or change its hold.
      }
      if (change === 'done') break;
    }
    expect(changes).toEqual(skipAt === 0 ? ['result', 'done'] : ['playing', 'result', 'done']);
    expect(replay.skipped).toBe(Number.isFinite(skipAt));
    expect(heard).toBe(Math.min(skipAt, ref.tick));
    expect((i - atResult) * dt).toBeCloseTo(Math.ceil((replay.skipped ? 0.95 : 1.65) / dt - 1e-8) * dt, 5);
    expect(replay.battle.winner).toBe(f.winner);
    expect(replay.recap.summary(replay.battle)).toEqual(recap.summary(ref));
    expect(replay.advance(1, speed, () => { throw Error('advanced after done'); })).toBeUndefined();
  });

  it('shows a result even if no tick is necessary', () => {
    const f = new Match(18).act(READY) as Fight;
    const p = new Playback(f);
    p.skip();
    expect(p.advance(0.01, 1, () => { throw Error('spurious effect'); })).toBe('result');
    expect(p.now).toBe(0);
    expect(p.battle.winner).toBe(f.winner);
  });
});
