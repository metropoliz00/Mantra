import { AlertCircle, Eye, EyeOff, Lock, User } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { authenticateWithUsernamePassword } from '@/src/lib/dataService';
import { LOGIN_CAMPUS_PHOTO } from '@/src/lib/sampleData';
import { MantraProfile, SchoolProfile } from '@/src/types/mantra';

interface LoginPageProps {
  schoolProfile: SchoolProfile | null;
  sessionNotice?: string | null;
  onLoginSuccess: (profile: MantraProfile) => void;
}

export function LoginPage({ schoolProfile, sessionNotice, onLoginSuccess }: LoginPageProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setIsLoading(true);
    try {
      const profile = await authenticateWithUsernamePassword(username, password);
      onLoginSuccess(profile);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk ke sistem.');
    } finally {
      setIsLoading(false);
    }
  };

  const currentYear = new Date().getFullYear();

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-between overflow-hidden bg-gradient-to-br from-[#0284C7] via-[#38BDF8] to-[#E0F2FE] px-4 py-8 sm:px-6">
      {/* Latar ilustrasi siswa SD + atmosfer biru langit glassmorph */}
      <img
        src={LOGIN_CAMPUS_PHOTO}
        alt="Ilustrasi siswa SD mengikuti kegiatan ekstrakurikuler"
        referrerPolicy="no-referrer"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover object-bottom opacity-30"
      />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-[#0369A1]/35 via-[#0EA5E9]/15 to-[#F0F9FF]/35" />

      {/* Orbs cahaya halus untuk kedalaman frosted glass */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-24 -top-24 h-80 w-80 rounded-full bg-white/45 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-28 -right-20 h-96 w-96 rounded-full bg-[#7DD3FC]/65 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute right-1/4 top-1/4 h-56 w-56 rounded-full bg-[#E0F2FE]/55 blur-3xl"
      />

      {/* Spacer atas agar kartu tepat di tengah secara vertikal */}
      <div className="h-2" aria-hidden="true" />

      {/* Kartu Login Glassmorphism Elegan */}
      <main className="relative z-10 w-full max-w-[440px]">
        <div className="rounded-3xl border border-white/80 bg-white/78 p-8 shadow-[0_24px_64px_-16px_rgba(3,105,161,0.32)] backdrop-blur-xl sm:p-10">
          {/* Header Rata Tengah */}
          <div className="mb-8 text-center">
            <h1 className="text-3xl font-bold tracking-[0.14em] text-[#0C4A6E]">
              MANTRA
            </h1>
            <p className="mt-1.5 text-sm font-medium text-[#0284C7]">
              Manajemen Aktivitas Ekstrakurikuler
            </p>
            {schoolProfile && (
              <div className="mt-3 space-y-1 uppercase">
                <div className="text-sm font-semibold tracking-wide text-[#0C4A6E]">
                  {schoolProfile.nama_sekolah}
                </div>
                {schoolProfile.tahun_ajaran && (
                  <div className="text-[10.5px] font-medium tracking-[0.08em] text-[#0369A1]/85 tabular-nums">
                    TAHUN AJARAN {schoolProfile.tahun_ajaran}
                  </div>
                )}
              </div>
            )}
            <div className="mx-auto my-4 h-px w-14 bg-white/90" />
            <p className="text-xs text-[#334155]">
              Masuk menggunakan akun yang terdaftar di sistem sekolah.
            </p>
          </div>

          {sessionNotice && (
            <div className="mb-5 flex items-start gap-2 rounded-xl border border-[#FDE68A] bg-[#FFFBEB]/95 px-3.5 py-2.5 text-xs text-[#92400E] backdrop-blur-sm">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" strokeWidth={1.75} />
              <span>{sessionNotice}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label
                htmlFor="login-username"
                className="mb-1.5 block text-sm font-medium text-[#0C4A6E]"
              >
                Username
              </label>
              <div className="relative">
                <User
                  className="pointer-events-none absolute left-3.5 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-[#0284C7]"
                  strokeWidth={1.75}
                />
                <input
                  id="login-username"
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Username"
                  required
                  className="w-full rounded-xl border border-white/85 bg-white/70 py-2.5 pl-10 pr-3.5 text-sm text-[#0F172A] placeholder:text-[#64748B] shadow-inner backdrop-blur-md transition-colors focus:border-[#0EA5E9] focus:bg-white/95 focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/25"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="mb-1.5 block text-sm font-medium text-[#0C4A6E]"
              >
                Password
              </label>
              <div className="relative">
                <Lock
                  className="pointer-events-none absolute left-3.5 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-[#0284C7]"
                  strokeWidth={1.75}
                />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password"
                  required
                  className="w-full rounded-xl border border-white/85 bg-white/70 py-2.5 pl-10 pr-10 text-sm text-[#0F172A] placeholder:text-[#64748B] shadow-inner backdrop-blur-md transition-colors focus:border-[#0EA5E9] focus:bg-white/95 focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/25"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                  className="absolute right-3 top-1/2 z-10 -translate-y-1/2 text-[#475569] transition-colors hover:text-[#0284C7]"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" strokeWidth={1.75} />
                  ) : (
                    <Eye className="h-4 w-4" strokeWidth={1.75} />
                  )}
                </button>
              </div>
            </div>

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2]/90 px-3.5 py-2.5 text-xs text-[#DC2626] backdrop-blur-sm">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={isLoading}
              className="w-full rounded-xl bg-gradient-to-r from-[#0EA5E9] to-[#0284C7] px-4 py-2.5 text-sm font-semibold text-white shadow-[0_10px_24px_-8px_rgba(2,132,199,0.55)] transition-all hover:from-[#0284C7] hover:to-[#0369A1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 disabled:opacity-60"
            >
              {isLoading ? 'Memverifikasi...' : 'Masuk'}
            </button>
          </form>
        </div>
      </main>

      {/* Footer Aplikasi */}
      <footer className="relative z-10 mt-6 text-center text-xs font-medium text-[#0C4A6E]/80 tabular-nums">
        Mantra {currentYear} | © Dev.Meyga
      </footer>
    </div>
  );
}
