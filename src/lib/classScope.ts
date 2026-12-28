import { Extracurricular, MantraProfile } from '@/src/types/mantra';

/**
 * Mengembalikan istilah resmi penanggung jawab berdasarkan jenis/nama kegiatan:
 * - Program Khusus -> "Pembina"
 * - Ekstrakurikuler Bahasa Inggris -> "Pembina"
 * - Ekstrakurikuler lainnya -> "Pelatih"
 */
export function getCoachRoleTitle(
  jenis?: Extracurricular['jenis'] | null,
  namaEkstra?: string | null
): 'Pembina' | 'Pelatih' {
  if (jenis === 'program_khusus') return 'Pembina';
  if (namaEkstra && /bahasa\s+inggris/i.test(namaEkstra)) return 'Pembina';
  return 'Pelatih';
}

/**
 * Mengambil daftar kelas yang diampu seorang pembina/pelatih pada suatu kegiatan.
 * Mengembalikan array kosong `[]` apabila mengampu seluruh kelas.
 */
export function getAssignedClassesForCoach(
  profile: MantraProfile | null | undefined,
  ekstraId: string
): string[] {
  if (!profile || !ekstraId) return [];
  const raw = profile.ekstra_kelas_map?.[ekstraId];
  if (!Array.isArray(raw)) return [];
  return raw.map((k) => k.trim()).filter(Boolean);
}

/**
 * Memecah string input kelas dipisahkan koma (misal: "X-A, X-B" atau "X")
 * menjadi array bersih tanpa duplikat.
 */
export function parseClassScopeInput(raw: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  raw
    .split(/[,;&]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .forEach((part) => {
      const key = part.toUpperCase();
      if (!seen.has(key)) {
        seen.add(key);
        result.push(part);
      }
    });
  return result;
}

/**
 * Mengecek apakah kelas seorang siswa (`"X-A"`, `"XI-B"`, dll.) cocok dengan
 * daftar kelas yang diampu pembina (`["X"]`, `["X-A", "X-B"]`, dll.).
 *
 * Aturan prefix pintar: `"X"` cocok dengan `"X"`, `"X-A"`, `"X IPA 1"`,
 * tetapi TIDAK cocok dengan `"XI"`, `"XI-A"`, atau `"XII"`.
 */
export function studentMatchesAssignedClasses(
  studentKelas: string,
  assignedClasses: string[]
): boolean {
  if (!assignedClasses || assignedClasses.length === 0) return true;
  const stuNorm = (studentKelas || '').trim().toUpperCase();
  if (!stuNorm) return false;

  return assignedClasses.some((target) => {
    const tNorm = target.trim().toUpperCase();
    if (!tNorm) return false;
    if (stuNorm === tNorm) return true;
    // Cocokkan prefix tingkat apabila diikuti pemisah '-', spasi, '/', atau '.'
    if (stuNorm.startsWith(tNorm)) {
      const nextChar = stuNorm.charAt(tNorm.length);
      return nextChar === '-' || nextChar === ' ' || nextChar === '/' || nextChar === '.';
    }
    return false;
  });
}

/**
 * Format label kelas yang ditampilkan pada header UI, pratinjau A4, dan nama file PDF.
 */
export function formatKelasScopeLabel(
  assignedClasses: string[],
  fallbackEkstraKelas?: string
): string {
  if (assignedClasses && assignedClasses.length > 0) {
    return assignedClasses.join(' & ');
  }
  return fallbackEkstraKelas || '-';
}

/**
 * Menghasilkan label ringkas ekstrakurikuler + kelas untuk dropdown/tabel Admin.
 */
export function getCoachEkstraDisplayLabel(
  profile: MantraProfile,
  ekstra: Extracurricular
): string {
  const classes = getAssignedClassesForCoach(profile, ekstra.id);
  if (classes.length > 0) {
    return `${ekstra.nama_ekstra} (Kelas ${classes.join(', ')})`;
  }
  return `${ekstra.nama_ekstra} (Semua Kelas)`;
}

/**
 * Kunci normalisasi cakupan kelas seorang pembina pada suatu ekstra/program.
 * Kelas kosong dianggap '__ALL__' (Semua Kelas).
 */
export function getCoachClassScopeKey(
  profile: MantraProfile,
  ekstraId: string
): string {
  const classes = getAssignedClassesForCoach(profile, ekstraId);
  if (classes.length === 0) return '__ALL__';
  return classes
    .map((c) => c.trim().toUpperCase())
    .sort((a, b) => a.localeCompare(b, 'id', { numeric: true }))
    .join('|');
}

function normalizeClassSetKey(classes: string[]): string {
  return classes
    .map((c) => c.trim().replace(/^(kelas|kls)\s+/i, '').toUpperCase())
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, 'id', { numeric: true }))
    .join('|');
}

