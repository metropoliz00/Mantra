import { CheckCircle2, Eye, EyeOff, Save } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { SignatureUpload } from '@/src/components/ui/SignatureUpload';
import { SupabaseErrorAlert } from '@/src/components/ui/SupabaseErrorAlert';
import { hashPassword } from '@/src/lib/crypto';
import { saveProfile } from '@/src/lib/dataService';
import { Extracurricular, MantraProfile, UploadResult } from '@/src/types/mantra';

interface CoachProfileViewProps {
  user: MantraProfile;
  ekstras: Extracurricular[];
  onProfileUpdated: (updated: MantraProfile) => void;
}

export function CoachProfileView({
  user,
  ekstras,
  onProfileUpdated,
}: CoachProfileViewProps) {
  const [nama, setNama] = useState(user.nama);
  const [jabatan, setJabatan] = useState(user.jabatan);
  const [newPassword, setNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [ttdUrl, setTtdUrl] = useState<string | null>(user.ttd_url);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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
    <div className="max-w-3xl space-y-5">
      <form onSubmit={handleSubmit} className="space-y-5">
        <section className="rounded-xl border border-[#BAE6FD] bg-white p-6 space-y-4">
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

        <section className="rounded-xl border border-[#BAE6FD] bg-white p-6">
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
