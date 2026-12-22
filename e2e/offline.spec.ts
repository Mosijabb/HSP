/// <reference lib="dom" />
import { expect, test } from '@playwright/test';

// The precache list is generated at build time; an empty one still builds and passes every
// online test, so offline use is checked end to end.
test('works offline after the first visit, including pages not opened before', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await expect(page.getByText(/of 180 solvents inside/)).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload(); // from here on the service worker answers requests
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
    .toBe(true);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText(/of 180 solvents inside/)).toBeVisible();
  await expect(page.locator('.js-plotly-plot').first()).toBeAttached(); // lazy chart library
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Optimize' })
    .click();
  await page.getByRole('button', { name: 'Search the 30 closest solvents' }).click();
  await expect(page.getByRole('region', { name: 'Blend results' })).toBeVisible();
});
