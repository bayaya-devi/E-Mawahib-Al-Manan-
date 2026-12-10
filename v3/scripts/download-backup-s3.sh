#!/usr/bin/env bash
set -euo pipefail

: "${1:?remote backup prefix is required}"
: "${2:?source archive path is required}"
: "${BACKUP_S3_REGION:?BACKUP_S3_REGION is required}"
: "${BACKUP_INTEGRITY_KEY:?BACKUP_INTEGRITY_KEY is required}"

prefix="$1"
source_archive="$2"
archive_name="$(basename "$source_archive")"
sidecar_name="${archive_name}.integrity.json"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
args=(s3 cp --only-show-errors)
if [ -n "${BACKUP_S3_ENDPOINT:-}" ]; then args+=(--endpoint-url "$BACKUP_S3_ENDPOINT"); fi

AWS_DEFAULT_REGION="$BACKUP_S3_REGION" aws "${args[@]}" "${prefix}${archive_name}" "$work/$archive_name"
AWS_DEFAULT_REGION="$BACKUP_S3_REGION" aws "${args[@]}" "${prefix}${sidecar_name}" "$work/$sidecar_name"
node scripts/backup-integrity.mjs verify "$work/$archive_name" "$work/$sidecar_name" >/dev/null
printf 'Remote backup download and integrity verification succeeded.\n'
