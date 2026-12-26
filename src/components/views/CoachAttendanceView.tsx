import { Check, CheckCheck, Eye, PencilLine, Save } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { A4ScaledPreview } from '@/src/components/ui/A4ScaledPreview';
import { EkstraMonthToolbar } from '@/src/components/ui/EkstraMonthToolbar';
import { CoachAttendancePrintDoc } from '@/src/components/ui/PrintDocuments';
import { SupabaseErrorAlert } from '@/src/components/ui/SupabaseErrorAlert';
import {
  formatKelasScopeLabel,
  getAssignedClassesForCoach,
} from '@/src/lib/classScope';
import {
  fetchCoachAttendance,
  upsertCoachAttendanceBatch,
} from '@/src/lib/dataService';
import { downloadCoachAttendancePdf } from '@/src/lib/pdfExport';
import {
  formatScheduleDaysLabel,
  getMonthYearLabel,
  getScheduledMeetingsForMonth,
} from '@/src/lib/schedule';
import { loadViewSnapshot, saveViewSnapshot } from '@/src/lib/session';
import {
  CoachAttendance,
  DayNameId,
  Extracurricular,
  MantraProfile,
  SchoolHoliday,
  SchoolProfile,
  UserRole,
} from '@/src/types/mantra';

interface CoachAttendanceViewProps {
  user: MantraProfile;
  schoolProfile: SchoolProfile | null;
  ekstras: Extracurricular[];
  profiles: MantraProfile[];
  holidays?: SchoolHoliday[];
  selectedEkstraId: string;
  onSelectEkstra: (id: string) => void;
  bulanTahun: string;
  onSelectBulanTahun: (val: string) => void;
  onUpdateScheduleDay: (ekstraId: string, day: DayNameId) => void;
  showTtdPng: boolean;
}

function mergeCoachAttendanceRecords(
  existing: CoachAttendance[],
  updated: CoachAttendance[]
): CoachAttendance[] {
  const byKey = new Map<string, CoachAttendance>();
  existing.forEach((rec) => {
    byKey.set(`${rec.ekstra_id}__${rec.pembina_id}__${rec.tanggal}`, rec);
  });
  updated.forEach((rec) => {
    byKey.set(`${rec.ekstra_id}__${rec.pembina_id}__${rec.tanggal}`, rec);
  });
  return Array.from(byKey.values());
}

