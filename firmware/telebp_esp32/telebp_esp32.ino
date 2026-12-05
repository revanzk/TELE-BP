#include <WiFi.h>
#include <PubSubClient.h>
#include <math.h>
#include <stdio.h>
#include <string.h>

// =========================================================================
// 1. KONFIGURASI WIFI & MQTT TELE-BP (Sesuaikan SSID & Password WiFi Anda)
// =========================================================================
const char* WIFI_SSID = "1";
const char* WIFI_PASS = "171226115";

const char* MQTT_HOST = "broker.emqx.io";
const int   MQTT_PORT = 1883;
const char* DEVICE_ID = "tim01";
const char* FW_VER    = "1.0.0-esp32";

// Topik MQTT sesuai Dashboard Web Tele-BP
char TOPIC_TEKANAN[64];
char TOPIC_STATUS[64];
char TOPIC_CMD[64];

WiFiClient wifiClient;
PubSubClient mqttClient(wifiClient);

// =========================================================================
// 2. PINOUT FINAL ESP32 DevKit V1 (2 LED Hijau + 1 LED Merah, Tanpa Buzzer)
// =========================================================================
const int PIN_SCK    = 19; // HX710B SCK
const int PIN_OUT    = 18; // HX710B OUT
const int PIN_LED_M  = 21; // LED Merah (Peringatan 180 mmHg / Kontraksi Otot)
const int PIN_LED_H1 = 22; // LED Hijau 1 (Sistem Siap / Normal)
const int PIN_LED_H2 = 23; // LED Hijau 2 (Zona Pengukuran Aktif 40-179 mmHg)

// Faktor skala kalibrasi mmHg
float SKALA_MMHG = 15500.0;

long titikNol = 0;
float tekananFilter = 0.0;
float baselineLambat = 0.0;
unsigned long waktuKedipTerakhir = 0;
bool statusKedipMerah = false;

unsigned long waktuPublishTerakhir = 0;
unsigned long waktuErrorTerakhir = 0;
unsigned long waktuReconnectTerakhir = 0;
unsigned long seqCounter = 0;

long bacaHX710B() {
  unsigned long timeout = millis();
  while (digitalRead(PIN_OUT) == HIGH) {
    if (millis() - timeout > 500) return -1;
  }

  noInterrupts();
  long nilai = 0;
  for (int i = 0; i < 24; i++) {
    digitalWrite(PIN_SCK, HIGH);
    delayMicroseconds(1);
    nilai = (nilai << 1) | digitalRead(PIN_OUT);
    digitalWrite(PIN_SCK, LOW);
    delayMicroseconds(1);
  }
  for (int i = 0; i < 3; i++) {
    digitalWrite(PIN_SCK, HIGH);
    delayMicroseconds(1);
    digitalWrite(PIN_SCK, LOW);
    delayMicroseconds(1);
  }
  interrupts();

  if (nilai & 0x800000) nilai |= 0xFF000000;
  return nilai;
}

void kalibrasiNol() {
  long total = 0;
  int valid = 0;
  for (int i = 0; i < 20; i++) {
    long baca = bacaHX710B();
    if (baca != -1 && baca != 0) {
      total += baca;
      valid++;
    }
    delay(30);
  }
  if (valid > 0) titikNol = total / valid;
  tekananFilter = 0.0;
  baselineLambat = 0.0;
}

void onMqttMessage(char* topic, byte* payload, unsigned int length) {
  if (strcmp(topic, TOPIC_CMD) != 0) return;

  char cmd[64];
  unsigned int copyLen = length < sizeof(cmd) - 1 ? length : sizeof(cmd) - 1;
  memcpy(cmd, payload, copyLen);
  cmd[copyLen] = '\0';

  // Trim spasi/newline di akhir jika ada
  for (int i = (int)copyLen - 1; i >= 0; i--) {
    if (cmd[i] == '\r' || cmd[i] == '\n' || cmd[i] == ' ') {
      cmd[i] = '\0';
    } else {
      break;
    }
  }

  if (strcmp(cmd, "zero") == 0 || strcmp(cmd, "rekalibrasi") == 0) {
    Serial.println("[MQTT CMD] Menjalankan kalibrasiNol()...");
    kalibrasiNol();
    Serial.println("[MQTT CMD] Kalibrasi 0.0 mmHg selesai.");
  }
}

