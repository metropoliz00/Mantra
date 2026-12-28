import { jsPDF } from 'jspdf';
import autoTable, { RowInput } from 'jspdf-autotable';
import {
  buildMeetingDateFromIso,
  formatScheduleDaysLabel,
  getEndOfMonthIndonesianDate,
  getMonthYearLabel,
  getMeetingClass,
} from '@/src/lib/schedule';
import {
  getCoachRoleTitle,
  parseClassScopeInput,
  studentMatchesAssignedClasses,
} from '@/src/lib/classScope';
import {
  AttendanceStatus,
  CoachAttendance,
  Extracurricular,
  JournalEntry,
  MantraProfile,
  MeetingDate,
  SchoolHoliday,
  SchoolProfile,
  Student,
  StudentAttendance,
} from '@/src/types/mantra';

// Dimensi presisi A4 Portrait (mm) identik dengan @page dan A4ScaledPreview
const PAGE_WIDTH = 210;
const PAGE_HEIGHT = 297;
const MARGIN_TOP = 12;
const MARGIN_LEFT = 14;
const MARGIN_RIGHT = 14;
const MARGIN_BOTTOM = 14;

interface LoadedImage {
  dataUrl: string;
  width: number;
  height: number;
  format: 'PNG' | 'JPEG';
}

function sanitizeFileSegment(raw: string): string {
  return raw
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/**
 * Mengecilkan ukuran font teks sel PDF (times normal) agar muat 1 baris
 * di dalam lebar area teks kolom (mm), sehingga tinggi setiap baris seragam.
 */
function fitPdfCellFontSize(
  doc: jsPDF,
  text: string,
  maxTextWidthMm: number,
  baseFontSize: number,
  minFontSize = 5
): number {
  const cleanText = (text || '').trim();
  if (!cleanText || maxTextWidthMm <= 0) return baseFontSize;

  const prevFont = doc.getFont();
  const prevSize = doc.getFontSize();
  doc.setFont('times', 'normal');

  let fontSize = baseFontSize;
  while (fontSize > minFontSize) {
    doc.setFontSize(fontSize);
    if (doc.getTextWidth(cleanText) <= maxTextWidthMm) break;
    fontSize = Math.max(minFontSize, Number((fontSize - 0.25).toFixed(2)));
  }

  doc.setFont(prevFont.fontName, prevFont.fontStyle);
  doc.setFontSize(prevSize);
  return fontSize;
}

function getTahunAjaranSemesterLine(schoolProfile: SchoolProfile): string | null {
  const parts: string[] = [];
  if (schoolProfile.tahun_ajaran) parts.push(`Tahun Ajaran ${schoolProfile.tahun_ajaran}`);
  if (schoolProfile.semester) parts.push(`Semester ${schoolProfile.semester}`);
  return parts.length > 0 ? parts.join(' — ') : null;
}

/**
 * Memuat gambar (URL Supabase, asset lokal, blob URL, atau data URL PNG)
 * ke Canvas di memori agar rasio aspek presisi & format WebP selalu kompatibel
 * dengan jsPDF. Tidak pernah menyimpan base64 ke database.
 */
async function loadImageForPdf(
  url: string | null | undefined,
  preferredFormat: 'PNG' | 'JPEG'
): Promise<LoadedImage | null> {
  if (!url) return null;

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      if (!url.startsWith('data:') && !url.startsWith('blob:')) {
        element.crossOrigin = 'anonymous';
      }
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error('Gagal memuat gambar untuk PDF'));
      element.src = url;
    });

    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) return null;

    // Batasi ukuran maksimum agar PDF tetap tajam namun ringan
    const maxDim = preferredFormat === 'PNG' ? 600 : 1400;
    const scale = Math.max(width, height) > maxDim ? maxDim / Math.max(width, height) : 1;
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d', { alpha: preferredFormat === 'PNG' });
    if (!ctx) return null;

    if (preferredFormat === 'PNG') {
      ctx.clearRect(0, 0, targetW, targetH);
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetW, targetH);
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const mime = preferredFormat === 'PNG' ? 'image/png' : 'image/jpeg';
    const dataUrl = canvas.toDataURL(mime, preferredFormat === 'PNG' ? undefined : 0.9);
    return {
      dataUrl,
      width: targetW,
      height: targetH,
      format: preferredFormat,
    };
  } catch {
    return null;
  }
}

function fitWithinBox(
  imgW: number,
  imgH: number,
  boxW: number,
  boxH: number
): { w: number; h: number } {
  const ratio = Math.min(boxW / imgW, boxH / imgH);
  return { w: imgW * ratio, h: imgH * ratio };
}

function drawDocumentHeader(
  doc: jsPDF,
  lines: string[],
  schoolProfile: SchoolProfile
): number {
  let y = MARGIN_TOP + 6;
  doc.setFont('times', 'bold');
  doc.setTextColor(0, 0, 0);

  lines.forEach((line) => {
    doc.setFontSize(12.5);
    doc.text(line.toUpperCase(), PAGE_WIDTH / 2, y, { align: 'center' });
    y += 5.8;
  });

  const periodeLine = getTahunAjaranSemesterLine(schoolProfile);
  if (periodeLine) {
    doc.setFontSize(10);
    doc.text(periodeLine, PAGE_WIDTH / 2, y, { align: 'center' });
    y += 5.5;
  }

  return y + 3;
}

function resolveEffectiveCoaches(
  coachProfiles?: MantraProfile[],
  coachProfile?: MantraProfile | null
): Array<MantraProfile | null> {
  if (coachProfiles && coachProfiles.length > 0) return coachProfiles;
  if (coachProfile) return [coachProfile];
  return [null];
}

function drawSignatureName(
  doc: jsPDF,
  text: string,
  centerX: number,
  y: number,
  maxWidth?: number
): void {
  const baseFontSize = doc.getFontSize();
  let fontSize = baseFontSize;
  if (maxWidth && doc.getTextWidth(text) > maxWidth) {
    while (fontSize > 8 && doc.getTextWidth(text) > maxWidth) {
      fontSize -= 0.5;
      doc.setFontSize(fontSize);
    }
  }
  doc.text(text, centerX, y, { align: 'center' });
  if (fontSize !== baseFontSize) {
    doc.setFontSize(baseFontSize);
  }
}