export function CoachAttendanceView({
  user,
  schoolProfile,
  ekstras,
  profiles,
  holidays = [],
  selectedEkstraId,
  onSelectEkstra,
  bulanTahun,
  onSelectBulanTahun,
  onUpdateScheduleDay,
  showTtdPng,
}: CoachAttendanceViewProps) {
  const cacheKey = selectedEkstraId
    ? `coach_att:${user.user_id}:${selectedEkstraId}:${bulanTahun}`
    : '';
  const initialCached = cacheKey ? loadViewSnapshot<CoachAttendance[]>(cacheKey) : null;

  const [records, setRecords] = useState<CoachAttendance[]>(() => initialCached ?? []);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'input' | 'preview'>('input');

  const isReadOnly = user.role === UserRole.KEPALA_SEKOLAH;
  const selectedEkstra = ekstras.find((e) => e.id === selectedEkstraId) ?? null;

  const headmasterProfile = useMemo(
    () =>
      profiles.find((p) => p.role === UserRole.KEPALA_SEKOLAH) ??
      profiles.find((p) => p.role === UserRole.ADMIN) ??
      null,
    [profiles]
  );

  const assignedCoaches = useMemo(() => {
    if (!selectedEkstra) return [];
    return profiles.filter(
      (p) => p.role === UserRole.PEMBINA && p.ekstra_ids.includes(selectedEkstra.id)
    );
  }, [profiles, selectedEkstra]);

  const coachProfile = useMemo(() => {
    if (!selectedEkstra) return user;
    if (user.role === UserRole.PEMBINA) return user;
    return (
      assignedCoaches[0] ??
      profiles.find((p) => p.user_id === selectedEkstra.pembina_id) ??
      null
    );
  }, [assignedCoaches, profiles, selectedEkstra, user]);

  const displayCoaches = useMemo<Array<MantraProfile | null>>(() => {
    if (assignedCoaches.length > 0) return assignedCoaches;
    if (coachProfile) return [coachProfile];
    return [null];
  }, [assignedCoaches, coachProfile]);

  const assignedClasses = useMemo(
    () => getAssignedClassesForCoach(coachProfile, selectedEkstraId),
    [coachProfile, selectedEkstraId]
  );

  const effectiveKelasLabel = formatKelasScopeLabel(assignedClasses, selectedEkstra?.kelas);

  const meetings = useMemo(() => {
    if (!selectedEkstra) return [];
    return getScheduledMeetingsForMonth(selectedEkstra, bulanTahun);
  }, [selectedEkstra, bulanTahun]);

  const holidayByDate = useMemo(() => {
    const map: Record<string, SchoolHoliday> = {};
    holidays.forEach((h) => {
      map[h.tanggal] = h;
    });
    return map;
  }, [holidays]);

  const activeMeetings = useMemo(
    () => meetings.filter((m) => !holidayByDate[m.isoDate]),
    [meetings, holidayByDate]
  );

  const holidayMeetingsCount = meetings.length - activeMeetings.length;

  const attendanceByCoachAndDate = useMemo(() => {
    const map: Record<string, CoachAttendance> = {};
    records.forEach((rec) => {
      map[`${rec.pembina_id}__${rec.tanggal}`] = rec;
    });
    return map;
  }, [records]);

  const attendanceMap = useMemo(() => {
    const map: Record<string, CoachAttendance> = {};
    const targetCoachId = coachProfile?.user_id || selectedEkstra?.pembina_id || user.user_id;
    records.forEach((rec) => {
      if (rec.pembina_id === targetCoachId) {
        map[rec.tanggal] = rec;
      }
    });
    return map;
  }, [records, coachProfile, selectedEkstra, user.user_id]);

  const userRef = useRef(user);
  userRef.current = user;
  const userEkstraKey = user.ekstra_ids.join(',');

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!selectedEkstraId) {
        setRecords([]);
        setLoading(false);
        return;
      }
      const activeUser = userRef.current;
      const key = `coach_att:${activeUser.user_id}:${selectedEkstraId}:${bulanTahun}`;
      const cached = loadViewSnapshot<CoachAttendance[]>(key);
      if (cached) {
        setRecords(cached);
        setLoading(false);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const data = await fetchCoachAttendance(activeUser, selectedEkstraId, bulanTahun);
        if (cancelled) return;
        setRecords((prev) => (JSON.stringify(prev) === JSON.stringify(data) ? prev : data));
        saveViewSnapshot(key, data);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Gagal memuat absen pembina.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [user.user_id, user.role, userEkstraKey, selectedEkstraId, bulanTahun]);

  const canEditCoach = (pembinaId?: string): boolean => {
    if (isReadOnly || !pembinaId) return false;
    if (user.role === UserRole.ADMIN) return true;
    return pembinaId === user.user_id;
  };

  const handleToggleDate = async (isoDate: string, targetPembinaId?: string) => {
    if (isReadOnly || !selectedEkstra || holidayByDate[isoDate]) return;
    const pembinaId =
      targetPembinaId || coachProfile?.user_id || selectedEkstra.pembina_id || user.user_id;
    if (!canEditCoach(pembinaId)) return;

    const current = Boolean(attendanceByCoachAndDate[`${pembinaId}__${isoDate}`]?.status_hadir);
    const nextValue = !current;

    setSaving(true);
    setNotice(null);
    setError(null);
    try {
      const updated = await upsertCoachAttendanceBatch(user, [
        {
          ekstra_id: selectedEkstra.id,
          pembina_id: pembinaId,
          tanggal: isoDate,
          bulan_tahun: bulanTahun,
          status_hadir: nextValue,
        },
      ]);
      setRecords((prev) => {
        const merged = mergeCoachAttendanceRecords(prev, updated);
        if (cacheKey) saveViewSnapshot(cacheKey, merged);
        return merged;
      });
      setNotice(nextValue ? 'Kehadiran pembina berhasil ditandai hadir.' : 'Status hadir dibatalkan.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui absen.');
    } finally {
      setSaving(false);
    }
  };

  const handleRapelAll = async () => {
    if (isReadOnly || !selectedEkstra || activeMeetings.length === 0) return;

    const editableCoachIds =
      user.role === UserRole.PEMBINA
        ? [user.user_id]
        : Array.from(
            new Set(
              displayCoaches
                .map((c) => c?.user_id)
                .filter((id): id is string => Boolean(id))
            )
          );
    if (editableCoachIds.length === 0 && (selectedEkstra.pembina_id || user.user_id)) {
      editableCoachIds.push(selectedEkstra.pembina_id || user.user_id);
    }

    setSaving(true);
    setNotice(null);
    setError(null);
    try {
      const payload = editableCoachIds.flatMap((pembinaId) =>
        activeMeetings.map((m) => ({
          ekstra_id: selectedEkstra.id,
          pembina_id: pembinaId,
          tanggal: m.isoDate,
          bulan_tahun: bulanTahun,
          status_hadir: true,
        }))
      );
      const updated = await upsertCoachAttendanceBatch(user, payload);
      setRecords((prev) => {
        const merged = mergeCoachAttendanceRecords(prev, updated);
        if (cacheKey) saveViewSnapshot(cacheKey, merged);
        return merged;
      });
      setNotice(
        `Berhasil merapel hadir seluruh ${activeMeetings.length} pertemuan efektif bulan ${getMonthYearLabel(bulanTahun)}${
          holidayMeetingsCount > 0 ? ` (${holidayMeetingsCount} tanggal merah dilewati)` : ''
        }.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal merapel kehadiran pembina.');
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!selectedEkstra || !schoolProfile) return;
    setDownloadingPdf(true);
    setError(null);
    setNotice(null);
    try {
      const fileName = await downloadCoachAttendancePdf({
        schoolProfile,
        ekstra: selectedEkstra,
        kelasLabel: effectiveKelasLabel,
        bulanTahun,
        meetings,
        holidays,
        coachProfile,
        coachProfiles: assignedCoaches,
        headmasterProfile,
        attendanceMap,
        attendanceByCoachAndDate,
        showTtdPng,
      });
      setNotice(`PDF berhasil diunduh: ${fileName}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat file PDF absen pembina.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const hadirCount = useMemo(() => {
    let total = 0;
    displayCoaches.forEach((coach) => {
      const cId = coach?.user_id;
      if (!cId) return;
      activeMeetings.forEach((m) => {
        if (attendanceByCoachAndDate[`${cId}__${m.isoDate}`]?.status_hadir) {
          total += 1;
        }
      });
    });
    return total;
  }, [displayCoaches, activeMeetings, attendanceByCoachAndDate]);

  return (
    <div className="space-y-5">
      <EkstraMonthToolbar
        role={user.role}
        ekstras={ekstras}
        selectedEkstraId={selectedEkstraId}
        onSelectEkstra={onSelectEkstra}
        bulanTahun={bulanTahun}
        onSelectBulanTahun={onSelectBulanTahun}
        semester={schoolProfile?.semester}
        tahunAjaran={schoolProfile?.tahun_ajaran}
        onUpdateScheduleDay={onUpdateScheduleDay}
        onPrint={selectedEkstra && schoolProfile ? handleDownloadPdf : undefined}
        printLabel="Unduh PDF"
        isPrinting={downloadingPdf}
        actions={
          <div className="flex items-center gap-1 rounded-lg bg-[#E0F2FE] p-1">
            <button
              type="button"
              onClick={() => setViewMode('input')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                viewMode === 'input'
                  ? 'bg-white text-[#0F172A] shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              <PencilLine className="h-3.5 w-3.5" strokeWidth={1.75} />
              {isReadOnly ? 'Rekap Absen' : 'Input Absen'}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('preview')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                viewMode === 'preview'
                  ? 'bg-white text-[#0F172A] shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
              Pratinjau A4
            </button>
          </div>
        }
      />

      {error && <SupabaseErrorAlert message={error} />}

      {notice && (
        <div className="no-print flex items-center gap-2 rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-3 text-xs text-[#059669]">
          <Save className="h-4 w-4 shrink-0" strokeWidth={1.75} />
          <span>{notice}</span>
        </div>
      )}

      {!selectedEkstra ? (
        <div className="no-print rounded-xl border border-[#BAE6FD] bg-white p-10 text-center text-sm text-[#64748B]">
          Pilih ekstrakurikuler untuk melihat daftar hadir pembina.
        </div>
      ) : (
        <>
          {/* Area Input Interaktif */}
          {viewMode === 'input' && (
            <section className="no-print overflow-hidden rounded-xl border border-[#BAE6FD] bg-white">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#BAE6FD] px-6 py-4">
                <div>
                  <h2 className="text-base font-semibold text-[#0F172A]">
                    Absen Pembina — {selectedEkstra.nama_ekstra} (Kelas {effectiveKelasLabel})
                  </h2>
                  <p className="mt-0.5 text-xs text-[#64748B] tabular-nums">
                    {displayCoaches.filter(Boolean).length > 1
                      ? `${displayCoaches.filter(Boolean).length} pembina · `
                      : coachProfile
                        ? `${coachProfile.nama} · `
                        : ''}
                    {activeMeetings.length} pertemuan efektif (setiap {formatScheduleDaysLabel(selectedEkstra)}
                    {selectedEkstra.target_pertemuan_bulan
                      ? ` · target ${selectedEkstra.target_pertemuan_bulan}x/bln`
                      : ''}
                    {selectedEkstra.jam_pelaksanaan
                      ? `, jam ${selectedEkstra.jam_pelaksanaan}`
                      : ''}
                    )
                    {holidayMeetingsCount > 0 ? (
                      <span className="text-[#DC2626]"> · {holidayMeetingsCount} libur</span>
                    ) : null}{' '}
                    · {hadirCount} hadir tercatat
                  </p>
                </div>

                {!isReadOnly ? (
                  <button
                    type="button"
                    disabled={saving || loading || activeMeetings.length === 0}
                    onClick={handleRapelAll}
                    className="inline-flex items-center gap-2 rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] px-3.5 py-2 text-xs font-medium text-[#059669] transition-colors hover:bg-[#D1FAE5] disabled:opacity-60 whitespace-nowrap"
                  >
                    <CheckCheck className="h-4 w-4" strokeWidth={1.75} />
                    Rapel Hadir 1 Bulan
                  </button>
                ) : (
                  <span className="text-xs font-medium text-[#0369A1]">Mode Monitoring</span>
                )}
              </div>

              <div className="overflow-x-auto p-4 sm:p-6">
                {loading && records.length === 0 ? (
                  <div className="py-10 text-center text-sm text-[#64748B]">
                    Memuat data absen pembina...
                  </div>
                ) : (
                  <table
                    className={`smooth-appear w-full border-collapse text-sm ${
                      meetings.length >= 6 ? 'min-w-[920px]' : 'min-w-[680px]'
                    }`}
                  >
                    <thead>
                      <tr className="bg-[#F0F9FF] text-xs font-medium text-[#475569]">
                        <th className="border border-[#BAE6FD] px-3 py-2.5 text-center w-12">
                          NO
                        </th>
                        <th className="border border-[#BAE6FD] px-4 py-2.5 text-left min-w-[200px]">
                          NAMA PEMBINA / PELATIH
                        </th>
                        {meetings.map((m) => {
                          const holiday = holidayByDate[m.isoDate];
                          return (
                            <th
                              key={m.isoDate}
                              title={holiday ? `Libur: ${holiday.keterangan}` : undefined}
                              className={`border px-2 py-2.5 text-center tabular-nums ${
                                holiday
                                  ? 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]'
                                  : 'border-[#BAE6FD]'
                              }`}
                            >
                              <div className={`font-semibold ${holiday ? 'text-[#B91C1C]' : 'text-[#0F172A]'}`}>
                                P{m.pertemuanKe}
                              </div>
                              <div
                                className={`mt-0.5 text-[11px] font-normal ${
                                  holiday ? 'text-[#DC2626]' : 'text-[#64748B]'
                                }`}
                              >
                                {m.displayDate}
                              </div>
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody>
                      {displayCoaches.map((coach, coachIdx) => {
                        const rowEditable = canEditCoach(coach?.user_id);
                        const roleSubtitle =
                          displayCoaches.length > 1
                            ? `Pembina ${coachIdx + 1}`
                            : coach?.jabatan || '-';

                        return (
                          <tr key={coach?.id || coachIdx}>
                            <td className="border border-[#BAE6FD] px-3 py-4 text-center tabular-nums">
                              {coachIdx + 1}
                            </td>
                            <td className="border border-[#BAE6FD] px-4 py-4">
                              <div className="font-semibold text-[#0F172A]">
                                {coach?.nama || 'Belum ditugaskan'}
                              </div>
                              <div className="mt-0.5 text-xs text-[#64748B]">{roleSubtitle}</div>
                            </td>
                            {meetings.map((m) => {
                              const holiday = holidayByDate[m.isoDate];
                              if (holiday) {
                                if (coachIdx !== 0) return null;
                                return (
                                  <td
                                    key={m.isoDate}
                                    rowSpan={displayCoaches.length}
                                    className="border border-[#FECACA] bg-[#FEF2F2] p-2 text-center align-middle"
                                  >
                                    <div className="flex min-h-[80px] flex-col items-center justify-center gap-1 rounded-lg border border-[#FECACA]/80 bg-[#FEE2E2]/45 px-2 py-2 text-[#B91C1C]">
                                      <span className="text-[10px] font-bold uppercase tracking-wider">
                                        Libur
                                      </span>
                                      <span className="text-[11px] font-medium leading-tight">
                                        {holiday.keterangan}
                                      </span>
                                    </div>
                                  </td>
                                );
                              }
                              const rec = coach?.user_id
                                ? attendanceByCoachAndDate[`${coach.user_id}__${m.isoDate}`]
                                : undefined;
                              const isPresent = Boolean(rec?.status_hadir);
                              return (
                                <td key={m.isoDate} className="border border-[#BAE6FD] p-2 text-center">
                                  {!rowEditable ? (
                                    <div
                                      className={`flex h-20 w-full flex-col items-center justify-center gap-1 rounded-lg border ${
                                        isPresent
                                          ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#059669]'
                                          : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#94A3B8]'
                                      }`}
                                    >
                                      {isPresent ? (
                                        <>
                                          {coach?.ttd_url ? (
                                            <img
                                              src={coach.ttd_url}
                                              alt={`TTD Hadir ${coach.nama}`}
                                              referrerPolicy="no-referrer"
                                              className="ttd-multiply max-h-10 max-w-[72px] object-contain"
                                            />
                                          ) : (
                                            <Check className="h-5 w-5" strokeWidth={2} />
                                          )}
                                          <span className="text-[11px] font-semibold">Hadir</span>
                                        </>
                                      ) : (
                                        <span className="text-[11px]">Belum hadir</span>
                                      )}
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={saving}
                                      onClick={() => handleToggleDate(m.isoDate, coach?.user_id)}
                                      className={`flex h-20 w-full flex-col items-center justify-center gap-1 rounded-lg border transition-colors ${
                                        isPresent
                                          ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#059669] hover:bg-[#D1FAE5]'
                                          : 'border-[#BAE6FD] bg-[#F0F9FF] text-[#64748B] hover:border-[#BAE6FD] hover:bg-white'
                                      }`}
                                    >
                                      {isPresent ? (
                                        <>
                                          {coach?.ttd_url ? (
                                            <img
                                              src={coach.ttd_url}
                                              alt={`TTD Hadir ${coach.nama}`}
                                              referrerPolicy="no-referrer"
                                              className="ttd-multiply max-h-10 max-w-[72px] object-contain"
                                            />
                                          ) : (
                                            <Check className="h-5 w-5" strokeWidth={2} />
                                          )}
                                          <span className="text-[11px] font-semibold">Hadir</span>
                                        </>
                                      ) : (
                                        <span className="text-[11px]">Klik Hadir</span>
                                      )}
                                    </button>
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </section>
          )}

          {/* Pratinjau A4 Terskala (Seluruh kertas terlihat utuh sesuai ukuran A4) */}
          {schoolProfile && viewMode === 'preview' && (
            <A4ScaledPreview pageCount={1} className="no-print">
              <CoachAttendancePrintDoc
                schoolProfile={schoolProfile}
                ekstra={selectedEkstra}
                kelasLabel={effectiveKelasLabel}
                bulanTahun={bulanTahun}
                meetings={meetings}
                holidays={holidays}
                coachProfile={coachProfile}
                coachProfiles={assignedCoaches}
                headmasterProfile={headmasterProfile}
                attendanceMap={attendanceMap}
                attendanceByCoachAndDate={attendanceByCoachAndDate}
                showTtdPng={showTtdPng}
              />
            </A4ScaledPreview>
          )}

          {/* Dokumen Asli 100% khusus window.print() */}
          {schoolProfile && (
            <div className="hidden print:block">
              <CoachAttendancePrintDoc
                schoolProfile={schoolProfile}
                ekstra={selectedEkstra}
                kelasLabel={effectiveKelasLabel}
                bulanTahun={bulanTahun}
                meetings={meetings}
                holidays={holidays}
                coachProfile={coachProfile}
                coachProfiles={assignedCoaches}
                headmasterProfile={headmasterProfile}
                attendanceMap={attendanceMap}
                attendanceByCoachAndDate={attendanceByCoachAndDate}
                showTtdPng={showTtdPng}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
