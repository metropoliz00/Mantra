import { DayNameId, Extracurricular, MeetingDate } from '@/src/types/mantra';

export const INDONESIAN_MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const;

export const INDONESIAN_MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Ags',
  'Sep',
  'Okt',
  'Nov',
  'Des',
] as const;

export const DAY_NAME_TO_JS_INDEX: Record<DayNameId, number> = {
  Minggu: 0,
  Senin: 1,
  Selasa: 2,
  Rabu: 3,
  Kamis: 4,
  Jumat: 5,
  Sabtu: 6,
};

export const DAY_OPTIONS: DayNameId[] = [
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
  'Jumat',
  'Sabtu',
  'Minggu',
];

export const JS_INDEX_TO_DAY_NAME: DayNameId[] = [
  'Minggu',
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
  'Jumat',
  'Sabtu',
];

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function getMonthYearLabel(bulanTahun: string): string {
  const [yearStr, monthStr] = bulanTahun.split('-');
  const year = Number(yearStr);
  const monthIdx = Number(monthStr) - 1;
  if (!year || monthIdx < 0 || monthIdx > 11) return bulanTahun;
  return `${INDONESIAN_MONTHS[monthIdx]} ${year}`;
}

export function getEndOfMonthIndonesianDate(bulanTahun: string): string {
  const [yearStr, monthStr] = bulanTahun.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  if (!year || !month) return '';
  // Day 0 of next month gives last day of requested month
  const lastDay = new Date(year, month, 0).getDate();
  return `${lastDay} ${INDONESIAN_MONTHS[month - 1]} ${year}`;
}

export function buildMeetingDateFromIso(
  isoDate: string,
  pertemuanKe: number
): MeetingDate {
  const [yearStr, monthStr, dayStr] = isoDate.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  const dateObj = new Date(year, month - 1, day);
  const dayName = JS_INDEX_TO_DAY_NAME[dateObj.getDay()];
  const monthName = INDONESIAN_MONTHS[month - 1];
  const monthShort = INDONESIAN_MONTHS_SHORT[month - 1];

  return {
    pertemuanKe,
    isoDate,
    displayDate: `${pad2(day)}/${pad2(month)}/${year}`,
    shortDayDate: `${pad2(day)} ${monthShort} ${year}`,
    fullDayLabel: `${dayName}, ${pad2(day)} ${monthName} ${year}`,
    printLabel: `${dayName} / ${pad2(day)} ${monthName} ${year}`,
    dayNumber: day,
  };
}

export type ScheduleInput =
  | DayNameId
  | Pick<Extracurricular, 'hari_jadwal' | 'hari_jadwal_list' | 'target_pertemuan_bulan'>;

