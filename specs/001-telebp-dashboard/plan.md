# Implementation Plan: Tele-BP Blood Pressure Monitoring Dashboard

**Branch**: `001-telebp-dashboard` | **Date**: 2026-12-02 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/001-telebp-dashboard/spec.md` + user direction for an interactive cyberpunk 3D arm/hand + cuff visualization that reacts when the device is active or triggered.

## Summary

Build a responsive Indonesian-language web dashboard for Tele-BP that streams 4 Hz cuff-pressure telemetry over MQTT WebSocket, renders an interactive **cyberpunk 3D arm/hand + inflatable cuff** (reacting in real time to online/standby, inflation pressure, and `batas_tercapai` trigger states with a 2D fallback), records guided measurement sessions in IndexedDB with CSV export, provides a live Diagnostics panel, and integrates a safety-bounded AI health assistant via a thin backend proxy.

## Technical Context

**Language/Version**: TypeScript 5.x (React 19, Vite 6), Node.js 20+ (Hono backend proxy for Phase 3)  
**Primary Dependencies**: Tailwind CSS v4, shadcn/ui, Zustand, `mqtt` (mqtt.js over WebSocket), `zod`, `uPlot`, `three`, `@react-three/fiber`, `@react-three/drei`, `motion` (Framer Motion), `idb` (IndexedDB), `@anthropic-ai/sdk` (backend Phase 3)  
**Storage**: Browser IndexedDB for MVP measurement sessions & curve history (no login required); optional Supabase/Postgres sync deferred to v2  
**Testing**: Vitest + React Testing Library (unit/schema/store/guardrail tests), Playwright (end-to-end & responsive viewport verification)  
**Target Platform**: Modern desktop & mobile browsers (Chrome, Edge, Safari, Firefox; viewport >= 360 px)  
**Project Type**: Web application (Vite SPA frontend + lightweight Hono API proxy for Phase 3 AI Assistant)  
**Performance Goals**: < 1 s telemetry-to-screen latency; 60 fps desktop / >= 30 fps mid-range mobile at 4 Hz; < 3 s fast-3G initial load; < 250 KB gzip initial JS bundle (3D lazy-loaded); 3D assets < 500 KB; DPR clamped `[1, 1.5]`  
**Constraints**: Indonesian UI for MVP; uncalibrated prototype disclaimer required; `prefers-reduced-motion` & WebGL 2D fallback; API keys strictly server-side; AA contrast compliance (even in cyberpunk dark theme)  
**Scale/Scope**: Single-device-per-view MVP; 5 core screens (Beranda/Live, Sesi, Riwayat, Asisten, Diagnostik)

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- `.specify/memory/constitution.md` is currently unratified template boilerplate; standard engineering gates applied from PRD & Spec:
  - **Simplicity & MVP Scope**: Anonymous device-scoped storage in IndexedDB; no premature auth or systolic/diastolic estimation.
  - **Test-First / Verifiability**: Zod schema validation, packet-loss tracking, and AI safety guardrail tests required before release.
  - **Performance & Accessibility Gate**: Lazy-loaded 3D, `uPlot` canvas charting, `requestAnimationFrame` state batching, AA contrast on dark cyberpunk palette, and 2D fallback.
  - **Security & Privacy Gate**: Zero credentials in frontend or git; WSS/TLS for production MQTT; server-side Claude API proxy.

## Project Structure

### Documentation (this feature)

```text
specs/001-telebp-dashboard/
├── plan.md              # This file
├── research.md          # Phase 0 technical decisions
├── data-model.md        # Entities, schemas, and 3D visual state transitions
├── quickstart.md        # End-to-end validation scenarios
├── contracts/
│   ├── mqtt-telemetry.md
│   └── ai-assistant-api.md
└── tasks.md             # Phase 2 output (/speckit-tasks)
```

### Source Code (repository root)

```text
frontend/
├── src/
│   ├── app/                  # Router, layout shell, disclaimer banner, theme tokens
│   ├── components/
│   │   ├── ui/               # shadcn/ui primitives
│   │   ├── cyber-arm-3d/     # Lazy-loaded Three.js/R3F cyberpunk arm + cuff + 2D fallback
│   │   ├── telemetry/        # Live numeric readout (tabular-nums), uPlot 60s chart, status badge
│   │   ├── session/          # Guided measurement steps, start/stop controls, summary card
│   │   ├── history/          # Session list, date filter, detail modal, CSV exporter
│   │   ├── assistant/        # AI chat UI + safety notices
│   │   └── diagnostics/      # Raw payload inspector, Hz counter, sequence loss & demo simulator
│   ├── lib/
│   │   ├── mqtt/             # mqtt.js client, backoff reconnect, Zod validator
│   │   ├── storage/          # IndexedDB session repository & CSV formatter
│   │   └── motion/           # Reduced-motion helpers & consistent easing presets
│   └── stores/               # Zustand stores (telemetryStore, sessionStore, diagnosticsStore)
└── tests/
    ├── unit/                 # Schema validation, signal quality, CSV export, state transitions
    └── e2e/                  # Playwright flows & 360px/desktop visual checks

backend/                      # Phase 3: Hono API proxy for AI Assistant
├── src/
│   ├── routes/assistant.ts   # Streaming SSE endpoint + rate limiting
│   └── guardrails/           # Emergency symptom detector, invalid-signal refusal, system prompt
└── tests/
    └── guardrails.test.ts    # 100% safety scenario suite
```

**Structure Decision**: Two-part web structure (`frontend/` for Phases 1–2 immediate live dashboard, 3D cyber-arm, sessions, and diagnostics; `backend/` added in Phase 3 for secure Claude API streaming and safety guardrails).

## Complexity Tracking

No unjustified complexity; `backend/` is strictly deferred to Phase 3 and isolated to the AI Assistant proxy so Phases 1–2 run as a zero-backend static SPA.
