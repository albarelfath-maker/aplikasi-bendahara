import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowRightLeft,
  ArrowUpRight,
  BarChart3,
  BellRing,
  Building2,
  CalendarDays,
  CalendarRange,
  CheckCircle2,
  Database,
  Landmark,
  Lock,
  PieChart,
  Plus,
  Receipt,
  Scale,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  Unlock,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import { classifyUpcomingSchedules } from './AgendaNotificationBell';
import {
  ArrearsTrendChart,
  BalanceTrendChart,
  InfakBreakdownChart,
  MethodSplitChart,
  MonthlyCashflowChart,
} from './Charts';
import { NotificationBanner } from './PesantrenCrest';
import { SimulationBanner } from './SimulationBanner';
import {
  filterByDateRange,
  formatRupiah,
  formatTanggalId,
  getDashboardDateRange,
  scanAuditFindings,
} from '../shared/accounting';
import { buildSimulationDataset } from '../shared/simulationData';
import { getIndonesianDayName, isTaskDelayedOver3Days } from '../shared/handover';
import { getThemePalette } from '../utils/themeUtils';
import type { OverviewPayload } from '../utils/api';
import type { DashboardPeriodPreset, UserSessionInfo } from '../shared/types';

export interface DashboardNavigationOptions {
  statusFilter?: string;
  reportType?: string;
}