function drawOfficialSignatureFooter(
  doc: jsPDF,
  startY: number,
  options: {
    schoolProfile: SchoolProfile;
    headmasterImg: LoadedImage | null;
    coachImg?: LoadedImage | null;
    coachImgs?: Array<LoadedImage | null>;
    coachProfile?: MantraProfile | null;
    coachProfiles?: MantraProfile[];
    fallbackCoachLabel?: string;
    overrideSingleCoachLabel?: string;
    coachRoleTitle?: 'Pembina' | 'Pelatih';
    bulanTahun: string;
    showTtdPng: boolean;
    compactMargin?: boolean;
    stackedHeadmasterWhenMultiCoach?: boolean;
  }
): void {
  const {
    schoolProfile,
    headmasterImg,
    coachImg = null,
    coachImgs,
    coachProfile,
    coachProfiles,
    fallbackCoachLabel = 'Pelatih Ekstrakurikuler',
    overrideSingleCoachLabel,
    coachRoleTitle = 'Pembina',
    bulanTahun,
    showTtdPng,
    compactMargin = false,
    stackedHeadmasterWhenMultiCoach = false,
  } = options;

  const effectiveCoaches = resolveEffectiveCoaches(coachProfiles, coachProfile);
  const resolvedCoachImgs = effectiveCoaches.map((_, idx) =>
    coachImgs && idx < coachImgs.length ? coachImgs[idx] : idx === 0 ? coachImg : null
  );

  const kota = schoolProfile.kota_kecamatan || 'Kota';
  const tanggalAkhir = getEndOfMonthIndonesianDate(bulanTahun);

  if (effectiveCoaches.length <= 1) {
    let y = startY;
    const neededHeight = 52;
    if (y + neededHeight > PAGE_HEIGHT - MARGIN_BOTTOM) {
      doc.addPage();
      y = MARGIN_TOP + 10;
    }

    const singleCoach = effectiveCoaches[0];
    const singleCoachImg = resolvedCoachImgs[0] ?? null;
    const leftCenterX = MARGIN_LEFT + 44;
    const rightCenterX = PAGE_WIDTH - MARGIN_RIGHT - 44;

    doc.setFont('times', 'normal');
    doc.setFontSize(11);
    doc.setTextColor(0, 0, 0);

    doc.text('Mengetahui,', leftCenterX, y, { align: 'center' });
    doc.text('Kepala Sekolah', leftCenterX, y + 5.2, { align: 'center' });

    doc.text(`${kota}, ${tanggalAkhir}`, rightCenterX, y, { align: 'center' });
    doc.text(
      overrideSingleCoachLabel || singleCoach?.jabatan || fallbackCoachLabel,
      rightCenterX,
      y + 5.2,
      {
        align: 'center',
      }
    );

    const sigTopY = y + 8;
    const sigBoxW = 42;
    const sigBoxH = 20;

    if (showTtdPng && headmasterImg) {
      const fitted = fitWithinBox(headmasterImg.width, headmasterImg.height, sigBoxW, sigBoxH);
      doc.addImage(
        headmasterImg.dataUrl,
        'PNG',
        leftCenterX - fitted.w / 2,
        sigTopY + (sigBoxH - fitted.h) / 2,
        fitted.w,
        fitted.h
      );
    }

    if (showTtdPng && singleCoachImg) {
      const fitted = fitWithinBox(singleCoachImg.width, singleCoachImg.height, sigBoxW, sigBoxH);
      doc.addImage(
        singleCoachImg.dataUrl,
        'PNG',
        rightCenterX - fitted.w / 2,
        sigTopY + (sigBoxH - fitted.h) / 2,
        fitted.w,
        fitted.h
      );
    }

    const nameY = sigTopY + sigBoxH + 5;
    doc.setFont('times', 'bold');
    drawSignatureName(doc, schoolProfile.nama_kepala_sekolah || '-', leftCenterX, nameY, 78);
    drawSignatureName(doc, singleCoach?.nama || '-', rightCenterX, nameY, 78);

    doc.setFont('times', 'normal');
    doc.text(`NIP ${schoolProfile.nip_kepala_sekolah || '-'}`, leftCenterX, nameY + 5, {
      align: 'center',
    });
    return;
  }

  if (effectiveCoaches.length === 2) {
    if (stackedHeadmasterWhenMultiCoach) {
      let y = startY;
      const neededHeight = compactMargin ? 78 : 88;
      if (y + neededHeight > PAGE_HEIGHT - MARGIN_BOTTOM) {
        doc.addPage();
        y = MARGIN_TOP + 10;
      }

      const printableW = PAGE_WIDTH - MARGIN_LEFT - MARGIN_RIGHT;
      const leftCenterX = MARGIN_LEFT + printableW * 0.25;
      const rightCenterX = MARGIN_LEFT + printableW * 0.75;
      const centerPageX = PAGE_WIDTH / 2;
      const sigBoxW = 42;
      const sigBoxH = 20;

      doc.setFont('times', 'normal');
      doc.setFontSize(11);
      doc.setTextColor(0, 0, 0);

      // Penanggalan di tengah atas
      doc.text(`${kota}, ${tanggalAkhir}`, centerPageX, y, { align: 'center' });

      const coachLabelY = y + 6.5;
      doc.text(`${coachRoleTitle} 1`, leftCenterX, coachLabelY, { align: 'center' });
      doc.text(`${coachRoleTitle} 2`, rightCenterX, coachLabelY, { align: 'center' });

      const coachSigTopY = coachLabelY + 2.5;
      [leftCenterX, rightCenterX].forEach((cx, idx) => {
        const img = resolvedCoachImgs[idx];
        if (showTtdPng && img) {
          const fitted = fitWithinBox(img.width, img.height, sigBoxW, sigBoxH);
          doc.addImage(
            img.dataUrl,
            'PNG',
            cx - fitted.w / 2,
            coachSigTopY + (sigBoxH - fitted.h) / 2,
            fitted.w,
            fitted.h
          );
        }
      });

      const coachNameY = coachSigTopY + sigBoxH + 4.8;
      doc.setFont('times', 'bold');
      drawSignatureName(doc, effectiveCoaches[0]?.nama || '-', leftCenterX, coachNameY, 78);
      drawSignatureName(doc, effectiveCoaches[1]?.nama || '-', rightCenterX, coachNameY, 78);

      // Kepala Sekolah turun ke bawah di tengah
      const headY = coachNameY + (compactMargin ? 9 : 11);
      doc.setFont('times', 'normal');
      doc.setFontSize(11);
      doc.text('Mengetahui,', centerPageX, headY, { align: 'center' });
      doc.text('Kepala Sekolah', centerPageX, headY + 5, { align: 'center' });

      const headSigTopY = headY + 7.5;
      if (showTtdPng && headmasterImg) {
        const fitted = fitWithinBox(headmasterImg.width, headmasterImg.height, sigBoxW, sigBoxH);
        doc.addImage(
          headmasterImg.dataUrl,
          'PNG',
          centerPageX - fitted.w / 2,
          headSigTopY + (sigBoxH - fitted.h) / 2,
          fitted.w,
          fitted.h
        );
      }

      const headNameY = headSigTopY + sigBoxH + 4.8;
      doc.setFont('times', 'bold');
      drawSignatureName(doc, schoolProfile.nama_kepala_sekolah || '-', centerPageX, headNameY, 90);
      doc.setFont('times', 'normal');
      doc.setFontSize(10.5);
      doc.text(`NIP ${schoolProfile.nip_kepala_sekolah || '-'}`, centerPageX, headNameY + 5, {
        align: 'center',
      });
      return;
    }

    let y = startY;
    const neededHeight = 52;
    if (y + neededHeight > PAGE_HEIGHT - MARGIN_BOTTOM) {
      doc.addPage();
      y = MARGIN_TOP + 10;
    }

    const colCenters = [MARGIN_LEFT + 29, PAGE_WIDTH / 2, PAGE_WIDTH - MARGIN_RIGHT - 29];
    const sigBoxW = 36;
    const sigBoxH = 19;

    doc.setFont('times', 'normal');
    doc.setFontSize(10.5);
    doc.setTextColor(0, 0, 0);

    // Kolom 1: Kepala Sekolah
    doc.text('Mengetahui,', colCenters[0], y, { align: 'center' });
    doc.text('Kepala Sekolah', colCenters[0], y + 5, { align: 'center' });

    // Kolom 2 & 3: Pembina/Pelatih 1 & 2
    doc.text(`${coachRoleTitle} 1`, colCenters[1], y + 5, { align: 'center' });
    doc.text(`${kota}, ${tanggalAkhir}`, colCenters[2], y, { align: 'center' });
    doc.text(`${coachRoleTitle} 2`, colCenters[2], y + 5, { align: 'center' });

    const sigTopY = y + 7.5;
    if (showTtdPng && headmasterImg) {
      const fitted = fitWithinBox(headmasterImg.width, headmasterImg.height, sigBoxW, sigBoxH);
      doc.addImage(
        headmasterImg.dataUrl,
        'PNG',
        colCenters[0] - fitted.w / 2,
        sigTopY + (sigBoxH - fitted.h) / 2,
        fitted.w,
        fitted.h
      );
    }

    effectiveCoaches.forEach((_, idx) => {
      const img = resolvedCoachImgs[idx];
      if (showTtdPng && img) {
        const fitted = fitWithinBox(img.width, img.height, sigBoxW, sigBoxH);
        doc.addImage(
          img.dataUrl,
          'PNG',
          colCenters[idx + 1] - fitted.w / 2,
          sigTopY + (sigBoxH - fitted.h) / 2,
          fitted.w,
          fitted.h
        );
      }
    });

    const nameY = sigTopY + sigBoxH + 4.8;
    doc.setFont('times', 'bold');
    drawSignatureName(doc, schoolProfile.nama_kepala_sekolah || '-', colCenters[0], nameY, 54);
    drawSignatureName(doc, effectiveCoaches[0]?.nama || '-', colCenters[1], nameY, 54);
    drawSignatureName(doc, effectiveCoaches[1]?.nama || '-', colCenters[2], nameY, 54);

    doc.setFont('times', 'normal');
    doc.setFontSize(10);
    doc.text(`NIP ${schoolProfile.nip_kepala_sekolah || '-'}`, colCenters[0], nameY + 4.8, {
      align: 'center',
    });
    return;
  }

  // 3 atau lebih pembina: baris atas untuk Pembina 1..N (maks 4 per baris), lalu Kepala Sekolah di tengah bawah
  const colsPerRow = effectiveCoaches.length >= 4 ? 4 : 3;
  const coachRowCount = Math.ceil(effectiveCoaches.length / colsPerRow);
  const coachBlockStep = compactMargin ? 35 : 38;
  const dateHeaderOffset = stackedHeadmasterWhenMultiCoach ? 6.5 : 0;
  const neededHeight = dateHeaderOffset + coachRowCount * coachBlockStep + 42;
  let y = startY;
  if (y + neededHeight > PAGE_HEIGHT - MARGIN_BOTTOM) {
    doc.addPage();
    y = MARGIN_TOP + 10;
  }

  const printableW = PAGE_WIDTH - MARGIN_LEFT - MARGIN_RIGHT;
  const sigBoxW = colsPerRow >= 4 ? 32 : 36;
  const sigBoxH = compactMargin ? 15 : 17;

  doc.setTextColor(0, 0, 0);

  if (stackedHeadmasterWhenMultiCoach) {
    doc.setFont('times', 'normal');
    doc.setFontSize(10.5);
    doc.text(`${kota}, ${tanggalAkhir}`, PAGE_WIDTH / 2, y, { align: 'center' });
    y += dateHeaderOffset;
  }

  for (let rowIdx = 0; rowIdx < coachRowCount; rowIdx++) {
    const startIdx = rowIdx * colsPerRow;
    const rowItems = effectiveCoaches.slice(startIdx, startIdx + colsPerRow);
    const colW = printableW / rowItems.length;
    const rowY = y + rowIdx * coachBlockStep;

    rowItems.forEach((coach, localIdx) => {
      const globalIdx = startIdx + localIdx;
      const centerX = MARGIN_LEFT + colW * (localIdx + 0.5);
      const isTopRight =
        !stackedHeadmasterWhenMultiCoach && rowIdx === 0 && localIdx === rowItems.length - 1;

      doc.setFont('times', 'normal');
      doc.setFontSize(10);
      if (isTopRight) {
        doc.text(`${kota}, ${tanggalAkhir}`, centerX, rowY, { align: 'center' });
      }
      const labelY = stackedHeadmasterWhenMultiCoach ? rowY : rowY + 4.6;
      doc.text(`${coachRoleTitle} ${globalIdx + 1}`, centerX, labelY, { align: 'center' });

      const sigTopY = labelY + 2;
      const img = resolvedCoachImgs[globalIdx];
      if (showTtdPng && img) {
        const fitted = fitWithinBox(img.width, img.height, sigBoxW, sigBoxH);
        doc.addImage(
          img.dataUrl,
          'PNG',
          centerX - fitted.w / 2,
          sigTopY + (sigBoxH - fitted.h) / 2,
          fitted.w,
          fitted.h
        );
      }

      const nameY = sigTopY + sigBoxH + 4.2;
      doc.setFont('times', 'bold');
      drawSignatureName(doc, coach?.nama || '-', centerX, nameY, colW - 6);
    });
  }

  const headY = y + coachRowCount * coachBlockStep + (compactMargin ? 2 : 5);
  const centerPageX = PAGE_WIDTH / 2;
  doc.setFont('times', 'normal');
  doc.setFontSize(10.5);
  doc.text('Mengetahui,', centerPageX, headY, { align: 'center' });
  doc.text('Kepala Sekolah', centerPageX, headY + 4.8, { align: 'center' });

  const headSigTopY = headY + 6.8;
  if (showTtdPng && headmasterImg) {
    const fitted = fitWithinBox(headmasterImg.width, headmasterImg.height, 38, sigBoxH);
    doc.addImage(
      headmasterImg.dataUrl,
      'PNG',
      centerPageX - fitted.w / 2,
      headSigTopY + (sigBoxH - fitted.h) / 2,
      fitted.w,
      fitted.h
    );
  }

  const headNameY = headSigTopY + sigBoxH + 4.4;
  doc.setFont('times', 'bold');
  drawSignatureName(doc, schoolProfile.nama_kepala_sekolah || '-', centerPageX, headNameY, 90);
  doc.setFont('times', 'normal');
  doc.setFontSize(10);
  doc.text(`NIP ${schoolProfile.nip_kepala_sekolah || '-'}`, centerPageX, headNameY + 4.6, {
    align: 'center',
  });
}



