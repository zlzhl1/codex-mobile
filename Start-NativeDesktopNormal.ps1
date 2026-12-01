$ErrorActionPreference = 'Stop'
$config = Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $PSScriptRoot 'config.json') | ConvertFrom-Json
$appDirectory = Split-Path -Parent (Split-Path -Parent $config.codexExecutable)
$desktopExe = @('ChatGPT.exe','Codex.exe') | ForEach-Object { Join-Path $appDirectory $_ } | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if (-not $desktopExe) { throw 'Native desktop executable not found.' }
if (Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $desktopExe }) { throw 'Exit the existing native app before starting normal mode.' }
Remove-Item Env:\CODEX_APP_SERVER_WS_URL -ErrorAction SilentlyContinue
Start-Process -FilePath $desktopExe -WorkingDirectory $appDirectory -WindowStyle Normal
