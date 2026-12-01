@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Start-NativeDesktopNormal.ps1"
if errorlevel 1 pause
