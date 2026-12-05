# PRD Tele-BP: Dashboard Pemantau Tekanan Darah

Versi 0.1 (draf), 2 Desember 2026. Disusun untuk tim Tele-BP.

## 1. Ringkasan

Tele-BP adalah sistem pemantau tekanan darah semi-otomatis hemat biaya. Sistem ini menggabungkan mekanik pneumatik manual (manset dan pompa tangan), sensor tekanan HX710B pada ESP32, telemetri IoT berbasis MQTT, dan AI Agent sebagai asisten kesehatan interaktif. PRD ini mendefinisikan **dashboard web** yang menampilkan data alat secara realtime, menyimpan riwayat, dan menjadi antarmuka bagi AI Agent.

**Status saat ini:** firmware ESP32 sudah mengirim JSON tiap 250 ms (4 Hz) ke topik `telebp/tim01/tekanan` pada broker publik `broker.emqx.io`. Dashboard belum dibuat. Prioritas pertama adalah memverifikasi koneksi WiFi dan MQTT end-to-end.

**Penafian:** produk ini adalah prototipe edukasi/penelitian, bukan alat medis tersertifikasi. Hasilnya tidak boleh dipakai sebagai dasar diagnosis atau keputusan pengobatan.

## 2. Latar Belakang dan Masalah

- Tensimeter digital otomatis relatif mahal dan datanya biasanya terkunci di aplikasi vendor.
- Pengukuran manual tidak meninggalkan riwayat yang mudah dibagikan ke tenaga kesehatan.
- Pengguna awam sulit menafsirkan angka tekanan darah tanpa konteks.

Tele-BP menjawabnya dengan perangkat murah, data terbuka lewat MQTT, visualisasi yang jelas, dan penjelasan berbahasa awam dari AI Agent.

## 3. Tujuan, Non-Tujuan, dan Metrik Sukses

### Tujuan

1. Menampilkan tekanan manset secara realtime dengan latensi rendah.
2. Menunjukkan status koneksi alat dan broker dengan jelas.
3. Menyimpan dan menampilkan riwayat pengukuran.
4. Menyediakan AI Agent yang menjelaskan hasil dengan aman.
5. Memberi pengalaman visual modern dengan 3D dan motion yang bermakna.

### Non-Tujuan (versi awal)

- Klaim akurasi medis atau sertifikasi alat kesehatan.
- Diagnosis penyakit oleh AI.
- Aplikasi native iOS/Android (cukup web responsif/PWA).
- Dukungan banyak alat sekaligus per akun (ditunda ke v2).

### Metrik Sukses

| Metrik | Target MVP |
| --- | --- |
| Latensi alat ke layar | di bawah 1 detik pada jaringan normal |
| Frame rate dashboard saat streaming 4 Hz | 60 fps desktop, minimal 30 fps ponsel menengah |
| Waktu muat awal (3G cepat, tanpa 3D) | di bawah 3 detik |
| Ukuran bundel awal | di bawah 250 KB gzip (3D dimuat malas) |
| Keberhasilan alur sesi pengukuran | minimal 90% sesi uji selesai tanpa bantuan |
| Uptime koneksi dashboard (reconnect otomatis) | pulih dalam 10 detik setelah putus |

## 4. Pengguna dan Skenario

| Persona | Kebutuhan |
| --- | --- |
| **Pengguna rumahan** (mis. lansia atau keluarganya) | Angka besar dan jelas, panduan langkah, riwayat sederhana |
| **Tim pengembang/penguji** | Panel diagnostik: status WiFi/MQTT, data mentah, log |
| **Juri/peninjau demo** | Tampilan menarik yang langsung menjelaskan cara kerja sistem |

**Skenario utama:** pengguna memasang manset, menyalakan alat, membuka dashboard, memulai sesi, memompa manset secara manual, melihat tekanan naik di gauge 3D, lalu melihat hasil dan penjelasan singkat dari AI Agent.

## 5. Ruang Lingkup Fitur

### MVP (Fase 1 dan 2)

