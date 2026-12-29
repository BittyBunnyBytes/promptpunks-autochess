import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

/** Reddit asks every featured game for a custom first screen, shown in the feed. */
test('posts open on the splash screen, and only a tap opens the game', () => {
  const { post } = JSON.parse(readFileSync('devvit.json', 'utf8')) as { post: { entrypoints: Record<string, { entry: string }> } };
  expect(post.entrypoints.default!.entry).toBe('splash.html');
  expect(existsSync('src/client/splash.html')).toBe(true);
  expect(readFileSync('src/server/index.ts', 'utf8')).toContain("entry: 'default'");
  const js = readFileSync('src/client/splash.ts', 'utf8');
  expect(js).toMatch(/addEventListener\('click', \(e\) => \{\s*try \{ requestExpandedMode\(e, 'game'\)/);
  expect(js.match(/requestExpandedMode\(/g)).toHaveLength(1);
});
