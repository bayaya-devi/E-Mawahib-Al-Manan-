param(
  [Parameter(Mandatory = $true)][string]$BackupRoot,
  [Parameter(Mandatory = $true)][string]$KeyDirectory
)

$ErrorActionPreference = "Stop"
$work = Join-Path $BackupRoot "work"
$stamp = Split-Path $BackupRoot -Leaf
$archive = Join-Path $BackupRoot "daralquran-$stamp.tar.gz"
$encrypted = "$archive.enc"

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

& tar.exe -C $work -czf $archive public.dump private.dump auth.dump storage.dump storage management-data storage-manifest.json backup-manifest.json
if ($LASTEXITCODE -ne 0) { throw "Archive creation failed." }

$encryptionPass = Join-Path $BackupRoot ".encryption-pass.tmp"
Write-UnprotectedKey (Join-Path $KeyDirectory "backup-encryption-key.dpapi") $encryptionPass
try {
  $windowsArchive = $archive.Replace("\", "/").Replace("E:", "/mnt/e")
  $windowsEncrypted = $encrypted.Replace("\", "/").Replace("E:", "/mnt/e")
  $windowsPass = $encryptionPass.Replace("\", "/").Replace("E:", "/mnt/e")
  & wsl.exe bash -lc "openssl enc -aes-256-cbc -salt -pbkdf2 -in '$windowsArchive' -out '$windowsEncrypted' -pass file:'$windowsPass'"
  if ($LASTEXITCODE -ne 0) { throw "Archive encryption failed." }
} finally {
  Remove-Item -LiteralPath $encryptionPass -Force -ErrorAction SilentlyContinue
}

foreach ($operation in @("sign", "verify")) {
  $integrityPass = Join-Path $BackupRoot ".integrity-$operation.tmp"
  Write-UnprotectedKey (Join-Path $KeyDirectory "backup-integrity-key.dpapi") $integrityPass
  try {
    $env:BACKUP_INTEGRITY_KEY_FILE = $integrityPass
    & node (Join-Path $PSScriptRoot "backup-integrity.mjs") $operation $encrypted "$encrypted.integrity.json" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Backup integrity $operation failed." }
  } finally {
    Remove-Item Env:BACKUP_INTEGRITY_KEY_FILE -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $integrityPass -Force -ErrorAction SilentlyContinue
  }
}

Remove-Item -LiteralPath $archive -Force
[pscustomobject]@{
  archive = $encrypted
  integrity = "$encrypted.integrity.json"
  encryptedArchive = Test-Path $encrypted
  integritySidecar = Test-Path "$encrypted.integrity.json"
  plainArchiveRemoved = -not (Test-Path $archive)
} | ConvertTo-Json -Compress
