import { test, expect } from '@playwright/test';

test('Phase 4: OPD Queue and IPD Bed Map render cleanly with live data', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/login');
  await page.getByRole('button', { name: /doctor@apollocare\.demo/i }).click();
  await page.waitForURL('**/app/dashboard');

  await page.getByRole('link', { name: 'OPD Queue' }).click();
  await page.waitForURL('**/app/opd');
  await expect(page.getByRole('heading', { name: 'OPD Queue & Consultations' })).toBeVisible();
  await page.screenshot({ path: 'e2e/screenshots/phase4-opd.png', fullPage: true });

  await page.getByRole('link', { name: 'IPD & Beds' }).click();
  await page.waitForURL('**/app/ipd');
  await expect(page.getByRole('heading', { name: 'IPD & Bed Management' })).toBeVisible();
  await expect(page.getByText('General Medicine Ward')).toBeVisible();
  await page.screenshot({ path: 'e2e/screenshots/phase4-ipd-bedmap.png', fullPage: true });

  expect(errors).toEqual([]);
});
