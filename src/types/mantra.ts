export enum UserRole {
  ADMIN = 'admin',
  KEPALA_SEKOLAH = 'kepala_sekolah',
  PEMBINA = 'pembina',
}

export enum AttendanceStatus {
  HADIR = 'H',
  IZIN = 'I',
  SAKIT = 'S',
  ALPA = 'A',
}

export type DayNameId =
  | 'Senin'
  | 'Selasa'
  | 'Rabu'
  | 'Kamis'
  | 'Jumat'
  | 'Sabtu'
  | 'Minggu';

export interface SchoolProfile {
  id: string;
  nama_sekolah: string;
  kota_kecamatan: string;
  alamat: string;
  nama_kepala_sekolah: string;
  nip_kepala_sekolah: string;
  tahun_ajaran?: string;
  semester?: string;
}

export interface AppSettings {
  show_ttd_png: boolean;
  updated_at?: string;
}

export interface Extracurricular {
  id: string;
  nama_ekstra: string;
  kelas: string;
  pembina_id: string | null;
  hari_jadwal: DayNameId;
  hari_jadwal_list?: DayNameId[];
  target_pertemuan_bulan?: number;
  jenis?: 'ekstra' | 'program_khusus';
  jam_pelaksanaan?: string; // contoh: "07:00 - 08:30"
  source?: 'sagara' | 'mantra';
  student_ids?: string[]; // daftar siswa SAGARA untuk Program Khusus
  meeting_classes?: Record<number, string>; // pertemuanKe (1..N) -> kelas
  meeting_days?: Record<number, DayNameId>; // pertemuanKe (1..N) -> hari
  meeting_dates?: Record<string, Record<number, string>>; // bulanTahun (YYYY-MM) -> pertemuanKe -> YYYY-MM-DD
}

export interface Teacher {
  id: string;
  nama: string;
  nip: string;
  jabatan?: string;
}

export interface Student {
  id: string;
  nama: string;
  kelas: string;
  nis?: string;
}

export interface EkstraMember {
  id: string;
  ekstra_id: string;
  siswa_id: string;
}

export interface SchoolHoliday {
  id: string;
  tanggal: string; // YYYY-MM-DD
  keterangan: string;
  jenis?: string; // misal: 'nasional' | 'sekolah' | 'cuti'
}

export interface MantraProfile {
  id: string;
  user_id: string;
  username: string;
  password_hash: string;
  nama: string;
  nip: string;
  jabatan: string;
  role: UserRole;
  ekstra_ids: string[];
  ekstra_kelas_map?: Record<string, string[]>;
  is_active: boolean;
  ttd_url: string | null;
  updated_at: string;
}

export interface CoachAttendance {
  id: string;
  ekstra_id: string;
  pembina_id: string;
  tanggal: string; // YYYY-MM-DD
  bulan_tahun: string; // YYYY-MM
  status_hadir: boolean;
  created_at: string;
}

export interface StudentAttendance {
  id: string;
  ekstra_id: string;
  siswa_id: string;
  nama_siswa: string;
  kelas: string;
  tanggal: string; // YYYY-MM-DD
  bulan_tahun: string; // YYYY-MM
  status: AttendanceStatus;
  created_at: string;
}

export interface JournalEntry {
  id: string;
  ekstra_id: string;
  pembina_id: string;
  kelas: string;
  bulan_tahun: string; // YYYY-MM
  pertemuan_ke: number;
  tanggal: string; // YYYY-MM-DD
  hari_bulan_label: string;
  uraian: string;
  jumlah_hadir: number;
  keterangan: string;
  foto_url: string;
  created_at: string;
  is_tambahan?: boolean;
}

export interface MeetingDate {
  pertemuanKe: number;
  isoDate: string; // YYYY-MM-DD
  displayDate: string; // DD/MM/YYYY
  shortDayDate: string; // 01 Agt
  fullDayLabel: string; // Sabtu, 01 Agustus 2026
  printLabel: string; // Sabtu / 01 Agustus 2026
  dayNumber: number; // 1..31
}

export interface UploadResult {
  url: string;
  originalSize: number;
  compressedSize: number;
  mimeType: string;
  storagePath: string;
  isLocalFallback: boolean;
}

export type AppView =
  | 'dashboard'
  | 'absen-pembina'
  | 'absen-siswa'
  | 'jurnal'
  | 'program-khusus'
  | 'manajemen-pembina'
  | 'pengaturan-cetak'
  | 'ttd-kepsek'
  | 'profil-pembina';
