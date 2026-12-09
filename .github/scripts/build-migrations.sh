#!/usr/bin/env bash
# Builds the migration bundle for the Jenkins CD job (stage "Run Migrations"). Runs WITHOUT AWS credentials.
#   The legacy job ran `npm ci` in backend/ on the agent only to get the Prisma CLI for `prisma migrate deploy`.
#   Jenkins no longer installs dependencies, so the CLI comes from here:
#     prisma/                 backend/prisma (schema.prisma + migrations/) of this commit; the seed is not used
#     node_modules/           the Prisma CLI at the exact version of backend/package-lock.json, with its engines for
#                             linux + OpenSSL 3 (debian-openssl-3.0.x, the same family as the Ubuntu Jenkins agent)
#   Output: migrations.tar.gz (reproducible: sorted names, fixed owner and time, gzip -n).
set -euo pipefail
version="$(node -p 'require("./backend/package-lock.json").packages["node_modules/prisma"].version')"
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "::error::Prisma version not found in backend/package-lock.json"; exit 1; }

bundle="$(mktemp -d)/migrations"
mkdir -p "$bundle"
cp -R backend/prisma "$bundle/prisma"
rm -f "$bundle"/prisma/seed*.ts
[ -f "$bundle/prisma/schema.prisma" ] || { echo "::error::backend/prisma/schema.prisma not found"; exit 1; }
[ -d "$bundle/prisma/migrations" ] || { echo "::error::backend/prisma/migrations not found"; exit 1; }

(
  cd "$bundle"
  printf '{"name":"tanzania-migrations","private":true}\n' > package.json
  npm install --no-audit --no-fund --save-exact "prisma@${version}"
  ./node_modules/.bin/prisma --version
)
if [ -z "$(find "$bundle/node_modules" -name 'schema-engine*' -print -quit)" ]; then
  echo "::warning::no Prisma schema engine file found in the bundle; Prisma would download it on the Jenkins agent"
fi

tar --sort=name --mtime='@0' --owner=0 --group=0 --numeric-owner -C "$(dirname "$bundle")" -cf - migrations \
  | gzip -n > migrations.tar.gz
echo "Migration bundle: Prisma ${version}, $(find "$bundle/prisma/migrations" -name migration.sql | wc -l) migrations, $(du -h migrations.tar.gz | cut -f1)"
rm -rf "$(dirname "$bundle")"
