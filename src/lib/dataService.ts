import {
  getAssignedClassesForCoach,
  studentMatchesAssignedClasses,
} from '@/src/lib/classScope';
import { hashPassword, verifyPassword, verifySagaraPassword } from '@/src/lib/crypto';
import { MANTRA_TABLES, SAGARA_TABLES } from '@/src/lib/sagaraTables';
import {
  DEFAULT_MENGAJI_MEETING_CLASSES,
  encodeProgramSchedule,
  extractMeetingClasses,
  extractMeetingDates,
  extractMeetingDays,
  extractScheduleDays,
  extractTargetMeetingsPerMonth,
} from '@/src/lib/schedule';
import {
  buildInitialSampleProfiles,
  createSampleTransparentSignature,
  SAMPLE_COACH_ATTENDANCE,
  SAMPLE_EXTRACURRICULARS,
  SAMPLE_HOLIDAYS,
  SAMPLE_JOURNALS,
  SAMPLE_MEMBERS,
  SAMPLE_PROGRAMS,
  SAMPLE_SCHOOL_PROFILE,
  SAMPLE_STUDENT_ATTENDANCE,
  SAMPLE_STUDENTS,
  SAMPLE_TEACHERS,
} from '@/src/lib/sampleData';
import { isSupabaseConfigured, supabase } from '@/src/lib/supabase';
import {
  AppSettings,
  AttendanceStatus,
  CoachAttendance,
  DayNameId,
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

const SETTINGS_STORAGE_KEY = 'mantra_app_settings_v1';

const LOCAL_STORAGE_KEY = 'mantra_fallback_store_v1';

interface FallbackStore {
  schoolProfile: SchoolProfile;
  teachers: Teacher[];
  extracurriculars: Extracurricular[];
  programs: Extracurricular[];
  students: Student[];
  members: EkstraMember[];
  profiles: MantraProfile[];
  coachAttendance: CoachAttendance[];
  studentAttendance: StudentAttendance[];
  journals: JournalEntry[];
}

let memoryStore: FallbackStore | null = null;

function persistFallbackStore(store: FallbackStore): void {
  memoryStore = store;
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Abaikan jika kuota penyimpanan browser penuh
  }
}

async function getFallbackStore(): Promise<FallbackStore> {
  if (memoryStore) return memoryStore;

  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as FallbackStore;
      if (parsed && Array.isArray(parsed.profiles) && parsed.profiles.length > 0) {
        let dirty = false;
        if (
          parsed.schoolProfile &&
          parsed.schoolProfile.nama_sekolah.trim().toUpperCase() === 'SMA NEGERI 1 NUSANTARA'
        ) {
          parsed.schoolProfile = {
            ...parsed.schoolProfile,
            nama_sekolah: SAMPLE_SCHOOL_PROFILE.nama_sekolah,
          };
          dirty = true;
        }
        if (!Array.isArray(parsed.programs)) {
          parsed.programs = SAMPLE_PROGRAMS;
          dirty = true;
        }
        if (!parsed.profiles.some((p) => p.role === UserRole.KEPALA_SEKOLAH)) {
          const kepsekHash = await hashPassword('kepsek123');
          parsed.profiles = parsed.profiles.map((p) =>
            p.id === 'prof-admin' && p.jabatan === 'Kepala Sekolah'
              ? {
                  ...p,
                  user_id: 'admin-operator',
                  nama: 'Administrator Sekolah',
                  nip: '-',
                  jabatan: 'Operator / Administrator Sistem',
                  ekstra_ids: [],
                  ttd_url: null,
                }
              : p
          );
          parsed.profiles.push({
            id: 'prof-kepsek',
            user_id: 'kepala-sekolah',
            username: 'kepsek',
            password_hash: kepsekHash,
            nama: parsed.schoolProfile?.nama_kepala_sekolah || SAMPLE_SCHOOL_PROFILE.nama_kepala_sekolah,
            nip: parsed.schoolProfile?.nip_kepala_sekolah || SAMPLE_SCHOOL_PROFILE.nip_kepala_sekolah,
            jabatan: 'Kepala Sekolah',
            role: UserRole.KEPALA_SEKOLAH,
            ekstra_ids: [],
            is_active: true,
            ttd_url: createSampleTransparentSignature('kepsek'),
            updated_at: new Date().toISOString(),
          });
          dirty = true;
        }
        if (dirty) {
          persistFallbackStore(parsed);
        }
        memoryStore = parsed;
        return parsed;
      }
    }
  } catch {
    // lanjut inisialisasi awal
  }

  const profiles = await buildInitialSampleProfiles();
  const initial: FallbackStore = {
    schoolProfile: SAMPLE_SCHOOL_PROFILE,
    teachers: SAMPLE_TEACHERS,
    extracurriculars: SAMPLE_EXTRACURRICULARS,
    programs: SAMPLE_PROGRAMS,
    students: SAMPLE_STUDENTS,
    members: SAMPLE_MEMBERS,
    profiles,
    coachAttendance: SAMPLE_COACH_ATTENDANCE,
    studentAttendance: SAMPLE_STUDENT_ATTENDANCE,
    journals: SAMPLE_JOURNALS,
  };
  persistFallbackStore(initial);
  return initial;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value: string): boolean {
  return UUID_REGEX.test((value || '').trim());
}

function getAllowedEkstraIds(user: MantraProfile): string[] | null {
  // Admin dan Kepala Sekolah berhak melihat seluruh ekstra & program khusus
  if (user.role === UserRole.ADMIN || user.role === UserRole.KEPALA_SEKOLAH) return null;
  return user.ekstra_ids ?? [];
}

function assertEkstraAccess(user: MantraProfile, ekstraId: string): void {
  if (user.role === UserRole.ADMIN || user.role === UserRole.KEPALA_SEKOLAH) return;
  if (!user.ekstra_ids.includes(ekstraId)) {
    throw new Error('Akses ditolak: ekstrakurikuler ini tidak berada dalam penugasan akun Anda.');
  }
}

function assertCanWriteOperational(user: MantraProfile): void {
  if (user.role === UserRole.KEPALA_SEKOLAH) {
    throw new Error(
      'Akses ditolak: akun Kepala Sekolah memiliki mode monitoring & pengesahan (read-only).'
    );
  }
}

