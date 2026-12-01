$ErrorActionPreference = 'Stop'
$projectDir = $PSScriptRoot
$dataDir = Join-Path $projectDir 'data'
$edge = Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $dataDir 'mobile-edge.json') | ConvertFrom-Json
try {
    $health = Invoke-RestMethod -Uri ('http://127.0.0.1:' + $edge.port + '/healthz') -TimeoutSec 2
    if ($health.ok) { Write-Output 'Mobile entry is already running.'; exit 0 }
} catch {}
$nodeExe = (Get-Command node -ErrorAction Stop).Source
$entry = Join-Path $projectDir 'mobile-edge.mjs'
$edgeProcess = Start-Process -FilePath $nodeExe -ArgumentList @('"' + $entry + '"') -WorkingDirectory $projectDir -WindowStyle Hidden -RedirectStandardOutput (Join-Path $dataDir 'edge-stdout.log') -RedirectStandardError (Join-Path $dataDir 'edge-stderr.log') -PassThru
for ($attempt = 0; $attempt -lt 20; $attempt++) {
    Start-Sleep -Milliseconds 500
    if ($edgeProcess.HasExited) { throw 'Mobile entry failed to start. See data/edge-stderr.log.' }
    try {
        $health = Invoke-RestMethod -Uri ('http://127.0.0.1:' + $edge.port + '/healthz') -TimeoutSec 2
        if ($health.ok) { Write-Output ('Mobile entry started. PID: ' + $edgeProcess.Id); exit 0 }
    } catch {}
}
throw 'Mobile entry startup timed out.'
