param(
  [Parameter(Mandatory=$true)][string]$SupabaseCli,
  [Parameter(Mandatory=$true)][string]$PostgresBin,
  [Parameter(Mandatory=$true)][string]$BackupRoot,
  [switch]$ResumeDataExport
)
$ErrorActionPreference='Stop'
$project='mdgofogpghlwesaduxrq'
$resolved=[IO.Path]::GetFullPath($BackupRoot)
if(-not $resolved.StartsWith('E:\DARALQURAN-SecureBackups\',[StringComparison]::OrdinalIgnoreCase)) {throw 'Backup must stay in the protected E: backup directory.'}
if((Test-Path -LiteralPath $resolved) -and -not $ResumeDataExport){throw 'A new backup directory is required.'}
if($ResumeDataExport){
  if(Get-ChildItem -LiteralPath $resolved -Filter '*.enc' -ErrorAction SilentlyContinue){throw 'Never overwrite an encrypted backup.'}
  foreach($schema in @('public','private','auth','storage')){
    $dump=Join-Path $resolved "work\$schema.dump"
    if(-not (Test-Path -LiteralPath $dump) -or (Get-Item -LiteralPath $dump).Length -eq 0){throw 'Schema export must be complete before resuming data export.'}
  }
}
New-Item -ItemType Directory -Path $resolved -Force | Out-Null
$identity=[Security.Principal.WindowsIdentity]::GetCurrent().Name
& icacls.exe $resolved /inheritance:r /grant:r "${identity}:(OI)(CI)F" 'SYSTEM:(OI)(CI)F' | Out-Null
if($LASTEXITCODE -ne 0){throw 'Unable to restrict backup directory permissions.'}
$work=Join-Path $resolved 'work'
New-Item -ItemType Directory -Path $work -Force | Out-Null
$names=@('PGHOST','PGPORT','PGUSER','PGPASSWORD','PGDATABASE','PGCONNECT_TIMEOUT','PGSSLMODE')
$previous=@{}
$exportRole='dar_export_'+[guid]::NewGuid().ToString('N').Substring(0,16)
$roleCreated=$false
$roleSql=Join-Path $work '.export-role.tmp.sql'
$rolePassword=[Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(48))
foreach($name in $names){$previous[$name]=[Environment]::GetEnvironmentVariable($name)}
if(-not $ResumeDataExport){try {
  # The CLI obtains a temporary login; never print the generated environment.
  $dryRun=& $SupabaseCli db dump --project-ref $project --linked --schema public --dry-run 2>&1
  if($LASTEXITCODE -ne 0){throw 'Unable to obtain the authorized export connection.'}
  foreach($line in $dryRun){
    if("$line" -match '^export (PGHOST|PGPORT|PGUSER|PGPASSWORD|PGDATABASE)=(.*)$'){
      $value=$matches[2].Trim()
      if(($value.StartsWith('"') -and $value.EndsWith('"')) -or ($value.StartsWith("'") -and $value.EndsWith("'"))){$value=$value.Substring(1,$value.Length-2)}
      [Environment]::SetEnvironmentVariable($matches[1],$value)
    }
  }
  if(-not $env:PGHOST -or -not $env:PGPASSWORD){throw 'Export connection fields are missing.'}
  $sql="create role $exportRole login password '$rolePassword'; grant pg_read_all_data to $exportRole;"
  [IO.File]::WriteAllText($roleSql,$sql,[Text.UTF8Encoding]::new($false))
  $roleResult=& $SupabaseCli db query --linked --project-ref $project --file $roleSql --output json 2>&1
  if($LASTEXITCODE -ne 0){throw 'Unable to authorize temporary read-only schema export.'}
  $roleCreated=$true
  $suffix=if($env:PGUSER.Contains('.')){'.'+($env:PGUSER -split '\.',2)[1]}else{''}
  $env:PGUSER=$exportRole+$suffix
  $env:PGPASSWORD=$rolePassword
  $env:PGCONNECT_TIMEOUT='20'
  $env:PGSSLMODE='require'
  foreach($schema in @('public','private','auth','storage')){
    & (Join-Path $PostgresBin 'pg_dump.exe') --no-password --format=custom --schema-only --no-owner "--schema=$schema" "--file=$(Join-Path $work "$schema.dump")" 2> (Join-Path $work "$schema-export.log")
    if($LASTEXITCODE -ne 0){throw "Schema export failed: $schema (protected diagnostic in backup directory)."}
  }
} finally {
  if($roleCreated){
    [IO.File]::WriteAllText($roleSql,"revoke pg_read_all_data from $exportRole; drop role $exportRole;",[Text.UTF8Encoding]::new($false))
    $revoked=& $SupabaseCli db query --linked --project-ref $project --file $roleSql --output json 2>&1
    if($LASTEXITCODE -ne 0){throw 'Temporary export role cleanup failed; manual revocation required.'}
  }
  if(Test-Path -LiteralPath $roleSql){Remove-Item -LiteralPath $roleSql -Force}
  $rolePassword=$null;$roleResult=$null;$sql=$null
  foreach($name in $names){[Environment]::SetEnvironmentVariable($name,$previous[$name])}
  $dryRun=$null
}}
& (Join-Path $PSScriptRoot 'export-management-schema-data.ps1') -BackupRoot $resolved -ProjectRef $project -SupabaseCli $SupabaseCli -Schemas @('public','private','auth','storage')
if(-not $?){throw 'Management data export failed.'}
$keysFile=Join-Path $work '.storage-api-keys.tmp'
try {
  $keys=& $SupabaseCli projects api-keys --project-ref $project --output json 2> (Join-Path $work 'storage-key-export.log')
  if($LASTEXITCODE -ne 0){throw 'Unable to authorize Storage backup.'}
  [IO.File]::WriteAllText($keysFile,($keys -join "`n"),[Text.UTF8Encoding]::new($false))
  $env:SUPABASE_API_KEYS_FILE=$keysFile
  $env:NEXT_PUBLIC_SUPABASE_URL="https://$project.supabase.co"
  & node (Join-Path $PSScriptRoot 'backup-storage.mjs') $work
  if($LASTEXITCODE -ne 0){throw 'Storage object backup failed.'}
} finally {
  $keys=$null
  Remove-Item Env:SUPABASE_API_KEYS_FILE -ErrorAction SilentlyContinue
  Remove-Item Env:NEXT_PUBLIC_SUPABASE_URL -ErrorAction SilentlyContinue
  if(Test-Path -LiteralPath $keysFile){Remove-Item -LiteralPath $keysFile -Force}
}
$files=@('public.dump','private.dump','auth.dump','storage.dump','storage-manifest.json') | ForEach-Object {Join-Path $work $_}
& node (Join-Path $PSScriptRoot 'backup-manifest.mjs') (Join-Path $work 'backup-manifest.json') @files
if($LASTEXITCODE -ne 0){throw 'Backup manifest failed.'}
[pscustomobject]@{prepared=$true;project=$project;directory=$resolved}|ConvertTo-Json -Compress
