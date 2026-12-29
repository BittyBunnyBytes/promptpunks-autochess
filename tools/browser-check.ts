import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { SAVE } from '../src/client/save.js';
import { BUY, MAX_ACTIONS, moveCode } from '../src/shared/match.js';
import { COMMANDERS, dayOf, lineup } from '../src/shared/commanders.js';
import { chromium, type Browser, type Page } from 'playwright-core';

/**
 * Run functional tests in parallel on separate local servers. Measure speed in isolation.
 * Set SHOTS for screenshots and CHROMIUM to override the default installed browser.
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

type Open = (options: Parameters<Browser['newContext']>[0]) => Promise<Page>;
type Scenario = { env?: Record<string, string>; isolated?: boolean; run(open: Open, url: string): Promise<string | void> };
const scenarios: Record<string, Scenario> = {
  'phone: splash scrolls, touch, reload, full match': {
    async run(open, url) {
      const p = await open(PHONE);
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
    async run(open, url) {
      // Reddit shows a "tall" post 512 pixels high in the feed.
      for (const [name, w] of [['splash-small', 320], ['splash-phone', 390], ['splash-desktop', 720]] as const) {
        const p = await open({ viewport: { width: w, height: 512 }, deviceScaleFactor: 2 });
        await p.route('**/api/state', (r) => r.fulfill({ json: { day: dayOf(Date.now()), top: [['a_player_with_a_long_name', 410], ['second', 300], ['third', 150]].map(([n, v]) => ({ name: n, score: v })) } }));
        await p.goto(`${url}/splash.html`); await p.waitForSelector('#top li');
        check((await p.locator('#top li').count()) === 3, 'current daily scores render'); await p.waitForTimeout(300); await shot(p, name);
        const bad = await p.evaluate(() => [...document.querySelectorAll('h1,p,img,button,li')].filter((e) => { const r = e.getBoundingClientRect(); return r.height < 14 || r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth; }).map((e) => e.tagName));
        check(!bad.length, `${name}: everything visible without scrolling (${bad})`);
        check((await p.locator('img').boundingBox())!.height > 120, `${name}: the picture is not squashed`);
      }
    },
  },
  'splash: delayed scores from another day are ignored': {
    async run(open, url) {
      const p = await open(PHONE);
      await p.route('**/api/state', (r) => r.fulfill({ json: { day: dayOf(Date.now()) - 1, top: [{ name: 'old', score: 42 }] } }));
      const response = p.waitForResponse('**/api/state');
      await p.goto(`${url}/splash.html`);
      await (await response).finished();
      await p.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      check(!(await p.locator('#top li').count()), 'yesterday’s scores stay off the feed');
    },
  },
  'small phone and desktop: everything fits': {
    async run(open, url) {
      for (const [name, w, h] of [['small', 320, 568], ['desktop', 1100, 720], ['short', 740, 400]] as const) {
        const p = await open({ viewport: { width: w, height: h } });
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
  'production build: unscored rehearsal, reload and move limit': {
    env: { DIST: '1' },
    async run(open, url) {
      const p = await open(PHONE);
      let posts = 0;
      p.on('request', r => { if (r.method() === 'POST') posts++; });
      await p.goto(url + '/game.html');
      const saved = () => p.evaluate(k => localStorage.getItem(k), SAVE);
      const loadPractice = async (log: number[]) => {
        const value = JSON.stringify({ seed: 18, daily: false, day: dayOf(Date.now()), log });
        await p.evaluate(([k, v]) => localStorage.setItem(k, v), [SAVE, value] as const);
        await p.goto(url + '/game.html?mode=focus');
        await p.locator('.card').first().waitFor();
      };
      const fight = async () => {
        await p.locator('#ready').click();
        await p.getByRole('button', { name: 'Skip to result' }).click();
      };
      const swap = async () => {
        await p.locator('#board').focus();
        for (const k of ['Enter', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'Enter']) await p.keyboard.press(k);
      };
      await loadPractice([BUY, BUY]);
      check(!(await p.locator('#scout').count()), 'a query cannot enable experimental modes');
      await fight();
      await p.locator('#review').click();
      const original = await saved();
      check(original && (await p.locator('#report h2').textContent()) === 'Defeat · R1', 'original defeat');
      await p.getByRole('button', { name: /What if/ }).click();
      await swap();
      await fight();
      await p.locator('#report[open]').waitFor();
      check(await p.locator('#report h2').textContent() === 'Defeat → Victory', 'one swap changes the outcome');
      await p.locator('#report').getByRole('button', { name: 'Back to match' }).click();
      check((await saved()) === original, 'rehearsal leaves the save intact');
      await p.reload();
      await p.locator('.card').first().waitFor();
      check((await saved()) === original && (await p.locator('#round').textContent()) === 'Round 2', 'real round restored');
      const moves = Array.from({ length: MAX_ACTIONS - 3 }, (_, i) => i % 2 ? moveCode(17, 2) : moveCode(2, 17));
      await loadPractice([BUY, BUY, ...moves]);
      await swap();
      await p.locator('#end[open]').waitFor();
      check(await p.locator('#end h2').textContent() === 'Move limit reached' && !(await saved()), 'no stuck match at the move limit');
      await p.getByRole('button', { name: 'Practice a random brawl' }).click();
      check(!(await p.locator('dialog[open]').count()) && !!(await saved()) && !posts, 'fresh practice and no submission');
    },
  },
  'production build: slow phone speed': {
    isolated: true, env: { DIST: '1' },
    async run(open, url) {
      const p = await open(PHONE), c = await p.context().newCDPSession(p);
      await c.send('Emulation.setCPUThrottlingRate', { rate: 6 });
      await c.send('Network.enable');
      await c.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 200_000, uploadThroughput: 90_000 });
      const t = Date.now();
      await p.goto(`${url}/game.html`); await p.waitForSelector('.card'); await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const ready = Date.now() - t;
      for (let i = 0; i < 3; i++) { const card = p.locator('.card:enabled').first(); if (await card.count()) await card.tap(); }
      check(await p.evaluate(() => !('bb' in window) && !document.querySelector('button#round, #perf, #scout')), 'no diagnostics in production');
      await p.locator('#ready').tap();
      await p.locator('body.fight').waitFor();
      // Measure from outside the release code. Debug batches belong to the development server.
      const frames = await p.evaluate(async () => {
        const start = performance.now();
        let count = 0;
        while (performance.now() - start < 2600) {
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
          count++;
        }
        return Math.round(count * 1000 / (performance.now() - start));
      });
      check(frames > 0, 'animation frames advance in the release build');
      const gpu = await p.evaluate(() => { const g = document.createElement('canvas').getContext('webgl2')!, e = g.getExtension('WEBGL_debug_renderer_info'); return String(e && g.getParameter(e.UNMASKED_RENDERER_WEBGL)).slice(0, 70); });
      return `on ${gpu}\n      playable in ${ready} ms at 1.6 Mbit/s, 150 ms delay\n      fight: ${frames} browser frames/s`;
    },
  },
};

