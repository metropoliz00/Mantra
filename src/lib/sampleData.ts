import { hashPassword } from '@/src/lib/crypto';
import {
  AttendanceStatus,
  CoachAttendance,
  EkstraMember,
  Extracurricular,
  JournalEntry,
  MantraProfile,
  SchoolHoliday,
  SchoolProfile,
  Student,
  StudentAttendance,
  Teacher,
  UserRole,
} from '@/src/types/mantra';

export const LOGIN_CAMPUS_PHOTO = '/src/assets/images/login_school_campus_1798277816736.jpg';
export const SAMPLE_PRAMUKA_PHOTO = '/src/assets/images/jurnal_pramuka_activity_1798277815615.jpg';
export const SAMPLE_FUTSAL_PHOTO = '/src/assets/images/jurnal_futsal_activity_1798277816099.jpg';
export const SAMPLE_PASKIBRA_PHOTO = '/src/assets/images/jurnal_paskibra_activity_1798277817164.jpg';

const signatureCache = new Map<string, string>();

/**
 * Menghasilkan contoh tanda tangan tinta biru/hitam transparan PNG
 * menggunakan HTML5 Canvas hanya untuk mode pratinjau lokal ketika Supabase
 * belum dikonfigurasi.
 */
export function createSampleTransparentSignature(variant: 'kepsek' | 'budi' | 'sari' | 'rizky'): string {
  const cached = signatureCache.get(variant);
  if (cached) return cached;

  if (typeof document === 'undefined') return '';

  const canvas = document.createElement('canvas');
  canvas.width = 420;
  canvas.height = 140;
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return '';

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = variant === 'kepsek' ? '#0f172a' : '#1e3a8a';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (variant === 'kepsek') {
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(48, 95);
    ctx.bezierCurveTo(68, 22, 118, 20, 108, 72);
    ctx.bezierCurveTo(96, 116, 138, 108, 158, 54);
    ctx.bezierCurveTo(174, 18, 198, 96, 214, 70);
    ctx.bezierCurveTo(230, 44, 246, 98, 272, 66);
    ctx.bezierCurveTo(298, 36, 336, 78, 368, 58);
    ctx.stroke();

    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(42, 106);
    ctx.quadraticCurveTo(212, 86, 376, 102);
    ctx.stroke();
  } else if (variant === 'budi') {
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(56, 86);
    ctx.bezierCurveTo(78, 28, 128, 32, 92, 74);
    ctx.bezierCurveTo(66, 104, 148, 108, 162, 56);
    ctx.bezierCurveTo(172, 34, 196, 90, 226, 76);
    ctx.bezierCurveTo(256, 62, 286, 36, 314, 82);
    ctx.quadraticCurveTo(340, 96, 366, 56);
    ctx.stroke();

    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(78, 104);
    ctx.quadraticCurveTo(205, 92, 338, 98);
    ctx.stroke();
  } else if (variant === 'sari') {
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(64, 92);
    ctx.bezierCurveTo(80, 40, 128, 14, 118, 64);
    ctx.bezierCurveTo(110, 102, 162, 60, 192, 68);
    ctx.bezierCurveTo(222, 76, 250, 32, 272, 78);
    ctx.bezierCurveTo(292, 108, 324, 52, 358, 66);
    ctx.stroke();
  } else {
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(54, 98);
    ctx.lineTo(106, 34);
    ctx.bezierCurveTo(132, 48, 108, 84, 148, 72);
    ctx.bezierCurveTo(188, 60, 206, 96, 240, 54);
    ctx.bezierCurveTo(270, 24, 294, 106, 348, 68);
    ctx.stroke();
  }

  const dataUrl = canvas.toDataURL('image/png');
  signatureCache.set(variant, dataUrl);
  return dataUrl;
}

export const SAMPLE_SCHOOL_PROFILE: SchoolProfile = {
  id: 'sekolah-1',
  nama_sekolah: 'UPT SD NEGERI REMEN 2',
  kota_kecamatan: 'Tuban',
  alamat: 'Desa Remen, Kecamatan Jenu, Kabupaten Tuban',
  nama_kepala_sekolah: 'Nurhariadji, S.Pd',
  nip_kepala_sekolah: '196701161994031012',
  tahun_ajaran: '2026/2027',
  semester: 'Ganjil',
};