function normalizeDayName(value: unknown): DayNameId {
  const cleaned = String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/['’`]/g, '');
  if (cleaned.includes('senin')) return 'Senin';
  if (cleaned.includes('selasa')) return 'Selasa';
  if (cleaned.includes('rabu')) return 'Rabu';
  if (cleaned.includes('kamis')) return 'Kamis';
  if (cleaned.includes('jumat')) return 'Jumat';
  if (cleaned.includes('sabtu')) return 'Sabtu';
  if (cleaned.includes('minggu') || cleaned.includes('ahad')) return 'Minggu';
  return 'Sabtu';
}

function parseScheduleText(value: unknown): {
  hariJadwal: DayNameId;
  jamPelaksanaan: string;
} {
  const raw = String(value ?? '').trim();
  const hariJadwal = normalizeDayName(raw);
  // Tangkap pola jam seperti "14.00-15.30", "14:00 - 15:30", atau "15.30"
  const timeMatch = raw.match(
    /(\d{1,2}[:.]\d{2}(?:\s*[-–]\s*\d{1,2}[:.]\d{2})?)/
  );
  const jamPelaksanaan = timeMatch ? timeMatch[1].replace(/\s+/g, ' ').trim() : '';
  return { hariJadwal, jamPelaksanaan };
}

function normalizeSemesterLabel(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined;
  const raw = String(value).trim();
  if (!raw) return undefined;
  const lower = raw.toLowerCase();
  if (lower === '1' || lower === 'i' || lower.includes('ganjil') || lower.includes('gasal')) {
    return 'Ganjil';
  }
  if (lower === '2' || lower === 'ii' || lower.includes('genap')) {
    return 'Genap';
  }
  return raw;
}

function compareKelas(a: string, b: string): number {
  const numA = parseInt(a, 10);
  const numB = parseInt(b, 10);
  if (!Number.isNaN(numA) && !Number.isNaN(numB) && numA !== numB) {
    return numA - numB;
  }
  return a.localeCompare(b, 'id', { numeric: true });
}

// ============================================================================
// AUTENTIKASI (Admin & Kepala Sekolah sinkron SAGARA; Pembina dari MANTRA)
// ============================================================================

function resolveSagaraPrivilegedRole(role: unknown, position: unknown): UserRole | null {
  const normRole = String(role ?? '').trim().toLowerCase();
  const normPos = String(position ?? '').trim().toLowerCase();

  if (
    normRole === 'admin' ||
    normRole === 'superadmin' ||
    normRole === 'administrator' ||
    normRole === 'operator'
  ) {
    return UserRole.ADMIN;
  }

  if (
    normRole === 'kepala sekolah' ||
    normRole === 'kepala_sekolah' ||
    normRole === 'kepsek' ||
    normPos === 'kepala sekolah' ||
    normPos === 'kepala_sekolah' ||
    normPos === 'kepsek'
  ) {
    return UserRole.KEPALA_SEKOLAH;
  }

  return null;
}

function mapSagaraUserToProfile(
  sagaraRow: Record<string, unknown>,
  resolvedRole: UserRole,
  existing?: MantraProfile | null
): MantraProfile {
  const cfg = SAGARA_TABLES.guru;
  const userId = String(sagaraRow[cfg.columns.id]);
  const username = String(sagaraRow[cfg.columns.username] ?? userId).trim().toLowerCase();
  const nama = String(sagaraRow[cfg.columns.nama] ?? '').trim() || username;
  const nipRaw = String(sagaraRow[cfg.columns.nip] ?? '-').trim();
  const posRaw = String(sagaraRow[cfg.columns.jabatan] ?? '').trim();
  const defaultJabatan =
    resolvedRole === UserRole.KEPALA_SEKOLAH
      ? 'Kepala Sekolah'
      : posRaw && posRaw !== '-'
        ? posRaw
        : 'Administrator SAGARA';

  return {
    id: existing?.id || `sagara-${userId}`,
    user_id: userId,
    username,
    password_hash: existing?.password_hash || '',
    nama,
    nip: nipRaw || '-',
    jabatan: defaultJabatan,
    role: resolvedRole,
    ekstra_ids: existing?.ekstra_ids ?? [],
    ekstra_kelas_map: existing?.ekstra_kelas_map ?? {},
    is_active: existing ? existing.is_active : true,
    ttd_url: existing?.ttd_url ?? null,
    updated_at: existing?.updated_at ?? 'sagara-synced',
  };
}

async function findSagaraUserByIdentifier(
  cleanIdentifier: string
): Promise<Record<string, unknown> | null> {
  if (!isSupabaseConfigured || !supabase) return null;
  const cfg = SAGARA_TABLES.guru;
  const selectCols = `${cfg.columns.id}, ${cfg.columns.username}, ${cfg.columns.email}, ${cfg.columns.password}, ${cfg.columns.nama}, ${cfg.columns.nip}, ${cfg.columns.jabatan}, ${cfg.columns.role}`;

  const { data: byUsername, error: uErr } = await supabase
    .from(cfg.table)
    .select(selectCols)
    .ilike(cfg.columns.username, cleanIdentifier)
    .neq(cfg.columns.role, 'siswa')
    .maybeSingle();

  if (uErr) {
    throw new Error(`Gagal menghubungi akun SAGARA: ${uErr.message}`);
  }
  if (byUsername) {
    return byUsername as unknown as Record<string, unknown>;
  }

  if (cleanIdentifier.includes('@')) {
    const { data: byEmail, error: eErr } = await supabase
      .from(cfg.table)
      .select(selectCols)
      .ilike(cfg.columns.email, cleanIdentifier)
      .neq(cfg.columns.role, 'siswa')
      .maybeSingle();

    if (eErr) {
      throw new Error(`Gagal menghubungi akun SAGARA: ${eErr.message}`);
    }
    if (byEmail) {
      return byEmail as unknown as Record<string, unknown>;
    }
  }

  return null;
}

export async function authenticateWithUsernamePassword(
  username: string,
  password: string
): Promise<MantraProfile> {
  const cleanIdentifier = username.trim().toLowerCase();
  if (!cleanIdentifier || !password) {
    throw new Error('Username dan password wajib diisi.');
  }

  if (isSupabaseConfigured && supabase) {
    const cfg = SAGARA_TABLES.guru;

    // 1. Cek akun SAGARA terlebih dahulu untuk peran Admin & Kepala Sekolah
    const sagaraRow = await findSagaraUserByIdentifier(cleanIdentifier);
    if (sagaraRow) {
      const sagaraRole = resolveSagaraPrivilegedRole(
        sagaraRow[cfg.columns.role],
        sagaraRow[cfg.columns.jabatan]
      );

      if (sagaraRole === UserRole.ADMIN || sagaraRole === UserRole.KEPALA_SEKOLAH) {
        const storedCred = sagaraRow[cfg.columns.password]
          ? String(sagaraRow[cfg.columns.password])
          : '';
        const isSagaraValid = await verifySagaraPassword(password, storedCred);
        if (!isSagaraValid) {
          throw new Error('Username atau password akun SAGARA tidak sesuai.');
        }

        const sagaraId = String(sagaraRow[cfg.columns.id]);
        const sagaraUsername = String(sagaraRow[cfg.columns.username] ?? cleanIdentifier)
          .trim()
          .toLowerCase();

        const { data: existingByUserId } = await supabase
          .from(MANTRA_TABLES.profilTtd)
          .select('*')
          .eq('user_id', sagaraId)
          .maybeSingle();

        let existingMantra = (existingByUserId as MantraProfile | null) ?? null;
        if (!existingMantra) {
          const { data: existingByUsername } = await supabase
            .from(MANTRA_TABLES.profilTtd)
            .select('*')
            .ilike('username', sagaraUsername)
            .maybeSingle();
          existingMantra = (existingByUsername as MantraProfile | null) ?? null;
        }

        if (existingMantra && !existingMantra.is_active) {
          throw new Error('Akun ini sedang dinonaktifkan oleh Admin.');
        }

        const mergedProfile = mapSagaraUserToProfile(sagaraRow, sagaraRole, existingMantra);

        // Sinkronkan profil ke mantra_profil_ttd secara aman agar TTD & relasi tetap tersimpan
        try {
          const hashedCopy = await hashPassword(password);
          const syncFields = {
            user_id: mergedProfile.user_id,
            username: mergedProfile.username,
            password_hash: hashedCopy,
            nama: mergedProfile.nama,
            nip: mergedProfile.nip,
            jabatan: mergedProfile.jabatan,
            role: mergedProfile.role,
            ekstra_ids: mergedProfile.ekstra_ids,
            ekstra_kelas_map: mergedProfile.ekstra_kelas_map ?? {},
            is_active: mergedProfile.is_active,
            ttd_url: mergedProfile.ttd_url,
            updated_at: new Date().toISOString(),
          };

          if (existingMantra) {
            const { data: updatedRow } = await supabase
              .from(MANTRA_TABLES.profilTtd)
              .update(syncFields)
              .eq('id', existingMantra.id)
              .select('*')
              .maybeSingle();
            if (updatedRow) return updatedRow as MantraProfile;
          } else {
            const { data: insertedRow } = await supabase
              .from(MANTRA_TABLES.profilTtd)
              .insert(syncFields)
              .select('*')
              .maybeSingle();
            if (insertedRow) return insertedRow as MantraProfile;
          }
        } catch {
          // Jika constraint DB belum dimigrasi untuk kepala_sekolah, tetap izinkan sesi SAGARA
        }

        return mergedProfile;
      }
    }

    // 2. Akun Pembina (atau akun khusus MANTRA) di tabel mantra_profil_ttd
    const { data, error } = await supabase
      .from(MANTRA_TABLES.profilTtd)
      .select('*')
      .ilike('username', cleanIdentifier)
      .maybeSingle();

    if (error) {
      throw new Error(`Gagal menghubungi server database: ${error.message}`);
    }
    if (!data) {
      throw new Error('Username atau password tidak sesuai.');
    }
    const profile = data as MantraProfile;
    if (!profile.is_active) {
      throw new Error('Akun ini sedang dinonaktifkan oleh Admin.');
    }

    // Jika akun di mantra_profil_ttd terhubung ke akun Admin/Kepsek SAGARA, verifikasi ke SAGARA
    if (profile.role === UserRole.ADMIN || profile.role === UserRole.KEPALA_SEKOLAH) {
      const { data: linkedSagara } = await supabase
        .from(cfg.table)
        .select(`${cfg.columns.id}, ${cfg.columns.password}, ${cfg.columns.role}, ${cfg.columns.jabatan}`)
        .eq(cfg.columns.id, profile.user_id)
        .maybeSingle();
      if (linkedSagara) {
        const linkedRow = linkedSagara as unknown as Record<string, unknown>;
        const ok = await verifySagaraPassword(
          password,
          linkedRow[cfg.columns.password] ? String(linkedRow[cfg.columns.password]) : ''
        );
        if (!ok) {
          throw new Error('Username atau password akun SAGARA tidak sesuai.');
        }
        return profile;
      }
    }

    const isValid = await verifyPassword(password, profile.password_hash);
    if (!isValid) {
      throw new Error('Username atau password tidak sesuai.');
    }
    return profile;
  }

  const store = await getFallbackStore();
  const profile = store.profiles.find((p) => p.username.toLowerCase() === cleanIdentifier);
  if (!profile) {
    throw new Error('Username atau password tidak sesuai.');
  }
  if (!profile.is_active) {
    throw new Error('Akun ini sedang dinonaktifkan oleh Admin.');
  }
  const isValid = await verifyPassword(password, profile.password_hash);
  if (!isValid) {
    throw new Error('Username atau password tidak sesuai.');
  }
  return profile;
}

// ============================================================================
// MASTER DATA SAGARA (Profil Sekolah, Ekstrakurikuler, Guru, Siswa, Anggota)
// ============================================================================

export async function fetchSchoolProfile(): Promise<SchoolProfile> {
  if (isSupabaseConfigured && supabase) {
    const cfg = SAGARA_TABLES.profilSekolah;
    const { data: rows, error } = await supabase
      .from(cfg.table)
      .select('id, data')
      .in('id', cfg.preferredIds);

    if (error) {
      throw new Error(`Gagal membaca profil sekolah SAGARA (${cfg.table}): ${error.message}`);
    }

    if (rows && rows.length > 0) {
      const preferredRow =
        cfg.preferredIds
          .map((pid) => rows.find((r) => (r as { id?: string }).id === pid))
          .find(Boolean) ?? rows[0];
      const payload =
        ((preferredRow as { data?: Record<string, unknown> }).data) ?? {};

      const namaSekolah = String(payload.name ?? payload.nama_sekolah ?? '').trim();
      const kabupaten = String(payload.kabupaten ?? '').trim();
      const kecamatan = String(payload.kecamatan ?? '').trim();
      const desa = String(payload.desa ?? '').trim();
      const kotaKecamatan =
        kabupaten || kecamatan || desa || String(payload.kota_kecamatan ?? '').trim();
      const rawAlamat = String(
        payload.address ?? payload.jalan ?? payload.alamat ?? ''
      ).trim();

      const kecLabel = kecamatan
        ? /^kec(\.|amatan)?\b/i.test(kecamatan)
          ? kecamatan
          : `Kecamatan ${kecamatan}`
        : '';
      const kabLabel = kabupaten
        ? /^(kab(\.|upaten)?|kota)\b/i.test(kabupaten)
          ? kabupaten
          : `Kabupaten ${kabupaten}`
        : '';

      const wilayahParts = [kecLabel, kabLabel].filter(Boolean);
      const formattedAlamat =
        wilayahParts.length > 0 ? wilayahParts.join(', ') : rawAlamat || '-';

      return {
        id: String((preferredRow as { id?: string }).id ?? 'school_profile'),
        nama_sekolah: namaSekolah || SAMPLE_SCHOOL_PROFILE.nama_sekolah,
        kota_kecamatan: kotaKecamatan,
        alamat: formattedAlamat,
        nama_kepala_sekolah: String(
          payload.headmaster ?? payload.nama_kepala_sekolah ?? '-'
        ),
        nip_kepala_sekolah: String(
          payload.headmasterNip ?? payload.nip_kepala_sekolah ?? '-'
        ),
        tahun_ajaran: payload.year
          ? String(payload.year)
          : payload.tahun_ajaran
            ? String(payload.tahun_ajaran)
            : undefined,
        semester: normalizeSemesterLabel(payload.semester),
      };
    }
  }
  const store = await getFallbackStore();
  return store.schoolProfile;
}

const PRESERVE_UPPER_WORDS = new Set([
  'PMR',
  'PBB',
  'BTQ',
  'BTA',
  'TIK',
  'IPA',
  'IPS',
  'MTK',
  'OSN',
  'FLS2N',
  'O2SN',
  'MTQ',
  'UKS',
  'SD',
  'MI',
  'SMP',
  'SMA',
  'I',
  'II',
  'III',
  'IV',
  'V',
  'VI',
]);

const LOWER_CONNECTORS = new Set(['dan', 'di', 'ke', 'dari', 'yang', 'atau', 'untuk']);

export function formatEkstraTitleCase(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';

  return cleaned
    .split(' ')
    .map((word, index) => {
      const upper = word.toUpperCase();
      if (PRESERVE_UPPER_WORDS.has(upper)) return upper;
      const lower = word.toLowerCase();
      if (index > 0 && LOWER_CONNECTORS.has(lower)) return lower;
      return lower
        .split('-')
        .map((part) => (part ? part.charAt(0).toUpperCase() + part.slice(1) : part))
        .join('-');
    })
    .join(' ');
}

function inferDefaultSecondDay(primary: DayNameId): DayNameId {
  switch (primary) {
    case 'Senin':
      return 'Kamis';
    case 'Selasa':
      return 'Jumat';
    case 'Rabu':
      return 'Sabtu';
    case 'Kamis':
      return 'Senin';
    case 'Jumat':
      return 'Selasa';
    case 'Sabtu':
      return 'Rabu';
    default:
      return 'Rabu';
  }
}

function mapProgramKhususRow(item: unknown): Extracurricular {
  const row = item as Record<string, unknown>;
  const namaEkstra = formatEkstraTitleCase(String(row.nama_program ?? ''));
  const rawSchedule = String(row.hari_jadwal ?? '');
  let parsedDays = extractScheduleDays(rawSchedule);
  let targetPertemuan = extractTargetMeetingsPerMonth(rawSchedule);

  // Khusus Program Mengaji yang dibuat sebelumnya dengan 1 hari default: aktifkan 2 hari (8x/bulan)
  const isMengajiProgram = /mengaji|memgaji/i.test(namaEkstra);
  const hasExplicitMarker = rawSchedule.includes('|') || parsedDays.length > 1;
  if (isMengajiProgram && !hasExplicitMarker) {
    const firstDay = parsedDays[0] ?? 'Senin';
    parsedDays = extractScheduleDays(`${firstDay}, ${inferDefaultSecondDay(firstDay)}`);
    targetPertemuan = 8;
  } else if (isMengajiProgram && !targetPertemuan && parsedDays.length >= 2) {
    targetPertemuan = 8;
  }

  let meetingClasses = extractMeetingClasses(rawSchedule);
  if (!meetingClasses && row.meeting_classes && typeof row.meeting_classes === 'object') {
    const rawMap = row.meeting_classes as Record<string, unknown>;
    const parsedMap: Record<number, string> = {};
    for (const [k, v] of Object.entries(rawMap)) {
      const numKey = Number(k);
      if (Number.isFinite(numKey) && typeof v === 'string') {
        parsedMap[numKey] = v;
      }
    }
    if (Object.keys(parsedMap).length > 0) {
      meetingClasses = parsedMap;
    }
  }

  let meetingDays = extractMeetingDays(rawSchedule);
  if (!meetingDays && row.meeting_days && typeof row.meeting_days === 'object') {
    const rawDayMap = row.meeting_days as Record<string, unknown>;
    const parsedDayMap: Record<number, DayNameId> = {};
    for (const [k, v] of Object.entries(rawDayMap)) {
      const numKey = Number(k);
      if (Number.isFinite(numKey) && typeof v === 'string') {
        parsedDayMap[numKey] = extractScheduleDays(v)[0];
      }
    }
    if (Object.keys(parsedDayMap).length > 0) {
      meetingDays = parsedDayMap;
    }
  }

  let meetingDates = extractMeetingDates(rawSchedule);
  if (!meetingDates && row.meeting_dates && typeof row.meeting_dates === 'object') {
    const rawMdMap = row.meeting_dates as Record<string, Record<number, string>>;
    if (rawMdMap && Object.keys(rawMdMap).length > 0) {
      meetingDates = rawMdMap;
    }
  }

  if (isMengajiProgram && !meetingClasses && targetPertemuan === 8) {
    meetingClasses = DEFAULT_MENGAJI_MEETING_CLASSES;
  }

  return {
    id: String(row.id),
    nama_ekstra: namaEkstra,
    kelas: String(row.kelas ?? '-') || '-',
    pembina_id: row.pembina_id ? String(row.pembina_id) : null,
    hari_jadwal: parsedDays[0] ?? 'Sabtu',
    hari_jadwal_list: parsedDays,
    target_pertemuan_bulan: targetPertemuan,
    jenis: 'program_khusus',
    jam_pelaksanaan: row.jam_pelaksanaan ? String(row.jam_pelaksanaan) : '',
    source: 'mantra',
    student_ids: Array.isArray(row.siswa_ids)
      ? row.siswa_ids.map((id) => String(id)).filter(Boolean)
      : [],
    meeting_classes: meetingClasses,
    meeting_days: meetingDays,
    meeting_dates: meetingDates,
  };
}

export async function fetchExtracurriculars(user: MantraProfile): Promise<Extracurricular[]> {
  const allowedIds = getAllowedEkstraIds(user);
  if (allowedIds !== null && allowedIds.length === 0) return [];

  if (isSupabaseConfigured && supabase) {
    // Tabel master SAGARA memakai kolom id bertipe UUID, sedangkan ID Program Khusus MANTRA
    // berupa teks (mis. "prog-..."). Filter hanya UUID agar query SAGARA tidak gagal.
    const sagaraAllowedIds =
      allowedIds === null ? null : allowedIds.filter((id) => isUuid(id));

    let sagaraEkstras: Extracurricular[] = [];
    if (sagaraAllowedIds === null || sagaraAllowedIds.length > 0) {
      const cfg = SAGARA_TABLES.ekstrakurikuler;
      let query = supabase.from(cfg.table).select('*');
      if (sagaraAllowedIds !== null) {
        query = query.in(cfg.columns.id, sagaraAllowedIds);
      }
      const { data, error } = await query;
      if (error) {
        throw new Error(`Gagal membaca daftar ekstrakurikuler SAGARA: ${error.message}`);
      }
      sagaraEkstras = (data ?? []).map((item) => {
        const row = item as Record<string, unknown>;
        const parsed = parseScheduleText(row[cfg.columns.hariJadwal]);
        const rawMembers = row[cfg.columns.members];
        return {
          id: String(row[cfg.columns.id]),
          nama_ekstra: formatEkstraTitleCase(String(row[cfg.columns.namaEkstra] ?? '')),
          kelas: String(row[cfg.columns.kelas] ?? '-') || '-',
          pembina_id: row[cfg.columns.pembinaId] ? String(row[cfg.columns.pembinaId]) : null,
          hari_jadwal: parsed.hariJadwal,
          jam_pelaksanaan: parsed.jamPelaksanaan || undefined,
          jenis: 'ekstra',
          source: 'sagara',
          student_ids: Array.isArray(rawMembers)
            ? rawMembers.map((id) => String(id)).filter(Boolean)
            : [],
        };
      });
    }

    // Muat Program Khusus MANTRA secara aman (jika tabel belum dijalankan, tetap lanjutkan ekstra SAGARA)
    let specialPrograms: Extracurricular[] = [];
    try {
      let progQuery = supabase.from(MANTRA_TABLES.programKhusus).select('*');
      if (allowedIds !== null) {
        progQuery = progQuery.in('id', allowedIds);
      }
      const { data: progRows, error: progErr } = await progQuery;
      if (!progErr && progRows) {
        specialPrograms = progRows.map(mapProgramKhususRow);
      }
    } catch {
      specialPrograms = [];
    }

    return [...sagaraEkstras, ...specialPrograms];
  }

  const store = await getFallbackStore();
  const combined: Extracurricular[] = [
    ...store.extracurriculars.map((e) => ({
      ...e,
      nama_ekstra: formatEkstraTitleCase(e.nama_ekstra),
      jenis: e.jenis ?? ('ekstra' as const),
      source: e.source ?? ('sagara' as const),
    })),
    ...(store.programs ?? []).map((p) => ({
      ...p,
      nama_ekstra: formatEkstraTitleCase(p.nama_ekstra),
      jenis: 'program_khusus' as const,
      source: 'mantra' as const,
    })),
  ];
  if (allowedIds === null) return combined;
  return combined.filter((e) => allowedIds.includes(e.id));
}

export async function saveProgramKhusus(
  actor: MantraProfile,
  payload: {
    id?: string;
    nama_program: string;
    kelas: string;
    pembina_id?: string | null;
    hari_jadwal: DayNameId;
    hari_jadwal_list?: DayNameId[];
    target_pertemuan_bulan?: number;
    jam_pelaksanaan: string;
    siswa_ids: string[];
    meeting_classes?: Record<number, string>;
    meeting_days?: Record<number, DayNameId>;
    meeting_dates?: Record<string, Record<number, string>>;
  }
): Promise<Extracurricular> {
  if (actor.role !== UserRole.ADMIN && actor.role !== UserRole.PEMBINA) {
    throw new Error('Hanya Admin atau Pembina yang dapat menambah atau mengubah Program Khusus.');
  }
  if (actor.role === UserRole.PEMBINA && payload.id && !actor.ekstra_ids.includes(payload.id)) {
    throw new Error('Pembina hanya dapat mengatur program khusus yang ditugaskan kepadanya.');
  }

  const cleanName = formatEkstraTitleCase(payload.nama_program);
  if (!cleanName) {
    throw new Error('Nama Program Khusus wajib diisi.');
  }
  const cleanJam = payload.jam_pelaksanaan.trim();
  if (!cleanJam) {
    throw new Error('Jam pelaksanaan Program Khusus wajib diisi.');
  }

  // Cek bentrok jadwal tanggal pertemuan dengan program lain
  if (payload.meeting_dates && Object.keys(payload.meeting_dates).length > 0) {
    const allPrograms = await fetchExtracurriculars(actor);
    for (const prog of allPrograms) {
      if (payload.id && prog.id === payload.id) continue;
      if (prog.meeting_dates && typeof prog.meeting_dates === 'object') {
        for (const [ym, pMap] of Object.entries(prog.meeting_dates)) {
          const targetPMap = payload.meeting_dates[ym];
          if (!targetPMap) continue;
          for (const [, dateStr] of Object.entries(pMap)) {
            for (const [, targetDateStr] of Object.entries(targetPMap)) {
              if (dateStr && targetDateStr && dateStr === targetDateStr) {
                throw new Error(`Bentrok Jadwal: Tanggal ${dateStr} sudah dipilih oleh program "${prog.nama_ekstra}". Silakan pilih tanggal lain agar tidak bentrok.`);
              }
            }
          }
        }
      }
    }
  }

  const scheduleDays =
    payload.hari_jadwal_list && payload.hari_jadwal_list.length > 0
      ? payload.hari_jadwal_list
      : [payload.hari_jadwal];
  const encodedSchedule = encodeProgramSchedule(
    scheduleDays,
    payload.target_pertemuan_bulan,
    payload.meeting_classes,
    payload.meeting_dates,
    payload.meeting_days
  );

  const id =
    payload.id ||
    `prog-${cleanName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 24)}-${Date.now().toString(36)}`;
  const now = new Date().toISOString();

  if (isSupabaseConfigured && supabase) {
    const dbRow = {
      id,
      nama_program: cleanName,
      kelas: payload.kelas.trim() || '-',
      pembina_id: payload.pembina_id || null,
      hari_jadwal: encodedSchedule,
      jam_pelaksanaan: cleanJam,
      siswa_ids: payload.siswa_ids,
      updated_at: now,
    };
    const { data, error } = await supabase
      .from(MANTRA_TABLES.programKhusus)
      .upsert(dbRow, { onConflict: 'id' })
      .select('*')
      .single();
    if (error) {
      throw new Error(`Gagal menyimpan Program Khusus: ${error.message}`);
    }
    return mapProgramKhususRow(data);
  }

  const store = await getFallbackStore();
  const saved: Extracurricular = {
    id,
    nama_ekstra: cleanName,
    kelas: payload.kelas.trim() || '-',
    pembina_id: payload.pembina_id || null,
    hari_jadwal: scheduleDays[0] ?? payload.hari_jadwal,
    hari_jadwal_list: scheduleDays,
    target_pertemuan_bulan: payload.target_pertemuan_bulan,
    jenis: 'program_khusus',
    jam_pelaksanaan: cleanJam,
    source: 'mantra',
    student_ids: [...payload.siswa_ids],
    meeting_classes: payload.meeting_classes,
    meeting_days: payload.meeting_days,
    meeting_dates: payload.meeting_dates,
  };

  const exists = store.programs.some((p) => p.id === id);
  const nextPrograms = exists
    ? store.programs.map((p) => (p.id === id ? saved : p))
    : [...store.programs, saved];
  persistFallbackStore({ ...store, programs: nextPrograms });
  return saved;
}

export async function deleteProgramKhusus(
  actor: MantraProfile,
  programId: string
): Promise<void> {
  if (actor.role !== UserRole.ADMIN) {
    throw new Error('Hanya Admin yang dapat menghapus Program Khusus.');
  }

  if (isSupabaseConfigured && supabase) {
    const { error } = await supabase
      .from(MANTRA_TABLES.programKhusus)
      .delete()
      .eq('id', programId);
    if (error) {
      throw new Error(`Gagal menghapus Program Khusus: ${error.message}`);
    }
    return;
  }

  const store = await getFallbackStore();
  persistFallbackStore({
    ...store,
    programs: store.programs.filter((p) => p.id !== programId),
  });
}

export async function updateExtracurricularSchedule(
  user: MantraProfile,
  ekstraId: string,
  hariJadwal: DayNameId
): Promise<Extracurricular[]> {
  if (user.role !== UserRole.ADMIN) {
    throw new Error('Hanya Admin yang dapat mengubah jadwal hari.');
  }

  if (isSupabaseConfigured && supabase) {
    if (ekstraId.startsWith('prog-') || !isUuid(ekstraId)) {
      const { error } = await supabase
        .from(MANTRA_TABLES.programKhusus)
        .update({ hari_jadwal: hariJadwal, updated_at: new Date().toISOString() })
        .eq('id', ekstraId);
      if (error) {
        throw new Error(`Gagal memperbarui jadwal hari Program Khusus: ${error.message}`);
      }
      return fetchExtracurriculars(user);
    }

    const cfg = SAGARA_TABLES.ekstrakurikuler;
    const { data: currentRow } = await supabase
      .from(cfg.table)
      .select(cfg.columns.hariJadwal)
      .eq(cfg.columns.id, ekstraId)
      .maybeSingle();
    const existingSchedule = String(
      (currentRow as Record<string, unknown> | null)?.[cfg.columns.hariJadwal] ?? ''
    );
    const { jamPelaksanaan } = parseScheduleText(existingSchedule);
    const nextSchedule = jamPelaksanaan
      ? `${hariJadwal} - Pukul ${jamPelaksanaan}`
      : hariJadwal;

    const { error } = await supabase
      .from(cfg.table)
      .update({ [cfg.columns.hariJadwal]: nextSchedule })
      .eq(cfg.columns.id, ekstraId);
    if (error) {
      throw new Error(`Gagal memperbarui jadwal hari: ${error.message}`);
    }
    return fetchExtracurriculars(user);
  }

  const store = await getFallbackStore();
  const isProgram = store.programs.some((p) => p.id === ekstraId);
  const updated: FallbackStore = {
    ...store,
    extracurriculars: isProgram
      ? store.extracurriculars
      : store.extracurriculars.map((e) =>
          e.id === ekstraId ? { ...e, hari_jadwal: hariJadwal } : e
        ),
    programs: isProgram
      ? store.programs.map((p) =>
          p.id === ekstraId ? { ...p, hari_jadwal: hariJadwal } : p
        )
      : store.programs,
  };
  persistFallbackStore(updated);
  return fetchExtracurriculars(user);
}

export async function fetchTeachers(): Promise<Teacher[]> {
  if (isSupabaseConfigured && supabase) {
    const cfg = SAGARA_TABLES.guru;
    const { data, error } = await supabase
      .from(cfg.table)
      .select(
        `${cfg.columns.id}, ${cfg.columns.nama}, ${cfg.columns.nip}, ${cfg.columns.jabatan}, ${cfg.columns.role}`
      )
      .neq(cfg.columns.role, 'siswa');
    if (error) {
      throw new Error(`Gagal membaca data guru SAGARA: ${error.message}`);
    }
    return (data ?? [])
      .filter((item) => {
        const row = item as unknown as Record<string, unknown>;
        const role = String(row[cfg.columns.role] ?? '').trim().toLowerCase();
        return role !== 'superadmin' && role !== 'admin' && role !== 'siswa';
      })
      .map((item) => {
        const row = item as unknown as Record<string, unknown>;
        return {
          id: String(row[cfg.columns.id]),
          nama: String(row[cfg.columns.nama] ?? ''),
          nip: String(row[cfg.columns.nip] ?? '-') || '-',
          jabatan: row[cfg.columns.jabatan] ? String(row[cfg.columns.jabatan]) : undefined,
        };
      })
      .sort((a, b) => a.nama.localeCompare(b.nama, 'id'));
  }
  const store = await getFallbackStore();
  return store.teachers;
}

export async function fetchAllStudents(): Promise<Student[]> {
  if (isSupabaseConfigured && supabase) {
    const sCfg = SAGARA_TABLES.siswa;
    const { data, error } = await supabase
      .from(sCfg.table)
      .select(
        `${sCfg.columns.id}, ${sCfg.columns.nama}, ${sCfg.columns.kelas}, ${sCfg.columns.classId}, ${sCfg.columns.nis}`
      );
    if (error) {
      throw new Error(`Gagal membaca seluruh data siswa SAGARA: ${error.message}`);
    }
    return (data ?? [])
      .map((item) => {
        const row = item as unknown as Record<string, unknown>;
        const rombel = String(row[sCfg.columns.kelas] ?? '').trim();
        const classId = String(row[sCfg.columns.classId] ?? '').trim();
        return {
          id: String(row[sCfg.columns.id]),
          nama: String(row[sCfg.columns.nama] ?? ''),
          kelas: rombel || classId || '-',
          nis: row[sCfg.columns.nis] ? String(row[sCfg.columns.nis]) : undefined,
        };
      })
      .sort((a, b) => compareKelas(a.kelas, b.kelas) || a.nama.localeCompare(b.nama, 'id'));
  }

  const store = await getFallbackStore();
  return [...store.students].sort(
    (a, b) => compareKelas(a.kelas, b.kelas) || a.nama.localeCompare(b.nama, 'id')
  );
}

export async function fetchStudentsByEkstra(
  user: MantraProfile,
  ekstraId: string,
  assignedClassesOverride?: string[]
): Promise<Student[]> {
  assertEkstraAccess(user, ekstraId);

  const activeClasses =
    assignedClassesOverride !== undefined
      ? assignedClassesOverride
      : user.role === UserRole.PEMBINA
        ? getAssignedClassesForCoach(user, ekstraId)
        : [];

  if (isSupabaseConfigured && supabase) {
    const sCfg = SAGARA_TABLES.siswa;
    let siswaIds: string[] = [];

    if (ekstraId.startsWith('prog-') || !isUuid(ekstraId)) {
      const { data: progRow, error: pErr } = await supabase
        .from(MANTRA_TABLES.programKhusus)
        .select('siswa_ids')
        .eq('id', ekstraId)
        .maybeSingle();
      if (pErr) {
        throw new Error(`Gagal membaca anggota Program Khusus: ${pErr.message}`);
      }
      const rawIds = (progRow as { siswa_ids?: unknown } | null)?.siswa_ids;
      siswaIds = Array.isArray(rawIds) ? rawIds.map((id) => String(id)).filter(Boolean) : [];
    } else {
      const eCfg = SAGARA_TABLES.ekstrakurikuler;
      const { data: ekstraRow, error: eErr } = await supabase
        .from(eCfg.table)
        .select(eCfg.columns.members)
        .eq(eCfg.columns.id, ekstraId)
        .maybeSingle();

      if (eErr) {
        throw new Error(`Gagal membaca anggota ekstrakurikuler: ${eErr.message}`);
      }

      const rawMembers = (ekstraRow as Record<string, unknown> | null)?.[eCfg.columns.members];
      siswaIds = Array.isArray(rawMembers)
        ? rawMembers.map((id) => String(id)).filter(Boolean)
        : [];
    }

    const validSiswaIds = siswaIds.filter((id) => isUuid(id));
    if (validSiswaIds.length === 0) return [];

    const { data: studentRows, error: sErr } = await supabase
      .from(sCfg.table)
      .select(
        `${sCfg.columns.id}, ${sCfg.columns.nama}, ${sCfg.columns.kelas}, ${sCfg.columns.classId}, ${sCfg.columns.nis}`
      )
      .in(sCfg.columns.id, validSiswaIds);

    if (sErr) {
      throw new Error(`Gagal membaca data siswa SAGARA: ${sErr.message}`);
    }

    return (studentRows ?? [])
      .map((item) => {
        const row = item as unknown as Record<string, unknown>;
        const rombel = String(row[sCfg.columns.kelas] ?? '').trim();
        const classId = String(row[sCfg.columns.classId] ?? '').trim();
        return {
          id: String(row[sCfg.columns.id]),
          nama: String(row[sCfg.columns.nama] ?? ''),
          kelas: rombel || classId || '-',
          nis: row[sCfg.columns.nis] ? String(row[sCfg.columns.nis]) : undefined,
        };
      })
      .filter((s) => studentMatchesAssignedClasses(s.kelas, activeClasses))
      .sort((a, b) => compareKelas(a.kelas, b.kelas) || a.nama.localeCompare(b.nama, 'id'));
  }

  const store = await getFallbackStore();
  const program = store.programs.find((p) => p.id === ekstraId);
  const memberIds = program
    ? program.student_ids ?? []
    : store.members.filter((m) => m.ekstra_id === ekstraId).map((m) => m.siswa_id);
  return store.students
    .filter(
      (s) => memberIds.includes(s.id) && studentMatchesAssignedClasses(s.kelas, activeClasses)
    )
    .sort((a, b) => compareKelas(a.kelas, b.kelas) || a.nama.localeCompare(b.nama, 'id'));
}

export async function fetchAllMembersCount(): Promise<number> {
  if (isSupabaseConfigured && supabase) {
    const eCfg = SAGARA_TABLES.ekstrakurikuler;
    const { data: ekstraRows, error } = await supabase
      .from(eCfg.table)
      .select(eCfg.columns.members);
    let total = 0;
    if (!error && ekstraRows) {
      for (const row of ekstraRows) {
        const raw = (row as unknown as Record<string, unknown>)[eCfg.columns.members];
        if (Array.isArray(raw)) total += raw.length;
      }
    }
    try {
      const { data: progRows } = await supabase
        .from(MANTRA_TABLES.programKhusus)
        .select('siswa_ids');
      if (progRows) {
        for (const row of progRows) {
          const raw = (row as { siswa_ids?: unknown }).siswa_ids;
          if (Array.isArray(raw)) total += raw.length;
        }
      }
    } catch {
      // ignore if table empty/missing
    }
    return total;
  }
  const store = await getFallbackStore();
  const progCount = (store.programs ?? []).reduce(
    (sum, p) => sum + (p.student_ids?.length ?? 0),
    0
  );
  return store.members.length + progCount;
}

/**
 * Menghitung jumlah siswa yang relevan untuk pengguna aktif:
 * - Admin & Kepala Sekolah: seluruh anggota ekstrakurikuler & Program Khusus.
 * - Pembina / Pelatih: hanya siswa dari kegiatan & cakupan kelas yang diampu.
 */
export async function fetchMembersCountForUser(
  user: MantraProfile,
  assignedEkstras: Extracurricular[]
): Promise<number> {
  if (user.role === UserRole.ADMIN || user.role === UserRole.KEPALA_SEKOLAH) {
    return fetchAllMembersCount();
  }
  if (assignedEkstras.length === 0) return 0;

  const counts = await Promise.all(
    assignedEkstras.map(async (ekstra) => {
      const assignedClasses = getAssignedClassesForCoach(user, ekstra.id);
      if (assignedClasses.length === 0) {
        const ids = ekstra.student_ids ?? [];
        return isSupabaseConfigured && supabase ? ids.filter((id) => isUuid(id)).length : ids.length;
      }
      const students = await fetchStudentsByEkstra(user, ekstra.id, assignedClasses);
      return students.length;
    })
  );

  return counts.reduce((sum: number, n: number) => sum + n, 0);
}

export async function fetchHolidays(bulanTahun?: string): Promise<SchoolHoliday[]> {
  if (isSupabaseConfigured && supabase) {
    try {
      const cfg = SAGARA_TABLES.hariLibur;
      let query = supabase
        .from(cfg.table)
        .select(
          `${cfg.columns.id}, ${cfg.columns.tanggal}, ${cfg.columns.keterangan}, ${cfg.columns.jenis}, ${cfg.columns.classId}`
        )
        .order(cfg.columns.tanggal, { ascending: true });

      if (bulanTahun && /^\d{4}-\d{2}$/.test(bulanTahun)) {
        const [yStr, mStr] = bulanTahun.split('-');
        const lastDay = new Date(Number(yStr), Number(mStr), 0).getDate();
        query = query
          .gte(cfg.columns.tanggal, `${bulanTahun}-01`)
          .lte(cfg.columns.tanggal, `${bulanTahun}-${String(lastDay).padStart(2, '0')}`);
      }

      const { data, error } = await query;
      if (error) {
        return [];
      }
      return (data ?? [])
        .filter((item) => {
          const row = item as unknown as Record<string, unknown>;
          const cid = String(row[cfg.columns.classId] ?? '').trim();
          return !cid || cid === '__SCHOOL_WIDE__' || cid.toLowerCase() === 'all';
        })
        .map((item) => {
          const row = item as unknown as Record<string, unknown>;
          const rawDate = String(row[cfg.columns.tanggal] ?? '').slice(0, 10);
          return {
            id: String(row[cfg.columns.id] ?? rawDate),
            tanggal: rawDate,
            keterangan: String(row[cfg.columns.keterangan] ?? 'Hari Libur').trim() || 'Hari Libur',
            jenis: row[cfg.columns.jenis] ? String(row[cfg.columns.jenis]) : undefined,
          };
        })
        .filter((h) => /^\d{4}-\d{2}-\d{2}$/.test(h.tanggal));
    } catch {
      return [];
    }
  }

  return SAMPLE_HOLIDAYS.filter((h) =>
    bulanTahun ? h.tanggal.startsWith(`${bulanTahun}-`) : true
  );
}

// ============================================================================
// OPERASIONAL: mantra_profil_ttd
// ============================================================================

export async function fetchProfiles(): Promise<MantraProfile[]> {
  if (isSupabaseConfigured && supabase) {
    const cfg = SAGARA_TABLES.guru;
    const [{ data, error }, { data: sagaraUsers }] = await Promise.all([
      supabase
        .from(MANTRA_TABLES.profilTtd)
        .select('*')
        .order('role', { ascending: true })
        .order('nama', { ascending: true }),
      supabase
        .from(cfg.table)
        .select(
          `${cfg.columns.id}, ${cfg.columns.username}, ${cfg.columns.nama}, ${cfg.columns.nip}, ${cfg.columns.jabatan}, ${cfg.columns.role}`
        )
        .neq(cfg.columns.role, 'siswa'),
    ]);

    if (error) {
      throw new Error(`Gagal membaca daftar profil MANTRA: ${error.message}`);
    }

    const mantraProfiles = (data ?? []) as MantraProfile[];
    const byUserId = new Map(mantraProfiles.map((p) => [p.user_id, p]));
    const byUsername = new Map(mantraProfiles.map((p) => [p.username.toLowerCase(), p]));
    const mergedMap = new Map<string, MantraProfile>(mantraProfiles.map((p) => [p.id, p]));

    for (const item of sagaraUsers ?? []) {
      const row = item as unknown as Record<string, unknown>;
      const privilegedRole = resolveSagaraPrivilegedRole(
        row[cfg.columns.role],
        row[cfg.columns.jabatan]
      );
      if (!privilegedRole) continue;

      const uid = String(row[cfg.columns.id]);
      const uname = String(row[cfg.columns.username] ?? uid).trim().toLowerCase();
      const existing = byUserId.get(uid) ?? byUsername.get(uname) ?? null;
      const synced = mapSagaraUserToProfile(row, privilegedRole, existing);
      mergedMap.set(synced.id, synced);
    }

    return Array.from(mergedMap.values()).sort(
      (a, b) => a.role.localeCompare(b.role) || a.nama.localeCompare(b.nama, 'id')
    );
  }
  const store = await getFallbackStore();
  return store.profiles;
}

export async function saveProfile(
  actor: MantraProfile,
  payload: Omit<MantraProfile, 'id' | 'updated_at'> & { id?: string }
): Promise<MantraProfile> {
  if (actor.role !== UserRole.ADMIN && actor.user_id !== payload.user_id) {
    throw new Error('Akses ditolak: Anda hanya dapat memperbarui profil milik sendiri.');
  }

  const isSelfNonAdmin = actor.role !== UserRole.ADMIN;
  const now = new Date().toISOString();
  const cleanPayload = {
    ...payload,
    role: isSelfNonAdmin ? actor.role : payload.role,
    ekstra_ids: isSelfNonAdmin ? actor.ekstra_ids : payload.ekstra_ids,
    ekstra_kelas_map: isSelfNonAdmin
      ? (actor.ekstra_kelas_map ?? {})
      : (payload.ekstra_kelas_map ?? {}),
    is_active: isSelfNonAdmin ? actor.is_active : payload.is_active,
    nip: payload.nip.trim() || '-',
    jabatan:
      payload.jabatan.trim() ||
      (payload.role === UserRole.KEPALA_SEKOLAH
        ? 'Kepala Sekolah'
        : payload.role === UserRole.ADMIN
          ? 'Operator / Administrator Sistem'
          : 'Pembina Ekstrakurikuler'),
    username: payload.username.trim().toLowerCase(),
    updated_at: now,
  };

  if (isSupabaseConfigured && supabase) {
    const { id, ...fields } = cleanPayload;
    const isSyntheticSagaraId = Boolean(id && id.startsWith('sagara-'));

    if (id && !isSyntheticSagaraId) {
      const { data, error } = await supabase
        .from(MANTRA_TABLES.profilTtd)
        .update(fields)
        .eq('id', id)
        .select('*')
        .single();
      if (error) {
        if (error.message.includes('mantra_profil_ttd_role_check')) {
          throw new Error(
            'Constraint peran di Supabase belum diperbarui. Silakan jalankan migrasi ALTER TABLE mantra_profil_ttd di SQL Editor Supabase.'
          );
        }
        if (error.message.includes('mantra_profil_ttd_username_key')) {
          throw new Error(`Username "${cleanPayload.username}" sudah digunakan oleh akun lain.`);
        }
        throw new Error(`Gagal menyimpan profil: ${error.message}`);
      }
      return data as MantraProfile;
    } else {
      const safeFields = {
        ...fields,
        password_hash:
          fields.password_hash || (await hashPassword(`sagara-sync-${fields.user_id}`)),
      };
      const { data, error } = await supabase
        .from(MANTRA_TABLES.profilTtd)
        .upsert(safeFields, { onConflict: 'user_id' })
        .select('*')
        .single();
      if (error) {
        if (error.message.includes('mantra_profil_ttd_role_check')) {
          throw new Error(
            'Constraint peran di Supabase belum diperbarui. Silakan jalankan migrasi ALTER TABLE mantra_profil_ttd di SQL Editor Supabase.'
          );
        }
        if (error.message.includes('mantra_profil_ttd_username_key')) {
          throw new Error(`Username "${cleanPayload.username}" sudah digunakan oleh akun lain.`);
        }
        throw new Error(`Gagal menyimpan akun pengguna: ${error.message}`);
      }
      return data as MantraProfile;
    }
  }

  const store = await getFallbackStore();
  // Cek duplikasi username
  const conflict = store.profiles.find(
    (p) => p.username.toLowerCase() === cleanPayload.username && p.id !== cleanPayload.id
  );
  if (conflict) {
    throw new Error(`Username "${cleanPayload.username}" sudah digunakan oleh akun lain.`);
  }

  let saved: MantraProfile;
  if (cleanPayload.id) {
    saved = {
      ...(store.profiles.find((p) => p.id === cleanPayload.id) ?? cleanPayload),
      ...cleanPayload,
      id: cleanPayload.id,
    } as MantraProfile;
    persistFallbackStore({
      ...store,
      profiles: store.profiles.map((p) => (p.id === saved.id ? saved : p)),
    });
  } else {
    saved = {
      ...cleanPayload,
      id: `prof-${Date.now()}`,
    } as MantraProfile;
    persistFallbackStore({
      ...store,
      profiles: [...store.profiles, saved],
    });
  }
  return saved;
}

// ============================================================================
// OPERASIONAL: mantra_absen_pembina (Isolasi Ketat Pembina)
// ============================================================================

export async function fetchCoachAttendance(
  user: MantraProfile,
  ekstraId: string,
  bulanTahun: string,
  pembinaId?: string
): Promise<CoachAttendance[]> {
  assertEkstraAccess(user, ekstraId);
  const targetPembinaId = pembinaId || undefined;

  if (isSupabaseConfigured && supabase) {
    let query = supabase
      .from(MANTRA_TABLES.absenPembina)
      .select('*')
      .eq('ekstra_id', ekstraId)
      .eq('bulan_tahun', bulanTahun);

    if (user.role === UserRole.PEMBINA) {
      query = query.in('ekstra_id', user.ekstra_ids);
      if (targetPembinaId) {
        query = query.eq('pembina_id', targetPembinaId);
      }
    } else if (targetPembinaId) {
      query = query.eq('pembina_id', targetPembinaId);
    }

    const { data, error } = await query;
    if (error) {
      throw new Error(`Gagal membaca absen pembina: ${error.message}`);
    }
    return (data ?? []) as CoachAttendance[];
  }

  const store = await getFallbackStore();
  return store.coachAttendance.filter((row) => {
    if (row.ekstra_id !== ekstraId || row.bulan_tahun !== bulanTahun) return false;
    if (targetPembinaId && row.pembina_id !== targetPembinaId) return false;
    return true;
  });
}

export async function upsertCoachAttendanceBatch(
  user: MantraProfile,
  rows: Array<{
    ekstra_id: string;
    pembina_id: string;
    tanggal: string;
    bulan_tahun: string;
    status_hadir: boolean;
  }>
): Promise<CoachAttendance[]> {
  assertCanWriteOperational(user);
  for (const row of rows) {
    assertEkstraAccess(user, row.ekstra_id);
    if (user.role === UserRole.PEMBINA && row.pembina_id !== user.user_id) {
      throw new Error('Pembina hanya dapat mengisi daftar hadir milik sendiri.');
    }
  }
  if (rows.length === 0) return [];

  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase
      .from(MANTRA_TABLES.absenPembina)
      .upsert(rows, { onConflict: 'ekstra_id,pembina_id,tanggal' })
      .select('*');
    if (error) {
      throw new Error(`Gagal menyimpan absen pembina: ${error.message}`);
    }
    return (data ?? []) as CoachAttendance[];
  }

  const store = await getFallbackStore();
  const nextList = [...store.coachAttendance];
  const now = new Date().toISOString();

  rows.forEach((incoming) => {
    const existingIdx = nextList.findIndex(
      (r) =>
        r.ekstra_id === incoming.ekstra_id &&
        r.pembina_id === incoming.pembina_id &&
        r.tanggal === incoming.tanggal
    );
    if (existingIdx >= 0) {
      nextList[existingIdx] = {
        ...nextList[existingIdx],
        status_hadir: incoming.status_hadir,
      };
    } else {
      nextList.push({
        id: `ca-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        ...incoming,
        created_at: now,
      });
    }
  });

  persistFallbackStore({ ...store, coachAttendance: nextList });
  return nextList.filter(
    (r) => r.ekstra_id === rows[0].ekstra_id && r.bulan_tahun === rows[0].bulan_tahun
  );
}

// ============================================================================
// OPERASIONAL: mantra_absen_siswa (Isolasi Ketat Pembina)
// ============================================================================

export async function fetchStudentAttendance(
  user: MantraProfile,
  ekstraId: string,
  bulanTahun: string
): Promise<StudentAttendance[]> {
  assertEkstraAccess(user, ekstraId);

  if (isSupabaseConfigured && supabase) {
    let query = supabase
      .from(MANTRA_TABLES.absenSiswa)
      .select('*')
      .eq('ekstra_id', ekstraId)
      .eq('bulan_tahun', bulanTahun);

    if (user.role === UserRole.PEMBINA) {
      query = query.in('ekstra_id', user.ekstra_ids);
    }

    const { data, error } = await query;
    if (error) {
      throw new Error(`Gagal membaca absen siswa: ${error.message}`);
    }
    return (data ?? []) as StudentAttendance[];
  }

  const store = await getFallbackStore();
  return store.studentAttendance.filter(
    (row) => row.ekstra_id === ekstraId && row.bulan_tahun === bulanTahun
  );
}

export async function upsertStudentAttendanceBatch(
  user: MantraProfile,
  rows: Array<{
    ekstra_id: string;
    siswa_id: string;
    nama_siswa: string;
    kelas: string;
    tanggal: string;
    bulan_tahun: string;
    status: AttendanceStatus;
  }>
): Promise<StudentAttendance[]> {
  assertCanWriteOperational(user);
  for (const row of rows) {
    assertEkstraAccess(user, row.ekstra_id);
  }
  if (rows.length === 0) return [];

  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase
      .from(MANTRA_TABLES.absenSiswa)
      .upsert(rows, { onConflict: 'ekstra_id,siswa_id,tanggal' })
      .select('*');
    if (error) {
      throw new Error(`Gagal menyimpan absen siswa: ${error.message}`);
    }
    return (data ?? []) as StudentAttendance[];
  }

  const store = await getFallbackStore();
  const nextList = [...store.studentAttendance];
  const now = new Date().toISOString();

  rows.forEach((incoming) => {
    const existingIdx = nextList.findIndex(
      (r) =>
        r.ekstra_id === incoming.ekstra_id &&
        r.siswa_id === incoming.siswa_id &&
        r.tanggal === incoming.tanggal
    );
    if (existingIdx >= 0) {
      nextList[existingIdx] = {
        ...nextList[existingIdx],
        ...incoming,
      };
    } else {
      nextList.push({
        id: `sa-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        ...incoming,
        created_at: now,
      });
    }
  });

  persistFallbackStore({ ...store, studentAttendance: nextList });
  return nextList.filter(
    (r) => r.ekstra_id === rows[0].ekstra_id && r.bulan_tahun === rows[0].bulan_tahun
  );
}

