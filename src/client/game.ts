import { Loop } from '../engine/loop.js';
import { blip, muted, setMuted, wake } from '../engine/sound.js';
import { Sprites, WHITE, fade, rgba } from '../engine/sprites.js';
import { Stage } from '../engine/stage.js';
import { WarpSprites } from '../engine/warp.js';
import type { Finish, Finished } from '../shared/api.js';
import {
  Battle, COLS, EV_CAST, EV_DEATH, EV_DODGE, EV_HEAL, EV_HIT, EV_LEAP, EV_SHOT, EV_SWING, TICKS, cellOf,
} from '../shared/battle.js';
import {
  BENCH, BUY, Match, READY, REROLL, REROLL_COST, SELL, SLOTS, boardCount, dayOf, moveCode, seedOf, sellValue, teamCap, type Fight,
} from '../shared/match.js';
import { ASSASSIN, BLAST, CLEAVE, NOVA, QUAKE, ROLES, SKILLS, SLAM, SNIPE, STAR_POWER, STUN, TAUNT, TRAITS, VENOM, UNITS, kindOf, pack, starOf, traitCounts, traitLevel } from '../shared/units.js';
import { ATTACK, BOSS, CHEER, FIGHT, FOE, HURT, MINE, RIVAL, draw as drawActor, flash, play, push, reset, step } from './actors.js';
import { COMMANDERS, lineup, pickOf } from '../shared/commanders.js';
import { ARENA_H, ARENA_W, Arena, BENCH_Y, RIVAL_X, RIVAL_Y, benchX, hexW, hexX, hexY } from './arena.js';
import { F_BOLT, F_BOX, F_DIGIT, F_HEX, F_MARK, F_PERSON, F_RING, F_SHARD, F_SLASH, F_SOFT, F_STAR, F_TRAIT, buildAtlas } from './art.js';
import { FILES, POSES, SHEET, SPOTS } from './cast.js';
import { CHIP, CROWN, HEART, LIST, QUIET, SPEAKER, TRAIT_ICONS, icon } from './icons.js';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const make = (tag: string, text = '', cls = ''): HTMLElement => {
  const e = document.createElement(tag);
  e.textContent = text; e.className = cls;
  return e;
};
const button = (text: string, run: () => void, cls = ''): HTMLElement => {
  const b = make('button', text, cls);
  (b as HTMLButtonElement).type = 'button';
  b.addEventListener('click', run);
  return b;
};
const body = document.body, canvas = $<HTMLCanvasElement>('board'), info = $('info'), shop = $('shop'), banner = $('banner');

// ---------------------------------------------------------------- match state

const SAVE = 'pp-match-2';
let day = dayOf(Date.now());
/** Practice matches use a random seed and are not scored. */
let daily = true;
let match = new Match(seedOf(day));
let fight: Fight | null = null, battle: Battle | null = null;
/** Hearts as shown, which lag behind the rules until the fight has been watched. */
let hearts = match.players.map((p) => p.hp);
let selected = -1, speed = 1, clock = 0, hold = 0;

function save(): void {
  try {
    if (match.over) localStorage.removeItem(SAVE);
    else localStorage.setItem(SAVE, JSON.stringify({ day, daily, seed: match.seed, log: match.log }));
  } catch { /* storage is optional */ }
}
function restore(): void {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE) ?? 'null') as { day: number; daily: boolean; seed: number; log: number[] } | null;
    if (!s || (s.daily && s.day !== day)) return;
    match = Match.replay(s.seed, s.log);
    daily = s.daily;
  } catch { match = new Match(seedOf(day)); }
}
function begin(isDaily: boolean): void {
  day = dayOf(Date.now()); daily = isDaily;
  match = new Match(isDaily ? seedOf(day) : Math.floor(Math.random() * 0x7fffffff));
  fight = battle = null; selected = -1;
  $<HTMLDialogElement>('end').close();
  chooseTeams(); save(); showPlan();
}

// ------------------------------------------------------------ controls (DOM)

/** One character per role, so it is easy to see who does what: Abby is the tank, Alice the fighter, Bratty the assassin, Bitty the marksman and Helga the caster. */
const LOOK = UNITS.map((u) => [3, 2, 4, 1, 0][u.role]!);
/** Who commands each team, yours first. The day decides, unless you picked someone on the feed page. */
let teams = [0, 1, 2, 3];
const chooseTeams = (): void => { teams = lineup(daily ? day : match.seed, pickOf(day)); };
const leadOf = (team: number): number => teams[team]!;
const nameOf = (team: number): string => COMMANDERS[leadOf(team)]!;
/** The colour of each character's outline as a rival. */
const AURAS = [[1, 0.3, 0.9], [0.3, 1, 0.8], [1, 0.5, 0.2], [1, 0.15, 0.2], [1, 0.35, 0.7]];
const rivalNow = (): number => fight?.rival ?? match.rival;
/** Height on the board zoom on the cards and sideways nudge there, per character. */
const HEIGHT = [1, 0.9, 1.04, 0.88, 1.02], ZOOM = [1.32, 1.22, 1.3, 1.1, 1.15], SHIFT = [0, 0, 0, -30, 0];
/** Outline strength. The dark characters need more to stand out from the floor. */
const EDGE = [0.5, 0.5, 0.5, 0.95, 0.9];
const COLORS = UNITS.map((u) => [1, 3, 5].map((i) => parseInt(u.color.slice(i, i + 2), 16) / 255));
const TINTS = COLORS.map((c) => rgba(c[0]! * 255, c[1]! * 255, c[2]! * 255));
const castImages: HTMLImageElement[] = [];

