import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Calendar,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  FileSpreadsheet,
  FileText,
  History,
  List,
  MapPin,
  Plus,
  Printer,
  Repeat,
  Search,
  Settings2,
  Sparkles,
  Tag,
  Trash2,
  User,
  UserCheck,
  Users,
} from 'lucide-react';
import { ConfirmDialog, Modal } from './Modal';
import { NotificationBanner, PrintLetterhead } from './PesantrenCrest';
import { RiwayatSerahTerimaPanel } from './RiwayatSerahTerimaPanel';
import { RupiahInput } from './RupiahInput';
import { SimulationBanner } from './SimulationBanner';
import {
  acceptHandover,
  createSchedule,
  deleteSchedule,
  updateSchedule,
  updateScheduleStatus,
} from '../utils/api';
import { exportToExcel, exportToPdf } from '../utils/exportUtils';
import { getThemePalette } from '../utils/themeUtils';
import { BULAN_INDONESIA, formatRupiah, formatTanggalId } from '../shared/accounting';
import {
  addDaysIso,
  formatLimpahanLabel,
  getIndonesianDayName,
  getLocalTodayIso,
  getTaskOverdueDays,
  isTaskDelayedOver3Days,
  resolveDutyOfficer,
  resolveHandoverTarget,
} from '../shared/handover';
import { buildSimulationDataset } from '../shared/simulationData';
import {
  KATEGORI_JADWAL_OPTIONS,
  type AppSettings,
  type DutyAssignmentInfo,
  type DutyScheduleOverride,
  type HandoverTargetInfo,
  type PublicPetugasInfo,
  type ScheduleFrequency,
  type ScheduleRecord,
  type ScheduleStatus,
  type TaskHandoverRecord,
  type UserSessionInfo,
} from '../shared/types';

interface JadwalViewProps {
  schedules: ScheduleRecord[];
  user: UserSessionInfo;
  settings: AppSettings;
  petugasList?: PublicPetugasInfo[];
  dutyToday?: DutyAssignmentInfo;
  dutyTomorrow?: DutyAssignmentInfo;
  dutyOverrides?: DutyScheduleOverride[];
  handoverTarget?: HandoverTargetInfo;
  handovers?: TaskHandoverRecord[];
  onNavigateToPiket?: () => void;
  onRefresh: () => Promise<void>;
}

const todayIso = () => getLocalTodayIso();

const STATUS_STYLE: Record<ScheduleStatus, { label: string; cls: string }> = {
  TERJADWAL: {
    label: 'Terjadwal',
    cls: 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800',
  },
  BERLANGSUNG: {
    label: 'Berlangsung',
    cls: 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800',
  },
  SELESAI: {
    label: 'Selesai',
    cls: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
  },
  DITUNDA: {
    label: 'Ditunda',
    cls: 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800',
  },
};

const FREQ_LABEL: Record<ScheduleFrequency, string> = {
  SEKALI: 'Sekali',
  HARIAN: 'Harian',
  MINGGUAN: 'Mingguan',
  BULANAN: 'Bulanan',
  TAHUNAN: 'Tahunan',
};