export const SAMPLE_TEACHERS: Teacher[] = [
  { id: 'guru-1', nama: 'Budi Santoso, S.Pd.', nip: '19860512 201101 1 004', jabatan: 'Pembina Pramuka' },
  { id: 'guru-2', nama: 'Sari Rahmawati, S.Or.', nip: '19910820 201903 2 011', jabatan: 'Pelatih Futsal' },
  { id: 'guru-3', nama: 'Rizky Pratama, S.Pd.', nip: '-', jabatan: 'Pelatih Paskibra' },
  { id: 'guru-4', nama: 'Dewi Lestari, S.Sn.', nip: '19890214 201502 2 008', jabatan: 'Pembina Seni Tari' },
  { id: 'guru-5', nama: 'Hendra Wijaya, S.Kom.', nip: '19931103 202221 1 002', jabatan: 'Pembina Robotik' },
];

export const SAMPLE_EXTRACURRICULARS: Extracurricular[] = [
  {
    id: 'ekstra-pramuka',
    nama_ekstra: 'Pramuka',
    kelas: 'X & XI',
    pembina_id: 'guru-1',
    hari_jadwal: 'Sabtu',
  },
  {
    id: 'ekstra-futsal',
    nama_ekstra: 'Futsal',
    kelas: 'X, XI & XII',
    pembina_id: 'guru-2',
    hari_jadwal: 'Rabu',
  },
  {
    id: 'ekstra-paskibra',
    nama_ekstra: 'Paskibra',
    kelas: 'X & XI',
    pembina_id: 'guru-3',
    hari_jadwal: 'Jumat',
  },
  {
    id: 'ekstra-robotik',
    nama_ekstra: 'Robotik',
    kelas: 'X & XI',
    pembina_id: 'guru-5',
    hari_jadwal: 'Kamis',
  },
];

export const SAMPLE_PROGRAMS: Extracurricular[] = [
  {
    id: 'prog-literasi',
    nama_ekstra: 'Bimbingan Literasi',
    kelas: 'X & XI',
    pembina_id: 'guru-5',
    hari_jadwal: 'Selasa',
    hari_jadwal_list: ['Selasa'],
    jenis: 'program_khusus',
    jam_pelaksanaan: '07:00 - 08:00',
    source: 'mantra',
    student_ids: ['s-1', 's-2', 's-3', 's-6', 's-7', 's-10'],
  },
  {
    id: 'prog-mengaji',
    nama_ekstra: 'Program Mengaji',
    kelas: 'X-A, X-B, XI-A',
    pembina_id: 'guru-1',
    hari_jadwal: 'Senin',
    hari_jadwal_list: ['Senin', 'Kamis'],
    target_pertemuan_bulan: 8,
    jenis: 'program_khusus',
    jam_pelaksanaan: '07:00 - 07:45',
    source: 'mantra',
    student_ids: ['s-1', 's-2', 's-3', 's-4', 's-6', 's-7'],
  },
];

export const SAMPLE_STUDENTS: Student[] = [
  { id: 's-1', nama: 'Aditya Putra Mahendra', kelas: 'X-A', nis: '26001' },
  { id: 's-2', nama: 'Aulia Rahmadhani', kelas: 'X-A', nis: '26002' },
  { id: 's-3', nama: 'Bagas Kurniawan', kelas: 'X-B', nis: '26003' },
  { id: 's-4', nama: 'Citra Kirana Dewi', kelas: 'X-B', nis: '26004' },
  { id: 's-5', nama: 'Dimas Setiawan', kelas: 'X-C', nis: '26005' },
  { id: 's-6', nama: 'Fajar Nugroho', kelas: 'XI-A', nis: '25014' },
  { id: 's-7', nama: 'Gita Savitri', kelas: 'XI-A', nis: '25015' },
  { id: 's-8', nama: 'Hafiz Ramadhan', kelas: 'XI-B', nis: '25016' },
  { id: 's-9', nama: 'Indah Permatasari', kelas: 'XI-B', nis: '25017' },
  { id: 's-10', nama: 'Kevin Sanjaya Pratama', kelas: 'X-A', nis: '26006' },
  { id: 's-11', nama: 'Larasati Wulandari', kelas: 'X-C', nis: '26007' },
  { id: 's-12', nama: 'Muhammad Iqbal', kelas: 'XI-A', nis: '25018' },
  { id: 's-13', nama: 'Nadia Safira', kelas: 'X-B', nis: '26008' },
  { id: 's-14', nama: 'Rafi Ardiansyah', kelas: 'XI-C', nis: '25019' },
  { id: 's-15', nama: 'Salsabila Az-Zahra', kelas: 'X-A', nis: '26009' },
];

