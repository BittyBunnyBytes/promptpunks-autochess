import { requestExpandedMode } from '@devvit/web/client';
import type { State } from '../shared/api.js';
import { COMMANDERS, dayOf, lineup, pickOf, savePick } from '../shared/commanders.js';
import faces from './faces.webp';
import helga from './hero-helga.webp';
import bitty from './hero-bitty.webp';
import alice from './hero-alice.webp';
import abby from './hero-abby.webp';
import bratty from './hero-bratty.webp';

const $ = (id: string): HTMLElement => document.getElementById(id)!;
$('play').addEventListener('click', (e) => {
  try { requestExpandedMode(e, 'game'); } catch { $('about').textContent = 'The board could not open. Tap Play to try again.'; }
});

/** The day's commander is already picked. Only the pictures someone looks at are downloaded. */
let day = dayOf(Date.now());
const hero = $('hero') as HTMLImageElement, picks = $('picks');
const heroes = [helga, bitty, alice, abby, bratty];
function show(who: number): void {
  const [you, a, b, c] = lineup(day, who).map((i) => COMMANDERS[i]!);
  hero.src = heroes[who]!; hero.alt = `${you}, your commander`;
  $('about').textContent = `Hire fighters, merge pairs and outlast ${a}, ${b} and ${c}.`;
  $('play').textContent = `Play as ${you}`;
  [...picks.children].forEach((b, i) => b.setAttribute('aria-pressed', String(i === who)));
}
picks.style.setProperty('--faces', `url("${faces}")`);
COMMANDERS.forEach((name, who) => {
  const b = document.createElement('button');
  b.type = 'button'; b.setAttribute('aria-label', name); b.style.setProperty('--n', String(who));
  b.addEventListener('click', () => { savePick(day, who); show(who); });
  picks.append(b);
});
let lastRequest = 0;
function refresh(): void {
  const now = Date.now(), today = dayOf(now);
  if (lastRequest && (document.hidden || (day === today && now - lastRequest < 5000))) return;
  if (day !== today) $('top').replaceChildren();
  lastRequest = now; day = today;
  const picked = pickOf(day);
  show(picked < 0 ? lineup(day)[0]! : picked);
  fetch('/api/state').then((r) => (r.ok ? (r.json() as Promise<State>) : null)).then((s) => {
    if (!s || now !== lastRequest || s.day !== day) return;
    $('top').replaceChildren(...s.top.slice(0, 3).map((t, i) => {
      const li = document.createElement('li'), a = document.createElement('span'), b = document.createElement('span');
      a.textContent = `${i + 1}. ${t.name}`; b.textContent = String(t.score);
      li.append(a, b); return li;
    }));
  }).catch(() => { /* Scores are optional. */ });
}
refresh();
addEventListener('focus', refresh);
document.addEventListener('visibilitychange', refresh);
