/**
 * Pemetaan terpusat antara tabel master SAGARA dan tabel operasional MANTRA
 * pada SATU database Supabase yang sama.
 *
 * Jika nama tabel atau kolom di database SAGARA Anda berbeda (misal: `sekolah`
 * alih-alih `profil_sekolah`), cukup ubah konfigurasi pada file ini.
 */
export interface SagaraTableMapping {
  profilSekolah: {
    table: string;
    jsonField: string;
    preferredIds: string[];
    columns: {
      id: string;
      namaSekolah: string;
      kotaKecamatan: string;
      alamat: string;
      namaKepalaSekolah: string;
      nipKepalaSekolah: string;
      tahunAjaran: string;
      semester: string;
    };
  };
  ekstrakurikuler: {
    table: string;
    columns: {
      id: string;
      namaEkstra: string;
      kelas: string;
      pembinaId: string;
      hariJadwal: string;
      members: string;
    };
  };
  guru: {
    table: string;
    columns: {
      id: string;
      username: string;
      email: string;
      password: string;
      nama: string;
      nip: string;
      jabatan: string;
      role: string;
    };
  };
  siswa: {
    table: string;
    columns: {
      id: string;
      nama: string;
      kelas: string;
      classId: string;
      nis: string;
    };
  };
  anggotaEkstra: {
    table: string;
    embeddedArrayColumn: string;
    columns: {
      id: string;
      ekstraId: string;
      siswaId: string;
    };
  };
  hariLibur: {
    table: string;
    columns: {
      id: string;
      tanggal: string;
      keterangan: string;
      jenis: string;
      classId: string;
    };
  };
}

export const SAGARA_TABLES: SagaraTableMapping = {
  profilSekolah: {
    table: 'profiles',
    jsonField: 'data',
    preferredIds: ['school_profile', 'school', 'central_profile'],
    columns: {
      id: 'id',
      namaSekolah: 'data.name',
      kotaKecamatan: 'data.kabupaten',
      alamat: 'data.address',
      namaKepalaSekolah: 'data.headmaster',
      nipKepalaSekolah: 'data.headmasterNip',
      tahunAjaran: 'data.year',
      semester: 'data.semester',
    },
  },
  ekstrakurikuler: {
    table: 'extracurriculars',
    columns: {
      id: 'id',
      namaEkstra: 'name',
      kelas: 'class_id',
      pembinaId: 'coach',
      hariJadwal: 'schedule',
      members: 'members',
    },
  },
  guru: {
    table: 'users',
    columns: {
      id: 'id',
      username: 'username',
      email: 'email',
      password: 'password',
      nama: 'full_name',
      nip: 'nip',
      jabatan: 'position',
      role: 'role',
    },
  },
  siswa: {
    table: 'students',
    columns: {
      id: 'id',
      nama: 'name',
      kelas: 'rombel',
      classId: 'class_id',
      nis: 'nis',
    },
  },
  anggotaEkstra: {
    table: 'extracurriculars',
    embeddedArrayColumn: 'members',
    columns: {
      id: 'id',
      ekstraId: 'id',
      siswaId: 'members',
    },
  },
  hariLibur: {
    table: 'holidays',
    columns: {
      id: 'id',
      tanggal: 'date',
      keterangan: 'description',
      jenis: 'type',
      classId: 'class_id',
    },
  },
};

export const MANTRA_TABLES = {
  profilTtd: 'mantra_profil_ttd',
  absenPembina: 'mantra_absen_pembina',
  absenSiswa: 'mantra_absen_siswa',
  jurnal: 'mantra_jurnal',
  pengaturan: 'mantra_pengaturan',
  programKhusus: 'mantra_program_khusus',
} as const;

export const MANTRA_STORAGE_BUCKET = 'mantra-assets';
export const MANTRA_STORAGE_FOLDERS = {
  ttd: 'ttd',
  dokumentasi: 'dokumentasi',
} as const;

