import { WarpSprites } from '../engine/warp.js';

/**
 * Brings the drawn poses to life. Actions play short pose sequences, quickly
 * blended, while two springs per character carry the follow-through: `bend`
 * leans the whole body and `stretch` squashes it. Everything lives in fixed arrays.
 */
export const FIGHT = 0, MINE = 12, FOE = 37, BOSS = 57, RIVAL = 58, ACTORS = 59;
export const NONE = 0, ATTACK = 1, HURT = 2, CHEER = 3;
const f32 = (): Float32Array => new Float32Array(ACTORS);
export const bend = f32(), bendV = f32(), stretch = f32(), stretchV = f32(), flash = f32(), action = new Uint8Array(ACTORS), actionT = f32();
const from = new Uint8Array(ACTORS), to = new Uint8Array(ACTORS), mix = f32();
/** End time and pose of each step. */
const PLAYS = [[], [0.1, 3, 0.26, 4, 0.42, 5], [0.07, 6, 0.2, 7, 0.32, 8, 0.44, 9], [0.14, 1, 0.5, 2, 0.62, 1, 1, 2, 1.25, 5]];

export function play(i: number, a: number): void { action[i] = a; actionT[i] = 0; }
export function reset(i: number): void { action[i] = NONE; bend[i] = bendV[i] = stretch[i] = stretchV[i] = flash[i] = 0; mix[i] = 1; }
/** Pushes a character: `fwd` leans her the way she faces, `up` stretches her. */
export function push(i: number, back: boolean, fwd: number, up: number): void { bendV[i]! += back ? -fwd : fwd; stretchV[i]! += up; }

/** Moves one character on and returns nothing; `rest` is the pose to hold when she is not acting. */
export function step(i: number, dt: number, rest: number): number {
  const d = Math.min(dt, 0.04);
  bendV[i]! += (-150 * bend[i]! - 11 * bendV[i]!) * d; bend[i] = Math.max(-0.3, Math.min(0.3, bend[i]! + bendV[i]! * d));
  stretchV[i]! += (-240 * stretch[i]! - 15 * stretchV[i]!) * d; stretch[i] = Math.max(-0.2, Math.min(0.2, stretch[i]! + stretchV[i]! * d));
  flash[i] = Math.max(0, flash[i]! - dt * 7);
  const plan = PLAYS[action[i]!]!;
  if (!plan.length) return rest;
  actionT[i]! += dt;
  for (let k = 0; k < plan.length; k += 2) if (actionT[i]! < plan[k]!) return plan[k + 1]!;
  action[i] = NONE;
  return rest;
}

export function draw(
  gfx: WarpSprites, i: number, dt: number, look: number, back: boolean, pose: number, x: number, y: number, size: number, mirror: boolean,
  flutter: number, gone: number, power: number, alpha: number, color: ArrayLike<number>, outline: number,
): void {
  const want = look * 20 + (back ? 10 : 0) + pose;
  if (want !== to[i]) { from[i] = mix[i]! > 0.5 ? to[i]! : from[i]!; to[i] = want; mix[i] = 0; }
  mix[i] = Math.min(1, mix[i]! + dt * 16);
  if (Math.floor(from[i]! / 20) !== look) mix[i] = 1;
  gfx.add(x, y, size, mirror ? -1 : 1, from[i]!, to[i]!, mix[i]!, back, bend[i]!, stretch[i]!, i * 1.7, flutter, flash[i]! * 0.7, gone, power, alpha, color[0]!, color[1]!, color[2]!, outline);
}
