import React, { useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  Calendar,
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  History,
  Landmark,
  Lock,
  Paperclip,
  Plus,
  Printer,
  Search,
  Tag,
  Trash2,
  Unlock,
  UserCheck,
} from 'lucide-react';
import { ConfirmDialog, Modal } from './Modal';
import { NotificationBanner, PrintLetterhead } from './PesantrenCrest';
import { RupiahInput } from './RupiahInput';
import { SimulationBanner } from './SimulationBanner';
import {
  apiRequest,
  ApiError,
  deleteReceipt,
  fetchRevisions,
  lockReceipt,
} from '../utils/api';
import { exportReceiptPdf, exportToExcel, exportToPdf } from '../utils/exportUtils';
import { getThemePalette } from '../utils/themeUtils';
import { buildSimulationDataset } from '../shared/simulationData';
import {
  BULAN_INDONESIA,
  formatRupiah,
  formatTanggalId,
} from '../shared/accounting';
import {
  JENIS_PENERIMAAN_OPTIONS,
  type AppSettings,
  type CategoryRecord,
  type PaymentMethod,
  type AccountTarget,
  type ReceiptRecord,
  type RevisionLog,
  type UserSessionInfo,
} from '../shared/types';

interface PenerimaanViewProps {
  receipts: ReceiptRecord[];
  categories: CategoryRecord[];
  user: UserSessionInfo;
  settings: AppSettings;
  initialStatusFilter?: string;
  onRefresh: () => Promise<void>;
}

const todayIso = () => new Date().toISOString().slice(0, 10);
const defaultPeriod = () => `${BULAN_INDONESIA[new Date().getMonth()]} ${new Date().getFullYear()}`;