- **P0** Halaman diagnostik koneksi: status broker, status alat (online/offline), pesan terakhir, jumlah pesan per detik.
- **P0** Gauge tekanan realtime (angka besar + gauge) dan grafik garis berjalan.
- **P0** Indikator batas tekanan tercapai (`batas_tercapai`) selaras dengan LED alat.
- **P1** Sesi pengukuran: tombol mulai/selesai, penanda waktu, ringkasan sesi.
- **P1** Riwayat sesi (daftar dan detail) dengan ekspor CSV.
- **P1** Visual 3D fungsional (manset atau gauge yang bereaksi terhadap data).

### Fase 3

- **P1** AI Agent chat yang membaca ringkasan sesi dan riwayat.
- **P2** Kalibrasi dari antarmuka (input nilai referensi dari manometer pembanding).
- **P2** Estimasi sistolik/diastolik (lihat bagian pertanyaan terbuka).

### v2

- Akun pengguna, banyak perangkat, berbagi laporan ke dokter (PDF), notifikasi, PWA offline.

## 6. Alur Pengguna

1. **Buka dashboard.** Banner status menunjukkan broker terhubung/tidak dan alat online/offline.
2. **Mulai sesi.** Pengguna menekan Mulai. Dashboard memberi panduan langkah singkat (posisi duduk, manset sejajar jantung).
3. **Pompa manual.** Tekanan naik di gauge dan grafik. Saat `batas_tercapai` aktif, tampil peringatan berhenti memompa.
4. **Turunkan tekanan perlahan.** Dashboard merekam kurva penurunan.
5. **Selesai.** Ringkasan sesi tersimpan (puncak tekanan, durasi, kualitas sinyal).
6. **Tanya AI.** Pengguna bertanya, mis. "apa arti hasil ini?"; agent menjawab dengan konteks sesi.

## 7. Kebutuhan Fungsional

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| F1 | Dashboard subscribe ke broker lewat MQTT over WebSocket dan memperbarui UI untuk tiap pesan. | P0 |
| F2 | Reconnect otomatis dengan backoff; tampilkan status "menyambung ulang". | P0 |
| F3 | Tampilkan alat offline jika tidak ada pesan lebih dari 3 detik atau status LWT `offline`. | P0 |
| F4 | Grafik menampilkan jendela geser (mis. 60 detik) dengan penurunan sampel (downsampling) bila perlu. | P0 |
| F5 | Parsing payload dengan validasi skema; pesan rusak dicatat tetapi tidak merusak UI. | P0 |
| F6 | Sesi pengukuran dapat dimulai, dihentikan, dan disimpan. | P1 |
| F7 | Riwayat dapat difilter berdasarkan tanggal dan diekspor ke CSV. | P1 |
| F8 | Panel diagnostik menampilkan data mentah, laju pesan, dan log koneksi. | P1 |
| F9 | AI Agent menjawab berdasarkan data sesi dengan batasan keselamatan (bagian 11). | P1 |
| F10 | Mode gelap/terang mengikuti preferensi sistem; mendukung `prefers-reduced-motion`. | P2 |

## 8. Kontrak Data MQTT

### Topik

| Topik | Arah | Isi |
| --- | --- | --- |
| `telebp/<id>/tekanan` | alat ke dashboard | Data pengukuran 4 Hz |
| `telebp/<id>/status` | alat ke dashboard | `online`/`offline` (retained, offline lewat LWT) |
| `telebp/<id>/cmd` | dashboard ke alat | Perintah (v2: kalibrasi ulang titik nol) |

Ganti `<id>` dengan ID perangkat yang sulit ditebak. Untuk produksi, jangan memakai nama tim yang mudah ditebak.

### Payload saat ini (dari firmware)

```json
{"tekanan": 12.3, "selisih_raw": 43050, "batas_tercapai": false}
```

### Usulan penambahan

- `ts`: cap waktu (ESP32 dapat memakai NTP) agar urutan data konsisten.
- `seq`: nomor urut untuk mendeteksi paket hilang.
- `fw`: versi firmware.
- Satuan dan skala harus dijelaskan di dokumen: nilai `tekanan` saat ini adalah `selisih_raw / 3500`, belum terkalibrasi ke mmHg.

## 9. Arsitektur dan Stack

