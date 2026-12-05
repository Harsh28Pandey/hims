export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'HIMS API',
    version: '1.0.0',
    description: 'Multi-tenant Hospital Information Management System REST API'
  },
  servers: [{ url: '/api/v1' }],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT'
      }
    }
  },
  paths: {
    '/health': {
      get: { summary: 'Database connectivity and API health check', responses: { '200': { description: 'Healthy' }, '503': { description: 'Database unavailable' } } }
    },
    '/meta': {
      get: { summary: 'Public API metadata', responses: { '200': { description: 'Metadata response' } } }
    },
    '/auth/csrf': {
      get: { summary: 'Issue CSRF cookie and token', responses: { '200': { description: 'CSRF token' } } }
    },
    '/auth/login': {
      post: { summary: 'Authenticate user and issue JWT + rotating refresh cookie', responses: { '200': { description: 'Authenticated' } } }
    },
    '/auth/demo-login': {
      post: { summary: 'One-click demo login (only active when DEMO_MODE=true)', responses: { '200': { description: 'Authenticated' } } }
    },
    '/auth/refresh': {
      post: { summary: 'Rotate refresh token and issue fresh access token', responses: { '200': { description: 'Refreshed' } } }
    },
    '/auth/logout': {
      post: { summary: 'Revoke refresh token family and clear cookies', responses: { '200': { description: 'Logged out' } } }
    },
    '/auth/me': {
      get: { security: [{ bearerAuth: [] }], summary: 'Get authenticated profile', responses: { '200': { description: 'Current user' } } }
    },
    '/super-admin/stats': {
      get: { security: [{ bearerAuth: [] }], summary: 'Platform aggregate statistics', responses: { '200': { description: 'Platform stats' } } }
    },
    '/super-admin/hospitals': {
      get: { security: [{ bearerAuth: [] }], summary: 'List hospitals', responses: { '200': { description: 'Hospital list' } } },
      post: { security: [{ bearerAuth: [] }], summary: 'Create hospital with initial admin', responses: { '201': { description: 'Hospital created' } } }
    },
    '/super-admin/hospitals/{id}/status': {
      patch: { security: [{ bearerAuth: [] }], summary: 'Activate or suspend hospital', responses: { '200': { description: 'Updated status' } } }
    },
    '/hospital/profile': {
      get: { security: [{ bearerAuth: [] }], summary: 'Get authenticated hospital profile', responses: { '200': { description: 'Hospital profile' } } }
    },
    '/hospital/departments': {
      get: { security: [{ bearerAuth: [] }], summary: 'List departments', responses: { '200': { description: 'Departments' } } },
      post: { security: [{ bearerAuth: [] }], summary: 'Create department', responses: { '201': { description: 'Department created' } } }
    },
    '/doctors': {
      get: { security: [{ bearerAuth: [] }], summary: 'List doctors and schedules', responses: { '200': { description: 'Doctor list' } } },
      post: { security: [{ bearerAuth: [] }], summary: 'Create doctor & schedule', responses: { '201': { description: 'Doctor created' } } }
    },
    '/doctors/{id}/available-slots': {
      get: { security: [{ bearerAuth: [] }], summary: 'Get available appointment slots for date', responses: { '200': { description: 'Slots list' } } }
    },
    '/patients': {
      get: { security: [{ bearerAuth: [] }], summary: 'Search and list patients', responses: { '200': { description: 'Patient list' } } },
      post: { security: [{ bearerAuth: [] }], summary: 'Register patient with auto UHID', responses: { '201': { description: 'Patient registered' } } }
    },
    '/patients/me/portal': {
      get: { security: [{ bearerAuth: [] }], summary: 'Patient self-service portal data', responses: { '200': { description: 'Portal payload' } } }
    },
    '/appointments': {
      get: { security: [{ bearerAuth: [] }], summary: 'List appointments', responses: { '200': { description: 'Appointment list' } } },
      post: { security: [{ bearerAuth: [] }], summary: 'Book appointment slot', responses: { '201': { description: 'Booked' } } }
    },
    '/appointments/{id}/check-in': {
      post: { security: [{ bearerAuth: [] }], summary: 'Check in appointment and create OPD token', responses: { '200': { description: 'Checked in' } } }
    },
    '/opd': {
      get: { security: [{ bearerAuth: [] }], summary: 'List OPD token queue', responses: { '200': { description: 'OPD visits' } } },
      post: { security: [{ bearerAuth: [] }], summary: 'Create walk-in OPD token', responses: { '201': { description: 'Token issued' } } }
    },
    '/opd/{id}/complete': {
      post: { security: [{ bearerAuth: [] }], summary: 'Complete consultation with Rx and lab orders', responses: { '200': { description: 'Completed' } } }
    },
    '/opd/{id}/prescription-pdf': {
      get: { security: [{ bearerAuth: [] }], summary: 'Download authorized prescription PDF', responses: { '200': { description: 'PDF stream' } } }
    },
    '/ipd/bed-map': {
      get: { security: [{ bearerAuth: [] }], summary: 'Live ward/room/bed occupancy map', responses: { '200': { description: 'Bed map' } } }
    },
    '/ipd/admissions': {
      get: { security: [{ bearerAuth: [] }], summary: 'List IPD admissions', responses: { '200': { description: 'Admissions' } } },
      post: { security: [{ bearerAuth: [] }], summary: 'Admit patient and lock bed atomically', responses: { '201': { description: 'Admitted' } } }
    },
    '/ipd/admissions/{id}/discharge': {
      post: { security: [{ bearerAuth: [] }], summary: 'Discharge patient, release bed, and bill bed days', responses: { '200': { description: 'Discharged' } } }
    },
    '/lab/orders': {
      get: { security: [{ bearerAuth: [] }], summary: 'List lab orders', responses: { '200': { description: 'Lab orders' } } },
      post: { security: [{ bearerAuth: [] }], summary: 'Create lab order', responses: { '201': { description: 'Order created' } } }
    },
    '/lab/orders/{id}/results': {
      post: { security: [{ bearerAuth: [] }], summary: 'Record lab results with abnormal flags', responses: { '200': { description: 'Completed' } } }
    },
    '/lab/orders/{id}/report-pdf': {
      get: { security: [{ bearerAuth: [] }], summary: 'Download authorized lab report PDF', responses: { '200': { description: 'PDF stream' } } }
    },
    '/pharmacy/medicines': {
      get: { security: [{ bearerAuth: [] }], summary: 'List medicines with batch stock & expiry', responses: { '200': { description: 'Medicines' } } }
    },
    '/pharmacy/dispense': {
      post: { security: [{ bearerAuth: [] }], summary: 'Dispense medicines (FEFO) and add charges to bill', responses: { '201': { description: 'Dispensed' } } }
    },
    '/inventory/items': {
      get: { security: [{ bearerAuth: [] }], summary: 'List non-medicine store inventory', responses: { '200': { description: 'Items' } } }
    },
    '/inventory/transactions': {
      post: { security: [{ bearerAuth: [] }], summary: 'Record purchase or department issue', responses: { '201': { description: 'Transaction recorded' } } }
    },
    '/billing/invoices': {
      get: { security: [{ bearerAuth: [] }], summary: 'List invoices', responses: { '200': { description: 'Invoices' } } },
      post: { security: [{ bearerAuth: [] }], summary: 'Create itemized INR Decimal invoice', responses: { '201': { description: 'Invoice created' } } }
    },
    '/billing/invoices/{id}/payments': {
      post: { security: [{ bearerAuth: [] }], summary: 'Record Cash / UPI (Demo) / Card (Demo) payment', responses: { '201': { description: 'Payment recorded' } } }
    },
    '/billing/invoices/{id}/pdf': {
      get: { security: [{ bearerAuth: [] }], summary: 'Download authorized tax invoice & receipt PDF', responses: { '200': { description: 'PDF stream' } } }
    },
    '/dashboard/metrics': {
      get: { security: [{ bearerAuth: [] }], summary: 'Role-specific live dashboard KPIs and charts', responses: { '200': { description: 'Metrics' } } }
    },
    '/reports/analytics': {
      get: { security: [{ bearerAuth: [] }], summary: 'Date-range analytics across all hospital modules', responses: { '200': { description: 'Analytics' } } }
    },
    '/reports/export/csv': {
      get: { security: [{ bearerAuth: [] }], summary: 'Export analytics as CSV', responses: { '200': { description: 'CSV download' } } }
    },
    '/reports/export/pdf': {
      get: { security: [{ bearerAuth: [] }], summary: 'Export analytics summary as PDF', responses: { '200': { description: 'PDF stream' } } }
    },
    '/cron/cleanup': {
      get: { summary: 'Daily database token and rate-limit cleanup protected by CRON_SECRET', responses: { '200': { description: 'Cleanup summary' }, '401': { description: 'Unauthorized' } } }
    }
  }
};

