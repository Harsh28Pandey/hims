import { test, expect } from '@playwright/test';

test('Phase 1 health endpoint, Swagger docs, and landing shell render cleanly', async ({ page, request }) => {
  const consoleErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => {
    consoleErrors.push(err.message);
  });

  const healthRes = await request.get('http://localhost:5173/api/v1/health');
  expect(healthRes.status()).toBe(200);
  const healthJson = await healthRes.json();
  expect(healthJson.data.status).toBe('ok');
  expect(healthJson.data.database).toBe('connected');

  const directHealthRes = await request.get('http://localhost:5000/api/v1/health');
  expect(directHealthRes.status()).toBe(200);

  await page.goto('/');
  await expect(page.getByText('Demo application - do not enter real patient data')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Complete Digital Solution for Modern Hospitals' })).toBeVisible();

  await page.goto('http://localhost:5000/api/docs/');
  await expect(page.getByText('HIMS API')).toBeVisible();
  expect(consoleErrors).toEqual([]);
});
