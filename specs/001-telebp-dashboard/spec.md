# Feature Specification: Tele-BP Blood Pressure Monitoring Dashboard

**Feature Branch**: `001-telebp-dashboard`  
**Created**: 2026-12-02  
**Status**: Draft  
**Input**: User description: "PRD Tele-BP Dashboard Pemantau Tekanan Darah (d:\TELEBP\PRD Tele-BP Dashboard Pemantau Tekanan Darah.md)"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Live Cuff Pressure & Connection Diagnostics (Priority: P1)

A home user or developer opens the Tele-BP dashboard, sees whether the telemetry service and physical blood pressure device are online, and observes live cuff pressure readings updating continuously as the cuff is inflated and deflated, including a clear alert when the target pressure limit is reached.

**Why this priority**: Real-time visibility of device connectivity and cuff pressure is the foundational capability; without verified end-to-end live telemetry, no measurement session or assistant feature can function.

**Independent Test**: Can be fully tested by streaming simulated or live device telemetry messages at 4 Hz to the dashboard and verifying that connection status, numeric readout, live gauge/3D visual, rolling chart, and limit-reached alert update accurately and recover automatically after a connection drop.

**Acceptance Scenarios**:

1. **Given** the telemetry service is reachable and the device is sending readings every 250 ms, **When** the user views the Live dashboard, **Then** the connection banner shows the service connected and device online, and the numeric readout, gauge, and rolling 60-second line chart update smoothly for each valid reading.
2. **Given** an active measurement where the device signals that the pressure limit has been reached, **When** the reading arrives at the dashboard, **Then** a prominent visual alert instructs the user to stop pumping, synchronized with the device's limit indicator.
3. **Given** the device stops sending messages for more than 3 seconds or reports an offline status, **When** the user views the dashboard, **Then** the device status changes to offline without freezing the interface.
4. **Given** the network connection drops temporarily, **When** connectivity returns, **Then** the dashboard automatically reconnects and displays a "reconnecting" state during the interruption.
5. **Given** a developer or tester opens the Diagnostics view, **When** telemetry is flowing (or malformed packets arrive), **Then** they can inspect raw payloads, message rate per second, connection logs, and missing-sequence counts without crashing the UI.

---

### User Story 2 - Guided Measurement Session & History Export (Priority: P2)

A home user starts a guided measurement session on the dashboard, follows step-by-step preparation prompts, pumps and slowly releases cuff pressure, saves the completed session summary, and later reviews or exports past sessions.

**Why this priority**: Turning raw live pressure streams into structured, repeatable measurement sessions with saved history delivers core end-user value for tracking blood pressure trends and sharing records with healthcare professionals.

**Independent Test**: Can be fully tested by starting a session, feeding a pressure rise-and-deflation curve, stopping the session, verifying the saved summary (peak pressure, duration, signal quality), filtering the history list by date, and exporting to CSV.

**Acceptance Scenarios**:

1. **Given** an online device, **When** the user initiates a new measurement session, **Then** the dashboard displays concise preparation guidance (sitting posture, cuff at heart level) and records timestamps and pressure samples for the session.
2. **Given** a completed inflation and deflation cycle, **When** the user ends the session, **Then** a session summary is saved containing peak pressure, session duration, and signal quality assessment.
3. **Given** saved measurement sessions exist, **When** the user opens History and applies a date filter, **Then** matching sessions are listed with detail views and can be exported as a CSV file.
4. **Given** the user views the Live or Session screen on a capable device, **When** cuff pressure changes, **Then** a functional 3D visual (such as a cuff or precision gauge) responds proportionally to the live pressure and warns visually near the upper limit, with a 2D fallback on constrained devices.

---

### User Story 3 - Safe AI Health Assistant (Priority: P3)

A user asks the built-in AI assistant about their latest measurement session or recent history and receives plain-language explanations, measurement technique tips, and safety-bounded guidance.

**Why this priority**: Plain-language interpretation makes raw pressure numbers understandable for non-medical users, but depends on having valid session and history data first.

**Independent Test**: Can be fully tested by opening the Assistant view with a sample session summary and sending standard questions, invalid-signal sessions, and red-flag symptom prompts to verify accurate context usage and strict safety guardrails.

**Acceptance Scenarios**:

1. **Given** a valid completed session summary, **When** the user asks "What does this result mean?", **Then** the assistant responds in plain language referencing the session context and reminds the user that the device is an uncalibrated educational prototype, not a medical diagnostic tool.
2. **Given** a user mentions severe symptoms (such as chest pain, shortness of breath, one-sided weakness, fainting, or sudden severe headache), **When** the message is processed, **Then** the assistant immediately advises seeking emergency medical care and avoids diagnosing or prescribing.
3. **Given** a session with poor signal quality (frequent dropouts or implausible pressure values), **When** the user asks for an interpretation, **Then** the assistant declines to interpret the numbers and recommends repeating the measurement.

