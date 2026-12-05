import React, { useMemo, useState } from 'react';
import {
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
  Wallet,
} from 'lucide-react';
import { ConfirmDialog, Modal } from './Modal';
import { NotificationBanner, PrintLetterhead } from './PesantrenCrest';
import { RupiahInput } from './RupiahInput';
import { SimulationBanner } from './SimulationBanner';
import {
  apiRequest,
  deleteExpense,
  fetchRevisions,
  lockExpense,
} from '../utils/api';
import { exportExpensePdf, exportToExcel, exportToPdf } from '../utils/exportUtils';
import { getThemePalette } from '../utils/themeUtils';
import { formatRupiah, formatTanggalId } from '../shared/accounting';
import { buildSimulationDataset } from '../shared/simulationData';
import {
  KATEGORI_PENGELUARAN_OPTIONS,
  type AccountTarget,
  type AppSettings,
  type CategoryRecord,
  type ExpenseRecord,
  type RevisionLog,
  type UserSessionInfo,
} from '../shared/types';

interface PengeluaranViewProps {
  expenses: ExpenseRecord[];
  categories: CategoryRecord[];
  user: UserSessionInfo;
  settings: AppSettings;
  onRefresh: () => Promise<void>;
}

const todayIso = () => new Date().toISOString().slice(0, 10);

