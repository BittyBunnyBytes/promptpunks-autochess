import { program, type GL, type Stage } from '../engine/stage.js';

/**
 * The arena is a formula, not a picture. An expensive shader draws it once into a
 * texture whenever the size changes, and puts how much each pixel glows in the
 * alpha channel. Each frame then needs one lookup per pixel, plus moving light.
 *
 * Arena units follow the layout art: 1221 wide, 1289 to the bottom of the frame,
 * then the bench. The hex numbers here must match `hexX` and `hexY`.
 */
export const ARENA_W = 1221, ARENA_H = 1454;
const ROW0 = 338, ROW = 101, MID = 565;
/** Hexes get wider towards the viewer. */
export const hexW = (y: number): number => 134 + (y - 300) * 0.014;
export const hexY = (row: number): number => ROW0 + row * ROW;
export const hexX = (col: number, row: number): number => MID + (col + (row & 1) * 0.5 - 2.25) * hexW(hexY(row));
export const BENCH_Y = 1378, benchX = (i: number): number => 170 + i * 176;

/** Middle of the rival commander's platform, across from yours. */
export const RIVAL_X = 112, RIVAL_Y = 296;

const VS = `out vec2 uv;void main(){vec2 q=vec2(gl_VertexID&1,gl_VertexID>>1);uv=q;gl_Position=vec4(q*2.-1.,0,1);}`;
const BAKE = `in vec2 uv;out vec4 o;uniform vec4 map;
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f*=f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){return noise(p)*.5+noise(p*2.1)*.27+noise(p*4.3)*.15+noise(p*8.7)*.08;}
float seg(vec2 p,vec4 s){vec2 a=p-s.xy,b=s.zw-s.xy;return length(a-b*clamp(dot(a,b)/dot(b,b),0.,1.));}
// Distance to a convex shape with four corners, given clockwise.
float half_(vec2 p,vec2 a,vec2 b){vec2 e=normalize(b-a);return dot(p-a,vec2(e.y,-e.x));}
float quad(vec2 p,vec2 a,vec2 b,vec2 c,vec2 d){return max(max(half_(p,a,b),half_(p,b,c)),max(half_(p,c,d),half_(p,d,a)));}
vec3 col;float glow;
void put(vec3 c,float a){col=mix(col,c,a);glow*=1.-a;}
float cover(float d){return smoothstep(1.2,-1.2,d);}
// Brushed purple metal with a lit bevel. The slope of the shape gives the light direction.
void metal(vec2 p,float d,vec3 base,float bevel){
  vec2 n=normalize(vec2(dFdx(d)/max(abs(dFdx(p.x)),1e-4)*sign(dFdx(p.x)),dFdy(d)/dFdy(p.y))+1e-5);
  float e=smoothstep(-bevel,-1.,d),l=dot(n,normalize(vec2(-.45,-.9)));
  vec3 c=base*(.72+.5*fbm(p*vec2(.02,.05)))*(1.+.16*(noise(p*vec2(.9,.06))-.5));
  c=mix(c,base*(1.15+l*1.35)+max(l,0.)*vec3(.12,.06,.2),e*.85);
  put(vec3(.03,.02,.06),cover(d-3.));put(c,cover(d));
}
void gold(float d){
  put(vec3(.1,.05,.03),cover(d-10.));
  float t=clamp(d/7.,0.,1.);
  put(mix(vec3(1.,.8,.36),vec3(.55,.27,.06),t*t)*(.85+.3*uv.y),cover(d-7.));
  put(vec3(1.,.95,.7),.55*cover(d-1.6));
}
void neon(float d,vec3 c,float w){
  col+=c*.55*exp(-max(d-w,0.)/9.);
  put(mix(c,vec3(1),.35),cover(d-w));glow=max(glow,max(cover(d-w),.5*exp(-max(d-w,0.)/10.)));
}
const vec3 TEAL=vec3(.05,.95,.85),PINK=vec3(1.,.08,.62),VIOLET=vec3(.62,.2,.95);

void crown(vec2 p,float s,vec3 c){
  p/=s;float d=min(min(seg(p,vec4(-1,.7,-1.1,-.4)),seg(p,vec4(-1.1,-.4,-.45,.1))),min(seg(p,vec4(-.45,.1,0,-1)),seg(p,vec4(0,-1,.45,.1))));
  d=min(d,min(min(seg(p,vec4(.45,.1,1.1,-.4)),seg(p,vec4(1.1,-.4,1,.7))),seg(p,vec4(-1,.7,1,.7))));
  float f=min(quad(p,vec2(-1.,.7),vec2(-1.05,-.3),vec2(-.4,.1),vec2(-.4,.7)),quad(p,vec2(.4,.7),vec2(.4,.1),vec2(1.05,-.3),vec2(1.,.7)));
  f=min(f,quad(p,vec2(-.45,.7),vec2(-.45,.1),vec2(0.,-1.),vec2(.45,.7)));f=min(f,quad(p,vec2(-.45,.7),vec2(0.,-1.),vec2(.45,.1),vec2(.45,.7)));
  float a=cover(min(d-.1,f)*s);put(c,a);glow=max(glow,a*.8);
}

float octagon(vec2 p,float r){p=abs(p);return max(max(p.x,p.y),(p.x+p.y)*.7071)-r;}
void platform(vec2 p,vec2 at,float s,vec3 light){
  vec2 q=(p-at)*vec2(1.,1.75)/s;
  metal(p,octagon(q-vec2(0.,95.),176.)*s,vec3(.2,.11,.33),12.);
  gold(abs(octagon(q-vec2(0.,40.),178.))*.8*s);
  metal(p,octagon(q,172.)*s,vec3(.2,.13,.31),10.);
  gold(abs(octagon(q,172.))*.75*s);neon(abs(octagon(q,122.))*s,light,2.2);
  put(vec3(.0),.35*smoothstep(110.,10.,length(q-vec2(0.,10.))));
}

void floorTiles(vec2 p,float wall){
  float light=1.-.62*smoothstep(80.,760.,length((p-vec2(600.,660.))*vec2(1.05,.8)));
  col=mix(vec3(.018,.085,.09),vec3(.055,.27,.215),light)*(.72+.56*fbm(p*.017))*(.93+.14*noise(p*.55));
  float wide=134.+(p.y-300.)*.014;
  vec2 g=vec2((p.x-${MID}.)/wide+2.25,(p.y-${ROW0}.)/${ROW}.*.866);
  float row=floor(g.y/.866+.5),best=9.,cr=0.,cc=0.;vec2 rel;
  for(float r=row-1.;r<=row+1.;r++){
    float off=mod(r,2.)*.5,cx=floor(g.x-off+.5);vec2 q=g-vec2(cx+off,r*.866);
    if(dot(q,q)<best){best=dot(q,q);rel=q;cr=r;cc=cx;}
  }
  vec2 q=abs(rel);float e=(.5-max(q.x,dot(q,vec2(.5,.866))))*wide;
  float play=step(-.5,cr)*step(cr,7.5)*step(-.5,cc)*step(cc,4.5),h=hash(vec2(cc,cr)+3.7);
  col*=1.+(h>.6?.16:h<.25?-.1:0.)*mix(.6,1.,play);
  // Your half is a little brighter than the rival half.
  col*=1.+play*(cr>3.5?.2:.02);
  col+=vec3(.01,.05,.04)*play*smoothstep(26.,0.,e);
  float line=smoothstep(2.6,.7,e),halo=exp(-e/6.),s=mix(.14,.62,play)*(.55+.45*noise(p*.012+7.));
  col=mix(col,vec3(.08,.72,.6),line*s*.7);col+=vec3(.02,.26,.21)*halo*s*.25;
  glow=(line*.6+halo*.08)*s;
  float shade=smoothstep(2.,-95.,wall);col*=.3+.7*shade;glow*=shade;
}

void main(){
  vec2 p=vec2(uv.x,1.-uv.y)*map.zw+map.xy;
  float m=${ARENA_W}./2.,hx=abs(p.x-m),sx=sign(p.x-m);vec2 s=vec2(hx,p.y);
  glow=0.;
  // Outer machinery: big dark plates.
  vec2 cell=floor(vec2(p.x/170.,p.y/145.+.5*mod(floor(p.x/170.),2.)));
  vec2 f=vec2(fract(p.x/170.)*170.,fract(p.y/145.+.5*mod(floor(p.x/170.),2.))*145.);
  float pd=-min(min(f.x,170.-f.x),min(f.y,145.-f.y))+2.;
  col=vec3(.05,.03,.09);metal(p,pd,vec3(.095,.066,.165)*(.92+.16*hash(cell)),6.);
  // Floor, with the wall around it built from the distance to its edge.
  float side=hx-(481.+(p.y-190.)*.057),chamfer=((hx-421.)*58.-(p.y-132.)*60.)/83.4;
  float wall=max(max(side,chamfer),max(132.-p.y,p.y-1212.));
  if(wall<0.)floorTiles(p,wall);
  else if(wall<64.&&p.y<1230.){
    // Stone-like metal blocks, cut by seams that follow the wall.
    bool top=132.-p.y>max(side,chamfer);float along=top?hx:p.y+sx*17.;
    float size=top?150.:96.,k=fract(along/size)*size,cut=min(k,size-k);
    metal(p,max(max(8.-wall,wall-62.),3.-cut),vec3(.225,.157,.345)*(.95+.1*hash(vec2(floor(along/size),sx))),8.);
  }
  put(vec3(.02,.03,.06),smoothstep(9.,5.,abs(wall-2.)));

  // Side towers.
  for(float i=0.;i<2.;i++){
    vec2 t=i<.5?p:vec2(1221.-p.x,p.y);
    if(i>.5)t.y-=55.;
    metal(p,quad(t,vec2(-300.,60.),vec2(62.,60.),vec2(100.,112.),vec2(-300.,330.)),vec3(.3,.18,.44),10.);
    // Banner with a crown.
    float b=quad(t,vec2(18.,246.),vec2(66.,210.),vec2(66.,365.),vec2(18.,436.));
    put(vec3(.22,.02,.17)*(1.+.5*noise(p*.03)),cover(b));neon(abs(b)-1.,PINK*.7,1.4);
    vec2 c=t-vec2(42.,308.);c.y+=c.x*.7*(i<.5?1.:1.);crown(c,14.,vec3(1.,.12,.62));
    metal(p,quad(t,vec2(-300.,520.),vec2(62.,540.),vec2(86.,572.),vec2(-300.,760.)),vec3(.33,.19,.5),10.);
    metal(p,quad(t,vec2(-300.,900.),vec2(8.,900.),vec2(8.,1090.),vec2(-300.,1090.)),vec3(.24,.14,.38),10.);
    gold(min(seg(t,vec4(36.,170.,96.,112.)),seg(t,vec4(96.,112.,80.,150.)))-1.);
    gold(min(seg(t,vec4(44.,602.,84.,568.)),min(seg(t,vec4(44.,602.,44.,655.)),seg(t,vec4(84.,568.,78.,600.)))));
    neon(seg(t,vec4(14.,740.,46.,694.)),TEAL,3.);  }

  // Header plate: its lower edge steps up towards the sides.
  float edge=hx<158.?103.:hx<190.?mix(103.,85.,(hx-158.)/32.):hx<278.?mix(85.,62.,(hx-190.)/88.):hx<326.?62.:62.-(hx-326.)*1.25;
  float plate=(p.y-edge)*.8;
  metal(p,max(quad(s,vec2(-1.,-400.),vec2(168.,-400.),vec2(168.,128.),vec2(-1.,128.)),104.-p.y),vec3(.36,.17,.55),7.);
  put(vec3(.075,.045,.15)*(1.+.5*noise(p*vec2(.02,.4)))+vec3(.1,.03,.16)*exp(-abs(p.y-45.)/40.)*exp(-hx/300.),cover(plate));
  metal(p,quad(s,vec2(330.,-300.),vec2(440.,-300.),vec2(452.,18.),vec2(372.,34.)),vec3(.34,.19,.5),8.);
  gold(min(min(seg(s,vec4(0.,103.,158.,103.)),seg(s,vec4(158.,103.,190.,85.))),min(min(seg(s,vec4(190.,85.,278.,62.)),seg(s,vec4(278.,62.,326.,62.))),seg(s,vec4(326.,62.,380.,-5.))))+2.);
  neon(seg(s,vec4(228.,114.,372.,114.)),TEAL,3.);
  // Speed stripes beside the logo.
  float st=p.x*.94+p.y*.5;if(hx>185.&&hx<252.&&abs(p.y-43.)<7.){float a=step(.42,fract((hx-(p.y-43.)*-.6*sx)/17.))*smoothstep(252.,190.,hx);put(PINK*.85,a);glow=max(glow,a*.6);}

  // Bottom ledge, then the deck that holds the bench.
  metal(p,max(1212.-p.y,p.y-1244.),vec3(.34,.17,.6)*(1.+.6*exp(-hx/260.)),8.);
  if(p.y>1246.){float k=fract(p.x/203.5)*203.5;metal(p,max(max(1248.-p.y,p.y-1480.),3.-min(k,203.5-k)),vec3(.13,.085,.22),9.);}
  gold(min(min(seg(p,vec4(108.,1300.,112.,1268.)),seg(p,vec4(112.,1268.,150.,1222.))),min(seg(p,vec4(150.,1222.,236.,1222.)),seg(p,vec4(236.,1222.,268.,1252.)))));
  for(float i=0.;i<5.;i++){
    vec2 q=(p-vec2(170.+i*176.,${BENCH_Y}.))*vec2(1.,1.9);float d=octagon(q,72.);
    metal(p,octagon(q-vec2(0.,18.),76.),vec3(.2,.12,.32),7.);
    put(vec3(.03,.1,.11)*(1.2-length(q)/110.),cover(d));neon(abs(d+5.),TEAL*.42,1.1);
  }

  // Commanders' platforms: the rival's is further away, so it is smaller.
  platform(p,vec2(${RIVAL_X}.,${RIVAL_Y}.),.68,PINK*.8);platform(p,vec2(1066.,1188.),1.,VIOLET);
  crown(p-vec2(1176.,1296.),17.,vec3(1.,.72,.2));
  // Quiet lower deck under the bench, and a soft vignette.
  col*=1.-.35*smoothstep(500.,900.,hx);
  o=vec4(clamp(col,0.,1.),clamp(glow,0.,1.));
}`;

