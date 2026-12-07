import { expect, test } from '@playwright/test';

// Audit 2026-12-07: corrupt persisted UI state used to crash Explore on every reload.
test('corrupt localStorage UI state does not break the app', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'hsp-ui',
      JSON.stringify({
        state: { manual: { name: 'x', hsp: 'oops', r0: -1 }, opt: { counts: 'all' }, topN: 'x' },
        version: 1,
      }),
    );
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Explore', level: 1 })).toBeVisible();
  await expect(page.getByText(/of 180 solvents inside/)).toBeVisible();
  await expect(page.getByText('This page hit an error.')).toHaveCount(0);
});
