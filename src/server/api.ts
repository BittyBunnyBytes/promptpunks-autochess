import { Hono } from 'hono';
import type { Finish, Finished, State } from '../shared/api.js';
import { MAX_ACTIONS, Match, dayOf, seedOf } from '../shared/match.js';

/** The few Redis commands the game uses. */
export type Kv = {
  hMGet(key: string, f: string[]): Promise<(string | null)[]>;
  watch(key: string): Promise<ScoreTransaction>;
  zScore(key: string, member: string): Promise<number | undefined>;
  zRank(key: string, member: string): Promise<number | undefined>;
  zCard(key: string): Promise<number>;
  zRange(key: string, from: number, to: number, o: { by: 'rank'; reverse: boolean }): Promise<{ member: string; score: number }[]>;
};
export type ScoreTransaction = {
  multi(): Promise<void>;
  unwatch(): Promise<unknown>;
  discard(): Promise<void>;
  exec(): Promise<unknown[] | null>;
  set(key: string, value: string, options: { expiration: Date }): Promise<unknown>;
  zAdd(key: string, m: { member: string; score: number }): Promise<unknown>;
  hSet(key: string, f: Record<string, string>): Promise<unknown>;
  expire(key: string, secs: number): Promise<unknown>;
};
export type User = { id: string; name: string };
export type Deps = { kv: Kv; user(): User | null; now(): number };

const DAY_SECONDS = 86_400;
const scores = (day: number): string => `bb:scores:${day}`;
const names = (day: number): string => `bb:names:${day}`;

/**
 * Concurrent finishes from the same player may reach different servers. Watch a short-lived
 * per-player marker so that unrelated players can update the same leaderboard in parallel.
 * Always read the authoritative sorted set AFTER watch, including boards from older releases.
 */
async function saveBest(kv: Kv, day: number, player: User, score: number, now: number): Promise<boolean> {
  const key = scores(day), marker = `bb:write:${day}:${player.id}`;
  // Later arrivals must not keep extending the retention period for the entire board.
  const ttl = (day + 3) * DAY_SECONDS - Math.floor(now / 1000);
  for (let attempt = 0; attempt < 3; attempt++) {
    const tx = await kv.watch(marker);
    let queued = false, executed = false;
    try {
      if ((await kv.zScore(key, player.id) ?? -1) >= score) return true;
      await tx.multi();
      queued = true;
      await tx.set(marker, String(score), { expiration: new Date(now + 30_000) });
      await tx.zAdd(key, { member: player.id, score });
      await tx.hSet(names(day), { [player.id]: player.name });
      await tx.expire(key, ttl);
      await tx.expire(names(day), ttl);
      executed = true;
      const replies = await tx.exec();
      // The SDK maps nil elements to null. None of the five writes should return nil.
      if (replies?.length && replies.every(value => value != null)) return true;
    } finally {
      if (!executed) {
        if (queued) await tx.discard();
        else await tx.unwatch();
      }
    }
  }
  return false;
}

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
    const time = now(), today = dayOf(time);
    // A match started before midnight still counts for its own day.
    if (!body || (body.day !== today && body.day !== today - 1)) return c.json({ error: 'That day is over.' }, 400);
    if (!Array.isArray(body.log) || body.log.length > MAX_ACTIONS) return c.json({ error: 'Not a match.' }, 400);
    let match: Match;
    try { match = Match.replay(seedOf(body.day), body.log); } catch { return c.json({ error: 'Not a match.' }, 400); }
    if (!match.over) return c.json({ error: 'The match is not finished.' }, 400);

    const me = user();
    if (me) {
      // The client can submit the same replay again, even if a reply was lost after commit.
      const stored = await saveBest(kv, body.day, me, match.score, time).catch(() => false);
      if (!stored) return c.json({ error: 'Leaderboard busy. Please try again.' }, 503);
    }
    const board = await state(body.day, me);
    // A partial or unreadable write must never produce a successful "saved" receipt.
    if (me && board.best < match.score) return c.json({ error: 'Could not verify score. Please try again.' }, 503);
    return c.json({ ...board, score: match.score, place: match.place, saved: !!me } satisfies Finished);
  });
  return api;
}
