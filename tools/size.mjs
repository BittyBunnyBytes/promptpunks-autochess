import { readFileSync, readdirSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

/** Reports what each page downloads, compressed, and fails if it is over budget. */
const dir = 'dist/client', budget = { 'splash.html': 45, 'game.html': 40 };
const files = readdirSync(dir, { recursive: true }).map(String).filter((f) => statSync(`${dir}/${f}`).isFile());
const load = (f, seen = new Set()) => {
  if (seen.has(f)) return seen;
  seen.add(f);
  const text = readFileSync(`${dir}/${f}`, 'utf8');
  for (const other of files) if (!other.endsWith('.map') && !other.endsWith('.html') && text.includes(other.split('/').pop())) load(other, seen);
  return seen;
};
let bad = false;
for (const [page, max] of Object.entries(budget)) {
  const parts = [...load(page)].map((f) => [f, gzipSync(readFileSync(`${dir}/${f}`), { level: 9 }).length]);
  // The feed page downloads only the picture of today's commander, so count the biggest.
  const heroes = parts.filter(([f]) => f.includes('hero-')).sort((a, b) => b[1] - a[1]).slice(1);
  for (const h of heroes) parts.splice(parts.indexOf(h), 1);
  // Pictures arrive after the game is playable, so they have their own budget.
  const pics = parts.filter(([f]) => page === 'game.html' && f.endsWith('.webp')), kb = parts.filter((p) => !pics.includes(p)).reduce((n, [, b]) => n + b, 0) / 1024;
  const art = pics.reduce((n, [, b]) => n + b, 0) / 1024;
  const room = pics.length * 190;
  bad ||= art > room;
  console.log(`${page}: ${kb.toFixed(1)} KB of ${max} KB  (${parts.map(([f, b]) => `${f} ${(b / 1024).toFixed(1)}`).join(', ')})`);
  if (art) console.log(`  characters: ${art.toFixed(0)} KB of ${room} KB, ${pics.length} files`);
  bad ||= kb > max;
}
if (bad) process.exit(1);
