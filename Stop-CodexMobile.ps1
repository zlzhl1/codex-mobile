$ErrorActionPreference = 'Stop'
$edgePidFile = Join-Path $PSScriptRoot 'data\mobile-edge.pid'
if (Test-Path -LiteralPath $edgePidFile) {
    $edgeProcessId = [int](Get-Content -Raw -LiteralPath $edgePidFile)
    $edgeProcess = Get-CimInstance Win32_Process -Filter ('ProcessId=' + $edgeProcessId)
    $expectedEdge = Join-Path $PSScriptRoot 'mobile-edge.mjs'
    if ($edgeProcess -and $edgeProcess.Name -eq 'node.exe' -and $edgeProcess.CommandLine.Contains($expectedEdge)) {
        Stop-Process -Id $edgeProcessId
        Write-Output 'Mobile entry stopped.'
    } elseif ($edgeProcess) { throw 'Entry PID belongs to a different program; refusing to stop it.' }
}
$pidFile = Join-Path $PSScriptRoot 'data\server.pid'
if (-not (Test-Path -LiteralPath $pidFile)) { Write-Output 'Codex Mobile is not running.'; exit 0 }
$mobileProcessId = [int](Get-Content -Raw -LiteralPath $pidFile)
$mobileProcess = Get-CimInstance Win32_Process -Filter ('ProcessId=' + $mobileProcessId)
$expectedServer = Join-Path $PSScriptRoot 'server.mjs'
if ($mobileProcess -and $mobileProcess.Name -eq 'node.exe' -and $mobileProcess.CommandLine.Contains($expectedServer)) {
    # The backend is a child of this one dedicated Node process.
    $children = Get-CimInstance Win32_Process -Filter ('ParentProcessId=' + $mobileProcessId)
    foreach ($child in $children) {
        if ($child.Name -eq 'codex.exe' -and $child.CommandLine -match 'app-server') { Stop-Process -Id $child.ProcessId -ErrorAction SilentlyContinue }
    }
    Stop-Process -Id $mobileProcessId
    Write-Output 'Codex Mobile stopped.'
} elseif ($mobileProcess) { throw 'PID belongs to a different program; refusing to stop it.' }