const SHOW = `in vec2 uv;out vec4 o;uniform sampler2D tex;uniform float time;uniform vec4 map;uniform vec4 lamp[4];uniform vec3 tone[4];
void main(){vec4 a=texture(tex,uv);vec2 p=vec2(uv.x,1.-uv.y)*map.zw+map.xy;
  // Power runs through the lines in slow, faint waves.
  float wave=.5+.5*sin(p.y*.0075+p.x*.0035-time*1.5);wave*=wave;wave*=wave;wave*=wave;
  vec3 c=a.rgb*(1.+a.a*(.08+.05*sin(time*2.)+.5*wave));
  // Spells light the floor, and its lines most of all.
  for(int i=0;i<4;i++)if(lamp[i].w>0.){float d=length((p-lamp[i].xy)*vec2(1,1.35))/lamp[i].z;c+=tone[i]*lamp[i].w*exp(-d*d*3.)*(.13+a.a*1.1+a.g*.5);}
  o=vec4(c,1);}`;

export class Arena {
  /** Four moving lights: x, y, radius and strength in arena units, and their colours. */
  readonly lamps = new Float32Array(16).fill(1); readonly tones = new Float32Array(12);
  #bake!: ReturnType<typeof program>; #show!: ReturnType<typeof program>; #tex!: WebGLTexture; #fbo!: WebGLFramebuffer; #vao!: WebGLVertexArrayObject;
  #next = 0;
  constructor(readonly stage: Stage) { for (let i = 3; i < 16; i += 4) this.lamps[i] = 0; }