// ============================================================================
// OPERASIONAL: mantra_jurnal (Isolasi Ketat Pembina)
// ============================================================================

export async function fetchJournals(
  user: MantraProfile,
  bulanTahun: string | string[],
  ekstraId?: string,
  pembinaId?: string,
  options?: { allowSharedEkstra?: boolean; pembinaIds?: string[] }
): Promise<JournalEntry[]> {
  const allowedIds = getAllowedEkstraIds(user);
  if (ekstraId) assertEkstraAccess(user, ekstraId);
  if (allowedIds !== null && allowedIds.length === 0) return [];

  const bulanList = Array.isArray(bulanTahun) ? bulanTahun.filter(Boolean) : [bulanTahun];
  if (bulanList.length === 0) return [];

  const allowShared = Boolean(options?.allowSharedEkstra && ekstraId);
  const filterPembinaIds =
    options?.pembinaIds && options.pembinaIds.length > 0 ? options.pembinaIds : undefined;
  const targetPembinaId =
    user.role === UserRole.PEMBINA && !allowShared
      ? user.user_id
      : filterPembinaIds
        ? undefined
        : pembinaId || undefined;

  if (isSupabaseConfigured && supabase) {
    let query = supabase
      .from(MANTRA_TABLES.jurnal)
      .select('*')
      .order('tanggal', { ascending: true });

    if (bulanList.length === 1) {
      query = query.eq('bulan_tahun', bulanList[0]);
    } else {
      query = query.in('bulan_tahun', bulanList);
    }

    if (ekstraId) {
      query = query.eq('ekstra_id', ekstraId);
    } else if (allowedIds !== null) {
      query = query.in('ekstra_id', allowedIds);
    }

    if (filterPembinaIds) {
      query = query.in('pembina_id', filterPembinaIds);
    } else if (targetPembinaId) {
      query = query.eq('pembina_id', targetPembinaId);
    }

    const { data, error } = await query;
    if (error) {
      throw new Error(`Gagal membaca jurnal ekstrakurikuler: ${error.message}`);
    }
    return (data ?? []) as JournalEntry[];
  }

  const store = await getFallbackStore();
  const bulanSet = new Set(bulanList);
  const pembinaIdSet = filterPembinaIds ? new Set(filterPembinaIds) : null;
  return store.journals
    .filter((j) => {
      if (!bulanSet.has(j.bulan_tahun)) return false;
      if (ekstraId && j.ekstra_id !== ekstraId) return false;
      if (!ekstraId && allowedIds !== null && !allowedIds.includes(j.ekstra_id)) return false;
      if (pembinaIdSet && !pembinaIdSet.has(j.pembina_id)) return false;
      if (targetPembinaId && j.pembina_id !== targetPembinaId) return false;
      return true;
    })
    .sort((a, b) => a.tanggal.localeCompare(b.tanggal));
}