/**
 * Memformat daftar pembina suatu ekstra/program.
 * Bila ada beberapa pembina yang mengampu kelas yang sama, kelompok tersebut
 * ditulis sebagai "Pembina 1/Pembina 2" (untuk Program Khusus) atau
 * "[Nama]/[Nama]" (untuk Ekstrakurikuler).
 * Jika `parentKelas` diberikan dan cakupan kelas sama persis dengan induk,
 * keterangan kelas tidak diulang agar tampilan tetap bersih.
 */
export function formatAssignedCoachesSummary(
  coaches: MantraProfile[],
  ekstraId: string,
  options?: {
    includeClass?: boolean;
    roleTitle?: 'Pembina' | 'Pelatih';
    parentKelas?: string;
  }
): string {
  if (coaches.length === 0) return '';
  const includeClass = options?.includeClass ?? true;
  const roleTitle = options?.roleTitle ?? 'Pembina';
  const parentKey =
    options?.parentKelas && options.parentKelas !== 'Semua' && options.parentKelas !== '-'
      ? normalizeClassSetKey(parseClassScopeInput(options.parentKelas))
      : '';

  const groups: Array<{
    key: string;
    classes: string[];
    indices: number[];
    coaches: MantraProfile[];
  }> = [];
  const groupByKey = new Map<string, (typeof groups)[number]>();

  coaches.forEach((coach, idx) => {
    const key = getCoachClassScopeKey(coach, ekstraId);
    const existing = groupByKey.get(key);
    if (existing) {
      existing.indices.push(idx + 1);
      existing.coaches.push(coach);
    } else {
      const next = {
        key,
        classes: getAssignedClassesForCoach(coach, ekstraId),
        indices: [idx + 1],
        coaches: [coach],
      };
      groupByKey.set(key, next);
      groups.push(next);
    }
  });

  return groups
    .map((group) => {
      const groupKey = normalizeClassSetKey(group.classes);
      const shouldShowClass =
        includeClass &&
        group.classes.length > 0 &&
        (!parentKey || groupKey !== parentKey);

      if (group.coaches.length > 1) {
        const label =
          roleTitle === 'Pelatih'
            ? group.coaches.map((c) => c.nama).join('/')
            : group.indices.map((n) => `${roleTitle} ${n}`).join('/');
        if (shouldShowClass) {
          return `${label} (${group.classes.join(', ')})`;
        }
        return label;
      }
      const single = group.coaches[0];
      if (shouldShowClass) {
        return `${single.nama} (${group.classes.join(', ')})`;
      }
      return single.nama;
    })
    .join(' · ');
}

/**
 * Label singkat untuk pembina aktif pada konteks suatu ekstra/program.
 * Jika berbagi kelas yang sama dengan pembina lain, tulis "Pembina 1/Pembina 2".
 */
export function formatActiveCoachLabel(
  activeCoach: MantraProfile | null | undefined,
  allCoaches: MantraProfile[],
  ekstraId: string,
  roleTitle: 'Pembina' | 'Pelatih' = 'Pembina'
): string {
  if (!activeCoach) return '';
  if (allCoaches.length > 1) {
    const activeKey = getCoachClassScopeKey(activeCoach, ekstraId);
    const sharedIndices: number[] = [];
    const sharedCoaches: MantraProfile[] = [];
    allCoaches.forEach((c, idx) => {
      if (getCoachClassScopeKey(c, ekstraId) === activeKey) {
        sharedIndices.push(idx + 1);
        sharedCoaches.push(c);
      }
    });
    if (sharedIndices.length > 1) {
      return roleTitle === 'Pelatih'
        ? sharedCoaches.map((c) => c.nama).join('/')
        : sharedIndices.map((n) => `${roleTitle} ${n}`).join('/');
    }
  }
  return activeCoach.nama;
}