```
ESP32 + HX710B --WiFi/MQTT 1883--> Broker MQTT --WebSocket--> Dashboard (browser)
                                        |
                                        +--> Backend ringan --> Database riwayat
                                                    |
                                                    +--> Claude API (AI Agent)
```

| Lapisan | Pilihan |
| --- | --- |
| Frontend | Vite + React + TypeScript |
| Styling dan komponen | Tailwind CSS v4 + shadcn/ui |
| MQTT klien | mqtt.js (WebSocket) |
| State | Zustand |
| Grafik realtime | uPlot |
| 3D | three.js + React Three Fiber + drei (dimuat malas, model Draco/Meshopt) |
| Motion | Motion (Framer Motion), GSAP + ScrollTrigger dan Lenis bila perlu |
| Backend (Fase 3) | Hono atau serverless function |
| Database (Fase 2/3) | Supabase (Postgres) atau InfluxDB untuk deret waktu |
| AI | Claude API lewat backend |

**Catatan jaringan:** browser tidak bisa memakai port TCP 1883. Gunakan `wss://broker.emqx.io:8084/mqtt` (halaman HTTPS) atau `ws://broker.emqx.io:8083/mqtt` (pengembangan lokal). Untuk produksi, gunakan broker sendiri dengan TLS dan autentikasi.

## 10. Desain, 3D, dan Motion (Anti-Slop)

**Prinsip**

1. **Fungsi dahulu.** Setiap elemen 3D dan animasi harus mengomunikasikan data. Contoh: manset 3D mengembang sesuai `tekanan`, warna berubah mendekati batas, denyut halus saat sinyal stabil.
2. **Satu arah visual yang konsisten.** Pilih satu bahasa desain (mis. instrumen presisi klinis), tetapkan token warna, spasi, dan radius sejak awal.
3. **Tipografi disengaja.** Satu font tampilan, satu font mono untuk angka tekanan agar tidak bergeser lebarnya saat berubah.
4. **Hindari klise.** Tanpa gradien ungu-biru generik, kartu kaca berlebihan, ikon stok, atau animasi fade-in di semua elemen.
5. **Motion bermakna dan hemat.** Durasi pendek, easing konsisten, dan hormati `prefers-reduced-motion`.
6. **Aksesibilitas.** Kontras AA, angka tidak hanya dibedakan lewat warna, label ARIA untuk gauge.

**Anggaran performa 3D:** batasi DPR (`[1, 1.5]`), jeda render saat tab tidak terlihat, gunakan bentuk prosedural atau model di bawah 500 KB, dan sediakan fallback 2D untuk perangkat lemah atau tanpa WebGL.

**Layar utama**

- **Beranda/Live:** gauge 3D, angka besar, grafik, status koneksi.
- **Sesi:** panduan langkah dan kontrol mulai/selesai.
- **Riwayat:** daftar, detail, ekspor.
- **Asisten:** chat AI dengan kartu ringkasan sesi.
- **Diagnostik:** log, data mentah, status perangkat (untuk tim).

## 11. AI Agent

**Peran:** menjelaskan hasil pengukuran dan tren dalam bahasa awam, memberi panduan cara mengukur dengan benar, dan mendorong konsultasi ke tenaga kesehatan bila perlu.

**Masukan konteks:** ringkasan sesi terbaru, riwayat singkat, dan metadata kualitas sinyal. Jangan mengirim lebih banyak data pribadi daripada yang diperlukan.

**Batasan keselamatan (wajib)**

- Tidak mendiagnosis, tidak meresepkan atau mengubah obat, dan tidak menyatakan kondisi aman atau tidak aman secara pasti.
- Mengingatkan bahwa alat ini prototipe dan tidak terkalibrasi medis.
- Bila pengguna menyebut gejala berat (nyeri dada, sesak, lemah satu sisi tubuh, pingsan, sakit kepala hebat mendadak), agent menyarankan segera mencari bantuan medis darurat.
- Bila data sesi tidak valid (sinyal putus-putus, tekanan tidak masuk akal), agent meminta pengukuran ulang alih-alih menafsirkan.

**Teknis:** dipanggil lewat backend (kunci API tidak pernah di frontend), respons streaming, batas laju per pengguna, dan log percakapan hanya dengan persetujuan pengguna.