export async function upsertJournal(
  user: MantraProfile,
  payload: Omit<JournalEntry, 'id' | 'created_at'> & { id?: string }
): Promise<JournalEntry> {
  assertCanWriteOperational(user);
  assertEkstraAccess(user, payload.ekstra_id);
  if (!payload.foto_url || payload.foto_url.trim().startsWith('data:')) {
    throw new Error('Foto dokumentasi wajib diunggah sebagai URL (bukan base64).');
  }

  const safePayload = {
    ...payload,
    pembina_id:
      user.role === UserRole.PEMBINA && !payload.id ? user.user_id : payload.pembina_id,
  };

  const markAttendanceFromJournal = async (entry: JournalEntry) => {
    try {
      const targetPembinaId =
        user.role === UserRole.PEMBINA ? user.user_id : entry.pembina_id;
      await upsertCoachAttendanceBatch(user, [
        {
          ekstra_id: entry.ekstra_id,
          pembina_id: targetPembinaId,
          tanggal: entry.tanggal,
          bulan_tahun: entry.bulan_tahun,
          status_hadir: true,
        },
      ]);
    } catch (err) {
      console.warn('Gagal menyinkronkan absen otomatis dari jurnal:', err);
    }
  };

  if (isSupabaseConfigured && supabase) {
    const { id: existingId, ...fields } = safePayload;
    if (existingId) {
      const { data, error } = await supabase
        .from(MANTRA_TABLES.jurnal)
        .update({
          kelas: fields.kelas,
          bulan_tahun: fields.bulan_tahun,
          pertemuan_ke: fields.pertemuan_ke,
          tanggal: fields.tanggal,
          hari_bulan_label: fields.hari_bulan_label,
          uraian: fields.uraian,
          jumlah_hadir: fields.jumlah_hadir,
          keterangan: fields.keterangan,
          foto_url: fields.foto_url,
          is_tambahan: fields.is_tambahan,
        })
        .eq('id', existingId)
        .eq('ekstra_id', fields.ekstra_id)
        .select('*')
        .maybeSingle();
      if (error) {
        throw new Error(`Gagal memperbarui jurnal kegiatan: ${error.message}`);
      }
      if (data) {
        const saved = data as JournalEntry;
        await markAttendanceFromJournal(saved);
        return saved;
      }
    }

    const insertFields = {
      ...fields,
      pembina_id: user.role === UserRole.PEMBINA ? user.user_id : fields.pembina_id,
    };
    const { data, error } = await supabase
      .from(MANTRA_TABLES.jurnal)
      .upsert(insertFields, { onConflict: 'ekstra_id,pembina_id,tanggal' })
      .select('*')
      .single();
    if (error) {
      throw new Error(`Gagal menyimpan jurnal kegiatan: ${error.message}`);
    }
    const saved = data as JournalEntry;
    await markAttendanceFromJournal(saved);
    return saved;
  }

  const store = await getFallbackStore();
  const existingIdx = store.journals.findIndex((j) =>
    safePayload.id
      ? j.id === safePayload.id
      : j.ekstra_id === safePayload.ekstra_id &&
        j.pembina_id === safePayload.pembina_id &&
        j.tanggal === safePayload.tanggal
  );
  let saved: JournalEntry;
  const nextList = [...store.journals];

  if (existingIdx >= 0) {
    saved = {
      ...nextList[existingIdx],
      ...safePayload,
      id: nextList[existingIdx].id,
      pembina_id: nextList[existingIdx].pembina_id,
    };
    nextList[existingIdx] = saved;
  } else {
    saved = {
      ...safePayload,
      pembina_id: user.role === UserRole.PEMBINA ? user.user_id : safePayload.pembina_id,
      id: `jr-${Date.now()}`,
      created_at: new Date().toISOString(),
    };
    nextList.push(saved);
  }

  persistFallbackStore({ ...store, journals: nextList });
  await markAttendanceFromJournal(saved);
  return saved;
}

