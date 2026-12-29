import { Loop } from '../engine/loop.js';
import { predictOffer, rehearsal } from './planning.js';
import { trace } from './opening.js';
import { Effects } from './effects.js';
import { Playback } from './playback.js';
import { restore, save } from './save.js';
import { audioStats, cue, flushAudio, mixAs, muted, renderAudio, resetAudioStats, setMuted, silence, wake } from '../engine/sound.js';
import { Sprites, WHITE, fade, rgba } from '../engine/sprites.js';
import { Stage } from '../engine/stage.js';
import { WarpSprites } from '../engine/warp.js';
import { $, button, make } from './dom.js';
import { showEnd, showLimit, showReport, verdict, type Result } from './results.js';
import {
  type Battle, COLS, EV_CAST, EV_DEATH, EV_DODGE, EV_HEAL, EV_HIT, EV_LEAP, EV_SHOT, EV_SWING, MAX_FIGHTERS, TICKS, cellOf,
} from '../shared/battle.js';
import {
  BENCH, BUY, Match, MAX_ACTIONS, MOVE, READY, REROLL, REROLL_COST, SELL, SLOTS, boardCount, dayOf, moveCode, seedOf, sellValue, teamCap, type Fight,
} from '../shared/match.js';
import { ASSASSIN, BLAST, CLEAVE, NOVA, QUAKE, ROLES, SHIELD, SKILLS, SLAM, SNIPE, STAR_POWER, STUN, TAUNT, TRAITS, VENOM, UNITS, kindOf, starOf, traitCounts, traitLevel } from '../shared/units.js';
import { ATTACK, BOSS, CHEER, FIGHT, FOE, HURT, MINE, RIVAL, draw as drawActor, flash, play, push, reset, step, setActing } from './actors.js';
import { COMMANDERS, lineup, pickOf } from '../shared/commanders.js';
import { ARENA_H, ARENA_W, Arena, BENCH_Y, RIVAL_X, RIVAL_Y, benchX, hexW, hexX, hexY } from './arena.js';
import { F_BOLT, F_BOX, F_DIGIT, F_HEX, F_MARK, F_PERSON, F_RING, F_SLASH, F_SOFT, F_STAR, F_TRAIT, buildAtlas } from './art.js';
import { FILES, POSES, SHEET, SPOTS } from './cast.js';
import { CHIP, CROWN, HEART, LIST, QUIET, SPEAKER, TRAIT_ICONS, icon } from './icons.js';

const body = document.body, canvas = $<HTMLCanvasElement>('board'), info = $('info'), shop = $('shop'), banner = $('banner');

// ---------------------------------------------------------------- match state

// The local comparison harness can select variants. Devvit has a single default.
const requested = import.meta.env.DEV ? new URLSearchParams(location.search).get('mode') : null;
const profile = requested === 'impact' || requested === 'focus' ? requested : 'encore';
const impact = import.meta.env.DEV && profile === 'impact';
const focus = import.meta.env.DEV && profile === 'focus';
const encore = !import.meta.env.DEV || profile === 'encore';
const settings = $<HTMLDialogElement>('settings'), report = $<HTMLDialogElement>('report'), end = $<HTMLDialogElement>('end');
const motion = $<HTMLSelectElement>('motion'), touch = $<HTMLInputElement>('haptic'), systemMotion = matchMedia('(prefers-reduced-motion: reduce)');
let reduced = false, camera: Animation | undefined;
try {
  const pref = localStorage.getItem('pp-motion');
  if (pref === 'reduce' || pref === 'full') motion.value = pref;
  touch.checked = localStorage.getItem('pp-vibrate') === '1';
} catch { /* Preferences are optional. */ }
function applySettings(): void {
  reduced = motion.value === 'reduce' || (motion.value === 'auto' && systemMotion.matches);
  body.classList.toggle('reduced', reduced);
  setActing(profile, reduced);
  if (reduced) { clearEffects(); camera?.cancel(); }
}
function remember(): void {
  applySettings();
  try {
    localStorage.setItem('pp-motion', motion.value);
    localStorage.setItem('pp-vibrate', touch.checked ? '1' : '0');
  } catch { /* Session only. */ }
}
$('touch').hidden = typeof navigator.vibrate !== 'function';
$('options').append(icon('M2 5h4V3h4v2h12v2H10v2H6V7H2zM2 11h13V9h4v2h3v2h-3v2h-4v-2H2zM2 17h6v-2h4v2h10v2H12v2H8v-2H2z'));
$('options').onclick = () => { cancelDrag(); silence(); settings.showModal(); };
$('done').onclick = () => settings.close();
motion.onchange = touch.onchange = remember;
systemMotion.addEventListener('change', applySettings);
mixAs(profile);

let day = dayOf(Date.now());
/** Practice matches use a random seed and are not scored. */
let { daily, match } = restore(day) ?? { daily: true, match: new Match(seedOf(day)) };
let playback: Playback | undefined;
/** Hearts as shown, which lag behind the rules until the fight has been watched. */
let hearts = match.players.map((p) => p.hp);
let selected = -1, speed = 1;
let last: Result | undefined, result: Result | undefined;
let trial: { live: Match; changed: boolean } | undefined;
let sawKO = false, captionFor = 0, receipt = '';
const targets = new Set<number>();

