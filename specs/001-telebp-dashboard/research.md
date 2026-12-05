# Research & Technical Decisions: Tele-BP Dashboard

**Feature**: `001-telebp-dashboard` | **Date**: 2026-12-02

## 1. Frontend Stack & Bundling Strategy

- **Decision**: Vite + React 19 + TypeScript + Tailwind CSS v4 + shadcn/ui + Zustand.
- **Rationale**: Vite produces fast builds with fine-grained code-splitting (`React.lazy`), keeping the initial bundle under 250 KB gzip (excluding lazy-loaded 3D). React + TypeScript + Zustand cleanly separates high-frequency 4 Hz MQTT telemetry state from UI rendering (via transient/frame-batched updates).
- **Alternatives considered**: Next.js (unnecessary SSR overhead for a real-time WebSocket SPA); vanilla Three.js without React (harder to synchronize with shadcn/ui panels and session state).

## 2. Real-Time Telemetry Transport (MQTT over WebSocket)

- **Decision**: `mqtt.js` connecting over `wss://broker.emqx.io:8084/mqtt` (HTTPS) or `ws://broker.emqx.io:8083/mqtt` (local dev), with exponential backoff reconnect and Zod schema validation.
- **Rationale**: Browsers cannot open raw TCP port 1883; MQTT over WebSocket works directly from the browser with zero proxy latency. Zod validation ensures malformed ESP32 JSON payloads are logged to Diagnostics without crashing the UI.
- **Alternatives considered**: Custom WebSocket relay server (adds extra hop and latency for MVP Phase 1; still compatible with Phase 3 backend if needed).

## 3. High-Frequency Charting (4 Hz Rolling Window)

- **Decision**: `uPlot` for the 60-second rolling cuff-pressure line chart, with `requestAnimationFrame` batching in Zustand.
- **Rationale**: `uPlot` renders canvas-based time-series at 60 fps with minimal memory allocation, easily handling 240+ points (60 s × 4 Hz) or full session curves without DOM/SVG layout thrashing.
- **Alternatives considered**: Recharts / Chart.js (SVG/heavy redraws can drop frames on mid-range mobile devices during continuous 4 Hz updates).

## 4. Interactive Cyberpunk 3D Arm + Cuff Visualization

- **Decision**: Procedural + modular 3D Cyber-Arm & Cuff scene using `three`, `@react-three/fiber`, and `@react-three/drei`, lazy-loaded behind a `Suspense` boundary with automatic 2D Canvas/SVG fallback.
- **Rationale**:
  - **Bundle & Asset Budget**: Building the articulated cyber-forearm, hand, sensor nodes, and inflatable cuff procedurally (or with minimal `< 500 KB` compressed geometry) avoids multi-megabyte GLTF downloads and meets the `< 3s` fast-3G load target.
  - **Cyberpunk Aesthetic with Purpose**: Dark obsidian/graphite chassis (`#090D16`), glowing cyan circuit traces (`#00F0FF`) when online/active, radial cuff expansion proportional to `tekanan`, and an unmistakable crimson/magenta (`#FF2A6D`) pulse + ring when `batas_tercapai` is triggered.
  - **Performance & A11y**: DPR clamped to `[1, 1.5]`, render loop paused when `document.hidden === true`, `OrbitControls` with bounded polar/azimuth angles, `prefers-reduced-motion` support, and WebGL capability detection for 2D fallback.
- **Alternatives considered**: Pre-rendered video/Lottie (not interactive, cannot orbit or map continuous pressure values); heavy photorealistic rigged GLB (exceeds 500 KB budget and lags on mid-range phones).

## 5. Local Session Storage & CSV Export (MVP)

- **Decision**: Browser `IndexedDB` (via lightweight wrapper or `idb`) for measurement sessions and pressure curves, with client-side RFC 4180 CSV export.
- **Rationale**: Aligns with the anonymous, device-scoped MVP decision (FR-012) with zero backend setup required for Phase 1–2, while keeping the storage interface clean so Phase 3/v2 can sync to Supabase/Postgres without rewriting UI components.
- **Alternatives considered**: `localStorage` (5 MB limit is too small for multi-session 4 Hz curve histories).

## 6. AI Health Assistant Backend & Guardrails (Phase 3)

- **Decision**: Thin backend proxy (Hono or serverless function) calling Claude API with streaming SSE responses, server-side rate limiting, and mandatory safety system prompt + input/output checks.
- **Rationale**: Keeps API keys strictly off the frontend, enforces rate limits, and guarantees safety guardrails (no diagnosis, no medication advice, emergency symptom escalation, uncalibrated prototype disclaimer, and refusal on poor signal quality).
- **Alternatives considered**: Direct client-side API call (insecure; exposes API key).
