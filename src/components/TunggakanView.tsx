import React, { useMemo, useState } from 'react';
import {
  Banknote,
  FileSpreadsheet,
  FileText,
  Lock,
  Plus,
  Printer,
  Search,
  Tag,
  Trash2,
  User,
} from 'lucide-react';
import { ConfirmDialog, Modal } from './Modal';
import { ArrearsStatusLabel, NotificationBanner, PrintLetterhead } from './PesantrenCrest';
import { RupiahInput } from './RupiahInput';
import { SimulationBanner } from './SimulationBanner';
import { apiRequest, deleteArrear } from '../utils/api';
import { exportToExcel, exportToPdf } from '../utils/exportUtils';
import { getThemePalette } from '../utils/themeUtils';
import {
  BULAN_INDONESIA,
  formatRupiah,
  formatTanggalId,
  isArrearLockedByPayment,
} from '../shared/accounting';
import { buildSimulationDataset } from '../shared/simulationData';
import {
  JENIS_PENERIMAAN_OPTIONS,
  type AppSettings,
  type ArrearsRecord,
  type CategoryRecord,
  type UserSessionInfo,
} from '../shared/types';

interface TunggakanViewProps {
  arrears: ArrearsRecord[];
  categories: CategoryRecord[];
  user: UserSessionInfo;
  settings: AppSettings;
  onRefresh: () => Promise<void>;
}

const todayIso = () => new Date().toISOString().slice(0, 10);
const defaultPeriod = () => `${BULAN_INDONESIA[new Date().getMonth()]} ${new Date().getFullYear()}`;

