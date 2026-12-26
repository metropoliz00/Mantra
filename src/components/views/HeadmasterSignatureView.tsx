import { CheckCircle2 } from 'lucide-react';
import { useState } from 'react';
import { SignatureUpload } from '@/src/components/ui/SignatureUpload';
import { saveProfile } from '@/src/lib/dataService';
import { MantraProfile, SchoolProfile, UploadResult, UserRole } from '@/src/types/mantra';

interface HeadmasterSignatureViewProps {
  user: MantraProfile;
  schoolProfile: SchoolProfile | null;
  showTtdPng: boolean;
  onProfileUpdated: (updated: MantraProfile) => void;
}

export function HeadmasterSignatureView({
  user,
  schoolProfile,
  showTtdPng,
  onProfileUpdated,
}: HeadmasterSignatureViewProps) {
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleUploaded = async (result: UploadResult) => {
    setError(null);
    setNotice(null);
    try {
      const updated = await saveProfile(user, {
        id: user.id,
        user_id: user.user_id,
        username: user.username,
        password_hash: user.password_hash,
        nama: schoolProfile?.nama_kepala_sekolah || user.nama,
        nip: schoolProfile?.nip_kepala_sekolah || user.nip || '-',
        jabatan: 'Kepala Sekolah',
        role: UserRole.KEPALA_SEKOLAH,
        ekstra_ids: user.ekstra_ids,
        is_active: user.is_active,
        ttd_url: result.url,
      });
      setNotice(
        'Tanda tangan PNG transparan Kepala Sekolah berhasil disimpan dan langsung aktif pada seluruh dokumen pengesahan A4.'
      );
      onProfileUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan URL tanda tangan.');
    }
  };

  const handleClear = async () => {
    setError(null);
    setNotice(null);
    try {
      const updated = await saveProfile(user, {
        id: user.id,
        user_id: user.user_id,
        username: user.username,
        password_hash: user.password_hash,
        nama: schoolProfile?.nama_kepala_sekolah || user.nama,
        nip: schoolProfile?.nip_kepala_sekolah || user.nip || '-',
        jabatan: 'Kepala Sekolah',
        role: UserRole.KEPALA_SEKOLAH,
        ekstra_ids: user.ekstra_ids,
        is_active: user.is_active,
        ttd_url: null,
      });
      setNotice('Tanda tangan pribadi Kepala Sekolah dihapus.');
      onProfileUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus tanda tangan.');
    }
  };

  return (
    <div className="max-w-3xl space-y-5">
      {/* Data Kepala Sekolah dari SAGARA */}
      <section className="rounded-xl border border-[#BAE6FD] bg-white p-6">
        <h2 className="text-base font-semibold text-[#0C4A6E]">
          Identitas Kepala Sekolah (Otomatis dari SAGARA)
        </h2>
        <p className="mt-0.5 text-xs text-[#64748B]">
          Identitas ini digunakan pada seluruh blok pengesahan dokumen resmi A4.
        </p>

        <div className="mt-4 grid grid-cols-1 gap-4 rounded-lg border border-[#E0F2FE] bg-[#F0F9FF] p-4 sm:grid-cols-2">
          <div>
            <div className="text-xs text-[#0369A1]">Nama Kepala Sekolah</div>
            <div className="mt-0.5 text-sm font-semibold text-[#0F172A]">
              {schoolProfile?.nama_kepala_sekolah || user.nama || '-'}
            </div>
          </div>
          <div>
            <div className="text-xs text-[#0369A1]">NIP Kepala Sekolah</div>
            <div className="mt-0.5 text-sm font-semibold text-[#0F172A] tabular-nums">
              {schoolProfile?.nip_kepala_sekolah || user.nip || '-'}
            </div>
          </div>
          <div>
            <div className="text-xs text-[#0369A1]">Sekolah & Kota</div>
            <div className="mt-0.5 text-sm text-[#475569]">
              {schoolProfile?.nama_sekolah || '-'}
              {schoolProfile?.kota_kecamatan ? ` · ${schoolProfile.kota_kecamatan}` : ''}
            </div>
          </div>
          <div>
            <div className="text-xs text-[#0369A1]">Tahun Ajaran / Semester</div>
            <div className="mt-0.5 text-sm font-medium text-[#0F172A]">
              {schoolProfile?.tahun_ajaran || '-'} · Semester {schoolProfile?.semester || '-'}
            </div>
          </div>
        </div>

        <div className="mt-3 text-xs text-[#64748B]">
          Mode cetak saat ini:{' '}
          <span className="font-medium text-[#0C4A6E]">
            {showTtdPng ? 'Tampilkan PNG TTD otomatis' : 'Tanda Tangan Manual (ruang kosong)'}
          </span>{' '}
          (diatur oleh Administrator).
        </div>
      </section>

      <section className="rounded-xl border border-[#BAE6FD] bg-white p-6">
        <SignatureUpload
          userId="kepsek"
          currentUrl={user.ttd_url}
          label="Tanda Tangan PNG Transparan Kepala Sekolah"
          description="Unggah file PNG transparan tanda tangan Anda. Disimpan aman ke mantra-assets/ttd/ttd_kepsek.png untuk pengesahan dokumen."
          onUploaded={handleUploaded}
          onClear={handleClear}
        />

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
    </div>
  );
}
