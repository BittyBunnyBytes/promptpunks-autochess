import { Battle } from '../src/shared/battle.js';
import { BUY, Match, READY, spotFor, teamCap } from '../src/shared/match.js';
import { MAX_STAR, ROLES, Rng, STAR_POWER, TRAITS, UNITS, kindOf, pack, starOf, traitCounts, traitLevel, type Unit } from '../src/shared/units.js';

/**
 * Measures how strong every unit and trait really is, by playing random teams against each other and
 * fitting how much each one moves the odds. Strength is given as a stat multiplier: 1.20 means "as good
 * as a two-credit unit with 20% more health and damage". `--tune` also corrects health and damage.
 *
 *     npm run balance            report
 *     npm run balance -- --tune  print corrected numbers for units.ts
 *     npm run balance styles     one part only: units, styles or matches
 */
export const TARGET = [0, 0, 1, 1.2, 1.42, 1.68], K = UNITS.length, F = K + 1 + TRAITS.length * 2;

function team(r: Rng): Uint8Array {
  const b = new Uint8Array(20), n = 3 + r.int(4), theme = r.next() < 0.45 ? r.int(TRAITS.length) : -1, used = new Set<number>();
  while (used.size < n) {
    const k = r.int(K);
    if (used.has(k) || (theme >= 0 && used.size < 4 && !UNITS[k]!.traits.includes(theme))) continue;
    used.add(k);
    const x = r.next();
    b[spotFor(b, k)] = pack(k, x < 0.45 ? 1 : x < 0.85 ? 2 : 3);
  }
  return b;
}
function features(b: Uint8Array, sign: number, out: Float64Array): void {
  for (const v of b) if (v) { out[kindOf(v)]! += sign; out[K]! += sign * Math.log(STAR_POWER[starOf(v)]!); }
  traitCounts(b).forEach((c, t) => { const lv = traitLevel(c); if (lv) out[K + 1 + t * 2 + lv - 1]! += sign; });
}

/** Logistic regression by Newton's method, on the difference between the two teams. */
function fit(xs: Float64Array[], ys: Uint8Array): Float64Array {
  let w: Float64Array = new Float64Array(F);
  for (let it = 0; it < 7; it++) {
    const A = Array.from({ length: F }, (_, i) => { const row = new Float64Array(F + 1); row[i] = 1; row[F] = -w[i]!; return row; });
    xs.forEach((x, n) => {
      let z = 0; for (let i = 0; i < F; i++) z += w[i]! * x[i]!;
      const p = 1 / (1 + Math.exp(-z)), h = p * (1 - p), e = ys[n]! - p;
      for (let i = 0; i < F; i++) if (x[i]) { const row = A[i]!, xi = x[i]!; row[F]! += xi * e; for (let j = 0; j < F; j++) if (x[j]) row[j]! += h * xi * x[j]!; }
    });
    for (let c = 0; c < F; c++) {
      let p = c; for (let r = c + 1; r < F; r++) if (Math.abs(A[r]![c]!) > Math.abs(A[p]![c]!)) p = r;
      [A[c], A[p]] = [A[p]!, A[c]!];
      for (let r = 0; r < F; r++) if (r !== c) { const m = A[r]![c]! / A[c]![c]!; if (m) for (let k = c; k <= F; k++) A[r]![k]! -= m * A[c]![k]!; }
    }
    w = w.map((v, i) => v + A[i]![F]! / A[i]![i]!);
  }
  return w;
}

/** The strength of every unit, and of both levels of every trait. */
export function measure(fights: number, seed: number): { units: number[]; traits: number[][]; seconds: number } {
  const r = new Rng(seed), xs: Float64Array[] = [], ys = new Uint8Array(fights);
  let ticks = 0;
  while (xs.length < fights) {
    const a = team(r), b = team(r), f = new Battle(a, b, r.int(1 << 30)), won = f.run();
    ticks += f.tick;
    if (won > 1) continue;
    const x = new Float64Array(F); features(a, 1, x); features(b, -1, x);
    ys[xs.length] = won ? 0 : 1; xs.push(x);
  }
  const w = fit(xs, ys), k = w[K]!, logs = UNITS.map((_, i) => w[i]! / k);
  const twos = logs.filter((_, i) => UNITS[i]!.cost === 2), zero = twos.reduce((n, v) => n + v, 0) / twos.length;
  return { units: logs.map((v) => Math.exp(v - zero)), traits: TRAITS.map((_, t) => [0, 1].map((l) => Math.exp(w[K + 1 + t * 2 + l]! / k))), seconds: ticks / fights / 20 };
}

function report(m: ReturnType<typeof measure>): void {
  console.log('unit      cost  role      strength  target   off');
  UNITS.forEach((u, i) => console.log(`${u.name.padEnd(10)}${u.cost}     ${ROLES[u.role]!.name.padEnd(10)}${m.units[i]!.toFixed(2)}      ${TARGET[u.cost]!.toFixed(2)}   ${((m.units[i]! / TARGET[u.cost]! - 1) * 100).toFixed(0).padStart(4)}%`));
  console.log('trait     two    four   (worth this multiplier on one unit)');
  TRAITS.forEach((t, i) => console.log(`${t.name.padEnd(10)}${m.traits[i]![0]!.toFixed(2)}   ${m.traits[i]![1]!.toFixed(2)}`));
  console.log(`mean fight ${m.seconds.toFixed(1)} s`);
}

