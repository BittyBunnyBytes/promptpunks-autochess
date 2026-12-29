import { Hono } from 'hono';
import type { Finish, Finished, State } from '../shared/api.js';
import { MAX_ACTIONS, Match, dayOf, seedOf } from '../shared/match.js';

/** The few Redis commands the game uses. */
export type Kv = {
  zAdd(key: string, ...m: { member: string; score: number }[]): Promise<unknown>;
  zScore(key: string, member: string): Promise<number | undefined>;
  zRank(key: string, member: string): Promise<number | undefined>;
  zCard(key: string): Promise<number>;
  zRange(key: string, from: number, to: number, o: { by: 'rank'; reverse: boolean }): Promise<{ member: string; score: number }[]>;
  hSet(key: string, f: Record<string, string>): Promise<unknown>;
  hMGet(key: string, f: string[]): Promise<(string | null)[]>;
  expire(key: string, secs: number): Promise<unknown>;
};
export type User = { id: string; name: string };
export type Deps = { kv: Kv; user(): User | null; now(): number };

/** Scores and names are deleted three days later, so nothing about a player is kept for long. */
const KEEP = 3 * 86_400;
const scores = (day: number): string => `bb:scores:${day}`;
const names = (day: number): string => `bb:names:${day}`;

export function createApi({ kv, user, now }: Deps): Hono {
  async function state(day: number, me: User | null): Promise<State> {
    const [top, best, up, total] = await Promise.all([
      kv.zRange(scores(day), 0, 9, { by: 'rank', reverse: true }),
      me ? kv.zScore(scores(day), me.id) : undefined,
      me ? kv.zRank(scores(day), me.id) : undefined,
      kv.zCard(scores(day)),
    ]);
    const who = top.length ? await kv.hMGet(names(day), top.map((t) => t.member)) : [];
    return {
      day, name: me?.name ?? null, best: best ?? 0, rank: up === undefined || best === undefined ? 0 : total - up,
      top: top.map((t, i) => ({ name: who[i] ?? 'A player', score: t.score })),
    };
  }

  const api = new Hono();
  api.get('/state', async (c) => c.json(await state(dayOf(now()), user())));

  api.post('/finish', async (c) => {
    const body = await c.req.json<Finish>().catch(() => null);
    const today = dayOf(now());
    // A match started before midnight still counts for its own day.
    if (!body || (body.day !== today && body.day !== today - 1)) return c.json({ error: 'That day is over.' }, 400);
    if (!Array.isArray(body.log) || body.log.length > MAX_ACTIONS) return c.json({ error: 'Not a match.' }, 400);
    let match: Match;
    try { match = Match.replay(seedOf(body.day), body.log); } catch { return c.json({ error: 'Not a match.' }, 400); }
    if (!match.over) return c.json({ error: 'The match is not finished.' }, 400);

    const me = user(), key = scores(body.day);
    if (me && match.score > ((await kv.zScore(key, me.id)) ?? -1)) {
      await Promise.all([kv.zAdd(key, { member: me.id, score: match.score }), kv.hSet(names(body.day), { [me.id]: me.name })]);
      await Promise.all([kv.expire(key, KEEP), kv.expire(names(body.day), KEEP)]);
    }
    return c.json({ ...(await state(body.day, me)), score: match.score, place: match.place, saved: !!me } satisfies Finished);
  });
  return api;
}
