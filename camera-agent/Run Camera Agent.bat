@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not defined _PB_MAX (
  set _PB_MAX=1
  where wt.exe >nul 2>nul
  if not errorlevel 1 (
    wt.exe -M cmd /k "%~f0"
    exit /b
  )
  start "" /max "%~f0"
  exit /b
)
if exist "photobooth-agent-windows-amd64.exe" (
  "photobooth-agent-windows-amd64.exe"
) else if exist "dist\photobooth-agent-windows-amd64.exe" (
  "dist\photobooth-agent-windows-amd64.exe"
) else if exist "dist\camera-agent-windows-amd64.exe" (
  "dist\camera-agent-windows-amd64.exe"
) else if exist "camera-agent.exe" (
  "camera-agent.exe"
) else (
  echo Binary photobooth-agent-windows-amd64.exe belum ditemukan. Jalankan build.sh dulu.
)
echo.
pause
