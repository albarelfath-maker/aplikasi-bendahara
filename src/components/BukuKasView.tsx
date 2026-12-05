import React, { useMemo, useState } from 'react';
import { BookOpen, FileSpreadsheet, FileText, Printer, Search } from 'lucide-react';
import { PrintLetterhead } from './PesantrenCrest';
import { SimulationBanner } from './SimulationBanner';
import { exportToExcel, exportToPdf } from '../utils/exportUtils';
import { getThemePalette } from '../utils/themeUtils';
import { formatRupiah, formatTanggalId } from '../shared/accounting';
import { buildSimulationDataset } from '../shared/simulationData';
import type {
  AppSettings,
  BukuKasBankRow,
  BukuKasUmumRow,
  UserSessionInfo,
} from '../shared/types';

interface BukuKasViewProps {
  mode: 'bku' | 'bank';
  bukuKasUmum: BukuKasUmumRow[];
  bukuKasBank: BukuKasBankRow[];
  user: UserSessionInfo;
  settings: AppSettings;
  onNavigate: (tab: string) => void;
}

const EIGHT_BOOKS: Array<{ id: string; label: string }> = [
  { id: 'bku', label: '1. Buku Kas Umum' },
  { id: 'penerimaan', label: '2. Buku Penerimaan' },
  { id: 'pengeluaran', label: '3. Buku Pengeluaran' },
  { id: 'tunggakan', label: '4. Buku Tunggakan' },
  { id: 'setoran', label: '5. Buku Setor ke Pimpinan' },
  { id: 'rekap-infak', label: '6. Buku Rekap Infak' },
  { id: 'kas-bank', label: '7. Buku Kas Bank' },
  { id: 'pemeriksaan', label: '8. Buku Pemeriksaan' },
];