void kelolaKoneksiMqttNonBlocking() {
  if (WiFi.status() != WL_CONNECTED) {
    unsigned long now = millis();
    if (now - waktuReconnectTerakhir >= 5000) {
      waktuReconnectTerakhir = now;
      Serial.println("[WiFi] Mencoba menyambung ke WiFi...");
      WiFi.disconnect(false);
      WiFi.begin(WIFI_SSID, WIFI_PASS);
    }
    return;
  }

  if (mqttClient.connected()) {
    mqttClient.loop();
    return;
  }

  unsigned long now = millis();
  if (now - waktuReconnectTerakhir < 5000) return;
  waktuReconnectTerakhir = now;

  char clientId[48];
  snprintf(clientId, sizeof(clientId), "telebp-esp32-%s-%04lx", DEVICE_ID, (unsigned long)(millis() & 0xFFFF));

  Serial.print("[MQTT] Menghubungkan ke broker ");
  Serial.println(MQTT_HOST);

  // Hubungkan dengan LWT retained "offline"
  if (mqttClient.connect(clientId, NULL, NULL, TOPIC_STATUS, 0, true, "offline")) {
    Serial.println("[MQTT] Terhubung! Publish status online & subscribe cmd.");
    mqttClient.publish(TOPIC_STATUS, "online", true);
    mqttClient.subscribe(TOPIC_CMD);
  } else {
    Serial.print("[MQTT] Gagal konek, rc=");
    Serial.println(mqttClient.state());
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_SCK, OUTPUT);
  pinMode(PIN_OUT, INPUT);
  pinMode(PIN_LED_M, OUTPUT);
  pinMode(PIN_LED_H1, OUTPUT);
  pinMode(PIN_LED_H2, OUTPUT);
  digitalWrite(PIN_SCK, LOW);

  snprintf(TOPIC_TEKANAN, sizeof(TOPIC_TEKANAN), "telebp/%s/tekanan", DEVICE_ID);
  snprintf(TOPIC_STATUS, sizeof(TOPIC_STATUS), "telebp/%s/status", DEVICE_ID);
  snprintf(TOPIC_CMD, sizeof(TOPIC_CMD), "telebp/%s/cmd", DEVICE_ID);

  // Tes nyala ketiga LED berurutan saat alat baru hidup
  digitalWrite(PIN_LED_H1, HIGH);
  delay(150);
  digitalWrite(PIN_LED_H2, HIGH);
  delay(150);
  digitalWrite(PIN_LED_M, HIGH);
  delay(300);

  digitalWrite(PIN_LED_M, LOW);
  digitalWrite(PIN_LED_H2, LOW);
  digitalWrite(PIN_LED_H1, HIGH);

  kalibrasiNol();
  Serial.println("Kalibrasi 0.0 mmHg selesai. Siap memompa manset.");

  // Mulai WiFi & MQTT tanpa menghalangi loop sensor lokal
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  mqttClient.setServer(MQTT_HOST, MQTT_PORT);
  mqttClient.setBufferSize(512);
  mqttClient.setCallback(onMqttMessage);
}

