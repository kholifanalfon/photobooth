@echo off
cd /d "%~dp0"
if not exist "node_modules" (
  echo Menginstall dependency Print Agent...
  call npm install
)
if not exist ".env" (
  echo File .env belum ditemukan! Salin .env.example menjadi .env dan isi SERVER_WS_URL serta PRINT_AGENT_TOKEN.
  pause
  exit /b 1
)
echo Menjalankan Photobooth Print Agent (Epson L3251)...
node index.js
pause
