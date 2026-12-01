$ErrorActionPreference = 'Stop'
$projectDir = $PSScriptRoot
$config = Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $projectDir 'config.json') | ConvertFrom-Json
$appDirectory = Split-Path -Parent (Split-Path -Parent $config.codexExecutable)
$desktopExe = @('ChatGPT.exe','Codex.exe') | ForEach-Object { Join-Path $appDirectory $_ } | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if (-not $desktopExe) { throw 'The installed native desktop executable was not found.' }
$running = Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $desktopExe }
if ($running) { throw 'Exit the native ChatGPT/Codex app normally, including its tray process, then run this launcher again.' }
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $projectDir 'Start-CodexMobile.ps1')
if ($LASTEXITCODE -ne 0) { throw 'Could not start the shared backend.' }
$connectionFile = Join-Path $projectDir 'data\desktop-connection.json'
if (-not (Test-Path -LiteralPath $connectionFile)) { throw 'Update the shared backend before starting the native desktop.' }
$connection = Get-Content -Raw -Encoding UTF8 -LiteralPath $connectionFile | ConvertFrom-Json
$env:CODEX_APP_SERVER_WS_URL = $connection.websocketUrl
Remove-Item Env:\CODEX_APP_SERVER_FORCE_CLI -ErrorAction SilentlyContinue
$env:NO_PROXY = (@($env:NO_PROXY -split ',' | Where-Object { $_ }) + @('127.0.0.1','localhost') | Select-Object -Unique) -join ','
$startedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
Start-Process -FilePath $desktopExe -WorkingDirectory $appDirectory -WindowStyle Normal | Out-Null
for ($attempt = 0; $attempt -lt 30; $attempt++) {
    Start-Sleep -Milliseconds 1000
    $statusFile = Join-Path $projectDir 'data\native-status.json'
    if (Test-Path -LiteralPath $statusFile) {
        $status = Get-Content -Raw -Encoding UTF8 -LiteralPath $statusFile | ConvertFrom-Json
        if ($status.desktopConnected -and $status.at -ge $startedAt) {
            Write-Output 'Native desktop initialized on the shared backend.'
            exit 0
        }
    }
}
throw 'The native desktop has not initialized the shared connection. Keep the app open and inspect the desktop or backend logs.'
