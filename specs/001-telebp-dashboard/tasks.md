# Tasks: Tele-BP Blood Pressure Monitoring Dashboard

**Input**: Design documents from `/specs/001-telebp-dashboard/`
**Prerequisites**: `plan.md` (required), `spec.md` (required), `research.md`, `data-model.md`, `contracts/`

**Tests**: Unit and guardrail tests are included where specified in `plan.md` (`Zod` schema validation, signal quality, CSV export, and 100% AI safety guardrails).

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (e.g., `US1`, `US2`, `US3`)
- Exact file paths are included in every task description.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Project initialization and basic structure for `frontend/` and `backend/`

- [x] T001 Initialize Vite + React + TypeScript project and install core dependencies (`zustand`, `mqtt`, `zod`, `uplot`, `three`, `@react-three/fiber`, `@react-three/drei`, `motion`, `idb`, `lucide-react`) in `frontend/package.json`
- [x] T002 [P] Configure Tailwind CSS v4 and shadcn/ui base configuration in `frontend/src/index.css` and `frontend/components.json`
- [x] T003 [P] Configure Vitest and React Testing Library in `frontend/vitest.config.ts`
- [x] T004 [P] Initialize Phase 3 Hono backend package (`hono`, `@anthropic-ai/sdk`, `zod`) and Vitest config in `backend/package.json`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core infrastructure that MUST be complete before ANY user story can be implemented

- [x] T005 Define cyberpunk clinical-instrument design tokens (obsidian surfaces, cyan `#00F0FF` active glow, crimson `#FF2A6D` trigger warning, `tabular-nums` mono font, AA contrast pairs) in `frontend/src/styles/tokens.css`
- [x] T006 [P] Create shared TypeScript types and Zod schemas citing `data-model.md` (`DeviceState.deviceId`, `DeviceState.connectionStatus`, `DeviceState.deviceOnline`, `TelemetryReading.tekanan`, `TelemetryReading.selisih_raw`, `TelemetryReading.batas_tercapai`, `TelemetryReading.seq`, `DiagnosticLog.level`, `DiagnosticLog.category`) in `frontend/src/lib/types/telemetry.ts`
- [x] T007 [P] Implement `prefers-reduced-motion` hook and shared motion presets in `frontend/src/lib/motion/presets.ts`
- [x] T008 Create Indonesian application shell, navigation tabs (Beranda/Live, Sesi, Riwayat, Asisten, Diagnostik), and persistent uncalibrated-prototype disclaimer banner in `frontend/src/app/AppShell.tsx`

**Checkpoint**: Foundation ready — user story implementation can now begin.

---

## Phase 3: User Story 1 - Live Cuff Pressure, Cyberpunk 3D Arm & Connection Diagnostics (Priority: P1) 🎯 MVP

**Goal**: Stream 4 Hz MQTT telemetry over WebSocket, display live pressure readout + 60 s uPlot chart + diagnostics, and render an interactive cyberpunk 3D arm/hand + cuff that reacts to online/standby, inflation, and `batas_tercapai` trigger states (with 2D fallback).

**Independent Test**: Stream 4 Hz JSON to `telebp/tim01/tekanan` (or use built-in demo simulator); verify connection banner, 60 s chart, 3D cyber-arm cuff inflation, crimson trigger pulse on `batas_tercapai: true`, > 3 s offline detection, auto-reconnect, and Diagnostics raw payload logs.

### Implementation for User Story 1

