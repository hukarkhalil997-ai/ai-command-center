$ErrorActionPreference='Stop'
$config=Get-Content -LiteralPath (Join-Path $PSScriptRoot 'settings.local.json') -Raw | ConvertFrom-Json
$env:CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC='1'
$env:DISABLE_AUTOUPDATER='1'
& $config.claude auth login
if ($LASTEXITCODE -ne 0) {
  Write-Host 'Die Anmeldung ist noch offen. Schließe das offizielle Anmeldefenster ab und versuche es erneut.'
  Read-Host 'Enter zum Schließen' | Out-Null
}