function getLastTableFinalY(doc: jsPDF, fallback: number): number {
  const extended = doc as unknown as { lastAutoTable?: { finalY?: number } };
  return extended.lastAutoTable?.finalY ?? fallback;
}

function buildKelasFileSuffix(kelasLabel: string | undefined, ekstraKelas: string): string {
  const clean = kelasLabel?.trim();
  if (!clean) return '';
  if (clean.toUpperCase() === (ekstraKelas || '').trim().toUpperCase()) return '';
  return `_Kelas_${sanitizeFileSegment(clean)}`;
}

function getActivityFilePrefix(ekstra: Extracurricular): string {
  return ekstra.jenis === 'program_khusus' ? 'Program_Khusus_' : '';
}

// ============================================================================
// A. UNDUH PDF VEKTOR — DAFTAR HADIR PEMBINA / PELATIH
// ============================================================================
export async function downloadCoachAttendancePdf(params: {
  schoolProfile: SchoolProfile;
  ekstra: Extracurricular;
  kelasLabel?: string;
  bulanTahun: string;
  meetings: MeetingDate[];
  holidays?: SchoolHoliday[];
  coachProfile?: MantraProfile | null;
  coachProfiles?: MantraProfile[];
  headmasterProfile?: MantraProfile | null;
  attendanceMap: Record<string, CoachAttendance>;
  attendanceByCoachAndDate?: Record<string, CoachAttendance>;
  showTtdPng: boolean;
}): Promise<string> {
  const {
    schoolProfile,
    ekstra,
    kelasLabel,
    bulanTahun,
    meetings,
    holidays = [],
    coachProfile,
    coachProfiles,
    headmasterProfile,
    attendanceMap,
    attendanceByCoachAndDate,
    showTtdPng,
  } = params;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const monthLabel = getMonthYearLabel(bulanTahun);
  const activeKelas = kelasLabel?.trim() || ekstra.kelas;
  const effectiveCoaches = resolveEffectiveCoaches(coachProfiles, coachProfile);
  const hasMultipleCoaches = effectiveCoaches.length > 1;
  const holidayByDate: Record<string, SchoolHoliday> = {};
  holidays.forEach((h) => {
    holidayByDate[h.tanggal] = h;
  });
  const activeHolidays = meetings
    .map((m) => ({ meeting: m, holiday: holidayByDate[m.isoDate] }))
    .filter((item): item is { meeting: MeetingDate; holiday: SchoolHoliday } => Boolean(item.holiday));

  const [headmasterImg, ...coachImgs] = await Promise.all([
    showTtdPng ? loadImageForPdf(headmasterProfile?.ttd_url, 'PNG') : Promise.resolve(null),
    ...effectiveCoaches.map((coach) =>
      showTtdPng ? loadImageForPdf(coach?.ttd_url, 'PNG') : Promise.resolve(null)
    ),
  ]);

  const coachRoleTitle = getCoachRoleTitle(ekstra.jenis, ekstra.nama_ekstra);
  const singleCoachLabel = `${coachRoleTitle} ${ekstra.nama_ekstra}`;

  let y = drawDocumentHeader(
    doc,
    [
      `DAFTAR HADIR ${coachRoleTitle.toUpperCase()}`,
      `${ekstra.jenis === 'program_khusus' ? 'PROGRAM KHUSUS' : 'EKSTRAKULIKULER'} ${ekstra.nama_ekstra} KELAS ${activeKelas}`,
      schoolProfile.nama_sekolah,
    ],
    schoolProfile
  );

  const isManyMeetings = meetings.length >= 6;
  const scheduleLabel = `Setiap ${formatScheduleDaysLabel(ekstra)}${
    ekstra.target_pertemuan_bulan ? ` (${ekstra.target_pertemuan_bulan}x/bln)` : ''
  }`;

  doc.setFont('times', 'normal');
  doc.setFontSize(10.5);
  doc.text(`Bulan : ${monthLabel}`, MARGIN_LEFT, y);
  if (ekstra.jam_pelaksanaan) {
    doc.text(`Jam : ${ekstra.jam_pelaksanaan}`, PAGE_WIDTH / 2, y, { align: 'center' });
  }
  doc.text(`Jadwal : ${scheduleLabel}`, PAGE_WIDTH - MARGIN_RIGHT, y, {
    align: 'right',
  });
  y += 4;

  const headRows = [
    [
      { content: 'NO', rowSpan: 2, styles: { halign: 'center' as const, valign: 'middle' as const } },
      { content: 'NAMA', rowSpan: 2, styles: { halign: 'center' as const, valign: 'middle' as const } },
      {
        content: 'Tanggal',
        colSpan: Math.max(1, meetings.length),
        styles: { halign: 'center' as const },
      },
    ],
    meetings.map((m) => {
      const isHoliday = Boolean(holidayByDate[m.isoDate]);
      const headerContent = isManyMeetings
        ? `${m.displayDate.slice(0, 5)}\n${m.displayDate.slice(6)}`
        : m.displayDate;
      return {
        content: headerContent,
        styles: {
          halign: 'center' as const,
          fontSize: isManyMeetings ? 7.5 : 8.5,
          ...(isHoliday
            ? { fillColor: [254, 226, 226] as [number, number, number], textColor: [153, 27, 27] as [number, number, number] }
            : {}),
        },
      };
    }),
  ];

  const bodyRows: RowInput[] = effectiveCoaches.map((coach, coachIdx) => {
    const coachImg = coachImgs[coachIdx] ?? null;
    const roleSubtitle = hasMultipleCoaches
      ? `${coachRoleTitle} ${coachIdx + 1}`
      : singleCoachLabel;

    const meetingCells: Array<
      | string
      | {
          content: string;
          rowSpan: number;
          styles: {
            halign: 'center';
            valign: 'middle';
            fillColor: [number, number, number];
            textColor: [number, number, number];
            fontSize: number;
            fontStyle: 'bold';
          };
        }
    > = [];

    meetings.forEach((m) => {
      const holiday = holidayByDate[m.isoDate];
      if (holiday) {
        if (coachIdx === 0) {
          meetingCells.push({
            content: `LIBUR\n${holiday.keterangan}`,
            rowSpan: effectiveCoaches.length,
            styles: {
              halign: 'center',
              valign: 'middle',
              fillColor: [254, 242, 242],
              textColor: [153, 27, 27],
              fontSize: 7.5,
              fontStyle: 'bold',
            },
          });
        }
        return;
      }

      const rec =
        (coach?.user_id && attendanceByCoachAndDate?.[`${coach.user_id}__${m.isoDate}`]) ||
        (!hasMultipleCoaches ? attendanceMap[m.isoDate] : undefined);
      const isPresent = Boolean(rec?.status_hadir);
      if (!isPresent) {
        meetingCells.push('-');
      } else if (showTtdPng && coachImg) {
        meetingCells.push('');
      } else if (!showTtdPng) {
        meetingCells.push(''); // ruang kosong tanda tangan manual
      } else {
        meetingCells.push('Hadir');
      }
    });

    return [
      String(coachIdx + 1),
      `${coach?.nama || '-'}\n${roleSubtitle}`,
      ...meetingCells,
    ];
  });

  const coachNoColW = isManyMeetings ? 8 : 10;
  const coachNameColW = isManyMeetings ? 44 : 52;
  const coachMeetingColW = isManyMeetings
    ? Math.floor(((182 - coachNoColW - coachNameColW) / Math.max(1, meetings.length)) * 10) / 10
    : undefined;
  const coachColumnStyles: Record<number, { cellWidth?: number; halign?: 'left' | 'center' | 'right' }> = {
    0: { cellWidth: coachNoColW, halign: 'center' },
    1: { cellWidth: coachNameColW, halign: 'left' },
  };
  if (coachMeetingColW) {
    meetings.forEach((_, idx) => {
      coachColumnStyles[2 + idx] = { cellWidth: coachMeetingColW, halign: 'center' };
    });
  }

  autoTable(doc, {
    startY: y,
    margin: { left: MARGIN_LEFT, right: MARGIN_RIGHT },
    head: headRows,
    body: bodyRows,
    theme: 'grid',
    styles: {
      font: 'times',
      fontSize: isManyMeetings ? 8.5 : 9.5,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.25,
      cellPadding: isManyMeetings ? 1.8 : 2.5,
      valign: 'middle',
    },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
    },
    columnStyles: coachColumnStyles,
    bodyStyles: {
      minCellHeight: isManyMeetings ? 19 : 22,
    },
    didDrawCell: (data) => {
      if (data.section !== 'body') return;
      if (data.column.index < 2) return;
      const meeting = meetings[data.column.index - 2];
      if (!meeting || holidayByDate[meeting.isoDate]) return;
      const coachIdx = data.row.index;
      const coach = effectiveCoaches[coachIdx];
      const coachImg = coachImgs[coachIdx] ?? null;
      const rec =
        (coach?.user_id && attendanceByCoachAndDate?.[`${coach.user_id}__${meeting.isoDate}`]) ||
        (!hasMultipleCoaches ? attendanceMap[meeting.isoDate] : undefined);
      const isPresent = Boolean(rec?.status_hadir);
      if (isPresent && showTtdPng && coachImg) {
        const boxW = Math.max(8, data.cell.width - 3);
        const boxH = Math.max(8, data.cell.height - 4);
        const fitted = fitWithinBox(coachImg.width, coachImg.height, boxW, boxH);
        doc.addImage(
          coachImg.dataUrl,
          'PNG',
          data.cell.x + (data.cell.width - fitted.w) / 2,
          data.cell.y + (data.cell.height - fitted.h) / 2,
          fitted.w,
          fitted.h
        );
      }
    },
  });

  let finalY = getLastTableFinalY(doc, y + 30);
  if (activeHolidays.length > 0) {
    finalY += 5;
    doc.setFont('times', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(153, 27, 27);
    const holidayNote = `Tanggal Merah / Libur: ${activeHolidays
      .map((item) => `${item.meeting.displayDate} (${item.holiday.keterangan})`)
      .join(', ')}.`;
    doc.text(holidayNote, MARGIN_LEFT, finalY, { maxWidth: PAGE_WIDTH - MARGIN_LEFT - MARGIN_RIGHT });
    doc.setTextColor(0, 0, 0);
    finalY += 4;
  }

  drawOfficialSignatureFooter(doc, finalY + 8, {
    schoolProfile,
    headmasterImg,
    coachImgs,
    coachProfile,
    coachProfiles,
    fallbackCoachLabel: singleCoachLabel,
    overrideSingleCoachLabel: singleCoachLabel,
    coachRoleTitle,
    bulanTahun,
    showTtdPng,
    stackedHeadmasterWhenMultiCoach: true,
  });

  const classSuffix = buildKelasFileSuffix(kelasLabel, ekstra.kelas);
  const fileName = `Absen_Pembina_${getActivityFilePrefix(ekstra)}${sanitizeFileSegment(
    ekstra.nama_ekstra
  )}${classSuffix}_${sanitizeFileSegment(monthLabel)}.pdf`;
  doc.save(fileName);
  return fileName;
}

