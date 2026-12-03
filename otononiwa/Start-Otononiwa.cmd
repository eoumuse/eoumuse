@echo off
setlocal
cd /d "%~dp0"
title Otononiwa
if not exist "runtime\node.exe" (
  echo Extract the whole ZIP before starting Otononiwa.
  pause
  exit /b 1
)
"%~dp0runtime\node.exe" "%~dp0server.mjs" --open
if errorlevel 1 pause