export const SAMPLE_MEMBERS: EkstraMember[] = [
  // Pramuka (10 siswa)
  ...['s-1', 's-2', 's-3', 's-4', 's-5', 's-6', 's-7', 's-8', 's-9', 's-11'].map((sid, idx) => ({
    id: `m-prm-${idx + 1}`,
    ekstra_id: 'ekstra-pramuka',
    siswa_id: sid,
  })),
  // Futsal (8 siswa)
  ...['s-1', 's-3', 's-5', 's-6', 's-8', 's-10', 's-12', 's-14'].map((sid, idx) => ({
    id: `m-fts-${idx + 1}`,
    ekstra_id: 'ekstra-futsal',
    siswa_id: sid,
  })),
  // Paskibra (8 siswa)
  ...['s-2', 's-4', 's-7', 's-9', 's-11', 's-13', 's-14', 's-15'].map((sid, idx) => ({
    id: `m-psk-${idx + 1}`,
    ekstra_id: 'ekstra-paskibra',
    siswa_id: sid,
  })),
  // Robotik (5 siswa)
  ...['s-5', 's-10', 's-12', 's-13', 's-15'].map((sid, idx) => ({
    id: `m-rbt-${idx + 1}`,
    ekstra_id: 'ekstra-robotik',
    siswa_id: sid,
  })),
];

export const SAMPLE_HOLIDAYS: SchoolHoliday[] = [
  { id: 'hl-2026-01', tanggal: '2026-08-17', keterangan: 'Hari Kemerdekaan RI', jenis: 'nasional' },
  { id: 'hl-2026-02', tanggal: '2026-08-22', keterangan: 'Libur Kegiatan Sekolah', jenis: 'sekolah' },
  { id: 'hl-2026-03', tanggal: '2026-08-26', keterangan: 'Maulid Nabi Muhammad SAW', jenis: 'nasional' },
  { id: 'hl-2026-04', tanggal: '2026-12-25', keterangan: 'Hari Raya Natal', jenis: 'nasional' },
  { id: 'hl-2027-01', tanggal: '2027-01-01', keterangan: 'Tahun Baru Masehi', jenis: 'nasional' },
];

