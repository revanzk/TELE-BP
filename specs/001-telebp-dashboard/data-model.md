# Data Model: Tele-BP Dashboard

**Feature**: `001-telebp-dashboard` | **Date**: 2026-12-02

## Entities & Schemas

### 1. Device (`DeviceState`)
Represents the active physical Tele-BP unit monitored by the dashboard.

| Field | Type | Constraints / Notes |
|-------|------|---------------------|
| `deviceId` | `string` | Non-guessable ID (default configurable for dev, e.g. `tim01` -> production random ID) |
| `connectionStatus` | `'disconnected' \| 'connecting' \| 'connected' \| 'reconnecting' \| 'error'` | Broker WebSocket state |
| `deviceOnline` | `boolean` | `true` if LWT is `online` AND last valid message age <= 3000 ms |
| `lastSeenAt` | `number \| null` | Epoch ms of last valid telemetry message |
| `firmwareVersion` | `string \| null` | From `fw` field (optional in Phase 0) |
| `isCalibrated` | `boolean` | `false` by default; `true` only after reference manometer calibration |
| `calibrationFactor` | `number` | Multiplier applied to raw/uncalibrated value (default `1.0`) |

### 2. Telemetry Reading (`TelemetryReading`)
Incoming 4 Hz MQTT payload validated via Zod.

| Field | Type | Constraints / Notes |
|-------|------|---------------------|
| `tekanan` | `number` | Finite number (`selisih_raw / 3500` when uncalibrated) |
| `selisih_raw` | `number` | Integer raw HX710B delta |
| `batas_tercapai` | `boolean` | `true` when cuff pressure reaches target limit |
| `ts` | `number \| undefined` | Optional device Unix/epoch timestamp (NTP) |
| `seq` | `number \| undefined` | Optional monotonic sequence number for packet-loss tracking |
| `fw` | `string \| undefined` | Optional firmware version string |
| `receivedAt` | `number` | Client-side `Date.now()` when message arrived |

### 3. Measurement Session (`MeasurementSession`)
Persisted in IndexedDB (`sessions` store).

| Field | Type | Constraints / Notes |
|-------|------|---------------------|
| `id` | `string` | UUID v4 |
| `deviceId` | `string` | Associated device ID |
| `startedAt` | `number` | Epoch ms |
| `endedAt` | `number \| null` | Epoch ms when stopped (`null` while active) |
| `durationMs` | `number` | `endedAt - startedAt` |
| `peakPressure` | `number` | Maximum `tekanan` recorded in session |
| `limitReached` | `boolean` | Whether `batas_tercapai` triggered during session |
| `isCalibrated` | `boolean` | Calibration state at time of measurement |
| `signalQuality` | `'good' \| 'degraded' \| 'invalid'` | Computed from packet loss rate, >3s gaps, and implausible spikes |
| `samples` | `Array<{ t: number; p: number; limit: boolean }>` | Relative offset `t` (ms), pressure `p`, limit flag |
| `notes` | `string` | Optional user note |

### 4. Diagnostic Log Entry (`DiagnosticLog`)
Ring buffer in memory (last 500 entries) for the Diagnostics screen.

| Field | Type | Constraints / Notes |
|-------|------|---------------------|
| `id` | `string` | Unique log entry ID |
| `timestamp` | `number` | Epoch ms |
| `level` | `'info' \| 'warn' \| 'error'` | Severity |
| `category` | `'mqtt' \| 'schema' \| 'sequence' \| 'device'` | Event source |
| `message` | `string` | Human-readable summary |
| `rawPayload` | `string \| undefined` | Raw JSON/text for malformed or debug packets |

### 5. Assistant Conversation (`AssistantMessage`)
In-memory (or consented local persistence) chat thread for Phase 3.

| Field | Type | Constraints / Notes |
|-------|------|---------------------|
| `id` | `string` | UUID |
| `sessionId` | `string \| null` | Linked session context |
| `role` | `'user' \| 'assistant'` | Speaker |
| `content` | `string` | Indonesian plain-language response |
| `createdAt` | `number` | Epoch ms |
| `safetyFlag` | `'none' \| 'emergency_escalation' \| 'invalid_signal_refusal'` | Guardrail trigger tag |

## State Transitions

### 3D Cyber-Arm & Cuff Visual State
- `offline`: Device offline (`!deviceOnline`) → Dimmed obsidian wireframe, no pulse.
- `standby`: Device online, no active session & low baseline pressure → Calm cyan (`#00F0FF`) circuit glow.
- `active_inflating`: Session active or pressure rising above baseline (`!batas_tercapai`) → Radial cuff expansion proportional to `tekanan`, active cyan/teal energy rings.
- `triggered_limit`: `batas_tercapai === true` → High-contrast crimson/magenta (`#FF2A6D`) warning pulse, expanding shockwave ring, stop-pumping HUD alert.
- `signal_degraded`: Gap > 3s during active session → Amber warning state, prompt to check cuff/device connection.