- [x] T009 [P] [US1] Implement Zod payload validator and sequence-loss tracker per `contracts/mqtt-telemetry.md` and `data-model.md` (`TelemetryReading.tekanan`, `TelemetryReading.selisih_raw`, `TelemetryReading.batas_tercapai`, `TelemetryReading.seq`) in `frontend/src/lib/mqtt/validator.ts`
- [x] T010 [P] [US1] Write unit tests for valid/malformed telemetry payloads and `seq` gap detection in `frontend/tests/unit/mqtt-validator.test.ts`
- [x] T011 [US1] Implement MQTT over WebSocket client with exponential backoff reconnect and LWT `offline` handling in `frontend/src/lib/mqtt/client.ts` (depends on T009)
- [x] T012 [US1] Implement Zustand `telemetryStore` with `requestAnimationFrame` batching, 3000 ms offline watchdog (`DeviceState.deviceOnline` in `data-model.md`), and 500-entry `DiagnosticLog` ring buffer (`DiagnosticLog.level`, `DiagnosticLog.category` in `data-model.md`) in `frontend/src/stores/telemetryStore.ts`
- [x] T013 [P] [US1] Build live numeric pressure readout (`tabular-nums`), calibration badge ("Belum terkalibrasi"), and `batas_tercapai` stop-pumping alert banner in `frontend/src/components/telemetry/LiveReadout.tsx`
- [x] T014 [P] [US1] Build 60-second rolling cuff-pressure chart using `uPlot` in `frontend/src/components/telemetry/PressureChart.tsx`
- [x] T015 [P] [US1] Implement procedural cyberpunk 3D arm/hand + inflatable cuff rig reacting to `offline`, `standby`, `active_inflating`, `triggered_limit`, and `signal_degraded` states per `data-model.md` in `frontend/src/components/cyber-arm-3d/CyberArmScene.tsx`
- [x] T016 [US1] Create lazy-loaded 3D container with WebGL detection, DPR `[1, 1.5]`, `document.hidden` render pause, `OrbitControls`, and 2D SVG cyber-gauge fallback in `frontend/src/components/cyber-arm-3d/CyberArmViewport.tsx` (depends on T015)
- [x] T017 [P] [US1] Build Diagnostics screen with raw payload inspector, message rate (Hz), lost-packet counter, connection logs, and built-in 4 Hz demo telemetry simulator in `frontend/src/components/diagnostics/DiagnosticsView.tsx`
- [x] T018 [US1] Compose Live Dashboard view integrating connection status banner, `CyberArmViewport`, `LiveReadout`, and `PressureChart` in `frontend/src/app/pages/LiveDashboardPage.tsx`

**Checkpoint**: User Story 1 (MVP) is fully functional and independently testable.

---

## Phase 4: User Story 2 - Guided Measurement Session & History Export (Priority: P2)

**Goal**: Allow users to start a guided measurement session, record inflation/deflation curves, compute signal quality, save sessions to IndexedDB, filter history by date, and export CSV.

**Independent Test**: Start a session, stream a rise-and-fall curve, stop the session, verify saved summary (`peakPressure`, `durationMs`, `signalQuality`), filter by date in History, and download a valid CSV file.

### Implementation for User Story 2

- [x] T019 [P] [US2] Implement IndexedDB `sessions` repository and signal-quality evaluator citing `data-model.md` (`MeasurementSession.id`, `MeasurementSession.signalQuality`, `MeasurementSession.samples`) in `frontend/src/lib/storage/sessionRepo.ts`
- [x] T020 [P] [US2] Implement RFC 4180 CSV exporter for session summaries and samples in `frontend/src/lib/storage/csvExport.ts`
- [x] T021 [P] [US2] Write unit tests for signal-quality classification (`good`, `degraded`, `invalid`) and CSV escaping in `frontend/tests/unit/session-storage.test.ts`
- [x] T022 [US2] Implement Zustand `sessionStore` for active session recording, step-by-step Indonesian guidance state, and peak/duration tracking in `frontend/src/stores/sessionStore.ts` (depends on T012, T019)
- [x] T023 [P] [US2] Build Guided Session view (posture/cuff prep checklist, start/stop controls, live curve capture, and completion summary card) in `frontend/src/components/session/SessionView.tsx`
- [x] T024 [US2] Build History view with date-range filter, session detail curve modal, and CSV export button in `frontend/src/components/history/HistoryView.tsx` (depends on T019, T020)

