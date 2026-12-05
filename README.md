# Sistem Informasi Keuangan Bendahara
**Pondok Pesantren Nurul Hidayah Alkhodijiyyah**

Aplikasi pembukuan, verifikasi silang, pengarsipan bukti, dan pelaporan keuangan bendahara Pondok Pesantren Nurul Hidayah Alkhodijiyyah yang dirancang untuk menjaga akurasi kas tunai, rekening bank, kewajiban tunggakan, dan audit transaksi harian.

---

## 1. Ketentuan Prinsip & Ruang Lingkup Sistem

1. **Tiga Petugas Terstruktur (Tanpa Petugas Ke-4)**:
   - Seluruh operasional pembukuan dijalankan oleh **3 petugas** (`PETUGAS_1`, `PETUGAS_2`, `PETUGAS_3`).
   - Setiap transaksi pengesahan menerapkan aturan **verifikasi silang anti-self-approval**: petugas tidak diperbolehkan memverifikasi/mengesahkan sendiri transaksi yang ia catat.
2. **Fokus Murni Keuangan (Tanpa Data Master Santri)**:
   - Tidak terdapat menu atau tabel *Data Santri*, *Data Wali Santri*, maupun *Data Kobong*.
   - Identitas pembayar atau pihak penunggak diinput secara manual langsung pada formulir transaksi sehingga bendahara dapat langsung mencatat pembayaran tanpa prasyarat pendaftaran master data.
3. **Saldo & Laporan Berbasis Transaksi Terverifikasi**:
   - Hanya transaksi yang tidak dibatalkan (`isVoided = false`) dan berstatus `TERVERIFIKASI` yang dihitung ke dalam Saldo Kas Tunai, Saldo Rekening Bank, Buku Kas Umum, Jurnal Umum, Buku Besar, dan 17 Laporan Resmi.

---

## 2. Pembagian Tugas Tiga Petugas

| Peran | Tanggung Jawab Utama | Hak Akses Laporan |
| :--- | :--- | :--- |
| **Petugas 1** | Penerimaan infak & pemasukan harian, input nama pembayar manual, pencatatan pengeluaran harian sesuai kewenangan, unggah & cetak kuitansi per transaksi | Kuitansi & Arsip Bukti Transaksi (tidak menyusun laporan akhir) |
| **Petugas 2** | Pemeriksaan silang transaksi dari Petugas 1, pengelolaan *Buku Tunggakan*, *Buku Rekap Infak*, *Buku Setoran kepada Pimpinan*, dan *Berita Acara Pemeriksaan* | 8 Laporan Resmi (Bulanan, Tahunan, Penerimaan, Tunggakan, Rekap Infak, Pemeriksaan, Per Kategori, Per Petugas) |
| **Petugas 3 (Admin Utama)** | Pengelolaan *Buku Kas Umum*, *Buku Kas Bank*, *Rekonsiliasi Kas & Bank*, *Jurnal Umum*, *Buku Besar*, Manajemen Pengguna (maks. 3 petugas & email pemulihan), Backup & Pemulihan JSON, serta Identitas & Logo Pondok | Seluruh 17 Laporan Resmi Lengkap + Ekspor Excel (`.xlsx`) & PDF Resmi |

> **Keamanan Login & Reset Kata Sandi**:
> - Token sesi login dan token reset kata sandi di-*hash* dengan **HMAC-SHA256** menggunakan `AUTH_SECRET` sebelum disimpan di SQLite (token mentah tidak pernah disimpan di database).
> - Halaman login menyediakan fitur **"Lupa kata sandi?"** untuk mengirim permintaan reset satu kali pakai (masa berlaku 15 menit) tanpa membocorkan status terdaftar/tidaknya akun (*non-enumeration*).
> - Demi keamanan, tidak ada fitur pendaftaran publik (*register*) karena jumlah petugas dibatasi mutlak 3 akun oleh Admin Utama.
> - Sistem otomatis keluar (*auto-logout*) setelah 15 menit tanpa aktivitas (dengan peringatan 60 detik sebelumnya).

---

## 3. Modul & 17 Laporan Resmi

