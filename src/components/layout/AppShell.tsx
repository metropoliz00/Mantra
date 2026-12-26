import {
  BookOpen,
  CalendarCheck,
  FileSignature,
  LayoutDashboard,
  LogOut,
  Menu,
  Printer,
  Sparkles,
  UserCheck,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { ReactNode, useState } from 'react';
import {
  AppView,
  Extracurricular,
  MantraProfile,
  SchoolProfile,
  UserRole,
} from '@/src/types/mantra';

interface NavItem {
  id: AppView;
  label: string;
  icon: typeof LayoutDashboard;
  roles: UserRole[];
}

const NAV_ITEMS: NavItem[] = [
  {
    id: 'dashboard',
    label: 'Ringkasan',
    icon: LayoutDashboard,
    roles: [UserRole.ADMIN, UserRole.KEPALA_SEKOLAH, UserRole.PEMBINA],
  },
  {
    id: 'absen-pembina',
    label: 'Absen Pembina',
    icon: UserCheck,
    roles: [UserRole.ADMIN, UserRole.KEPALA_SEKOLAH, UserRole.PEMBINA],
  },
  {
    id: 'absen-siswa',
    label: 'Absen Siswa',
    icon: CalendarCheck,
    roles: [UserRole.ADMIN, UserRole.KEPALA_SEKOLAH, UserRole.PEMBINA],
  },
  {
    id: 'jurnal',
    label: 'Jurnal Kegiatan',
    icon: BookOpen,
    roles: [UserRole.ADMIN, UserRole.KEPALA_SEKOLAH, UserRole.PEMBINA],
  },
  // Khusus Admin (Pengelolaan Sistem & Data)
  { id: 'program-khusus', label: 'Program Khusus', icon: Sparkles, roles: [UserRole.ADMIN] },
  { id: 'manajemen-pembina', label: 'Manajemen Akun', icon: Users, roles: [UserRole.ADMIN] },
  { id: 'pengaturan-cetak', label: 'Pengaturan Cetak', icon: Printer, roles: [UserRole.ADMIN] },
  // Khusus Kepala Sekolah (Pengesahan & TTD Pribadi)
  {
    id: 'ttd-kepsek',
    label: 'Profil & TTD Kepsek',
    icon: FileSignature,
    roles: [UserRole.KEPALA_SEKOLAH],
  },
  // Khusus Pembina
  { id: 'profil-pembina', label: 'Profil & TTD Saya', icon: UserCog, roles: [UserRole.PEMBINA] },
];

const VIEW_TITLES: Record<AppView, string> = {
  dashboard: 'Ringkasan Ekstrakurikuler',
  'absen-pembina': 'Daftar Hadir Pembina',
  'absen-siswa': 'Daftar Hadir Siswa',
  jurnal: 'Jurnal Ekstrakurikuler',
  'program-khusus': 'Program Khusus',
  'manajemen-pembina': 'Manajemen Akun Pengguna',
  'pengaturan-cetak': 'Pengaturan Cetak & Kesiapan TTD',
  'ttd-kepsek': 'Profil & Tanda Tangan Kepala Sekolah',
  'profil-pembina': 'Profil & Tanda Tangan Pembina',
};

interface AppShellProps {
  user: MantraProfile;
  schoolProfile: SchoolProfile | null;
  ekstras?: Extracurricular[];
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  onLogout: () => void;
  children: ReactNode;
}

export function AppShell({
  user,
  schoolProfile,
  ekstras = [],
  activeView,
  onSelectView,
  onLogout,
  children,
}: AppShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const visibleNav = NAV_ITEMS.filter((item) => item.roles.includes(user.role));

  const assignedProgramCount = ekstras.filter(
    (e) => e.jenis === 'program_khusus' && user.ekstra_ids.includes(e.id)
  ).length;
  const assignedEkstraCount = Math.max(0, user.ekstra_ids.length - assignedProgramCount);
  const pembinaScopeLabel =
    assignedProgramCount > 0 && assignedEkstraCount > 0
      ? `${assignedEkstraCount} Ekstra · ${assignedProgramCount} Program`
      : assignedProgramCount > 0
        ? `${assignedProgramCount} Program Ditugaskan`
        : `${user.ekstra_ids.length} Ekstra Ditugaskan`;

  const periodeLabel = [
    schoolProfile?.tahun_ajaran ? `TA ${schoolProfile.tahun_ajaran}` : null,
    schoolProfile?.semester ? `Semester ${schoolProfile.semester}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const handleNavigate = (view: AppView) => {
    onSelectView(view);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen bg-[#F0F9FF] text-[#0F172A]">
      {/* Backdrop Drawer Mobile */}
      {mobileMenuOpen && (
        <div
          className="no-print fixed inset-0 z-40 bg-[#0C4A6E]/35 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Sidebar Desktop + Mobile Drawer */}
      <aside
        className={`no-print fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-[#BAE6FD] bg-white transition-transform duration-200 lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-[#E0F2FE] bg-gradient-to-r from-[#0EA5E9] to-[#0284C7] px-5 text-white">
          <div className="min-w-0">
            <div className="whitespace-nowrap text-base font-bold tracking-[0.08em] text-white">
              MANTRA
            </div>
            <div className="truncate text-[11px] text-[#E0F2FE]">
              {schoolProfile?.nama_sekolah || 'Terintegrasi SAGARA'}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="rounded-lg p-1.5 text-white/90 hover:bg-white/15 lg:hidden"
            aria-label="Tutup menu"
          >
            <X className="h-5 w-5" strokeWidth={1.75} />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4">
          <div className="space-y-1">
            {visibleNav.map((item) => {
              const Icon = item.icon;
              const isActive = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavigate(item.id)}
                  className={`flex w-full items-center gap-3 whitespace-nowrap rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-[#E0F2FE] text-[#0284C7]'
                      : 'text-[#475569] hover:bg-[#F0F9FF] hover:text-[#0C4A6E]'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${isActive ? 'text-[#0284C7]' : 'text-[#64748B]'}`}
                    strokeWidth={1.75}
                  />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>

        <div className="border-t border-[#E0F2FE] bg-[#F8FDFF] p-4">
          <div className="mb-3 min-w-0">
            <div className="truncate text-sm font-semibold text-[#0C4A6E]">{user.nama}</div>
            <div className="truncate text-xs text-[#64748B]">
              {user.role === UserRole.ADMIN
                ? 'Administrator Sistem'
                : user.role === UserRole.KEPALA_SEKOLAH
                  ? 'Kepala Sekolah'
                  : user.jabatan}
            </div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-[#BAE6FD] bg-white px-3 py-2 text-xs font-medium text-[#0369A1] transition-colors hover:border-[#FECACA] hover:bg-[#FEF2F2] hover:text-[#DC2626]"
          >
            <LogOut className="h-3.5 w-3.5" strokeWidth={1.75} />
            Keluar
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-h-screen flex-col lg:pl-64">
        <header className="no-print sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-[#BAE6FD] bg-white px-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg border border-[#BAE6FD] p-2 text-[#0284C7] hover:bg-[#F0F9FF] lg:hidden"
              aria-label="Buka menu navigasi"
            >
              <Menu className="h-4 w-4" strokeWidth={1.75} />
            </button>
            <div className="min-w-0">
              <div className="truncate text-base font-semibold text-[#0C4A6E]">
                {VIEW_TITLES[activeView]}
              </div>
              <div className="hidden truncate text-xs text-[#64748B] sm:block">
                {schoolProfile?.nama_sekolah}
                {periodeLabel ? ` · ${periodeLabel}` : ''}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-3 whitespace-nowrap text-xs text-[#0369A1]">
            <span className="hidden font-medium sm:inline">
              {user.role === UserRole.ADMIN
                ? 'Pengelola Sistem'
                : user.role === UserRole.KEPALA_SEKOLAH
                  ? 'Mode Monitoring & TTD'
                  : pembinaScopeLabel}
            </span>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1400px] flex-1 p-4 sm:p-6 lg:p-8 print:max-w-none print:p-0">
          {children}
        </main>

        <footer className="no-print border-t border-[#BAE6FD] bg-white px-4 py-3.5 text-center text-xs text-[#0369A1]/80 tabular-nums sm:px-6 lg:px-8">
          Mantra {new Date().getFullYear()} | © Dev.Meyga
        </footer>
      </div>
    </div>
  );
}
