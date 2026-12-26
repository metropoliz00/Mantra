import {
  AppView,
  Extracurricular,
  JournalEntry,
  MantraProfile,
  SchoolHoliday,
  SchoolProfile,
  Teacher,
} from '@/src/types/mantra';

export const IDLE_TIMEOUT_MS = 5 * 60 * 1000; // 5 menit
export const SESSION_STORAGE_KEY = 'mantra_session_v1';
export const LAST_ACTIVITY_STORAGE_KEY = 'mantra_last_activity_v1';
export const WORKSPACE_CACHE_KEY = 'mantra_workspace_cache_v1';
export const VIEW_CACHE_PREFIX = 'mantra_view_cache_v1:';
export const LOGIN_PATH = '/login';

export const VIEW_TO_PATH: Record<AppView, string> = {
  dashboard: '/dashboard',
  'absen-pembina': '/absen-pembina',
  'absen-siswa': '/absen-siswa',
  jurnal: '/jurnal',
  'program-khusus': '/program-khusus',
  'manajemen-pembina': '/manajemen-pembina',
  'pengaturan-cetak': '/pengaturan-cetak',
  'ttd-kepsek': '/ttd-kepsek',
  'profil-pembina': '/profil-pembina',
};

const PATH_TO_VIEW: Record<string, AppView> = Object.entries(VIEW_TO_PATH).reduce(
  (acc, [view, path]) => {
    acc[path] = view as AppView;
    return acc;
  },
  {} as Record<string, AppView>
);

export function normalizePathname(pathname: string): string {
  const clean = pathname.trim().toLowerCase().replace(/\/+$/, '');
  return clean || '/';
}

export function getPathForView(view: AppView): string {
  return VIEW_TO_PATH[view] ?? VIEW_TO_PATH.dashboard;
}

export function parseViewFromPathname(pathname: string): AppView | null {
  const normalized = normalizePathname(pathname);
  return PATH_TO_VIEW[normalized] ?? null;
}

export interface StoredSession {
  user: MantraProfile;
  selectedEkstraId?: string;
  bulanTahun?: string;
}

function safeReadNumber(key: string): number | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const num = Number(raw);
    return Number.isFinite(num) && num > 0 ? num : null;
  } catch {
    return null;
  }
}

export function getLastActivity(): number {
  return safeReadNumber(LAST_ACTIVITY_STORAGE_KEY) ?? 0;
}

export function touchLastActivity(timestamp = Date.now()): void {
  try {
    localStorage.setItem(LAST_ACTIVITY_STORAGE_KEY, String(timestamp));
  } catch {
    // Abaikan jika penyimpanan browser tidak tersedia
  }
}

export function saveSession(
  user: MantraProfile,
  workspace?: { selectedEkstraId?: string; bulanTahun?: string }
): void {
  const sanitizedUser: MantraProfile = {
    ...user,
    password_hash: '',
  };
  const payload: StoredSession = {
    user: sanitizedUser,
    selectedEkstraId: workspace?.selectedEkstraId,
    bulanTahun: workspace?.bulanTahun,
  };
  try {
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(payload));
    touchLastActivity(Date.now());
  } catch {
    // Abaikan jika kuota penyimpanan penuh
  }
}

export function updateSessionWorkspace(patch: {
  user?: MantraProfile;
  selectedEkstraId?: string;
  bulanTahun?: string;
}): void {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as StoredSession;
    if (!parsed || !parsed.user) return;
    const next: StoredSession = {
      user: patch.user ? { ...patch.user, password_hash: '' } : parsed.user,
      selectedEkstraId:
        patch.selectedEkstraId !== undefined ? patch.selectedEkstraId : parsed.selectedEkstraId,
      bulanTahun: patch.bulanTahun !== undefined ? patch.bulanTahun : parsed.bulanTahun,
    };
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Abaikan error penyimpanan
  }
}

export interface WorkspaceSnapshot {
  userId: string;
  schoolProfile: SchoolProfile | null;
  ekstras: Extracurricular[];
  teachers: Teacher[];
  profiles: MantraProfile[];
  totalMembers: number;
  journals: JournalEntry[];
  holidays: SchoolHoliday[];
  showTtdPng: boolean;
}

export function saveWorkspaceSnapshot(snapshot: WorkspaceSnapshot): void {
  try {
    const sanitized: WorkspaceSnapshot = {
      ...snapshot,
      profiles: snapshot.profiles.map((p) => ({ ...p, password_hash: '' })),
    };
    localStorage.setItem(WORKSPACE_CACHE_KEY, JSON.stringify(sanitized));
  } catch {
    // Abaikan jika penyimpanan browser penuh
  }
}

export function loadWorkspaceSnapshot(userId: string): WorkspaceSnapshot | null {
  try {
    const raw = localStorage.getItem(WORKSPACE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as WorkspaceSnapshot;
    if (!parsed || parsed.userId !== userId) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveViewSnapshot<T>(cacheKey: string, value: T): void {
  try {
    sessionStorage.setItem(`${VIEW_CACHE_PREFIX}${cacheKey}`, JSON.stringify(value));
  } catch {
    // Abaikan jika kuota sessionStorage penuh
  }
}

export function loadViewSnapshot<T>(cacheKey: string): T | null {
  try {
    const raw = sessionStorage.getItem(`${VIEW_CACHE_PREFIX}${cacheKey}`);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function clearSession(): void {
  try {
    localStorage.removeItem(SESSION_STORAGE_KEY);
    localStorage.removeItem(LAST_ACTIVITY_STORAGE_KEY);
    localStorage.removeItem(WORKSPACE_CACHE_KEY);
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const k = sessionStorage.key(i);
      if (k && k.startsWith(VIEW_CACHE_PREFIX)) {
        sessionStorage.removeItem(k);
      }
    }
  } catch {
    // Abaikan error penyimpanan
  }
}

export type LoadSessionResult =
  | { status: 'valid'; session: StoredSession }
  | { status: 'expired' }
  | { status: 'none' };

export function loadSession(): LoadSessionResult {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return { status: 'none' };
    const parsed = JSON.parse(raw) as StoredSession;
    if (!parsed || !parsed.user || !parsed.user.id || !parsed.user.username) {
      clearSession();
      return { status: 'none' };
    }
    const lastActivity = getLastActivity();
    if (!lastActivity || Date.now() - lastActivity >= IDLE_TIMEOUT_MS) {
      clearSession();
      return { status: 'expired' };
    }
    touchLastActivity(Date.now());
    return { status: 'valid', session: parsed };
  } catch {
    clearSession();
    return { status: 'none' };
  }
}