export function JadwalView({
  schedules,
  user,
  settings,
  petugasList = [],
  dutyToday,
  dutyTomorrow,
  dutyOverrides = [],
  handoverTarget,
  handovers = [],
  onNavigateToPiket,
  onRefresh,
}: JadwalViewProps) {
  const palette = getThemePalette(settings.warnaUtama);
  const [simActive, setSimActive] = useState(false);

  const [viewMode, setViewMode] = useState<'list' | 'calendar' | 'handovers'>('list');
  const [calendarMonth, setCalendarMonth] = useState(() => todayIso().slice(0, 7)); // YYYY-MM
  const [selectedDay, setSelectedDay] = useState<string>('');

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | ScheduleStatus>('ALL');
  const [kategoriFilter, setKategoriFilter] = useState('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ScheduleRecord | null>(null);
  const [namaKegiatan, setNamaKegiatan] = useState('');
  const [kategoriKegiatan, setKategoriKegiatan] = useState<string>(KATEGORI_JADWAL_OPTIONS[0]);
  const [tanggal, setTanggal] = useState(todayIso());
  const [waktuMulai, setWaktuMulai] = useState('08:30');
  const [waktuSelesai, setWaktuSelesai] = useState('10:00');
  const [lokasi, setLokasi] = useState('Kantor Bendahara Pondok');
  const [penanggungJawab, setPenanggungJawab] = useState(user.namaLengkap);
  const [estimasiAnggaran, setEstimasiAnggaran] = useState('0');
  const [frekuensi, setFrekuensi] = useState<ScheduleFrequency>('SEKALI');
  const [status, setStatus] = useState<ScheduleStatus>('TERJADWAL');
  const [catatan, setCatatan] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<ScheduleRecord | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [acceptingBannerId, setAcceptingBannerId] = useState<number | null>(null);

  const simData = useMemo(() => buildSimulationDataset(settings), [settings]);
  const activeSchedules = simActive ? simData.schedules : schedules;

  const fallbackOfficers = useMemo(() => {
    if (petugasList.length > 0) return petugasList;
    return [
      { role: 'PETUGAS_1' as const, namaLengkap: settings.namaPetugas1, jabatan: 'Bendahara Pondok Pesantren', isAdmin: false, hasPin: false },
      { role: 'PETUGAS_2' as const, namaLengkap: settings.namaPetugas2, jabatan: 'Bendahara Pondok Pesantren', isAdmin: false, hasPin: false },
      { role: 'PETUGAS_3' as const, namaLengkap: settings.namaPetugas3, jabatan: 'Bendahara Pondok Pesantren', isAdmin: true, hasPin: false },
    ];
  }, [petugasList, settings.namaPetugas1, settings.namaPetugas2, settings.namaPetugas3]);

  const activeDutyToday = useMemo(
    () =>
      dutyToday ||
      resolveDutyOfficer({
        dateIso: todayIso(),
        overrides: dutyOverrides,
        officers: fallbackOfficers,
      }),
    [dutyToday, dutyOverrides, fallbackOfficers]
  );

  const activeDutyTomorrow = useMemo(
    () =>
      dutyTomorrow ||
      resolveDutyOfficer({
        dateIso: addDaysIso(todayIso(), 1),
        overrides: dutyOverrides,
        officers: fallbackOfficers,
      }),
    [dutyTomorrow, dutyOverrides, fallbackOfficers]
  );

  const activeHandoverTarget = useMemo(
    () =>
      handoverTarget ||
      resolveHandoverTarget({
        todayIso: todayIso(),
        entries: dutyOverrides,
        officers: fallbackOfficers,
      }),
    [handoverTarget, dutyOverrides, fallbackOfficers]
  );

  const myPendingHandovers = useMemo(
    () =>
      handovers.filter(
        (h) =>
          h.statusPenerimaan === 'MENUNGGU' &&
          (h.keRole === user.role || (h.keRoles && h.keRoles.includes(user.role)))
      ),
    [handovers, user.role]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeSchedules.filter((item) => {
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
      if (kategoriFilter !== 'ALL' && item.kategoriKegiatan !== kategoriFilter) return false;
      if (dateFrom && item.tanggal < dateFrom) return false;
      if (dateTo && item.tanggal > dateTo) return false;
      if (!q) return true;
      return (
        item.kodeJadwal.toLowerCase().includes(q) ||
        item.namaKegiatan.toLowerCase().includes(q) ||
        item.kategoriKegiatan.toLowerCase().includes(q) ||
        item.lokasi.toLowerCase().includes(q) ||
        item.penanggungJawab.toLowerCase().includes(q) ||
        item.catatan.toLowerCase().includes(q)
      );
    });
  }, [activeSchedules, search, statusFilter, kategoriFilter, dateFrom, dateTo]);

  const stats = useMemo(() => {
    const total = activeSchedules.length;
    const terjadwal = activeSchedules.filter((s) => s.status === 'TERJADWAL' || s.status === 'BERLANGSUNG').length;
    const selesai = activeSchedules.filter((s) => s.status === 'SELESAI').length;
    const totalAnggaran = activeSchedules
      .filter((s) => s.status !== 'DITUNDA')
      .reduce((acc, s) => acc + s.estimasiAnggaran, 0);
    return { total, terjadwal, selesai, totalAnggaran };
  }, [activeSchedules]);

  function fillSampleForm() {
    setNamaKegiatan('Rapat Evaluasi Keuangan & Penyerahan Setoran Bulanan');
    setKategoriKegiatan('Setoran kepada Pimpinan');
    setTanggal(todayIso());
    setWaktuMulai('09:00');
    setWaktuSelesai('10:30');
    setLokasi('Kantor Pengasuh Pondok');
    setPenanggungJawab(settings.namaPetugas3 || user.namaLengkap);
    setEstimasiAnggaran('500000');
    setFrekuensi('BULANAN');
    setStatus('TERJADWAL');
    setCatatan('Membawa rekap BKU, bukti kas fisik, dan rincian setoran untuk diperiksa bersama Pimpinan.');
    setFormError(null);
  }

  function openCreate(prefillDate?: string) {
    setEditing(null);
    setNamaKegiatan('');
    setKategoriKegiatan(KATEGORI_JADWAL_OPTIONS[0]);
    setTanggal(prefillDate || todayIso());
    setWaktuMulai('08:30');
    setWaktuSelesai('10:00');
    setLokasi('Kantor Bendahara Pondok');
    setPenanggungJawab(user.namaLengkap);
    setEstimasiAnggaran('0');
    setFrekuensi('SEKALI');
    setStatus('TERJADWAL');
    setCatatan('');
    setFormError(null);
    setFormOpen(true);
  }

  function openEdit(item: ScheduleRecord) {
    setEditing(item);
    setNamaKegiatan(item.namaKegiatan);
    setKategoriKegiatan(item.kategoriKegiatan);
    setTanggal(item.tanggal);
    setWaktuMulai(item.waktuMulai);
    setWaktuSelesai(item.waktuSelesai);
    setLokasi(item.lokasi);
    setPenanggungJawab(item.penanggungJawab);
    setEstimasiAnggaran(String(item.estimasiAnggaran));
    setFrekuensi(item.frekuensi);
    setStatus(item.status);
    setCatatan(item.catatan);
    setFormError(null);
    setFormOpen(true);
  }

  async function handleSubmit(ev: React.FormEvent) {
    ev.preventDefault();
    if (simActive) {
      setFormError('Matikan Mode Simulasi terlebih dahulu untuk menyimpan jadwal nyata ke database.');
      return;
    }
    setFormError(null);
    setSubmitting(true);
    try {
      const payload = {
        namaKegiatan,
        kategoriKegiatan,
        tanggal,
        waktuMulai,
        waktuSelesai,
        lokasi,
        penanggungJawab,
        estimasiAnggaran: Number(estimasiAnggaran || 0),
        frekuensi,
        status,
        catatan,
      };
      if (editing) {
        await updateSchedule(editing.id, payload);
      } else {
        await createSchedule(payload);
      }
      setFormOpen(false);
      await onRefresh();
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleQuickStatus(item: ScheduleRecord, nextStatus: ScheduleStatus) {
    if (simActive) return;
    setActionError(null);
    try {
      await updateScheduleStatus(item.id, nextStatus);
      await onRefresh();
    } catch (err) {
      setActionError((err as Error).message);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget || simActive) return;
    setSubmitting(true);
    setActionError(null);
    try {
      await deleteSchedule(deleteTarget.id);
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAcceptPendingBanner(id: number) {
    setAcceptingBannerId(id);
    setActionError(null);
    try {
      await acceptHandover(id);
      await onRefresh();
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setAcceptingBannerId(null);
    }
  }

  function shiftMonth(delta: number) {
    const [y, m] = calendarMonth.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    const next = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    setCalendarMonth(next);
    setSelectedDay('');
  }

  const calendarCells = useMemo(() => {
    const [y, m] = calendarMonth.split('-').map(Number);
    const firstDay = new Date(y, m - 1, 1);
    const daysInMonth = new Date(y, m, 0).getDate();
    const startWeekday = (firstDay.getDay() + 6) % 7; // Senin = 0
    const cells: Array<{ iso: string | null; dayNum: number | null; items: ScheduleRecord[] }> = [];
    for (let i = 0; i < startWeekday; i += 1) {
      cells.push({ iso: null, dayNum: null, items: [] });
    }
    for (let d = 1; d <= daysInMonth; d += 1) {
      const iso = `${calendarMonth}-${String(d).padStart(2, '0')}`;
      const items = filtered.filter((s) => s.tanggal === iso);
      cells.push({ iso, dayNum: d, items });
    }
    return cells;
  }, [calendarMonth, filtered]);

  const [calYear, calMonthNum] = calendarMonth.split('-').map(Number);
  const calendarLabel = `${BULAN_INDONESIA[(calMonthNum || 1) - 1]} ${calYear}`;

  function handleExport(type: 'excel' | 'pdf') {
    const cfg = {
      filenameBase: `Jadwal-Kegiatan-Pondok-${todayIso()}`,
      judulLaporan: 'JADWAL KEGIATAN & AGENDA BENDAHARA PONDOK PESANTREN',
      periodeLabel:
        dateFrom || dateTo ? `${dateFrom || 'Awal'} s/d ${dateTo || 'Sekarang'}` : 'Semua Jadwal Kegiatan',
      petugasPenyusun: user.namaLengkap,
      settings,
      columns: ['Kode', 'Tanggal & Waktu', 'Nama Kegiatan', 'Kategori', 'Lokasi', 'PJ', 'Anggaran', 'Status'],
      rows: filtered.map((s) => [
        s.kodeJadwal,
        `${formatTanggalId(s.tanggal)} (${s.waktuMulai}-${s.waktuSelesai})`,
        s.namaKegiatan,
        s.kategoriKegiatan,
        s.lokasi || '-',
        s.penanggungJawab,
        formatRupiah(s.estimasiAnggaran),
        STATUS_STYLE[s.status].label,
      ]),
      ringkasan: [
        { label: 'Total Kegiatan Ditampilkan', value: `${filtered.length} kegiatan` },
        { label: 'Total Estimasi Anggaran', value: formatRupiah(stats.totalAnggaran) },
      ],
    };
    if (type === 'excel') void exportToExcel(cfg);
    else exportToPdf(cfg);
  }

  return (
    <div className="space-y-5">
      <PrintLetterhead
        settings={settings}
        judul="JADWAL KEGIATAN & AGENDA BENDAHARA PONDOK PESANTREN"
        periodeLabel={
          dateFrom || dateTo ? `${dateFrom || 'Awal'} s.d. ${dateTo || 'Sekarang'}` : 'Semua Jadwal Kegiatan'
        }
      />

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            Jadwal Kegiatan Pondok
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Penjadwalan agenda keuangan, pembayaran, penyetoran kepada pimpinan, pemeriksaan, dan kegiatan pondok
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 no-print">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 whitespace-nowrap"
          >
            <Printer className="w-4 h-4 text-slate-600 dark:text-slate-300" />
            Cetak
          </button>
          <button
            type="button"
            onClick={() => handleExport('excel')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            Ekspor Excel
          </button>
          <button
            type="button"
            onClick={() => handleExport('pdf')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 whitespace-nowrap"
          >
            <FileText className="w-4 h-4 text-rose-600 dark:text-rose-400" />
            Ekspor PDF
          </button>
          <button
            type="button"
            onClick={() => openCreate()}
            className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg whitespace-nowrap ${palette.primaryButton}`}
          >
            <Plus className="w-4 h-4" />
            Tambah Jadwal Kegiatan
          </button>
        </div>
      </div>

      <SimulationBanner
        active={simActive}
        onToggle={() => setSimActive((prev) => !prev)}
        onFillSample={() => {
          openCreate();
          fillSampleForm();
        }}
        fillLabel="Simulasi Isi Form Jadwal"
        moduleName="Jadwal Kegiatan"
      />

      {actionError && <NotificationBanner tone="danger" title="Gagal Memproses" message={actionError} />}

      {/* Banner Petugas Piket Hari Ini & Besok */}
      <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className={`w-4 h-4 ${palette.accentText}`} />
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Petugas Piket Harian
            </h2>
            <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px] font-medium text-slate-600 dark:text-slate-300">
              Jadwal Manual Petugas 3
            </span>
          </div>
          {onNavigateToPiket && (
            <button
              type="button"
              onClick={onNavigateToPiket}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Settings2 className="w-3.5 h-3.5" />
              {user.isAdmin ? 'Atur Jadwal Piket' : 'Lihat Jadwal Piket'}
            </button>
          )}
        </div>

        {(activeHandoverTarget.tomorrowStatus === 'BELUM_DIATUR' ||
          !activeHandoverTarget.recipientDetermined) && (
          <NotificationBanner
            tone="warning"
            title={
              user.isAdmin
                ? 'Jadwal Piket Besok Belum Diatur'
                : 'Penerima Serah Terima Belum Ditentukan'
            }
            message={
              user.isAdmin
                ? activeHandoverTarget.tomorrowStatus === 'LIBUR'
                  ? `Besok libur, tetapi tanggal piket berikutnya (${formatTanggalId(activeHandoverTarget.targetDate)}) belum diatur.`
                  : 'Besok belum memiliki jadwal piket. Segera atur di menu Atur Jadwal Piket.'
                : 'Jadwal piket besok belum diatur oleh Petugas 3 (Admin), sehingga penerima serah terima tugas harian belum ditentukan.'
            }
          />
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div
            className={`p-3 rounded-lg border flex items-center justify-between gap-3 ${
              activeDutyToday.isUnset
                ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/80'
                : activeDutyToday.isHoliday
                ? 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700'
                : 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/80'
            }`}
          >
            <div className="min-w-0">
              <p
                className={`text-[11px] font-semibold ${
                  activeDutyToday.isUnset
                    ? 'text-amber-700 dark:text-amber-400'
                    : activeDutyToday.isHoliday
                    ? 'text-slate-600 dark:text-slate-300'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                Petugas piket hari ini · {getIndonesianDayName(activeDutyToday.tanggal)},{' '}
                {formatTanggalId(activeDutyToday.tanggal)}
              </p>
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-0.5 truncate">
                {activeDutyToday.namaLengkap}
              </p>
              {activeDutyToday.note && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  {activeDutyToday.note}
                </p>
              )}
            </div>
            <UserCheck
              className={`w-5 h-5 shrink-0 ${
                activeDutyToday.isUnset
                  ? 'text-amber-600 dark:text-amber-400'
                  : activeDutyToday.isHoliday
                  ? 'text-slate-500 dark:text-slate-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            />
          </div>

          <div
            className={`p-3 rounded-lg border flex items-center justify-between gap-3 ${
              activeDutyTomorrow.isUnset
                ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/80'
                : activeDutyTomorrow.isHoliday
                ? 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700'
                : 'bg-sky-50/70 dark:bg-sky-950/30 border-sky-200 dark:border-sky-800/80'
            }`}
          >
            <div className="min-w-0">
              <p
                className={`text-[11px] font-semibold ${
                  activeDutyTomorrow.isUnset
                    ? 'text-amber-700 dark:text-amber-400'
                    : activeDutyTomorrow.isHoliday
                    ? 'text-slate-600 dark:text-slate-300'
                    : 'text-sky-700 dark:text-sky-400'
                }`}
              >
                Petugas piket besok · {getIndonesianDayName(activeDutyTomorrow.tanggal)},{' '}
                {formatTanggalId(activeDutyTomorrow.tanggal)}
              </p>
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-0.5 truncate">
                {activeDutyTomorrow.namaLengkap}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                {activeDutyTomorrow.isHoliday && activeHandoverTarget.recipientDetermined
                  ? `Besok libur — limpahan ke ${activeHandoverTarget.targetDuty.namaLengkap} (${formatTanggalId(activeHandoverTarget.targetDate)})`
                  : !activeHandoverTarget.recipientDetermined || activeDutyTomorrow.isUnset
                  ? 'Penerima serah terima belum ditentukan'
                  : activeDutyTomorrow.note || 'Penerima otomatis serah terima hari ini'}
              </p>
            </div>
            <ArrowRightLeft
              className={`w-5 h-5 shrink-0 ${
                activeDutyTomorrow.isUnset
                  ? 'text-amber-600 dark:text-amber-400'
                  : activeDutyTomorrow.isHoliday
                  ? 'text-slate-500 dark:text-slate-400'
                  : 'text-sky-600 dark:text-sky-400'
              }`}
            />
          </div>
        </div>
      </div>

      {myPendingHandovers.length > 0 && (
        <NotificationBanner
          tone="warning"
          title={`Anda Memiliki ${myPendingHandovers.length} Serah Terima Tugas Belum Diterima`}
          message={`Dari ${myPendingHandovers[0].dariNama} (${formatTanggalId(myPendingHandovers[0].tanggalAsal)}): ${myPendingHandovers[0].items
            .filter((i) => i.aksi !== 'SELESAI')
            .map((i) => i.namaKegiatan)
            .join(', ')}`}
          action={
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={acceptingBannerId === myPendingHandovers[0].id}
                onClick={() => void handleAcceptPendingBanner(myPendingHandovers[0].id)}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap disabled:opacity-50"
              >
                {acceptingBannerId === myPendingHandovers[0].id ? 'Mencatat...' : 'Terima'}
              </button>
              <button
                type="button"
                onClick={() => setViewMode('handovers')}
                className="px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-xs font-semibold text-amber-900 dark:text-amber-100 whitespace-nowrap"
              >
                Lihat Riwayat
              </button>
            </div>
          }
        />
      )}

      {/* Ringkasan KPI Jadwal */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Total Kegiatan</p>
          <p className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {stats.total} Agenda
          </p>
        </div>
        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Aktif / Terjadwal</p>
          <p className="mt-1 text-lg font-bold font-mono tabular-nums text-sky-700 dark:text-sky-400">
            {stats.terjadwal} Kegiatan
          </p>
        </div>
        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Sudah Selesai</p>
          <p className="mt-1 text-lg font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            {stats.selesai} Kegiatan
          </p>
        </div>
        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Estimasi Anggaran</p>
          <p className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {formatRupiah(stats.totalAnggaran)}
          </p>
        </div>
      </div>

      {/* Mode Switch & Filters */}
      <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3 no-print">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-950">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                viewMode === 'list' ? palette.navActive : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              Daftar Agenda
            </button>
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                viewMode === 'calendar' ? palette.navActive : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <CalendarDays className="w-3.5 h-3.5" />
              Kalender Bulanan
            </button>
            <button
              type="button"
              onClick={() => setViewMode('handovers')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                viewMode === 'handovers' ? palette.navActive : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              Riwayat Serah Terima
              {handovers.filter((h) => h.statusPenerimaan === 'MENUNGGU').length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-white text-[10px]">
                  {handovers.filter((h) => h.statusPenerimaan === 'MENUNGGU').length}
                </span>
              )}
            </button>
          </div>

          {viewMode !== 'handovers' && (
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Menampilkan <strong className="text-slate-800 dark:text-slate-200">{filtered.length}</strong> kegiatan
            </span>
          )}
        </div>

        {viewMode !== 'handovers' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
            <div className="sm:col-span-2 relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari kode, nama kegiatan, lokasi, PJ..."
                className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>
            <select
              value={kategoriFilter}
              onChange={(e) => setKategoriFilter(e.target.value)}
              aria-label="Filter kategori kegiatan"
              className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            >
              <option value="ALL">Semua Kategori</option>
              {KATEGORI_JADWAL_OPTIONS.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | ScheduleStatus)}
              aria-label="Filter status kegiatan"
              className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            >
              <option value="ALL">Semua Status</option>
              <option value="TERJADWAL">Terjadwal</option>
              <option value="BERLANGSUNG">Berlangsung</option>
              <option value="SELESAI">Selesai</option>
              <option value="DITUNDA">Ditunda</option>
            </select>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              aria-label="Dari tanggal"
              className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              aria-label="Sampai tanggal"
              className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>
        )}
      </div>

      {/* Riwayat Serah Terima View */}
      {viewMode === 'handovers' && (
        <RiwayatSerahTerimaPanel
          handovers={handovers}
          user={user}
          settings={settings}
          onRefresh={onRefresh}
        />
      )}

      {/* Calendar View */}
      {viewMode === 'calendar' && (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-emerald-600" />
              Kalender Kegiatan — {calendarLabel}
            </h2>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                aria-label="Bulan sebelumnya"
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setCalendarMonth(todayIso().slice(0, 7))}
                className="px-2.5 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Bulan Ini
              </button>
              <button
                type="button"
                onClick={() => shiftMonth(1)}
                aria-label="Bulan berikutnya"
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="overflow-x-auto pb-1">
            <div className="min-w-[600px] space-y-1.5">
              <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                {['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map((d) => (
                  <div key={d} className="py-1">
                    {d}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-1.5">
                {calendarCells.map((cell, idx) =>
                  cell.iso === null ? (
                    <div key={`empty-${idx}`} className="min-h-[82px] rounded-lg bg-slate-50/50 dark:bg-slate-950/30" />
                  ) : (
                    <div
                      key={cell.iso}
                      onClick={() => setSelectedDay(cell.iso === selectedDay ? '' : cell.iso!)}
                      className={`min-h-[82px] rounded-lg border p-1.5 text-left cursor-pointer transition-colors ${
                        selectedDay === cell.iso
                          ? 'border-emerald-500 bg-emerald-50/60 dark:bg-emerald-950/30'
                          : cell.iso === todayIso()
                            ? 'border-sky-300 dark:border-sky-700 bg-sky-50/40 dark:bg-sky-950/20'
                            : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                          {cell.dayNum}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openCreate(cell.iso!);
                          }}
                          title={`Tambah kegiatan pada ${formatTanggalId(cell.iso)}`}
                          className="text-[10px] text-slate-400 hover:text-emerald-600 px-1"
                        >
                          +
                        </button>
                      </div>
                      <div className="mt-1 space-y-1">
                        {cell.items.slice(0, 2).map((evItem) => (
                          <div
                            key={evItem.id}
                            className={`px-1.5 py-0.5 rounded text-[10px] font-medium truncate border ${STATUS_STYLE[evItem.status].cls}`}
                            title={`${evItem.waktuMulai} · ${evItem.namaKegiatan}`}
                          >
                            {evItem.waktuMulai} {evItem.namaKegiatan}
                          </div>
                        ))}
                        {cell.items.length > 2 && (
                          <p className="text-[10px] text-slate-500 px-1">+{cell.items.length - 2} lainnya</p>
                        )}
                      </div>
                    </div>
                  )
                )}
              </div>
            </div>
          </div>

          {selectedDay && (
            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                  Agenda Tanggal {formatTanggalId(selectedDay)}
                </p>
                <button
                  type="button"
                  onClick={() => openCreate(selectedDay)}
                  className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                >
                  + Tambah di Tanggal Ini
                </button>
              </div>
              {filtered.filter((s) => s.tanggal === selectedDay).length === 0 ? (
                <p className="text-xs text-slate-500">Belum ada kegiatan terjadwal pada tanggal ini.</p>
              ) : (
                <div className="space-y-1.5">
                  {filtered
                    .filter((s) => s.tanggal === selectedDay)
                    .map((s) => (
                      <div key={s.id} className="flex items-center justify-between gap-2 text-xs bg-white dark:bg-slate-900 p-2 rounded border border-slate-200 dark:border-slate-800">
                        <div>
                          <span className="font-mono text-slate-500 mr-2">{s.waktuMulai}-{s.waktuSelesai}</span>
                          <span className="font-semibold text-slate-900 dark:text-slate-100">{s.namaKegiatan}</span>
                          <span className="text-slate-500 ml-2">({s.lokasi || 'Pondok'})</span>
                        </div>
                        <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${STATUS_STYLE[s.status].cls}`}>
                          {STATUS_STYLE[s.status].label}
                        </span>
                      </div>
                    ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* List Table (tampil di mode Daftar Agenda atau Kalender) */}
      {viewMode !== 'handovers' && (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
          {filtered.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400 space-y-2">
              <p>Belum ada jadwal kegiatan yang tercatat atau cocok dengan filter.</p>
              <button
                type="button"
                onClick={() => openCreate()}
                className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
              >
                + Buat Jadwal Kegiatan Pertama
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500 dark:text-slate-400">
                    <th className="px-4 py-3 font-medium">Kode &amp; Tanggal</th>
                    <th className="px-4 py-3 font-medium">Kegiatan &amp; Lokasi</th>
                    <th className="px-4 py-3 font-medium">Penanggung Jawab</th>
                    <th className="px-4 py-3 font-medium text-right">Estimasi Anggaran</th>
                    <th className="px-4 py-3 font-medium">Frekuensi &amp; Status</th>
                    <th className="px-4 py-3 font-medium text-right no-print">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filtered.map((item) => {
                    const over3Days = item.status !== 'SELESAI' && isTaskDelayedOver3Days(item);
                    const overdueDays = getTaskOverdueDays(item);
                    return (
                      <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 align-top">
                        <td className="px-4 py-3 whitespace-nowrap">
                          <p className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-200">
                            {item.kodeJadwal}
                          </p>
                          <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                            {formatTanggalId(item.tanggal)}
                          </p>
                          <p className="text-[11px] text-slate-500 inline-flex items-center gap-1 mt-0.5">
                            <Clock className="w-3 h-3" />
                            {item.waktuMulai} – {item.waktuSelesai}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="font-semibold text-slate-900 dark:text-slate-100">{item.namaKegiatan}</p>
                            {item.belumDiserahkan && (
                              <span className="px-2 py-0.5 rounded bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-[10px] font-semibold">
                                Belum diserahkan
                              </span>
                            )}
                            {over3Days && (
                              <span className="px-2 py-0.5 rounded bg-rose-600 text-white text-[10px] font-semibold inline-flex items-center gap-1">
                                <AlertTriangle className="w-3 h-3" />
                                Tertunda &gt; 3 Hari ({overdueDays} hr)
                              </span>
                            )}
                          </div>
                          {item.limpahanDariNama && item.limpahanDariTanggal && (
                            <p className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                              <ArrowRightLeft className="w-3 h-3 shrink-0" />
                              {formatLimpahanLabel(item.limpahanDariNama, item.limpahanDariTanggal)}
                            </p>
                          )}
                          <p className="text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-1 mt-0.5">
                            <Tag className="w-3 h-3 shrink-0" />
                            {item.kategoriKegiatan}
                          </p>
                          {item.lokasi && (
                            <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1 mt-0.5">
                              <MapPin className="w-3 h-3 shrink-0" />
                              {item.lokasi}
                            </p>
                          )}
                          {item.catatanSerahTerima && (
                            <p className="text-xs text-amber-800 dark:text-amber-300 mt-1">
                              Catatan Serah Terima: {item.catatanSerahTerima}
                            </p>
                          )}
                          {item.catatan && (
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">{item.catatan}</p>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300">
                          <span className="inline-flex items-center gap-1">
                            <User className="w-3.5 h-3.5 text-slate-400" />
                            {item.penanggungJawab}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {item.estimasiAnggaran > 0 ? formatRupiah(item.estimasiAnggaran) : '—'}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap space-y-1">
                          <span
                            className={`inline-block px-2 py-0.5 rounded border text-[11px] font-semibold ${STATUS_STYLE[item.status].cls}`}
                          >
                            {STATUS_STYLE[item.status].label}
                          </span>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                            <Repeat className="w-3 h-3 shrink-0" />
                            Rutin: {FREQ_LABEL[item.frekuensi]}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-right no-print whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {!simActive && item.status !== 'SELESAI' && (
                              <button
                                type="button"
                                onClick={() => void handleQuickStatus(item, 'SELESAI')}
                                title="Tandai Selesai"
                                aria-label={`Tandai selesai ${item.kodeJadwal}`}
                                className="p-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400"
                              >
                                <CheckCircle2 className="w-4 h-4" />
                              </button>
                            )}
                            {!simActive && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEdit(item)}
                                  title="Ubah Jadwal"
                                  aria-label={`Ubah ${item.kodeJadwal}`}
                                  className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                  <Edit3 className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(item)}
                                  title="Hapus Jadwal"
                                  aria-label={`Hapus ${item.kodeJadwal}`}
                                  className="p-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Add / Edit Modal */}
      <Modal
        open={formOpen}
        title={editing ? `Ubah Jadwal (${editing.kodeJadwal})` : 'Tambah Jadwal Kegiatan Pondok'}
        subtitle="Atur tanggal, jam pelaksanaan, penanggung jawab, serta estimasi anggaran kegiatan."
        onClose={() => setFormOpen(false)}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {!editing && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={fillSampleForm}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-medium"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Isi Contoh Simulasi
              </button>
            </div>
          )}

          {formError && (
            <div role="alert" className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
              {formError}
            </div>
          )}

          <div>
            <label htmlFor="jdw-nama" className="block text-xs font-medium mb-1">
              Nama Kegiatan
            </label>
            <input
              id="jdw-nama"
              type="text"
              required
              minLength={3}
              value={namaKegiatan}
              onChange={(e) => setNamaKegiatan(e.target.value)}
              placeholder="Contoh: Penyerahan Laporan & Setoran kepada Pimpinan"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="jdw-kat" className="block text-xs font-medium mb-1">
                Kategori Kegiatan
              </label>
              <select
                id="jdw-kat"
                value={kategoriKegiatan}
                onChange={(e) => setKategoriKegiatan(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {KATEGORI_JADWAL_OPTIONS.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="jdw-tgl" className="block text-xs font-medium mb-1">
                Tanggal Pelaksanaan
              </label>
              <input
                id="jdw-tgl"
                type="date"
                required
                value={tanggal}
                onChange={(e) => setTanggal(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label htmlFor="jdw-mulai" className="block text-xs font-medium mb-1">
                Waktu Mulai
              </label>
              <input
                id="jdw-mulai"
                type="time"
                required
                value={waktuMulai}
                onChange={(e) => setWaktuMulai(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label htmlFor="jdw-selesai" className="block text-xs font-medium mb-1">
                Waktu Selesai
              </label>
              <input
                id="jdw-selesai"
                type="time"
                required
                value={waktuSelesai}
                onChange={(e) => setWaktuSelesai(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label htmlFor="jdw-lokasi" className="block text-xs font-medium mb-1">
                Lokasi Pelaksanaan
              </label>
              <input
                id="jdw-lokasi"
                type="text"
                value={lokasi}
                onChange={(e) => setLokasi(e.target.value)}
                placeholder="Contoh: Kantor Pengasuh / Aula Pondok"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label htmlFor="jdw-pj" className="block text-xs font-medium mb-1">
                Penanggung Jawab
              </label>
              <input
                id="jdw-pj"
                type="text"
                required
                value={penanggungJawab}
                onChange={(e) => setPenanggungJawab(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label htmlFor="jdw-anggaran" className="block text-xs font-medium mb-1">
                Estimasi Anggaran (Rp, Opsional)
              </label>
              <RupiahInput
                id="jdw-anggaran"
                value={estimasiAnggaran}
                onChange={setEstimasiAnggaran}
                placeholder="0"
              />
            </div>
            <div>
              <label htmlFor="jdw-freq" className="block text-xs font-medium mb-1">
                Pengulangan / Frekuensi
              </label>
              <select
                id="jdw-freq"
                value={frekuensi}
                onChange={(e) => setFrekuensi(e.target.value as ScheduleFrequency)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="SEKALI">Sekali</option>
                <option value="HARIAN">Harian</option>
                <option value="MINGGUAN">Mingguan</option>
                <option value="BULANAN">Bulanan</option>
                <option value="TAHUNAN">Tahunan</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="jdw-status" className="block text-xs font-medium mb-1">
              Status Kegiatan
            </label>
            <select
              id="jdw-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as ScheduleStatus)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="TERJADWAL">Terjadwal</option>
              <option value="BERLANGSUNG">Sedang Berlangsung</option>
              <option value="SELESAI">Selesai</option>
              <option value="DITUNDA">Ditunda</option>
            </select>
          </div>

          <div>
            <label htmlFor="jdw-catatan" className="block text-xs font-medium mb-1">
              Catatan / Agenda Rinci
            </label>
            <textarea
              id="jdw-catatan"
              rows={2}
              value={catatan}
              onChange={(e) => setCatatan(e.target.value)}
              placeholder="Detail persiapan, dokumen yang harus dibawa, atau keterangan anggaran..."
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>

          <div className="pt-2 flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="px-4 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className={`px-4 py-2 text-sm font-semibold rounded-lg ${palette.primaryButton}`}
            >
              {submitting ? 'Menyimpan...' : editing ? 'Simpan Perubahan' : 'Simpan Jadwal'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Hapus Jadwal Kegiatan"
        message={`Apakah Anda yakin ingin menghapus jadwal "${deleteTarget?.namaKegiatan || ''}" (${deleteTarget?.kodeJadwal || ''})?`}
        confirmLabel="Hapus Jadwal"
        tone="rose"
        loading={submitting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
