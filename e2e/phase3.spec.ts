import { test, expect } from '@playwright/test';

test('Phase 3: Patients, Doctors, Appointments booking and Hospital Setup screens work cleanly', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/login');
  await page.getByRole('button', { name: /Hospital Admin/i }).first().click();
  await page.waitForURL('**/app/dashboard');

  await page.getByRole('link', { name: 'Patients' }).click();
  await page.waitForURL('**/app/patients');
  await expect(page.getByRole('heading', { name: 'Patient Registry' })).toBeVisible();
  await expect(page.getByText('HA-2026-0025')).toBeVisible();
  await page.getByPlaceholder('Search UHID, name, phone, email...').fill('HA-2026-0001');
  await expect(page.getByText('HA-2026-0001')).toBeVisible();
  await page.screenshot({ path: 'e2e/screenshots/phase3-patients.png', fullPage: true });

  await page.getByRole('link', { name: 'View' }).first().click();
  await expect(page.getByText('Emergency Contact')).toBeVisible();

  await page.getByRole('link', { name: 'Doctors & Schedules' }).click();
  await page.waitForURL('**/app/doctors');
  await expect(page.getByText('Dr. Aarav Mehta')).toBeVisible();

  await page.getByRole('link', { name: 'Appointments' }).click();
  await page.waitForURL('**/app/appointments');
  await expect(page.getByRole('heading', { name: 'Appointments' })).toBeVisible();
  await page.screenshot({ path: 'e2e/screenshots/phase3-appointments.png', fullPage: true });

  await page.getByRole('link', { name: 'Hospital Setup' }).click();
  await page.waitForURL('**/app/admin/hospital');
  await expect(page.getByRole('heading', { name: 'Hospital Administration' })).toBeVisible();

  expect(errors).toEqual([]);
});
