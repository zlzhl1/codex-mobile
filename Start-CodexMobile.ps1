$ErrorActionPreference = 'Stop'
$projectDir = $PSScriptRoot
$config = Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $projectDir 'config.json') | ConvertFrom-Json
$dataDir = Join-Path $projectDir 'data'
New-Item -ItemType Directory -Path $dataDir -Force | Out-Null
$backendRunning = $false
try {
    $health = Invoke-RestMethod -Uri ('http://127.0.0.1:' + $config.port + '/healthz') -TimeoutSec 2
    $backendRunning = [bool]$health.ok
} catch {}
if ($backendRunning) {
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $projectDir 'Start-MobileEdge.ps1')
    if ($LASTEXITCODE -ne 0) { throw 'Mobile entry failed to start.' }
    Write-Output 'Codex Mobile is already running.'; exit 0
}
$nodeExe = (Get-Command node -ErrorAction Stop).Source
$serverFile = Join-Path $projectDir 'server.mjs'
$serverProcess = Start-Process -FilePath $nodeExe -ArgumentList @('"' + $serverFile + '"') -WorkingDirectory $projectDir -WindowStyle Hidden -RedirectStandardOutput (Join-Path $dataDir 'stdout.log') -RedirectStandardError (Join-Path $dataDir 'stderr.log') -PassThru
for ($attempt = 0; $attempt -lt 20; $attempt++) {
    Start-Sleep -Milliseconds 500
    if ($serverProcess.HasExited) { throw 'Codex Mobile failed to start. See data/stderr.log.' }
    try {
        $health = Invoke-RestMethod -Uri ('http://127.0.0.1:' + $config.port + '/healthz') -TimeoutSec 2
        if ($health.ok) { break }
    } catch {}
}
if (-not $health.ok) { throw 'Startup timed out. See data/stderr.log.' }
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $projectDir 'Start-MobileEdge.ps1')
if ($LASTEXITCODE -ne 0) { throw 'Mobile entry failed to start.' }
Write-Output ('Codex Mobile started. PID: ' + $serverProcess.Id)