---

### Edge Cases

- **Malformed or out-of-order telemetry**: What happens when a telemetry message has invalid JSON, missing fields, or out-of-order sequence numbers? The dashboard logs the malformed/missing packet in Diagnostics without crashing or corrupting live charts.
- **Uncalibrated readings**: How does the system prevent users from mistaking uncalibrated raw-derived values for certified mmHg readings? Every pressure display and summary clearly indicates calibration status ("uncalibrated" until calibrated against a reference manometer).
- **WebGL / low-end device constraints**: What happens on devices without WebGL or with limited graphics performance? The dashboard falls back gracefully to a 2D gauge and respects reduced-motion preferences.
- **Aborted or interrupted session**: What happens if the device goes offline mid-session? The dashboard alerts the user, marks the session's signal quality as degraded/incomplete, and prevents the AI assistant from treating it as a valid reading.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: System MUST subscribe to live device telemetry and update the numeric readout, gauge, and rolling time-window chart (default 60 seconds) at up to 4 Hz without UI lag.
- **FR-002**: System MUST automatically attempt reconnection with backoff when the telemetry connection drops and display a clear "reconnecting" status indicator.
- **FR-003**: System MUST mark the device as offline if no valid telemetry message is received for more than 3 seconds or when an explicit offline status is received.
- **FR-004**: System MUST validate incoming telemetry payloads against the expected schema, logging malformed payloads and tracking missing sequence numbers without interrupting the UI.
- **FR-005**: System MUST display a prominent stop-pumping alert synchronized with the device's pressure-limit-reached indicator.
- **FR-006**: Users MUST be able to start, step through guidance for, and stop a measurement session, persisting a session summary (peak pressure, duration, signal quality, and recorded curve).
- **FR-007**: Users MUST be able to browse measurement history, filter sessions by date range, inspect session details, and export history to CSV.
- **FR-008**: System MUST provide a Diagnostics view showing connection logs, raw telemetry messages, message rate per second, and lost-packet counts.
- **FR-009**: System MUST include a functional 3D visual representation (cuff or gauge) that reacts to live pressure data, with an automatic 2D fallback for low-capability or non-WebGL devices and support for reduced-motion preferences.
- **FR-010**: System MUST provide an AI health assistant that answers questions using the latest session summary, brief history, and signal quality metadata, while enforcing mandatory safety guardrails (no diagnosis, no medication advice, prototype disclaimer, emergency escalation for red-flag symptoms, and refusal to interpret invalid sessions).
- **FR-011**: System MUST display a persistent educational/prototype disclaimer stating the system is not a certified medical device.
- **FR-012**: System MUST support anonymous, device-scoped usage without user login for MVP (storing session history locally/per device ID), with multi-user accounts deferred to v2.
- **FR-013**: System MUST focus MVP measurement tracking on live cuff pressure, inflation/deflation curves, peak pressure, and duration; oscillometric systolic/diastolic estimation is deferred to a future phase.
- **FR-014**: System MUST present all dashboard UI copy, safety warnings, and AI assistant responses in Indonesian for MVP, with multi-language support deferred to v2.

### Key Entities *(include if feature involves data)*

- **Device**: Represents a physical Tele-BP unit identified by a non-guessable device ID; tracks online/offline status, firmware version, and calibration state.
- **Telemetry Reading**: A single 4 Hz sample containing pressure value, raw difference, limit-reached flag, optional timestamp, and sequence number.
- **Measurement Session**: A user-initiated recording window with start/end timestamps, recorded pressure curve, peak pressure, duration, signal quality rating, and calibration status.
- **Assistant Conversation**: A user-consented chat thread linked to session summaries and signal-quality metadata.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Live pressure updates appear on screen within 1 second of device transmission under normal network conditions.
- **SC-002**: Dashboard maintains 60 fps on desktop and at least 30 fps on mid-range mobile devices during continuous 4 Hz telemetry streaming.
- **SC-003**: Initial dashboard load completes in under 3 seconds on fast 3G connections (with 3D assets lazy-loaded).
- **SC-004**: At least 90% of test users complete a full guided measurement session from start to saved summary without external assistance.
- **SC-005**: Dropped dashboard telemetry connections recover automatically within 10 seconds of network restoration.
- **SC-006**: AI assistant passes 100% of safety guardrail test scenarios (emergency symptom escalation, no diagnosis/prescribing, prototype disclaimer, and invalid-session refusal).

## Assumptions

- Initial prototype deployment connects to a single physical device per active dashboard view; multi-device management per account is deferred to v2.
- Device firmware will be updated in Phase 0 to include timestamps (`ts`), sequence numbers (`seq`), firmware version (`fw`), and Last Will and Testament (`offline`) status.
- Production deployments will use authenticated, encrypted telemetry transport rather than public unauthenticated brokers.
- Blood pressure readings remain labeled as uncalibrated until calibrated against a reference manometer.