function begin(isDaily: boolean): void {
  day = dayOf(Date.now()); daily = isDaily;
  match = new Match(isDaily ? seedOf(day) : Math.floor(Math.random() * 0x7fffffff));
  playback = undefined; selected = cursor = -1; last = result = trial = undefined; receipt = ''; clearEffects(); end.close();
  chooseTeams(); save(match, day, daily); showPlan();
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
const rivalNow = (): number => playback?.fight.rival ?? match.rival;
/** Height on the board zoom on the cards and sideways nudge there, per character. */
const HEIGHT = [1, 0.9, 1.04, 0.88, 1.02], ZOOM = [1.32, 1.22, 1.3, 1.1, 1.15], SHIFT = [0, 0, 0, -30, 0];
/** Outline strength. The dark characters need more to stand out from the floor. */
const EDGE = [0.5, 0.5, 0.5, 0.95, 0.9];
const COLORS = UNITS.map((u) => [1, 3, 5].map((i) => parseInt(u.color.slice(i, i + 2), 16) / 255));
const TINTS = COLORS.map((c) => rgba(c[0]! * 255, c[1]! * 255, c[2]! * 255));
const castImages: HTMLImageElement[] = [];

const cards = [0, 1, 2].map((i) => {
  const b = button('', () => buy(i), 'card'), art = document.createElement('canvas');
  art.width = 200; art.height = 150;
  const cost = make('i'), name = make('strong'), traits = make('em'), tag = make('u', 'Merge');
  b.append(art, name, traits, cost, tag);
  b.onpointerdown = b.onfocus = () => preview(i);
  b.onpointercancel = b.onblur = () => { if (!playback && !trial) showInfo(); };
  return { b, g: art.getContext('2d')!, cost, name, traits, tag, kind: -1 };
});
/** Head and shoulders, cut from the character atlas. */
function portrait(g: CanvasRenderingContext2D, kind: number): void {
  g.clearRect(0, 0, 200, 150);
  const who = LOOK[kind]!, image = castImages[who], [px, py] = SPOTS[who]!;
  if (!image) return;
  const i = who * 160, zoom = ZOOM[who]!, w = POSES[i + 2]!, h = POSES[i + 3]! * 0.62;
  g.drawImage(image, POSES[i]! - px, POSES[i + 1]! - py, w, h, 104 + SHIFT[who]! + POSES[i + 4]! * 244 * zoom, 5, w * zoom, h * zoom);
}
let traced: ReturnType<typeof trace>;
const scout = focus ? button('Scout', () => {
  if (traced) { stopTrace(); showInfo(); return; }
  traced = trace(match);
  tell(traced?.text ?? 'No target in the first second.');
  scout!.setAttribute('aria-pressed', String(!!traced));
  cue('select');
}) : undefined;
if (scout) {
  scout.id = 'scout';
  scout.setAttribute('aria-label', 'Scout one opening target');
  scout.setAttribute('aria-pressed', 'false');
  $('line').append(scout);
}
function stopTrace(): void {
  if (!traced) return;
  traced = undefined;
  scout?.setAttribute('aria-pressed', 'false');
}
function drawTrace(): void {
  if (!traced) return;
  cellXY(traced.from);
  const x = at.x, y = at.y, c = SIDE[traced.side]!;
  cellXY(traced.to);
  const dx = at.x - x, dy = at.y - y, length = Math.hypot(dx, dy), angle = Math.atan2(dy, dx);
  for (let s = hex * .37; s < length - hex * .27; s += hex * .21)
    gfx.add(F_BOX, x + dx * s / length, y + dy * s / length, hex * .12, 2, c, angle);
  gfx.add(F_MARK, x, y, hex * .9, hex * .65, c);
  gfx.add(F_RING, at.x, at.y, hex * .8, hex * .48, rgba(255, 222, 103));
  for (const n of [-1, 1]) {
    const a = angle + n * .65;
    gfx.add(F_BOX, at.x - hex * .12 * Math.cos(a), at.y - hex * .12 * Math.sin(a), hex * .28, 3, WHITE, a);
  }
}

const speedButton = button('Speed 1×', () => {
  speed = speed === 1 ? 2 : 1;
  speedButton.textContent = `Speed ${speed}×`;
  cue('select');
});
const skipButton = button('Skip to result', () => {
  if (result) endFight();
  else playback?.skip();
});
const fightBox = make('div', '', 'big'), standing = make('div', '', 'standing');
const leftCount = make('b'), rightCount = make('b');
standing.append(leftCount, make('span', 'standing'), rightCount);
fightBox.append(standing, speedButton, skipButton);

function showStanding(b: Battle): void {
  const a = b.survivors(0), r = b.survivors(1);
  leftCount.textContent = `You · ${a}`;
  rightCount.textContent = `${r} · ${nameOf(rivalNow())}`;
}

function showLives(): void {
  $('round').textContent = `Round ${playback?.fight.round ?? match.round}`;
  if (import.meta.env.DEV) $('round').setAttribute('aria-label', $('round').textContent + '. Show performance figures');
  $('lives').replaceChildren(...match.players.slice(1).map((p, k) => {
    const i = k + 1, li = make('li', nameOf(i), hearts[i]! <= 0 ? 'out' : i === rivalNow() ? 'foe' : ''), b = make('b');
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
  const counts = traitCounts(playback?.fight.a ?? match.me.slots), ranked = counts.map((_, i) => i).filter((i) => counts[i]! >= (playback ? 2 : 1)).sort((a, b) => counts[b]! - counts[a]!);
  ranked.slice(0, 4).forEach((i) => {
    const n = counts[i]!;
    const t = TRAITS[i]!, b = button('', () => { stopTrace(); captionFor = 4; tell(t.name + ' · ' + t.info); }, traitLevel(n) ? 'on' : '');
    b.style.setProperty('--c', t.color); b.setAttribute('aria-label', `${t.name}, ${n} on the board`);
    const o = make('span'); o.append(icon(TRAIT_ICONS[i]!));
    b.append(o, make('b', `${n}/${n < 2 ? 2 : 4}`));
    list.push(b);
  });
  $('traits').replaceChildren(...list);
}
function tell(text: string): void { info.replaceChildren(make('p', text)); }

function area(i: number): string { return i < BENCH ? 'Field' : 'Bench'; }
function label(v: number): string { return `${UNITS[kindOf(v)]!.name} ${starOf(v)}★`; }

const offer = (kind: number) => predictOffer(match, kind);

function showInfo(): void {
  stopTrace();
  const v = selected >= 0 ? match.me.slots[selected]! : 0;
  if (scout) scout.hidden = !!playback || !!trial || !!v || match.over || !match.me.slots.some(Boolean);
  $('review').hidden = !last || !!trial || !!v || !!playback;
  if (v) {
    const u = UNITS[kindOf(v)]!, p = make('p');
    p.append(make('b', `${label(v)} · `), `${ROLES[u.role]!.name}. ${SKILLS[u.skill]}.`);
    info.replaceChildren(p);
    if (!trial) info.append(button(`Sell +${sellValue(v)}`, () => sell(selected)));
  } else if (receipt) tell(receipt);
  else if (trial) tell(trial.changed ? 'Move set. Replay to see what changes.' : 'Try one move or watch the original fight.');
  else if (match.round > 1) tell(`Up next · ${nameOf(match.rival)}`);
  else tell(match.log.length < 2 ? 'Outlast 3 rivals. Each buy replaces all 3 cards.' : `Facing ${nameOf(match.rival)} · Tap a fighter, then a tile.`);
}
function preview(i: number): void {
  if (playback || trial || selected >= 0) return;
  stopTrace();
  const u = UNITS[match.me.shop[i]!]!, { star, slot } = offer(match.me.shop[i]!);
  tell(`${u.name} · ${area(slot)} ${star}★${star > 1 ? ` · +${star - 1} back` : ''} · ${ROLES[u.role]!.name}`);
}

function showPlan(): void {
  const me = match.me, ready = $<HTMLButtonElement>('ready');
  hearts = match.players.map((p) => p.hp);
  showLives(); showTraits(); showInfo();
  ready.disabled = !me.slots.some(Boolean) || match.over;
  ready.textContent = trial ? 'Replay' : 'Fight';
  body.classList.toggle('trial', !!trial);
  targets.clear();
  if (trial) {
    const tools = make('div', '', 'big');
    tools.append(make('b', `What if? · Round ${match.round} · Unscored`),
      button('Reset', rehearse), button('Back to match', leaveTrial));
    shop.replaceChildren(tools);
    return;
  }
  if (!match.over && match.log.length >= MAX_ACTIONS) return showLimit(end, begin);
  if (shop.firstChild !== cards[0]!.b) shop.replaceChildren(...cards.map((c) => c.b));
  cards.forEach((c, i) => {
    const kind = me.shop[i]!, u = UNITS[kind]!;
    if (c.kind !== kind) {
      c.kind = kind;
      portrait(c.g, kind); c.b.style.setProperty('--c', u.color);
      c.name.textContent = u.name; c.cost.textContent = String(u.cost);
      c.traits.replaceChildren(...u.traits.map((t) => { const s = make('span', TRAITS[t]!.name); s.style.color = TRAITS[t]!.color; return s; }));
    }
    const { star, slot } = offer(kind), twin = star > 1;
    c.tag.hidden = !twin && slot < BENCH; c.b.classList.toggle('twin', twin);
    c.tag.textContent = twin ? `→ ${star}★` : 'Bench';
    c.b.disabled = !match.canBuy(i) || match.over;
    if (twin && !c.b.disabled) targets.add(slot);
    c.b.setAttribute('aria-label', `Buy ${u.name} for ${u.cost} credits, ${slot < 0 ? 'no room' : area(slot)}${twin ? `, merges to ${star} stars and returns ${star - 1}` : ''}`);
  });
  $('credits').replaceChildren(icon(CHIP), String(me.credits)); $('credits').setAttribute('aria-label', `${me.credits} credits`);
  $<HTMLButtonElement>('reroll').disabled = me.credits < REROLL_COST || match.over;
}

function act(code: number): boolean {
  if (playback || pointer >= 0 || (trial && code !== READY && (code < MOVE || trial.changed))) return false;
  const before = match.me.slots.slice(), r = match.act(code);
  if (!r) { cue('invalid'); return false; }
  receipt = ''; selected = -1; cursor = -1; stopTrace();
  clearEffects();
  if (!trial) save(match, day, daily);
  if (typeof r === 'object') { startFight(r); return true; }
  const me = match.me, merged = match.merges.at(-1);
  let changed = -1;
  me.slots.forEach((v, i) => {
    if (!v || v === before[i]) return;
    changed = i;
    reset(MINE + i);
    if (code >= MOVE) push(MINE + i, true, 0, -2.6);
    else if (!merged) { pop[i] = reduced || focus ? 0 : 1; push(MINE + i, true, 0, 2); }
  });
  if (merged) {
    const { slot, value } = merged, a = MINE + slot, n = match.merges.length;
    receipt = `${label(value)} · ${area(slot)} · Paid ${UNITS[kindOf(value)]!.cost}, refunded ${n}`;
    mark(slot, `${starOf(value)}★`);
    cue('merge', starOf(value));
    if (touch.checked && !document.hidden) {
      try { navigator.vibrate?.(18); } catch { /* Optional in embedded browsers. */ }
    }
    flash[a] = 0.68; play(a, CHEER); push(a, true, 0, 3.4);
    if (arena && !reduced) {
      slotXY(slot);
      burst(at.x, at.y - hex * 0.7, impact ? 20 : 10, 255, 216, 74); ring(at.x, at.y, 1.8, rgba(255, 216, 74));
      light(at.x, at.y, 330, 1, 0.75, 0.2);
      if (!focus) trail = match.merges.map(m => m.slot);
    }
  } else if (code >= MOVE) {
    const to = (code - MOVE) % SLOTS, swap = !!before[to];
    if (trial) trial.changed = true;
    cue(swap ? 'swap' : 'land');
    receipt = `${swap ? 'Swapped' : 'Moved'} ${label(me.slots[to]!)} · ${area(to)}`;
    if (!trial && to >= BENCH && boardCount(me) < teamCap(match.round)) receipt = 'Open field slot · Fight auto-fills from bench';
    mark(to, swap ? 'Swap' : area(to));
  } else if (code >= SELL) {
    const v = before[code - SELL]!;
    receipt = `Sold ${label(v)} · +${sellValue(v)}`;
    cue('sell');
  } else if (code === REROLL) { receipt = 'New cards · −1 credit'; cue('reroll'); }
  else if (changed >= 0) {
    const v = me.slots[changed]!;
    receipt = `${label(v)} · ${area(changed)} · −${UNITS[kindOf(v)]!.cost}`;
    cue(changed < BENCH ? 'hire' : 'bench');
    mark(changed, area(changed));
  }
  showPlan();
  return true;
}
function buy(i: number): void { act(BUY + i); }
function sell(slot: number): void { if (slot >= 0 && !trial) act(SELL + slot); }

function say(text: string, small = ''): void {
  banner.replaceChildren(text);
  if (small) banner.append(make('small', small));
  banner.classList.toggle('on', !!text);
}

function startFight(f: Fight): void {
  playback = new Playback(f, impact ? 0.55 : 0.34, impact ? 2 : focus ? 1.2 : 1.65);
  result = undefined; sawKO = false;
  info.setAttribute('aria-live', 'off');
  selected = -1; captionFor = 0;
  shown.fill(1); dead.fill(0);
  for (let i = 0; i < MAX_FIGHTERS; i++) reset(FIGHT + i);
  play(BOSS, ATTACK); push(BOSS, true, 2, 1); play(RIVAL, ATTACK); push(RIVAL, false, 2, 1);
  body.classList.add('fight');
  $('review').hidden = true;
  if (scout) scout.hidden = true;
  stopTrace();
  showLives(); showTraits(); showStanding(playback.battle);
  tell(`${trial ? 'What if? · ' : ''}${nameOf(0)} vs ${nameOf(f.rival)}`);
  skipButton.textContent = 'Skip to result';
  shop.replaceChildren(fightBox);
  say('Fight!'); cue('start');
}

function announce(replay: Playback): void {
  const { battle: b, fight: f, skipped } = replay;
  const won = f.winner === 0, draw = f.winner === 2, story = replay.recap.summary(b);
  const loser = won ? f.rival : 0, lost = hearts[loser]! - match.players[loser]!.hp;
  const cost = draw ? 'Both lose 1 heart' : `${won ? nameOf(loser) + ' loses' : 'You lose'} ${lost} heart${lost === 1 ? '' : 's'}`;
  result = { f, story, cost, lost };
  if (skipped) {
    // Finish a skipped replay without flushing the backlog of combat effects.
    clearEffects();
    for (let i = 0; i < b.n; i++) { reset(FIGHT + i); dead[i] = b.hp[i] ? 0 : 1; shown[i] = b.hp[i]! / b.maxHp[i]!; }
  }
  if (!draw) {
    play(BOSS, won ? CHEER : HURT); push(BOSS, true, won ? 0 : -2.4, won ? 2 : -1);
    play(RIVAL, won ? HURT : CHEER); push(RIVAL, false, won ? -2.4 : 0, won ? -1 : 2);
    for (let i = 0; i < b.n; i++) if (b.hp[i] && b.side[i] === f.winner) {
      play(FIGHT + i, CHEER); push(FIGHT + i, facesAway(b, i), 0, 1.8);
    }
  }
  if (impact && !reduced && !skipped && story.highlight >= 0 && canvas.animate) {
    fighterXY(b, story.highlight, b.tick);
    canvas.style.transformOrigin = `${at.x}px ${at.y}px`;
    camera = canvas.animate([{ transform: 'none' }, { transform: 'scale(1.024)', offset: .25 }, { transform: 'none' }],
      { duration: 560, easing: 'cubic-bezier(.2,.8,.25,1)' });
  }
  say(verdict(f) + (won ? '!' : ''), cost);
  cue(draw ? 'draw' : won ? 'win' : 'loss');
  tell(story.lead); showStanding(b);
  hearts = match.players.map(p => p.hp); showLives();
  skipButton.textContent = 'Continue';
}

function endFight(): void {
  if (!playback || !result) return;
  camera?.cancel(); clearEffects(); say('');
  playback = undefined;
  body.classList.remove('fight');
  info.setAttribute('aria-live', 'polite');
  if (trial) { review(result); return; }
  const finished = result;
  last = finished;
  receipt = `${verdict(finished.f)} · ${finished.cost}`;
  showPlan();
  if (match.over) void showEnd(end, match, daily ? day : undefined, begin, () => review(finished));
}

function review(r: Result): void {
  cancelDrag();
  showReport(report, r, trial ? last : undefined, encore ? rehearse : undefined, leaveTrial);
}

// Scratch copy of the board *after* automatic deployment, with the same rival and RNG.
// No score submission, local save or writes to the real match are allowed in rehearsal.
function rehearse(): void {
  if (!last || playback) return;
  cancelDrag();
  end.close(); report.close(); clearEffects();
  const live = trial?.live ?? match;
  trial = { live, changed: false };
  match = rehearsal(live, last.f);
  selected = cursor = -1; receipt = ''; showPlan();
}
function leaveTrial(): void {
  if (!trial || playback) return;
  cancelDrag();
  report.close(); clearEffects();
  match = trial.live; trial = undefined; selected = cursor = -1; receipt = '';
  showPlan();
  if (match.over) end.showModal();
}
$('review').onclick = () => { if (last) review(last); };
report.oncancel = (e) => { if (trial) { e.preventDefault(); leaveTrial(); } };
end.oncancel = e => e.preventDefault();

$('reroll').addEventListener('click', () => act(REROLL));
$('ready').addEventListener('click', () => act(READY));
const showMute = (): void => { $('mute').replaceChildren(icon(muted ? QUIET : SPEAKER)); $('mute').setAttribute('aria-label', 'Mute sound'); $('mute').setAttribute('aria-pressed', String(muted)); };
$('mute').addEventListener('click', () => { setMuted(!muted); wake(); showMute(); });
addEventListener('pointerdown', wake, true);
addEventListener('pointerup', wake, true);
addEventListener('keydown', wake, true);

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
  const width = canvas.clientWidth || 1, height = canvas.clientHeight || 1;
  const w = Math.round(width * loop.scale), h = Math.round(height * loop.scale);
  if (w === canvas.width && h === canvas.height && S !== 1) return;
  W = width; H = height;
  canvas.width = w; canvas.height = h;
  S = Math.min(W / ARENA_W, H / ARENA_H);
  ax = (W - ARENA_W * S) / 2; ay = (H - ARENA_H * S) / 2;
  hex = hexW(700) * S; tall = 220 * S;
  const hud = $('hud').style;
  hud.setProperty('--s', `${S}px`); hud.left = `${ax}px`; hud.top = `${ay}px`;
  arena.resize(-ax / S, -ay / S, W / S, H / S);
  if (marked >= 0) positionMark();
}
const light = (x: number, y: number, size: number, r: number, g: number, b: number): void => {
  if (!reduced && !focus) arena.light((x - ax) / S, (y - ay) / S, size, r, g, b);
};

let drag = -1, dragX = 0, dragY = 0, holdX = 0, holdY = 0, downX = 0, downY = 0, moved = false, pointer = -1;
const local = (e: PointerEvent): void => { const b = canvas.getBoundingClientRect(); dragX = e.clientX - b.left; dragY = e.clientY - b.top; };
let cursor = -1, pending = -1;
// The board cannot change during pointer capture. Reuse one legality mask until release.
const legalDrops = new Uint8Array(SLOTS);
const arrows: Readonly<Record<string, number>> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -COLS, ArrowDown: COLS };
const overSell = (e: PointerEvent): boolean => {
  const b = $('sell').getBoundingClientRect();
  return !trial && b.width > 0 && e.clientX >= b.left && e.clientX <= b.right && e.clientY >= b.top && e.clientY <= b.bottom;
};
function canDrop(from: number, to: number): boolean {
  return (!trial || (!trial.changed && to < BENCH)) && match.canMove(from, to);
}
function move(from: number, to: number): void {
  if (to < 0 || from === to) { selected = -1; showInfo(); return; }
  if (canDrop(from, to)) { act(moveCode(from, to)); return; }
  selected = from; cue('invalid');
  tell(trial ? trial.changed ? 'One move used. Reset to try again.' : 'Only move on the field.' : 'Field full · Swap with a fighter instead');
}
function tap(to: number): void {
  if (selected >= 0 && selected !== to) return move(selected, to);
  receipt = ''; selected = selected === to || !match.me.slots[to] ? -1 : to;
  cue('select'); showInfo();
}
function cancelDrag(): void {
  const id = pointer;
  pointer = pending = drag = -1; moved = false;
  body.classList.remove('drag'); $('sell').classList.remove('hot');
  if (id >= 0 && canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
}
canvas.addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  if (playback) { if (result) endFight(); return; }
  if (pointer >= 0 || match.over) return;
  local(e);
  const hit = fighterAt(dragX, dragY), tile = slotNear(dragX, dragY);
  const s = selected >= 0 && tile >= 0 ? tile : hit;
  cursor = -1; unmark();
  downX = dragX; downY = dragY; moved = false;
  if (selected >= 0 && selected !== s) pending = s;
  else if (s >= 0 && match.me.slots[s]) {
    drag = s; slotXY(s); holdX = at.x - dragX; holdY = at.y - dragY; lastX = at.x;
  } else return;
  pointer = e.pointerId;
  canvas.setPointerCapture(pointer);
});
canvas.addEventListener('pointermove', e => {
  if (e.pointerId !== pointer || drag < 0) return;
  local(e);
  if (!moved && Math.hypot(dragX - downX, dragY - downY) > 7) {
    moved = true; selected = -1;
    for (let i = 0; i < SLOTS; i++) legalDrops[i] = +canDrop(drag, i);
    body.classList.add('drag');
    $('sell').textContent = `Drop here to sell for ${sellValue(match.me.slots[drag]!)}`;
  }
  if (moved) $('sell').classList.toggle('hot', overSell(e));
});
canvas.addEventListener('pointerup', e => {
  if (e.pointerId !== pointer) return;
  local(e);
  const from = drag, target = pending, dragged = moved, sale = $('sell').classList.contains('hot') && overSell(e);
  cancelDrag();
  if (from < 0) {
    if (Math.hypot(dragX - downX, dragY - downY) <= 10) tap(target);
  } else if (!dragged) {
    if (Math.hypot(dragX - downX, dragY - downY) <= 10) tap(from);
  } else if (sale) sell(from);
  else move(from, slotNear(dragX + holdX, dragY + holdY));
});
for (const type of ['pointercancel', 'lostpointercapture'] as const)
  canvas.addEventListener(type, e => { if (e.pointerId === pointer) { cancelDrag(); showInfo(); } });
addEventListener('blur', cancelDrag);
document.addEventListener('visibilitychange', () => { if (document.hidden) cancelDrag(); });
canvas.addEventListener('keydown', e => {
  if (playback || match.over || e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.key === 'Escape') { cancelDrag(); cursor = selected = -1; showInfo(); return; }
  if (pointer >= 0) return;
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault(); if (e.repeat) return;
    const tile = cursor >= 0 ? cursor : match.me.slots.findIndex(Boolean);
    if (tile >= 0) { tap(tile); cursor = tile; }
    return;
  }
  const delta = arrows[e.key];
  if (!delta) return;
  e.preventDefault();
  cursor = cursor < 0 ? Math.max(0, match.me.slots.findIndex(Boolean)) : Math.max(0, Math.min((trial ? BENCH : SLOTS) - 1, cursor + delta));
  tell(`${area(cursor)} ${cursor + 1} · ${match.me.slots[cursor] ? label(match.me.slots[cursor]!) : 'Empty'}`);
});
canvas.addEventListener('blur', () => { cursor = -1; });

