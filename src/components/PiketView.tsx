import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CalendarCheck2,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eraser,
  Info,
  Lock,
  Printer,
  Repeat,
  RotateCcw,
  Save,
  Sparkles,
  UserCheck,
  Users,
} from 'lucide-react';
import { NotificationBanner } from './PesantrenCrest';
import { saveDutyRosterBulk } from '../utils/api';
import { exportToPdf } from '../utils/exportUtils';
import { getThemePalette } from '../utils/themeUtils';
import { formatTanggalId } from '../shared/accounting';
import {
  BULAN_INDONESIA,
  ROLE_ROTATION_ORDER,
  addDaysIso,
  copyPreviousWeekToDraft,
  detectDutyDraftChanges,
  fillSequentialDraft123,
  fillWeekdayInMonthToDraft,
  getDayOfWeek0To6,
  getIndonesianDayName,
  getLocalTodayIso,
  getMondayOfWeekIso,
  getMonthDateIsos,
  isDutyValueEqual,
  normalizeDutyRoles,
  resolveDutyOfficer,
  resolveHandoverTarget,
  type DutyDraftValue,
} from '../shared/handover';
import type {
  AppSettings,
  DutyAssignmentInfo,
  DutyScheduleOverride,
  HandoverTargetInfo,
  PublicPetugasInfo,
  UserRole,
  UserSessionInfo,
} from '../shared/types';

interface PiketViewProps {
  user: UserSessionInfo;
  settings: AppSettings;
  petugasList: PublicPetugasInfo[];
  dutyOverrides: DutyScheduleOverride[];
  dutyToday?: DutyAssignmentInfo;
  dutyTomorrow?: DutyAssignmentInfo;
  handoverTarget?: HandoverTargetInfo;
  onRefresh: () => Promise<void>;
}

const WEEKDAY_HEADERS_MON = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
const WEEKDAY_SELECT_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 1, label: 'Senin' },
  { value: 2, label: 'Selasa' },
  { value: 3, label: 'Rabu' },
  { value: 4, label: 'Kamis' },
  { value: 5, label: 'Jumat' },
  { value: 6, label: 'Sabtu' },
  { value: 0, label: 'Minggu' },
];

const ROLE_BADGE_STYLES: Record<UserRole, string> = {
  PETUGAS_1: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
  PETUGAS_2: 'bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300 border-sky-200 dark:border-sky-800',
  PETUGAS_3: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 border-amber-200 dark:border-amber-800',
};

function shortOfficerName(namaLengkap: string): string {
  const parts = namaLengkap.trim().split(/\s+/);
  if (parts.length <= 1) return namaLengkap;
  if (/^(ustadz|ust\.|h\.|hj\.|kh\.)/i.test(parts[0]) && parts.length >= 2) {
    return parts[1];
  }
  return parts[0];
}

