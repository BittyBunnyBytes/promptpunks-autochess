import { expect, it } from 'vitest';
import { F_DIGIT, F_RING, F_SHARD } from '../src/client/art.js';
import { Effects } from '../src/client/effects.js';
import { MAX_FIGHTERS } from '../src/shared/battle.js';
import { WHITE, type Sprites } from '../src/engine/sprites.js';

function render(effects: Effects, dt: number, reduced = false) {
  const frames: Parameters<Sprites['add']>[] = [];
  effects.draw({ add: (...sprite) => { frames.push(sprite); } }, 50, dt, reduced);
  return frames;
}

it('bounds crowded bursts, drops expired effects and reuses buffers after clear', () => {
  const fx = new Effects(), storage = fx.sparks;
  expect(render(fx, 0)).toEqual([]);
  for (let i = 0; i < 300; i++) {
    fx.ring(i, 0, 1, WHITE);
    fx.spark(i, 0, 0, 0, 0.5, 5, WHITE);
  }
  const burst = render(fx, 0.1);
  expect(burst.filter(([frame]) => frame === F_RING)).toHaveLength(16);
  const sparks = burst.filter(([frame]) => frame === F_SHARD);
  expect(sparks).toHaveLength(256);
  expect(Math.min(...sparks.map(s => s[1]))).toBe(44);
  render(fx, 0.3);
  expect(render(fx, 0.01)).toHaveLength(256);
  render(fx, 0.1);
  expect(render(fx, 0)).toEqual([]);
  fx.spark(0, 0, 0, 0, 1, 5, WHITE);
  fx.number(0, 0, 0, 100, WHITE);
  fx.ring(0, 0, 1, WHITE);
  fx.clear();
  expect(render(fx, 0)).toEqual([]);
  expect(fx.sparks).toBe(storage);
});

it('keeps live effects across gaps, including a long-lived earlier spark', () => {
  const fx = new Effects();
  for (const n of [1, 0.1, 0.7]) fx.spark(n, 0, 0, 0, n, 5, WHITE);
  render(fx, 0.2);
  expect(render(fx, 0)).toHaveLength(2);
  render(fx, 0.55);
  expect(render(fx, 0)).toHaveLength(1);
  fx.spark(1, 1, 0, 0, 0.4, 5, WHITE);
  expect(render(fx, 0)).toHaveLength(2);
});

it('combines quick hits, keeps heals separate and holds labels still in reduced motion', () => {
  const fx = new Effects();
  fx.number(0, 45, 60, 100, WHITE);
  fx.number(0, 80, 100, 200, WHITE);
  fx.number(MAX_FIGHTERS, 45, 10, 400, WHITE);
  const frames = render(fx, 0.1, true);
  expect(frames.map(s => s.slice(0, 3))).toEqual([[F_DIGIT + 3, 45, 60], [F_DIGIT + 4, 45, 10]]);
  expect(render(fx, 0.1)[0]![2]).toBeLessThan(60);
  render(fx, 0.7);
  fx.number(0, 10, 5, 100, WHITE);
  expect(render(fx, 0)[0]!.slice(0, 3)).toEqual([F_DIGIT + 1, 10, 5]);
});
