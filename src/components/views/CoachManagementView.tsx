import {
  Check,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  Plus,
  RefreshCw,
  UserPlus,
  X,
} from 'lucide-react';
import { FormEvent, useState } from 'react';
import { SupabaseErrorAlert } from '@/src/components/ui/SupabaseErrorAlert';
import {
  getCoachEkstraDisplayLabel,
  getCoachRoleTitle,
  parseClassScopeInput,
} from '@/src/lib/classScope';
import { generateRandomPassword, hashPassword } from '@/src/lib/crypto';
import { saveProfile } from '@/src/lib/dataService';
import { formatScheduleDaysLabel } from '@/src/lib/schedule';
import {
  Extracurricular,
  MantraProfile,
  SchoolProfile,
  Teacher,
  UserRole,
} from '@/src/types/mantra';

interface CoachManagementViewProps {
  user: MantraProfile;
  schoolProfile: SchoolProfile | null;
  ekstras: Extracurricular[];
  teachers: Teacher[];
  profiles: MantraProfile[];
  onProfilesChanged: () => void;
}

type AccountType = 'pembina_ekstra' | 'pembina_program' | 'kepala_sekolah' | 'admin';
type AccountFilter = 'all' | AccountType;

interface CoachFormState {
  id?: string;
  user_id: string;
  account_type: AccountType;
  role: UserRole;
  nama: string;
  nip: string;
  jabatan: string;
  username: string;
  password: string;
  ekstra_ids: string[];
  ekstra_kelas_inputs: Record<string, string>;
  is_active: boolean;
  existingHash?: string;
  ttd_url: string | null;
}

function suggestUsernameFromName(rawName: string): string {
  return rawName
    .split(',')[0]
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '');
}

function splitSagaraCoachNames(rawValue: string): string[] {
  const clean = (rawValue || '').trim();
  if (!clean || clean === '-' || /^(belum ada|tidak ada|null|undefined)$/i.test(clean)) {
    return [];
  }
  return clean
    .split(/[;/&|\n]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && part !== '-');
}

interface ResolvedSagaraCoach {
  nama: string;
  nip: string;
  teacher: Teacher | null;
}

function resolveSagaraCoachesForEkstra(
  ekstra: Extracurricular,
  teachers: Teacher[]
): ResolvedSagaraCoach[] {
  const raw = (ekstra.pembina_id || '').trim();
  if (!raw || raw === '-') return [];

  const exactTeacher = teachers.find((t) => t.id === raw);
  if (exactTeacher) {
    return [
      {
        nama: exactTeacher.nama.trim(),
        nip: exactTeacher.nip || '-',
        teacher: exactTeacher,
      },
    ];
  }

  return splitSagaraCoachNames(raw).map((nameSegment) => {
    const matched = teachers.find(
      (t) => t.nama.trim().toLowerCase() === nameSegment.toLowerCase()
    );
    return {
      nama: matched ? matched.nama.trim() : nameSegment,
      nip: matched?.nip || '-',
      teacher: matched ?? null,
    };
  });
}

const ACCOUNT_TYPE_META: Record<
  AccountType,
  { label: string; badgeClass: string; desc: string; defaultJabatan: string; dbRole: UserRole }
> = {
  pembina_ekstra: {
    label: 'Pelatih Ekstra',
    badgeClass: 'border-[#A7F3D0] bg-[#ECFDF5] text-[#059669]',
    desc: 'Input absen & jurnal khusus pada ekstrakurikuler yang ditugaskan serta unggah TTD PNG pribadi.',
    defaultJabatan: 'Pelatih Ekstrakurikuler',
    dbRole: UserRole.PEMBINA,
  },
  pembina_program: {
    label: 'Pembina Program',
    badgeClass: 'border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]',
    desc: 'Input absen & jurnal khusus pada Program Khusus yang ditugaskan serta unggah TTD PNG pribadi.',
    defaultJabatan: 'Pembina Program',
    dbRole: UserRole.PEMBINA,
  },
  kepala_sekolah: {
    label: 'Kepala Sekolah',
    badgeClass: 'border-[#C4B5FD] bg-[#F5F3FF] text-[#6D28D9]',
    desc: 'Monitoring & unduh PDF seluruh kegiatan (read-only) serta unggah tanda tangan PNG pengesahan pribadi.',
    defaultJabatan: 'Kepala Sekolah',
    dbRole: UserRole.KEPALA_SEKOLAH,
  },
  admin: {
    label: 'Admin',
    badgeClass: 'border-[#7DD3FC] bg-[#E0F2FE] text-[#0369A1]',
    desc: 'Kelola akun pengguna, Program Khusus, mode cetak TTD, dan bantuan input operasional.',
    defaultJabatan: 'Operator / Administrator Sistem',
    dbRole: UserRole.ADMIN,
  },
};