export function extractScheduleDays(raw: unknown): DayNameId[] {
  const cleaned = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/['’`]/g, '');

  const found: DayNameId[] = [];
  if (cleaned.includes('senin')) found.push('Senin');
  if (cleaned.includes('selasa')) found.push('Selasa');
  if (cleaned.includes('rabu')) found.push('Rabu');
  if (cleaned.includes('kamis')) found.push('Kamis');
  if (cleaned.includes('jumat')) found.push('Jumat');
  if (cleaned.includes('sabtu')) found.push('Sabtu');
  if (cleaned.includes('minggu') || cleaned.includes('ahad')) found.push('Minggu');

  return found.length > 0 ? found : ['Sabtu'];
}

export function extractTargetMeetingsPerMonth(raw: unknown): number | undefined {
  const str = String(raw ?? '').trim();
  const pipeMatch = str.match(/\|\s*(\d+)/);
  if (pipeMatch) {
    const val = Number(pipeMatch[1]);
    return Number.isFinite(val) && val > 0 ? val : undefined;
  }
  const xMatch = str.match(/(\d+)\s*x/i);
  if (xMatch) {
    const val = Number(xMatch[1]);
    return Number.isFinite(val) && val > 0 ? val : undefined;
  }
  return undefined;
}

export function encodeProgramSchedule(
  days: DayNameId[],
  targetPertemuanBulan?: number,
  meetingClasses?: Record<number, string>,
  meetingDates?: Record<string, Record<number, string>>
): string {
  const uniqueDays = DAY_OPTIONS.filter((d) => days.includes(d));
  const safeDays = uniqueDays.length > 0 ? uniqueDays : (['Selasa'] as DayNameId[]);
  const base = safeDays.join(', ');
  let result = base;
  if (targetPertemuanBulan && targetPertemuanBulan > 0) {
    result = `${result}|${targetPertemuanBulan}`;
  }
  if (meetingClasses && Object.keys(meetingClasses).length > 0) {
    const serialized = Object.entries(meetingClasses)
      .map(([k, v]) => `${k}:${v}`)
      .join(';');
    result = `${result}|mc:${serialized}`;
  }
  if (meetingDates && Object.keys(meetingDates).length > 0) {
    const monthEntries = Object.entries(meetingDates)
      .map(([ym, pMap]) => {
        const pStr = Object.entries(pMap)
          .map(([k, v]) => `${k}:${v}`)
          .join(',');
        return `${ym}:${pStr}`;
      })
      .join(';');
    result = `${result}|md:${monthEntries}`;
  }
  return result;
}

export function extractMeetingClasses(raw: unknown): Record<number, string> | undefined {
  const str = String(raw ?? '');
  const match = str.match(/\|mc:([^|]+)/);
  if (!match) return undefined;
  const parts = match[1].split(';');
  const map: Record<number, string> = {};
  for (const part of parts) {
    const [kStr, vStr] = part.split(':');
    const num = Number(kStr);
    if (Number.isFinite(num) && vStr) {
      map[num] = vStr.trim();
    }
  }
  return Object.keys(map).length > 0 ? map : undefined;
}

export function extractMeetingDates(raw: unknown): Record<string, Record<number, string>> | undefined {
  const str = String(raw ?? '');
  const match = str.match(/\|md:([^|]+)/);
  if (!match) return undefined;
  const monthGroups = match[1].split(';');
  const result: Record<string, Record<number, string>> = {};
  for (const group of monthGroups) {
    const [ym, pList] = group.split(':');
    if (!ym || !pList) continue;
    const pMap: Record<number, string> = {};
    for (const item of pList.split(',')) {
      const [kStr, dateStr] = item.split(':');
      const num = Number(kStr);
      if (Number.isFinite(num) && dateStr) {
        pMap[num] = dateStr.trim();
      }
    }
    if (Object.keys(pMap).length > 0) {
      result[ym.trim()] = pMap;
    }
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

export function getScheduleDays(input: ScheduleInput): DayNameId[] {
  if (typeof input === 'string') return [input];
  if (input.hari_jadwal_list && input.hari_jadwal_list.length > 0) {
    return input.hari_jadwal_list;
  }
  return extractScheduleDays(input.hari_jadwal);
}

export function formatScheduleDaysLabel(input: ScheduleInput): string {
  const days = getScheduleDays(input);
  if (days.length <= 1) return days[0] ?? 'Sabtu';
  if (days.length === 2) return `${days[0]} & ${days[1]}`;
  return `${days.slice(0, -1).join(', ')} & ${days[days.length - 1]}`;
}

/**
 * Menghitung seluruh tanggal jadwal dalam bulan terpilih (`YYYY-MM`).
 * Mendukung 1 hari/minggu maupun multi-hari/minggu serta batas target pertemuan bulanan
 * (misal: Program Mengaji 2 hari/minggu dengan target 8x pertemuan per bulan).
 */
export function getScheduledMeetingsForMonth(
  hariJadwalOrEkstra: ScheduleInput,
  bulanTahun: string
): MeetingDate[] {
  const [yearStr, monthStr] = bulanTahun.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  if (!year || month < 1 || month > 12) return [];

  const daysList = getScheduleDays(hariJadwalOrEkstra);
  const targetDayIndexSet = new Set(daysList.map((d) => DAY_NAME_TO_JS_INDEX[d] ?? 6));
  const targetLimit =
    typeof hariJadwalOrEkstra === 'string'
      ? undefined
      : hariJadwalOrEkstra.target_pertemuan_bulan;

  const daysInMonth = new Date(year, month, 0).getDate();
  const meetings: MeetingDate[] = [];

  for (let day = 1; day <= daysInMonth; day++) {
    const dt = new Date(year, month - 1, day);
    if (targetDayIndexSet.has(dt.getDay())) {
      const isoDate = `${year}-${pad2(month)}-${pad2(day)}`;
      meetings.push(buildMeetingDateFromIso(isoDate, meetings.length + 1));
    }
  }

  if (targetLimit && targetLimit > 0 && meetings.length > targetLimit) {
    return meetings.slice(0, targetLimit);
  }

  return meetings;
}

export interface MonthOption {
  value: string;
  label: string;
}

export function parseAcademicYears(tahunAjaran?: string): {
  startYear: number;
  endYear: number;
} {
  if (tahunAjaran) {
    const pairMatch = tahunAjaran.match(/(\d{4})\D+(\d{4})/);
    if (pairMatch) {
      return {
        startYear: Number(pairMatch[1]),
        endYear: Number(pairMatch[2]),
      };
    }
    const singleMatch = tahunAjaran.match(/(\d{4})/);
    if (singleMatch) {
      const y = Number(singleMatch[1]);
      return { startYear: y, endYear: y + 1 };
    }
  }
  return { startYear: 2026, endYear: 2027 };
}

export function normalizeSemesterKind(semester?: string): 'ganjil' | 'genap' | null {
  const s = (semester ?? '').trim().toLowerCase();
  if (!s) return null;
  if (s.includes('ganjil') || s.includes('gasal') || s === '1' || s === 'i' || s === 'odd') {
    return 'ganjil';
  }
  if (s.includes('genap') || s === '2' || s === 'ii' || s === 'even') {
    return 'genap';
  }
  return null;
}

export function getMonthOptions(
  options?: { semester?: string; tahunAjaran?: string } | number
): MonthOption[] {
  if (typeof options === 'number') {
    const list: MonthOption[] = [];
    for (let y = options - 1; y <= options + 1; y++) {
      for (let m = 1; m <= 12; m++) {
        list.push({
          value: `${y}-${pad2(m)}`,
          label: `${INDONESIAN_MONTHS[m - 1]} ${y}`,
        });
      }
    }
    return list;
  }

  const { startYear, endYear } = parseAcademicYears(options?.tahunAjaran);
  const semesterKind = normalizeSemesterKind(options?.semester);

  if (semesterKind === 'ganjil') {
    // Semester Ganjil: Juli - Desember pada tahun awal tahun ajaran
    return [7, 8, 9, 10, 11, 12].map((m) => ({
      value: `${startYear}-${pad2(m)}`,
      label: `${INDONESIAN_MONTHS[m - 1]} ${startYear}`,
    }));
  }

  if (semesterKind === 'genap') {
    // Semester Genap: Januari - Juni pada tahun akhir tahun ajaran
    return [1, 2, 3, 4, 5, 6].map((m) => ({
      value: `${endYear}-${pad2(m)}`,
      label: `${INDONESIAN_MONTHS[m - 1]} ${endYear}`,
    }));
  }

  // Jika semester belum diset di profil sekolah, tampilkan 1 tahun ajaran penuh (Juli - Juni)
  return [
    ...[7, 8, 9, 10, 11, 12].map((m) => ({
      value: `${startYear}-${pad2(m)}`,
      label: `${INDONESIAN_MONTHS[m - 1]} ${startYear}`,
    })),
    ...[1, 2, 3, 4, 5, 6].map((m) => ({
      value: `${endYear}-${pad2(m)}`,
      label: `${INDONESIAN_MONTHS[m - 1]} ${endYear}`,
    })),
  ];
}

export function getCurrentYearMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}`;
}

export function getScheduledMeetingsCountForPeriod(
  hariJadwalOrEkstra: ScheduleInput,
  monthValues: string[]
): number {
  return monthValues.reduce(
    (sum, ym) => sum + getScheduledMeetingsForMonth(hariJadwalOrEkstra, ym).length,
    0
  );
}

export function getDefaultBulanTahunForPeriod(
  semester?: string,
  tahunAjaran?: string
): string {
  const opts = getMonthOptions({ semester, tahunAjaran });
  const currentYm = getCurrentYearMonth();
  if (opts.some((o) => o.value === currentYm)) {
    return currentYm;
  }

  const currentMonthSuffix = currentYm.slice(4); // '-MM'
  const sameMonthOpt = opts.find((o) => o.value.endsWith(currentMonthSuffix));
  if (sameMonthOpt) {
    return sameMonthOpt.value;
  }

  if (opts.length > 0) {
    if (currentYm < opts[0].value) return opts[0].value;
    if (currentYm > opts[opts.length - 1].value) return opts[opts.length - 1].value;
    return opts[0].value;
  }

  return currentYm;
}

export function getDefaultBulanTahun(): string {
  return getCurrentYearMonth();
}

export const DEFAULT_MENGAJI_MEETING_CLASSES: Record<number, string> = {
  1: '3, 4',
  2: '5, 6',
  3: '1, 2',
  4: '5, 6',
  5: '3, 4',
  6: '1, 2',
  7: '3, 4',
  8: '5, 6',
};

export function getMeetingClass(ekstra: Extracurricular, pertemuanKe: number): string {
  if (ekstra.meeting_classes && ekstra.meeting_classes[pertemuanKe]) {
    return ekstra.meeting_classes[pertemuanKe];
  }
  return ekstra.kelas || 'Semua';
}

