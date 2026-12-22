import { expect, test } from '@playwright/test';

test('load app, fit a sphere on the sample data, see the 3-D plot', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Explore', level: 1 })).toBeVisible();
  // the default library is seeded and the 3-D Hansen space renders
  await expect(
    page
      .locator('section[aria-label="Hansen space (3-D)"]')
      .getByRole('img', { name: /Three-dimensional Hansen space/ }),
  ).toBeVisible();
  await expect(page.getByText(/of 180 solvents inside/)).toBeVisible();

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Fit' }).click();
  await expect(
    page.getByRole('heading', { name: 'Fit a solubility sphere', level: 1 }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Load demo data' }).click();
  await page.getByTestId('run-fit').click();

  const summary = page.getByTestId('fit-summary');
  await expect(summary).toBeVisible();
  await expect(summary).toContainText('DATA FIT');
  await expect(summary).toContainText(/0 \/ 30/);

  await expect(
    page
      .locator('section[aria-label="Fitted sphere vs test data"]')
      .getByRole('img', { name: /Three-dimensional Hansen space/ }),
  ).toBeVisible();
  await expect(page.locator('section[aria-label="Fitted sphere vs test data"]')).toContainText(
    'Fitted sphere (R0',
  );

  expect(errors.filter((e) => !/GL Driver|GPU stall|WebGL/.test(e))).toEqual([]);
});