export function CoachManagementView({
  user,
  schoolProfile,
  ekstras,
  teachers,
  profiles,
  onProfilesChanged,
}: CoachManagementViewProps) {
  const [formModal, setFormModal] = useState<CoachFormState | null>(null);
  const [roleFilter, setRoleFilter] = useState<AccountFilter>('all');
  const [showPassword, setShowPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [lastCreatedCreds, setLastCreatedCreds] = useState<{
    nama: string;
    accountType: AccountType;
    username: string;
    password: string;
  } | null>(null);
  const [showSagaraPicker, setShowSagaraPicker] = useState(false);

  const regularEkstras = ekstras.filter((e) => e.jenis !== 'program_khusus');
  const programKhususList = ekstras.filter((e) => e.jenis === 'program_khusus');
  const regularEkstraIdSet = new Set(regularEkstras.map((e) => e.id));
  const programKhususIdSet = new Set(programKhususList.map((e) => e.id));

  const classifyProfile = (prof: MantraProfile) => {
    if (prof.role === UserRole.ADMIN) {
      return {
        isAdmin: true,
        isKepala: false,
        isProgramCoach: false,
        isEkstraCoach: false,
        primaryType: 'admin' as AccountType,
      };
    }
    if (prof.role === UserRole.KEPALA_SEKOLAH) {
      return {
        isAdmin: false,
        isKepala: true,
        isProgramCoach: false,
        isEkstraCoach: false,
        primaryType: 'kepala_sekolah' as AccountType,
      };
    }
    const hasRegular = prof.ekstra_ids.some((id) => regularEkstraIdSet.has(id));
    const hasProgram = prof.ekstra_ids.some((id) => programKhususIdSet.has(id));
    const jabatanProgram = prof.jabatan.toLowerCase().includes('program');
    const idProgram = prof.user_id.startsWith('pembina-program-');
    const isProgramCoach = hasProgram || jabatanProgram || idProgram;
    const isEkstraCoach = hasRegular || !isProgramCoach;
    const primaryType: AccountType =
      isProgramCoach && !hasRegular ? 'pembina_program' : 'pembina_ekstra';
    return {
      isAdmin: false,
      isKepala: false,
      isProgramCoach,
      isEkstraCoach,
      primaryType,
    };
  };

  const usesRomanClasses = ekstras.some((e) => /\b(X|XI|XII)\b/i.test(e.kelas));
  const classQuickPresets = usesRomanClasses
    ? [
        { label: 'Semua', value: '' },
        { label: 'X', value: 'X' },
        { label: 'XI', value: 'XI' },
        { label: 'XII', value: 'XII' },
      ]
    : [
        { label: 'Semua', value: '' },
        { label: '1', value: '1' },
        { label: '2', value: '2' },
        { label: '3', value: '3' },
        { label: '4', value: '4' },
        { label: '5', value: '5' },
        { label: '6', value: '6' },
      ];

  const visibleProfiles = profiles.filter((p) => {
    if (roleFilter === 'all') return true;
    const info = classifyProfile(p);
    if (roleFilter === 'admin') return info.isAdmin;
    if (roleFilter === 'kepala_sekolah') return info.isKepala;
    if (roleFilter === 'pembina_program') return info.isProgramCoach;
    return info.isEkstraCoach;
  });

  const roleCounts = {
    all: profiles.length,
    pembina_ekstra: profiles.filter((p) => classifyProfile(p).isEkstraCoach).length,
    pembina_program: profiles.filter((p) => classifyProfile(p).isProgramCoach).length,
    kepala_sekolah: profiles.filter((p) => p.role === UserRole.KEPALA_SEKOLAH).length,
    admin: profiles.filter((p) => p.role === UserRole.ADMIN).length,
  };

  const openAddManual = (forcedType?: AccountType) => {
    setError(null);
    setShowPassword(true);
    const defaultType: AccountType =
      forcedType ?? (roleFilter === 'all' ? 'pembina_ekstra' : roleFilter);
    const meta = ACCOUNT_TYPE_META[defaultType];
    const idPrefix =
      defaultType === 'kepala_sekolah'
        ? 'kepsek'
        : defaultType === 'admin'
          ? 'admin'
          : defaultType === 'pembina_program'
            ? 'pembina-program'
            : 'pembina';

    setFormModal({
      user_id: `${idPrefix}-${Date.now()}`,
      account_type: defaultType,
      role: meta.dbRole,
      nama:
        defaultType === 'kepala_sekolah' ? schoolProfile?.nama_kepala_sekolah || '' : '',
      nip:
        defaultType === 'kepala_sekolah'
          ? schoolProfile?.nip_kepala_sekolah || '-'
          : '-',
      jabatan: meta.defaultJabatan,
      username: defaultType === 'kepala_sekolah' ? 'kepsek' : '',
      password: generateRandomPassword(8),
      ekstra_ids: [],
      ekstra_kelas_inputs: {},
      is_active: true,
      ttd_url: null,
    });
  };

  const openAddFromTeacher = (teacher: Teacher) => {
    setShowSagaraPicker(false);
    setError(null);
    setShowPassword(true);
    const isKepsek = (teacher.jabatan || '').toLowerCase().includes('kepala sekolah');
    const teacherMatchesEkstra = (e: Extracurricular): boolean => {
      if (e.pembina_id === teacher.id) return true;
      return resolveSagaraCoachesForEkstra(e, teachers).some(
        (c) =>
          c.teacher?.id === teacher.id ||
          c.nama.toLowerCase() === teacher.nama.trim().toLowerCase()
      );
    };
    const assignedPrograms = ekstras.filter(
      (e) => e.jenis === 'program_khusus' && teacherMatchesEkstra(e)
    );
    const assignedRegulars = ekstras.filter(
      (e) => e.jenis !== 'program_khusus' && teacherMatchesEkstra(e)
    );
    const preferProgram =
      !isKepsek &&
      (roleFilter === 'pembina_program' ||
        (assignedPrograms.length > 0 && assignedRegulars.length === 0));

    const suggestedType: AccountType = isKepsek
      ? 'kepala_sekolah'
      : preferProgram
        ? 'pembina_program'
        : 'pembina_ekstra';
    const meta = ACCOUNT_TYPE_META[suggestedType];
    const suggestedUsername = isKepsek ? 'kepsek' : suggestUsernameFromName(teacher.nama);

    setFormModal({
      user_id: teacher.id,
      account_type: suggestedType,
      role: meta.dbRole,
      nama: teacher.nama,
      nip: teacher.nip || '-',
      jabatan:
        preferProgram
          ? 'Pembina Program'
          : teacher.jabatan || meta.defaultJabatan,
      username: suggestedUsername,
      password: generateRandomPassword(8),
      ekstra_ids: isKepsek
        ? []
        : ekstras.filter(teacherMatchesEkstra).map((e) => e.id),
      ekstra_kelas_inputs: {},
      is_active: true,
      ttd_url: null,
    });
  };

  const openEdit = (prof: MantraProfile) => {
    setError(null);
    setShowPassword(false);
    const info = classifyProfile(prof);
    const kelasInputs: Record<string, string> = {};
    if (prof.ekstra_kelas_map) {
      Object.entries(prof.ekstra_kelas_map).forEach(([ekstraId, classes]) => {
        if (Array.isArray(classes) && classes.length > 0) {
          kelasInputs[ekstraId] = classes.join(', ');
        }
      });
    }
    setFormModal({
      id: prof.id,
      user_id: prof.user_id,
      account_type: info.primaryType,
      role: prof.role,
      nama: prof.nama,
      nip: prof.nip || '-',
      jabatan: prof.jabatan,
      username: prof.username,
      password: '',
      ekstra_ids: [...prof.ekstra_ids],
      ekstra_kelas_inputs: kelasInputs,
      is_active: prof.is_active,
      existingHash: prof.password_hash,
      ttd_url: prof.ttd_url,
    });
  };

  const applySagaraCoachCandidate = (
    candidate: ResolvedSagaraCoach,
    ekstra: Extracurricular
  ) => {
    const roleTitle = getCoachRoleTitle(ekstra.jenis, ekstra.nama_ekstra);
    setFormModal((prev) => {
      if (!prev) return prev;
      const nextEkstraIds = prev.ekstra_ids.includes(ekstra.id)
        ? prev.ekstra_ids
        : [...prev.ekstra_ids, ekstra.id];
      const defaultJabatan = ACCOUNT_TYPE_META[prev.account_type].defaultJabatan;
      const shouldUpdateJabatan =
        !prev.jabatan.trim() || prev.jabatan.trim() === defaultJabatan;
      return {
        ...prev,
        user_id: candidate.teacher ? candidate.teacher.id : prev.user_id,
        nama: candidate.nama,
        nip: candidate.nip || prev.nip,
        username: prev.username.trim()
          ? prev.username
          : suggestUsernameFromName(candidate.nama),
        jabatan: shouldUpdateJabatan
          ? candidate.teacher?.jabatan || `${roleTitle} ${ekstra.nama_ekstra}`
          : prev.jabatan,
        ekstra_ids: nextEkstraIds,
      };
    });
  };

  const toggleEkstraId = (ekstraId: string) => {
    setFormModal((prev) => {
      if (!prev) return prev;
      const exists = prev.ekstra_ids.includes(ekstraId);
      const nextInputs = { ...prev.ekstra_kelas_inputs };
      if (exists) {
        delete nextInputs[ekstraId];
      }
      const nextEkstraIds = exists
        ? prev.ekstra_ids.filter((id) => id !== ekstraId)
        : [...prev.ekstra_ids, ekstraId];

      let nextNama = prev.nama;
      let nextNip = prev.nip;
      let nextUserId = prev.user_id;
      let nextUsername = prev.username;
      let nextJabatan = prev.jabatan;

      if (!exists && !prev.id) {
        const targetEkstra = ekstras.find((e) => e.id === ekstraId);
        if (targetEkstra) {
          const candidates = resolveSagaraCoachesForEkstra(targetEkstra, teachers);
          const unregistered = candidates.find(
            (c) =>
              !profiles.some(
                (p) => p.nama.trim().toLowerCase() === c.nama.toLowerCase()
              )
          );
          const picked = unregistered ?? candidates[0];
          const defaultJabatan = ACCOUNT_TYPE_META[prev.account_type].defaultJabatan;
          const roleTitle = getCoachRoleTitle(targetEkstra.jenis, targetEkstra.nama_ekstra);

          if (!prev.nama.trim() && picked) {
            nextNama = picked.nama;
            if (prev.nip === '-' && picked.nip && picked.nip !== '-') {
              nextNip = picked.nip;
            }
            if (picked.teacher) {
              nextUserId = picked.teacher.id;
            }
            if (!prev.username.trim()) {
              nextUsername = suggestUsernameFromName(picked.nama);
            }
          }
          if (!prev.jabatan.trim() || prev.jabatan.trim() === defaultJabatan) {
            nextJabatan =
              picked?.teacher?.jabatan || `${roleTitle} ${targetEkstra.nama_ekstra}`;
          }
        }
      }

      return {
        ...prev,
        user_id: nextUserId,
        nama: nextNama,
        nip: nextNip,
        username: nextUsername,
        jabatan: nextJabatan,
        ekstra_ids: nextEkstraIds,
        ekstra_kelas_inputs: nextInputs,
      };
    });
  };

  const setEkstraKelasInput = (ekstraId: string, raw: string) => {
    setFormModal((prev) =>
      prev
        ? {
            ...prev,
            ekstra_kelas_inputs: {
              ...prev.ekstra_kelas_inputs,
              [ekstraId]: raw,
            },
          }
        : prev
    );
  };

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    if (!formModal) return;
    setError(null);

    if (!formModal.nama.trim() || !formModal.username.trim()) {
      setError('Nama lengkap dan username wajib diisi.');
      return;
    }

    if (!formModal.id && !formModal.password.trim()) {
      setError('Password awal wajib diisi untuk akun baru.');
      return;
    }

    setSaving(true);
    try {
      const passwordHash = formModal.password.trim()
        ? await hashPassword(formModal.password.trim())
        : formModal.existingHash || (await hashPassword(generateRandomPassword(10)));

      const isPembina = formModal.role === UserRole.PEMBINA;
      const ekstraIds = isPembina ? formModal.ekstra_ids : [];
      const ekstraKelasMap: Record<string, string[]> = {};
      if (isPembina) {
        formModal.ekstra_ids.forEach((ekstraId) => {
          const parsed = parseClassScopeInput(formModal.ekstra_kelas_inputs[ekstraId] || '');
          if (parsed.length > 0) {
            ekstraKelasMap[ekstraId] = parsed;
          }
        });
      }

      const isSelf = formModal.id === user.id;

      await saveProfile(user, {
        id: formModal.id,
        user_id: formModal.user_id,
        username: formModal.username.trim().toLowerCase(),
        password_hash: passwordHash,
        nama: formModal.nama.trim(),
        nip: formModal.nip.trim() || '-',
        jabatan:
          formModal.jabatan.trim() || ACCOUNT_TYPE_META[formModal.account_type].defaultJabatan,
        role: isSelf ? user.role : formModal.role,
        ekstra_ids: ekstraIds,
        ekstra_kelas_map: ekstraKelasMap,
        is_active: isSelf ? true : formModal.is_active,
        ttd_url: formModal.ttd_url,
      });

      if (formModal.password.trim()) {
        setLastCreatedCreds({
          nama: formModal.nama.trim(),
          accountType: formModal.account_type,
          username: formModal.username.trim().toLowerCase(),
          password: formModal.password.trim(),
        });
      }

      setFormModal(null);
      onProfilesChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan akun pengguna.');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyLoginInfo = async (prof: MantraProfile, explicitPassword?: string) => {
    const info = classifyProfile(prof);
    const ekstraNames =
      prof.ekstra_ids
        .map((id) => {
          const ex = ekstras.find((e) => e.id === id);
          return ex ? getCoachEkstraDisplayLabel(prof, ex) : null;
        })
        .filter(Boolean)
        .join(', ') || '-';

    const roleLabel =
      info.isEkstraCoach && info.isProgramCoach
        ? 'Pembina Ekstra & Program'
        : ACCOUNT_TYPE_META[info.primaryType].label;

    const assignmentLineLabel =
      info.isProgramCoach && !info.isEkstraCoach
        ? 'Program Khusus'
        : info.isProgramCoach
          ? 'Ekstrakurikuler & Program'
          : 'Ekstrakurikuler';

    const roleNote =
      prof.role === UserRole.KEPALA_SEKOLAH
        ? 'Silakan login untuk memonitor seluruh kegiatan, mengunduh PDF, dan mengunggah TTD PNG pengesahan Kepala Sekolah.'
        : prof.role === UserRole.ADMIN
          ? 'Silakan login untuk mengelola akun pengguna, Program Khusus, dan pengaturan cetak.'
          : 'Silakan login untuk mengisi absen, jurnal kegiatan (wajib foto), dan mengunggah TTD PNG transparan.';

    const text = [
      `Info Login MANTRA — ${schoolProfile?.nama_sekolah || 'Sekolah'}`,
      `Nama: ${prof.nama}`,
      `Peran: ${roleLabel}`,
      ...(prof.role === UserRole.PEMBINA ? [`${assignmentLineLabel}: ${ekstraNames}`] : []),
      `Username: ${prof.username}`,
      explicitPassword
        ? `Password: ${explicitPassword}`
        : `Password: (sesuai password yang diberikan Admin)`,
      ``,
      roleNote,
    ].join('\n');

    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(prof.id);
      setTimeout(() => setCopiedId(null), 2200);
    } catch {
      // Fallback jika clipboard API dibatasi
    }
  };

  const handleCopyLastCreds = async () => {
    if (!lastCreatedCreds) return;
    const text = [
      `Info Login MANTRA — ${schoolProfile?.nama_sekolah || 'Sekolah'}`,
      `Nama: ${lastCreatedCreds.nama}`,
      `Username: ${lastCreatedCreds.username}`,
      `Password: ${lastCreatedCreds.password}`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId('last-creds');
      setTimeout(() => setCopiedId(null), 2200);
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Aksi */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[#0F172A]">
            Daftar Akun Pengguna (Pelatih Ekstra, Pembina Program, Kepala Sekolah & Admin)
          </h2>
          <p className="text-xs text-[#64748B]">
            Kelola akun Admin, Kepala Sekolah, Pelatih Ekstrakurikuler, dan Pembina Program Khusus.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowSagaraPicker(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#BAE6FD] bg-white px-3.5 py-2 text-xs font-medium text-[#0F172A] hover:bg-[#F0F9FF] whitespace-nowrap"
          >
            <UserPlus className="h-3.5 w-3.5 text-[#0284C7]" strokeWidth={1.75} />
            Tarik dari Guru SAGARA
          </button>
          <button
            type="button"
            onClick={() => openAddManual('pembina_program')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#99F6E4] bg-[#F0FDFA] px-3.5 py-2 text-xs font-medium text-[#0F766E] hover:bg-[#CCFBF1] whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
            Tambah Pembina Program
          </button>
          <button
            type="button"
            onClick={() => openAddManual()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0EA5E9] px-4 py-2 text-xs font-medium text-white hover:bg-[#0284C7] whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
            Tambah Akun
          </button>
        </div>
      </div>

      {/* Filter Peran */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            { key: 'all', label: `Semua (${roleCounts.all})` },
            {
              key: 'pembina_ekstra',
              label: `Pelatih Ekstra (${roleCounts.pembina_ekstra})`,
            },
            {
              key: 'pembina_program',
              label: `Pembina Program (${roleCounts.pembina_program})`,
            },
            {
              key: 'kepala_sekolah',
              label: `Kepala Sekolah (${roleCounts.kepala_sekolah})`,
            },
            { key: 'admin', label: `Admin (${roleCounts.admin})` },
          ] as Array<{ key: AccountFilter; label: string }>
        ).map((tab) => {
          const active = roleFilter === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setRoleFilter(tab.key)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'border-[#0284C7] bg-[#0EA5E9] text-white'
                  : 'border-[#BAE6FD] bg-white text-[#475569] hover:bg-[#F0F9FF] hover:text-[#0C4A6E]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Info kredensial baru untuk langsung dibagikan via WhatsApp */}
      {lastCreatedCreds && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] px-5 py-3.5 text-xs text-[#059669]">
          <div>
            <span className="font-semibold">Password diperbarui untuk {lastCreatedCreds.nama}:</span>{' '}
            <span className="font-mono">
              {lastCreatedCreds.username} / {lastCreatedCreds.password}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyLastCreds}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#A7F3D0] bg-white px-3 py-1.5 text-xs font-medium text-[#059669] hover:bg-[#D1FAE5] whitespace-nowrap"
            >
              {copiedId === 'last-creds' ? (
                <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
              ) : (
                <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
              {copiedId === 'last-creds' ? 'Tersalin' : 'Salin Info Login'}
            </button>
            <button
              type="button"
              onClick={() => setLastCreatedCreds(null)}
              className="rounded p-1 hover:bg-[#D1FAE5]"
              aria-label="Tutup informasi"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          </div>
        </div>
      )}

      {/* Tabel Akun Pengguna */}
      <div className="overflow-hidden rounded-xl border border-[#BAE6FD] bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px] text-left text-sm">
            <thead>
              <tr className="border-b border-[#BAE6FD] bg-[#F0F9FF] text-xs font-medium text-[#475569]">
                <th className="px-6 py-3">Nama & Jabatan</th>
                <th className="px-4 py-3">Peran</th>
                <th className="px-4 py-3">Username</th>
                <th className="px-4 py-3">Cakupan Akses / Penugasan</th>
                <th className="px-4 py-3">TTD PNG</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-6 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E0F2FE]">
              {visibleProfiles.map((prof) => {
                const info = classifyProfile(prof);
                const roleMeta = ACCOUNT_TYPE_META[info.primaryType];
                const assignedEntries = prof.ekstra_ids
                  .map((id) => {
                    const ex = ekstras.find((e) => e.id === id);
                    if (!ex) return null;
                    return {
                      id: ex.id,
                      isProgram: ex.jenis === 'program_khusus',
                      label: getCoachEkstraDisplayLabel(prof, ex),
                    };
                  })
                  .filter(
                    (item): item is { id: string; isProgram: boolean; label: string } =>
                      Boolean(item)
                  );

                return (
                  <tr key={prof.id} className="hover:bg-[#F0F9FF]">
                    <td className="px-6 py-3.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-[#0F172A]">{prof.nama}</span>
                        {(prof.role === UserRole.ADMIN || prof.role === UserRole.KEPALA_SEKOLAH) && (
                          <span className="text-[11px] font-medium text-[#0284C7]">
                            Sinkron SAGARA
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-xs text-[#64748B] tabular-nums">
                        {prof.role === UserRole.KEPALA_SEKOLAH
                          ? `${prof.jabatan} · NIP ${prof.nip || '-'}`
                          : prof.jabatan}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      {prof.role === UserRole.PEMBINA &&
                      info.isEkstraCoach &&
                      info.isProgramCoach ? (
                        <div className="flex flex-wrap gap-1">
                          <span
                            className={`inline-block rounded-lg border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${ACCOUNT_TYPE_META.pembina_ekstra.badgeClass}`}
                          >
                            Pembina Ekstra
                          </span>
                          <span
                            className={`inline-block rounded-lg border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${ACCOUNT_TYPE_META.pembina_program.badgeClass}`}
                          >
                            Pembina Program
                          </span>
                        </div>
                      ) : (
                        <span
                          className={`inline-block rounded-lg border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${roleMeta.badgeClass}`}
                        >
                          {roleMeta.label}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs text-[#475569]">
                      {prof.username}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-[#0F172A]">
                      {prof.role === UserRole.ADMIN ? (
                        <span className="text-[#475569]">Kelola sistem, akun & program</span>
                      ) : prof.role === UserRole.KEPALA_SEKOLAH ? (
                        <span className="text-[#475569]">Monitoring read-only & pengesahan</span>
                      ) : assignedEntries.length > 0 ? (
                        <div className="space-y-1">
                          {assignedEntries.map((item) => (
                            <div key={item.id} className="font-medium text-[#0C4A6E]">
                              {item.isProgram ? (
                                <span className="mr-1.5 inline-block rounded border border-[#99F6E4] bg-[#F0FDFA] px-1.5 py-0.5 text-[10px] font-semibold text-[#0F766E]">
                                  Program
                                </span>
                              ) : null}
                              {item.label}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <span className="text-[#94A3B8]">Belum ditugaskan</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      {prof.role === UserRole.ADMIN ? (
                        <span className="text-[#94A3B8]">Tidak diperlukan</span>
                      ) : prof.ttd_url ? (
                        <span className="font-medium text-[#059669]">Tersedia</span>
                      ) : (
                        <span className="text-[#D97706]">Belum diunggah</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`inline-block rounded-lg border px-2 py-0.5 text-xs font-medium ${
                          prof.is_active
                            ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#059669]'
                            : 'border-[#BAE6FD] bg-[#F0F9FF] text-[#64748B]'
                        }`}
                      >
                        {prof.is_active ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </td>
                    <td className="px-6 py-3.5">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => handleCopyLoginInfo(prof)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#BAE6FD] bg-white px-2.5 py-1.5 text-xs font-medium text-[#475569] hover:bg-[#F0F9FF] hover:text-[#0F172A] whitespace-nowrap"
                        >
                          {copiedId === prof.id ? (
                            <Check className="h-3.5 w-3.5 text-[#059669]" strokeWidth={1.75} />
                          ) : (
                            <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
                          )}
                          {copiedId === prof.id ? 'Tersalin' : 'Salin Info Login'}
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(prof)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#BAE6FD] bg-white px-2.5 py-1.5 text-xs font-medium text-[#0F172A] hover:bg-[#F0F9FF] whitespace-nowrap"
                        >
                          <Edit3 className="h-3.5 w-3.5" strokeWidth={1.75} />
                          Edit
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}

              {visibleProfiles.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-6 py-10 text-center text-sm text-[#64748B]">
                    Belum ada akun pada kategori peran ini.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Tarik dari Guru SAGARA */}
      {showSagaraPicker && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 p-4">
          <div className="w-full max-w-lg overflow-hidden rounded-xl border border-[#BAE6FD] bg-white shadow-lg">
            <div className="flex items-center justify-between border-b border-[#BAE6FD] px-6 py-4">
              <div>
                <h3 className="text-base font-semibold text-[#0F172A]">Pilih Guru dari SAGARA</h3>
                <p className="text-xs text-[#64748B]">
                  Data nama dan jabatan ditarik otomatis dari tabel guru SAGARA.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSagaraPicker(false)}
                className="rounded-lg p-1.5 text-[#64748B] hover:bg-[#E0F2FE]"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>
            <div className="max-h-96 divide-y divide-[#E0F2FE] overflow-y-auto">
              {teachers.map((t) => {
                const alreadyExists = profiles.some((p) => p.user_id === t.id);
                return (
                  <div
                    key={t.id}
                    className="flex items-center justify-between gap-3 px-6 py-3.5 hover:bg-[#F0F9FF]"
                  >
                    <div>
                      <div className="text-sm font-medium text-[#0F172A]">{t.nama}</div>
                      <div className="text-xs text-[#64748B]">
                        {t.jabatan || 'Guru / Pembina'}
                      </div>
                    </div>
                    {alreadyExists ? (
                      <span className="text-xs text-[#059669] font-medium">Sudah terdaftar</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openAddFromTeacher(t)}
                        className="rounded-lg bg-[#0EA5E9] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0284C7] whitespace-nowrap"
                      >
                        Buat Akun
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Modal Form Tambah / Edit Akun Pengguna */}
      {formModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 p-4">
          <div className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-[#BAE6FD] bg-white shadow-lg">
            <div className="flex items-center justify-between border-b border-[#BAE6FD] px-6 py-4">
              <h3 className="text-base font-semibold text-[#0F172A]">
                {formModal.id ? 'Edit Akun Pengguna' : 'Tambah Akun Pengguna'}
              </h3>
              <button
                type="button"
                onClick={() => setFormModal(null)}
                className="rounded-lg p-1.5 text-[#64748B] hover:bg-[#E0F2FE]"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            <form onSubmit={handleSave} className="overflow-y-auto p-6 space-y-4">
              {/* Pilihan Peran (Pembina Ekstra / Pembina Program / Kepala Sekolah / Admin) */}
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#0F172A]">
                  Peran Akun <span className="text-[#DC2626]">*</span>
                </label>
                <select
                  value={formModal.account_type}
                  disabled={formModal.id === user.id}
                  onChange={(e) => {
                    const nextType = e.target.value as AccountType;
                    const meta = ACCOUNT_TYPE_META[nextType];
                    setFormModal((prev) => {
                      if (!prev) return prev;
                      const prevDefaultJabatan =
                        ACCOUNT_TYPE_META[prev.account_type].defaultJabatan;
                      const shouldReplaceJabatan =
                        !prev.jabatan.trim() || prev.jabatan.trim() === prevDefaultJabatan;
                      return {
                        ...prev,
                        account_type: nextType,
                        role: meta.dbRole,
                        jabatan: shouldReplaceJabatan ? meta.defaultJabatan : prev.jabatan,
                        nama:
                          !prev.id &&
                          !prev.nama.trim() &&
                          nextType === 'kepala_sekolah'
                            ? schoolProfile?.nama_kepala_sekolah || ''
                            : prev.nama,
                        nip:
                          !prev.id &&
                          prev.nip === '-' &&
                          nextType === 'kepala_sekolah'
                            ? schoolProfile?.nip_kepala_sekolah || '-'
                            : prev.nip,
                      };
                    });
                  }}
                  className="w-full rounded-lg border border-[#BAE6FD] bg-white px-3 py-2 text-sm text-[#0F172A] disabled:bg-[#F0F9FF] disabled:text-[#64748B]"
                >
                  <option value="pembina_ekstra">Pelatih Ekstrakurikuler</option>
                  <option value="pembina_program">Pembina Program Khusus</option>
                  <option value="kepala_sekolah">Kepala Sekolah (Monitoring & TTD)</option>
                  <option value="admin">Admin (Pengelola Sistem)</option>
                </select>
                <p className="mt-1 text-[11px] text-[#64748B]">
                  {ACCOUNT_TYPE_META[formModal.account_type].desc}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1.5 block text-xs font-medium text-[#0F172A]">
                    Nama Lengkap <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={formModal.nama}
                    onChange={(e) =>
                      setFormModal((prev) => (prev ? { ...prev, nama: e.target.value } : prev))
                    }
                    className="w-full rounded-lg border border-[#BAE6FD] bg-white px-3 py-2 text-sm text-[#0F172A]"
                  />
                  {!formModal.id && formModal.role === UserRole.PEMBINA && (() => {
                    const suggestions: Array<{ candidate: ResolvedSagaraCoach; ekstra: Extracurricular }> = [];
                    const seenKeys = new Set<string>();
                    ekstras.forEach((ekstra) => {
                      const matchesType =
                        formModal.account_type === 'pembina_program'
                          ? ekstra.jenis === 'program_khusus'
                          : ekstra.jenis !== 'program_khusus';
                      if (!matchesType) return;
                      resolveSagaraCoachesForEkstra(ekstra, teachers).forEach((candidate) => {
                        const alreadyExists = profiles.some(
                          (p) =>
                            p.nama.trim().toLowerCase() === candidate.nama.toLowerCase() &&
                            p.ekstra_ids.includes(ekstra.id)
                        );
                        if (alreadyExists) return;
                        const key = `${ekstra.id}__${candidate.nama.toLowerCase()}`;
                        if (seenKeys.has(key)) return;
                        seenKeys.add(key);
                        suggestions.push({ candidate, ekstra });
                      });
                    });
                    if (suggestions.length === 0) return null;
                    return (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] text-[#64748B]">Terdeteksi di database:</span>
                        {suggestions.map(({ candidate, ekstra }) => (
                          <button
                            key={`${ekstra.id}-${candidate.nama}`}
                            type="button"
                            onClick={() => applySagaraCoachCandidate(candidate, ekstra)}
                            className="rounded-md border border-[#7DD3FC] bg-[#F0F9FF] px-2 py-0.5 text-[11px] font-medium text-[#0369A1] transition-colors hover:bg-[#E0F2FE]"
                          >
                            {candidate.nama} · {ekstra.nama_ekstra}
                          </button>
                        ))}
                      </div>
                    );
                  })()}
                </div>

                {formModal.role === UserRole.KEPALA_SEKOLAH && (
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[#0F172A]">
                      NIP Kepala Sekolah
                    </label>
                    <input
                      type="text"
                      value={formModal.nip}
                      onChange={(e) =>
                        setFormModal((prev) => (prev ? { ...prev, nip: e.target.value } : prev))
                      }
                      placeholder="-"
                      className="w-full rounded-lg border border-[#BAE6FD] bg-white px-3 py-2 text-sm text-[#0F172A] tabular-nums"
                    />
                  </div>
                )}

                <div className={formModal.role === UserRole.KEPALA_SEKOLAH ? '' : 'sm:col-span-2'}>
                  <label className="mb-1.5 block text-xs font-medium text-[#0F172A]">
                    Jabatan
                  </label>
                  <input
                    type="text"
                    value={formModal.jabatan}
                    onChange={(e) =>
                      setFormModal((prev) => (prev ? { ...prev, jabatan: e.target.value } : prev))
                    }
                    className="w-full rounded-lg border border-[#BAE6FD] bg-white px-3 py-2 text-sm text-[#0F172A]"
                  />
                </div>
              </div>

              {/* Multi-select Program Khusus & Ekstrakurikuler + Kelas (Pembina Ekstra / Pembina Program) */}
              {formModal.role === UserRole.PEMBINA && (
                <div className="space-y-3">
                  {(formModal.account_type === 'pembina_program'
                    ? [
                        {
                          key: 'program',
                          title: 'Program Khusus yang Diampu',
                          emptyText:
                            'Belum ada Program Khusus. Buat terlebih dahulu di menu Program Khusus.',
                          items: programKhususList,
                        },
                        {
                          key: 'ekstra',
                          title: 'Ekstrakurikuler Tambahan (Opsional)',
                          emptyText: 'Belum ada data ekstrakurikuler.',
                          items: regularEkstras,
                        },
                      ]
                    : [
                        {
                          key: 'ekstra',
                          title: 'Ekstrakurikuler & Kelas yang Diampu',
                          emptyText: 'Belum ada data ekstrakurikuler.',
                          items: regularEkstras,
                        },
                        {
                          key: 'program',
                          title: 'Program Khusus Tambahan (Opsional)',
                          emptyText: 'Belum ada Program Khusus.',
                          items: programKhususList,
                        },
                      ]
                  ).map((group) => {
                    if (
                      group.items.length === 0 &&
                      !(formModal.account_type === 'pembina_program' && group.key === 'program')
                    ) {
                      return null;
                    }
                    return (
                      <div key={group.key}>
                        <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
                          <label className="text-xs font-medium text-[#0F172A]">
                            {group.title}
                          </label>
                          <span className="text-[11px] text-[#64748B]">
                            Jika 1 kegiatan punya 2 pembina, isi kelas berbeda per akun
                          </span>
                        </div>
                        <div className="space-y-2 rounded-lg border border-[#BAE6FD] bg-[#F0F9FF] p-3">
                          {group.items.length === 0 ? (
                            <div className="py-2 text-center text-xs text-[#64748B]">
                              {group.emptyText}
                            </div>
                          ) : (
                            group.items.map((ekstra) => {
                              const checked = formModal.ekstra_ids.includes(ekstra.id);
                              const kelasVal = formModal.ekstra_kelas_inputs[ekstra.id] ?? '';
                              const masterKelasLabel =
                                ekstra.kelas === 'Semua'
                                  ? 'Semua Kelas'
                                  : /^(kelas|kls)\b/i.test(ekstra.kelas)
                                    ? ekstra.kelas
                                    : `Kelas ${ekstra.kelas}`;
                              return (
                                <div
                                  key={ekstra.id}
                                  className={`rounded-lg border px-3 py-2.5 text-xs transition-colors ${
                                    checked
                                      ? 'border-[#7DD3FC] bg-white'
                                      : 'border-[#BAE6FD] bg-white/80'
                                  }`}
                                >
                                  <label className="flex cursor-pointer items-center justify-between gap-2">
                                    <span
                                      className={`flex items-center gap-2.5 ${
                                        checked ? 'font-semibold text-[#0C4A6E]' : 'text-[#475569]'
                                      }`}
                                    >
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() => toggleEkstraId(ekstra.id)}
                                        className="h-4 w-4 rounded border-[#BAE6FD] text-[#0284C7]"
                                      />
                                      <span>
                                        {ekstra.nama_ekstra} ({formatScheduleDaysLabel(ekstra)}
                                        {ekstra.target_pertemuan_bulan
                                          ? `, ${ekstra.target_pertemuan_bulan}x/bln`
                                          : ''}
                                        {ekstra.jam_pelaksanaan ? `, ${ekstra.jam_pelaksanaan}` : ''})
                                      </span>
                                    </span>
                                    <span className="text-[11px] text-[#64748B]">
                                      {masterKelasLabel}
                                    </span>
                                  </label>

                                  {checked && (
                                    <div className="mt-2.5 border-t border-[#E0F2FE] pt-2.5 space-y-1.5">
                                      <div className="flex flex-wrap items-center justify-between gap-2">
                                        <span className="text-[11px] font-medium text-[#475569]">
                                          Kelas yang Diampu:
                                        </span>
                                        <div className="flex flex-wrap items-center gap-1">
                                          {classQuickPresets.map((preset) => {
                                            const isActive =
                                              kelasVal.trim().toUpperCase() ===
                                              preset.value.toUpperCase();
                                            return (
                                              <button
                                                key={preset.label}
                                                type="button"
                                                onClick={() =>
                                                  setEkstraKelasInput(ekstra.id, preset.value)
                                                }
                                                className={`rounded border px-2 py-0.5 text-[10px] font-medium transition-colors ${
                                                  isActive
                                                    ? 'border-[#0284C7] bg-[#0EA5E9] text-white'
                                                    : 'border-[#BAE6FD] bg-[#F0F9FF] text-[#0369A1] hover:bg-[#E0F2FE]'
                                                }`}
                                              >
                                                {preset.label}
                                              </button>
                                            );
                                          })}
                                        </div>
                                      </div>
                                      <input
                                        type="text"
                                        value={kelasVal}
                                        onChange={(e) =>
                                          setEkstraKelasInput(ekstra.id, e.target.value)
                                        }
                                        placeholder="Kosongkan untuk semua kelas, atau mis: 4, 5 / 4A"
                                        className="w-full rounded-md border border-[#BAE6FD] bg-[#F8FDFF] px-2.5 py-1.5 text-xs text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0EA5E9] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
                                      />
                                    </div>
                                  )}
                                </div>
                              );
                            })
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {formModal.role !== UserRole.PEMBINA && (
                <div className="rounded-lg border border-[#BAE6FD] bg-[#F0F9FF] px-3.5 py-2.5 text-xs text-[#0369A1]">
                  Login akun{' '}
                  <span className="font-semibold">
                    {ACCOUNT_TYPE_META[formModal.account_type].label}
                  </span>{' '}
                  mengikuti data akun di SAGARA (username/email dan password dari SAGARA).
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#0F172A]">
                    Username <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={formModal.username}
                    onChange={(e) =>
                      setFormModal((prev) =>
                        prev ? { ...prev, username: e.target.value } : prev
                      )
                    }
                    placeholder="budi.pramuka"
                    className="w-full rounded-lg border border-[#BAE6FD] bg-white px-3 py-2 font-mono text-xs text-[#0F172A]"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#0F172A]">
                    {formModal.id ? 'Reset Password (opsional)' : 'Password Awal *'}
                  </label>
                  <div className="flex items-center gap-1.5">
                    <div className="relative flex-1">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={formModal.password}
                        onChange={(e) =>
                          setFormModal((prev) =>
                            prev ? { ...prev, password: e.target.value } : prev
                          )
                        }
                        placeholder={formModal.id ? 'Biarkan kosong jika tetap' : 'Min. 6 karakter'}
                        className="w-full rounded-lg border border-[#BAE6FD] bg-white py-2 pl-3 pr-8 font-mono text-xs text-[#0F172A]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((p) => !p)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B]"
                        aria-label="Lihat password"
                      >
                        {showPassword ? (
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
                        setShowPassword(true);
                        setFormModal((prev) =>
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

              <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-[#BAE6FD] bg-[#F0F9FF] px-3.5 py-2.5 text-sm text-[#0F172A]">
                <input
                  type="checkbox"
                  disabled={formModal.id === user.id}
                  checked={formModal.id === user.id ? true : formModal.is_active}
                  onChange={(e) =>
                    setFormModal((prev) =>
                      prev ? { ...prev, is_active: e.target.checked } : prev
                    )
                  }
                  className="h-4 w-4 rounded border-[#BAE6FD] text-[#0284C7]"
                />
                <span>
                  {formModal.id === user.id
                    ? 'Akun Anda sendiri (selalu aktif)'
                    : 'Status Akun Aktif (izinkan login)'}
                </span>
              </label>

              {error && <SupabaseErrorAlert message={error} />}

              <div className="flex items-center justify-end gap-2 border-t border-[#BAE6FD] pt-4">
                <button
                  type="button"
                  onClick={() => setFormModal(null)}
                  className="rounded-lg border border-[#BAE6FD] bg-white px-4 py-2 text-xs font-medium text-[#475569] hover:bg-[#F0F9FF]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-[#0EA5E9] px-4 py-2 text-xs font-medium text-white hover:bg-[#0284C7] disabled:opacity-60"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Akun'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
