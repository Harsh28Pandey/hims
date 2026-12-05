# Deploying HIMS on Ubuntu VPS (22.04 / 24.04 LTS)

This guide walks a beginner step-by-step through deploying HIMS to a fresh Ubuntu Linux VPS using Docker Compose, Nginx, Let's Encrypt HTTPS, and automated PostgreSQL backups.

## 1. Server Prerequisites

SSH into your Ubuntu VPS as a user with `sudo` privileges and run:

```bash
sudo apt-get update && sudo apt-get upgrade -y
sudo apt-get install -y ca-certificates curl gnupg git ufw
```

### Configure Firewall (Allow Only SSH, HTTP, HTTPS)

PostgreSQL stays private inside the Docker network and is never exposed on public ports.

```bash
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw --force enable
sudo ufw status
```

### Install Docker Engine & Docker Compose Plugin

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER"
newgrp docker
docker --version
docker compose version
```

## 2. Clone Repository & Configure Production Environment

```bash
git clone <YOUR_REPO_URL> /opt/hims
cd /opt/hims
cp .env.example .env
```

Generate strong random secrets:

```bash
openssl rand -hex 32
openssl rand -hex 32
openssl rand -hex 24
```

Edit `.env` (`nano .env`) and set:

```dotenv
NODE_ENV=production
PORT=5000
DOMAIN=hims.yourdomain.com
CERTBOT_EMAIL=admin@yourdomain.com
CORS_ORIGIN=https://hims.yourdomain.com
CLIENT_URL=https://hims.yourdomain.com
APP_URL=https://hims.yourdomain.com
API_URL=https://hims.yourdomain.com

POSTGRES_USER=hims_user
POSTGRES_PASSWORD=<GENERATED_STRONG_DB_PASSWORD>
POSTGRES_DB=hims_db
DATABASE_URL=postgresql://hims_user:<GENERATED_STRONG_DB_PASSWORD>@postgres:5432/hims_db?schema=public
DIRECT_URL=postgresql://hims_user:<GENERATED_STRONG_DB_PASSWORD>@postgres:5432/hims_db?schema=public

JWT_ACCESS_SECRET=<GENERATED_32_HEX_SECRET_1>
JWT_REFRESH_SECRET=<GENERATED_32_HEX_SECRET_2>
CRON_SECRET=<GENERATED_24_HEX_CRON_SECRET>
COOKIE_SECURE=true
BCRYPT_ROUNDS=12

DEMO_MODE=false
VITE_DEMO_MODE=false
DEMO_USER_PASSWORD=<STRONG_ADMIN_SEED_PASSWORD>
BACKUP_RETENTION_DAYS=14
```

Point your DNS `A` record for `hims.yourdomain.com` to your VPS public IPv4 address before issuing SSL.

## 3. Build, Issue SSL Certificate, and Start Production Stack

Make deployment scripts executable and initialize HTTPS with Let's Encrypt:

```bash
chmod +x deploy/scripts/init-ssl.sh deploy/scripts/backup.sh deploy/scripts/restore.sh
./deploy/scripts/init-ssl.sh
```

Wait for services to become healthy and verify:

```bash
docker compose -f docker-compose.prod.yml ps
curl -fsS https://hims.yourdomain.com/api/v1/health
```

### Seed Initial Demo / Bootstrap Data (Optional)

If you want initial platform super admin and demo hospitals:

```bash
docker compose -f docker-compose.prod.yml exec server npx prisma db seed
```

## 4. SSL Auto-Renewal

`docker-compose.prod.yml` runs a dedicated `certbot` container that automatically runs `certbot renew` every 12 hours. Add a weekly Nginx reload cron so renewed certificates take effect seamlessly:

```bash
(crontab -l 2>/dev/null; echo "0 3 * * 0 cd /opt/hims && docker compose -f docker-compose.prod.yml exec -T nginx nginx -s reload >> /var/log/hims-ssl.log 2>&1") | crontab -
```

## 5. Automated Daily Backups & Restore Verification

### Schedule Daily `pg_dump` Backup at 02:00 UTC

```bash
(crontab -l 2>/dev/null; echo "0 2 * * * cd /opt/hims && ./deploy/scripts/backup.sh >> /var/log/hims-backup.log 2>&1") | crontab -
```

Run a manual backup immediately to verify:

```bash
./deploy/scripts/backup.sh
ls -lh deploy/backups/
```

### Restore From a Backup

```bash
./deploy/scripts/restore.sh ./deploy/backups/hims_hims_db_<TIMESTAMP>.sql.gz
```

## 6. High Availability (Honest Assessment)

**A single Ubuntu VPS is NOT true High Availability (HA).** A single-node VPS has a single point of failure for compute, disk, and host maintenance reboots.

To evolve this deployment to true production High Availability:
1. **Managed PostgreSQL**: Move PostgreSQL to a managed multi-AZ cluster (primary + synchronous standby + automated failover + point-in-time recovery).
2. **Stateless API Tier + Load Balancer**: Run 2+ `server` replicas behind a cloud load balancer or Kubernetes Ingress across availability zones.
3. **Stateless API Tier**: Because sessions and rate-limit buckets are stored in PostgreSQL and live updates use HTTP polling, horizontal replicas require no sticky sessions or shared in-memory state.
4. **Off-Server Encrypted Backups**: Sync `deploy/backups/` automatically to object storage (S3 / Backblaze B2 / Spaces) with object-lock immutability.
