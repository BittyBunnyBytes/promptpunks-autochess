import { Match, READY, placement, type Fight } from '../shared/match.js';

export const predictOffer = (match: Match, kind: number) => placement(match.me, match.round, kind);

/** Rebuild only moves before the last Fight. The next shop may already have been used.
 * The rehearsal never writes its moves or score to the live match. */
export function rehearsal(live: Match, previous: Fight): Match {
  const at = live.log.lastIndexOf(READY);
  const copy = Match.replay(live.seed, live.log.slice(0, at));
  copy.log.length = 0;
  copy.me.slots.fill(0);
  copy.me.slots.set(previous.a);
  return copy;
}
