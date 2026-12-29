import { describe, expect, it } from 'vitest';
import { MemoryKv } from '../src/dev/memory-kv.js';
import { createApi } from '../src/server/api.js';
import type { Finished } from '../src/shared/api.js';
import { Match, READY, BUY, dayOf, seedOf } from '../src/shared/match.js';

const NOW = Date.UTC(2026, 11, 28, 12), DAY = dayOf(NOW);
function played(day: number, buys: number): Match {
  const m = new Match(seedOf(day));
  while (!m.over) { for (let i = 0; i < buys; i++) m.act(BUY + i % 3); m.act(READY); }
  return m;
}
function host(user: { id: string; name: string } | null = { id: 't2_a', name: 'ann' }) {
  const kv = new MemoryKv(), who = { user };
  const api = createApi({ kv, now: () => NOW, user: () => who.user });
  const finish = (body: unknown) => api.request('/finish', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });
  return { kv, api, finish, who };
}

describe('api', () => {
  it('scores a match by replaying it, whatever score the browser claims', async () => {
    const h = host(), m = played(DAY, 6);
    const r = (await (await h.finish({ day: DAY, log: m.log, score: 999999 })).json()) as Finished;
    expect(r).toMatchObject({ score: m.score, place: m.place, best: m.score, rank: 1, saved: true, top: [{ name: 'ann', score: m.score }] });
  });
  it('keeps the best score and ranks players', async () => {
    const h = host(), good = played(DAY, 6), bad = played(DAY, 0);
    expect(good.score).toBeGreaterThan(bad.score);
    await h.finish({ day: DAY, log: good.log });
    expect(((await (await h.finish({ day: DAY, log: bad.log })).json()) as Finished).best).toBe(good.score);
    h.who.user = { id: 't2_b', name: 'bob' };
    expect(await (await h.finish({ day: DAY, log: bad.log })).json()).toMatchObject({ rank: 2, best: bad.score });
  });
  it('refuses anything that is not a finished match from today or yesterday', async () => {
    const h = host(), m = played(DAY, 6);
    for (const body of [
      { day: DAY + 1, log: m.log }, { day: DAY - 2, log: m.log }, { day: DAY, log: m.log.slice(0, -1) }, { day: DAY, log: [9999] },
      { day: DAY, log: [...m.log, 0] }, { day: DAY, log: 'x' }, { day: DAY, log: [null] }, { day: DAY, log: new Array(5000).fill(0) }, {}, 'nonsense', null,
    ]) expect((await h.finish(body)).status).toBe(400);
    expect(h.kv.z.get(`bb:scores:${DAY}`)?.size ?? 0).toBe(0);
  });
  it('lets signed-out visitors play without saving', async () => {
    const h = host(null);
    expect(await (await h.finish({ day: DAY, log: played(DAY, 6).log })).json()).toMatchObject({ saved: false, name: null, top: [] });
  });
});