// ---------------------------------------------------------------------- effects
// Reuse fixed-size pools for transient combat effects.

const pop = new Float32Array(SLOTS), lunge = new Float32Array(MAX_FIGHTERS), shown = new Float32Array(MAX_FIGHTERS), dead = new Float32Array(MAX_FIGHTERS);
const effects = new Effects();
function ring(x: number, y: number, size: number, tint: number): void {
  if (!reduced && !focus) effects.ring(x, y, size, tint);
}
function burst(x: number, y: number, n: number, r: number, g: number, b: number): void {
  if (reduced || focus) return;
  if (playback) n = Math.ceil(n * (impact ? 1 : .55) / speed);
  const tint = rgba(r, g, b);
  for (let k = 0; k < n; k++) {
    const a = Math.random() * 6.283, v = hex * (0.6 + Math.random() * 1.8);
    effects.spark(x, y, Math.cos(a) * v, Math.sin(a) * v - hex * 0.5, 0.3 + Math.random() * 0.35, hex * (0.14 + Math.random() * 0.14), tint);
  }
}
/** Shots: start x, start y, target, start tick, flight ticks, skill. */
const SHOTS = 64, shots = new Float32Array(SHOTS * 6);
let shotN = 0;

const marker = $('marker'), aimed = new Int8Array(MAX_FIGHTERS), block = new Float32Array(MAX_FIGHTERS), casting = new Float32Array(MAX_FIGHTERS);
let marked = -1, life = 0, starMarker = false, trail: number[] = [];
function unmark(): void { marked = -1; marker.hidden = true; trail.length = 0; }
function clearEffects(): void {
  unmark();
  pop.fill(0); effects.clear(); lunge.fill(0); block.fill(0); casting.fill(0);
  shotN = 0;
}
function mark(slot: number, tag: string): void {
  marked = slot; life = 0;
  marker.textContent = tag;
  starMarker = tag.endsWith('★');
  marker.classList.toggle('star', starMarker);
  marker.style.opacity = '1';
  positionMark();
}

