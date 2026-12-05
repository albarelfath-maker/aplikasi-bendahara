import React, { useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  Calendar,
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  History,
  Info,
  Landmark,
  Lock,
  Paperclip,
  Plus,
  Printer,
  Search,
  Sparkles,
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
  deleteDeposit,
  fetchRevisions,
  lockDeposit,
} from '../utils/api';
import { exportToExcel, exportToPdf } from '../utils/exportUtils';
import { getThemePalette } from '../utils/themeUtils';
import { formatRupiah, formatTanggalId } from '../shared/accounting';
import { buildSimulationDataset } from '../shared/simulationData';
import type {
  AccountTarget,
  AppSettings,
  DepositRecord,
  RevisionLog,
  UserSessionInfo,
} from '../shared/types';

interface SetoranViewProps {
  deposits: DepositRecord[];
  saldoKas: number;
  saldoBank: number;
  user: UserSessionInfo;
  settings: AppSettings;
  onRefresh: () => Promise<void>;
}

const todayIso = () => new Date().toISOString().slice(0, 10);

export function SetoranView({
  deposits,
  saldoKas,
  saldoBank,
  user,
  settings,
  onRefresh,
}: SetoranViewProps) {
  const [simActive, setSimActive] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<DepositRecord | null>(null);
  const [tanggal, setTanggal] = useState(todayIso());
  const [nominal, setNominal] = useState('');
  const [sumberDana, setSumberDana] = useState<AccountTarget>('KAS');
  const [pimpinanPenerima, setPimpinanPenerima] = useState(settings.namaPengasuh);
  const [petugasPenyetor, setPetugasPenyetor] = useState(user.namaLengkap);
  const [keterangan, setKeterangan] = useState('Penyerahan setoran dana kepada Pimpinan Pondok');
  const [buktiNama, setBuktiNama] = useState<string | null>(null);
  const [buktiDataUrl, setBuktiDataUrl] = useState<string | null>(null);
  const [lockOnCreate, setLockOnCreate] = useState(false);
  const [alasanPerubahan, setAlasanPerubahan] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [lockTarget, setLockTarget] = useState<DepositRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DepositRecord | null>(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [revisionsOpen, setRevisionsOpen] = useState(false);
  const [revisions, setRevisions] = useState<RevisionLog[]>([]);
  const [previewProof, setPreviewProof] = useState<{ nama: string; url: string } | null>(null);

  const palette = getThemePalette(settings.warnaUtama);
  const simData = useMemo(() => buildSimulationDataset(settings), [settings]);
  const activeDeposits = simActive ? simData.deposits : deposits;
  const activeSaldoKas = simActive ? simData.summary.saldoKas : saldoKas;
  const activeSaldoBank = simActive ? simData.summary.saldoBank : saldoBank;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeDeposits.filter((d) => {
      if (statusFilter === 'LOCKED' && !d.isLocked) return false;
      if (statusFilter === 'UNLOCKED' && d.isLocked) return false;
      if (
        statusFilter !== 'ALL' &&
        statusFilter !== 'LOCKED' &&
        statusFilter !== 'UNLOCKED' &&
        d.statusPemeriksaan !== statusFilter
      ) {
        return false;
      }
      if (dateFrom && d.tanggal < dateFrom) return false;
      if (dateTo && d.tanggal > dateTo) return false;
      if (!q) return true;
      return (
        d.nomorSetoran.toLowerCase().includes(q) ||
        d.rekeningTujuan.toLowerCase().includes(q) ||
        d.petugasPenyetor.toLowerCase().includes(q) ||
        d.keterangan.toLowerCase().includes(q)
      );
    });
  }, [activeDeposits, search, statusFilter, dateFrom, dateTo]);

  const totalSetoranVerified = filtered
    .filter((d) => d.statusPemeriksaan === 'TERVERIFIKASI')
    .reduce((acc, d) => acc + d.nominal, 0);

  function fillSampleForm() {
    setTanggal(todayIso());
    setNominal('500000');
    setSumberDana('KAS');
    setPimpinanPenerima(settings.namaPengasuh || 'KH. Pengasuh Pondok Pesantren');
    setPetugasPenyetor(user.namaLengkap);
    setKeterangan('Simulasi penyerahan setoran kas bulanan kepada Pimpinan Pondok');
    setFormError(null);
  }

  function openCreate() {
    setEditing(null);
    setTanggal(todayIso());
    setNominal('');
    setSumberDana('KAS');
    setPimpinanPenerima(settings.namaPengasuh);
    setPetugasPenyetor(user.namaLengkap);
    setKeterangan('Penyerahan setoran dana kepada Pimpinan Pondok');
    setBuktiNama(null);
    setBuktiDataUrl(null);
    setLockOnCreate(false);
    setAlasanPerubahan('');
    setFormError(null);
    setFormOpen(true);
  }

  function openEdit(d: DepositRecord) {
    setEditing(d);
    setTanggal(d.tanggal);
    setNominal(String(d.nominal));
    setSumberDana(d.sumberDana === 'BANK' ? 'BANK' : 'KAS');
    setPimpinanPenerima(d.rekeningTujuan);
    setPetugasPenyetor(d.petugasPenyetor);
    setKeterangan(d.keterangan);
    setBuktiNama(d.buktiNama);
    setBuktiDataUrl(d.buktiDataUrl);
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
    if (simActive) {
      setFormError('Matikan Mode Simulasi terlebih dahulu untuk menyimpan setoran nyata ke database.');
      return;
    }
    setFormError(null);
    setSubmitting(true);
    try {
      const payload = {
        tanggal,
        nominal: Number(nominal),
        sumberDana,
        rekeningTujuan: pimpinanPenerima,
        petugasPenyetor,
        keterangan,
        buktiNama,
        buktiDataUrl,
        ...(editing ? { alasanPerubahan } : { isLocked: lockOnCreate }),
      };
      if (editing) {
        await apiRequest(`/api/deposits/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiRequest('/api/deposits', {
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
    if (!lockTarget || simActive) return;
    setActionError(null);
    setActionLoading(true);
    try {
      await lockDeposit(lockTarget.id);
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
    if (!deleteTarget || simActive) return;
    setActionError(null);
    setActionLoading(true);
    try {
      await deleteDeposit(deleteTarget.id);
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      setActionError((err as Error).message);
      setDeleteTarget(null);
    } finally {
      setActionLoading(false);
    }
  }

  async function openHistory(d: DepositRecord) {
    if (simActive) return;
    setRevisions([]);
    setRevisionsOpen(true);
    const list = await fetchRevisions('DEPOSIT', d.id);
    setRevisions(list);
  }

  function handleExport(type: 'excel' | 'pdf') {
    const cfg = {
      filenameBase: `Buku-Setor-Pimpinan-${todayIso()}`,
      judulLaporan: 'BUKU SETOR KEPADA PIMPINAN PONDOK PESANTREN',
      periodeLabel:
        dateFrom || dateTo ? `${dateFrom || 'Awal'} s/d ${dateTo || 'Sekarang'}` : 'Semua Periode',
      petugasPenyusun: user.namaLengkap,
      settings,
      columns: ['No. Setoran', 'Tanggal', 'Sumber Dana', 'Pimpinan Penerima', 'Petugas Penyetor', 'Keterangan', 'Nominal', 'Status Kunci'],
      rows: filtered.map((d) => [
        d.nomorSetoran,
        formatTanggalId(d.tanggal),
        d.sumberDana === 'BANK' ? 'Rekening Bank' : 'Kas Tunai',
        d.rekeningTujuan,
        d.petugasPenyetor,
        d.keterangan,
        formatRupiah(d.nominal),
        d.isLocked ? 'TERKUNCI' : 'TERCATAT (BELUM DIKUNCI)',
      ]),
      ringkasan: [
        { label: 'Total Setoran ke Pimpinan (Sah)', value: formatRupiah(totalSetoranVerified) },
        { label: 'Catatan Akuntansi', value: 'Penyerahan dana kepada Pimpinan mengurangi saldo Kas/Bank (bukan setor ke bank)' },
      ],
    };
    if (type === 'excel') void exportToExcel(cfg);
    else exportToPdf(cfg);
  }

  return (
    <div className="space-y-5">
      <PrintLetterhead
        settings={settings}
        judul="BUKU SETOR KEPADA PIMPINAN PONDOK PESANTREN"
        periodeLabel={
          dateFrom || dateTo ? `${dateFrom || 'Awal'} s/d. ${dateTo || 'Sekarang'}` : 'Semua Periode'
        }
      />
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            Buku Setor kepada Pimpinan
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Pencatatan penyerahan/setoran dana pondok kepada Pimpinan atau Pengasuh beserta tanda terima dan penguncian arsip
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
            onClick={openCreate}
            className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg whitespace-nowrap ${palette.primaryButton}`}
          >
            <Plus className="w-4 h-4" />
            Catat Setoran ke Pimpinan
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
        fillLabel="Simulasi Isi Setoran"
        moduleName="Buku Setor kepada Pimpinan"
      />

      {/* Accounting Rule Callout */}
      <div className="p-4 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/70 flex items-start gap-3">
        <Info className="w-5 h-5 text-sky-700 dark:text-sky-400 shrink-0 mt-0.5" />
        <div className="text-xs sm:text-sm text-sky-950 dark:text-sky-100 leading-relaxed">
          <span className="font-semibold">Ketentuan Pembukuan Setor kepada Pimpinan:</span> Penyerahan setoran ditujukan langsung kepada{' '}
          <span className="font-semibold">Pimpinan / Pengasuh Pondok</span> (bukan penyetoran ke rekening bank). Setoran terverifikasi otomatis mengurangi Saldo Kas Tunai (saat ini{' '}
          <span className="font-mono font-semibold">{formatRupiah(activeSaldoKas)}</span>) atau Saldo Rekening Bank (saat ini{' '}
          <span className="font-mono font-semibold">{formatRupiah(activeSaldoBank)}</span>) sesuai sumber dana yang dipilih dan tercatat di Buku Kas.
        </div>
      </div>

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
            placeholder="Cari no. setoran, pimpinan penerima, penyetor..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter status setoran"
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

      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>Menampilkan {filtered.length} catatan setoran kepada pimpinan</span>
          <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
            Total Disetorkan (Sah): {formatRupiah(totalSetoranVerified)}
          </span>
        </div>

        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            Belum ada catatan setoran kepada pimpinan.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500 dark:text-slate-400">
                  <th className="px-4 py-3 font-medium">No. Setoran</th>
                  <th className="px-4 py-3 font-medium">Tanggal</th>
                  <th className="px-4 py-3 font-medium">Pimpinan Penerima &amp; Sumber</th>
                  <th className="px-4 py-3 font-medium">Penyetor</th>
                  <th className="px-4 py-3 font-medium text-right">Nominal Setoran</th>
                  <th className="px-4 py-3 font-medium">Status &amp; Pemeriksa</th>
                  <th className="px-4 py-3 font-medium text-right no-print">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((d) => {
                  const locked = Boolean(d.isLocked);
                  const canMutate = !locked;
                  return (
                    <tr key={d.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 align-top">
                      <td className="px-4 py-3 font-mono text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {d.nomorSetoran}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          {formatTanggalId(d.tanggal)}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
                          <ArrowRightLeft className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                          {d.rekeningTujuan}
                        </p>
                        <p className="text-[11px] font-medium text-indigo-700 dark:text-indigo-400 mt-0.5 inline-flex items-center gap-1">
                          {d.sumberDana === 'BANK' ? (
                            <Landmark className="w-3 h-3 shrink-0" />
                          ) : (
                            <Wallet className="w-3 h-3 shrink-0" />
                          )}
                          Sumber: {d.sumberDana === 'BANK' ? 'Rekening Bank' : 'Kas Tunai'}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{d.keterangan}</p>
                        {d.buktiNama && (
                          <button
                            type="button"
                            onClick={() =>
                              d.buktiDataUrl && setPreviewProof({ nama: d.buktiNama!, url: d.buktiDataUrl })
                            }
                            className="mt-1 inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400 hover:underline"
                          >
                            <Paperclip className="w-3 h-3" />
                            {d.buktiNama}
                          </button>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                        <span className="inline-flex items-center gap-1.5">
                          <UserCheck className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          {d.petugasPenyetor}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-indigo-700 dark:text-indigo-300 whitespace-nowrap">
                        {formatRupiah(d.nominal)}
                      </td>
                      <td className="px-4 py-3">
                        {locked ? (
                          <span
                            title={d.lockedBy ? `Dikunci oleh ${d.lockedBy}` : 'Setoran sudah dikunci permanen'}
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
                      </td>
                      <td className="px-4 py-3 text-right no-print">
                        {simActive ? (
                          <span className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                            Data Simulasi
                          </span>
                        ) : (
                          <div className="inline-flex flex-wrap items-center justify-end gap-1">
                            {canMutate && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setLockTarget(d)}
                                  aria-label={`Kunci ${d.nomorSetoran}`}
                                  title="Kunci Setoran (Tidak Bisa Dihapus)"
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/60 text-[11px] font-medium whitespace-nowrap"
                                >
                                  <Lock className="w-3.5 h-3.5" />
                                  Kunci
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEdit(d)}
                                  aria-label={`Koreksi ${d.nomorSetoran}`}
                                  title="Koreksi Setoran"
                                  className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                  <Edit3 className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(d)}
                                  aria-label={`Hapus ${d.nomorSetoran}`}
                                  title="Hapus Setoran"
                                  className="p-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => openHistory(d)}
                              aria-label={`Riwayat ${d.nomorSetoran}`}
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

      <Modal
        open={formOpen}
        title={editing ? `Koreksi Setoran (${editing.nomorSetoran})` : 'Catat Setoran kepada Pimpinan'}
        subtitle="Mencatat penyerahan dana pondok dari Kas Tunai atau Rekening Bank kepada Pimpinan Pondok."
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="str-tanggal" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Tanggal Setoran
              </label>
              <input
                id="str-tanggal"
                type="date"
                required
                value={tanggal}
                onChange={(e) => setTanggal(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label htmlFor="str-nominal" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Nominal Setoran (Rp)
              </label>
              <RupiahInput
                id="str-nominal"
                required
                value={nominal}
                onChange={setNominal}
                placeholder="Contoh: 500.000"
              />
            </div>

            <div>
              <label htmlFor="str-sumber" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Sumber Dana Setoran
              </label>
              <select
                id="str-sumber"
                value={sumberDana}
                onChange={(e) => setSumberDana(e.target.value === 'BANK' ? 'BANK' : 'KAS')}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="KAS">Kas Tunai Pondok ({formatRupiah(activeSaldoKas)})</option>
                <option value="BANK">Rekening Bank Pondok ({formatRupiah(activeSaldoBank)})</option>
              </select>
            </div>

            <div>
              <label htmlFor="str-pimpinan" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Pimpinan / Pengasuh Penerima
              </label>
              <input
                id="str-pimpinan"
                type="text"
                required
                value={pimpinanPenerima}
                onChange={(e) => setPimpinanPenerima(e.target.value)}
                placeholder="Contoh: KH. Pengasuh Pondok Pesantren"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="str-penyetor" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Petugas yang Menyerahkan
              </label>
              <input
                id="str-penyetor"
                type="text"
                required
                value={petugasPenyetor}
                onChange={(e) => setPetugasPenyetor(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>

          <div>
            <label htmlFor="str-ket" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Keterangan Penyerahan kepada Pimpinan
            </label>
            <input
              id="str-ket"
              type="text"
              required
              value={keterangan}
              onChange={(e) => setKeterangan(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>

          <div>
            <label htmlFor="str-bukti" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Bukti Tanda Terima Pimpinan (Opsional)
            </label>
            <input
              id="str-bukti"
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
                <strong>Kunci permanen langsung setelah dicatat</strong> (setoran tidak dapat diubah atau dihapus lagi).
              </span>
            </label>
          )}

          {editing && (
            <div>
              <label htmlFor="str-alasan" className="block text-xs font-medium text-rose-700 dark:text-rose-400 mb-1">
                Alasan Perubahan (Wajib)
              </label>
              <input
                id="str-alasan"
                type="text"
                required
                minLength={5}
                value={alasanPerubahan}
                onChange={(e) => setAlasanPerubahan(e.target.value)}
                placeholder="Jelaskan alasan koreksi setoran..."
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
              className={`px-4 py-2 text-sm font-semibold rounded-lg ${palette.primaryButton}`}
            >
              {submitting ? 'Menyimpan...' : editing ? 'Simpan Koreksi' : 'Simpan Setoran'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={revisionsOpen}
        title="Riwayat Perubahan Setoran"
        onClose={() => setRevisionsOpen(false)}
      >
        {revisions.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">Belum ada riwayat perubahan.</p>
        ) : (
          <div className="space-y-3">
            {revisions.map((rev) => (
              <div key={rev.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs">
                <p className="font-semibold">
                  {rev.changedByName} · {rev.createdAt.slice(0, 19).replace('T', ' ')}
                </p>
                <p className="mt-1 text-slate-600 dark:text-slate-300">Alasan: {rev.alasanPerubahan}</p>
              </div>
            ))}
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(previewProof)}
        title={previewProof?.nama || 'Bukti Setoran kepada Pimpinan'}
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
        title="Kunci Catatan Setoran kepada Pimpinan"
        message={
          lockTarget
            ? `Kunci setoran ${lockTarget.nomorSetoran} kepada ${lockTarget.rekeningTujuan} sebesar ${formatRupiah(lockTarget.nominal)} secara permanen? Setelah dikunci, catatan tidak dapat diubah atau dihapus.`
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
        title="Hapus Catatan Setoran"
        message={
          deleteTarget
            ? `Hapus catatan setoran ${deleteTarget.nomorSetoran} (${deleteTarget.rekeningTujuan} · ${formatRupiah(deleteTarget.nominal)})? Tindakan ini tidak dapat dibatalkan.`
            : ''
        }
        confirmLabel="Hapus Setoran"
        tone="rose"
        loading={actionLoading}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
