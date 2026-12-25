# Mulai cepat: GeoSuite v3.5.0 dalam 60 detik

Panduan ini untuk **GeoSuite v3.5.0**, dengan grafik MCP dan Quick Estimate di ponsel. Estimasi berjalan di perangkat Anda. Jika memakai AI cloud, periksa konteks yang dikirim ke penyedia AI.

Pintu utama sekarang **`GeoSuite.html`**: satu jendela dengan Project Dashboard, pohon proyek yang bisa dicari, Quick Estimate satu klik, dan 3D Studio lima lapis. Halaman `Core.html`, `Assay.html` dan `Resource.html` tetap ada bila Anda ingin membuka satu tahap saja.

Saat pertama dibuka, proyek contoh laterit nikel sintetis sudah termuat (CC BY 4.0, dari [orebit-datasets](https://github.com/ghoziankarami/orebit-datasets)). Data ini untuk latihan, bukan data lapangan.

## 1. Jalur cepat: satu klik ke estimasi pertama (sekitar 60 detik)

1. [Buka GeoSuite](https://geosuite.orebit.id/GeoSuite.html), atau jalankan aplikasi desktop.
2. Klik **Quick Estimate** di Project Dashboard. Di ponsel tombolnya bernama **Quick**.
3. GeoSuite menjalankan 12 langkah utama Core → Assay → Resource berurutan: komposit 1 m, validasi, variogram, block model, estimasi, cross-validation. Bilah progres kecil menampilkan `Quick Estimate · Langkah X/12 · [tahap]` dengan tombol **Stop Quick**; tanpa tab baru dan tanpa layar putih penuh.
4. Project Dashboard terisi dengan tonase, kadar rata-rata, logam terkandung, tabel grade-tonnage, verdict cross-validation, serta tombol **Ekspor PDF** dan **Simpan proyek (.orebit)**.

Quick Estimate memakai default yang wajar dan tetap sama setiap kali. Hasilnya untuk melihat awal, bukan pernyataan Sumber Daya.

## 2. Lihat proyek dalam 3D (offline, tanpa plugin)

Buka **3D Studio** dari sidebar. Satu penampil dengan lima lapis, masing-masing bisa dimatikan dan diurutkan ulang:

1. **Lubang bor**: jejak bor, disc collar, tutup akhir lubang, dan bar assay.
2. **Topografi dan permukaan kontak** dari Core.
3. **Solid domain 3D** dari Core.
4. **Block model** dari Resource, diwarnai menurut kadar, varians, atau kelas.
5. **Variogram dan ellipsoid pencarian**, dengan pemeriksaan neighbourhood pada blok yang dipilih.

Lapis 1 sampai 3 langsung tampil setelah impor Core, bahkan sebelum ada estimasi. Lapis 4 menampilkan "Belum diestimasi" sampai Anda menjalankan Quick Estimate atau Resource. Eksagerasi vertikal 1x sampai 5x tidak meregangkan disc collar atau ellipsoid. Three.js ikut di dalam aplikasi, jadi studio tetap jalan tanpa internet.

Menu lama **14 Tampilan Blok 3D** di pohon Resource membuka panel yang sama dengan block model sebagai fokus.

## 3. Coba dataset latihan publik (sekitar satu menit masing-masing)

Dari **Impor**, pilih paket latihan CC BY 4.0 di bagian **Dataset latihan (orebit-datasets)**:

- **Laterit Nikel (Ni/Co):** 350 lubang pada horison limonit dan saprolit (`02-nikel-laterit`; skrining default `30×30×3 m`, volume model `51,23 Mm³` vs pembanding bor `58,97 Mm³`, `143,44 Mt` @ `1,44% Ni` pada asumsi SG 2,8).
- **Emas Epitermal (Au/Ag):** urat emas dengan kadar `g/t` (`01-emas-epitermal`; skrining default `25×25×5 m`, volume model `11,28 Mm³` vs pembanding bor `33,75 Mm³`, `31,60 Mt` @ `0,24 g/t Au` pada asumsi SG 2,8).
- **Timah Placer (Sn kg/m3):** endapan aluvial berbasis volume, berbeda dari kadar batuan keras dalam `%`. Cocok untuk memeriksa satuan dan densitas (`03-timah-placer`; skrining default `25×25×1 m`, volume model `7,09 Mm³` vs pembanding bor `13,35 Mm³` @ `0,072 kg/m³ Sn`).

Amplop skrining membatasi elevasi blok ke rentang sampel pada kolom bor terdekat (tidak ada blok seluruhnya di atas collar atau di bawah ujung lubang) dan menampilkan pembanding volume dari luas poligon luar × panjang bor rata-rata di ringkasan Estimasi Cepat.

**Benchmark Known-Answer:** dataset verifikasi analitik dengan jawaban pasti (`known-answer`). Benchmark ini tersedia di GeoSuite. Repositori publik berisi tiga paket data bor dan dua paket tambang terbuka. [Coba contoh open pit](https://github.com/ghoziankarami/orebit-datasets/blob/main/docs/USE_WITH_OREBIT_APPS.md).

Thalanga VMS (Zn/Pb/Cu), data bor publik Queensland, tidak ada di daftar tombol itu; datanya dipakai oleh [Tutorial Thalanga VMS](01-thalanga-vms.md) untuk alur lengkap dari kompilasi mentah sampai rekonsiliasi grade-tonnage dengan produksi tambang 1989–1998.

CSV mentah selalu tersedia di [github.com/ghoziankarami/orebit-datasets](https://github.com/ghoziankarami/orebit-datasets).

## 4. Data bor Anda sendiri

1. Di Core, klik **Impor data Anda** lalu pilih 4 file CSV (`Collar`, `Survey`, `Assay`, `Geology`/`Litho`).
2. Satuan yang didukung (`OrebitGradeUnits`) meliputi fraksi massa (`%`, `g/t`, `ppm`, `ppb` — termasuk Au, Ag, Cu, Ni, Co, Fe, Zn, Pb, serta abu/TM/IM/TS batubara dalam `%`), volumetrik (`kg/m³`, `g/m³` — timah placer / mineral berat), dan nilai kalori batubara (`kcal/kg`, `MJ/kg`, `1 kcal/kg = 0,0041868 MJ/kg` ISO 1928, berbobot massa tanpa tonase logam palsu). Kolom seperti `Au (g/t)`, `Cu (%)`, `Sn (kg/m³)`, atau `CV (kcal/kg)` serta kode lab seperti `-0.005` atau `-999` dikenali otomatis. Satuan yang belum didukung (`oz/t`, `lb/t`, `ct/t`, `ct/m³`) ditolak dengan jelas, tidak ditebak.
3. Periksa ringkasan **Validasi**. Bila ada temuan yang menghambat (collar hilang, overlap, atau ID tidak cocok), perbaiki pada sumber CSV lalu muat ulang sebelum lanjut.
4. Simpan pekerjaan lewat menu **Proyek** sebagai file `.orebit` agar aman di luar penyimpanan browser.

Lanjutkan tahap rinci di pohon yang sama: Desurvey, Gabung, Domain, statistik dan komposit Assay, Variografi, Block Model, Estimasi, dan laporan PDF.

## 5. Skala dataset di browser

- Pengukuran lokal di Chromium pada laptop **Apple A18 Pro · 8 GiB RAM** (6 inti):
  - **35.010 interval (1.167 lubang, 10.908 blok 45×45×5 m):** impor `0,12 dtk`, grid `0,21 dtk`, kriging Web Worker `0,88 dtk`, jeda frame terpanjang `33,3 ms` (`0` frame > 50 ms; turun dari `450 ms` sebelum Worker).
  - **150.000 interval (5.000 lubang, 47.184 blok 45×45×5 m):** impor `0,46 dtk`, grid `0,68 dtk`, kriging Web Worker `2,74 dtk`, jeda frame terpanjang `99,9 ms` (`0` frame > 100 ms; turun dari `833 ms` sebelum Worker).
- Kriging dijalankan di **Web Worker** terpisah dengan kode hitung yang sama persis, sehingga layar tetap merespons dan tombol **Batal** langsung menghentikan proses tanpa menyisakan hasil parsial. Rangkaian tes juga mengimpor dan mengomposit 150.000 baris dari 5.000 lubang di browser desktop biasa.
- Semua data berada di memori browser, jadi proyek yang sangat besar melambat saat dibuka dan diestimasi ulang sebelum benar-benar gagal. Itu skala yang terukur, bukan batas keras; untuk dataset sangat besar, pakai aplikasi desktop.
- Variogram Map, directional scan, dan sensitivity otomatis mengambil subsampel pada komposit besar dan menyebutkannya di baris status, sehingga impor besar tidak membekukan tab.

## 6. Asisten AI opsional (gratis 1 klik atau lokal Ollama)

Asisten AI **mati secara default** dan tidak pernah mengirim permintaan jaringan saat aplikasi dibuka. Bila ingin memakainya:

- **Gratis 1 klik (OpenRouter):** klik **Asisten AI** di header lalu **Hubungkan AI Gratis (OpenRouter)**, dengan kunci hanya di memori.
- **Lokal atau API sendiri:** pilih preset **Ollama**, **LM Studio**, atau **OpenAI** di panel yang sama.
- Sebelum pesan pertama, GeoSuite meminta persetujuan eksplisit, hanya mengizinkan satu host tujuan, dan tidak mengirim baris CSV mentah kecuali Anda mencentang opsi per pesan.

## 7. Aplikasi Desktop dan pemakaian offline

- **Web / PWA:** buka GeoSuite sekali saat online, lalu pilih **Install app** di Chrome/Edge atau **File → Add to Dock** di Safari macOS 14+. Jalan offline setelah shell dan modulnya dibuka sekali.
- **Desktop (1 aplikasi tunggal):** unduh `Orebit-GeoSuite.exe` (Windows) atau `Orebit-GeoSuite-macos.dmg` (macOS) dari [GitHub Releases](https://github.com/ghoziankarami/geosuite/releases/latest). Cocokkan SHA-256 berkas unduhan dengan nilai di samping nama berkas pada bagian **Assets**.

## 8. Angka ini apa, dan apa bukan

- Keluaran GeoSuite adalah **estimasi skrining**. Ini **bukan Sumber Daya Mineral atau Cadangan Mineral** menurut KCMI, JORC (2012), atau NI 43-101.
- GeoSuite tidak menyediakan **Competent Person** atau Qualified Person. Sumber Daya atau Cadangan yang dilaporkan memerlukan Competent Person yang bertanggung jawab meninjau geologi, QA/QC, densitas, metalurgi, ekonomi, dan status hukum, lalu menandatangani pernyataan publiknya.
- Solid domain adalah interpretasi, dan densitas pada contoh adalah asumsi. Periksa keduanya terhadap log dan penampang sebelum memakai tonase apa pun.

## Langkah selanjutnya

- **Referensi lengkap:** buka [Manual GeoSuite](https://geosuite.orebit.id/docs/) untuk rincian setiap layar, parameter, dan verifikasi numerik.
- **English:** [Quickstart](en/00-quickstart.md).