// ============================================================================
// B. UNDUH PDF VEKTOR — DAFTAR HADIR SISWA
// ============================================================================
export async function downloadStudentAttendancePdf(params: {
  schoolProfile: SchoolProfile;
  ekstra: Extracurricular;
  kelasLabel?: string;
  bulanTahun: string;
  meetings: MeetingDate[];
  holidays?: SchoolHoliday[];
  students: Student[];
  attendanceLookup: Record<string, StudentAttendance>;
  coachProfile?: MantraProfile | null;
  coachProfiles?: MantraProfile[];
  headmasterProfile?: MantraProfile | null;
  showTtdPng: boolean;
}): Promise<string> {
  const {
    schoolProfile,
    ekstra,
    kelasLabel,
    bulanTahun,
    meetings,
    holidays = [],
    students,
    attendanceLookup,
    coachProfile,
    coachProfiles,
    headmasterProfile,
    showTtdPng,
  } = params;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const monthLabel = getMonthYearLabel(bulanTahun);
  const activeKelas = kelasLabel?.trim() || ekstra.kelas;
  const effectiveCoaches = resolveEffectiveCoaches(coachProfiles, coachProfile);
  const holidayByDate: Record<string, SchoolHoliday> = {};
  holidays.forEach((h) => {
    holidayByDate[h.tanggal] = h;
  });
  const activeHolidays = meetings
    .map((m) => ({ meeting: m, holiday: holidayByDate[m.isoDate] }))
    .filter((item): item is { meeting: MeetingDate; holiday: SchoolHoliday } => Boolean(item.holiday));

  const [headmasterImg, ...coachImgs] = await Promise.all([
    showTtdPng ? loadImageForPdf(headmasterProfile?.ttd_url, 'PNG') : Promise.resolve(null),
    ...effectiveCoaches.map((coach) =>
      showTtdPng ? loadImageForPdf(coach?.ttd_url, 'PNG') : Promise.resolve(null)
    ),
  ]);

  if (ekstra.jenis === 'program_khusus') {
    for (let mIdx = 0; mIdx < meetings.length; mIdx++) {
      const m = meetings[mIdx];
      if (mIdx > 0) doc.addPage();

      const meetingClassLabel = getMeetingClass(ekstra, m.pertemuanKe);
      const holiday = holidayByDate[m.isoDate];

      const meetingTargetClasses =
        meetingClassLabel && meetingClassLabel !== 'Semua' && meetingClassLabel !== '-'
          ? parseClassScopeInput(meetingClassLabel)
          : [];
      const meetingStudents =
        meetingTargetClasses.length > 0
          ? students.filter((s) => studentMatchesAssignedClasses(s.kelas, meetingTargetClasses))
          : students;
      const displayStudents = meetingStudents.length > 0 ? meetingStudents : students;

      let y = drawDocumentHeader(
        doc,
        [
          'DAFTAR HADIR SISWA',
          `PROGRAM KHUSUS ${ekstra.nama_ekstra} KELAS ${meetingClassLabel}`,
          schoolProfile.nama_sekolah,
        ],
        schoolProfile
      );

      doc.setFont('times', 'normal');
      doc.setFontSize(10.5);
      doc.text(`Pertemuan Ke : P${m.pertemuanKe} (${m.fullDayLabel})${holiday ? ' [HARI LIBUR]' : ''}`, MARGIN_LEFT, y);
      doc.text(`Bulan : ${monthLabel}`, PAGE_WIDTH - MARGIN_RIGHT, y, { align: 'right' });
      y += 6;

      const headRows = [
        [
          { content: 'NO', styles: { halign: 'center' as const } },
          { content: 'NAMA SISWA', styles: { halign: 'center' as const } },
          { content: 'KELAS', styles: { halign: 'center' as const } },
          { content: 'KEHADIRAN (H/I/S/A)', styles: { halign: 'center' as const } },
          { content: 'KET', styles: { halign: 'center' as const } },
        ],
      ];

      const bodyRows: RowInput[] = displayStudents.map((student, sIdx) => {
        const att = attendanceLookup[`${student.id}__${m.isoDate}`];
        const statusText = holiday ? 'LIBUR' : att?.status ?? '-';
        let noteText = '';
        if (holiday) noteText = holiday.keterangan || 'Hari Libur';
        else if (att?.status === AttendanceStatus.HADIR) noteText = 'Hadir';
        else if (att?.status === AttendanceStatus.IZIN) noteText = 'Izin';
        else if (att?.status === AttendanceStatus.SAKIT) noteText = 'Sakit';
        else if (att?.status === AttendanceStatus.ALPA) noteText = 'Alpa';
        return [
          String(sIdx + 1),
          student.nama,
          student.kelas,
          statusText,
          noteText,
        ];
      });

      if (bodyRows.length === 0) {
        bodyRows.push(['-', 'Belum ada siswa terdaftar dalam kelas pertemuan ini.', '-', '-', '']);
      }

      const meetingStartPage = doc.getNumberOfPages();
      autoTable(doc, {
        startY: y,
        margin: { top: MARGIN_TOP + 8, left: MARGIN_LEFT, right: MARGIN_RIGHT, bottom: MARGIN_BOTTOM },
        head: headRows,
        body: bodyRows,
        showHead: 'everyPage',
        theme: 'grid',
        styles: {
          font: 'times',
          fontSize: 10,
          cellPadding: { top: 1.4, bottom: 1.4, left: 2.2, right: 2.2 },
          textColor: [0, 0, 0],
          lineColor: [0, 0, 0],
          lineWidth: 0.25,
          valign: 'middle',
        },
        bodyStyles: {
          minCellHeight: 7.4,
        },
        headStyles: {
          fillColor: [255, 255, 255],
          textColor: [0, 0, 0],
          fontStyle: 'bold',
          halign: 'center',
        },
        columnStyles: {
          0: { cellWidth: 12, halign: 'center' },
          1: { cellWidth: 78 },
          2: { cellWidth: 22, halign: 'center' },
          3: { cellWidth: 34, halign: 'center', fontStyle: 'bold' },
          4: { cellWidth: 36, halign: 'center' },
        },
        didParseCell: (data) => {
          if (displayStudents.length > 0 && data.section === 'body' && data.column.index === 1) {
            const rawText = Array.isArray(data.cell.text)
              ? data.cell.text.join(' ')
              : String(data.cell.raw ?? '');
            const fittedSize = fitPdfCellFontSize(doc, rawText, 78 - 4.4 - 1.2, 10, 5.5);
            data.cell.styles.fontSize = fittedSize;
            data.cell.text = [rawText];
          }
        },
        didDrawPage: () => {
          const currentPage = doc.getNumberOfPages();
          if (currentPage > meetingStartPage) {
            doc.setFont('times', 'bold');
            doc.setFontSize(9);
            doc.setTextColor(0, 0, 0);
            doc.text(
              `DAFTAR HADIR SISWA — ${ekstra.nama_ekstra.toUpperCase()} KELAS ${meetingClassLabel} (P${m.pertemuanKe} · ${m.displayDate})`,
              MARGIN_LEFT,
              MARGIN_TOP + 3
            );
            doc.setLineWidth(0.2);
            doc.line(MARGIN_LEFT, MARGIN_TOP + 4.5, PAGE_WIDTH - MARGIN_RIGHT, MARGIN_TOP + 4.5);
          }
        },
      });

      const finalY = getLastTableFinalY(doc, y + 30);
      drawOfficialSignatureFooter(doc, finalY + 8, {
        schoolProfile,
        headmasterImg,
        coachImgs,
        coachProfile,
        coachProfiles,
        fallbackCoachLabel: `Pembina ${ekstra.nama_ekstra}`,
        overrideSingleCoachLabel: `Pembina ${ekstra.nama_ekstra}`,
        coachRoleTitle: 'Pembina',
        bulanTahun,
        showTtdPng,
        stackedHeadmasterWhenMultiCoach: true,
      });
    }

    const classSuffix = buildKelasFileSuffix(kelasLabel, ekstra.kelas);
    const fileName = `Absen_Siswa_${getActivityFilePrefix(ekstra)}${sanitizeFileSegment(
      ekstra.nama_ekstra
    )}${classSuffix}_${sanitizeFileSegment(monthLabel)}.pdf`;
    doc.save(fileName);
    return fileName;
  }

  let y = drawDocumentHeader(
    doc,
    [
      'DAFTAR HADIR SISWA',
      `EKSTRAKURIKULER ${ekstra.nama_ekstra} KELAS ${activeKelas}`,
      schoolProfile.nama_sekolah,
    ],
    schoolProfile
  );

  const isManyMeetings = meetings.length >= 6;
  const scheduleLabel = `Setiap ${formatScheduleDaysLabel(ekstra)}${
    ekstra.target_pertemuan_bulan ? ` (${ekstra.target_pertemuan_bulan}x/bln)` : ''
  }`;

  doc.setFont('times', 'normal');
  doc.setFontSize(10.5);
  doc.text(`Bulan : ${monthLabel}`, MARGIN_LEFT, y);
  if (ekstra.jam_pelaksanaan) {
    doc.text(`Jam : ${ekstra.jam_pelaksanaan}`, PAGE_WIDTH / 2, y, { align: 'center' });
  }
  doc.text(`Jadwal : ${scheduleLabel}`, PAGE_WIDTH - MARGIN_RIGHT, y, {
    align: 'right',
  });
  y += 4;

  const headRows = [
    [
      { content: 'NO', rowSpan: 2, styles: { halign: 'center' as const, valign: 'middle' as const } },
      { content: 'NAMA', rowSpan: 2, styles: { halign: 'center' as const, valign: 'middle' as const } },
      { content: 'KELAS', rowSpan: 2, styles: { halign: 'center' as const, valign: 'middle' as const } },
      {
        content: 'TANGGAL',
        colSpan: Math.max(1, meetings.length),
        styles: { halign: 'center' as const },
      },
      {
        content: 'REKAP',
        colSpan: 4,
        styles: { halign: 'center' as const },
      },
    ],
    [
      ...meetings.map((m) => {
        const isHoliday = Boolean(holidayByDate[m.isoDate]);
        const parts = m.shortDayDate.split(' ');
        const headerContent =
          isManyMeetings && parts.length >= 2 ? `${parts[0]}\n${parts[1]}` : m.shortDayDate;
        return {
          content: headerContent,
          styles: {
            halign: 'center' as const,
            fontSize: isManyMeetings ? 7 : 7.5,
            ...(isHoliday
              ? { fillColor: [254, 226, 226] as [number, number, number], textColor: [153, 27, 27] as [number, number, number] }
              : {}),
          },
        };
      }),
      { content: 'H', styles: { halign: 'center' as const, fontSize: isManyMeetings ? 7.5 : 8.5 } },
      { content: 'I', styles: { halign: 'center' as const, fontSize: isManyMeetings ? 7.5 : 8.5 } },
      { content: 'S', styles: { halign: 'center' as const, fontSize: isManyMeetings ? 7.5 : 8.5 } },
      { content: 'A', styles: { halign: 'center' as const, fontSize: isManyMeetings ? 7.5 : 8.5 } },
    ],
  ];

  const bodyRows: RowInput[] = students.map((student, idx) => {
    let cH = 0;
    let cI = 0;
    let cS = 0;
    let cA = 0;

    const statusCells: Array<string | { content: string; rowSpan: number; styles: Record<string, unknown> }> = [];
    meetings.forEach((m) => {
      const holiday = holidayByDate[m.isoDate];
      if (holiday) {
        if (idx === 0) {
          statusCells.push({
            content: `LIBUR\n${holiday.keterangan}`,
            rowSpan: students.length,
            styles: {
              fillColor: [254, 242, 242],
              textColor: [153, 27, 27],
              halign: 'center',
              valign: 'middle',
              fontSize: 7,
              fontStyle: 'bold',
            },
          });
        }
        return;
      }
      const status = attendanceLookup[`${student.id}__${m.isoDate}`]?.status;
      if (status === AttendanceStatus.HADIR) cH++;
      else if (status === AttendanceStatus.IZIN) cI++;
      else if (status === AttendanceStatus.SAKIT) cS++;
      else if (status === AttendanceStatus.ALPA) cA++;
      statusCells.push(status ?? '');
    });

    return [
      String(idx + 1),
      student.nama,
      student.kelas,
      ...statusCells,
      String(cH),
      String(cI),
      String(cS),
      String(cA),
    ];
  });

  if (bodyRows.length === 0) {
    bodyRows.push([
      '-',
      'Belum ada anggota siswa terdaftar pada ekstrakurikuler ini.',
      '-',
      ...meetings.map((m) => {
        const holiday = holidayByDate[m.isoDate];
        if (holiday) {
          return {
            content: `LIBUR\n${holiday.keterangan}`,
            styles: {
              fillColor: [254, 242, 242] as [number, number, number],
              textColor: [153, 27, 27] as [number, number, number],
              halign: 'center' as const,
              valign: 'middle' as const,
              fontSize: 7,
              fontStyle: 'bold' as const,
            },
          };
        }
        return '';
      }),
      '0',
      '0',
      '0',
      '0',
    ]);
  }

  const noColW = isManyMeetings ? 8 : 9;
  const kelasColW = isManyMeetings ? 11 : 14;
  const recapColW = isManyMeetings ? 6.5 : 7.5;
  const minNameW = 46;
  const maxMeetingArea = 182 - noColW - kelasColW - recapColW * 4 - minNameW;
  const capMeetingW = isManyMeetings ? 11.3 : 18;
  const meetingColW =
    meetings.length > 0
      ? Math.min(capMeetingW, Math.floor((maxMeetingArea / meetings.length) * 10) / 10)
      : capMeetingW;
  const nameColW = Math.max(
    minNameW,
    Number((182 - noColW - kelasColW - recapColW * 4 - meetingColW * meetings.length).toFixed(1))
  );
  const matrixPadX = isManyMeetings ? 1.4 : 1.8;
  const matrixBaseFontSize = isManyMeetings ? 8.2 : 9;
  const maxNameTextW = nameColW - matrixPadX * 2 - (isManyMeetings ? 1.0 : 1.2);

  const columnStyles: Record<number, { cellWidth?: number; halign?: 'left' | 'center' | 'right'; fontStyle?: 'bold' | 'normal' }> = {
    0: { cellWidth: noColW, halign: 'center' },
    1: { cellWidth: nameColW, halign: 'left' },
    2: { cellWidth: kelasColW, halign: 'center' },
  };
  meetings.forEach((_, idx) => {
    columnStyles[3 + idx] = { cellWidth: meetingColW, halign: 'center', fontStyle: 'bold' };
  });
  const recapStart = 3 + meetings.length;
  for (let i = 0; i < 4; i++) {
    columnStyles[recapStart + i] = { cellWidth: recapColW, halign: 'center' };
  }

  autoTable(doc, {
    startY: y,
    margin: { left: MARGIN_LEFT, right: MARGIN_RIGHT },
    head: headRows,
    body: bodyRows,
    theme: 'grid',
    styles: {
      font: 'times',
      fontSize: matrixBaseFontSize,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.25,
      cellPadding: matrixPadX,
      valign: 'middle',
    },
    bodyStyles: {
      minCellHeight: isManyMeetings ? 6.4 : 6.9,
    },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
    },
    columnStyles,
    didParseCell: (data) => {
      if (students.length > 0 && data.section === 'body' && data.column.index === 1) {
        const rawText = Array.isArray(data.cell.text)
          ? data.cell.text.join(' ')
          : String(data.cell.raw ?? '');
        const fittedSize = fitPdfCellFontSize(doc, rawText, maxNameTextW, matrixBaseFontSize, 5);
        data.cell.styles.fontSize = fittedSize;
        data.cell.text = [rawText];
      }
    },
  });

  let finalY = getLastTableFinalY(doc, y + 30) + 5;
  doc.setFont('times', 'normal');
  doc.setFontSize(9);
  doc.text('Keterangan: H = Hadir, I = Izin, S = Sakit, A = Alpa.', MARGIN_LEFT, finalY);

  if (activeHolidays.length > 0) {
    finalY += 4.5;
    doc.setTextColor(153, 27, 27);
    const holidayNote = `Tanggal Merah / Libur: ${activeHolidays
      .map((item) => `${item.meeting.shortDayDate} (${item.holiday.keterangan})`)
      .join(', ')}.`;
    doc.text(holidayNote, MARGIN_LEFT, finalY, { maxWidth: PAGE_WIDTH - MARGIN_LEFT - MARGIN_RIGHT });
    doc.setTextColor(0, 0, 0);
  }

  drawOfficialSignatureFooter(doc, finalY + 8, {
    schoolProfile,
    headmasterImg,
    coachImgs,
    coachProfile,
    coachProfiles,
    fallbackCoachLabel: `${getCoachRoleTitle(ekstra.jenis, ekstra.nama_ekstra)} ${ekstra.nama_ekstra}`,
    overrideSingleCoachLabel: `${getCoachRoleTitle(ekstra.jenis, ekstra.nama_ekstra)} ${ekstra.nama_ekstra}`,
    coachRoleTitle: getCoachRoleTitle(ekstra.jenis, ekstra.nama_ekstra),
    bulanTahun,
    showTtdPng,
    stackedHeadmasterWhenMultiCoach: true,
  });

  const classSuffix = buildKelasFileSuffix(kelasLabel, ekstra.kelas);
  const fileName = `Absen_Siswa_${getActivityFilePrefix(ekstra)}${sanitizeFileSegment(
    ekstra.nama_ekstra
  )}${classSuffix}_${sanitizeFileSegment(monthLabel)}.pdf`;
  doc.save(fileName);
  return fileName;
}