export const MANTRA_SUPABASE_SQL = `-- ============================================================================
-- SKEMA OPERASIONAL MANTRA (SATU DATABASE SUPABASE DENGAN SAGARA)
-- Jalankan di Supabase SQL Editor tanpa mengubah tabel master SAGARA.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Tabel Profil, Akses Login, Penugasan Ekstra & URL TTD PNG Transparan
CREATE TABLE IF NOT EXISTS public.mantra_profil_ttd (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT UNIQUE NOT NULL,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  nama TEXT NOT NULL,
  nip TEXT NOT NULL DEFAULT '-',
  jabatan TEXT NOT NULL DEFAULT 'Pembina Ekstrakurikuler',
  role TEXT NOT NULL CHECK (role IN ('admin', 'kepala_sekolah', 'pembina')) DEFAULT 'pembina',
  ekstra_ids TEXT[] NOT NULL DEFAULT '{}',
  ekstra_kelas_map JSONB NOT NULL DEFAULT '{}'::jsonb, -- contoh: {"ekstra-pramuka":["X"]}
  is_active BOOLEAN NOT NULL DEFAULT true,
  ttd_url TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Tabel Daftar Hadir Pembina / Pelatih
CREATE TABLE IF NOT EXISTS public.mantra_absen_pembina (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ekstra_id TEXT NOT NULL,
  pembina_id TEXT NOT NULL,
  tanggal DATE NOT NULL,
  bulan_tahun TEXT NOT NULL, -- format: YYYY-MM
  status_hadir BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (ekstra_id, pembina_id, tanggal)
);

CREATE INDEX IF NOT EXISTS idx_mantra_absen_pembina_lookup
  ON public.mantra_absen_pembina (ekstra_id, bulan_tahun);

-- 3. Tabel Daftar Hadir Siswa (H / I / S / A)
CREATE TABLE IF NOT EXISTS public.mantra_absen_siswa (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ekstra_id TEXT NOT NULL,
  siswa_id TEXT NOT NULL,
  nama_siswa TEXT NOT NULL,
  kelas TEXT NOT NULL,
  tanggal DATE NOT NULL,
  bulan_tahun TEXT NOT NULL, -- format: YYYY-MM
  status TEXT NOT NULL CHECK (status IN ('H', 'I', 'S', 'A')) DEFAULT 'H',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (ekstra_id, siswa_id, tanggal)
);

CREATE INDEX IF NOT EXISTS idx_mantra_absen_siswa_lookup
  ON public.mantra_absen_siswa (ekstra_id, bulan_tahun);

-- 4. Tabel Jurnal Kegiatan Ekstrakurikuler (Wajib Foto URL WebP)
CREATE TABLE IF NOT EXISTS public.mantra_jurnal (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ekstra_id TEXT NOT NULL,
  pembina_id TEXT NOT NULL,
  kelas TEXT NOT NULL,
  bulan_tahun TEXT NOT NULL, -- format: YYYY-MM
  pertemuan_ke INTEGER NOT NULL,
  tanggal DATE NOT NULL,
  hari_bulan_label TEXT NOT NULL,
  uraian TEXT NOT NULL,
  jumlah_hadir INTEGER NOT NULL DEFAULT 0,
  keterangan TEXT NOT NULL DEFAULT '-',
  foto_url TEXT NOT NULL,
  is_tambahan BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Mendukung 1 ekstrakurikuler dengan 2+ pembina berbeda kelas pada tanggal yang sama
  UNIQUE (ekstra_id, pembina_id, tanggal)
);

CREATE INDEX IF NOT EXISTS idx_mantra_jurnal_lookup
  ON public.mantra_jurnal (ekstra_id, bulan_tahun);

-- Migrasi aman jika tabel sudah pernah dibuat sebelumnya:
-- ALTER TABLE public.mantra_profil_ttd
--   DROP CONSTRAINT IF EXISTS mantra_profil_ttd_role_check;
-- ALTER TABLE public.mantra_profil_ttd
--   ADD CONSTRAINT mantra_profil_ttd_role_check
--   CHECK (role IN ('admin', 'kepala_sekolah', 'pembina'));
-- ALTER TABLE public.mantra_profil_ttd
--   ADD COLUMN IF NOT EXISTS ekstra_kelas_map JSONB NOT NULL DEFAULT '{}'::jsonb;
-- ALTER TABLE public.mantra_jurnal
--   DROP CONSTRAINT IF EXISTS mantra_jurnal_ekstra_id_tanggal_key;
-- ALTER TABLE public.mantra_jurnal
--   ADD CONSTRAINT mantra_jurnal_ekstra_pembina_tanggal_key UNIQUE (ekstra_id, pembina_id, tanggal);

-- 5. Tabel Pengaturan Aplikasi MANTRA (mis. tampilkan / sembunyikan PNG TTD saat cetak)
CREATE TABLE IF NOT EXISTS public.mantra_pengaturan (
  id TEXT PRIMARY KEY DEFAULT 'global',
  show_ttd_png BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.mantra_pengaturan (id, show_ttd_png)
VALUES ('global', true)
ON CONFLICT (id) DO NOTHING;

-- 6. Tabel Program Khusus (alur dokumen sama seperti ekstra + jam_pelaksanaan)
CREATE TABLE IF NOT EXISTS public.mantra_program_khusus (
  id TEXT PRIMARY KEY,
  nama_program TEXT NOT NULL,
  kelas TEXT NOT NULL DEFAULT '-',
  pembina_id TEXT,
  hari_jadwal TEXT NOT NULL DEFAULT 'Sabtu',
  jam_pelaksanaan TEXT NOT NULL DEFAULT '',
  siswa_ids TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================================
-- STORAGE BUCKET: mantra-assets (Public Read untuk TTD PNG & Dokumentasi WebP)
-- ============================================================================
INSERT INTO storage.buckets (id, name, public)
VALUES ('mantra-assets', 'mantra-assets', true)
ON CONFLICT (id) DO UPDATE SET public = true;

-- Kebijakan baca publik untuk dokumen cetak & pratinjau
DROP POLICY IF EXISTS "mantra_assets_public_read" ON storage.objects;
CREATE POLICY "mantra_assets_public_read"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'mantra-assets');

-- Kebijakan unggah/perbarui file (sesuaikan dengan skema Supabase Auth / RLS sekolah Anda)
DROP POLICY IF EXISTS "mantra_assets_authenticated_write" ON storage.objects;
CREATE POLICY "mantra_assets_authenticated_write"
  ON storage.objects FOR INSERT
  WITH CHECK (bucket_id = 'mantra-assets');

DROP POLICY IF EXISTS "mantra_assets_authenticated_update" ON storage.objects;
CREATE POLICY "mantra_assets_authenticated_update"
  ON storage.objects FOR UPDATE
  USING (bucket_id = 'mantra-assets');

-- ============================================================================
-- KEBIJAKAN ROW LEVEL SECURITY (RLS) UNTUK SEMUA TABEL OPERASIONAL MANTRA
-- Mengizinkan aplikasi MANTRA membaca & menulis data lewat Supabase API
-- ============================================================================
ALTER TABLE public.mantra_profil_ttd ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "mantra_profil_ttd_all" ON public.mantra_profil_ttd;
CREATE POLICY "mantra_profil_ttd_all" ON public.mantra_profil_ttd
  FOR ALL USING (true) WITH CHECK (true);

ALTER TABLE public.mantra_absen_pembina ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "mantra_absen_pembina_all" ON public.mantra_absen_pembina;
CREATE POLICY "mantra_absen_pembina_all" ON public.mantra_absen_pembina
  FOR ALL USING (true) WITH CHECK (true);

ALTER TABLE public.mantra_absen_siswa ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "mantra_absen_siswa_all" ON public.mantra_absen_siswa;
CREATE POLICY "mantra_absen_siswa_all" ON public.mantra_absen_siswa
  FOR ALL USING (true) WITH CHECK (true);

ALTER TABLE public.mantra_jurnal ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "mantra_jurnal_all" ON public.mantra_jurnal;
CREATE POLICY "mantra_jurnal_all" ON public.mantra_jurnal
  FOR ALL USING (true) WITH CHECK (true);

ALTER TABLE public.mantra_pengaturan ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "mantra_pengaturan_all" ON public.mantra_pengaturan;
CREATE POLICY "mantra_pengaturan_all" ON public.mantra_pengaturan
  FOR ALL USING (true) WITH CHECK (true);

ALTER TABLE public.mantra_program_khusus ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "mantra_program_khusus_all" ON public.mantra_program_khusus;
CREATE POLICY "mantra_program_khusus_all" ON public.mantra_program_khusus
  FOR ALL USING (true) WITH CHECK (true);
`;

