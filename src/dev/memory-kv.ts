import type { Kv } from '../server/api.js';

/** In-memory stand-in for the Redis commands the game uses. */
export class MemoryKv implements Kv {
  readonly z = new Map<string, Map<string, number>>();
  readonly h = new Map<string, Map<string, string>>();
  #set = (k: string) => this.z.get(k) ?? this.z.set(k, new Map()).get(k)!;
  #hash = (k: string) => this.h.get(k) ?? this.h.set(k, new Map()).get(k)!;
  #sorted = (k: string) => [...this.#set(k)].map(([member, score]) => ({ member, score })).sort((a, b) => a.score - b.score || (a.member < b.member ? -1 : 1));
  async zAdd(k: string, ...m: { member: string; score: number }[]) { for (const x of m) this.#set(k).set(x.member, x.score); }
  async zScore(k: string, m: string) { return this.#set(k).get(m); }
  async zRank(k: string, m: string) { const i = this.#sorted(k).findIndex((x) => x.member === m); return i < 0 ? undefined : i; }
  async zCard(k: string) { return this.#set(k).size; }
  async zRange(k: string, a: number, b: number) { return this.#sorted(k).reverse().slice(a, b + 1); }
  async hSet(k: string, f: Record<string, string>) { for (const [a, b] of Object.entries(f)) this.#hash(k).set(a, b); }
  async hMGet(k: string, f: string[]) { return f.map((x) => this.#hash(k).get(x) ?? null); }
  async expire() { /* nothing lives long enough locally */ }
}
