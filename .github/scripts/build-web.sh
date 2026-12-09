#!/usr/bin/env bash
# Builds the static frontend (legacy "Deploy Web" build step of infra/scripts/deploy-frontend.sh) with the values read
# by read-web-config.sh, and packs frontend/out into web.tar.gz (reproducible: sorted names, fixed owner and time,
# gzip -n). Runs WITHOUT AWS credentials (called through without-oidc.sh); frontend dependencies are already installed.
# Inputs (environment): WEB_CONFIG_FILE.
set -euo pipefail
: "${WEB_CONFIG_FILE:?}"
value() { jq -er --arg k "$1" '.[$k]' "$WEB_CONFIG_FILE"; }

(
  cd frontend
  rm -rf out
  NEXT_PUBLIC_API_BASE_URL="$(value apiBaseUrl)" \
  NEXT_PUBLIC_COGNITO_USER_POOL_ID="$(value userPoolId)" \
  NEXT_PUBLIC_COGNITO_CLIENT_ID="$(value clientId)" \
  NEXT_PUBLIC_GA_MEASUREMENT_ID="$(value gaId)" \
    npm run build
)
[ -f frontend/out/index.html ] || { echo "::error::the build did not produce frontend/out/index.html (static export expected)"; exit 1; }

tar --sort=name --mtime='@0' --owner=0 --group=0 --numeric-owner -C frontend -cf - out | gzip -n > web.tar.gz
echo "Static site: $(find frontend/out -type f | wc -l) files, $(du -h web.tar.gz | cut -f1)"