const errors: string[] = [];
const only = process.argv[2] ?? '';
const selected = Object.entries(scenarios).filter(([n]) => n.includes(only));
if (!selected.length) throw Error('Unknown browser test: ' + only);
const installed = process.env.CHROMIUM || (process.platform === 'linux' ? '/usr/bin/chromium' : '');
const browser = await chromium.launch({
  ...(installed ? { executablePath: installed } : { channel: 'chrome' }),
  args: ['--mute-audio', ...(process.env.GPU
    ? ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan']
    : ['--enable-unsafe-swiftshader'])],
});
async function runScenario([name, s]: [string, Scenario]): Promise<boolean> {
  const opened: Page[] = [];
  const open: Open = async (options) => {
    const p = await (await browser.newContext(options)).newPage();
    opened.push(p);
    p.setDefaultTimeout(12000);
    p.on('pageerror', e => errors.push(name + ': ' + e));
    p.on('console', m => { if (m.type() === 'error') errors.push(name + ': ' + m.text() + ' ' + m.location().url); });
    return p;
  };
  const srv = spawn(process.execPath, ['--import', 'tsx', 'src/dev/server.ts'], { env: { ...process.env, ...s.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'pipe'] });
  srv.stderr.on('data', data => {
    process.stderr.write(data);
    if (/\berror\b/i.test(String(data))) errors.push(name + ': server error, see stderr');
  });
  try {
    const url = await new Promise<string>((ok, no) => {
      const timeout = setTimeout(() => no(Error('server startup timed out')), 20_000);
      srv.stdout.on('data', d => {
        const m = /http:\S+/.exec(String(d));
        if (m) { clearTimeout(timeout); ok(m[0]); }
      });
      srv.once('error', error => { clearTimeout(timeout); no(error); });
      srv.once('exit', () => { clearTimeout(timeout); no(Error('server stopped')); });
    });
    console.log(`ok    ${name}  ${(await s.run(open, url)) ?? ''}`);
    return true;
  } catch (e) { console.log(`FAIL  ${name}\n      ${String(e).slice(0, 600)}`); return false; } finally {
    try { await Promise.all(opened.map(p => p.context().close())); }
    finally { srv.kill(); }
  }
}
const results: boolean[] = [];
try {
  results.push(...await Promise.all(selected.filter(([, s]) => !s.isolated).map(runScenario)));
  for (const task of selected) if (task[1].isolated) results.push(await runScenario(task));
} finally { await browser.close(); }
if (errors.length) console.log('page errors:', [...new Set(errors)].slice(0, 6));
process.exit(results.every(Boolean) && !errors.length ? 0 : 1);
