import { CheckCheck, Eye, PencilLine, Save } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { A4ScaledPreview } from '@/src/components/ui/A4ScaledPreview';
import { EkstraMonthToolbar } from '@/src/components/ui/EkstraMonthToolbar';
import { StudentAttendancePrintDoc } from '@/src/components/ui/PrintDocuments';
import { SupabaseErrorAlert } from '@/src/components/ui/SupabaseErrorAlert';
import {
  formatKelasScopeLabel,
  getAssignedClassesForCoach,
} from '@/src/lib/classScope';
import {
  fetchStudentAttendance,
  fetchStudentsByEkstra,
  upsertStudentAttendanceBatch,
} from '@/src/lib/dataService';
import { downloadStudentAttendancePdf } from '@/src/lib/pdfExport';
import { getMonthYearLabel, getScheduledMeetingsForMonth } from '@/src/lib/schedule';
import { loadViewSnapshot, saveViewSnapshot } from '@/src/lib/session';
import {
  AttendanceStatus,
  DayNameId,
  Extracurricular,
  MantraProfile,
  SchoolHoliday,
  SchoolProfile,
  Student,
  StudentAttendance,
  UserRole,
} from '@/src/types/mantra';

const STATUS_OPTIONS: Array<{
  value: AttendanceStatus;
  label: string;
  activeClass: string;
  inactiveClass: string;
}> = [
  {
    value: AttendanceStatus.HADIR,
    label: 'H',
    activeClass: 'border-[#A7F3D0] bg-[#ECFDF5] text-[#059669] font-semibold',
    inactiveClass: 'border-[#BAE6FD] bg-white text-[#64748B] hover:bg-[#ECFDF5]/60',
  },
  {
    value: AttendanceStatus.IZIN,
    label: 'I',
    activeClass: 'border-[#FDE68A] bg-[#FFFBEB] text-[#D97706] font-semibold',
    inactiveClass: 'border-[#BAE6FD] bg-white text-[#64748B] hover:bg-[#FFFBEB]/60',
  },
  {
    value: AttendanceStatus.SAKIT,
    label: 'S',
    activeClass: 'border-[#7DD3FC] bg-[#E0F2FE] text-[#0284C7] font-semibold',
    inactiveClass: 'border-[#BAE6FD] bg-white text-[#64748B] hover:bg-[#E0F2FE]/60',
  },
  {
    value: AttendanceStatus.ALPA,
    label: 'A',
    activeClass: 'border-[#FECACA] bg-[#FEF2F2] text-[#DC2626] font-semibold',
    inactiveClass: 'border-[#BAE6FD] bg-white text-[#64748B] hover:bg-[#FEF2F2]/60',
  },
];

