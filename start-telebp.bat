@echo off
title Tele-BP Launcher
echo ==========================================
echo   Menjalankan Tele-BP Dashboard + Backend
echo ==========================================
echo.

:: Jalankan backend AI Assistant di jendela terpisah
start "Tele-BP Backend (8787)" cmd /k "cd /d %~dp0backend && pnpm run dev"

:: Jalankan frontend Vite di jendela terpisah
start "Tele-BP Frontend (5173)" cmd /k "cd /d %~dp0frontend && pnpm run dev"

:: Tunggu sebentar lalu buka dashboard di browser default
timeout /t 3 /nobreak >nul
start "" "http://localhost:5173"

echo Dashboard dibuka di http://localhost:5173
echo Tutup jendela Backend dan Frontend jika sudah selesai.
