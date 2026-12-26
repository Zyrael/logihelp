#!/bin/sh
# Сервер для сквозного теста: каждый раз чистая база.
set -e
rm -rf .tmp && mkdir .tmp
export DATABASE_URL="file:$PWD/.tmp/e2e.db" PORT=3199 HOST=127.0.0.1 COOKIE_SECURE=false BACKUP_DIR=
npx prisma migrate deploy
PASSWORD=password123 npx tsx server/cli/createUser.ts --username admin
NODE_ENV=production exec npx tsx server/index.ts
