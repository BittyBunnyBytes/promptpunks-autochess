/** Everyone who can lead a team, in the order of the character sheets. */
export const COMMANDERS = ['Helga', 'Bitty', 'Alice', 'Abby', 'Bratty'] as const;

export const dayOf = (ms: number): number => Math.floor(ms / 86_400_000);

/**
 * Who leads each team: the player's commander, then the three rivals in the order they are met.
 * Give it the day for a daily. In any five days everyone is the player's commander once and rests
 * once, and it takes 120 days to repeat. Commanders are only looks, so scores never depend on them.
 * A player who picks someone else trades places: the day's commander takes the picked one's spot.
 */
export function lineup(n: number, pick = -1): number[] {
  const lead = n % 5, others = [1, 2, 3, 4].map((k) => (lead + k) % 5), week = Math.floor(n / 20);
  others.splice(Math.floor(n / 5) % 4, 1);
  let order = (n + week * 5) % 6;
  const out = [lead];
  for (let left = 3; left; left--) { out.push(others.splice(order % left, 1)[0]!); order = Math.floor(order / left); }
  if (pick >= 0) { const at = out.indexOf(pick); if (at > 0) out[at] = lead; out[0] = pick; }
  return out;
}

const PICK = 'pp-leader';
/** The commander picked on the feed page, for that day only; -1 when nobody was. */
export function pickOf(day: number): number {
  try {
    const p = JSON.parse(localStorage.getItem(PICK) ?? 'null') as { day: number; who: number } | null;
    return p && p.day === day && Number.isInteger(p.who) && COMMANDERS[p.who] ? p.who : -1;
  } catch { return -1; }
}
export function savePick(day: number, who: number): void {
  try { localStorage.setItem(PICK, JSON.stringify({ day, who })); } catch { /* the day's commander leads instead */ }
}
