import { useCallback, useEffect, useRef, useState } from 'react';
import { LoginPage } from '@/src/components/auth/LoginPage';
import { AppShell } from '@/src/components/layout/AppShell';
import { CoachAttendanceView } from '@/src/components/views/CoachAttendanceView';
import { CoachManagementView } from '@/src/components/views/CoachManagementView';
import { CoachProfileView } from '@/src/components/views/CoachProfileView';
import { DashboardView } from '@/src/components/views/DashboardView';
import { HeadmasterSignatureView } from '@/src/components/views/HeadmasterSignatureView';
import { JournalView } from '@/src/components/views/JournalView';
import { PrintSettingsView } from '@/src/components/views/PrintSettingsView';
import { SpecialProgramView } from '@/src/components/views/SpecialProgramView';
import { StudentAttendanceView } from '@/src/components/views/StudentAttendanceView';
import {
  fetchAllMembersCount,
  fetchAppSettings,
  fetchExtracurriculars,
  fetchHolidays,
  fetchJournals,
  fetchMembersCountForUser,
  fetchProfiles,
  fetchSchoolProfile,
  fetchTeachers,
  updateExtracurricularSchedule,
} from '@/src/lib/dataService';
import {
  getDefaultBulanTahun,
  getDefaultBulanTahunForPeriod,
  getMonthOptions,
} from '@/src/lib/schedule';
import {
  clearSession,
  getLastActivity,
  getPathForView,
  IDLE_TIMEOUT_MS,
  loadSession,
  loadWorkspaceSnapshot,
  LOGIN_PATH,
  normalizePathname,
  parseViewFromPathname,
  saveSession,
  saveWorkspaceSnapshot,
  SESSION_STORAGE_KEY,
  touchLastActivity,
  updateSessionWorkspace,
  WorkspaceSnapshot,
} from '@/src/lib/session';
import {
  AppView,
  DayNameId,
  Extracurricular,
  JournalEntry,
  MantraProfile,
  SchoolHoliday,
  SchoolProfile,
  Teacher,
  UserRole,
} from '@/src/types/mantra';

const ADMIN_ONLY_VIEWS: AppView[] = [
  'program-khusus',
  'manajemen-pembina',
  'pengaturan-cetak',
];

const KEPALA_ONLY_VIEWS: AppView[] = ['ttd-kepsek'];
const PEMBINA_ONLY_VIEWS: AppView[] = ['profil-pembina'];

function resolveAllowedView(view: AppView | null, role: UserRole): AppView {
  if (!view) return 'dashboard';
  if (role !== UserRole.ADMIN && ADMIN_ONLY_VIEWS.includes(view)) {
    return 'dashboard';
  }
  if (role !== UserRole.KEPALA_SEKOLAH && KEPALA_ONLY_VIEWS.includes(view)) {
    return 'dashboard';
  }
  if (role !== UserRole.PEMBINA && PEMBINA_ONLY_VIEWS.includes(view)) {
    return 'dashboard';
  }
  return view;
}

interface InitialBootState {
  user: MantraProfile | null;
  activeView: AppView;
  pendingView: AppView | null;
  selectedEkstraId: string;
  bulanTahun: string;
  cachedWorkspace: WorkspaceSnapshot | null;
}

function readInitialBootState(): InitialBootState {
  const pathView =
    typeof window !== 'undefined' ? parseViewFromPathname(window.location.pathname) : null;
  const restored = loadSession();

  if (restored.status === 'valid') {
    const { user, selectedEkstraId, bulanTahun } = restored.session;
    const cachedWorkspace = loadWorkspaceSnapshot(user.id);
    const fallbackEkstraId =
      selectedEkstraId ||
      user.ekstra_ids[0] ||
      cachedWorkspace?.ekstras[0]?.id ||
      '';
    return {
      user,
      activeView: resolveAllowedView(pathView, user.role),
      pendingView: null,
      selectedEkstraId: fallbackEkstraId,
      bulanTahun: bulanTahun || getDefaultBulanTahun(),
      cachedWorkspace,
    };
  }

  return {
    user: null,
    activeView: 'dashboard',
    pendingView: pathView,
    selectedEkstraId: '',
    bulanTahun: getDefaultBulanTahun(),
    cachedWorkspace: null,
  };
}

