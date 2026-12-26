import { CheckCircle2, FileSignature, PenTool } from 'lucide-react';
import { useState } from 'react';
import { saveAppSettings } from '@/src/lib/dataService';
import { MantraProfile, SchoolProfile, UserRole } from '@/src/types/mantra';

interface PrintSettingsViewProps {
  user: MantraProfile;
  schoolProfile: SchoolProfile | null;
  profiles: MantraProfile[];
  showTtdPng: boolean;
  onShowTtdPngChanged: (value: boolean) => void;
}

export function PrintSettingsView({
  user,
  schoolProfile,
  profiles,
  showTtdPng,
  onShowTtdPngChanged,
}: PrintSettingsViewProps) {
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savingMode, setSavingMode] = useState(false);

  const headmaster = profiles.find((p) => p.role === UserRole.KEPALA_SEKOLAH) ?? null;
  const coaches = profiles.filter((p) => p.role === UserRole.PEMBINA && p.is_active);
  const signerRows: Array<{
    key: string;
    nama: string;
    peran: string;
    hasTtd: boolean;
  }> = [
    {
      key: headmaster?.id ?? 'kepsek-sagara',
      nama: headmaster?.nama || schoolProfile?.nama_kepala_sekolah || 'Belum terdaftar',
      peran: `Kepala Sekolah · NIP ${headmaster?.nip || schoolProfile?.nip_kepala_sekolah || '-'}`,
      hasTtd: Boolean(headmaster?.ttd_url),
    },
    ...coaches.map((c) => ({
      key: c.id,
      nama: c.nama,
      peran: c.jabatan || 'Pembina Ekstrakurikuler',
      hasTtd: Boolean(c.ttd_url),
    })),
  ];

  const readyCount = signerRows.filter((r) => r.hasTtd).length;

  const handleToggleTtdMode = async (nextShow: boolean) => {
    setSavingMode(true);
    setError(null);
    setNotice(null);
    try {
      await saveAppSettings(user, { show_ttd_png: nextShow });
      onShowTtdPngChanged(nextShow);
      setNotice(
        nextShow
          ? 'Mode cetak diatur ke Tampilkan TTD PNG otomatis pada seluruh dokumen A4.'
          : 'Mode cetak diatur ke Tanda Tangan Manual (gambar PNG disembunyikan agar ditandatangani langsung pada hasil cetak).'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan mode tanda tangan.');
    } finally {
      setSavingMode(false);
    }
  };

  return (
    <div className="max-w-4xl space-y-5">
      {/* Pengaturan Mode Tanda Tangan Cetak A4 (PNG vs Manual) */}
      <section className="rounded-xl border border-[#BAE6FD] bg-white p-6">
        <h2 className="text-base font-semibold text-[#0C4A6E]">
          Mode Tanda Tangan pada Dokumen Cetak A4
        </h2>
        <p className="mt-0.5 text-xs text-[#64748B]">
          Pengaturan sistem ini berlaku untuk seluruh cetak PDF Absen Pembina, Absen Siswa, dan
          Jurnal Kegiatan.
        </p>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <button
            type="button"
            disabled={savingMode}
            onClick={() => handleToggleTtdMode(true)}
            className={`flex items-start gap-3 rounded-xl border p-4 text-left transition-colors disabled:opacity-60 ${
              showTtdPng
                ? 'border-[#0EA5E9] bg-[#F0F9FF] text-[#0C4A6E]'
                : 'border-[#E2E8F0] bg-white text-[#475569] hover:border-[#BAE6FD]'
            }`}
          >
            <FileSignature
              className={`mt-0.5 h-5 w-5 shrink-0 ${showTtdPng ? 'text-[#0284C7]' : 'text-[#64748B]'}`}
              strokeWidth={1.75}
            />
            <div>
              <div className="text-sm font-semibold">Tampilkan PNG TTD</div>
              <p className="mt-1 text-xs leading-relaxed text-[#475569]">
                Gambar tanda tangan PNG transparan Kepala Sekolah & Pembina langsung tercetak
                otomatis.
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={savingMode}
            onClick={() => handleToggleTtdMode(false)}
            className={`flex items-start gap-3 rounded-xl border p-4 text-left transition-colors disabled:opacity-60 ${
              !showTtdPng
                ? 'border-[#0EA5E9] bg-[#F0F9FF] text-[#0C4A6E]'
                : 'border-[#E2E8F0] bg-white text-[#475569] hover:border-[#BAE6FD]'
            }`}
          >
            <PenTool
              className={`mt-0.5 h-5 w-5 shrink-0 ${!showTtdPng ? 'text-[#0284C7]' : 'text-[#64748B]'}`}
              strokeWidth={1.75}
            />
            <div>
              <div className="text-sm font-semibold">Tanda Tangan Manual</div>
              <p className="mt-1 text-xs leading-relaxed text-[#475569]">
                Sembunyikan semua PNG TTD pada hasil cetak sehingga tersedia ruang kosong untuk TTD
                basah manual.
              </p>
            </div>
          </button>
        </div>

        {notice && (
          <div className="mt-4 flex items-center gap-2 rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-3 text-xs text-[#059669]">
            <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.75} />
            <span>{notice}</span>
          </div>
        )}

        {error && (
          <div className="mt-4 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#DC2626]">
            {error}
          </div>
        )}
      </section>

      {/* Ringkasan Kesiapan TTD PNG Penandatangan (Read-Only untuk Admin) */}
      <section className="overflow-hidden rounded-xl border border-[#BAE6FD] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E0F2FE] bg-[#F8FDFF] px-6 py-4">
          <div>
            <h2 className="text-base font-semibold text-[#0C4A6E]">
              Kesiapan Tanda Tangan Penandatangan
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B]">
              Kepala Sekolah dan Pembina mengunggah tanda tangan PNG pribadi melalui akun
              masing-masing.
            </p>
          </div>
          <div className="text-xs font-medium text-[#0284C7] tabular-nums">
            {readyCount} / {signerRows.length} siap cetak
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] text-left text-sm">
            <thead>
              <tr className="border-b border-[#BAE6FD] bg-[#F0F9FF] text-xs font-medium text-[#475569]">
                <th className="px-6 py-3">Nama</th>
                <th className="px-4 py-3">Peran / Jabatan</th>
                <th className="px-6 py-3 text-right">Status TTD PNG</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E0F2FE]">
              {signerRows.map((row) => (
                <tr key={row.key} className="hover:bg-[#F0F9FF]/60">
                  <td className="px-6 py-3 font-medium text-[#0F172A]">{row.nama}</td>
                  <td className="px-4 py-3 text-xs text-[#475569] tabular-nums">{row.peran}</td>
                  <td className="px-6 py-3 text-right text-xs">
                    {row.hasTtd ? (
                      <span className="font-medium text-[#059669]">Tersedia</span>
                    ) : (
                      <span className="text-[#D97706]">Belum diunggah</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
