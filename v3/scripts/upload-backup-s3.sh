#!/usr/bin/env bash
set -euo pipefail
: "${1:?encrypted backup path is required}"
: "${BACKUP_S3_BUCKET:?BACKUP_S3_BUCKET is required}"
: "${BACKUP_S3_REGION:?BACKUP_S3_REGION is required}"

archive="$1"
sidecar="${archive}.integrity.json"
test -f "$sidecar"
stamp="$(basename "$archive" | sed -E 's/^e-mawahib-([0-9]{8}T[0-9]{6}Z)\.tar\.gz\.enc$/\1/')"
if [ "$stamp" = "$(basename "$archive")" ]; then echo "Archive name must use the e-mawahib-<UTC timestamp>.tar.gz.enc format" >&2; exit 2; fi
base_prefix="${BACKUP_S3_PREFIX:-e-mawahib}"
destination="s3://${BACKUP_S3_BUCKET}/${base_prefix}/daily/${stamp}/"
args=(s3 cp --only-show-errors)
# The archive is encrypted before transfer. Enable provider-side encryption where
# supported, while allowing compatible private stores such as Cloudflare R2.
if [ "${BACKUP_S3_SERVER_SIDE_ENCRYPTION:-AES256}" != "none" ]; then args+=(--sse "${BACKUP_S3_SERVER_SIDE_ENCRYPTION:-AES256}"); fi
if [ -n "${BACKUP_S3_ENDPOINT:-}" ]; then args+=(--endpoint-url "$BACKUP_S3_ENDPOINT"); fi

AWS_DEFAULT_REGION="$BACKUP_S3_REGION" aws "${args[@]}" "$archive" "$destination"
AWS_DEFAULT_REGION="$BACKUP_S3_REGION" aws "${args[@]}" "$sidecar" "$destination"
weekday="$(date -u -d "${stamp:0:8}" +%u)"
day="${stamp:6:2}"
if [ "$weekday" = "7" ]; then
  weekly="s3://${BACKUP_S3_BUCKET}/${base_prefix}/weekly/${stamp}/"
  AWS_DEFAULT_REGION="$BACKUP_S3_REGION" aws "${args[@]}" "$archive" "$weekly"
  AWS_DEFAULT_REGION="$BACKUP_S3_REGION" aws "${args[@]}" "$sidecar" "$weekly"
fi
if [ "$day" = "01" ]; then
  monthly="s3://${BACKUP_S3_BUCKET}/${base_prefix}/monthly/${stamp}/"
  AWS_DEFAULT_REGION="$BACKUP_S3_REGION" aws "${args[@]}" "$archive" "$monthly"
  AWS_DEFAULT_REGION="$BACKUP_S3_REGION" aws "${args[@]}" "$sidecar" "$monthly"
fi
printf '%s\n' "$destination"
