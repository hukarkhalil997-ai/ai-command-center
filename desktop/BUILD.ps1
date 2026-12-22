$ErrorActionPreference = 'Stop'
$appDirectory = Split-Path -Parent $PSScriptRoot
$version = '1.0.4402.50'
$sha256 = 'CE932A5FC2E49A050839434EEC3D31F8FF0B7CB8E2FFCC79CB541B256F4B1F2B'
$sdk = Join-Path $appDirectory "runtime/webview2-$version"
$archive = Join-Path $sdk 'sdk.zip'
$target = Join-Path $appDirectory 'runtime/desktop'
$compiler = Join-Path $env:SystemRoot 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
if (![IO.File]::Exists($compiler)) { throw 'Der Windows-.NET-Framework-Compiler fehlt.' }
[IO.Directory]::CreateDirectory($sdk) | Out-Null
if (![IO.File]::Exists($archive)) {
  $uri = "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg"
  Invoke-WebRequest -Uri $uri -OutFile $archive
}
if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $sha256) { throw 'Die Prüfsumme des WebView2-Pakets weicht ab.' }
Expand-Archive -LiteralPath $archive -DestinationPath $sdk -Force
[IO.Directory]::CreateDirectory($target) | Out-Null
foreach ($library in 'Core','WinForms') {
  Copy-Item -LiteralPath (Join-Path $sdk "lib/net462/Microsoft.Web.WebView2.$library.dll") -Destination $target -Force
}
Copy-Item -LiteralPath (Join-Path $sdk 'runtimes/win-x64/native/WebView2Loader.dll') -Destination $target -Force
$icon = Join-Path $target 'AICommandCenter.ico'
& (Join-Path $PSScriptRoot 'ICON.ps1') -Target $icon
$core = Join-Path $target 'Microsoft.Web.WebView2.Core.dll'
$forms = Join-Path $target 'Microsoft.Web.WebView2.WinForms.dll'
$source = Join-Path $PSScriptRoot 'Program.cs'
$exe = Join-Path $target 'AICommandCenter.exe'
& $compiler /nologo /target:winexe /platform:x64 /codepage:65001 "/out:$exe" "/win32icon:$icon" /reference:System.dll /reference:System.Core.dll /reference:System.Drawing.dll /reference:System.Windows.Forms.dll /reference:System.Web.Extensions.dll "/reference:$core" "/reference:$forms" $source
if ($LASTEXITCODE -ne 0) { throw "Desktop-Kompilierung fehlgeschlagen ($LASTEXITCODE)." }
$exe
