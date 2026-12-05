import React, { useMemo, useState } from 'react';
import { FileSpreadsheet, FileText, Printer, Search } from 'lucide-react';
import { ArrearsStatusLabel, PrintLetterhead } from './PesantrenCrest';
import { SimulationBanner } from './SimulationBanner';
import { exportToExcel, exportToPdf } from '../utils/exportUtils';
import { formatRupiah } from '../shared/accounting';
import { buildSimulationDataset } from '../shared/simulationData';
import type { RekapInfakSummary } from '../shared/accounting';
import type { AppSettings, UserSessionInfo } from '../shared/types';

interface RekapInfakViewProps {
  rekapInfak: RekapInfakSummary;
  user: UserSessionInfo;
  settings: AppSettings;
}

export function RekapInfakView({ rekapInfak, user, settings }: RekapInfakViewProps) {
  const [simActive, setSimActive] = useState(false);
  const [search, setSearch] = useState('');
  const [periodeFilter, setPeriodeFilter] = useState('ALL');
  const simData = useMemo(() => buildSimulationDataset(settings), [settings]);
  const activeRekap = simActive ? simData.rekapInfak : rekapInfak;

  const uniquePeriods = useMemo(() => {
    const set = new Set<string>();
    for (const b of activeRekap.perBulan) set.add(b.periode);
    for (const a of activeRekap.belumLunas) set.add(a.periodeTunggakan);
    return Array.from(set);
  }, [activeRekap]);

  const filteredPerBulan = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeRekap.perBulan.filter((b) => {
      if (periodeFilter !== 'ALL' && b.periode !== periodeFilter) return false;
      if (q && !b.periode.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [activeRekap.perBulan, search, periodeFilter]);

  const filteredBelumLunas = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeRekap.belumLunas.filter((a) => {
      if (periodeFilter !== 'ALL' && a.periodeTunggakan !== periodeFilter) return false;
      if (!q) return true;
      return (
        a.nomorCatatan.toLowerCase().includes(q) ||
        a.namaPenunggak.toLowerCase().includes(q) ||
        a.jenisKewajiban.toLowerCase().includes(q) ||
        a.periodeTunggakan.toLowerCase().includes(q)
      );
    });
  }, [activeRekap.belumLunas, search, periodeFilter]);

  function handleExport(type: 'excel' | 'pdf') {
    const cfg = {
      filenameBase: `Buku-Rekap-Infak-${new Date().toISOString().slice(0, 10)}`,
      judulLaporan: 'BUKU REKAPITULASI INFAK PONDOK PESANTREN',
      periodeLabel: periodeFilter === 'ALL' ? 'Semua Periode Terverifikasi' : periodeFilter,
      petugasPenyusun: user.namaLengkap,
      settings,
      columns: ['Periode', 'Infak Makan', 'Infak Listrik', 'Infak Lainnya', 'Total Infak', 'Jumlah Transaksi'],
      rows: filteredPerBulan.map((b) => [
        b.periode,
        formatRupiah(b.makan),
        formatRupiah(b.listrik),
        formatRupiah(b.lainnya),
        formatRupiah(b.total),
        b.jumlahTransaksi,
      ]),
      ringkasan: [
        { label: 'Total Infak Makan', value: formatRupiah(activeRekap.totalInfakMakan) },
        { label: 'Total Infak Listrik', value: formatRupiah(activeRekap.totalInfakListrik) },
        { label: 'Total Infak Lainnya', value: formatRupiah(activeRekap.totalInfakLainnya) },
        { label: 'Total Seluruh Infak Diterima', value: formatRupiah(activeRekap.totalInfakDiterima) },
        { label: 'Total Kewajiban (Buku Tunggakan)', value: formatRupiah(activeRekap.totalKewajibanTunggakan) },
        { label: 'Sisa Kewajiban Belum Lunas', value: formatRupiah(activeRekap.totalSisaTunggakan) },
      ],
    };
    if (type === 'excel') void exportToExcel(cfg);
    else exportToPdf(cfg);
  }

  return (
    <div className="space-y-6">
      <PrintLetterhead
        settings={settings}
        judul="BUKU REKAPITULASI INFAK PONDOK PESANTREN"
        periodeLabel={periodeFilter === 'ALL' ? 'Semua Periode Terverifikasi' : periodeFilter}
      />
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            Buku Rekap Infak
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Rekapitulasi infak makan, listrik, dan infak lainnya dengan deduplikasi nomor transaksi agar tidak terhitung ganda
          </p>
        </div>

        <div className="flex items-center gap-2.5 no-print">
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
        moduleName="Buku Rekap Infak"
      />

      {/* Category Totals */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">Infak Makan (Terverifikasi)</p>
          <p className="mt-2 text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatRupiah(activeRekap.totalInfakMakan)}
          </p>
        </div>
        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">Infak Listrik (Terverifikasi)</p>
          <p className="mt-2 text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatRupiah(activeRekap.totalInfakListrik)}
          </p>
        </div>
        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">Infak Lainnya (Terverifikasi)</p>
          <p className="mt-2 text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatRupiah(activeRekap.totalInfakLainnya)}
          </p>
        </div>
        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Infak Diterima</p>
          <p className="mt-2 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {formatRupiah(activeRekap.totalInfakDiterima)}
          </p>
        </div>
      </div>

      {/* Obligation vs Paid vs Remaining */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Kewajiban Tercatat</p>
          <p className="mt-1 text-lg font-bold font-mono tabular-nums">
            {formatRupiah(activeRekap.totalKewajibanTunggakan)}
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Terbayar atas Kewajiban</p>
          <p className="mt-1 text-lg font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatRupiah(activeRekap.totalTerbayarTunggakan)}
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">Sisa Kewajiban Belum Lunas</p>
          <p className="mt-1 text-lg font-bold font-mono tabular-nums text-rose-600 dark:text-rose-400">
            {formatRupiah(activeRekap.totalSisaTunggakan)}
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 grid grid-cols-1 md:grid-cols-3 gap-3 no-print">
        <div className="md:col-span-2 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari periode, nama penunggak, atau jenis kewajiban..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
          />
        </div>
        <select
          value={periodeFilter}
          onChange={(e) => setPeriodeFilter(e.target.value)}
          aria-label="Filter periode rekap infak"
          className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
        >
          <option value="ALL">Semua Periode</option>
          {uniquePeriods.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
      </div>

      {/* Per Month Table */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Rekap Pembayaran Infak per Periode / Bulan
          </h2>
        </div>
        {filteredPerBulan.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Belum ada pembayaran infak terverifikasi pada filter ini.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500 dark:text-slate-400">
                  <th className="px-5 py-3 font-medium">Periode</th>
                  <th className="px-5 py-3 font-medium text-right">Infak Makan</th>
                  <th className="px-5 py-3 font-medium text-right">Infak Listrik</th>
                  <th className="px-5 py-3 font-medium text-right">Infak Lainnya</th>
                  <th className="px-5 py-3 font-medium text-right">Total</th>
                  <th className="px-5 py-3 font-medium text-right">Transaksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredPerBulan.map((row) => (
                  <tr key={row.periode}>
                    <td className="px-5 py-3 font-medium">{row.periode}</td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums">{formatRupiah(row.makan)}</td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums">{formatRupiah(row.listrik)}</td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums">{formatRupiah(row.lainnya)}</td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                      {formatRupiah(row.total)}
                    </td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums">{row.jumlahTransaksi}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Unpaid / Partial Arrears List */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Daftar Kewajiban / Infak Belum Lunas
          </h2>
        </div>
        {filteredBelumLunas.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Seluruh catatan kewajiban berstatus lunas atau belum ada catatan tunggakan pada filter ini.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500 dark:text-slate-400">
                  <th className="px-5 py-3 font-medium">No. Catatan</th>
                  <th className="px-5 py-3 font-medium">Nama</th>
                  <th className="px-5 py-3 font-medium">Jenis &amp; Periode</th>
                  <th className="px-5 py-3 font-medium text-right">Kewajiban</th>
                  <th className="px-5 py-3 font-medium text-right">Sisa</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredBelumLunas.map((a) => (
                  <tr key={a.id}>
                    <td className="px-5 py-3 font-mono text-xs">{a.nomorCatatan}</td>
                    <td className="px-5 py-3 font-medium">{a.namaPenunggak}</td>
                    <td className="px-5 py-3">{a.jenisKewajiban} · {a.periodeTunggakan}</td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums">{formatRupiah(a.nominalKewajiban)}</td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums font-semibold text-rose-600 dark:text-rose-400">
                      {formatRupiah(a.sisaTunggakan)}
                    </td>
                    <td className="px-5 py-3">
                      <ArrearsStatusLabel status={a.statusPembayaran} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
