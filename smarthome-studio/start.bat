
@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-studio.ps1"
set "studioExit=%ERRORLEVEL%"
if not "%studioExit%"=="0" pause
exit /b %studioExit%
