import { EV_LEAP, EV_SHOT, EV_SWING, TICKS } from '../shared/battle.js';
import { type Match } from '../shared/match.js';
import { UNITS } from '../shared/units.js';

/** Trace one actual opening intention on the setup tiles. Never step beyond the first second. */
export function trace(m: Match) {
  const b = m.opening(), start = b.cell.slice();
  const actor = (i: number) => (b.side[i] ? 'their ' : 'your ') + UNITS[b.kind[i]!]!.name;
  while (b.winner < 0 && b.tick < TICKS) {
    b.step();
    for (let k = 0; k < b.events.length; k += 4) {
      const type = b.events[k], i = b.events[k + 1]!, j = b.events[k + 2]!;
      if (type !== EV_LEAP && type !== EV_SHOT && type !== EV_SWING) continue;
      const name = actor(i), verb = type === EV_LEAP ? 'leaps toward' : 'targets';
      return { from: start[i]!, to: start[j]!, side: b.side[i]!,
        text: `${name[0]!.toUpperCase()}${name.slice(1)} ${verb} ${actor(j)}` };
    }
  }
}
