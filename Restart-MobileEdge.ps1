$ErrorActionPreference = 'Stop'
$pidFile = Join-Path $PSScriptRoot 'data\mobile-edge.pid'
if (Test-Path -LiteralPath $pidFile) {
    $edgeProcessId = [int](Get-Content -Raw -LiteralPath $pidFile)
    $edgeProcess = Get-CimInstance Win32_Process -Filter ('ProcessId=' + $edgeProcessId)
    $expectedEntry = Join-Path $PSScriptRoot 'mobile-edge.mjs'
    if ($edgeProcess) {
        if ($edgeProcess.Name -ne 'node.exe' -or -not $edgeProcess.CommandLine.Contains($expectedEntry)) {
            throw 'Entry PID belongs to a different process; refusing to stop it.'
        }
        Stop-Process -Id $edgeProcessId
        Wait-Process -Id $edgeProcessId -Timeout 10 -ErrorAction SilentlyContinue
    }
}
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'Start-MobileEdge.ps1')
if ($LASTEXITCODE -ne 0) { throw 'Mobile entry restart failed.' }