export function PengeluaranView({ expenses, categories, user, settings, onRefresh }: PengeluaranViewProps) {
  const palette = getThemePalette(settings.warnaUtama);
  const [simActive, setSimActive] = useState(false);
  const [search, setSearch] = useState('');
  const [sumberFilter, setSumberFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const simData = useMemo(() => buildSimulationDataset(settings), [settings]);
  const activeExpenses = simActive ? simData.expenses : expenses;

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ExpenseRecord | null>(null);
  const [tanggal, setTanggal] = useState(todayIso());
  const [kategori, setKategori] = useState<string>(KATEGORI_PENGELUARAN_OPTIONS[0]);
  const [uraian, setUraian] = useState('');
  const [nominal, setNominal] = useState('');
  const [sumberDana, setSumberDana] = useState<AccountTarget>('KAS');
  const [penerimaDana, setPenerimaDana] = useState('');
  const [buktiNama, setBuktiNama] = useState<string | null>(null);
  const [buktiDataUrl, setBuktiDataUrl] = useState<string | null>(null);
  const [lockOnCreate, setLockOnCreate] = useState(false);
  const [alasanPerubahan, setAlasanPerubahan] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [lockTarget, setLockTarget] = useState<ExpenseRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ExpenseRecord | null>(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [revisionsOpen, setRevisionsOpen] = useState(false);
  const [revisions, setRevisions] = useState<RevisionLog[]>([]);
  const [previewProof, setPreviewProof] = useState<{ nama: string; url: string } | null>(null);

  const activeCategoryNames = useMemo(() => {
    const list = categories
      .filter((c) => c.tipe === 'PENGELUARAN' && c.isActive)
      .map((c) => c.nama);
    return list.length > 0 ? list : [...KATEGORI_PENGELUARAN_OPTIONS];
  }, [categories]);

  const categorySelectOptions = useMemo(() => {
    if (editing && !activeCategoryNames.includes(editing.kategori)) {
      return [editing.kategori, ...activeCategoryNames];
    }
    return activeCategoryNames;
  }, [activeCategoryNames, editing]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeExpenses.filter((e) => {
      if (sumberFilter !== 'ALL' && e.sumberDana !== sumberFilter) return false;
      if (statusFilter === 'LOCKED' && !e.isLocked) return false;
      if (statusFilter === 'UNLOCKED' && e.isLocked) return false;
      if (
        statusFilter !== 'ALL' &&
        statusFilter !== 'LOCKED' &&
        statusFilter !== 'UNLOCKED' &&
        e.statusPemeriksaan !== statusFilter
      ) {
        return false;
      }
      if (dateFrom && e.tanggal < dateFrom) return false;
      if (dateTo && e.tanggal > dateTo) return false;
      if (!q) return true;
      return (
        e.nomorTransaksi.toLowerCase().includes(q) ||
        e.kategori.toLowerCase().includes(q) ||
        e.uraian.toLowerCase().includes(q) ||
        e.penerimaDana.toLowerCase().includes(q)
      );
    });
  }, [activeExpenses, search, sumberFilter, statusFilter, dateFrom, dateTo]);

  const totalVerified = filtered
    .filter((e) => e.statusPemeriksaan === 'TERVERIFIKASI')
    .reduce((acc, e) => acc + e.nominal, 0);

  function fillSampleForm() {
    setTanggal(todayIso());
    setKategori(activeCategoryNames[0] || KATEGORI_PENGELUARAN_OPTIONS[0]);
    setUraian('Simulasi pembelian kebutuhan konsumsi & perlengkapan dapur pondok');
    setNominal('425000');
    setSumberDana('KAS');
    setPenerimaDana('Toko Sembako Al-Barokah');
    setFormError(null);
  }

  function openCreate() {
    setEditing(null);
    setTanggal(todayIso());
    setKategori(activeCategoryNames[0] || KATEGORI_PENGELUARAN_OPTIONS[0]);
    setUraian('');
    setNominal('');
    setSumberDana('KAS');
    setPenerimaDana('');
    setBuktiNama(null);
    setBuktiDataUrl(null);
    setLockOnCreate(false);
    setAlasanPerubahan('');
    setFormError(null);
    setFormOpen(true);
  }

  function openEdit(e: ExpenseRecord) {
    setEditing(e);
    setTanggal(e.tanggal);
    setKategori(e.kategori);
    setUraian(e.uraian);
    setNominal(String(e.nominal));
    setSumberDana(e.sumberDana);
    setPenerimaDana(e.penerimaDana);
    setBuktiNama(e.buktiNama);
    setBuktiDataUrl(e.buktiDataUrl);
    setAlasanPerubahan('');
    setFormError(null);
    setFormOpen(true);
  }

  function handleFileUpload(ev: React.ChangeEvent<HTMLInputElement>) {
    const file = ev.target.files?.[0];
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

  async function handleSubmit(ev: React.FormEvent) {
    ev.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      const payload = {
        tanggal,
        kategori,
        uraian,
        nominal: Number(nominal),
        sumberDana,
        penerimaDana,
        buktiNama,
        buktiDataUrl,
        ...(editing ? { alasanPerubahan } : { isLocked: lockOnCreate }),
      };
      if (editing) {
        await apiRequest(`/api/expenses/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiRequest('/api/expenses', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setFormOpen(false);
      await onRefresh();
    } catch (err) {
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
      await lockExpense(lockTarget.id);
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
      await deleteExpense(deleteTarget.id);
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      setActionError((err as Error).message);
      setDeleteTarget(null);
    } finally {
      setActionLoading(false);
    }
  }

  async function openHistory(exp: ExpenseRecord) {
    setRevisions([]);
    setRevisionsOpen(true);
    const list = await fetchRevisions('EXPENSE', exp.id);
    setRevisions(list);
  }

  function handleExport(type: 'excel' | 'pdf') {
    const cfg = {
      filenameBase: `Buku-Pengeluaran-${todayIso()}`,
      judulLaporan: 'BUKU PENGELUARAN KEUANGAN PONDOK PESANTREN',
      periodeLabel:
        dateFrom || dateTo ? `${dateFrom || 'Awal'} s/d ${dateTo || 'Sekarang'}` : 'Semua Periode Tersaring',
      petugasPenyusun: user.namaLengkap,
      settings,
      columns: ['No. Transaksi', 'Tanggal', 'Kategori', 'Uraian Kebutuhan', 'Sumber Dana', 'Penerima', 'Nominal', 'Status Kunci'],
      rows: filtered.map((e) => [
        e.nomorTransaksi,
        formatTanggalId(e.tanggal),
        e.kategori,
        e.uraian,
        e.sumberDana === 'KAS' ? 'Kas Tunai' : 'Rekening Bank',
        e.penerimaDana,
        formatRupiah(e.nominal),
        e.isLocked ? 'TERKUNCI' : 'TERCATAT (BELUM DIKUNCI)',
      ]),
      ringkasan: [{ label: 'Total Pengeluaran Tercatat', value: formatRupiah(totalVerified) }],
    };
    if (type === 'excel') void exportToExcel(cfg);
    else exportToPdf(cfg);
  }

  return (
    <div className="space-y-6">
      <PrintLetterhead
        settings={settings}
        judul="BUKU PENGELUARAN KEUANGAN PONDOK PESANTREN"
        periodeLabel={
          dateFrom || dateTo ? `${dateFrom || 'Awal'} s.d. ${dateTo || 'Sekarang'}` : 'Semua Periode Tersaring'
        }
      />
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Pengeluaran</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Catatan belanja, biaya operasional pondok, lampiran bukti nota, dan penguncian arsip transaksi
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 no-print">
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
            onClick={openCreate}
            className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg whitespace-nowrap ${palette.primaryButton}`}
          >
            <Plus className="w-4 h-4" />
            Catat Pengeluaran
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
        fillLabel="Isi Contoh Form Pengeluaran"
        moduleName="Buku Pengeluaran"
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
      <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 no-print">
        <div className="sm:col-span-2 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari no. transaksi, kategori, uraian, penerima..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
          />
        </div>
        <select
          value={sumberFilter}
          onChange={(e) => setSumberFilter(e.target.value)}
          aria-label="Filter sumber dana"
          className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
        >
          <option value="ALL">Semua Sumber Dana</option>
          <option value="KAS">Kas Tunai</option>
          <option value="BANK">Rekening Bank</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter status catatan pengeluaran"
          className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
        >
          <option value="ALL">Semua Catatan</option>
          <option value="LOCKED">Sudah Dikunci</option>
          <option value="UNLOCKED">Belum Dikunci</option>
          <option value="TERVERIFIKASI">Tercatat Resmi</option>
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

      {/* Table */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>Menampilkan {filtered.length} catatan pengeluaran</span>
          <span className="font-mono tabular-nums font-medium text-rose-600 dark:text-rose-400">
            Total Pengeluaran Sah: {formatRupiah(totalVerified)}
          </span>
        </div>

        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            Belum ada catatan pengeluaran pada filter ini.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500 dark:text-slate-400">
                  <th className="px-4 py-3 font-medium">No. Transaksi</th>
                  <th className="px-4 py-3 font-medium">Tanggal</th>
                  <th className="px-4 py-3 font-medium">Kategori &amp; Uraian</th>
                  <th className="px-4 py-3 font-medium">Penerima Dana</th>
                  <th className="px-4 py-3 font-medium">Sumber Dana</th>
                  <th className="px-4 py-3 font-medium text-right">Nominal</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium text-right no-print">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((e) => {
                  const locked = Boolean(e.isLocked);
                  const canMutate = !e.isVoided && !locked;
                  return (
                    <tr key={e.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 align-top">
                      <td className="px-4 py-3 font-mono text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {e.nomorTransaksi}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          {formatTanggalId(e.tanggal)}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-300 text-xs font-medium border border-rose-200/70 dark:border-rose-800/60">
                          <Tag className="w-3 h-3 shrink-0" />
                          {e.kategori}
                        </span>
                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">{e.uraian}</p>
                        {e.buktiNama && (
                          <button
                            type="button"
                            onClick={() => e.buktiDataUrl && setPreviewProof({ nama: e.buktiNama!, url: e.buktiDataUrl })}
                            className="mt-1 inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400 hover:underline"
                          >
                            <Paperclip className="w-3 h-3" />
                            {e.buktiNama}
                          </button>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{e.penerimaDana}</td>
                      <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          {e.sumberDana === 'KAS' ? (
                            <Wallet className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                          ) : (
                            <Landmark className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                          )}
                          {e.sumberDana === 'KAS' ? 'Kas Tunai' : 'Rekening Bank'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-rose-600 dark:text-rose-400 whitespace-nowrap">
                        {formatRupiah(e.nominal)}
                      </td>
                      <td className="px-4 py-3">
                        {locked ? (
                          <span
                            title={e.lockedBy ? `Dikunci oleh ${e.lockedBy}` : 'Pengeluaran sudah dikunci permanen'}
                            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 whitespace-nowrap"
                          >
                            <Lock className="w-3 h-3 shrink-0" />
                            Terkunci
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            <Unlock className="w-3 h-3 shrink-0 text-amber-600" />
                            Tercatat (Terbuka)
                          </span>
                        )}
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 inline-flex items-center gap-1">
                          <UserCheck className="w-3 h-3 shrink-0 text-slate-400" />
                          {e.petugasNama}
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
                                onClick={() => setLockTarget(e)}
                                aria-label={`Kunci ${e.nomorTransaksi}`}
                                title="Kunci Pengeluaran (Tidak Bisa Dihapus)"
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/60 text-[11px] font-medium whitespace-nowrap"
                              >
                                <Lock className="w-3.5 h-3.5" />
                                Kunci
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => exportExpensePdf(e, settings)}
                              aria-label={`Cetak Bukti ${e.nomorTransaksi}`}
                              title="Unduh Bukti Pengeluaran PDF"
                              className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <Printer className="w-4 h-4" />
                            </button>
                            {canMutate && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEdit(e)}
                                  aria-label={`Koreksi ${e.nomorTransaksi}`}
                                  title="Koreksi Pengeluaran"
                                  className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                  <Edit3 className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(e)}
                                  aria-label={`Hapus ${e.nomorTransaksi}`}
                                  title="Hapus Pengeluaran"
                                  className="p-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => openHistory(e)}
                              aria-label={`Riwayat ${e.nomorTransaksi}`}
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

      {/* Form Modal */}
      <Modal
        open={formOpen}
        title={editing ? `Koreksi Pengeluaran (${editing.nomorTransaksi})` : 'Catat Pengeluaran Baru'}
        subtitle="Pengeluaran terverifikasi otomatis mengurangi saldo Kas Tunai atau Rekening Bank sesuai sumber dana."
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
              <label htmlFor="exp-tanggal" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Tanggal Pengeluaran
              </label>
              <input
                id="exp-tanggal"
                type="date"
                required
                value={tanggal}
                onChange={(e) => setTanggal(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label htmlFor="exp-kategori" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Kategori Pengeluaran
              </label>
              <select
                id="exp-kategori"
                value={kategori}
                onChange={(e) => setKategori(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {categorySelectOptions.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="exp-nominal" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Nominal (Rp)
              </label>
              <RupiahInput
                id="exp-nominal"
                required
                value={nominal}
                onChange={setNominal}
                placeholder="Contoh: 300.000"
              />
            </div>

            <div>
              <label htmlFor="exp-sumber" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Sumber Dana
              </label>
              <select
                id="exp-sumber"
                value={sumberDana}
                onChange={(e) => setSumberDana(e.target.value as AccountTarget)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="KAS">Kas Tunai</option>
                <option value="BANK">Rekening Bank</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="exp-penerima" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Penerima Dana
            </label>
            <input
              id="exp-penerima"
              type="text"
              required
              value={penerimaDana}
              onChange={(e) => setPenerimaDana(e.target.value)}
              placeholder="Nama toko, vendor, atau bagian penerima dana"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>

          <div>
            <label htmlFor="exp-uraian" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Uraian Kebutuhan
            </label>
            <textarea
              id="exp-uraian"
              rows={2}
              required
              value={uraian}
              onChange={(e) => setUraian(e.target.value)}
              placeholder="Detail kebutuhan belanja atau biaya operasional..."
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>

          <div>
            <label htmlFor="exp-bukti" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Bukti Pengeluaran / Nota (Opsional)
            </label>
            <input
              id="exp-bukti"
              type="file"
              accept="image/*,.pdf"
              onChange={handleFileUpload}
              className="block w-full text-xs text-slate-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-slate-100 dark:file:bg-slate-800"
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
                <strong>Kunci permanen langsung setelah dicatat</strong> (transaksi tidak dapat diubah atau dihapus lagi).
              </span>
            </label>
          )}

          {editing && (
            <div>
              <label htmlFor="exp-alasan" className="block text-xs font-medium text-rose-700 dark:text-rose-400 mb-1">
                Alasan Perubahan (Wajib)
              </label>
              <input
                id="exp-alasan"
                type="text"
                required
                minLength={5}
                value={alasanPerubahan}
                onChange={(e) => setAlasanPerubahan(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-950"
              />
            </div>
          )}

          <div className="pt-2 flex justify-end gap-3">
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
              className="px-4 py-2 text-sm font-semibold rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white"
            >
              {submitting ? 'Menyimpan...' : 'Simpan Pengeluaran'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={revisionsOpen}
        title="Riwayat Perubahan Pengeluaran"
        onClose={() => setRevisionsOpen(false)}
      >
        {revisions.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">Belum ada riwayat perubahan.</p>
        ) : (
          <div className="space-y-3">
            {revisions.map((rev) => (
              <div key={rev.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs">
                <p className="font-semibold">{rev.changedByName} · {rev.createdAt.slice(0, 19).replace('T', ' ')}</p>
                <p className="mt-1 text-slate-600 dark:text-slate-300">Alasan: {rev.alasanPerubahan}</p>
              </div>
            ))}
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(previewProof)}
        title={previewProof?.nama || 'Bukti Pengeluaran'}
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
      <ConfirmDialog
        open={Boolean(lockTarget)}
        title="Kunci Catatan Pengeluaran"
        message={
          lockTarget
            ? `Kunci pengeluaran ${lockTarget.nomorTransaksi} (${lockTarget.kategori} · ${formatRupiah(lockTarget.nominal)}) secara permanen? Setelah dikunci, catatan tidak dapat diubah atau dihapus.`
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
        title="Hapus Catatan Pengeluaran"
        message={
          deleteTarget
            ? `Hapus catatan pengeluaran ${deleteTarget.nomorTransaksi} (${deleteTarget.kategori} · ${formatRupiah(deleteTarget.nominal)})? Tindakan ini tidak dapat dibatalkan.`
            : ''
        }
        confirmLabel="Hapus Transaksi"
        tone="rose"
        loading={actionLoading}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
