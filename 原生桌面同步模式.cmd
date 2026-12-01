@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Start-NativeDesktopSync.ps1"
if errorlevel 1 pause
