<#
  Closes Fortnite while the dundundun unlock is locked.

  Runs as a scheduled task under SYSTEM (install.ps1 sets it up), asks the
  dundundun server every `intervalSeconds` whether the unlock is open, and stops the
  game's processes whenever it isn't. Windows PowerShell 5.1 is enough.

  Rules it follows (pc/README.md has the reasons):
  - Anything but a clear "open" counts as locked: a wrong name, a bad token, a
    server error, no answer at all.
  - The one exception is a server that can't be reached: the last "open" answer is
    kept until its validUntil (the start of the next logical day), so a Wi-Fi drop
    mid-match doesn't kill the game. After that it is locked again.
#>
param(
  [string]$ConfigPath = (Join-Path $env:ProgramData 'dundundun-pc-lock\config.json')
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$logPath = Join-Path (Split-Path $ConfigPath) 'log.txt'

function Write-Log([string]$message) {
  $line = '{0:yyyy-MM-dd HH:mm:ss} {1}' -f (Get-Date), $message
  try {
    Add-Content -Path $logPath -Value $line
    # Keep the log small: past 200 KB, keep the newest 500 lines.
    if ((Get-Item $logPath).Length -gt 200KB) {
      Set-Content -Path $logPath -Value (Get-Content $logPath -Tail 500)
    }
  } catch { }
}

function Read-Config {
  $c = Get-Content -Raw -Path $ConfigPath | ConvertFrom-Json
  foreach ($key in 'url', 'token', 'unlock') {
    if (-not $c.$key) { throw "config.json is missing '$key'." }
  }
  if (-not $c.processes) { $c | Add-Member -NotePropertyName processes -NotePropertyValue @() }
  if (-not $c.intervalSeconds) { $c | Add-Member -NotePropertyName intervalSeconds -NotePropertyValue 30 }
  $c
}

# 'open' | 'locked' | 'unreachable'
function Get-UnlockState($config) {
  $uri = '{0}/pc/status?unlock={1}' -f $config.url.TrimEnd('/'), [uri]::EscapeDataString($config.unlock)
  try {
    $answer = Invoke-RestMethod -Uri $uri -Headers @{ Authorization = "Bearer $($config.token)" } -TimeoutSec 10
  } catch {
    $response = $_.Exception.Response
    if ($response) {
      # The server answered and said no (bad token, unknown unlock, error): locked, not "unreachable".
      Write-Log ("Server said {0}; treating as locked." -f [int]$response.StatusCode)
      return @{ state = 'locked'; validUntil = $null }
    }
    return @{ state = 'unreachable'; validUntil = $null }
  }
  if ($answer.open -eq $true) {
    return @{ state = 'open'; validUntil = [datetime]::Parse($answer.validUntil).ToUniversalTime() }
  }
  @{ state = 'locked'; validUntil = $null }
}

$lastOpenUntil = $null
$lastState = $null

while ($true) {
  try {
    $config = Read-Config
    $result = Get-UnlockState $config

    switch ($result.state) {
      'open' { $lastOpenUntil = $result.validUntil; $effective = 'open' }
      'locked' { $lastOpenUntil = $null; $effective = 'locked' }
      default {
        if ($lastOpenUntil -and (Get-Date).ToUniversalTime() -lt $lastOpenUntil) { $effective = 'open' }
        else { $effective = 'locked' }
      }
    }

    $label = if ($result.state -eq 'unreachable') { "$effective (server unreachable)" } else { $effective }
    if ($label -ne $lastState) { Write-Log "State: $label"; $lastState = $label }

    if ($effective -eq 'locked') {
      foreach ($name in $config.processes) {
        # Accept 'Foo' or 'Foo.exe'.
        $bare = $name -replace '\.exe$', ''
        $running = Get-Process -Name $bare -ErrorAction SilentlyContinue
        if ($running) {
          $running | Stop-Process -Force -ErrorAction SilentlyContinue
          Write-Log "Stopped $bare"
        }
      }
    }
    $wait = [Math]::Max(10, [int]$config.intervalSeconds)
  } catch {
    # A broken config must not turn the lock off by crashing the loop: log it and keep going.
    Write-Log "Error: $($_.Exception.Message)"
    $wait = 30
  }
  Start-Sleep -Seconds $wait
}
