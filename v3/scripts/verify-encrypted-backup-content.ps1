param(
  [Parameter(Mandatory = $true)][string]$BackupRoot,
  [Parameter(Mandatory = $true)][string]$KeyDirectory
)

$ErrorActionPreference = "Stop"
$stamp = Split-Path $BackupRoot -Leaf
$encrypted = Join-Path $BackupRoot "daralquran-$stamp.tar.gz.enc"
$work = Join-Path $BackupRoot "work"
$verifyWork = Join-Path $BackupRoot "verify-work"

function Write-UnprotectedKey([string]$Source, [string]$Target) {
  $stored = [IO.File]::ReadAllBytes($Source)
  $encoded = [Text.Encoding]::UTF8.GetString($stored).Trim()
  $protected = if ($encoded -match '^[0-9A-Fa-f]+$') { [Convert]::FromHexString($encoded) } else { $stored }
  $plain = [Security.Cryptography.ProtectedData]::Unprotect($protected, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)
  try { [IO.File]::WriteAllBytes($Target, $plain) } finally { [Array]::Clear($plain, 0, $plain.Length) }
}

Remove-Item -LiteralPath $verifyWork -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Path $verifyWork -Force | Out-Null
$pass = Join-Path $BackupRoot ".verify-decryption.tmp"
try {
  Write-UnprotectedKey (Join-Path $KeyDirectory "backup-encryption-key.dpapi") $pass
  $source = ($encrypted -replace '\\', '/').Replace("E:", "/mnt/e")
  $target = ((Join-Path $verifyWork "backup.tar.gz") -replace '\\', '/').Replace("E:", "/mnt/e")
  $password = ($pass -replace '\\', '/').Replace("E:", "/mnt/e")
  & wsl.exe bash -lc "openssl enc -d -aes-256-cbc -pbkdf2 -in '$source' -out '$target' -pass file:'$password'"
  if ($LASTEXITCODE -ne 0) { throw "Encrypted archive decryption failed." }
} finally {
  Remove-Item -LiteralPath $pass -Force -ErrorAction SilentlyContinue
}

& tar.exe -C $verifyWork -xzf (Join-Path $verifyWork "backup.tar.gz")
if ($LASTEXITCODE -ne 0) { throw "Archive extraction failed." }

$checks = foreach ($name in @("public.dump", "private.dump", "auth.dump", "storage.dump", "backup-manifest.json", "storage-manifest.json")) {
  $source = Join-Path $work $name
  $restored = Join-Path $verifyWork $name
  if (-not (Test-Path -LiteralPath $restored)) { throw "Archive is missing $name." }
  [pscustomobject]@{ name = $name; matches = ((Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash -eq (Get-FileHash -LiteralPath $restored -Algorithm SHA256).Hash) }
}
if ($checks.matches -contains $false) { throw "Archive hash comparison failed." }
[pscustomobject]@{ verified = $true; entries = $checks.Count; managementData = (Test-Path -LiteralPath (Join-Path $verifyWork "management-data\manifest.json")) } | ConvertTo-Json -Compress