export async function buildInitialSampleProfiles(): Promise<MantraProfile[]> {
  const adminHash = await hashPassword('admin123');
  const kepsekHash = await hashPassword('kepsek123');
  const pembinaHash = await hashPassword('pembina123');

  return [
    {
      id: 'prof-admin',
      user_id: 'admin-operator',
      username: 'admin',
      password_hash: adminHash,
      nama: 'Administrator Sekolah',
      nip: '-',
      jabatan: 'Operator / Administrator Sistem',
      role: UserRole.ADMIN,
      ekstra_ids: [],
      is_active: true,
      ttd_url: null,
      updated_at: '2026-08-01T08:00:00.000Z',
    },
    {
      id: 'prof-kepsek',
      user_id: 'kepala-sekolah',
      username: 'kepsek',
      password_hash: kepsekHash,
      nama: SAMPLE_SCHOOL_PROFILE.nama_kepala_sekolah,
      nip: SAMPLE_SCHOOL_PROFILE.nip_kepala_sekolah,
      jabatan: 'Kepala Sekolah',
      role: UserRole.KEPALA_SEKOLAH,
      ekstra_ids: [],
      is_active: true,
      ttd_url: createSampleTransparentSignature('kepsek'),
      updated_at: '2026-08-01T08:05:00.000Z',
    },
    {
      id: 'prof-budi',
      user_id: 'guru-1',
      username: 'budi.pramuka',
      password_hash: pembinaHash,
      nama: 'Budi Santoso, S.Pd.',
      nip: '19860512 201101 1 004',
      jabatan: 'Pembina Pramuka Kelas X',
      role: UserRole.PEMBINA,
      ekstra_ids: ['ekstra-pramuka'],
      ekstra_kelas_map: { 'ekstra-pramuka': ['X'] },
      is_active: true,
      ttd_url: createSampleTransparentSignature('budi'),
      updated_at: '2026-08-01T08:15:00.000Z',
    },
    {
      id: 'prof-dewi',
      user_id: 'guru-4',
      username: 'dewi.pramuka',
      password_hash: pembinaHash,
      nama: 'Dewi Lestari, S.Sn.',
      nip: '19890214 201502 2 008',
      jabatan: 'Pembina Pramuka Kelas XI',
      role: UserRole.PEMBINA,
      ekstra_ids: ['ekstra-pramuka'],
      ekstra_kelas_map: { 'ekstra-pramuka': ['XI'] },
      is_active: true,
      ttd_url: createSampleTransparentSignature('sari'),
      updated_at: '2026-08-01T08:18:00.000Z',
    },
    {
      id: 'prof-sari',
      user_id: 'guru-2',
      username: 'sari.futsal',
      password_hash: pembinaHash,
      nama: 'Sari Rahmawati, S.Or.',
      nip: '19910820 201903 2 011',
      jabatan: 'Pelatih Futsal',
      role: UserRole.PEMBINA,
      ekstra_ids: ['ekstra-futsal'],
      is_active: true,
      ttd_url: createSampleTransparentSignature('sari'),
      updated_at: '2026-08-01T08:20:00.000Z',
    },
    {
      id: 'prof-rizky',
      user_id: 'guru-3',
      username: 'rizky.paskibra',
      password_hash: pembinaHash,
      nama: 'Rizky Pratama, S.Pd.',
      nip: '-',
      jabatan: 'Pelatih Paskibra',
      role: UserRole.PEMBINA,
      ekstra_ids: ['ekstra-paskibra', 'ekstra-robotik'],
      is_active: true,
      ttd_url: createSampleTransparentSignature('rizky'),
      updated_at: '2026-08-01T08:30:00.000Z',
    },
    {
      id: 'prof-hendra',
      user_id: 'pembina-program-literasi',
      username: 'hendra.literasi',
      password_hash: pembinaHash,
      nama: 'Hendra Wijaya, S.Kom.',
      nip: '-',
      jabatan: 'Pembina Program',
      role: UserRole.PEMBINA,
      ekstra_ids: ['prog-literasi'],
      is_active: true,
      ttd_url: createSampleTransparentSignature('budi'),
      updated_at: '2026-08-01T08:35:00.000Z',
    },
  ];
}

export const SAMPLE_COACH_ATTENDANCE: CoachAttendance[] = [
  { id: 'ca-1', ekstra_id: 'ekstra-pramuka', pembina_id: 'guru-1', tanggal: '2026-08-01', bulan_tahun: '2026-08', status_hadir: true, created_at: '2026-08-01T15:00:00.000Z' },
  { id: 'ca-2', ekstra_id: 'ekstra-pramuka', pembina_id: 'guru-1', tanggal: '2026-08-08', bulan_tahun: '2026-08', status_hadir: true, created_at: '2026-08-08T15:00:00.000Z' },
  { id: 'ca-3', ekstra_id: 'ekstra-pramuka', pembina_id: 'guru-1', tanggal: '2026-08-15', bulan_tahun: '2026-08', status_hadir: true, created_at: '2026-08-15T15:00:00.000Z' },
  { id: 'ca-7', ekstra_id: 'ekstra-pramuka', pembina_id: 'guru-4', tanggal: '2026-08-01', bulan_tahun: '2026-08', status_hadir: true, created_at: '2026-08-01T15:05:00.000Z' },
  { id: 'ca-8', ekstra_id: 'ekstra-pramuka', pembina_id: 'guru-4', tanggal: '2026-08-08', bulan_tahun: '2026-08', status_hadir: true, created_at: '2026-08-08T15:05:00.000Z' },
  { id: 'ca-4', ekstra_id: 'ekstra-futsal', pembina_id: 'guru-2', tanggal: '2026-08-05', bulan_tahun: '2026-08', status_hadir: true, created_at: '2026-08-05T16:00:00.000Z' },
  { id: 'ca-5', ekstra_id: 'ekstra-futsal', pembina_id: 'guru-2', tanggal: '2026-08-12', bulan_tahun: '2026-08', status_hadir: true, created_at: '2026-08-12T16:00:00.000Z' },
  { id: 'ca-6', ekstra_id: 'ekstra-paskibra', pembina_id: 'guru-3', tanggal: '2026-08-07', bulan_tahun: '2026-08', status_hadir: true, created_at: '2026-08-07T16:00:00.000Z' },
];

