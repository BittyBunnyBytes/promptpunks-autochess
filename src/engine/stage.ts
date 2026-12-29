/** Owns the WebGL2 context. Phones drop it in the background, so every layer can rebuild itself. */
export type GL = WebGL2RenderingContext;
export type Layer = { setup(gl: GL): void };

export class Stage {
  readonly gl: GL;
  lost = false;
  readonly #layers: Layer[] = [];

  constructor(readonly canvas: HTMLCanvasElement, readonly restored: () => void) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => {
      this.lost = false;
      this.#blend();
      for (const l of this.#layers) l.setup(gl);
      this.restored();
    });
    this.#blend();
  }
  add<T extends Layer>(layer: T): T { this.#layers.push(layer); layer.setup(this.gl); return layer; }
  // Colours are premultiplied, so normal and glowing sprites share one blend mode.
  #blend(): void { this.gl.enable(this.gl.BLEND); this.gl.blendFunc(this.gl.ONE, this.gl.ONE_MINUS_SRC_ALPHA); }
}

/** Compiles a program and returns it with a lookup for its uniforms. */
export function program(gl: GL, vs: string, fs: string): { use(): void; u(name: string): WebGLUniformLocation | null } {
  const p = gl.createProgram()!, known = new Map<string, WebGLUniformLocation | null>();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, `#version 300 es\nprecision highp float;${src}`); gl.compileShader(s); gl.attachShader(p, s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) ?? 'shader failed');
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p) ?? 'link failed');
  return {
    use: () => gl.useProgram(p),
    u: (name) => { if (!known.has(name)) known.set(name, gl.getUniformLocation(p, name)); return known.get(name)!; },
  };
}

/** Makes a texture from a picture, or an empty one of the given size to fill in later. */
export function texture(gl: GL, image: TexImageSource | readonly [number, number], lod: number): WebGLTexture {
  const t = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  if ('length' in image) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, image[0], image[1], 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  // Blank sheets get their mipmaps after the first actual upload.
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, lod);
  if (!('length' in image)) gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  // Pictures in an atlas are only a few pixels apart, so the smallest sizes would mix them.
  gl.texParameterf(gl.TEXTURE_2D, gl.TEXTURE_MAX_LOD, lod);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}
