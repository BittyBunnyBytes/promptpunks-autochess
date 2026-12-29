/** Tiny synthesised effects, so there are no audio files. Silent until the first tap, when muted, and when hidden. */
let ctx: AudioContext | undefined;
let last = 0;
const KEY = 'bb-muted';
const read = (): boolean => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
export let muted = read();

export function setMuted(on: boolean): void {
  muted = on;
  try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* storage is optional */ }
  if (on) void ctx?.suspend(); else void ctx?.resume();
}
/** Call from a tap: browsers allow sound only after one. */
export function wake(): void {
  if (muted) return;
  ctx ??= new AudioContext();
  if (ctx.state !== 'running') void ctx.resume();
}
document.addEventListener('visibilitychange', () => { if (document.hidden) void ctx?.suspend(); else if (!muted) void ctx?.resume(); });

/** Slides from one pitch to another, in hertz. */
export function blip(from: number, to: number, secs: number, vol = 0.12, type: OscillatorType = 'triangle', wait = 0): void {
  if (muted || !ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime + wait;
  // Crowded fights would otherwise stack dozens of sounds at once.
  if (!wait && t - last < 0.03) return;
  if (!wait) last = t;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + secs);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + secs);
  o.connect(g).connect(ctx.destination);
  o.start(t); o.stop(t + secs);
}
