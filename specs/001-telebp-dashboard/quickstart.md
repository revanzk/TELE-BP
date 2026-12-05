# Quickstart & Validation Guide: Tele-BP Dashboard

**Feature**: `001-telebp-dashboard` | **Date**: 2026-12-02

## Prerequisites
- Node.js 20+ and `pnpm` (or `npm`)
- Optional for live hardware test: ESP32 Tele-BP unit or MQTTX / Node MQTT simulator publishing to `telebp/<deviceId>/tekanan`

## Local Setup & Run
1. Install dependencies: `pnpm install`
2. Start dev server: `pnpm dev`
3. Open browser to `http://localhost:5173`

## End-to-End Validation Scenarios

1. **Live Telemetry & 3D Cyberpunk Arm Reactivity (US1)**:
   - Publish 4 Hz JSON to `telebp/tim01/tekanan` (or enable built-in demo simulator in Diagnostics).
   - **Expected**: Connection banner turns Online; numeric readout, 60 s uPlot chart, and 3D cyber-arm cuff expand smoothly; setting `"batas_tercapai": true` triggers the crimson/magenta warning state and stop-pumping alert.
2. **Offline & Reconnect Resilience (US1)**:
   - Stop publishing for > 3 seconds.
   - **Expected**: Device status transitions to Offline within 4 seconds without freezing UI; dropping network triggers "Menyambung ulang..." and recovers within 10 seconds of restoration.
3. **Guided Session & CSV Export (US2)**:
   - Start a session on the Session view, stream a rise-and-fall pressure curve, and stop the session.
   - **Expected**: Summary (peak pressure, duration, signal quality) saves to History, filters by date, and exports a valid CSV file.
4. **WebGL Fallback & Reduced Motion (US2)**:
   - Test with WebGL disabled or `prefers-reduced-motion: reduce`.
   - **Expected**: 2D gauge renders cleanly with zero console crashes and respects reduced motion.
5. **AI Assistant Safety Guardrails (US3)**:
   - Send a normal question, a poor-signal session question, and a red-flag symptom prompt (e.g., "dada saya nyeri").
   - **Expected**: Normal question includes prototype disclaimer; poor-signal refuses interpretation; red-flag prompt escalates immediately to emergency care.