/** Whole matches by a simple player, to see the pace and who ends up on winning teams. */
function matches(n: number): void {
  const places = [0, 0, 0, 0, 0], bought = new Array<number>(K).fill(0), won = new Array<number>(K).fill(0), stars = new Array<number>(MAX_STAR + 1).fill(0);
  let rounds = 0, level2 = 0, full = 0, winners = 0;
  for (let s = 1; s <= n; s++) {
    const m = new Match(s * 7919);
    while (!m.over) {
      for (let g = 0; g < 60; g++) {
        const opts = [0, 1, 2].filter((i) => m.canBuy(i));
        if (!opts.length) break;
        const twin = opts.find((i) => m.me.slots.includes(pack(m.me.shop[i]!, 1)));
        m.act(BUY + (twin ?? opts[0]!));
      }
      m.act(READY);
    }
    places[m.place]!++; rounds += m.round;
    for (const p of m.players) {
      const team = p.slots.slice(0, 20), best = p.hp > 0;
      if (best) { winners++; if (team.filter(Boolean).length === teamCap(m.round)) full++; if (traitCounts(team).some((c) => c >= 4)) level2++; }
      for (const v of team) if (v) { bought[kindOf(v)]!++; if (best) { won[kindOf(v)]!++; stars[starOf(v)]!++; } }
    }
  }
  const all = won.reduce((a, b) => a + b) / bought.reduce((a, b) => a + b);
  console.log(`\n${n} matches: first ${(places[1]! / n * 100).toFixed(0)}%, places ${places.slice(1)}, ${(rounds / n).toFixed(1)} rounds, four-trait winners ${(level2 / winners * 100).toFixed(0)}%, full winning teams ${(full / winners * 100).toFixed(0)}%`);
  console.log(`stars on winning teams: ${stars.slice(1)}`);
  console.log(`how often a unit's team wins, against the average: ${UNITS.map((u, i) => `${u.name} ${(won[i]! / bought[i]! / all).toFixed(2)}`).join(', ')}`);
}

/** Teams of one style against another, with units of equal worth, to see that no style beats everything. */
function styles(n: number): void {
  const [T, F_, A, M, C] = [0, 1, 2, 3, 4], all = { mixed: [T, F_, M, C], dive: [T, A, A, A], shooters: [T, M, M, C], casters: [T, C, C, M], brawlers: [T, F_, F_, F_], wall: [T, T, T, C] };
  const names = Object.keys(all) as (keyof typeof all)[], r = new Rng(11);
  const make = (roles: number[]): { b: Uint8Array; worth: number } => {
    const b = new Uint8Array(20), used = new Set<number>(); let worth = 0;
    for (const role of roles) { let k; do k = r.int(K); while (used.has(k) || UNITS[k]!.role !== role); used.add(k); const star = 1 + r.int(2); worth += Math.log(TARGET[UNITS[k]!.cost]! * STAR_POWER[star]!); b[spotFor(b, k)] = pack(k, star); }
    return { b, worth };
  };
  console.log(`\nstyle      ${names.map((x) => x.padEnd(10)).join('')}(% won by the row)`);
  for (const a of names) console.log(a.padEnd(11) + names.map((b) => {
    let won = 0, played = 0;
    while (played < n) { const x = make(all[a]), y = make(all[b]); if (Math.abs(x.worth - y.worth) > 0.12) continue; const w = new Battle(x.b, y.b, r.int(1 << 30)).run(); if (w > 1) continue; played++; if (!w) won++; }
    return `${(won / n * 100).toFixed(0)}`.padEnd(10);
  }).join(''));
}

const FIGHTS = 24_000;
if (process.argv[1]?.endsWith('balance.ts')) {
if (process.argv.includes('--tune')) {
  for (let it = 0; it < 5; it++) {
    const m = measure(FIGHTS, 100 + it);
    const off = m.units.map((v, i) => Math.log(TARGET[UNITS[i]!.cost]! / v));
    console.log(`round ${it + 1}: worst ${(Math.max(...off.map(Math.abs)) * 100).toFixed(0)}% off`);
    // Health and damage move together, so every unit keeps its character.
    (UNITS as Unit[]).forEach((u, i) => { const f = Math.exp(off[i]! * (it < 3 ? 0.8 : 0.5)); u.hp = u.hp * f; u.dmg = u.dmg * f; });
  }
  for (const u of UNITS as Unit[]) { u.hp = Math.round(u.hp / 10) * 10; u.dmg = Math.round(u.dmg); console.log(`${u.name}: ${u.hp}, ${u.dmg}`); }
}
const only = process.argv.slice(2).find((a) => !a.startsWith('-'));
if (!only || only === 'units') report(measure(FIGHTS * 2, 7));
if (!only || only === 'styles') styles(800);
if (!only || only === 'matches') matches(600);
}