### Buku Administrasi & Modul Operasional
1. **Dashboard Utama**: Kartu ringkasan saldo & status, grafik analisis (Arus Kas Bulanan, Tren Saldo, Komposisi Jenis Infak, Tunai vs Transfer, Tren Tunggakan), serta filter periode Tahun/Bulan.
2. **Penerimaan & Pengeluaran**: Nomor transaksi otomatis berurutan, input nominal terformat otomatis ribuan Indonesia (`Rp 1.000.000`), deteksi duplikat penerimaan, unggah bukti gambar/dokumen, cetak kuitansi PDF, serta revisi & pembatalan (*void*) beralasan wajib.
3. **Buku Setoran kepada Pimpinan**: Pencatatan setoran dana tunai kepada pimpinan pondok dengan pelacakan saldo terverifikasi.
4. **Buku Tunggakan & Rekap Infak**: Pencatatan kewajiban & cicilan pembayaran manual tanpa master santri, serta rekapitulasi infak makan/listrik/lainnya tanpa penghitungan ganda.
5. **Buku Kas Umum (BKU) & Buku Kas Bank**: Pencatatan kronologis saldo kas tunai, saldo bank, dan total saldo berjalan.
6. **Buku Pemeriksaan & Rekonsiliasi Keuangan**: Pemeriksaan silang kelengkapan bukti dan pencocokan pecahan kas fisik/mutasi bank beserta berita acara selisih.
7. **Jadwal Kegiatan & Notifikasi**: Penjadwalan agenda keuangan pondok lengkap dengan notifikasi per akun.
8. **Arsip Bukti Transaksi**: Pengelompokan seluruh lampiran bukti Penerimaan, Pengeluaran, dan Setoran ke dalam folder Tahun/Bulan lengkap dengan pratinjau dokumen & pengunduhan.
9. **Keamanan, Audit Log & Backup**: Log aktivitas lengkap, log revisi sebelum-sesudah, pencadangan JSON, **Uji Integritas Backup**, dan pemulihan aman.

### 17 Jenis Laporan Keuangan (Dapat Difilter Rentang Tanggal, Kategori, & Petugas)
1. Laporan Bulanan Lengkap
2. Laporan Tahunan Lengkap
3. Laporan Saldo Akhir Kas & Bank
4. Laporan Saldo & Mutasi Kas Tunai
5. Laporan Penerimaan
6. Laporan Pengeluaran
7. Laporan Buku Kas Umum
8. Laporan Setoran kepada Pimpinan
9. Laporan Kas Bank
10. Laporan Tunggakan
11. Laporan Rekap Infak
12. Laporan Pemeriksaan Keuangan
13. Laporan Rekonsiliasi Keuangan
14. Laporan Rekap per Kategori Dana
15. Laporan Aktivitas per Petugas
16. Laporan Jurnal Umum (Debit / Kredit Seimbang)
17. Laporan Buku Besar per Kode Akun (`1-101`, `1-102`, `4-101`, `5-101`)

---

## 4. Arsitektur Teknologi

- **Backend**: Node.js + Express (`server.ts`)
- **Database**: SQLite bawaan Node (`node:sqlite` / `./data/pondok_keuangan.db`) dengan migrasi non-destruktif dan *automatic backup snapshots* di `./data/backups/`
- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Lucide Icons
- **Keamanan Autentikasi**: `scrypt` password hashing + `timingSafeEqual`, HMAC-SHA256 session & reset token hashing (`server/security.ts`), rate limiter jendela geser (*sliding window*), serta header keamanan HTTP standar.
- **Ekspor Dokumen**: `exceljs` (Excel `.xlsx`), `jspdf` + `jspdf-autotable` (PDF resmi lengkap dengan kop surat & logo pondok kustom)
- **Unit Test**: `node:test` via `tsx` (`src/shared/accounting.test.ts` dan `server/security.test.ts`)

---

## 5. Konfigurasi Environment Variables & Autentikasi

### Daftar Environment Variables (Backend Only)

