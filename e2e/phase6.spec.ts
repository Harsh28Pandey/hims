import { test, expect } from '@playwright/test';

test('Phase 6: Live Dashboard charts, Billing & Payments, and Reports & Analytics render cleanly', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/login');
  await page.getByRole('button', { name: /admin@apollocare\.demo/i }).click();
  await page.waitForURL('**/app/dashboard');
  await expect(page.getByText('14-Day Revenue Trend (₹)')).toBeVisible();
  await expect(page.getByText('Appointments by Department')).toBeVisible();
  await page.screenshot({ path: 'e2e/screenshots/phase6-dashboard.png', fullPage: true });

  await page.getByRole('link', { name: 'Billing & Payments' }).click();
  await page.waitForURL('**/app/billing');
  await expect(page.getByRole('heading', { name: 'Billing & Payments (INR ₹)' })).toBeVisible();
  await expect(page.getByText('INV-HA-').first()).toBeVisible();
  await page.screenshot({ path: 'e2e/screenshots/phase6-billing.png', fullPage: true });

  await page.getByRole('link', { name: 'Reports & Analytics' }).click();
  await page.waitForURL('**/app/reports');
  await expect(page.getByRole('heading', { name: 'Reports & Analytics' })).toBeVisible();
  await expect(page.getByText('Revenue Collected')).toBeVisible();
  await page.screenshot({ path: 'e2e/screenshots/phase6-reports.png', fullPage: true });

  expect(errors).toEqual([]);
});