const cards = [0, 1, 2].map((i) => {
  const b = button('', () => buy(i), 'card') as HTMLButtonElement, art = document.createElement('canvas');
  art.width = 200; art.height = 150;
  const cost = make('i'), name = make('strong'), traits = make('em'), tag = make('u', 'Merge');
  b.append(art, name, traits, cost, tag);
  return { b, g: art.getContext('2d')!, cost, name, traits, tag, kind: -1 };
});
/** Head and shoulders, cut from the character atlas. */
function portrait(g: CanvasRenderingContext2D, kind: number): void {
  g.clearRect(0, 0, 200, 150);
  const who = LOOK[kind]!, image = castImages[who], [px, py] = SPOTS[who]!;
  if (!image) return;
  const at = LOOK[kind]! * 160, [x, y, w, h] = POSES.subarray(at, at + 4) as unknown as [number, number, number, number], [left] = POSES.subarray(at + 4);
  const zoom = ZOOM[LOOK[kind]!]!;
  g.drawImage(image, x - px, y - py, w, h * 0.62, 104 + SHIFT[who]! + left! * 244 * zoom, 5, w * zoom, h * 0.62 * zoom);
}
const speedButton = button('Speed 1x', () => { speed = speed === 1 ? 2 : 1; speedButton.textContent = `Speed ${speed}x`; });
const skipButton = button('Skip to result', () => { if (battle) while (battle.winner < 0) battle.step(); });
const fightBox = make('div', '', 'big');
fightBox.append(speedButton, skipButton);

function showLives(): void {
  $('round').textContent = `Round ${fight?.round ?? match.round}`;
  $('lives').replaceChildren(...match.players.slice(1).map((p, k) => {
    const i = k + 1, li = make('li', nameOf(k + 1), hearts[i]! <= 0 ? 'out' : i === (fight?.rival ?? match.rival) ? 'foe' : ''), b = make('b');
    b.append(icon(HEART), String(hearts[i]));
    li.append(b); li.setAttribute('aria-label', `${nameOf(k + 1)}: ${hearts[i]} hearts`);
    return li;
  }));
  $('hp').textContent = String(hearts[0]);
  $('whoname').textContent = nameOf(0);
  $('hpbar').style.setProperty('--w', `${hearts[0]! * 10}%`);
  const r = rivalNow();
  $('foename').textContent = nameOf(r); $('foehp').textContent = String(hearts[r]);
  $('foebar').style.setProperty('--w', `${hearts[r]! * 10}%`); $('foebar').setAttribute('aria-label', `${nameOf(r)}: ${hearts[r]} hearts`);
  $('beaten').textContent = `${hearts.filter((h, i) => i && h <= 0).length}/3`;
}

/** Trait badges down the left of the arena. Tapping one explains it. */
function showTraits(): void {
  const list: HTMLElement[] = [];
  const counts = traitCounts(match.me.slots), ranked = counts.map((_, i) => i).filter((i) => counts[i]! >= (battle ? 2 : 1)).sort((a, b) => counts[b]! - counts[a]!);
  ranked.slice(0, 4).forEach((i) => {
    const n = counts[i]!;
    const t = TRAITS[i]!, b = button('', () => tell(`${t.name}: ${t.info.toLowerCase()}.`), traitLevel(n) ? 'on' : '');
    b.style.setProperty('--c', t.color); b.setAttribute('aria-label', `${t.name}, ${n} on the board`);
    const o = make('span'); o.append(icon(TRAIT_ICONS[i]!));
    b.append(o, make('b', `${n}/${n < 2 ? 2 : 4}`));
    list.push(b);
  });
  $('traits').replaceChildren(...list);
}
function tell(text: string): void { info.replaceChildren(make('p', text)); }

function showInfo(): void {
  const v = selected >= 0 ? match.me.slots[selected]! : 0;
  if (v) {
    const u = UNITS[kindOf(v)]!, p = make('p');
    p.append(make('b', `${u.name} ${'★'.repeat(starOf(v))} `), `${ROLES[u.role]!.name}. ${SKILLS[u.skill]}.`);
    info.replaceChildren(p, button(`Sell +${sellValue(v)}`, () => sell(selected)));
  } else if (match.round > 2) tell(`Next fight: ${nameOf(match.rival)}`);
  else tell(match.log.length < 2 ? 'Tap a card to buy it. Two of the same fighter merge into a stronger one.' : `Next fight: ${nameOf(match.rival)}. Drag fighters to arrange them.`);
}

function showPlan(): void {
  const me = match.me;
  hearts = match.players.map((p) => p.hp);
  showLives(); showTraits(); showInfo();
  if (shop.firstChild !== cards[0]!.b) shop.replaceChildren(...cards.map((c) => c.b));
  cards.forEach((c, i) => {
    const kind = me.shop[i]!, u = UNITS[kind]!;
    if (c.kind !== kind) {
      c.kind = kind;
      portrait(c.g, kind); c.b.style.setProperty('--c', u.color);
      c.name.textContent = u.name; c.cost.textContent = String(u.cost);
      c.traits.replaceChildren(...u.traits.map((t) => { const s = make('span', TRAITS[t]!.name); s.style.color = TRAITS[t]!.color; return s; }));
    }
    const twin = me.slots.includes(pack(kind, 1));
    c.tag.hidden = !twin; c.b.classList.toggle('twin', twin);
    c.b.disabled = !match.canBuy(i);
    c.b.setAttribute('aria-label', `Buy ${u.name} for ${u.cost} credits${twin ? ', merges' : ''}`);
  });
  $('credits').replaceChildren(icon(CHIP), String(me.credits)); $('credits').setAttribute('aria-label', `${me.credits} credits`);
  $<HTMLButtonElement>('reroll').disabled = me.credits < REROLL_COST;
  const ready = $<HTMLButtonElement>('ready');
  ready.disabled = !me.slots.some(Boolean);
}

function act(code: number): boolean {
  if (battle || drag >= 0) return false;
  const before = match.me.slots.slice(), r = match.act(code);
  if (!r) return false;
  save();
  if (typeof r === 'object') { startFight(r); return true; }
  match.me.slots.forEach((v, i) => {
    if (!v || v === before[i]) return;
    // A fighter who moved lands with a bounce; a new one is beamed in.
    if (before.includes(v) && code >= 38) { reset(MINE + i); push(MINE + i, true, 0, -2.6); } else { pop[i] = 1; reset(MINE + i); push(MINE + i, true, 0, 2); }
  });
  for (const m of match.merges) {
    slotXY(m.slot);
    pop[m.slot] = 0; flash[MINE + m.slot] = 1; play(MINE + m.slot, CHEER); push(MINE + m.slot, true, 0, 3.4);
    burst(at.x, at.y - hex * 0.7, 18, 255, 216, 74); ring(at.x, at.y, 1.8, rgba(255, 216, 74)); light(at.x, at.y, 330, 1, 0.75, 0.2);
    blip(520, 780, 0.12, 0.12); blip(780, 1180, 0.18, 0.12, 'triangle', 0.09);
  }
  if (selected >= 0 && !match.me.slots[selected]) selected = -1;
  showPlan();
  return true;
}
function buy(i: number): void { selected = -1; if (act(BUY + i) && !match.merges.length) blip(300, 460, 0.1); }
function sell(slot: number): void { selected = -1; if (act(SELL + slot)) blip(520, 260, 0.14); }

