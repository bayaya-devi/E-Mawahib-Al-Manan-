param(
  [Parameter(Mandatory = $true)][string]$BackupRoot,
  [Parameter(Mandatory = $true)][string]$ProjectRef,
  [Parameter(Mandatory = $true)][string]$SupabaseCli,
  [Parameter(Mandatory = $true)][string]$PgIsReady,
  [string]$DatabaseHost = "",
  [int]$DatabasePort = 5432,
  [string]$DropRoleName = "",
  [string]$ElevateRoleName = ""
)

$ErrorActionPreference = "Stop"

if ([string]::IsNullOrWhiteSpace($DatabaseHost)) {
  $DatabaseHost = "db.$ProjectRef.supabase.co"
}

$role = "daralquran_export_" + (Get-Date -Format "yyyyMMddHHmmss")
$bytes = New-Object byte[] 36
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
$rng.GetBytes($bytes)
$rng.Dispose()
$password = [Convert]::ToBase64String($bytes).Replace('+', 'A').Replace('/', 'B').Replace('=', 'C')
$sqlFile = Join-Path $BackupRoot ".create-export-role.sql"
$passwordFile = Join-Path $BackupRoot ".export-role-password.dpapi"
$roleFile = Join-Path $BackupRoot ".export-role.txt"

if (-not [string]::IsNullOrWhiteSpace($DropRoleName)) {
  if ($DropRoleName -notmatch '^daralquran_export_\d{14}$') {
    throw "Refusing to remove a role outside the temporary export naming convention."
  }
  try {
    $cleanupSql = @"
revoke pg_read_all_data from $DropRoleName;
revoke usage on schema public, auth, storage, private from $DropRoleName;
revoke select on all tables in schema public, auth, storage, private from $DropRoleName;
alter default privileges in schema public revoke select on tables from $DropRoleName;
alter default privileges in schema auth revoke select on tables from $DropRoleName;
alter default privileges in schema storage revoke select on tables from $DropRoleName;
alter default privileges in schema private revoke select on tables from $DropRoleName;
drop role if exists $DropRoleName;
"@
    [IO.File]::WriteAllText($sqlFile, $cleanupSql, [Text.UTF8Encoding]::new($false))
    & $SupabaseCli db query --linked --project-ref $ProjectRef --file $sqlFile --output json | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Temporary export role cleanup failed." }
  } finally {
    Remove-Item -LiteralPath $sqlFile -Force -ErrorAction SilentlyContinue
  }
  return
}

if (-not [string]::IsNullOrWhiteSpace($ElevateRoleName)) {
  if ($ElevateRoleName -notmatch '^daralquran_export_\d{14}$') {
    throw "Refusing to elevate a role outside the temporary export naming convention."
  }
  try {
    $elevateSql = "grant postgres to $ElevateRoleName; alter role $ElevateRoleName set role to postgres;"
    [IO.File]::WriteAllText($sqlFile, $elevateSql, [Text.UTF8Encoding]::new($false))
    & $SupabaseCli db query --linked --project-ref $ProjectRef --file $sqlFile --output json | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Temporary export role elevation failed." }
  } finally {
    Remove-Item -LiteralPath $sqlFile -Force -ErrorAction SilentlyContinue
  }
  return
}

try {
$sql = @"
do `$`$
begin
  create role $role login inherit password '$password';
  grant pg_read_all_data to $role;
  grant usage on schema public, auth, storage, private to $role;
  grant select on all tables in schema public, auth, storage, private to $role;
end
`$`$;
"@
  [IO.File]::WriteAllText($sqlFile, $sql, [Text.UTF8Encoding]::new($false))
  $user = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
  & icacls.exe $sqlFile /inheritance:r /grant:r "${user}:F" | Out-Null
  & $SupabaseCli db query --linked --project-ref $ProjectRef --file $sqlFile --output json | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Temporary export role creation failed." }

  $protected = [Security.Cryptography.ProtectedData]::Protect(
    [Text.Encoding]::UTF8.GetBytes($password),
    $null,
    [Security.Cryptography.DataProtectionScope]::CurrentUser
  )
  [IO.File]::WriteAllText($passwordFile, [Convert]::ToHexString($protected), [Text.UTF8Encoding]::new($false))
  [IO.File]::WriteAllText($roleFile, $role, [Text.UTF8Encoding]::new($false))
  & icacls.exe $passwordFile /inheritance:r /grant:r "${user}:F" | Out-Null
  & icacls.exe $roleFile /inheritance:r /grant:r "${user}:F" | Out-Null

  & $PgIsReady --host $DatabaseHost --port $DatabasePort --dbname postgres --username $role | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "The temporary export role cannot reach the direct database endpoint." }

  [pscustomobject]@{ role = $role; host = $DatabaseHost; port = $DatabasePort; credentialProtected = $true } | ConvertTo-Json -Compress
} catch {
  throw
} finally {
  [Array]::Clear($bytes, 0, $bytes.Length)
  $password = $null
  Remove-Item -LiteralPath $sqlFile -Force -ErrorAction SilentlyContinue
}
