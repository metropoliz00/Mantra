import {
  BookOpen,
  CalendarCheck,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { SupabaseErrorAlert } from '@/src/components/ui/SupabaseErrorAlert';
import {
  formatAssignedCoachesSummary,
  parseClassScopeInput,
  studentMatchesAssignedClasses,
} from '@/src/lib/classScope';
import { generateRandomPassword, hashPassword } from '@/src/lib/crypto';
import {
  deleteProgramKhusus,
  fetchAllStudents,
  saveProfile,
  saveProgramKhusus,
} from '@/src/lib/dataService';
import {
  DAY_OPTIONS,
  DEFAULT_MENGAJI_MEETING_CLASSES,
  DEFAULT_MENGAJI_MEETING_DAYS,
  formatScheduleDaysLabel,
  getMeetingClass,
  getMeetingDay,
  getScheduleDays,
} from '@/src/lib/schedule';
import {
  AppView,
  DayNameId,
  Extracurricular,
  MantraProfile,
  Student,
  Teacher,
  UserRole,
} from '@/src/types/mantra';

interface SpecialProgramViewProps {
  user: MantraProfile;
  ekstras: Extracurricular[];
  teachers: Teacher[];
  profiles: MantraProfile[];
  onNavigate: (view: AppView, ekstraId?: string) => void;
  onProgramsChanged: () => Promise<void> | void;
  onProfilesChanged: () => Promise<void> | void;
}

interface MeetingRowDraft {
  day: DayNameId;
  kelas: string; // "Semua" atau "3, 4"
}

interface ProgramFormState {
  id?: string;
  nama_program: string;
  kelas: string;
  kelasMode: 'all' | 'single' | 'multi';
  hari_jadwal_list: DayNameId[];
  target_pertemuan_bulan?: number;
  jam_pelaksanaan: string;
  pembina_id: string;
  siswa_ids: string[];
  meeting_rows: MeetingRowDraft[];
  meeting_dates?: Record<string, Record<number, string>>;
}

function buildMengajiMeetingRows(): MeetingRowDraft[] {
  return [1, 2, 3, 4, 5, 6, 7, 8].map((pNum) => ({
    day: DEFAULT_MENGAJI_MEETING_DAYS[pNum] ?? (pNum % 2 !== 0 ? 'Selasa' : 'Kamis'),
    kelas: DEFAULT_MENGAJI_MEETING_CLASSES[pNum] ?? (pNum % 2 !== 0 ? '3, 4' : '5, 6'),
  }));
}

function buildDefaultMeetingRows(
  count: number,
  days: DayNameId[],
  fallbackKelas: string
): MeetingRowDraft[] {
  const safeDays = days.length > 0 ? days : (['Selasa'] as DayNameId[]);
  return Array.from({ length: count }, (_, idx) => ({
    day: safeDays[idx % safeDays.length],
    kelas: fallbackKelas || 'Semua',
  }));
}

function deriveSummaryFromRows(rows: MeetingRowDraft[]): {
  hari_jadwal_list: DayNameId[];
  kelas: string;
  kelasMode: 'all' | 'single' | 'multi';
  meeting_days: Record<number, DayNameId>;
  meeting_classes: Record<number, string>;
} {
  const daySet = new Set<DayNameId>();
  const classSet = new Set<string>();
  let hasAll = false;
  const meeting_days: Record<number, DayNameId> = {};
  const meeting_classes: Record<number, string> = {};

  rows.forEach((row, idx) => {
    const pNum = idx + 1;
    daySet.add(row.day);
    meeting_days[pNum] = row.day;
    const cleanKelas = row.kelas.trim();
    meeting_classes[pNum] = cleanKelas || 'Semua';
    if (!cleanKelas || cleanKelas.toLowerCase() === 'semua') {
      hasAll = true;
    } else {
      parseClassScopeInput(cleanKelas).forEach((c) => classSet.add(c));
    }
  });

  const hari_jadwal_list = DAY_OPTIONS.filter((d) => daySet.has(d));
  const sortedClasses = Array.from(classSet).sort((a, b) =>
    a.localeCompare(b, 'id', { numeric: true })
  );
  if (hasAll || sortedClasses.length === 0) {
    return {
      hari_jadwal_list: hari_jadwal_list.length > 0 ? hari_jadwal_list : ['Selasa'],
      kelas: 'Semua',
      kelasMode: 'all',
      meeting_days,
      meeting_classes,
    };
  }
  return {
    hari_jadwal_list: hari_jadwal_list.length > 0 ? hari_jadwal_list : ['Selasa'],
    kelas: sortedClasses.join(', '),
    kelasMode: sortedClasses.length > 1 ? 'multi' : 'single',
    meeting_days,
    meeting_classes,
  };
}

function formatDayShort(day: DayNameId): string {
  switch (day) {
    case 'Senin':
      return 'Sen';
    case 'Selasa':
      return 'Sel';
    case 'Rabu':
      return 'Rab';
    case 'Kamis':
      return 'Kam';
    case 'Jumat':
      return 'Jum';
    case 'Sabtu':
      return 'Sab';
    case 'Minggu':
      return 'Min';
    default:
      return day;
  }
}

interface ProgramCoachModalState {
  program: Extracurricular;
  teacher_id: string;
  nama: string;
  jabatan: string;
  username: string;
  password: string;
  program_ids: string[];
}

export function SpecialProgramView({
  user,
  ekstras,
  teachers,
  profiles,
  onNavigate,
  onProgramsChanged,
  onProfilesChanged,
}: SpecialProgramViewProps) {
  const [students, setStudents] = useState<Student[]>([]);
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [modal, setModal] = useState<ProgramFormState | null>(null);
  const [coachModal, setCoachModal] = useState<ProgramCoachModalState | null>(null);
  const [showCoachPassword, setShowCoachPassword] = useState(false);
  const [savingCoach, setSavingCoach] = useState(false);
  const [coachModalError, setCoachModalError] = useState<string | null>(null);
  const [createdCoachCreds, setCreatedCoachCreds] = useState<{
    nama: string;
    programName: string;
    username: string;
    password: string;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);
  const [studentSearch, setStudentSearch] = useState('');
  const [filterOnlyTargetClass, setFilterOnlyTargetClass] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const programs = useMemo(
    () => ekstras.filter((e) => e.jenis === 'program_khusus'),
    [ekstras]
  );

  const coachProfiles = useMemo(
    () => profiles.filter((p) => p.role === UserRole.PEMBINA && p.is_active),
    [profiles]
  );

  useEffect(() => {
    let cancelled = false;
    setLoadingStudents(true);
    fetchAllStudents()
      .then((list) => {
        if (!cancelled) setStudents(list);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'Gagal memuat daftar siswa dari database SAGARA.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingStudents(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const uniqueClasses = useMemo(() => {
    const set = new Set<string>();
    students.forEach((s) => {
      if (s.kelas && s.kelas.trim() && s.kelas.trim() !== '-') {
        set.add(s.kelas.trim());
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id', { numeric: true }));
  }, [students]);

  const classDropdownOptions = useMemo(() => {
    const base = uniqueClasses.length > 0 ? [...uniqueClasses] : ['1', '2', '3', '4', '5', '6'];
    if (modal) {
      if (modal.kelas && modal.kelas !== 'Semua' && modal.kelas !== '-') {
        parseClassScopeInput(modal.kelas).forEach((cls) => {
          if (!base.includes(cls)) base.push(cls);
        });
      }
      modal.meeting_rows.forEach((row) => {
        if (row.kelas && row.kelas !== 'Semua' && row.kelas !== '-') {
          parseClassScopeInput(row.kelas).forEach((cls) => {
            if (!base.includes(cls)) base.push(cls);
          });
        }
      });
    }
    return base.sort((a, b) => a.localeCompare(b, 'id', { numeric: true }));
  }, [uniqueClasses, modal]);

  const filteredStudents = useMemo(() => {
    let baseList = students;
    if (modal && filterOnlyTargetClass && modal.kelas && modal.kelas !== 'Semua') {
      const targetClasses = parseClassScopeInput(modal.kelas);
      if (targetClasses.length > 0) {
        baseList = baseList.filter((s) =>
          studentMatchesAssignedClasses(s.kelas, targetClasses)
        );
      }
    }
    const q = studentSearch.trim().toLowerCase();
    if (!q) return baseList;
    return baseList.filter(
      (s) =>
        s.nama.toLowerCase().includes(q) ||
        s.kelas.toLowerCase().includes(q) ||
        (s.nis ?? '').toLowerCase().includes(q)
    );
  }, [students, studentSearch, modal, filterOnlyTargetClass]);

  const openCreateModal = () => {
    setModalError(null);
    setStudentSearch('');
    setFilterOnlyTargetClass(false);
    const defaultRows = buildDefaultMeetingRows(
      4,
      ['Selasa', 'Kamis'],
      classDropdownOptions[0] ?? 'Semua'
    );
    const summary = deriveSummaryFromRows(defaultRows);
    setModal({
      nama_program: '',
      kelas: summary.kelas,
      kelasMode: summary.kelasMode,
      hari_jadwal_list: summary.hari_jadwal_list,
      target_pertemuan_bulan: defaultRows.length,
      jam_pelaksanaan: '',
      pembina_id: '',
      siswa_ids: [],
      meeting_rows: defaultRows,
      meeting_dates: {},
    });
  };

  const openEditModal = (program: Extracurricular) => {
    setModalError(null);
    setStudentSearch('');
    const days = getScheduleDays(program);
    const classKeys = Object.keys(program.meeting_classes ?? {})
      .map(Number)
      .filter((n) => Number.isFinite(n) && n > 0);
    const dayKeys = Object.keys(program.meeting_days ?? {})
      .map(Number)
      .filter((n) => Number.isFinite(n) && n > 0);
    const maxKey = Math.max(0, ...classKeys, ...dayKeys);
    const count =
      program.target_pertemuan_bulan && program.target_pertemuan_bulan > 0
        ? Math.max(program.target_pertemuan_bulan, maxKey)
        : maxKey > 0
          ? maxKey
          : 4;

    const meetingRows: MeetingRowDraft[] = Array.from({ length: count }, (_, idx) => {
      const pNum = idx + 1;
      return {
        day: program.meeting_days?.[pNum] ?? days[idx % days.length] ?? 'Selasa',
        kelas:
          program.meeting_classes?.[pNum] ??
          (program.target_pertemuan_bulan === 8 && DEFAULT_MENGAJI_MEETING_CLASSES[pNum]
            ? DEFAULT_MENGAJI_MEETING_CLASSES[pNum]
            : program.kelas || 'Semua'),
      };
    });

    const summary = deriveSummaryFromRows(meetingRows);
    const parsedClasses = summary.kelas === 'Semua' ? [] : parseClassScopeInput(summary.kelas);
    const hasSpecificClass =
      summary.kelas !== 'Semua' && parsedClasses.some((c) => uniqueClasses.includes(c));
    setFilterOnlyTargetClass(hasSpecificClass);
    setModal({
      id: program.id,
      nama_program: program.nama_ekstra,
      kelas: summary.kelas,
      kelasMode: summary.kelasMode,
      hari_jadwal_list: summary.hari_jadwal_list,
      target_pertemuan_bulan: meetingRows.length,
      jam_pelaksanaan: program.jam_pelaksanaan ?? '',
      pembina_id: program.pembina_id ?? '',
      siswa_ids: [...(program.student_ids ?? [])],
      meeting_rows: meetingRows,
      meeting_dates: program.meeting_dates ? { ...program.meeting_dates } : {},
    });
  };

  const applyMeetingRowsUpdate = (
    prev: ProgramFormState,
    nextRows: MeetingRowDraft[]
  ): ProgramFormState => {
    const summary = deriveSummaryFromRows(nextRows);
    return {
      ...prev,
      meeting_rows: nextRows,
      target_pertemuan_bulan: nextRows.length,
      hari_jadwal_list: summary.hari_jadwal_list,
      kelas: summary.kelas,
      kelasMode: summary.kelasMode,
    };
  };

  const updateMeetingRowDay = (rowIdx: number, day: DayNameId) => {
    setModal((prev) => {
      if (!prev) return prev;
      const nextRows = prev.meeting_rows.map((r, i) => (i === rowIdx ? { ...r, day } : r));
      return applyMeetingRowsUpdate(prev, nextRows);
    });
  };

  const toggleMeetingRowClass = (rowIdx: number, clsName: string) => {
    setModal((prev) => {
      if (!prev) return prev;
      const nextRows = prev.meeting_rows.map((r, i) => {
        if (i !== rowIdx) return r;
        if (clsName === 'Semua') {
          return { ...r, kelas: 'Semua' };
        }
        const current =
          !r.kelas || r.kelas.toLowerCase() === 'semua'
            ? []
            : parseClassScopeInput(r.kelas);
        const exists = current.some((c) => c.toUpperCase() === clsName.toUpperCase());
        const nextList = exists
          ? current.filter((c) => c.toUpperCase() !== clsName.toUpperCase())
          : [...current, clsName];
        nextList.sort((a, b) => a.localeCompare(b, 'id', { numeric: true }));
        return {
          ...r,
          kelas: nextList.length > 0 ? nextList.join(', ') : '',
        };
      });
      return applyMeetingRowsUpdate(prev, nextRows);
    });
  };

  const addMeetingRow = () => {
    setModal((prev) => {
      if (!prev) return prev;
      const last = prev.meeting_rows[prev.meeting_rows.length - 1];
      const nextDay: DayNameId =
        prev.meeting_rows.length >= 2
          ? prev.meeting_rows[prev.meeting_rows.length - 2].day
          : last?.day === 'Selasa'
            ? 'Kamis'
            : last?.day === 'Senin'
              ? 'Kamis'
              : 'Selasa';
      const nextRow: MeetingRowDraft = {
        day: nextDay,
        kelas: last?.kelas || classDropdownOptions[0] || 'Semua',
      };
      return applyMeetingRowsUpdate(prev, [...prev.meeting_rows, nextRow]);
    });
  };

  const removeMeetingRow = (rowIdx: number) => {
    setModal((prev) => {
      if (!prev || prev.meeting_rows.length <= 1) return prev;
      const nextRows = prev.meeting_rows.filter((_, i) => i !== rowIdx);
      return applyMeetingRowsUpdate(prev, nextRows);
    });
  };

  const setMeetingRowCountPreset = (count: number) => {
    setModal((prev) => {
      if (!prev) return prev;
      if (count <= prev.meeting_rows.length) {
        return applyMeetingRowsUpdate(prev, prev.meeting_rows.slice(0, count));
      }
      const nextRows = [...prev.meeting_rows];
      while (nextRows.length < count) {
        const refRow =
          nextRows.length >= 2
            ? nextRows[nextRows.length - 2]
            : nextRows[nextRows.length - 1];
        nextRows.push({
          day: refRow?.day ?? 'Selasa',
          kelas: refRow?.kelas || 'Semua',
        });
      }
      return applyMeetingRowsUpdate(prev, nextRows);
    });
  };

  const applyMengajiPreset = () => {
    setFilterOnlyTargetClass(true);
    setModal((prev) => {
      if (!prev) return prev;
      const rows = buildMengajiMeetingRows();
      return applyMeetingRowsUpdate(prev, rows);
    });
  };

  const toggleStudent = (studentId: string) => {
    setModal((prev) => {
      if (!prev) return prev;
      const exists = prev.siswa_ids.includes(studentId);
      return {
        ...prev,
        siswa_ids: exists
          ? prev.siswa_ids.filter((id) => id !== studentId)
          : [...prev.siswa_ids, studentId],
      };
    });
  };

  const toggleClassStudents = (kelasName: string) => {
    setModal((prev) => {
      if (!prev) return prev;
      const classStudentIds = students
        .filter((s) => s.kelas.trim() === kelasName)
        .map((s) => s.id);
      if (classStudentIds.length === 0) return prev;
      const allSelected = classStudentIds.every((id) => prev.siswa_ids.includes(id));
      const nextSet = new Set(prev.siswa_ids);
      if (allSelected) {
        classStudentIds.forEach((id) => nextSet.delete(id));
      } else {
        classStudentIds.forEach((id) => nextSet.add(id));
      }
      return { ...prev, siswa_ids: Array.from(nextSet) };
    });
  };

  const selectAllFiltered = () => {
    setModal((prev) => {
      if (!prev) return prev;
      const nextSet = new Set(prev.siswa_ids);
      filteredStudents.forEach((s) => nextSet.add(s.id));
      return { ...prev, siswa_ids: Array.from(nextSet) };
    });
  };

  const clearSelectedStudents = () => {
    setModal((prev) => (prev ? { ...prev, siswa_ids: [] } : prev));
  };

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    if (!modal) return;
    setModalError(null);
    setError(null);
    setNotice(null);

    if (!modal.nama_program.trim()) {
      setModalError('Nama Program Khusus wajib diisi.');
      return;
    }
    if (modal.meeting_rows.length === 0) {
      setModalError('Tambahkan minimal 1 jadwal pertemuan.');
      return;
    }
    const emptyClassIdx = modal.meeting_rows.findIndex((r) => !r.kelas.trim());
    if (emptyClassIdx !== -1) {
      setModalError(`Pilih minimal 1 kelas atau "Semua" pada Pertemuan P${emptyClassIdx + 1}.`);
      return;
    }
    if (!modal.jam_pelaksanaan.trim()) {
      setModalError('Jam pelaksanaan wajib diisi (contoh: 07:00 - 08:00).');
      return;
    }

    const derived = deriveSummaryFromRows(modal.meeting_rows);

    setSaving(true);
    try {
      const saved = await saveProgramKhusus(user, {
        id: modal.id,
        nama_program: modal.nama_program,
        kelas: derived.kelas,
        pembina_id: modal.pembina_id || null,
        hari_jadwal: derived.hari_jadwal_list[0],
        hari_jadwal_list: derived.hari_jadwal_list,
        target_pertemuan_bulan: modal.meeting_rows.length,
        jam_pelaksanaan: modal.jam_pelaksanaan,
        siswa_ids: modal.siswa_ids,
        meeting_classes: derived.meeting_classes,
        meeting_days: derived.meeting_days,
        meeting_dates: modal.meeting_dates,
      });

      // Jika Admin memilih pembina yang sudah memiliki akun, tautkan otomatis ke penugasan akunnya
      if (modal.pembina_id) {
        const matchedProfile = coachProfiles.find(
          (p) => p.user_id === modal.pembina_id || p.id === modal.pembina_id
        );
        if (matchedProfile && !matchedProfile.ekstra_ids.includes(saved.id)) {
          await saveProfile(user, {
            id: matchedProfile.id,
            user_id: matchedProfile.user_id,
            username: matchedProfile.username,
            password_hash: matchedProfile.password_hash,
            nama: matchedProfile.nama,
            nip: matchedProfile.nip,
            jabatan: matchedProfile.jabatan,
            role: matchedProfile.role,
            ekstra_ids: [...matchedProfile.ekstra_ids, saved.id],
            ekstra_kelas_map: matchedProfile.ekstra_kelas_map ?? {},
            is_active: matchedProfile.is_active,
            ttd_url: matchedProfile.ttd_url,
          });
          await onProfilesChanged();
        }
      }

      await onProgramsChanged();
      setNotice(
        modal.id
          ? `Program Khusus "${saved.nama_ekstra}" berhasil diperbarui.`
          : `Program Khusus "${saved.nama_ekstra}" berhasil ditambahkan dan siap digunakan di Absen Pembina, Absen Siswa, dan Jurnal.`
      );
      setModal(null);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Gagal menyimpan Program Khusus.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async (program: Extracurricular) => {
    setDeletingId(program.id);
    setError(null);
    setNotice(null);
    try {
      await deleteProgramKhusus(user, program.id);
      await onProgramsChanged();
      setConfirmDeleteId(null);
      setNotice(`Program Khusus "${program.nama_ekstra}" berhasil dihapus.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus Program Khusus.');
    } finally {
      setDeletingId(null);
    }
  };

  const openCreateCoachModal = (program: Extracurricular) => {
    setCoachModalError(null);
    setShowCoachPassword(true);
    const matchedTeacher = program.pembina_id
      ? teachers.find((t) => t.id === program.pembina_id)
      : null;
    const suggestedUsername = matchedTeacher
      ? matchedTeacher.nama
          .split(',')[0]
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '.')
          .replace(/^\.+|\.+$/g, '')
      : '';
    setCoachModal({
      program,
      teacher_id: matchedTeacher?.id ?? '',
      nama: matchedTeacher?.nama ?? '',
      jabatan: 'Pembina Program',
      username: suggestedUsername,
      password: generateRandomPassword(8),
      program_ids: [program.id],
    });
  };

  const handleSaveCoachAccount = async (event: FormEvent) => {
    event.preventDefault();
    if (!coachModal) return;
    setCoachModalError(null);
    setError(null);
    setNotice(null);

    const cleanNama = coachModal.nama.trim();
    const cleanUsername = coachModal.username.trim().toLowerCase();
    const cleanPassword = coachModal.password.trim();

    if (!cleanNama || !cleanUsername) {
      setCoachModalError('Nama lengkap dan username wajib diisi.');
      return;
    }
    if (cleanPassword.length < 6) {
      setCoachModalError('Password minimal 6 karakter.');
      return;
    }
    if (coachModal.program_ids.length === 0) {
      setCoachModalError('Pilih minimal 1 Program Khusus untuk akun Pembina Program ini.');
      return;
    }

    setSavingCoach(true);
    try {
      const passwordHash = await hashPassword(cleanPassword);
      const userId = coachModal.teacher_id || `pembina-program-${Date.now()}`;
      const existingProfile = profiles.find(
        (p) => p.user_id === userId || p.username.toLowerCase() === cleanUsername
      );
      const mergedEkstraIds = Array.from(
        new Set([...(existingProfile?.ekstra_ids ?? []), ...coachModal.program_ids])
      );

      await saveProfile(user, {
        id: existingProfile?.id,
        user_id: existingProfile?.user_id || userId,
        username: cleanUsername,
        password_hash: passwordHash,
        nama: cleanNama,
        nip: existingProfile?.nip || '-',
        jabatan: coachModal.jabatan.trim() || 'Pembina Program',
        role: UserRole.PEMBINA,
        ekstra_ids: mergedEkstraIds,
        ekstra_kelas_map: existingProfile?.ekstra_kelas_map ?? {},
        is_active: true,
        ttd_url: existingProfile?.ttd_url ?? null,
      });

      if (!coachModal.program.pembina_id) {
        await saveProgramKhusus(user, {
          id: coachModal.program.id,
          nama_program: coachModal.program.nama_ekstra,
          kelas: coachModal.program.kelas,
          pembina_id: existingProfile?.user_id || userId,
          hari_jadwal: coachModal.program.hari_jadwal,
          hari_jadwal_list: coachModal.program.hari_jadwal_list,
          target_pertemuan_bulan: coachModal.program.target_pertemuan_bulan,
          jam_pelaksanaan: coachModal.program.jam_pelaksanaan || '07:00 - 08:00',
          siswa_ids: coachModal.program.student_ids ?? [],
          meeting_classes: coachModal.program.meeting_classes,
          meeting_days: coachModal.program.meeting_days,
          meeting_dates: coachModal.program.meeting_dates,
        });
      }

      await Promise.all([onProfilesChanged(), onProgramsChanged()]);
      setCreatedCoachCreds({
        nama: cleanNama,
        programName: coachModal.program.nama_ekstra,
        username: cleanUsername,
        password: cleanPassword,
      });
      setCopiedCreds(false);
      setNotice(`Akun Pembina Program untuk ${cleanNama} berhasil dibuat.`);
      setCoachModal(null);
    } catch (err) {
      setCoachModalError(
        err instanceof Error ? err.message : 'Gagal membuat akun Pembina Program.'
      );
    } finally {
      setSavingCoach(false);
    }
  };

  const handleCopyCoachCreds = async () => {
    if (!createdCoachCreds) return;
    const text = [
      `Info Login Pembina Program MANTRA`,
      `Nama: ${createdCoachCreds.nama}`,
      `Program: ${createdCoachCreds.programName}`,
      `Username: ${createdCoachCreds.username}`,
      `Password: ${createdCoachCreds.password}`,
      ``,
      `Silakan login untuk mengisi absen pembina, absen siswa, jurnal kegiatan, dan mengunggah TTD PNG transparan.`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCreds(true);
      setTimeout(() => setCopiedCreds(false), 2200);
    } catch {
      // Abaikan jika clipboard API dibatasi
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Aksi Tambah */}
      <section className="rounded-xl border border-[#BAE6FD] bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E0F2FE] text-[#0284C7]">
              <Sparkles className="h-5 w-5" strokeWidth={1.75} />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[#0C4A6E]">
                Manajemen Program Khusus
              </h2>
              <p className="mt-0.5 max-w-2xl text-xs text-[#64748B]">
                Tambahkan kegiatan di luar daftar ekstrakurikuler (seperti Bimbingan Literasi,
                Tahfidz, OSN, atau Senam Pagi). Data siswa diambil langsung dari SAGARA dengan
                tambahan jam pelaksanaan, lalu memakai alur absen, jurnal, dan cetak PDF yang sama.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {programs.length > 0 && (
              <button
                type="button"
                onClick={() => openCreateCoachModal(programs[0])}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#99F6E4] bg-[#F0FDFA] px-3.5 py-2.5 text-xs font-medium text-[#0F766E] transition-colors hover:bg-[#CCFBF1]"
              >
                <UserPlus className="h-4 w-4" strokeWidth={1.75} />
                Buat Akun Pembina Program
              </button>
            )}
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-[#0EA5E9] px-4 py-2.5 text-xs font-medium text-white shadow-xs transition-colors hover:bg-[#0284C7]"
            >
              <Plus className="h-4 w-4" strokeWidth={2} />
              Tambah Program Khusus
            </button>
          </div>
        </div>
      </section>

      {error && <SupabaseErrorAlert message={error} />}

      {notice && (
        <div className="flex items-center gap-2 rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-3 text-xs text-[#059669]">
          <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.75} />
          <span>{notice}</span>
        </div>
      )}

      {createdCoachCreds && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#99F6E4] bg-[#F0FDFA] px-5 py-3.5 text-xs text-[#0F766E]">
          <div>
            <span className="font-semibold">
              Akun Pembina Program ({createdCoachCreds.programName}) untuk {createdCoachCreds.nama}:
            </span>{' '}
            <span className="font-mono">
              {createdCoachCreds.username} / {createdCoachCreds.password}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyCoachCreds}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#99F6E4] bg-white px-3 py-1.5 text-xs font-medium text-[#0F766E] hover:bg-[#CCFBF1] whitespace-nowrap"
            >
              {copiedCreds ? (
                <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
              ) : (
                <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
              {copiedCreds ? 'Tersalin' : 'Salin Info Login'}
            </button>
            <button
              type="button"
              onClick={() => setCreatedCoachCreds(null)}
              className="rounded p-1 hover:bg-[#CCFBF1]"
              aria-label="Tutup informasi akun"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          </div>
        </div>
      )}

      {/* Tabel Daftar Program Khusus */}
      <section className="overflow-hidden rounded-xl border border-[#BAE6FD] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E0F2FE] bg-[#F8FDFF] px-6 py-3.5">
          <div className="text-sm font-semibold text-[#0C4A6E]">
            Daftar Program Khusus ({programs.length})
          </div>
          <div className="text-xs text-[#64748B]">
            Siswa tersedia dari SAGARA: <span className="font-medium text-[#0F172A] tabular-nums">{students.length} siswa</span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-left text-sm">
            <thead>
              <tr className="border-b border-[#E0F2FE] bg-[#F0F9FF] text-xs font-medium text-[#0369A1]">
                <th className="px-6 py-3">Nama Program</th>
                <th className="px-4 py-3">Jadwal & Jam Pelaksanaan</th>
                <th className="px-4 py-3">Pembina</th>
                <th className="px-4 py-3 text-center">Siswa</th>
                <th className="px-6 py-3 text-right">Akses Dokumen & Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E0F2FE]">
              {programs.map((prog) => {
                const assignedCoaches = profiles.filter(
                  (p) => p.role === UserRole.PEMBINA && p.ekstra_ids.includes(prog.id)
                );
                const fallbackTeacher = prog.pembina_id
                  ? teachers.find((t) => t.id === prog.pembina_id)
                  : null;
                const coachText =
                  assignedCoaches.length > 0
                    ? formatAssignedCoachesSummary(assignedCoaches, prog.id, {
                        parentKelas: prog.kelas,
                      })
                    : fallbackTeacher?.nama || 'Belum ditentukan';
                const memberCount = prog.student_ids?.length ?? 0;
                const isConfirming = confirmDeleteId === prog.id;

                return (
                  <tr key={prog.id} className="transition-colors hover:bg-[#F0F9FF]/60">
                    <td className="px-6 py-3.5">
                      <div className="font-semibold text-[#0F172A]">{prog.nama_ekstra}</div>
                      <div className="mt-0.5 text-xs text-[#64748B]">
                        {prog.kelas === 'Semua'
                          ? 'Semua Kelas'
                          : /^(kelas|kls)\b/i.test(prog.kelas)
                            ? prog.kelas
                            : `Kelas ${prog.kelas}`}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="text-sm text-[#0F172A]">
                        Setiap {formatScheduleDaysLabel(prog)}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs">
                        <span className="inline-flex items-center gap-1 font-medium text-[#0284C7] tabular-nums">
                          <Clock className="h-3 w-3" strokeWidth={1.75} />
                          {prog.jam_pelaksanaan || '-'}
                        </span>
                        {prog.target_pertemuan_bulan && (
                          <span className="font-medium text-[#0F766E] tabular-nums">
                            · {prog.target_pertemuan_bulan}x / bulan
                          </span>
                        )}
                      </div>
                      {(prog.meeting_days || prog.meeting_classes) && (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {Array.from(
                            {
                              length: Math.max(
                                prog.target_pertemuan_bulan ?? 0,
                                ...Object.keys(prog.meeting_days ?? {}).map(Number),
                                ...Object.keys(prog.meeting_classes ?? {}).map(Number)
                              ),
                            },
                            (_, i) => i + 1
                          ).map((pNum) => (
                            <span
                              key={pNum}
                              className="inline-flex items-center rounded border border-[#BAE6FD] bg-[#F0F9FF] px-1.5 py-0.5 text-[10px] font-medium text-[#0369A1] tabular-nums"
                            >
                              P{pNum}: {formatDayShort(getMeetingDay(prog, pNum))} ({getMeetingClass(prog, pNum)})
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-[#475569]">
                      <div>{coachText}</div>
                      <button
                        type="button"
                        onClick={() => openCreateCoachModal(prog)}
                        className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[#0F766E] hover:text-[#0D9488]"
                      >
                        <UserPlus className="h-3 w-3" strokeWidth={1.75} />
                        {assignedCoaches.length > 0 ? 'Tambah Akun Pembina' : 'Buat Akun Pembina Program'}
                      </button>
                    </td>
                    <td className="px-4 py-3.5 text-center">
                      <span className="inline-flex items-center gap-1 rounded-md border border-[#BAE6FD] bg-[#F0F9FF] px-2 py-0.5 text-xs font-medium text-[#0369A1] tabular-nums">
                        <Users className="h-3 w-3" strokeWidth={1.75} />
                        {memberCount}
                      </span>
                    </td>
                    <td className="px-6 py-3.5">
                      {isConfirming ? (
                        <div className="flex items-center justify-end gap-2">
                          <span className="text-xs font-medium text-[#DC2626]">
                            Hapus program ini?
                          </span>
                          <button
                            type="button"
                            disabled={deletingId === prog.id}
                            onClick={() => handleConfirmDelete(prog)}
                            className="rounded-lg bg-[#DC2626] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[#B91C1C] disabled:opacity-60"
                          >
                            {deletingId === prog.id ? 'Menghapus...' : 'Ya, Hapus'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded-lg border border-[#BAE6FD] bg-white px-2.5 py-1.5 text-xs font-medium text-[#475569] hover:bg-[#F0F9FF]"
                          >
                            Batal
                          </button>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => onNavigate('absen-pembina', prog.id)}
                            className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-[#BAE6FD] bg-white px-2 py-1.5 text-xs font-medium text-[#0369A1] hover:bg-[#F0F9FF]"
                            title="Buka Daftar Hadir Pembina"
                          >
                            <UserCheck className="h-3.5 w-3.5" strokeWidth={1.75} />
                            Pembina
                          </button>
                          <button
                            type="button"
                            onClick={() => onNavigate('absen-siswa', prog.id)}
                            className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-[#BAE6FD] bg-white px-2 py-1.5 text-xs font-medium text-[#0369A1] hover:bg-[#F0F9FF]"
                            title="Buka Daftar Hadir Siswa"
                          >
                            <CalendarCheck className="h-3.5 w-3.5" strokeWidth={1.75} />
                            Siswa
                          </button>
                          <button
                            type="button"
                            onClick={() => onNavigate('jurnal', prog.id)}
                            className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg bg-[#0EA5E9] px-2 py-1.5 text-xs font-medium text-white hover:bg-[#0284C7]"
                            title="Buka Jurnal Kegiatan"
                          >
                            <BookOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
                            Jurnal
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(prog)}
                            className="inline-flex items-center justify-center rounded-lg border border-[#BAE6FD] bg-white p-1.5 text-[#475569] hover:bg-[#F0F9FF] hover:text-[#0C4A6E]"
                            aria-label={`Edit ${prog.nama_ekstra}`}
                            title="Edit Program Khusus"
                          >
                            <Edit3 className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(prog.id)}
                            className="inline-flex items-center justify-center rounded-lg border border-[#FECACA] bg-white p-1.5 text-[#DC2626] hover:bg-[#FEF2F2]"
                            aria-label={`Hapus ${prog.nama_ekstra}`}
                            title="Hapus Program Khusus"
                          >
                            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}

              {programs.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-6 py-12 text-center text-sm text-[#64748B]">
                    Belum ada Program Khusus yang dibuat. Klik tombol{' '}
                    <span className="font-medium text-[#0284C7]">Tambah Program Khusus</span> di
                    atas untuk mulai menambahkan.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Modal Tambah / Edit Program Khusus */}
      {modal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 p-4">
          <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-[#BAE6FD] bg-white shadow-lg">
            <div className="flex items-center justify-between border-b border-[#BAE6FD] px-6 py-4">
              <div>
                <h3 className="text-base font-semibold text-[#0C4A6E]">
                  {modal.id ? 'Edit Program Khusus' : 'Tambah Program Khusus Baru'}
                </h3>
                <p className="text-xs text-[#64748B]">
                  Isi identitas program, jam pelaksanaan, dan pilih peserta siswa dari SAGARA.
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

            <form onSubmit={handleSave} className="overflow-y-auto p-6 space-y-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                    <label className="block text-xs font-medium text-[#0F172A]">
                      Nama Program Khusus <span className="text-[#DC2626]">*</span>
                    </label>
                    <button
                      type="button"
                      onClick={applyMengajiPreset}
                      className="text-[11px] font-medium text-[#0284C7] hover:text-[#0369A1] underline"
                    >
                      Terapkan Preset 8x/Bln & Beberapa Kelas (Mengaji)
                    </button>
                  </div>
                  <input
                    type="text"
                    required
                    value={modal.nama_program}
                    onChange={(e) => {
                      const nextName = e.target.value;
                      const isMengajiName = /mengaji|memgaji/i.test(nextName);
                      setModal((prev) => {
                        if (!prev) return prev;
                        if (
                          !prev.id &&
                          isMengajiName &&
                          prev.meeting_rows.length < 8
                        ) {
                          setFilterOnlyTargetClass(true);
                          return applyMeetingRowsUpdate(
                            { ...prev, nama_program: nextName },
                            buildMengajiMeetingRows()
                          );
                        }
                        return { ...prev, nama_program: nextName };
                      });
                    }}
                    placeholder="Contoh: Program Mengaji, Bimbingan Literasi, Tahfidz Al-Qur'an"
                    className="w-full rounded-lg border border-[#BAE6FD] bg-white px-3 py-2 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0EA5E9] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
                  />
                </div>

                {/* Jadwal per Pertemuan: Pilih Hari & Kelas */}
                <div className="sm:col-span-2 rounded-xl border border-[#BAE6FD] bg-[#F8FDFF] p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-[#0C4A6E]">
                        Jadwal per Pertemuan (Pilih Hari & Kelas) <span className="text-[#DC2626]">*</span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-[#64748B]">
                        Atur hari dan kelas peserta untuk setiap pertemuan ({modal.meeting_rows.length}x / bulan ·{' '}
                        <span className="font-medium text-[#0369A1]">
                          {formatScheduleDaysLabel({
                            hari_jadwal: modal.hari_jadwal_list[0] ?? 'Selasa',
                            hari_jadwal_list: modal.hari_jadwal_list,
                          })}
                        </span>
                        ).
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setMeetingRowCountPreset(4)}
                        className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                          modal.meeting_rows.length === 4
                            ? 'border-[#0284C7] bg-[#0EA5E9] text-white'
                            : 'border-[#BAE6FD] bg-white text-[#475569] hover:bg-[#F0F9FF]'
                        }`}
                      >
                        4 Pertemuan
                      </button>
                      <button
                        type="button"
                        onClick={applyMengajiPreset}
                        className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                          modal.meeting_rows.length === 8
                            ? 'border-[#0284C7] bg-[#0EA5E9] text-white'
                            : 'border-[#BAE6FD] bg-white text-[#475569] hover:bg-[#F0F9FF]'
                        }`}
                      >
                        8 Pertemuan
                      </button>
                      <button
                        type="button"
                        onClick={addMeetingRow}
                        className="inline-flex items-center gap-1 rounded-md border border-[#0284C7] bg-white px-2.5 py-1 text-[11px] font-medium text-[#0284C7] hover:bg-[#E0F2FE]"
                      >
                        <Plus className="h-3 w-3" strokeWidth={2} />
                        Tambah Pertemuan
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    {modal.meeting_rows.map((row, idx) => {
                      const pNum = idx + 1;
                      const isAll = row.kelas.trim().toLowerCase() === 'semua';
                      const selectedCls = isAll ? [] : parseClassScopeInput(row.kelas);
                      return (
                        <div
                          key={pNum}
                          className="flex flex-col gap-2.5 rounded-lg border border-[#BAE6FD] bg-white p-3 sm:flex-row sm:items-center"
                        >
                          <div className="flex items-center justify-between gap-2 sm:w-44 sm:shrink-0">
                            <span className="inline-flex h-7 w-9 shrink-0 items-center justify-center rounded-md bg-[#E0F2FE] text-xs font-bold text-[#0369A1] tabular-nums">
                              P{pNum}
                            </span>
                            <select
                              value={row.day}
                              onChange={(e) =>
                                updateMeetingRowDay(idx, e.target.value as DayNameId)
                              }
                              aria-label={`Hari Pertemuan ${pNum}`}
                              className="flex-1 rounded-md border border-[#BAE6FD] bg-white px-2.5 py-1.5 text-xs font-medium text-[#0F172A] focus:border-[#0EA5E9] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
                            >
                              {DAY_OPTIONS.map((day) => (
                                <option key={day} value={day}>
                                  {day}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              disabled={modal.meeting_rows.length <= 1}
                              onClick={() => removeMeetingRow(idx)}
                              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#FECACA] bg-white text-[#DC2626] hover:bg-[#FEF2F2] disabled:opacity-40 sm:hidden"
                              aria-label={`Hapus Pertemuan ${pNum}`}
                              title="Hapus pertemuan"
                            >
                              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                            </button>
                          </div>

                          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                            <span className="mr-0.5 text-[11px] font-medium text-[#64748B]">
                              Kelas:
                            </span>
                            <button
                              type="button"
                              onClick={() => toggleMeetingRowClass(idx, 'Semua')}
                              className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                                isAll
                                  ? 'border-[#0284C7] bg-[#0EA5E9] text-white'
                                  : 'border-[#BAE6FD] bg-white text-[#475569] hover:bg-[#F0F9FF]'
                              }`}
                            >
                              Semua
                            </button>
                            {classDropdownOptions.map((cls) => {
                              const checked =
                                !isAll &&
                                selectedCls.some(
                                  (c) => c.toUpperCase() === cls.toUpperCase()
                                );
                              return (
                                <button
                                  key={cls}
                                  type="button"
                                  onClick={() => toggleMeetingRowClass(idx, cls)}
                                  className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors tabular-nums ${
                                    checked
                                      ? 'border-[#0284C7] bg-[#0EA5E9] text-white'
                                      : 'border-[#BAE6FD] bg-white text-[#475569] hover:bg-[#F0F9FF]'
                                  }`}
                                >
                                  {cls}
                                </button>
                              );
                            })}
                            {!row.kelas.trim() && (
                              <span className="text-[11px] font-medium text-[#DC2626]">
                                Pilih minimal 1 kelas
                              </span>
                            )}
                          </div>

                          <button
                            type="button"
                            disabled={modal.meeting_rows.length <= 1}
                            onClick={() => removeMeetingRow(idx)}
                            className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#FECACA] bg-white text-[#DC2626] hover:bg-[#FEF2F2] disabled:opacity-40 sm:inline-flex"
                            aria-label={`Hapus Pertemuan ${pNum}`}
                            title="Hapus pertemuan"
                          >
                            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E0F2FE] pt-2 text-[11px] text-[#475569]">
                    <span>
                      Cakupan kelas gabungan:{' '}
                      <strong className="text-[#0C4A6E]">
                        {modal.kelas === 'Semua' ? 'Semua Kelas' : `Kelas ${modal.kelas}`}
                      </strong>
                    </span>
                    <span className="tabular-nums">
                      Total: <strong className="text-[#0C4A6E]">{modal.meeting_rows.length} pertemuan/bulan</strong>
                    </span>
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#0F172A]">
                    Jam Pelaksanaan <span className="text-[#DC2626]">*</span>
                  </label>
                  <div className="relative">
                    <Clock
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#0284C7]"
                      strokeWidth={1.75}
                    />
                    <input
                      type="text"
                      required
                      value={modal.jam_pelaksanaan}
                      onChange={(e) =>
                        setModal((prev) =>
                          prev ? { ...prev, jam_pelaksanaan: e.target.value } : prev
                        )
                      }
                      placeholder="Contoh: 07:00 - 08:00"
                      className="w-full rounded-lg border border-[#BAE6FD] bg-white py-2 pl-9 pr-3 text-sm text-[#0F172A] tabular-nums placeholder:text-[#94A3B8] focus:border-[#0EA5E9] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#0F172A]">
                    Pembina Utama (Opsional)
                  </label>
                  <select
                    value={modal.pembina_id}
                    onChange={(e) =>
                      setModal((prev) =>
                        prev ? { ...prev, pembina_id: e.target.value } : prev
                      )
                    }
                    className="w-full rounded-lg border border-[#BAE6FD] bg-white px-3 py-2 text-sm text-[#0F172A] focus:border-[#0EA5E9] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
                  >
                    <option value="">-- Pilih Pembina nanti di Akun Pembina --</option>
                    {coachProfiles.length > 0 && (
                      <optgroup label="Akun Pembina Aktif (otomatis ditugaskan)">
                        {coachProfiles.map((c) => (
                          <option key={c.user_id} value={c.user_id}>
                            {c.nama} ({c.username})
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {teachers.length > 0 && (
                      <optgroup label="Daftar Guru SAGARA">
                        {teachers.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.nama}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </div>
              </div>

              {/* Pemilih Peserta Siswa dari SAGARA */}
              <div className="space-y-3 rounded-xl border border-[#BAE6FD] bg-[#F8FDFF] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-[#0C4A6E]">
                      Peserta Siswa (diambil dari SAGARA)
                    </div>
                    <div className="text-[11px] text-[#64748B] tabular-nums">
                      {modal.siswa_ids.length} dari {students.length} siswa dipilih
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {modal.kelas && modal.kelas !== 'Semua' && (
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[#BAE6FD] bg-white px-2.5 py-1 text-[11px] font-medium text-[#0C4A6E] hover:bg-[#F0F9FF]">
                        <input
                          type="checkbox"
                          checked={filterOnlyTargetClass}
                          onChange={(e) => setFilterOnlyTargetClass(e.target.checked)}
                          className="h-3 w-3 rounded border-[#93C5FD] text-[#0EA5E9] focus:ring-[#0EA5E9]"
                        />
                        <span>
                          Hanya{' '}
                          {/^(kelas|kls)\b/i.test(modal.kelas)
                            ? modal.kelas
                            : `Kelas ${modal.kelas}`}
                        </span>
                      </label>
                    )}
                    <button
                      type="button"
                      onClick={selectAllFiltered}
                      className="rounded-md border border-[#BAE6FD] bg-white px-2.5 py-1 text-[11px] font-medium text-[#0369A1] hover:bg-[#E0F2FE]"
                    >
                      Pilih Tampil ({filteredStudents.length})
                    </button>
                    <button
                      type="button"
                      onClick={clearSelectedStudents}
                      className="rounded-md border border-[#FECACA] bg-white px-2.5 py-1 text-[11px] font-medium text-[#DC2626] hover:bg-[#FEF2F2]"
                    >
                      Kosongkan
                    </button>
                  </div>
                </div>

                {/* Tombol cepat pilih per kelas */}
                {uniqueClasses.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-medium text-[#64748B]">Per kelas:</span>
                    {uniqueClasses.map((cls) => {
                      const clsIds = students
                        .filter((s) => s.kelas.trim() === cls)
                        .map((s) => s.id);
                      const selectedCount = clsIds.filter((id) =>
                        modal.siswa_ids.includes(id)
                      ).length;
                      const allSelected = clsIds.length > 0 && selectedCount === clsIds.length;
                      return (
                        <button
                          key={cls}
                          type="button"
                          onClick={() => toggleClassStudents(cls)}
                          className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors tabular-nums ${
                            allSelected
                              ? 'border-[#0284C7] bg-[#0EA5E9] text-white'
                              : selectedCount > 0
                                ? 'border-[#7DD3FC] bg-[#E0F2FE] text-[#0369A1]'
                                : 'border-[#BAE6FD] bg-white text-[#475569] hover:bg-[#F0F9FF]'
                          }`}
                        >
                          Kelas {cls} ({selectedCount}/{clsIds.length})
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
                    strokeWidth={1.75}
                  />
                  <input
                    type="text"
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                    placeholder="Cari nama siswa, kelas, atau NIS..."
                    className="w-full rounded-lg border border-[#BAE6FD] bg-white py-2 pl-9 pr-3 text-xs text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0EA5E9] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
                  />
                </div>

                <div className="max-h-60 overflow-y-auto rounded-lg border border-[#BAE6FD] bg-white">
                  {loadingStudents ? (
                    <div className="py-8 text-center text-xs text-[#64748B]">
                      Memuat daftar siswa dari SAGARA...
                    </div>
                  ) : filteredStudents.length === 0 ? (
                    <div className="py-8 text-center text-xs text-[#64748B]">
                      Tidak ada siswa yang sesuai dengan pencarian.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 divide-y divide-[#E0F2FE] sm:grid-cols-2 sm:divide-y-0">
                      {filteredStudents.map((stu) => {
                        const checked = modal.siswa_ids.includes(stu.id);
                        return (
                          <label
                            key={stu.id}
                            className={`flex cursor-pointer items-center gap-2.5 border-b border-[#E0F2FE] px-3 py-2 text-xs transition-colors sm:odd:border-r ${
                              checked ? 'bg-[#F0F9FF]' : 'hover:bg-[#F8FDFF]'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleStudent(stu.id)}
                              className="h-3.5 w-3.5 rounded border-[#93C5FD] text-[#0EA5E9] focus:ring-[#0EA5E9]"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="truncate font-medium text-[#0F172A]">
                                {stu.nama}
                              </div>
                              <div className="text-[11px] text-[#64748B] tabular-nums">
                                Kelas {stu.kelas}
                                {stu.nis ? ` · NIS ${stu.nis}` : ''}
                              </div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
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
                  disabled={saving}
                  className="rounded-lg bg-[#0EA5E9] px-4 py-2 text-xs font-medium text-white hover:bg-[#0284C7] disabled:opacity-60"
                >
                  {saving ? 'Menyimpan...' : modal.id ? 'Simpan Perubahan' : 'Simpan Program'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Buat Akun Pembina Program */}
      {coachModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 p-4">
          <div className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-[#BAE6FD] bg-white shadow-lg">
            <div className="flex items-center justify-between border-b border-[#BAE6FD] px-6 py-4">
              <div>
                <h3 className="text-base font-semibold text-[#0C4A6E]">
                  Buat Akun Pembina Program
                </h3>
                <p className="text-xs text-[#64748B]">
                  Akun khusus untuk mengisi absen, jurnal, dan tanda tangan PNG pada Program Khusus.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCoachModal(null)}
                className="rounded-lg p-1.5 text-[#64748B] hover:bg-[#E0F2FE]"
                aria-label="Tutup modal akun pembina program"
              >
                <X className="h-5 w-5" strokeWidth={1.75} />
              </button>
            </div>

            <form onSubmit={handleSaveCoachAccount} className="overflow-y-auto p-6 space-y-4">
              {teachers.length > 0 && (
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#0F172A]">
                    Ambil dari Guru SAGARA (Opsional)
                  </label>
                  <select
                    value={coachModal.teacher_id}
                    onChange={(e) => {
                      const tid = e.target.value;
                      const matched = teachers.find((t) => t.id === tid);
                      setCoachModal((prev) => {
                        if (!prev) return prev;
                        if (!matched) {
                          return { ...prev, teacher_id: '' };
                        }
                        const autoUsername = matched.nama
                          .split(',')[0]
                          .trim()
                          .toLowerCase()
                          .replace(/[^a-z0-9]+/g, '.')
                          .replace(/^\.+|\.+$/g, '');
                        return {
                          ...prev,
                          teacher_id: matched.id,
                          nama: matched.nama,
                          username: autoUsername,
                        };
                      });
                    }}
                    className="w-full rounded-lg border border-[#BAE6FD] bg-white px-3 py-2 text-sm text-[#0F172A]"
                  >
                    <option value="">-- Isi manual atau pilih Guru SAGARA --</option>
                    {teachers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.nama}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1.5 block text-xs font-medium text-[#0F172A]">
                    Nama Lengkap Pembina Program <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={coachModal.nama}
                    onChange={(e) =>
                      setCoachModal((prev) => (prev ? { ...prev, nama: e.target.value } : prev))
                    }
                    placeholder="Contoh: Siti Aminah, S.Pd."
                    className="w-full rounded-lg border border-[#BAE6FD] bg-white px-3 py-2 text-sm text-[#0F172A]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1.5 block text-xs font-medium text-[#0F172A]">
                    Jabatan Tercetak
                  </label>
                  <input
                    type="text"
                    value={coachModal.jabatan}
                    onChange={(e) =>
                      setCoachModal((prev) =>
                        prev ? { ...prev, jabatan: e.target.value } : prev
                      )
                    }
                    placeholder="Pembina Program"
                    className="w-full rounded-lg border border-[#BAE6FD] bg-white px-3 py-2 text-sm text-[#0F172A]"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#0F172A]">
                    Username <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={coachModal.username}
                    onChange={(e) =>
                      setCoachModal((prev) =>
                        prev ? { ...prev, username: e.target.value } : prev
                      )
                    }
                    placeholder="pembina.literasi"
                    className="w-full rounded-lg border border-[#BAE6FD] bg-white px-3 py-2 font-mono text-xs text-[#0F172A]"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#0F172A]">
                    Password Awal <span className="text-[#DC2626]">*</span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    <div className="relative flex-1">
                      <input
                        type={showCoachPassword ? 'text' : 'password'}
                        required
                        value={coachModal.password}
                        onChange={(e) =>
                          setCoachModal((prev) =>
                            prev ? { ...prev, password: e.target.value } : prev
                          )
                        }
                        placeholder="Min. 6 karakter"
                        className="w-full rounded-lg border border-[#BAE6FD] bg-white py-2 pl-3 pr-8 font-mono text-xs text-[#0F172A]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowCoachPassword((p) => !p)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B]"
                        aria-label="Lihat password"
                      >
                        {showCoachPassword ? (
                          <EyeOff className="h-3.5 w-3.5" strokeWidth={1.75} />
                        ) : (
                          <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
                        )}
                      </button>
                    </div>
                    <button
                      type="button"
                      title="Generate password acak"
                      onClick={() => {
                        setShowCoachPassword(true);
                        setCoachModal((prev) =>
                          prev ? { ...prev, password: generateRandomPassword(8) } : prev
                        );
                      }}
                      className="rounded-lg border border-[#BAE6FD] bg-white p-2 text-[#475569] hover:bg-[#F0F9FF]"
                    >
                      <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  </div>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#0F172A]">
                  Program Khusus yang Diampu <span className="text-[#DC2626]">*</span>
                </label>
                <div className="space-y-1.5 rounded-lg border border-[#BAE6FD] bg-[#F0F9FF] p-3">
                  {programs.map((prog) => {
                    const checked = coachModal.program_ids.includes(prog.id);
                    return (
                      <label
                        key={prog.id}
                        className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
                          checked
                            ? 'border-[#7DD3FC] bg-white font-semibold text-[#0C4A6E]'
                            : 'border-[#BAE6FD] bg-white/80 text-[#475569]'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setCoachModal((prev) => {
                                if (!prev) return prev;
                                const exists = prev.program_ids.includes(prog.id);
                                return {
                                  ...prev,
                                  program_ids: exists
                                    ? prev.program_ids.filter((id) => id !== prog.id)
                                    : [...prev.program_ids, prog.id],
                                };
                              })
                            }
                            className="h-3.5 w-3.5 rounded border-[#BAE6FD] text-[#0284C7]"
                          />
                          <span>
                            {prog.nama_ekstra} ({formatScheduleDaysLabel(prog)}
                            {prog.target_pertemuan_bulan ? ` · ${prog.target_pertemuan_bulan}x/bln` : ''})
                          </span>
                        </span>
                        <span className="text-[11px] font-normal text-[#64748B]">
                          {prog.kelas === 'Semua'
                            ? 'Semua Kelas'
                            : /^(kelas|kls)\b/i.test(prog.kelas)
                              ? prog.kelas
                              : `Kelas ${prog.kelas}`}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {coachModalError && <SupabaseErrorAlert message={coachModalError} />}

              <div className="flex items-center justify-end gap-2 border-t border-[#BAE6FD] pt-4">
                <button
                  type="button"
                  onClick={() => setCoachModal(null)}
                  className="rounded-lg border border-[#BAE6FD] bg-white px-4 py-2 text-xs font-medium text-[#475569] hover:bg-[#F0F9FF]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingCoach}
                  className="rounded-lg bg-[#0EA5E9] px-4 py-2 text-xs font-medium text-white hover:bg-[#0284C7] disabled:opacity-60"
                >
                  {savingCoach ? 'Menyimpan...' : 'Buat Akun Pembina Program'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