function say(text: string, small = ''): void {
  banner.replaceChildren(text);
  if (small) banner.append(make('small', small));
  banner.classList.toggle('on', !!text);
}

function startFight(f: Fight): void {
  fight = f; battle = new Battle(f.a, f.b, f.seed);
  selected = -1; clock = 0; hold = 0.7;
  lunge.fill(0); shown.fill(1); dead.fill(0); shotN = 0;
  for (let i = 0; i < 12; i++) reset(FIGHT + i);
  play(BOSS, ATTACK); push(BOSS, true, 2, 1); play(RIVAL, ATTACK); push(RIVAL, false, 2, 1);
  body.classList.add('fight');
  showLives(); showTraits();
  tell(`${nameOf(0)} against ${nameOf(f.rival)}`);
  shop.replaceChildren(fightBox);
  say('Fight!'); blip(220, 440, 0.25, 0.14, 'sawtooth');
}

function endFight(): void {
  fight = battle = null; body.classList.remove('fight');
  say(''); showPlan();
  if (match.over) void showEnd();
}

async function showEnd(): Promise<void> {
  const box = $<HTMLDialogElement>('end'), m = match, wasDaily = daily, onDay = day;
  const title = ['', 'You outlasted them all!', 'Second place', 'Third place', 'Fourth place'][m.place]!;
  const note = make('p', wasDaily ? 'Saving your score...' : 'Practice match. Scores are not saved.'), list = make('ol');
  box.replaceChildren(make('h2', title), make('div', String(m.score), 'score'), note, list,
    button("Play today's brawl again", () => begin(true)), button('Practice a random brawl', () => begin(false)));
  if (!box.open) box.showModal();
  if (!wasDaily) return;
  const send = async (): Promise<void> => {
    try {
      const r = await fetch('/api/finish', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ day: onDay, log: m.log } satisfies Finish) });
      if (!r.ok) throw new Error(String(r.status));
      const s = (await r.json()) as Finished;
      note.textContent = s.saved ? `Your best today: ${s.best} (rank ${s.rank})` : 'Sign in to Reddit to join the leaderboard.';
      list.replaceChildren(...s.top.slice(0, 5).map((t, i) => {
        const li = make('li', '', t.name === s.name ? 'me' : '');
        li.append(make('span', `${i + 1}. ${t.name}`), make('span', String(t.score)));
        return li;
      }));
    } catch {
      note.textContent = 'Your score could not be saved. ';
      note.append(button('Try again', () => { note.textContent = 'Saving your score...'; void send(); }));
    }
  };
  await send();
}

$('reroll').addEventListener('click', () => { if (act(REROLL)) blip(400, 300, 0.08); });
$('ready').addEventListener('click', () => act(READY));
const showMute = (): void => { $('mute').replaceChildren(icon(muted ? QUIET : SPEAKER)); $('mute').setAttribute('aria-label', 'Mute sound'); $('mute').setAttribute('aria-pressed', String(muted)); };
$('mute').addEventListener('click', () => { setMuted(!muted); wake(); showMute(); });
addEventListener('pointerdown', wake);

// ------------------------------------------------------------- layout and input

let W = 1, H = 1, S = 1, hex = 1, tall = 1, ax = 0, ay = 0;
const at = { x: 0, y: 0 };
/** Where a fighter's feet go, a little below the middle of the tile. */
function cellXY(cell: number): void {
  const r = Math.floor(cell / COLS);
  at.x = ax + hexX(cell % COLS, r) * S; at.y = ay + (hexY(r) + 16) * S;
}
function slotXY(slot: number): void {
  if (slot < BENCH) return cellXY(cellOf(slot, 0));
  at.x = ax + benchX(slot - BENCH) * S; at.y = ay + (BENCH_Y + 8) * S;
}
function slotNear(x: number, y: number): number {
  let best = -1, bd = hex * hex;
  for (let i = 0; i < SLOTS; i++) {
    slotXY(i);
    const d = (at.x - x) ** 2 + (at.y - y) ** 2 * 1.6;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}
/** The fighter under the finger, nearest one first. */
function fighterAt(x: number, y: number): number {
  let best = -1, by = -1;
  for (let i = 0; i < SLOTS; i++) {
    if (!match.me.slots[i]) continue;
    slotXY(i);
    if (Math.abs(at.x - x) < hex * 0.46 && y < at.y + hex * 0.25 && y > at.y - tall && at.y > by) { best = i; by = at.y; }
  }
  return best;
}
function resize(): void {
  const box = canvas.getBoundingClientRect(), w = Math.round(box.width * loop.scale) || 1, h = Math.round(box.height * loop.scale) || 1;
  if (w === canvas.width && h === canvas.height && S !== 1) return;
  W = box.width || 1; H = box.height || 1;
  canvas.width = w; canvas.height = h;
  S = Math.min(W / ARENA_W, H / ARENA_H);
  ax = (W - ARENA_W * S) / 2; ay = (H - ARENA_H * S) / 2;
  hex = hexW(700) * S; tall = 220 * S;
  const hud = $('hud').style;
  hud.setProperty('--s', `${S}px`); hud.left = `${ax}px`; hud.top = `${ay}px`;
  arena.resize(-ax / S, -ay / S, W / S, H / S);
}
const light = (x: number, y: number, size: number, r: number, g: number, b: number): void => arena.light((x - ax) / S, (y - ay) / S, size, r, g, b);

let drag = -1, dragX = 0, dragY = 0, holdX = 0, holdY = 0, downX = 0, downY = 0, moved = false, pointer = -1;
const local = (e: PointerEvent): void => { const b = canvas.getBoundingClientRect(); dragX = e.clientX - b.left; dragY = e.clientY - b.top; };
const overSell = (e: PointerEvent): boolean => {
  const b = $('sell').parentElement!.getBoundingClientRect();
  return e.clientX >= b.left && e.clientX <= b.right && e.clientY >= b.top && e.clientY <= b.bottom;
};
canvas.addEventListener('pointerdown', (e) => {
  if (battle) { if (battle.winner >= 0) hold = 0; return; }
  if (pointer >= 0 || match.over) return;
  local(e);
  // Fighters stand taller than their tile, so look for one under the finger first.
  const hit = fighterAt(dragX, dragY), tile = slotNear(dragX, dragY), s = selected >= 0 && tile >= 0 ? tile : hit;
  downX = dragX; downY = dragY; moved = false;
  if (s >= 0 && match.me.slots[s] && !(selected >= 0 && selected !== s)) {
    drag = s; pointer = e.pointerId;
    slotXY(s); holdX = at.x - dragX; holdY = at.y - dragY;
    canvas.setPointerCapture(pointer);
  } else if (selected >= 0) {
    const from = selected;
    selected = -1;
    if (s < 0 || s === from || !act(moveCode(from, s))) showInfo(); else blip(260, 340, 0.06);
  }
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerId !== pointer) return;
  local(e);
  if (!moved && Math.hypot(dragX - downX, dragY - downY) > 7) {
    moved = true; selected = -1; body.classList.add('drag');
    $('sell').textContent = `Drop here to sell for ${sellValue(match.me.slots[drag]!)}`;
  }
  if (moved) $('sell').classList.toggle('hot', overSell(e));
});
const release = (e: PointerEvent, drop: boolean): void => {
  if (e.pointerId !== pointer) return;
  const from = drag, out = overSell(e);
  pointer = drag = -1;
  body.classList.remove('drag'); $('sell').classList.remove('hot');
  if (!drop) return;
  if (!moved) { selected = selected === from ? -1 : from; blip(340, 380, 0.05, 0.07); showInfo(); return; }
  if (out) return sell(from);
  const to = slotNear(dragX + holdX, dragY + holdY);
  if (to >= 0 && to !== from && act(moveCode(from, to))) blip(260, 340, 0.06);
};
canvas.addEventListener('pointerup', (e) => release(e, true));
canvas.addEventListener('pointercancel', (e) => release(e, false));