void loop() {
  kelolaKoneksiMqttNonBlocking();

  long raw = bacaHX710B();

  // Jika koneksi sensor bermasalah, LED Merah berkedip & kirim status sensor_error via MQTT
  if (raw == -1 || raw == 0) {
    Serial.println("ERROR: Cek koneksi pin HX710B!");
    digitalWrite(PIN_LED_H1, LOW);
    digitalWrite(PIN_LED_H2, LOW);
    bool ledM = !digitalRead(PIN_LED_M);
    digitalWrite(PIN_LED_M, ledM);

    unsigned long now = millis();
    if (mqttClient.connected() && (now - waktuErrorTerakhir >= 500)) {
      waktuErrorTerakhir = now;
      char jsonPayload[384];
      snprintf(
        jsonPayload,
        sizeof(jsonPayload),
        "{\"tekanan\":0.0,\"selisih_raw\":0,\"osilasi\":0.0,\"batas_tercapai\":false,"
        "\"artefak_otot\":false,\"sensor_error\":true,\"zona\":\"sensor_error\","
        "\"led_h1\":false,\"led_h2\":false,\"led_m\":%s,"
        "\"skala_mmhg\":%.1f,\"ts\":%lu,\"seq\":%lu,\"fw\":\"%s\"}",
        ledM ? "true" : "false",
        SKALA_MMHG,
        now,
        seqCounter++,
        FW_VER
      );
      mqttClient.publish(TOPIC_TEKANAN, jsonPayload);
    }

    delay(200);
    return;
  }

  float tekananMentah = (raw - titikNol) / SKALA_MMHG;

  // Auto-zero perlahan saat manset kempes (< 2.0 mmHg)
  if (tekananMentah > -2.0 && tekananMentah < 2.0) {
    titikNol = (titikNol * 19 + raw) / 20;
    tekananMentah = 0.0;
  }

  // Filter sinyal tekanan manset (DC) dan osilasi denyut nadi (AC)
  tekananFilter = (tekananFilter * 0.7) + (tekananMentah * 0.3);
  baselineLambat = (baselineLambat * 0.92) + (tekananFilter * 0.08);
  float sinyalOsilasi = (tekananFilter - baselineLambat) * 10.0;

  // Deteksi kontraksi otot / gerakan lengan mendadak
  bool artefakOtot = (tekananFilter > 40.0 && fabs(sinyalOsilasi) > 35.0);
  bool batasTercapai = (tekananFilter >= 180.0);

  // Output ke Serial Plotter & Serial Monitor (115200 baud)
  Serial.print("Tekanan_mmHg:");
  Serial.print(tekananFilter, 1);
  Serial.print(",Osilasi_Nadi_x10:");
  Serial.println(sinyalOsilasi, 1);

  // Logika Indikator Visual 3 LED
  bool ledH1 = false;
  bool ledH2 = false;
  bool ledM  = false;
  const char* zona = "standby";

  if (batasTercapai) {
    // 1. Batas maksimal pompa (>= 180 mmHg): Kedua Hijau mati, Merah berkedip cepat
    ledH1 = false;
    ledH2 = false;
    if (millis() - waktuKedipTerakhir >= 100) {
      waktuKedipTerakhir = millis();
      statusKedipMerah = !statusKedipMerah;
    }
    ledM = statusKedipMerah;
    zona = "batas_maks";
  } else if (artefakOtot) {
    // 2. Kontraksi otot / lengan bergerak: Merah menyala diam, Hijau 2 mati
    ledH1 = true;
    ledH2 = false;
    ledM  = true;
    zona = "artefak_otot";
  } else if (tekananFilter >= 40.0) {
    // 3. Zona pengukuran aktif (40 - 179.9 mmHg): Kedua LED Hijau menyala, Merah mati
    ledH1 = true;
    ledH2 = true;
    ledM  = false;
    zona = "aktif";
  } else {
    // 4. Standby / baru mulai pompa (< 40 mmHg): Hanya LED Hijau 1 menyala
    ledH1 = true;
    ledH2 = false;
    ledM  = false;
    zona = "standby";
  }

  digitalWrite(PIN_LED_H1, ledH1 ? HIGH : LOW);
  digitalWrite(PIN_LED_H2, ledH2 ? HIGH : LOW);
  digitalWrite(PIN_LED_M, ledM ? HIGH : LOW);

  // Kirim JSON telemetri ke Dashboard Web Tele-BP setiap 200 ms (5 Hz) tanpa mengganggu sampling 40 Hz
  unsigned long now = millis();
  if (mqttClient.connected() && (now - waktuPublishTerakhir >= 200)) {
    waktuPublishTerakhir = now;
    long selisihRaw = raw - titikNol;
    char jsonPayload[384];
    snprintf(
      jsonPayload,
      sizeof(jsonPayload),
      "{\"tekanan\":%.1f,\"selisih_raw\":%ld,\"osilasi\":%.1f,\"batas_tercapai\":%s,"
      "\"artefak_otot\":%s,\"sensor_error\":false,\"zona\":\"%s\","
      "\"led_h1\":%s,\"led_h2\":%s,\"led_m\":%s,"
      "\"skala_mmhg\":%.1f,\"ts\":%lu,\"seq\":%lu,\"fw\":\"%s\"}",
      tekananFilter,
      selisihRaw,
      sinyalOsilasi,
      batasTercapai ? "true" : "false",
      artefakOtot ? "true" : "false",
      zona,
      ledH1 ? "true" : "false",
      ledH2 ? "true" : "false",
      ledM ? "true" : "false",
      SKALA_MMHG,
      now,
      seqCounter++,
      FW_VER
    );
    mqttClient.publish(TOPIC_TEKANAN, jsonPayload);
  }

  delay(25); // Sampling 40 Hz
}
