import { ArrowRight, BookOpen, CalendarCheck, UserCheck } from 'lucide-react';
import {
  formatAssignedCoachesSummary,
  formatKelasScopeLabel,
  getAssignedClassesForCoach,
  getCoachRoleTitle,
} from '@/src/lib/classScope';
import {
  formatScheduleDaysLabel,
  getMonthOptions,
  getScheduledMeetingsCountForPeriod,
} from '@/src/lib/schedule';
import {
  AppView,
  Extracurricular,
  JournalEntry,
  MantraProfile,
  SchoolProfile,
  UserRole,
} from '@/src/types/mantra';

interface DashboardViewProps {
  user: MantraProfile;
  schoolProfile: SchoolProfile | null;
  ekstras: Extracurricular[];
  profiles: MantraProfile[];
  totalMembers: number;
  journals: JournalEntry[];
  bulanTahun: string;
  showTtdPng: boolean;
  onNavigate: (view: AppView, ekstraId?: string) => void;
}

export function DashboardView({
  user,
  schoolProfile,
  ekstras,
  profiles,
  totalMembers,
  journals,
  bulanTahun,
  showTtdPng,
  onNavigate,
}: DashboardViewProps) {
  const isAdmin = user.role === UserRole.ADMIN;
  const isHeadmaster = user.role === UserRole.KEPALA_SEKOLAH;
  const canViewAll = isAdmin || isHeadmaster;
  const activeCoaches = profiles.filter((p) => p.role === UserRole.PEMBINA && p.is_active);
  const semesterLabel = schoolProfile?.semester
    ? `Semester ${schoolProfile.semester}`
    : 'Semester Aktif';
  const semesterMonths = getMonthOptions({
    semester: schoolProfile?.semester,
    tahunAjaran: schoolProfile?.tahun_ajaran,
  });
  const semesterMonthValues = semesterMonths.map((m) => m.value);
  const semesterMonthSet = new Set(semesterMonthValues);
  const semesterRangeLabel =
    semesterMonths.length > 1
      ? `${semesterMonths[0].label} – ${semesterMonths[semesterMonths.length - 1].label}`
      : semesterMonths[0]?.label || semesterLabel;
  const semesterJournals = journals.filter((j) => semesterMonthSet.has(j.bulan_tahun));

  const periodeParts = [
    schoolProfile?.tahun_ajaran ? `Tahun Ajaran ${schoolProfile.tahun_ajaran}` : null,
    schoolProfile?.semester ? `Semester ${schoolProfile.semester}` : null,
  ].filter(Boolean);

  return (
    <div className="space-y-6">
      {/* Profil Sekolah dari SAGARA (Nuansa Biru Langit Cerah) */}
      <section className="overflow-hidden rounded-2xl border border-[#BAE6FD] bg-gradient-to-r from-[#0EA5E9] via-[#0284C7] to-[#0369A1] p-6 text-white shadow-sm">
        <div>
          <p className="text-xs font-medium text-[#E0F2FE]">
            Profil Sekolah
            {periodeParts.length > 0 ? ` · ${periodeParts.join(' · ')}` : ''}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-white">
            {schoolProfile?.nama_sekolah || 'Memuat profil sekolah...'}
          </h1>
          <p className="mt-1 text-sm text-[#E0F2FE]">
            {schoolProfile?.alamat || '-'}
            {schoolProfile?.kota_kecamatan &&
            !(schoolProfile?.alamat ?? '')
              .toLowerCase()
              .includes(schoolProfile.kota_kecamatan.toLowerCase())
              ? ` · ${schoolProfile.kota_kecamatan}`
              : ''}
          </p>
        </div>
      </section>

      {/* Ringkasan KPI (2 kolom di mobile, 4 kolom di desktop) */}
      <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-[#BAE6FD] bg-white p-4 sm:p-5">
          <div className="text-xs font-medium text-[#0284C7]">
            {canViewAll ? 'Total Ekstrakurikuler & Program' : 'Ekstra yang Dibina'}
          </div>
          <div className="mt-2 text-2xl font-semibold text-[#0C4A6E] tabular-nums sm:text-3xl">
            {ekstras.length}
          </div>
          <div className="mt-1 text-xs text-[#64748B]">Aktif pada {semesterLabel}</div>
        </div>

        <div className="rounded-xl border border-[#BAE6FD] bg-white p-4 sm:p-5">
          <div className="text-xs font-medium text-[#0284C7]">
            {isAdmin ? 'Pembina / Pelatih Aktif' : 'Status Tanda Tangan'}
          </div>
          <div className="mt-2 text-2xl font-semibold text-[#0C4A6E] tabular-nums sm:text-3xl">
            {isAdmin ? activeCoaches.length : user.ttd_url ? 'Siap' : 'Belum'}
          </div>
          <div className="mt-1 text-xs text-[#64748B]">
            {isAdmin
              ? `Mode cetak TTD: ${showTtdPng ? 'PNG otomatis' : 'Manual'}`
              : user.ttd_url
                ? isHeadmaster
                  ? 'TTD pengesahan tersimpan'
                  : 'TTD PNG transparan tersimpan'
                : isHeadmaster
                  ? 'Unggah di Profil & TTD Kepsek'
                  : 'Unggah di Profil Saya'}
          </div>
        </div>

        <div className="rounded-xl border border-[#BAE6FD] bg-white p-4 sm:p-5">
          <div className="text-xs font-medium text-[#0284C7]">
            {canViewAll ? 'Anggota Siswa Terdaftar' : 'Siswa yang Diampu'}
          </div>
          <div className="mt-2 text-2xl font-semibold text-[#0C4A6E] tabular-nums sm:text-3xl">
            {totalMembers}
          </div>
          <div className="mt-1 text-xs text-[#64748B]">
            {canViewAll ? 'Tersinkron dari data siswa' : 'Sesuai kegiatan & kelas yang diampu'}
          </div>
        </div>

        <div className="rounded-xl border border-[#BAE6FD] bg-white p-4 sm:p-5">
          <div className="text-xs font-medium text-[#0284C7]">Jurnal Masuk ({semesterLabel})</div>
          <div className="mt-2 text-2xl font-semibold text-[#0C4A6E] tabular-nums sm:text-3xl">
            {semesterJournals.length}
          </div>
          <div className="mt-1 text-xs text-[#64748B]">{semesterRangeLabel}</div>
        </div>
      </section>

      {/* Tabel Jadwal Ekstrakurikuler & Aksi Cepat */}
      <section className="overflow-hidden rounded-xl border border-[#BAE6FD] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E0F2FE] bg-[#F8FDFF] px-6 py-4">
          <div>
            <h2 className="text-base font-semibold text-[#0C4A6E]">
              Jadwal Ekstrakurikuler & Progres {semesterLabel}
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B]">
              Total pertemuan dan jurnal dihitung otomatis untuk {semesterLabel} ({semesterRangeLabel}).
            </p>
          </div>
          {isAdmin && (
            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={() => onNavigate('program-khusus')}
                className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-[#0284C7] hover:text-[#0369A1]"
              >
                Kelola Program Khusus
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('manajemen-pembina')}
                className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-[#0284C7] hover:text-[#0369A1]"
              >
                Kelola Akun Pengguna
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </div>
          )}
          {isHeadmaster && (
            <button
              type="button"
              onClick={() => onNavigate('ttd-kepsek')}
              className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-[#0284C7] hover:text-[#0369A1]"
            >
              Kelola TTD Pengesahan
              <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead>
              <tr className="border-b border-[#E0F2FE] bg-[#F0F9FF] text-xs font-medium text-[#0369A1]">
                <th className="px-6 py-3">Ekstrakurikuler</th>
                <th className="px-4 py-3">Jadwal Hari</th>
                <th className="px-4 py-3 text-right">Pertemuan ({semesterLabel})</th>
                <th className="px-4 py-3 text-right">Jurnal Terisi</th>
                <th className="px-6 py-3 text-right">Akses Laporan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E0F2FE]">
              {ekstras.map((ekstra) => {
                const meetingsCount = getScheduledMeetingsCountForPeriod(
                  ekstra,
                  semesterMonthValues
                );
                const filledCount = semesterJournals.filter((j) => j.ekstra_id === ekstra.id).length;
                const assignedCoaches = profiles.filter(
                  (p) => p.ekstra_ids.includes(ekstra.id) && p.role === UserRole.PEMBINA
                );
                const roleTitle = getCoachRoleTitle(ekstra.jenis, ekstra.nama_ekstra);
                const myAssignedClasses = !canViewAll
                  ? getAssignedClassesForCoach(user, ekstra.id)
                  : [];
                const displayKelas = !canViewAll
                  ? formatKelasScopeLabel(myAssignedClasses, ekstra.kelas)
                  : ekstra.kelas;
                const coachSummary =
                  assignedCoaches.length > 0
                    ? formatAssignedCoachesSummary(assignedCoaches, ekstra.id, {
                        roleTitle,
                        includeClass: canViewAll,
                        parentKelas: displayKelas,
                      })
                    : `Belum ada ${roleTitle.toLowerCase()}`;

                return (
                  <tr key={ekstra.id} className="transition-colors hover:bg-[#F0F9FF]/60">
                    <td className="px-6 py-3.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-[#0F172A]">{ekstra.nama_ekstra}</span>
                        {ekstra.jenis === 'program_khusus' && (
                          <span className="text-[11px] font-medium text-[#0284C7]">
                            Program Khusus
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-xs text-[#64748B]">
                        {displayKelas === 'Semua'
                          ? 'Semua Kelas'
                          : /^(kelas|kls)\b/i.test(displayKelas)
                            ? displayKelas
                            : `Kelas ${displayKelas}`}{' '}
                        · {coachSummary}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-[#0F172A]">
                      <div>Setiap {formatScheduleDaysLabel(ekstra)}</div>
                      {(ekstra.jam_pelaksanaan || ekstra.target_pertemuan_bulan) && (
                        <div className="mt-0.5 text-xs font-medium text-[#0284C7] tabular-nums">
                          {ekstra.jam_pelaksanaan || ''}
                          {ekstra.target_pertemuan_bulan
                            ? `${ekstra.jam_pelaksanaan ? ' · ' : ''}${ekstra.target_pertemuan_bulan}x/bln`
                            : ''}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-right text-[#0F172A] tabular-nums">
                      {meetingsCount} pertemuan
                    </td>
                    <td className="px-4 py-3.5 text-right tabular-nums">
                      <span
                        className={
                          filledCount >= meetingsCount && meetingsCount > 0
                            ? 'font-medium text-[#059669]'
                            : 'text-[#475569]'
                        }
                      >
                        {filledCount} / {meetingsCount}
                      </span>
                    </td>
                    <td className="px-6 py-3.5">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => onNavigate('absen-pembina', ekstra.id)}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#BAE6FD] bg-white px-2.5 py-1.5 text-xs font-medium text-[#0369A1] transition-colors hover:bg-[#F0F9FF]"
                        >
                          <UserCheck className="h-3.5 w-3.5" strokeWidth={1.75} />
                          Pembina
                        </button>
                        <button
                          type="button"
                          onClick={() => onNavigate('absen-siswa', ekstra.id)}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#BAE6FD] bg-white px-2.5 py-1.5 text-xs font-medium text-[#0369A1] transition-colors hover:bg-[#F0F9FF]"
                        >
                          <CalendarCheck className="h-3.5 w-3.5" strokeWidth={1.75} />
                          Siswa
                        </button>
                        <button
                          type="button"
                          onClick={() => onNavigate('jurnal', ekstra.id)}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0EA5E9] px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#0284C7]"
                        >
                          <BookOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
                          Jurnal
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}

              {ekstras.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-6 py-10 text-center text-sm text-[#64748B]">
                    Belum ada ekstrakurikuler yang ditugaskan ke akun Anda. Hubungi Admin sekolah.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
