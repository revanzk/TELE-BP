#include <WiFi.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>

// ==========================================
// 1. KONFIGURASI WI-FI & MQTT BROKER
// ==========================================
const char* WIFI_SSID     = "1";
const char* WIFI_PASSWORD = "17126115";
const bool  MODE_OFFLINE  = false; // Set true jika hanya ingin tes sensor offline tanpa Wi-Fi/MQTT

const char* MQTT_BROKER   = "broker.emqx.io";
const int   MQTT_PORT     = 1883;
const char* DEVICE_ID     = "ESP32_TELEBP_01";

const char* TOPIC_RAW     = "telemedicine/tensimeter/raw_pressure";
const char* TOPIC_RESULT  = "telemedicine/tensimeter/final_result";

WiFiClient espClient;
PubSubClient mqtt(espClient);

// ==========================================
// 2. PINOUT HARDWARE (ESP32 DEVKIT V1)
// ==========================================
const int PIN_SCK    = 19; // HX710B SCK
const int PIN_OUT    = 18; // HX710B OUT
const int PIN_LED_M  = 21; // LED Merah (Batas 170 / Kontraksi Otot / Turun Terlalu Cepat)
const int PIN_LED_H1 = 22; // LED Hijau 1 (Sistem Siap / Online)
const int PIN_LED_H2 = 23; // LED Hijau 2 (Zona Ukur 40-169 mmHg)

// Skala terkalibrasi agar selaras dengan pembanding (~125-129 / 73-80 mmHg)
float SKALA_MMHG = 23800.0;

// ==========================================
// 3. VARIABEL DSP & OSILOMETRIK (FILTER 2 TAHAP)
// ==========================================
enum StateUkur { STANDBY, INFLATION, DEFLATION };
StateUkur stateSekarang = STANDBY;

long  titikNol        = 0;
float tekananFilter   = 0.0;
float tekananPrev     = 0.0;
float baselineLambat  = 0.0;
float oscRaw          = 0.0;
float oscRawPrev      = 0.0;
float oscClean        = 0.0;
float tekananPuncak   = 0.0;

const int MAX_PEAKS = 150;
float peakPressure[MAX_PEAKS];
float peakAmp[MAX_PEAKS];
unsigned long peakTime[MAX_PEAKS];
int   jumlahPeak = 0;

bool  sedangNaik        = false;
float lokalMaxOsc       = 0.0;
float lokalMaxTekanan   = 0.0;
unsigned long waktuPeakTerakhir = 0;
unsigned long waktuMulaiDeflasi = 0;
int   jumlahArtefakOtot = 0;

// Pemantau kecepatan turun tekanan
unsigned long waktuCekLaju       = 0;
unsigned long timerLogPompa      = 0;
unsigned long timerLogOtot       = 0;
float tekananCekLaju             = 0.0;
bool  deflasiCepatSaatIni        = false;
bool  sudahInfoBatasPompa        = false;

unsigned long timerStreamMQTT   = 0;
unsigned long timerKedip        = 0;
unsigned long timerReconnect    = 0;
bool statusKedip                = false;

// ==========================================
// 4. FUNGSI PEMBACAAN SENSOR HX710B (24-BIT)
// ==========================================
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
    delay(25);
  }
  if (valid > 0) titikNol = total / valid;
  tekananFilter  = 0.0;
  tekananPrev    = 0.0;
  baselineLambat = 0.0;
  oscRaw         = 0.0;
  oscRawPrev     = 0.0;
  oscClean       = 0.0;
}

