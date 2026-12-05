import { test, expect } from '@playwright/test';

test('Phase 2: Super Admin login, hospital management UI, and demo role login work cleanly', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/login');
  await expect(page.getByText('Demo application - do not enter real patient data')).toBeVisible();
  await expect(page.getByText('One-Click Demo Access')).toBeVisible();

  await page.getByRole('button', { name: /Super Admin/i }).click();
  await page.waitForURL('**/app/super-admin');
  await expect(page.getByRole('heading', { name: 'Platform Overview' })).toBeVisible();
  await expect(page.getByText('Total Hospitals')).toBeVisible();
  await page.screenshot({ path: 'e2e/screenshots/phase2-super-admin.png', fullPage: true });

  await page.getByRole('link', { name: 'Hospitals & Admins' }).click();
  await page.waitForURL('**/app/super-admin/hospitals');
  await expect(page.getByText('Apollo Care Metro Hospital')).toBeVisible();
  await expect(page.getByText('Sunrise Multispeciality Hospital')).toBeVisible();
  await page.screenshot({ path: 'e2e/screenshots/phase2-hospitals.png', fullPage: true });

  await page.getByRole('link', { name: 'Platform Audit Logs' }).click();
  await page.waitForURL('**/app/super-admin/audit');
  await expect(page.getByText('LOGIN_SUCCESS').first()).toBeVisible();

  await page.getByRole('button', { name: 'Sign Out' }).click();
  await page.waitForURL('**/login');

  await page.getByRole('button', { name: /Hospital Admin/i }).first().click();
  await page.waitForURL('**/app/dashboard');
  await expect(page.getByText('Apollo Care Metro Hospital — Live Operations Dashboard')).toBeVisible();
  await page.screenshot({ path: 'e2e/screenshots/phase2-hospital-dashboard.png', fullPage: true });

  expect(errors).toEqual([]);
});