**Checkpoint**: User Stories 1 and 2 both work independently.

---

## Phase 5: User Story 3 - Safe AI Health Assistant (Priority: P3)

**Goal**: Provide a streaming Indonesian AI health assistant backed by a thin Hono proxy with strict safety guardrails (no diagnosis, prototype disclaimer, emergency symptom escalation, invalid-signal refusal).

**Independent Test**: Send a normal session question, a poor-signal session question, and a red-flag symptom prompt to `POST /api/assistant/chat` and verify streaming responses and 100% guardrail enforcement.

### Implementation for User Story 3

- [x] T025 [P] [US3] Implement safety guardrail module (emergency symptom detector, invalid-signal gate, Indonesian system prompt) citing `contracts/ai-assistant-api.md` and `data-model.md` (`AssistantMessage.safetyFlag`) in `backend/src/guardrails/safety.ts`
- [x] T026 [P] [US3] Write 100% safety guardrail test suite (chest pain/stroke escalation, no-diagnosis check, invalid-signal refusal, rate-limit check) in `backend/tests/guardrails.test.ts`
- [x] T027 [US3] Implement Hono streaming SSE endpoint `POST /api/assistant/chat` with Zod validation, per-client rate limiting, and Claude API integration in `backend/src/routes/assistant.ts` (depends on T025)
- [x] T028 [US3] Build Indonesian AI Assistant chat UI with session context card, streaming message view, and optional logging consent toggle citing `data-model.md` (`AssistantMessage.role`) in `frontend/src/components/assistant/AssistantView.tsx` (depends on T022, T027)

**Checkpoint**: All three user stories are independently functional.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Performance, accessibility, and end-to-end validation across all stories

- [x] T029 [P] Verify initial JS bundle size `< 250 KB` gzip (with 3D chunk lazy-loaded) and 3D asset budget `< 500 KB` via Vite build analyzer in `frontend/vite.config.ts`
- [x] T030 [P] Add ARIA labels for live pressure gauge/3D viewport and verify WCAG AA contrast across dark cyberpunk theme in `frontend/src/components/cyber-arm-3d/CyberArmViewport.tsx`
- [ ] T031 Run Playwright responsive checks (desktop 1280px & mobile 360px) and execute all scenarios in `specs/001-telebp-dashboard/quickstart.md`

---

## Dependencies & Execution Order

### Phase Dependencies
- **Setup (Phase 1)** → **Foundational (Phase 2)**: Phase 2 blocks all user stories.
- **User Story 1 (Phase 3 - P1 MVP)**: Starts immediately after Phase 2.
- **User Story 2 (Phase 4 - P2)**: Starts after Phase 2 (reads live stream from `telemetryStore` when available, independently testable with simulated curves).
- **User Story 3 (Phase 5 - P3)**: Backend (`T025`–`T027`) can run in parallel with Phase 3/4; frontend chat (`T028`) integrates with `sessionStore`.
- **Polish (Phase 6)**: Runs after desired user stories are complete.

### Parallel Opportunities
- `T002`, `T003`, `T004` can run in parallel during Setup.
- `T006`, `T007` can run in parallel during Foundational.
- Within **US1**: `T009`, `T010`, `T013`, `T014`, `T015`, `T017` can all be developed in parallel.
- Within **US2**: `T019`, `T020`, `T021`, `T023` can run in parallel.
- Within **US3**: `T025`, `T026` can run in parallel with frontend work.

## Implementation Strategy

### MVP First (User Story 1 Only)
1. Complete Phase 1 (Setup) + Phase 2 (Foundational).
2. Complete Phase 3 (User Story 1: Live MQTT + 60 s uPlot + Cyberpunk 3D Arm + Diagnostics).
3. Validate end-to-end with ESP32 or built-in 4 Hz simulator before moving to Phase 4 (Sessions/History) and Phase 5 (AI Assistant).
