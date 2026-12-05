import React, { useMemo, useState } from 'react';
import { BarChart3, Calendar, FileSpreadsheet, FileText, PieChart, Printer } from 'lucide-react';
import { PrintLetterhead } from './PesantrenCrest';
import { SimulationBanner } from './SimulationBanner';
import { exportToExcel, exportToPdf } from '../utils/exportUtils';
import { formatRupiah, formatTanggalId, getPeriodeLabelFromDate } from '../shared/accounting';
import { buildSimulationDataset } from '../shared/simulationData';
import type { AppSettings, ExpenseRecord, ReceiptRecord, UserSessionInfo } from '../shared/types';

interface RekapitulasiViewProps {
  mode: 'penerimaan' | 'pengeluaran';
  receipts: ReceiptRecord[];
  expenses: ExpenseRecord[];
  user: UserSessionInfo;
  settings: AppSettings;
}

type ReceiptDim = 'harian' | 'mingguan' | 'bulanan' | 'tahunan' | 'jenis' | 'periode' | 'metode' | 'petugas';
type ExpenseDim = 'harian' | 'bulanan' | 'tahunan' | 'kategori' | 'sumber';

function getWeekLabel(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  const day = d.getUTCDate();
  const weekNum = Math.ceil(day / 7);
  return `Minggu ke-${weekNum} · ${getPeriodeLabelFromDate(isoDate)}`;
}