export function TunggakanView({ arrears, categories, user, settings, onRefresh }: TunggakanViewProps) {
  const palette = getThemePalette(settings.warnaUtama);
  const [simActive, setSimActive] = useState(false);
  const simData = useMemo(() => buildSimulationDataset(settings), [settings]);
  const activeArrears = simActive ? simData.arrears : arrears;
  const activeCategoryNames = useMemo(() => {
    const list = categories
      .filter((c) => c.tipe === 'PENERIMAAN' && c.isActive)
      .map((c) => c.nama);
    return list.length > 0 ? list : [...JENIS_PENERIMAAN_OPTIONS];
  }, [categories]);

  const [search, setSearch] = useState('');
  const [periodeFilter, setPeriodeFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const [formOpen, setFormOpen] = useState(false);
  const [namaPenunggak, setNamaPenunggak] = useState('');
  const [jenisKewajiban, setJenisKewajiban] = useState<string>(
    activeCategoryNames[0] || JENIS_PENERIMAAN_OPTIONS[0]
  );
  const [periodeTunggakan, setPeriodeTunggakan] = useState(defaultPeriod());
  const [nominalKewajiban, setNominalKewajiban] = useState('');
  const [nominalDibayar, setNominalDibayar] = useState('0');
  const [tanggalPencatatan, setTanggalPencatatan] = useState(todayIso());
  const [keterangan, setKeterangan] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [payTarget, setPayTarget] = useState<ArrearsRecord | null>(null);
  const [jumlahBayar, setJumlahBayar] = useState('');
  const [payNote, setPayNote] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<ArrearsRecord | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const uniquePeriods = useMemo(
    () => Array.from(new Set(activeArrears.map((a) => a.periodeTunggakan))),
    [activeArrears]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeArrears.filter((a) => {
      if (periodeFilter !== 'ALL' && a.periodeTunggakan !== periodeFilter) return false;
      if (statusFilter !== 'ALL' && a.statusPembayaran !== statusFilter) return false;
      if (!q) return true;
      return (
        a.nomorCatatan.toLowerCase().includes(q) ||
        a.namaPenunggak.toLowerCase().includes(q) ||
        a.jenisKewajiban.toLowerCase().includes(q) ||
        a.periodeTunggakan.toLowerCase().includes(q)
      );
    });
  }, [activeArrears, search, periodeFilter, statusFilter]);

  const rekapBulanan = useMemo(() => {
    const map = new Map<
      string,
      { periode: string; kewajiban: number; dibayar: number; sisa: number; count: number }
    >();
    for (const a of activeArrears) {
      const cur = map.get(a.periodeTunggakan) || {
        periode: a.periodeTunggakan,
        kewajiban: 0,
        dibayar: 0,
        sisa: 0,
        count: 0,
      };
      cur.kewajiban += a.nominalKewajiban;
      cur.dibayar += a.nominalDibayar;
      cur.sisa += a.sisaTunggakan;
      cur.count += 1;
      map.set(a.periodeTunggakan, cur);
    }
    return Array.from(map.values());
  }, [activeArrears]);

  function fillSampleForm() {
    setNamaPenunggak('Sdr. Ahmad Muzaqi (Simulasi)');
    setJenisKewajiban(activeCategoryNames[0] || JENIS_PENERIMAAN_OPTIONS[0]);
    setPeriodeTunggakan(defaultPeriod());
    setNominalKewajiban('600000');
    setNominalDibayar('200000');
    setTanggalPencatatan(todayIso());
    setKeterangan('Simulasi pencatatan kewajiban infak yang dicicil');
    setFormError(null);
  }

  async function handleCreate(ev: React.FormEvent) {
    ev.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      await apiRequest('/api/arrears', {
        method: 'POST',
        body: JSON.stringify({
          namaPenunggak,
          jenisKewajiban,
          periodeTunggakan,
          nominalKewajiban: Number(nominalKewajiban),
          nominalDibayar: Number(nominalDibayar || 0),
          tanggalPencatatan,
          keterangan: keterangan || 'Catatan kewajiban pembayaran',
        }),
      });
      setFormOpen(false);
      await onRefresh();
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePaySubmit(ev: React.FormEvent) {
    ev.preventDefault();
    if (!payTarget) return;
    setFormError(null);
    setSubmitting(true);
    try {
      await apiRequest(`/api/arrears/${payTarget.id}/pay`, {
        method: 'POST',
        body: JSON.stringify({
          jumlahBayar: Number(jumlahBayar),
          keterangan: payNote,
        }),
      });
      setPayTarget(null);
      await onRefresh();
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setActionError(null);
    setDeleteLoading(true);
    try {
      await deleteArrear(deleteTarget.id);
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      setActionError((err as Error).message);
      setDeleteTarget(null);
    } finally {
      setDeleteLoading(false);
    }
  }

  function handleExport(type: 'excel' | 'pdf') {
    const cfg = {
      filenameBase: `Buku-Tunggakan-${todayIso()}`,
      judulLaporan: 'BUKU CATATAN TUNGGAKAN PEMBAYARAN',
      periodeLabel: periodeFilter === 'ALL' ? 'Semua Periode' : periodeFilter,
      petugasPenyusun: user.namaLengkap,
      settings,
      columns: [
        'No. Catatan',
        'Nama',
        'Jenis Kewajiban',
        'Periode',
        'Kewajiban',
        'Sudah Dibayar',
        'Sisa Tunggakan',
        'Status',
      ],
      rows: filtered.map((a) => [
        a.nomorCatatan,
        a.namaPenunggak,
        a.jenisKewajiban,
        a.periodeTunggakan,
        formatRupiah(a.nominalKewajiban),
        formatRupiah(a.nominalDibayar),
        formatRupiah(a.sisaTunggakan),
        a.statusPembayaran,
      ]),
      ringkasan: [
        {
          label: 'Total Sisa Tunggakan',
          value: formatRupiah(filtered.reduce((s, a) => s + a.sisaTunggakan, 0)),
        },
      ],
    };
    if (type === 'excel') void exportToExcel(cfg);
    else exportToPdf(cfg);
  }

  return (
    <div className="space-y-6">
      <PrintLetterhead
        settings={settings}
        judul="BUKU CATATAN TUNGGAKAN PEMBAYARAN"
        periodeLabel={periodeFilter === 'ALL' ? 'Semua Periode' : periodeFilter}
      />
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Buku Tunggakan</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Pencatatan kewajiban pembayaran yang belum selesai secara manual tanpa master data santri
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
          <button
            type="button"
            onClick={() => {
              setNamaPenunggak('');
              setJenisKewajiban(activeCategoryNames[0] || JENIS_PENERIMAAN_OPTIONS[0]);
              setNominalKewajiban('');
              setNominalDibayar('0');
              setKeterangan('');
              setFormError(null);
              setFormOpen(true);
            }}
            className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg whitespace-nowrap ${palette.primaryButton}`}
          >
            <Plus className="w-4 h-4" />
            Catat Tunggakan
          </button>
        </div>
      </div>

      <SimulationBanner
        active={simActive}
        onToggle={() => setSimActive((v) => !v)}
        onFillSample={() => {
          fillSampleForm();
          setFormOpen(true);
        }}
        fillLabel="Isi Contoh Form Tunggakan"
        moduleName="Buku Tunggakan"
      />

      {actionError && (
        <NotificationBanner
          tone="danger"
          title="Gagal Menghapus Catatan"
          message={actionError}
          action={
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-xs font-medium"
            >
              Tutup
            </button>
          }
        />
      )}

      {/* Filters */}
      <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 no-print">
        <div className="md:col-span-2 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama, no. catatan, jenis kewajiban..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
          />
        </div>
        <select
          value={periodeFilter}
          onChange={(e) => setPeriodeFilter(e.target.value)}
          aria-label="Filter periode tunggakan"
          className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
        >
          <option value="ALL">Semua Periode</option>
          {uniquePeriods.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter status tunggakan"
          className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
        >
          <option value="ALL">Semua Status</option>
          <option value="BELUM_LUNAS">Belum Lunas</option>
          <option value="MENUNGGAK_SEBAGIAN">Menunggak Sebagian</option>
          <option value="LUNAS">Lunas</option>
        </select>
      </div>

      {/* Arrears Table */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            Belum ada data catatan tunggakan.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500 dark:text-slate-400">
                  <th className="px-4 py-3 font-medium">No. Catatan</th>
                  <th className="px-4 py-3 font-medium">Nama &amp; Keterangan</th>
                  <th className="px-4 py-3 font-medium">Kewajiban &amp; Periode</th>
                  <th className="px-4 py-3 font-medium text-right">Kewajiban</th>
                  <th className="px-4 py-3 font-medium text-right">Sudah Dibayar</th>
                  <th className="px-4 py-3 font-medium text-right">Sisa</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium text-right no-print">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((a) => {
                  const lockedByPayment = isArrearLockedByPayment(a);
                  return (
                  <tr key={a.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-mono text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {a.nomorCatatan}
                      <div className="text-[11px] text-slate-400">{formatTanggalId(a.tanggalPencatatan)}</div>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
                        <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        {a.namaPenunggak}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">{a.keterangan}</p>
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-orange-50 dark:bg-orange-950/50 text-orange-800 dark:text-orange-300 text-xs font-medium border border-orange-200/70 dark:border-orange-800/60">
                        <Tag className="w-3 h-3 shrink-0" />
                        {a.jenisKewajiban}
                      </span>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{a.periodeTunggakan}</p>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      {formatRupiah(a.nominalKewajiban)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatRupiah(a.nominalDibayar)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-rose-600 dark:text-rose-400">
                      {formatRupiah(a.sisaTunggakan)}
                    </td>
                    <td className="px-4 py-3">
                      <ArrearsStatusLabel status={a.statusPembayaran} />
                    </td>
                    <td className="px-4 py-3 text-right no-print">
                      {simActive ? (
                        <span className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                          Data Simulasi
                        </span>
                      ) : (
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          {a.statusPembayaran !== 'LUNAS' && (
                            <button
                              type="button"
                              onClick={() => {
                                setPayTarget(a);
                                setJumlahBayar(String(a.sisaTunggakan));
                                setPayNote('');
                                setFormError(null);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 text-xs font-medium hover:bg-emerald-100 whitespace-nowrap"
                            >
                              <Banknote className="w-3.5 h-3.5" />
                              Catat Bayar
                            </button>
                          )}
                          {lockedByPayment ? (
                            <span
                              title="Tidak dapat dihapus karena sudah terdapat pembayaran masuk"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 whitespace-nowrap"
                            >
                              <Lock className="w-3 h-3 shrink-0" />
                              Terkunci (Uang Masuk)
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(a)}
                              aria-label={`Hapus ${a.nomorCatatan}`}
                              title="Hapus Catatan Tunggakan"
                              className="p-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Monthly Arrears Summary */}
      {rekapBulanan.length > 0 && (
        <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-4">
            Rekap Tunggakan per Periode / Bulan
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500 dark:text-slate-400">
                  <th className="pb-2.5 font-medium">Periode</th>
                  <th className="pb-2.5 font-medium text-right">Jumlah Catatan</th>
                  <th className="pb-2.5 font-medium text-right">Total Kewajiban</th>
                  <th className="pb-2.5 font-medium text-right">Sudah Dibayar</th>
                  <th className="pb-2.5 font-medium text-right">Sisa Tunggakan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rekapBulanan.map((b) => (
                  <tr key={b.periode}>
                    <td className="py-2.5 font-medium">{b.periode}</td>
                    <td className="py-2.5 text-right font-mono tabular-nums">{b.count}</td>
                    <td className="py-2.5 text-right font-mono tabular-nums">{formatRupiah(b.kewajiban)}</td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatRupiah(b.dibayar)}
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums font-semibold text-rose-600 dark:text-rose-400">
                      {formatRupiah(b.sisa)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create Arrear Modal */}
      <Modal
        open={formOpen}
        title="Catat Tunggakan Baru"
        subtitle="Status Lunas, Menunggak Sebagian, atau Belum Lunas dihitung otomatis."
        onClose={() => setFormOpen(false)}
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={fillSampleForm}
              className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
            >
              Isi Contoh Data Simulasi
            </button>
          </div>
          {formError && (
            <div role="alert" className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/50 text-xs text-rose-700 dark:text-rose-300">
              {formError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="tng-nama" className="block text-xs font-medium mb-1">
                Nama yang Memiliki Tunggakan (Manual)
              </label>
              <input
                id="tng-nama"
                type="text"
                required
                value={namaPenunggak}
                onChange={(e) => setNamaPenunggak(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label htmlFor="tng-jenis" className="block text-xs font-medium mb-1">
                Jenis Kewajiban
              </label>
              <select
                id="tng-jenis"
                value={jenisKewajiban}
                onChange={(e) => setJenisKewajiban(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {activeCategoryNames.map((j) => (
                  <option key={j} value={j}>
                    {j}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="tng-periode" className="block text-xs font-medium mb-1">
                Periode Tunggakan
              </label>
              <input
                id="tng-periode"
                type="text"
                required
                value={periodeTunggakan}
                onChange={(e) => setPeriodeTunggakan(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label htmlFor="tng-tanggal" className="block text-xs font-medium mb-1">
                Tanggal Pencatatan
              </label>
              <input
                id="tng-tanggal"
                type="date"
                required
                value={tanggalPencatatan}
                onChange={(e) => setTanggalPencatatan(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label htmlFor="tng-kewajiban" className="block text-xs font-medium mb-1">
                Nominal Kewajiban (Rp)
              </label>
              <RupiahInput
                id="tng-kewajiban"
                required
                value={nominalKewajiban}
                onChange={setNominalKewajiban}
                placeholder="Contoh: 450.000"
              />
            </div>
            <div>
              <label htmlFor="tng-dibayar" className="block text-xs font-medium mb-1">
                Nominal Sudah Dibayar (Rp)
              </label>
              <RupiahInput
                id="tng-dibayar"
                required
                value={nominalDibayar}
                onChange={setNominalDibayar}
                placeholder="0"
              />
            </div>
          </div>
          <div>
            <label htmlFor="tng-ket" className="block text-xs font-medium mb-1">
              Keterangan
            </label>
            <input
              id="tng-ket"
              type="text"
              required
              value={keterangan}
              onChange={(e) => setKeterangan(e.target.value)}
              placeholder="Catatan tambahan atau kesepakatan pelunasan"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div className="flex justify-end gap-3">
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
              className="px-4 py-2 text-sm font-semibold rounded-lg bg-emerald-700 text-white"
            >
              Simpan Tunggakan
            </button>
          </div>
        </form>
      </Modal>

      {/* Payment Modal */}
      <Modal
        open={Boolean(payTarget)}
        title="Catat Pelunasan Tunggakan"
        subtitle={payTarget ? `${payTarget.nomorCatatan} · ${payTarget.namaPenunggak} (Sisa: ${formatRupiah(payTarget.sisaTunggakan)})` : ''}
        onClose={() => setPayTarget(null)}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handlePaySubmit} className="space-y-4">
          {formError && (
            <div role="alert" className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/50 text-xs text-rose-700">
              {formError}
            </div>
          )}
          <div>
            <label htmlFor="pay-amount" className="block text-xs font-medium mb-1">
              Nominal Pembayaran (Rp)
            </label>
            <RupiahInput
              id="pay-amount"
              required
              value={jumlahBayar}
              onChange={setJumlahBayar}
              placeholder="Contoh: 200.000"
            />
          </div>
          <div>
            <label htmlFor="pay-note" className="block text-xs font-medium mb-1">
              Keterangan Pelunasan (Nomor Kuitansi Penerimaan Terkait)
            </label>
            <input
              id="pay-note"
              type="text"
              value={payNote}
              onChange={(e) => setPayNote(e.target.value)}
              placeholder="Contoh: Ref PNR-202611-0004"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setPayTarget(null)}
              className="px-4 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-sm font-semibold rounded-lg bg-emerald-700 text-white"
            >
              Simpan Pembayaran
            </button>
          </div>
        </form>
      </Modal>
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Hapus Catatan Tunggakan"
        message={
          deleteTarget
            ? `Hapus catatan tunggakan ${deleteTarget.nomorCatatan} (${deleteTarget.namaPenunggak} · ${formatRupiah(deleteTarget.nominalKewajiban)})? Catatan yang sudah memiliki pembayaran masuk tidak dapat dihapus.`
            : ''
        }
        confirmLabel="Hapus Tunggakan"
        tone="rose"
        loading={deleteLoading}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
