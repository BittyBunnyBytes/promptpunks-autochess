import { MAX_ACTIONS, Match, seedOf } from '../shared/match.js';

export const SAVE = 'pp-match-2';
type Saved = { day: number; daily: boolean; seed: number; log: number[] };

/** A save is a replay, never an authoritative score or arbitrary board state. */
export function restore(today: number): { daily: boolean; match: Match } | undefined {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE) ?? 'null') as Saved | null;
    if (!s || typeof s.daily !== 'boolean' || !Number.isInteger(s.seed) || s.seed < 0 || s.seed >= 0x7fffffff ||
        !Array.isArray(s.log) || s.log.length >= MAX_ACTIONS) return;
    if (s.daily && (s.day !== today || s.seed !== seedOf(today))) return;
    const match = Match.replay(s.seed, s.log);
    if (!match.over) return { daily: s.daily, match };
  } catch { /* Missing storage or an illegal replay. Start normally. */ }
}

export function save(match: Match, day: number, daily: boolean): void {
  try {
    if (match.over || match.log.length >= MAX_ACTIONS) localStorage.removeItem(SAVE);
    else localStorage.setItem(SAVE, JSON.stringify({ day, daily, seed: match.seed, log: match.log } satisfies Saved));
  } catch { /* Storage is optional in embedded browsers. */ }
}
