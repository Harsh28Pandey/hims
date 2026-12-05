import { test, expect } from '@playwright/test';

async function demoSignIn(page: import('@playwright/test').Page, emailRegex: RegExp, targetUrl: RegExp) {
  await page.goto('/login');
  await page.getByRole('button', { name: emailRegex }).click();
  await page.waitForURL(targetUrl);
}

async function signOut(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name: 'Sign Out' }).click();
  await page.waitForURL('**/login');
}

test.describe('Phase 8: Full Connected Workflows & All-Role Browser Tour', () => {
  test('Workflow 1: Register patient -> Book -> Check-in -> Consult + Rx + Lab -> Lab Result -> Pharmacy FEFO -> Payment -> Patient Portal', async ({
    page
  }) => {
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('pageerror', (err) => errors.push(err.message));

    const uniqueSuffix = Date.now().toString().slice(-5);
    const patEmail = `e2e.patient.${uniqueSuffix}@apollocare.demo`;
    const patPass = 'PatientPass@2026!';
    const patFirst = `E2E${uniqueSuffix}`;
    const patLast = 'WorkflowOne';

    await demoSignIn(page, /receptionist@apollocare\.demo/i, /\/app\/dashboard/);

    await page.getByRole('link', { name: 'Patients' }).click();
    await page.getByRole('button', { name: 'Register Patient' }).click();
    await page.locator('#p-firstName').fill(patFirst);
    await page.locator('#p-lastName').fill(patLast);
    await page.locator('#p-dob').fill('1994-06-15');
    await page.locator('#p-phone').fill(`+91-99000-${uniqueSuffix}`);
    await page.locator('#p-email').fill(patEmail);
    await page.locator('#p-portalPassword').fill(patPass);
    await page.locator('#p-address').fill('22 Healthcare Avenue');
    await page.locator('#p-allergies').fill('None');
    await page.locator('#p-ecName').fill('Guardian One');
    await page.locator('#p-ecPhone').fill('+91-99000-11111');
    await page.locator('#p-ecRel').fill('Spouse');
    await page.getByRole('dialog').getByRole('button', { name: 'Register Patient' }).click();
    await expect(page.getByText(`${patFirst} ${patLast}`).first()).toBeVisible();

    await page.getByRole('link', { name: 'Appointments' }).click();
    await page.getByRole('button', { name: 'Book Appointment' }).click();
    const patientSelect = page.locator('#appt-patient');
    const optionValue = await patientSelect
      .locator('option', { hasText: `${patFirst} ${patLast}` })
      .getAttribute('value');
    await patientSelect.selectOption(optionValue!);

    const doctorSelect = page.locator('#appt-doctor');
    const docOption = await doctorSelect.locator('option', { hasText: 'Dr. Aarav Mehta' }).getAttribute('value');
    await doctorSelect.selectOption(docOption!);

    const tomorrow = new Date(Date.now() + 86400000);
    if (tomorrow.getUTCDay() === 0) tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    const apptDateStr = tomorrow.toISOString().slice(0, 10);
    await page.locator('#appt-date').fill(apptDateStr);

    const enabledSlot = page.locator('button:not([disabled])').filter({ hasText: /^\d{2}:\d{2}$/ }).last();
    await expect(enabledSlot).toBeVisible();
    await enabledSlot.click();
    await page.locator('#appt-reason').fill('E2E Workflow Check');
    await page.getByRole('button', { name: 'Confirm Booking' }).click();
    await expect(page.getByText(`${patFirst} ${patLast}`).first()).toBeVisible();

    const apptRow = page.locator('tr', { hasText: `${patFirst} ${patLast}` }).first();
    await apptRow.getByRole('button', { name: 'Check In' }).click();
    await expect(apptRow.getByText(/OPD Token #/)).toBeVisible();
    await signOut(page);

    await demoSignIn(page, /doctor@apollocare\.demo/i, /\/app\/dashboard/);
    await page.getByRole('link', { name: 'OPD Queue' }).click();
    await page.getByPlaceholder('Search UHID, patient, doctor, diagnosis...').fill(patLast);
    const opdRow = page.locator('tr', { hasText: `${patFirst} ${patLast}` }).first();
    await expect(opdRow).toBeVisible();
    await opdRow.getByRole('button', { name: 'Start' }).click();
    await expect(opdRow.getByText('IN CONSULTATION')).toBeVisible();
    await opdRow.getByRole('button', { name: 'Consult' }).click();

    const dialog = page.getByRole('dialog');
    await dialog.locator('textarea').nth(0).fill('Mild fever and headache');
    await dialog.locator('textarea').nth(1).fill('Acute viral pharyngitis');
    const rxSelect = dialog.locator('select').first();
    const medOpt = await rxSelect.locator('option', { hasText: 'Dolo-500' }).getAttribute('value');
    await rxSelect.selectOption(medOpt!);
    await dialog.locator('label', { hasText: 'Fasting Blood Glucose' }).locator('input').check();
    await dialog.getByRole('button', { name: 'Complete Consultation' }).click();
    await expect(opdRow.getByText('COMPLETED')).toBeVisible();
    await signOut(page);

    await demoSignIn(page, /labtech@apollocare\.demo/i, /\/app\/dashboard/);
    await page.getByRole('link', { name: 'Laboratory' }).click();
    await page.getByPlaceholder('Search order #, patient, UHID...').fill(patLast);
    const labRow = page.locator('tr', { hasText: `${patFirst} ${patLast}` }).first();
    await expect(labRow).toBeVisible();
    await labRow.getByRole('button', { name: 'Collect Sample' }).click();
    await expect(labRow.getByText('SAMPLE COLLECTED')).toBeVisible();
    await labRow.getByRole('button', { name: 'Process' }).click();
    await expect(labRow.getByText('PROCESSING')).toBeVisible();
    await labRow.getByRole('button', { name: 'Enter Results' }).click();
    await page.getByRole('dialog').locator('input').first().fill('148');
    await page.getByRole('button', { name: 'Verify & Publish Report' }).click();
    await expect(labRow.getByText('COMPLETED')).toBeVisible();
    await signOut(page);

    await demoSignIn(page, /pharmacist@apollocare\.demo/i, /\/app\/dashboard/);
    await page.getByRole('link', { name: 'Pharmacy' }).click();
    await page.getByRole('button', { name: 'Prescriptions Queue' }).click();
    const rxCard = page.locator('div.rounded-2xl', { hasText: `${patFirst} ${patLast}` }).first();
    await expect(rxCard).toBeVisible();
    await rxCard.getByRole('button', { name: 'Dispense (FEFO) & Bill' }).click();
    await expect(rxCard.getByText('DISPENSED')).toBeVisible();
    await signOut(page);

    await demoSignIn(page, /accountant@apollocare\.demo/i, /\/app\/dashboard/);
    await page.getByRole('link', { name: 'Billing & Payments' }).click();
    await page.getByPlaceholder('Search invoice #, patient UHID, name...').fill(patLast);
    const invRow = page.locator('tr', { hasText: `${patFirst} ${patLast}` }).first();
    await expect(invRow).toBeVisible();
    await invRow.getByRole('button', { name: /Collect \/ View/i }).click();
    await page.getByRole('dialog').locator('select').selectOption('UPI_DEMO');
    await page.getByRole('button', { name: 'Record Payment' }).click();
    await expect(page.getByRole('dialog').getByText('PAID', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Close modal' }).click();
    await signOut(page);

    await page.locator('#email').fill(patEmail);
    await page.locator('#password').fill(patPass);
    await page.getByRole('button', { name: 'Sign In', exact: true }).click();
    await page.waitForURL('**/app/portal');
    await expect(page.getByText(`${patFirst} ${patLast}`).first()).toBeVisible();
    await page.getByRole('button', { name: /Appointments/i }).click();
    await expect(page.getByText('Dr. Aarav Mehta').first()).toBeVisible();
    await page.getByRole('button', { name: /Prescriptions/i }).click();
    await expect(page.getByText('Dolo-500').first()).toBeVisible();
    await page.getByRole('button', { name: /Lab Reports/i }).click();
    await expect(page.getByText('148 mg/dL').first()).toBeVisible();
    await page.getByRole('button', { name: /Bills & Receipts/i }).click();
    await expect(page.getByText('PAID').first()).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('Workflow 2: Admit patient -> Assign bed -> Record note -> Add charge -> Discharge -> Bed becomes AVAILABLE', async ({
    page
  }) => {
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('pageerror', (err) => errors.push(err.message));

    await demoSignIn(page, /receptionist@apollocare\.demo/i, /\/app\/dashboard/);
    await page.getByRole('link', { name: 'IPD & Beds' }).click();
    await expect(page.getByText('General Medicine Ward')).toBeVisible();

    await page.getByRole('button', { name: 'Admit Patient' }).click();
    const admitModal = page.getByRole('dialog');
    const patSelect = admitModal.locator('select').nth(0);
    const patOpt = await patSelect.locator('option', { hasText: 'HA-2026-0002' }).getAttribute('value');
    await patSelect.selectOption(patOpt!);

    const docSelect = admitModal.locator('select').nth(1);
    const docOpt = await docSelect.locator('option', { hasText: 'Dr. Aarav Mehta' }).getAttribute('value');
    await docSelect.selectOption(docOpt!);

    const bedSelect = admitModal.locator('select').nth(2);
    const bedLabel = await bedSelect.locator('option').nth(1).textContent();
    const bedCode = bedLabel!.split('·')[2].split('(')[0].trim();
    const bedOpt = await bedSelect.locator('option').nth(1).getAttribute('value');
    await bedSelect.selectOption(bedOpt!);

    await admitModal.locator('input').nth(0).fill('Observation & Monitoring');
    await admitModal.locator('input').nth(1).fill('Acute gastritis');
    await admitModal.getByRole('button', { name: 'Confirm Admission' }).click();

    const bedCard = page.locator('div.rounded-xl', { hasText: bedCode }).first();
    await expect(bedCard.getByText('OCCUPIED')).toBeVisible();
    await signOut(page);

    await demoSignIn(page, /doctor@apollocare\.demo/i, /\/app\/dashboard/);
    await page.getByRole('link', { name: 'IPD & Beds' }).click();
    await page.locator('div.rounded-xl', { hasText: bedCode }).first().click();

    const chartModal = page.getByRole('dialog');
    await chartModal.locator('textarea').fill('Patient vitals stable during morning round.');
    await chartModal.getByRole('button', { name: 'Save Note' }).click();
    await expect(chartModal.getByText('Patient vitals stable during morning round.')).toBeVisible();

    await chartModal.getByPlaceholder('IPD Charge').fill('ECG Monitoring');
    await chartModal.getByPlaceholder('₹').fill('650');
    await chartModal.getByRole('button', { name: 'Bill' }).click();

    await chartModal.getByRole('button', { name: /Discharge Patient/i }).click();
    await chartModal.getByPlaceholder(/Discharge summary/i).fill('Recovered cleanly, vitals normal.');
    await chartModal.getByRole('button', { name: 'Confirm Discharge' }).click();
    await expect(chartModal.getByText('DISCHARGED')).toBeVisible();
    await page.getByRole('button', { name: 'Close modal' }).click();

    await expect(page.locator('div.rounded-xl', { hasText: bedCode }).first().getByText('AVAILABLE')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('All 10 Roles Navigation Tour: every role logs in and visits every menu item without errors', async ({
    page
  }) => {
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('pageerror', (err) => errors.push(err.message));

    const roleChecks: { emailRegex: RegExp; url: RegExp }[] = [
      { emailRegex: /superadmin@hims\.demo/i, url: /\/app\/super-admin/ },
      { emailRegex: /admin@apollocare\.demo/i, url: /\/app\/dashboard/ },
      { emailRegex: /doctor@apollocare\.demo/i, url: /\/app\/dashboard/ },
      { emailRegex: /receptionist@apollocare\.demo/i, url: /\/app\/dashboard/ },
      { emailRegex: /nurse@apollocare\.demo/i, url: /\/app\/dashboard/ },
      { emailRegex: /labtech@apollocare\.demo/i, url: /\/app\/dashboard/ },
      { emailRegex: /pharmacist@apollocare\.demo/i, url: /\/app\/dashboard/ },
      { emailRegex: /accountant@apollocare\.demo/i, url: /\/app\/dashboard/ },
      { emailRegex: /inventory@apollocare\.demo/i, url: /\/app\/dashboard/ },
      { emailRegex: /patient@apollocare\.demo/i, url: /\/app\/portal/ }
    ];

    for (const check of roleChecks) {
      await demoSignIn(page, check.emailRegex, check.url);
      const navLinks = page.locator('aside nav a');
      await expect(navLinks.first()).toBeVisible();
      const count = await navLinks.count();
      expect(count).toBeGreaterThan(0);

      for (let i = 0; i < count; i++) {
        await navLinks.nth(i).click();
        await expect(page.locator('main h1').first()).toBeVisible();
      }
      await signOut(page);
    }

    expect(errors).toEqual([]);
  });
});
