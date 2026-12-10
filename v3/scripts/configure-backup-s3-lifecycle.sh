#!/usr/bin/env bash
set -euo pipefail
: "${BACKUP_S3_BUCKET:?BACKUP_S3_BUCKET is required}"
: "${BACKUP_S3_REGION:?BACKUP_S3_REGION is required}"
prefix="${BACKUP_S3_PREFIX:-e-mawahib}"

cat >/tmp/e-mawahib-backup-lifecycle.json <<JSON
{
  "Rules": [
    {"ID":"e-mawahib-daily-retention","Filter":{"Prefix":"${prefix}/daily/"},"Status":"Enabled","Expiration":{"Days":7}},
    {"ID":"e-mawahib-weekly-retention","Filter":{"Prefix":"${prefix}/weekly/"},"Status":"Enabled","Expiration":{"Days":28}},
    {"ID":"e-mawahib-monthly-retention","Filter":{"Prefix":"${prefix}/monthly/"},"Status":"Enabled","Expiration":{"Days":100}}
  ]
}
JSON
AWS_DEFAULT_REGION="$BACKUP_S3_REGION" aws s3api put-bucket-lifecycle-configuration --bucket "$BACKUP_S3_BUCKET" --lifecycle-configuration file:///tmp/e-mawahib-backup-lifecycle.json
if [ "${BACKUP_S3_ENFORCE_PUBLIC_BLOCK:-true}" = "true" ]; then
  AWS_DEFAULT_REGION="$BACKUP_S3_REGION" aws s3api put-public-access-block --bucket "$BACKUP_S3_BUCKET" --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
fi