export function PenerimaanView({
  receipts,
  categories,
  user,
  settings,
  initialStatusFilter,
  onRefresh,
}: PenerimaanViewProps) {
  const palette = getThemePalette(settings.warnaUtama);
  const [simActive, setSimActive] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>(initialStatusFilter || 'ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const simData = useMemo(() => buildSimulationDataset(settings), [settings]);
  const activeReceipts = simActive ? simData.receipts : receipts;

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ReceiptRecord | null>(null);
  const [tanggal, setTanggal] = useState(todayIso());
  const [namaPembayar, setNamaPembayar] = useState('');
  const [jenisPenerimaan, setJenisPenerimaan] = useState<string>(JENIS_PENERIMAAN_OPTIONS[0]);
  const [periodePembayaran, setPeriodePembayaran] = useState(defaultPeriod());
  const [nominal, setNominal] = useState('');
  const [metodePembayaran, setMetodePembayaran] = useState<PaymentMethod>('TUNAI');
  const [tujuanAkun, setTujuanAkun] = useState<AccountTarget>('KAS');
  const [keterangan, setKeterangan] = useState('');
  const [buktiNama, setBuktiNama] = useState<string | null>(null);
  const [buktiDataUrl, setBuktiDataUrl] = useState<string | null>(null);
  const [lockOnCreate, setLockOnCreate] = useState(false);
  const [alasanPerubahan, setAlasanPerubahan] = useState('');
  const [duplicateConfirm, setDuplicateConfirm] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [lockTarget, setLockTarget] = useState<ReceiptRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ReceiptRecord | null>(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [revisionsOpen, setRevisionsOpen] = useState(false);
  const [revisionsTitle, setRevisionsTitle] = useState('');
  const [revisions, setRevisions] = useState<RevisionLog[]>([]);
  const [previewProof, setPreviewProof] = useState<{ nama: string; url: string } | null>(null);

  useEffect(() => {
    if (initialStatusFilter) {
      setStatusFilter(initialStatusFilter);
    }
  }, [initialStatusFilter]);

  const activeCategoryNames = useMemo(() => {
    const list = categories
      .filter((c) => c.tipe === 'PENERIMAAN' && c.isActive)
      .map((c) => c.nama);
    return list.length > 0 ? list : [...JENIS_PENERIMAAN_OPTIONS];
  }, [categories]);

  const categorySelectOptions = useMemo(() => {
    if (editing && !activeCategoryNames.includes(editing.jenisPenerimaan)) {
      return [editing.jenisPenerimaan, ...activeCategoryNames];
    }
    return activeCategoryNames;
  }, [activeCategoryNames, editing]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeReceipts.filter((r) => {
      if (statusFilter === 'LOCKED' && !r.isLocked) return false;
      if (statusFilter === 'UNLOCKED' && r.isLocked) return false;
      if (
        statusFilter !== 'ALL' &&
        statusFilter !== 'LOCKED' &&
        statusFilter !== 'UNLOCKED' &&
        r.statusVerifikasi !== statusFilter
      ) {
        return false;
      }
      if (dateFrom && r.tanggal < dateFrom) return false;
      if (dateTo && r.tanggal > dateTo) return false;
      if (!q) return true;
      return (
        r.nomorTransaksi.toLowerCase().includes(q) ||
        r.namaPembayar.toLowerCase().includes(q) ||
        r.jenisPenerimaan.toLowerCase().includes(q) ||
        r.periodePembayaran.toLowerCase().includes(q) ||
        r.keterangan.toLowerCase().includes(q)
      );
    });
  }, [activeReceipts, search, statusFilter, dateFrom, dateTo]);

  const totalFilteredVerified = filtered
    .filter((r) => r.statusVerifikasi === 'TERVERIFIKASI')
    .reduce((acc, r) => acc + r.nominal, 0);

  function fillSampleForm() {
    setTanggal(todayIso());
    setNamaPembayar('H. Abdul Karim (Simulasi Wali Santri)');
    setJenisPenerimaan(activeCategoryNames[0] || JENIS_PENERIMAAN_OPTIONS[0]);
    setPeriodePembayaran(defaultPeriod());
    setNominal('750000');
    setMetodePembayaran('TUNAI');
    setTujuanAkun('KAS');
    setKeterangan('Simulasi pembayaran infak bulanan santri putra');
    setFormError(null);
  }

  function openCreate() {
    setEditing(null);
    setTanggal(todayIso());
    setNamaPembayar('');
    setJenisPenerimaan(activeCategoryNames[0] || JENIS_PENERIMAAN_OPTIONS[0]);
    setPeriodePembayaran(defaultPeriod());
    setNominal('');
    setMetodePembayaran('TUNAI');
    setTujuanAkun('KAS');
    setKeterangan('');
    setBuktiNama(null);
    setBuktiDataUrl(null);
    setLockOnCreate(false);
    setAlasanPerubahan('');
    setDuplicateConfirm(false);
    setFormError(null);
    setFormOpen(true);
  }

  function openEdit(r: ReceiptRecord) {
    setEditing(r);
    setTanggal(r.tanggal);
    setNamaPembayar(r.namaPembayar);
    setJenisPenerimaan(r.jenisPenerimaan);
    setPeriodePembayaran(r.periodePembayaran);
    setNominal(String(r.nominal));
    setMetodePembayaran(r.metodePembayaran);
    setTujuanAkun(r.tujuanAkun);
    setKeterangan(r.keterangan);
    setBuktiNama(r.buktiNama);
    setBuktiDataUrl(r.buktiDataUrl);
    setAlasanPerubahan('');
    setDuplicateConfirm(false);
    setFormError(null);
    setFormOpen(true);
  }

  function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      setFormError('Ukuran bukti maksimal 3 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setBuktiNama(file.name);
      setBuktiDataUrl(String(reader.result || ''));
    };
    reader.readAsDataURL(file);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      const payload = {
        tanggal,
        namaPembayar,
        jenisPenerimaan,
        periodePembayaran,
        nominal: Number(nominal),
        metodePembayaran,
        tujuanAkun,
        keterangan,
        buktiNama,
        buktiDataUrl,
        forceDuplicate: duplicateConfirm,
        ...(editing ? { alasanPerubahan } : { isLocked: lockOnCreate }),
      };
      if (editing) {
        await apiRequest(`/api/receipts/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiRequest('/api/receipts', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setFormOpen(false);
      await onRefresh();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setDuplicateConfirm(true);
      }
      setFormError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmLock() {
    if (!lockTarget) return;
    setActionError(null);
    setActionLoading(true);
    try {
      await lockReceipt(lockTarget.id);
      setLockTarget(null);
      await onRefresh();
    } catch (err) {
      setActionError((err as Error).message);
      setLockTarget(null);
    } finally {
      setActionLoading(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setActionError(null);
    setActionLoading(true);
    try {
      await deleteReceipt(deleteTarget.id);
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      setActionError((err as Error).message);
      setDeleteTarget(null);
    } finally {
      setActionLoading(false);
    }
  }

  async function openHistory(r: ReceiptRecord) {
    setRevisionsTitle(`${r.nomorTransaksi} · ${r.namaPembayar}`);
    setRevisions([]);
    setRevisionsOpen(true);
    const list = await fetchRevisions('RECEIPT', r.id);
    setRevisions(list);
  }

  function handleExport(type: 'excel' | 'pdf') {
    const cfg = {
      filenameBase: `Buku-Penerimaan-${todayIso()}`,
      judulLaporan: 'BUKU PENERIMAAN KEUANGAN PONDOK PESANTREN',
      periodeLabel: dateFrom || dateTo ? `${dateFrom || 'Awal'} s/d ${dateTo || 'Sekarang'}` : 'Semua Periode',
      petugasPenyusun: user.namaLengkap,
      settings,
      columns: ['No. Transaksi', 'Tanggal', 'Pembayar', 'Jenis', 'Periode', 'Metode/Akun', 'Nominal', 'Petugas', 'Status Kunci'],
      rows: filtered.map((r) => [
        r.nomorTransaksi,
        formatTanggalId(r.tanggal),
        r.namaPembayar,
        r.jenisPenerimaan,
        r.periodePembayaran,
        `${r.metodePembayaran} -> ${r.tujuanAkun}`,
        formatRupiah(r.nominal),
        r.petugasNama,
        r.isLocked ? 'TERKUNCI (UANG MASUK)' : 'TERCATAT (BELUM DIKUNCI)',
      ]),
      ringkasan: [
        { label: 'Jumlah Baris Ditampilkan', value: `${filtered.length} transaksi` },
        { label: 'Total Penerimaan Tercatat', value: formatRupiah(totalFilteredVerified) },
      ],
    };
    if (type === 'excel') {
      void exportToExcel(cfg);
    } else {
      exportToPdf(cfg);
    }
  }

  return (
    <div className="space-y-6">
      <PrintLetterhead
        settings={settings}
        judul="BUKU PENERIMAAN KEUANGAN PONDOK PESANTREN"
        periodeLabel={
          dateFrom || dateTo ? `${dateFrom || 'Awal'} s.d. ${dateTo || 'Sekarang'}` : 'Semua Periode'
        }
      />
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            Penerimaan &amp; Pembayaran
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Pencatatan uang masuk oleh bendahara, lampiran bukti transaksi, cetak kuitansi resmi, serta penguncian permanen untuk uang yang sudah masuk
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 no-print">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Printer className="w-4 h-4 text-slate-600 dark:text-slate-300" />
            Cetak
          </button>
          <button
            type="button"
            onClick={() => handleExport('excel')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            Ekspor Excel
          </button>
          <button
            type="button"
            onClick={() => handleExport('pdf')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <FileText className="w-4 h-4 text-rose-600 dark:text-rose-400" />
            Ekspor PDF
          </button>
          <button
            type="button"
            onClick={openCreate}
            className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg whitespace-nowrap ${palette.primaryButton}`}
          >
            <Plus className="w-4 h-4" />
            Tambah Penerimaan
          </button>
        </div>
      </div>

      <SimulationBanner
        active={simActive}
        onToggle={() => setSimActive((v) => !v)}
        onFillSample={() => {
          openCreate();
          fillSampleForm();
        }}
        fillLabel="Isi Contoh Form Penerimaan"
        moduleName="Buku Penerimaan"
      />

      {actionError && (
        <NotificationBanner
          tone="danger"
          title="Aksi Tidak Dapat Diproses"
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
      <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 no-print">
        <div className="sm:col-span-2 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari no. transaksi, nama pembayar, jenis..."
            aria-label="Cari transaksi penerimaan"
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter status catatan penerimaan"
          className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
        >
          <option value="ALL">Semua Catatan</option>
          <option value="LOCKED">Uang Masuk Terkunci</option>
          <option value="UNLOCKED">Belum Dikunci</option>
          <option value="TERVERIFIKASI">Tercatat Resmi</option>
        </select>
        <input
          type="date"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
          aria-label="Dari tanggal"
          className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
        />
        <input
          type="date"
          value={dateTo}
          onChange={(e) => setDateTo(e.target.value)}
          aria-label="Sampai tanggal"
          className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
        />
      </div>

      {/* Table */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>Menampilkan {filtered.length} catatan penerimaan</span>
          <span className="font-mono tabular-nums font-medium text-emerald-700 dark:text-emerald-400">
            Total Penerimaan Sah: {formatRupiah(totalFilteredVerified)}
          </span>
        </div>

        {filtered.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Belum ada transaksi penerimaan yang sesuai dengan filter saat ini.
            </p>
            <button
              type="button"
              onClick={openCreate}
              className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-medium"
            >
              <Plus className="w-4 h-4" />
              Catat Penerimaan Baru
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500 dark:text-slate-400">
                  <th className="px-4 py-3 font-medium">No. Transaksi</th>
                  <th className="px-4 py-3 font-medium">Tanggal</th>
                  <th className="px-4 py-3 font-medium">Pembayar &amp; Keterangan</th>
                  <th className="px-4 py-3 font-medium">Jenis &amp; Periode</th>
                  <th className="px-4 py-3 font-medium">Metode / Tujuan</th>
                  <th className="px-4 py-3 font-medium text-right">Nominal</th>
                  <th className="px-4 py-3 font-medium">Status &amp; Petugas</th>
                  <th className="px-4 py-3 font-medium text-right no-print">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((r) => {
                  const locked = Boolean(r.isLocked);
                  const canMutate = !r.isVoided && !locked;
                  return (
                    <tr key={r.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 align-top">
                      <td className="px-4 py-3 font-mono text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {r.nomorTransaksi}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          {formatTanggalId(r.tanggal)}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900 dark:text-slate-100">{r.namaPembayar}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{r.keterangan}</p>
                        {r.buktiNama && (
                          <button
                            type="button"
                            onClick={() => r.buktiDataUrl && setPreviewProof({ nama: r.buktiNama!, url: r.buktiDataUrl })}
                            className="mt-1 inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400 hover:underline"
                          >
                            <Paperclip className="w-3 h-3" />
                            {r.buktiNama}
                          </button>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 text-xs font-medium border border-emerald-200/70 dark:border-emerald-800/60">
                          <Tag className="w-3 h-3 shrink-0" />
                          {r.jenisPenerimaan}
                        </span>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{r.periodePembayaran}</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          {r.tujuanAkun === 'KAS' ? (
                            <Banknote className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          ) : (
                            <Landmark className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                          )}
                          {r.metodePembayaran} · {r.tujuanAkun === 'KAS' ? 'Kas Tunai' : 'Rekening Bank'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                        {formatRupiah(r.nominal)}
                      </td>
                      <td className="px-4 py-3">
                        {locked ? (
                          <span
                            title={r.lockedBy ? `Dikunci oleh ${r.lockedBy}` : 'Uang masuk sudah dikunci permanen'}
                            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 whitespace-nowrap"
                          >
                            <Lock className="w-3 h-3 shrink-0" />
                            Terkunci (Uang Masuk)
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            <Unlock className="w-3 h-3 shrink-0 text-amber-600" />
                            Tercatat (Terbuka)
                          </span>
                        )}
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 inline-flex items-center gap-1">
                          <UserCheck className="w-3 h-3 shrink-0 text-slate-400" />
                          {r.petugasNama}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-right no-print">
                        {simActive ? (
                          <span className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                            Data Simulasi
                          </span>
                        ) : (
                          <div className="inline-flex flex-wrap items-center justify-end gap-1">
                            {canMutate && (
                              <button
                                type="button"
                                onClick={() => setLockTarget(r)}
                                aria-label={`Kunci Uang Masuk ${r.nomorTransaksi}`}
                                title="Kunci Uang Masuk (Tidak Bisa Dihapus)"
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/60 text-[11px] font-medium whitespace-nowrap"
                              >
                                <Lock className="w-3.5 h-3.5" />
                                Kunci
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => exportReceiptPdf(r, settings)}
                              aria-label={`Cetak Kuitansi ${r.nomorTransaksi}`}
                              title="Unduh Kuitansi PDF"
                              className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <Printer className="w-4 h-4" />
                            </button>
                            {canMutate && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEdit(r)}
                                  aria-label={`Koreksi ${r.nomorTransaksi}`}
                                  title="Koreksi Transaksi"
                                  className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                  <Edit3 className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(r)}
                                  aria-label={`Hapus ${r.nomorTransaksi}`}
                                  title="Hapus Transaksi"
                                  className="p-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => openHistory(r)}
                              aria-label={`Riwayat Perubahan ${r.nomorTransaksi}`}
                              title="Riwayat Perubahan"
                              className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <History className="w-4 h-4" />
                            </button>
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

      {/* Add / Edit Modal */}
      <Modal
        open={formOpen}
        title={editing ? `Koreksi Penerimaan (${editing.nomorTransaksi})` : 'Catat Penerimaan Baru'}
        subtitle="Nama pembayar diisi langsung secara manual tanpa master data santri."
        onClose={() => setFormOpen(false)}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {!editing && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={fillSampleForm}
                className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
              >
                Isi Contoh Data Simulasi
              </button>
            </div>
          )}
          {formError && (
            <div role="alert" className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="rcp-tanggal" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Tanggal Penerimaan
              </label>
              <input
                id="rcp-tanggal"
                type="date"
                required
                value={tanggal}
                onChange={(e) => setTanggal(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label htmlFor="rcp-pembayar" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Nama Pembayar (Input Manual)
              </label>
              <input
                id="rcp-pembayar"
                type="text"
                required
                value={namaPembayar}
                onChange={(e) => setNamaPembayar(e.target.value)}
                placeholder="Nama lengkap pembayar / donatur"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label htmlFor="rcp-jenis" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Jenis Penerimaan
              </label>
              <select
                id="rcp-jenis"
                value={jenisPenerimaan}
                onChange={(e) => setJenisPenerimaan(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {categorySelectOptions.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="rcp-periode" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Periode Pembayaran
              </label>
              <input
                id="rcp-periode"
                type="text"
                required
                value={periodePembayaran}
                onChange={(e) => setPeriodePembayaran(e.target.value)}
                placeholder="Contoh: November 2026"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label htmlFor="rcp-nominal" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Nominal (Rp)
              </label>
              <RupiahInput
                id="rcp-nominal"
                required
                value={nominal}
                onChange={setNominal}
                placeholder="Contoh: 500.000"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="rcp-metode" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Metode
                </label>
                <select
                  id="rcp-metode"
                  value={metodePembayaran}
                  onChange={(e) => {
                    const next = e.target.value as PaymentMethod;
                    setMetodePembayaran(next);
                    setTujuanAkun(next === 'TRANSFER' ? 'BANK' : 'KAS');
                  }}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="TUNAI">Tunai</option>
                  <option value="TRANSFER">Transfer</option>
                </select>
              </div>
              <div>
                <label htmlFor="rcp-tujuan" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Tujuan Akun
                </label>
                <select
                  id="rcp-tujuan"
                  value={tujuanAkun}
                  onChange={(e) => setTujuanAkun(e.target.value as AccountTarget)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="KAS">Kas Tunai</option>
                  <option value="BANK">Rekening Bank</option>
                </select>
              </div>
            </div>
          </div>

          <div>
            <label htmlFor="rcp-ket" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Keterangan Pembayaran
            </label>
            <textarea
              id="rcp-ket"
              rows={2}
              required
              value={keterangan}
              onChange={(e) => setKeterangan(e.target.value)}
              placeholder="Uraian singkat pembayaran..."
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>

          <div>
            <label htmlFor="rcp-bukti" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Unggah Bukti Transaksi (Opsional, Gambar/PDF maks 3 MB)
            </label>
            <input
              id="rcp-bukti"
              type="file"
              accept="image/*,.pdf"
              onChange={handleFileUpload}
              className="block w-full text-xs text-slate-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-slate-100 dark:file:bg-slate-800 file:text-slate-700 dark:file:text-slate-200"
            />
            {buktiNama && (
              <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-400">
                Terlampir: {buktiNama}
              </p>
            )}
          </div>

          {!editing && (
            <label className="flex items-start gap-2.5 p-3 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-950 dark:text-emerald-200 cursor-pointer">
              <input
                type="checkbox"
                checked={lockOnCreate}
                onChange={(e) => setLockOnCreate(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                <strong>Uang sudah masuk ke Kas/Bank &amp; kunci permanen</strong> (catatan langsung terkunci dan tidak dapat dihapus atau diubah lagi).
              </span>
            </label>
          )}

          {editing && (
            <div>
              <label htmlFor="rcp-alasan" className="block text-xs font-medium text-rose-700 dark:text-rose-400 mb-1">
                Alasan Koreksi / Perubahan (Wajib dicatat dalam riwayat perubahan)
              </label>
              <input
                id="rcp-alasan"
                type="text"
                required
                minLength={5}
                value={alasanPerubahan}
                onChange={(e) => setAlasanPerubahan(e.target.value)}
                placeholder="Jelaskan alasan koreksi nominal/data..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-950"
              />
            </div>
          )}

          {duplicateConfirm && (
            <label className="flex items-start gap-2.5 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
              <input
                type="checkbox"
                checked={duplicateConfirm}
                onChange={(e) => setDuplicateConfirm(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                Saya memastikan ini bukan transaksi ganda yang sama dan tetap ingin mencatat transaksi terpisah.
              </span>
            </label>
          )}

          <div className="pt-2 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-sm font-semibold rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-50"
            >
              {submitting ? 'Menyimpan...' : editing ? 'Simpan Koreksi' : 'Simpan Penerimaan'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(lockTarget)}
        title="Kunci Transaksi Uang Masuk"
        message={
          lockTarget
            ? `Apakah uang sebesar ${formatRupiah(lockTarget.nominal)} (${lockTarget.nomorTransaksi} · ${lockTarget.namaPembayar}) sudah benar-benar masuk ke ${lockTarget.tujuanAkun === 'KAS' ? 'Kas Tunai' : 'Rekening Bank'}? Setelah dikunci, transaksi ini tidak dapat diubah maupun dihapus.`
            : ''
        }
        confirmLabel="Kunci Permanen"
        tone="amber"
        loading={actionLoading}
        onConfirm={() => void handleConfirmLock()}
        onCancel={() => setLockTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Hapus Catatan Penerimaan"
        message={
          deleteTarget
            ? `Hapus catatan penerimaan ${deleteTarget.nomorTransaksi} (${deleteTarget.namaPembayar} · ${formatRupiah(deleteTarget.nominal)})? Tindakan ini tidak dapat dibatalkan.`
            : ''
        }
        confirmLabel="Hapus Transaksi"
        tone="rose"
        loading={actionLoading}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />

      {/* Revision History Modal */}
      <Modal
        open={revisionsOpen}
        title="Riwayat Perubahan Transaksi"
        subtitle={revisionsTitle}
        onClose={() => setRevisionsOpen(false)}
      >
        {revisions.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400 py-4">
            Belum ada riwayat perubahan pada transaksi ini.
          </p>
        ) : (
          <div className="space-y-3">
            {revisions.map((rev) => (
              <div key={rev.id} className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs space-y-1">
                <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">{rev.changedByName}</span>
                  <span className="font-mono">{rev.createdAt.slice(0, 19).replace('T', ' ')}</span>
                </div>
                <p className="text-slate-700 dark:text-slate-200">
                  Alasan: <span className="font-medium">{rev.alasanPerubahan}</span>
                </p>
              </div>
            ))}
          </div>
        )}
      </Modal>

      {/* Proof Attachment Modal */}
      <Modal
        open={Boolean(previewProof)}
        title={previewProof?.nama || 'Bukti Transaksi'}
        onClose={() => setPreviewProof(null)}
      >
        {previewProof && (
          <div className="space-y-3">
            {previewProof.url.startsWith('data:image/') ? (
              <img
                src={previewProof.url}
                alt={previewProof.nama}
                className="max-h-[60vh] mx-auto rounded-lg border border-slate-200 dark:border-slate-700"
              />
            ) : (
              <p className="text-sm text-slate-600 dark:text-slate-300">
                File terlampir siap diunduh: <span className="font-mono">{previewProof.nama}</span>
              </p>
            )}
            <div className="flex justify-end">
              <a
                href={previewProof.url}
                download={previewProof.nama}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-700 text-white text-sm font-medium"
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