Seluruh variabel di bawah ini **hanya dibaca oleh server Express** dan **tidak pernah dikirim ke browser**. Jangan pernah menulis nilai asli ke `.env.example` atau mengunggah `.env` ke GitHub.

| Nama Variabel | Fungsi | Wajib / Opsional | Lokasi | Sumber Nilai | Cara Pemula Mendapatkan Nilai | Nilai Lokal vs Production | Risiko Jika Tidak Diisi / Bocor |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `AUTH_SECRET` | Kunci rahasia HMAC-SHA256 untuk *hash* token sesi login, *hash* token reset kata sandi, dan tanda tangan `X-Webhook-Signature`. | **Wajib di Production** (ada fallback keyfile lokal jika belum diisi) | Backend | Dibuat sendiri secara acak | Jalankan perintah Windows PowerShell di bawah untuk menghasilkan 64 karakter acak | Lokal: boleh isi di `.env` atau pakai auto-keyfile `data/.auth_secret`; Production: wajib isi via Secrets | Jika tidak diisi di Cloud Run stateless container, sesi reset setelah redeploy. Jika bocor, penyerang dapat memalsukan signature webhook atau membantu serangan tebak token. |
| `APP_URL` | Alamat URL publik aplikasi untuk membuat tautan `?reset_token=...` pada email reset kata sandi. | Opsional di lokal, **Disarankan di Production** | Backend | Platform hosting (Cloud Run / AI Studio) | Salin URL layanan publik Anda (tanpa `/` di akhir); di AI Studio biasanya otomatis terisi | Lokal: `http://localhost:3000`; Production: `https://nama-layanan-anda.run.app` | Jika tidak diisi, server memakai header `Host` permintaan HTTP. Jika salah isi, tautan reset di email mengarah ke alamat keliru. |
| `EMAIL_API_KEY` | API key layanan pengirim email Resend agar fitur *Lupa Kata Sandi* dapat mengirim email asli ke kotak masuk petugas. | Opsional (wajib jika ingin email otomatis via Resend) | Backend | Layanan eksternal **Resend** | Daftar akun Resend -> menu **API Keys** -> **Create API Key** | Lokal & Production: isi dengan key Resend yang valid jika ingin kirim email nyata | Jika kosong (dan webhook juga kosong), tombol lupa kata sandi tetap aman tanpa bocor, tetapi email tidak terkirim. Jika bocor, kuota/reputasi email akun Resend Anda dapat disalahgunakan. |
| `EMAIL_FROM` | Alamat email pengirim resmi yang dipakai bersama `EMAIL_API_KEY`. | Opsional (wajib jika `EMAIL_API_KEY` diisi) | Backend | Domain terverifikasi di Resend | Verifikasi domain di Resend lalu isi mis. `Bendahara Pondok <no-reply@domainpondok.id>` | Sama sesuai domain terverifikasi yang digunakan | Jika kosong atau domain belum terverifikasi, Resend menolak pengiriman email (`HTTP 403/422`). |
| `PASSWORD_RESET_WEBHOOK` | URL webhook outbound opsional untuk meneruskan payload reset kata sandi ke layanan relay eksternal (mis. Google Apps Script / n8n) jika tidak memakai Resend. | Opsional (alternatif `EMAIL_API_KEY`) | Backend | Layanan relay eksternal milik Anda | Buat endpoint webhook HTTPS (mis. Google Apps Script Web App) yang menerima JSON + header `X-Webhook-Signature` | Lokal: boleh `http://localhost:...`; Production: wajib `https://...` | Jika kosong dan Resend kosong, pengiriman email tidak aktif. Jika bocor ke pihak lain, webhook dapat dipanggil langsung (verifikasi selalu header `X-Webhook-Signature`). |

### Cara Membuat `AUTH_SECRET` di Windows PowerShell (Pemula)

Buka **Windows PowerShell**, lalu jalankan salah satu perintah berikut:

**Menggunakan Node.js (direkomendasikan karena Node.js sudah terpasang untuk proyek ini):**
```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

**Atau menggunakan PowerShell bawaan Windows (tanpa Node.js):**
```powershell
$bytes = New-Object byte[] 48; [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes); [Convert]::ToBase64String($bytes) -replace '\+','-' -replace '/','_' -replace '=',''
```

Salin hasil teks acak tersebut ke tempat aman (atau langsung tempel ke panel Secrets hosting / file `.env` lokal). Jangan pernah menempelkan nilai rahasia tersebut ke chat publik atau GitHub.

### Endpoint Autentikasi & Reset Kata Sandi
- `POST /api/auth/login` — Login petugas (`username`, `password`) dengan pembatasan percobaan (*rate limit*).
- `POST /api/auth/logout` — Menghapus sesi aktif dari SQLite.
- `GET /api/auth/me` — Mengambil profil petugas aktif & pengaturan pondok.
- `POST /api/auth/forgot-password` — Meminta tautan reset kata sandi (respons selalu identik agar tidak membocorkan daftar akun/email).
- `GET /api/auth/password-reset/validate?token=...` — Memeriksa keabsahan dan masa berlaku token reset.
- `POST /api/auth/password-reset` — Menyimpan kata sandi baru (min. 8 karakter kombinasi huruf & angka), menandai token sekali pakai, dan mencabut seluruh sesi lama pengguna.

> **Langkah Penyiapan Email Pemulihan Petugas**: Admin Utama (`petugas3`) masuk ke menu **Manajemen Pengguna**, klik **Ubah Data** pada akun petugas, lalu isikan **Email Pemulihan Akun** masing-masing petugas agar fitur *Lupa Kata Sandi* dapat mengirim tautan reset ke email yang benar.

---

## 6. Cara Menjalankan & Menguji

### Prasyarat
- **Node.js v22.14+** (mendukung modul bawaan `node:sqlite`)
- **npm**

### Perintah Pengembangan & Produksi
```bash
# 1. Pasang dependensi
npm install

# 2. (Opsional untuk lokal) Salin template .env.example menjadi .env
cp .env.example .env

# 3. Jalankan aplikasi mode pengembangan (Frontend + Backend API pada port 3000)
npm run dev

# 4. Verifikasi tipe TypeScript (lint)
npm run lint

# 5. Bangun bundel produksi
npm run build

# 6. Jalankan mode produksi (melayani API + dist/ dalam satu server)
npm start

# 7. Jalankan seluruh pengujian unit (akuntansi + keamanan autentikasi)
npx tsx --test src/shared/accounting.test.ts server/security.test.ts
```

Setelah server berjalan, buka peramban di:
`http://localhost:3000`

---

## 7. Pencadangan & Pemulihan Data (Backup & Restore)

- Seluruh data keuangan tersimpan secara persisten pada `./data/pondok_keuangan.db`.
- Admin/Petugas 2 & 3 dapat membuat **Backup JSON** kapan saja melalui menu **Backup & Pemulihan**.
- Sebelum melakukan *restore*, gunakan tombol **Uji Integritas** (atau unggah file JSON) untuk memeriksa struktur data, keabsahan nominal, dan konsistensi perhitungan saldo kas/bank tanpa mengubah database aktif.
- Proses muat ulang data simulasi uji SOP pada database yang sudah berisi transaksi dilindungi konfirmasi penimpaan (`HTTP 409`) serta selalu membuat cadangan otomatis terlebih dahulu.

---

## 8. Catatan Kesiapan Desktop Windows (`.exe`)

Saat ini aplikasi telah berfungsi penuh sebagai **aplikasi web full-stack lokal** (`http://localhost:3000`) dengan penyimpanan database SQLite lokal di komputer host (`./data/pondok_keuangan.db`), sehingga dapat langsung dijalankan secara offline/lokal di Windows menggunakan Node.js (`npm run dev` / `npm start`) dan diakses lewat peramban desktop (Chrome/Edge mode *App Window*).

Apabila dibutuhkan distribusi dalam bentuk **berkas instalasi/executable tunggal Windows (`.exe`)** yang langsung membuka jendela desktop mandiri tanpa menjalankan terminal Node.js secara manual, diperlukan satu tahap tambahan pembungkusan menggunakan **Electron** atau **Tauri** untuk mengemas server Express + database SQLite ke dalam installer Windows.
