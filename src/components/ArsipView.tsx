import React, { useMemo, useState } from 'react';
import { Archive, Download, Eye, FileImage, FolderOpen, Paperclip, Search } from 'lucide-react';
import { Modal } from './Modal';
import { NotificationBanner, PrintLetterhead, VerificationStatusLabel } from './PesantrenCrest';
import { SimulationBanner } from './SimulationBanner';
import { BULAN_INDONESIA, formatRupiah, formatTanggalId } from '../shared/accounting';
import { buildSimulationDataset } from '../shared/simulationData';
import type { AppSettings, DepositRecord, ExpenseRecord, ReceiptRecord, VerificationStatus } from '../shared/types';

interface ArsipViewProps {
  receipts: ReceiptRecord[];
  expenses: ExpenseRecord[];
  deposits: DepositRecord[];
  settings: AppSettings;
}

interface ArchiveItem {
  id: string;
  jenis: 'PENERIMAAN' | 'PENGELUARAN' | 'SETORAN';
  nomor: string;
  tanggal: string;
  year: string;
  monthNum: string;
  monthLabel: string;
  pihakKetiga: string;
  uraian: string;
  nominal: number;
  status: VerificationStatus;
  buktiNama: string;
  buktiDataUrl: string | null;
}

export function ArsipView({ receipts, expenses, deposits, settings }: ArsipViewProps) {
  const [simActive, setSimActive] = useState(false);
  const [search, setSearch] = useState('');
  const [jenisFilter, setJenisFilter] = useState<'ALL' | 'PENERIMAAN' | 'PENGELUARAN' | 'SETORAN'>('ALL');
  const [yearFilter, setYearFilter] = useState('ALL');
  const [monthFilter, setMonthFilter] = useState('ALL');
  const [preview, setPreview] = useState<ArchiveItem | null>(null);

  const simData = useMemo(() => buildSimulationDataset(settings), [settings]);
  const activeReceipts = simActive ? simData.receipts : receipts;
  const activeExpenses = simActive ? simData.expenses : expenses;
  const activeDeposits = simActive ? simData.deposits : deposits;

  const allItems = useMemo<ArchiveItem[]>(() => {
    const items: ArchiveItem[] = [];

    for (const r of activeReceipts) {
      if (r.isVoided || (!r.buktiNama && !r.buktiDataUrl)) continue;
      const year = r.tanggal.slice(0, 4);
      const monthNum = r.tanggal.slice(5, 7);
      const mIdx = Math.max(0, Math.min(11, Number(monthNum) - 1));
      items.push({
        id: `rcp-${r.id}`,
        jenis: 'PENERIMAAN',
        nomor: r.nomorTransaksi,
        tanggal: r.tanggal,
        year,
        monthNum,
        monthLabel: `${BULAN_INDONESIA[mIdx]} ${year}`,
        pihakKetiga: r.namaPembayar,
        uraian: `${r.jenisPenerimaan} — ${r.keterangan}`,
        nominal: r.nominal,
        status: r.statusVerifikasi,
        buktiNama: r.buktiNama || `Bukti-${r.nomorTransaksi}`,
        buktiDataUrl: r.buktiDataUrl,
      });
    }

    for (const e of activeExpenses) {
      if (e.isVoided || (!e.buktiNama && !e.buktiDataUrl)) continue;
      const year = e.tanggal.slice(0, 4);
      const monthNum = e.tanggal.slice(5, 7);
      const mIdx = Math.max(0, Math.min(11, Number(monthNum) - 1));
      items.push({
        id: `exp-${e.id}`,
        jenis: 'PENGELUARAN',
        nomor: e.nomorTransaksi,
        tanggal: e.tanggal,
        year,
        monthNum,
        monthLabel: `${BULAN_INDONESIA[mIdx]} ${year}`,
        pihakKetiga: e.penerimaDana,
        uraian: `${e.kategori} — ${e.uraian}`,
        nominal: e.nominal,
        status: e.statusPemeriksaan,
        buktiNama: e.buktiNama || `Nota-${e.nomorTransaksi}`,
        buktiDataUrl: e.buktiDataUrl,
      });
    }

    for (const d of activeDeposits) {
      if (!d.buktiNama && !d.buktiDataUrl) continue;
      const year = d.tanggal.slice(0, 4);
      const monthNum = d.tanggal.slice(5, 7);
      const mIdx = Math.max(0, Math.min(11, Number(monthNum) - 1));
      items.push({
        id: `dep-${d.id}`,
        jenis: 'SETORAN',
        nomor: d.nomorSetoran,
        tanggal: d.tanggal,
        year,
        monthNum,
        monthLabel: `${BULAN_INDONESIA[mIdx]} ${year}`,
        pihakKetiga: d.rekeningTujuan,
        uraian: `${d.petugasPenyetor} — ${d.keterangan}`,
        nominal: d.nominal,
        status: d.statusPemeriksaan,
        buktiNama: d.buktiNama || `TandaTerima-${d.nomorSetoran}`,
        buktiDataUrl: d.buktiDataUrl,
      });
    }

    return items.sort((a, b) => b.tanggal.localeCompare(a.tanggal));
  }, [activeReceipts, activeExpenses, activeDeposits]);

  const years = useMemo(() => {
    return Array.from(new Set(allItems.map((i) => i.year))).sort((a, b) => b.localeCompare(a));
  }, [allItems]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allItems.filter((item) => {
      if (jenisFilter !== 'ALL' && item.jenis !== jenisFilter) return false;
      if (yearFilter !== 'ALL' && item.year !== yearFilter) return false;
      if (monthFilter !== 'ALL' && item.monthNum !== monthFilter) return false;
      if (!q) return true;
      return (
        item.nomor.toLowerCase().includes(q) ||
        item.pihakKetiga.toLowerCase().includes(q) ||
        item.uraian.toLowerCase().includes(q) ||
        item.buktiNama.toLowerCase().includes(q)
      );
    });
  }, [allItems, jenisFilter, yearFilter, monthFilter, search]);

  const groupedByMonth = useMemo(() => {
    const groups = new Map<string, { label: string; items: ArchiveItem[] }>();
    for (const item of filtered) {
      const key = `${item.year}-${item.monthNum}`;
      const existing = groups.get(key) ?? { label: item.monthLabel, items: [] };
      existing.items.push(item);
      groups.set(key, existing);
    }
    return Array.from(groups.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [filtered]);

  return (
    <div className="space-y-6">
      <PrintLetterhead
        settings={settings}
        judul="ARSIP BUKTI TRANSAKSI KEUANGAN"
        periodeLabel={yearFilter === 'ALL' ? 'Semua Tahun' : `Tahun ${yearFilter}`}
      />
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2.5">
          <Archive className="w-6 h-6 text-emerald-700 dark:text-emerald-400" />
          <span>Arsip Bukti Transaksi</span>
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Penyimpanan terpusat lampiran foto kuitansi, bukti transfer, nota pengeluaran, dan tanda terima setoran kepada pimpinan
        </p>
      </div>

      <SimulationBanner
        active={simActive}
        onToggle={() => setSimActive((v) => !v)}
        moduleName="Arsip Bukti Transaksi"
      />

      <div className="no-print">
        <NotificationBanner
          tone="info"
          title="Pengarsipan Terhubung dengan Nomor Transaksi"
          message={
            <span>
              Saat ini tersimpan <strong>{allItems.length}</strong> lampiran bukti transaksi (
              {allItems.filter((i) => i.jenis === 'PENERIMAAN').length} Penerimaan ·{' '}
              {allItems.filter((i) => i.jenis === 'PENGELUARAN').length} Pengeluaran ·{' '}
              {allItems.filter((i) => i.jenis === 'SETORAN').length} Setor ke Pimpinan). Lampiran dapat diunggah saat mencatat transaksi masing-masing.
            </span>
          }
        />
      </div>

      {/* Filter Bar */}
      <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 grid grid-cols-1 md:grid-cols-5 gap-3 no-print">
        <div className="md:col-span-2 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nomor transaksi, nama pembayar/penerima, atau nama file..."
            aria-label="Cari arsip bukti transaksi"
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
          />
        </div>
        <select
          value={jenisFilter}
          onChange={(e) => setJenisFilter(e.target.value as typeof jenisFilter)}
          aria-label="Filter jenis arsip"
          className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
        >
          <option value="ALL">Semua Jenis Bukti</option>
          <option value="PENERIMAAN">Bukti Penerimaan</option>
          <option value="PENGELUARAN">Bukti Pengeluaran</option>
          <option value="SETORAN">Bukti Setor ke Pimpinan</option>
        </select>
        <select
          value={yearFilter}
          onChange={(e) => setYearFilter(e.target.value)}
          aria-label="Filter tahun arsip"
          className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
        >
          <option value="ALL">Semua Tahun</option>
          {years.map((y) => (
            <option key={y} value={y}>
              Tahun {y}
            </option>
          ))}
        </select>
        <select
          value={monthFilter}
          onChange={(e) => setMonthFilter(e.target.value)}
          aria-label="Filter bulan arsip"
          className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
        >
          <option value="ALL">Semua Bulan</option>
          {BULAN_INDONESIA.map((label, idx) => {
            const val = String(idx + 1).padStart(2, '0');
            return (
              <option key={val} value={val}>
                {label}
              </option>
            );
          })}
        </select>
      </div>

      {/* Grouped Archive List */}
      {groupedByMonth.length === 0 ? (
        <div className="p-12 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-2">
          <FolderOpen className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
          <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
            Belum ada berkas bukti transaksi yang cocok dengan filter ini
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Unggah foto bukti transfer, nota belanja, atau tanda terima setoran kepada pimpinan saat mencatat transaksi agar tersimpan otomatis di arsip tahun/bulan ini.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {groupedByMonth.map(([key, group]) => (
            <div
              key={key}
              className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden"
            >
              <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <FolderOpen className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Kelompok Periode: {group.label}
                  </h2>
                </div>
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                  {group.items.length} berkas
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500 dark:text-slate-400">
                      <th className="px-4 py-3 font-medium">No. Transaksi</th>
                      <th className="px-4 py-3 font-medium">Tanggal &amp; Jenis</th>
                      <th className="px-4 py-3 font-medium">Pihak &amp; Uraian</th>
                      <th className="px-4 py-3 font-medium">Nama Berkas</th>
                      <th className="px-4 py-3 font-medium text-right">Nominal</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium text-right no-print">Berkas</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {group.items.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 align-top">
                        <td className="px-4 py-3 font-mono text-xs font-medium whitespace-nowrap">
                          {item.nomor}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                            {formatTanggalId(item.tanggal)}
                          </p>
                          <p
                            className={`text-[11px] font-semibold mt-0.5 ${
                              item.jenis === 'PENERIMAAN'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : item.jenis === 'PENGELUARAN'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-sky-700 dark:text-sky-400'
                            }`}
                          >
                            {item.jenis}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-medium text-slate-900 dark:text-slate-100">{item.pihakKetiga}</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{item.uraian}</p>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                          <span className="inline-flex items-center gap-1.5">
                            <Paperclip className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                            <span className="truncate max-w-[180px]">{item.buktiNama}</span>
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                          {formatRupiah(item.nominal)}
                        </td>
                        <td className="px-4 py-3">
                          <VerificationStatusLabel status={item.status} />
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap no-print">
                          <div className="inline-flex items-center gap-1">
                            {item.buktiDataUrl ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setPreview(item)}
                                  aria-label={`Lihat bukti ${item.nomor}`}
                                  title="Lihat Lampiran"
                                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
                                >
                                  <Eye className="w-4 h-4" />
                                </button>
                                <a
                                  href={item.buktiDataUrl}
                                  download={item.buktiNama}
                                  aria-label={`Unduh bukti ${item.nomor}`}
                                  title="Unduh Lampiran"
                                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-emerald-700 dark:text-emerald-400"
                                >
                                  <Download className="w-4 h-4" />
                                </a>
                              </>
                            ) : (
                              <span className="text-xs text-slate-400">Hanya nama berkas</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Preview Modal */}
      <Modal
        open={Boolean(preview)}
        title={preview ? `Lampiran ${preview.nomor}` : ''}
        subtitle={preview ? `${preview.buktiNama} · ${formatTanggalId(preview.tanggal)}` : ''}
        onClose={() => setPreview(null)}
        maxWidthClass="max-w-3xl"
      >
        {preview?.buktiDataUrl && (
          <div className="space-y-4">
            {preview.buktiDataUrl.startsWith('data:image/') ? (
              <img
                src={preview.buktiDataUrl}
                alt={preview.buktiNama}
                className="max-h-[65vh] mx-auto rounded-lg border border-slate-200 dark:border-slate-800 object-contain"
              />
            ) : (
              <div className="p-8 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-center space-y-3">
                <FileImage className="w-10 h-10 text-emerald-700 dark:text-emerald-400 mx-auto" />
                <p className="text-sm font-medium">{preview.buktiNama}</p>
                <p className="text-xs text-slate-500">
                  Dokumen non-gambar siap diunduh untuk dibuka di aplikasi pembaca PDF/dokumen.
                </p>
              </div>
            )}
            <div className="flex justify-end">
              <a
                href={preview.buktiDataUrl}
                download={preview.buktiNama}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white"
              >
                <Download className="w-4 h-4" />
                Unduh Lampiran
              </a>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