// ============================================================================
// PENGATURAN GLOBAL (Tampilkan / Sembunyikan TTD PNG untuk Cetak A4)
// ============================================================================

export async function fetchAppSettings(): Promise<AppSettings> {
  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase
        .from(MANTRA_TABLES.pengaturan)
        .select('*')
        .eq('id', 'global')
        .maybeSingle();
      if (!error && data) {
        const row = data as { show_ttd_png?: boolean; updated_at?: string };
        return {
          show_ttd_png: row.show_ttd_png !== false,
          updated_at: row.updated_at,
        };
      }
    } catch {
      // Fallback ke localStorage bila tabel mantra_pengaturan belum dijalankan
    }
  }

  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppSettings>;
      return {
        show_ttd_png: parsed.show_ttd_png !== false,
        updated_at: parsed.updated_at,
      };
    }
  } catch {
    // abaikan error penyimpanan browser
  }
  return { show_ttd_png: true };
}

export async function saveAppSettings(
  actor: MantraProfile,
  settings: AppSettings
): Promise<AppSettings> {
  if (actor.role !== UserRole.ADMIN) {
    throw new Error('Hanya Admin yang dapat mengubah pengaturan tanda tangan PNG.');
  }

  const nextSettings: AppSettings = {
    show_ttd_png: Boolean(settings.show_ttd_png),
    updated_at: new Date().toISOString(),
  };

  if (isSupabaseConfigured && supabase) {
    try {
      const { error } = await supabase
        .from(MANTRA_TABLES.pengaturan)
        .upsert(
          {
            id: 'global',
            show_ttd_png: nextSettings.show_ttd_png,
            updated_at: nextSettings.updated_at,
          },
          { onConflict: 'id' }
        );
      if (error) {
        throw new Error(error.message);
      }
    } catch {
      // Tetap simpan lokal agar UX tidak macet bila tabel belum dibuat di SQL Editor
    }
  }

  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(nextSettings));
  } catch {
    // abaikan
  }
  return nextSettings;
}