export const MANTRA_RLS_FIX_SQL = `-- Jalankan SQL ini di Supabase Dashboard -> SQL Editor (klik Run)
ALTER TABLE public.mantra_profil_ttd ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "mantra_profil_ttd_all" ON public.mantra_profil_ttd;
CREATE POLICY "mantra_profil_ttd_all" ON public.mantra_profil_ttd
  FOR ALL USING (true) WITH CHECK (true);

ALTER TABLE public.mantra_absen_pembina ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "mantra_absen_pembina_all" ON public.mantra_absen_pembina;
CREATE POLICY "mantra_absen_pembina_all" ON public.mantra_absen_pembina
  FOR ALL USING (true) WITH CHECK (true);

ALTER TABLE public.mantra_absen_siswa ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "mantra_absen_siswa_all" ON public.mantra_absen_siswa;
CREATE POLICY "mantra_absen_siswa_all" ON public.mantra_absen_siswa
  FOR ALL USING (true) WITH CHECK (true);

ALTER TABLE public.mantra_jurnal ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "mantra_jurnal_all" ON public.mantra_jurnal;
CREATE POLICY "mantra_jurnal_all" ON public.mantra_jurnal
  FOR ALL USING (true) WITH CHECK (true);

ALTER TABLE public.mantra_pengaturan ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "mantra_pengaturan_all" ON public.mantra_pengaturan;
CREATE POLICY "mantra_pengaturan_all" ON public.mantra_pengaturan
  FOR ALL USING (true) WITH CHECK (true);

ALTER TABLE public.mantra_program_khusus ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "mantra_program_khusus_all" ON public.mantra_program_khusus;
CREATE POLICY "mantra_program_khusus_all" ON public.mantra_program_khusus
  FOR ALL USING (true) WITH CHECK (true);`;

