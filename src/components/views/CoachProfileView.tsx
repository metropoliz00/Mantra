import { AlertTriangle, CheckCircle2, Eye, EyeOff, Save } from 'lucide-react';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { SignatureUpload } from '@/src/components/ui/SignatureUpload';
import { SupabaseErrorAlert } from '@/src/components/ui/SupabaseErrorAlert';
import { parseClassScopeInput } from '@/src/lib/classScope';
import { hashPassword } from '@/src/lib/crypto';
import { saveProfile, saveProgramKhusus } from '@/src/lib/dataService';
import {
  DAY_OPTIONS,
  DEFAULT_MENGAJI_MEETING_CLASSES,
  DEFAULT_MENGAJI_MEETING_DAYS,
  getDefaultBulanTahun,
  getMonthOptions,
  getScheduleDays,
} from '@/src/lib/schedule';
import { DayNameId, Extracurricular, MantraProfile, UploadResult } from '@/src/types/mantra';

interface CoachProfileViewProps {
  user: MantraProfile;
  ekstras: Extracurricular[];
  onProfileUpdated: (updated: MantraProfile) => void;
  onProgramsChanged?: () => Promise<void> | void;
}

export function CoachProfileView({
  user,
  ekstras,
  onProfileUpdated,
  onProgramsChanged,
}: CoachProfileViewProps) {
  const [nama, setNama] = useState(user.nama);
  const [jabatan, setJabatan] = useState(user.jabatan);
  const [newPassword, setNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [ttdUrl, setTtdUrl] = useState<string | null>(user.ttd_url);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const specialPrograms = useMemo(
    () => ekstras.filter((e) => e.jenis === 'program_khusus'),
    [ekstras]
  );
  const [activeProgId, setActiveProgId] = useState<string>(specialPrograms[0]?.id ?? '');
  const activeProg = specialPrograms.find((p) => p.id === activeProgId) ?? specialPrograms[0];

  const monthOptions = useMemo(() => getMonthOptions(), []);
  const [bulanTahun, setBulanTahun] = useState<string>(getDefaultBulanTahun());
  const [hariJadwalList, setHariJadwalList] = useState<DayNameId[]>(
    activeProg?.hari_jadwal_list?.length ? activeProg.hari_jadwal_list : ['Senin', 'Kamis']
  );
  const [meetingClasses, setMeetingClasses] = useState<Record<number, string>>(
    activeProg?.meeting_classes ?? { ...DEFAULT_MENGAJI_MEETING_CLASSES }
  );
  const [meetingDays, setMeetingDays] = useState<Record<number, DayNameId>>(
    activeProg?.meeting_days ?? { ...DEFAULT_MENGAJI_MEETING_DAYS }
  );
  const [meetingDatesMap, setMeetingDatesMap] = useState<Record<string, Record<number, string>>>(
    activeProg?.meeting_dates ?? {}
  );
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [scheduleNotice, setScheduleNotice] = useState<string | null>(null);
  const [scheduleError, setScheduleError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeProg) return;
    const days = getScheduleDays(activeProg);
    setHariJadwalList(days.length ? days : ['Selasa', 'Kamis']);
    setMeetingClasses(activeProg.meeting_classes ?? { ...DEFAULT_MENGAJI_MEETING_CLASSES });
    setMeetingDays(activeProg.meeting_days ?? { ...DEFAULT_MENGAJI_MEETING_DAYS });
    setMeetingDatesMap(activeProg.meeting_dates ?? {});
  }, [activeProg]);

  const meetingNumbers = useMemo(() => {
    const classKeys = Object.keys(meetingClasses).map(Number).filter((n) => Number.isFinite(n) && n > 0);
    const dayKeys = Object.keys(meetingDays).map(Number).filter((n) => Number.isFinite(n) && n > 0);
    const maxKey = Math.max(0, ...classKeys, ...dayKeys);
    const count =
      activeProg?.target_pertemuan_bulan && activeProg.target_pertemuan_bulan > 0
        ? Math.max(activeProg.target_pertemuan_bulan, maxKey)
        : maxKey > 0
          ? maxKey
          : 8;
    return Array.from({ length: count }, (_, i) => i + 1);
  }, [activeProg?.target_pertemuan_bulan, meetingClasses, meetingDays]);

  const currentMonthDates = meetingDatesMap[bulanTahun] ?? {};
  const scheduledCount = Object.keys(currentMonthDates).filter((k) => Boolean(currentMonthDates[Number(k)])).length;
  const maxMeetings = meetingNumbers.length;
  const isReachedLimit = scheduledCount >= maxMeetings;

  const toggleDay = (d: DayNameId) => {
    setHariJadwalList((prev) => {
      const exists = prev.includes(d);
      if (exists && prev.length <= 1) return prev;
      const nextUnsorted = exists ? prev.filter((item) => item !== d) : [...prev, d];
      return DAY_OPTIONS.filter((day) => nextUnsorted.includes(day));
    });
  };

  const handleDateChange = (pNum: number, dateVal: string) => {
    setMeetingDatesMap((prev) => {
      const monthMap = prev[bulanTahun] ? { ...prev[bulanTahun] } : {};
      if (dateVal) {
        monthMap[pNum] = dateVal;
      } else {
        delete monthMap[pNum];
      }
      return {
        ...prev,
        [bulanTahun]: monthMap,
      };
    });
  };

  const handleSaveSchedule = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeProg) return;
    setScheduleError(null);
    setScheduleNotice(null);
    setSavingSchedule(true);

    try {
      const usedDays = new Set<DayNameId>();
      const usedClasses = new Set<string>();
      let hasAll = false;
      meetingNumbers.forEach((pNum) => {
        const d = meetingDays[pNum] ?? hariJadwalList[(pNum - 1) % hariJadwalList.length] ?? 'Selasa';
        usedDays.add(d);
        const cls = (meetingClasses[pNum] ?? '').trim();
        if (!cls || cls.toLowerCase() === 'semua') {
          hasAll = true;
        } else {
          parseClassScopeInput(cls).forEach((c) => usedClasses.add(c));
        }
      });
      const derivedDays = DAY_OPTIONS.filter((d) => usedDays.has(d));
      const derivedKelas = hasAll || usedClasses.size === 0
        ? activeProg.kelas || 'Semua'
        : Array.from(usedClasses).sort((a, b) => a.localeCompare(b, 'id', { numeric: true })).join(', ');

      await saveProgramKhusus(user, {
        id: activeProg.id,
        nama_program: activeProg.nama_ekstra,
        kelas: derivedKelas,
        pembina_id: activeProg.pembina_id || user.user_id,
        hari_jadwal: derivedDays[0] || hariJadwalList[0] || 'Selasa',
        hari_jadwal_list: derivedDays.length > 0 ? derivedDays : hariJadwalList,
        target_pertemuan_bulan: meetingNumbers.length,
        jam_pelaksanaan: activeProg.jam_pelaksanaan || '07:00 - 08:00',
        siswa_ids: activeProg.student_ids ?? [],
        meeting_classes: meetingClasses,
        meeting_days: meetingDays,
        meeting_dates: meetingDatesMap,
      });

      if (onProgramsChanged) {
        await onProgramsChanged();
      }
      setScheduleNotice(`Pengaturan jadwal dan tanggal pertemuan untuk "${activeProg.nama_ekstra}" berhasil disimpan.`);
    } catch (err) {
      setScheduleError(err instanceof Error ? err.message : 'Gagal menyimpan jadwal program.');
    } finally {
      setSavingSchedule(false);
    }
  };

  const handleSignatureUploaded = (result: UploadResult) => {
    setTtdUrl(result.url);
    setError(null);
    setNotice('Tanda tangan PNG siap. Klik "Simpan Profil" untuk menyimpan perubahan.');
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);

    if (!nama.trim()) {
      setError('Nama lengkap wajib diisi.');
      return;
    }

    if (!ttdUrl) {
      setError(
        'Pembina WAJIB mengunggah gambar tanda tangan format PNG transparan sebelum menyimpan profil.'
      );
      return;
    }

    setSaving(true);
    try {
      const nextHash = newPassword.trim()
        ? await hashPassword(newPassword.trim())
        : user.password_hash;

      const updated = await saveProfile(user, {
        id: user.id,
        user_id: user.user_id,
        username: user.username,
        password_hash: nextHash,
        nama: nama.trim(),
        nip: user.nip || '-',
        jabatan: jabatan.trim() || 'Pembina Ekstrakurikuler',
        role: user.role,
        ekstra_ids: user.ekstra_ids,
        is_active: user.is_active,
        ttd_url: ttdUrl,
      });

      setNewPassword('');
      onProfileUpdated(updated);
      setNotice('Profil pembina dan tanda tangan PNG transparan berhasil diperbarui.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui profil.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      {/* Bagian Pengaturan Jadwal & Tanggal Pertemuan Program Khusus (Mengaji) */}
      {specialPrograms.length > 0 && (
        <section className="rounded-xl border border-[#BAE6FD] bg-white p-6 space-y-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E0F2FE] pb-4">
            <div>
              <h2 className="text-base font-semibold text-[#0C4A6E]">
                Pengaturan Jadwal & Tanggal Pertemuan Program Khusus
              </h2>
              <p className="mt-0.5 text-xs text-[#64748B]">
                Atur sendiri jadwal hari, kelas per pertemuan, dan tanggal spesifik setiap pertemuan. Jadwal yang sudah dipilih tidak dapat diisi oleh pembina lain agar tidak bentrok.
              </p>
            </div>
            {specialPrograms.length > 1 && (
              <select
                value={activeProgId}
                onChange={(e) => setActiveProgId(e.target.value)}
                className="rounded-lg border border-[#BAE6FD] bg-white px-3 py-1.5 text-xs font-medium text-[#0F172A]"
              >
                {specialPrograms.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nama_ekstra}
                  </option>
                ))}
              </select>
            )}
          </div>

          {activeProg && (
            <form onSubmit={handleSaveSchedule} className="space-y-5">
              {/* Peringatan Batas Pertemuan */}
              {isReachedLimit && (
                <div className="flex items-center gap-2.5 rounded-lg border border-[#FCD34D] bg-[#FEF3C7] px-4 py-3 text-xs text-[#92400E]">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-[#D97706]" strokeWidth={2} />
                  <span>
                    Target {maxMeetings} pertemuan dalam 1 bulan telah tercapai ({scheduledCount} pertemuan dijadwalkan).
                  </span>
                </div>
              )}

              {/* Pemilihan Bulan & Hari */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#0F172A]">
                    Bulan Pengaturan Jadwal
                  </label>
                  <select
                    value={bulanTahun}
                    onChange={(e) => setBulanTahun(e.target.value)}
                    className="w-full rounded-lg border border-[#BAE6FD] bg-white px-3 py-2 text-sm text-[#0F172A]"
                  >
                    {monthOptions.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#0F172A]">
                    Hari Pelaksanaan Mingguan
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {DAY_OPTIONS.map((day) => {
                      const active = hariJadwalList.includes(day);
                      return (
                        <button
                          key={day}
                          type="button"
                          onClick={() => toggleDay(day)}
                          className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                            active
                              ? 'border-[#0284C7] bg-[#0EA5E9] text-white'
                              : 'border-[#BAE6FD] bg-white text-[#475569] hover:bg-[#F0F9FF]'
                          }`}
                        >
                          {day}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Pengaturan Hari, Kelas & Tanggal per Pertemuan */}
              <div className="rounded-xl border border-[#BAE6FD] bg-[#F8FDFF] p-4 space-y-3">
                <div>
                  <h3 className="text-xs font-semibold text-[#0C4A6E]">
                    Jadwal Pertemuan, Hari & Kelas (P1 s.d. P{meetingNumbers.length})
                  </h3>
                  <p className="text-[11px] text-[#64748B]">
                    Atur hari, kelas peserta, dan tanggal pasti untuk setiap pertemuan di bulan terpilih. Sistem akan menolak jika tanggal bentrok dengan program lain.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {meetingNumbers.map((pNum) => (
                    <div
                      key={pNum}
                      className="rounded-lg border border-[#BAE6FD] bg-white p-3 space-y-2 shadow-2xs"
                    >
                      <div className="flex items-center justify-between text-xs font-semibold text-[#0369A1]">
                        <span>Pertemuan ke-{pNum}</span>
                        <span className="text-[11px] text-[#64748B] tabular-nums">
                          {currentMonthDates[pNum] ? `Terjadwal: ${currentMonthDates[pNum]}` : 'Sesuai hari'}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="mb-1 block text-[10px] font-medium text-[#475569]">
                            Hari
                          </label>
                          <select
                            value={
                              meetingDays[pNum] ??
                              hariJadwalList[(pNum - 1) % hariJadwalList.length] ??
                              'Selasa'
                            }
                            onChange={(e) => {
                              const val = e.target.value as DayNameId;
                              setMeetingDays((prev) => ({
                                ...prev,
                                [pNum]: val,
                              }));
                            }}
                            className="w-full rounded border border-[#BAE6FD] bg-white px-2 py-1 text-xs text-[#0F172A]"
                          >
                            {DAY_OPTIONS.map((day) => (
                              <option key={day} value={day}>
                                {day}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="mb-1 block text-[10px] font-medium text-[#475569]">
                            Kelas Peserta
                          </label>
                          <input
                            type="text"
                            value={meetingClasses[pNum] ?? activeProg.kelas ?? 'Semua'}
                            onChange={(e) => {
                              const val = e.target.value;
                              setMeetingClasses((prev) => ({
                                ...prev,
                                [pNum]: val,
                              }));
                            }}
                            placeholder="3, 4"
                            className="w-full rounded border border-[#BAE6FD] bg-white px-2 py-1 text-xs text-[#0F172A]"
                          />
                        </div>
                        <div className="col-span-2">
                          <label className="mb-1 block text-[10px] font-medium text-[#475569]">
                            Tanggal Spesifik (Opsional)
                          </label>
                          <input
                            type="date"
                            value={currentMonthDates[pNum] ?? ''}
                            onChange={(e) => handleDateChange(pNum, e.target.value)}
                            className="w-full rounded border border-[#BAE6FD] bg-white px-2 py-1 text-xs text-[#0F172A]"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {scheduleError && <SupabaseErrorAlert message={scheduleError} />}

              {scheduleNotice && (
                <div className="flex items-center gap-2 rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-3 text-xs text-[#059669]">
                  <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                  <span>{scheduleNotice}</span>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingSchedule}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#0284C7] px-4 py-2 text-xs font-medium text-white hover:bg-[#0369A1] disabled:opacity-60"
                >
                  <Save className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {savingSchedule ? 'Menyimpan Jadwal...' : 'Simpan Jadwal & Tanggal Pertemuan'}
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      {/* Bagian Profil & TTD Pembina */}
      <form onSubmit={handleSubmit} className="space-y-5">
        <section className="rounded-xl border border-[#BAE6FD] bg-white p-6 space-y-4 shadow-xs">
          <div>
            <h2 className="text-base font-semibold text-[#0F172A]">Identitas Pembina / Pelatih</h2>
            <p className="mt-0.5 text-xs text-[#64748B]">
              {ekstras.length > 0 && ekstras.every((e) => e.jenis === 'program_khusus')
                ? 'Program Khusus yang ditugaskan:'
                : ekstras.some((e) => e.jenis === 'program_khusus')
                  ? 'Ekstrakurikuler & Program yang ditugaskan:'
                  : 'Ekstrakurikuler yang ditugaskan:'}{' '}
              {ekstras.length > 0
                ? ekstras.map((e) => e.nama_ekstra).join(' · ')
                : 'Belum ada'}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#0F172A]">
                Nama Lengkap <span className="text-[#DC2626]">*</span>
              </label>
              <input
                type="text"
                required
                value={nama}
                onChange={(e) => setNama(e.target.value)}
                className="w-full rounded-lg border border-[#BAE6FD] bg-white px-3 py-2 text-sm text-[#0F172A]"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#0F172A]">Jabatan</label>
              <input
                type="text"
                value={jabatan}
                onChange={(e) => setJabatan(e.target.value)}
                className="w-full rounded-lg border border-[#BAE6FD] bg-white px-3 py-2 text-sm text-[#0F172A]"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#475569]">Username</label>
              <input
                type="text"
                value={user.username}
                readOnly
                className="w-full rounded-lg border border-[#BAE6FD] bg-[#F0F9FF] px-3 py-2 font-mono text-xs text-[#64748B]"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#0F172A]">
                Ganti Password (opsional)
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Biarkan kosong jika tidak diganti"
                  className="w-full rounded-lg border border-[#BAE6FD] bg-white py-2 pl-3 pr-9 text-sm text-[#0F172A]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((p) => !p)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64748B]"
                  aria-label="Tampilkan password"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" strokeWidth={1.75} />
                  ) : (
                    <Eye className="h-4 w-4" strokeWidth={1.75} />
                  )}
                </button>
              </div>
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-[#BAE6FD] bg-white p-6 shadow-xs">
          <SignatureUpload
            userId={user.user_id}
            currentUrl={ttdUrl}
            required
            label="Tanda Tangan PNG Transparan Pembina"
            description="Wajib diunggah dalam format PNG transparan. Otomatis digunakan pada Absen Pembina, Absen Siswa, dan Jurnal."
            onUploaded={handleSignatureUploaded}
            onClear={() => setTtdUrl(null)}
          />
        </section>

        {error && <SupabaseErrorAlert message={error} />}

        {notice && (
          <div className="flex items-center gap-2 rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-3 text-xs text-[#059669]">
            <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.75} />
            <span>{notice}</span>
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0EA5E9] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#0284C7] disabled:opacity-60"
          >
            <Save className="h-4 w-4" strokeWidth={1.75} />
            {saving ? 'Menyimpan...' : 'Simpan Profil & TTD'}
          </button>
        </div>
      </form>
    </div>
  );
}
