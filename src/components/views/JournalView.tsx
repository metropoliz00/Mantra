import {
  Camera,
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  Loader2,
  Plus,
  Printer,
  UploadCloud,
  X,
} from 'lucide-react';
import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { A4ScaledPreview } from '@/src/components/ui/A4ScaledPreview';
import { EkstraMonthToolbar } from '@/src/components/ui/EkstraMonthToolbar';
import { JournalPrintDoc } from '@/src/components/ui/PrintDocuments';
import { SupabaseErrorAlert } from '@/src/components/ui/SupabaseErrorAlert';
import {
  formatActiveCoachLabel,
  formatKelasScopeLabel,
  getAssignedClassesForCoach,
  getCoachRoleTitle,
  getSharedClassCoaches,
  parseClassScopeInput,
  studentMatchesAssignedClasses,
} from '@/src/lib/classScope';
import {
  fetchJournals,
  fetchStudentAttendance,
  fetchStudentsByEkstra,
  upsertCoachAttendanceBatch,
  upsertJournal,
} from '@/src/lib/dataService';
import { compressAndUploadJournalPhoto, formatBytes } from '@/src/lib/imageUpload';
import { downloadJournalPdf } from '@/src/lib/pdfExport';
import {
  buildMeetingDateFromIso,
  formatScheduleDaysLabel,
  getMeetingClass,
  getMonthYearLabel,
  getScheduledMeetingsForMonth,
} from '@/src/lib/schedule';
import { loadViewSnapshot, saveViewSnapshot } from '@/src/lib/session';
import {
  AttendanceStatus,
  DayNameId,
  Extracurricular,
  JournalEntry,
  MantraProfile,
  SchoolProfile,
  Student,
  StudentAttendance,
  UserRole,
} from '@/src/types/mantra';

interface JournalViewProps {
  user: MantraProfile;
  schoolProfile: SchoolProfile | null;
  ekstras: Extracurricular[];
  profiles: MantraProfile[];
  selectedEkstraId: string;
  onSelectEkstra: (id: string) => void;
  bulanTahun: string;
  onSelectBulanTahun: (val: string) => void;
  onUpdateScheduleDay: (ekstraId: string, day: DayNameId) => void;
  onJournalsChanged?: () => void;
  showTtdPng: boolean;
}

interface DraftModalState {
  pertemuanKe: number;
  tanggal: string;
  hariBulanLabel: string;
  kelas: string;
  uraian: string;
  jumlahHadir: number;
  keterangan: string;
  fotoUrl: string;
  isTambahan: boolean;
  lockedDate: boolean;
  existingId?: string;
}

interface JournalViewSnapshot {
  journals: JournalEntry[];
  studentAttendance: StudentAttendance[];
  students?: Student[];
}

