#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "=========================================="
echo "  Menjalankan Tele-BP Dashboard + Backend"
echo "=========================================="
echo ""

# Pilih package manager (prioritas pnpm, fallback ke npm)
if command -v pnpm >/dev/null 2>&1; then
  PKG_MGR="pnpm"
elif command -v npm >/dev/null 2>&1; then
  PKG_MGR="npm"
  echo "[Info] pnpm tidak ditemukan, menggunakan npm."
else
  echo "[Error] Node.js / pnpm / npm belum terpasang. Install Node.js terlebih dahulu."
  exit 1
fi

# Install dependency otomatis jika folder node_modules belum ada
if [ ! -d "$SCRIPT_DIR/backend/node_modules" ]; then
  echo "[Setup] Menginstall dependency backend..."
  (cd "$SCRIPT_DIR/backend" && "$PKG_MGR" install)
fi

if [ ! -d "$SCRIPT_DIR/frontend/node_modules" ]; then
  echo "[Setup] Menginstall dependency frontend..."
  (cd "$SCRIPT_DIR/frontend" && "$PKG_MGR" install)
fi

BACKEND_PID=""
FRONTEND_PID=""

cleanup() {
  echo ""
  echo "Menghentikan Tele-BP Backend & Frontend..."
  if [ -n "$BACKEND_PID" ] && kill -0 "$BACKEND_PID" 2>/dev/null; then
    kill "$BACKEND_PID" 2>/dev/null || true
  fi
  if [ -n "$FRONTEND_PID" ] && kill -0 "$FRONTEND_PID" 2>/dev/null; then
    kill "$FRONTEND_PID" 2>/dev/null || true
  fi
  wait 2>/dev/null || true
  echo "Selesai."
}

trap cleanup INT TERM EXIT

# Jalankan backend AI Assistant (port 8787)
(
  cd "$SCRIPT_DIR/backend"
  "$PKG_MGR" run dev
) &
BACKEND_PID=$!

# Jalankan frontend Vite (port 5173)
(
  cd "$SCRIPT_DIR/frontend"
  "$PKG_MGR" run dev
) &
FRONTEND_PID=$!

# Tunggu sebentar lalu buka dashboard di browser default (jika ada GUI)
sleep 3
URL="http://localhost:5173"
if command -v xdg-open >/dev/null 2>&1; then
  xdg-open "$URL" >/dev/null 2>&1 || true
elif command -v open >/dev/null 2>&1; then
  open "$URL" >/dev/null 2>&1 || true
fi

echo ""
echo "Dashboard tersedia di: $URL"
echo "Backend API tersedia di: http://localhost:8787"
echo "Tekan Ctrl+C untuk menghentikan keduanya."
echo ""

wait
