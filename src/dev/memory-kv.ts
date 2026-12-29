import type { Kv, ScoreTransaction } from '../server/api.js';

/** In-memory stand-in for the Redis commands the game uses. */
export class MemoryKv implements Kv {
  readonly z = new Map<string, Map<string, number>>();
  readonly h = new Map<string, Map<string, string>>();
  #set = (k: string) => this.z.get(k) ?? this.z.set(k, new Map()).get(k)!;
  #hash = (k: string) => this.h.get(k) ?? this.h.set(k, new Map()).get(k)!;
  #sorted = (k: string) => [...this.#set(k)].map(([member, score]) => ({ member, score })).sort((a, b) => a.score - b.score || (a.member < b.member ? -1 : 1));
  readonly #versions = new Map<string, number>();
  readonly expiry = new Map<string, number>();

  /** Stage writes until exec. No await between checking the version and applying the batch. */
  async watch(key: string): Promise<ScoreTransaction> {
    const version = this.#versions.get(key), batch: (() => number | string)[] = [];
    return {
      multi: async () => {},
      unwatch: async () => {},
      discard: async () => { batch.length = 0; },
      set: async k => batch.push(() => {
        this.#versions.set(k, (this.#versions.get(k) ?? 0) + 1);
        return 'OK';
      }),
      zAdd: async (k, m) => batch.push(() => {
        const board = this.#set(k), added = board.has(m.member) ? 0 : 1;
        board.set(m.member, m.score);
        return added;
      }),
      hSet: async (k, fields) => batch.push(() => {
        const hash = this.#hash(k), before = hash.size;
        for (const [field, value] of Object.entries(fields)) hash.set(field, value);
        return hash.size - before;
      }),
      expire: async (k, seconds) => batch.push(() => { this.expiry.set(k, seconds); return 1; }),
      exec: async () => version !== this.#versions.get(key) ? [] : batch.map(write => write()),
    };
  }
  async zScore(k: string, m: string) { return this.#set(k).get(m); }
  async zRank(k: string, m: string) { const i = this.#sorted(k).findIndex((x) => x.member === m); return i < 0 ? undefined : i; }
  async zCard(k: string) { return this.#set(k).size; }
  async zRange(k: string, a: number, b: number) { return this.#sorted(k).reverse().slice(a, b + 1); }
  async hMGet(k: string, f: string[]) { return f.map((x) => this.#hash(k).get(x) ?? null); }
}
