/** Frame loop that stops when hidden and lowers the resolution if frames run long. */
export class Loop {
  /** Device pixels per CSS pixel in use, and recent averages in milliseconds. */
  scale: number; gap = 16; work = 0;
  readonly #top = Math.min(2, window.devicePixelRatio || 1);
  #id = 0; #last = 0; #slow = 0; #skip = false;
  /** Average gap before the last cut in resolution, and frames left to judge it. */
  #before = 0; #trial = 0; #settled = false;

  /** `frame` gets seconds since the last frame. `calm` may halve the frame rate to save battery. */
  constructor(readonly frame: (dt: number) => void, readonly calm: () => boolean, readonly resized: () => void) {
    this.scale = this.#top;
    document.addEventListener('visibilitychange', () => (document.hidden ? this.stop() : this.start()));
    if (!document.hidden) this.start();
  }
  start(): void { if (!this.#id) { this.#last = 0; this.#id = requestAnimationFrame(this.#run); } }
  stop(): void { cancelAnimationFrame(this.#id); this.#id = 0; }

  readonly #run = (now: number): void => {
    this.#id = requestAnimationFrame(this.#run);
    const calm = this.calm();
    if (calm && (this.#skip = !this.#skip)) return;
    const gap = this.#last ? now - this.#last : 16;
    this.#last = now;
    const t = performance.now();
    // After a long pause, carry on from where the game was.
    this.frame(Math.min(0.1, gap / 1000));
    this.work += (performance.now() - t - this.work) * 0.05;
    if (gap < 250) this.gap += (gap - this.gap) * 0.05;
    if (calm) return;
    if (this.#trial && !--this.#trial && this.gap > this.#before * 0.87) {
      // Fewer pixels did not help, as in Low Power Mode, so give the sharpness back.
      this.scale = Math.min(this.#top, this.scale + 0.5); this.#settled = true; this.resized();
    }
    if (this.#settled || this.#trial) return;
    this.#slow = gap > 21 ? this.#slow + 1 : Math.max(0, this.#slow - 0.5);
    if (this.#slow > 45 && this.scale > 1) { this.#before = this.gap; this.#trial = 70; this.#slow = 0; this.scale = Math.max(1, this.scale - 0.5); this.resized(); }
  };
}
