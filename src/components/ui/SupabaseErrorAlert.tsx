import { AlertCircle, Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { MANTRA_RLS_FIX_SQL } from '@/src/lib/sagaraTables';

interface SupabaseErrorAlertProps {
  message: string;
}

export function isSupabaseRlsError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('row-level security') ||
    lower.includes('42501') ||
    lower.includes('violates row-level security policy')
  );
}

export function SupabaseErrorAlert({ message }: SupabaseErrorAlertProps) {
  const [copied, setCopied] = useState(false);
  const [showSql, setShowSql] = useState(false);
  const isRls = isSupabaseRlsError(message);

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(MANTRA_RLS_FIX_SQL);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      setShowSql(true);
    }
  };

  return (
    <div className="no-print space-y-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-3 text-xs text-[#DC2626]">
      <div className="flex items-start gap-2">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
        <div className="min-w-0 flex-1 space-y-1">
          <div>{message}</div>
          {isRls && (
            <p className="text-[11px] leading-relaxed text-[#991B1B]">
              Akses tulis tabel MANTRA di Supabase masih diblokir oleh kebijakan{' '}
              <strong>Row-Level Security (RLS)</strong>. Jalankan SQL perbaikan berikut satu kali
              di <strong>Supabase Dashboard &rarr; SQL Editor &rarr; Run</strong>:
            </p>
          )}
        </div>
      </div>

      {isRls && (
        <div className="space-y-2 pl-6">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopySql}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#FECACA] bg-white px-2.5 py-1 text-[11px] font-medium text-[#B91C1C] transition-colors hover:bg-[#FEE2E2]"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-[#059669]" strokeWidth={1.75} />
              ) : (
                <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
              {copied ? 'SQL Disalin' : 'Salin SQL Perbaikan RLS'}
            </button>
            <button
              type="button"
              onClick={() => setShowSql((prev) => !prev)}
              className="text-[11px] font-medium text-[#991B1B] underline hover:text-[#7F1D1D]"
            >
              {showSql ? 'Sembunyikan SQL' : 'Lihat SQL'}
            </button>
          </div>

          {showSql && (
            <pre className="max-h-44 overflow-auto rounded-md border border-[#FECACA] bg-white p-2.5 font-mono text-[10.5px] leading-relaxed text-[#0F172A]">
              {MANTRA_RLS_FIX_SQL}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