interface DashboardViewProps {
  data: OverviewPayload;
  user: UserSessionInfo;
  onNavigate: (tab: string, options?: DashboardNavigationOptions) => void;
  onLoadSopSample: () => Promise<void>;
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

const PRESET_OPTIONS: Array<{ id: DashboardPeriodPreset; label: string }> = [
  { id: 'today', label: 'Hari Ini' },
  { id: 'week', label: 'Minggu Ini' },
  { id: 'month', label: 'Bulan Ini' },
  { id: 'year', label: 'Tahun Ini' },
  { id: 'custom', label: 'Rentang Khusus' },
];

export function DashboardView({
  data,
  user,
  onNavigate,
  onLoadSopSample,
}: DashboardViewProps) {
  const palette = getThemePalette(data.settings.warnaUtama);
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const [simActive, setSimActive] = useState(false);

  const [periodPreset, setPeriodPreset] = useState<DashboardPeriodPreset>('year');
  const [customFrom, setCustomFrom] = useState<string>(() => `${todayIso.slice(0, 4)}-01-01`);
  const [customTo, setCustomTo] = useState<string>(() => todayIso);
  const [seeding, setSeeding] = useState(false);
  const [seedError, setSeedError] = useState<string | null>(null);

  const simData = useMemo(() => buildSimulationDataset(data.settings), [data.settings]);
  const activeReceiptsAll = simActive ? simData.receipts : data.receipts;
  const activeExpensesAll = simActive ? simData.expenses : data.expenses;
  const activeDepositsAll = simActive ? simData.deposits : data.deposits;
  const activeArrearsAll = simActive ? simData.arrears : data.arrears;
  const activeInspectionsAll = simActive ? simData.inspections : data.inspections;
  const activeReconAll = simActive ? simData.reconciliations : data.reconciliations;
  const activeSchedulesAll = simActive ? simData.schedules : (data.schedules || []);
  const activeSummary = simActive ? simData.summary : data.summary;

  const activeRange = useMemo(
    () => getDashboardDateRange(periodPreset, todayIso, customFrom, customTo),
    [periodPreset, todayIso, customFrom, customTo]
  );

  const chartYear = useMemo(() => {
    const yrs = new Set<string>([todayIso.slice(0, 4)]);
    for (const r of activeReceiptsAll) yrs.add(r.tanggal.slice(0, 4));
    for (const e of activeExpensesAll) yrs.add(e.tanggal.slice(0, 4));
    const targetYr = activeRange.dateTo.slice(0, 4);
    return yrs.has(targetYr) ? targetYr : Array.from(yrs).sort((a, b) => b.localeCompare(a))[0];
  }, [activeRange.dateTo, activeReceiptsAll, activeExpensesAll, todayIso]);

  const periodReceipts = useMemo(
    () =>
      filterByDateRange(
        activeReceiptsAll.filter((r) => !r.isVoided && r.statusVerifikasi === 'TERVERIFIKASI'),
        (r) => r.tanggal,
        activeRange.dateFrom,
        activeRange.dateTo
      ),
    [activeReceiptsAll, activeRange.dateFrom, activeRange.dateTo]
  );

  const periodExpenses = useMemo(
    () =>
      filterByDateRange(
        activeExpensesAll.filter((e) => !e.isVoided && e.statusPemeriksaan === 'TERVERIFIKASI'),
        (e) => e.tanggal,
        activeRange.dateFrom,
        activeRange.dateTo
      ),
    [activeExpensesAll, activeRange.dateFrom, activeRange.dateTo]
  );

  const periodDeposits = useMemo(
    () =>
      filterByDateRange(
        activeDepositsAll.filter((d) => d.statusPemeriksaan === 'TERVERIFIKASI'),
        (d) => d.tanggal,
        activeRange.dateFrom,
        activeRange.dateTo
      ),
    [activeDepositsAll, activeRange.dateFrom, activeRange.dateTo]
  );

  const totalPenerimaanPeriode = periodReceipts.reduce((acc, r) => acc + r.nominal, 0);
  const totalPengeluaranPeriode = periodExpenses.reduce((acc, e) => acc + e.nominal, 0);
  const totalSetoranPeriode = periodDeposits.reduce((acc, d) => acc + d.nominal, 0);

  const totalTunaiPeriode = periodReceipts
    .filter((r) => r.metodePembayaran === 'TUNAI')
    .reduce((acc, r) => acc + r.nominal, 0);
  const totalTransferPeriode = periodReceipts
    .filter((r) => r.metodePembayaran === 'TRANSFER')
    .reduce((acc, r) => acc + r.nominal, 0);

  const jenisBreakdown = useMemo(() => {
    const map = new Map<string, { jenis: string; total: number; count: number }>();
    for (const r of periodReceipts) {
      const cur = map.get(r.jenisPenerimaan) || { jenis: r.jenisPenerimaan, total: 0, count: 0 };
      cur.total += r.nominal;
      cur.count += 1;
      map.set(r.jenisPenerimaan, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [periodReceipts]);

  const monthlySeries = useMemo(() => {
    let runningSaldo = 0;
    for (const r of activeReceiptsAll) {
      if (!r.isVoided && r.statusVerifikasi === 'TERVERIFIKASI' && r.tanggal.slice(0, 4) < chartYear) {
        runningSaldo += r.nominal;
      }
    }
    for (const e of activeExpensesAll) {
      if (!e.isVoided && e.statusPemeriksaan === 'TERVERIFIKASI' && e.tanggal.slice(0, 4) < chartYear) {
        runningSaldo -= e.nominal;
      }
    }
    for (const d of activeDepositsAll) {
      if (d.statusPemeriksaan === 'TERVERIFIKASI' && d.tanggal.slice(0, 4) < chartYear) {
        runningSaldo -= d.nominal;
      }
    }

    return SHORT_MONTHS.map((label, idx) => {
      const mStr = `${chartYear}-${String(idx + 1).padStart(2, '0')}`;
      const penerimaan = activeReceiptsAll
        .filter((r) => !r.isVoided && r.statusVerifikasi === 'TERVERIFIKASI' && r.tanggal.startsWith(mStr))
        .reduce((sum, r) => sum + r.nominal, 0);
      const pengeluaran = activeExpensesAll
        .filter((e) => !e.isVoided && e.statusPemeriksaan === 'TERVERIFIKASI' && e.tanggal.startsWith(mStr))
        .reduce((sum, e) => sum + e.nominal, 0);
      const setoranPimpinan = activeDepositsAll
        .filter((d) => d.statusPemeriksaan === 'TERVERIFIKASI' && d.tanggal.startsWith(mStr))
        .reduce((sum, d) => sum + d.nominal, 0);
      runningSaldo += penerimaan - pengeluaran - setoranPimpinan;
      return { monthIndex: idx, label, penerimaan, pengeluaran, saldoAkhir: runningSaldo };
    });
  }, [activeReceiptsAll, activeExpensesAll, activeDepositsAll, chartYear]);

  const arrearsMonthly = useMemo(() => {
    return SHORT_MONTHS.map((label, idx) => {
      const mStr = `${chartYear}-${String(idx + 1).padStart(2, '0')}`;
      const rows = activeArrearsAll.filter((a) => a.tanggalPencatatan.startsWith(mStr));
      return {
        label,
        sisa: rows.reduce((s, r) => s + r.sisaTunggakan, 0),
        dibayar: rows.reduce((s, r) => s + r.nominalDibayar, 0),
      };
    });
  }, [activeArrearsAll, chartYear]);

  const activeArrears = activeArrearsAll.filter((a) => a.statusPembayaran !== 'LUNAS');
  const totalNominalTunggakan = activeArrears.reduce((s, a) => s + a.sisaTunggakan, 0);
  const latestInspection = activeInspectionsAll[0] || null;
  const upcomingSchedules = useMemo(
    () =>
      activeSchedulesAll
        .filter((s) => s.status === 'TERJADWAL' || s.status === 'BERLANGSUNG')
        .sort((a, b) => a.tanggal.localeCompare(b.tanggal) || a.waktuMulai.localeCompare(b.waktuMulai)),
    [activeSchedulesAll]
  );

  const agendaAlerts = useMemo(
    () => classifyUpcomingSchedules(activeSchedulesAll),
    [activeSchedulesAll]
  );
  const urgentAgendas = useMemo(
    () => agendaAlerts.filter((a) => a.urgency === 'TERLAMBAT' || a.urgency === 'HARI_INI'),
    [agendaAlerts]
  );

  const auditScan = useMemo(
    () =>
      scanAuditFindings({
        receipts: activeReceiptsAll,
        expenses: activeExpensesAll,
        deposits: activeDepositsAll,
        arrears: activeArrearsAll,
        reconciliations: activeReconAll,
      }),
    [activeReceiptsAll, activeExpensesAll, activeDepositsAll, activeArrearsAll, activeReconAll]
  );

  const unresolvedReconCount = activeReconAll.filter(
    (rec) => rec.statusPenyelesaian !== 'SELESAI'
  ).length;

  const delayedOver3DaysCount = useMemo(
    () =>
      activeSchedulesAll.filter(
        (s) => s.status !== 'SELESAI' && isTaskDelayedOver3Days(s)
      ).length,
    [activeSchedulesAll]
  );

  const pendingHandoverCount = useMemo(
    () => (data.handovers || []).filter((h) => h.statusPenerimaan === 'MENUNGGU').length,
    [data.handovers]
  );

  const isLedgerEmpty =
    !simActive &&
    data.receipts.length === 0 &&
    data.expenses.length === 0 &&
    data.deposits.length === 0 &&
    data.arrears.length === 0;

  async function handleSeed() {
    setSeeding(true);
    setSeedError(null);
    try {
      await onLoadSopSample();
    } catch (err) {
      setSeedError((err as Error).message);
    } finally {
      setSeeding(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Sambutan & Identitas Lembaga */}
      <div
        className={`rounded-2xl p-4 sm:p-5 border ${palette.accentBorder} ${palette.accentSoftBg} flex flex-col lg:flex-row lg:items-center justify-between gap-3`}
      >
        <div className="space-y-1 max-w-3xl">
          <p className={`text-[11px] font-semibold uppercase tracking-wide ${palette.accentText}`}>
            {data.settings.kalimatSambutan} · {data.settings.infoBendahara}
          </p>
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100">
            Dashboard Keuangan Bendahara
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-300 italic">
            &ldquo;{data.settings.pesanMotivasi}&rdquo;
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('penerimaan')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shadow-xs ${palette.primaryButton}`}
          >
            <Plus className="w-3.5 h-3.5" />
            Catat Penerimaan
          </button>
          <button
            type="button"
            onClick={() => onNavigate('pengeluaran')}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Catat Pengeluaran
          </button>
          <button
            type="button"
            onClick={() => onNavigate('jadwal')}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <CalendarDays className="w-3.5 h-3.5" />
            Jadwal Kegiatan
          </button>
        </div>
      </div>

      <SimulationBanner
        active={simActive}
        onToggle={() => setSimActive((prev) => !prev)}
        moduleName="Dashboard Keuangan"
        description={
          simActive
            ? 'Menampilkan data simulasi lengkap pada kotak ringkasan, grafik, dan jadwal tanpa menyentuh database asli.'
            : 'Aktifkan untuk melihat pratinjau penuh dashboard & grafik menggunakan data simulasi.'
        }
      />

      {/* Filter Periode Interaktif */}
      <div className="px-4 py-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          <CalendarRange className={`w-4 h-4 shrink-0 ${palette.accentText}`} />
          <span>
            Periode aktif:{' '}
            <strong className="text-slate-900 dark:text-slate-100">{activeRange.label}</strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {PRESET_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setPeriodPreset(opt.id)}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                periodPreset === opt.id
                  ? palette.navActive
                  : 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {opt.label}
            </button>
          ))}

          {periodPreset === 'custom' && (
            <div className="flex flex-wrap items-center gap-1.5 pl-1">
              <input
                type="date"
                aria-label="Tanggal mulai dashboard"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="px-2 py-1 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <span className="text-xs text-slate-400">s/d</span>
              <input
                type="date"
                aria-label="Tanggal selesai dashboard"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="px-2 py-1 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          )}
        </div>
      </div>

      {seedError && <NotificationBanner tone="danger" title="Gagal Memuat Simulasi" message={seedError} />}

      {isLedgerEmpty && (
        <NotificationBanner
          tone="info"
          title="Buku Keuangan Siap Digunakan (Saldo Awal Rp0)"
          message="Belum ada transaksi yang tercatat. Catat transaksi pertama melalui menu Penerimaan, atau muat data uji coba skenario SOP tiga petugas untuk memverifikasi rumus pembukuan."
          action={
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate('penerimaan')}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap ${palette.primaryButton}`}
              >
                Catat Transaksi Pertama
              </button>
              <button
                type="button"
                onClick={handleSeed}
                disabled={seeding}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg border border-sky-300 dark:border-sky-700 bg-white dark:bg-slate-900 text-sky-900 dark:text-sky-100 hover:bg-sky-50 dark:hover:bg-slate-800 whitespace-nowrap disabled:opacity-50"
              >
                <Database className="w-3.5 h-3.5" />
                {seeding ? 'Memuat Data Uji...' : 'Muat Simulasi Uji SOP'}
              </button>
            </div>
          }
        />
      )}

      {urgentAgendas.length > 0 && (
        <NotificationBanner
          tone="warning"
          title={`Pengingat Agenda: ${urgentAgendas.length} Jadwal Hari Ini / Melewati Batas Waktu`}
          message={`${urgentAgendas[0].schedule.namaKegiatan} (${formatTanggalId(urgentAgendas[0].schedule.tanggal)} pukul ${urgentAgendas[0].schedule.waktuMulai}).`}
          action={
            <button
              type="button"
              onClick={() => onNavigate('jadwal')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold whitespace-nowrap"
            >
              <BellRing className="w-3.5 h-3.5" />
              Buka Jadwal Kegiatan
            </button>
          }
        />
      )}

      {/* Petugas Piket Hari Ini & Besok */}
      {(data.dutyToday || data.dutyTomorrow) && (
        <div className="space-y-3">
          {data.handoverTarget && data.handoverTarget.tomorrowStatus === 'BELUM_DIATUR' && (
            <NotificationBanner
              tone="warning"
              title={
                user.isAdmin
                  ? 'Jadwal Piket Besok Belum Diatur'
                  : 'Penerima Serah Terima Belum Ditentukan'
              }
              message={
                user.isAdmin
                  ? `Jadwal piket untuk besok (${getIndonesianDayName(data.handoverTarget.targetDate)}, ${formatTanggalId(data.handoverTarget.targetDate)}) belum diatur. Segera tetapkan petugas piket agar penerima serah terima tugas jelas.`
                  : 'Jadwal piket besok belum diatur oleh Petugas 3 (Admin), sehingga penerima serah terima tugas harian belum ditentukan.'
              }
              action={
                <button
                  type="button"
                  onClick={() => onNavigate('piket')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold whitespace-nowrap"
                >
                  <CalendarDays className="w-3.5 h-3.5" />
                  {user.isAdmin ? 'Atur Jadwal Piket' : 'Lihat Jadwal Piket'}
                </button>
              }
            />
          )}

          {data.handoverTarget &&
            data.handoverTarget.tomorrowStatus === 'LIBUR' &&
            !data.handoverTarget.recipientDetermined && (
              <NotificationBanner
                tone="warning"
                title={
                  user.isAdmin
                    ? 'Hari Piket Berikutnya Setelah Libur Belum Diatur'
                    : 'Penerima Serah Terima Belum Ditentukan'
                }
                message={
                  user.isAdmin
                    ? `Besok libur, tetapi tanggal piket berikutnya (${formatTanggalId(data.handoverTarget.targetDate)}) belum diatur.`
                    : 'Besok libur dan tanggal piket berikutnya belum diatur oleh Petugas 3, sehingga penerima serah terima belum ditentukan.'
                }
                action={
                  <button
                    type="button"
                    onClick={() => onNavigate('piket')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold whitespace-nowrap"
                  >
                    <CalendarDays className="w-3.5 h-3.5" />
                    {user.isAdmin ? 'Atur Jadwal Piket' : 'Lihat Jadwal Piket'}
                  </button>
                }
              />
            )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {data.dutyToday && (
              <button
                type="button"
                onClick={() => onNavigate('piket')}
                className={`text-left p-3.5 rounded-xl bg-white dark:bg-slate-900 border hover:shadow-xs transition-all flex items-center justify-between gap-3 cursor-pointer ${
                  data.dutyToday.isUnset
                    ? 'border-amber-300 dark:border-amber-800'
                    : data.dutyToday.isHoliday
                    ? 'border-slate-200 dark:border-slate-700'
                    : 'border-emerald-200 dark:border-emerald-800/80'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                      data.dutyToday.isUnset
                        ? 'bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300'
                        : data.dutyToday.isHoliday
                        ? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        : 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                    }`}
                  >
                    <UserCheck className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`text-[11px] font-semibold ${
                          data.dutyToday.isUnset
                            ? 'text-amber-700 dark:text-amber-400'
                            : data.dutyToday.isHoliday
                            ? 'text-slate-600 dark:text-slate-300'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        Petugas piket hari ini
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-medium text-slate-600 dark:text-slate-300">
                        {getIndonesianDayName(data.dutyToday.tanggal)}, {formatTanggalId(data.dutyToday.tanggal)}
                      </span>
                    </div>
                    <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate mt-0.5">
                      {data.dutyToday.namaLengkap}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {data.dutyToday.isHoliday
                        ? 'Hari libur (tidak ada jadwal piket)'
                        : data.dutyToday.isUnset
                        ? 'Belum ditetapkan Petugas 3'
                        : 'Jadwal Manual Petugas 3'}
                      {data.dutyToday.note ? ` · ${data.dutyToday.note}` : ''}
                      {delayedOver3DaysCount > 0 && ` · ${delayedOver3DaysCount} tugas tertunda > 3 hari`}
                    </p>
                  </div>
                </div>
                <span className={`text-xs font-semibold shrink-0 inline-flex items-center gap-0.5 ${palette.accentText}`}>
                  Piket <ArrowRight className="w-3 h-3" />
                </span>
              </button>
            )}

            {data.dutyTomorrow && (
              <button
                type="button"
                onClick={() => onNavigate('piket')}
                className={`text-left p-3.5 rounded-xl bg-white dark:bg-slate-900 border hover:shadow-xs transition-all flex items-center justify-between gap-3 cursor-pointer ${
                  data.dutyTomorrow.isUnset
                    ? 'border-amber-300 dark:border-amber-800'
                    : data.dutyTomorrow.isHoliday
                    ? 'border-slate-200 dark:border-slate-700'
                    : 'border-slate-200 dark:border-slate-800 hover:border-sky-300 dark:hover:border-sky-700'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                      data.dutyTomorrow.isUnset
                        ? 'bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300'
                        : data.dutyTomorrow.isHoliday
                        ? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        : 'bg-sky-100 dark:bg-sky-950 text-sky-700 dark:text-sky-300'
                    }`}
                  >
                    <Users className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`text-[11px] font-semibold ${
                          data.dutyTomorrow.isUnset
                            ? 'text-amber-700 dark:text-amber-400'
                            : data.dutyTomorrow.isHoliday
                            ? 'text-slate-600 dark:text-slate-300'
                            : 'text-sky-700 dark:text-sky-400'
                        }`}
                      >
                        Petugas piket besok
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-medium text-slate-600 dark:text-slate-300">
                        {getIndonesianDayName(data.dutyTomorrow.tanggal)}, {formatTanggalId(data.dutyTomorrow.tanggal)}
                      </span>
                    </div>
                    <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate mt-0.5">
                      {data.dutyTomorrow.namaLengkap}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {data.dutyTomorrow.isHoliday && data.handoverTarget?.recipientDetermined
                        ? `Besok libur — limpahan ke ${data.handoverTarget.targetDuty.namaLengkap} (${formatTanggalId(data.handoverTarget.targetDate)})`
                        : !data.handoverTarget?.recipientDetermined || data.dutyTomorrow.isUnset
                        ? 'Penerima serah terima belum ditentukan'
                        : `Penerima serah terima hari ini${data.dutyTomorrow.note ? ` · ${data.dutyTomorrow.note}` : ''}`}
                      {pendingHandoverCount > 0 && ` · ${pendingHandoverCount} menunggu diterima`}
                    </p>
                  </div>
                </div>
                <span className={`text-xs font-semibold shrink-0 inline-flex items-center gap-0.5 ${palette.accentText}`}>
                  {user.isAdmin ? 'Atur Piket' : 'Jadwal Piket'} <ArrowRight className="w-3 h-3" />
                </span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* 8 Kotak KPI Ringkas & Rapi (Seluruh Kotak Dapat Diklik) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* 1. Total Penerimaan */}
        <button
          type="button"
          onClick={() => onNavigate('penerimaan')}
          className="text-left p-3.5 rounded-xl bg-gradient-to-br from-white to-emerald-50/80 dark:from-slate-900 dark:to-emerald-950/70 border border-emerald-200 dark:border-emerald-800/80 shadow-xs hover:shadow-sm hover:-translate-y-0.5 transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-emerald-900 dark:text-emerald-200 truncate">
              Total Penerimaan
            </span>
            <div className="w-7 h-7 rounded-lg bg-emerald-100 dark:bg-emerald-900/70 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
              <ArrowUpRight className="w-3.5 h-3.5" />
            </div>
          </div>
          <p className="mt-1.5 text-base sm:text-lg font-bold font-mono tabular-nums text-emerald-800 dark:text-emerald-300">
            {formatRupiah(totalPenerimaanPeriode)}
          </p>
          <p className="mt-1 text-[11px] text-emerald-700 dark:text-emerald-400 flex items-center justify-between gap-1">
            <span>{periodReceipts.length} tercatat sah</span>
            <span className="inline-flex items-center gap-0.5 font-medium opacity-80 group-hover:opacity-100">
              Buka <ArrowRight className="w-3 h-3" />
            </span>
          </p>
        </button>

        {/* 2. Total Pengeluaran */}
        <button
          type="button"
          onClick={() => onNavigate('pengeluaran')}
          className="text-left p-3.5 rounded-xl bg-gradient-to-br from-white to-rose-50/80 dark:from-slate-900 dark:to-rose-950/70 border border-rose-200 dark:border-rose-800/80 shadow-xs hover:shadow-sm hover:-translate-y-0.5 transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-rose-900 dark:text-rose-200 truncate">
              Total Pengeluaran
            </span>
            <div className="w-7 h-7 rounded-lg bg-rose-100 dark:bg-rose-900/70 text-rose-700 dark:text-rose-300 flex items-center justify-center shrink-0">
              <ArrowDownRight className="w-3.5 h-3.5" />
            </div>
          </div>
          <p className="mt-1.5 text-base sm:text-lg font-bold font-mono tabular-nums text-rose-700 dark:text-rose-300">
            {formatRupiah(totalPengeluaranPeriode)}
          </p>
          <p className="mt-1 text-[11px] text-rose-700 dark:text-rose-400 flex items-center justify-between gap-1">
            <span>{periodExpenses.length} tercatat sah</span>
            <span className="inline-flex items-center gap-0.5 font-medium opacity-80 group-hover:opacity-100">
              Buka <ArrowRight className="w-3 h-3" />
            </span>
          </p>
        </button>

        {/* 3. Saldo Kas Tunai */}
        <button
          type="button"
          onClick={() => onNavigate('bku')}
          className="text-left p-3.5 rounded-xl bg-gradient-to-br from-white to-teal-50/80 dark:from-slate-900 dark:to-teal-950/70 border border-teal-200 dark:border-teal-800/80 shadow-xs hover:shadow-sm hover:-translate-y-0.5 transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-teal-900 dark:text-teal-200 truncate">
              Saldo Kas Tunai
            </span>
            <div className="w-7 h-7 rounded-lg bg-teal-100 dark:bg-teal-900/70 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
              <Wallet className="w-3.5 h-3.5" />
            </div>
          </div>
          <p className="mt-1.5 text-base sm:text-lg font-bold font-mono tabular-nums text-teal-900 dark:text-teal-200">
            {formatRupiah(activeSummary.saldoKas)}
          </p>
          <p className="mt-1 text-[11px] text-teal-700 dark:text-teal-400 flex items-center justify-between gap-1">
            <span>Buku Kas Umum</span>
            <span className="inline-flex items-center gap-0.5 font-medium opacity-80 group-hover:opacity-100">
              Buka <ArrowRight className="w-3 h-3" />
            </span>
          </p>
        </button>

        {/* 4. Saldo Rekening Bank */}
        <button
          type="button"
          onClick={() => onNavigate('kas-bank')}
          className="text-left p-3.5 rounded-xl bg-gradient-to-br from-white to-sky-50/80 dark:from-slate-900 dark:to-sky-950/70 border border-sky-200 dark:border-sky-800/80 shadow-xs hover:shadow-sm hover:-translate-y-0.5 transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-sky-900 dark:text-sky-200 truncate">
              Saldo Rekening Bank
            </span>
            <div className="w-7 h-7 rounded-lg bg-sky-100 dark:bg-sky-900/70 text-sky-700 dark:text-sky-300 flex items-center justify-center shrink-0">
              <Landmark className="w-3.5 h-3.5" />
            </div>
          </div>
          <p className="mt-1.5 text-base sm:text-lg font-bold font-mono tabular-nums text-sky-900 dark:text-sky-200">
            {formatRupiah(activeSummary.saldoBank)}
          </p>
          <p className="mt-1 text-[11px] text-sky-700 dark:text-sky-400 flex items-center justify-between gap-1">
            <span>Rekening Bank Pondok</span>
            <span className="inline-flex items-center gap-0.5 font-medium shrink-0 opacity-80 group-hover:opacity-100">
              Buka <ArrowRight className="w-3 h-3" />
            </span>
          </p>
        </button>

        {/* 5. Total Saldo Keseluruhan */}
        <button
          type="button"
          onClick={() => onNavigate('laporan', { reportType: 'saldo-akhir' })}
          className={`text-left p-3.5 rounded-xl bg-gradient-to-br ${palette.heroGradient} border border-white/15 text-white shadow-xs hover:shadow-md hover:-translate-y-0.5 transition-all cursor-pointer group`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-white/85 truncate">
              Total Saldo Keseluruhan
            </span>
            <div className="w-7 h-7 rounded-lg bg-white/15 text-amber-200 flex items-center justify-center shrink-0">
              <Building2 className="w-3.5 h-3.5" />
            </div>
          </div>
          <p className="mt-1.5 text-base sm:text-lg font-bold font-mono tabular-nums text-white">
            {formatRupiah(activeSummary.totalSaldo)}
          </p>
          <p className="mt-1 text-[11px] text-white/85 flex items-center justify-between gap-1">
            <span>Kas Tunai + Bank</span>
            <span className="inline-flex items-center gap-0.5 font-medium opacity-90 group-hover:opacity-100">
              Laporan <ArrowRight className="w-3 h-3" />
            </span>
          </p>
        </button>

        {/* 6. Setoran kepada Pimpinan */}
        <button
          type="button"
          onClick={() => onNavigate('setoran')}
          className="text-left p-3.5 rounded-xl bg-gradient-to-br from-white to-indigo-50/80 dark:from-slate-900 dark:to-indigo-950/70 border border-indigo-200 dark:border-indigo-800/80 shadow-xs hover:shadow-sm hover:-translate-y-0.5 transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-indigo-900 dark:text-indigo-200 truncate">
              Setoran kepada Pimpinan
            </span>
            <div className="w-7 h-7 rounded-lg bg-indigo-100 dark:bg-indigo-900/70 text-indigo-700 dark:text-indigo-300 flex items-center justify-center shrink-0">
              <ArrowRightLeft className="w-3.5 h-3.5" />
            </div>
          </div>
          <p className="mt-1.5 text-base sm:text-lg font-bold font-mono tabular-nums text-indigo-900 dark:text-indigo-200">
            {formatRupiah(totalSetoranPeriode)}
          </p>
          <p className="mt-1 text-[11px] text-indigo-700 dark:text-indigo-400 flex items-center justify-between gap-1">
            <span>{periodDeposits.length} setoran disahkan</span>
            <span className="inline-flex items-center gap-0.5 font-medium opacity-80 group-hover:opacity-100">
              Buka <ArrowRight className="w-3 h-3" />
            </span>
          </p>
        </button>

        {/* 7. Total Tunggakan Aktif */}
        <button
          type="button"
          onClick={() => onNavigate('tunggakan')}
          className="text-left p-3.5 rounded-xl bg-gradient-to-br from-white to-orange-50/80 dark:from-slate-900 dark:to-orange-950/70 border border-orange-200 dark:border-orange-800/80 shadow-xs hover:shadow-sm hover:-translate-y-0.5 transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-orange-900 dark:text-orange-200 truncate">
              Total Tunggakan Aktif
            </span>
            <div className="w-7 h-7 rounded-lg bg-orange-100 dark:bg-orange-900/70 text-orange-700 dark:text-orange-300 flex items-center justify-center shrink-0">
              <Receipt className="w-3.5 h-3.5" />
            </div>
          </div>
          <p className="mt-1.5 text-base sm:text-lg font-bold font-mono tabular-nums text-orange-800 dark:text-orange-300">
            {formatRupiah(totalNominalTunggakan)}
          </p>
          <p className="mt-1 text-[11px] text-orange-700 dark:text-orange-400 flex items-center justify-between gap-1">
            <span>{activeArrears.length} belum lunas</span>
            <span className="inline-flex items-center gap-0.5 font-medium opacity-80 group-hover:opacity-100">
              Buka <ArrowRight className="w-3 h-3" />
            </span>
          </p>
        </button>

        {/* 8. Penguncian & Audit Buku */}
        <button
          type="button"
          onClick={() => onNavigate('pemeriksaan')}
          className={`text-left p-3.5 rounded-xl border shadow-xs hover:shadow-sm hover:-translate-y-0.5 transition-all cursor-pointer group ${
            auditScan.unlockedTotalCount > 0
              ? 'bg-gradient-to-br from-white to-amber-50/80 dark:from-slate-900 dark:to-amber-950/70 border-amber-200 dark:border-amber-800/80'
              : 'bg-gradient-to-br from-white to-emerald-50/80 dark:from-slate-900 dark:to-emerald-950/70 border-emerald-200 dark:border-emerald-800/80'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className={`text-[11px] font-semibold truncate ${
                auditScan.unlockedTotalCount > 0
                  ? 'text-amber-900 dark:text-amber-200'
                  : 'text-emerald-900 dark:text-emerald-200'
              }`}
            >
              Penguncian &amp; Audit
            </span>
            <div
              className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                auditScan.unlockedTotalCount > 0
                  ? 'bg-amber-100 dark:bg-amber-900/70 text-amber-700 dark:text-amber-300'
                  : 'bg-emerald-100 dark:bg-emerald-900/70 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              {auditScan.unlockedTotalCount > 0 ? (
                <Unlock className="w-3.5 h-3.5" />
              ) : (
                <Lock className="w-3.5 h-3.5" />
              )}
            </div>
          </div>
          <p
            className={`mt-1.5 text-base sm:text-lg font-bold font-mono tabular-nums ${
              auditScan.unlockedTotalCount > 0
                ? 'text-amber-700 dark:text-amber-300'
                : 'text-emerald-800 dark:text-emerald-300'
            }`}
          >
            {auditScan.unlockedTotalCount > 0
              ? `${auditScan.unlockedTotalCount} Belum Dikunci`
              : 'Semua Terkunci'}
          </p>
          <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400 flex items-center justify-between gap-1">
            <span className="truncate">
              {latestInspection
                ? `Audit: ${formatTanggalId(latestInspection.tanggalPemeriksaan)}`
                : 'Siap diaudit'}
            </span>
            <span className="inline-flex items-center gap-0.5 font-medium shrink-0 opacity-80 group-hover:opacity-100">
              Audit <ArrowRight className="w-3 h-3" />
            </span>
          </p>
        </button>
      </div>

      {/* Baris Status Operasional: Temuan Audit, Rekonsiliasi & Jadwal Terdekat */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <button
          type="button"
          onClick={() => onNavigate('pemeriksaan')}
          className="text-left p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-amber-300 dark:hover:border-amber-700 hover:shadow-xs transition-all flex items-center justify-between gap-3 cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                auditScan.highCount > 0
                  ? 'bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300'
                  : auditScan.findings.length > 0
                    ? 'bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300'
                    : 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              {auditScan.highCount > 0 ? (
                <ShieldAlert className="w-4 h-4" />
              ) : auditScan.findings.length > 0 ? (
                <AlertTriangle className="w-4 h-4" />
              ) : (
                <ShieldCheck className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Pemindai Temuan Audit
              </p>
              <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                {auditScan.highCount > 0
                  ? `${auditScan.highCount} temuan prioritas tinggi`
                  : auditScan.findings.length > 0
                    ? `${auditScan.findings.length} catatan pemeriksaan`
                    : 'Pembukuan bersih & terkunci'}
              </p>
            </div>
          </div>
          <span className={`text-xs font-semibold shrink-0 inline-flex items-center gap-0.5 ${palette.accentText}`}>
            Tinjau <ArrowRight className="w-3 h-3" />
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('rekonsiliasi')}
          className="text-left p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-sky-300 dark:hover:border-sky-700 hover:shadow-xs transition-all flex items-center justify-between gap-3 cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-sky-100 dark:bg-sky-950 text-sky-700 dark:text-sky-300 flex items-center justify-center shrink-0">
              <Scale className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Rekonsiliasi Kas &amp; Pecahan
              </p>
              <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                {unresolvedReconCount > 0
                  ? `${unresolvedReconCount} selisih belum selesai`
                  : activeReconAll.length > 0
                    ? `Sesuai (${formatTanggalId(activeReconAll[0].tanggal)})`
                    : 'Hitung fisik & mutasi bank'}
              </p>
            </div>
          </div>
          <span className={`text-xs font-semibold shrink-0 inline-flex items-center gap-0.5 ${palette.accentText}`}>
            Cek <ArrowRight className="w-3 h-3" />
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('jadwal')}
          className="text-left p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-300 dark:hover:border-emerald-700 hover:shadow-xs transition-all flex items-center justify-between gap-3 cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
              <CalendarDays className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Agenda Kegiatan Terdekat
              </p>
              <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                {upcomingSchedules[0]
                  ? `${upcomingSchedules[0].namaKegiatan}`
                  : 'Belum ada jadwal aktif'}
              </p>
            </div>
          </div>
          <span className={`text-xs font-semibold shrink-0 inline-flex items-center gap-0.5 ${palette.accentText}`}>
            Jadwal <ArrowRight className="w-3 h-3" />
          </span>
        </button>
      </div>

      {/* Grafik Pembukuan Profesional (Layout Proporsional 7/5 + 3 Kolom) */}
      {data.settings.tampilGrafikDashboard && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            <div className="xl:col-span-7 p-4 sm:p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xs">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  Arus Penerimaan &amp; Pengeluaran Bulanan ({chartYear})
                </h2>
                <span className="text-[11px] text-slate-400">Tercatat Sah</span>
              </div>
              <MonthlyCashflowChart data={monthlySeries} />
            </div>

            <div className="xl:col-span-5 p-4 sm:p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xs">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
                  Tren Saldo Keseluruhan ({chartYear})
                </h2>
                <span className="text-[11px] text-slate-400">Kumulatif</span>
              </div>
              <BalanceTrendChart data={monthlySeries} />
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="p-4 sm:p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xs">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3 inline-flex items-center gap-2">
                <PieChart className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                Komposisi Jenis Penerimaan
              </h2>
              <InfakBreakdownChart items={jenisBreakdown} />
            </div>

            <div className="p-4 sm:p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xs">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3 inline-flex items-center gap-2">
                <Wallet className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                Metode Tunai vs Transfer
              </h2>
              <MethodSplitChart tunai={totalTunaiPeriode} transfer={totalTransferPeriode} />
            </div>

            <div className="p-4 sm:p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xs">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3 inline-flex items-center gap-2">
                <Receipt className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                Perkembangan Tunggakan ({chartYear})
              </h2>
              <ArrearsTrendChart data={arrearsMonthly} />
            </div>
          </div>
        </div>
      )}

      {/* Transaksi Penerimaan Terbaru */}
      {data.settings.tampilTransaksiTerbaru && (
        <div className="p-4 sm:p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Transaksi Penerimaan Terbaru
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('penerimaan')}
              className={`text-xs font-medium hover:underline ${palette.accentText}`}
            >
              Lihat Semua Penerimaan
            </button>
          </div>

          {activeReceiptsAll.length === 0 ? (
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 py-5 text-center">
              Belum ada transaksi penerimaan tercatat.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500 dark:text-slate-400">
                    <th className="pb-2 font-medium">No. Transaksi</th>
                    <th className="pb-2 font-medium">Tanggal</th>
                    <th className="pb-2 font-medium">Nama Pembayar</th>
                    <th className="pb-2 font-medium">Jenis &amp; Periode</th>
                    <th className="pb-2 font-medium text-right">Nominal</th>
                    <th className="pb-2 font-medium pl-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {activeReceiptsAll.slice(0, 5).map((r) => (
                    <tr
                      key={r.id}
                      onClick={() => onNavigate('penerimaan')}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 cursor-pointer"
                    >
                      <td className="py-2 font-mono text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {r.nomorTransaksi}
                      </td>
                      <td className="py-2 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {formatTanggalId(r.tanggal)}
                      </td>
                      <td className="py-2 font-medium text-slate-900 dark:text-slate-100">
                        {r.namaPembayar}
                      </td>
                      <td className="py-2 text-slate-600 dark:text-slate-300">
                        {r.jenisPenerimaan} · {r.periodePembayaran}
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {formatRupiah(r.nominal)}
                      </td>
                      <td className="py-2 pl-4 whitespace-nowrap">
                        {r.isLocked ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                            <Lock className="w-3.5 h-3.5" />
                            Terkunci (Uang Masuk)
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 dark:text-sky-400">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Tercatat Sah
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
