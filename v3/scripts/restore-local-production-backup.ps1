param(
  [Parameter(Mandatory = $true)][string]$BackupRoot,
  [Parameter(Mandatory = $true)][string]$KeyDirectory,
  [Parameter(Mandatory = $true)][string]$PostgresBin,
  [int]$Port = 55432,
  [string]$VerifyMigration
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
  $server = Start-Process -FilePath (Join-Path $PostgresBin "postgres.exe") -ArgumentList @("-D", $cluster, "-p", "$Port", "-h", "127.0.0.1") -RedirectStandardError $log -WindowStyle Hidden -PassThru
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
  $managementManifest = Join-Path $restoreWork "management-data\manifest.json"
  if (Test-Path -LiteralPath $managementManifest) {
    $dataDirectory = Split-Path -Parent $managementManifest
    $restoreSql = Join-Path $restoreWork "restore-management-data.sql"
    $statements = @("begin;", "set session_replication_role = replica;")
    $managementEntries = Get-Content -LiteralPath $managementManifest -Raw | ConvertFrom-Json
    foreach ($entry in $managementEntries) {
      if ($entry.schema -notmatch '^(auth|storage|public|private)$' -or $entry.table -notmatch '^[a-z_][a-z0-9_]*$') {
        throw "Invalid management-data entry in backup archive."
      }
      $payloadPath = Join-Path $dataDirectory $entry.file
      $payload = Get-Content -LiteralPath $payloadPath -Raw | ConvertFrom-Json
      # ConvertTo-Json returns $null for an empty pipeline, while PostgreSQL
      # expects a JSON array for an empty table.
      $rowsJson = if ($null -eq $payload.rows) {
        '[]'
      } else {
        ConvertTo-Json -InputObject @($payload.rows) -Depth 100 -Compress
      }
      if ([string]::IsNullOrWhiteSpace($rowsJson) -or $rowsJson -eq 'null') { $rowsJson = '[]' }
      if ($rowsJson -ne '[]' -and $rowsJson -notmatch '^\s*\[') { $rowsJson = "[$rowsJson]" }
      $encodedRows = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($rowsJson))
      $columnList = & (Join-Path $PostgresBin "psql.exe") "--set=ON_ERROR_STOP=1" "--dbname=$databaseUrl" "-At" "-c" "select string_agg(quote_ident(column_name), ',' order by ordinal_position) from information_schema.columns where table_schema = '$($entry.schema)' and table_name = '$($entry.table)' and is_generated = 'NEVER';"
      if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($columnList)) { throw "Unable to determine writable columns for $($entry.schema).$($entry.table)." }
      $statements += "insert into `"$($entry.schema)`".`"$($entry.table)`" ($columnList) overriding system value select $columnList from jsonb_populate_recordset(null::`"$($entry.schema)`".`"$($entry.table)`", convert_from(decode('$encodedRows', 'base64'), 'utf8')::jsonb);"
    }
    $sequenceFile=Join-Path $dataDirectory 'sequences.json'
    if(Test-Path -LiteralPath $sequenceFile){
      foreach($sequence in @(Get-Content -LiteralPath $sequenceFile -Raw | ConvertFrom-Json)){
        if($sequence.schemaname -notmatch '^(auth|storage|public|private)$' -or $sequence.sequencename -notmatch '^[a-z_][a-z0-9_]*$'){throw 'Invalid backup sequence metadata.'}
        if($null -ne $sequence.last_value){
          $value=[long]$sequence.last_value
          $statements += "select setval('$($sequence.schemaname).$($sequence.sequencename)'::regclass,$value,true);"
        }
      }
    }
    $statements += "commit;"
    [IO.File]::WriteAllLines($restoreSql, $statements, [Text.UTF8Encoding]::new($false))
    & (Join-Path $PostgresBin "psql.exe") "--set=ON_ERROR_STOP=1" "--dbname=$databaseUrl" "--file=$restoreSql" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Restore failed for protected Auth or Storage data." }
  }
  & (Join-Path $PostgresBin 'psql.exe') --no-password --set=ON_ERROR_STOP=1 "--dbname=$databaseUrl" -c @'
do $$
declare fk record; predicates text; populated text; invalid boolean;
begin
  for fk in select c.* from pg_constraint c join pg_class t on t.oid=c.conrelid
    join pg_namespace n on n.oid=t.relnamespace
    where c.contype='f' and c.convalidated and n.nspname in ('public','private','auth','storage') loop
    select string_agg(format('child.%I = parent.%I',a.attname,b.attname),' and '),
      string_agg(format('child.%I is not null',a.attname),' and ')
      into predicates,populated
      from unnest(fk.conkey,fk.confkey) keys(child_key,parent_key)
      join pg_attribute a on a.attrelid=fk.conrelid and a.attnum=keys.child_key
      join pg_attribute b on b.attrelid=fk.confrelid and b.attnum=keys.parent_key;
    execute format('select exists(select 1 from %s child where %s and not exists(select 1 from %s parent where %s))',
      fk.conrelid::regclass,populated,fk.confrelid::regclass,predicates) into invalid;
    if invalid then raise exception 'Restored relationship verification failed: %',fk.conname; end if;
  end loop;
end;
$$;
'@ | Out-Null
  if($LASTEXITCODE -ne 0){throw 'Restored relational integrity verification failed.'}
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
  $migrationVerified=$false
  if($VerifyMigration){
    $fingerprintSql=@'
set time zone 'UTC';
select jsonb_build_object(
 'attendance',(select md5(coalesce(jsonb_agg(to_jsonb(t) order by id)::text,'[]')) from public.attendance_records t),
 'sessions',(select md5(coalesce(jsonb_agg(to_jsonb(t)-array['attendance_starts_at','attendance_ends_at','attendance_validated_at','attendance_exceptional'] order by id)::text,'[]')) from public.course_sessions t),
 'finance',(select md5(coalesce(jsonb_agg(to_jsonb(t) order by id)::text,'[]')) from public.finance_transactions t),
 'profiles',(select md5(coalesce(jsonb_agg(to_jsonb(t) order by id)::text,'[]')) from public.profiles t)
)::text;
'@
    $before=& (Join-Path $PostgresBin 'psql.exe') --no-password --set=ON_ERROR_STOP=1 "--dbname=$databaseUrl" -At -c $fingerprintSql
    if($LASTEXITCODE -ne 0){throw 'Pre-migration integrity check failed.'}
    & (Join-Path $PostgresBin 'psql.exe') --no-password --set=ON_ERROR_STOP=1 "--dbname=$databaseUrl" "--file=$VerifyMigration" | Out-Null
    if($LASTEXITCODE -ne 0){throw 'Isolated migration rehearsal failed.'}
    $after=& (Join-Path $PostgresBin 'psql.exe') --no-password --set=ON_ERROR_STOP=1 "--dbname=$databaseUrl" -At -c $fingerprintSql
    if($LASTEXITCODE -ne 0 -or "$before" -ne "$after"){throw 'Historical data changed during migration rehearsal.'}
    $migrationVerified=$true
  }
  $verification=[pscustomobject]@{
    restored = $true
    counts = $counts
    source = $encrypted
    migrationVerified = $migrationVerified
    migrationSha256 = if($VerifyMigration){(Get-FileHash -LiteralPath $VerifyMigration -Algorithm SHA256).Hash}else{$null}
    historicalFingerprint = if($VerifyMigration){($before | Select-Object -Last 1) | ConvertFrom-Json}else{$null}
    relationshipsVerified = $true
    verifiedAt = [DateTime]::UtcNow.ToString('o')
  }
  $verification | ConvertTo-Json -Compress | Set-Content -LiteralPath (Join-Path $BackupRoot 'restore-verification.json') -Encoding utf8NoBOM
  $verification | ConvertTo-Json -Compress
} finally {
  if ($serverStarted) {
    & (Join-Path $PostgresBin "pg_ctl.exe") "stop" "-D" $cluster "-m" "fast" "-w" "-t" "30" | Out-Null
  }
  Remove-Item -LiteralPath $cluster, $restoreWork -Recurse -Force -ErrorAction SilentlyContinue
}
