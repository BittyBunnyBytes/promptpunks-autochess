import type { WarpSprites } from '../engine/warp.js';
import { MAX_FIGHTERS } from '../shared/battle.js';
import { BENCH, SLOTS } from '../shared/match.js';

export const FIGHT = 0, MINE = MAX_FIGHTERS, FOE = MINE + SLOTS;
export const BOSS = FOE + BENCH, RIVAL = BOSS + 1, ACTORS = RIVAL + 1;
export const NONE = 0, ATTACK = 1, HURT = 2, CHEER = 3;
const f32 = (): Float32Array => new Float32Array(ACTORS);
export const bend = f32(), bendV = f32(), stretch = f32(), stretchV = f32(), flash = f32(), action = new Uint8Array(ACTORS), actionT = f32();
const from = new Uint8Array(ACTORS), to = new Uint8Array(ACTORS), flipped = new Uint8Array(ACTORS), mix = f32();
const fresh = new Uint8Array(ACTORS);
const UNSET = 255;
to.fill(UNSET);

// Damped angular frequency (radians/s), exponential decay (/s), displacement limit.
type Spring = readonly [number, number, number];
const standard = { gain: 1, lean: [13, 8, 0.23], squash: [17, 11, 0.16], blend: 0.04 } as const;
const profiles = {
  impact: { gain: 1.24, lean: [15, 7, 0.28], squash: [20, 9, 0.19], blend: 0.032 },
  focus:  { gain: 0.74, lean: [11, 12, 0.16], squash: [15, 16, 0.11], blend: 0.045 },
  encore: standard,
} as const;
let style: (typeof profiles)[keyof typeof profiles] = standard;
let quiet = false;

export function setActing(profile: keyof typeof profiles, reduced: boolean): void {
  const next = import.meta.env?.PROD ? standard : profiles[profile];
  if (style === next && quiet === reduced) return;
  style = next;
  quiet = reduced;
  // Preserve the action clock. A preference change must never replay an old impulse.
  bend.fill(0); bendV.fill(0); stretch.fill(0); stretchV.fill(0); flash.fill(0);
  to.fill(UNSET);
}

// End time in actor seconds, then atlas pose. Contact starts at full extension.
const PLAYS = [[], [0.11, 4, 0.18, 3, 0.34, 5], [0.07, 6, 0.2, 7, 0.32, 8, 0.44, 9], [0.14, 1, 0.5, 2, 0.62, 1, 1, 2, 1.25, 5]];
const HELD = [0, 4, 7, 2];

/** The last event before step owns the next pose, including a lethal hit. */
export function play(i: number, a: number): void {
  action[i] = a; actionT[i] = 0; fresh[i] = a === NONE ? 0 : 1;
}
export function reset(i: number): void {
  play(i, NONE);
  bend[i] = bendV[i] = stretch[i] = stretchV[i] = flash[i] = 0;
  to[i] = UNSET; from[i] = flipped[i] = 0; mix[i] = 1;
}

// Bound mechanical energy when adding a kick. Between kicks damping can only
// remove energy, so even stacked hits cannot drive the mesh beyond its limits.
function kick(x: number, v: number, impulse: number, [w, d, limit]: Spring): number {
  const cap = Math.sqrt(Math.max(0, (limit * limit - x * x) * (w * w + d * d)));
  return Math.max(-cap, Math.min(cap, v + impulse * style.gain));
}
export function push(i: number, back: boolean, fwd: number, up: number): void {
  if (quiet) return;
  bendV[i] = kick(bend[i]!, bendV[i]!, back ? -fwd : fwd, style.lean);
  stretchV[i] = kick(stretch[i]!, stretchV[i]!, up, style.squash);
}

// Exact solution of x'' + 2d x' + (w² + d²)x = 0. Consume the entire
// interval, including frames that cover several simulation ticks at 2×.
function advance(i: number, dt: number, pos: Float32Array, vel: Float32Array, [w, d]: Spring): void {
  const x = pos[i]!, v = vel[i]!;
  if (!x && !v) return;
  // Retire motion far below a device pixel instead of integrating a long floating point tail.
  if (Math.abs(x) < 1e-6 && Math.abs(v) < 1e-5) { pos[i] = vel[i] = 0; return; }
  const decay = Math.exp(-d * dt), c = decay * Math.cos(w * dt), s = decay * Math.sin(w * dt) / w;
  pos[i] = x * c + (v + d * x) * s;
  vel[i] = v * c - (d * v + (w * w + d * d) * x) * s;
}

/** Once per presentation, in speed-scaled seconds for combat. */
export function step(i: number, dt: number, rest: number): number {
  advance(i, dt, bend, bendV, style.lean);
  advance(i, dt, stretch, stretchV, style.squash);
  flash[i] = quiet ? 0 : Math.max(0, flash[i]! - dt * 7);
  const a = action[i]!, plan = PLAYS[a]!;
  if (!plan.length) return rest;
  // A long frame can skip a key drawing. Show it once without delaying recovery.
  const first = fresh[i] !== 0;
  fresh[i] = 0;
  actionT[i]! += dt;
  if (first && (a === ATTACK || a === HURT)) return quiet ? HELD[a]! : plan[1]!;
  for (let k = 0; k < plan.length; k += 2) {
    if (actionT[i]! + 1e-7 < plan[k]!) return quiet ? HELD[a]! : plan[k + 1]!;
  }
  action[i] = NONE;
  return rest;
}

/** Blends use display seconds. Cut across turns, new actors and contact poses. */
export function draw(
  gfx: WarpSprites, i: number, dt: number, look: number, back: boolean, pose: number, x: number, y: number, size: number, mirror: boolean,
  flutter: number, gone: number, power: number, alpha: number, color: ArrayLike<number>, outline: number,
): void {
  const want = look * 20 + (back ? 10 : 0) + pose;
  if (quiet || pose === 4 || pose === 6 || flipped[i] !== +mirror || Math.floor(to[i]! / 10) !== Math.floor(want / 10)) {
    from[i] = to[i] = want; mix[i] = 1;
  } else if (want !== to[i]) {
    if (mix[i]! >= 0.5) from[i] = to[i]!;
    to[i] = want; mix[i] = 0;
  }
  flipped[i] = +mirror;
  mix[i] = Math.min(1, mix[i]! + dt / style.blend);
  gfx.add(x, y, size, mirror ? -1 : 1, from[i]!, to[i]!, mix[i]!, back, bend[i]!, stretch[i]!, i * 1.7,
    quiet ? 0 : flutter, quiet ? 0 : flash[i]! * 0.7, gone, power, alpha, color[0]!, color[1]!, color[2]!, outline);
}
