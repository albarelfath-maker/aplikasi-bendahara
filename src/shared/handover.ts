import { formatTanggalId } from './accounting.ts';
import type {
  DutyAssignedOfficer,
  DutyAssignmentInfo,
  DutyScheduleOverride,
  HandoverTargetInfo,
  PublicPetugasInfo,
  ScheduleRecord,
  TaskHandoverDecision,
  UserRole,
} from './types.ts';

export const ROLE_ROTATION_ORDER: UserRole[] = ['PETUGAS_1', 'PETUGAS_2', 'PETUGAS_3'];

const HARI_INDONESIA = [
  'Minggu',
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
  'Jumat',
  'Sabtu',
] as const;

export const BULAN_INDONESIA = [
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

export function getLocalTodayIso(baseDate = new Date()): string {
  const y = baseDate.getFullYear();
  const m = String(baseDate.getMonth() + 1).padStart(2, '0');
  const d = String(baseDate.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isValidIsoDate(dateIso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) return false;
  const [y, m, d] = dateIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function parseIsoUtcMs(dateIso: string): number {
  const clean = dateIso.slice(0, 10);
  const [y, m, d] = clean.split('-').map(Number);
  if (!y || !m || !d) return NaN;
  return Date.UTC(y, m - 1, d);
}

export function addDaysIso(dateIso: string, deltaDays: number): string {
  const [y, m, d] = dateIso.slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function diffDaysIso(fromIso: string, toIso: string): number {
  const fromMs = parseIsoUtcMs(fromIso);
  const toMs = parseIsoUtcMs(toIso);
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs)) return 0;
  return Math.round((toMs - fromMs) / (1000 * 60 * 60 * 24));
}

export function isWeekendIso(dateIso: string): boolean {
  const ms = parseIsoUtcMs(dateIso);
  if (!Number.isFinite(ms)) return false;
  const day = new Date(ms).getUTCDay();
  return day === 0 || day === 6;
}

export function getDayOfWeek0To6(dateIso: string): number {
  const ms = parseIsoUtcMs(dateIso);
  if (!Number.isFinite(ms)) return 0;
  return new Date(ms).getUTCDay();
}

export function getIndonesianDayName(dateIso: string): string {
  const ms = parseIsoUtcMs(dateIso);
  if (!Number.isFinite(ms)) return '';
  const day = new Date(ms).getUTCDay();
  return HARI_INDONESIA[day] || '';
}

export function normalizeDutyRoles(roles: unknown): UserRole[] {
  if (!Array.isArray(roles)) return [];
  const seen = new Set<UserRole>();
  const out: UserRole[] = [];
  for (const r of roles) {
    if (
      (r === 'PETUGAS_1' || r === 'PETUGAS_2' || r === 'PETUGAS_3') &&
      !seen.has(r)
    ) {
      seen.add(r);
      out.push(r);
    }
  }
  return out.sort(
    (a, b) => ROLE_ROTATION_ORDER.indexOf(a) - ROLE_ROTATION_ORDER.indexOf(b)
  );
}

export interface DutyDraftValue {
  roles: UserRole[];
  isHoliday: boolean;
  note: string;
  removed?: boolean;
}

export function resolveDutyOfficer(params: {
  dateIso: string;
  entries?:
    | Map<string, DutyScheduleOverride | DutyDraftValue>
    | Record<string, DutyScheduleOverride | DutyDraftValue>
    | DutyScheduleOverride[];
  overrides?:
    | Map<string, DutyScheduleOverride | DutyDraftValue>
    | Record<string, DutyScheduleOverride | DutyDraftValue>
    | DutyScheduleOverride[];
  officers: Array<
    Pick<PublicPetugasInfo, 'role' | 'namaLengkap' | 'jabatan' | 'isAdmin'>
  >;
}): DutyAssignmentInfo {
  const dateIso = params.dateIso.slice(0, 10);
  const source = params.entries ?? params.overrides;

  let entry: DutyScheduleOverride | DutyDraftValue | undefined;
  if (source instanceof Map) {
    entry = source.get(dateIso);
  } else if (Array.isArray(source)) {
    entry = source.find((o) => o.tanggal === dateIso);
  } else if (source) {
    entry = source[dateIso];
  }

  if (!entry || ('removed' in entry && entry.removed)) {
    return {
      tanggal: dateIso,
      status: 'BELUM_DIATUR',
      roles: [],
      officers: [],
      role: null,
      namaLengkap: 'Belum Diatur',
      jabatan: 'Menunggu jadwal dari Petugas 3',
      isAdmin: false,
      isHoliday: false,
      isUnset: true,
      note: '',
      isManualOverride: false,
      mode: 'MANUAL',
      isWeekend: isWeekendIso(dateIso),
    };
  }

  const normalizedRoles = entry.isHoliday ? [] : normalizeDutyRoles(entry.roles);
  const note = String(entry.note || '').trim();

  if (entry.isHoliday || normalizedRoles.length === 0) {
    return {
      tanggal: dateIso,
      status: 'LIBUR',
      roles: [],
      officers: [],
      role: null,
      namaLengkap: 'Libur / Dikosongkan',
      jabatan: 'Tidak ada piket pada tanggal ini',
      isAdmin: false,
      isHoliday: true,
      isUnset: false,
      note,
      isManualOverride: true,
      mode: 'MANUAL',
      isWeekend: isWeekendIso(dateIso),
    };
  }

  const assignedOfficers: DutyAssignedOfficer[] = normalizedRoles.map((r) => {
    const found = params.officers.find((o) => o.role === r);
    return found
      ? {
          role: found.role,
          namaLengkap: found.namaLengkap,
          jabatan: found.jabatan,
          isAdmin: Boolean(found.isAdmin),
        }
      : {
          role: r,
          namaLengkap: r,
          jabatan: 'Bendahara Pondok Pesantren',
          isAdmin: r === 'PETUGAS_3',
        };
  });

  return {
    tanggal: dateIso,
    status: 'TERJADWAL',
    roles: normalizedRoles,
    officers: assignedOfficers,
    role: assignedOfficers[0].role,
    namaLengkap: assignedOfficers.map((o) => o.namaLengkap).join(' & '),
    jabatan: assignedOfficers[0].jabatan,
    isAdmin: assignedOfficers.some((o) => o.isAdmin),
    isHoliday: false,
    isUnset: false,
    note,
    isManualOverride: true,
    mode: 'MANUAL',
    isWeekend: isWeekendIso(dateIso),
  };
}

export function resolveHandoverTarget(params: {
  todayIso: string;
  entries:
    | Map<string, DutyScheduleOverride>
    | Record<string, DutyScheduleOverride>
    | DutyScheduleOverride[];
  officers: Array<
    Pick<PublicPetugasInfo, 'role' | 'namaLengkap' | 'jabatan' | 'isAdmin'>
  >;
  maxLookaheadDays?: number;
}): HandoverTargetInfo {
  const maxLookahead = params.maxLookaheadDays ?? 60;
  const tomorrowIso = addDaysIso(params.todayIso, 1);
  const tomorrowDuty = resolveDutyOfficer({
    dateIso: tomorrowIso,
    entries: params.entries,
    officers: params.officers,
  });

  if (tomorrowDuty.status === 'TERJADWAL') {
    return {
      tomorrowStatus: 'TERJADWAL',
      targetDate: tomorrowIso,
      skippedHolidays: 0,
      targetDuty: tomorrowDuty,
      recipientDetermined: true,
      warningMessage: null,
    };
  }

  if (tomorrowDuty.status === 'LIBUR') {
    for (let offset = 2; offset <= maxLookahead; offset += 1) {
      const candidateIso = addDaysIso(params.todayIso, offset);
      const candidate = resolveDutyOfficer({
        dateIso: candidateIso,
        entries: params.entries,
        officers: params.officers,
      });
      if (candidate.status === 'TERJADWAL') {
        return {
          tomorrowStatus: 'LIBUR',
          targetDate: candidateIso,
          skippedHolidays: offset - 1,
          targetDuty: candidate,
          recipientDetermined: true,
          warningMessage: null,
        };
      }
      if (candidate.status === 'BELUM_DIATUR') {
        return {
          tomorrowStatus: 'LIBUR',
          targetDate: candidateIso,
          skippedHolidays: offset - 1,
          targetDuty: candidate,
          recipientDetermined: false,
          warningMessage: `Besok (${formatTanggalId(tomorrowIso)}) libur dan jadwal hari piket berikutnya (${formatTanggalId(candidateIso)}) belum diatur oleh Petugas 3.`,
        };
      }
    }

    return {
      tomorrowStatus: 'LIBUR',
      targetDate: tomorrowIso,
      skippedHolidays: 1,
      targetDuty: tomorrowDuty,
      recipientDetermined: false,
      warningMessage: 'Hari berikutnya ditandai libur dan belum ditemukan jadwal piket aktif berikutnya.',
    };
  }

  return {
    tomorrowStatus: 'BELUM_DIATUR',
    targetDate: tomorrowIso,
    skippedHolidays: 0,
    targetDuty: tomorrowDuty,
    recipientDetermined: false,
    warningMessage: `Jadwal piket untuk besok (${getIndonesianDayName(tomorrowIso)}, ${formatTanggalId(tomorrowIso)}) belum diatur oleh Petugas 3. Penerima serah terima belum ditentukan.`,
  };
}

export function getMonthDateIsos(year: number, monthIndex0: number): string[] {
  const daysInMonth = new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate();
  const res: string[] = [];
  for (let d = 1; d <= daysInMonth; d += 1) {
    const mm = String(monthIndex0 + 1).padStart(2, '0');
    const dd = String(d).padStart(2, '0');
    res.push(`${year}-${mm}-${dd}`);
  }
  return res;
}

export function getMondayOfWeekIso(dateIso: string): string {
  const dow = getDayOfWeek0To6(dateIso); // 0=Sun, 1=Mon, ...
  const diffToMon = dow === 0 ? -6 : 1 - dow;
  return addDaysIso(dateIso, diffToMon);
}

export function copyPreviousWeekToDraft(params: {
  targetWeekStartIso: string;
  savedMap: Record<string, DutyDraftValue>;
  draftMap: Record<string, DutyDraftValue>;
}): Record<string, DutyDraftValue> {
  const next = { ...params.draftMap };
  for (let i = 0; i < 7; i += 1) {
    const targetIso = addDaysIso(params.targetWeekStartIso, i);
    const sourceIso = addDaysIso(targetIso, -7);
    const srcVal = next[sourceIso] ?? params.savedMap[sourceIso];
    if (srcVal && !srcVal.removed) {
      next[targetIso] = {
        roles: [...srcVal.roles],
        isHoliday: srcVal.isHoliday,
        note: srcVal.note,
      };
    }
  }
  return next;
}

export function fillWeekdayInMonthToDraft(params: {
  year: number;
  monthIndex0: number;
  weekday0To6: number;
  roles: UserRole[];
  isHoliday: boolean;
  note: string;
  draftMap: Record<string, DutyDraftValue>;
}): Record<string, DutyDraftValue> {
  const next = { ...params.draftMap };
  const dates = getMonthDateIsos(params.year, params.monthIndex0);
  const cleanRoles = params.isHoliday ? [] : normalizeDutyRoles(params.roles);
  const cleanNote = params.note.trim();

  for (const dateIso of dates) {
    if (getDayOfWeek0To6(dateIso) === params.weekday0To6) {
      next[dateIso] = {
        roles: cleanRoles,
        isHoliday: params.isHoliday || cleanRoles.length === 0,
        note: cleanNote,
      };
    }
  }
  return next;
}

export function fillSequentialDraft123(params: {
  year: number;
  monthIndex0: number;
  startRole?: UserRole;
  draftMap: Record<string, DutyDraftValue>;
}): Record<string, DutyDraftValue> {
  const next = { ...params.draftMap };
  const dates = getMonthDateIsos(params.year, params.monthIndex0);
  const startIdx = Math.max(
    0,
    ROLE_ROTATION_ORDER.indexOf(params.startRole || 'PETUGAS_1')
  );

  dates.forEach((dateIso, idx) => {
    const role =
      ROLE_ROTATION_ORDER[(startIdx + idx) % ROLE_ROTATION_ORDER.length];
    next[dateIso] = {
      roles: [role],
      isHoliday: false,
      note: next[dateIso]?.note || '',
    };
  });
  return next;
}

export function isDutyValueEqual(
  a: DutyDraftValue | undefined,
  b: DutyDraftValue | undefined
): boolean {
  const aRemoved = !a || Boolean(a.removed);
  const bRemoved = !b || Boolean(b.removed);
  if (aRemoved && bRemoved) return true;
  if (aRemoved !== bRemoved) return false;
  if (!a || !b) return false;
  if (Boolean(a.isHoliday) !== Boolean(b.isHoliday)) return false;
  if ((a.note || '').trim() !== (b.note || '').trim()) return false;
  const rA = normalizeDutyRoles(a.roles);
  const rB = normalizeDutyRoles(b.roles);
  if (rA.length !== rB.length) return false;
  return rA.every((r, idx) => r === rB[idx]);
}

export function detectDutyDraftChanges(params: {
  todayIso: string;
  tomorrowIso: string;
  savedMap: Record<string, DutyDraftValue>;
  draftMap: Record<string, DutyDraftValue>;
}): {
  changedDates: string[];
  affectedSensitiveDates: string[];
  requiresReason: boolean;
} {
  const allDates = new Set([
    ...Object.keys(params.savedMap),
    ...Object.keys(params.draftMap),
  ]);
  const changedDates: string[] = [];

  for (const d of Array.from(allDates).sort()) {
    const saved = params.savedMap[d];
    const draft = params.draftMap[d];
    if (!isDutyValueEqual(saved, draft)) {
      changedDates.push(d);
    }
  }

  const affectedSensitiveDates = changedDates.filter(
    (d) => d === params.todayIso || d === params.tomorrowIso
  );

  return {
    changedDates,
    affectedSensitiveDates,
    requiresReason: affectedSensitiveDates.length > 0,
  };
}

export function getUnfinishedTasksForDate(
  schedules: ScheduleRecord[],
  dateIso: string
): ScheduleRecord[] {
  const targetDate = dateIso.slice(0, 10);
  return schedules
    .filter((s) => s.tanggal === targetDate && s.status !== 'SELESAI')
    .sort(
      (a, b) =>
        a.waktuMulai.localeCompare(b.waktuMulai) || a.id - b.id
    );
}

export function getTaskOverdueDays(
  schedule: Pick<ScheduleRecord, 'tanggal' | 'originalTanggal'>
): number {
  const origin = schedule.originalTanggal || schedule.tanggal;
  return Math.max(0, diffDaysIso(origin, schedule.tanggal));
}

export function isTaskDelayedOver3Days(
  schedule: Pick<ScheduleRecord, 'tanggal' | 'originalTanggal'>
): boolean {
  return getTaskOverdueDays(schedule) > 3;
}

export interface HandoverSubmissionInput {
  scheduleId: number;
  decision: Extract<TaskHandoverDecision, 'SELESAI' | 'LANJUTKAN_BESOK'>;
  catatan: string;
}

export function validateHandoverSubmissions(
  items: HandoverSubmissionInput[]
): string | null {
  if (!Array.isArray(items) || items.length === 0) {
    return 'Tidak ada tugas yang dipilih untuk serah terima.';
  }

  for (const item of items) {
    if (
      item.decision !== 'SELESAI' &&
      item.decision !== 'LANJUTKAN_BESOK'
    ) {
      return 'Pilih status setiap tugas ("Sudah selesai" atau "Lanjutkan besok").';
    }
    if (item.decision === 'LANJUTKAN_BESOK') {
      const note = String(item.catatan || '').trim();
      if (note.length < 3) {
        return 'Catatan serah terima wajib diisi (minimal 3 karakter) untuk tugas yang dipilih "Lanjutkan besok".';
      }
    }
  }

  return null;
}

export function formatLimpahanLabel(
  dariNama: string,
  dariTanggal: string
): string {
  return `Limpahan dari ${dariNama}, ${formatTanggalId(dariTanggal)}`;
}

export function formatHandoverTimestamp(isoString: string | null | undefined): string {
  if (!isoString) return '-';
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return isoString;
  const datePart = formatTanggalId(getLocalTodayIso(dt));
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return `${datePart}, ${hh}:${mm}`;
}