export function PiketView({
  user,
  settings,
  petugasList,
  dutyOverrides,
  onRefresh,
}: PiketViewProps) {
  const palette = getThemePalette(settings.warnaUtama);
  const todayIso = useMemo(() => getLocalTodayIso(), []);
  const tomorrowIso = useMemo(() => addDaysIso(todayIso, 1), [todayIso]);

  const officers = useMemo<PublicPetugasInfo[]>(() => {
    if (petugasList.length > 0) return petugasList;
    return [
      {
        role: 'PETUGAS_1',
        namaLengkap: settings.namaPetugas1 || 'Petugas 1',
        jabatan: 'Bendahara Pondok Pesantren',
        isAdmin: false,
        hasPin: false,
      },
      {
        role: 'PETUGAS_2',
        namaLengkap: settings.namaPetugas2 || 'Petugas 2',
        jabatan: 'Bendahara Pondok Pesantren',
        isAdmin: false,
        hasPin: false,
      },
      {
        role: 'PETUGAS_3',
        namaLengkap: settings.namaPetugas3 || 'Petugas 3',
        jabatan: 'Bendahara Pondok Pesantren',
        isAdmin: true,
        hasPin: false,
      },
    ];
  }, [petugasList, settings]);

  // Saved DB map
  const savedMap = useMemo<Record<string, DutyDraftValue>>(() => {
    const map: Record<string, DutyDraftValue> = {};
    for (const item of dutyOverrides) {
      map[item.tanggal] = {
        roles: item.isHoliday ? [] : normalizeDutyRoles(item.roles),
        isHoliday: Boolean(item.isHoliday) || item.roles.length === 0,
        note: item.note || '',
      };
    }
    return map;
  }, [dutyOverrides]);

  const [draftMap, setDraftMap] = useState<Record<string, DutyDraftValue>>(() => savedMap);
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const [viewYear, setViewYear] = useState<number>(() => Number(todayIso.slice(0, 4)));
  const [viewMonth0, setViewMonth0] = useState<number>(() => Number(todayIso.slice(5, 7)) - 1);

  const [changeReason, setChangeReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Quick-fill weekday panel state
  const [showWeekdayTool, setShowWeekdayTool] = useState(false);
  const [quickWeekday, setQuickWeekday] = useState<number>(() => getDayOfWeek0To6(todayIso));
  const [quickRoles, setQuickRoles] = useState<UserRole[]>(['PETUGAS_1']);
  const [quickIsHoliday, setQuickIsHoliday] = useState(false);
  const [quickNote, setQuickNote] = useState('');

  // Sync draft with savedMap whenever savedMap updates cleanly (and only reset if no edits pending or after save)
  useEffect(() => {
    setDraftMap(savedMap);
  }, [savedMap]);

  const diffInfo = useMemo(
    () =>
      detectDutyDraftChanges({
        todayIso,
        tomorrowIso,
        savedMap,
        draftMap,
      }),
    [todayIso, tomorrowIso, savedMap, draftMap]
  );

  // Saved live assignments for today, tomorrow, and handover target
  const savedTodayDuty = useMemo(
    () => resolveDutyOfficer({ dateIso: todayIso, entries: dutyOverrides, officers }),
    [todayIso, dutyOverrides, officers]
  );
  const savedTomorrowDuty = useMemo(
    () => resolveDutyOfficer({ dateIso: tomorrowIso, entries: dutyOverrides, officers }),
    [tomorrowIso, dutyOverrides, officers]
  );
  const savedHandoverTarget = useMemo(
    () => resolveHandoverTarget({ todayIso, entries: dutyOverrides, officers }),
    [todayIso, dutyOverrides, officers]
  );

  // Calendar grid (Mon -> Sun)
  const monthDates = useMemo(
    () => getMonthDateIsos(viewYear, viewMonth0),
    [viewYear, viewMonth0]
  );
  const leadingEmptyCells = useMemo(() => {
    if (monthDates.length === 0) return 0;
    const dow = getDayOfWeek0To6(monthDates[0]); // 0=Sun..6=Sat
    return dow === 0 ? 6 : dow - 1;
  }, [monthDates]);

  const monthTitle = `${BULAN_INDONESIA[viewMonth0]} ${viewYear}`;

  // 14-day upcoming preview (reflects draft when admin is previewing, or saved state)
  const preview14Days = useMemo(() => {
    const out: Array<{
      info: DutyAssignmentInfo;
      isDraftModified: boolean;
    }> = [];
    for (let i = 0; i < 14; i += 1) {
      const dateIso = addDaysIso(todayIso, i);
      const info = resolveDutyOfficer({
        dateIso,
        entries: user.isAdmin ? draftMap : savedMap,
        officers,
      });
      const isDraftModified =
        user.isAdmin && !isDutyValueEqual(savedMap[dateIso], draftMap[dateIso]);
      out.push({ info, isDraftModified });
    }
    return out;
  }, [todayIso, user.isAdmin, draftMap, savedMap, officers]);

  const selectedEntry = useMemo(
    () =>
      resolveDutyOfficer({
        dateIso: selectedDate,
        entries: user.isAdmin ? draftMap : savedMap,
        officers,
      }),
    [selectedDate, user.isAdmin, draftMap, savedMap, officers]
  );

  function prevMonth() {
    if (viewMonth0 === 0) {
      setViewYear((y) => y - 1);
      setViewMonth0(11);
    } else {
      setViewMonth0((m) => m - 1);
    }
  }

  function nextMonth() {
    if (viewMonth0 === 11) {
      setViewYear((y) => y + 1);
      setViewMonth0(0);
    } else {
      setViewMonth0((m) => m + 1);
    }
  }

  function jumpToToday() {
    setViewYear(Number(todayIso.slice(0, 4)));
    setViewMonth0(Number(todayIso.slice(5, 7)) - 1);
    setSelectedDate(todayIso);
  }

  function updateDraftDate(dateIso: string, updater: (cur: DutyDraftValue | undefined) => DutyDraftValue) {
    if (!user.isAdmin) return;
    setError(null);
    setFeedback(null);
    setDraftMap((prev) => ({
      ...prev,
      [dateIso]: updater(prev[dateIso]),
    }));
  }

  function toggleOfficerOnSelectedDate(role: UserRole) {
    if (!user.isAdmin) return;
    updateDraftDate(selectedDate, (cur) => {
      const currentRoles = cur && !cur.isHoliday && !cur.removed ? cur.roles : [];
      const exists = currentRoles.includes(role);
      const nextRoles = exists
        ? currentRoles.filter((r) => r !== role)
        : normalizeDutyRoles([...currentRoles, role]);
      if (nextRoles.length === 0) {
        return {
          roles: [],
          isHoliday: false,
          note: cur?.note || '',
          removed: true,
        };
      }
      return {
        roles: nextRoles,
        isHoliday: false,
        note: cur?.note || '',
      };
    });
  }

  function setSelectedAsHoliday() {
    if (!user.isAdmin) return;
    updateDraftDate(selectedDate, (cur) => ({
      roles: [],
      isHoliday: true,
      note: cur?.note || '',
    }));
  }

  function clearSelectedDateToUnset() {
    if (!user.isAdmin) return;
    updateDraftDate(selectedDate, () => ({
      roles: [],
      isHoliday: false,
      note: '',
      removed: true,
    }));
  }

  function setSelectedNote(noteValue: string) {
    if (!user.isAdmin) return;
    updateDraftDate(selectedDate, (cur) => {
      if (!cur || cur.removed) {
        return {
          roles: [],
          isHoliday: true,
          note: noteValue,
        };
      }
      return {
        ...cur,
        note: noteValue,
      };
    });
  }

  function handleQuickCopyPreviousWeek() {
    if (!user.isAdmin) return;
    setError(null);
    const targetWeekStart = getMondayOfWeekIso(selectedDate);
    const nextDraft = copyPreviousWeekToDraft({
      targetWeekStartIso: targetWeekStart,
      savedMap,
      draftMap,
    });
    const changed = detectDutyDraftChanges({
      todayIso,
      tomorrowIso,
      savedMap: draftMap,
      draftMap: nextDraft,
    }).changedDates.length;
    setDraftMap(nextDraft);
    const weekEnd = addDaysIso(targetWeekStart, 6);
    if (changed === 0) {
      setFeedback(`Minggu sebelumnya (${formatTanggalId(addDaysIso(targetWeekStart, -7))}) belum memiliki jadwal untuk disalin.`);
    } else {
      setFeedback(`Draf minggu ${formatTanggalId(targetWeekStart)} s/d ${formatTanggalId(weekEnd)} diisi dari minggu sebelumnya. Tekan "Simpan Jadwal" agar berlaku.`);
    }
  }

  function handleQuickFillWeekday(e: React.FormEvent) {
    e.preventDefault();
    if (!user.isAdmin) return;
    setError(null);
    if (!quickIsHoliday && quickRoles.length === 0) {
      setError('Pilih minimal 1 petugas piket atau centang Libur untuk pengisian hari yang sama.');
      return;
    }
    const nextDraft = fillWeekdayInMonthToDraft({
      year: viewYear,
      monthIndex0: viewMonth0,
      weekday0To6: quickWeekday,
      roles: quickRoles,
      isHoliday: quickIsHoliday,
      note: quickNote,
      draftMap,
    });
    setDraftMap(nextDraft);
    setShowWeekdayTool(false);
    const dayLabel = WEEKDAY_SELECT_OPTIONS.find((w) => w.value === quickWeekday)?.label || '';
    setFeedback(`Draf seluruh hari ${dayLabel} di ${monthTitle} telah diisi. Tekan "Simpan Jadwal" agar berlaku.`);
  }

  function handleQuickSequentialDraft() {
    if (!user.isAdmin) return;
    setError(null);
    const nextDraft = fillSequentialDraft123({
      year: viewYear,
      monthIndex0: viewMonth0,
      startRole: 'PETUGAS_1',
      draftMap,
    });
    setDraftMap(nextDraft);
    setFeedback(`Draf bergilir 1 → 2 → 3 untuk ${monthTitle} telah disiapkan. Anda bebas mengubah tiap tanggal sebelum menekan "Simpan Jadwal".`);
  }

  function handleDiscardDraft() {
    setDraftMap(savedMap);
    setChangeReason('');
    setError(null);
    setFeedback('Seluruh perubahan draf dibatalkan. Kalender kembali ke jadwal tersimpan.');
  }

  async function handleSaveDraft() {
    if (!user.isAdmin || diffInfo.changedDates.length === 0) return;
    setError(null);
    setFeedback(null);

    if (diffInfo.requiresReason && changeReason.trim().length < 3) {
      setError('Perubahan jadwal untuk hari ini atau besok wajib diisi alasan singkat (minimal 3 karakter).');
      const inputEl = document.getElementById('duty-change-reason');
      inputEl?.focus();
      return;
    }

    const entriesPayload = diffInfo.changedDates.map((tanggal) => {
      const val = draftMap[tanggal];
      if (!val || val.removed) {
        return {
          tanggal,
          roles: [] as UserRole[],
          isHoliday: false,
          note: '',
          remove: true,
        };
      }
      return {
        tanggal,
        roles: val.isHoliday ? [] : normalizeDutyRoles(val.roles),
        isHoliday: Boolean(val.isHoliday) || val.roles.length === 0,
        note: (val.note || '').trim(),
        remove: false,
      };
    });

    setSaving(true);
    try {
      await saveDutyRosterBulk({
        entries: entriesPayload,
        alasanPerubahan: diffInfo.requiresReason ? changeReason.trim() : undefined,
      });
      setChangeReason('');
      await onRefresh();
      setFeedback(`Jadwal piket berhasil disimpan (${entriesPayload.length} tanggal diperbarui).`);
    } catch (err) {
      setError((err as Error).message || 'Gagal menyimpan jadwal piket.');
    } finally {
      setSaving(false);
    }
  }

  function handlePrintMonthlyPdf() {
    const activeMap = user.isAdmin ? draftMap : savedMap;
    const rows = monthDates.map((dateIso) => {
      const info = resolveDutyOfficer({
        dateIso,
        entries: activeMap,
        officers,
      });
      const statusText =
        info.status === 'TERJADWAL'
          ? 'Bertugas'
          : info.status === 'LIBUR'
            ? 'Libur / Kosong'
            : 'Belum Diatur';
      const officersText =
        info.status === 'TERJADWAL'
          ? info.officers
              .map((o) => `${o.namaLengkap} (${o.role.replace('_', ' ')})`)
              .join(', ')
          : info.status === 'LIBUR'
            ? 'Libur'
            : '-';

      return [
        `${getIndonesianDayName(dateIso)}, ${formatTanggalId(dateIso)}`,
        officersText,
        statusText,
        info.note || '-',
      ];
    });

    exportToPdf({
      filenameBase: `Jadwal-Piket-Bulanan-${BULAN_INDONESIA[viewMonth0]}-${viewYear}`,
      judulLaporan: `JADWAL PIKET HARIAN BENDAHARA — ${monthTitle.toUpperCase()} (TEMPEL DI KANTOR)`,
      periodeLabel: `Bulan ${monthTitle}`,
      petugasPenyusun: user.namaLengkap,
      petugasJabatan: user.jabatan,
      settings,
      columns: ['Hari & Tanggal', 'Petugas Bertugas', 'Status', 'Keterangan'],
      rows,
      ringkasan: [
        { label: 'Bulan Jadwal', value: monthTitle },
        {
          label: 'Hari Terjadwal Piket',
          value: `${rows.filter((r) => r[2] === 'Bertugas').length} hari`,
        },
        {
          label: 'Hari Libur / Kosong',
          value: `${rows.filter((r) => r[2] === 'Libur / Kosong').length} hari`,
        },
      ],
    });
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100">
              Atur Jadwal Piket
            </h1>
            {!user.isAdmin && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300">
                <Lock className="w-3 h-3" />
                Hanya Lihat (Disusun Petugas 3)
              </span>
            )}
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            {user.isAdmin
              ? 'Susun jadwal piket harian secara manual bebas pada kalender bulanan (bisa >1 petugas, hari libur, dan keterangan).'
              : 'Lihat jadwal piket harian resmi yang disusun oleh Petugas 3 (Admin) beserta pratinjau 14 hari ke depan.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handlePrintMonthlyPdf}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Printer className="w-4 h-4 text-rose-600 dark:text-rose-400" />
            Cetak Jadwal Bulanan (PDF)
          </button>
        </div>
      </div>

      {!user.isAdmin && (
        <NotificationBanner
          tone="info"
          title="Mode Hanya Lihat (Petugas 1 & 2)"
          message="Jadwal piket hanya dapat disusun dan diubah oleh Petugas 3 (Admin). Anda tetap dapat melihat kalender bulanan, pratinjau 14 hari, dan mencetak jadwal PDF."
        />
      )}

      {/* Peringatan Jika Besok Belum Ada Jadwal */}
      {savedHandoverTarget.tomorrowStatus === 'BELUM_DIATUR' && (
        <NotificationBanner
          tone="warning"
          title="Peringatan: Jadwal Piket Besok Belum Diatur"
          message={
            user.isAdmin
              ? `Jadwal piket untuk besok (${getIndonesianDayName(tomorrowIso)}, ${formatTanggalId(tomorrowIso)}) belum ada. Penerima serah terima belum ditentukan — silakan pilih tanggal besok di kalender lalu tekan "Simpan Jadwal".`
              : `Jadwal piket besok (${getIndonesianDayName(tomorrowIso)}, ${formatTanggalId(tomorrowIso)}) belum diatur oleh Petugas 3. Penerima serah terima tugas hari ini belum ditentukan.`
          }
          action={
            user.isAdmin ? (
              <button
                type="button"
                onClick={() => {
                  setViewYear(Number(tomorrowIso.slice(0, 4)));
                  setViewMonth0(Number(tomorrowIso.slice(5, 7)) - 1);
                  setSelectedDate(tomorrowIso);
                }}
                className="px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold whitespace-nowrap"
              >
                Pilih Tanggal Besok
              </button>
            ) : undefined
          }
        />
      )}

      {savedHandoverTarget.tomorrowStatus === 'LIBUR' && (
        <NotificationBanner
          tone={savedHandoverTarget.recipientDetermined ? 'info' : 'warning'}
          title={`Besok (${formatTanggalId(tomorrowIso)}) Dijadwalkan Libur`}
          message={
            savedHandoverTarget.recipientDetermined
              ? `Tugas yang belum selesai hari ini otomatis dilimpahkan ke hari piket berikutnya: ${getIndonesianDayName(savedHandoverTarget.targetDate)}, ${formatTanggalId(savedHandoverTarget.targetDate)} (${savedHandoverTarget.targetDuty.namaLengkap}).`
              : savedHandoverTarget.warningMessage || 'Belum ada hari piket aktif setelah hari libur besok.'
          }
        />
      )}

      {error && (
        <NotificationBanner tone="danger" title="Perubahan Belum Tersimpan" message={error} />
      )}
      {feedback && (
        <NotificationBanner tone="success" title="Informasi Jadwal Piket" message={feedback} />
      )}

      {/* Kartu Ringkasan Hari Ini & Besok */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800/80 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
              Petugas piket hari ini · {getIndonesianDayName(todayIso)}, {formatTanggalId(todayIso)}
            </p>
            <p className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-1">
              {savedTodayDuty.namaLengkap}
            </p>
            {savedTodayDuty.note && (
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Keterangan: {savedTodayDuty.note}
              </p>
            )}
          </div>
          <UserCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
        </div>

        <div
          className={`p-4 rounded-xl bg-white dark:bg-slate-900 border flex items-start justify-between gap-3 ${
            savedTomorrowDuty.status === 'BELUM_DIATUR'
              ? 'border-amber-300 dark:border-amber-700'
              : 'border-sky-200 dark:border-sky-800/80'
          }`}
        >
          <div className="min-w-0">
            <p
              className={`text-[11px] font-semibold ${
                savedTomorrowDuty.status === 'BELUM_DIATUR'
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-sky-700 dark:text-sky-400'
              }`}
            >
              Petugas piket besok · {getIndonesianDayName(tomorrowIso)}, {formatTanggalId(tomorrowIso)}
            </p>
            <p className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-1">
              {savedTomorrowDuty.namaLengkap}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {savedTomorrowDuty.status === 'TERJADWAL'
                ? savedTomorrowDuty.note || 'Penerima serah terima tugas hari ini'
                : savedTomorrowDuty.status === 'LIBUR'
                  ? savedHandoverTarget.recipientDetermined
                    ? `Serah terima dialihkan ke ${formatTanggalId(savedHandoverTarget.targetDate)} (${savedHandoverTarget.targetDuty.namaLengkap})`
                    : 'Hari libur — belum ada hari piket aktif berikutnya'
                  : 'Penerima serah terima belum ditentukan'}
            </p>
          </div>
          <ArrowRightLeft
            className={`w-5 h-5 shrink-0 mt-0.5 ${
              savedTomorrowDuty.status === 'BELUM_DIATUR'
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-sky-600 dark:text-sky-400'
            }`}
          />
        </div>
      </div>

      {/* Bar Simpan Draf (Hanya Admin saat ada perubahan) */}
      {user.isAdmin && diffInfo.changedDates.length > 0 && (
        <div
          data-testid="duty-draft-save-bar"
          className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/35 border-2 border-amber-300 dark:border-amber-700 space-y-3"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-amber-950 dark:text-amber-100">
                {diffInfo.changedDates.length} Tanggal Belum Disimpan (Draf)
              </p>
              <p className="text-xs text-amber-800 dark:text-amber-300">
                Jadwal belum berlaku sebelum Anda menekan tombol Simpan Jadwal.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleDiscardDraft}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-xs font-semibold text-amber-900 dark:text-amber-100 hover:bg-amber-100/60"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Batalkan Draf
              </button>
              <button
                type="button"
                onClick={() => void handleSaveDraft()}
                disabled={saving}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold disabled:opacity-50 ${palette.primaryButton}`}
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'Menyimpan...' : 'Simpan Jadwal'}
              </button>
            </div>
          </div>

          {diffInfo.requiresReason && (
            <div className="pt-2 border-t border-amber-200 dark:border-amber-800">
              <label
                htmlFor="duty-change-reason"
                className="block text-xs font-semibold text-amber-950 dark:text-amber-100 mb-1"
              >
                Alasan Perubahan Jadwal Hari Ini / Besok (Wajib untuk Audit Log) *
              </label>
              <input
                id="duty-change-reason"
                type="text"
                value={changeReason}
                onChange={(e) => setChangeReason(e.target.value)}
                placeholder="Contoh: Petugas 1 ada keperluan keluarga mendadak, diganti Petugas 2"
                className="w-full px-3 py-2 text-sm rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>
          )}
        </div>
      )}

      {/* Pengisian Cepat (Opsional — Draf Saja, Hanya Admin) */}
      {user.isAdmin && (
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className={`w-4 h-4 ${palette.accentText}`} />
              <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                Pengisian Cepat Draf (Opsional)
              </p>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Tombol ini hanya mengisi draf di kalender dan tidak otomatis menyimpan.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleQuickCopyPreviousWeek}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Copy className="w-3.5 h-3.5" />
              Salin minggu lalu
            </button>
            <button
              type="button"
              onClick={() => setShowWeekdayTool((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <CalendarDays className="w-3.5 h-3.5" />
              Isi seluruh hari yang sama dengan petugas yang sama
            </button>
            <button
              type="button"
              onClick={handleQuickSequentialDraft}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Repeat className="w-3.5 h-3.5" />
              Buat draf bergilir 1-2-3
            </button>
          </div>

          {showWeekdayTool && (
            <form
              onSubmit={handleQuickFillWeekday}
              className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-3"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="quick-weekday" className="block text-[11px] font-medium mb-1">
                    Pilih Hari di {monthTitle}
                  </label>
                  <select
                    id="quick-weekday"
                    value={quickWeekday}
                    onChange={(e) => setQuickWeekday(Number(e.target.value))}
                    className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    {WEEKDAY_SELECT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        Semua hari {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="quick-weekday-note" className="block text-[11px] font-medium mb-1">
                    Keterangan Singkat (Opsional)
                  </label>
                  <input
                    id="quick-weekday-note"
                    type="text"
                    value={quickNote}
                    onChange={(e) => setQuickNote(e.target.value)}
                    placeholder="Contoh: Hari penerimaan infak"
                    className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {officers.map((o, idx) => {
                  const active = !quickIsHoliday && quickRoles.includes(o.role);
                  return (
                    <button
                      key={o.role}
                      type="button"
                      onClick={() => {
                        setQuickIsHoliday(false);
                        setQuickRoles((prev) =>
                          prev.includes(o.role)
                            ? prev.filter((r) => r !== o.role)
                            : normalizeDutyRoles([...prev, o.role])
                        );
                      }}
                      className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 ${
                        active
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <span>{idx + 1}.</span>
                      <span>{o.namaLengkap}</span>
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => {
                    setQuickIsHoliday(true);
                    setQuickRoles([]);
                  }}
                  className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium ${
                    quickIsHoliday
                      ? 'bg-rose-600 border-rose-600 text-white'
                      : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  Kosongkan (Libur)
                </button>
                <button
                  type="submit"
                  className={`ml-auto px-3.5 py-1.5 rounded-lg text-xs font-semibold ${palette.primaryButton}`}
                >
                  Terapkan ke Draf
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Grid Utama: Kalender Bulanan + Panel Editor Tanggal Terpilih */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        {/* Kalender Bulanan */}
        <div className="xl:col-span-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CalendarCheck2 className={`w-4 h-4 ${palette.accentText}`} />
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Kalender Piket · {monthTitle}
              </h2>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={prevMonth}
                aria-label="Bulan Sebelumnya"
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={jumpToToday}
                className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Hari Ini
              </button>
              <button
                type="button"
                onClick={nextMonth}
                aria-label="Bulan Berikutnya"
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1 sm:gap-1.5 text-center">
            {WEEKDAY_HEADERS_MON.map((d) => (
              <div
                key={d}
                className="py-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400"
              >
                {d}
              </div>
            ))}

            {Array.from({ length: leadingEmptyCells }).map((_, idx) => (
              <div key={`empty-${idx}`} className="min-h-[76px] sm:min-h-[96px]" />
            ))}

            {monthDates.map((dateIso) => {
              const dayNum = Number(dateIso.slice(8, 10));
              const activeMap = user.isAdmin ? draftMap : savedMap;
              const info = resolveDutyOfficer({
                dateIso,
                entries: activeMap,
                officers,
              });
              const isSelected = selectedDate === dateIso;
              const isToday = dateIso === todayIso;
              const isTomorrow = dateIso === tomorrowIso;
              const isDraftDirty =
                user.isAdmin && !isDutyValueEqual(savedMap[dateIso], draftMap[dateIso]);

              return (
                <button
                  key={dateIso}
                  type="button"
                  data-testid={`piket-day-${dateIso}`}
                  onClick={() => setSelectedDate(dateIso)}
                  className={`min-h-[76px] sm:min-h-[96px] p-1.5 sm:p-2 rounded-lg border text-left flex flex-col justify-between transition-all min-w-0 ${
                    isSelected
                      ? `${palette.accentBorder} ${palette.accentSoftBg} ring-2 ring-emerald-500/40`
                      : info.status === 'LIBUR'
                        ? 'border-rose-200/80 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/20 hover:border-rose-300'
                        : info.status === 'BELUM_DIATUR'
                          ? 'border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950/40 hover:border-slate-400'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 w-full">
                    <span
                      className={`text-xs font-bold leading-none ${
                        isToday
                          ? 'px-1.5 py-0.5 rounded bg-emerald-600 text-white'
                          : isTomorrow
                            ? 'px-1.5 py-0.5 rounded bg-sky-600 text-white'
                            : 'text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {dayNum}
                    </span>
                    {isDraftDirty && (
                      <span
                        title="Perubahan draf belum disimpan"
                        className="w-2 h-2 rounded-full bg-amber-500 shrink-0"
                      />
                    )}
                  </div>

                  <div className="mt-1 space-y-0.5 w-full min-w-0">
                    {info.status === 'TERJADWAL' && (
                      <div className="flex flex-wrap gap-0.5">
                        {info.officers.map((off) => {
                          const num = off.role.slice(-1);
                          return (
                            <span
                              key={off.role}
                              className={`px-1 py-0.5 rounded border text-[9px] sm:text-[10px] font-semibold truncate max-w-full ${ROLE_BADGE_STYLES[off.role]}`}
                            >
                              <span className="sm:hidden">P{num}</span>
                              <span className="hidden sm:inline">
                                {num}·{shortOfficerName(off.namaLengkap)}
                              </span>
                            </span>
                          );
                        })}
                      </div>
                    )}

                    {info.status === 'LIBUR' && (
                      <span className="inline-block px-1 py-0.5 rounded bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 text-[9px] sm:text-[10px] font-semibold">
                        Libur
                      </span>
                    )}

                    {info.status === 'BELUM_DIATUR' && (
                      <span className="hidden sm:inline-block text-[10px] text-slate-400 dark:text-slate-500">
                        Kosong
                      </span>
                    )}

                    {info.note && (
                      <p className="hidden sm:block text-[9px] text-slate-600 dark:text-slate-400 truncate">
                        {info.note}
                      </p>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded bg-emerald-600 inline-block" /> Hari Ini
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded bg-sky-600 inline-block" /> Besok
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded bg-amber-500 inline-block" /> Draf Belum Disimpan
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded border border-dashed border-slate-400 inline-block" /> Belum Diatur
            </span>
          </div>
        </div>

        {/* Panel Editor Tanggal Terpilih (Atau Detail Hanya Lihat untuk Petugas 1 & 2) */}
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-4 h-fit">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
              {user.isAdmin ? 'Atur Tanggal Terpilih' : 'Detail Tanggal Terpilih'}
            </p>
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 mt-0.5">
              {getIndonesianDayName(selectedDate)}, {formatTanggalId(selectedDate)}
            </h3>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              {selectedDate === todayIso && (
                <span className="px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 text-[10px] font-semibold">
                  Hari Ini (Butuh alasan bila diubah)
                </span>
              )}
              {selectedDate === tomorrowIso && (
                <span className="px-2 py-0.5 rounded bg-sky-100 dark:bg-sky-950 text-sky-800 dark:text-sky-300 text-[10px] font-semibold">
                  Besok (Butuh alasan bila diubah)
                </span>
              )}
            </div>
          </div>

          {user.isAdmin ? (
            <div className="space-y-4">
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Pilih Petugas Bertugas (Boleh lebih dari 1)
                </p>
                <div className="space-y-2">
                  {officers.map((officer, idx) => {
                    const checked =
                      selectedEntry.status === 'TERJADWAL' &&
                      selectedEntry.roles.includes(officer.role);
                    return (
                      <button
                        key={officer.role}
                        type="button"
                        onClick={() => toggleOfficerOnSelectedDate(officer.role)}
                        aria-pressed={checked}
                        className={`w-full p-2.5 rounded-lg border text-left flex items-center justify-between gap-2 transition-colors ${
                          checked
                            ? `${palette.accentBorder} ${palette.accentSoftBg}`
                            : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 hover:bg-slate-100/70 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                            Petugas {idx + 1}: {officer.namaLengkap}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {officer.isAdmin ? 'Admin Utama' : 'Bendahara Operasional'}
                          </p>
                        </div>
                        <span
                          className={`w-5 h-5 rounded flex items-center justify-center shrink-0 border ${
                            checked
                              ? 'bg-emerald-600 border-emerald-600 text-white'
                              : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
                          }`}
                        >
                          {checked && <Check className="w-3.5 h-3.5" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={setSelectedAsHoliday}
                  aria-pressed={selectedEntry.status === 'LIBUR'}
                  className={`px-3 py-2 rounded-lg border text-xs font-semibold transition-colors ${
                    selectedEntry.status === 'LIBUR'
                      ? 'bg-rose-600 border-rose-600 text-white'
                      : 'border-rose-200 dark:border-rose-900 bg-rose-50/60 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 hover:bg-rose-100'
                  }`}
                >
                  Kosongkan (Libur)
                </button>
                <button
                  type="button"
                  onClick={clearSelectedDateToUnset}
                  className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <Eraser className="w-3.5 h-3.5" />
                  Belum Diatur
                </button>
              </div>

              <div>
                <label
                  htmlFor="piket-day-note"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  Keterangan Singkat (Opsional)
                </label>
                <input
                  id="piket-day-note"
                  type="text"
                  maxLength={160}
                  value={selectedEntry.note}
                  onChange={(e) => setSelectedNote(e.target.value)}
                  placeholder="Contoh: Hari penerimaan infak"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              {diffInfo.changedDates.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleSaveDraft()}
                  disabled={saving}
                  className={`w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold disabled:opacity-50 ${palette.primaryButton}`}
                >
                  <Save className="w-4 h-4" />
                  {saving ? 'Menyimpan...' : `Simpan Jadwal (${diffInfo.changedDates.length} Perubahan)`}
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3 p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
              <p className="text-xs text-slate-500 dark:text-slate-400">Status Jadwal:</p>
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {selectedEntry.namaLengkap}
              </p>
              {selectedEntry.note && (
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Keterangan: {selectedEntry.note}
                </p>
              )}
              {selectedEntry.status === 'BELUM_DIATUR' && (
                <p className="text-xs text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                  <Info className="w-3.5 h-3.5 shrink-0" />
                  Menunggu Petugas 3 mengatur jadwal untuk tanggal ini.
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Pratinjau 14 Hari ke Depan */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className={`w-4 h-4 ${palette.accentText}`} />
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Pratinjau Jadwal Piket 14 Hari ke Depan
            </h2>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {formatTanggalId(todayIso)} – {formatTanggalId(addDaysIso(todayIso, 13))}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {preview14Days.map(({ info, isDraftModified }) => (
            <div
              key={info.tanggal}
              className={`p-3 rounded-lg border flex items-start justify-between gap-3 ${
                info.tanggal === todayIso
                  ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50/40 dark:bg-emerald-950/20'
                  : info.tanggal === tomorrowIso
                    ? 'border-sky-300 dark:border-sky-700 bg-sky-50/40 dark:bg-sky-950/20'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/30'
              }`}
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    {getIndonesianDayName(info.tanggal)}, {formatTanggalId(info.tanggal)}
                  </span>
                  {info.tanggal === todayIso && (
                    <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-semibold">
                      Hari Ini
                    </span>
                  )}
                  {info.tanggal === tomorrowIso && (
                    <span className="px-1.5 py-0.5 rounded bg-sky-600 text-white text-[10px] font-semibold">
                      Besok
                    </span>
                  )}
                  {info.isWeekend && (
                    <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[10px] font-medium">
                      Akhir Pekan
                    </span>
                  )}
                  {isDraftModified && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 text-[10px] font-semibold">
                      Draf
                    </span>
                  )}
                </div>

                {info.note && (
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1">
                    {info.note}
                  </p>
                )}
              </div>

              <div className="text-right shrink-0">
                {info.status === 'TERJADWAL' && (
                  <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {info.namaLengkap}
                  </span>
                )}
                {info.status === 'LIBUR' && (
                  <span className="inline-block px-2 py-0.5 rounded bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 text-[11px] font-semibold">
                    Libur / Kosong
                  </span>
                )}
                {info.status === 'BELUM_DIATUR' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 text-[11px] font-semibold">
                    <AlertTriangle className="w-3 h-3" />
                    Belum Diatur
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
