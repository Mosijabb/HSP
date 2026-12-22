/**
 * Regenerates the README screenshots: `npm run dev` in one terminal, then
 *   node scripts/screenshots.mjs [baseUrl]
 */
import { chromium } from '@playwright/test';

const base = process.argv[2] ?? 'http://localhost:5173';
const out = new URL('../docs/screenshots/', import.meta.url).pathname;
const browser = await chromium.launch();

async function shot(scheme, name, fn) {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    colorScheme: scheme,
    deviceScaleFactor: 1,
    serviceWorkers: 'block', // no "ready to work offline" toast
  });
  // without the first-visit strip
  await ctx.addInitScript(() =>
    localStorage.setItem('hsp-ui', JSON.stringify({ state: { introSeen: true }, version: 1 })),
  );
  const page = await ctx.newPage();
  await fn(page);
  await page.screenshot({ path: `${out}${name}.png` });
  await ctx.close();
}

await shot('light', 'explore-light', async (p) => {
  await p.goto(`${base}/#/explore`, { waitUntil: 'networkidle' });
  await p.waitForTimeout(3000);
});
await shot('dark', 'explore-dark', async (p) => {
  await p.goto(`${base}/#/explore`, { waitUntil: 'networkidle' });
  // a turned view, with a solvent selected
  const scene = p
    .locator('section[aria-label="Hansen space (3-D)"]')
    .getByRole('img', { name: /Three-dimensional Hansen space/ });
  await p.waitForTimeout(2000);
  await scene.focus();
  for (let i = 0; i < 5; i++) await p.keyboard.press('ArrowRight');
  await p.getByRole('button', { name: /^Pyridine, RED/ }).click();
  await p.waitForTimeout(1000);
});
await shot('light', 'fit', async (p) => {
  await p.goto(`${base}/#/fit`, { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: 'Load demo data' }).click();
  await p.getByTestId('run-fit').click();
  await p.getByTestId('fit-summary').waitFor();
  await p.locator('section[aria-label="Fit results"]').scrollIntoViewIfNeeded();
  await p.waitForTimeout(5500);
});
await shot('light', 'optimize', async (p) => {
  await p.goto(`${base}/#/optimize`, { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: /Select closest/ }).click();
  await p.getByRole('button', { name: 'Run optimization' }).click();
  await p.locator('section[aria-label="Blend explorer"]').waitFor({ timeout: 60000 });
  await p.locator('section[aria-label="Blend explorer"]').scrollIntoViewIfNeeded();
  await p.waitForTimeout(5500); // the result toast has gone
});
await shot('light', 'library', async (p) => {
  await p.goto(`${base}/#/library`, { waitUntil: 'networkidle' });
  await p.waitForTimeout(1000);
});
await browser.close();
console.log('screenshots written to', out);