export function RekapitulasiView({
  mode,
  receipts,
  expenses,
  user,
  settings,
}: RekapitulasiViewProps) {
  const [simActive, setSimActive] = useState(false);
  const [receiptDim, setReceiptDim] = useState<ReceiptDim>('bulanan');
  const [expenseDim, setExpenseDim] = useState<ExpenseDim>('kategori');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const simData = useMemo(() => buildSimulationDataset(settings), [settings]);
  const activeReceipts = simActive ? simData.receipts : receipts;
  const activeExpenses = simActive ? simData.expenses : expenses;

  const verifiedReceipts = useMemo(
    () =>
      activeReceipts.filter((r) => {
        if (r.isVoided || r.statusVerifikasi !== 'TERVERIFIKASI') return false;
        if (dateFrom && r.tanggal < dateFrom) return false;
        if (dateTo && r.tanggal > dateTo) return false;
        return true;
      }),
    [activeReceipts, dateFrom, dateTo]
  );

  const verifiedExpenses = useMemo(
    () =>
      activeExpenses.filter((e) => {
        if (e.isVoided || e.statusPemeriksaan !== 'TERVERIFIKASI') return false;
        if (dateFrom && e.tanggal < dateFrom) return false;
        if (dateTo && e.tanggal > dateTo) return false;
        return true;
      }),
    [activeExpenses, dateFrom, dateTo]
  );

  const receiptRows = useMemo(() => {
    const map = new Map<string, { label: string; count: number; total: number }>();
    for (const r of verifiedReceipts) {
      let key = '';
      switch (receiptDim) {
        case 'harian':
          key = formatTanggalId(r.tanggal);
          break;
        case 'mingguan':
          key = getWeekLabel(r.tanggal);
          break;
        case 'bulanan':
          key = getPeriodeLabelFromDate(r.tanggal);
          break;
        case 'tahunan':
          key = r.tanggal.slice(0, 4);
          break;
        case 'jenis':
          key = r.jenisPenerimaan;
          break;
        case 'periode':
          key = r.periodePembayaran;
          break;
        case 'metode':
          key = `${r.metodePembayaran} (${r.tujuanAkun === 'KAS' ? 'Kas Tunai' : 'Rekening Bank'})`;
          break;
        case 'petugas':
          key = r.petugasNama;
          break;
      }
      const cur = map.get(key) || { label: key, count: 0, total: 0 };
      cur.count += 1;
      cur.total += r.nominal;
      map.set(key, cur);
    }
    return Array.from(map.values());
  }, [verifiedReceipts, receiptDim]);

  const totalVerifiedExpenses = verifiedExpenses.reduce((s, e) => s + e.nominal, 0);

  const expenseRows = useMemo(() => {
    const map = new Map<string, { label: string; count: number; total: number }>();
    for (const e of verifiedExpenses) {
      let key = '';
      switch (expenseDim) {
        case 'harian':
          key = formatTanggalId(e.tanggal);
          break;
        case 'bulanan':
          key = getPeriodeLabelFromDate(e.tanggal);
          break;
        case 'tahunan':
          key = e.tanggal.slice(0, 4);
          break;
        case 'kategori':
          key = e.kategori;
          break;
        case 'sumber':
          key = e.sumberDana === 'KAS' ? 'Kas Tunai' : 'Rekening Bank';
          break;
      }
      const cur = map.get(key) || { label: key, count: 0, total: 0 };
      cur.count += 1;
      cur.total += e.nominal;
      map.set(key, cur);
    }
    return Array.from(map.values()).map((row) => ({
      ...row,
      persen:
        totalVerifiedExpenses > 0
          ? ((row.total / totalVerifiedExpenses) * 100).toFixed(1)
          : '0.0',
    }));
  }, [verifiedExpenses, expenseDim, totalVerifiedExpenses]);

  const totalVerifiedReceipts = verifiedReceipts.reduce((s, r) => s + r.nominal, 0);

  function handleExport(type: 'excel' | 'pdf') {
    if (mode === 'penerimaan') {
      const cfg = {
        filenameBase: `Rekapitulasi-Penerimaan-${receiptDim}`,
        judulLaporan: `REKAPITULASI PENERIMAAN (${receiptDim.toUpperCase()})`,
        periodeLabel: 'Transaksi Terverifikasi',
        petugasPenyusun: user.namaLengkap,
        settings,
        columns: ['Kelompok', 'Jumlah Transaksi', 'Total Penerimaan'],
        rows: receiptRows.map((r) => [r.label, r.count, formatRupiah(r.total)]),
        ringkasan: [{ label: 'Total Penerimaan Terverifikasi', value: formatRupiah(totalVerifiedReceipts) }],
      };
      if (type === 'excel') void exportToExcel(cfg);
      else exportToPdf(cfg);
    } else {
      const cfg = {
        filenameBase: `Rekapitulasi-Pengeluaran-${expenseDim}`,
        judulLaporan: `REKAPITULASI PENGELUARAN (${expenseDim.toUpperCase()})`,
        periodeLabel: 'Transaksi Terverifikasi',
        petugasPenyusun: user.namaLengkap,
        settings,
        columns: ['Kelompok', 'Jumlah Transaksi', 'Total Pengeluaran', 'Persentase'],
        rows: expenseRows.map((e) => [e.label, e.count, formatRupiah(e.total), `${e.persen}%`]),
        ringkasan: [{ label: 'Total Pengeluaran Terverifikasi', value: formatRupiah(totalVerifiedExpenses) }],
      };
      if (type === 'excel') void exportToExcel(cfg);
      else exportToPdf(cfg);
    }
  }

  return (
    <div className="space-y-6">
      <PrintLetterhead
        settings={settings}
        judul={mode === 'penerimaan' ? 'REKAPITULASI PENERIMAAN KEUANGAN' : 'REKAPITULASI PENGELUARAN KEUANGAN'}
        periodeLabel={
          dateFrom || dateTo ? `${dateFrom || 'Awal'} s.d. ${dateTo || 'Sekarang'}` : 'Semua Transaksi Terverifikasi'
        }
      />
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
            {mode === 'penerimaan' ? (
              <BarChart3 className="w-6 h-6 text-emerald-600 dark:text-emerald-400 shrink-0" />
            ) : (
              <PieChart className="w-6 h-6 text-rose-600 dark:text-rose-400 shrink-0" />
            )}
            {mode === 'penerimaan' ? 'Rekapitulasi Penerimaan' : 'Rekapitulasi Pengeluaran'}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {mode === 'penerimaan'
              ? 'Dihitung otomatis dari transaksi penerimaan yang tercatat sah.'
              : 'Dihitung otomatis dari transaksi pengeluaran tercatat beserta persentase per kelompok.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 no-print">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 whitespace-nowrap"
          >
            <Printer className="w-4 h-4 text-slate-600 dark:text-slate-300" />
            Cetak
          </button>
          <button
            type="button"
            onClick={() => handleExport('excel')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            Ekspor Excel
          </button>
          <button
            type="button"
            onClick={() => handleExport('pdf')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 whitespace-nowrap"
          >
            <FileText className="w-4 h-4 text-rose-600 dark:text-rose-400" />
            Ekspor PDF
          </button>
        </div>
      </div>

      <SimulationBanner
        active={simActive}
        onToggle={() => setSimActive((v) => !v)}
        moduleName={mode === 'penerimaan' ? 'Rekapitulasi Penerimaan' : 'Rekapitulasi Pengeluaran'}
      />

      {/* Date Range & Dimension Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 no-print">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="Dari tanggal"
            className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
          />
          <span className="text-xs text-slate-400">s/d</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="Sampai tanggal"
            className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
          />
        </div>
      </div>

      {/* Segmented dimension selector */}
      <div className="flex flex-wrap gap-1.5 p-1.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 w-full sm:w-fit no-print">
        {mode === 'penerimaan'
          ? (
              [
                ['harian', 'Harian'],
                ['mingguan', 'Mingguan'],
                ['bulanan', 'Bulanan'],
                ['tahunan', 'Tahunan'],
                ['jenis', 'Jenis Penerimaan'],
                ['periode', 'Periode Bayar'],
                ['metode', 'Metode Bayar'],
                ['petugas', 'Petugas Pencatat'],
              ] as Array<[ReceiptDim, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setReceiptDim(id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                  receiptDim === id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {label}
              </button>
            ))
          : (
              [
                ['harian', 'Harian'],
                ['bulanan', 'Bulanan'],
                ['tahunan', 'Tahunan'],
                ['kategori', 'Kategori'],
                ['sumber', 'Sumber Dana'],
              ] as Array<[ExpenseDim, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setExpenseDim(id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                  expenseDim === id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {label}
              </button>
            ))}
      </div>

      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        {mode === 'penerimaan' ? (
          receiptRows.length === 0 ? (
            <p className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              Belum ada penerimaan tercatat untuk direkapitulasi.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500 dark:text-slate-400">
                    <th className="px-5 py-3 font-medium">Kelompok</th>
                    <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Jumlah Transaksi</th>
                    <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Total Penerimaan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {receiptRows.map((row) => (
                    <tr key={row.label} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-5 py-3 font-medium text-slate-900 dark:text-slate-100">
                        <span className="inline-flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 text-emerald-600/80 dark:text-emerald-400/80 shrink-0" />
                          {row.label}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {row.count}
                      </td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                        {formatRupiah(row.total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-50 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800 font-semibold">
                    <td className="px-5 py-3">Total Keseluruhan</td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums whitespace-nowrap">{verifiedReceipts.length}</td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                      {formatRupiah(totalVerifiedReceipts)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )
        ) : expenseRows.length === 0 ? (
          <p className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            Belum ada pengeluaran tercatat untuk direkapitulasi.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500 dark:text-slate-400">
                  <th className="px-5 py-3 font-medium">Kelompok</th>
                  <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Jumlah Transaksi</th>
                  <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Total Pengeluaran</th>
                  <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Persentase</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {expenseRows.map((row) => (
                  <tr key={row.label} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-5 py-3 font-medium text-slate-900 dark:text-slate-100">
                      <span className="inline-flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-rose-500/80 dark:text-rose-400/80 shrink-0" />
                        {row.label}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {row.count}
                    </td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums font-semibold text-rose-600 dark:text-rose-400 whitespace-nowrap">
                      {formatRupiah(row.total)}
                    </td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {row.persen}%
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-slate-50 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800 font-semibold">
                  <td className="px-5 py-3">Total Keseluruhan</td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums whitespace-nowrap">{verifiedExpenses.length}</td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums text-rose-600 dark:text-rose-400 whitespace-nowrap">
                    {formatRupiah(totalVerifiedExpenses)}
                  </td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums whitespace-nowrap">100.0%</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
