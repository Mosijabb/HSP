import { expect, test, type Locator, type Page } from '@playwright/test';

// The 3-D Hansen space is drawn as SVG, so it must work without WebGL (hardware
// acceleration off, blocklisted GPU, locked-down profiles).
test.use({ launchOptions: { args: ['--disable-webgl', '--disable-3d-apis'] } });

/** Moves the pointer over the scene until a solvent's tooltip shows; returns its name. */
async function hoverSomePoint(page: Page, scene: Locator): Promise<string> {
  const box = (await scene.boundingBox())!;
  const tip = page.getByTestId('scene-tooltip');
  for (let y = 0.35; y <= 0.75; y += 0.05) {
    for (let x = 0.3; x <= 0.7; x += 0.02) {
      await page.mouse.move(box.x + box.width * x, box.y + box.height * y);
      if (await tip.isVisible()) return (await tip.locator('p').first().textContent()) ?? '';
    }
  }
  throw new Error('no point found under the pointer');
}

test('3-D Hansen space: renders without WebGL, rotates, frames, selects, exports', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto('/');
  const card = page.locator('section[aria-label="Hansen space (3-D)"]');
  const scene = card.getByRole('img', { name: /Three-dimensional Hansen space/ });
  await expect(scene).toBeVisible();
  await expect(card).toContainText('Manual sphere (R0 7.50)');
  await expect(card).toContainText('2δD (MPa½)');

  // the default framing keeps a few far solvents (e.g. water) out; "Show all" brings them in
  await expect(scene).toHaveAttribute('aria-label', /Hansen space: 1[0-7]\d solvents/);
  await card.getByRole('button', { name: 'Show all' }).click();
  await expect(scene).toHaveAttribute('aria-label', /Hansen space: 180 solvents/);
  await card.getByRole('button', { name: 'Focus on sphere' }).click();

  // straight views and keyboard rotation
  await card.getByRole('button', { name: 'δD·δP' }).click();
  await expect(card.getByRole('button', { name: 'δD·δP' })).toHaveAttribute('aria-pressed', 'true');
  await scene.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(card.getByRole('button', { name: '3-D' })).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('1');
  await expect(card.getByRole('button', { name: '3-D' })).toHaveAttribute('aria-pressed', 'true');

  // hover shows a tooltip; a click selects the solvent in the inspector
  await page.waitForTimeout(800); // let the view settle
  const name = await hoverSomePoint(page, scene);
  await page.mouse.down();
  await page.mouse.up();
  await expect(page.getByRole('complementary').getByText(name).first()).toBeVisible();

  // drag rotation
  const box = (await scene.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2 + 30, { steps: 8 });
  await page.mouse.up();
  await expect(scene).toBeVisible();

  // vector export
  const download = page.waitForEvent('download');
  await card.getByRole('button', { name: 'Export SVG' }).click();
  expect((await download).suggestedFilename()).toMatch(/^hansen3d_.*\.svg$/);

  expect(errors).toEqual([]);
});

test('quad view: three linked planes beside the 3-D scene', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');

  const card = page.locator('section[aria-label="Hansen space (3-D)"]');
  await expect(card.getByRole('img', { name: /Three-dimensional Hansen space/ })).toBeVisible();
  for (const label of ['δP × δH', '2δD × δH', '2δD × δP']) {
    await expect(
      page.locator(`section[aria-label="${label} plane"]`).getByRole('img', { name: /projection/ }),
    ).toBeVisible();
  }

  // "face this wall" turns the 3-D camera onto the matching plane
  const ph = page.locator('section[aria-label="δP × δH plane"]');
  await ph.hover();
  await ph.getByRole('button', { name: /Face the δP × δH wall/ }).click();
  await expect(card.getByRole('button', { name: 'δP·δH' })).toHaveAttribute('aria-pressed', 'true');

  // picking a solvent in the list shows its details
  await page.getByRole('button', { name: /^Pyridine, RED/ }).click();
  await expect(
    page.getByRole('complementary', { name: 'Solvent details' }).getByText('Pyridine').first(),
  ).toBeVisible();

  expect(errors).toEqual([]);
});