/** The badge follows a fixed tile. Reposition it on a new action or canvas resize only. */
function positionMark(): void {
  slotXY(marked);
  const x = at.x, y = at.y;
  const yy = starMarker ? y - tall * PLATE * (marked < BENCH ? 1 : .8) : Math.min(H - 12, y + hex * .18);
  const other = starMarker ? -1 : fighterAt(x, yy + 2);
  const dx = other >= 0 && other !== marked ? (fighterAt(x + hex * .72, y) < 0 ? .72 : -.72) : 0;
  marker.hidden = false;
  marker.style.fontSize = `${starMarker ? Math.min(16, Math.max(11, hex * .33)) : 12}px`;
  marker.style.left = `${Math.min(W - 28, Math.max(28, x + dx * hex))}px`;
  marker.style.top = `${yy}px`;
}
function drawMark(dt: number): void {
  if (marked < 0) return;
  life += dt;
  if (life >= 1.1) return unmark();
  if (!starMarker && !reduced && life > .9) marker.style.opacity = String((1.1 - life) * 5);
  if (reduced || life >= .36 || trail.length < 2) return;
  slotXY(marked);
  const x = at.x, y = at.y, t = life / .36, arc = Math.sin(t * Math.PI), w = hex * (.3 + .14 * arc);
  // Only spent twins travel. The surviving tile is already correct.
  for (let i = 0; i < trail.length - 1; i++) {
    slotXY(trail[i]!);
    gfx.add(F_STAR, at.x + (x - at.x) * t, at.y + (y - at.y) * t - hex * .84 * arc, w, w);
  }
}

