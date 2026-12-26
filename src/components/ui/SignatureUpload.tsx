import { AlertCircle, CheckCircle2, Trash2, UploadCloud } from 'lucide-react';
import { ChangeEvent, useRef, useState } from 'react';
import { formatBytes, processAndUploadSignaturePng } from '@/src/lib/imageUpload';
import { UploadResult } from '@/src/types/mantra';

interface SignatureUploadProps {
  userId: string;
  currentUrl: string | null;
  label?: string;
  description?: string;
  required?: boolean;
  onUploaded: (result: UploadResult) => void;
  onClear?: () => void;
}

export function SignatureUpload({
  userId,
  currentUrl,
  label = 'Tanda Tangan PNG Transparan',
  description = 'Wajib format .png dengan latar transparan. Otomatis diubah ukurannya maksimal lebar 600px.',
  required = false,
  onUploaded,
  onClear,
}: SignatureUploadProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusLabel, setStatusLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [lastInfo, setLastInfo] = useState<string | null>(null);

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setError(null);
    setLastInfo(null);

    if (file.type !== 'image/png' && !file.name.toLowerCase().endsWith('.png')) {
      setError('File ditolak. Hanya gambar berformat PNG transparan (image/png) yang diizinkan.');
      if (inputRef.current) inputRef.current.value = '';
      return;
    }

    try {
      setIsUploading(true);
      const result = await processAndUploadSignaturePng(file, userId, (pct, msg) => {
        setProgress(pct);
        setStatusLabel(msg);
      });
      setLastInfo(
        `${formatBytes(result.originalSize)} → ${formatBytes(result.compressedSize)} · ${
          result.isLocalFallback ? 'Pratinjau lokal' : 'Tersimpan sebagai URL PNG'
        }`
      );
      onUploaded(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengunggah tanda tangan PNG.');
    } finally {
      setIsUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-4">
        <div>
          <label className="block text-sm font-medium text-[#0F172A]">
            {label} {required && <span className="text-[#DC2626]">*</span>}
          </label>
          <p className="mt-0.5 text-xs text-[#64748B]">{description}</p>
        </div>
        {currentUrl && onClear && (
          <button
            type="button"
            onClick={onClear}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#BAE6FD] bg-white px-2.5 py-1.5 text-xs font-medium text-[#475569] transition-colors hover:bg-[#FEF2F2] hover:text-[#DC2626] whitespace-nowrap shrink-0"
          >
            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
            Hapus
          </button>
        )}
      </div>

      {/* Checkerboard Preview Area */}
      <div className="overflow-hidden rounded-xl border border-[#BAE6FD] bg-white">
        <div className="bg-checkerboard flex min-h-[150px] items-center justify-center p-6">
          {currentUrl ? (
            <img
              src={currentUrl}
              alt="Pratinjau tanda tangan PNG transparan"
              referrerPolicy="no-referrer"
              className="ttd-multiply max-h-28 max-w-full object-contain"
            />
          ) : (
            <div className="rounded-lg bg-white/90 px-4 py-2 text-center text-xs text-[#64748B] border border-[#BAE6FD]">
              Belum ada tanda tangan PNG yang diunggah
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#BAE6FD] bg-[#F0F9FF] px-4 py-3">
          <div className="text-xs text-[#475569]">
            {isUploading ? (
              <span>
                {statusLabel} ({progress}%)
              </span>
            ) : lastInfo ? (
              <span className="inline-flex items-center gap-1.5 font-medium text-[#059669]">
                <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                {lastInfo}
              </span>
            ) : (
              <span>Pratinjau pola kotak-kotak menunjukkan area transparan asli</span>
            )}
          </div>

          <input
            ref={inputRef}
            type="file"
            accept="image/png"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            disabled={isUploading}
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-lg border border-[#BAE6FD] bg-white px-3.5 py-2 text-xs font-medium text-[#0F172A] shadow-xs transition-colors hover:bg-[#E0F2FE] disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <UploadCloud className="h-4 w-4 text-[#0284C7]" strokeWidth={1.75} />
            {currentUrl ? 'Ganti File PNG' : 'Pilih File PNG'}
          </button>
        </div>
      </div>

      {isUploading && (
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
          <div
            className="h-full bg-[#0EA5E9] transition-all duration-200"
            style={{ width: `${progress}%` }}
          />
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 text-xs text-[#DC2626]">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}
