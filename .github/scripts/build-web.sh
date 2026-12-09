#!/usr/bin/env bash
# Builds the static frontend (legacy "Deploy Web" build step of infra/scripts/deploy-frontend.sh) with the values read
# by read-web-config.sh, and packs frontend/out into web.tar.gz (reproducible: sorted names, fixed owner and time,
# gzip -n). Runs WITHOUT AWS credentials (called through without-oidc.sh); frontend dependencies are already installed.
# Inputs (environment): WEB_CONFIG_FILE.
set -euo pipefail
: "${WEB_CONFIG_FILE:?}"
value() { jq -er --arg k "$1" '.[$k] | select(. != "")' "$WEB_CONFIG_FILE"; }

# Read every value BEFORE `cd frontend` (WEB_CONFIG_FILE may be relative to the repository root). Plain assignments,
# so a missing file or value stops the script (set -e); a value inside an env prefix would not.
api_base_url="$(value apiBaseUrl)"
user_pool_id="$(value userPoolId)"
client_id="$(value clientId)"
ga_id="$(value gaId)"

(
  cd frontend
  rm -rf out
  NEXT_PUBLIC_API_BASE_URL="$api_base_url" \
  NEXT_PUBLIC_COGNITO_USER_POOL_ID="$user_pool_id" \
  NEXT_PUBLIC_COGNITO_CLIENT_ID="$client_id" \
  NEXT_PUBLIC_GA_MEASUREMENT_ID="$ga_id" \
    npm run build
)
[ -f frontend/out/index.html ] || { echo "::error::the build did not produce frontend/out/index.html (static export expected)"; exit 1; }

tar --sort=name --mtime='@0' --owner=0 --group=0 --numeric-owner -C frontend -cf - out | gzip -n > web.tar.gz
echo "Static site: $(find frontend/out -type f | wc -l) files, $(du -h web.tar.gz | cut -f1)"