function buildSampleStudentAttendance(): StudentAttendance[] {
  const rows: StudentAttendance[] = [];
  const pramukaDates = ['2026-08-01', '2026-08-08', '2026-08-15'];
  const pramukaMembers = SAMPLE_MEMBERS.filter((m) => m.ekstra_id === 'ekstra-pramuka');

  pramukaMembers.forEach((member, mIdx) => {
    const stu = SAMPLE_STUDENTS.find((s) => s.id === member.siswa_id);
    if (!stu) return;
    pramukaDates.forEach((tgl, dIdx) => {
      let status: AttendanceStatus = AttendanceStatus.HADIR;
      if (mIdx === 2 && dIdx === 1) status = AttendanceStatus.IZIN;
      if (mIdx === 5 && dIdx === 2) status = AttendanceStatus.SAKIT;
      if (mIdx === 7 && dIdx === 2) status = AttendanceStatus.ALPA;
      rows.push({
        id: `sa-prm-${stu.id}-${tgl}`,
        ekstra_id: 'ekstra-pramuka',
        siswa_id: stu.id,
        nama_siswa: stu.nama,
        kelas: stu.kelas,
        tanggal: tgl,
        bulan_tahun: '2026-08',
        status,
        created_at: `${tgl}T15:30:00.000Z`,
      });
    });
  });

  const futsalDates = ['2026-08-05', '2026-08-12'];
  const futsalMembers = SAMPLE_MEMBERS.filter((m) => m.ekstra_id === 'ekstra-futsal');
  futsalMembers.forEach((member, mIdx) => {
    const stu = SAMPLE_STUDENTS.find((s) => s.id === member.siswa_id);
    if (!stu) return;
    futsalDates.forEach((tgl, dIdx) => {
      let status: AttendanceStatus = AttendanceStatus.HADIR;
      if (mIdx === 3 && dIdx === 1) status = AttendanceStatus.SAKIT;
      rows.push({
        id: `sa-fts-${stu.id}-${tgl}`,
        ekstra_id: 'ekstra-futsal',
        siswa_id: stu.id,
        nama_siswa: stu.nama,
        kelas: stu.kelas,
        tanggal: tgl,
        bulan_tahun: '2026-08',
        status,
        created_at: `${tgl}T16:30:00.000Z`,
      });
    });
  });

  const paskibraDates = ['2026-08-07'];
  const paskibraMembers = SAMPLE_MEMBERS.filter((m) => m.ekstra_id === 'ekstra-paskibra');
  paskibraMembers.forEach((member) => {
    const stu = SAMPLE_STUDENTS.find((s) => s.id === member.siswa_id);
    if (!stu) return;
    paskibraDates.forEach((tgl) => {
      rows.push({
        id: `sa-psk-${stu.id}-${tgl}`,
        ekstra_id: 'ekstra-paskibra',
        siswa_id: stu.id,
        nama_siswa: stu.nama,
        kelas: stu.kelas,
        tanggal: tgl,
        bulan_tahun: '2026-08',
        status: AttendanceStatus.HADIR,
        created_at: `${tgl}T16:30:00.000Z`,
      });
    });
  });

  return rows;
}