export function renderOpenApiDocsHtml(): string {
  const entries = Object.entries(openApiSpec.paths)
    .map(([routePath, methods]) => {
      const methodBadges = Object.entries(methods as Record<string, { summary?: string }>)
        .map(
          ([method, meta]) =>
            `<div style="display:flex;align-items:center;gap:10px;padding:10px 12px;border-bottom:1px solid #e2e8f0;"><span style="font-weight:700;font-size:11px;text-transform:uppercase;padding:3px 8px;border-radius:6px;background:#0284c7;color:#fff;min-width:56px;text-align:center;">${method}</span><code style="font-size:13px;color:#0f172a;font-weight:600;">/api/v1${routePath}</code><span style="font-size:13px;color:#475569;margin-left:auto;">${meta.summary || ''}</span></div>`
        )
        .join('');
      return methodBadges;
    })
    .join('');

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>HIMS API - Swagger UI</title>
  </head>
  <body style="margin:0;font-family:system-ui,-apple-system,sans-serif;background:#f8fafc;color:#0f172a;">
    <header style="background:#0369a1;color:#fff;padding:20px 24px;">
      <div style="max-width:960px;margin:0 auto;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;">
        <div>
          <h1 style="margin:0;font-size:22px;">HIMS API</h1>
          <p style="margin:4px 0 0;font-size:13px;color:#bae6fd;">Swagger UI OpenAPI 3.0.3 Reference (v${openApiSpec.info.version})</p>
        </div>
        <a href="/api/docs/openapi.json" style="background:#fff;color:#0369a1;text-decoration:none;padding:8px 14px;border-radius:8px;font-size:13px;font-weight:600;">OpenAPI JSON</a>
      </div>
    </header>
    <main style="max-width:960px;margin:24px auto;padding:0 16px;">
      <div style="background:#fff;border:1px solid #cbd5e1;border-radius:12px;overflow:hidden;">
        ${entries}
      </div>
    </main>
  </body>
</html>`;
}
