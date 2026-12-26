import { Extracurricular, MantraProfile } from '@/src/types/mantra';

/**
 * Mengambil daftar kelas yang diampu seorang pembina pada suatu ekstrakurikuler.
 * Mengembalikan array kosong `[]` apabila pembina mengampu seluruh kelas.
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