interface StudentAttendanceViewProps {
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

interface StudentAttendanceSnapshot {
  students: Student[];
  records: StudentAttendance[];
}

function buildDraftMap(records: StudentAttendance[]): Record<string, AttendanceStatus> {
  const map: Record<string, AttendanceStatus> = {};
  records.forEach((r) => {
    map[`${r.siswa_id}__${r.tanggal}`] = r.status;
  });
  return map;
}

export function StudentAttendanceView({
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
}: StudentAttendanceViewProps) {
  const [selectedCoachId, setSelectedCoachId] = useState<string>(() =>
    user.role === UserRole.PEMBINA ? user.user_id : ''
  );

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

  const effectiveCoachId = useMemo(() => {
    if (user.role === UserRole.PEMBINA) return user.user_id;
    if (selectedCoachId && assignedCoaches.some((c) => c.user_id === selectedCoachId)) {
      return selectedCoachId;
    }
    return assignedCoaches[0]?.user_id ?? '';
  }, [assignedCoaches, selectedCoachId, user]);

  const coachProfile = useMemo(() => {
    if (!selectedEkstra) return user;
    if (user.role === UserRole.PEMBINA) return user;
    return (
      assignedCoaches.find((c) => c.user_id === effectiveCoachId) ??
      assignedCoaches[0] ??
      null
    );
  }, [assignedCoaches, effectiveCoachId, selectedEkstra, user]);

  const assignedClasses = useMemo(
    () => getAssignedClassesForCoach(coachProfile, selectedEkstraId),
    [coachProfile, selectedEkstraId]
  );
  const assignedClassesKey = assignedClasses.join('|');
  const cacheKey = selectedEkstraId
    ? `stu_att:${user.user_id}:${selectedEkstraId}:${bulanTahun}:${assignedClassesKey}`
    : '';
  const initialCached = cacheKey ? loadViewSnapshot<StudentAttendanceSnapshot>(cacheKey) : null;

  const [students, setStudents] = useState<Student[]>(() => initialCached?.students ?? []);
  const [records, setRecords] = useState<StudentAttendance[]>(() => initialCached?.records ?? []);
  const [draftMap, setDraftMap] = useState<Record<string, AttendanceStatus>>(() =>
    initialCached ? buildDraftMap(initialCached.records) : {}
  );
  const [hasUnsaved, setHasUnsaved] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [previewPageCount, setPreviewPageCount] = useState(1);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'input' | 'preview'>('input');
  const [inputSubMode, setInputSubMode] = useState<'matrix' | 'per-pertemuan'>('matrix');
  const [selectedMeetingIso, setSelectedMeetingIso] = useState<string>('');
  const [meetingClassFilter, setMeetingClassFilter] = useState<string>('Semua');

  useEffect(() => {
    if (user.role === UserRole.PEMBINA) {
      setSelectedCoachId(user.user_id);
      return;
    }
    if (assignedCoaches.length === 0) {
      setSelectedCoachId('');
      return;
    }
    setSelectedCoachId((prev) =>
      prev && assignedCoaches.some((c) => c.user_id === prev)
        ? prev
        : assignedCoaches[0].user_id
    );
  }, [assignedCoaches, user]);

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

  const userRef = useRef(user);
  userRef.current = user;
  const assignedClassesRef = useRef(assignedClasses);
  assignedClassesRef.current = assignedClasses;
  const userEkstraKey = user.ekstra_ids.join(',');
  const prevCacheKeyRef = useRef<string>(cacheKey);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!selectedEkstraId) {
        setStudents([]);
        setRecords([]);
        setDraftMap({});
        setLoading(false);
        return;
      }
      const activeUser = userRef.current;
      const activeClasses = assignedClassesRef.current;
      const key = `stu_att:${activeUser.user_id}:${selectedEkstraId}:${bulanTahun}:${assignedClassesKey}`;
      const keyChanged = prevCacheKeyRef.current !== key;
      prevCacheKeyRef.current = key;

      const cached = loadViewSnapshot<StudentAttendanceSnapshot>(key);
      if (cached) {
        setStudents((prev) =>
          JSON.stringify(prev) === JSON.stringify(cached.students) ? prev : cached.students
        );
        setRecords((prev) =>
          JSON.stringify(prev) === JSON.stringify(cached.records) ? prev : cached.records
        );
        if (keyChanged) {
          setDraftMap(buildDraftMap(cached.records));
          setHasUnsaved(false);
        }
        setLoading(false);
      } else {
        if (keyChanged) {
          setHasUnsaved(false);
        }
        setLoading(true);
      }
      setError(null);
      if (keyChanged) setNotice(null);
      try {
        const [stuList, attList] = await Promise.all([
          fetchStudentsByEkstra(activeUser, selectedEkstraId, activeClasses),
          fetchStudentAttendance(activeUser, selectedEkstraId, bulanTahun),
        ]);
        if (cancelled) return;
        const studentIdSet = new Set(stuList.map((s) => s.id));
        const scopedAtt = attList.filter((r) => studentIdSet.has(r.siswa_id));

        setStudents((prev) =>
          JSON.stringify(prev) === JSON.stringify(stuList) ? prev : stuList
        );
        setRecords((prev) =>
          JSON.stringify(prev) === JSON.stringify(scopedAtt) ? prev : scopedAtt
        );
        const nextDraft = buildDraftMap(scopedAtt);
        setDraftMap((prev) =>
          JSON.stringify(prev) === JSON.stringify(nextDraft) ? prev : nextDraft
        );
        setHasUnsaved(false);
        saveViewSnapshot<StudentAttendanceSnapshot>(key, {
          students: stuList,
          records: scopedAtt,
        });
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Gagal memuat absen siswa.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [user.user_id, user.role, userEkstraKey, selectedEkstraId, bulanTahun, assignedClassesKey]);

