param(
  [Parameter(Mandatory)][string]$ProjectPath,
  [string]$ProjectName='Mein Projekt',
  [string]$DesktopPath='',
  [switch]$NoShortcut
)
$ErrorActionPreference='Stop'
$root=$PSScriptRoot
$repo=(Resolve-Path -LiteralPath $ProjectPath).Path
$private=Join-Path $root 'private'
$safeSlug=($ProjectName.ToLower() -replace '[^a-z0-9]+','-').Trim('-')
if (!$safeSlug) { $safeSlug='projekt' }
$vault=Join-Path $root ($ProjectName + ' – Second Brain')
New-Item -ItemType Directory -Force -Path $private,$vault | Out-Null
$userId=[Security.Principal.WindowsIdentity]::GetCurrent().User
$systemId=[Security.Principal.SecurityIdentifier]::new('S-1-5-18')
$acl=[Security.AccessControl.DirectorySecurity]::new()
$acl.SetAccessRuleProtection($true,$false)
foreach ($identity in @($userId,$systemId)) {
  $access=[Security.AccessControl.FileSystemAccessRule]::new($identity,'FullControl','ContainerInherit,ObjectInherit','None','Allow')
  $acl.AddAccessRule($access)
}
Set-Acl -LiteralPath $private -AclObject $acl
$folders=@('00 – Projektzentrale','02 – Architektur','03 – Aufgaben','04 – Entscheidungen','07 – Übergaben','08 – Tests und Fehler','13 – Entwicklungsjournal','15 – Master-Prompts')
foreach ($folder in $folders) {
  $path=Join-Path $vault $folder
  New-Item -ItemType Directory -Force -Path $path | Out-Null
  $index=Join-Path $path 'Übersicht.md'
  if (!(Test-Path -LiteralPath $index)) {
    @("# $folder",'','[[00 – Projektzentrale/Arbeitsstand|Projektzentrale]]') | Set-Content -LiteralPath $index -Encoding utf8
  }
}
$workspace=Join-Path $root ($ProjectName + '.code-workspace')
if (!(Test-Path -LiteralPath $workspace)) {
  $ws=@{folders=@(@{name=$ProjectName;path=$repo},@{name=($ProjectName + ' – Second Brain');path=$vault});settings=@{'git.autofetch'=$false}}
  $ws | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $workspace -Encoding utf8
}
$state=Join-Path (Join-Path $vault $folders[0]) 'Arbeitsstand.md'
if (!(Test-Path -LiteralPath $state)) {
  $head=git -C $repo rev-parse --short HEAD
  @("# $ProjectName – Arbeitsstand",'', "Lokaler Ausgangscommit: $head",'','Lokale Arbeitsnotizen und Übergaben bleiben privat.') | Set-Content -LiteralPath $state -Encoding utf8
}
$setup=Join-Path $root 'settings.local.json'
if (!(Test-Path -LiteralPath $setup)) {
 $codexCmd=Get-Command codex.exe -ErrorAction SilentlyContinue
 $codex=if ($codexCmd) { $codexCmd.Source } else { 'codex.exe' }
 $node=(Get-Command node.exe).Source
 $git=(Get-Command git.exe).Source
 $code=Join-Path $env:LOCALAPPDATA 'Programs/Microsoft VS Code/Code.exe'
 $claudeCmd=Get-Command claude.exe -ErrorAction SilentlyContinue
 $claude=if ($claudeCmd) { $claudeCmd.Source } else { 'claude.exe' }
 $pwshCmd=Get-Command pwsh.exe -ErrorAction SilentlyContinue
 $pwsh=if ($pwshCmd) { $pwshCmd.Source } else { 'pwsh.exe' }
 $config=@{powerShell=$pwsh;port=47891;dataPath=$private;worktrees=(Join-Path $env:USERPROFILE '.codex/worktrees');codex=$codex;node=$node;git=$git;code=$code;claude=$claude;workspace=$workspace;
   github='Eigenes Repository lokal konfigurieren';strato='Optionaler SSH-Status nicht konfiguriert';project=@{id=$safeSlug;name=$ProjectName;path=$repo;memory=$vault}}
 $lmCli=Get-Command lms.exe -ErrorAction SilentlyContinue
 if ($lmCli) { $config.lmStudio=@{base='http://127.0.0.1:1234/v1';model='qwen3.5-4b';cli=$lmCli.Source;startOnDemand=$true} }
 $config | ConvertTo-Json -Depth 7 | Set-Content -LiteralPath $setup -Encoding utf8
}
if (!$NoShortcut -and $DesktopPath) {
 $path=Join-Path $DesktopPath 'AI Command Center.lnk'
 $shell=New-Object -ComObject WScript.Shell
 $shortcut=$shell.CreateShortcut($path)
 $shortcut.TargetPath=(Get-Command pwsh.exe).Source
 $shortcut.Arguments='-NoProfile -WindowStyle Hidden -File "'+(Join-Path $root 'START-AI-COMMAND-CENTER.ps1')+'"'
 $shortcut.WorkingDirectory=$root
 $shortcut.Description='Lokale KI-Steuerzentrale öffnen'
 $shortcut.Save()
}
'Einrichtung abgeschlossen.'