// ---------------------------------------------------------------------- effects
// Fixed-size pools: nothing is created while a fight is drawn.

const pop = new Float32Array(SLOTS), lunge = new Float32Array(12), shown = new Float32Array(12), dead = new Float32Array(12);
const PARTS = 256, part = new Float32Array(PARTS * 9);
let partAt = 0;
function spark(x: number, y: number, vx: number, vy: number, life: number, size: number, r: number, g: number, b: number): void {
  const i = partAt * 9;
  partAt = (partAt + 1) % PARTS;
  part[i] = x; part[i + 1] = y; part[i + 2] = vx; part[i + 3] = vy; part[i + 4] = part[i + 5] = life; part[i + 6] = size;
  part[i + 7] = rgba(r, g, b, 0) & 0xffffff;
}
function burst(x: number, y: number, n: number, r: number, g: number, b: number): void {
  for (let k = 0; k < n; k++) {
    const a = Math.random() * 6.283, v = hex * (0.6 + Math.random() * 1.8);
    spark(x, y, Math.cos(a) * v, Math.sin(a) * v - hex * 0.5, 0.3 + Math.random() * 0.35, hex * (0.14 + Math.random() * 0.14), r, g, b);
  }
}
/**
 * Rising numbers: x, y, value, seconds left, colour. Each fighter has one for damage and one
 * for healing, and quick hits add up in it, so numbers never pile on top of each other.
 */
const num = new Float64Array(24 * 5);
function number(i: number, x: number, y: number, v: number, tint: number): void {
  const k = i * 5, live = num[k + 3]! > 0.35;
  num.set([live ? num[k]! : x, live ? num[k + 1]! : y, v + (live ? num[k + 2]! : 0), 0.8, tint], k);
}
/** Shots: start x, start y, target, start tick, flight ticks, skill. */
const SHOTS = 64, shots = new Float32Array(SHOTS * 6);
let shotN = 0;
/** Expanding rings: x, y, seconds left, size, colour. */
const RINGS = 16, rings = new Float64Array(RINGS * 5);
let ringAt = 0;
function ring(x: number, y: number, size: number, tint: number): void { rings.set([x, y, 0.35, size, tint], ringAt * 5); ringAt = (ringAt + 1) % RINGS; }

/** Where a fighter is drawn, including its step, leap or lunge. */
function fighterXY(b: Battle, i: number, now: number): void {
  const t = b.moveFor[i] ? Math.min(1, Math.max(0, (now - b.moveAt[i]!) / b.moveFor[i]!)) : 1;
  cellXY(b.cell[i]!);
  if (t < 1) {
    const x = at.x, y = at.y, far = b.moveFor[i]! > 9;
    cellXY(b.from[i]!);
    at.x += (x - at.x) * t; at.y += (y - at.y) * t - Math.sin(t * 3.1416) * hex * (far ? 1.1 : 0.12);
  }
}

/** Rivals face us and we face them, unless someone has slipped behind. */
function facesAway(b: Battle, i: number): boolean {
  const t = b.target[i]!, dy = t < 0 ? 0 : Math.floor(b.cell[t]! / COLS) - Math.floor(b.cell[i]! / COLS);
  return dy ? dy < 0 : b.side[i] === 0;
}