export function JournalView({
  user,
  schoolProfile,
  ekstras,
  profiles,
  selectedEkstraId,
  onSelectEkstra,
  bulanTahun,
  onSelectBulanTahun,
  onUpdateScheduleDay,
  onJournalsChanged,
  showTtdPng,
}: JournalViewProps) {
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

  const sharedCoaches = useMemo(
    () => getSharedClassCoaches(coachProfile, assignedCoaches, selectedEkstraId),
    [coachProfile, assignedCoaches, selectedEkstraId]
  );
  const sharedCoachIds = useMemo(
    () => sharedCoaches.map((c) => c.user_id).filter(Boolean),
    [sharedCoaches]
  );
  const sharedCoachIdsKey = [...sharedCoachIds].sort().join('|');

  const cacheKey = selectedEkstraId
    ? `journal:${user.user_id}:${selectedEkstraId}:${bulanTahun}:${sharedCoachIdsKey || coachProfile?.user_id || ''}`
    : '';
  const initialCached = cacheKey ? loadViewSnapshot<JournalViewSnapshot>(cacheKey) : null;

  const [journals, setJournals] = useState<JournalEntry[]>(() => initialCached?.journals ?? []);
  const [studentAttendance, setStudentAttendance] = useState<StudentAttendance[]>(
    () => initialCached?.studentAttendance ?? []
  );
  const [students, setStudents] = useState<Student[]>(() => initialCached?.students ?? []);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Modal input/edit per pertemuan
  const [modal, setModal] = useState<DraftModalState | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadStatusText, setUploadStatusText] = useState('');
  const [uploadSizeComparison, setUploadSizeComparison] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Target cetak (single pertemuan atau semua bulan ini)
  const [printEntries, setPrintEntries] = useState<JournalEntry[]>([]);
  const [printPreviewOpen, setPrintPreviewOpen] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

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

  const assignedClasses = useMemo(
    () => getAssignedClassesForCoach(coachProfile, selectedEkstraId),
    [coachProfile, selectedEkstraId]
  );

  const effectiveKelasLabel = formatKelasScopeLabel(assignedClasses, selectedEkstra?.kelas);

  const scheduledMeetings = useMemo(() => {
    if (!selectedEkstra) return [];
    return getScheduledMeetingsForMonth(selectedEkstra, bulanTahun);
  }, [selectedEkstra, bulanTahun]);

  // Gabungkan jurnal terjadwal + jurnal pengganti/tambahan
  const extraJournals = useMemo(() => {
    const scheduledIsoSet = new Set(scheduledMeetings.map((m) => m.isoDate));
    return journals.filter((j) => !scheduledIsoSet.has(j.tanggal));
  }, [journals, scheduledMeetings]);

  const userRef = useRef(user);
  userRef.current = user;
  const userEkstraKey = user.ekstra_ids.join(',');

  const assignedClassesRef = useRef(assignedClasses);
  assignedClassesRef.current = assignedClasses;
  const assignedClassesKey = assignedClasses.join('|');

  const sharedCoachIdsRef = useRef(sharedCoachIds);
  sharedCoachIdsRef.current = sharedCoachIds;

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!selectedEkstraId) {
        setJournals([]);
        setStudentAttendance([]);
        setStudents([]);
        setLoading(false);
        return;
      }
      const activeUser = userRef.current;
      const activeClasses = assignedClassesRef.current;
      const activeSharedIds = sharedCoachIdsRef.current;
      const key = `journal:${activeUser.user_id}:${selectedEkstraId}:${bulanTahun}:${
        sharedCoachIdsKey || coachProfile?.user_id || ''
      }`;
      const cached = loadViewSnapshot<JournalViewSnapshot>(key);
      if (cached) {
        setJournals((prev) =>
          JSON.stringify(prev) === JSON.stringify(cached.journals) ? prev : cached.journals
        );
        setStudentAttendance((prev) =>
          JSON.stringify(prev) === JSON.stringify(cached.studentAttendance)
            ? prev
            : cached.studentAttendance
        );
        if (cached.students) {
          setStudents((prev) =>
            JSON.stringify(prev) === JSON.stringify(cached.students) ? prev : cached.students!
          );
        }
        setLoading(false);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const [jList, aList, sList] = await Promise.all([
          fetchJournals(activeUser, bulanTahun, selectedEkstraId, undefined, {
            allowSharedEkstra: true,
            pembinaIds: activeSharedIds.length > 0 ? activeSharedIds : undefined,
          }),
          fetchStudentAttendance(activeUser, selectedEkstraId, bulanTahun),
          fetchStudentsByEkstra(activeUser, selectedEkstraId, activeClasses),
        ]);
        if (cancelled) return;
        // 1 jurnal per tanggal untuk kelompok kelas yang sama (siapa dulu yang mengisi, itu yang dipakai)
        const dedupedByDate: JournalEntry[] = [];
        const seenDates = new Set<string>();
        [...jList]
          .sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''))
          .forEach((j) => {
            if (!seenDates.has(j.tanggal)) {
              seenDates.add(j.tanggal);
              dedupedByDate.push(j);
            }
          });
        dedupedByDate.sort((a, b) => a.tanggal.localeCompare(b.tanggal));

        setJournals((prev) =>
          JSON.stringify(prev) === JSON.stringify(dedupedByDate) ? prev : dedupedByDate
        );
        setStudentAttendance((prev) =>
          JSON.stringify(prev) === JSON.stringify(aList) ? prev : aList
        );
        setStudents((prev) => (JSON.stringify(prev) === JSON.stringify(sList) ? prev : sList));
        saveViewSnapshot<JournalViewSnapshot>(key, {
          journals: dedupedByDate,
          studentAttendance: aList,
          students: sList,
        });
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Gagal memuat jurnal kegiatan.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [
    user.user_id,
    user.role,
    userEkstraKey,
    selectedEkstraId,
    bulanTahun,
    coachProfile?.user_id,
    sharedCoachIdsKey,
    assignedClassesKey,
  ]);

  const multiClassOptions = useMemo(() => {
    const set = new Set<string>();
    students.forEach((s) => {
      if (s.kelas && s.kelas.trim() && s.kelas.trim() !== '-') {
        set.add(s.kelas.trim());
      }
    });
    if (selectedEkstra?.kelas && selectedEkstra.kelas !== 'Semua') {
      parseClassScopeInput(selectedEkstra.kelas).forEach((c) => set.add(c));
    }
    assignedClasses.forEach((c) => set.add(c));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id', { numeric: true }));
  }, [students, selectedEkstra?.kelas, assignedClasses]);

  const countHadirByDate = (
    isoDate: string,
    targetClasses: string[] = assignedClasses
  ): number => {
    return studentAttendance.filter(
      (r) =>
        r.tanggal === isoDate &&
        r.status === AttendanceStatus.HADIR &&
        studentMatchesAssignedClasses(r.kelas, targetClasses)
    ).length;
  };

  const hasAssignedClassScope = assignedClasses.length > 0;

  const resolveDefaultModalClasses = (pertemuanKe?: number): string => {
    if (assignedClasses.length > 0) return assignedClasses.join(', ');
    if (selectedEkstra?.jenis === 'program_khusus' && pertemuanKe) {
      const mClass = getMeetingClass(selectedEkstra, pertemuanKe);
      if (mClass && mClass !== 'Semua' && mClass !== '-') {
        return parseClassScopeInput(mClass).join(', ');
      }
    }
    if (selectedEkstra?.kelas && selectedEkstra.kelas !== 'Semua') {
      return parseClassScopeInput(selectedEkstra.kelas).join(', ');
    }
    if (multiClassOptions.length > 0) return multiClassOptions.join(', ');
    return effectiveKelasLabel;
  };

  const openModalForMeeting = (
    pertemuanKe: number,
    isoDate: string,
    hariBulanLabel: string,
    existing?: JournalEntry,
    isTambahan = false
  ) => {
    setModalError(null);
    setUploadSizeComparison(null);
    setUploadProgress(0);
    setUploadStatusText('');

    const defaultKelas = hasAssignedClassScope
      ? assignedClasses.join(', ')
      : (existing?.kelas ?? resolveDefaultModalClasses(pertemuanKe));
    const parsedTarget =
      defaultKelas && defaultKelas !== 'Semua' ? parseClassScopeInput(defaultKelas) : assignedClasses;
    const autoHadir = countHadirByDate(isoDate, parsedTarget);
    setModal({
      pertemuanKe,
      tanggal: isoDate,
      hariBulanLabel,
      kelas: defaultKelas,
      uraian: existing?.uraian ?? '',
      jumlahHadir: existing ? existing.jumlah_hadir : autoHadir,
      keterangan: existing?.keterangan ?? '-',
      fotoUrl: existing?.foto_url ?? '',
      isTambahan: existing?.is_tambahan ?? isTambahan,
      lockedDate: !isTambahan || Boolean(existing),
      existingId: existing?.id,
    });
  };

  const openModalForExtraMeeting = () => {
    const defaultDate = `${bulanTahun}-15`;
    const nextNumber = scheduledMeetings.length + extraJournals.length + 1;
    const info = buildMeetingDateFromIso(defaultDate, nextNumber);
    setModalError(null);
    setUploadSizeComparison(null);
    setUploadProgress(0);
    setUploadStatusText('');
    const defaultKelas = hasAssignedClassScope
      ? assignedClasses.join(', ')
      : resolveDefaultModalClasses(nextNumber);
    const parsedTarget =
      defaultKelas && defaultKelas !== 'Semua' ? parseClassScopeInput(defaultKelas) : assignedClasses;
    setModal({
      pertemuanKe: nextNumber,
      tanggal: info.isoDate,
      hariBulanLabel: info.printLabel,
      kelas: defaultKelas,
      uraian: '',
      jumlahHadir: countHadirByDate(info.isoDate, parsedTarget),
      keterangan: '-',
      fotoUrl: '',
      isTambahan: true,
      lockedDate: false,
    });
  };

  const toggleModalClass = (clsName: string) => {
    setModal((prev) => {
      if (!prev) return prev;
      const current = prev.kelas === 'Semua' ? [] : parseClassScopeInput(prev.kelas);
      const exists = current.some((c) => c.toUpperCase() === clsName.toUpperCase());
      const nextList = exists
        ? current.filter((c) => c.toUpperCase() !== clsName.toUpperCase())
        : [...current, clsName];
      nextList.sort((a, b) => a.localeCompare(b, 'id', { numeric: true }));
      const nextHadir =
        nextList.length > 0 ? countHadirByDate(prev.tanggal, nextList) : 0;
      return {
        ...prev,
        kelas: nextList.join(', '),
        jumlahHadir: nextHadir,
      };
    });
  };

  const handlePhotoChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file || !modal || !selectedEkstra) return;
    setModalError(null);
    setUploadSizeComparison(null);

    try {
      setUploadingPhoto(true);
      const res = await compressAndUploadJournalPhoto(
        file,
        selectedEkstra.id,
        modal.tanggal,
        (pct, label) => {
          setUploadProgress(pct);
          setUploadStatusText(label);
        }
      );
      setModal((prev) => (prev ? { ...prev, fotoUrl: res.url } : prev));
      setUploadSizeComparison(
        `${formatBytes(res.originalSize)} → ${formatBytes(res.compressedSize)} · ${
          res.isLocalFallback ? 'Pratinjau lokal WebP' : 'Tersimpan di database'
        }`
      );
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Gagal memproses foto dokumentasi.');
    } finally {
      setUploadingPhoto(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSaveModal = async (event: FormEvent) => {
    event.preventDefault();
    if (!modal || !selectedEkstra) return;
    setModalError(null);

    if (!modal.uraian.trim()) {
      setModalError('Uraian kegiatan wajib diisi.');
      return;
    }

    if (!modal.fotoUrl.trim()) {
      setModalError(
        'WAJIB mengunggah foto dokumentasi kegiatan sebelum menyimpan jurnal pertemuan ini.'
      );
      return;
    }

    setSaving(true);
    try {
      const targetBulan = modal.tanggal.slice(0, 7) || bulanTahun;
      const dateInfo = buildMeetingDateFromIso(modal.tanggal, modal.pertemuanKe);
      await upsertJournal(user, {
        id: modal.existingId,
        ekstra_id: selectedEkstra.id,
        pembina_id: coachProfile?.user_id || user.user_id,
        kelas: modal.kelas.trim() || effectiveKelasLabel,
        bulan_tahun: targetBulan,
        pertemuan_ke: modal.pertemuanKe,
        tanggal: modal.tanggal,
        hari_bulan_label: dateInfo.printLabel,
        uraian: modal.uraian.trim(),
        jumlah_hadir: Math.max(0, Number(modal.jumlahHadir) || 0),
        keterangan: modal.keterangan.trim() || '-',
        foto_url: modal.fotoUrl,
        is_tambahan: modal.isTambahan,
      });

      if (user.role === UserRole.ADMIN && sharedCoachIds.length > 1) {
        try {
          await upsertCoachAttendanceBatch(
            user,
            sharedCoachIds.map((id) => ({
              ekstra_id: selectedEkstra.id,
              pembina_id: id,
              tanggal: modal.tanggal,
              bulan_tahun: targetBulan,
              status_hadir: true,
            }))
          );
        } catch (err) {
          console.warn('Gagal menandai hadir seluruh pembina/pelatih sekelas:', err);
        }
      }

      const rawRefreshed = await fetchJournals(user, bulanTahun, selectedEkstra.id, undefined, {
        allowSharedEkstra: true,
        pembinaIds: sharedCoachIds.length > 0 ? sharedCoachIds : undefined,
      });
      const refreshed: JournalEntry[] = [];
      const seenDates = new Set<string>();
      [...rawRefreshed]
        .sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''))
        .forEach((j) => {
          if (!seenDates.has(j.tanggal)) {
            seenDates.add(j.tanggal);
            refreshed.push(j);
          }
        });
      refreshed.sort((a, b) => a.tanggal.localeCompare(b.tanggal));
      setJournals(refreshed);
      if (cacheKey) {
        saveViewSnapshot<JournalViewSnapshot>(cacheKey, {
          journals: refreshed,
          studentAttendance,
          students,
        });
      }
      onJournalsChanged?.();
      const roleLabel = getCoachRoleTitle(
        selectedEkstra.jenis,
        selectedEkstra.nama_ekstra
      ).toLowerCase();
      setNotice(
        `Jurnal pertemuan ke-${modal.pertemuanKe} (${dateInfo.displayDate}) berhasil disimpan. Daftar hadir ${roleLabel} otomatis terisi Hadir.`
      );
      setModal(null);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Gagal menyimpan jurnal.');
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadJournalPdf = async (entriesToExport: JournalEntry[]) => {
    if (!selectedEkstra || !schoolProfile) return;
    if (entriesToExport.length === 0) {
      setError('Belum ada jurnal yang terisi untuk diunduh pada bulan ini.');
      return;
    }
    setDownloadingPdf(true);
    setError(null);
    setNotice(null);
    try {
      const fileName = await downloadJournalPdf({
        schoolProfile,
        ekstra: selectedEkstra,
        kelasLabel: effectiveKelasLabel,
        bulanTahun,
        entries: entriesToExport,
        coachProfile,
        coachProfiles: assignedCoaches,
        headmasterProfile,
        showTtdPng,
      });
      setNotice(`PDF berhasil diunduh: ${fileName}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat file PDF jurnal.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const triggerPrintEntries = (entriesToPrint: JournalEntry[], openPreview = false) => {
    if (entriesToPrint.length === 0) {
      setError('Belum ada jurnal yang terisi untuk dicetak pada bulan ini.');
      return;
    }
    setError(null);
    setPrintEntries(entriesToPrint);
    if (openPreview) {
      setPrintPreviewOpen(true);
    } else {
      handleDownloadJournalPdf(entriesToPrint);
    }
  };

  const sortedAllJournals = useMemo(
    () => [...journals].sort((a, b) => a.tanggal.localeCompare(b.tanggal)),
    [journals]
  );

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
        onPrint={
          selectedEkstra && schoolProfile
            ? () => triggerPrintEntries(sortedAllJournals, false)
            : undefined
        }
        printLabel="Cetak PDF"
        isPrinting={downloadingPdf}
        actions={
          selectedEkstra ? (
            <>
              {!isReadOnly && (
                <button
                  type="button"
                  onClick={openModalForExtraMeeting}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#BAE6FD] bg-white px-3 py-2 text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#F0F9FF] whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Pertemuan Pengganti
                </button>
              )}
              {schoolProfile && (
                <button
                  type="button"
                  onClick={() => triggerPrintEntries(sortedAllJournals, true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#BAE6FD] bg-white px-3 py-2 text-xs font-medium text-[#0369A1] transition-colors hover:bg-[#F0F9FF] whitespace-nowrap"
                >
                  <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Pratinjau A4
                </button>
              )}
            </>
          ) : null
        }
      />

      {error && <SupabaseErrorAlert message={error} />}

      {notice && (
        <div className="no-print flex items-center gap-2 rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-3 text-xs text-[#059669]">
          <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.75} />
          <span>{notice}</span>
        </div>
      )}

      {!selectedEkstra ? (
        <div className="no-print rounded-xl border border-[#BAE6FD] bg-white p-10 text-center text-sm text-[#64748B]">
          Pilih ekstrakurikuler untuk mengelola jurnal kegiatan bulanan.
        </div>
      ) : (
        <section className="no-print space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[#0F172A]">
                Daftar Pertemuan — {selectedEkstra.nama_ekstra} Kelas {effectiveKelasLabel} ({getMonthYearLabel(bulanTahun)})
              </h2>
              <p className="text-xs text-[#64748B] tabular-nums">
                {coachProfile
                  ? `${formatActiveCoachLabel(
                      coachProfile,
                      assignedCoaches,
                      selectedEkstraId,
                      getCoachRoleTitle(selectedEkstra?.jenis, selectedEkstra?.nama_ekstra)
                    )} · `
                  : ''}
                {sortedAllJournals.length} jurnal terisi dari {scheduledMeetings.length} jadwal
                otomatis (setiap {formatScheduleDaysLabel(selectedEkstra)}
                {selectedEkstra.target_pertemuan_bulan
                  ? ` · ${selectedEkstra.target_pertemuan_bulan}x/bln`
                  : ''}
                {selectedEkstra.jam_pelaksanaan
                  ? `, jam ${selectedEkstra.jam_pelaksanaan}`
                  : ''}
                ).
              </p>
            </div>
          </div>

          {loading && journals.length === 0 ? (
            <div className="rounded-xl border border-[#BAE6FD] bg-white p-10 text-center text-sm text-[#64748B]">
              Memuat daftar pertemuan jurnal...
            </div>
          ) : (
            <div className="smooth-appear grid grid-cols-1 gap-4 lg:grid-cols-2">
              {scheduledMeetings.map((meeting) => {
                const existing = journals.find((j) => j.tanggal === meeting.isoDate);
                const autoHadir = countHadirByDate(meeting.isoDate);

                return (
                  <article
                    key={meeting.isoDate}
                    className="flex flex-col justify-between rounded-xl border border-[#BAE6FD] bg-white p-5 transition-colors hover:border-[#BAE6FD]"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="text-xs font-medium text-[#64748B] tabular-nums">
                            Pertemuan {meeting.pertemuanKe} · {meeting.displayDate}
                          </div>
                          <h3 className="mt-0.5 text-base font-semibold text-[#0F172A]">
                            {meeting.fullDayLabel}
                          </h3>
                        </div>
                        <span
                          className={`rounded-lg border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                            existing
                              ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#059669]'
                              : 'border-[#BAE6FD] bg-[#F0F9FF] text-[#64748B]'
                          }`}
                        >
                          {existing ? 'Sudah Diisi' : 'Belum Diisi'}
                        </span>
                      </div>

                      {existing ? (
                        <div className="mt-4 flex gap-4">
                          {existing.foto_url && (
                            <img
                              src={existing.foto_url}
                              alt={`Dokumentasi pertemuan ${meeting.pertemuanKe}`}
                              referrerPolicy="no-referrer"
                              className="h-20 w-28 shrink-0 rounded-lg border border-[#BAE6FD] object-cover"
                            />
                          )}
                          <div className="min-w-0 flex-1 space-y-1">
                            <p className="line-clamp-3 text-sm leading-relaxed text-[#475569]">
                              {existing.uraian}
                            </p>
                            <div className="text-xs text-[#64748B] tabular-nums">
                              Kelas <span className="font-medium text-[#0F172A]">{existing.kelas || selectedEkstra.kelas}</span>
                              {' · '}Hadir: <span className="font-medium text-[#0F172A]">{existing.jumlah_hadir} siswa</span>
                              {existing.keterangan && existing.keterangan !== '-'
                                ? ` · ${existing.keterangan}`
                                : ''}
                              {sharedCoaches.length > 1 &&
                                (() => {
                                  const authorIdx = assignedCoaches.findIndex(
                                    (c) => c.user_id === existing.pembina_id
                                  );
                                  if (authorIdx < 0) return null;
                                  const roleTitle = getCoachRoleTitle(
                                    selectedEkstra.jenis,
                                    selectedEkstra.nama_ekstra
                                  );
                                  const authorLabel =
                                    roleTitle === 'Pelatih'
                                      ? assignedCoaches[authorIdx].nama
                                      : `${roleTitle} ${authorIdx + 1}`;
                                  return ` · Diisi ${authorLabel}`;
                                })()}
                            </div>
                          </div>
                        </div>
                      ) : (
                        <p className="mt-4 text-sm text-[#64748B]">
                          Belum ada uraian dan foto dokumentasi. Kehadiran tercatat otomatis:{' '}
                          <span className="font-medium text-[#0F172A] tabular-nums">
                            {autoHadir} siswa hadir
                          </span>
                          .
                        </p>
                      )}
                    </div>

                    <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-[#F1F5F9] pt-4">
                      {existing && (
                        <button
                          type="button"
                          onClick={() => triggerPrintEntries([existing], true)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#BAE6FD] bg-white px-3 py-1.5 text-xs font-medium text-[#475569] transition-colors hover:bg-[#F0F9FF] hover:text-[#0F172A] whitespace-nowrap"
                        >
                          <Printer className="h-3.5 w-3.5" strokeWidth={1.75} />
                          Cetak Pertemuan Ini
                        </button>
                      )}
                      {!isReadOnly && (
                        <button
                          type="button"
                          onClick={() =>
                            openModalForMeeting(
                              meeting.pertemuanKe,
                              meeting.isoDate,
                              meeting.printLabel,
                              existing,
                              false
                            )
                          }
                          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                            existing
                              ? 'border border-[#BAE6FD] bg-white text-[#0F172A] hover:bg-[#F0F9FF]'
                              : 'bg-[#0EA5E9] text-white hover:bg-[#0284C7]'
                          }`}
                        >
                          <Edit3 className="h-3.5 w-3.5" strokeWidth={1.75} />
                          {existing ? 'Edit Jurnal' : 'Isi Jurnal'}
                        </button>
                      )}
                      {isReadOnly && !existing && (
                        <span className="text-xs text-[#94A3B8]">Belum ada laporan</span>
                      )}
                    </div>
                  </article>
                );
              })}

              {/* Kartu Pertemuan Pengganti / Tambahan */}
              {extraJournals.map((extra) => (
                <article
                  key={extra.id}
                  className="flex flex-col justify-between rounded-xl border border-[#7DD3FC] bg-white p-5"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-xs font-medium text-[#0284C7] tabular-nums">
                          Pertemuan Tambahan {extra.pertemuan_ke} · {extra.tanggal}
                        </div>
                        <h3 className="mt-0.5 text-base font-semibold text-[#0F172A]">
                          {extra.hari_bulan_label}
                        </h3>
                      </div>
                      <span className="rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] px-2.5 py-1 text-xs font-medium text-[#059669] whitespace-nowrap">
                        Sudah Diisi
                      </span>
                    </div>

                    <div className="mt-4 flex gap-4">
                      {extra.foto_url && (
                        <img
                          src={extra.foto_url}
                          alt={`Dokumentasi tambahan ${extra.pertemuan_ke}`}
                          referrerPolicy="no-referrer"
                          className="h-20 w-28 shrink-0 rounded-lg border border-[#BAE6FD] object-cover"
                        />
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="line-clamp-3 text-sm leading-relaxed text-[#475569]">
                          {extra.uraian}
                        </p>
                        <div className="text-xs text-[#64748B] tabular-nums">
                          Kelas <span className="font-medium text-[#0F172A]">{extra.kelas || selectedEkstra.kelas}</span>
                          {' · '}Hadir: <span className="font-medium text-[#0F172A]">{extra.jumlah_hadir} siswa</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-[#F1F5F9] pt-4">
                    <button
                      type="button"
                      onClick={() => triggerPrintEntries([extra], true)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#BAE6FD] bg-white px-3 py-1.5 text-xs font-medium text-[#475569] hover:bg-[#F0F9FF] whitespace-nowrap"
                    >
                      <Printer className="h-3.5 w-3.5" strokeWidth={1.75} />
                      Cetak Pertemuan Ini
                    </button>
                    {!isReadOnly && (
                      <button
                        type="button"
                        onClick={() =>
                          openModalForMeeting(
                            extra.pertemuan_ke,
                            extra.tanggal,
                            extra.hari_bulan_label,
                            extra,
                            true
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#BAE6FD] bg-white px-3.5 py-1.5 text-xs font-medium text-[#0F172A] hover:bg-[#F0F9FF] whitespace-nowrap"
                      >
                        <Edit3 className="h-3.5 w-3.5" strokeWidth={1.75} />
                        Edit Jurnal
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Dokumen Cetak Tersembunyi (untuk window.print() langsung "Cetak Semua Jurnal Bulan Ini") */}
      {selectedEkstra && schoolProfile && (
        <div className="hidden print:block">
          <JournalPrintDoc
            schoolProfile={schoolProfile}
            ekstra={selectedEkstra}
            kelasLabel={effectiveKelasLabel}
            bulanTahun={bulanTahun}
            entries={printEntries.length > 0 ? printEntries : sortedAllJournals}
            coachProfile={coachProfile}
            coachProfiles={assignedCoaches}
            headmasterProfile={headmasterProfile}
            showTtdPng={showTtdPng}
          />
        </div>
      )}

      {/* Modal Pratinjau Cetak Per Pertemuan */}
      {printPreviewOpen && selectedEkstra && schoolProfile && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 p-4">
          <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-[#BAE6FD] bg-white shadow-lg">
            <div className="flex items-center justify-between border-b border-[#BAE6FD] px-5 py-3.5">
              <div className="text-sm font-semibold text-[#0F172A]">
                Pratinjau Cetak Jurnal ({printEntries.length} halaman A4)
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={downloadingPdf}
                  onClick={() => handleDownloadJournalPdf(printEntries)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0EA5E9] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#0284C7] disabled:opacity-60 whitespace-nowrap"
                >
                  {downloadingPdf ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
                  ) : (
                    <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
                  )}
                  {downloadingPdf ? 'Membuat PDF...' : 'Unduh PDF'}
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  title="Cetak lewat dialog browser"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#BAE6FD] bg-white px-3 py-1.5 text-xs font-medium text-[#0369A1] hover:bg-[#F0F9FF] whitespace-nowrap"
                >
                  <Printer className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Cetak
                </button>
                <button
                  type="button"
                  onClick={() => setPrintPreviewOpen(false)}
                  className="rounded-lg p-1.5 text-[#64748B] hover:bg-[#E0F2FE]"
                  aria-label="Tutup pratinjau"
                >
                  <X className="h-4 w-4" strokeWidth={1.75} />
                </button>
              </div>
            </div>
            <div className="overflow-y-auto bg-[#F0F9FF] p-4">
              <A4ScaledPreview pageCount={printEntries.length}>
                <JournalPrintDoc
                  schoolProfile={schoolProfile}
                  ekstra={selectedEkstra}
                  kelasLabel={effectiveKelasLabel}
                  bulanTahun={bulanTahun}
                  entries={printEntries}
                  coachProfile={coachProfile}
                  coachProfiles={assignedCoaches}
                  headmasterProfile={headmasterProfile}
                  showTtdPng={showTtdPng}
                />
              </A4ScaledPreview>
            </div>
          </div>
        </div>
      )}

      {/* Modal Input / Edit Jurnal Per Pertemuan */}
      {modal && selectedEkstra && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 p-4">
          <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[#BAE6FD] bg-white shadow-lg">
            <div className="flex items-center justify-between border-b border-[#BAE6FD] px-6 py-4">
              <div>
                <h3 className="text-base font-semibold text-[#0F172A]">
                  {modal.existingId ? 'Edit Jurnal Kegiatan' : 'Isi Jurnal Kegiatan'}
                </h3>
                <p className="text-xs text-[#64748B]">
                  {selectedEkstra.nama_ekstra} · Kelas {effectiveKelasLabel}
                  {selectedEkstra.jam_pelaksanaan
                    ? ` · Jam ${selectedEkstra.jam_pelaksanaan}`
                    : ''}
                  {coachProfile
                    ? ` · ${formatActiveCoachLabel(
                        coachProfile,
                        assignedCoaches,
                        selectedEkstraId,
                        getCoachRoleTitle(selectedEkstra?.jenis, selectedEkstra?.nama_ekstra)
                      )}`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModal(null)}
                className="rounded-lg p-1.5 text-[#64748B] hover:bg-[#E0F2FE]"
                aria-label="Tutup modal"
              >
                <X className="h-5 w-5" strokeWidth={1.75} />
              </button>
            </div>

            <form onSubmit={handleSaveModal} className="overflow-y-auto p-6 space-y-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#475569]">
                    Pertemuan Ke-
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={modal.pertemuanKe}
                    readOnly={modal.lockedDate}
                    onChange={(e) =>
                      setModal((prev) =>
                        prev ? { ...prev, pertemuanKe: Number(e.target.value) || 1 } : prev
                      )
                    }
                    className="w-full rounded-lg border border-[#BAE6FD] bg-white px-3 py-2 text-sm text-[#0F172A] tabular-nums read-only:bg-[#F0F9FF] read-only:text-[#475569]"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#475569]">
                    Tanggal Pertemuan
                  </label>
                  <input
                    type="date"
                    value={modal.tanggal}
                    readOnly={modal.lockedDate}
                    onChange={(e) => {
                      const nextIso = e.target.value;
                      if (!nextIso) return;
                      const info = buildMeetingDateFromIso(nextIso, modal.pertemuanKe);
                      setModal((prev) => {
                        if (!prev) return prev;
                        const activeTarget =
                          prev.kelas && prev.kelas !== 'Semua'
                            ? parseClassScopeInput(prev.kelas)
                            : assignedClasses;
                        return {
                          ...prev,
                          tanggal: nextIso,
                          hariBulanLabel: info.printLabel,
                          jumlahHadir: countHadirByDate(nextIso, activeTarget),
                        };
                      });
                    }}
                    className="w-full rounded-lg border border-[#BAE6FD] bg-white px-3 py-2 text-sm text-[#0F172A] tabular-nums read-only:bg-[#F0F9FF] read-only:text-[#475569]"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#0F172A]">
                    Kelas <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    readOnly={hasAssignedClassScope}
                    value={modal.kelas}
                    onChange={(e) => {
                      if (hasAssignedClassScope) return;
                      setModal((prev) => (prev ? { ...prev, kelas: e.target.value } : prev));
                    }}
                    placeholder="Contoh: 1, 2, 3"
                    className="w-full rounded-lg border border-[#BAE6FD] bg-white px-3 py-2 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0EA5E9] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20 read-only:bg-[#F0F9FF] read-only:text-[#475569]"
                  />
                </div>

                {!hasAssignedClassScope && multiClassOptions.length > 1 && (
                  <div className="sm:col-span-3 rounded-lg border border-[#BAE6FD] bg-[#F8FDFF] p-3">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[#0C4A6E]">
                        Pilih Kelas pada Pertemuan Ini (bisa beberapa kelas):
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const allStr = multiClassOptions.join(', ');
                          setModal((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  kelas: allStr,
                                  jumlahHadir: countHadirByDate(prev.tanggal, multiClassOptions),
                                }
                              : prev
                          );
                        }}
                        className="text-[11px] font-medium text-[#0284C7] hover:underline"
                      >
                        Pilih Semua ({multiClassOptions.length} kelas)
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {multiClassOptions.map((cls) => {
                        const selectedList =
                          modal.kelas === 'Semua' ? [] : parseClassScopeInput(modal.kelas);
                        const active = selectedList.some(
                          (item) => item.toUpperCase() === cls.toUpperCase()
                        );
                        return (
                          <button
                            key={cls}
                            type="button"
                            onClick={() => toggleModalClass(cls)}
                            className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                              active
                                ? 'border-[#0284C7] bg-[#0EA5E9] text-white'
                                : 'border-[#BAE6FD] bg-white text-[#475569] hover:bg-[#F0F9FF]'
                            }`}
                          >
                            {/^(kelas|kls)\b/i.test(cls) ? cls : `Kelas ${cls}`}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#0F172A]">
                  Uraian Kegiatan <span className="text-[#DC2626]">*</span>
                </label>
                <textarea
                  rows={4}
                  required
                  value={modal.uraian}
                  onChange={(e) =>
                    setModal((prev) => (prev ? { ...prev, uraian: e.target.value } : prev))
                  }
                  placeholder="Tuliskan materi latihan, jalannya kegiatan, dan evaluasi singkat..."
                  className="w-full rounded-lg border border-[#BAE6FD] bg-white px-3 py-2 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0EA5E9] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#0F172A]">
                    Jumlah Kehadiran Siswa
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={modal.jumlahHadir}
                    onChange={(e) =>
                      setModal((prev) =>
                        prev ? { ...prev, jumlahHadir: Math.max(0, Number(e.target.value) || 0) } : prev
                      )
                    }
                    className="w-full rounded-lg border border-[#BAE6FD] bg-white px-3 py-2 text-sm text-[#0F172A] tabular-nums focus:border-[#0EA5E9] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
                  />
                  <p className="mt-1 text-[11px] text-[#64748B]">
                    Otomatis dihitung dari siswa berstatus H pada kelas terpilih (
                    {countHadirByDate(
                      modal.tanggal,
                      modal.kelas && modal.kelas !== 'Semua'
                        ? parseClassScopeInput(modal.kelas)
                        : assignedClasses
                    )}{' '}
                    siswa).
                  </p>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#0F172A]">
                    Keterangan
                  </label>
                  <input
                    type="text"
                    value={modal.keterangan}
                    onChange={(e) =>
                      setModal((prev) => (prev ? { ...prev, keterangan: e.target.value } : prev))
                    }
                    placeholder="-"
                    className="w-full rounded-lg border border-[#BAE6FD] bg-white px-3 py-2 text-sm text-[#0F172A] focus:border-[#0EA5E9] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
                  />
                </div>
              </div>

              {/* WAJIB Upload Foto Dokumentasi */}
              <div className="space-y-2.5">
                <div>
                  <label className="text-xs font-medium text-[#0F172A]">
                    Foto Dokumentasi Kegiatan <span className="text-[#DC2626]">* (Wajib)</span>
                  </label>
                </div>

                <div className="overflow-hidden rounded-xl border border-[#BAE6FD] bg-[#F0F9FF]">
                  {modal.fotoUrl ? (
                    <div className="flex flex-col items-center justify-center bg-white p-3">
                      <img
                        src={modal.fotoUrl}
                        alt="Pratinjau foto dokumentasi"
                        referrerPolicy="no-referrer"
                        className="max-h-56 w-full rounded-lg object-contain"
                      />
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center gap-2 py-8 px-4 text-center">
                      <Camera className="h-8 w-8 text-[#94A3B8]" strokeWidth={1.5} />
                      <div className="text-xs text-[#64748B]">
                        Belum ada foto dokumentasi untuk pertemuan ini
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#BAE6FD] bg-[#F0F9FF] px-4 py-3">
                    <div className="text-xs text-[#475569]">
                      {uploadingPhoto ? (
                        <span>
                          {uploadStatusText} ({uploadProgress}%)
                        </span>
                      ) : uploadSizeComparison ? (
                        <span className="inline-flex items-center gap-1.5 font-medium text-[#059669]">
                          <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                          {uploadSizeComparison}
                        </span>
                      ) : modal.fotoUrl ? (
                        <span>Foto tersimpan di database</span>
                      ) : (
                        <span>Pilih foto JPG / PNG / WebP</span>
                      )}
                    </div>

                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handlePhotoChange}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={uploadingPhoto}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#BAE6FD] bg-white px-3 py-1.5 text-xs font-medium text-[#0F172A] hover:bg-[#E0F2FE] disabled:opacity-60 whitespace-nowrap"
                    >
                      <UploadCloud className="h-3.5 w-3.5 text-[#0284C7]" strokeWidth={1.75} />
                      {modal.fotoUrl ? 'Ganti Foto' : 'Unggah Foto'}
                    </button>
                  </div>
                </div>

                {uploadingPhoto && (
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                    <div
                      className="h-full bg-[#0EA5E9] transition-all duration-200"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                )}
              </div>

              {modalError && <SupabaseErrorAlert message={modalError} />}

              <div className="flex items-center justify-end gap-2 border-t border-[#BAE6FD] pt-4">
                <button
                  type="button"
                  onClick={() => setModal(null)}
                  className="rounded-lg border border-[#BAE6FD] bg-white px-4 py-2 text-xs font-medium text-[#475569] hover:bg-[#F0F9FF]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving || uploadingPhoto}
                  className="rounded-lg bg-[#0EA5E9] px-4 py-2 text-xs font-medium text-white hover:bg-[#0284C7] disabled:opacity-60"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Jurnal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
