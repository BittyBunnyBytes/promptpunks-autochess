/** Small synthetic foley palette. All timing is in output seconds, independent of battle speed. */
export type Cue = 'select' | 'land' | 'swap' | 'hire' | 'bench' | 'sell' | 'reroll' | 'merge' |
  'invalid' | 'start' | 'hit' | 'heavy' | 'shot' | 'shield' | 'heal' | 'cast' | 'leap' | 'dodge' |
  'ko' | 'win' | 'loss' | 'draw';
type Profile = keyof typeof mix;
type Request = { kind: Cue; level?: number };
type Voice = { gate: GainNode; sources: AudioScheduledSourceNode[]; end: number; rank: number };
const ranks: Partial<Record<Cue, number>> = {
  shot: 1, hit: 2, dodge: 3, leap: 4, shield: 5, heal: 6, heavy: 7, cast: 8, ko: 9,
  win: 10, loss: 10, draw: 10,
};
const standard = { gain: .82, floor: 2, gap: .12, detail: .65 };
const mix = {
  impact: { gain: .93, floor: 1, gap: .083, detail: 1 },
  focus:  { gain: .65, floor: 7, gap: .19, detail: 0 },
  encore: standard,
};

// Only the local comparison boards select a different mix.
const tuning = (profile: Profile) => import.meta.env?.PROD ? standard : mix[profile];

// A short reproducible brush stroke, reused by the filtered air and contact layers.
const brushes = new WeakMap<BaseAudioContext, AudioBuffer>();
function brush(c: BaseAudioContext): AudioBuffer {
  let b = brushes.get(c);
  if (b) return b;
  b = c.createBuffer(1, Math.ceil(.2 * c.sampleRate), c.sampleRate);
  const data = b.getChannelData(0);
  let seed = 23;
  for (let i = 0; i < data.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    data[i] = seed / 2147483648 - 1;
  }
  brushes.set(c, b);
  return b;
}

/** Each logical voice shares a gate. Layers use independent envelopes so stealing never
 * needs to cancel an in-progress attack or estimate the current value of a ramp. */
