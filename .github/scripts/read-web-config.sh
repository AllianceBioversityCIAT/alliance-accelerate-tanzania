#!/usr/bin/env bash
# Reads the build-time values of the static frontend, as infra/scripts/deploy-frontend.sh does, and writes them to
# the JSON file named by WEB_CONFIG_FILE. All of them are public by design (they are compiled into the site):
#   apiBaseUrl   output ApiBaseUrl of the backend stack
#   userPoolId   output UserPoolId of the data-auth stack
#   clientId     output UserPoolClientId of the data-auth stack
#   gaId         the GA_MEASUREMENT_ID default committed in infra/scripts/deploy-frontend.sh
# Jenkins compares the first three with the live stack outputs before it publishes the site (stage "Deploy Web").
# Inputs (environment): AWS_REGION, BACKEND_STACK, DATA_AUTH_STACK, WEB_CONFIG_FILE and the step-scoped temporary
# credentials (cloudformation:DescribeStacks only).
set -euo pipefail
: "${AWS_REGION:?}" "${BACKEND_STACK:?}" "${DATA_AUTH_STACK:?}" "${WEB_CONFIG_FILE:?}"

output() { # output <stack> <key>: fails closed when the value is missing
  local value
  value="$(aws cloudformation describe-stacks --region "$AWS_REGION" --stack-name "$1" \
    --query "Stacks[0].Outputs[?OutputKey=='$2'].OutputValue | [0]" --output text)"
  if [ -z "$value" ] || [ "$value" = "None" ]; then echo "::error::output $2 not found on stack $1" >&2; exit 1; fi
  printf '%s' "$value"
}

api_base_url="$(output "$BACKEND_STACK" ApiBaseUrl)"
user_pool_id="$(output "$DATA_AUTH_STACK" UserPoolId)"
client_id="$(output "$DATA_AUTH_STACK" UserPoolClientId)"
ga_id="$(sed -nE 's/^GA_MEASUREMENT_ID="\$\{GA_MEASUREMENT_ID:-([A-Z0-9-]*)\}"$/\1/p' infra/scripts/deploy-frontend.sh)"
[ -n "$ga_id" ] || { echo "::error::GA_MEASUREMENT_ID default not found in infra/scripts/deploy-frontend.sh"; exit 1; }

jq -n --arg apiBaseUrl "$api_base_url" --arg userPoolId "$user_pool_id" --arg clientId "$client_id" --arg gaId "$ga_id" \
  '{apiBaseUrl: $apiBaseUrl, userPoolId: $userPoolId, clientId: $clientId, gaId: $gaId}' > "$WEB_CONFIG_FILE"
echo "Frontend build values read (public): ApiBaseUrl, UserPoolId, UserPoolClientId, GA measurement id"