export default function App() {
  const [boot] = useState<InitialBootState>(readInitialBootState);
  const [user, setUser] = useState<MantraProfile | null>(boot.user);
  const [activeView, setActiveView] = useState<AppView>(boot.activeView);
  const [schoolProfile, setSchoolProfile] = useState<SchoolProfile | null>(
    boot.cachedWorkspace?.schoolProfile ?? null
  );
  const [ekstras, setEkstras] = useState<Extracurricular[]>(
    boot.cachedWorkspace?.ekstras ?? []
  );
  const [teachers, setTeachers] = useState<Teacher[]>(boot.cachedWorkspace?.teachers ?? []);
  const [profiles, setProfiles] = useState<MantraProfile[]>(
    boot.cachedWorkspace?.profiles ?? []
  );
  const [totalMembers, setTotalMembers] = useState(
    boot.cachedWorkspace?.totalMembers ?? 0
  );
  const [journals, setJournals] = useState<JournalEntry[]>(
    boot.cachedWorkspace?.journals ?? []
  );
  const [holidays, setHolidays] = useState<SchoolHoliday[]>(
    boot.cachedWorkspace?.holidays ?? []
  );
  const [selectedEkstraId, setSelectedEkstraId] = useState(boot.selectedEkstraId);
  const [bulanTahun, setBulanTahun] = useState(boot.bulanTahun);
  const [showTtdPng, setShowTtdPng] = useState(boot.cachedWorkspace?.showTtdPng ?? true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const pendingViewRef = useRef<AppView | null>(boot.pendingView);
  const lastActivityWriteRef = useRef<number>(0);
  const userRef = useRef<MantraProfile | null>(user);
  userRef.current = user;

  // Muat profil sekolah SAGARA sejak awal untuk halaman login jika belum login
  useEffect(() => {
    if (userRef.current) return;
    let cancelled = false;
    fetchSchoolProfile()
      .then((sp) => {
        if (!cancelled) {
          setSchoolProfile((prev) =>
            JSON.stringify(prev) === JSON.stringify(sp) ? prev : sp
          );
        }
      })
      .catch(() => {
        // Login tetap bisa dibuka
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const loadWorkspaceData = useCallback(
    async (activeUser: MantraProfile, targetBulan: string) => {
      setBootError(null);
      try {
        const sp = await fetchSchoolProfile();
        const semesterMonths = getMonthOptions({
          semester: sp?.semester,
          tahunAjaran: sp?.tahun_ajaran,
        }).map((m) => m.value);

        const canViewAll =
          activeUser.role === UserRole.ADMIN || activeUser.role === UserRole.KEPALA_SEKOLAH;

        const [
          ekstraList,
          teacherList,
          profileList,
          allMemberCount,
          journalList,
          holidayList,
          settings,
        ] = await Promise.all([
          fetchExtracurriculars(activeUser),
          fetchTeachers(),
          fetchProfiles(),
          canViewAll ? fetchAllMembersCount() : Promise.resolve(null),
          fetchJournals(activeUser, semesterMonths),
          fetchHolidays(targetBulan),
          fetchAppSettings(),
        ]);

        const memberCount =
          allMemberCount !== null
            ? allMemberCount
            : await fetchMembersCountForUser(activeUser, ekstraList);

        setSchoolProfile((prev) =>
          JSON.stringify(prev) === JSON.stringify(sp) ? prev : sp
        );
        setEkstras((prev) =>
          JSON.stringify(prev) === JSON.stringify(ekstraList) ? prev : ekstraList
        );
        setTeachers((prev) =>
          JSON.stringify(prev) === JSON.stringify(teacherList) ? prev : teacherList
        );
        setProfiles((prev) =>
          JSON.stringify(prev) === JSON.stringify(profileList) ? prev : profileList
        );
        setTotalMembers((prev) => (prev === memberCount ? prev : memberCount));
        setJournals((prev) =>
          JSON.stringify(prev) === JSON.stringify(journalList) ? prev : journalList
        );
        setHolidays((prev) =>
          JSON.stringify(prev) === JSON.stringify(holidayList) ? prev : holidayList
        );
        setShowTtdPng((prev) =>
          prev === settings.show_ttd_png ? prev : settings.show_ttd_png
        );

        saveWorkspaceSnapshot({
          userId: activeUser.id,
          schoolProfile: sp,
          ekstras: ekstraList,
          teachers: teacherList,
          profiles: profileList,
          totalMembers: memberCount,
          journals: journalList,
          holidays: holidayList,
          showTtdPng: settings.show_ttd_png,
        });

        // Sinkronkan profil aktif dari server/store agar perubahan status atau ekstra selalu akurat
        const latestSelf = profileList.find(
          (p) => p.id === activeUser.id || p.user_id === activeUser.user_id
        );
        if ((latestSelf && !latestSelf.is_active) || (!latestSelf && !activeUser.id.startsWith('sagara-'))) {
          clearSession();
          setUser(null);
          setActiveView('dashboard');
          setSessionNotice('Sesi Anda berakhir karena akun sudah tidak aktif.');
          if (normalizePathname(window.location.pathname) !== LOGIN_PATH) {
            window.history.replaceState(null, '', LOGIN_PATH);
          }
          return;
        }
        if (latestSelf) {
          const hasMeaningfulChange =
            latestSelf.id !== activeUser.id ||
            latestSelf.user_id !== activeUser.user_id ||
            latestSelf.username !== activeUser.username ||
            latestSelf.nama !== activeUser.nama ||
            latestSelf.nip !== activeUser.nip ||
            latestSelf.jabatan !== activeUser.jabatan ||
            latestSelf.role !== activeUser.role ||
            latestSelf.ekstra_ids.join(',') !== activeUser.ekstra_ids.join(',') ||
            JSON.stringify(latestSelf.ekstra_kelas_map ?? {}) !==
              JSON.stringify(activeUser.ekstra_kelas_map ?? {}) ||
            latestSelf.is_active !== activeUser.is_active ||
            latestSelf.ttd_url !== activeUser.ttd_url;
          if (hasMeaningfulChange) {
            updateSessionWorkspace({ user: latestSelf });
            setUser(latestSelf);
          }
        }

        const validMonths = getMonthOptions({
          semester: sp?.semester,
          tahunAjaran: sp?.tahun_ajaran,
        });
        if (validMonths.length > 0 && !validMonths.some((m) => m.value === targetBulan)) {
          const nextBulan = getDefaultBulanTahunForPeriod(sp?.semester, sp?.tahun_ajaran);
          setBulanTahun(nextBulan);
          updateSessionWorkspace({ bulanTahun: nextBulan });
        }

        // Otomatis pilih ekstra pertama (dan wajib terisi jika pembina hanya 1 ekstra)
        setSelectedEkstraId((prev) => {
          if (ekstraList.length === 0) return '';
          if (prev && ekstraList.some((e) => e.id === prev)) return prev;
          const fallbackId = ekstraList[0].id;
          updateSessionWorkspace({ selectedEkstraId: fallbackId });
          return fallbackId;
        });
      } catch (err) {
        setBootError(
          err instanceof Error
            ? err.message
            : 'Gagal memuat data sekolah dari database SAGARA.'
        );
      }
    },
    []
  );

  const isLoggedIn = Boolean(user);
  const activeUserKey = user
    ? `${user.id}::${user.user_id}::${user.role}::${user.ekstra_ids.join(',')}`
    : '';
  const activeUserRole = user?.role ?? null;

  useEffect(() => {
    const currentUser = userRef.current;
    if (!currentUser || !activeUserKey) return;
    loadWorkspaceData(currentUser, bulanTahun);
  }, [activeUserKey, bulanTahun, loadWorkspaceData]);

  // Sinkronkan URL /page saat pertama dibuka atau saat user menekan tombol Back/Forward browser
  useEffect(() => {
    const syncPath = () => {
      if (!isLoggedIn) {
        if (normalizePathname(window.location.pathname) !== LOGIN_PATH) {
          window.history.replaceState(null, '', LOGIN_PATH);
        }
        return;
      }
      const targetPath = getPathForView(activeView);
      if (normalizePathname(window.location.pathname) !== targetPath) {
        window.history.replaceState(null, '', targetPath);
      }
    };
    syncPath();

    const handlePopState = () => {
      if (!isLoggedIn || !activeUserRole) {
        if (normalizePathname(window.location.pathname) !== LOGIN_PATH) {
          window.history.replaceState(null, '', LOGIN_PATH);
        }
        return;
      }
      const parsed = parseViewFromPathname(window.location.pathname);
      const allowed = resolveAllowedView(parsed, activeUserRole);
      setActiveView(allowed);
      const allowedPath = getPathForView(allowed);
      if (normalizePathname(window.location.pathname) !== allowedPath) {
        window.history.replaceState(null, '', allowedPath);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [isLoggedIn, activeUserRole, activeView]);

  // Simpan pilihan ekstra & bulan aktif ke sesi agar refresh halaman tetap utuh
  useEffect(() => {
    if (!isLoggedIn) return;
    updateSessionWorkspace({ selectedEkstraId, bulanTahun });
  }, [isLoggedIn, selectedEkstraId, bulanTahun]);

  const performLogout = useCallback(() => {
    clearSession();
    setUser(null);
    setActiveView('dashboard');
    setEkstras([]);
    setJournals([]);
    setHolidays([]);
    setSelectedEkstraId('');
    setSessionNotice(null);
    pendingViewRef.current = null;
    if (normalizePathname(window.location.pathname) !== LOGIN_PATH) {
      window.history.replaceState(null, '', LOGIN_PATH);
    }
  }, []);

  // Auto-logout setelah 5 menit tanpa aktivitas (termasuk sinkronisasi antar tab & saat tab kembali aktif)
  useEffect(() => {
    if (!isLoggedIn) return;

    const nowInit = Date.now();
    lastActivityWriteRef.current = nowInit;
    touchLastActivity(nowInit);

    const checkInactivity = (): boolean => {
      const last = getLastActivity();
      if (!last || Date.now() - last >= IDLE_TIMEOUT_MS) {
        performLogout();
        return true;
      }
      return false;
    };

    const recordActivity = () => {
      const now = Date.now();
      const last = getLastActivity();
      if (!last || now - last >= IDLE_TIMEOUT_MS) {
        performLogout();
        return;
      }
      if (now - lastActivityWriteRef.current >= 5000) {
        lastActivityWriteRef.current = now;
        touchLastActivity(now);
      }
    };

    const activityEvents: Array<keyof WindowEventMap> = [
      'mousedown',
      'mousemove',
      'keydown',
      'scroll',
      'touchstart',
      'click',
      'pointerdown',
    ];
    activityEvents.forEach((evt) => {
      window.addEventListener(evt, recordActivity, { passive: true });
    });

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkInactivity();
      }
    };
    const handleFocus = () => checkInactivity();
    const handleStorage = (event: StorageEvent) => {
      if (event.key === SESSION_STORAGE_KEY && !event.newValue) {
        performLogout();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('storage', handleStorage);
    const intervalId = window.setInterval(checkInactivity, 5000);

    return () => {
      activityEvents.forEach((evt) => {
        window.removeEventListener(evt, recordActivity);
      });
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('storage', handleStorage);
      window.clearInterval(intervalId);
    };
  }, [isLoggedIn, performLogout]);

  const handleLoginSuccess = (profile: MantraProfile) => {
    const initialEkstraId = profile.ekstra_ids[0] ?? '';
    const targetView = resolveAllowedView(pendingViewRef.current, profile.role);
    pendingViewRef.current = null;
    const defaultBulan = getDefaultBulanTahunForPeriod(
      schoolProfile?.semester,
      schoolProfile?.tahun_ajaran
    );
    saveSession(profile, {
      selectedEkstraId: initialEkstraId,
      bulanTahun: defaultBulan,
    });
    setSessionNotice(null);
    setBulanTahun(defaultBulan);
    setUser(profile);
    setActiveView(targetView);
    setSelectedEkstraId(initialEkstraId);
    const targetPath = getPathForView(targetView);
    if (normalizePathname(window.location.pathname) !== targetPath) {
      window.history.pushState(null, '', targetPath);
    }
  };

  const handleLogout = () => {
    performLogout();
  };

  const handleNavigate = (view: AppView, ekstraId?: string) => {
    if (!user) return;
    const allowedView = resolveAllowedView(view, user.role);
    if (allowedView !== view) return;
    if (ekstraId) {
      setSelectedEkstraId(ekstraId);
      updateSessionWorkspace({ selectedEkstraId: ekstraId });
    }
    setActiveView(view);
    const nextPath = getPathForView(view);
    if (normalizePathname(window.location.pathname) !== nextPath) {
      window.history.pushState(null, '', nextPath);
    }
  };

  const handleUpdateScheduleDay = async (ekstraId: string, day: DayNameId) => {
    if (!user || user.role !== UserRole.ADMIN) return;
    try {
      const updated = await updateExtracurricularSchedule(user, ekstraId, day);
      setEkstras(updated);
    } catch (err) {
      setBootError(err instanceof Error ? err.message : 'Gagal memperbarui jadwal hari.');
    }
  };

  const handleProfilesChanged = async () => {
    if (!user) return;
    try {
      const updatedProfiles = await fetchProfiles();
      setProfiles(updatedProfiles);
      const updatedSelf = updatedProfiles.find(
        (p) => p.id === user.id || p.user_id === user.user_id
      );
      if (updatedSelf) {
        setUser(updatedSelf);
        updateSessionWorkspace({ user: updatedSelf });
      }
    } catch {
      // ignore transient error
    }
  };

  const handleProgramsChanged = async () => {
    if (!user) return;
    try {
      const updatedEkstras = await fetchExtracurriculars(user);
      setEkstras(updatedEkstras);
      setSelectedEkstraId((prev) => {
        if (updatedEkstras.length === 0) return '';
        if (prev && updatedEkstras.some((e) => e.id === prev)) return prev;
        return updatedEkstras[0].id;
      });
    } catch {
      // ignore transient error
    }
  };

  const handleJournalsChanged = async () => {
    if (!user) return;
    try {
      const semesterMonths = getMonthOptions({
        semester: schoolProfile?.semester,
        tahunAjaran: schoolProfile?.tahun_ajaran,
      }).map((m) => m.value);
      const list = await fetchJournals(user, semesterMonths);
      setJournals(list);
    } catch {
      // ignore transient error
    }
  };

  if (!user) {
    return (
      <LoginPage
        schoolProfile={schoolProfile}
        sessionNotice={sessionNotice}
        onLoginSuccess={handleLoginSuccess}
      />
    );
  }

  return (
    <AppShell
      user={user}
      schoolProfile={schoolProfile}
      ekstras={ekstras}
      activeView={activeView}
      onSelectView={(v) => handleNavigate(v)}
      onLogout={handleLogout}
    >
      {bootError && (
        <div className="no-print mb-5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#DC2626]">
          {bootError}
        </div>
      )}

      {activeView === 'dashboard' && (
        <DashboardView
          user={user}
          schoolProfile={schoolProfile}
          ekstras={ekstras}
          profiles={profiles}
          totalMembers={totalMembers}
          journals={journals}
          bulanTahun={bulanTahun}
          showTtdPng={showTtdPng}
          onNavigate={handleNavigate}
        />
      )}

      {activeView === 'absen-pembina' && (
        <CoachAttendanceView
          user={user}
          schoolProfile={schoolProfile}
          ekstras={ekstras}
          profiles={profiles}
          holidays={holidays}
          selectedEkstraId={selectedEkstraId}
          onSelectEkstra={setSelectedEkstraId}
          bulanTahun={bulanTahun}
          onSelectBulanTahun={setBulanTahun}
          onUpdateScheduleDay={handleUpdateScheduleDay}
          showTtdPng={showTtdPng}
        />
      )}

      {activeView === 'absen-siswa' && (
        <StudentAttendanceView
          user={user}
          schoolProfile={schoolProfile}
          ekstras={ekstras}
          profiles={profiles}
          holidays={holidays}
          selectedEkstraId={selectedEkstraId}
          onSelectEkstra={setSelectedEkstraId}
          bulanTahun={bulanTahun}
          onSelectBulanTahun={setBulanTahun}
          onUpdateScheduleDay={handleUpdateScheduleDay}
          showTtdPng={showTtdPng}
        />
      )}

      {activeView === 'jurnal' && (
        <JournalView
          user={user}
          schoolProfile={schoolProfile}
          ekstras={ekstras}
          profiles={profiles}
          selectedEkstraId={selectedEkstraId}
          onSelectEkstra={setSelectedEkstraId}
          bulanTahun={bulanTahun}
          onSelectBulanTahun={setBulanTahun}
          onUpdateScheduleDay={handleUpdateScheduleDay}
          onJournalsChanged={handleJournalsChanged}
          showTtdPng={showTtdPng}
        />
      )}

      {activeView === 'program-khusus' && user.role === UserRole.ADMIN && (
        <SpecialProgramView
          user={user}
          ekstras={ekstras}
          teachers={teachers}
          profiles={profiles}
          onNavigate={handleNavigate}
          onProgramsChanged={handleProgramsChanged}
          onProfilesChanged={handleProfilesChanged}
        />
      )}

      {activeView === 'manajemen-pembina' && user.role === UserRole.ADMIN && (
        <CoachManagementView
          user={user}
          schoolProfile={schoolProfile}
          ekstras={ekstras}
          teachers={teachers}
          profiles={profiles}
          onProfilesChanged={handleProfilesChanged}
        />
      )}

      {activeView === 'pengaturan-cetak' && user.role === UserRole.ADMIN && (
        <PrintSettingsView
          user={user}
          schoolProfile={schoolProfile}
          profiles={profiles}
          showTtdPng={showTtdPng}
          onShowTtdPngChanged={setShowTtdPng}
        />
      )}

      {activeView === 'ttd-kepsek' && user.role === UserRole.KEPALA_SEKOLAH && (
        <HeadmasterSignatureView
          user={user}
          schoolProfile={schoolProfile}
          showTtdPng={showTtdPng}
          onProfileUpdated={(updated) => {
            setUser(updated);
            updateSessionWorkspace({ user: updated });
            setProfiles((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
          }}
        />
      )}

      {activeView === 'profil-pembina' && user.role === UserRole.PEMBINA && (
        <CoachProfileView
          user={user}
          ekstras={ekstras}
          onProfileUpdated={(updated) => {
            setUser(updated);
            updateSessionWorkspace({ user: updated });
            setProfiles((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
          }}
          onProgramsChanged={handleProgramsChanged}
        />
      )}
    </AppShell>
  );
}