  setup(gl: GL): void {
    this.#bake = program(gl, VS, BAKE); this.#show = program(gl, VS, SHOW);
    this.#tex = gl.createTexture()!; this.#fbo = gl.createFramebuffer()!; this.#vao = gl.createVertexArray()!;
  }

  /** Redraws the arena for a new size. `x, y, w, h` is the visible part in arena units. */
  resize(x: number, y: number, w: number, h: number): void {
    const { gl, canvas } = this.stage;
    if (this.stage.lost) return;
    gl.bindTexture(gl.TEXTURE_2D, this.#tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, canvas.width, canvas.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.#fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.#tex, 0);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.disable(gl.BLEND); gl.bindVertexArray(this.#vao);
    this.#bake.use(); gl.uniform4f(this.#bake.u('map'), x, y, w, h);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.enable(gl.BLEND);
    this.#show.use(); gl.uniform4f(this.#show.u('map'), x, y, w, h);
  }

  light(x: number, y: number, size: number, r: number, g: number, b: number): void {
    const i = this.#next;
    this.#next = (i + 1) % 4;
    this.lamps.set([x, y, size, 1], i * 4); this.tones.set([r, g, b], i * 3);
  }

  draw(time: number, dt: number): void {
    const { gl, canvas } = this.stage;
    for (let i = 3; i < 16; i += 4) this.lamps[i] = Math.max(0, this.lamps[i]! - dt * 2.6);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.disable(gl.BLEND); gl.bindVertexArray(this.#vao); gl.bindTexture(gl.TEXTURE_2D, this.#tex);
    this.#show.use(); gl.uniform1f(this.#show.u('time'), time);
    gl.uniform4fv(this.#show.u('lamp'), this.lamps); gl.uniform3fv(this.#show.u('tone'), this.tones);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.BLEND);
  }
}
