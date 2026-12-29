import { TRAITS } from '../shared/units.js';
import { PERSON, TRAIT_ICONS } from './icons.js';

/** Glyphs for bars, marks and effects, painted once with canvas shapes. */
export const F_SOFT = 0, F_RING = 1, F_STAR = 2, F_BOX = 3, F_BOLT = 4, F_SHARD = 5, F_HEX = 6, F_MARK = 7, F_DIGIT = 8, F_TRAIT = 18, F_PERSON = 24, F_SLASH = 25;
const INK = '#0b0714';

export function buildAtlas(): { atlas: HTMLCanvasElement; frames: Uint16Array } {
  const atlas = document.createElement('canvas');
  atlas.width = 1024; atlas.height = 256;
  const g = atlas.getContext('2d')!, frames = new Uint16Array(26 * 4);
  const cut = (i: number, x: number, y: number, w: number, h: number): void => frames.set([x, y, x + w, y + h], i * 4);
  g.lineJoin = g.lineCap = 'round';
  const s = g.createRadialGradient(64, 64, 0, 64, 64, 62);
  s.addColorStop(0, '#fff'); s.addColorStop(0.35, '#ffffff88'); s.addColorStop(1, '#fff0');
  g.fillStyle = s; g.fillRect(0, 0, 128, 128); cut(F_SOFT, 0, 0, 128, 128);
  g.strokeStyle = '#fff'; g.lineWidth = 7; g.beginPath(); g.arc(196, 64, 54, 0, 7); g.stroke(); cut(F_RING, 132, 0, 128, 128);
  g.beginPath();
  for (let i = 0; i < 10; i++) { const r = i % 2 ? 12 : 25; g.lineTo(300 + Math.sin(i * 0.6283) * r, 36 - Math.cos(i * 0.6283) * r); }
  g.closePath(); g.strokeStyle = INK; g.lineWidth = 9; g.stroke();
  const gold = g.createLinearGradient(0, 12, 0, 58); gold.addColorStop(0, '#fff3a6'); gold.addColorStop(1, '#ffa51f');
  g.fillStyle = gold; g.fill(); cut(F_STAR, 268, 4, 64, 64);
  g.fillStyle = '#fff'; g.fillRect(272, 84, 28, 28); cut(F_BOX, 282, 94, 8, 8);
  // A bolt of energy that points right.
  const b = g.createLinearGradient(344, 0, 464, 0); b.addColorStop(0, '#fff0'); b.addColorStop(0.75, '#fffb'); b.addColorStop(1, '#fff');
  g.fillStyle = b; g.beginPath(); g.moveTo(344, 32); g.quadraticCurveTo(420, 10, 452, 18); g.quadraticCurveTo(470, 32, 452, 46); g.quadraticCurveTo(420, 54, 344, 32); g.fill(); cut(F_BOLT, 340, 4, 132, 56);
  g.fillStyle = '#fff'; g.beginPath(); g.moveTo(350, 96); g.lineTo(370, 74); g.lineTo(396, 90); g.lineTo(376, 118); g.fill(); cut(F_SHARD, 344, 70, 58, 52);
  const hex = (x: number, y: number, r: number): void => { g.beginPath(); for (let i = 0; i < 6; i++) g.lineTo(x + Math.sin(i * 1.0472) * r, y - Math.cos(i * 1.0472) * r * 0.87); g.closePath(); };
  hex(550, 64, 62); g.fillStyle = '#fff5'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 4; g.stroke(); cut(F_HEX, 494, 6, 112, 116);
  // Corner brackets, as under the chosen fighter in the layout art.
  hex(680, 64, 60); g.strokeStyle = '#fff'; g.lineWidth = 8; g.save();
  g.beginPath();
  for (let i = 1; i < 6; i += 1) if (i !== 0) { const x = 680 + Math.sin(i * 1.0472) * 60, y = 64 - Math.cos(i * 1.0472) * 52; g.rect(x - 24, y - 20, 48, 40); }
  g.clip(); hex(680, 64, 60); g.stroke(); g.restore(); cut(F_MARK, 622, 6, 116, 116);
  g.font = 'italic 900 52px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 11;
  for (let i = 0; i < 10; i++) {
    const x = 26 + i * 48;
    g.strokeStyle = INK; g.strokeText(String(i), x, 164); g.fillStyle = '#fff'; g.fillText(String(i), x, 164); cut(F_DIGIT + i, x - 22, 137, 44, 54);
  }
  TRAIT_ICONS.forEach((path, i) => {
    const x = 520 + i * 68;
    g.beginPath(); g.moveTo(x + 18, 134); g.lineTo(x + 46, 134); g.lineTo(x + 62, 150); g.lineTo(x + 62, 178); g.lineTo(x + 46, 194); g.lineTo(x + 18, 194); g.lineTo(x + 2, 178); g.lineTo(x + 2, 150); g.closePath();
    g.fillStyle = INK; g.fill(); g.strokeStyle = TRAITS[i]!.color; g.lineWidth = 4; g.stroke();
    g.save(); g.translate(x + 14, 146); g.scale(1.5, 1.5); g.fillStyle = TRAITS[i]!.color; g.fill(new Path2D(path), 'evenodd'); g.restore();
    cut(F_TRAIT + i, x, 132, 64, 64);
  });
  // The team count, painted on the arena floor.
  g.save(); g.translate(764, 10); g.scale(3.6, 3.6); g.fillStyle = '#fff'; g.fill(new Path2D(PERSON), 'evenodd'); g.restore(); cut(F_PERSON, 760, 6, 96, 96);
  g.fillStyle = '#fff'; g.fillText('/', 890, 50); cut(F_SLASH, 868, 23, 44, 54);
  return { atlas, frames };
}