function react(b: Battle): void {
  const ev = b.events, now = b.tick;
  for (let i = 0; i < b.n; i++) if (b.moveFor[i]! && b.moveAt[i] === now) push(FIGHT + i, facesAway(b, i), -1.3, 1.6);
  for (let k = 0; k < ev.length; k += 4) {
    const type = ev[k]!, i = ev[k + 1]!, j = ev[k + 2]!, v = ev[k + 3]!, a = FIGHT + i, back = facesAway(b, i), c = COLORS[b.kind[i]!]!;
    fighterXY(b, i, now);
    const x = at.x, y = at.y - tall * 0.55;
    if (type === EV_HIT) {
      const heavy = v > b.maxHp[i]! * 0.13;
      flash[a] = heavy ? 0.6 : 0.25;
      push(a, back, heavy ? -3.2 : -1.3, heavy ? -1.8 : -0.7);
      if (heavy) play(a, HURT);
      // Only hits that matter get a number; the bar already shows the rest.
      if (v > b.maxHp[i]! * 0.2) { number(i, x, y - tall * 0.05, v, b.side[i] ? WHITE : rgba(255, 140, 180)); burst(x, y, 6, 255, 90, 190); }
      blip(b.side[i] ? 190 : 150, 70, 0.07, 0.07, 'square');
    } else if (type === EV_SWING) { lunge[i] = 1; play(a, ATTACK); push(a, back, 2.4, 0.8); }
    else if (type === EV_SHOT) {
      // The bolt leaves from her open hand.
      const side = (back ? -1 : 1) * (mirrored(b, i, back) ? -1 : 1);
      if (shotN < SHOTS) shots.set([x + side * tall * 0.3, y - tall * 0.16, j, now, Math.floor(v / 100), (v % 100) - 1], shotN++ * 6);
      play(a, ATTACK); push(a, back, -1.2, 0.4);
      blip(620, 380, 0.06, 0.05);
    } else if (type === EV_CAST) {
      play(a, ATTACK); push(a, back, 1.5, 2.4);
      const wide = v === NOVA ? 9 : v === QUAKE || v === TAUNT ? 4.6 : v === SLAM || v === CLEAVE ? 3 : 1.7;
      ring(at.x, at.y, wide, TINTS[b.kind[i]!]!);
      light(at.x, at.y, wide > 2 ? 420 : 260, c[0]!, c[1]!, c[2]!);
      if (UNITS[b.kind[i]!]!.role === ASSASSIN) lunge[i] = 1.4;
      blip(330, 880, 0.2, 0.09, 'sine');
    } else if (type === EV_DEATH) { play(a, HURT); burst(x, y, 12, 90, 255, 230); light(at.x, at.y, 240, 0.2, 1, 0.9); blip(260, 60, 0.28, 0.12, 'sawtooth'); }
    else if (type === EV_HEAL) { number(12 + i, x, y - tall * 0.05, v, rgba(150, 255, 150)); burst(x, y, 5, 124, 242, 107); light(at.x, at.y, 220, 0.3, 1, 0.3); }
    else if (type === EV_DODGE) { push(a, back, -3, 0); burst(x, y, 4, 179, 92, 255); }
    else if (type === EV_LEAP) { push(a, back, 2, 3); blip(300, 700, 0.18, 0.07, 'sine'); }
  }
}

// ---------------------------------------------------------------------- drawing

const { atlas, frames } = buildAtlas();
let stage: Stage, arena: Arena, gfx: Sprites, cast: WarpSprites;
let time = 0, extra = 0;
const SIDE = [rgba(48, 226, 222), rgba(255, 62, 150)] as const, DARK = rgba(9, 6, 18), GOLD = [1, 0.75, 0.2];
const order = new Uint8Array(12), orderY = new Float32Array(12);
/** Drawn facing right from the front and left from behind; mirrored to face the other way. */
function mirrored(b: Battle, i: number, back: boolean): boolean {
  const t = b.target[i]!;
  if (t < 0) return false;
  const d = hexX(b.cell[t]! % COLS, Math.floor(b.cell[t]! / COLS)) - hexX(b.cell[i]! % COLS, Math.floor(b.cell[i]! / COLS));
  return Math.abs(d) > 5 && d > 0 === back;
}
/** Every bar floats at one height, whoever is below it, so bars in different rows stay a row apart. */
const PLATE = 1.1;
const sizeOf = (kind: number, star: number): number => tall * HEIGHT[LOOK[kind]!]! * (0.96 + star * 0.04);

/** Team glow under the feet. It belongs to the first batch, below every character. */
function base(side: number, x: number, y: number, a: number): void {
  gfx.add(F_SOFT, x, y, hex * 1.15, hex * 0.56, fade(SIDE[side]!, a * 0.6), 0, 0, 0.6);
}

/**
 * One slim line, never wider than a tile, so neighbours cannot overlap: stars, then health with a
 * tick every 300. Planning adds the health in hundreds; a fight adds a hairline of charge instead.
 */
function plate(star: number, side: number, x: number, y: number, hp: number, shield: number, max: number, was: number, mana: number): void {
  // Keep clear of the logo when someone stands in the top row.
  y = Math.max(y, ay + 142 * S);
  const planning = mana < 0, s = hex * 0.24, stars = s + (star - 1) * hex * 0.08, box = planning ? hex * 0.2 : 0;
  const w = Math.max(hex * 0.24, hex * 0.86 - stars - box), h = hex * 0.09, left = x - (stars + w + box) / 2 + stars, all = Math.max(max, hp + shield), tint = SIDE[side]!;
  gfx.add(F_BOX, left + w / 2, y, w + 2, h + 2, DARK);
  if (was > hp) gfx.add(F_BOX, left + (w * was) / all / 2, y, (w * was) / all, h, rgba(255, 255, 255, 0.7));
  gfx.add(F_BOX, left + (w * hp) / all / 2, y, (w * hp) / all, h, tint);
  if (shield > 0) gfx.add(F_BOX, left + (w * (hp + shield / 2)) / all, y, (w * shield) / all, h, rgba(214, 226, 255));
  for (let t = 300, n = 0; t < all && n < 14; t += 300, n++) gfx.add(F_BOX, left + (w * t) / all, y, 1, h, rgba(9, 6, 18, 0.45));
  if (mana > 0) gfx.add(F_BOX, left + (w * mana) / 2, y + h * 0.5 + 1.5, w * mana, 1.5, rgba(196, 130, 255));
  if (planning) {
    const v = Math.max(1, Math.round(hp / 100)), len = v > 9 ? 2 : 1, d = hex * 0.18, bx = left + w + box / 2;
    gfx.add(F_BOX, bx, y, box + 2, d * 1.05 + 2, tint); gfx.add(F_BOX, bx, y, box, d * 1.05, DARK);
    for (let k = 0, rest = v; k < len; k++, rest = Math.floor(rest / 10)) gfx.add(F_DIGIT + (rest % 10), bx + ((len - 1) / 2 - k) * d * 0.52, y, d * 0.82, d, WHITE);
  }
  for (let k = star - 1; k >= 0; k--) gfx.add(F_STAR, left - s * 0.55 - k * hex * 0.08, y - h * 0.15, s, s);
}
const lifeOf = (v: number): number => Math.round(UNITS[kindOf(v)]!.hp * STAR_POWER[starOf(v)]!);