/** Where a fighter is drawn, including its step, leap or lunge. */
function fighterXY(b: Battle, i: number, now: number): void {
  const t = b.moveFor[i] ? Math.min(1, Math.max(0, (now - b.moveAt[i]!) / b.moveFor[i]!)) : 1;
  cellXY(b.cell[i]!);
  if (t < 1) {
    const x = at.x, y = at.y, far = b.moveFor[i]! > 9;
    cellXY(b.from[i]!);
    at.x += (x - at.x) * t; at.y += (y - at.y) * t - Math.sin(t * 3.1416) * hex * (reduced ? 0 : far ? 1.1 : 0.12);
  }
}

/** Rivals face us and we face them, unless someone has slipped behind. */
function facesAway(b: Battle, i: number): boolean {
  const t = b.target[i]!, dy = t < 0 ? 0 : Math.floor(b.cell[t]! / COLS) - Math.floor(b.cell[i]! / COLS);
  return dy ? dy < 0 : b.side[i] === 0;
}

const skills = ['Shield', 'Slam', 'Strike', 'Volley', 'Heal', 'Stun', 'Blast', 'Taunt', 'Quake', 'Cleave', 'Rage', 'Drain', 'Rally', 'Execute', 'Vanish', 'Venom', 'Snipe', 'Nova'];
function react(b: Battle): void {
  const ev = b.events, now = b.tick;
  let fired = 0, fallen = 0, firstOut = -1, casts = 0, castAt = -1, leap = -1, shield = -1;
  for (let i = 0; i < b.n; i++) if (b.moveFor[i]! && b.moveAt[i] === now) push(FIGHT + i, facesAway(b, i), -1.3, 1.6);
  for (let k = 0; k < ev.length; k += 4) {
    const type = ev[k]!, i = ev[k + 1]!, j = ev[k + 2]!, v = ev[k + 3]!, a = FIGHT + i, back = facesAway(b, i), c = COLORS[b.kind[i]!]!;
    fighterXY(b, i, now);
    const x = at.x, y = at.y - tall * 0.55;
    if (type === EV_HIT) {
      const hp = b.impacts![k]!, soaked = b.impacts![k + 1]!;
      if (soaked > 0) { block[i] = .32; cue('shield'); }
      if (!hp) { shield = i; continue; }
      const heavy = hp > b.maxHp[i]! * 0.13;
      if (!focus || heavy) {
        flash[a] = heavy ? 0.5 : 0.18;
        push(a, back, heavy ? -3.2 : -1.3, heavy ? -1.8 : -0.7);
        if (heavy) play(a, HURT);
      }
      if (hp > b.maxHp[i]! * 0.2 && !focus) {
        effects.number(i, x, y - tall * 0.05, hp, b.side[i] ? WHITE : rgba(255, 140, 180));
        burst(x, y, 6, 255, 90, 190);
      }
      cue(heavy ? 'heavy' : 'hit');
    } else if (type === EV_SWING) {
      lunge[i] = 1; aimed[i] = j; play(a, ATTACK); push(a, back, 2.4, 0.8);
    } else if (type === EV_SHOT) {
      const side = (back ? -1 : 1) * (mirrored(b, i, back) ? -1 : 1);
      if (shotN < SHOTS) {
        const p = shotN++ * 6;
        shots[p] = x + side * tall * 0.3; shots[p + 1] = y - tall * 0.16; shots[p + 2] = j;
        shots[p + 3] = now; shots[p + 4] = Math.floor(v / 100); shots[p + 5] = (v % 100) - 1;
      }
      if (!(fired & (1 << i))) {
        fired |= 1 << i;
        play(a, ATTACK); push(a, back, -1.2, 0.4); cue('shot');
      }
    } else if (type === EV_CAST) {
      fired |= 1 << i; casts++; castAt = i;
      if (!impact) casting[i] = .36;
      play(a, ATTACK); push(a, back, 1.5, 2.4);
      const wide = v === NOVA ? 9 : v === QUAKE || v === TAUNT ? 4.6 : v === SLAM || v === CLEAVE ? 3 : 1.7;
      if (impact || casts === 1) {
        ring(at.x, at.y, wide, TINTS[b.kind[i]!]!);
        light(at.x, at.y, wide > 2 ? 420 : 260, c[0]!, c[1]!, c[2]!);
      }
      if (UNITS[b.kind[i]!]!.role === ASSASSIN) { lunge[i] = 1; aimed[i] = j; }
      cue('cast', v === SHIELD || v === TAUNT ? 1 : v === BLAST || v === QUAKE || v === NOVA ? 2 : 0);
    } else if (type === EV_DEATH) {
      if (!fallen) firstOut = i;
      fallen++; play(a, HURT);
      burst(x, y, 12, 90, 255, 230); light(at.x, at.y, 240, 0.2, 1, 0.9); cue('ko');
    } else if (type === EV_HEAL) {
      if (!focus) effects.number(MAX_FIGHTERS + i, x, y - tall * 0.05, v, rgba(150, 255, 150));
      burst(x, y, 5, 124, 242, 107); light(at.x, at.y, 220, 0.3, 1, 0.3); cue('heal');
    } else if (type === EV_DODGE) { push(a, back, -3, 0); burst(x, y, 4, 179, 92, 255); cue('dodge'); }
    else if (type === EV_LEAP) { leap = i; push(a, back, 2, 3); cue('leap'); }
  }
  if (fallen) showStanding(b);
  // Leave the last sampled event in place. The result and recap are announced separately.
  const lost = !sawKO && fallen > 0;
  if (lost) sawKO = true;
  if (!impact && (captionFor <= 0 || ((lost || casts > 1) && captionFor < .72)) && (lost || casts || leap >= 0 || shield >= 0)) {
    const i = lost ? firstOut : casts ? castAt : leap >= 0 ? leap : shield, u = UNITS[b.kind[i]!]!;
    const word = lost ? 'Fell first' : casts ? skills[u.skill] : leap >= 0 ? 'Leap' : 'Blocked';
    const line = !lost && casts > 1 ? `${casts} skills cast together` : `${b.side[i] ? 'Their' : 'Your'} ${u.name} · ${word}`;
    tell(`${now / TICKS}s · ${line}`);
    captionFor = 1.4;
  }
}

