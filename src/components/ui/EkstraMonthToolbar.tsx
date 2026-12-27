import { Calendar, Download, Loader2, Users } from 'lucide-react';
import { ReactNode, useMemo } from 'react';
import { getCoachRoleTitle, groupCoachesByClassScope } from '@/src/lib/classScope';
import {
  DAY_OPTIONS,
  formatScheduleDaysLabel,
  getMonthOptions,
} from '@/src/lib/schedule';
import { DayNameId, Extracurricular, MantraProfile, UserRole } from '@/src/types/mantra';

interface EkstraMonthToolbarProps {
  role: UserRole;
  ekstras: Extracurricular[];
  selectedEkstraId: string;
  onSelectEkstra: (ekstraId: string) => void;
  coachOptions?: MantraProfile[];
  selectedCoachId?: string;
  onSelectCoach?: (userId: string) => void;
  bulanTahun: string;
  onSelectBulanTahun: (val: string) => void;
  semester?: string;
  tahunAjaran?: string;
  onUpdateScheduleDay?: (ekstraId: string, day: DayNameId) => void;
  onPrint?: () => void;
  printLabel?: string;
  isPrinting?: boolean;
  actions?: ReactNode;
}

export function EkstraMonthToolbar({
  role,
  ekstras,
  selectedEkstraId,
  onSelectEkstra,
  coachOptions,
  selectedCoachId,
  onSelectCoach,
  bulanTahun,
  onSelectBulanTahun,
  semester,
  tahunAjaran,
  onUpdateScheduleDay,
  onPrint,
  printLabel = 'Unduh PDF',
  isPrinting = false,
  actions,
}: EkstraMonthToolbarProps) {
  const selectedEkstra = ekstras.find((e) => e.id === selectedEkstraId) ?? null;
  const monthOptions = useMemo(
    () => getMonthOptions({ semester, tahunAjaran }),
    [semester, tahunAjaran]
  );
  const coachRoleTitle = getCoachRoleTitle(selectedEkstra?.jenis);
  const coachGroups = useMemo(
    () =>
      coachOptions && coachOptions.length > 0
        ? groupCoachesByClassScope(coachOptions, selectedEkstraId, coachRoleTitle)
        : [],
    [coachOptions, selectedEkstraId, coachRoleTitle]
  );
  const selectedCoachGroupValue = useMemo(() => {
    if (coachGroups.length === 0) return '';
    const matched = coachGroups.find(
      (g) => selectedCoachId && g.memberUserIds.includes(selectedCoachId)
    );
    return matched?.value ?? coachGroups[0].value;
  }, [coachGroups, selectedCoachId]);
  const showCoachSwitcher =
    (role === UserRole.ADMIN || role === UserRole.KEPALA_SEKOLAH) &&
    Boolean(onSelectCoach) &&
    Boolean(coachOptions && coachOptions.length > 1);

  return (
    <div className="no-print rounded-xl border border-[#BAE6FD] bg-white p-4">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div
          className={`grid flex-1 grid-cols-1 gap-3 sm:grid-cols-2 ${
            showCoachSwitcher ? 'lg:grid-cols-4' : 'lg:grid-cols-3'
          }`}
        >
          {/* Pilihan Ekstrakurikuler / Program Khusus */}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#475569]">
              Ekstrakurikuler / Program Khusus
            </label>
            <select
              value={selectedEkstraId}
              onChange={(e) => onSelectEkstra(e.target.value)}
              disabled={ekstras.length <= 1}
              className="w-full rounded-lg border border-[#BAE6FD] bg-white px-3 py-2 text-sm text-[#0F172A] focus:border-[#0EA5E9] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20 disabled:bg-[#F0F9FF] disabled:text-[#475569]"
            >
              {ekstras.length === 0 && <option value="">Belum ada ekstra ditugaskan</option>}
              {ekstras.map((ekstra) => {
                const isProgram = ekstra.jenis === 'program_khusus';
                const jamPart = ekstra.jam_pelaksanaan ? ` (${ekstra.jam_pelaksanaan})` : '';
                return (
                  <option key={ekstra.id} value={ekstra.id}>
                    {isProgram ? '[Program Khusus] ' : ''}
                    {ekstra.nama_ekstra} —{' '}
                    {ekstra.kelas === 'Semua'
                      ? 'Semua Kelas'
                      : /^(kelas|kls)\b/i.test(ekstra.kelas)
                        ? ekstra.kelas
                        : `Kelas ${ekstra.kelas}`}
                    {jamPart}
                  </option>
                );
              })}
            </select>
          </div>

          {/* Pilihan Pembina / Kelas Ampu (muncul otomatis bila 1 ekstra punya 2+ pembina) */}
          {showCoachSwitcher && coachOptions && onSelectCoach && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#475569]">
                {getCoachRoleTitle(selectedEkstra?.jenis)} / Kelas Ampu
              </label>
              <div className="relative">
                <Users
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#0284C7]"
                  strokeWidth={1.75}
                />
                <select
                  value={selectedCoachGroupValue}
                  disabled={coachGroups.length <= 1}
                  onChange={(e) => onSelectCoach(e.target.value)}
                  className="w-full rounded-lg border border-[#7DD3FC] bg-[#F0F9FF] py-2 pl-9 pr-3 text-sm font-medium text-[#0C4A6E] focus:border-[#0EA5E9] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20 disabled:cursor-default disabled:opacity-95"
                >
                  {coachGroups.map((group) => (
                    <option key={group.value} value={group.value}>
                      {group.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {/* Pilihan Bulan & Tahun */}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#475569]">
              Bulan & Tahun
            </label>
            <div className="relative">
              <Calendar
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
                strokeWidth={1.75}
              />
              <select
                value={bulanTahun}
                onChange={(e) => onSelectBulanTahun(e.target.value)}
                className="w-full rounded-lg border border-[#BAE6FD] bg-white py-2 pl-9 pr-3 text-sm text-[#0F172A] focus:border-[#0EA5E9] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
              >
                {monthOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Jadwal Hari (Admin dapat menyesuaikan bila kosong/berubah) */}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#475569]">
              {selectedEkstra?.jenis === 'program_khusus'
                ? 'Hari & Jam Pelaksanaan'
                : 'Hari Jadwal Latihan'}
            </label>
            {role === UserRole.ADMIN &&
            onUpdateScheduleDay &&
            selectedEkstra &&
            (!selectedEkstra.hari_jadwal_list || selectedEkstra.hari_jadwal_list.length <= 1) &&
            !selectedEkstra.target_pertemuan_bulan ? (
              <select
                value={selectedEkstra.hari_jadwal}
                onChange={(e) =>
                  onUpdateScheduleDay(selectedEkstra.id, e.target.value as DayNameId)
                }
                className="w-full rounded-lg border border-[#BAE6FD] bg-white px-3 py-2 text-sm text-[#0F172A] focus:border-[#0EA5E9] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
              >
                {DAY_OPTIONS.map((day) => (
                  <option key={day} value={day}>
                    Setiap {day}
                  </option>
                ))}
              </select>
            ) : (
              <div className="rounded-lg border border-[#BAE6FD] bg-[#F0F9FF] px-3 py-2 text-sm text-[#0F172A]">
                {selectedEkstra ? `Setiap ${formatScheduleDaysLabel(selectedEkstra)}` : '-'}
              </div>
            )}
            {(selectedEkstra?.jam_pelaksanaan || selectedEkstra?.target_pertemuan_bulan) && (
              <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] font-medium text-[#0284C7] tabular-nums">
                {selectedEkstra.jam_pelaksanaan && <span>Jam: {selectedEkstra.jam_pelaksanaan}</span>}
                {selectedEkstra.target_pertemuan_bulan && (
                  <span className="text-[#0F766E]">
                    {selectedEkstra.jam_pelaksanaan ? '· ' : ''}
                    {selectedEkstra.target_pertemuan_bulan}x pertemuan / bulan
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {actions}
          {onPrint && (
            <button
              type="button"
              disabled={isPrinting}
              onClick={onPrint}
              className="inline-flex items-center gap-2 rounded-lg bg-[#0EA5E9] px-4 py-2 text-sm font-medium text-white shadow-xs transition-colors hover:bg-[#0284C7] disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {isPrinting ? (
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
              ) : (
                <Download className="h-4 w-4" strokeWidth={1.75} />
              )}
              {isPrinting ? 'Membuat PDF...' : printLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