function drawBoss(dt: number): void {
  // They gesture at the board, and now and then lower their hand.
  const look = leadOf(0);
  const pose = step(BOSS, dt, Math.sin(time * 0.37) > -0.72 ? 5 : 0);
  drawActor(cast, BOSS, dt, look, true, pose, ax + 1078 * S, ay + 1200 * S, 372 * HEIGHT[look]! * S, false, 0.12 + 0.12 * Math.sin(time * 0.6), 0, 0, 1, GOLD, look > 2 ? 0.5 : 0);
}

/** The rival's commander faces you from across the board, and is beamed in when the rival changes. */
let rivalSeen = -1, rivalPop = 0;
function drawRival(dt: number): void {
  const r = rivalNow(), look = leadOf(r);
  if (look !== rivalSeen) { rivalSeen = look; rivalPop = 1; reset(RIVAL); }
  rivalPop = Math.max(0, rivalPop - dt * 1.8);
  const pose = step(RIVAL, dt, Math.sin(time * 0.31 + r) > 0.6 ? 5 : 0);
  drawActor(cast, RIVAL, dt, look, false, pose, ax + RIVAL_X * S, ay + (RIVAL_Y + 8) * S, 262 * HEIGHT[look]! * S, false, 0.12 + 0.12 * Math.sin(time * 0.7), rivalPop, look === 3 ? 0.35 : 0, 1, AURAS[look]!, EDGE[look]!);
}

function drawPlan(dt: number): void {
  const me = match.me, foe = match.players[match.rival]!, dragging = drag >= 0 && moved;
  const fx = dragX + holdX, fy = dragY + holdY, target = dragging ? slotNear(fx, fy) : -1;
  if (dragging) for (let i = 0; i < BENCH; i++) { slotXY(i); gfx.add(F_HEX, at.x, at.y - 16 * S, hex * 0.94, hex * 0.8, rgba(40, 235, 205, 0.3)); }
  if (target >= 0) { slotXY(target); gfx.add(F_HEX, at.x, at.y - 16 * S, hex, hex * 0.86, rgba(90, 255, 230, 0.95)); }
  // The team count is painted on the floor, and steps aside when a rival stands on it.
  let taken = false;
  for (let i = 0; i < BENCH; i++) if (foe.slots[i]) { const c = cellOf(i, 1); taken ||= c < COLS * 2 && c % COLS > 0; }
  const count = boardCount(me), cap = teamCap(match.round), z = (taken ? 0.72 : 0.95) * S, cx = ax + (taken ? 990 : 626) * S, cy = ay + 212 * S;
  const mint = rgba(150, 255, 235, count < cap ? 0.5 + 0.3 * Math.sin(time * 4) : 0.45);
  gfx.add(F_PERSON, cx - 86 * z, cy, 78 * z, 78 * z, mint);
  [F_DIGIT + count, F_SLASH, F_DIGIT + cap].forEach((f, k) => gfx.add(f, cx + (k * 45 - 4) * z, cy, 78 * z, 96 * z, mint));
  const offers = match.me.shop, pulse = 0.55 + 0.45 * Math.sin(time * 5);
  for (let i = 0; i < SLOTS; i++) {
    const v = me.slots[i]!;
    if (!v || (i === drag && dragging)) continue;
    slotXY(i);
    base(0, at.x, at.y, 1);
    // Brackets mark the chosen fighter, and pulse in gold when a card would merge with this one.
    if (i === selected) gfx.add(F_MARK, at.x, at.y, hex * 1.12, hex * 0.82, rgba(80, 255, 230));
    else if (starOf(v) === 1 && offers.includes(kindOf(v)) && !match.over) gfx.add(F_MARK, at.x, at.y, hex * 1.12, hex * 0.82, rgba(255, 205, 80, pulse));
  }
  drawRival(dt);
  if (!match.over) for (let i = BENCH - 1; i >= 0; i--) {
    const v = foe.slots[i]!;
    if (!v) continue;
    cellXY(cellOf(i, 1));
    const k = kindOf(v), a = FOE + i;
    base(1, at.x, at.y, 0.6);
    drawActor(cast, a, dt, LOOK[k]!, false, step(a, dt, 0), at.x, at.y, sizeOf(k, starOf(v)), false, 0, 0, 0, 0.85, COLORS[k]!, EDGE[LOOK[k]!]! * 0.65);
  }
  for (let i = 0; i < SLOTS; i++) {
    const v = me.slots[i]!, a = MINE + i, k = kindOf(v);
    pop[i] = Math.max(0, pop[i]! - dt * 2.4);
    if (!v) continue;
    if (i === BENCH) drawBoss(dt);
    if (i === drag && dragging) continue;
    slotXY(i);
    drawActor(cast, a, dt, LOOK[k]!, true, step(a, dt, 0), at.x, at.y, sizeOf(k, starOf(v)) * (i < BENCH ? 1 : 0.8), i % COLS < 2, 0, pop[i]!, 0, 1, COLORS[k]!, EDGE[LOOK[k]!]!);
  }
  if (!me.slots[BENCH]) drawBoss(dt);
  if (dragging) {
    // Held by the scruff: she swings behind the finger.
    const v = me.slots[drag]!, a = MINE + drag, k = kindOf(v), dx = fx - lastX;
    push(a, false, -dx * 0.16, 0);
    drawActor(cast, a, dt, LOOK[k]!, true, step(a, dt, 7), fx, fy, sizeOf(k, starOf(v)) * 1.12, false, 0.8, 0, 0, 1, COLORS[k]!, 1);
    lastX = fx;
  } else lastX = fx;
  gfx.draw(W, H); cast.draw(W, H, time);
  if (!match.over) for (let i = 0; i < BENCH; i++) {
    const v = foe.slots[i]!;
    if (!v) continue;
    cellXY(cellOf(i, 1));
    plate(starOf(v), 1, at.x, at.y - tall * PLATE, lifeOf(v), 0, lifeOf(v), 0, -1);
  }
  for (let i = 0; i < SLOTS; i++) {
    const v = me.slots[i]!;
    if (!v || pop[i]! > 0.5) continue;
    slotXY(i);
    const held = i === drag && dragging, high = tall * (held ? 1.25 : i < BENCH ? PLATE : PLATE * 0.8);
    plate(starOf(v), 0, held ? fx : at.x, (held ? fy : at.y) - high, lifeOf(v), 0, lifeOf(v), 0, -1);
  }
}
let lastX = 0;