// ---------------------------------------------------------------------- drawing

const { atlas, frames } = buildAtlas();
let stage: Stage, arena: Arena, gfx: Sprites, cast: WarpSprites;
let time = 0, extra = 0;
const SIDE = [rgba(48, 226, 222), rgba(255, 62, 150)] as const, DARK = rgba(9, 6, 18), GOLD = [1, 0.75, 0.2];
const order = new Uint8Array(MAX_FIGHTERS);
const footX = new Float64Array(MAX_FIGHTERS), footY = new Float64Array(MAX_FIGHTERS);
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
  if (look !== rivalSeen) { rivalSeen = look; rivalPop = reduced || focus ? 0 : 1; reset(RIVAL); }
  rivalPop = Math.max(0, rivalPop - dt * 1.8);
  const pose = step(RIVAL, dt, Math.sin(time * 0.31 + r) > 0.6 ? 5 : 0);
  drawActor(cast, RIVAL, dt, look, false, pose, ax + RIVAL_X * S, ay + (RIVAL_Y + 8) * S, 262 * HEIGHT[look]! * S, false, 0.12 + 0.12 * Math.sin(time * 0.7), rivalPop, look === 3 ? 0.35 : 0, 1, AURAS[look]!, EDGE[look]!);
}

function drawPlan(dt: number): void {
  const me = match.me, foe = match.players[match.rival]!, dragging = drag >= 0 && moved;
  const fx = dragX + holdX, fy = dragY + holdY, target = dragging ? slotNear(fx, fy) : -1;
  if (dragging) for (let i = 0; i < (trial ? BENCH : SLOTS); i++) { if (!legalDrops[i]) continue; slotXY(i); gfx.add(F_HEX, at.x, at.y - 16 * S, hex * 0.94, hex * 0.8, rgba(40, 235, 205, 0.3)); }
  const dest = dragging ? target : cursor, from = dragging ? drag : selected;
  if (dest >= 0) {
    slotXY(dest);
    const invalid = from >= 0 && dest !== from && (dragging ? !legalDrops[dest] : !canDrop(from, dest));
    const color = invalid ? rgba(255, 58, 134) : me.slots[dest] ? rgba(255, 200, 70) : rgba(90, 255, 230);
    gfx.add(F_HEX, at.x, at.y - 16 * S, hex, hex * 0.86, color);
  }
  // The team count is painted on the floor, and steps aside when a rival stands on it.
  let taken = false;
  for (let i = 0; i < BENCH; i++) if (foe.slots[i]) { const c = cellOf(i, 1); taken ||= c < COLS * 2 && c % COLS > 0; }
  const count = boardCount(me), cap = teamCap(match.round), z = (taken ? 0.72 : 0.95) * S, cx = ax + (taken ? 990 : 626) * S, cy = ay + 212 * S;
  const mint = rgba(150, 255, 235, count < cap ? .91 : .6);
  gfx.add(F_PERSON, cx - 86 * z, cy, 78 * z, 78 * z, mint);
  gfx.add(F_DIGIT + count, cx - 4 * z, cy, 78 * z, 96 * z, mint);
  gfx.add(F_SLASH, cx + 41 * z, cy, 78 * z, 96 * z, mint);
  gfx.add(F_DIGIT + cap, cx + 86 * z, cy, 78 * z, 96 * z, mint);
  const pulse = focus || reduced ? .85 : .71 + .24 * Math.sin(time * 5);
  for (let i = 0; i < SLOTS; i++) {
    const v = me.slots[i]!;
    if (!v || (i === drag && dragging)) continue;
    slotXY(i);
    base(0, at.x, at.y, 1);
    // Brackets mark the chosen fighter, and pulse in gold when a card would merge with this one.
    if (i === marked) gfx.add(F_MARK, at.x, at.y, hex * 1.12, hex * .82, rgba(255, 220, 104));
    else if (i === selected) gfx.add(F_MARK, at.x, at.y, hex * 1.12, hex * 0.82, rgba(80, 255, 230));
    else if (!traced && marked < 0 && targets.has(i) && !match.over) gfx.add(F_MARK, at.x, at.y, hex * 1.12, hex * 0.82, rgba(255, 205, 80, pulse));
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
    const hp = lifeOf(v);
    plate(starOf(v), 1, at.x, at.y - tall * PLATE, hp, 0, hp, 0, -1);
  }
  for (let i = 0; i < SLOTS; i++) {
    const v = me.slots[i]!;
    if (!v || pop[i]! > 0.5 || (marked === i && starMarker)) continue;
    slotXY(i);
    const held = i === drag && dragging, high = tall * (held ? 1.25 : i < BENCH ? PLATE : PLATE * 0.8);
    const hp = lifeOf(v);
    plate(starOf(v), 0, held ? fx : at.x, (held ? fy : at.y) - high, hp, 0, hp, 0, -1);
  }
}
let lastX = 0;

