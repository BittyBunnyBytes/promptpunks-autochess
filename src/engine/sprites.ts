import { program, texture, type GL, type Stage } from './stage.js';

/** Flat sprites: one quad, one texture and one instanced draw call per batch. */
const VS = `layout(location=0) in vec4 box;layout(location=1) in float rot;layout(location=2) in vec4 uv;
layout(location=3) in vec4 tint;layout(location=4) in vec4 fx;
uniform vec2 view;out vec2 t;out vec4 c;flat out vec2 f;
void main(){vec2 q=vec2(gl_VertexID&1,gl_VertexID>>1);vec2 p=(q-.5)*box.zw;float s=sin(rot),k=cos(rot);
p=vec2(p.x*k-p.y*s,p.x*s+p.y*k)+box.xy;gl_Position=vec4(p.x*view.x-1.,1.-p.y*view.y,0,1);
t=mix(uv.xy,uv.zw,q);c=tint;f=fx.xy;}`;
const FS = `in vec2 t;in vec4 c;flat in vec2 f;uniform sampler2D tex;out vec4 o;
void main(){vec4 s=texture(tex,t);s.rgb=mix(s.rgb*c.rgb,vec3(s.a),f.x);o=s*c.a;o.a*=1.-f.y;}`;
const STRIDE = 36;

/** Packs a colour for `Sprites.add`. Channels are 0-255 and alpha is 0-1. */
export const rgba = (r: number, g: number, b: number, a = 1): number => ((a * 255) << 24 | b << 16 | g << 8 | r) >>> 0;
export const fade = (tint: number, a: number): number => ((tint & 0xffffff) | (a * 255) << 24) >>> 0;
export const WHITE = rgba(255, 255, 255);

export class Sprites {
  count = 0;
  readonly #f32: Float32Array; readonly #u16: Uint16Array; readonly #u32: Uint32Array;
  #prog!: ReturnType<typeof program>; #vao!: WebGLVertexArrayObject; #buf!: WebGLBuffer; #tex!: WebGLTexture;

  readonly #uv: Uint16Array;

  /** Convert immutable atlas bounds to normalized texture coordinates once. */
  constructor(readonly stage: Stage, readonly atlas: HTMLCanvasElement, frames: Uint16Array, readonly max = 8192) {
    const kx = 65535 / atlas.width, ky = 65535 / atlas.height;
    this.#uv = frames.map((v, i) => v * (i % 2 ? ky : kx));
    const mem = new ArrayBuffer(max * STRIDE);
    this.#f32 = new Float32Array(mem); this.#u16 = new Uint16Array(mem); this.#u32 = new Uint32Array(mem);
  }

  setup(gl: GL): void {
    this.#prog = program(gl, VS, FS);
    this.#vao = gl.createVertexArray()!; gl.bindVertexArray(this.#vao);
    this.#buf = gl.createBuffer()!; gl.bindBuffer(gl.ARRAY_BUFFER, this.#buf);
    const attr = (i: number, n: number, type: number, norm: boolean, at: number): void => {
      gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, type, norm, STRIDE, at); gl.vertexAttribDivisor(i, 1);
    };
    attr(0, 4, gl.FLOAT, false, 0); attr(1, 1, gl.FLOAT, false, 16); attr(2, 4, gl.UNSIGNED_SHORT, true, 20);
    attr(3, 4, gl.UNSIGNED_BYTE, true, 28); attr(4, 4, gl.UNSIGNED_BYTE, true, 32);
    this.#tex = texture(gl, this.atlas, 3);
  }

  /** Queues a sprite centred on x, y. A negative width mirrors it. `flash` whitens and `glow` adds light, both 0-1. */
  add(frame: number, x: number, y: number, w: number, h: number, tint = WHITE, rot = 0, flash = 0, glow = 0): void {
    if (this.count >= this.max) return;
    const i = this.count++ * 9, f = this.#f32, u = this.#u16, at = frame * 4, fr = this.#uv;
    f[i] = x; f[i + 1] = y; f[i + 2] = w; f[i + 3] = h; f[i + 4] = rot;
    u[i * 2 + 10] = fr[at]!; u[i * 2 + 11] = fr[at + 1]!; u[i * 2 + 12] = fr[at + 2]!; u[i * 2 + 13] = fr[at + 3]!;
    this.#u32[i + 7] = tint;
    this.#u32[i + 8] = ((glow * 255) << 8) | (flash * 255);
  }

  /** Draws what is queued and empties the queue. Can be called several times a frame. */
  draw(width: number, height: number): void {
    // In WebGL2 a zero srcLength means the rest of the buffer, not an empty upload.
    if (!this.count) return;
    const { gl } = this.stage;
    this.#prog.use();
    gl.uniform2f(this.#prog.u('view'), 2 / width, 2 / height);
    gl.bindVertexArray(this.#vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.#buf); gl.bindTexture(gl.TEXTURE_2D, this.#tex);
    // Fresh storage each time, so the phone never waits for the previous batch.
    gl.bufferData(gl.ARRAY_BUFFER, this.#f32, gl.STREAM_DRAW, 0, this.count * 9);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.count);
    this.count = 0;
  }
}