  const attendanceLookupForPrint = useMemo(() => {
    const lookup: Record<string, StudentAttendance> = {};
    students.forEach((stu) => {
      meetings.forEach((m) => {
        const key = `${stu.id}__${m.isoDate}`;
        const status = draftMap[key];
        if (status) {
          lookup[key] = {
            id: key,
            ekstra_id: selectedEkstraId,
            siswa_id: stu.id,
            nama_siswa: stu.nama,
            kelas: stu.kelas,
            tanggal: m.isoDate,
            bulan_tahun: bulanTahun,
            status,
            created_at: '',
          };
        }
      });
    });
    return lookup;
  }, [students, meetings, draftMap, selectedEkstraId, bulanTahun]);

  const handleSetCell = (siswaId: string, tanggal: string, status: AttendanceStatus) => {
    if (isReadOnly || holidayByDate[tanggal]) return;
    setDraftMap((prev) => ({
      ...prev,
      [`${siswaId}__${tanggal}`]: status,
    }));
    setHasUnsaved(true);
    setNotice(null);
  };

  const handleSetColumnAllH = (tanggal: string) => {
    if (isReadOnly || holidayByDate[tanggal]) return;
    setDraftMap((prev) => {
      const next = { ...prev };
      students.forEach((stu) => {
        next[`${stu.id}__${tanggal}`] = AttendanceStatus.HADIR;
      });
      return next;
    });
    setHasUnsaved(true);
    setNotice(`Seluruh siswa pada tanggal ${tanggal} ditandai Hadir (H). Klik Simpan untuk menyimpan.`);
  };

  const handleRapelAllMonth = () => {
    if (isReadOnly || activeMeetings.length === 0) return;
    setDraftMap((prev) => {
      const next = { ...prev };
      students.forEach((stu) => {
        activeMeetings.forEach((m) => {
          next[`${stu.id}__${m.isoDate}`] = AttendanceStatus.HADIR;
        });
      });
      return next;
    });
    setHasUnsaved(true);
    setNotice(
      `Seluruh siswa pada ${activeMeetings.length} pertemuan efektif bulan ${getMonthYearLabel(bulanTahun)}${
        holidayMeetingsCount > 0 ? ` (${holidayMeetingsCount} tanggal merah dilewati)` : ''
      } ditandai Hadir (H). Klik Simpan untuk menyimpan.`
    );
  };

