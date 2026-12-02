#!/usr/bin/env bash
set -euo pipefail
: "${1:?encrypted backup path is required}"
: "${TEST_DATABASE_URL:?TEST_DATABASE_URL must target a disposable database}"
START="$(date +%s)"
RESTORE_DATABASE_URL="$TEST_DATABASE_URL" RESTORE_AUTH_DATA=YES RESTORE_STORAGE_METADATA=YES RESTORE_PRIVATE_DATA=YES RESTORE_ISOLATED_TARGET=YES ALLOW_DESTRUCTIVE_RESTORE=YES scripts/restore.sh "$1"
for table in schools profiles classes user_roles audit_logs; do
  psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -Atc "select count(*) from public.$table" >/dev/null
done
for table in users identities; do
  psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -Atc "select count(*) from auth.$table" >/dev/null
done
psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -Atc "select count(*) from private.login_aliases" >/dev/null
for table in buckets objects; do
  psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -Atc "select count(*) from storage.$table" >/dev/null
done
test -f "${1}.integrity.json"
printf 'Restore verification succeeded in %ss.\n' "$(( $(date +%s) - START ))"
