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
  try { requestExpandedMode(e, 'game'); } catch (err) { console.error('could not open the game', err); }
});

/** The day's commander is already picked. Only the pictures someone looks at are downloaded. */
const day = dayOf(Date.now()), hero = $('hero') as HTMLImageElement, picks = $('picks');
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
const picked = pickOf(day);
show(picked < 0 ? lineup(day)[0]! : picked);

fetch('/api/state').then((r) => (r.ok ? (r.json() as Promise<State>) : null)).then((s) => {
  if (!s) return;
  for (const [i, t] of s.top.slice(0, 3).entries()) {
    const li = document.createElement('li'), a = document.createElement('span'), b = document.createElement('span');
    a.textContent = `${i + 1}. ${t.name}`; b.textContent = String(t.score);
    li.append(a, b); $('top').append(li);
  }
}).catch(() => { /* the scores are a bonus */ });
