<#
  Installs the dundundun PC lock. Run once, in an elevated PowerShell:

    powershell -ExecutionPolicy Bypass -File .\install.ps1

  It asks for the server address, the PC token and the unlock's name, copies the
  script to Program Files, and registers a task that runs it as SYSTEM at startup.
  Re-running it updates the script and the answers it was given.

  To remove it:  .\install.ps1 -Uninstall
#>
param([switch]$Uninstall)

$ErrorActionPreference = 'Stop'
$taskName = 'dundundun PC lock'
$programDir = Join-Path $env:ProgramFiles 'dundundun-pc-lock'
$dataDir = Join-Path $env:ProgramData 'dundundun-pc-lock'

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) { throw 'Run this in an elevated PowerShell (Run as administrator).' }

if ($Uninstall) {
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
  Remove-Item -Recurse -Force $programDir, $dataDir -ErrorAction SilentlyContinue
  Write-Host 'Removed.'
  return
}

$existing = $null
$configPath = Join-Path $dataDir 'config.json'
if (Test-Path $configPath) { $existing = Get-Content -Raw $configPath | ConvertFrom-Json }

function Ask([string]$prompt, $default) {
  $suffix = if ($default) { " [$default]" } else { '' }
  $answer = Read-Host "$prompt$suffix"
  if ([string]::IsNullOrWhiteSpace($answer)) { $default } else { $answer.Trim() }
}

$url = Ask 'Server address (e.g. https://dundundun-mcp.fly.dev)' $existing.url
$unlock = Ask 'Unlock name, exactly as in the app (e.g. Fortnite)' $existing.unlock
$secure = Read-Host 'PC token (PC_STATUS_TOKEN)' -AsSecureString
$token = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
if ([string]::IsNullOrWhiteSpace($token)) { $token = $existing.token }
if (-not ($url -and $unlock -and $token)) { throw 'The address, the unlock name and the token are all required.' }

New-Item -ItemType Directory -Force $programDir, $dataDir | Out-Null
Copy-Item -Force (Join-Path $PSScriptRoot 'dundundun-pc-lock.ps1') $programDir

$processes = if ($existing.processes) { $existing.processes } else {
  @('FortniteClient-Win64-Shipping', 'FortniteClient-Win64-Shipping_BE', 'FortniteClient-Win64-Shipping_EAC', 'FortniteLauncher', 'EpicGamesLauncher')
}
[ordered]@{ url = $url; unlock = $unlock; token = $token; processes = $processes; intervalSeconds = 30 } |
  ConvertTo-Json | Set-Content -Path $configPath -Encoding UTF8

# The token is a secret: only SYSTEM and administrators may read the folder it is in.
icacls $dataDir /inheritance:r /grant:r 'SYSTEM:(OI)(CI)F' 'Administrators:(OI)(CI)F' | Out-Null

$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ('-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "{0}"' -f (Join-Path $programDir 'dundundun-pc-lock.ps1'))
$trigger = New-ScheduledTaskTrigger -AtStartup
$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
Start-ScheduledTask -TaskName $taskName

Write-Host "Installed. It checks every 30 seconds. Log: $dataDir\log.txt"
Write-Host 'Check it:  Get-Content "$env:ProgramData\dundundun-pc-lock\log.txt" -Tail 20'