function drawFight(b: Battle, dt: number): void {
  const now = b.tick + (b.winner < 0 && hold <= 0 ? clock * TICKS : 0), over = b.winner >= 0;
  drawRival(dt);
  // Nearer fighters are drawn last.
  for (let i = 0; i < b.n; i++) {
    fighterXY(b, i, now);
    let k = i;
    for (; k > 0 && orderY[k - 1]! > at.y; k--) { order[k] = order[k - 1]!; orderY[k] = orderY[k - 1]!; }
    order[k] = i; orderY[k] = at.y;
  }
  for (let q = 0; q < b.n; q++) {
    const i = order[q]!, a = FIGHT + i, k = b.kind[i]!, life = b.hp[i]!, t = b.target[i]!, back = facesAway(b, i), moving = now < b.moveAt[i]! + b.moveFor[i]!;
    lunge[i] = Math.max(0, lunge[i]! - dt * 5 * speed);
    shown[i]! += (life / b.maxHp[i]! - shown[i]!) * Math.min(1, dt * 7);
    if (life <= 0) dead[i] = Math.min(1, dead[i]! + dt * 2 * speed);
    if (dead[i]! >= 1) continue;
    let dx = 0, dy = 0;
    if (lunge[i]! > 0 && t >= 0 && t < b.n) {
      fighterXY(b, t, now); dx = at.x; dy = at.y;
      fighterXY(b, i, now);
      const d = Math.hypot(dx - at.x, dy - at.y) || 1, reach = Math.sin(Math.min(1, lunge[i]!) * 3.1416) * hex * 0.34;
      dx = ((dx - at.x) / d) * reach; dy = ((dy - at.y) / d) * reach;
    }
    fighterXY(b, i, now);
    const stunned = b.stun[i]! > 0, ready = !over && t >= 0 && b.cool[i]! < 6 && !moving && !stunned;
    // The wind-up starts before the blow lands, because the next attack is already known.
    const pose = step(a, dt * speed, life <= 0 ? 7 : stunned ? 6 : over && b.winner === b.side[i] ? (Math.sin(time * 9 + i) > 0 ? 2 : 5) : ready ? (b.cool[i]! < 3 ? 2 : 1) : moving ? 1 : 0);
    if (over && b.winner === b.side[i] && Math.sin(time * 9 + i) > 0.96) push(a, back, 0, 0.9);
    if (life > 0) base(b.side[i]!, at.x, at.y, 1);
    drawActor(cast, a, dt, LOOK[k]!, back, pose, at.x + dx, at.y + dy, sizeOf(k, b.star[i]!), mirrored(b, i, back), moving ? 0.9 : 0, dead[i]!, b.mana[i]! >= 100 ? 0.35 : now < b.fast[i]! ? 0.25 : 0, now < b.hidden[i]! ? 0.35 : 1, COLORS[k]!, EDGE[LOOK[k]!]!);
  }
  drawBoss(dt);
  gfx.draw(W, H); cast.draw(W, H, time);
  for (let q = 0; q < b.n; q++) {
    const i = order[q]!;
    if (b.hp[i]! <= 0) continue;
    fighterXY(b, i, now);
    const y = at.y - tall * PLATE;
    plate(b.star[i]!, b.side[i]!, at.x, y, b.hp[i]!, b.shield[i]!, b.maxHp[i]!, shown[i]! * b.maxHp[i]!, b.mana[i]! / 100);
    if (b.stun[i]! > 0) for (let s = 0; s < 3; s++) gfx.add(F_STAR, at.x + Math.cos(time * 6 + s * 2.1) * hex * 0.32, y + hex * 0.24 + Math.sin(time * 6 + s * 2.1) * hex * 0.08, hex * 0.2, hex * 0.2);
  }
  for (let k = 0; k < shotN; k++) {
    const p = k * 6, t = (now - shots[p + 3]!) / shots[p + 4]!, target = shots[p + 2]!, skill = shots[p + 5]!;
    fighterXY(b, target, now);
    if (t >= 1) {
      if (skill === BLAST) { ring(at.x, at.y, 3.2, rgba(255, 90, 170)); burst(at.x, at.y - tall * 0.4, 18, 255, 90, 170); light(at.x, at.y, 420, 1, 0.2, 0.6); }
      else if (skill === STUN) { ring(at.x, at.y, 1.6, rgba(120, 255, 240)); light(at.x, at.y, 240, 0.2, 1, 0.9); }
      shotN--; shots.copyWithin(p, shotN * 6, shotN * 6 + 6); k--;
      continue;
    }
    const sx = shots[p]!, sy = shots[p + 1]!, ex = at.x, ey = at.y - tall * 0.5, a = Math.max(0, t);
    const x = sx + (ex - sx) * a, y = sy + (ey - sy) * a, big = skill === BLAST ? 1.3 : skill === STUN || skill === SNIPE || skill === VENOM ? 0.9 : 0.55;
    const tint = skill === STUN ? rgba(70, 255, 235) : skill === VENOM ? rgba(170, 255, 60) : skill === SNIPE ? rgba(255, 215, 90) : rgba(255, 60, 190);
    gfx.add(F_SOFT, x, y, hex * big, hex * big, tint, 0, 0, 1);
    gfx.add(F_BOLT, x, y, hex * big * 0.85, hex * big * 0.32, fade(tint, 1), Math.atan2(ey - sy, ex - sx), 0.35, 0.6);
    gfx.add(F_SOFT, x, y, hex * big * 0.4, hex * big * 0.4, WHITE, 0, 0, 0.6);
    if (Math.random() < dt * 16) spark(x, y, 0, 0, 0.25, hex * 0.16, tint & 255, (tint >> 8) & 255, (tint >> 16) & 255);
  }
}

