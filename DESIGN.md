# DESIGN.md — MANTRA (Manajemen Aktivitas Ekstrakulikuler)

Standar sistem desain antarmuka *light-mode* bersih, fungsional, dan siap cetak A4 untuk aplikasi administrasi ekstrakurikuler **MANTRA** yang terintegrasi dengan database Supabase **SAGARA**.

## 1. Filosofi Visual
- Estetika *human-crafted SaaS* (tenang, jernih, tegas, bergaya Notion / Stripe Light Mode).
- Tidak menggunakan gradasi neon ungu-biru, efek *glow*, *glassmorphism* berat, border aksen kiri tebal (`border-l-4`), atau dekorasi emoji berlebihan.
- Kedalaman permukaan tunggal (*single-elevation depth*): kartu putih datar di atas kanvas abu-abu sangat terang dengan border tipis `1px solid #E2E8F0`.
- Area kerja desktop penuh (`sidebar 256px` + `header 64px` + `main workspace`), responsif penuh di tablet & ponsel melalui drawer navigasi.

## 2. Palet Warna (Biru Langit Cerah & Putih)
| Peran | Warna | Token / Penggunaan |
| --- | --- | --- |
| Kanvas Utama (60%) | `#F0F9FF` | Background halaman biru langit sangat lembut (`Sky 50`) |
| Permukaan Kartu / Tabel / Sidebar (30%) | `#FFFFFF` | Pure White dengan border `1px solid #BAE6FD` / `#E0F2FE` |
| Teks Utama | `#0F172A` | Judul, data tabel, label aktif (`Slate 900`) |
| Teks Sekunder | `#475569` | Subjudul, metadata, label tabel (`Slate 600`) |
| Teks Tersier | `#64748B` | Caption, catatan kaki (`Slate 500`) |
| Aksen Utama (10%) | `#0EA5E9` | Biru langit cerah untuk tombol aksi utama, tab aktif, dan aksen visual |
| Aksen Hover | `#0284C7` | Hover tombol utama (`Sky 600`) |
| Aksen Lembut | `#E0F2FE` | Background tab aktif / sorotan ringan (`Sky 100`) |

### Warna Semantik Status Absensi
- **H (Hadir):** Background `#ECFDF5`, Teks `#059669`, Border `#A7F3D0`
- **I (Izin):** Background `#FFFBEB`, Teks `#D97706`, Border `#FDE68A`
- **S (Sakit):** Background `#EFF6FF`, Teks `#2563EB`, Border `#BFDBFE`
- **A (Alpa):** Background `#FEF2F2`, Teks `#DC2626`, Border `#FECACA`

## 3. Tipografi
- **UI & Display:** `Plus Jakarta Sans`, sans-serif (Bobot aktif: `400`, `500`, `600`, `700`).
- **Angka & Data Tabel:** `tabular-nums` wajib pada semua tanggal, hitungan, NIP, nomor urut, dan tabel absensi.
- **Kode SQL & Konfigurasi:** `IBM Plex Mono`, monospace.
- **Dokumen Cetak Resmi A4:** `Times New Roman`, `Georgia`, `serif` dengan border tabel hitam tegas `1px solid #000000`.

## 4. Spasi, Radius & Ikonografi
- Radius sudut konsisten: `rounded-lg` (`8px`) untuk input, tombol, badge status; `rounded-xl` (`12px`) untuk kartu dan modal.
- Shadow minimal: `shadow-xs` / `shadow-sm` hanya untuk elemen interaktif atau modal.
- Ikon: `lucide-react` dengan `strokeWidth={1.75}` dipakai strictly sebagai penanda fungsi.
- Pratinjau tanda tangan PNG transparan selalu ditampilkan di atas pola *checkerboard* abu-abu/putih halus.

## 5. Aturan Dokumen Cetak Resmi (A4 Print-Friendly)
- Ukuran kertas `@page { size: A4 portrait; margin: 14mm 14mm 16mm 14mm; }` (khusus absen siswa dengan banyak tanggal dapat dicetak portrait/landscape presisi agar tidak terpotong).
- Seluruh navigasi, sidebar, header, dan toolbar disembunyikan dengan `@media print` / kelas `.print:hidden`.
- Seluruh gambar tanda tangan PNG dirender menggunakan `background: transparent; mix-blend-mode: multiply;`.
- Setiap jurnal pertemuan memiliki pembatas halaman `page-break-after: always` saat mencetak semua jurnal bulan tersebut.
- Header dan blok tanda tangan selalu menarik **Nama Sekolah**, **Kota/Kecamatan**, **Alamat**, **Nama Kepala Sekolah**, dan **NIP Kepala Sekolah** secara otomatis dari profil sekolah SAGARA.
