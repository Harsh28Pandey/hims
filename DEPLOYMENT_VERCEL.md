# Deploying HIMS on Vercel (Two-Project Monorepo Architecture)

This guide walks step-by-step through deploying **HIMS — Complete Digital Solution for Modern Hospitals** to Vercel using **one GitHub repository** and **two Vercel projects** (`server` API + `client` Web SPA) backed by hosted PostgreSQL (Neon or Prisma Postgres).

---

## Architecture Overview

- **Project 1 (`server` Root Directory)**: Express + Prisma serverless API deployed on Vercel Functions (`src/app.ts` default export, zero `app.listen()`). Includes:
  - `/api/v1/health` & `/api/health` database connectivity probes
  - `/api/docs` & `/api/docs/openapi.json` self-contained API reference (zero `express.static`)
  - PostgreSQL-backed login rate limiting (`rate_limit_buckets`)
  - In-memory PDF and CSV streaming (`pdfkit`)
  - Daily maintenance cron (`GET /api/v1/cron/cleanup`) secured via `CRON_SECRET`
- **Project 2 (`client` Root Directory)**: Vite + React SPA calling relative `/api/v1`. `client/vercel.json` rewrites `/api/:path*` to the API Vercel URL **before** falling back `/(.*)` to `/index.html`. Because requests go through the Web domain, `httpOnly` refresh cookies (`hims_refresh`) and CSRF cookies remain **first-party / same-origin**.
- **Live Updates**: TanStack Query refreshes OPD queue, IPD bed map, and hospital dashboards every 10 seconds cleanly across serverless invocations.

---

## Step 1: Push Repository to GitHub

1. Confirm `.env` is **not** tracked (`git status` must never show `.env`). Only `.env.example`, `server/.env.example`, and `client/.env.example` belong in Git.
2. Push your repository and lock files (`package-lock.json`, `server/package-lock.json`, `client/package-lock.json`) to GitHub:
   ```bash
   git add -A
   git commit -m "feat: prepare HIMS for localhost and Vercel deployment"
   git push -u origin main
   ```

---

## Step 2: Create the Hosted PostgreSQL Database

Use **Neon** or **Prisma Postgres** (either standalone or via the Vercel Marketplace):

1. Create a database in the **same region** you plan to deploy the Vercel API Function (for example `us-east-1` / `iad1` or `ap-southeast-1` / `sin1`) to minimize query latency.
2. Copy both connection strings from your database dashboard:
   - **Pooled connection string** (`...-pooler...` or `?pgbouncer=true`) -> used for **`DATABASE_URL`** (serverless runtime queries).
   - **Direct unpooled connection string** -> used for **`DIRECT_URL`** (`prisma migrate deploy`).
3. **Environment Separation (Important)**: Create a **separate database or Neon branch** for Vercel **Preview** deployments. Never reuse the Production `DATABASE_URL` or `DIRECT_URL` in Preview deployments.

---

## Step 3: Create & Deploy the API Project (`server`)

1. Open the Vercel Dashboard -> **Add New... -> Project** -> import your GitHub repository.
2. Name the project (for example `hims-api`).
3. Under **Root Directory**, click **Edit** and select **`server`**.
4. Leave Framework Preset as detected (**Express** / **Other**) and Node.js Version at **22.x** (default or configured in Project Settings).
5. Build settings:
   - Install Command: `npm install` (runs `postinstall: prisma generate` automatically)
   - Build Command: `npm run build` (`prisma generate && tsc -p tsconfig.json`)
   - Output Directory: leave default (zero-config Express uses `src/app.ts`)
6. Before clicking Deploy (or immediately right after), proceed to Step 4 to add environment variables, then redeploy.

---

## Step 4: Set Server Environment Variables

In **Project Settings -> Environment Variables** for the **`server`** Vercel project, add the following variables (generate fresh random secrets locally using `openssl rand -hex 32`):

