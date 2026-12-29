import { describe, expect, it, vi } from 'vitest';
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
  it('preserves the better score when two tabs submit at the same time', async () => {
    const h = host(), good = played(DAY, 6), bad = played(DAY, 0);
    const results = await Promise.all([good, bad].map((m) => h.finish({ day: DAY, log: m.log })));
    expect(results.map(r => r.status)).toEqual([200, 200]);
    expect(await (await h.api.request('/state')).json()).toMatchObject({
      best: good.score, rank: 1, top: [{ name: 'ann', score: good.score }],
    });
  });
  it('retries a conflicted write, including a higher score that arrives second', async () => {
    const h = host(), good = played(DAY, 6), bad = played(DAY, 0);
    const watch = vi.spyOn(h.kv, 'watch');
    const results = await Promise.all([bad, good].map(m => h.finish({ day: DAY, log: m.log })));
    expect(results.map(r => r.status)).toEqual([200, 200]);
    expect(watch).toHaveBeenCalledTimes(3);
    expect((await (await h.api.request('/state')).json()).best).toBe(good.score);
  });
  it('returns a retryable failure on sustained conflicts without claiming a save', async () => {
    const h = host(), m = played(DAY, 6);
    const tx = await h.kv.watch('test');
    const watch = vi.spyOn(h.kv, 'watch').mockResolvedValue({ ...tx, exec: async () => null });
    const failed = await h.finish({ day: DAY, log: m.log });
    expect(failed.status).toBe(503);
    expect(watch).toHaveBeenCalledTimes(3);
    expect(await (await h.api.request('/state')).json()).toMatchObject({ best: 0, top: [] });
    watch.mockRestore();
    expect((await h.finish({ day: DAY, log: m.log })).status).toBe(200);
  });
  it('retries nil replies and refuses to confirm a missing write', async () => {
    const h = host(), m = played(DAY, 6), body = { day: DAY, log: m.log };
    const tx = await h.kv.watch('test');
    const watch = vi.spyOn(h.kv, 'watch')
      .mockResolvedValueOnce({ ...tx, exec: async () => [null] })
      .mockResolvedValueOnce({ ...tx, exec: async () => [1] });
    expect((await h.finish(body)).status).toBe(503);
    expect(watch).toHaveBeenCalledTimes(2);
    expect(await (await h.finish(body)).json()).toMatchObject({ best: m.score, saved: true });
  });
  it('discards partial batches and expires the board and names on the same UTC boundary', async () => {
    const h = host(), m = played(DAY - 1, 6), body = { day: DAY - 1, log: m.log };
    const tx = await h.kv.watch('test'), discard = vi.spyOn(tx, 'discard');
    vi.spyOn(h.kv, 'watch').mockResolvedValueOnce({ ...tx, hSet: async () => { throw Error('unavailable'); } });
    expect((await h.finish(body)).status).toBe(503);
    expect(discard).toHaveBeenCalledOnce();
    expect(h.kv.z.get(`bb:scores:${DAY - 1}`)?.size ?? 0).toBe(0);
    expect((await h.finish(body)).status).toBe(200);
    for (const key of ['scores', 'names']) expect(h.kv.expiry.get(`bb:${key}:${DAY - 1}`)).toBe(36 * 3600);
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
