param(
  [Parameter(Mandatory = $true)][string]$BackupRoot,
  [Parameter(Mandatory = $true)][string]$ProjectRef,
  [Parameter(Mandatory = $true)][string]$SupabaseCli,
  [string[]]$Schemas = @("auth", "storage"),
  [switch]$SequencesOnly
)

$ErrorActionPreference = "Stop"
$Schemas = @($Schemas | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } | Where-Object { $_ })
$target = Join-Path $BackupRoot "work\management-data"
New-Item -ItemType Directory -Path $target -Force | Out-Null

function Get-JsonObject([string[]]$Lines) {
  $text = $Lines -join [Environment]::NewLine
  $start = $text.IndexOf('{')
  if ($start -lt 0) { throw "Supabase CLI returned no JSON payload." }
  $depth = 0
  $quoted = $false
  $escaped = $false
  for ($index = $start; $index -lt $text.Length; $index++) {
    $character = $text[$index]
    if ($quoted) {
      if ($escaped) { $escaped = $false; continue }
      if ($character -eq '\') { $escaped = $true; continue }
      if ($character -eq '"') { $quoted = $false }
      continue
    }
    if ($character -eq '"') { $quoted = $true; continue }
    if ($character -eq '{') { $depth++ }
    if ($character -eq '}') {
      $depth--
      if ($depth -eq 0) { return $text.Substring($start, $index - $start + 1) | ConvertFrom-Json }
    }
  }
  throw "Supabase CLI returned incomplete JSON."
}

function Invoke-ManagementQuery([string]$Sql) {
  for($attempt=0;$attempt -lt 4;$attempt++){
    $result = & $SupabaseCli db query --linked --project-ref $ProjectRef $Sql --output json 2>&1
    if($LASTEXITCODE -eq 0){return Get-JsonObject @($result)}
    if($attempt -lt 3){Start-Sleep -Seconds (5*($attempt+1))}
  }
  throw "Supabase management query failed after bounded retries. No backup was validated."
}

$schemaFilter = ($Schemas | ForEach-Object { "'$($_.Replace("'", "''"))'" }) -join ','
function Export-Sequences {
  $sequences=(Invoke-ManagementQuery "select schemaname,sequencename,last_value from pg_sequences where schemaname in ($schemaFilter) order by schemaname,sequencename").rows
  ConvertTo-Json -InputObject @($sequences) -Depth 10 | Set-Content -LiteralPath (Join-Path $target 'sequences.json') -Encoding utf8NoBOM
}
if($SequencesOnly){Export-Sequences;return}
$tables = (Invoke-ManagementQuery "select table_schema, table_name from information_schema.tables where table_type='BASE TABLE' and table_schema in ($schemaFilter) order by table_schema, table_name").rows
$manifest = @()

foreach ($table in $tables) {
  $schema = $table.table_schema
  $name = $table.table_name
  $quotedSchema = '"' + $schema.Replace('"', '""') + '"'
  $quotedName = '"' + $name.Replace('"', '""') + '"'
  $query = "select coalesce(jsonb_agg(to_jsonb(source)), '[]'::jsonb) as rows from $quotedSchema.$quotedName as source"
  $result = Invoke-ManagementQuery $query
  $payload = [ordered]@{ schema = $schema; table = $name; rows = @($result.rows[0].rows) }
  $fileName = "$schema.$name.json"
  $path = Join-Path $target $fileName
  $payload | ConvertTo-Json -Depth 100 | Set-Content -LiteralPath $path -Encoding utf8NoBOM
  $manifest += [ordered]@{ schema = $schema; table = $name; file = $fileName; rowCount = $payload.rows.Count }
}

Export-Sequences
$manifest | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath (Join-Path $target "manifest.json") -Encoding utf8NoBOM
[pscustomobject]@{ schemas = $Schemas; tableCount = $manifest.Count; rowCount = ($manifest | Measure-Object -Property rowCount -Sum).Sum } | ConvertTo-Json -Compress
