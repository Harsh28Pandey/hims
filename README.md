# HIMS — Complete Digital Solution for Modern Hospitals

Multi-tenant Hospital Information Management System (HIMS) built with React, Vite, TypeScript, Tailwind CSS, TanStack Query, React Hook Form, Zod, Recharts, Node.js, Express, Prisma ORM, and PostgreSQL. Supports both localhost (native or Docker) and two-project Vercel serverless deployment.

## Key Engineering & Architectural Decisions

- **Central Multi-Tenant Isolation**: Every tenant-owned table stores `hospital_id`. A central Prisma client extension (`server/src/lib/tenantDb.ts`) automatically scopes reads, updates, and deletes to `req.auth.hospitalId` derived exclusively from the verified JWT/user session—never from request bodies or query strings. Foreign key links are validated to belong to the same hospital before every write.
- **Role-Based Access Control (RBAC) & Suspension Enforcement**: Enforced on every API endpoint via `requireRoles(...)` and ownership checks (`PATIENT` limited to own records; `SUPER_ADMIN` blocked from all clinical/patient endpoints). Suspending a hospital immediately revokes refresh tokens and blocks active access tokens.
- **Database Integrity Guarantees**:
  - **No Double Booking**: Enforced by hospital-scoped unique `active_slot_key` plus a PostgreSQL partial unique index excluding `CANCELLED` appointments so cancelled slots reopen automatically.
  - **Bed Exclusivity**: Enforced by unique `active_bed_id` on active IPD admissions combined with PostgreSQL transactions locking available beds.
  - **Currency Precision**: All monetary values (`INR ₹`) use `DECIMAL(12, 2)` / `DECIMAL(10, 2)` and exact Prisma `Decimal` arithmetic rather than floating-point math.
  - **FEFO Pharmacy Control**: Dispensing runs inside transactions ordering valid non-expired batches by earliest expiry date first while blocking expired or insufficient stock.
- **Auth & Security**: Short-lived JWT access tokens kept in memory paired with rotating opaque refresh tokens stored as SHA-256 hashes in `httpOnly` cookies (`hims_refresh`), token-family reuse detection, double-submit CSRF protection, Helmet headers, strict CORS, Zod validation, daily `CRON_SECRET`-protected cleanup, and persistent audit logs.
- **Rate Limiting & Sessions**: Login rate limiting stores counters cleanly in PostgreSQL (`rate_limit_buckets`) rather than memory, alongside PostgreSQL-backed rotating `httpOnly` refresh tokens (`refresh_tokens`).
- **Live Sync Without WebSockets**: OPD queue, IPD bed map, and live hospital dashboards auto-refresh every 10 seconds via TanStack Query polling (`refetchInterval: 10000`) so the stack runs reliably on both localhost and stateless Vercel Functions.
- **Same-Origin API Proxy**: The frontend calls relative `/api/v1`. Locally Vite proxies `/api` to `http://localhost:5000`; on Vercel `client/vercel.json` rewrites `/api/:path*` to the `server` Vercel project so auth cookies remain first-party.
- **Payments Disclaimer**: Supports `Cash`, plus simulated `UPI (Demo)` and `Card (Demo)` payment methods clearly labelled as Demo—no external payment gateway is connected.

## Demo Credentials

When `DEMO_MODE=true`, seeded demo accounts use the password configured in `DEMO_USER_PASSWORD` (in `.env.example`: `DemoPass@2026!`). One-click demo login buttons appear only when `DEMO_MODE=true`.

- **Super Admin**: `superadmin@hims.demo`

### Hospital A (`HOSP-A` — Apollo Care Metro Hospital)
- Hospital Admin: `admin@apollocare.demo`
- Doctors: `doctor@apollocare.demo`, `doctor2@apollocare.demo`, `doctor3@apollocare.demo`, `doctor4@apollocare.demo`
- Receptionist: `receptionist@apollocare.demo`
- Nurse: `nurse@apollocare.demo`
- Lab Tech: `labtech@apollocare.demo`
- Pharmacist: `pharmacist@apollocare.demo`
- Accountant: `accountant@apollocare.demo`
- Inventory Manager: `inventory@apollocare.demo`
- Patient Portal: `patient@apollocare.demo`

### Hospital B (`HOSP-B` — Sunrise Multispeciality Hospital)
- Hospital Admin: `admin@sunrisemed.demo`
- Doctors: `doctor@sunrisemed.demo`, `doctor2@sunrisemed.demo`, `doctor3@sunrisemed.demo`, `doctor4@sunrisemed.demo`
- Receptionist: `receptionist@sunrisemed.demo`
- Nurse: `nurse@sunrisemed.demo`
- Lab Tech: `labtech@sunrisemed.demo`
- Pharmacist: `pharmacist@sunrisemed.demo`
- Accountant: `accountant@sunrisemed.demo`
- Inventory Manager: `inventory@sunrisemed.demo`
- Patient Portal: `patient@sunrisemed.demo`

## Localhost Quick Start (Docker — Single Command)

From a fresh clone:

```bash
docker compose up --build
```

- Web Application: `http://localhost:5173` (calls `/api/v1` via Vite proxy)
- API Direct Health Check: `http://localhost:5000/api/v1/health` (and `/api/health`)
- Swagger / OpenAPI Reference: `http://localhost:5000/api/docs`

## Running Without Docker (Windows, macOS, Linux)

### Prerequisites
- Node.js 22 LTS (or current LTS)
- PostgreSQL 16 running locally

### 1. Environment Setup

- **macOS / Linux**:
  ```bash
  cp .env.example .env
  ```
- **Windows (PowerShell)**:
  ```powershell
  Copy-Item .env.example .env
  ```

Verify `DATABASE_URL` and `DIRECT_URL` in `.env` point to your localhost PostgreSQL instance, with `PORT=5000` and `VITE_API_URL=/api/v1`.

### 2. Install, Migrate & Seed Backend

```bash
cd server
npm ci
npx prisma generate
npx prisma migrate deploy
npx prisma db seed
npm run dev
```

### 3. Start Frontend

In a second terminal from the repository root:

```bash
cd client
npm ci
npm run dev
```

Open `http://localhost:5173`.

## Testing

```bash
npm run lint
npm test
npm run test:e2e
```

## Deployment

- **Vercel (Two-Project Monorepo — API + Web SPA)**: See [DEPLOYMENT_VERCEL.md](./DEPLOYMENT_VERCEL.md) for complete beginner steps (Neon/Prisma Postgres setup, `server` & `client` projects, environment variables, one-time migration/seed, `/api/:path*` + SPA rewrites, and provider backups).
- **Ubuntu VPS (Docker + Nginx + SSL)**: See [deploy/DEPLOYMENT.md](./deploy/DEPLOYMENT.md) for Docker Compose VPS deployment, Let's Encrypt HTTPS + auto-renewal, `pg_dump` backup/restore scripts, and High Availability notes.
