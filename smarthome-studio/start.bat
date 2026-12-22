
@echo off
setlocal
pushd "%~dp0" || exit /b 1
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%CD%\start-studio.ps1"
set "studioExit=%ERRORLEVEL%"
popd
if not "%studioExit%"=="0" pause
exit /b %studioExit%
