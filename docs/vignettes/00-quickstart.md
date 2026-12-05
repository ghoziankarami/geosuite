# Mulai cepat: GeoSuite v3.3.0 dalam 5 menit

Panduan ini untuk **GeoSuite v3.3.0**. Semua perhitungan berjalan lokal di browser atau aplikasi desktop Anda tanpa mengunggah data ke server.

Saat pertama dibuka, GeoSuite langsung siap pakai di **Mode Quick** dengan proyek contoh laterit nikel sintetis (CC BY 4.0, dari [orebit-datasets](https://github.com/ghoziankarami/orebit-datasets)). Contoh ini dipakai untuk latihan, bukan data lapangan.

## 1. Jalur cepat: sampel ke estimasi awal (kurang dari 5 menit)

Mode Quick merangkum alur menjadi 4 langkah: **Tambah data → Periksa → Estimasi → Tinjau**.

1. [Buka Orebit Core](https://geosuite.orebit.id/Core.html?mode=quick).
2. Di layar awal, klik **Estimasi dengan contoh** untuk langsung memakai contoh laterit nikel bawaan yang sudah lulus cek kualitas.
3. GeoSuite memproses komposit 1 m secara otomatis lalu membuka layar **Tinjau pengaturan** di Orebit Resource. Periksa 6 parameter inti: sumber data, unsur (`ni_pct`), satuan (`%`), densitas, panjang komposit, dan cut-off.
4. Klik **Estimasi dengan pengaturan ini**. Dalam beberapa detik Anda mendapat ringkasan tonase, kadar rata-rata, logam terkandung, tabel grade-tonnage, verdict cross-validation, serta tombol **Ekspor PDF** dan **Simpan proyek (.orebit)**.

Hasil dari Mode Quick adalah **estimasi skrining awal**, bukan pelaporan Sumber Daya Mineral (JORC/KCMI/NI 43-101).

## 2. Coba 4 paket latihan dari orebit-datasets (1 klik)

Di Core, buka **Impor** lalu pilih salah satu paket latihan CC BY 4.0 di bagian **Dataset latihan (orebit-datasets)**:

- **Laterit Nikel (Ni/Co):** 350 lubang, horison limonit dan saprolit (`02-nikel-laterit`).
- **Emas Epitermal (Au/Ag):** urat emas dengan kadar dalam `g/t` (`01-emas-epitermal`).
- **Timah Placer (Sn kg/m3):** endapan aluvial berbasis volume (`03-timah-placer`).
- **Benchmark Known-Answer:** dataset verifikasi analitik dengan jawaban pasti (`known-answer`).

Anda juga bisa mengunduh CSV mentahnya kapan saja dari [github.com/ghoziankarami/orebit-datasets](https://github.com/ghoziankarami/orebit-datasets).

## 3. Data bor Anda sendiri

1. Di Core, klik **Impor data Anda** lalu masukkan 4 file CSV (`Collar`, `Survey`, `Assay`, `Geology`/`Litho`).
2. Kolom seperti `Au (g/t)`, `Cu (%)`, atau kode lab seperti `-0.005` (di bawah batas deteksi) dan `-999` (kosong) dikenali otomatis.
3. Periksa ringkasan **Validasi**. Bila ada temuan yang menghambat (collar hilang, overlap, atau ID tidak cocok), perbaiki pada sumber CSV Anda lalu muat ulang sebelum lanjut ke estimasi.
4. Simpan pekerjaan lewat menu **Proyek** di kanan atas sebagai file `.orebit` agar aman di luar penyimpanan browser.

## 4. Mode Rinci (Detailed) untuk kontrol penuh

Gunakan tombol **Quick | Rinci** di header kapan saja bila Anda ingin memeriksa atau mengatur tahap detail satu per satu:

- **Core:** tabel mentah, Strip Log, Penampang, Desurvey, Gabung, dan **Domain 3D** (kontak permukaan atau cincin penampang, ekspor DXF/OBJ). Lihat [panduan Domain → Assay → Resource](https://geosuite.orebit.id/docs/#/ref/domain-workflow).
- **Assay:** statistik unsur, deteksi & penerapan **Top-Cut**, **Statistik Domain**, QA/QC, dan panjang **Komposit** khusus.
- **Resource:** eksperimen & fitting **Variogram** (termasuk arah 3D), ukuran sel **Block Model**, estimasi **IDW + OK + NN**, **Cross-Val**, **Swath**, **Penampil 3D**, dan **Laporan Handoff**.

## 5. Asisten AI opsional (gratis 1 klik atau lokal Ollama)

Asisten AI **mati secara default** dan tidak pernah mengirim permintaan jaringan saat aplikasi dibuka. Bila ingin memakainya:

- **Gratis 1 klik (OpenRouter):** klik **Asisten AI** di header lalu klik **Hubungkan AI Gratis (OpenRouter)**. Daftar akun gratis, klik sekali, dan kunci aktif otomatis di memori browser dengan model gratis tanpa perlu menyalin API key manual.
- **Lokal atau API sendiri:** pilih preset **Ollama**, **LM Studio**, atau **OpenAI** di panel yang sama.
- Sebelum pesan pertama dikirim, GeoSuite selalu meminta persetujuan eksplisit dan hanya mengizinkan satu host tujuan (tanpa mengirim baris CSV mentah kecuali Anda mencentang opsi per pesan).

## 6. Aplikasi Desktop dan pemakaian offline

- **Web / PWA:** buka `Core`, `Assay`, dan `Resource` sekali saat online, lalu pilih **Install app** di Chrome/Edge atau **File → Add to Dock** di Safari macOS 14+.
- **Desktop (1 aplikasi tunggal):** unduh `Orebit-GeoSuite.exe` (Windows) atau `Orebit-GeoSuite-macos.dmg` (macOS) beserta daftar checksum `SHA256SUMS.txt` dari [GitHub Releases](https://github.com/ghoziankarami/geosuite/releases/latest).

## Langkah selanjutnya

- **Studi kasus produksi nyata (lanjutan):** baca [Tutorial Thalanga VMS](01-thalanga-vms.md) yang memandu dataset publik Queensland dari kompilasi mentah sampai rekonsiliasi grade-tonnage terhadap produksi tambang 1989–1998.
- **Referensi lengkap:** buka [Manual GeoSuite](https://geosuite.orebit.id/docs/) untuk rincian setiap layar, parameter, dan verifikasi numerik.
