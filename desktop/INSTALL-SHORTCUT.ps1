param([string]$DesktopDirectory = [Environment]::GetFolderPath('DesktopDirectory'))
$ErrorActionPreference = 'Stop'
$appDirectory = Split-Path -Parent $PSScriptRoot
$settings = Get-Content -LiteralPath (Join-Path $appDirectory 'settings.local.json') -Raw | ConvertFrom-Json
$launcher = Join-Path $appDirectory 'START-AI-COMMAND-CENTER.ps1'
if (!(Test-Path -LiteralPath $settings.powerShell -PathType Leaf)) { throw 'Der vorhandene PowerShell-Starter fehlt.' }
if (!(Test-Path -LiteralPath $DesktopDirectory -PathType Container)) { throw 'Der Benutzerdesktop fehlt.' }
$linkPath = Join-Path $DesktopDirectory 'AI Command Center.lnk'
$shell = New-Object -ComObject WScript.Shell
$link = $shell.CreateShortcut($linkPath)
$link.TargetPath = $settings.powerShell
$link.Arguments = '-NoLogo -NoProfile -File "' + $launcher + '" -AppWindow'
$link.WorkingDirectory = $appDirectory
$link.WindowStyle = 7
$link.Description = 'AI Command Center im eigenen lokalen App-Fenster'
$icon = Join-Path $appDirectory 'runtime/desktop/AICommandCenter.ico'
if (Test-Path -LiteralPath $icon -PathType Leaf) { $link.IconLocation = "$icon,0" }
$link.Save()
$linkPath
