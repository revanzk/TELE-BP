import mqtt, { type MqttClient } from 'mqtt';
import {
  TOPIC_FINAL_RESULT,
  TOPIC_RAW_PRESSURE,
  type ConnectionStatus,
} from '@/lib/types/telemetry';

export interface TelemetryClientCallbacks {
  onStatusChange: (status: ConnectionStatus, detail?: string) => void;
  onTelemetryRaw: (rawPayload: string) => void;
  onFinalResultRaw: (rawPayload: string) => void;
  onLwtStatus: (status: 'online' | 'offline') => void;
}

export class TeleBpMqttClient {
  private client: MqttClient | null = null;
  private reconnectAttempt = 0;

  connect(brokerUrl: string, deviceId: string, callbacks: TelemetryClientCallbacks): void {
    this.disconnect();
    this.reconnectAttempt = 0;

    const legacyTekananTopic = `telebp/${deviceId}/tekanan`;
    const legacyStatusTopic = `telebp/${deviceId}/status`;

    callbacks.onStatusChange('connecting', `Menghubungkan ke ${brokerUrl}...`);

    const client = mqtt.connect(brokerUrl, {
      clean: true,
      connectTimeout: 8000,
      reconnectPeriod: 1500,
      clientId: `telebp-web-${Math.random().toString(16).slice(2, 10)}`,
    });

    client.on('connect', () => {
      this.reconnectAttempt = 0;
      callbacks.onStatusChange('connected', `Terhubung ke ${brokerUrl}`);
      client.subscribe(
        [TOPIC_RAW_PRESSURE, TOPIC_FINAL_RESULT, legacyTekananTopic, legacyStatusTopic],
        { qos: 0 },
        (err) => {
          if (err) {
            callbacks.onStatusChange('error', `Gagal subscribe topik: ${err.message}`);
          }
        },
      );
    });

    client.on('reconnect', () => {
      this.reconnectAttempt += 1;
      const nextDelay = Math.min(8000, 1000 * 2 ** Math.min(this.reconnectAttempt, 3));
      client.options.reconnectPeriod = nextDelay;
      callbacks.onStatusChange(
        'reconnecting',
        `Menyambung ulang (percobaan #${this.reconnectAttempt}, jeda ${nextDelay / 1000} dtk)`,
      );
    });

    client.on('offline', () => {
      callbacks.onStatusChange('reconnecting', 'Koneksi broker terputus');
    });

    client.on('error', (err) => {
      callbacks.onStatusChange('error', `Galat MQTT: ${err.message}`);
    });

    client.on('message', (topic, payload) => {
      const text = payload.toString('utf-8').trim();
      if (topic === TOPIC_RAW_PRESSURE || topic === legacyTekananTopic) {
        callbacks.onTelemetryRaw(text);
      } else if (topic === TOPIC_FINAL_RESULT) {
        callbacks.onFinalResultRaw(text);
      } else if (topic === legacyStatusTopic) {
        if (text === 'online' || text === 'offline') {
          callbacks.onLwtStatus(text);
        }
      }
    });

    this.client = client;
  }

  publishCommand(deviceId: string, command: string): boolean {
    if (!this.client || !this.client.connected) {
      return false;
    }
    this.client.publish(`telebp/${deviceId}/cmd`, command, { qos: 0 });
    return true;
  }

  disconnect(): void {
    if (this.client) {
      try {
        this.client.end(true);
      } catch {
        // Ignore teardown errors
      }
      this.client = null;
    }
  }
}
