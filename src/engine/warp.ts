import { program, texture, type GL, type Stage } from './stage.js';

/**
 * Characters that move between their drawn poses. Each one is a fine mesh bent
 * in the vertex shader: she breathes, shifts her weight, her coat and hair trail
 * behind, and whole-body bends and stretches are driven by springs in the game.
 * Two poses can be blended, and a second pass lays the same mesh flat as a shadow.
 *
 * Body space: 0,0 is between the feet, y is up and 1 is her height.
 */
const COLS = 10, ROWS = 16, SIZE = 20;
const VS = (n: number): string => `layout(location=0) in vec2 grid;
layout(location=1) in vec4 a;layout(location=2) in vec4 b;layout(location=3) in vec4 w;layout(location=4) in vec4 e;layout(location=5) in vec4 k;
uniform vec4 rect[${n}];uniform vec4 box[${n}];uniform vec2 view;uniform float time;uniform bool shadow;
out vec2 c;flat out vec4 ra;flat out vec4 ba;flat out vec4 rb;flat out vec4 bb;flat out vec4 fx;flat out vec4 key;flat out float mixAB;
void main(){
  int A=int(b.x),B=int(b.y);ra=rect[A];ba=box[A];rb=rect[B];bb=box[B];mixAB=b.z;fx=e;key=k;
  vec2 lo=min(ba.xw,bb.xw)-.02,hi=max(ba.zy,bb.zy)+.02;
  c=mix(lo,hi,grid);
  vec2 p=c;float h=clamp(c.y,0.,1.05),ph=w.z,back=b.w;
  // Breathing lifts the chest; the weight shift moves hips one way and the head follows late.
  float br=sin(time*2.3+ph);
  p.y+=h*.009*br;p.x+=c.x*.03*br*smoothstep(.5,.62,h)*(1.-smoothstep(.72,.8,h));
  p.x+=.012*sin(time*1.15+ph)*sin(h*3.14);
  p.x+=.016*sin(time*1.15+ph-.9)*smoothstep(.62,1.,h);
  // The coat hangs on her left from the front and on her right from behind. Boots stay planted.
  float side=back>.5?1.:-1.;
  float coat=smoothstep(.03,.3,c.x*side)*smoothstep(.1,.22,h)*(1.-smoothstep(.42,.6,h));
  p.x+=coat*(.026*sin(time*2.7+ph+c.y*8.)*(1.+w.w*2.)-w.x*.55+side*w.w*.05);
  p.y+=coat*(.02*sin(time*2.1+ph+c.x*9.)+w.w*.05);
  // Loose hair at the edges of the head.
  float hair=smoothstep(.07,.2,abs(c.x+side*-.04))*smoothstep(.66,.76,h);
  p.y+=hair*(.008*sin(time*3.1+ph+c.x*14.)-w.y*.35);p.x-=hair*w.x*.18;
  // Whole-body bend and stretch.
  p.x+=w.x*h*h;p.y-=w.x*w.x*h*.35;
  p.y*=1.+w.y;p.x*=1.-w.y*.55;
  p.x*=a.w;
  vec2 s=shadow?vec2(p.x-p.y*.3,p.y*.2):vec2(p.x,-p.y);
  s=a.xy+s*a.z;gl_Position=vec4(s.x*view.x-1.,1.-s.y*view.y,0,1);
}`;
const FS = `in vec2 c;flat in vec4 ra;flat in vec4 ba;flat in vec4 rb;flat in vec4 bb;flat in vec4 fx;flat in vec4 key;flat in float mixAB;
uniform sampler2D tex;uniform vec2 sheet;uniform bool shadow;uniform float time;out vec4 o;
vec4 pose(vec2 p,vec4 r,vec4 b){vec2 t=(p-b.xy)/(b.zw-b.xy);vec2 q=step(0.,t)*step(t,vec2(1));
  return texture(tex,(r.xy+clamp(t,0.,1.)*r.zw)/sheet)*q.x*q.y;}
vec4 at(vec2 p){return mix(pose(p,ra,ba),pose(p,rb,bb),mixAB);}
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
void main(){
  vec4 s=at(c);
  // Hologram: she builds from the feet up in small blocks, and breaks up the same way.
  float cut=1.,edge=0.;
  if(fx.y>0.){float n=hash(floor(c*46.))*.35+clamp(c.y,0.,1.)*.65,d=fx.y*1.08-.04;cut=step(n,1.-d);edge=cut*smoothstep(.13,0.,1.-d-n);}
  if(shadow){o=vec4(0,0,0,s.a*cut*.42*fx.w*(1.-.55*clamp(c.y,0.,1.)));return;}
  // Rim light from the arena on the upper right, found by looking for the edge of her outline.
  float lit=s.a*(1.-pose(c+vec2(.016,.014),rb,bb).a);
  s.rgb+=s.a*lit*vec3(.2,.75,.7);
  s.rgb=mix(s.rgb,vec3(s.a),fx.x);
  // A charged fighter glows from within, brighter where a slow band rises through her.
  s.rgb+=s.a*fx.z*key.rgb*(.16+.5*smoothstep(.86,1.,sin(c.y*7.-time*5.)));
  s.rgb=mix(s.rgb,s.a*vec3(.5,1.,.92),edge);
  // Coloured outline.
  float ring=0.;
  if(key.a>0.){const float d=.013;ring=max(max(at(c+vec2(d,0)).a,at(c-vec2(d,0)).a),max(at(c+vec2(0,d)).a,at(c-vec2(0,d)).a))*(1.-s.a)*key.a;}
  o=(s+vec4(key.rgb,1)*ring)*cut*fx.w;
}`;

