/// <reference lib="dom" />
import { expect, test, type Page } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 } });

/** Elements that stick out of the screen and are not inside a scrollable or clipped box. */
const overflowing = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    for (const el of document.querySelectorAll('main *, header *, nav *')) {
      const r = el.getBoundingClientRect();
      if (!r.width || r.right <= innerWidth + 1) continue;
      if (el.closest('svg') && el.tagName !== 'svg') continue;
      let boxed = false;
      for (let p = el.parentElement; p && p.id !== 'main' && !boxed; p = p.parentElement)
        boxed =
          getComputedStyle(p).overflowX !== 'visible' &&
          p.getBoundingClientRect().right <= innerWidth + 1;
      if (!boxed) out.push(`${el.tagName} ${el.className.toString().slice(0, 60)}`);
    }
    return out;
  });

test('phone: labelled tab bar reaches every page and nothing overflows', async ({ page }) => {
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Main' });
  for (const [link, title] of [
    ['Explore', 'Explore'],
    ['Fit', 'Fit a solubility sphere'],
    ['Optimize', 'Optimize solvents and blends'],
    ['Library', 'Library'],
    ['Projects', 'Projects'],
    ['About', 'About'],
  ] as const) {
    await nav.getByRole('link', { name: link }).click();
    await expect(page.getByRole('heading', { name: title, level: 1, exact: true })).toBeAttached();
    await expect(page).toHaveTitle(new RegExp(`^${title} · `));
    await expect(page.locator('#main .panel').first()).toBeVisible();
    expect(await overflowing(page), link).toEqual([]);
  }
});
