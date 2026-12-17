#!/usr/bin/env bash
# Rebuild the wheel and push it to the public site (stack cendekiawan-doorprize).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
AWS="${AWS_BIN:-aws}"
PROFILE="${AWS_PROFILE_NAME:-cendekiawan-andrian}"
: "${DOORPRIZE_BUCKET:?set DOORPRIZE_BUCKET (stack output of cendekiawan-doorprize)}"
: "${DOORPRIZE_DISTRIBUTION_ID:?set DOORPRIZE_DISTRIBUTION_ID}"
: "${DOORPRIZE_URL:?set DOORPRIZE_URL (CloudFront URL)}"
A="env -u AWS_ACCESS_KEY_ID -u AWS_SECRET_ACCESS_KEY -u AWS_SESSION_TOKEN $AWS --profile $PROFILE --region ap-southeast-1"
python3 "$here/build.py"
$A s3 cp "$here/doorprize-wheel-offline.html" s3://$DOORPRIZE_BUCKET/index.html \
  --content-type "text/html; charset=utf-8" --cache-control "no-cache" --only-show-errors
$A cloudfront create-invalidation --distribution-id "$DOORPRIZE_DISTRIBUTION_ID" --paths "/*" --query Invalidation.Id --output text
curl -sS -o /dev/null -w "live: %{http_code} %{size_download} bytes\n" "$DOORPRIZE_URL"
