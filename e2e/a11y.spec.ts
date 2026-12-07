import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

for (const route of ['explore', 'fit', 'optimize', 'library', 'projects', 'about']) {
  test(`no WCAG 2 A/AA violations on #/${route}`, async ({ page }) => {
    await page.goto(`/#/${route}`);
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(800);
    const res = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa'])
      .exclude('.js-plotly-plot')
      .analyze();
    expect(res.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
}
