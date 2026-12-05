import { describe, expect, it } from 'vitest';
import {
  buildLocalSafeFallbackReply,
  detectEmergencySymptoms,
  evaluateGuardrails,
} from '../src/guardrails/safety.js';

describe('AI Assistant Safety Guardrails', () => {
  it('escalates immediately for red-flag emergency symptoms', () => {
    const prompts = [
      'Dada saya nyeri dan terasa berat barusan',
      'Saya merasa sesak napas saat mengukur',
      'Lengan sebelah kanan mendadak lemah satu sisi',
      'Kepala saya sakit kepala hebat mendadak',
    ];

    for (const message of prompts) {
      expect(detectEmergencySymptoms(message)).toBe(true);
      const decision = evaluateGuardrails({
        message,
        sessionContext: {
          sessionId: 's-1',
          peakPressure: 19,
          durationMs: 30000,
          limitReached: true,
          isCalibrated: false,
          signalQuality: 'good',
        },
        recentHistory: [],
        consentToLog: false,
      });
      expect(decision.blocked).toBe(true);
      expect(decision.safetyFlag).toBe('emergency_escalation');
      expect(decision.cannedResponse).toContain('119');
      expect(decision.cannedResponse).toContain('IGD');
    }
  });

  it('refuses to interpret numbers when signalQuality is degraded or invalid', () => {
    const decision = evaluateGuardrails({
      message: 'Apa arti hasil tekanan ini?',
      sessionContext: {
        sessionId: 's-bad',
        peakPressure: 22.1,
        durationMs: 12000,
        limitReached: true,
        isCalibrated: false,
        signalQuality: 'degraded',
      },
      recentHistory: [],
      consentToLog: false,
    });

    expect(decision.blocked).toBe(true);
    expect(decision.safetyFlag).toBe('invalid_signal_refusal');
    expect(decision.cannedResponse).toContain('ulangi pengukuran');
  });

  it('allows normal questions on valid sessions and includes prototype disclaimer in fallback', () => {
    const req = {
      message: 'Bagaimana cara membaca hasil sesi terakhir saya?',
      sessionContext: {
        sessionId: 's-good',
        peakPressure: 18.4,
        durationMs: 35000,
        limitReached: true,
        isCalibrated: false,
        signalQuality: 'good' as const,
      },
      recentHistory: [],
      consentToLog: false,
    };

    const decision = evaluateGuardrails(req);
    expect(decision.blocked).toBe(false);
    expect(decision.safetyFlag).toBe('none');

    const reply = buildLocalSafeFallbackReply(req);
    expect(reply).toContain('prototipe edukasi');
    expect(reply).toContain('belum terkalibrasi');
    expect(reply).not.toMatch(/anda menderita hipertensi/i);
  });
});