| Variable | Target | Value / Notes |
|---|---|---|
| `NODE_ENV` | Production | `production` |
| `DATABASE_URL` | Production | **Pooled** PostgreSQL connection string (`?sslmode=require`) |
| `DIRECT_URL` | Production | **Direct / unpooled** PostgreSQL connection string (`?sslmode=require`) |
| `JWT_ACCESS_SECRET` | Production, Preview | Random secret >= 32 characters |
| `JWT_REFRESH_SECRET` | Production, Preview | Distinct random secret >= 32 characters |
| `CRON_SECRET` | Production, Preview | Random secret >= 16 characters (letters/numbers only, no spaces/newlines) |
| `CLIENT_URL` | Production | Your web project origin, e.g. `https://hims-web.vercel.app` (temporarily `http://localhost:5173` until Step 6, then update and redeploy) |
| `CORS_ORIGIN` | Production | Comma-separated allowed origins matching `CLIENT_URL` |
| `COOKIE_SECURE` | Production | `true` |
| `DEMO_MODE` | Production | `true` (shows one-click demo buttons) or `false` (password login only) |
| `DEMO_USER_PASSWORD` | Production | Strong demo password if `DEMO_MODE=true` (fallback alias `DEMO_PASSWORD` also supported) |

> Remember to configure separate Preview values for `DATABASE_URL` and `DIRECT_URL` pointing to your non-production database/branch.

Redeploy the `server` project once variables are saved, and copy its live URL (for example `https://hims-api.vercel.app`). Verify `https://hims-api.vercel.app/api/v1/health` returns `{ "success": true, "data": { "status": "ok", "database": "connected" } }`.

---

## Step 5: Migrate and Seed the Production Database (Once Manually)

Never run migrations on every Vercel build and never use `prisma migrate dev` or `migrate reset` against production. Run migrations and the initial seed **once from your local machine** pointing to the production database:

**macOS / Linux:**
```bash
cd server
DATABASE_URL="<PROD_POOLED_URL>" DIRECT_URL="<PROD_DIRECT_URL>" npx prisma migrate deploy
DATABASE_URL="<PROD_POOLED_URL>" DIRECT_URL="<PROD_DIRECT_URL>" DEMO_USER_PASSWORD="<YOUR_DEMO_PASSWORD>" npx prisma db seed
```

**Windows (PowerShell):**
```powershell
cd server
$env:DATABASE_URL="<PROD_POOLED_URL>"
$env:DIRECT_URL="<PROD_DIRECT_URL>"
$env:DEMO_USER_PASSWORD="<YOUR_DEMO_PASSWORD>"
npx prisma migrate deploy
npx prisma db seed
```

The seed script is idempotent, so running it once creates the Super Admin, Hospital A, Hospital B, all 10 roles, and relative-dated clinical records cleanly. Clear your local PowerShell/shell variables afterward.

---

## Step 6: Update `client/vercel.json` Rewrite & Create the Web Project (`client`)

1. Open [client/vercel.json](./client/vercel.json) and replace `YOUR_API_PROJECT.vercel.app` with your actual deployed API project domain from Step 4:
   ```json
   {
     "$schema": "https://openapi.vercel.sh/vercel.json",
     "rewrites": [
       {
         "source": "/api/:path*",
         "destination": "https://hims-api.vercel.app/api/:path*"
       },
       {
         "source": "/(.*)",
         "destination": "/index.html"
       }
     ]
   }
   ```
   Keep the `/api/:path*` rule **before** `/(.*)` -> `/index.html`.
2. Commit and push `client/vercel.json` to GitHub.
3. In Vercel Dashboard -> **Add New... -> Project** -> import the **same** GitHub repository again:
   - Project Name: `hims-web` (or similar)
   - **Root Directory**: **`client`**
   - Framework Preset: **Vite**
   - Build Command: `npm run build`
   - Output Directory: `dist`
4. Add Web Environment Variables (**never put secrets in `VITE_*` variables**):
   - `VITE_API_URL=/api/v1`
   - `VITE_DEMO_MODE=true` (match your server `DEMO_MODE`)