// ============================================================================
// C. UNDUH PDF VEKTOR — JURNAL EKSTRAKURIKULER (1 Halaman A4 / Pertemuan)
// ============================================================================
export async function downloadJournalPdf(params: {
  schoolProfile: SchoolProfile;
  ekstra: Extracurricular;
  kelasLabel?: string;
  bulanTahun: string;
  entries: JournalEntry[];
  coachProfile?: MantraProfile | null;
  coachProfiles?: MantraProfile[];
  headmasterProfile?: MantraProfile | null;
  showTtdPng: boolean;
}): Promise<string> {
  const {
    schoolProfile,
    ekstra,
    kelasLabel,
    bulanTahun,
    entries,
    coachProfile,
    coachProfiles,
    headmasterProfile,
    showTtdPng,
  } = params;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const monthLabel = getMonthYearLabel(bulanTahun);
  const activeKelas = kelasLabel?.trim() || ekstra.kelas;
  const effectiveCoaches = resolveEffectiveCoaches(coachProfiles, coachProfile);
  const hasThreeOrMoreCoaches = effectiveCoaches.length >= 3;

  const [headmasterImg, ...restImages] = await Promise.all([
    showTtdPng ? loadImageForPdf(headmasterProfile?.ttd_url, 'PNG') : Promise.resolve(null),
    ...effectiveCoaches.map((coach) =>
      showTtdPng ? loadImageForPdf(coach?.ttd_url, 'PNG') : Promise.resolve(null)
    ),
    ...entries.map((entry) => loadImageForPdf(entry.foto_url, 'JPEG')),
  ]);
  const coachImgs = restImages.slice(0, effectiveCoaches.length);
  const entryPhotos = restImages.slice(effectiveCoaches.length);

  entries.forEach((entry, idx) => {
    if (idx > 0) doc.addPage();

    let yStart = drawDocumentHeader(
      doc,
      [
        ekstra.jenis === 'program_khusus'
          ? 'JURNAL PROGRAM KHUSUS'
          : 'JURNAL EKSTRAKULIKULER',
        `${ekstra.nama_ekstra} KELAS ${entry.kelas || activeKelas}`,
        schoolProfile.nama_sekolah,
      ],
      schoolProfile
    );

    if (ekstra.jam_pelaksanaan) {
      doc.setFont('times', 'normal');
      doc.setFontSize(10.5);
      doc.text(
        `Jadwal : Setiap ${formatScheduleDaysLabel(ekstra)}${
          ekstra.target_pertemuan_bulan ? ` (${ekstra.target_pertemuan_bulan}x/bln)` : ''
        }`,
        MARGIN_LEFT,
        yStart
      );
      doc.text(`Jam : ${ekstra.jam_pelaksanaan}`, PAGE_WIDTH - MARGIN_RIGHT, yStart, {
        align: 'right',
      });
      yStart += 4;
    }

    autoTable(doc, {
      startY: yStart + 2,
      margin: { left: MARGIN_LEFT, right: MARGIN_RIGHT },
      head: [['NO', 'Hari / Bulan', 'URAIAN', 'KELAS', 'KEHADIRAN SISWA', 'KET']],
      body: [
        [
          '1',
          `Pertemuan ${entry.pertemuan_ke}\n${entry.hari_bulan_label}`,
          entry.uraian,
          entry.kelas || activeKelas,
          `${entry.jumlah_hadir} Siswa`,
          entry.keterangan || '-',
        ],
      ],
      theme: 'grid',
      styles: {
        font: 'times',
        fontSize: 10,
        textColor: [0, 0, 0],
        lineColor: [0, 0, 0],
        lineWidth: 0.25,
        cellPadding: 3,
        valign: 'top',
      },
      headStyles: {
        fillColor: [255, 255, 255],
        textColor: [0, 0, 0],
        fontStyle: 'bold',
        halign: 'center',
        valign: 'middle',
      },
      columnStyles: {
        0: { cellWidth: 10, halign: 'center' },
        1: { cellWidth: 36, halign: 'center' },
        2: { cellWidth: 72, halign: 'left' },
        3: { cellWidth: 20, halign: 'center' },
        4: { cellWidth: 22, halign: 'center', fontStyle: 'bold' },
        5: { cellWidth: 22, halign: 'center' },
      },
    });

    const tableEndY = getLastTableFinalY(doc, yStart + 40);
    const dokTitleY = tableEndY + (hasThreeOrMoreCoaches ? 8 : 11);

    doc.setFont('times', 'bold');
    doc.setFontSize(11);
    doc.text('DOKUMENTASI', PAGE_WIDTH / 2, dokTitleY, { align: 'center' });

    // Bingkai foto dokumentasi terpusat
    const frameW = 136;
    const frameH = hasThreeOrMoreCoaches ? 72 : 92;
    const frameX = (PAGE_WIDTH - frameW) / 2;
    const frameY = dokTitleY + 4;

    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.3);
    doc.rect(frameX, frameY, frameW, frameH);

    const photo = entryPhotos[idx];
    if (photo) {
      const fitted = fitWithinBox(photo.width, photo.height, frameW - 4, frameH - 4);
      doc.addImage(
        photo.dataUrl,
        'JPEG',
        frameX + (frameW - fitted.w) / 2,
        frameY + (frameH - fitted.h) / 2,
        fitted.w,
        fitted.h
      );
    } else {
      doc.setFont('times', 'italic');
      doc.setFontSize(10);
      doc.setTextColor(100, 100, 100);
      doc.text(
        'Foto dokumentasi tidak dapat dimuat (periksa izin CORS storage).',
        PAGE_WIDTH / 2,
        frameY + frameH / 2,
        { align: 'center' }
      );
      doc.setTextColor(0, 0, 0);
    }

    let footerStartY = frameY + frameH + (hasThreeOrMoreCoaches ? 9 : 12);
    const captionText = (entry.uraian || '').trim();
    if (captionText) {
      doc.setFont('times', 'italic');
      doc.setFontSize(9.5);
      doc.setTextColor(0, 0, 0);
      const captionLines = doc.splitTextToSize(captionText, frameW) as string[];
      const captionY = frameY + frameH + 5;
      const lineStep = 4.1;
      captionLines.forEach((line, lineIdx) => {
        doc.text(line, PAGE_WIDTH / 2, captionY + lineIdx * lineStep, {
          align: 'center',
        });
      });
      footerStartY = captionY + captionLines.length * lineStep + (hasThreeOrMoreCoaches ? 5 : 7);
    }

    drawOfficialSignatureFooter(doc, footerStartY, {
      schoolProfile,
      headmasterImg,
      coachImgs,
      coachProfile,
      coachProfiles,
      fallbackCoachLabel: `${getCoachRoleTitle(ekstra.jenis, ekstra.nama_ekstra)} ${ekstra.nama_ekstra}`,
      overrideSingleCoachLabel: `${getCoachRoleTitle(ekstra.jenis, ekstra.nama_ekstra)} ${ekstra.nama_ekstra}`,
      coachRoleTitle: getCoachRoleTitle(ekstra.jenis, ekstra.nama_ekstra),
      bulanTahun: entry.bulan_tahun || bulanTahun,
      showTtdPng,
      compactMargin: true,
    });
  });

  const classSuffix = buildKelasFileSuffix(kelasLabel, ekstra.kelas);
  const activityPrefix = getActivityFilePrefix(ekstra);
  let fileName: string;
  if (entries.length === 1) {
    const single = entries[0];
    const dInfo = buildMeetingDateFromIso(single.tanggal, single.pertemuan_ke);
    fileName = `Jurnal_${activityPrefix}${sanitizeFileSegment(ekstra.nama_ekstra)}${classSuffix}_Pertemuan_${
      single.pertemuan_ke
    }_${sanitizeFileSegment(dInfo.shortDayDate)}.pdf`;
  } else {
    fileName = `Jurnal_${activityPrefix}${sanitizeFileSegment(
      ekstra.nama_ekstra
    )}${classSuffix}_${sanitizeFileSegment(monthLabel)}.pdf`;
  }

  doc.save(fileName);
  return fileName;
}