function drawFight({ battle: b, now }: Playback, dt: number): void {
  const over = b.winner >= 0;
  drawRival(dt);
  // Interpolate once per fighter. Draw order, lunges, bars and missiles share these feet.
  for (let i = 0; i < b.n; i++) {
    fighterXY(b, i, now);
    footX[i] = at.x; footY[i] = at.y;
    let k = i;
    for (; k > 0 && footY[order[k - 1]!]! > at.y; k--) order[k] = order[k - 1]!;
    order[k] = i;
  }
  for (let q = 0; q < b.n; q++) {
    const i = order[q]!, a = FIGHT + i, k = b.kind[i]!, life = b.hp[i]!, t = b.target[i]!, back = facesAway(b, i), moving = now < b.moveAt[i]! + b.moveFor[i]!;
    const reachNow = lunge[i]!, aim = aimed[i]!;
    lunge[i] = Math.max(0, reachNow - dt * 6 * speed);
    shown[i]! += (life / b.maxHp[i]! - shown[i]!) * Math.min(1, dt * 7);
    if (life <= 0) dead[i] = Math.min(1, dead[i]! + dt * 2 * speed);
    if (dead[i]! >= 1) continue;
    const x = footX[i]!, y = footY[i]!;
    let dx = 0, dy = 0;
    if (!reduced && reachNow > 0 && aim >= 0 && aim < b.n) {
      const vx = footX[aim]! - x, vy = footY[aim]! - y;
      const d = Math.hypot(vx, vy) || 1, reach = reachNow * reachNow * hex * (impact ? .34 : focus ? .12 : .23);
      dx = vx / d * reach; dy = vy / d * reach;
    }
    const stunned = b.stun[i]! > 0, ready = !over && t >= 0 && b.cool[i]! < 6 && !moving && !stunned;
    // The wind-up starts before the blow lands, because the next attack is already known.
    const pose = step(a, dt * speed, life <= 0 ? 7 : stunned ? 6 : over && b.winner === b.side[i] ? 5 : ready && !reduced ? (b.cool[i]! < 3 ? 2 : 1) : moving ? 1 : 0);
    if (life > 0) base(b.side[i]!, x, y, 1);
    drawActor(cast, a, dt, LOOK[k]!, back, pose, x + dx, y + dy, sizeOf(k, b.star[i]!), mirrored(b, i, back), moving ? 0.9 : 0, dead[i]!, b.mana[i]! >= 100 ? 0.35 : now < b.fast[i]! ? 0.25 : 0, now < b.hidden[i]! ? 0.35 : 1, COLORS[k]!, EDGE[LOOK[k]!]!);
  }
  drawBoss(dt);
  gfx.draw(W, H); cast.draw(W, H, time);
  for (let q = 0; q < b.n; q++) {
    const i = order[q]!;
    if (b.hp[i]! <= 0) continue;
    const x = footX[i]!, y = footY[i]! - tall * PLATE;
    plate(b.star[i]!, b.side[i]!, x, y, b.hp[i]!, b.shield[i]!, b.maxHp[i]!, shown[i]! * b.maxHp[i]!, b.mana[i]! / 100);
    // A compact team chevron persists through the release. Direction also encodes side.
    if (casting[i]! > 0) {
      casting[i]! -= dt;
      const dir = b.side[i] ? -1 : 1, z = Math.max(9, hex * .19), cy = y - z * .95;
      for (let edge = -1; edge <= 1; edge += 2) {
        const cx = x + edge * z * .42, rot = edge * dir * .48;
        gfx.add(F_BOX, cx, cy, z * 1.3, 6, DARK, rot);
        gfx.add(F_BOX, cx, cy, z, 3, SIDE[b.side[i]!]!, rot);
      }
    }
    if (block[i]! > 0) {
      block[i]! -= dt;
      gfx.add(F_MARK, x, footY[i]! - tall * .44, hex * .96, tall, rgba(182, 223, 255));
    }
    if (b.stun[i]! > 0) for (let s = 0; s < 3; s++) gfx.add(F_STAR, x + Math.cos(time * 6 + s * 2.1) * hex * 0.32, y + hex * 0.24 + Math.sin(time * 6 + s * 2.1) * hex * 0.08, hex * 0.2, hex * 0.2);
  }
  for (let k = 0; k < shotN; k++) {
    const p = k * 6, t = (now - shots[p + 3]!) / shots[p + 4]!, target = shots[p + 2]!, skill = shots[p + 5]!;
    const ex = footX[target]!, targetY = footY[target]!;
    if (t >= 1) {
      if (skill === BLAST) { ring(ex, targetY, 3.2, rgba(255, 90, 170)); burst(ex, targetY - tall * 0.4, 18, 255, 90, 170); light(ex, targetY, 420, 1, 0.2, 0.6); }
      else if (skill === STUN) { ring(ex, targetY, 1.6, rgba(120, 255, 240)); light(ex, targetY, 240, 0.2, 1, 0.9); }
      shotN--; shots.copyWithin(p, shotN * 6, shotN * 6 + 6); k--;
      continue;
    }
    const sx = shots[p]!, sy = shots[p + 1]!, ey = targetY - tall * 0.5, a = Math.max(0, t);
    const x = sx + (ex - sx) * a, y = sy + (ey - sy) * a, big = skill === BLAST ? 1.3 : skill === STUN || skill === SNIPE || skill === VENOM ? 0.9 : 0.55;
    const tint = skill === STUN ? rgba(70, 255, 235) : skill === VENOM ? rgba(170, 255, 60) : skill === SNIPE ? rgba(255, 215, 90) : rgba(255, 60, 190);
    gfx.add(F_SOFT, x, y, hex * big, hex * big, tint, 0, 0, 1);
    gfx.add(F_BOLT, x, y, hex * big * 0.85, hex * big * 0.32, fade(tint, 1), Math.atan2(ey - sy, ex - sx), 0.35, 0.6);
    gfx.add(F_SOFT, x, y, hex * big * 0.4, hex * big * 0.4, WHITE, 0, 0, 0.6);
    if (impact && !reduced && Math.random() < dt * 16) effects.spark(x, y, 0, 0, 0.25, hex * 0.16, tint);
  }
}