export function BukuKasView({
  mode,
  bukuKasUmum,
  bukuKasBank,
  user,
  settings,
  onNavigate,
}: BukuKasViewProps) {
  const [simActive, setSimActive] = useState(false);
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const palette = getThemePalette(settings.warnaUtama);
  const visibleBooks = EIGHT_BOOKS;
  const simData = useMemo(() => buildSimulationDataset(settings), [settings]);
  const activeBku = simActive ? simData.bukuKasUmum : bukuKasUmum;
  const activeBank = simActive ? simData.bukuKasBank : bukuKasBank;

  const filteredBku = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeBku.filter((r) => {
      if (dateFrom && r.tanggal < dateFrom) return false;
      if (dateTo && r.tanggal > dateTo) return false;
      if (!q) return true;
      return (
        r.nomorTransaksi.toLowerCase().includes(q) ||
        r.keterangan.toLowerCase().includes(q) ||
        r.akunLabel.toLowerCase().includes(q)
      );
    });
  }, [activeBku, search, dateFrom, dateTo]);

  const filteredBank = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeBank.filter((r) => {
      if (dateFrom && r.tanggal < dateFrom) return false;
      if (dateTo && r.tanggal > dateTo) return false;
      if (!q) return true;
      return (
        r.nomorTransaksi.toLowerCase().includes(q) ||
        r.keterangan.toLowerCase().includes(q)
      );
    });
  }, [activeBank, search, dateFrom, dateTo]);

  function handleExport(type: 'excel' | 'pdf') {
    if (mode === 'bku') {
      const lastRow = activeBku[activeBku.length - 1];
      const cfg = {
        filenameBase: `Buku-Kas-Umum-${new Date().toISOString().slice(0, 10)}`,
        judulLaporan: 'BUKU KAS UMUM (BKU) BENDAHARA PONDOK PESANTREN',
        periodeLabel: 'Kronologis Seluruh Transaksi Terverifikasi',
        petugasPenyusun: user.namaLengkap,
        settings,
        columns: ['No. Transaksi', 'Tanggal', 'Keterangan', 'Akun', 'Penerimaan', 'Pengeluaran', 'Saldo'],
        rows: filteredBku.map((r) => [
          r.nomorTransaksi,
          formatTanggalId(r.tanggal),
          r.keterangan,
          r.akunLabel,
          r.penerimaan > 0 ? formatRupiah(r.penerimaan) : '-',
          r.pengeluaran > 0 ? formatRupiah(r.pengeluaran) : '-',
          formatRupiah(r.saldoBerjalan),
        ]),
        ringkasan: [
          { label: 'Saldo Akhir Total', value: formatRupiah(lastRow?.saldoBerjalan ?? 0) },
          { label: 'Saldo Kas Tunai', value: formatRupiah(lastRow?.saldoKasBerjalan ?? 0) },
          { label: 'Saldo Rekening Bank', value: formatRupiah(lastRow?.saldoBankBerjalan ?? 0) },
        ],
      };
      if (type === 'excel') void exportToExcel(cfg);
      else exportToPdf(cfg);
    } else {
      const lastRow = activeBank[activeBank.length - 1];
      const cfg = {
        filenameBase: `Buku-Kas-Bank-${new Date().toISOString().slice(0, 10)}`,
        judulLaporan: 'BUKU KAS BANK PONDOK PESANTREN',
        periodeLabel: settings.rekeningBankUtama,
        petugasPenyusun: user.namaLengkap,
        settings,
        columns: ['Tanggal', 'No. Transaksi', 'Keterangan', 'Dana Masuk', 'Dana Keluar', 'Saldo Bank', 'Bukti'],
        rows: filteredBank.map((r) => [
          formatTanggalId(r.tanggal),
          r.nomorTransaksi,
          r.keterangan,
          r.danaMasuk > 0 ? formatRupiah(r.danaMasuk) : '-',
          r.danaKeluar > 0 ? formatRupiah(r.danaKeluar) : '-',
          formatRupiah(r.saldoBank),
          r.buktiNama || '-',
        ]),
        ringkasan: [{ label: 'Saldo Akhir Rekening Bank', value: formatRupiah(lastRow?.saldoBank ?? 0) }],
      };
      if (type === 'excel') void exportToExcel(cfg);
      else exportToPdf(cfg);
    }
  }

  return (
    <div className="space-y-6">
      <PrintLetterhead
        settings={settings}
        judul={mode === 'bku' ? 'BUKU KAS UMUM (BKU) BENDAHARA' : 'BUKU KAS BANK BENDAHARA'}
        periodeLabel={
          dateFrom || dateTo
            ? `${dateFrom || 'Awal'} s.d. ${dateTo || 'Sekarang'}`
            : mode === 'bku'
              ? 'Kronologis Seluruh Transaksi Terverifikasi'
              : settings.rekeningBankUtama
        }
      />
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            {mode === 'bku' ? 'Buku Kas Umum' : 'Buku Kas Bank'}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {mode === 'bku'
              ? 'Catatan kronologis seluruh transaksi terverifikasi termasuk setoran kepada pimpinan. Rumus: Saldo Akhir = Saldo Sebelumnya + Penerimaan - Pengeluaran.'
              : `Seluruh mutasi rekening bank (${settings.rekeningBankUtama}), termasuk penerimaan transfer, pengeluaran bank, dan setoran kepada pimpinan dari rekening bank.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 no-print">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 whitespace-nowrap"
          >
            <Printer className="w-4 h-4" />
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
        moduleName={mode === 'bku' ? 'Buku Kas Umum' : 'Buku Kas Bank'}
      />

      {/* Eight Administrative Books Switcher */}
      <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 no-print">
        <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
          <BookOpen className="w-3.5 h-3.5" />
          <span>Navigasi Cepat Delapan Buku Administrasi Keuangan (Satu Nomor Transaksi Lintas Buku)</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {visibleBooks.map((book) => {
            const active =
              (mode === 'bku' && book.id === 'bku') ||
              (mode === 'bank' && book.id === 'kas-bank');
            return (
              <button
                key={book.id}
                type="button"
                onClick={() => onNavigate(book.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                  active
                    ? `${palette.navActive} border-transparent`
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {book.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 grid grid-cols-1 md:grid-cols-4 gap-3 no-print">
        <div className="md:col-span-2 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nomor transaksi atau keterangan..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
          />
        </div>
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

      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        {mode === 'bku' ? (
          filteredBku.length === 0 ? (
            <p className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              Belum ada transaksi terverifikasi di Buku Kas Umum.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500 dark:text-slate-400">
                    <th className="px-4 py-3 font-medium">No. Transaksi</th>
                    <th className="px-4 py-3 font-medium">Tanggal</th>
                    <th className="px-4 py-3 font-medium">Keterangan</th>
                    <th className="px-4 py-3 font-medium">Akun</th>
                    <th className="px-4 py-3 font-medium text-right">Penerimaan</th>
                    <th className="px-4 py-3 font-medium text-right">Pengeluaran</th>
                    <th className="px-4 py-3 font-medium text-right">Saldo Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredBku.map((r) => (
                    <tr key={`${r.nomorTransaksi}-${r.jenisSumber}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3 font-mono text-xs whitespace-nowrap">{r.nomorTransaksi}</td>
                      <td className="px-4 py-3 whitespace-nowrap">{formatTanggalId(r.tanggal)}</td>
                      <td className="px-4 py-3">
                        <p className="text-slate-900 dark:text-slate-100">{r.keterangan}</p>
                        {r.jenisSumber === 'SETORAN' && (
                          <p className="text-[11px] text-indigo-700 dark:text-indigo-400">
                            Penyerahan Setoran kepada Pimpinan (Kas Berjalan: {formatRupiah(r.saldoKasBerjalan)} · Bank: {formatRupiah(r.saldoBankBerjalan)})
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs whitespace-nowrap text-slate-600 dark:text-slate-300">
                        {r.akunLabel}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                        {r.penerimaan > 0 ? formatRupiah(r.penerimaan) : '-'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-rose-600 dark:text-rose-400 whitespace-nowrap">
                        {r.pengeluaran > 0 ? formatRupiah(r.pengeluaran) : '-'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                        {formatRupiah(r.saldoBerjalan)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : filteredBank.length === 0 ? (
          <p className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            Belum ada mutasi rekening bank terverifikasi.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500 dark:text-slate-400">
                  <th className="px-4 py-3 font-medium">Tanggal</th>
                  <th className="px-4 py-3 font-medium">No. Transaksi</th>
                  <th className="px-4 py-3 font-medium">Keterangan</th>
                  <th className="px-4 py-3 font-medium text-right">Dana Masuk</th>
                  <th className="px-4 py-3 font-medium text-right">Dana Keluar</th>
                  <th className="px-4 py-3 font-medium text-right">Saldo Bank</th>
                  <th className="px-4 py-3 font-medium">Bukti</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredBank.map((r) => (
                  <tr key={`${r.nomorTransaksi}-${r.jenisSumber}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 whitespace-nowrap">{formatTanggalId(r.tanggal)}</td>
                    <td className="px-4 py-3 font-mono text-xs whitespace-nowrap">{r.nomorTransaksi}</td>
                    <td className="px-4 py-3">
                      <p className="text-slate-900 dark:text-slate-100">{r.keterangan}</p>
                      {r.jenisSumber === 'SETORAN_PIMPINAN_BANK' && (
                        <p className="text-[11px] text-indigo-700 dark:text-indigo-400">
                          Tercatat dari Buku Setor kepada Pimpinan (Dana dari Rekening Bank)
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                      {r.danaMasuk > 0 ? formatRupiah(r.danaMasuk) : '-'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-rose-600 dark:text-rose-400 whitespace-nowrap">
                      {r.danaKeluar > 0 ? formatRupiah(r.danaKeluar) : '-'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                      {formatRupiah(r.saldoBank)}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                      {r.buktiNama || '-'}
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
