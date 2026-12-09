#!/usr/bin/env bash
# Packages the SAM build of the backend stack (infra/20-backend) for the Jenkins CD job.
#   1. `sam package`: uploads the function code of infra/20-backend/.aws-sam/build/template.yaml (built by `sam build`,
#      the legacy "Deploy Backend" build) to the SAM managed bucket under PREFIX/code and writes the packaged template,
#      whose CodeUri points at that object (key = MD5 of the zip).
#   2. Publishes the packaged template with publish-artifact.sh (unit backend).
# Inputs (environment): the inputs of publish-artifact.sh.
set -euo pipefail
: "${BUCKET:?}" "${PREFIX:?}" "${AWS_REGION:?}"
build_template="infra/20-backend/.aws-sam/build/template.yaml"
[ -f "$build_template" ] || { echo "::error::$build_template not found (run sam build first)"; exit 1; }

out_dir="$(mktemp -d)"
sam package \
  --template-file "$build_template" \
  --s3-bucket "$BUCKET" \
  --s3-prefix "${PREFIX}/code" \
  --region "$AWS_REGION" \
  --output-template-file "${out_dir}/template.yaml" \
  --no-progressbar > /dev/null

grep -q "s3://${BUCKET}/${PREFIX}/code/" "${out_dir}/template.yaml" \
  || { echo "::error::the packaged template does not reference the uploaded code (fail closed)"; exit 1; }

bash "$(dirname "$0")/publish-artifact.sh" backend "${out_dir}/template.yaml"
rm -rf "$out_dir"
