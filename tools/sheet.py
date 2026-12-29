"""Keys and packs the green-screen sheets in art/ into one small picture per character.
Writes src/client/cast-<name>.webp, cast.ts (frame table) hero-<name>.webp and faces.webp (feed page).
Needs Pillow and numpy:  python3 tools/sheet.py"""
import numpy as np
import os
from PIL import Image, ImageFilter

TALL, PAD, WIDTH = 244, 5, 1024   # drawn height of the character, gap and atlas width, in pixels
BODY, FEET = 460, (255, 478)      # her height, and the point between her boots, in a 512 px cell
# Poses 1 and 6 of the hit sheets repeat the idle pose, so they are skipped.
CAST = ['helga', 'bitty', 'alice', 'abby', 'bratty']
# Middle of the face and half the width of the picker button's picture, in hero pixels.
FACES = {'helga': (163, 88, 74), 'bitty': (147, 105, 92), 'alice': (178, 105, 80), 'abby': (207, 120, 90), 'bratty': (175, 95, 88)}
SHEETS = [('front-attack', range(6)), ('front-hit', range(1, 5)), ('back-attack', range(6)), ('back-hit', range(1, 5))]

def key(im, mint):
    a = np.asarray(im.convert('RGB')).astype(np.float32)
    bg = np.median(a[:40, :60].reshape(-1, 3), axis=0)
    green = a[..., 1] - np.maximum(a[..., 0], a[..., 2])
    # Bitty's mint is up to 50 greener than it is blue, so keying starts above that.
    low, full = (62, 200) if mint else (6, 224)
    alpha = np.clip(1 - (green - low) / (full - low), 0, 1)
    # Take the green back out of half-covered edge pixels.
    rgb = np.clip((a - (1 - alpha[..., None]) * bg) / np.maximum(alpha[..., None], .05), 0, 255)
    # Remove green spill, but near the outline only, where Bitty's own mint is not at risk.
    limit = np.maximum(rgb[..., 0], rgb[..., 2])
    near = np.asarray(Image.fromarray(((alpha < .5) * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(5))) > 0 if mint else True
    rgb[..., 1] = np.where(near, np.minimum(rgb[..., 1], limit + (30 if mint else 0)), rgb[..., 1])
    return np.dstack([rgb * alpha[..., None], alpha * 255])   # premultiplied, so shrinking stays clean

def shrink(p, size):
    return np.dstack([np.asarray(Image.fromarray(p[..., i]).resize(size, Image.LANCZOS)) for i in range(4)])
def finish(p):
    a = np.clip(p[..., 3:], 0, 255)
    return Image.fromarray(np.dstack([np.clip(p[..., :3] / np.maximum(a / 255, 1e-3), 0, 255), a]).round().astype(np.uint8), 'RGBA')

scale, frames, heroes = TALL / BODY, [], []
for who in CAST:
    if not os.path.exists(f'art/{who}-back-hit.png'): print(who, 'is missing, so Helga stands in'); who = 'helga'
    cells, floor = [], []
    for name, picks in SHEETS:
        sheet = key(Image.open(f'art/{who}-{name}.png'), who == 'bitty')
        for n in picks:
            cx, cy = n % 3 * 512, n // 3 * 512
            cells.append(sheet[cy:cy + 512, cx:cx + 512].copy())
    base = {}
    for n, cell in enumerate(cells):
        ys, xs = np.where(cell[..., 3] > 24)
        dx = dy = 0
        if who == 'abby':
            # The hind hooves (left from the front, right from behind) stay where they are in the idle pose.
            low, back = xs[ys > ys.max() - 14], n >= 10
            hoof = low.max() if back else low.min()
            dx, dy = int(hoof - base.setdefault(back, hoof)), int(ys.max() - 480)
        x0, x1, y0, y1 = max(xs.min() - 3, 0), min(xs.max() + 4, 512), max(ys.min() - 3, 0), min(ys.max() + 4, 512)
        cut = cell[y0:y1, x0:x1]
        frames.append((shrink(cut, (round((x1 - x0) * scale), round((y1 - y0) * scale))), (x0 - dx, y0 - dy, x1 - dx, y1 - dy)))
        if n == 0: heroes.append(finish(shrink(cut, (round((x1 - x0) * .95), round((y1 - y0) * .95)))))

# Each character gets a file of her own; together they stack into one sheet.
# Two columns keep the sheet under 4096 pixels, the most some phones allow.
at, spots, high, each = {}, [], [0, 0], len(frames) // len(CAST)
for c, who in enumerate(CAST):
    mine = sorted(range(c * each, (c + 1) * each), key=lambda i: -frames[i][0].shape[0])
    x = y = PAD; row = 0; spot = {}
    for i in mine:
        h, w = frames[i][0].shape[:2]
        if x + w + PAD > WIDTH: x, y, row = PAD, y + row + PAD, 0
        spot[i] = (x, y); x += w + PAD; row = max(row, h)
    col = high.index(min(high))
    part = Image.new('RGBA', (WIDTH, y + row + PAD))
    for i in mine: part.paste(finish(frames[i][0]), spot[i]); at[i] = (spot[i][0] + col * WIDTH, spot[i][1] + high[col])
    part.save(f'src/client/cast-{who}.webp', quality=50, alpha_quality=80, method=6)
    spots.append([col * WIDTH, high[col]]); high[col] += part.height
# The feed page shows one of these, so they share a size and the page never shifts.
room = max(h.width for h in heroes), max(h.height for h in heroes)
faces = Image.new('RGBA', (96 * len(CAST), 96))
for n, (who, h) in enumerate(zip(CAST, heroes)):
    page = Image.new('RGBA', room)
    page.paste(h, ((room[0] - h.width) // 2, room[1] - h.height))
    page.save(f'src/client/hero-{who}.webp', quality=66, alpha_quality=60, method=6)
    x, y, half = FACES[who]
    faces.paste(page.crop((x - half, y - half, x + half, y + half)).resize((96, 96), Image.LANCZOS), (96 * n, 0))
faces.save('src/client/faces.webp', quality=45, alpha_quality=40, method=6)
print('hero size', room)
rows = []
for i, (p, (x0, y0, x1, y1)) in enumerate(frames):
    h, w = p.shape[:2]
    box = [(x0 - FEET[0]) / BODY, (FEET[1] - y0) / BODY, (x1 - FEET[0]) / BODY, (FEET[1] - y1) / BODY]
    rows.append('  ' + ', '.join(str(v) for v in [*at[i], w, h, *(round(float(b), 4) for b in box)]) + ',')
open('src/client/cast.ts', 'w').write(
    "// Written by tools/sheet.py. Each pose: atlas x, y, width, height in pixels, then left, top,\n"
    "// right, bottom from her feet, where 1 is her height. Poses 0-5 attack and 6-9 hurt, seen from\n"
    "// the front; 10-19 are the same from behind. The next character starts at 20.\n"
    + ''.join(f"import {w} from './cast-{w}.webp';\n" for w in CAST)
    + f"/** Each character's picture, and where its corner goes in the sheet. */\nexport const FILES = [{', '.join(CAST)}], SPOTS = {spots} as const;\n"
    f"export const SHEET = [{WIDTH * 2}, {max(high)}] as const;\nexport const POSES = new Float32Array([\n" + '\n'.join(rows) + "\n]);\n")
print('atlas', WIDTH * 2, max(high), 'frames', len(frames))