export const SAMPLE_STUDENT_ATTENDANCE: StudentAttendance[] = buildSampleStudentAttendance();

export const SAMPLE_JOURNALS: JournalEntry[] = [
  {
    id: 'jr-prm-1',
    ekstra_id: 'ekstra-pramuka',
    pembina_id: 'guru-1',
    kelas: 'X',
    bulan_tahun: '2026-08',
    pertemuan_ke: 1,
    tanggal: '2026-08-01',
    hari_bulan_label: 'Sabtu / 01 Agustus 2026',
    uraian:
      'Apel pembukaan latihan rutin bulan Agustus, dilanjutkan materi tali-temali dasar (simpul pangkal, simpul jangkar, dan ikatan palang) secara berkelompok per regu Kelas X.',
    jumlah_hadir: 6,
    keterangan: '-',
    foto_url: SAMPLE_PRAMUKA_PHOTO,
    created_at: '2026-08-01T16:00:00.000Z',
  },
  {
    id: 'jr-prm-dewi-1',
    ekstra_id: 'ekstra-pramuka',
    pembina_id: 'guru-4',
    kelas: 'XI',
    bulan_tahun: '2026-08',
    pertemuan_ke: 1,
    tanggal: '2026-08-01',
    hari_bulan_label: 'Sabtu / 01 Agustus 2026',
    uraian:
      'Pembinaan materi kepramukaan lanjutan bagi Kelas XI: navigasi kompas sederhana, pemetaan lapangan, dan persiapan kepemimpinan regu.',
    jumlah_hadir: 4,
    keterangan: '-',
    foto_url: SAMPLE_PRAMUKA_PHOTO,
    created_at: '2026-08-01T16:10:00.000Z',
  },
  {
    id: 'jr-prm-2',
    ekstra_id: 'ekstra-pramuka',
    pembina_id: 'guru-1',
    kelas: 'X',
    bulan_tahun: '2026-08',
    pertemuan_ke: 2,
    tanggal: '2026-08-08',
    hari_bulan_label: 'Sabtu / 08 Agustus 2026',
    uraian:
      'Latihan pionering tiang bendera mini dengan penerapan ikatan palang dan silang, evaluasi kekompakan kerja tim serta kerapihan atribut seragam Pramuka.',
    jumlah_hadir: 5,
    keterangan: '1 siswa izin mengikuti kegiatan OSIS',
    foto_url: SAMPLE_PRAMUKA_PHOTO,
    created_at: '2026-08-08T16:00:00.000Z',
  },
  {
    id: 'jr-fts-1',
    ekstra_id: 'ekstra-futsal',
    pembina_id: 'guru-2',
    kelas: 'X, XI & XII',
    bulan_tahun: '2026-08',
    pertemuan_ke: 1,
    tanggal: '2026-08-05',
    hari_bulan_label: 'Rabu / 05 Agustus 2026',
    uraian:
      'Pemanasan dinamis, drill passing kaki bagian dalam berpasangan dengan cone, kontrol bola di ruang sempit, dan simulasi permainan 5 lawan 5.',
    jumlah_hadir: 8,
    keterangan: '-',
    foto_url: SAMPLE_FUTSAL_PHOTO,
    created_at: '2026-08-05T17:00:00.000Z',
  },
  {
    id: 'jr-psk-1',
    ekstra_id: 'ekstra-paskibra',
    pembina_id: 'guru-3',
    kelas: 'X & XI',
    bulan_tahun: '2026-08',
    pertemuan_ke: 1,
    tanggal: '2026-08-07',
    hari_bulan_label: 'Jumat / 07 Agustus 2026',
    uraian:
      'Latihan Peraturan Baris-Berbaris (PBB) dasar: sikap sempurna, hadap kanan/kiri, langkah tegap, serta sinkronisasi formasi pengibaran bendera menyambut HUT RI.',
    jumlah_hadir: 8,
    keterangan: 'Persiapan upacara 17 Agustus',
    foto_url: SAMPLE_PASKIBRA_PHOTO,
    created_at: '2026-08-07T17:00:00.000Z',
  },
];