function drawEffects(dt: number): void {
  for (let i = 0; i < rings.length; i += 5) {
    if (rings[i + 2]! <= 0) continue;
    rings[i + 2]! -= dt;
    const t = 1 - Math.max(0, rings[i + 2]!) / 0.35, s = hex * rings[i + 3]! * (0.3 + 0.7 * t);
    gfx.add(F_RING, rings[i]!, rings[i + 1]!, s, s * 0.55, ((rings[i + 4]! & 0xffffff) | ((1 - t) * 255) << 24) >>> 0, 0, 0, 0.7);
  }
  for (let i = 0; i < part.length; i += 9) {
    if (part[i + 4]! <= 0) continue;
    part[i + 4]! -= dt; part[i + 3]! += hex * 5 * dt;
    part[i]! += part[i + 2]! * dt; part[i + 1]! += part[i + 3]! * dt;
    const t = Math.max(0, part[i + 4]! / part[i + 5]!), s = part[i + 6]! * (0.4 + t * 0.6);
    gfx.add(F_SHARD, part[i]!, part[i + 1]!, s, s, (part[i + 7]! | (t * 255) << 24) >>> 0, part[i]! * 0.08, 0.2, 0.5);
  }
  for (let i = 0; i < num.length; i += 5) {
    if (num[i + 3]! <= 0) continue;
    num[i + 3]! -= dt; num[i + 1]! -= hex * 0.7 * dt;
    const a = Math.min(1, Math.max(0, num[i + 3]! * 4)), tint = ((num[i + 4]! & 0xffffff) | (a * 255) << 24) >>> 0;
    const v = Math.max(1, Math.round(num[i + 2]! / 100)), h = hex * 0.36, w = h * 0.78, len = Math.floor(Math.log10(v)) + 1;
    for (let d = 0, rest = v; d < len; d++, rest = Math.floor(rest / 10)) gfx.add(F_DIGIT + (rest % 10), num[i]! + ((len - 1) / 2 - d) * w * 0.72, num[i + 1]!, w, h, tint);
  }
}

function frame(dt: number): void {
  time += dt;
  if (battle && fight) {
    if (hold > 0 && battle.winner < 0) { hold -= dt; if (hold <= 0) say(''); }
    else if (battle.winner < 0) {
      clock += dt * speed;
      while (clock >= 1 / TICKS && battle.winner < 0) { clock -= 1 / TICKS; battle.step(); react(battle); }
      if (battle.winner >= 0) hold = -1;
    }
    if (battle.winner >= 0) {
      if (hold === -1 || !banner.classList.contains('on')) {
        const won = fight.winner === 0;
        play(BOSS, won ? CHEER : HURT); push(BOSS, true, won ? 0 : -2.4, won ? 2 : -1);
        const lost = fight.winner === 0;
        play(RIVAL, lost ? HURT : CHEER); push(RIVAL, false, lost ? -2.4 : 0, lost ? -1 : 2);
        hold = 2;
        say(won ? 'Victory!' : fight.winner === 1 ? 'Defeat' : 'Draw', won ? `${nameOf(fight.rival)} loses ${fight.loss} hearts` : `${nameOf(0)} loses ${fight.loss} hearts`);
        [0, 0.12, 0.24].forEach((w, k) => blip(won ? 440 + k * 130 : 330 - k * 60, won ? 460 + k * 130 : 300 - k * 60, 0.2, 0.12, 'triangle', w + 0.01));
      }
      hold -= dt;
      if (hold <= 0) endFight();
    }
  }
  if (stage.lost) return;
  arena.draw(time, dt);
  if (battle) drawFight(battle, dt); else drawPlan(dt);
  drawEffects(dt);
  for (let i = 0; i < extra; i++) gfx.add(F_TRAIT + (i % 6), W * (0.5 + 0.48 * Math.sin(i * 1.3 + time)), H * (0.5 + 0.48 * Math.cos(i * 1.7 + time * 0.8)), hex * 0.5, hex * 0.5);
  drawn = gfx.count;
  gfx.draw(W, H);
}

// ------------------------------------------------------------ performance panel

let drawn = 0, timer = 0;
/** Tapping the round label steps through: off, figures, 2,000 and 7,000 extra sprites. */
$('round').addEventListener('click', () => {
  const perf = $('perf'), steps = [0, 2000, 7000];
  if (perf.hidden) { perf.hidden = false; extra = 0; }
  else if (extra === 7000) { perf.hidden = true; extra = 0; }
  else extra = steps[steps.indexOf(extra) + 1]!;
  clearInterval(timer);
  const show = (): void => { perf.textContent = `${Math.round(1000 / loop.gap)} fps\n${loop.work.toFixed(2)} ms work\n${drawn} sprites\n${loop.scale}x pixels`; };
  if (!perf.hidden) { show(); timer = window.setInterval(show, 500); }
});

let loop!: Loop;
restore(); chooseTeams(); showMute(); showPlan();
// Let the cards appear first: building the arena takes a moment on slow phones.
requestAnimationFrame(() => setTimeout(() => {
try {
  stage = new Stage(canvas, () => { S = 1; resize(); });
  arena = stage.add(new Arena(stage)); gfx = stage.add(new Sprites(stage, atlas, frames)); cast = stage.add(new WarpSprites(stage, SHEET, POSES));
  $('goal').prepend(icon(LIST)); $('who').prepend(icon(CROWN)); $('hpbar').prepend(icon(HEART));
  loop = new Loop(frame, () => !battle && drag < 0 && !extra && !rivalPop && !pop.some((p) => p > 0), resize);
  // Pictures load one at a time: the commander, then whoever is in play or on sale, then the rest.
  const wanted = [...match.me.shop, ...match.me.slots.filter(Boolean).map(kindOf), ...match.players[match.rival]!.slots.filter(Boolean).map(kindOf)].map((k) => LOOK[k]!);
  const queue = [...new Set([leadOf(0), leadOf(match.rival), ...wanted, ...FILES.keys()])];
  const load = (): void => {
    const who = queue.shift();
    if (who === undefined) return;
    const image = new Image();
    image.onload = () => { castImages[who] = image; cast.put(image, SPOTS[who]![0], SPOTS[who]![1]); for (const c of cards) c.kind = -1; if (!battle) showPlan(); load(); };
    image.onerror = load;
    image.src = FILES[who]!;
  };
  load();
  new ResizeObserver(resize).observe(canvas);
  resize();
  if (import.meta.env.DEV) Object.assign(window, { bb: { get match() { return match; }, get battle() { return battle; }, loop, slotXY: (i: number) => { slotXY(i); return { ...at }; }, begin } });
} catch (e) {
  console.error(e);
  say('This device cannot run the game', 'It needs WebGL2. Try updating your browser or the Reddit app.');
}
}));
