param(
  [Parameter(Mandatory = $true)][string]$BackupRoot,
  [Parameter(Mandatory = $true)][string]$KeyDirectory,
  [Parameter(Mandatory = $true)][string]$PostgresBin,
  [int]$Port = 55432
)

$ErrorActionPreference = "Stop"
$stamp = Split-Path $BackupRoot -Leaf
$encrypted = Join-Path $BackupRoot "daralquran-$stamp.tar.gz.enc"
$cluster = Join-Path $BackupRoot "restore-cluster"
$restoreWork = Join-Path $BackupRoot "restore-work"
$log = Join-Path $BackupRoot "restore-postgres.log"
$databaseUrl = "postgresql://postgres@127.0.0.1:$Port/postgres"
$serverStarted = $false

function Write-UnprotectedKey([string]$Source, [string]$Target) {
  $stored = [IO.File]::ReadAllBytes($Source)
  $encoded = [Text.Encoding]::UTF8.GetString($stored).Trim()
  $protected = if ($encoded -match '^[0-9A-Fa-f]+$') {
    [Convert]::FromHexString($encoded)
  } else {
    $stored
  }
  $plain = [Security.Cryptography.ProtectedData]::Unprotect(
    $protected,
    $null,
    [Security.Cryptography.DataProtectionScope]::CurrentUser
  )
  try {
    [IO.File]::WriteAllBytes($Target, $plain)
  } finally {
    [Array]::Clear($plain, 0, $plain.Length)
  }
}

try {
  if (-not (Test-Path $encrypted)) { throw "Encrypted backup archive is missing." }
  $integrityPass = Join-Path $BackupRoot ".integrity-restore.tmp"
  Write-UnprotectedKey (Join-Path $KeyDirectory "backup-integrity-key.dpapi") $integrityPass
  try {
    $env:BACKUP_INTEGRITY_KEY_FILE = $integrityPass
    & node (Join-Path $PSScriptRoot "backup-integrity.mjs") verify $encrypted "$encrypted.integrity.json" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Backup integrity verification failed." }
  } finally {
    Remove-Item Env:BACKUP_INTEGRITY_KEY_FILE -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $integrityPass -Force -ErrorAction SilentlyContinue
  }

  Remove-Item -LiteralPath $cluster, $restoreWork -Recurse -Force -ErrorAction SilentlyContinue
  New-Item -ItemType Directory -Force -Path $restoreWork | Out-Null
  $encryptionPass = Join-Path $BackupRoot ".encryption-restore.tmp"
  Write-UnprotectedKey (Join-Path $KeyDirectory "backup-encryption-key.dpapi") $encryptionPass
  try {
    $source = $encrypted.Replace("\", "/").Replace("E:", "/mnt/e")
    $target = (Join-Path $restoreWork "backup.tar.gz").Replace("\", "/").Replace("E:", "/mnt/e")
    $password = $encryptionPass.Replace("\", "/").Replace("E:", "/mnt/e")
    & wsl.exe bash -lc "openssl enc -d -aes-256-cbc -pbkdf2 -in '$source' -out '$target' -pass file:'$password'"
    if ($LASTEXITCODE -ne 0) { throw "Backup decryption failed." }
  } finally {
    Remove-Item -LiteralPath $encryptionPass -Force -ErrorAction SilentlyContinue
  }
  & tar.exe -C $restoreWork -xzf (Join-Path $restoreWork "backup.tar.gz")
  if ($LASTEXITCODE -ne 0) { throw "Backup archive extraction failed." }

  & (Join-Path $PostgresBin "initdb.exe") "-D" $cluster "-U" "postgres" "--auth=trust" "--encoding=UTF8" | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Isolated PostgreSQL initialization failed." }
  $server = Start-Process -FilePath (Join-Path $PostgresBin "postgres.exe") -ArgumentList @("-D", $cluster, "-p", "$Port", "-h", "127.0.0.1") -RedirectStandardError $log -PassThru
  $ready = $false
  for ($attempt = 0; $attempt -lt 20; $attempt++) {
    Start-Sleep -Milliseconds 500
    & (Join-Path $PostgresBin "pg_isready.exe") "-h" "127.0.0.1" "-p" $Port "-U" "postgres" | Out-Null
    if ($LASTEXITCODE -eq 0) {
      $ready = $true
      break
    }
  }
  if (-not $ready) { throw "Isolated PostgreSQL start failed." }
  $serverStarted = $true

  & (Join-Path $PostgresBin "psql.exe") "--set=ON_ERROR_STOP=1" "--dbname=$databaseUrl" "-c" @'
do $$
declare role_name text;
begin
  foreach role_name in array array['anon','authenticated','service_role','supabase_auth_admin','supabase_storage_admin','authenticator'] loop
    if not exists (select 1 from pg_roles where rolname = role_name) then
      execute format('create role %I nologin noinherit', role_name);
    end if;
  end loop;
end;
$$;
'@ | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Isolated Supabase roles setup failed." }
  foreach ($schema in @("auth", "storage", "public", "private")) {
    & (Join-Path $PostgresBin "pg_restore.exe") "--clean" "--if-exists" "--exit-on-error" "--no-owner" "--no-acl" "--dbname=$databaseUrl" (Join-Path $restoreWork "$schema.dump")
    if ($LASTEXITCODE -ne 0) { throw "Restore failed for $schema." }
  }
  $counts = & (Join-Path $PostgresBin "psql.exe") "--set=ON_ERROR_STOP=1" "--dbname=$databaseUrl" "-At" "-F" "|" "-c" @"
select
  (select count(*) from public.profiles),
  (select count(*) from public.classes),
  (select count(*) from public.finance_transactions),
  (select count(*) from auth.users),
  (select count(*) from private.login_aliases),
  (select count(*) from storage.buckets),
  (select count(*) from storage.objects);
"@
  if ($LASTEXITCODE -ne 0) { throw "Restored data verification failed." }
  [pscustomobject]@{
    restored = $true
    counts = $counts
    source = $encrypted
  } | ConvertTo-Json -Compress
} finally {
  if ($serverStarted) {
    & (Join-Path $PostgresBin "pg_ctl.exe") "stop" "-D" $cluster "-m" "fast" "-w" | Out-Null
  }
  Remove-Item -LiteralPath $cluster, $restoreWork -Recurse -Force -ErrorAction SilentlyContinue
}