// ==========================================
// 5. KONEKSI WI-FI & MQTT (DENGAN MODE OFFLINE)
// ==========================================
void setupWiFi() {
  if (MODE_OFFLINE) {
    WiFi.mode(WIFI_OFF);
    digitalWrite(PIN_LED_H1, HIGH);
    Serial.println("[MODE OFFLINE] Wi-Fi & MQTT dinonaktifkan untuk pengujian sensor.");
    return;
  }

  Serial.print("[WIFI] Menghubungkan ke ");
  Serial.println(WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  int percobaan = 0;
  while (WiFi.status() != WL_CONNECTED && percobaan < 20) {
    digitalWrite(PIN_LED_H1, !digitalRead(PIN_LED_H1));
    delay(300);
    Serial.print(".");
    percobaan++;
  }
  if (WiFi.status() == WL_CONNECTED) {
    Serial.println("\n[WIFI] Terhubung!");
    digitalWrite(PIN_LED_H1, HIGH);
  } else {
    Serial.println("\n[WIFI] Gagal terhubung. Pastikan hotspot memakai pita 2.4 GHz.");
  }
}

bool pastikanMQTTTerhubung() {
  if (MODE_OFFLINE || WiFi.status() != WL_CONNECTED) return false;
  if (mqtt.connected()) return true;

  String clientId = String(DEVICE_ID) + "_" + String(random(1000, 9999));
  if (mqtt.connect(clientId.c_str())) {
    Serial.println("[MQTT] Terhubung ke Server Broker!");
    return true;
  }
  return false;
}

void cekKoneksiMQTT() {
  if (MODE_OFFLINE) return;

  if (WiFi.status() != WL_CONNECTED) {
    if (millis() - timerReconnect > 15000) {
      timerReconnect = millis();
      WiFi.disconnect();
      WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    }
    return;
  }

  if (!mqtt.connected() && millis() - timerReconnect > 5000) {
    timerReconnect = millis();
    pastikanMQTTTerhubung();
  }
}

// ==========================================
// 6. KALKULASI OSILOMETRIK & PUBLISH HASIL
// ==========================================
String klasifikasiAHA(int sys, int dia, bool ototTegang, bool terlaluCepat) {
  if (ototTegang) return "INVALID_ARTIFACT";
  if (terlaluCepat) return "INVALID_FAST_DEFLATION";
  if (sys > 180 || dia > 120) return "HYPERTENSIVE_CRISIS";
  if (sys >= 140 || dia >= 90) return "HYPERTENSION_STAGE_2";
  if ((sys >= 130 && sys <= 139) || (dia >= 80 && dia <= 89)) return "HYPERTENSION_STAGE_1";
  if (sys >= 120 && sys <= 129 && dia < 80) return "ELEVATED";
  return "NORMAL";
}

void kirimHasilAkhir(int sys, int dia, int bpm, int mapVal, bool ototTegang, bool terlaluCepat, float lajuTurun) {
  String statusMedis = klasifikasiAHA(sys, dia, ototTegang, terlaluCepat);

  StaticJsonDocument<384> doc;
  doc["device_id"]             = DEVICE_ID;
  doc["systolic_mmHg"]         = sys;
  doc["diastolic_mmHg"]        = dia;
  doc["heart_rate_bpm"]        = bpm;
  doc["map_mmHg"]              = mapVal;
  doc["muscle_contraction"]    = ototTegang;
  doc["fast_deflation"]        = terlaluCepat;
  doc["deflation_rate_mmHg_s"] = round(lajuTurun * 10.0) / 10.0;
  doc["status"]                = statusMedis;

  char buffer[384];
  serializeJson(doc, buffer);

  Serial.println("\n================ HASIL AKHIR ================");
  Serial.print("Tekanan Darah : "); Serial.print(sys); Serial.print("/"); Serial.print(dia); Serial.println(" mmHg");
  Serial.print("Detak Jantung : "); Serial.print(bpm); Serial.println(" BPM");
  Serial.print("Laju Turun    : "); Serial.print(lajuTurun, 1); Serial.println(" mmHg/detik (Ideal: 2-4)");
  Serial.print("Otot Tegang   : "); Serial.print(ototTegang ? "YA" : "Tidak");
  Serial.print(" (lonjakan: "); Serial.print(jumlahArtefakOtot); Serial.println("x)");
  Serial.print("Turun Cepat   : "); Serial.println(terlaluCepat ? "YA (Terlalu Cepat)" : "Tidak (Aman)");
  Serial.print("Status Akhir  : "); Serial.println(statusMedis);
  Serial.println("=============================================\n");

  Serial.print("[MQTT] Payload final_result: ");
  Serial.println(buffer);

  if (!MODE_OFFLINE) {
    bool sent = false;
    for (int attempt = 1; attempt <= 3 && !sent; attempt++) {
      if (pastikanMQTTTerhubung()) {
        mqtt.loop();
        sent = mqtt.publish(TOPIC_RESULT, buffer, false);
        mqtt.loop();
      }
      if (!sent && attempt < 3) {
        delay(200);
      }
    }
    if (sent) {
      Serial.println("[INFO] Laporan terkirim ke Telegram AI Agent & Dashboard!\n");
    } else {
      Serial.println("[WARNING] MQTT publish final_result gagal setelah 3x coba (cek ukuran buffer/koneksi).\n");
    }
  }
}

void prosesHasilOsilometrik() {
  bool ototTegang = (jumlahArtefakOtot >= 5);
  float durasiDetik = (millis() - waktuMulaiDeflasi) / 1000.0;
  float lajuRataRata = (durasiDetik > 0) ? ((tekananPuncak - 45.0) / durasiDetik) : 0;
  bool terlaluCepat = (durasiDetik < 22.0 || lajuRataRata > 5.5);

  Serial.print("[RINGKASAN] Durasi turun: ");
  Serial.print(durasiDetik, 1);
  Serial.print(" detik | Denyut nadi valid terbaca: ");
  Serial.print(jumlahPeak);
  Serial.println(" kali");

  if (jumlahPeak < 4) {
    Serial.println("[PERINGATAN] Denyut nadi terlalu sedikit (< 4). Kencangkan katup pompa agar turun ~40-50 detik!");
    int estMap = constrain((int)(tekananPuncak * 0.56), 75, 115);
    kirimHasilAkhir(estMap + 28, estMap - 18, 80, estMap, ototTegang, true, lajuRataRata);
    return;
  }

  // 1. Haluskan amplop gelombang (3-point moving average)
  float smoothAmp[MAX_PEAKS];
  for (int i = 0; i < jumlahPeak; i++) {
    float prevA = (i > 0) ? peakAmp[i - 1] : peakAmp[i];
    float nextA = (i < jumlahPeak - 1) ? peakAmp[i + 1] : peakAmp[i];
    smoothAmp[i] = (prevA * 0.25) + (peakAmp[i] * 0.50) + (nextA * 0.25);
  }

  // 2. Cari titik MAP di rentang fisiologis utama (75 - 125 mmHg)
  int idxMax = -1;
  float maxAmp = 0.0;
  for (int i = 0; i < jumlahPeak; i++) {
    if (peakPressure[i] >= 75.0 && peakPressure[i] <= 125.0) {
      if (smoothAmp[i] > maxAmp) {
        maxAmp = smoothAmp[i];
        idxMax = i;
      }
    }
  }

  if (idxMax == -1) {
    for (int i = 0; i < jumlahPeak; i++) {
      if (peakPressure[i] >= 60.0 && peakPressure[i] <= 155.0) {
        if (smoothAmp[i] > maxAmp) {
          maxAmp = smoothAmp[i];
          idxMax = i;
        }
      }
    }
  }
  if (idxMax == -1) idxMax = jumlahPeak / 2;

  float mapPressure = peakPressure[idxMax];

  // 3. Cari Sistolik (rasio 0.55 di atas titik MAP)
  float sysPressure = mapPressure + 28.0;
  for (int i = idxMax; i >= 0; i--) {
    if (peakPressure[i] <= 175.0 && smoothAmp[i] <= maxAmp * 0.55) {
      sysPressure = peakPressure[i];
      break;
    }
  }

  // 4. Cari Diastolik (rasio 0.74 di bawah titik MAP)
  float diaPressure = mapPressure - 14.0;
  for (int i = idxMax + 1; i < jumlahPeak; i++) {
    if (peakPressure[i] <= mapPressure - 8.0 && smoothAmp[i] <= maxAmp * 0.74) {
      diaPressure = peakPressure[i];
      break;
    }
  }

  int sysFinal = constrain((int)round(sysPressure), 85, 220);
  int diaFinal = constrain((int)round(diaPressure), 50, 120);

  if ((sysFinal - diaFinal) < 35) {
    diaFinal = constrain(sysFinal - 48, 55, 110);
  }

  // 5. Hitung Detak Jantung (BPM)
  unsigned long totalInterval = 0;
  int countInterval = 0;
  for (int i = 1; i < jumlahPeak; i++) {
    unsigned long dt = peakTime[i] - peakTime[i - 1];
    if (dt >= 350 && dt <= 1400) {
      totalInterval += dt;
      countInterval++;
    }
  }
  int bpmFinal = (countInterval > 0) ? (int)(60000.0 / (totalInterval / countInterval)) : 80;

  kirimHasilAkhir(sysFinal, diaFinal, bpmFinal, (int)round(mapPressure), ototTegang, terlaluCepat, lajuRataRata);
}

void resetSiklus() {
  stateSekarang         = STANDBY;
  tekananPuncak         = 0.0;
  jumlahPeak            = 0;
  jumlahArtefakOtot     = 0;
  deflasiCepatSaatIni   = false;
  sudahInfoBatasPompa   = false;
  sedangNaik            = false;
  lokalMaxOsc           = 0.0;
  Serial.println("[SIAP] Kempeskan manset total (0 mmHg) & tunggu 3 detik sebelum mengukur lagi.");
}

// ==========================================
// 7. SETUP & MAIN LOOP
// ==========================================
void setup() {
  Serial.begin(115200);
  pinMode(PIN_SCK, OUTPUT);
  pinMode(PIN_OUT, INPUT);
  pinMode(PIN_LED_M, OUTPUT);
  pinMode(PIN_LED_H1, OUTPUT);
  pinMode(PIN_LED_H2, OUTPUT);
  digitalWrite(PIN_SCK, LOW);

  digitalWrite(PIN_LED_H1, HIGH); delay(150);
  digitalWrite(PIN_LED_H2, HIGH); delay(150);
  digitalWrite(PIN_LED_M, HIGH);  delay(250);
  digitalWrite(PIN_LED_M, LOW);
  digitalWrite(PIN_LED_H2, LOW);

  setupWiFi();
  if (!MODE_OFFLINE) {
    mqtt.setServer(MQTT_BROKER, MQTT_PORT);
    mqtt.setBufferSize(768); // Wajib >= 768 agar payload final_result selalu terkirim!
    pastikanMQTTTerhubung();
  }
  kalibrasiNol();
  Serial.println("\n[SIAP] Kalibrasi selesai! Pompa manset sampai LED Merah berkedip (170 mmHg).");
}

void loop() {
  cekKoneksiMQTT();
  if (!MODE_OFFLINE) mqtt.loop();

  if (Serial.available()) {
    String cmd = Serial.readStringUntil('\n');
    cmd.trim();
    if (cmd == "TEST_NORMAL")     kirimHasilAkhir(128, 78, 86, 95, false, false, 2.5);
    if (cmd == "TEST_HIPERTENSI") kirimHasilAkhir(168, 104, 88, 125, false, false, 2.5);
    if (cmd == "TEST_OTOT")       kirimHasilAkhir(155, 96, 82, 115, true, false, 2.6);
    if (cmd == "TEST_CEPAT")      kirimHasilAkhir(102, 64, 72, 78, false, true, 9.8);
  }

  long raw = bacaHX710B();
  if (raw == -1 || raw == 0) {
    digitalWrite(PIN_LED_H1, LOW);
    digitalWrite(PIN_LED_H2, LOW);
    digitalWrite(PIN_LED_M, !digitalRead(PIN_LED_M));
    delay(200);
    return;
  }

  float tekananMentah = (raw - titikNol) / SKALA_MMHG;

  if (stateSekarang == STANDBY && tekananMentah > -6.0 && tekananMentah < 6.0) {
    titikNol = (titikNol * 9 + raw) / 10;
    tekananMentah = 0.0;
  }

  // Filter 2 tahap (Detrend + High-Pass) agar penurunan tekanan cepat tidak menarik gelombang nadi ke bawah 0
  tekananPrev    = tekananFilter;
  tekananFilter  = (tekananFilter * 0.70) + (tekananMentah * 0.30);
  baselineLambat = (baselineLambat * 0.92) + (tekananFilter * 0.08);
  oscRawPrev     = oscRaw;
  oscRaw         = tekananFilter - baselineLambat;
  oscClean       = 0.85 * (oscClean + (oscRaw - oscRawPrev));

  bool artefakSaatIni = false;

  switch (stateSekarang) {
    case STANDBY:
      digitalWrite(PIN_LED_H1, HIGH);
      digitalWrite(PIN_LED_H2, LOW);
      digitalWrite(PIN_LED_M, LOW);

      if (tekananFilter > 20.0 && tekananFilter > tekananPrev + 0.5) {
        stateSekarang = INFLATION;
        tekananPuncak = tekananFilter;
        timerLogPompa = millis();
        Serial.println("\n[TAHAP 1: POMPA] Mulai memompa manset hingga 170 mmHg...");
      }
      break;

    case INFLATION:
      digitalWrite(PIN_LED_H1, HIGH);
      digitalWrite(PIN_LED_H2, (tekananFilter >= 40.0) ? HIGH : LOW);

      if (tekananFilter > tekananPuncak) {
        tekananPuncak = tekananFilter;
      }

      if (tekananFilter >= 170.0) {
        digitalWrite(PIN_LED_H1, LOW);
        digitalWrite(PIN_LED_H2, LOW);
        if (!sudahInfoBatasPompa) {
          sudahInfoBatasPompa = true;
          Serial.println("[STOP POMPA] Tekanan mencapai 170 mmHg! Berhenti memompa sekarang.");
        }
        if (millis() - timerKedip >= 100) {
          timerKedip = millis();
          statusKedip = !statusKedip;
          digitalWrite(PIN_LED_M, statusKedip);
        }
      } else {
        digitalWrite(PIN_LED_M, LOW);
        if (millis() - timerLogPompa >= 1000) {
          timerLogPompa = millis();
          Serial.print("Memompa... Tekanan saat ini: ");
          Serial.print(tekananFilter, 1);
          Serial.println(" mmHg");
        }
      }

      if (tekananPuncak >= 145.0 && tekananFilter < (tekananPuncak - 6.0)) {
        stateSekarang       = DEFLATION;
        waktuMulaiDeflasi   = millis();
        waktuCekLaju        = millis();
        tekananCekLaju      = baselineLambat;
        jumlahPeak          = 0;
        jumlahArtefakOtot   = 0;
        deflasiCepatSaatIni = false;
        digitalWrite(PIN_LED_M, LOW);
        Serial.println("\n[TAHAP 2: MENGUKUR] Tekanan mulai turun. Diam & rilekskan lengan...");
      } else if (tekananFilter < 8.0) {
        resetSiklus();
      }
      break;

    case DEFLATION:
      digitalWrite(PIN_LED_H1, HIGH);

      if (millis() - waktuCekLaju >= 2000 && baselineLambat > 45.0) {
        float lajuPerDetik = (tekananCekLaju - baselineLambat) / 2.0;
        Serial.print("Tekanan: ");
        Serial.print(baselineLambat, 1);
        Serial.print(" mmHg | Turun: ");
        Serial.print(lajuPerDetik, 1);
        Serial.print(" mmHg/dtk -> ");

        if (lajuPerDetik > 6.5) {
          deflasiCepatSaatIni = true;
          Serial.println("[PERINGATAN] TERLALU CEPAT! Kencangkan sedikit katup pompa.");
        } else if (lajuPerDetik < 1.2) {
          deflasiCepatSaatIni = false;
          Serial.println("[INFO] Agak lambat, boleh longgarkan katup sedikit sekali.");
        } else {
          deflasiCepatSaatIni = false;
          Serial.println("[OK] Kecepatan pas.");
        }

        tekananCekLaju = baselineLambat;
        waktuCekLaju   = millis();
      }

      // 1. Deteksi kontraksi otot keras (lonjakan oscClean > 4.5 mmHg)
      if (abs(oscClean) > 4.5) {
        artefakSaatIni = true;
        sedangNaik = false;
        digitalWrite(PIN_LED_H2, LOW);
        digitalWrite(PIN_LED_M, HIGH);
        if (millis() - timerLogOtot >= 1500) {
          timerLogOtot = millis();
          Serial.println("[PERINGATAN] Gerakan / otot lengan tegang terdeteksi!");
        }
        if (millis() - waktuPeakTerakhir > 450) {
          jumlahArtefakOtot++;
          waktuPeakTerakhir = millis();
        }
      } else {
        if (deflasiCepatSaatIni) {
          if (millis() - timerKedip >= 150) {
            timerKedip = millis();
            statusKedip = !statusKedip;
            digitalWrite(PIN_LED_M, statusKedip);
            digitalWrite(PIN_LED_H2, !statusKedip);
          }
        } else {
          digitalWrite(PIN_LED_M, LOW);
          digitalWrite(PIN_LED_H2, HIGH);
        }

        // 2. Deteksi puncak denyut nadi (ambang 0.22 mmHg & jeda 460 ms cegah hitung ganda)
        if (millis() - waktuMulaiDeflasi > 1500) {
          if (oscClean > 0.22) {
            if (!sedangNaik) {
              sedangNaik = true;
              lokalMaxOsc = oscClean;
              lokalMaxTekanan = baselineLambat;
            } else if (oscClean > lokalMaxOsc) {
              lokalMaxOsc = oscClean;
              lokalMaxTekanan = baselineLambat;
            }
          } else if (sedangNaik && oscClean < -0.05) {
            sedangNaik = false;
            unsigned long sekarang = millis();
            if (lokalMaxOsc <= 2.8 && (sekarang - waktuPeakTerakhir > 460) && jumlahPeak < MAX_PEAKS) {
              peakPressure[jumlahPeak] = lokalMaxTekanan;
              peakAmp[jumlahPeak]      = lokalMaxOsc;
              peakTime[jumlahPeak]     = sekarang;
              jumlahPeak++;
              waktuPeakTerakhir = sekarang;
            }
          }
        }
      }

      if (tekananFilter <= 45.0) {
        Serial.println("\n[TAHAP 3: SELESAI] Memproses hasil akhir...");
        prosesHasilOsilometrik();
        unsigned long flushStart = millis();
        while (millis() - flushStart < 1500) {
          if (!MODE_OFFLINE) mqtt.loop();
          delay(50);
        }
        resetSiklus();
      }
      break;
  }

  if (!MODE_OFFLINE && stateSekarang != STANDBY && millis() - timerStreamMQTT >= 150) {
    timerStreamMQTT = millis();
    if (mqtt.connected()) {
      StaticJsonDocument<192> rawDoc;
      rawDoc["device_id"]          = DEVICE_ID;
      rawDoc["mmHg"]               = round(tekananFilter * 10.0) / 10.0;
      rawDoc["osc"]                = round(oscClean * 100.0) / 100.0;
      rawDoc["muscle_contraction"] = artefakSaatIni;
      rawDoc["fast_deflation"]     = deflasiCepatSaatIni;

      char rawBuf[192];
      serializeJson(rawDoc, rawBuf);
      mqtt.publish(TOPIC_RAW, rawBuf);
    }
  }

  delay(25);
}
