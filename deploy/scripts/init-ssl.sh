#!/usr/bin/env bash
set -euo pipefail

if [ -f .env ]; then
  set -a
  source .env
  set +a
fi

: "${DOMAIN:?DOMAIN must be set in .env}"
: "${CERTBOT_EMAIL:?CERTBOT_EMAIL must be set in .env}"

mkdir -p ./deploy/certbot/conf ./deploy/certbot/www ./deploy/backups

cp ./deploy/nginx/default.conf ./deploy/nginx/default.conf.ssl.bak
cp ./deploy/nginx/http-only.conf ./deploy/nginx/default.conf

docker compose -f docker-compose.prod.yml up -d postgres server client nginx

docker compose -f docker-compose.prod.yml run --rm --entrypoint "\
  certbot certonly --webroot -w /var/www/certbot \
  --email ${CERTBOT_EMAIL} -d ${DOMAIN} --rsa-key-size 4096 --agree-tos --non-interactive" certbot

mv ./deploy/nginx/default.conf.ssl.bak ./deploy/nginx/default.conf
docker compose -f docker-compose.prod.yml up -d --force-recreate nginx certbot
