import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

test('optimize: one-click search, readable flags, blends shown in Explore', async ({ page }) => {
  await page.goto('/#/optimize');
  await expect(page.getByLabel('REACH SVHC')).toBeChecked();
  await page.getByRole('button', { name: 'Search the 30 closest solvents' }).click();
  const results = page.getByRole('region', { name: 'Blend results' });
  await expect(results.getByRole('row')).toHaveCount(51); // header + the 50 kept results
  await expect(results.getByText('Flammable').first()).toBeAttached();
  // the ternary map of the best blend needs Plotly's ternary subplot
  await expect(page.locator('.js-plotly-plot .ternarylayer path').first()).toBeAttached();
  // revealing the results scrolls the page, never the app frame
  await expect(page.getByRole('banner')).toBeInViewport();
  await results.getByRole('button', { name: /Show top 15 in Explore/ }).click();
  await expect(page.locator('section[aria-label="Hansen space (3-D)"]')).toContainText(
    'Blends (15)',
  );
});

test('optional limits: empty means no limit, invalid input is explained', async ({ page }) => {
  await page.goto('/#/optimize');
  const maxBp = page.getByLabel('Max boiling point');
  await expect(maxBp).toHaveValue('');
  await maxBp.fill('abc');
  await expect(page.getByRole('alert')).toHaveText('Enter a number.');
  await maxBp.fill('120');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.reload();
  await expect(maxBp).toHaveValue('120');
  await maxBp.fill('');
  await page.reload();
  await expect(maxBp).toHaveValue('');
});

test('library: a deleted solvent can be brought back', async ({ page }) => {
  await page.goto('/#/library');
  await page.getByLabel('Search solvents').fill('acetone');
  const row = page.getByRole('cell', { name: 'Acetone', exact: true });
  await expect(row).toBeVisible();
  await page.getByRole('button', { name: 'Delete Acetone' }).click();
  await expect(row).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(row).toBeVisible();
});

test('skip link moves focus to the page without leaving it', async ({ page }) => {
  await page.goto('/#/fit');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Fit a solubility sphere');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.locator('#main')).toBeFocused();
  await expect(page).toHaveURL(/#\/fit$/);
});

test('the getting-started strip stays dismissed', async ({ page }) => {
  await page.goto('/');
  const intro = page.getByRole('complementary', { name: 'Getting started' });
  await expect(intro).toBeVisible();
  await intro.getByRole('button', { name: 'Dismiss' }).click();
  await expect(intro).toHaveCount(0);
  await page.reload();
  await expect(page.getByText(/of 180 solvents inside/)).toBeVisible();
  await expect(intro).toHaveCount(0);
});

test('the PDF report downloads as a complete PDF', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText(/of 180 solvents inside/)).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'PDF report' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.pdf$/);
  const pdf = await readFile(await file.path());
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  expect(pdf.subarray(-16).toString()).toContain('%%EOF');
  expect(pdf.length).toBeGreaterThan(100_000); // embedded fonts and figures
});
