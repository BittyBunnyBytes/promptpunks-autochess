import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { COMMANDERS, dayOf, lineup } from '../src/shared/commanders.js';
import { chromium, type Browser, type Page } from 'playwright-core';

/**
 * Plays the local game in Chromium. Scenarios run side by side, each with its own server.
 * Set SHOTS to a folder for screenshots, and CHROMIUM if it is not /usr/bin/chromium.
 */
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
declare const bb: { match: import('../src/shared/match.js').Match; battle: unknown; slotXY(i: number): { x: number; y: number } };
const check = (ok: unknown, what: string): void => { if (!ok) throw new Error(`expected: ${what}`); };
const shot = async (p: Page, name: string): Promise<void> => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png` }); };
const PHONE = { viewport: { width: 390, height: 760 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true };

async function drag(p: Page, from: number, to: number | { x: number; y: number }): Promise<void> {
  const box = (await p.locator('#board').boundingBox())!;
  const a = await p.evaluate((i) => bb.slotXY(i), from);
  const b = typeof to === 'number' ? await p.evaluate((i) => bb.slotXY(i), to) : { x: to.x - box.x, y: to.y - box.y };
  const c = await p.context().newCDPSession(p);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) =>
    c.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: x + box.x, y: y + box.y - 8 }] });
  await send('touchStart', a.x, a.y);
  for (let i = 1; i <= 6; i++) { void send('touchMove', a.x + ((b.x - a.x) * i) / 6, a.y + ((b.y - a.y) * i) / 6); await p.waitForTimeout(16); }
  if (SHOTS) await shot(p, 'phone-drag');
  await send('touchEnd');
  await p.waitForTimeout(60);
}
/** Buys what it can, then fights, until the match ends. */
async function playOut(p: Page): Promise<void> {
  for (let r = 0; r < 25; r++) {
    for (let i = 0; i < 12; i++) { const card = p.locator('.card:enabled').first(); if (!(await card.count())) break; await card.click(); }
    await p.locator('#ready').click();
    await p.getByRole('button', { name: 'Skip to result' }).click();
    await p.waitForFunction(() => !bb.battle || document.querySelector('#banner.on small'));
    // Tapping hurries the result along; it may already have closed by itself.
    await p.evaluate(() => document.querySelector('#board')!.dispatchEvent(new PointerEvent('pointerdown')));
    await p.waitForFunction(() => !bb.battle);
    if (await p.locator('dialog[open]').count()) return;
  }
  throw new Error('the match never ended');
}

const scenarios: Record<string, { env?: Record<string, string>; run(b: Browser, url: string): Promise<string | void> }> = {
  'phone: splash scrolls, touch, reload, full match': {
    async run(b, url) {
      const p = await open(b, PHONE);
      await p.goto(`${url}/splash.html`); await p.waitForTimeout(300); await shot(p, 'splash');
      const blocked = await p.evaluate(() => {
        const css = [...document.querySelectorAll('*')].some((e) => { const s = getComputedStyle(e); return s.touchAction === 'none' || /none|contain/.test(s.overscrollBehaviorY) || /auto|scroll/.test(s.overflowY); });
        const free = ['wheel', 'touchmove', 'pointermove', 'keydown'].every((t) => document.querySelector('main')!.dispatchEvent(new Event(t, { bubbles: true, cancelable: true })));
        return css || !free || document.documentElement.scrollHeight > innerHeight;
      });
      check(!blocked, 'the inline page never blocks feed scrolling');
      const lead = lineup(dayOf(Date.now()))[0]!, pick = (lead + 2) % 5;
      check(await p.locator('#picks [aria-pressed=true]').getAttribute('aria-label') === COMMANDERS[lead], "today's commander is picked at first");
      await p.locator('#picks button').nth(pick).tap();
      check(await p.locator('#play').textContent() === `Play as ${COMMANDERS[pick]}`, 'the button names the pick');
      await shot(p, 'splash-pick');
      await p.locator('#play').tap();
      await p.waitForFunction(() => typeof bb !== 'undefined');
      await p.locator('.card').first().tap();
      const slots = () => p.evaluate(() => [...bb.match.me.slots]);
      let s = await slots();
      const from = s.findIndex(Boolean), to = from === 18 ? 19 : 18;
      check(from >= 0, 'buying puts a fighter on the board');
      await drag(p, from, to);
      s = await slots();
      check(s[to] && !s[from], 'dragging moves it');
      const before = await p.evaluate(() => JSON.stringify([bb.match.log, bb.match.me.credits]));
      await p.reload(); await p.waitForFunction(() => typeof bb !== 'undefined');
      check(before === await p.evaluate(() => JSON.stringify([bb.match.log, bb.match.me.credits])), 'a reload keeps the match');
      check(await p.evaluate(() => document.querySelector('#foename')!.textContent) === COMMANDERS[lineup(dayOf(Date.now()), pick)[1]!], 'the first rival of the day is named');
      check(await p.evaluate(() => document.querySelector('#whoname')!.textContent) === COMMANDERS[pick], 'the picked commander leads, even after a reload');
      await shot(p, 'phone-plan');
      const credits = await p.evaluate(() => bb.match.me.credits), box = (await p.locator('#shop').boundingBox())!;
      await drag(p, to, { x: box.x + 150, y: box.y + 60 });
      check((await p.evaluate(() => bb.match.me.credits)) > credits, 'dragging onto the shop sells');
      for (let i = 0; i < 3; i++) { const c = p.locator('.card:enabled').first(); if (await c.count()) await c.tap(); }
      await p.locator('#ready').tap(); await p.waitForTimeout(3300); await shot(p, 'phone-fight');
      await p.getByRole('button', { name: 'Skip to result' }).tap(); await p.waitForTimeout(250); await shot(p, 'phone-result');
      await p.waitForFunction(() => !bb.battle);
      await playOut(p);
      await p.waitForFunction(() => document.querySelector('dialog li.me')); await shot(p, 'phone-end');
      const shownScore = await p.locator('dialog .score').textContent();
      check((await p.locator('dialog li.me span').nth(1).textContent()) === shownScore, 'the server agrees with the score shown');
      return `score ${shownScore}`;
    },
  },
  'splash: fits the feed and opens the game': {
    async run(b, url) {
      // Reddit shows a "tall" post 512 pixels high in the feed.
      for (const [name, w] of [['splash-small', 320], ['splash-phone', 390], ['splash-desktop', 720]] as const) {
        const p = await open(b, { viewport: { width: w, height: 512 }, deviceScaleFactor: 2 });
        await p.route('**/api/state', (r) => r.fulfill({ json: { top: [['a_player_with_a_long_name', 410], ['second', 300], ['third', 150]].map(([n, v]) => ({ name: n, score: v })) } }));
        await p.goto(`${url}/splash.html`); await p.waitForSelector('#top li'); await p.waitForTimeout(300); await shot(p, name);
        const bad = await p.evaluate(() => [...document.querySelectorAll('h1,p,img,button,li')].filter((e) => { const r = e.getBoundingClientRect(); return r.height < 14 || r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth; }).map((e) => e.tagName));
        check(!bad.length, `${name}: everything visible without scrolling (${bad})`);
        check((await p.locator('img').boundingBox())!.height > 120, `${name}: the picture is not squashed`);
      }
    },
  },
  'small phone and desktop: everything fits': {
    async run(b, url) {
      for (const [name, w, h] of [['small', 320, 568], ['desktop', 1100, 720], ['short', 740, 400]] as const) {
        const p = await open(b, { viewport: { width: w, height: h } });
        await p.goto(`${url}/game.html`); await p.waitForFunction(() => typeof bb !== 'undefined');
        for (let i = 0; i < 3; i++) { const c = p.locator('.card:enabled').first(); if (await c.count()) await c.click(); }
        await p.waitForTimeout(400); await shot(p, name);
        const out = await p.evaluate(() => [...document.querySelectorAll('button,#credits')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || r.left < -1 || r.top < -1); }).map((e) => e.textContent));
        check(!out.length, `${name}: no control off screen (${out})`);
        const stage = await p.locator('#board').boundingBox();
        check(stage!.height > 150, `${name}: room for the board (${stage!.height})`);
      }
    },
  },
  'production build: slow phone speed': {
    env: { DIST: '1' },
    async run(b, url) {
      const p = await open(b, PHONE), c = await p.context().newCDPSession(p);
      await c.send('Emulation.setCPUThrottlingRate', { rate: 6 });
      await c.send('Network.enable');
      await c.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 200_000, uploadThroughput: 90_000 });
      const t = Date.now();
      await p.goto(`${url}/game.html`); await p.waitForSelector('.card'); await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const ready = Date.now() - t;
      for (let i = 0; i < 3; i++) { const card = p.locator('.card:enabled').first(); if (await card.count()) await card.tap(); }
      await p.locator('#ready').tap(); await p.locator('#round').tap();
      const read = async () => { await p.waitForTimeout(2600); return (await p.locator('#perf').textContent())!.replaceAll('\n', ', '); };
      const fight = await read();
      await p.locator('#round').tap(); const two = await read();
      await p.locator('#round').tap(); const seven = await read();
      const gpu = await p.evaluate(() => { const g = document.createElement('canvas').getContext('webgl2')!, e = g.getExtension('WEBGL_debug_renderer_info'); return String(e && g.getParameter(e.UNMASKED_RENDERER_WEBGL)).slice(0, 70); });
      return `on ${gpu}\n      playable in ${ready} ms at 1.6 Mbit/s, 150 ms delay\n      fight: ${fight}\n      +2000: ${two}\n      +7000: ${seven}`;
    },
  },
};

let errors: string[] = [];
async function open(b: Browser, o: object): Promise<Page> {
  const p = await (await b.newContext(o)).newPage();
  p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => errors.push(String(e)));
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  return p;
}
const only = process.argv[2] ?? '';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium', args: ['--mute-audio', ...(process.env.GPU ? ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] : ['--enable-unsafe-swiftshader'])] });
const results = await Promise.all(Object.entries(scenarios).filter(([n]) => n.includes(only)).map(async ([name, s]) => {
  const srv = spawn('node', ['--import', 'tsx', 'src/dev/server.ts'], { env: { ...process.env, ...s.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit'] });
  try {
    const url = await new Promise<string>((ok, no) => { srv.stdout.on('data', (d) => { const m = /http:\S+/.exec(String(d)); if (m) ok(m[0]); }); srv.once('exit', () => no(new Error('server stopped'))); });
    console.log(`ok    ${name}  ${(await s.run(browser, url)) ?? ''}`);
    return true;
  } catch (e) { console.log(`FAIL  ${name}\n      ${String(e).slice(0, 600)}`); return false; } finally { srv.kill(); }
}));
await browser.close();
if (errors.length) console.log('page errors:', [...new Set(errors)].slice(0, 6));
process.exit(results.every(Boolean) && !errors.length ? 0 : 1);
