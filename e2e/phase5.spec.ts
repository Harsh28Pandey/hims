import { test, expect } from '@playwright/test';

test('Phase 5: Laboratory, Pharmacy, and Inventory screens render and work cleanly', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/login');
  await page.getByRole('button', { name: /admin@apollocare\.demo/i }).click();
  await page.waitForURL('**/app/dashboard');

  await page.getByRole('link', { name: 'Laboratory' }).click();
  await page.waitForURL('**/app/lab');
  await expect(page.getByRole('heading', { name: 'Diagnostic Laboratory' })).toBeVisible();
  await expect(page.getByText('LAB-HA-0001')).toBeVisible();
  await page.screenshot({ path: 'e2e/screenshots/phase5-lab.png', fullPage: true });

  await page.getByRole('link', { name: 'Pharmacy' }).click();
  await page.waitForURL('**/app/pharmacy');
  await expect(page.getByRole('heading', { name: 'Pharmacy & Dispensing (FEFO)' })).toBeVisible();
  await expect(page.getByText('Dolo-500 Tablet')).toBeVisible();
  await page.screenshot({ path: 'e2e/screenshots/phase5-pharmacy.png', fullPage: true });

  await page.getByRole('link', { name: 'Inventory' }).click();
  await page.waitForURL('**/app/inventory');
  await expect(page.getByRole('heading', { name: 'Hospital Inventory & Store' })).toBeVisible();
  await expect(page.getByText('Sterile Surgical Gloves')).toBeVisible();
  await page.screenshot({ path: 'e2e/screenshots/phase5-inventory.png', fullPage: true });

  expect(errors).toEqual([]);
});
