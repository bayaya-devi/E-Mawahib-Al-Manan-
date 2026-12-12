#!/usr/bin/env bash
set -euo pipefail

: "${1:?remote backup prefix is required}"
: "${2:?source archive path is required}"
: "${BACKUP_INTEGRITY_KEY:?BACKUP_INTEGRITY_KEY is required}"

prefix="$1"
source_archive="$2"
archive_name="$(basename "$source_archive")"
sidecar_name="${archive_name}.integrity.json"
work="$(mktemp -d)"
config_dir="$(mktemp -d)"
trap 'rm -rf "$work" "$config_dir"' EXIT
umask 077
write_rclone_config "$config_dir/rclone.conf"
chmod 600 "$config_dir/rclone.conf"

rclone copyto "$prefix/$archive_name" "$work/$archive_name" --config "$config_dir/rclone.conf" --retries 3 --low-level-retries 10
rclone copyto "$prefix/$sidecar_name" "$work/$sidecar_name" --config "$config_dir/rclone.conf" --retries 3 --low-level-retries 10
node scripts/backup-integrity.mjs verify "$work/$archive_name" "$work/$sidecar_name" >/dev/null
printf 'Remote backup download and integrity verification succeeded.\n'

write_rclone_config() {
  local destination="$1"
  if [ -n "${BACKUP_RCLONE_CONFIG_B64:-}" ]; then
    printf '%s' "$BACKUP_RCLONE_CONFIG_B64" | base64 --decode > "$destination"
    return
  fi
  : "${BACKUP_RCLONE_TOKEN:?BACKUP_RCLONE_TOKEN or BACKUP_RCLONE_CONFIG_B64 is required}"
  : "${BACKUP_RCLONE_REMOTE:?BACKUP_RCLONE_REMOTE is required}"
  printf '[%s]\ntype = drive\nscope = drive.file\ntoken = %s\n' "$BACKUP_RCLONE_REMOTE" "$BACKUP_RCLONE_TOKEN" > "$destination"
}
