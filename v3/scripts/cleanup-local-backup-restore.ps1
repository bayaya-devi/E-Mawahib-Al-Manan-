param(
  [Parameter(Mandatory = $true)][string]$BackupRoot,
  [Parameter(Mandatory = $true)][string]$PostgresBin
)

$ErrorActionPreference = "Continue"
$cluster = Join-Path $BackupRoot "restore-cluster"
if (Test-Path $cluster) {
  & (Join-Path $PostgresBin "pg_ctl.exe") "stop" "-D" $cluster "-m" "fast" "-w" | Out-Null
}
Remove-Item -LiteralPath $cluster, (Join-Path $BackupRoot "restore-work") -Recurse -Force -ErrorAction SilentlyContinue
[pscustomobject]@{
  clusterPresent = Test-Path $cluster
  restoreWorkPresent = Test-Path (Join-Path $BackupRoot "restore-work")
} | ConvertTo-Json -Compress