function synth(c: BaseAudioContext, profile: Profile, time: number, req: Request, rank: number): Voice {
  const { gain, detail } = tuning(profile);
  const gate = c.createGain();
  gate.gain.value = gain;
  gate.connect(c.destination);
  const voice: Voice = { gate, sources: [], end: time, rank };

  // Pitch/filter sweep in Hz, duration and attack in ms, linear amplitude.
  function layer(type: 'sine' | 'triangle' | 'air', from: number, to: number, ms: number,
                 peak: number, attack = 2, offset = 0): void {
    if (!peak) return;
    const t = time + offset / 1000, end = t + ms / 1000;
    const amp = c.createGain();
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(peak, t + attack / 1000);
    amp.gain.exponentialRampToValueAtTime(peak * .008, end - .004);
    amp.gain.linearRampToValueAtTime(0, end);
    amp.connect(gate);
    let src: AudioScheduledSourceNode, pitch: AudioParam;
    if (type === 'air') {
      const noise = c.createBufferSource(), filter = c.createBiquadFilter();
      noise.buffer = brush(c);
      filter.type = 'bandpass';
      filter.Q.value = .8;
      noise.connect(filter).connect(amp);
      pitch = filter.frequency;
      src = noise;
    } else {
      const o = c.createOscillator();
      o.type = type;
      o.connect(amp);
      pitch = o.frequency;
      src = o;
    }
    pitch.setValueAtTime(from, t);
    pitch.exponentialRampToValueAtTime(to, t + ms * .00062);
    src.start(t);
    src.stop(end);
    voice.sources.push(src);
    voice.end = Math.max(voice.end, end);
  }

  const knock = (hz: number, strength: number): void => {
    layer('triangle', hz, hz * .58, 76, strength);
    layer('sine', hz * .59, hz * .26, 97, strength * .65 * detail, 3);
    layer('air', 2400, 900, 26, strength * .75 * detail, 1);
  };
  switch (req.kind) {
    case 'select': layer('triangle', 690, 585, 34, .049); break;
    case 'land': knock(465, .089); break;
    case 'swap': knock(385, .078); layer('triangle', 540, 410, 55, .052, 2, 39); break;
    case 'hire': layer('triangle', 355, 609, 115, .097); layer('sine', 1130, 1240, 66, .036 * detail); break;
    case 'bench': knock(350, .068); layer('air', 1150, 630, 80, .065, 7); break;
    case 'sell': layer('triangle', 630, 308, 137, .091); layer('air', 2200, 1250, 84, .083 * detail); break;
    case 'reroll': layer('air', 810, 2580, 109, .13, 12); layer('triangle', 450, 360, 53, .059, 2, 24); break;
    case 'merge': {
      const step = Math.max(0, Math.min(2, (req.level ?? 2) - 2));
      const top = 950 + 164 * step;
      layer('triangle', 492, top, 163 + step * 26, .117, 4);
      layer('sine', 850, top * 1.55, 200 + step * 40, .05 * detail, 23);
      layer('air', 1100, 3400, 139, .087 * detail, 19);
      // A single latch for the arriving stars, on the same cancellable voice.
      if (step && detail) {
        layer('triangle', 296, 142, 98, .084 * detail, 2, 334);
        layer('sine', 1640, 1560, 121, .045 * detail, 2, 343);
      }
      break;
    }
    case 'invalid': layer('triangle', 263, 212, 74, .063, 4); break;
    case 'start': layer('air', 580, 1790, 158, .11 * detail, 30); layer('triangle', 208, 476, 213, .105, 7); break;
    case 'hit': knock(367, .04); break;
    case 'heavy': knock(308, .089); layer('air', 1160, 430, 90, .09, 3); break;
    case 'shot': layer('triangle', 951, 449, 50, .04); layer('air', 3150, 1400, 57, .042); break;
    case 'shield': layer('sine', 789, 755, 110, .055); layer('sine', 1325, 1200, 69, .035); break;
    case 'heal': layer('sine', 580, 940, 165, .073, 20); break;
    case 'cast': {
      // A shared onset plus one timbre for each broad family. Focus keeps the onset alone.
      const guard = req.level === 1, wide = req.level === 2;
      layer('sine', 317, detail && guard ? 524 : 1040, 188, .096, 11);
      if (wide) layer('triangle', 201, 86, 181, .082 * detail, 4);
      else if (guard) layer('sine', 1289, 1190, 153, .042 * detail, 4);
      else layer('air', 760, 2530, 135, .084 * detail, 23);
      break;
    }
    case 'leap': layer('air', 520, 2130, 128, .13, 17); break;
    case 'dodge': layer('air', 2830, 860, 92, .112, 8); break;
    case 'ko': layer('triangle', 575, 162, 199, .119, 3); layer('air', 1900, 630, 141, .11 * detail, 7); break;
    case 'win': layer('triangle', 426, 850, 257, .109, 7); layer('sine', 715, 1345, 323, .046 * detail, 27); break;
    case 'loss': layer('triangle', 464, 211, 305, .104, 12); layer('air', 1100, 480, 180, .081 * detail, 21); break;
    case 'draw': layer('sine', 394, 389, 230, .093, 12); layer('sine', 404, 397, 197, .04 * detail, 18); break;
  }
  return voice;
}

class Mixer {
  voices: Voice[] = [];
  pending?: Request;
  played: Partial<Record<Cue, number>> = {};
  suppressed = 0;
  max = 0;
  last = -Infinity;
  lastRank = 0;

  prune(t: number): void {
    // The foreground has at most three voices. Preserve the order used for stealing.
    let kept = 0;
    for (let i = 0; i < this.voices.length; i++) {
      const v = this.voices[i]!;
      if (v.end > t) this.voices[kept++] = v;
    }
    this.voices.length = kept;
  }

  private fade(v: Voice, t: number): void {
    v.gate.gain.setValueAtTime(v.gate.gain.value, t);
    v.gate.gain.linearRampToValueAtTime(0, t + .005);
    // A stop before a delayed layer's start cancels it entirely.
    for (const source of v.sources) source.stop(t + .005);
  }

  clear(t: number, frozen = false): void {
    this.prune(t);
    for (const v of this.voices) {
      if (frozen) v.gate.disconnect();
      else this.fade(v, t);
    }
    this.voices.length = 0;
    this.pending = undefined;
    this.last = -Infinity;
    this.lastRank = 0;
  }

  submit(c: BaseAudioContext, p: Profile, t: number, r: Request): void {
    const rank = ranks[r.kind] ?? 0;
    if (!rank) { this.play(c, p, t, r, 0); return; }
    if (rank < tuning(p).floor) { this.suppressed++; return; }
    if (this.pending) {
      this.suppressed++;
      if (rank <= ranks[this.pending.kind]!) return;
    }
    this.pending = r;
  }

