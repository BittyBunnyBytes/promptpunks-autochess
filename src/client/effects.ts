import { fade, type Sprites } from '../engine/sprites.js';
import { MAX_FIGHTERS } from '../shared/battle.js';
import { F_DIGIT, F_RING, F_SHARD } from './art.js';

const STRIDE = 8, RING_TIME = 0.35;

/**
 * Transient sprites in drawing order. The board decides which effects to emit.
 * Keep the backing arrays between fights. Only scan up to the last live entry.
 * A full spark or ring buffer replaces its oldest submission.
 */
export class Effects {
  // x, y, dx, dy, remaining time, lifetime, size, RGB (exact in 24 bits)
  readonly sparks = new Float32Array(256 * STRIDE);
  // x, y, remaining time, diameter, tint
  readonly rings = new Float64Array(16 * 5);
  // Damage and healing each have a slot per fighter: x, y, value, remaining time, tint.
  readonly numbers = new Float64Array(MAX_FIGHTERS * 2 * 5);
  #sparkAt = 0; #ringAt = 0;
  #sparkEnd = 0; #ringEnd = 0; #numberEnd = 0;

  clear(): void {
    this.sparks.fill(0, 0, this.#sparkEnd);
    this.rings.fill(0, 0, this.#ringEnd);
    this.numbers.fill(0, 0, this.#numberEnd);
    this.#sparkAt = this.#ringAt = this.#sparkEnd = this.#ringEnd = this.#numberEnd = 0;
  }

  spark(x: number, y: number, vx: number, vy: number, life: number, size: number, tint: number): void {
    const data = this.sparks, i = this.#sparkAt;
    data[i] = x; data[i + 1] = y; data[i + 2] = vx; data[i + 3] = vy;
    data[i + 4] = data[i + 5] = life; data[i + 6] = size; data[i + 7] = tint & 0xffffff;
    this.#sparkAt = (i + STRIDE) % data.length;
    this.#sparkEnd = Math.max(this.#sparkEnd, i + STRIDE);
  }

  ring(x: number, y: number, size: number, tint: number): void {
    const data = this.rings, i = this.#ringAt;
    data[i] = x; data[i + 1] = y; data[i + 2] = RING_TIME; data[i + 3] = size; data[i + 4] = tint;
    this.#ringAt = (i + 5) % data.length;
    this.#ringEnd = Math.max(this.#ringEnd, i + 5);
  }

  /** Add rapid hits to the same figure before it starts to fade. */
  number(slot: number, x: number, y: number, value: number, tint: number): void {
    const data = this.numbers, i = slot * 5;
    if (data[i + 3]! <= 0.35) { data[i] = x; data[i + 1] = y; data[i + 2] = 0; }
    data[i + 2]! += value; data[i + 3] = 0.8; data[i + 4] = tint;
    this.#numberEnd = Math.max(this.#numberEnd, i + 5);
  }

  draw(gfx: Pick<Sprites, 'add'>, hex: number, dt: number, reduced: boolean): void {
    const { rings, sparks, numbers } = this;
    let end = 0;
    for (let i = 0; i < this.#ringEnd; i += 5) {
      if (rings[i + 2]! <= 0) continue;
      rings[i + 2]! -= dt;
      if (rings[i + 2]! > 0) end = i + 5;
      const t = 1 - Math.max(0, rings[i + 2]!) / RING_TIME, s = hex * rings[i + 3]! * (0.3 + 0.7 * t);
      gfx.add(F_RING, rings[i]!, rings[i + 1]!, s, s * 0.55, fade(rings[i + 4]!, 1 - t), 0, 0, 0.7);
    }
    this.#ringEnd = end;
    if (!end) this.#ringAt = 0;

    end = 0;
    for (let i = 0; i < this.#sparkEnd; i += STRIDE) {
      if (sparks[i + 4]! <= 0) continue;
      sparks[i + 4]! -= dt; sparks[i + 3]! += hex * 5 * dt;
      if (sparks[i + 4]! > 0) end = i + STRIDE;
      sparks[i]! += sparks[i + 2]! * dt; sparks[i + 1]! += sparks[i + 3]! * dt;
      const t = Math.max(0, sparks[i + 4]! / sparks[i + 5]!), s = sparks[i + 6]! * (0.4 + t * 0.6);
      gfx.add(F_SHARD, sparks[i]!, sparks[i + 1]!, s, s, fade(sparks[i + 7]!, t), sparks[i]! * 0.08, 0.2, 0.5);
    }
    this.#sparkEnd = end;
    if (!end) this.#sparkAt = 0;

    end = 0;
    for (let i = 0; i < this.#numberEnd; i += 5) {
      if (numbers[i + 3]! <= 0) continue;
      numbers[i + 3]! -= dt;
      if (numbers[i + 3]! > 0) end = i + 5;
      if (!reduced) numbers[i + 1]! -= hex * 0.7 * dt;
      const tint = fade(numbers[i + 4]!, Math.min(1, Math.max(0, numbers[i + 3]! * 4)));
      const v = Math.max(1, Math.round(numbers[i + 2]! / 100)), h = hex * 0.36, w = h * 0.78, len = Math.floor(Math.log10(v)) + 1;
      for (let d = 0, rest = v; d < len; d++, rest = Math.floor(rest / 10))
        gfx.add(F_DIGIT + (rest % 10), numbers[i]! + ((len - 1) / 2 - d) * w * 0.72, numbers[i + 1]!, w, h, tint);
    }
    this.#numberEnd = end;
  }
}
