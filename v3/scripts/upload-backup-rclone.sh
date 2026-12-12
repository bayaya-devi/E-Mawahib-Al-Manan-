#!/usr/bin/env bash
set -euo pipefail

: "${1:?encrypted backup path is required}"
: "${BACKUP_RCLONE_REMOTE:?BACKUP_RCLONE_REMOTE is required}"

archive="$1"
sidecar="${archive}.integrity.json"
test -f "$sidecar"
stamp="$(basename "$archive" | sed -E 's/^e-mawahib-([0-9]{8}T[0-9]{6}Z)\.tar\.gz\.enc$/\1/')"
if [ "$stamp" = "$(basename "$archive")" ]; then
  echo "Archive name must use the e-mawahib-<UTC timestamp>.tar.gz.enc format" >&2
  exit 2
fi

config_dir="$(mktemp -d)"
trap 'rm -rf "$config_dir"' EXIT
umask 077
write_rclone_config "$config_dir/rclone.conf"
chmod 600 "$config_dir/rclone.conf"

root="${BACKUP_RCLONE_PATH:-E-Mawahib-Encrypted-Backups}"
remote="${BACKUP_RCLONE_REMOTE}:${root}"
upload_copy() {
  local tier="$1"
  local destination="$remote/$tier/$stamp"
  rclone copyto "$archive" "$destination/$(basename "$archive")" --config "$config_dir/rclone.conf" --retries 3 --low-level-retries 10
  rclone copyto "$sidecar" "$destination/$(basename "$sidecar")" --config "$config_dir/rclone.conf" --retries 3 --low-level-retries 10
}

upload_copy daily
if [ "$(date -u -d "${stamp:0:8}" +%u)" = "7" ]; then upload_copy weekly; fi
if [ "${stamp:6:2}" = "01" ]; then upload_copy monthly; fi

# Retention is constrained to this dedicated remote folder. The new archive is
# uploaded before old encrypted copies are removed.
rclone delete "$remote/daily" --config "$config_dir/rclone.conf" --min-age 7d --include '*.enc*'
rclone delete "$remote/weekly" --config "$config_dir/rclone.conf" --min-age 28d --include '*.enc*'
rclone delete "$remote/monthly" --config "$config_dir/rclone.conf" --min-age 100d --include '*.enc*'
rclone rmdirs "$remote" --config "$config_dir/rclone.conf" --leave-root

printf '%s\n' "$remote/daily/$stamp"

write_rclone_config() {
  local destination="$1"
  if [ -n "${BACKUP_RCLONE_CONFIG_B64:-}" ]; then
    printf '%s' "$BACKUP_RCLONE_CONFIG_B64" | base64 --decode > "$destination"
    return
  fi
  : "${BACKUP_RCLONE_TOKEN:?BACKUP_RCLONE_TOKEN or BACKUP_RCLONE_CONFIG_B64 is required}"
  printf '[%s]\ntype = drive\nscope = drive.file\ntoken = %s\n' "$BACKUP_RCLONE_REMOTE" "$BACKUP_RCLONE_TOKEN" > "$destination"
}
