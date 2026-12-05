import { test, expect } from '@playwright/test';

test('Phase 7: Public Landing Page (desktop & mobile) and Patient Portal work cleanly', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/');
  await expect(page.getByText('Demo application - do not enter real patient data')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Complete Digital Solution for Modern Hospitals' })).toBeVisible();
  await expect(page.getByText('Project Overview & Key Objectives')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'System Architecture' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Core Modules' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Development Pipeline' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Security & Isolation' })).toBeVisible();

  await page.screenshot({ path: 'e2e/screenshots/phase7-landing-desktop.png', fullPage: true });

  await page.setViewportSize({ width: 375, height: 812 });
  const hasOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 2
  );
  expect(hasOverflow).toBe(false);
  await page.screenshot({ path: 'e2e/screenshots/phase7-landing-mobile.png' });

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole('link', { name: 'Login', exact: true }).click();
  await page.waitForURL('**/login');

  await page.getByRole('button', { name: /patient@apollocare\.demo/i }).click();
  await page.waitForURL('**/app/portal');
  await expect(page.getByText('Patient Health Portal')).toBeVisible();
  await page.reload();
  await page.waitForURL('**/app/portal');
  await expect(page.getByText('Patient Health Portal')).toBeVisible();
  await page.getByRole('button', { name: /Prescriptions/i }).click();
  await page.getByRole('button', { name: /Lab Reports/i }).click();
  await page.getByRole('button', { name: /Bills & Receipts/i }).click();
  await page.screenshot({ path: 'e2e/screenshots/phase7-patient-portal.png', fullPage: true });

  expect(errors).toEqual([]);
});
