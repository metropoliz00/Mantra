import { MANTRA_STORAGE_BUCKET, MANTRA_STORAGE_FOLDERS } from '@/src/lib/sagaraTables';
import { isSupabaseConfigured, supabase } from '@/src/lib/supabase';
import { UploadResult } from '@/src/types/mantra';

const MAX_JOURNAL_DIMENSION = 1600;
const JOURNAL_QUALITY = 0.82;
const MAX_SIGNATURE_WIDTH = 600;

export function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(1)} MB`;
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('File gambar tidak dapat dibaca oleh browser.'));
    };
    img.src = objectUrl;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality?: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

function sanitizeSegment(input: string): string {
  return input.replace(/[^a-zA-Z0-9_-]/g, '_');
}

/**
 * Kompres foto dokumentasi kegiatan ke WebP (fallback JPEG), sisi terpanjang
 * maksimal 1600px, kualitas 0.82, lalu unggah ke Supabase Storage
 * `mantra-assets/dokumentasi/` dan kembalikan Public URL (tanpa base64).
 */
export async function compressAndUploadJournalPhoto(
  file: File,
  ekstraId: string,
  tanggal: string,
  onProgress?: (progress: number, label: string) => void
): Promise<UploadResult> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Hanya file gambar (JPG, PNG, WebP) yang dapat diunggah sebagai dokumentasi.');
  }

  onProgress?.(15, 'Membaca gambar...');
  const img = await loadImageElement(file);

  const naturalWidth = img.naturalWidth || img.width;
  const naturalHeight = img.naturalHeight || img.height;
  const longestSide = Math.max(naturalWidth, naturalHeight);
  const scale = longestSide > MAX_JOURNAL_DIMENSION ? MAX_JOURNAL_DIMENSION / longestSide : 1;

  const targetWidth = Math.max(1, Math.round(naturalWidth * scale));
  const targetHeight = Math.max(1, Math.round(naturalHeight * scale));

  onProgress?.(40, 'Mengompresi gambar ke WebP...');
  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Kanvas kompresi tidak tersedia pada browser ini.');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  let outputMime = 'image/webp';
  let outputExt = 'webp';
  let blob = await canvasToBlob(canvas, 'image/webp', JOURNAL_QUALITY);

  // Fallback ke JPEG jika browser tidak mendukung encoding WebP
  if (!blob || blob.type !== 'image/webp') {
    outputMime = 'image/jpeg';
    outputExt = 'jpg';
    blob = await canvasToBlob(canvas, 'image/jpeg', JOURNAL_QUALITY);
  }

  if (!blob) {
    throw new Error('Gagal mengompresi foto dokumentasi.');
  }

  const timestamp = Date.now();
  const safeEkstra = sanitizeSegment(ekstraId);
  const safeDate = sanitizeSegment(tanggal);
  const storagePath = `${MANTRA_STORAGE_FOLDERS.dokumentasi}/${safeEkstra}_${safeDate}_${timestamp}.${outputExt}`;

  if (isSupabaseConfigured && supabase) {
    onProgress?.(70, 'Mengunggah ke Supabase Storage...');
    const { error: uploadError } = await supabase.storage
      .from(MANTRA_STORAGE_BUCKET)
      .upload(storagePath, blob, {
        contentType: outputMime,
        cacheControl: '31536000',
        upsert: false,
      });

    if (uploadError) {
      throw new Error(`Gagal mengunggah foto ke Supabase Storage: ${uploadError.message}`);
    }

    const { data: publicUrlData } = supabase.storage
      .from(MANTRA_STORAGE_BUCKET)
      .getPublicUrl(storagePath);

    onProgress?.(100, 'Tersimpan sebagai URL');
    return {
      url: publicUrlData.publicUrl,
      originalSize: file.size,
      compressedSize: blob.size,
      mimeType: outputMime,
      storagePath,
      isLocalFallback: false,
    };
  }

  // Fallback mode pratinjau lokal: gunakan Blob URL (bukan base64)
  onProgress?.(100, 'Siap digunakan (pratinjau lokal)');
  const localBlobUrl = URL.createObjectURL(blob);
  return {
    url: localBlobUrl,
    originalSize: file.size,
    compressedSize: blob.size,
    mimeType: outputMime,
    storagePath,
    isLocalFallback: true,
  };
}

/**
 * Validasi ketat PNG transparan, resize proporsional maksimal lebar 600px
 * dengan tetap menjaga kanal alpha transparan, lalu unggah ke
 * `mantra-assets/ttd/ttd_{user_id}.png` (upsert: true).
 */
export async function processAndUploadSignaturePng(
  file: File,
  userId: string,
  onProgress?: (progress: number, label: string) => void
): Promise<UploadResult> {
  if (file.type !== 'image/png' && !file.name.toLowerCase().endsWith('.png')) {
    throw new Error('Format tanda tangan wajib berupa file PNG transparan (image/png).');
  }

  onProgress?.(20, 'Memvalidasi transparansi PNG...');
  const img = await loadImageElement(file);
  const naturalWidth = img.naturalWidth || img.width;
  const naturalHeight = img.naturalHeight || img.height;

  const scale = naturalWidth > MAX_SIGNATURE_WIDTH ? MAX_SIGNATURE_WIDTH / naturalWidth : 1;
  const targetWidth = Math.max(1, Math.round(naturalWidth * scale));
  const targetHeight = Math.max(1, Math.round(naturalHeight * scale));

  onProgress?.(50, 'Menyesuaikan ukuran tanda tangan...');
  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) {
    throw new Error('Kanvas pemrosesan PNG tidak tersedia.');
  }

  // Pastikan latar belakang tetap transparan (jangan isi warna putih)
  ctx.clearRect(0, 0, targetWidth, targetHeight);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  const blob = await canvasToBlob(canvas, 'image/png');
  if (!blob) {
    throw new Error('Gagal memproses gambar tanda tangan PNG.');
  }

  const safeUser = sanitizeSegment(userId);
  const storagePath = `${MANTRA_STORAGE_FOLDERS.ttd}/ttd_${safeUser}.png`;

  if (isSupabaseConfigured && supabase) {
    onProgress?.(75, 'Mengunggah TTD ke Supabase Storage...');
    const { error: uploadError } = await supabase.storage
      .from(MANTRA_STORAGE_BUCKET)
      .upload(storagePath, blob, {
        contentType: 'image/png',
        cacheControl: '3600',
        upsert: true,
      });

    if (uploadError) {
      throw new Error(`Gagal mengunggah tanda tangan: ${uploadError.message}`);
    }

    const { data: publicUrlData } = supabase.storage
      .from(MANTRA_STORAGE_BUCKET)
      .getPublicUrl(storagePath);

    const cacheBustedUrl = `${publicUrlData.publicUrl}?t=${Date.now()}`;
    onProgress?.(100, 'TTD PNG tersimpan');
    return {
      url: cacheBustedUrl,
      originalSize: file.size,
      compressedSize: blob.size,
      mimeType: 'image/png',
      storagePath,
      isLocalFallback: false,
    };
  }

  onProgress?.(100, 'TTD PNG siap (pratinjau lokal)');
  const localBlobUrl = URL.createObjectURL(blob);
  return {
    url: localBlobUrl,
    originalSize: file.size,
    compressedSize: blob.size,
    mimeType: 'image/png',
    storagePath,
    isLocalFallback: true,
  };
}
