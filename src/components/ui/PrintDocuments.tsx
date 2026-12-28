import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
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
import {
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

interface SignatureBlockProps {
  schoolProfile: SchoolProfile;
  headmasterProfile?: MantraProfile | null;
  coachProfile?: MantraProfile | null;
  coachProfiles?: MantraProfile[];
  fallbackCoachLabel?: string;
  overrideSingleCoachLabel?: string;
  coachRoleTitle?: 'Pembina' | 'Pelatih';
  bulanTahun: string;
  showTtdPng?: boolean;
  compactMargin?: boolean;
  stackedHeadmasterWhenMultiCoach?: boolean;
}

function resolveEffectiveCoaches(
  coachProfiles?: MantraProfile[],
  coachProfile?: MantraProfile | null
): Array<MantraProfile | null> {
  if (coachProfiles && coachProfiles.length > 0) return coachProfiles;
  if (coachProfile) return [coachProfile];
  return [null];
}

function getTahunAjaranSemesterLine(schoolProfile: SchoolProfile): string | null {
  const parts: string[] = [];
  if (schoolProfile.tahun_ajaran) parts.push(`Tahun Ajaran ${schoolProfile.tahun_ajaran}`);
  if (schoolProfile.semester) parts.push(`Semester ${schoolProfile.semester}`);
  return parts.length > 0 ? parts.join(' — ') : null;
}

let cachedMeasureCanvasCtx: CanvasRenderingContext2D | null | undefined;
const MM_TO_PX = 96 / 25.4;

function getMeasureContext(): CanvasRenderingContext2D | null {
  if (cachedMeasureCanvasCtx !== undefined) return cachedMeasureCanvasCtx;
  if (typeof document === 'undefined') {
    cachedMeasureCanvasCtx = null;
    return null;
  }
  const canvas = document.createElement('canvas');
  cachedMeasureCanvasCtx = canvas.getContext('2d');
  return cachedMeasureCanvasCtx;
}

/**
 * Menghitung ukuran font (pt) agar nama siswa selalu muat 1 baris di dalam lebar kolom
 * sehingga tinggi setiap baris daftar hadir siswa seragam.
 */
function getFittedStudentNameFontSizePt(
  name: string,
  maxWidthMm: number,
  basePt: number,
  minPt = 5
): number {
  const text = (name || '').trim();
  if (!text) return basePt;

  const maxWidthPx = Math.max(20, maxWidthMm * MM_TO_PX);
  const ctx = getMeasureContext();

  if (ctx) {
    let fontPt = basePt;
    while (fontPt > minPt) {
      const fontPx = fontPt * (96 / 72);
      ctx.font = `${fontPx}px "Times New Roman", Times, Georgia, serif`;
      // Tambahkan buffer ~3% untuk variasi metrik font lintas browser/print driver
      if (ctx.measureText(text).width * 1.03 <= maxWidthPx) {
        return Number(fontPt.toFixed(2));
      }
      fontPt = Math.max(minPt, fontPt - 0.25);
    }
    return minPt;
  }

  // Fallback jika canvas tidak tersedia
  const estCharWidthPx = basePt * (96 / 72) * 0.52;
  const estTotalPx = text.length * estCharWidthPx;
  if (estTotalPx <= maxWidthPx) return basePt;
  return Math.max(minPt, Number(((basePt * maxWidthPx) / estTotalPx).toFixed(2)));
}

function getStudentMatrixColumnWidths(meetingCount: number) {
  const isManyMeetings = meetingCount >= 6;
  const noColW = isManyMeetings ? 8 : 9;
  const kelasColW = isManyMeetings ? 11 : 14;
  const recapColW = isManyMeetings ? 6.5 : 7.5;
  const minNameW = 46;
  const maxMeetingArea = 182 - noColW - kelasColW - recapColW * 4 - minNameW;
  const capMeetingW = isManyMeetings ? 11.3 : 18;
  const meetingColW =
    meetingCount > 0
      ? Math.min(capMeetingW, Math.floor((maxMeetingArea / meetingCount) * 10) / 10)
      : capMeetingW;
  const nameColW = Math.max(
    minNameW,
    Number((182 - noColW - kelasColW - recapColW * 4 - meetingColW * meetingCount).toFixed(1))
  );
  return { isManyMeetings, noColW, nameColW, kelasColW, meetingColW, recapColW };
}

function OfficialSignatureFooter({
  schoolProfile,
  headmasterProfile,
  coachProfile,
  coachProfiles,
  fallbackCoachLabel = 'Pelatih Ekstrakurikuler',
  overrideSingleCoachLabel,
  coachRoleTitle = 'Pembina',
  bulanTahun,
  showTtdPng = true,
  compactMargin = false,
  stackedHeadmasterWhenMultiCoach = false,
}: SignatureBlockProps) {
  const kota = schoolProfile.kota_kecamatan || 'Kota';
  const tanggalAkhir = getEndOfMonthIndonesianDate(bulanTahun);
  const headmasterTtd = showTtdPng ? headmasterProfile?.ttd_url || null : null;
  const effectiveCoaches = resolveEffectiveCoaches(coachProfiles, coachProfile);

  if (effectiveCoaches.length <= 1) {
    const singleCoach = effectiveCoaches[0];
    const coachTtd = showTtdPng ? singleCoach?.ttd_url || null : null;
    return (
      <div
        className={`${compactMargin ? 'mt-7' : 'mt-10'} grid grid-cols-2 gap-8 text-[12pt] leading-snug text-black`}
        style={{ pageBreakInside: 'avoid', breakInside: 'avoid' }}
      >
        <div className="text-center">
          <div>Mengetahui,</div>
          <div>Kepala Sekolah</div>
          <div className="mx-auto my-1 flex h-20 w-44 items-center justify-center">
            {headmasterTtd ? (
              <img
                src={headmasterTtd}
                alt="Tanda tangan Kepala Sekolah"
                referrerPolicy="no-referrer"
                className="ttd-multiply max-h-20 max-w-full object-contain"
              />
            ) : null}
          </div>
          <div className="font-bold">{schoolProfile.nama_kepala_sekolah || '-'}</div>
          <div className="tabular-nums">NIP {schoolProfile.nip_kepala_sekolah || '-'}</div>
        </div>

        <div className="text-center">
          <div>
            {kota}, {tanggalAkhir}
          </div>
          <div>{overrideSingleCoachLabel || singleCoach?.jabatan || fallbackCoachLabel}</div>
          <div className="mx-auto my-1 flex h-20 w-44 items-center justify-center">
            {coachTtd ? (
              <img
                src={coachTtd}
                alt="Tanda tangan Pembina"
                referrerPolicy="no-referrer"
                className="ttd-multiply max-h-20 max-w-full object-contain"
              />
            ) : null}
          </div>
          <div className="font-bold">{singleCoach?.nama || '-'}</div>
        </div>
      </div>
    );
  }

  if (effectiveCoaches.length === 2) {
    if (stackedHeadmasterWhenMultiCoach) {
      return (
        <div
          className={`${compactMargin ? 'mt-6' : 'mt-9'} text-[11.5pt] leading-snug text-black`}
          style={{ pageBreakInside: 'avoid', breakInside: 'avoid' }}
        >
          <div className="mb-1 text-center">
            {kota}, {tanggalAkhir}
          </div>

          <div className="grid grid-cols-2 gap-8">
            {effectiveCoaches.map((coach, idx) => {
              const coachTtd = showTtdPng ? coach?.ttd_url || null : null;
              return (
                <div key={coach?.id || idx} className="text-center">
                  <div>{coachRoleTitle} {idx + 1}</div>
                  <div className="mx-auto my-1 flex h-20 w-44 items-center justify-center">
                    {coachTtd ? (
                      <img
                        src={coachTtd}
                        alt={`Tanda tangan ${coachRoleTitle} ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        className="ttd-multiply max-h-20 max-w-full object-contain"
                      />
                    ) : null}
                  </div>
                  <div className="font-bold">{coach?.nama || '-'}</div>
                </div>
              );
            })}
          </div>

          <div className="mx-auto mt-6 max-w-xs text-center">
            <div>Mengetahui,</div>
            <div>Kepala Sekolah</div>
            <div className="mx-auto my-1 flex h-20 w-44 items-center justify-center">
              {headmasterTtd ? (
                <img
                  src={headmasterTtd}
                  alt="Tanda tangan Kepala Sekolah"
                  referrerPolicy="no-referrer"
                  className="ttd-multiply max-h-20 max-w-full object-contain"
                />
              ) : null}
            </div>
            <div className="font-bold">{schoolProfile.nama_kepala_sekolah || '-'}</div>
            <div className="tabular-nums">NIP {schoolProfile.nip_kepala_sekolah || '-'}</div>
          </div>
        </div>
      );
    }

    return (
      <div
        className={`${compactMargin ? 'mt-7' : 'mt-9'} grid grid-cols-3 gap-4 text-[11.5pt] leading-snug text-black`}
        style={{ pageBreakInside: 'avoid', breakInside: 'avoid' }}
      >
        <div className="text-center">
          <div>Mengetahui,</div>
          <div>Kepala Sekolah</div>
          <div className="mx-auto my-1 flex h-20 w-40 items-center justify-center">
            {headmasterTtd ? (
              <img
                src={headmasterTtd}
                alt="Tanda tangan Kepala Sekolah"
                referrerPolicy="no-referrer"
                className="ttd-multiply max-h-20 max-w-full object-contain"
              />
            ) : null}
          </div>
          <div className="font-bold">{schoolProfile.nama_kepala_sekolah || '-'}</div>
          <div className="tabular-nums">NIP {schoolProfile.nip_kepala_sekolah || '-'}</div>
        </div>

        {effectiveCoaches.map((coach, idx) => {
          const coachTtd = showTtdPng ? coach?.ttd_url || null : null;
          return (
            <div key={coach?.id || idx} className="text-center">
              <div>{idx === effectiveCoaches.length - 1 ? `${kota}, ${tanggalAkhir}` : '\u00A0'}</div>
              <div>{coachRoleTitle} {idx + 1}</div>
              <div className="mx-auto my-1 flex h-20 w-40 items-center justify-center">
                {coachTtd ? (
                  <img
                    src={coachTtd}
                    alt={`Tanda tangan ${coachRoleTitle} ${idx + 1}`}
                    referrerPolicy="no-referrer"
                    className="ttd-multiply max-h-20 max-w-full object-contain"
                  />
                ) : null}
              </div>
              <div className="font-bold">{coach?.nama || '-'}</div>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div
      className={`${compactMargin ? 'mt-5' : 'mt-7'} space-y-5 text-[11pt] leading-snug text-black`}
      style={{ pageBreakInside: 'avoid', breakInside: 'avoid' }}
    >
      {stackedHeadmasterWhenMultiCoach && (
        <div className="text-center text-[11.5pt]">
          {kota}, {tanggalAkhir}
        </div>
      )}

      <div
        className={`grid gap-4 ${
          effectiveCoaches.length >= 4 ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'
        }`}
      >
        {effectiveCoaches.map((coach, idx) => {
          const coachTtd = showTtdPng ? coach?.ttd_url || null : null;
          const isTopRight =
            !stackedHeadmasterWhenMultiCoach &&
            idx === Math.min(effectiveCoaches.length, effectiveCoaches.length >= 4 ? 4 : 3) - 1;
          return (
            <div key={coach?.id || idx} className="text-center">
              {!stackedHeadmasterWhenMultiCoach && (
                <div>{isTopRight ? `${kota}, ${tanggalAkhir}` : '\u00A0'}</div>
              )}
              <div>{coachRoleTitle} {idx + 1}</div>
              <div className="mx-auto my-1 flex h-16 w-36 items-center justify-center">
                {coachTtd ? (
                  <img
                    src={coachTtd}
                    alt={`Tanda tangan ${coachRoleTitle} ${idx + 1}`}
                    referrerPolicy="no-referrer"
                    className="ttd-multiply max-h-16 max-w-full object-contain"
                  />
                ) : null}
              </div>
              <div className="font-bold">{coach?.nama || '-'}</div>
            </div>
          );
        })}
      </div>

      <div className="mx-auto max-w-xs text-center">
        <div>Mengetahui,</div>
        <div>Kepala Sekolah</div>
        <div className="mx-auto my-1 flex h-16 w-40 items-center justify-center">
          {headmasterTtd ? (
            <img
              src={headmasterTtd}
              alt="Tanda tangan Kepala Sekolah"
              referrerPolicy="no-referrer"
              className="ttd-multiply max-h-16 max-w-full object-contain"
            />
          ) : null}
        </div>
        <div className="font-bold">{schoolProfile.nama_kepala_sekolah || '-'}</div>
        <div className="tabular-nums">NIP {schoolProfile.nip_kepala_sekolah || '-'}</div>
      </div>
    </div>
  );
}

// ============================================================================
// A. CETAK DAFTAR HADIR PEMBINA / PELATIH
// ============================================================================
interface CoachAttendancePrintDocProps {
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
  showTtdPng?: boolean;
}

export function CoachAttendancePrintDoc({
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
  showTtdPng = true,
}: CoachAttendancePrintDocProps) {
  const monthLabel = getMonthYearLabel(bulanTahun);
  const periodeLine = getTahunAjaranSemesterLine(schoolProfile);
  const activeKelas = kelasLabel?.trim() || ekstra.kelas;
  const holidayByDate: Record<string, SchoolHoliday> = {};
  holidays.forEach((h) => {
    holidayByDate[h.tanggal] = h;
  });
  const activeHolidays = meetings
    .map((m) => ({ meeting: m, holiday: holidayByDate[m.isoDate] }))
    .filter((item): item is { meeting: MeetingDate; holiday: SchoolHoliday } => Boolean(item.holiday));

  const effectiveCoaches = resolveEffectiveCoaches(coachProfiles, coachProfile);
  const coachRoleTitle = getCoachRoleTitle(ekstra.jenis, ekstra.nama_ekstra);
  const singleCoachLabel = `${coachRoleTitle} ${ekstra.nama_ekstra}`;
  const hasMultipleCoaches = effectiveCoaches.length > 1;
  const isManyMeetings = meetings.length >= 6;

  return (
    <div className="a4-document">
      <div className="mb-6 text-center leading-snug tracking-wide">
        <div className="text-[13pt] font-bold uppercase">
          DAFTAR HADIR {coachRoleTitle.toUpperCase()}
        </div>
        <div className="text-[13pt] font-bold uppercase">
          {ekstra.jenis === 'program_khusus' ? 'PROGRAM KHUSUS' : 'EKSTRAKULIKULER'}{' '}
          {ekstra.nama_ekstra} KELAS {activeKelas}
        </div>
        <div className="text-[13pt] font-bold uppercase">{schoolProfile.nama_sekolah}</div>
        {periodeLine && (
          <div className="mt-0.5 text-[10.5pt] font-bold">{periodeLine}</div>
        )}
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[11pt]">
        <div>
          Bulan : <span className="font-bold">{monthLabel}</span>
        </div>
        {ekstra.jam_pelaksanaan && (
          <div>
            Jam : <span className="font-bold tabular-nums">{ekstra.jam_pelaksanaan}</span>
          </div>
        )}
        <div>
          Jadwal :{' '}
          <span className="font-bold">
            Setiap {formatScheduleDaysLabel(ekstra)}
            {ekstra.target_pertemuan_bulan ? ` (${ekstra.target_pertemuan_bulan}x/bln)` : ''}
          </span>
        </div>
      </div>

      <table className={`a4-table ${isManyMeetings ? 'text-[9.5pt]' : 'text-[10.5pt]'}`}>
        <thead>
          <tr>
            <th rowSpan={2} className={`${isManyMeetings ? 'w-8' : 'w-10'} text-center font-bold`}>
              NO
            </th>
            <th
              rowSpan={2}
              className={`${isManyMeetings ? 'min-w-[140px]' : 'min-w-[180px]'} text-center font-bold`}
            >
              NAMA
            </th>
            <th colSpan={Math.max(1, meetings.length)} className="text-center font-bold">
              Tanggal
            </th>
          </tr>
          <tr>
            {meetings.map((m) => {
              const holiday = holidayByDate[m.isoDate];
              return (
                <th
                  key={m.isoDate}
                  style={
                    holiday
                      ? { backgroundColor: '#FEE2E2', color: '#991B1B', WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }
                      : undefined
                  }
                  className={`${
                    isManyMeetings
                      ? 'w-[54px] px-0.5 text-[8pt] leading-tight'
                      : 'w-24 text-[9.5pt]'
                  } text-center font-bold tabular-nums`}
                >
                  {isManyMeetings ? (
                    <>
                      <div>{m.displayDate.slice(0, 5)}</div>
                      <div>{m.displayDate.slice(6)}</div>
                    </>
                  ) : (
                    m.displayDate
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {effectiveCoaches.map((coach, coachIdx) => {
            const coachUserId = coach?.user_id;
            const roleSubtitle = hasMultipleCoaches
              ? `${coachRoleTitle} ${coachIdx + 1}`
              : singleCoachLabel;

            return (
              <tr key={coach?.id || coachIdx}>
                <td className="h-24 text-center tabular-nums">{coachIdx + 1}</td>
                <td className="px-3">
                  <div className="font-bold">{coach?.nama || '-'}</div>
                  <div className="text-[9.5pt]">{roleSubtitle}</div>
                </td>
                {meetings.map((m) => {
                  const holiday = holidayByDate[m.isoDate];
                  if (holiday) {
                    if (coachIdx !== 0) return null;
                    return (
                      <td
                        key={m.isoDate}
                        rowSpan={effectiveCoaches.length}
                        style={{
                          backgroundColor: '#FEF2F2',
                          color: '#991B1B',
                          WebkitPrintColorAdjust: 'exact',
                          printColorAdjust: 'exact',
                        }}
                        className="h-24 px-1.5 text-center align-middle"
                      >
                        <div className="text-[8.5pt] font-bold uppercase tracking-wide">LIBUR</div>
                        <div className="mt-0.5 text-[7.5pt] leading-tight">{holiday.keterangan}</div>
                      </td>
                    );
                  }
                  const rec =
                    (coachUserId && attendanceByCoachAndDate?.[`${coachUserId}__${m.isoDate}`]) ||
                    (!hasMultipleCoaches ? attendanceMap[m.isoDate] : undefined);
                  const isPresent = Boolean(rec?.status_hadir);
                  return (
                    <td key={m.isoDate} className="h-24 text-center align-middle">
                      {isPresent ? (
                        showTtdPng && coach?.ttd_url ? (
                          <div className="flex flex-col items-center justify-center">
                            <img
                              src={coach.ttd_url}
                              alt={`TTD Hadir ${coach.nama}`}
                              referrerPolicy="no-referrer"
                              className={`ttd-multiply object-contain ${
                                isManyMeetings ? 'max-h-10 max-w-[48px]' : 'max-h-12 max-w-[78px]'
                              }`}
                            />
                          </div>
                        ) : !showTtdPng ? (
                          <span className="inline-block h-12" aria-label="Ruang tanda tangan manual" />
                        ) : (
                          <span className="text-[10pt] font-bold">Hadir</span>
                        )
                      ) : (
                        <span className="text-[9.5pt] text-neutral-400">-</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>

      {activeHolidays.length > 0 && (
        <div className="mt-3 text-[9.5pt] text-[#991B1B]">
          <strong>Tanggal Merah / Libur:</strong>{' '}
          {activeHolidays.map((item) => `${item.meeting.displayDate} (${item.holiday.keterangan})`).join(', ')}.
        </div>
      )}

      <OfficialSignatureFooter
        schoolProfile={schoolProfile}
        headmasterProfile={headmasterProfile}
        coachProfile={coachProfile}
        coachProfiles={coachProfiles}
        fallbackCoachLabel={singleCoachLabel}
        overrideSingleCoachLabel={singleCoachLabel}
        coachRoleTitle={coachRoleTitle}
        bulanTahun={bulanTahun}
        showTtdPng={showTtdPng}
        stackedHeadmasterWhenMultiCoach
      />
    </div>
  );
}

// ============================================================================
// B. CETAK DAFTAR HADIR SISWA
// ============================================================================
interface StudentAttendancePrintDocProps {
  schoolProfile: SchoolProfile;
  ekstra: Extracurricular;
  kelasLabel?: string;
  bulanTahun: string;
  meetings: MeetingDate[];
  holidays?: SchoolHoliday[];
  students: Student[];
  attendanceLookup: Record<string, StudentAttendance>; // key: `${siswa_id}__${tanggal}`
  coachProfile?: MantraProfile | null;
  coachProfiles?: MantraProfile[];
  headmasterProfile?: MantraProfile | null;
  showTtdPng?: boolean;
  onPageCountChange?: (count: number) => void;
}

interface StudentPageSlice {
  startIndex: number;
  students: Student[];
  showFooter: boolean;
}

interface StudentPaginationMetrics {
  pageInnerHeight: number;
  firstPageTopH: number;
  contPageTopH: number;
  theadH: number;
  footerH: number;
}

function packStudentPages(
  students: Student[],
  rowHeights: number[],
  metrics: StudentPaginationMetrics
): StudentPageSlice[] {
  if (students.length === 0) {
    return [{ startIndex: 0, students: [], showFooter: true }];
  }

  const { pageInnerHeight, firstPageTopH, contPageTopH, theadH, footerH } = metrics;
  const firstAvail = Math.max(220, pageInnerHeight - firstPageTopH - theadH);
  const contAvail = Math.max(260, pageInnerHeight - contPageTopH - theadH);

  interface DraftPage {
    startIndex: number;
    endIndex: number; // exclusive
    usedH: number;
  }

  const drafts: DraftPage[] = [];
  let cursor = 0;

  while (cursor < students.length) {
    const pageIdx = drafts.length;
    const avail = pageIdx === 0 ? firstAvail : contAvail;
    const startIndex = cursor;
    let usedH = 0;

    while (cursor < students.length) {
      const h = rowHeights[cursor] ?? 28;
      if (cursor > startIndex && usedH + h > avail) {
        break;
      }
      usedH += h;
      cursor++;
    }

    drafts.push({ startIndex, endIndex: cursor, usedH });
  }

  const pages: StudentPageSlice[] = drafts.map((d) => ({
    startIndex: d.startIndex,
    students: students.slice(d.startIndex, d.endIndex),
    showFooter: false,
  }));

  const lastDraft = drafts[drafts.length - 1];
  const lastAvail = drafts.length === 1 ? firstAvail : contAvail;

  if (lastDraft.usedH + footerH <= lastAvail) {
    pages[pages.length - 1].showFooter = true;
    return pages;
  }

  // Footer tidak muat di halaman terakhir: pindahkan 2-3 baris terakhir ke lembar A4 baru
  // agar kolom tabel tetap mengikuti dan tanda tangan tidak berdiri sendiri tanpa baris tabel.
  const lastSlice = pages[pages.length - 1];
  if (lastSlice.students.length > 1) {
    const minCarry = Math.min(3, lastSlice.students.length - 1);
    let carryCount = 0;
    let carryH = 0;

    while (lastSlice.students.length - carryCount > 1) {
      const nextIdx = lastDraft.endIndex - 1 - carryCount;
      const nextRowH = rowHeights[nextIdx] ?? 28;
      if (carryCount >= minCarry && lastDraft.usedH - carryH <= lastAvail) {
        break;
      }
      if (carryCount > 0 && carryH + nextRowH + footerH > contAvail) {
        break;
      }
      carryH += nextRowH;
      carryCount++;
    }

    if (carryCount > 0) {
      const splitAt = lastDraft.endIndex - carryCount;
      const prevStudents = students.slice(lastDraft.startIndex, splitAt);
      const nextStudents = students.slice(splitAt, lastDraft.endIndex);
      pages[pages.length - 1] = {
        startIndex: lastDraft.startIndex,
        students: prevStudents,
        showFooter: false,
      };
      pages.push({
        startIndex: splitAt,
        students: nextStudents,
        showFooter: true,
      });
      return pages;
    }
  }

  // Fallback jika 1 baris sangat tinggi: buat halaman penutup khusus footer
  pages.push({
    startIndex: students.length,
    students: [],
    showFooter: true,
  });
  return pages;
}

function estimateStudentPages(
  students: Student[],
  hasPeriodeLine: boolean,
  hasJamPelaksanaan: boolean,
  hasActiveHolidays: boolean,
  coachCount = 1,
  isManyMeetings = false
): StudentPageSlice[] {
  const uniformRowH = isManyMeetings ? 24 : 26;
  const rowHeights = students.map(() => uniformRowH);

  const firstPageTopH =
    (hasPeriodeLine ? 124 : 104) + (hasJamPelaksanaan ? 32 : 30);
  const baseFooterH = hasActiveHolidays ? 260 : 230;
  const footerH = coachCount > 1 ? baseFooterH + 140 : baseFooterH;

  return packStudentPages(students, rowHeights, {
    pageInnerHeight: 1008,
    firstPageTopH,
    contPageTopH: 30,
    theadH: 64,
    footerH,
  });
}

function pagesSignatureKey(pages: StudentPageSlice[]): string {
  return pages
    .map((p) => `${p.startIndex}:${p.students.length}:${p.showFooter ? 1 : 0}`)
    .join('|');
}

function getAttendanceNoteText(
  status: AttendanceStatus | undefined,
  holiday?: SchoolHoliday
): string {
  if (holiday) return holiday.keterangan || 'Hari Libur';
  if (status === AttendanceStatus.HADIR) return 'Hadir';
  if (status === AttendanceStatus.IZIN) return 'Izin';
  if (status === AttendanceStatus.SAKIT) return 'Sakit';
  if (status === AttendanceStatus.ALPA) return 'Alpa';
  return '';
}

interface ProgramKhususMeetingPrintSheetsProps {
  meetingKey: string;
  meeting: MeetingDate;
  meetingClassLabel: string;
  holiday?: SchoolHoliday;
  isLastMeeting: boolean;
  schoolProfile: SchoolProfile;
  ekstra: Extracurricular;
  bulanTahun: string;
  monthLabel: string;
  periodeLine: string | null;
  displayStudents: Student[];
  attendanceLookup: Record<string, StudentAttendance>;
  coachProfile?: MantraProfile | null;
  coachProfiles?: MantraProfile[];
  headmasterProfile?: MantraProfile | null;
  showTtdPng: boolean;
  onMeetingPageCount?: (meetingKey: string, count: number) => void;
}

function ProgramKhususMeetingPrintSheets({
  meetingKey,
  meeting,
  meetingClassLabel,
  holiday,
  isLastMeeting,
  schoolProfile,
  ekstra,
  bulanTahun,
  monthLabel,
  periodeLine,
  displayStudents,
  attendanceLookup,
  coachProfile,
  coachProfiles,
  headmasterProfile,
  showTtdPng,
  onMeetingPageCount,
}: ProgramKhususMeetingPrintSheetsProps) {
  const effectiveCoaches = resolveEffectiveCoaches(coachProfiles, coachProfile);
  const layoutSignature = [
    meetingKey,
    meetingClassLabel,
    displayStudents.map((s) => `${s.id}:${s.nama.length}`).join(','),
    holiday?.tanggal ?? '',
    String(effectiveCoaches.length),
    showTtdPng ? '1' : '0',
    ekstra.jam_pelaksanaan ?? '',
  ].join('__');

  const estimatedPages = useMemo(() => {
    const rowHeights = displayStudents.map(() => 28);
    const firstPageTopH = (periodeLine ? 124 : 104) + (ekstra.jam_pelaksanaan ? 32 : 30);
    const baseFooterH = 225;
    const footerH = effectiveCoaches.length > 1 ? baseFooterH + 145 : baseFooterH;
    return packStudentPages(displayStudents, rowHeights, {
      pageInnerHeight: 990,
      firstPageTopH,
      contPageTopH: 34,
      theadH: 40,
      footerH,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutSignature]);

  const [measured, setMeasured] = useState<{
    signature: string;
    pages: StudentPageSlice[];
  } | null>(null);

  const pages = measured?.signature === layoutSignature ? measured.pages : estimatedPages;
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const root = wrapperRef.current;
    if (!root || root.offsetWidth === 0 || displayStudents.length === 0) return;

    const firstSheet = root.querySelector<HTMLElement>('[data-a4-sheet="0"]');
    if (!firstSheet || firstSheet.clientWidth === 0) return;

    const computed = window.getComputedStyle(firstSheet);
    const padTop = parseFloat(computed.paddingTop) || 45;
    const padBottom = parseFloat(computed.paddingBottom) || 53;
    const fullA4HeightPx = (firstSheet.clientWidth * 297) / 210;
    const pageInnerHeight = Math.max(700, fullA4HeightPx - padTop - padBottom - 26);

    const firstTopEl = firstSheet.querySelector<HTMLElement>('[data-a4-first-top]');
    const contTopEl = root.querySelector<HTMLElement>('[data-a4-cont-top]');
    const theadEl = firstSheet.querySelector<HTMLElement>('[data-a4-thead]');
    const footerEl = root.querySelector<HTMLElement>('[data-a4-footer]');

    const firstPageTopH = firstTopEl ? firstTopEl.offsetHeight + 12 : 148;
    const contPageTopH = contTopEl ? contTopEl.offsetHeight + 8 : 34;
    const theadH = theadEl ? theadEl.offsetHeight : 40;
    const footerH = footerEl ? footerEl.offsetHeight + 24 : 240;

    const rowHeights: number[] = [];
    let allMeasured = true;
    for (let i = 0; i < displayStudents.length; i++) {
      const rowEl = root.querySelector<HTMLElement>(`[data-student-row="${i}"]`);
      if (!rowEl) {
        allMeasured = false;
        break;
      }
      rowHeights.push(rowEl.offsetHeight || 28);
    }
    if (!allMeasured) return;

    const refined = packStudentPages(displayStudents, rowHeights, {
      pageInnerHeight,
      firstPageTopH,
      contPageTopH,
      theadH,
      footerH,
    });

    if (pagesSignatureKey(refined) !== pagesSignatureKey(pages)) {
      setMeasured({ signature: layoutSignature, pages: refined });
    }
  }, [layoutSignature, pages, displayStudents]);

  useEffect(() => {
    onMeetingPageCount?.(meetingKey, pages.length);
  }, [meetingKey, pages.length, onMeetingPageCount]);

  const renderTableHead = () => (
    <thead data-a4-thead="true">
      <tr>
        <th className="text-center font-bold">NO</th>
        <th className="text-center font-bold">NAMA SISWA</th>
        <th className="text-center font-bold">KELAS</th>
        <th className="text-center font-bold">KEHADIRAN (H/I/S/A)</th>
        <th className="text-center font-bold">KET</th>
      </tr>
    </thead>
  );

  return (
    <div ref={wrapperRef} className="flow-root">
      {pages.map((page, pageIdx) => {
        const isFirstPage = pageIdx === 0;
        const isLastPageOfMeeting = pageIdx === pages.length - 1;
        const shouldBreakAfter = !isLastPageOfMeeting || !isLastMeeting;

        return (
          <div
            key={`${meetingKey}-page-${pageIdx}`}
            data-a4-sheet={pageIdx}
            className={`a4-document ${shouldBreakAfter ? 'a4-page-break' : ''}`}
          >
            {isFirstPage ? (
              <div data-a4-first-top="true">
                <div className="mb-4 text-center leading-snug tracking-wide">
                  <div className="text-[13pt] font-bold uppercase">DAFTAR HADIR SISWA</div>
                  <div className="text-[13pt] font-bold uppercase">
                    PROGRAM KHUSUS {ekstra.nama_ekstra} KELAS {meetingClassLabel}
                  </div>
                  <div className="text-[13pt] font-bold uppercase">{schoolProfile.nama_sekolah}</div>
                  {periodeLine && (
                    <div className="mt-0.5 text-[10.5pt] font-bold">{periodeLine}</div>
                  )}
                </div>

                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[10.5pt]">
                  <div>
                    Pertemuan Ke :{' '}
                    <span className="font-bold">
                      P{meeting.pertemuanKe} ({meeting.fullDayLabel})
                    </span>
                    {holiday && (
                      <span className="ml-2 text-xs font-bold text-[#DC2626]">
                        (Hari Libur: {holiday.keterangan})
                      </span>
                    )}
                  </div>
                  {ekstra.jam_pelaksanaan && (
                    <div>
                      Jam : <span className="font-bold tabular-nums">{ekstra.jam_pelaksanaan}</span>
                    </div>
                  )}
                  <div>
                    Bulan : <span className="font-bold">{monthLabel}</span>
                  </div>
                </div>
              </div>
            ) : (
              <div
                data-a4-cont-top="true"
                className="mb-2 flex items-center justify-between border-b border-black/30 pb-1 text-[9.5pt]"
              >
                <div className="font-bold uppercase">
                  DAFTAR HADIR SISWA — {ekstra.nama_ekstra} KELAS {meetingClassLabel} (P
                  {meeting.pertemuanKe} · {meeting.displayDate})
                </div>
                <div className="font-bold tabular-nums">
                  Halaman {pageIdx + 1} / {pages.length}
                </div>
              </div>
            )}

            {(page.students.length > 0 || displayStudents.length === 0) && (
              <table className="a4-table a4-table-student table-fixed text-[10pt]">
                <colgroup>
                  <col style={{ width: '12mm' }} />
                  <col style={{ width: '78mm' }} />
                  <col style={{ width: '22mm' }} />
                  <col style={{ width: '34mm' }} />
                  <col style={{ width: '36mm' }} />
                </colgroup>
                {renderTableHead()}
                <tbody>
                  {page.students.map((student, localIdx) => {
                    const globalIdx = page.startIndex + localIdx;
                    const att = attendanceLookup[`${student.id}__${meeting.isoDate}`];
                    const statusText = holiday ? 'LIBUR' : att?.status ?? '-';
                    const noteText = getAttendanceNoteText(att?.status, holiday);
                    const fittedNamePt = getFittedStudentNameFontSizePt(student.nama, 73.5, 10, 5.5);
                    return (
                      <tr key={student.id} data-student-row={globalIdx} className="h-[28px]">
                        <td className="text-center font-medium tabular-nums">{globalIdx + 1}</td>
                        <td className="overflow-hidden font-medium">
                          <span
                            className="block whitespace-nowrap px-0.5 leading-tight"
                            style={{ fontSize: `${fittedNamePt}pt` }}
                          >
                            {student.nama}
                          </span>
                        </td>
                        <td className="text-center tabular-nums">{student.kelas}</td>
                        <td className="text-center font-bold tracking-wider tabular-nums">
                          {statusText}
                        </td>
                        <td className="text-center text-[9.5pt]">{noteText}</td>
                      </tr>
                    );
                  })}
                  {displayStudents.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-6 py-10 text-center text-sm italic">
                        Belum ada siswa terdaftar dalam kelas pertemuan ini.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            )}

            {!isLastPageOfMeeting && pages.length > 1 && (
              <div className="mt-2 flex items-center justify-between text-[8.5pt] italic text-neutral-700">
                <span>Bersambung ke halaman {pageIdx + 2}...</span>
                <span className="tabular-nums">
                  Halaman {pageIdx + 1} / {pages.length}
                </span>
              </div>
            )}

            {page.showFooter && (
              <div data-a4-footer="true" className="mt-6">
                <OfficialSignatureFooter
                  schoolProfile={schoolProfile}
                  headmasterProfile={headmasterProfile}
                  coachProfile={coachProfile}
                  coachProfiles={coachProfiles}
                  fallbackCoachLabel={`Pembina ${ekstra.nama_ekstra}`}
                  overrideSingleCoachLabel={`Pembina ${ekstra.nama_ekstra}`}
                  coachRoleTitle="Pembina"
                  bulanTahun={bulanTahun}
                  showTtdPng={showTtdPng}
                  stackedHeadmasterWhenMultiCoach
                />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function StudentAttendancePrintDoc({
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
  showTtdPng = true,
  onPageCountChange,
}: StudentAttendancePrintDocProps) {
  const monthLabel = getMonthYearLabel(bulanTahun);
  const periodeLine = getTahunAjaranSemesterLine(schoolProfile);
  const activeKelas = kelasLabel?.trim() || ekstra.kelas;
  const effectiveCoaches = resolveEffectiveCoaches(coachProfiles, coachProfile);
  const holidayByDate: Record<string, SchoolHoliday> = {};
  holidays.forEach((h) => {
    holidayByDate[h.tanggal] = h;
  });
  const activeHolidays = meetings
    .map((m) => ({ meeting: m, holiday: holidayByDate[m.isoDate] }))
    .filter((item): item is { meeting: MeetingDate; holiday: SchoolHoliday } => Boolean(item.holiday));

  const layoutSignature = [
    ekstra.id,
    activeKelas,
    bulanTahun,
    students.map((s) => `${s.id}:${s.nama.length}`).join(','),
    meetings.map((m) => m.isoDate).join(','),
    activeHolidays.map((h) => h.holiday.tanggal).join(','),
    String(effectiveCoaches.length),
    showTtdPng ? '1' : '0',
  ].join('__');

  const estimatedPages = useMemo(
    () =>
      estimateStudentPages(
        students,
        Boolean(periodeLine),
        Boolean(ekstra.jam_pelaksanaan),
        activeHolidays.length > 0,
        effectiveCoaches.length,
        meetings.length >= 6
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [layoutSignature]
  );

  const [measured, setMeasured] = useState<{
    signature: string;
    pages: StudentPageSlice[];
  } | null>(null);

  const pages = measured?.signature === layoutSignature ? measured.pages : estimatedPages;
  const containerRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (ekstra.jenis === 'program_khusus') return;
    const root = containerRef.current;
    if (!root || root.offsetWidth === 0 || students.length === 0) return;

    const firstSheet = root.querySelector<HTMLElement>('[data-a4-sheet="0"]');
    if (!firstSheet || firstSheet.clientWidth === 0) return;

    const computed = window.getComputedStyle(firstSheet);
    const padTop = parseFloat(computed.paddingTop) || 45;
    const padBottom = parseFloat(computed.paddingBottom) || 53;
    const fullA4HeightPx = (firstSheet.clientWidth * 297) / 210;
    const pageInnerHeight = Math.max(700, fullA4HeightPx - padTop - padBottom - 6);

    const firstTopEl = firstSheet.querySelector<HTMLElement>('[data-a4-first-top]');
    const contTopEl = root.querySelector<HTMLElement>('[data-a4-cont-top]');
    const theadEl = firstSheet.querySelector<HTMLElement>('[data-a4-thead]');
    const footerEl = root.querySelector<HTMLElement>('[data-a4-footer]');

    const firstPageTopH = firstTopEl ? firstTopEl.offsetHeight + 12 : 148;
    const contPageTopH = contTopEl ? contTopEl.offsetHeight + 8 : 30;
    const theadH = theadEl ? theadEl.offsetHeight : 64;
    const footerH = footerEl ? footerEl.offsetHeight + 12 : 240;

    const rowHeights: number[] = [];
    let allMeasured = true;
    for (let i = 0; i < students.length; i++) {
      const rowEl = root.querySelector<HTMLElement>(`[data-student-row="${i}"]`);
      if (!rowEl) {
        allMeasured = false;
        break;
      }
      rowHeights.push(rowEl.offsetHeight || 28);
    }

    if (!allMeasured) return;

    const refined = packStudentPages(students, rowHeights, {
      pageInnerHeight,
      firstPageTopH,
      contPageTopH,
      theadH,
      footerH,
    });

    if (pagesSignatureKey(refined) !== pagesSignatureKey(pages)) {
      setMeasured({ signature: layoutSignature, pages: refined });
    }
  }, [layoutSignature, pages, students]);

  const [progPageCounts, setProgPageCounts] = useState<Record<string, number>>({});
  const handleMeetingPageCount = useMemo(
    () => (meetingKey: string, count: number) => {
      setProgPageCounts((prev) => (prev[meetingKey] === count ? prev : { ...prev, [meetingKey]: count }));
    },
    []
  );

  useEffect(() => {
    if (ekstra.jenis === 'program_khusus') {
      const total = meetings.reduce((sum, m) => {
        const key = `${ekstra.id}-${m.pertemuanKe}-${m.isoDate}`;
        return sum + (progPageCounts[key] ?? 1);
      }, 0);
      onPageCountChange?.(Math.max(1, total));
    } else {
      onPageCountChange?.(pages.length);
    }
  }, [ekstra.jenis, ekstra.id, meetings, progPageCounts, pages.length, onPageCountChange]);

  const studentTotals = useMemo(() => {
    return students.map((student) => {
      let countH = 0;
      let countI = 0;
      let countS = 0;
      let countA = 0;
      meetings.forEach((m) => {
        if (holidayByDate[m.isoDate]) return;
        const status = attendanceLookup[`${student.id}__${m.isoDate}`]?.status;
        if (status === AttendanceStatus.HADIR) countH++;
        else if (status === AttendanceStatus.IZIN) countI++;
        else if (status === AttendanceStatus.SAKIT) countS++;
        else if (status === AttendanceStatus.ALPA) countA++;
      });
      return { countH, countI, countS, countA };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [students, meetings, attendanceLookup, holidays]);

  const { isManyMeetings, noColW, nameColW, kelasColW, meetingColW, recapColW } =
    getStudentMatrixColumnWidths(meetings.length);
  const nameMaxWidthMm = isManyMeetings ? nameColW - 3.5 : nameColW - 4.5;
  const nameBaseFontPt = isManyMeetings ? 9 : 10;

  const renderTableHead = () => (
    <thead data-a4-thead="true">
      <tr>
        <th rowSpan={2} className="text-center font-bold">
          NO
        </th>
        <th rowSpan={2} className="text-center font-bold">
          NAMA
        </th>
        <th rowSpan={2} className="text-center font-bold">
          KELAS
        </th>
        <th colSpan={Math.max(1, meetings.length)} className="text-center font-bold uppercase">
          TANGGAL
        </th>
        <th colSpan={4} className="text-center font-bold uppercase">
          REKAP
        </th>
      </tr>
      <tr>
        {meetings.map((m) => {
          const holiday = holidayByDate[m.isoDate];
          const dateParts = m.shortDayDate.split(' ');
          return (
            <th
              key={m.isoDate}
              style={
                holiday
                  ? {
                      backgroundColor: '#FEE2E2',
                      color: '#991B1B',
                      WebkitPrintColorAdjust: 'exact',
                      printColorAdjust: 'exact',
                    }
                  : undefined
              }
              className={`${
                isManyMeetings
                  ? 'text-[6.8pt] leading-tight'
                  : 'whitespace-nowrap text-[7.8pt] leading-tight'
              } text-center font-bold tabular-nums`}
            >
              {isManyMeetings && dateParts.length >= 2 ? (
                <>
                  <div>{dateParts[0]}</div>
                  <div>{dateParts[1]}</div>
                </>
              ) : (
                m.shortDayDate
              )}
            </th>
          );
        })}
        <th className={`${isManyMeetings ? 'text-[7.5pt]' : 'text-[8.5pt]'} text-center font-bold`}>H</th>
        <th className={`${isManyMeetings ? 'text-[7.5pt]' : 'text-[8.5pt]'} text-center font-bold`}>I</th>
        <th className={`${isManyMeetings ? 'text-[7.5pt]' : 'text-[8.5pt]'} text-center font-bold`}>S</th>
        <th className={`${isManyMeetings ? 'text-[7.5pt]' : 'text-[8.5pt]'} text-center font-bold`}>A</th>
      </tr>
    </thead>
  );

  if (ekstra.jenis === 'program_khusus') {
    return (
      <div ref={containerRef}>
        {meetings.map((m, mIdx) => {
          const meetingKey = `${ekstra.id}-${m.pertemuanKe}-${m.isoDate}`;
          const isLastMeeting = mIdx === meetings.length - 1;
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

          return (
            <ProgramKhususMeetingPrintSheets
              key={meetingKey}
              meetingKey={meetingKey}
              meeting={m}
              meetingClassLabel={meetingClassLabel}
              holiday={holiday}
              isLastMeeting={isLastMeeting}
              schoolProfile={schoolProfile}
              ekstra={ekstra}
              bulanTahun={bulanTahun}
              monthLabel={monthLabel}
              periodeLine={periodeLine}
              displayStudents={displayStudents}
              attendanceLookup={attendanceLookup}
              coachProfile={coachProfile}
              coachProfiles={coachProfiles}
              headmasterProfile={headmasterProfile}
              showTtdPng={showTtdPng}
              onMeetingPageCount={handleMeetingPageCount}
            />
          );
        })}
      </div>
    );
  }

  return (
    <div ref={containerRef}>
      {pages.map((page, pageIdx) => {
        const isFirstPage = pageIdx === 0;
        const isLastPage = pageIdx === pages.length - 1;

        return (
          <div
            key={`page-${pageIdx}`}
            data-a4-sheet={pageIdx}
            className={`a4-document ${!isLastPage ? 'a4-page-break' : ''}`}
          >
            {isFirstPage ? (
              <div data-a4-first-top="true">
                <div className="mb-5 text-center leading-snug tracking-wide">
                  <div className="text-[13pt] font-bold uppercase">DAFTAR HADIR SISWA</div>
                  <div className="text-[13pt] font-bold uppercase">
                    {ekstra.jenis === 'program_khusus' ? 'PROGRAM KHUSUS' : 'EKSTRAKULIKULER'}{' '}
                    {ekstra.nama_ekstra} KELAS {activeKelas}
                  </div>
                  <div className="text-[13pt] font-bold uppercase">{schoolProfile.nama_sekolah}</div>
                  {periodeLine && (
                    <div className="mt-0.5 text-[10.5pt] font-bold">{periodeLine}</div>
                  )}
                </div>

                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[11pt]">
                  <div>
                    Bulan : <span className="font-bold">{monthLabel}</span>
                  </div>
                  {ekstra.jam_pelaksanaan && (
                    <div>
                      Jam : <span className="font-bold tabular-nums">{ekstra.jam_pelaksanaan}</span>
                    </div>
                  )}
                  <div>
                    Jadwal :{' '}
                    <span className="font-bold">
                      Setiap {formatScheduleDaysLabel(ekstra)}
                      {ekstra.target_pertemuan_bulan ? ` (${ekstra.target_pertemuan_bulan}x/bln)` : ''}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div
                data-a4-cont-top="true"
                className="mb-2 flex items-center justify-between border-b border-black/30 pb-1 text-[9.5pt]"
              >
                <div className="font-bold uppercase">
                  DAFTAR HADIR SISWA — {ekstra.nama_ekstra} KELAS {activeKelas} ({monthLabel})
                </div>
                <div className="font-bold tabular-nums">
                  Halaman {pageIdx + 1} / {pages.length}
                </div>
              </div>
            )}

            {(page.students.length > 0 || students.length === 0) && (
              <table
                className={`a4-table ${
                  isManyMeetings ? 'a4-table-student-compact text-[9pt]' : 'a4-table-student text-[10pt]'
                } table-fixed`}
              >
                <colgroup>
                  <col style={{ width: `${noColW}mm` }} />
                  <col style={{ width: `${nameColW}mm` }} />
                  <col style={{ width: `${kelasColW}mm` }} />
                  {meetings.map((m) => (
                    <col key={`col-${m.isoDate}`} style={{ width: `${meetingColW}mm` }} />
                  ))}
                  <col style={{ width: `${recapColW}mm` }} />
                  <col style={{ width: `${recapColW}mm` }} />
                  <col style={{ width: `${recapColW}mm` }} />
                  <col style={{ width: `${recapColW}mm` }} />
                </colgroup>
                {renderTableHead()}
                <tbody>
                  {page.students.map((student, localIdx) => {
                    const globalIdx = page.startIndex + localIdx;
                    const totals = studentTotals[globalIdx] ?? {
                      countH: 0,
                      countI: 0,
                      countS: 0,
                      countA: 0,
                    };
                    const fittedNamePt = getFittedStudentNameFontSizePt(
                      student.nama,
                      nameMaxWidthMm,
                      nameBaseFontPt,
                      5
                    );

                    return (
                      <tr
                        key={student.id}
                        data-student-row={globalIdx}
                        className={isManyMeetings ? 'h-[24px]' : 'h-[26px]'}
                      >
                        <td className="text-center tabular-nums">{globalIdx + 1}</td>
                        <td className="overflow-hidden">
                          <span
                            className="block whitespace-nowrap px-0.5 leading-tight"
                            style={{ fontSize: `${fittedNamePt}pt` }}
                          >
                            {student.nama}
                          </span>
                        </td>
                        <td className="text-center tabular-nums">{student.kelas}</td>
                        {meetings.map((m) => {
                          const holiday = holidayByDate[m.isoDate];
                          if (holiday) {
                            if (localIdx !== 0) return null;
                            return (
                              <td
                                key={m.isoDate}
                                rowSpan={page.students.length}
                                style={{
                                  backgroundColor: '#FEF2F2',
                                  color: '#991B1B',
                                  WebkitPrintColorAdjust: 'exact',
                                  printColorAdjust: 'exact',
                                }}
                                className="px-1 text-center align-middle"
                              >
                                <div className="text-[7.5pt] font-bold uppercase tracking-wide">
                                  LIBUR
                                </div>
                                <div className="mt-0.5 text-[7pt] leading-tight">
                                  {holiday.keterangan}
                                </div>
                              </td>
                            );
                          }
                          const status = attendanceLookup[`${student.id}__${m.isoDate}`]?.status;
                          return (
                            <td key={m.isoDate} className="text-center font-bold">
                              {status ?? ''}
                            </td>
                          );
                        })}
                        <td className="text-center tabular-nums">{totals.countH}</td>
                        <td className="text-center tabular-nums">{totals.countI}</td>
                        <td className="text-center tabular-nums">{totals.countS}</td>
                        <td className="text-center tabular-nums">{totals.countA}</td>
                      </tr>
                    );
                  })}
                  {students.length === 0 && (
                    <tr>
                      <td colSpan={meetings.length + 7} className="py-6 text-center italic">
                        Belum ada anggota siswa terdaftar pada ekstrakurikuler ini.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            )}

            {!isLastPage && pages.length > 1 && (
              <div className="mt-2 flex items-center justify-between text-[8.5pt] italic text-neutral-700">
                <span>Bersambung ke halaman {pageIdx + 2}...</span>
                <span className="tabular-nums">
                  Halaman {pageIdx + 1} / {pages.length}
                </span>
              </div>
            )}

            {page.showFooter && (
              <div data-a4-footer="true">
                <div className="mt-3 space-y-1 text-[9.5pt]">
                  <div>
                    Keterangan: <strong>H</strong> = Hadir, <strong>I</strong> = Izin,{' '}
                    <strong>S</strong> = Sakit, <strong>A</strong> = Alpa.
                  </div>
                  {activeHolidays.length > 0 && (
                    <div className="text-[#991B1B]">
                      <strong>Tanggal Merah / Libur:</strong>{' '}
                      {activeHolidays
                        .map((item) => `${item.meeting.shortDayDate} (${item.holiday.keterangan})`)
                        .join(', ')}
                      .
                    </div>
                  )}
                </div>

                <OfficialSignatureFooter
                  schoolProfile={schoolProfile}
                  headmasterProfile={headmasterProfile}
                  coachProfile={coachProfile}
                  coachProfiles={coachProfiles}
                  fallbackCoachLabel={`${getCoachRoleTitle(ekstra.jenis, ekstra.nama_ekstra)} ${ekstra.nama_ekstra}`}
                  overrideSingleCoachLabel={`${getCoachRoleTitle(ekstra.jenis, ekstra.nama_ekstra)} ${ekstra.nama_ekstra}`}
                  coachRoleTitle={getCoachRoleTitle(ekstra.jenis, ekstra.nama_ekstra)}
                  bulanTahun={bulanTahun}
                  showTtdPng={showTtdPng}
                  stackedHeadmasterWhenMultiCoach
                />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ============================================================================
// C. CETAK JURNAL EKSTRAKURIKULER (1 Halaman A4 per Pertemuan)
// ============================================================================
interface JournalPrintDocProps {
  schoolProfile: SchoolProfile;
  ekstra: Extracurricular;
  kelasLabel?: string;
  bulanTahun: string;
  entries: JournalEntry[];
  coachProfile?: MantraProfile | null;
  coachProfiles?: MantraProfile[];
  headmasterProfile?: MantraProfile | null;
  showTtdPng?: boolean;
}

export function JournalPrintDoc({
  schoolProfile,
  ekstra,
  kelasLabel,
  bulanTahun,
  entries,
  coachProfile,
  coachProfiles,
  headmasterProfile,
  showTtdPng = true,
}: JournalPrintDocProps) {
  const periodeLine = getTahunAjaranSemesterLine(schoolProfile);
  const activeKelas = kelasLabel?.trim() || ekstra.kelas;
  const effectiveCoaches = resolveEffectiveCoaches(coachProfiles, coachProfile);
  const hasThreeOrMoreCoaches = effectiveCoaches.length >= 3;

  return (
    <div>
      {entries.map((entry, idx) => (
        <div
          key={entry.id || entry.tanggal}
          className={`a4-document ${idx < entries.length - 1 ? 'a4-page-break' : ''}`}
        >
          <div className="mb-6 text-center uppercase leading-snug tracking-wide">
            <div className="text-[13pt] font-bold">
              {ekstra.jenis === 'program_khusus'
                ? 'JURNAL PROGRAM KHUSUS'
                : 'JURNAL EKSTRAKULIKULER'}
            </div>
            <div className="text-[13pt] font-bold">
              {ekstra.nama_ekstra} KELAS {entry.kelas || activeKelas}
            </div>
            <div className="text-[13pt] font-bold">{schoolProfile.nama_sekolah}</div>
            {periodeLine && (
              <div className="mt-0.5 text-[10.5pt] font-bold">{periodeLine}</div>
            )}
          </div>

          {ekstra.jam_pelaksanaan && (
            <div className="mb-3 flex items-center justify-between text-[10.5pt]">
              <div>
                Hari / Jadwal :{' '}
                <span className="font-bold">
                  Setiap {formatScheduleDaysLabel(ekstra)}
                  {ekstra.target_pertemuan_bulan ? ` (${ekstra.target_pertemuan_bulan}x/bln)` : ''}
                </span>
              </div>
              <div>
                Jam : <span className="font-bold tabular-nums">{ekstra.jam_pelaksanaan}</span>
              </div>
            </div>
          )}

          <table className="a4-table text-[10.5pt]">
            <thead>
              <tr>
                <th className="w-10 text-center font-bold">NO</th>
                <th className="w-36 text-center font-bold">Hari / Bulan</th>
                <th className="text-center font-bold">URAIAN</th>
                <th className="w-24 text-center font-bold">KELAS</th>
                <th className="w-24 text-center font-bold">KEHADIRAN SISWA</th>
                <th className="w-28 text-center font-bold">KET</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="pt-3 text-center align-top tabular-nums">1</td>
                <td className="pt-3 text-center align-top leading-snug">
                  <div className="font-bold">Pertemuan {entry.pertemuan_ke}</div>
                  <div>{entry.hari_bulan_label}</div>
                </td>
                <td className="whitespace-pre-line pt-3 align-top leading-relaxed">
                  {entry.uraian}
                </td>
                <td className="pt-3 text-center align-top">{entry.kelas || activeKelas}</td>
                <td className="pt-3 text-center align-top font-bold tabular-nums">
                  {entry.jumlah_hadir} Siswa
                </td>
                <td className="pt-3 text-center align-top">{entry.keterangan || '-'}</td>
              </tr>
            </tbody>
          </table>

          {/* Bagian Dokumentasi */}
          <div className="mt-6 text-center" style={{ pageBreakInside: 'avoid', breakInside: 'avoid' }}>
            <div className="mb-2.5 text-[11.5pt] font-bold uppercase tracking-wider">
              DOKUMENTASI
            </div>
            <figure className="m-0">
              <div
                className={`mx-auto flex w-full max-w-[480px] items-center justify-center overflow-hidden border border-black bg-white p-1.5 ${
                  hasThreeOrMoreCoaches ? 'max-h-[225px]' : 'max-h-[280px]'
                }`}
              >
                {entry.foto_url ? (
                  <img
                    src={entry.foto_url}
                    alt={`Dokumentasi ${ekstra.nama_ekstra} pertemuan ${entry.pertemuan_ke}`}
                    referrerPolicy="no-referrer"
                    className={`${hasThreeOrMoreCoaches ? 'max-h-[210px]' : 'max-h-[264px]'} w-full object-contain`}
                  />
                ) : (
                  <div className="py-10 text-sm italic text-neutral-500">
                    Foto dokumentasi belum tersedia
                  </div>
                )}
              </div>
              {entry.uraian?.trim() && (
                <figcaption className="mx-auto mt-2 max-w-[480px] whitespace-pre-line text-center text-[9.5pt] italic leading-snug text-black">
                  {entry.uraian.trim()}
                </figcaption>
              )}
            </figure>
          </div>

          <OfficialSignatureFooter
            schoolProfile={schoolProfile}
            headmasterProfile={headmasterProfile}
            coachProfile={coachProfile}
            coachProfiles={coachProfiles}
            fallbackCoachLabel={`${getCoachRoleTitle(ekstra.jenis, ekstra.nama_ekstra)} ${ekstra.nama_ekstra}`}
            overrideSingleCoachLabel={`${getCoachRoleTitle(ekstra.jenis, ekstra.nama_ekstra)} ${ekstra.nama_ekstra}`}
            coachRoleTitle={getCoachRoleTitle(ekstra.jenis, ekstra.nama_ekstra)}
            bulanTahun={entry.bulan_tahun || bulanTahun}
            showTtdPng={showTtdPng}
            compactMargin
          />
        </div>
      ))}
    </div>
  );
}