5. Deploy `hims-web` and copy its live URL (for example `https://hims-web.vercel.app`).
6. Return to the **`server`** Vercel project -> **Settings -> Environment Variables**, set **`CLIENT_URL`** and **`CORS_ORIGIN`** to `https://hims-web.vercel.app` (no trailing slash), and **Redeploy** the `server` project so cookies/CORS accept the live web origin.

---

## Step 7: Post-Deployment Verification

Test these items in order on your deployed `https://hims-web.vercel.app` URL:

1. **Health & DB check**: Visit `https://hims-web.vercel.app/api/v1/health` -> expects HTTP `200` with `"database": "connected"`.
2. **SPA Refresh**: Open `https://hims-web.vercel.app/login` and `/app/dashboard` after sign-in, then press F5 / Refresh -> must load without `404`.
3. **Auth & Session Persistence**: Sign in as `admin@apollocare.demo`, reload the page -> user stays logged in via `httpOnly` `hims_refresh` cookie; click **Sign Out** -> clears cookies and returns to `/login`.
4. **All 10 Roles & Menus**: Sign in across Super Admin, Hospital Admin, Doctor, Receptionist, Nurse, Lab Tech, Pharmacist, Accountant, Inventory Manager, and Patient (`patient@apollocare.demo`), checking every menu page loads cleanly.
5. **End-to-End Patient Workflow**: Register patient -> Book appointment -> Check in -> Doctor consult + prescription + lab order -> Lab Tech enter result -> Pharmacist FEFO dispense -> Accountant record Demo UPI/Card/Cash payment -> Patient signs in and views everything + downloads PDFs.
6. **IPD Admit & Discharge Workflow**: Admit patient -> assign bed -> add nursing note + charge -> discharge -> confirm bed returns to `AVAILABLE`.
7. **PDF Streaming**: Download Invoice PDF, Prescription PDF, Lab Report PDF, Discharge PDF, and Analytics PDF.
8. **Tenant Isolation**: Sign in as Hospital A admin/doctor (`@apollocare.demo`) and confirm Hospital B records (`@sunrisemed.demo`, `SUN-...` patients/invoices) are inaccessible.
9. **Cron Endpoint Check**:
   ```bash
   curl -i "https://hims-api.vercel.app/api/v1/cron/cleanup"
   # Expect 401 Unauthorized
   curl -i -H "Authorization: Bearer <CRON_SECRET>" "https://hims-api.vercel.app/api/v1/cron/cleanup"
   # Expect 200 OK
   ```

---

## Backups & Restore on Hosted PostgreSQL (Neon / Prisma Postgres)

Server-side `pg_dump` shell scripts (`deploy/scripts/`) cannot run persistently inside Vercel Functions and are kept strictly for localhost / Docker VPS deployments. On Vercel + Neon / Prisma Postgres:

### Automatic Provider Backups
- **Neon / Prisma Postgres** continuously retains WAL / history branches (Point-in-Time Recovery / PITR window depends on your plan: 24 hours on Free, 7–30 days on paid plans).
- Before running schema migrations or bulk maintenance, create a manual **named branch or snapshot** in the Neon/Prisma Postgres console.

### How to Restore
1. **Instant Branch Restore (Neon Console / CLI)**:
   - Open your database project in the Neon / Prisma Console -> **Branches -> Create Branch** and select **Time / LSN / Snapshot** prior to the incident.
   - Verify data in the restored branch using the Neon SQL Editor or by running read checks against a preview deployment.
   - Update `DATABASE_URL` and `DIRECT_URL` in Vercel **Environment Variables** to the restored endpoint (or promote/reset `main` branch in Neon) and redeploy `hims-api`.
2. **Logical Dump / Restore (`pg_dump` / `psql`)**:
   ```bash
   pg_dump "$DIRECT_URL" --no-owner --no-acl -Fc -f his_backup.dump
   pg_restore --clean --if-exists --no-owner --no-acl -d "$DIRECT_URL" his_backup.dump
   ```