  const handleSave = async () => {
    if (!selectedEkstra) return;
    const rows: Array<{
      ekstra_id: string;
      siswa_id: string;
      nama_siswa: string;
      kelas: string;
      tanggal: string;
      bulan_tahun: string;
      status: AttendanceStatus;
    }> = [];

    students.forEach((stu) => {
      activeMeetings.forEach((m) => {
        const status = draftMap[`${stu.id}__${m.isoDate}`];
        if (status) {
          rows.push({
            ekstra_id: selectedEkstra.id,
            siswa_id: stu.id,
            nama_siswa: stu.nama,
            kelas: stu.kelas,
            tanggal: m.isoDate,
            bulan_tahun: bulanTahun,
            status,
          });
        }
      });
    });

    if (rows.length === 0) {
      setError('Belum ada status kehadiran siswa yang dipilih.');
      return;
    }

    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await upsertStudentAttendanceBatch(user, rows);
      const studentIdSet = new Set(students.map((s) => s.id));
      const scopedUpdated = updated.filter((r) => studentIdSet.has(r.siswa_id));
      setRecords(scopedUpdated);
      if (cacheKey) {
        saveViewSnapshot<StudentAttendanceSnapshot>(cacheKey, {
          students,
          records: scopedUpdated,
        });
      }
      setHasUnsaved(false);
      setNotice(`Berhasil menyimpan ${rows.length} catatan kehadiran siswa.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan daftar hadir siswa.');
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
      const fileName = await downloadStudentAttendancePdf({
        schoolProfile,
        ekstra: selectedEkstra,
        kelasLabel: effectiveKelasLabel,
        bulanTahun,
        meetings,
        holidays,
        students,
        attendanceLookup: attendanceLookupForPrint,
        coachProfile,
        coachProfiles: assignedCoaches,
        headmasterProfile,
        showTtdPng,
      });
      setNotice(`PDF berhasil diunduh: ${fileName}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat file PDF absen siswa.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  return (
    <div className="space-y-5">
      <EkstraMonthToolbar
        role={user.role}
        ekstras={ekstras}
        selectedEkstraId={selectedEkstraId}
        onSelectEkstra={onSelectEkstra}
        coachOptions={assignedCoaches}
        selectedCoachId={selectedCoachId}
        onSelectCoach={setSelectedCoachId}
        bulanTahun={bulanTahun}
        onSelectBulanTahun={onSelectBulanTahun}
        semester={schoolProfile?.semester}
        tahunAjaran={schoolProfile?.tahun_ajaran}
        onUpdateScheduleDay={onUpdateScheduleDay}
        onPrint={selectedEkstra && schoolProfile ? handleDownloadPdf : undefined}
        printLabel="Unduh PDF"
        isPrinting={downloadingPdf}
        actions={
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#E0F2FE] p-1">
            <button
              type="button"
              onClick={() => {
                setViewMode('input');
                setInputSubMode('matrix');
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                viewMode === 'input' && inputSubMode === 'matrix'
                  ? 'bg-white text-[#0F172A] shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              <PencilLine className="h-3.5 w-3.5" strokeWidth={1.75} />
              Matriks Tabel
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('input');
                setInputSubMode('per-pertemuan');
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                viewMode === 'input' && inputSubMode === 'per-pertemuan'
                  ? 'bg-white text-[#0F172A] shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              <CheckCheck className="h-3.5 w-3.5" strokeWidth={1.75} />
              Input Per Pertemuan
            </button>
            <button
              type="button"
              onClick={() => setViewMode('preview')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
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
        <div className="no-print rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-3 text-xs text-[#059669]">
          {notice}
        </div>
      )}

      {!selectedEkstra ? (
        <div className="no-print rounded-xl border border-[#BAE6FD] bg-white p-10 text-center text-sm text-[#64748B]">
          Pilih ekstrakurikuler untuk melihat daftar hadir siswa.
        </div>
      ) : (
        <>
          {viewMode === 'input' && (
            <section className="no-print overflow-hidden rounded-xl border border-[#BAE6FD] bg-white">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#BAE6FD] px-6 py-4">
                <div>
                  <h2 className="text-base font-semibold text-[#0F172A]">
                    Absen Siswa — {selectedEkstra.nama_ekstra} (Kelas {effectiveKelasLabel})
                  </h2>
                  <p className="mt-0.5 text-xs text-[#64748B] tabular-nums">
                    {coachProfile ? `${coachProfile.nama} · ` : ''}
                    {students.length} siswa · {activeMeetings.length} pertemuan efektif ({getMonthYearLabel(bulanTahun)})
                    {selectedEkstra.jam_pelaksanaan
                      ? ` · Jam ${selectedEkstra.jam_pelaksanaan}`
                      : ''}
                    {holidayMeetingsCount > 0 ? (
                      <span className="text-[#DC2626]"> · {holidayMeetingsCount} tanggal merah</span>
                    ) : null}
                    {records.length > 0 ? ` · ${records.length} catatan tersimpan` : ''}
                  </p>
                </div>

                {!isReadOnly ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={loading || students.length === 0 || activeMeetings.length === 0}
                      onClick={handleRapelAllMonth}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] px-3 py-2 text-xs font-medium text-[#059669] transition-colors hover:bg-[#D1FAE5] disabled:opacity-60 whitespace-nowrap"
                    >
                      <CheckCheck className="h-3.5 w-3.5" strokeWidth={1.75} />
                      Rapel: Semua Hadir (1 Bulan)
                    </button>
                    <button
                      type="button"
                      disabled={saving || loading || students.length === 0}
                      onClick={handleSave}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-60 ${
                        hasUnsaved
                          ? 'bg-[#0EA5E9] text-white hover:bg-[#0284C7]'
                          : 'border border-[#BAE6FD] bg-white text-[#0F172A] hover:bg-[#F0F9FF]'
                      }`}
                    >
                      <Save className="h-3.5 w-3.5" strokeWidth={1.75} />
                      {saving ? 'Menyimpan...' : hasUnsaved ? 'Simpan Perubahan' : 'Tersimpan'}
                    </button>
                  </div>
                ) : (
                  <span className="text-xs font-medium text-[#0369A1]">Mode Monitoring</span>
                )}
              </div>

              <div className="overflow-x-auto">
                {loading && students.length === 0 ? (
                  <div className="py-10 text-center text-sm text-[#64748B]">
                    Memuat anggota siswa & absensi...
                  </div>
                ) : (
                  <table
                    className={`smooth-appear w-full border-collapse text-sm ${
                      meetings.length >= 6 ? 'min-w-[1180px]' : 'min-w-[820px]'
                    }`}
                  >
                    <thead>
                      <tr className="bg-[#F0F9FF] text-xs font-medium text-[#475569]">
                        <th className="border-b border-r border-[#BAE6FD] px-3 py-3 text-center w-10">
                          NO
                        </th>
                        <th className="border-b border-r border-[#BAE6FD] px-4 py-3 text-left min-w-[200px]">
                          NAMA SISWA
                        </th>
                        {meetings.map((m) => {
                          const holiday = holidayByDate[m.isoDate];
                          return (
                            <th
                              key={m.isoDate}
                              title={holiday ? `Libur: ${holiday.keterangan}` : undefined}
                              className={`border-b border-r px-2 py-2.5 text-center ${
                                holiday
                                  ? 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]'
                                  : 'border-[#BAE6FD]'
                              }`}
                            >
                              <div
                                className={`whitespace-nowrap font-semibold tabular-nums ${
                                  holiday ? 'text-[#B91C1C]' : 'text-[#0F172A]'
                                }`}
                              >
                                {m.shortDayDate}
                              </div>
                              {holiday ? (
                                <div className="mt-1 inline-block rounded border border-[#FECACA] bg-[#FEE2E2]/80 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#B91C1C] whitespace-nowrap">
                                  Libur
                                </div>
                              ) : !isReadOnly ? (
                                <button
                                  type="button"
                                  onClick={() => handleSetColumnAllH(m.isoDate)}
                                  className="mt-1 rounded border border-[#A7F3D0] bg-[#ECFDF5] px-2 py-0.5 text-[10px] font-medium text-[#059669] hover:bg-[#D1FAE5] whitespace-nowrap"
                                >
                                  Semua H
                                </button>
                              ) : null}
                            </th>
                          );
                        })}
                        <th className="border-b border-[#BAE6FD] px-3 py-3 text-center w-32">
                          H / I / S / A
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E0F2FE]">
                      {students.map((stu, idx) => {
                        let cH = 0;
                        let cI = 0;
                        let cS = 0;
                        let cA = 0;
                        activeMeetings.forEach((m) => {
                          const s = draftMap[`${stu.id}__${m.isoDate}`];
                          if (s === AttendanceStatus.HADIR) cH++;
                          else if (s === AttendanceStatus.IZIN) cI++;
                          else if (s === AttendanceStatus.SAKIT) cS++;
                          else if (s === AttendanceStatus.ALPA) cA++;
                        });

                        return (
                          <tr key={stu.id} className="hover:bg-[#F0F9FF]/70">
                            <td className="border-r border-[#BAE6FD] px-3 py-2.5 text-center text-xs text-[#64748B] tabular-nums">
                              {idx + 1}
                            </td>
                            <td className="border-r border-[#BAE6FD] px-4 py-2.5">
                              <div className="font-medium text-[#0F172A]">{stu.nama}</div>
                              <div className="text-[11px] text-[#64748B]">
                                Kelas {stu.kelas}
                                {stu.nis ? ` · NIS ${stu.nis}` : ''}
                              </div>
                            </td>
                            {meetings.map((m) => {
                              const holiday = holidayByDate[m.isoDate];
                              if (holiday) {
                                // Gabungkan satu kolom penuh menjadi blok tipis merah dengan keterangan libur
                                if (idx !== 0) return null;
                                return (
                                  <td
                                    key={m.isoDate}
                                    rowSpan={students.length}
                                    className="border-r border-[#FECACA] bg-[#FEF2F2] px-2.5 py-4 text-center align-middle"
                                  >
                                    <div className="mx-auto flex max-w-[116px] flex-col items-center justify-center gap-1.5 rounded-lg border border-[#FECACA] bg-[#FEE2E2]/45 px-2.5 py-3 text-[#B91C1C]">
                                      <span className="text-[10px] font-bold uppercase tracking-wider">
                                        Libur
                                      </span>
                                      <span className="text-xs font-medium leading-snug">
                                        {holiday.keterangan}
                                      </span>
                                    </div>
                                  </td>
                                );
                              }
                              const currentStatus = draftMap[`${stu.id}__${m.isoDate}`];
                              const matchedOpt = STATUS_OPTIONS.find((opt) => opt.value === currentStatus);
                              return (
                                <td key={m.isoDate} className="border-r border-[#BAE6FD] px-2 py-2">
                                  {isReadOnly ? (
                                    <div className="flex items-center justify-center">
                                      {matchedOpt ? (
                                        <span
                                          className={`inline-flex h-7 w-7 items-center justify-center rounded-md border text-[11px] ${matchedOpt.activeClass}`}
                                        >
                                          {matchedOpt.label}
                                        </span>
                                      ) : (
                                        <span className="text-xs text-[#94A3B8]">-</span>
                                      )}
                                    </div>
                                  ) : (
                                    <div className="flex items-center justify-center gap-1">
                                      {STATUS_OPTIONS.map((opt) => {
                                        const isSelected = currentStatus === opt.value;
                                        return (
                                          <button
                                            key={opt.value}
                                            type="button"
                                            onClick={() => handleSetCell(stu.id, m.isoDate, opt.value)}
                                            className={`h-7 w-7 rounded-md border text-[11px] transition-colors ${
                                              isSelected ? opt.activeClass : opt.inactiveClass
                                            }`}
                                          >
                                            {opt.label}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  )}
                                </td>
                              );
                            })}
                            <td className="px-3 py-2.5 text-center text-xs tabular-nums">
                              <span className="font-semibold text-[#059669]">{cH}</span>
                              <span className="mx-1 text-[#CBD5E1]">/</span>
                              <span className="font-medium text-[#D97706]">{cI}</span>
                              <span className="mx-1 text-[#CBD5E1]">/</span>
                              <span className="font-medium text-[#0284C7]">{cS}</span>
                              <span className="mx-1 text-[#CBD5E1]">/</span>
                              <span className="font-medium text-[#DC2626]">{cA}</span>
                            </td>
                          </tr>
                        );
                      })}
                      {students.length === 0 && (
                        <tr>
                          <td
                            colSpan={meetings.length + 3}
                            className="px-6 py-10 text-center text-sm text-[#64748B]"
                          >
                            Belum ada anggota siswa pada ekstrakurikuler ini.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                )}
              </div>
            </section>
          )}

          {schoolProfile && viewMode === 'preview' && (
            <A4ScaledPreview pageCount={previewPageCount} className="no-print">
              <StudentAttendancePrintDoc
                schoolProfile={schoolProfile}
                ekstra={selectedEkstra}
                kelasLabel={effectiveKelasLabel}
                bulanTahun={bulanTahun}
                meetings={meetings}
                holidays={holidays}
                students={students}
                attendanceLookup={attendanceLookupForPrint}
                coachProfile={coachProfile}
                coachProfiles={assignedCoaches}
                headmasterProfile={headmasterProfile}
                showTtdPng={showTtdPng}
                onPageCountChange={setPreviewPageCount}
              />
            </A4ScaledPreview>
          )}

          {schoolProfile && (
            <div className="hidden print:block">
              <StudentAttendancePrintDoc
                schoolProfile={schoolProfile}
                ekstra={selectedEkstra}
                kelasLabel={effectiveKelasLabel}
                bulanTahun={bulanTahun}
                meetings={meetings}
                holidays={holidays}
                students={students}
                attendanceLookup={attendanceLookupForPrint}
                coachProfile={coachProfile}
                coachProfiles={assignedCoaches}
                headmasterProfile={headmasterProfile}
                showTtdPng={showTtdPng}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
