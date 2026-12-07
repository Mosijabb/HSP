import { expect, test } from '@playwright/test';

// Browsers without WebGL (hardware acceleration off, blocklisted GPU) cannot run Plotly's
// 3-D scenes. The Hansen space must still be drawn, by the SVG renderer.
test.use({ launchOptions: { args: ['--disable-webgl', '--disable-3d-apis'] } });

test('3-D Hansen space renders without WebGL', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto('/');
  const card = page.locator('section[aria-label="Hansen space (3-D)"]');
  const scene = card.getByRole('img', { name: /drawn without WebGL/ });
  await expect(scene).toBeVisible();
  // 180 solvents are drawn as points, plus the sphere outline
  await expect(scene.locator('g.cursor-pointer')).toHaveCount(180);
  await expect(card).toContainText(/\(R0 7\.50\)/);

  // rotating with the keyboard redraws without errors
  await scene.focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowUp');
  await expect(scene).toBeVisible();
  expect(errors).toEqual([]);
});
