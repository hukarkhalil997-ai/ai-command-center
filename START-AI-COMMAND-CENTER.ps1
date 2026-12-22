param([switch]$BackendOnly,[switch]$AppWindow)
$ErrorActionPreference = 'Stop'
$appDirectory = $PSScriptRoot
$settings = Get-Content -LiteralPath (Join-Path $appDirectory 'settings.local.json') -Raw | ConvertFrom-Json
$localDirectory = $settings.dataPath
$port = [int]$settings.port
$baseUrl = "http://127.0.0.1:$port"
$lock = [Threading.Mutex]::new($false, 'Local\AICommandCenterLauncher')
if (-not $lock.WaitOne(12000)) { throw 'Ein anderer Start läuft.' }
try {
  function Confirm-Server {
    try {
      $locToken = [IO.File]::ReadAllText((Join-Path $localDirectory 'access-token')).Trim()
      if ($locToken -notmatch '^[A-Za-z0-9_-]{43}$') { return $false }
      Invoke-RestMethod -Uri "$baseUrl/api/state" -Headers @{ 'X-ACC-Token' = $locToken } -TimeoutSec 2 | Out-Null
      return $true
    } catch { return $false }
  }
  if (-not (Confirm-Server)) {
    $node = $settings.node
    Start-Process -FilePath $node -ArgumentList 'server.mjs' -WorkingDirectory $appDirectory -WindowStyle Hidden -RedirectStandardOutput (Join-Path $localDirectory 'server.out.log') -RedirectStandardError (Join-Path $localDirectory 'server.error.log')
    for ($attempt=0; $attempt -lt 50; $attempt++) {
      if (Confirm-Server) { break }
      Start-Sleep -Milliseconds 180
    }
    if (-not (Confirm-Server)) { throw 'Der lokale Dienst antwortet nicht. Siehe private/server.error.log.' }
  }
  if ($BackendOnly) { return }
  $currentToken = [IO.File]::ReadAllText((Join-Path $localDirectory 'access-token')).Trim()
  $target = Join-Path $localDirectory 'open-center.html'
  [IO.File]::WriteAllText($target, '<!doctype html><meta charset="utf-8"><title>AI Command Center</title><script>location.replace("'+$baseUrl+'/#'+$currentToken+'")</script>')
  if ($AppWindow) {
    $chrome = Join-Path $env:ProgramFiles 'Google/Chrome/Application/chrome.exe'
    if (!(Test-Path -LiteralPath $chrome -PathType Leaf)) {
      Start-Process -FilePath $target
      return
    }
    $profile = Join-Path $localDirectory 'desktop-chrome'
    $uri = ([uri]$target).AbsoluteUri
    Start-Process -ErrorAction Stop -FilePath $chrome -ArgumentList ('--user-data-dir="'+$profile+'" --no-first-run --app="'+$uri+'"')
  } else {
    Start-Process -FilePath $target
  }
} finally {
  $lock.ReleaseMutex()
  $lock.Dispose()
}