export class WarpSprites {
  count = 0;
  readonly #data: Float32Array;
  readonly #parts: [TexImageSource, number, number][] = [];
  #dirty = false;
  #prog!: ReturnType<typeof program>; #vao!: WebGLVertexArrayObject; #buf!: WebGLBuffer; #tex: WebGLTexture | null = null;

  /** `poses` has eight numbers each: atlas x, y, width, height, then left, top, right, bottom in body space. */
  constructor(readonly stage: Stage, readonly sheet: readonly [number, number], readonly poses: Float32Array, readonly max = 64) {
    this.#data = new Float32Array(max * SIZE);
  }
  /** Adds one character's picture at its place in the sheet. The game is playable before any arrive. */
  put(image: TexImageSource, left: number, top: number): void { this.#parts.push([image, left, top]); if (!this.stage.lost) this.#fill(this.stage.gl, image, left, top); }
  #fill(gl: GL, image: TexImageSource, left: number, top: number): void {
    this.#tex ??= texture(gl, this.sheet, 2);
    gl.bindTexture(gl.TEXTURE_2D, this.#tex); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, left, top, gl.RGBA, gl.UNSIGNED_BYTE, image);
    this.#dirty = true;
  }

  setup(gl: GL): void {
    const n = this.poses.length / 8;
    this.#prog = program(gl, VS(n), FS); this.#prog.use();
    const rect = new Float32Array(n * 4), box = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { rect.set(this.poses.subarray(i * 8, i * 8 + 4), i * 4); box.set(this.poses.subarray(i * 8 + 4, i * 8 + 8), i * 4); }
    gl.uniform4fv(this.#prog.u('rect'), rect); gl.uniform4fv(this.#prog.u('box'), box);
    gl.uniform2f(this.#prog.u('sheet'), this.sheet[0], this.sheet[1]);
    this.#vao = gl.createVertexArray()!; gl.bindVertexArray(this.#vao);
    const grid: number[] = [], index: number[] = [];
    for (let y = 0; y <= ROWS; y++) for (let x = 0; x <= COLS; x++) grid.push(x / COLS, y / ROWS);
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) { const i = y * (COLS + 1) + x; index.push(i, i + 1, i + COLS + 1, i + 1, i + COLS + 2, i + COLS + 1); }
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(grid), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(index), gl.STATIC_DRAW);
    this.#buf = gl.createBuffer()!; gl.bindBuffer(gl.ARRAY_BUFFER, this.#buf);
    for (let i = 0; i < 5; i++) { gl.enableVertexAttribArray(i + 1); gl.vertexAttribPointer(i + 1, 4, gl.FLOAT, false, SIZE * 4, i * 16); gl.vertexAttribDivisor(i + 1, 1); }
    this.#tex = null;
    for (const [image, left, top] of this.#parts) this.#fill(gl, image, left, top);
  }

  /**
   * Queues a character standing at x, y. Draw order is queue order.
   * bend and stretch are springs around 0; flutter lifts the coat; flash, gone, power and alpha run 0-1.
   */
  add(
    x: number, y: number, size: number, flip: number, poseA: number, poseB: number, blend: number, back: boolean,
    bend: number, stretch: number, phase: number, flutter: number, flash: number, gone: number, power: number, alpha: number,
    r: number, g: number, b: number, outline: number,
  ): void {
    if (this.count >= this.max) return;
    const d = this.#data, i = this.count++ * SIZE;
    d[i] = x; d[i + 1] = y; d[i + 2] = size; d[i + 3] = flip; d[i + 4] = poseA; d[i + 5] = poseB; d[i + 6] = blend; d[i + 7] = back ? 1 : 0;
    d[i + 8] = bend; d[i + 9] = stretch; d[i + 10] = phase; d[i + 11] = flutter; d[i + 12] = flash; d[i + 13] = gone; d[i + 14] = power; d[i + 15] = alpha;
    d[i + 16] = r; d[i + 17] = g; d[i + 18] = b; d[i + 19] = outline;
  }

  draw(width: number, height: number, time: number): void {
    const { gl } = this.stage, n = this.count;
    this.count = 0;
    if (!this.#tex || !n) return;
    this.#prog.use();
    gl.uniform2f(this.#prog.u('view'), 2 / width, 2 / height); gl.uniform1f(this.#prog.u('time'), time);
    gl.bindVertexArray(this.#vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.#buf); gl.bindTexture(gl.TEXTURE_2D, this.#tex);
    gl.bufferData(gl.ARRAY_BUFFER, this.#data, gl.STREAM_DRAW, 0, n * SIZE);
    // Several sheets can arrive between frames. Context recovery reuploads all of them.
    if (this.#dirty) { gl.generateMipmap(gl.TEXTURE_2D); this.#dirty = false; }
    for (let shadow = 1; shadow >= 0; shadow--) {
      gl.uniform1i(this.#prog.u('shadow'), shadow);
      gl.drawElementsInstanced(gl.TRIANGLES, COLS * ROWS * 6, gl.UNSIGNED_SHORT, 0, n);
    }
  }
}
