# Contract: AI Health Assistant API (Phase 3)

**Feature**: `001-telebp-dashboard` | **Endpoint**: `POST /api/assistant/chat`

## Request Body (JSON)

```json
{
  "message": "Apa arti hasil pengukuran saya barusan?",
  "sessionContext": {
    "sessionId": "uuid",
    "peakPressure": 18.4,
    "durationMs": 42000,
    "limitReached": true,
    "isCalibrated": false,
    "signalQuality": "good"
  },
  "recentHistory": [
    {
      "startedAt": 1764650000000,
      "peakPressure": 17.9,
      "signalQuality": "good"
    }
  ],
  "consentToLog": false
}
```

## Response
- **Content-Type**: `text/event-stream` (streaming Indonesian plain-language response).
- **Rate Limit**: HTTP `429 Too Many Requests` when per-client quota is exceeded.

## Mandatory Safety Guardrails
1. **No Diagnosis / Prescribing**: Never diagnose hypertension/disease or suggest changing medication.
2. **Prototype Disclaimer**: Always remind user that Tele-BP is an uncalibrated educational prototype when `isCalibrated === false`.
3. **Emergency Escalation**: If `message` mentions red-flag symptoms (nyeri dada, sesak napas, lemah satu sisi tubuh, pingsan, sakit kepala hebat mendadak), immediately advise seeking emergency medical care (IGD/119).
4. **Invalid Signal Refusal**: If `sessionContext.signalQuality !== "good"`, refuse to interpret the numbers and instruct the user to repeat the measurement.