function frame(dt: number): void {
  if (settings.open || report.open || end.open || stage.lost) return;
  if (!reduced) time += dt;
  if (playback) {
    captionFor -= dt;
    const change = playback.advance(dt, speed, react);
    if (change === 'playing') say('');
    if (change === 'result') announce(playback);
    if (change === 'done') endFight();
  }
  flushAudio();
  arena.draw(time, dt);
  if (playback) drawFight(playback, dt); else { drawPlan(dt); if (focus) drawTrace(); }
  effects.draw(gfx, hex, dt, reduced); drawMark(dt);
  if (import.meta.env.DEV) for (let i = 0; i < extra; i++) gfx.add(F_TRAIT + (i % 6), W * (0.5 + 0.48 * Math.sin(i * 1.3 + time)), H * (0.5 + 0.48 * Math.cos(i * 1.7 + time * 0.8)), hex * 0.5, hex * 0.5);
  if (import.meta.env.DEV) drawn = gfx.count;
  gfx.draw(W, H);
}

// ------------------------------------------------------------ performance panel

let drawn = 0;
if (import.meta.env.DEV) {
  const perf = make('pre');
  perf.id = 'perf'; perf.hidden = true;
  $('stage').append(perf);
  let timer = 0;
  const round = button('', () => {
    if (perf.hidden) perf.hidden = false;
    else if (!extra) extra = 2000;
    else if (extra === 2000) extra = 7000;
    else { perf.hidden = true; extra = 0; }
    clearInterval(timer);
    const show = (): void => {
      perf.textContent = `${Math.round(1000 / loop.gap)} fps\n${loop.work.toFixed(2)} ms work\n${drawn} sprites\n${loop.scale}x pixels`;
    };
    if (!perf.hidden && loop) { show(); timer = window.setInterval(show, 500); }
  });
  round.id = 'round';
  $('round').replaceWith(round);
}

let loop!: Loop;
applySettings(); chooseTeams(); showMute(); showPlan();
// Let the cards appear first: building the arena takes a moment on slow phones.
requestAnimationFrame(() => setTimeout(() => {
  try {
    stage = new Stage(canvas, () => { S = 1; resize(); });
    arena = stage.add(new Arena(stage)); gfx = stage.add(new Sprites(stage, atlas, frames, import.meta.env.DEV ? 8192 : 2048)); cast = stage.add(new WarpSprites(stage, SHEET, POSES));
    $('goal').prepend(icon(LIST)); $('who').prepend(icon(CROWN)); $('hpbar').prepend(icon(HEART));
    loop = new Loop(frame, () => !playback && marked < 0 && drag < 0 && !extra && !rivalPop && !pop.some((p) => p > 0), resize);
    // Pictures load one at a time: the commander, then whoever is in play or on sale, then the rest.
    const wanted = [...match.me.shop, ...match.me.slots.filter(Boolean).map(kindOf), ...match.players[match.rival]!.slots.filter(Boolean).map(kindOf)].map((k) => LOOK[k]!);
    const queue = [...new Set([leadOf(0), leadOf(match.rival), ...wanted, ...FILES.keys()])];
    const load = (): void => {
      const who = queue.shift();
      if (who === undefined) return;
      const image = new Image();
      image.onload = () => {
        castImages[who] = image;
        cast.put(image, SPOTS[who]![0], SPOTS[who]![1]);
        // Only the matching art changed. Keep keyboard focus and the current receipt intact.
        for (const c of cards) if (LOOK[c.kind] === who) portrait(c.g, c.kind);
        load();
      };
      image.onerror = load;
      image.src = FILES[who]!;
    };
    load();
    new ResizeObserver(resize).observe(canvas);
    resize();
    if (import.meta.env.DEV) Object.assign(window, { bb: { get match() { return match; }, get battle() { return playback?.battle ?? null; }, loop, slotXY: (i: number) => { slotXY(i); return { ...at }; }, begin,
      audioStats, resetAudioStats, renderAudio, get last() { return last; }, get trial() { return trial; },
      get result() { return result; }, get reduced() { return reduced; }, offer, profile,
      get acting() { return { particles: effects.sparks.filter((v,i) => i % 8 === 4 && v > 0).length, rings: effects.rings.filter((v,i) => i % 5 === 2 && v > 0).length, time, marked, shotN, casting: casting.filter(v => v > 0).length }; },
    } });
  } catch (e) {
    console.error(e);
    say('This device cannot run the game', 'It needs WebGL2. Try updating your browser or the Reddit app.');
  }
}));
