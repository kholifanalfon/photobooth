@echo off
chcp 65001 >nul
cd /d "%~dp0"
if exist "dist\camera-agent-windows-amd64.exe" (
  "dist\camera-agent-windows-amd64.exe"
) else if exist "camera-agent.exe" (
  "camera-agent.exe"
) else (
  echo Binary camera-agent.exe belum ditemukan. Jalankan build.sh dulu.
)
echo.
pause