/**
 * Mengembalikan seluruh pembina/pelatih pada suatu ekstra/program yang
 * mengampu cakupan kelas yang sama dengan `activeCoach`.
 */
export function getSharedClassCoaches(
  activeCoach: MantraProfile | null | undefined,
  allCoaches: MantraProfile[],
  ekstraId: string
): MantraProfile[] {
  if (!activeCoach) return [];
  const activeKey = getCoachClassScopeKey(activeCoach, ekstraId);
  const matched = allCoaches.filter(
    (c) => getCoachClassScopeKey(c, ekstraId) === activeKey
  );
  return matched.length > 0 ? matched : [activeCoach];
}

export interface CoachClassGroup {
  value: string; // representative coach user_id
  label: string;
  classText: string;
  memberUserIds: string[];
  coaches: MantraProfile[];
  indices: number[]; // 1-based coach indices
}

/**
 * Mengelompokkan pembina/pelatih berdasarkan cakupan kelas yang sama.
 * Jika 2+ akun mengampu kelas yang sama, digabung menjadi 1 opsi:
 * "Pelatih 1/Pelatih 2 — Kelas [...]" atau "Pembina 1/Pembina 2 — Kelas [...]".
 */
export function groupCoachesByClassScope(
  coaches: MantraProfile[],
  ekstraId: string,
  roleTitle: 'Pembina' | 'Pelatih' = 'Pembina'
): CoachClassGroup[] {
  const groups: CoachClassGroup[] = [];
  const byKey = new Map<string, CoachClassGroup>();

  coaches.forEach((coach, idx) => {
    const key = getCoachClassScopeKey(coach, ekstraId);
    const existing = byKey.get(key);
    if (existing) {
      existing.memberUserIds.push(coach.user_id);
      existing.coaches.push(coach);
      existing.indices.push(idx + 1);
      const groupLabel =
        roleTitle === 'Pelatih'
          ? existing.coaches.map((c) => c.nama).join('/')
          : existing.indices.map((n) => `${roleTitle} ${n}`).join('/');
      existing.label = `${groupLabel} — ${existing.classText}`;
    } else {
      const classes = getAssignedClassesForCoach(coach, ekstraId);
      const classText = classes.length > 0 ? `Kelas ${classes.join(', ')}` : 'Semua Kelas';
      const next: CoachClassGroup = {
        value: coach.user_id,
        label: `${coach.nama} — ${classText}`,
        classText,
        memberUserIds: [coach.user_id],
        coaches: [coach],
        indices: [idx + 1],
      };
      byKey.set(key, next);
      groups.push(next);
    }
  });

  return groups;
}

/**
 * Label opsi dropdown pemilih pembina pada toolbar.
 * Bila beberapa pembina mengampu kelas yang sama, tampilkan sebagai "Pembina 1" / "Pembina 2".
 */
export function getCoachSwitcherOptionLabel(
  coach: MantraProfile,
  coachIdx: number,
  allCoaches: MantraProfile[],
  ekstraId: string,
  roleTitle: 'Pembina' | 'Pelatih' = 'Pembina'
): string {
  const classes = getAssignedClassesForCoach(coach, ekstraId);
  const classText = classes.length > 0 ? `Kelas ${classes.join(', ')}` : 'Semua Kelas';
  const myKey = getCoachClassScopeKey(coach, ekstraId);
  const sharesSameClass = allCoaches.some(
    (other, otherIdx) =>
      otherIdx !== coachIdx && getCoachClassScopeKey(other, ekstraId) === myKey
  );
  if (sharesSameClass && roleTitle !== 'Pelatih') {
    return `${roleTitle} ${coachIdx + 1} — ${classText}`;
  }
  return `${coach.nama} — ${classText}`;
}
