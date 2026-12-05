import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownCircle,
  ArrowRightLeft,
  ArrowUpCircle,
  Banknote,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileText,
  Lock,
  Plus,
  Printer,
  RotateCcw,
  Scale,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
} from 'lucide-react';
import { ConfirmDialog, Modal } from './Modal';
import { NotificationBanner, PrintLetterhead } from './PesantrenCrest';
import { RupiahInput } from './RupiahInput';
import { SimulationBanner } from './SimulationBanner';
import {
  apiRequest,
  deleteInspection,
  deleteReconciliation,
  lockAuditBatch,
  type OverviewPayload,
} from '../utils/api';
import { exportToExcel, exportToPdf } from '../utils/exportUtils';
import { getThemePalette } from '../utils/themeUtils';
import {
  computeRekonsiliasiSelisih,
  computeTotalPecahanKas,
  formatPecahanSummary,
  formatRupiah,
  formatTanggalId,
  parsePecahanKas,
  scanAuditFindings,
  type AuditFindingCategory,
} from '../shared/accounting';
import { buildSimulationDataset } from '../shared/simulationData';
import {
  PECAHAN_NOMINAL_RUPIAH,
  type InspectionRecord,
  type PecahanNominalCounts,
  type ReconciliationRecord,
  type UserSessionInfo,
} from '../shared/types';

interface PemeriksaanViewProps {
  mode: 'pemeriksaan' | 'rekonsiliasi';
  data: OverviewPayload;
  user: UserSessionInfo;
  onRefresh: () => Promise<void>;
  onNavigate?: (tab: string) => void;
}

type FindingFilterTab = 'ALL' | 'HIGH' | AuditFindingCategory;

interface UnlockedAuditItem {
  key: string;
  type: 'receipt' | 'expense' | 'deposit';
  id: number;
  nomor: string;
  tanggal: string;
  title: string;
  subtitle: string;
  nominal: number;
}

const todayIso = () => new Date().toISOString().slice(0, 10);

const EMPTY_PECAHAN = (): PecahanNominalCounts =>
  Object.fromEntries(PECAHAN_NOMINAL_RUPIAH.map((p) => [p.key, 0]));

