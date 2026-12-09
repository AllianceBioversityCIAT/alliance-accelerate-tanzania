#!/usr/bin/env bash
# Publishes one CI artifact for the Jenkins CD job tanzania-main-cd and prints its identity.
#   Usage: publish-artifact.sh <unit> <file> [<metadata JSON object with extra keys>]
#   1. Uploads <file> to s3://BUCKET/PREFIX/gha-<run>-<attempt>/<name> (backend-template.yaml, migrations.tar.gz or
#      web.tar.gz) with provenance metadata
#      (revision, source, run, unit, plus the extra keys), checked by Jenkins (stage "Verify Artifacts").
#   2. Appends `<unit>=sha256:<hex>` to the file named by ARTIFACTS_FILE: the ARTIFACTS value of the hand-over.
# Inputs (environment): BUCKET, PREFIX, RUN_LABEL, REVISION, SOURCE, AWS_REGION, ARTIFACTS_FILE and the step-scoped
# temporary credentials.
set -euo pipefail
: "${BUCKET:?}" "${PREFIX:?}" "${RUN_LABEL:?}" "${REVISION:?}" "${SOURCE:?}" "${AWS_REGION:?}" "${ARTIFACTS_FILE:?}"
unit="${1:?unit}"
file="${2:?file}"
extra="${3:-}"
[ -n "$extra" ] || extra='{}'
[[ "$unit" =~ ^(backend|migrations|web)$ ]] || { echo "::error::unknown unit '$unit'"; exit 1; }
[[ "$RUN_LABEL" =~ ^[0-9]+-[0-9]+$ ]] || { echo "::error::invalid run label"; exit 1; }
[[ "$REVISION" =~ ^[0-9a-f]{40}$ ]] || { echo "::error::invalid revision"; exit 1; }
[ -s "$file" ] || { echo "::error::artifact file $file not found or empty"; exit 1; }

metadata="$(jq -cn --arg revision "$REVISION" --arg source "$SOURCE" --arg run "$RUN_LABEL" --arg unit "$unit" \
  --argjson extra "$extra" '$extra + {revision: $revision, source: $source, run: $run, unit: $unit}')"
case "$unit" in backend) name=backend-template.yaml ;; *) name="${unit}.tar.gz" ;; esac
key="${PREFIX}/gha-${RUN_LABEL}/${name}"

aws s3api put-object \
  --bucket "$BUCKET" \
  --key "$key" \
  --body "$file" \
  --metadata "$metadata" \
  --region "$AWS_REGION" > /dev/null

digest="sha256:$(sha256sum "$file" | cut -d' ' -f1)"
echo "${unit}=${digest}" >> "$ARTIFACTS_FILE"
echo "Published ${unit}: ${key} (${digest})"
