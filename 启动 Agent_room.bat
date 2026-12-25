@echo off
REM Windows: double-click this file to start Agent Room
cd /d "%~dp0"
if exist "runtime\node.exe" (
  set "PATH=%~dp0runtime;%PATH%"
  node cli.js %*
  goto :eof
)
where node >nul 2>nul
if errorlevel 1 (
  echo Need Node.js 18 or newer: https://nodejs.org/
  echo Install Node.js, then double-click this file again.
  pause
  exit /b 1
)
node cli.js %*