export function PemeriksaanView({
  mode,
  data,
  user,
  onRefresh,
  onNavigate,
}: PemeriksaanViewProps) {
  const palette = getThemePalette(data.settings.warnaUtama);
  const [simActive, setSimActive] = useState(false);
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const simData = useMemo(() => buildSimulationDataset(data.settings), [data.settings]);
  const activeSummary = simActive ? simData.summary : data.summary;
  const activeReceipts = simActive ? simData.receipts : data.receipts;
  const activeExpenses = simActive ? simData.expenses : data.expenses;
  const activeDeposits = simActive ? simData.deposits : data.deposits;
  const activeArrears = simActive ? simData.arrears : data.arrears;
  const activeInspections = simActive ? simData.inspections : data.inspections;
  const activeReconciliations = simActive ? simData.reconciliations : data.reconciliations;

  // Inspection form state
  const [inspectOpen, setInspectOpen] = useState(false);
  const [tanggalPemeriksaan, setTanggalPemeriksaan] = useState(todayIso());
  const [periodeLabel, setPeriodeLabel] = useState('November 2026');
  const [hasilPemeriksaan, setHasilPemeriksaan] = useState<'SESUAI' | 'PERLU_PERHATIAN' | 'TERDAPAT_SELISIH'>('SESUAI');
  const [checks, setChecks] = useState({
    kesesuaianPenerimaan: true,
    kesesuaianPengeluaran: true,
    kesesuaianBukti: true,
    kesesuaianBku: true,
    kesesuaianKasTunai: true,
    kesesuaianRekening: true,
    kesesuaianSetoran: true,
  });
  const [selisihSaldo, setSelisihSaldo] = useState('0');
  const [catatanTemuan, setCatatanTemuan] = useState('');

  // Audit scanner & lock control state
  const [findingTab, setFindingTab] = useState<FindingFilterTab>('ALL');
  const [showAllFindings, setShowAllFindings] = useState(false);
  const [selectedLocks, setSelectedLocks] = useState<Record<string, UnlockedAuditItem>>({});
  const [singleLockTarget, setSingleLockTarget] = useState<UnlockedAuditItem | null>(null);
  const [batchLockConfirmOpen, setBatchLockConfirmOpen] = useState(false);

  // Detail & Delete state
  const [detailInspection, setDetailInspection] = useState<InspectionRecord | null>(null);
  const [deleteInspectionTarget, setDeleteInspectionTarget] = useState<InspectionRecord | null>(null);
  const [detailRek, setDetailRek] = useState<ReconciliationRecord | null>(null);
  const [deleteRekTarget, setDeleteRekTarget] = useState<ReconciliationRecord | null>(null);

  // Rekonsiliasi form state
  const [rekOpen, setRekOpen] = useState(false);
  const [rekTanggal, setRekTanggal] = useState(todayIso());
  const [rekPeriode, setRekPeriode] = useState('November 2026');
  const [gunakanPecahan, setGunakanPecahan] = useState(true);
  const [pecahanCounts, setPecahanCounts] = useState<PecahanNominalCounts>(EMPTY_PECAHAN);
  const [saldoKasFisik, setSaldoKasFisik] = useState(String(data.summary.saldoKas));
  const [saldoBankMutasi, setSaldoBankMutasi] = useState(String(data.summary.saldoBank));
  const [penyebabSelisih, setPenyebabSelisih] = useState('');
  const [tindakLanjut, setTindakLanjut] = useState('');
  const [rekStatus, setRekStatus] = useState<'BELUM_SELESAI' | 'DALAM_PENELUSURAN'>('BELUM_SELESAI');
  const [resolveStatus, setResolveStatus] = useState<'DALAM_PENELUSURAN' | 'SELESAI'>('SELESAI');
  const [editRek, setEditRek] = useState<ReconciliationRecord | null>(null);

  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [processingAction, setProcessingAction] = useState(false);

  const totalPecahanFisik = useMemo(() => computeTotalPecahanKas(pecahanCounts), [pecahanCounts]);
  const effectiveKasFisik = gunakanPecahan ? totalPecahanFisik : Number(saldoKasFisik || 0);

  const auditScan = useMemo(
    () =>
      scanAuditFindings({
        receipts: activeReceipts,
        expenses: activeExpenses,
        deposits: activeDeposits,
        arrears: activeArrears,
        reconciliations: activeReconciliations,
      }),
    [activeReceipts, activeExpenses, activeDeposits, activeArrears, activeReconciliations]
  );

  const filteredFindings = useMemo(() => {
    if (findingTab === 'ALL') return auditScan.findings;
    if (findingTab === 'HIGH') return auditScan.findings.filter((f) => f.severity === 'HIGH');
    return auditScan.findings.filter((f) => f.category === findingTab);
  }, [auditScan.findings, findingTab]);

  const displayedFindings = showAllFindings ? filteredFindings : filteredFindings.slice(0, 8);

  const unlockedItems = useMemo<UnlockedAuditItem[]>(() => {
    const items: UnlockedAuditItem[] = [];
    for (const r of activeReceipts) {
      if (!r.isVoided && !r.isLocked) {
        items.push({
          key: `receipt-${r.id}`,
          type: 'receipt',
          id: r.id,
          nomor: r.nomorTransaksi,
          tanggal: r.tanggal,
          title: `${r.namaPembayar} — ${r.jenisPenerimaan}`,
          subtitle: `${r.metodePembayaran} -> ${r.tujuanAkun} · Oleh ${r.petugasNama}`,
          nominal: r.nominal,
        });
      }
    }
    for (const e of activeExpenses) {
      if (!e.isVoided && !e.isLocked) {
        items.push({
          key: `expense-${e.id}`,
          type: 'expense',
          id: e.id,
          nomor: e.nomorTransaksi,
          tanggal: e.tanggal,
          title: `${e.kategori} — ${e.uraian}`,
          subtitle: `Sumber ${e.sumberDana} · Oleh ${e.petugasNama}`,
          nominal: e.nominal,
        });
      }
    }
    for (const d of activeDeposits) {
      if (!d.isLocked) {
        items.push({
          key: `deposit-${d.id}`,
          type: 'deposit',
          id: d.id,
          nomor: d.nomorSetoran,
          tanggal: d.tanggal,
          title: `Setoran ke Pimpinan: ${d.rekeningTujuan}`,
          subtitle: `${d.sumberDana === 'BANK' ? 'Bank' : 'Kas Tunai'} · Oleh ${d.petugasPenyetor}`,
          nominal: d.nominal,
        });
      }
    }
    return items.sort((a, b) => b.tanggal.localeCompare(a.tanggal));
  }, [activeReceipts, activeExpenses, activeDeposits]);

  const selectedLockList = useMemo(() => {
    const unlockedKeys = new Set(unlockedItems.map((i) => i.key));
    return Object.values(selectedLocks).filter((item) => unlockedKeys.has(item.key));
  }, [selectedLocks, unlockedItems]);

  const filteredInspections = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeInspections.filter((ins) => {
      if (dateFrom && ins.tanggalPemeriksaan < dateFrom) return false;
      if (dateTo && ins.tanggalPemeriksaan > dateTo) return false;
      if (!q) return true;
      return (
        ins.nomorPemeriksaan.toLowerCase().includes(q) ||
        ins.periodeLabel.toLowerCase().includes(q) ||
        ins.pemeriksaNama.toLowerCase().includes(q) ||
        ins.catatanTemuan.toLowerCase().includes(q)
      );
    });
  }, [activeInspections, search, dateFrom, dateTo]);

  const filteredReconciliations = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeReconciliations.filter((r) => {
      if (dateFrom && r.tanggal < dateFrom) return false;
      if (dateTo && r.tanggal > dateTo) return false;
      if (!q) return true;
      return (
        r.nomorRekonsiliasi.toLowerCase().includes(q) ||
        r.periodeLabel.toLowerCase().includes(q) ||
        r.penyebabSelisih.toLowerCase().includes(q) ||
        r.tindakLanjut.toLowerCase().includes(q)
      );
    });
  }, [activeReconciliations, search, dateFrom, dateTo]);

  const previewDiff = computeRekonsiliasiSelisih({
    saldoKasAplikasi: activeSummary.saldoKas,
    saldoKasFisik: effectiveKasFisik,
    saldoBankAplikasi: activeSummary.saldoBank,
    saldoBankMutasi: Number(saldoBankMutasi || 0),
  });

  function fillSimulasiPecahan() {
    setGunakanPecahan(true);
    setRekTanggal(todayIso());
    setRekPeriode('Simulasi Periode Berjalan');
    const samplePecahan: PecahanNominalCounts = {
      ...EMPTY_PECAHAN(),
      '100000': 1,
      '50000': 1,
      '20000': 2,
      '5000': 1,
      '2000': 2,
      '1000': 1,
    };
    setPecahanCounts(samplePecahan);
    setSaldoKasFisik(String(computeTotalPecahanKas(samplePecahan)));
    setSaldoBankMutasi(String(activeSummary.saldoBank));
    setPenyebabSelisih('Simulasi hitung pecahan fisik uang kas tunai di brankas bendahara.');
    setTindakLanjut('Cocokkan berita acara hitung fisik dengan Buku Kas Umum.');
    setFormError(null);
  }

  function fillSimulasiPemeriksaan() {
    setTanggalPemeriksaan(todayIso());
    setPeriodeLabel('Simulasi Periode Berjalan');
    setHasilPemeriksaan('SESUAI');
    setChecks({
      kesesuaianPenerimaan: true,
      kesesuaianPengeluaran: true,
      kesesuaianBukti: true,
      kesesuaianBku: true,
      kesesuaianKasTunai: true,
      kesesuaianRekening: true,
      kesesuaianSetoran: true,
    });
    setSelisihSaldo('0');
    setCatatanTemuan('Simulasi pemeriksaan berkala 7 aspek: seluruh bukti kas, mutasi bank, dan setoran kepada pimpinan sesuai.');
    setFormError(null);
  }

  function toggleSelectLock(item: UnlockedAuditItem) {
    setSelectedLocks((prev) => {
      const next = { ...prev };
      if (next[item.key]) delete next[item.key];
      else next[item.key] = item;
      return next;
    });
  }

  function toggleSelectAllLocks() {
    if (selectedLockList.length === unlockedItems.length) {
      setSelectedLocks({});
    } else {
      const next: Record<string, UnlockedAuditItem> = {};
      for (const item of unlockedItems) next[item.key] = item;
      setSelectedLocks(next);
    }
  }

  async function handleConfirmLockItems(items: UnlockedAuditItem[]) {
    if (simActive || items.length === 0) return;
    setProcessingAction(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      const res = await lockAuditBatch(items.map((i) => ({ type: i.type, id: i.id })));
      setSingleLockTarget(null);
      setBatchLockConfirmOpen(false);
      setSelectedLocks({});
      setActionSuccess(`${res.lockedCount} transaksi berhasil dikunci permanen dalam pembukuan.`);
      await onRefresh();
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setProcessingAction(false);
    }
  }

  async function handleConfirmDeleteInspection() {
    if (!deleteInspectionTarget || simActive) return;
    setProcessingAction(true);
    setActionError(null);
    try {
      await deleteInspection(deleteInspectionTarget.id);
      setDeleteInspectionTarget(null);
      await onRefresh();
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setProcessingAction(false);
    }
  }

  async function handleConfirmDeleteReconciliation() {
    if (!deleteRekTarget || simActive) return;
    setProcessingAction(true);
    setActionError(null);
    try {
      await deleteReconciliation(deleteRekTarget.id);
      setDeleteRekTarget(null);
      await onRefresh();
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setProcessingAction(false);
    }
  }

  async function handleSaveInspection(ev: React.FormEvent) {
    ev.preventDefault();
    if (simActive) {
      setFormError('Matikan Mode Simulasi terlebih dahulu untuk menyimpan berita acara pemeriksaan nyata.');
      return;
    }
    setFormError(null);
    setSubmitting(true);
    try {
      await apiRequest('/api/inspections', {
        method: 'POST',
        body: JSON.stringify({
          tanggalPemeriksaan,
          periodeLabel,
          hasilPemeriksaan,
          ...checks,
          selisihSaldo: Number(selisihSaldo || 0),
          catatanTemuan,
        }),
      });
      setInspectOpen(false);
      await onRefresh();
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveReconciliation(ev: React.FormEvent) {
    ev.preventDefault();
    if (simActive) {
      setFormError('Matikan Mode Simulasi terlebih dahulu untuk menyimpan hasil rekonsiliasi nyata.');
      return;
    }
    setFormError(null);
    setSubmitting(true);
    try {
      if (editRek) {
        await apiRequest(`/api/reconciliations/${editRek.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            penyebabSelisih,
            tindakLanjut,
            statusPenyelesaian: resolveStatus,
          }),
        });
        setEditRek(null);
      } else {
        await apiRequest('/api/reconciliations', {
          method: 'POST',
          body: JSON.stringify({
            tanggal: rekTanggal,
            periodeLabel: rekPeriode,
            gunakanPecahan,
            pecahanKasJson: gunakanPecahan ? JSON.stringify(pecahanCounts) : null,
            saldoKasFisik: effectiveKasFisik,
            saldoBankMutasi: Number(saldoBankMutasi || 0),
            penyebabSelisih,
            tindakLanjut,
            statusPenyelesaian: rekStatus,
          }),
        });
        setRekOpen(false);
      }
      await onRefresh();
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  function exportBook(type: 'excel' | 'pdf') {
    if (mode === 'pemeriksaan') {
      const cfg = {
        filenameBase: `Buku-Pemeriksaan-${todayIso()}`,
        judulLaporan: 'BUKU PEMERIKSAAN KEUANGAN PONDOK PESANTREN',
        periodeLabel:
          dateFrom || dateTo ? `${dateFrom || 'Awal'} s/d ${dateTo || 'Sekarang'}` : 'Semua Periode',
        petugasPenyusun: user.namaLengkap,
        settings: data.settings,
        columns: ['No. Pemeriksaan', 'Tanggal', 'Periode', 'Pemeriksa', 'Hasil', 'Selisih', 'Catatan Temuan'],
        rows: filteredInspections.map((i) => [
          i.nomorPemeriksaan,
          formatTanggalId(i.tanggalPemeriksaan),
          i.periodeLabel,
          i.pemeriksaNama,
          i.hasilPemeriksaan,
          formatRupiah(i.selisihSaldo),
          i.catatanTemuan,
        ]),
      };
      if (type === 'excel') void exportToExcel(cfg);
      else exportToPdf(cfg);
    } else {
      const cfg = {
        filenameBase: `Rekonsiliasi-Keuangan-${todayIso()}`,
        judulLaporan: 'LAPORAN REKONSILIASI KAS & REKENING BANK',
        periodeLabel:
          dateFrom || dateTo ? `${dateFrom || 'Awal'} s/d ${dateTo || 'Sekarang'}` : 'Semua Periode',
        petugasPenyusun: user.namaLengkap,
        settings: data.settings,
        columns: [
          'No. Rekonsiliasi',
          'Tanggal',
          'Periode',
          'Kas Aplikasi',
          'Kas Fisik',
          'Selisih Kas',
          'Bank Aplikasi',
          'Mutasi Bank',
          'Selisih Bank',
          'Status',
        ],
        rows: filteredReconciliations.map((r) => [
          r.nomorRekonsiliasi,
          formatTanggalId(r.tanggal),
          r.periodeLabel,
          formatRupiah(r.saldoKasAplikasi),
          formatRupiah(r.saldoKasFisik),
          formatRupiah(r.selisihKas),
          formatRupiah(r.saldoBankAplikasi),
          formatRupiah(r.saldoBankMutasi),
          formatRupiah(r.selisihBank),
          r.statusPenyelesaian,
        ]),
      };
      if (type === 'excel') void exportToExcel(cfg);
      else exportToPdf(cfg);
    }
  }

  // ==================== REKONSILIASI VIEW ====================
  if (mode === 'rekonsiliasi') {
    const detailPecahan = detailRek ? parsePecahanKas(detailRek.pecahanKasJson) : {};
    const detailPecahanRows = PECAHAN_NOMINAL_RUPIAH.filter((p) => (detailPecahan[p.key] || 0) > 0);

    return (
      <div className="space-y-6">
        <PrintLetterhead
          settings={data.settings}
          judul="LAPORAN REKONSILIASI KAS & REKENING BANK"
          periodeLabel={
            dateFrom || dateTo ? `${dateFrom || 'Awal'} s.d. ${dateTo || 'Sekarang'}` : 'Semua Periode'
          }
        />
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
              Rekonsiliasi Keuangan (Kas &amp; Bank)
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Membandingkan saldo aplikasi dengan uang tunai fisik (pecahan nominal) dan mutasi rekening bank. Selisih tidak pernah dihilangkan otomatis.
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
              onClick={() => exportBook('excel')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              Ekspor Excel
            </button>
            <button
              type="button"
              onClick={() => exportBook('pdf')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 whitespace-nowrap"
            >
              <FileText className="w-4 h-4 text-rose-600 dark:text-rose-400" />
              Ekspor PDF
            </button>
            <button
              type="button"
              onClick={() => {
                setGunakanPecahan(true);
                setPecahanCounts(EMPTY_PECAHAN());
                setSaldoKasFisik(String(activeSummary.saldoKas));
                setSaldoBankMutasi(String(activeSummary.saldoBank));
                setPenyebabSelisih('');
                setTindakLanjut('');
                setRekStatus('BELUM_SELESAI');
                setFormError(null);
                setRekOpen(true);
              }}
              className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg whitespace-nowrap ${palette.primaryButton}`}
            >
              <Scale className="w-4 h-4" />
              Buat Rekonsiliasi Baru
            </button>
          </div>
        </div>

        <SimulationBanner
          active={simActive}
          onToggle={() => setSimActive((prev) => !prev)}
          onFillSample={() => {
            setRekOpen(true);
            fillSimulasiPecahan();
          }}
          fillLabel="Simulasi Pecahan & Selisih"
          moduleName="Rekonsiliasi Saldo & Pecahan Nominal"
        />

        {actionError && <NotificationBanner tone="danger" title="Gagal Memproses" message={actionError} />}

        {/* Current Application Balances Reference */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <p className="text-xs text-slate-500 dark:text-slate-400">Saldo Kas Menurut Aplikasi (Tercatat)</p>
            <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {formatRupiah(activeSummary.saldoKas)}
            </p>
          </div>
          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <p className="text-xs text-slate-500 dark:text-slate-400">Saldo Bank Menurut Aplikasi (Tercatat)</p>
            <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {formatRupiah(activeSummary.saldoBank)}
            </p>
          </div>
        </div>

        {/* Filters */}
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 no-print">
          <div className="sm:col-span-2 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari no. rekonsiliasi, periode, penyebab..."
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

        {/* Reconciliation History */}
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
          {filteredReconciliations.length === 0 ? (
            <p className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              Belum ada catatan rekonsiliasi keuangan.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500 dark:text-slate-400">
                    <th className="px-4 py-3 font-medium">No. &amp; Periode</th>
                    <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Kas (Apl vs Fisik)</th>
                    <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Selisih Kas</th>
                    <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Bank (Apl vs Mutasi)</th>
                    <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Selisih Bank</th>
                    <th className="px-4 py-3 font-medium">Penyebab &amp; Tindak Lanjut</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium text-right no-print">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredReconciliations.map((r) => {
                    const hasPecahan = formatPecahanSummary(r.pecahanKasJson) !== '-';
                    return (
                      <tr key={r.id} className="align-top hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                        <td className="px-4 py-3 whitespace-nowrap">
                          <p className="font-mono text-xs font-medium text-slate-800 dark:text-slate-200">
                            {r.nomorRekonsiliasi}
                          </p>
                          <p className="text-xs text-slate-500 inline-flex items-center gap-1 mt-0.5">
                            <Calendar className="w-3 h-3" />
                            {r.periodeLabel} · {formatTanggalId(r.tanggal)}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                          <div>Apl: {formatRupiah(r.saldoKasAplikasi)}</div>
                          <div>Fsk: {formatRupiah(r.saldoKasFisik)}</div>
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                            r.selisihKas === 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {formatRupiah(r.selisihKas)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                          <div>Apl: {formatRupiah(r.saldoBankAplikasi)}</div>
                          <div>Mut: {formatRupiah(r.saldoBankMutasi)}</div>
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                            r.selisihBank === 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {formatRupiah(r.selisihBank)}
                        </td>
                        <td className="px-4 py-3 text-xs max-w-[260px]">
                          <p
                            className="font-medium text-slate-800 dark:text-slate-200 line-clamp-2"
                            title={r.penyebabSelisih || '-'}
                          >
                            {r.penyebabSelisih || 'Tidak ada catatan penyebab selisih'}
                          </p>
                          {r.tindakLanjut && (
                            <p
                              className="text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2"
                              title={r.tindakLanjut}
                            >
                              {r.tindakLanjut}
                            </p>
                          )}
                          {hasPecahan && (
                            <button
                              type="button"
                              onClick={() => setDetailRek(r)}
                              className="mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 text-[11px] font-medium hover:bg-sky-100 dark:hover:bg-sky-900/60 no-print"
                            >
                              <Banknote className="w-3 h-3" />
                              Pecahan Tersimpan
                            </button>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-medium ${
                              r.statusPenyelesaian === 'SELESAI'
                                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                            }`}
                          >
                            {r.statusPenyelesaian === 'SELESAI'
                              ? 'Selesai'
                              : r.statusPenyelesaian === 'DALAM_PENELUSURAN'
                                ? 'Dalam Penelusuran'
                                : 'Belum Selesai'}
                          </span>
                          {!simActive && r.statusPenyelesaian !== 'SELESAI' && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditRek(r);
                                setPenyebabSelisih(r.penyebabSelisih);
                                setTindakLanjut(r.tindakLanjut);
                                setResolveStatus('SELESAI');
                                setFormError(null);
                              }}
                              className="block mt-1.5 text-emerald-700 dark:text-emerald-400 font-medium hover:underline no-print"
                            >
                              Catat Penyelesaian
                            </button>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right no-print whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setDetailRek(r)}
                              title="Lihat Detail Rekonsiliasi & Pecahan"
                              aria-label={`Detail ${r.nomorRekonsiliasi}`}
                              className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                            {!simActive && (
                              <button
                                type="button"
                                onClick={() => setDeleteRekTarget(r)}
                                title="Hapus Catatan Rekonsiliasi"
                                aria-label={`Hapus ${r.nomorRekonsiliasi}`}
                                className="p-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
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

        {/* Reconciliation Detail Modal */}
        <Modal
          open={Boolean(detailRek)}
          title={`Detail Rekonsiliasi ${detailRek?.nomorRekonsiliasi || ''}`}
          subtitle={detailRek ? `${detailRek.periodeLabel} · ${formatTanggalId(detailRek.tanggal)} · Pemeriksa: ${detailRek.pemeriksaNama}` : ''}
          onClose={() => setDetailRek(null)}
          maxWidthClass="max-w-2xl"
        >
          {detailRek && (
            <div className="space-y-4 text-sm">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-1">
                  <p className="text-xs font-semibold text-slate-500">Perbandingan Kas Tunai</p>
                  <p className="text-xs">Aplikasi: <span className="font-mono font-semibold">{formatRupiah(detailRek.saldoKasAplikasi)}</span></p>
                  <p className="text-xs">Fisik: <span className="font-mono font-semibold">{formatRupiah(detailRek.saldoKasFisik)}</span></p>
                  <p className={`text-xs font-semibold font-mono ${detailRek.selisihKas === 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                    Selisih Kas: {formatRupiah(detailRek.selisihKas)}
                  </p>
                </div>
                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-1">
                  <p className="text-xs font-semibold text-slate-500">Perbandingan Rekening Bank</p>
                  <p className="text-xs">Aplikasi: <span className="font-mono font-semibold">{formatRupiah(detailRek.saldoBankAplikasi)}</span></p>
                  <p className="text-xs">Mutasi Bank: <span className="font-mono font-semibold">{formatRupiah(detailRek.saldoBankMutasi)}</span></p>
                  <p className={`text-xs font-semibold font-mono ${detailRek.selisihBank === 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                    Selisih Bank: {formatRupiah(detailRek.selisihBank)}
                  </p>
                </div>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                <div>
                  <p className="text-xs font-semibold text-slate-500">Keterangan Penyebab Selisih</p>
                  <p className="mt-0.5 text-sm text-slate-900 dark:text-slate-100 whitespace-pre-wrap">
                    {detailRek.penyebabSelisih || 'Tidak ada catatan penyebab.'}
                  </p>
                </div>
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                  <p className="text-xs font-semibold text-slate-500">Tindak Lanjut Pemeriksaan</p>
                  <p className="mt-0.5 text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
                    {detailRek.tindakLanjut || 'Belum ada catatan tindak lanjut.'}
                  </p>
                </div>
              </div>

              {detailPecahanRows.length > 0 && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                  <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5">
                      <Banknote className="w-4 h-4 text-emerald-600" />
                      Rincian Pecahan Uang Tunai Fisik
                    </span>
                    <span className="text-xs font-mono font-bold text-emerald-700 dark:text-emerald-400">
                      {formatRupiah(computeTotalPecahanKas(detailPecahan))}
                    </span>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {detailPecahanRows.map((p) => {
                      const qty = detailPecahan[p.key] || 0;
                      return (
                        <div key={p.key} className="px-4 py-2 flex items-center justify-between text-xs">
                          <span>
                            <span className="font-mono font-semibold">{p.label}</span>{' '}
                            <span className="text-slate-400">({p.jenis})</span>
                          </span>
                          <span className="font-mono tabular-nums">
                            {qty} × {p.label} = <strong className="text-slate-900 dark:text-slate-100">{formatRupiah(qty * p.nominal)}</strong>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </Modal>

        {/* Create Reconciliation Modal with Denomination Calculator */}
        <Modal
          open={rekOpen}
          title="Rekonsiliasi Saldo Kas (Pecahan Nominal) & Rekening Bank"
          subtitle="Selisih dihitung otomatis dan dicatat tanpa mengubah angka pembukuan secara diam-diam."
          onClose={() => setRekOpen(false)}
          maxWidthClass="max-w-3xl"
        >
          <form onSubmit={handleSaveReconciliation} className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={gunakanPecahan}
                  onChange={(e) => setGunakanPecahan(e.target.checked)}
                />
                <span>Hitung Saldo Kas Fisik dari Pecahan Nominal Rupiah</span>
              </label>

              <div className="flex items-center gap-2">
                {gunakanPecahan && (
                  <button
                    type="button"
                    onClick={() => setPecahanCounts(EMPTY_PECAHAN())}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Nolkan Pecahan
                  </button>
                )}
                <button
                  type="button"
                  onClick={fillSimulasiPecahan}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-medium"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Simulasi Pecahan &amp; Selisih
                </button>
              </div>
            </div>

            {formError && (
              <div role="alert" className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/50 text-xs text-rose-700 dark:text-rose-300">
                {formError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="rek-tgl" className="block text-xs font-medium mb-1">Tanggal Rekonsiliasi</label>
                <input
                  id="rek-tgl"
                  type="date"
                  required
                  value={rekTanggal}
                  onChange={(e) => setRekTanggal(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label htmlFor="rek-per" className="block text-xs font-medium mb-1">Periode Label</label>
                <input
                  id="rek-per"
                  type="text"
                  required
                  value={rekPeriode}
                  onChange={(e) => setRekPeriode(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            {gunakanPecahan && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5">
                    <Banknote className="w-4 h-4 text-emerald-600" />
                    Rincian Hitung Pecahan Uang Tunai Fisik
                  </span>
                  <span className="text-xs font-mono font-bold text-emerald-700 dark:text-emerald-400">
                    Total Terhitung: {formatRupiah(totalPecahanFisik)}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {PECAHAN_NOMINAL_RUPIAH.map((p) => {
                    const qty = pecahanCounts[p.key] ?? 0;
                    const subtotal = qty * p.nominal;
                    return (
                      <div
                        key={p.key}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs"
                      >
                        <div className="min-w-0">
                          <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">{p.label}</span>
                          <span className="ml-1.5 text-[10px] text-slate-400">({p.jenis})</span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <input
                            type="number"
                            min={0}
                            step={1}
                            aria-label={`Jumlah lembar atau keping ${p.label}`}
                            value={qty === 0 ? '' : qty}
                            placeholder="0"
                            onChange={(e) => {
                              const nextQty = Math.max(0, Math.floor(Number(e.target.value || 0)));
                              setPecahanCounts((prev) => ({ ...prev, [p.key]: nextQty }));
                            }}
                            className="w-16 px-2 py-1 text-right font-mono rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                          />
                          <span className="w-24 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            {formatRupiah(subtotal)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="rek-kas-fisik" className="block text-xs font-medium mb-1">
                  Saldo Kas Fisik {gunakanPecahan ? '(Otomatis dari Pecahan)' : '(Input Manual)'}
                </label>
                {gunakanPecahan ? (
                  <div
                    id="rek-kas-fisik"
                    className="w-full px-3 py-2 text-sm font-mono font-bold rounded-lg border border-emerald-300 dark:border-emerald-700 bg-emerald-50/50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200"
                  >
                    {formatRupiah(totalPecahanFisik)}
                  </div>
                ) : (
                  <RupiahInput
                    id="rek-kas-fisik"
                    required
                    value={saldoKasFisik}
                    onChange={setSaldoKasFisik}
                    placeholder="Contoh: 200.000"
                  />
                )}
                <p className="mt-1 text-xs font-mono text-slate-500">
                  Selisih Kas: <span className={previewDiff.selisihKas === 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400 font-semibold'}>{formatRupiah(previewDiff.selisihKas)}</span>
                </p>
              </div>
              <div>
                <label htmlFor="rek-bank-mut" className="block text-xs font-medium mb-1">
                  Saldo Rekening Sesuai Mutasi Bank
                </label>
                <RupiahInput
                  id="rek-bank-mut"
                  required
                  value={saldoBankMutasi}
                  onChange={setSaldoBankMutasi}
                  placeholder="Contoh: 2.000.000"
                />
                <p className="mt-1 text-xs font-mono text-slate-500">
                  Selisih Bank: <span className={previewDiff.selisihBank === 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400 font-semibold'}>{formatRupiah(previewDiff.selisihBank)}</span>
                </p>
              </div>
            </div>

            <div>
              <label htmlFor="rek-penyebab" className="block text-xs font-medium mb-1">
                Keterangan Penyebab Selisih {(previewDiff.selisihKas !== 0 || previewDiff.selisihBank !== 0) && '(Wajib diisi karena ada selisih)'}
              </label>
              <textarea
                id="rek-penyebab"
                rows={2}
                value={penyebabSelisih}
                onChange={(e) => setPenyebabSelisih(e.target.value)}
                placeholder="Contoh: Uang kembalian belum tercatat atau biaya administrasi bank belum dibukukan"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label htmlFor="rek-tindak" className="block text-xs font-medium mb-1">
                Tindak Lanjut Pemeriksaan
              </label>
              <input
                id="rek-tindak"
                type="text"
                value={tindakLanjut}
                onChange={(e) => setTindakLanjut(e.target.value)}
                placeholder="Langkah pemeriksaan bukti atau penyesuaian resmi"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            {(previewDiff.selisihKas !== 0 || previewDiff.selisihBank !== 0) && (
              <div>
                <label htmlFor="rek-status" className="block text-xs font-medium mb-1">Status Penelusuran</label>
                <select
                  id="rek-status"
                  value={rekStatus}
                  onChange={(e) => setRekStatus(e.target.value as 'BELUM_SELESAI' | 'DALAM_PENELUSURAN')}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="BELUM_SELESAI">Belum Selesai</option>
                  <option value="DALAM_PENELUSURAN">Dalam Penelusuran</option>
                </select>
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRekOpen(false)} className="px-4 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700">
                Batal
              </button>
              <button type="submit" disabled={submitting} className={`px-4 py-2 text-sm font-semibold rounded-lg ${palette.primaryButton}`}>
                Simpan Rekonsiliasi
              </button>
            </div>
          </form>
        </Modal>

        {/* Resolve Reconciliation Modal */}
        <Modal
          open={Boolean(editRek)}
          title={`Tindak Lanjut ${editRek?.nomorRekonsiliasi || ''}`}
          onClose={() => setEditRek(null)}
          maxWidthClass="max-w-md"
        >
          <form onSubmit={handleSaveReconciliation} className="space-y-4">
            {formError && (
              <div role="alert" className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/50 text-xs text-rose-700 dark:text-rose-300">
                {formError}
              </div>
            )}
            <div>
              <label htmlFor="upd-penyebab" className="block text-xs font-medium mb-1">Penyebab Selisih Ditemukan</label>
              <textarea
                id="upd-penyebab"
                rows={2}
                required
                value={penyebabSelisih}
                onChange={(e) => setPenyebabSelisih(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label htmlFor="upd-tindak" className="block text-xs font-medium mb-1">Tindakan Penyelesaian</label>
              <textarea
                id="upd-tindak"
                rows={2}
                required
                value={tindakLanjut}
                onChange={(e) => setTindakLanjut(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label htmlFor="upd-status" className="block text-xs font-medium mb-1">Status Penyelesaian</label>
              <select
                id="upd-status"
                value={resolveStatus}
                onChange={(e) => setResolveStatus(e.target.value as 'DALAM_PENELUSURAN' | 'SELESAI')}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="DALAM_PENELUSURAN">Dalam Penelusuran</option>
                <option value="SELESAI">Selesai</option>
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditRek(null)} className="px-4 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700">
                Batal
              </button>
              <button type="submit" disabled={submitting} className="px-4 py-2 text-sm font-semibold rounded-lg bg-emerald-700 text-white">
                {submitting ? 'Menyimpan...' : 'Simpan Penyelesaian'}
              </button>
            </div>
          </form>
        </Modal>

        <ConfirmDialog
          open={Boolean(deleteRekTarget)}
          title="Hapus Catatan Rekonsiliasi"
          message={`Apakah Anda yakin ingin menghapus catatan rekonsiliasi ${deleteRekTarget?.nomorRekonsiliasi || ''} (${deleteRekTarget?.periodeLabel || ''})?`}
          confirmLabel="Hapus Catatan"
          tone="rose"
          loading={processingAction}
          onConfirm={() => void handleConfirmDeleteReconciliation()}
          onCancel={() => setDeleteRekTarget(null)}
        />
      </div>
    );
  }

  // ==================== BUKU PEMERIKSAAN VIEW ====================
  return (
    <div className="space-y-6">
      <PrintLetterhead
        settings={data.settings}
        judul="BUKU PEMERIKSAAN & AUDIT KEUANGAN"
        periodeLabel={
          dateFrom || dateTo ? `${dateFrom || 'Awal'} s.d. ${dateTo || 'Sekarang'}` : 'Semua Periode'
        }
      />
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            Buku Pemeriksaan &amp; Audit Keuangan
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Pemindai temuan audit otomatis, penguncian permanen transaksi uang masuk/keluar, dan berita acara 7 aspek pembukuan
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
            onClick={() => exportBook('excel')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            Ekspor Excel
          </button>
          <button
            type="button"
            onClick={() => exportBook('pdf')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 whitespace-nowrap"
          >
            <FileText className="w-4 h-4 text-rose-600 dark:text-rose-400" />
            Ekspor PDF
          </button>
          <button
            type="button"
            onClick={() => {
              setCatatanTemuan('');
              setFormError(null);
              setInspectOpen(true);
            }}
            className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg whitespace-nowrap ${palette.primaryButton}`}
          >
            <Plus className="w-4 h-4" />
            Catat Pemeriksaan Periode
          </button>
        </div>
      </div>

      <SimulationBanner
        active={simActive}
        onToggle={() => setSimActive((prev) => !prev)}
        onFillSample={() => {
          setInspectOpen(true);
          fillSimulasiPemeriksaan();
        }}
        fillLabel="Simulasi Catat Pemeriksaan"
        moduleName="Buku Pemeriksaan & Audit"
      />

      {actionError && <NotificationBanner tone="danger" title="Gagal Memproses" message={actionError} />}
      {actionSuccess && <NotificationBanner tone="success" title="Audit Berhasil" message={actionSuccess} />}

      {/* 1. Pemindai Temuan Audit Otomatis */}
      <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4 no-print">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              Pemindai Temuan Audit Otomatis
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Memeriksa bukti lampiran kosong, indikasi duplikasi, selisih rekonsiliasi belum selesai, tunggakan berjalan, dan transaksi belum dikunci
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 font-semibold">
              Tinggi: {auditScan.highCount}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 font-semibold">
              Perlu Cek: {auditScan.mediumCount}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 font-semibold">
              Info: {auditScan.infoCount}
            </span>
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['ALL', `Semua (${auditScan.findings.length})`],
              ['HIGH', `Prioritas Tinggi (${auditScan.highCount})`],
              ['UNLOCKED_RECORD', `Belum Dikunci (${auditScan.counts.UNLOCKED_RECORD})`],
              ['NO_PROOF', `Tanpa Bukti (${auditScan.counts.NO_PROOF})`],
              ['UNRESOLVED_RECON', `Selisih Rekonsiliasi (${auditScan.counts.UNRESOLVED_RECON})`],
              ['POTENTIAL_DUPLICATE', `Potensi Ganda (${auditScan.counts.POTENTIAL_DUPLICATE})`],
              ['ACTIVE_ARREAR', `Tunggakan Aktif (${auditScan.counts.ACTIVE_ARREAR})`],
            ] as Array<[FindingFilterTab, string]>
          ).map(([tabId, label]) => (
            <button
              key={tabId}
              type="button"
              onClick={() => {
                setFindingTab(tabId);
                setShowAllFindings(false);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                findingTab === tabId
                  ? palette.navActive
                  : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {filteredFindings.length === 0 ? (
          <div className="flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-400 py-2">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            Tidak ada temuan audit pada kategori ini. Seluruh catatan tampak tertib.
          </div>
        ) : (
          <div className="space-y-2">
            {displayedFindings.map((f) => {
              const sevBadge =
                f.severity === 'HIGH'
                  ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300'
                  : f.severity === 'MEDIUM'
                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                    : 'bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300';
              const sevLabel = f.severity === 'HIGH' ? 'Tinggi' : f.severity === 'MEDIUM' ? 'Periksa' : 'Info';
              return (
                <div
                  key={f.id}
                  className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/40 dark:bg-slate-950/30"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className={`px-2 py-0.5 rounded font-semibold text-[11px] ${sevBadge}`}>
                        {sevLabel}
                      </span>
                      <span className="font-mono text-slate-500">{f.referenceNumber}</span>
                      <span className="text-slate-400">· {formatTanggalId(f.tanggal)}</span>
                    </div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{f.title}</p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">{f.detail}</p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-mono tabular-nums font-bold text-xs sm:text-sm text-slate-900 dark:text-slate-100">
                      {formatRupiah(f.nominal)}
                    </span>
                    {onNavigate && (
                      <button
                        type="button"
                        onClick={() => onNavigate(f.targetTab)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap"
                      >
                        Buka Modul
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
            {filteredFindings.length > 8 && (
              <div className="pt-1 text-center">
                <button
                  type="button"
                  onClick={() => setShowAllFindings((v) => !v)}
                  className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                >
                  {showAllFindings
                    ? 'Tampilkan Lebih Sedikit'
                    : `Tampilkan Semua (${filteredFindings.length} temuan)`}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 2. Penguncian Buku & Transaksi (Audit Lock Control) */}
      <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4 no-print">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Lock className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              Penguncian Buku &amp; Transaksi ({unlockedItems.length} Belum Dikunci)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Transaksi yang dikunci permanen tidak dapat diubah atau dihapus oleh siapa pun untuk menjaga keutuhan kas masuk dan pembukuan.
            </p>
          </div>
          {!simActive && unlockedItems.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={toggleSelectAllLocks}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                {selectedLockList.length === unlockedItems.length ? 'Batal Pilih Semua' : 'Pilih Semua'}
              </button>
              <button
                type="button"
                disabled={selectedLockList.length === 0}
                onClick={() => setBatchLockConfirmOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold disabled:opacity-40 whitespace-nowrap"
              >
                <Lock className="w-3.5 h-3.5" />
                Kunci Terpilih ({selectedLockList.length})
              </button>
            </div>
          )}
        </div>

        {unlockedItems.length === 0 ? (
          <div className="flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-400 py-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            Seluruh transaksi penerimaan, pengeluaran, dan setoran kepada pimpinan sudah dikunci permanen.
          </div>
        ) : (
          <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
            {unlockedItems.map((item) => {
              const checked = Boolean(selectedLocks[item.key]);
              const TypeIcon =
                item.type === 'receipt'
                  ? ArrowDownCircle
                  : item.type === 'expense'
                    ? ArrowUpCircle
                    : ArrowRightLeft;
              const typeBadge =
                item.type === 'receipt'
                  ? 'Penerimaan'
                  : item.type === 'expense'
                    ? 'Pengeluaran'
                    : 'Setoran';
              return (
                <div
                  key={item.key}
                  className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <label className="flex items-start gap-2.5 min-w-0 cursor-pointer">
                    {!simActive && (
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSelectLock(item)}
                        className="mt-1 shrink-0"
                        aria-label={`Pilih ${item.nomor} untuk dikunci`}
                      />
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-mono text-slate-500 flex flex-wrap items-center gap-1.5">
                        <TypeIcon className="w-3.5 h-3.5 text-slate-400" />
                        <span className="font-semibold text-slate-700 dark:text-slate-300">{typeBadge}</span>
                        <span>· {item.nomor}</span>
                        <span>· {formatTanggalId(item.tanggal)}</span>
                      </p>
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {item.title}
                      </p>
                      <p className="text-xs text-slate-500 truncate">{item.subtitle}</p>
                    </div>
                  </label>

                  <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                    <span className="font-mono tabular-nums font-bold text-sm text-slate-900 dark:text-slate-100">
                      {formatRupiah(item.nominal)}
                    </span>
                    {!simActive ? (
                      <button
                        type="button"
                        onClick={() => setSingleLockTarget(item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-medium whitespace-nowrap"
                      >
                        <Lock className="w-3.5 h-3.5" />
                        Kunci
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs text-amber-600 dark:text-amber-400">
                        <Unlock className="w-3.5 h-3.5" />
                        Simulasi
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Filters for Inspection Log */}
      <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 no-print">
        <div className="sm:col-span-2 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari no. pemeriksaan, periode, pemeriksa, temuan..."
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

      {/* 3. Buku Pemeriksaan Log Table */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
          <ClipboardCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Riwayat Berita Acara Pemeriksaan Keuangan (7 Aspek)
          </h2>
        </div>
        {filteredInspections.length === 0 ? (
          <p className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            Belum ada berita acara pemeriksaan periode yang dicatat.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500 dark:text-slate-400">
                  <th className="px-4 py-3 font-medium">No. Pemeriksaan</th>
                  <th className="px-4 py-3 font-medium">Tanggal &amp; Periode</th>
                  <th className="px-4 py-3 font-medium">Pemeriksa</th>
                  <th className="px-4 py-3 font-medium">Aspek Kesesuaian</th>
                  <th className="px-4 py-3 font-medium text-right">Selisih</th>
                  <th className="px-4 py-3 font-medium">Hasil &amp; Temuan</th>
                  <th className="px-4 py-3 font-medium text-right no-print">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredInspections.map((ins) => {
                  const okCount = [
                    ins.kesesuaianPenerimaan,
                    ins.kesesuaianPengeluaran,
                    ins.kesesuaianBukti,
                    ins.kesesuaianBku,
                    ins.kesesuaianKasTunai,
                    ins.kesesuaianRekening,
                    ins.kesesuaianSetoran,
                  ].filter(Boolean).length;
                  return (
                    <tr key={ins.id} className="align-top hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                      <td className="px-4 py-3 font-mono text-xs whitespace-nowrap">{ins.nomorPemeriksaan}</td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <p className="font-medium">{ins.periodeLabel}</p>
                        <p className="text-xs text-slate-500">{formatTanggalId(ins.tanggalPemeriksaan)}</p>
                      </td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{ins.pemeriksaNama}</td>
                      <td className="px-4 py-3 text-xs font-mono whitespace-nowrap">{okCount}/7 aspek sesuai</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatRupiah(ins.selisihSaldo)}
                      </td>
                      <td className="px-4 py-3 text-xs max-w-xs">
                        <span
                          className={`inline-flex items-center gap-1 font-semibold ${
                            ins.hasilPemeriksaan === 'SESUAI'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {ins.hasilPemeriksaan === 'SESUAI' ? (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          ) : (
                            <AlertCircle className="w-3.5 h-3.5" />
                          )}
                          {ins.hasilPemeriksaan === 'SESUAI'
                            ? 'Sesuai'
                            : ins.hasilPemeriksaan === 'PERLU_PERHATIAN'
                              ? 'Perlu Perhatian'
                              : 'Terdapat Selisih'}
                        </span>
                        <p className="mt-1 text-slate-600 dark:text-slate-300 line-clamp-2" title={ins.catatanTemuan}>
                          {ins.catatanTemuan}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-right no-print whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setDetailInspection(ins)}
                            title="Detail Berita Acara"
                            aria-label={`Detail ${ins.nomorPemeriksaan}`}
                            className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          {!simActive && (
                            <button
                              type="button"
                              onClick={() => setDeleteInspectionTarget(ins)}
                              title="Hapus Berita Acara"
                              aria-label={`Hapus ${ins.nomorPemeriksaan}`}
                              className="p-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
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

      {/* Inspection Detail Modal */}
      <Modal
        open={Boolean(detailInspection)}
        title={`Berita Acara ${detailInspection?.nomorPemeriksaan || ''}`}
        subtitle={
          detailInspection
            ? `${detailInspection.periodeLabel} · ${formatTanggalId(detailInspection.tanggalPemeriksaan)} · Pemeriksa: ${detailInspection.pemeriksaNama}`
            : ''
        }
        onClose={() => setDetailInspection(null)}
        maxWidthClass="max-w-lg"
      >
        {detailInspection && (
          <div className="space-y-4 text-sm">
            <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
              <span className="text-xs font-medium text-slate-500">Selisih Tercatat</span>
              <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                {formatRupiah(detailInspection.selisihSaldo)}
              </span>
            </div>
            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-500">Daftar Periksa 7 Aspek Pembukuan</p>
              <div className="grid grid-cols-1 gap-1.5 text-xs">
                {(
                  [
                    [detailInspection.kesesuaianPenerimaan, 'Kesesuaian transaksi penerimaan'],
                    [detailInspection.kesesuaianPengeluaran, 'Kesesuaian transaksi pengeluaran'],
                    [detailInspection.kesesuaianBukti, 'Kelengkapan bukti transaksi'],
                    [detailInspection.kesesuaianBku, 'Kesesuaian Buku Kas Umum'],
                    [detailInspection.kesesuaianKasTunai, 'Kesesuaian uang tunai fisik'],
                    [detailInspection.kesesuaianRekening, 'Kesesuaian saldo rekening bank'],
                    [detailInspection.kesesuaianSetoran, 'Kesesuaian Buku Setor kepada Pimpinan'],
                  ] as const
                ).map(([ok, label]) => (
                  <div key={label} className="flex items-center justify-between px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800">
                    <span>{label}</span>
                    {ok ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Sesuai
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 font-semibold">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        Belum Sesuai
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
              <p className="text-xs font-semibold text-slate-500 mb-1">Catatan Temuan Lengkap</p>
              <p className="text-sm text-slate-800 dark:text-slate-200 whitespace-pre-wrap">
                {detailInspection.catatanTemuan}
              </p>
            </div>
          </div>
        )}
      </Modal>

      {/* Add Inspection Modal */}
      <Modal
        open={inspectOpen}
        title="Catat Hasil Pemeriksaan Keuangan"
        subtitle="Audit 7 aspek pembukuan oleh petugas bendahara."
        onClose={() => setInspectOpen(false)}
      >
        <form onSubmit={handleSaveInspection} className="space-y-4">
          {formError && (
            <div role="alert" className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/50 text-xs text-rose-700">
              {formError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="ins-tgl" className="block text-xs font-medium mb-1">Tanggal Pemeriksaan</label>
              <input
                id="ins-tgl"
                type="date"
                required
                value={tanggalPemeriksaan}
                onChange={(e) => setTanggalPemeriksaan(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label htmlFor="ins-per" className="block text-xs font-medium mb-1">Periode Diperiksa</label>
              <input
                id="ins-per"
                type="text"
                required
                value={periodeLabel}
                onChange={(e) => setPeriodeLabel(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs">
            {(
              [
                ['kesesuaianPenerimaan', 'Kesesuaian transaksi penerimaan'],
                ['kesesuaianPengeluaran', 'Kesesuaian transaksi pengeluaran'],
                ['kesesuaianBukti', 'Kelengkapan bukti transaksi'],
                ['kesesuaianBku', 'Kesesuaian Buku Kas Umum'],
                ['kesesuaianKasTunai', 'Kesesuaian uang tunai fisik'],
                ['kesesuaianRekening', 'Kesesuaian saldo rekening bank'],
                ['kesesuaianSetoran', 'Kesesuaian Buku Setor kepada Pimpinan'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={checks[key]}
                  onChange={(e) => setChecks((prev) => ({ ...prev, [key]: e.target.checked }))}
                />
                <span>{label}</span>
              </label>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="ins-hasil" className="block text-xs font-medium mb-1">Hasil Pemeriksaan</label>
              <select
                id="ins-hasil"
                value={hasilPemeriksaan}
                onChange={(e) => setHasilPemeriksaan(e.target.value as 'SESUAI' | 'PERLU_PERHATIAN' | 'TERDAPAT_SELISIH')}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="SESUAI">Sesuai</option>
                <option value="PERLU_PERHATIAN">Perlu Perhatian</option>
                <option value="TERDAPAT_SELISIH">Terdapat Selisih</option>
              </select>
            </div>
            <div>
              <label htmlFor="ins-selisih" className="block text-xs font-medium mb-1">Selisih Saldo (Rp)</label>
              <RupiahInput
                id="ins-selisih"
                allowNegative
                value={selisihSaldo}
                onChange={setSelisihSaldo}
                placeholder="0"
              />
            </div>
          </div>

          <div>
            <label htmlFor="ins-catatan" className="block text-xs font-medium mb-1">Catatan Temuan Pemeriksaan</label>
            <textarea
              id="ins-catatan"
              rows={3}
              required
              minLength={5}
              value={catatanTemuan}
              onChange={(e) => setCatatanTemuan(e.target.value)}
              placeholder="Ringkasan temuan, bukti yang diperiksa, atau catatan perbaikan..."
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setInspectOpen(false)} className="px-4 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700">
              Batal
            </button>
            <button type="submit" disabled={submitting} className="px-4 py-2 text-sm font-semibold rounded-lg bg-emerald-700 text-white">
              Simpan Pemeriksaan
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(singleLockTarget)}
        title="Kunci Transaksi Permanen"
        message={`Setelah dikunci, transaksi ${singleLockTarget?.nomor || ''} (${formatRupiah(singleLockTarget?.nominal || 0)}) tidak dapat diubah atau dihapus lagi. Lanjutkan mengunci?`}
        confirmLabel="Ya, Kunci Permanen"
        tone="amber"
        loading={processingAction}
        onConfirm={() => singleLockTarget && void handleConfirmLockItems([singleLockTarget])}
        onCancel={() => setSingleLockTarget(null)}
      />

      <ConfirmDialog
        open={batchLockConfirmOpen}
        title="Kunci Transaksi Terpilih"
        message={`Anda akan mengunci permanen ${selectedLockList.length} transaksi terpilih. Transaksi yang sudah dikunci tidak dapat diubah atau dihapus lagi. Lanjutkan?`}
        confirmLabel={`Kunci ${selectedLockList.length} Transaksi`}
        tone="amber"
        loading={processingAction}
        onConfirm={() => void handleConfirmLockItems(selectedLockList)}
        onCancel={() => setBatchLockConfirmOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(deleteInspectionTarget)}
        title="Hapus Berita Acara Pemeriksaan"
        message={`Apakah Anda yakin ingin menghapus berita acara ${deleteInspectionTarget?.nomorPemeriksaan || ''} (${deleteInspectionTarget?.periodeLabel || ''})?`}
        confirmLabel="Hapus Berita Acara"
        tone="rose"
        loading={processingAction}
        onConfirm={() => void handleConfirmDeleteInspection()}
        onCancel={() => setDeleteInspectionTarget(null)}
      />
    </div>
  );
}