  flush(c: BaseAudioContext, p: Profile, t: number): void {
    const r = this.pending;
    this.pending = undefined;
    if (!r) return;
    const rank = ranks[r.kind]!;
    const gap = this.lastRank >= 9 ? .16 : tuning(p).gap;
    if (rank === 10) this.clear(t);
    else if (t - this.last < gap && (rank < 7 || rank <= this.lastRank)) {
      this.suppressed++;
      return;
    }
    this.play(c, p, t, r, rank);
    this.last = t;
    this.lastRank = rank;
  }

  private play(c: BaseAudioContext, p: Profile, t: number, r: Request, rank: number): void {
    this.prune(t);
    // Reserve space for a new contact by retiring the weakest, oldest voice.
    // Prevent rapid repeated taps from stacking identical transients.
    if (this.voices.length >= 3 || (!rank && this.voices.some(v => v.rank === 0))) {
      const victim = this.voices.reduce((a, b) => a.rank <= b.rank ? a : b);
      this.fade(victim, t);
      this.voices.splice(this.voices.indexOf(victim), 1);
    }
    this.voices.push(synth(c, p, t, r, rank));
    if (!import.meta.env?.PROD) {
      this.max = Math.max(this.max, this.voices.length);
      this.played[r.kind] = (this.played[r.kind] ?? 0) + 1;
    }
  }
}

const live = new Mixer();
let profile: Profile = 'encore';
let ctx: AudioContext | undefined;
const KEY = 'bb-muted';
export let muted = (() => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } })();
const hidden = (): boolean => typeof document !== 'undefined' && document.hidden;

export function silence(): void { live.clear(ctx?.currentTime ?? 0, ctx?.state !== 'running'); }
export function mixAs(p: Profile): void { if (p !== profile) { silence(); profile = p; } }

/** Called from a gesture. A blocked resume must never hold up gameplay or queue old effects. */
export function wake(): void {
  if (muted || hidden()) return;
  try {
    if (!ctx || ctx.state === 'closed') {
      ctx = new AudioContext({ latencyHint: 'interactive' });
      const context = ctx;
      context.onstatechange = () => {
        if (ctx === context && context.state !== 'running') {
          live.clear(context.currentTime, true);
        }
      };
    }
    if (ctx.state !== 'running') void ctx.resume().catch(() => {});
  } catch { /* Audio is optional on restricted webviews. */ }
}

function pause(): void {
  silence();
  const c = ctx;
  if (!c) return;
  // Let the release reach zero before freezing the audio clock.
  setTimeout(() => {
    if ((muted || hidden()) && c.state === 'running') void c.suspend().catch(() => {});
  }, 24);
}
export function setMuted(on: boolean): void {
  muted = on;
  try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* Storage is optional. */ }
  if (on) pause(); else wake();
}
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => {
  if (hidden()) pause(); else if (ctx) wake();
});

export function cue(kind: Cue, level?: number): void {
  if (muted || hidden() || ctx?.state !== 'running') { live.suppressed++; return; }
  live.submit(ctx, profile, ctx.currentTime, { kind, level });
}
export function flushAudio(): void {
  if (!live.pending) return;
  if (muted || hidden() || ctx?.state !== 'running') { live.pending = undefined; live.suppressed++; return; }
  live.flush(ctx, profile, ctx.currentTime);
}

/** Lab diagnostics. A voice comprises one foreground effect, excluding 5 ms release tails. */
export function audioStats() {
  live.prune(ctx?.currentTime ?? 0);
  return { played: { ...live.played }, suppressed: live.suppressed, active: live.voices.length, max: live.max };
}
export function resetAudioStats(): void {
  live.prune(ctx?.currentTime ?? 0);
  live.played = {};
  live.suppressed = 0;
  live.max = live.voices.length;
}

/** Isolated test render. Times are seconds. Equal times share one combat arbitration pass. */
export async function renderAudio(p: Profile, events: readonly (Request & { at: number })[]): Promise<AudioBuffer> {
  const ordered = [...events].sort((a, b) => a.at - b.at);
  const c = new OfflineAudioContext(1, Math.ceil(((ordered.at(-1)?.at ?? 0) + .5) * 48000), 48000);
  const offline = new Mixer();
  for (let i = 0; i < ordered.length; i++) {
    const r = ordered[i]!;
    offline.submit(c, p, r.at, r);
    if (ordered[i + 1]?.at !== r.at) offline.flush(c, p, r.at);
  }
  return c.startRendering();
}