## 12. Kebutuhan Non-Fungsional

- **Performa:** sesuai metrik bagian 3; pembaruan UI di-batch per frame agar 4 Hz tidak memicu render berlebihan.
- **Keandalan:** alat dan dashboard tetap pulih otomatis dari putus WiFi/broker. Firmware perlu memanggil `WiFi.reconnect()` secara berkala bila koneksi awal gagal.
- **Keamanan:** TLS (wss/mqtts), autentikasi broker, ID perangkat acak, validasi semua masukan, tidak menyimpan kredensial di repositori publik (SSID dan sandi WiFi di firmware jangan di-commit).
- **Privasi:** data tekanan darah termasuk data kesehatan. Minimalkan data pribadi, minta persetujuan eksplisit, sediakan hapus data, dan jangan memakai topik publik yang mudah ditebak untuk data nyata.
- **Kompatibilitas:** Chrome, Edge, Safari, Firefox versi terbaru; ponsel menengah; layar 360 px ke atas.
- **Observabilitas:** log koneksi di panel diagnostik; penghitung pesan hilang berdasarkan `seq`.

## 13. Risiko dan Mitigasi

| Risiko | Dampak | Mitigasi |
| --- | --- | --- |
| Nilai belum terkalibrasi ke mmHg | Angka menyesatkan | Kalibrasi terhadap manometer referensi; beri label "belum terkalibrasi" hingga selesai |
| Broker publik tidak andal dan tidak privat | Data bocor atau terputus | Pindah ke broker sendiri (EMQX/Mosquitto) dengan TLS dan auth |
| Derau sensor dan drift titik nol | Pembacaan tidak stabil | Kalibrasi nol ulang per sesi, filter, deteksi sinyal buruk |
| WiFi mempengaruhi pembacaan ADC | Noise | Pertahankan pembacaan di critical section (sudah ada), pisahkan tugas bila perlu |
| 3D berat di ponsel lemah | Lag | Anggaran performa, fallback 2D, muat malas |
| AI memberi saran medis berlebihan | Risiko keselamatan | Guardrail bagian 11, uji skenario berisiko, tinjauan manusia |
| Salah paham sebagai alat medis | Risiko etis/hukum | Penafian jelas di UI dan materi demo |

## 14. Rencana dan Milestone

| Fase | Isi | Kriteria selesai |
| --- | --- | --- |
| **0. Verifikasi koneksi** | Cek WiFi dan MQTT dengan MQTTX; tambah LWT, `ts`, `seq` di firmware | Pesan terbaca di MQTTX; status online/offline akurat |
| **1. Live dashboard** | Koneksi MQTT WebSocket, gauge, grafik, status, diagnostik | Data tampil realtime dan pulih setelah putus |
| **2. Sesi dan riwayat** | Alur sesi, penyimpanan, ekspor CSV, visual 3D fungsional | Sesi tersimpan dan dapat dibuka ulang |
| **3. AI Agent** | Backend, chat, guardrail, uji skenario | Lolos daftar uji keselamatan |
| **4. Poles dan demo** | Motion, aksesibilitas, performa, dokumentasi | Metrik bagian 3 tercapai |

## 15. Pertanyaan Terbuka

1. **Sistolik/diastolik:** firmware sekarang hanya mengirim tekanan manset. Untuk mendapat sistolik dan diastolik dengan metode osilometrik, perlu analisis amplitudo osilasi denyut pada kurva penurunan tekanan. Apakah ini masuk target tim, dan di sisi mana dihitung (ESP32 atau dashboard)?
2. **Kalibrasi:** manometer referensi apa yang tersedia dan bagaimana prosedurnya?
3. **Akun:** apakah MVP cukup tanpa login, atau perlu akun sejak awal karena data kesehatan?
4. **Broker:** kapan pindah dari broker publik ke broker sendiri?
5. **Target pengguna demo:** siapa audiens utama (juri lomba, dosen, pengguna nyata)? Ini menentukan seberapa besar investasi 3D dan cerita visual.
6. **Bahasa:** hanya Indonesia, atau juga Inggris?
