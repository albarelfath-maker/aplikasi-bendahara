import React, { useEffect, useMemo, useState } from 'react';
import { BarChart3, FileSpreadsheet, FileText, Filter, Printer, RotateCcw } from 'lucide-react';
import {
  LaporanAccountComparisonChart,
  LaporanCategoryBarChart,
  MonthlyCashflowChart,
} from './Charts';
import { PesantrenCrest } from './PesantrenCrest';
import { SimulationBanner } from './SimulationBanner';
import { exportToExcel, exportToPdf, type ExportTableConfig } from '../utils/exportUtils';
import { getThemePalette } from '../utils/themeUtils';
import {
  BULAN_INDONESIA,
  computeBalances,
  computeBukuBesar,
  computeBukuKasBank,
  computeBukuKasUmum,
  computeJurnalUmum,
  computeLaporanKategori,
  computeLaporanPetugas,
  computeRekapInfak,
  formatRupiah,
  formatTanggalId,
  getAllowedReportTypes,
  type ReportTypeId,
} from '../shared/accounting';
import { buildSimulationDataset } from '../shared/simulationData';
import type { OverviewPayload } from '../utils/api';
import type { UserSessionInfo } from '../shared/types';

interface LaporanViewProps {
  data: OverviewPayload;
  user: UserSessionInfo;
  initialReportType?: string;
}

const REPORT_TYPES: Array<{ id: ReportTypeId; label: string }> = [
  { id: 'bulanan', label: '1. Laporan Bulanan Lengkap' },
  { id: 'tahunan', label: '2. Laporan Tahunan Lengkap' },
  { id: 'saldo-akhir', label: '3. Laporan Saldo Akhir Kas & Bank' },
  { id: 'saldo-kas', label: '4. Laporan Saldo & Mutasi Kas Tunai' },
  { id: 'penerimaan', label: '5. Laporan Penerimaan' },
  { id: 'pengeluaran', label: '6. Laporan Pengeluaran' },
  { id: 'kas-umum', label: '7. Laporan Buku Kas Umum' },
  { id: 'setoran', label: '8. Laporan Setoran kepada Pimpinan' },
  { id: 'kas-bank', label: '9. Laporan Kas Bank' },
  { id: 'tunggakan', label: '10. Laporan Tunggakan' },
  { id: 'rekap-infak', label: '11. Laporan Rekap Infak' },
  { id: 'pemeriksaan', label: '12. Laporan Pemeriksaan Keuangan' },
  { id: 'rekonsiliasi', label: '13. Laporan Rekonsiliasi Keuangan' },
  { id: 'laporan-kategori', label: '14. Laporan Rekap per Kategori Dana' },
  { id: 'laporan-petugas', label: '15. Laporan Aktivitas per Petugas' },
  { id: 'jurnal-umum', label: '16. Laporan Jurnal Umum (Debit / Kredit)' },
  { id: 'buku-besar', label: '17. Laporan Buku Besar per Akun' },
];

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

export function LaporanView({ data, user, initialReportType }: LaporanViewProps) {
  const palette = getThemePalette(data.settings.warnaUtama);
  const [simActive, setSimActive] = useState(false);
  const simData = useMemo(() => buildSimulationDataset(data.settings), [data.settings]);
  const activeData = useMemo<OverviewPayload>(
    () =>
      simActive
        ? {
            ...data,
            receipts: simData.receipts,
            expenses: simData.expenses,
            deposits: simData.deposits,
            arrears: simData.arrears,
            inspections: simData.inspections,
            reconciliations: simData.reconciliations,
            schedules: simData.schedules,
            categories: simData.categories,
            summary: simData.summary,
            bukuKasUmum: simData.bukuKasUmum,
            bukuKasBank: simData.bukuKasBank,
            rekapInfak: simData.rekapInfak,
          }
        : data,
    [simActive, simData, data]
  );

  const allowedIds = useMemo(() => getAllowedReportTypes(user.role), [user.role]);
  const availableReports = useMemo(
    () => REPORT_TYPES.filter((r) => allowedIds.includes(r.id)),
    [allowedIds]
  );

  const [reportType, setReportType] = useState<ReportTypeId>(() =>
    initialReportType && REPORT_TYPES.some((r) => r.id === initialReportType)
      ? (initialReportType as ReportTypeId)
      : 'bulanan'
  );
  const [selectedYear, setSelectedYear] = useState(String(new Date().getFullYear()));
  const [selectedMonth, setSelectedMonth] = useState(
    String(new Date().getMonth() + 1).padStart(2, '0')
  );
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [petugasFilter, setPetugasFilter] = useState('ALL');

  useEffect(() => {
    if (initialReportType && REPORT_TYPES.some((r) => r.id === initialReportType)) {
      setReportType(initialReportType as ReportTypeId);
    }
  }, [initialReportType]);

  const effectiveReportType: ReportTypeId = allowedIds.includes(reportType)
    ? reportType
    : (availableReports[0]?.id ?? 'bulanan');

  const yearOptions = useMemo(() => {
    const years = new Set<string>([
      String(new Date().getFullYear()),
      '2025',
      '2026',
      '2027',
    ]);
    for (const r of activeData.receipts) if (r.tanggal) years.add(r.tanggal.slice(0, 4));
    for (const e of activeData.expenses) if (e.tanggal) years.add(e.tanggal.slice(0, 4));
    for (const d of activeData.deposits) if (d.tanggal) years.add(d.tanggal.slice(0, 4));
    for (const rec of activeData.reconciliations) if (rec.tanggal) years.add(rec.tanggal.slice(0, 4));
    return Array.from(years)
      .filter((y) => /^\d{4}$/.test(y))
      .sort((a, b) => b.localeCompare(a));
  }, [activeData.receipts, activeData.expenses, activeData.deposits, activeData.reconciliations]);

  const categoryOptions = useMemo(() => {
    const set = new Set<string>();
    for (const r of activeData.receipts) if (r.jenisPenerimaan) set.add(r.jenisPenerimaan);
    for (const e of activeData.expenses) if (e.kategori) set.add(e.kategori);
    for (const a of activeData.arrears) if (a.jenisKewajiban) set.add(a.jenisKewajiban);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [activeData.receipts, activeData.expenses, activeData.arrears]);

  const petugasOptions = useMemo(() => {
    const set = new Set<string>();
    for (const r of activeData.receipts) if (r.petugasNama) set.add(r.petugasNama);
    for (const e of activeData.expenses) if (e.petugasNama) set.add(e.petugasNama);
    for (const d of activeData.deposits) if (d.petugasPenyetor) set.add(d.petugasPenyetor);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [activeData.receipts, activeData.expenses, activeData.deposits]);

  const hasCustomFilters = Boolean(
    dateFrom || dateTo || categoryFilter !== 'ALL' || petugasFilter !== 'ALL'
  );

  function resetFilters() {
    setDateFrom('');
    setDateTo('');
    setCategoryFilter('ALL');
    setPetugasFilter('ALL');
  }

  const scopedReportData = useMemo(() => {
    const monthName = BULAN_INDONESIA[Number(selectedMonth) - 1] || '';
    const monthPrefix = `${selectedYear}-${selectedMonth}`;
    const isMonthScoped = effectiveReportType === 'bulanan';
    const isYearScoped = effectiveReportType === 'tahunan';
    const hasDateRange = Boolean(dateFrom || dateTo);
    const prefix = hasDateRange ? '' : isMonthScoped ? monthPrefix : isYearScoped ? selectedYear : '';

    const matchDate = (tanggal: string) => {
      if (dateFrom && tanggal < dateFrom) return false;
      if (dateTo && tanggal > dateTo) return false;
      if (prefix && !tanggal.startsWith(prefix)) return false;
      return true;
    };

    const basePeriodLabel = hasDateRange
      ? `${dateFrom ? formatTanggalId(dateFrom) : 'Awal'} s.d. ${dateTo ? formatTanggalId(dateTo) : 'Sekarang'}`
      : isMonthScoped
        ? `${monthName} ${selectedYear}`
        : isYearScoped
          ? `Tahun ${selectedYear}`
          : 'Seluruh Transaksi Terverifikasi';

    const extraBadges: string[] = [];
    if (categoryFilter !== 'ALL') extraBadges.push(`Kategori: ${categoryFilter}`);
    if (petugasFilter !== 'ALL') extraBadges.push(`Petugas: ${petugasFilter}`);
    const periodeLabel =
      extraBadges.length > 0 ? `${basePeriodLabel} (${extraBadges.join(' · ')})` : basePeriodLabel;

    const receipts = activeData.receipts.filter(
      (r) =>
        !r.isVoided &&
        r.statusVerifikasi === 'TERVERIFIKASI' &&
        matchDate(r.tanggal) &&
        (categoryFilter === 'ALL' || r.jenisPenerimaan === categoryFilter) &&
        (petugasFilter === 'ALL' || r.petugasNama === petugasFilter)
    );
    const expenses = activeData.expenses.filter(
      (e) =>
        !e.isVoided &&
        e.statusPemeriksaan === 'TERVERIFIKASI' &&
        matchDate(e.tanggal) &&
        (categoryFilter === 'ALL' || e.kategori === categoryFilter) &&
        (petugasFilter === 'ALL' || e.petugasNama === petugasFilter)
    );
    const deposits = activeData.deposits.filter(
      (d) =>
        d.statusPemeriksaan === 'TERVERIFIKASI' &&
        matchDate(d.tanggal) &&
        categoryFilter === 'ALL' &&
        (petugasFilter === 'ALL' || d.petugasPenyetor === petugasFilter)
    );
    const bal = computeBalances({ receipts, expenses, deposits });
    const filteredBku = computeBukuKasUmum({ receipts, expenses, deposits });
    const filteredBank = computeBukuKasBank({ receipts, expenses, deposits });

    return {
      hasDateRange,
      basePeriodLabel,
      periodeLabel,
      matchDate,
      receipts,
      expenses,
      deposits,
      bal,
      filteredBku,
      filteredBank,
    };
  }, [
    activeData.receipts,
    activeData.expenses,
    activeData.deposits,
    effectiveReportType,
    selectedMonth,
    selectedYear,
    dateFrom,
    dateTo,
    categoryFilter,
    petugasFilter,
  ]);

  const config: ExportTableConfig = useMemo(() => {
    const {
      hasDateRange,
      basePeriodLabel,
      periodeLabel,
      matchDate,
      receipts,
      expenses,
      deposits,
      bal,
      filteredBku,
      filteredBank,
    } = scopedReportData;

    switch (effectiveReportType) {
      case 'penerimaan':
        return {
          filenameBase: `Laporan-Penerimaan-${selectedYear}`,
          judulLaporan: 'LAPORAN PENERIMAAN KEUANGAN PONDOK PESANTREN',
          periodeLabel,
          petugasPenyusun: user.namaLengkap,
          settings: data.settings,
          columns: ['No. Transaksi', 'Tanggal', 'Nama Pembayar', 'Jenis', 'Periode', 'Metode/Akun', 'Petugas', 'Nominal'],
          rows: receipts.map((r) => [
            r.nomorTransaksi,
            formatTanggalId(r.tanggal),
            r.namaPembayar,
            r.jenisPenerimaan,
            r.periodePembayaran,
            `${r.metodePembayaran} -> ${r.tujuanAkun}`,
            r.petugasNama,
            formatRupiah(r.nominal),
          ]),
          ringkasan: [
            { label: 'Jumlah Transaksi', value: `${receipts.length} transaksi` },
            { label: 'Total Penerimaan Terverifikasi', value: formatRupiah(bal.totalPenerimaan) },
          ],
        };
      case 'pengeluaran':
        return {
          filenameBase: `Laporan-Pengeluaran-${selectedYear}`,
          judulLaporan: 'LAPORAN PENGELUARAN KEUANGAN PONDOK PESANTREN',
          periodeLabel,
          petugasPenyusun: user.namaLengkap,
          settings: data.settings,
          columns: ['No. Transaksi', 'Tanggal', 'Kategori', 'Uraian', 'Penerima', 'Sumber Dana', 'Petugas', 'Nominal'],
          rows: expenses.map((e) => [
            e.nomorTransaksi,
            formatTanggalId(e.tanggal),
            e.kategori,
            e.uraian,
            e.penerimaDana,
            e.sumberDana,
            e.petugasNama,
            formatRupiah(e.nominal),
          ]),
          ringkasan: [
            { label: 'Jumlah Transaksi', value: `${expenses.length} transaksi` },
            { label: 'Total Pengeluaran Terverifikasi', value: formatRupiah(bal.totalPengeluaran) },
          ],
        };
      case 'kas-umum':
        return {
          filenameBase: `Laporan-Kas-Umum-${selectedYear}`,
          judulLaporan: 'LAPORAN BUKU KAS UMUM',
          periodeLabel,
          petugasPenyusun: user.namaLengkap,
          settings: data.settings,
          columns: ['No. Transaksi', 'Tanggal', 'Keterangan', 'Penerimaan', 'Pengeluaran', 'Saldo'],
          rows: filteredBku.map((r) => [
            r.nomorTransaksi,
            formatTanggalId(r.tanggal),
            r.keterangan,
            r.penerimaan > 0 ? formatRupiah(r.penerimaan) : '-',
            r.pengeluaran > 0 ? formatRupiah(r.pengeluaran) : '-',
            formatRupiah(r.saldoBerjalan),
          ]),
          ringkasan: [
            { label: 'Total Penerimaan (Filter)', value: formatRupiah(bal.totalPenerimaan) },
            { label: 'Total Pengeluaran (Filter)', value: formatRupiah(bal.totalPengeluaran) },
            { label: 'Saldo Akhir Kas & Bank (Filter)', value: formatRupiah(bal.totalSaldo) },
          ],
        };
      case 'saldo-kas': {
        const depositNominalByNo = new Map(deposits.map((d) => [d.nomorSetoran, d.nominal]));
        const kasRows = filteredBku.filter(
          (row) => row.akunLabel === 'Kas Tunai' || row.akunLabel === 'Setor ke Pimpinan (Kas)'
        );
        const kasMasuk = receipts
          .filter((r) => r.tujuanAkun === 'KAS')
          .reduce((s, r) => s + r.nominal, 0);
        const kasKeluarBelanja = expenses
          .filter((e) => e.sumberDana === 'KAS')
          .reduce((s, e) => s + e.nominal, 0);
        const setorKasPimpinan = deposits
          .filter((d) => (d.sumberDana || 'KAS') === 'KAS')
          .reduce((s, d) => s + d.nominal, 0);
        return {
          filenameBase: `Laporan-Saldo-Kas-Tunai-${selectedYear}`,
          judulLaporan: 'LAPORAN SALDO & MUTASI KAS TUNAI BENDAHARA',
          periodeLabel,
          petugasPenyusun: user.namaLengkap,
          settings: activeData.settings,
          columns: ['No. Transaksi', 'Tanggal', 'Sumber Mutasi', 'Keterangan', 'Masuk Kas', 'Keluar Kas', 'Saldo Kas Berjalan'],
          rows: kasRows.map((r) => {
            const keluarNominal =
              r.jenisSumber === 'PENGELUARAN'
                ? r.pengeluaran
                : r.jenisSumber === 'SETORAN'
                  ? (depositNominalByNo.get(r.nomorTransaksi) ?? 0)
                  : 0;
            return [
              r.nomorTransaksi,
              formatTanggalId(r.tanggal),
              r.jenisSumber === 'SETORAN' ? 'SETORAN PIMPINAN' : r.jenisSumber,
              r.keterangan,
              r.jenisSumber === 'PENERIMAAN' ? formatRupiah(r.penerimaan) : '-',
              keluarNominal > 0 ? formatRupiah(keluarNominal) : '-',
              formatRupiah(r.saldoKasBerjalan),
            ];
          }),
          ringkasan: [
            { label: 'Penerimaan Kas Tunai', value: formatRupiah(kasMasuk) },
            { label: 'Pengeluaran Kas Tunai', value: formatRupiah(kasKeluarBelanja) },
            { label: 'Setoran Kas kepada Pimpinan', value: formatRupiah(setorKasPimpinan) },
            { label: 'Saldo Kas Tunai Akhir', value: formatRupiah(bal.saldoKas) },
          ],
        };
      }
      case 'setoran': {
        const setorKas = deposits
          .filter((d) => (d.sumberDana || 'KAS') === 'KAS')
          .reduce((s, d) => s + d.nominal, 0);
        const setorBank = deposits
          .filter((d) => d.sumberDana === 'BANK')
          .reduce((s, d) => s + d.nominal, 0);
        return {
          filenameBase: `Laporan-Setoran-Pimpinan-${selectedYear}`,
          judulLaporan: 'LAPORAN SETORAN DANA KEPADA PIMPINAN',
          periodeLabel,
          petugasPenyusun: user.namaLengkap,
          settings: activeData.settings,
          columns: ['No. Setoran', 'Tanggal', 'Sumber Dana', 'Pimpinan Penerima', 'Penyetor', 'Keterangan', 'Nominal'],
          rows: deposits.map((d) => [
            d.nomorSetoran,
            formatTanggalId(d.tanggal),
            d.sumberDana === 'BANK' ? 'Rekening Bank' : 'Kas Tunai',
            d.rekeningTujuan,
            d.petugasPenyetor,
            d.keterangan,
            formatRupiah(d.nominal),
          ]),
          ringkasan: [
            { label: 'Setor dari Kas Tunai', value: formatRupiah(setorKas) },
            { label: 'Setor dari Rekening Bank', value: formatRupiah(setorBank) },
            { label: 'Total Setoran kepada Pimpinan', value: formatRupiah(bal.totalSetoran) },
          ],
        };
      }
      case 'kas-bank':
        return {
          filenameBase: `Laporan-Kas-Bank-${selectedYear}`,
          judulLaporan: 'LAPORAN BUKU KAS BANK',
          periodeLabel,
          petugasPenyusun: user.namaLengkap,
          settings: activeData.settings,
          columns: ['Tanggal', 'No. Transaksi', 'Keterangan', 'Dana Masuk', 'Dana Keluar', 'Saldo Bank'],
          rows: filteredBank.map((b) => [
            formatTanggalId(b.tanggal),
            b.nomorTransaksi,
            b.keterangan,
            b.danaMasuk > 0 ? formatRupiah(b.danaMasuk) : '-',
            b.danaKeluar > 0 ? formatRupiah(b.danaKeluar) : '-',
            formatRupiah(b.saldoBank),
          ]),
          ringkasan: [{ label: 'Saldo Akhir Rekening Bank', value: formatRupiah(bal.saldoBank) }],
        };
      case 'tunggakan': {
        const filteredArrears = activeData.arrears.filter(
          (a) =>
            matchDate(a.tanggalPencatatan) &&
            (categoryFilter === 'ALL' || a.jenisKewajiban === categoryFilter)
        );
        return {
          filenameBase: `Laporan-Tunggakan-${selectedYear}`,
          judulLaporan: 'LAPORAN BUKU TUNGGAKAN PEMBAYARAN',
          periodeLabel,
          petugasPenyusun: user.namaLengkap,
          settings: activeData.settings,
          columns: ['No. Catatan', 'Tanggal', 'Nama', 'Jenis', 'Periode', 'Kewajiban', 'Terbayar', 'Sisa', 'Status'],
          rows: filteredArrears.map((a) => [
            a.nomorCatatan,
            formatTanggalId(a.tanggalPencatatan),
            a.namaPenunggak,
            a.jenisKewajiban,
            a.periodeTunggakan,
            formatRupiah(a.nominalKewajiban),
            formatRupiah(a.nominalDibayar),
            formatRupiah(a.sisaTunggakan),
            a.statusPembayaran,
          ]),
          ringkasan: [
            { label: 'Jumlah Catatan', value: `${filteredArrears.length} catatan` },
            {
              label: 'Total Sisa Tunggakan',
              value: formatRupiah(filteredArrears.reduce((s, a) => s + a.sisaTunggakan, 0)),
            },
          ],
        };
      }
      case 'rekap-infak': {
        const rekapFiltered = computeRekapInfak({ receipts, arrears: activeData.arrears });
        return {
          filenameBase: `Laporan-Rekap-Infak-${selectedYear}`,
          judulLaporan: 'LAPORAN REKAPITULASI INFAK',
          periodeLabel,
          petugasPenyusun: user.namaLengkap,
          settings: activeData.settings,
          columns: ['Periode', 'Infak Makan', 'Infak Listrik', 'Infak Lainnya', 'Total Diterima', 'Transaksi'],
          rows: rekapFiltered.perBulan.map((p) => [
            p.periode,
            formatRupiah(p.makan),
            formatRupiah(p.listrik),
            formatRupiah(p.lainnya),
            formatRupiah(p.total),
            p.jumlahTransaksi,
          ]),
          ringkasan: [
            { label: 'Total Infak Diterima', value: formatRupiah(rekapFiltered.totalInfakDiterima) },
            { label: 'Sisa Kewajiban Belum Lunas', value: formatRupiah(rekapFiltered.totalSisaTunggakan) },
          ],
        };
      }
      case 'pemeriksaan': {
        const filteredInspections = activeData.inspections.filter(
          (i) =>
            matchDate(i.tanggalPemeriksaan) &&
            (petugasFilter === 'ALL' || i.pemeriksaNama === petugasFilter)
        );
        return {
          filenameBase: `Laporan-Pemeriksaan-${selectedYear}`,
          judulLaporan: 'LAPORAN PEMERIKSAAN KEUANGAN',
          periodeLabel,
          petugasPenyusun: user.namaLengkap,
          settings: activeData.settings,
          columns: ['No. Pemeriksaan', 'Tanggal', 'Periode', 'Pemeriksa', 'Hasil', 'Selisih', 'Temuan'],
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
      }
      case 'rekonsiliasi': {
        const filteredRec = activeData.reconciliations.filter(
          (rec) =>
            matchDate(rec.tanggal) &&
            (petugasFilter === 'ALL' || rec.pemeriksaNama === petugasFilter)
        );
        return {
          filenameBase: `Laporan-Rekonsiliasi-${selectedYear}`,
          judulLaporan: 'LAPORAN REKONSILIASI KEUANGAN (KAS & BANK)',
          periodeLabel: hasDateRange || petugasFilter !== 'ALL' ? periodeLabel : 'Seluruh Berita Acara Rekonsiliasi',
          petugasPenyusun: user.namaLengkap,
          settings: data.settings,
          columns: [
            'No. Rekonsiliasi',
            'Tanggal',
            'Periode',
            'Kas Aplikasi vs Fisik',
            'Selisih Kas',
            'Bank Aplikasi vs Mutasi',
            'Selisih Bank',
            'Penyebab & Tindak Lanjut',
            'Status',
          ],
          rows: filteredRec.map((rec) => [
            rec.nomorRekonsiliasi,
            formatTanggalId(rec.tanggal),
            rec.periodeLabel,
            `${formatRupiah(rec.saldoKasAplikasi)} / ${formatRupiah(rec.saldoKasFisik)}`,
            formatRupiah(rec.selisihKas),
            `${formatRupiah(rec.saldoBankAplikasi)} / ${formatRupiah(rec.saldoBankMutasi)}`,
            formatRupiah(rec.selisihBank),
            `${rec.penyebabSelisih} — ${rec.tindakLanjut}`,
            rec.statusPenyelesaian.replace(/_/g, ' '),
          ]),
          ringkasan: [
            { label: 'Jumlah Berita Acara', value: `${filteredRec.length} catatan` },
            {
              label: 'Belum Terselesaikan',
              value: `${filteredRec.filter((r) => r.statusPenyelesaian !== 'SELESAI').length} berita acara`,
            },
            {
              label: 'Total Selisih Kas Terakhir',
              value: filteredRec[0] ? formatRupiah(filteredRec[0].selisihKas) : 'Rp0',
            },
          ],
        };
      }
      case 'laporan-kategori': {
        const rows = computeLaporanKategori({ receipts, expenses });
        return {
          filenameBase: `Laporan-Per-Kategori-${selectedYear}`,
          judulLaporan: 'LAPORAN REKAPITULASI PER KATEGORI PENERIMAAN & PENGELUARAN',
          periodeLabel,
          petugasPenyusun: user.namaLengkap,
          settings: data.settings,
          columns: ['Jenis Arus Dana', 'Kategori', 'Jumlah Transaksi', 'Total Nominal', 'Porsi (%)'],
          rows: rows.map((r) => [
            r.jenis,
            r.kategori,
            r.jumlahTransaksi,
            formatRupiah(r.totalNominal),
            `${r.persentase}%`,
          ]),
          ringkasan: [
            { label: 'Total Penerimaan', value: formatRupiah(bal.totalPenerimaan) },
            { label: 'Total Pengeluaran', value: formatRupiah(bal.totalPengeluaran) },
            { label: 'Surplus / (Defisit) Bersih', value: formatRupiah(bal.totalPenerimaan - bal.totalPengeluaran) },
          ],
        };
      }
      case 'laporan-petugas': {
        const allFilteredReceipts = activeData.receipts.filter(
          (r) =>
            !r.isVoided &&
            matchDate(r.tanggal) &&
            (categoryFilter === 'ALL' || r.jenisPenerimaan === categoryFilter) &&
            (petugasFilter === 'ALL' || r.petugasNama === petugasFilter)
        );
        const rows = computeLaporanPetugas({
          receipts: allFilteredReceipts,
          expenses,
          deposits,
        });
        return {
          filenameBase: `Laporan-Per-Petugas-${selectedYear}`,
          judulLaporan: 'LAPORAN AKTIVITAS TRANSAKSI PER PETUGAS BENDAHARA',
          periodeLabel,
          petugasPenyusun: user.namaLengkap,
          settings: data.settings,
          columns: [
            'Nama Petugas',
            'Penerimaan Terverifikasi',
            'Total Penerimaan',
            'Penerimaan Pending',
            'Pengeluaran Terverifikasi',
            'Total Pengeluaran',
            'Setoran Terverifikasi',
            'Total Setoran',
          ],
          rows: rows.map((r) => [
            r.petugasNama,
            `${r.penerimaanTerverifikasiCount} trx`,
            formatRupiah(r.penerimaanTerverifikasiTotal),
            `${r.penerimaanPendingCount} trx`,
            `${r.pengeluaranTerverifikasiCount} trx`,
            formatRupiah(r.pengeluaranTerverifikasiTotal),
            `${r.setoranTerverifikasiCount} trx`,
            formatRupiah(r.setoranTerverifikasiTotal),
          ]),
          ringkasan: [
            { label: 'Jumlah Petugas Tercatat', value: `${rows.length} petugas` },
            { label: 'Total Penerimaan Terverifikasi', value: formatRupiah(bal.totalPenerimaan) },
            { label: 'Total Pengeluaran Terverifikasi', value: formatRupiah(bal.totalPengeluaran) },
          ],
        };
      }
      case 'jurnal-umum': {
        const jurnal = computeJurnalUmum({ receipts, expenses, deposits });
        const totalDebit = jurnal.reduce((s, r) => s + r.debit, 0);
        const totalKredit = jurnal.reduce((s, r) => s + r.kredit, 0);
        return {
          filenameBase: `Laporan-Jurnal-Umum-${selectedYear}`,
          judulLaporan: 'LAPORAN JURNAL UMUM AKUNTANSI BENDAHARA',
          periodeLabel,
          petugasPenyusun: user.namaLengkap,
          settings: data.settings,
          columns: [
            'Tanggal',
            'No. Bukti',
            'Sumber',
            'Keterangan',
            'Akun Debit',
            'Nominal Debit',
            'Akun Kredit',
            'Nominal Kredit',
            'Petugas',
          ],
          rows: jurnal.map((j) => [
            formatTanggalId(j.tanggal),
            j.nomorBukti,
            j.sumberTransaksi,
            j.keterangan,
            j.akunDebit,
            formatRupiah(j.debit),
            j.akunKredit,
            formatRupiah(j.kredit),
            j.petugas,
          ]),
          ringkasan: [
            { label: 'Jumlah Entri Jurnal', value: `${jurnal.length} entri` },
            { label: 'Total Debit', value: formatRupiah(totalDebit) },
            { label: 'Total Kredit', value: formatRupiah(totalKredit) },
            {
              label: 'Keseimbangan Neraca',
              value: totalDebit === totalKredit ? 'SEIMBANG (Debit = Kredit)' : 'TIDAK SEIMBANG',
            },
          ],
        };
      }
      case 'buku-besar': {
        const ledger = computeBukuBesar({ receipts, expenses, deposits });
        const closingByAccount = new Map<string, { label: string; saldo: number }>();
        for (const row of ledger) {
          closingByAccount.set(row.kodeAkun, {
            label: `${row.kodeAkun} ${row.namaAkun}`,
            saldo: row.saldoAkun,
          });
        }
        return {
          filenameBase: `Laporan-Buku-Besar-${selectedYear}`,
          judulLaporan: 'LAPORAN BUKU BESAR PER KODE AKUN',
          periodeLabel,
          petugasPenyusun: user.namaLengkap,
          settings: data.settings,
          columns: ['Kode Akun', 'Nama Akun', 'Tanggal', 'No. Bukti', 'Keterangan', 'Debit', 'Kredit', 'Saldo Akun'],
          rows: ledger.map((b) => [
            b.kodeAkun,
            b.namaAkun,
            formatTanggalId(b.tanggal),
            b.nomorBukti,
            b.keterangan,
            b.debit > 0 ? formatRupiah(b.debit) : '-',
            b.kredit > 0 ? formatRupiah(b.kredit) : '-',
            formatRupiah(b.saldoAkun),
          ]),
          ringkasan: Array.from(closingByAccount.values()).map((acc) => ({
            label: `Saldo ${acc.label}`,
            value: formatRupiah(acc.saldo),
          })),
        };
      }
      case 'saldo-akhir':
        return {
          filenameBase: `Laporan-Saldo-Akhir-${selectedYear}`,
          judulLaporan: 'LAPORAN POSISI SALDO AKHIR KAS & BANK',
          periodeLabel,
          petugasPenyusun: user.namaLengkap,
          settings: activeData.settings,
          columns: ['Pos Akun Keuangan', 'Nilai Saldo (Terverifikasi)'],
          rows: [
            ['Total Penerimaan Terverifikasi', formatRupiah(bal.totalPenerimaan)],
            ['Total Pengeluaran Terverifikasi', formatRupiah(bal.totalPengeluaran)],
            ['Total Setoran kepada Pimpinan', formatRupiah(bal.totalSetoran)],
            ['Saldo Kas Tunai Akhir', formatRupiah(bal.saldoKas)],
            ['Saldo Rekening Bank Akhir', formatRupiah(bal.saldoBank)],
            ['Total Aset Kas & Bank', formatRupiah(bal.totalSaldo)],
          ],
        };
      case 'bulanan':
      case 'tahunan':
      default: {
        const rows: Array<Array<string | number>> = [
          ...receipts.map((r) => [
            r.nomorTransaksi,
            formatTanggalId(r.tanggal),
            'Penerimaan',
            `${r.jenisPenerimaan} — ${r.namaPembayar} (${r.periodePembayaran})`,
            r.tujuanAkun,
            formatRupiah(r.nominal),
            '-',
          ]),
          ...expenses.map((e) => [
            e.nomorTransaksi,
            formatTanggalId(e.tanggal),
            'Pengeluaran',
            `${e.kategori} — ${e.uraian}`,
            e.sumberDana,
            '-',
            formatRupiah(e.nominal),
          ]),
          ...deposits.map((d) => [
            d.nomorSetoran,
            formatTanggalId(d.tanggal),
            'Setoran kepada Pimpinan',
            `${d.keterangan} (Penerima: ${d.rekeningTujuan})`,
            d.sumberDana === 'BANK' ? 'Rekening Bank' : 'Kas Tunai',
            '-',
            formatRupiah(d.nominal),
          ]),
        ];
        return {
          filenameBase: `Laporan-${effectiveReportType}-${basePeriodLabel.replace(/\s+/g, '-')}`,
          judulLaporan:
            effectiveReportType === 'bulanan'
              ? 'LAPORAN KEUANGAN BULANAN BENDAHARA'
              : 'LAPORAN KEUANGAN TAHUNAN BENDAHARA',
          periodeLabel,
          petugasPenyusun: user.namaLengkap,
          settings: activeData.settings,
          columns: ['No. Transaksi', 'Tanggal', 'Jenis', 'Uraian', 'Akun', 'Masuk', 'Keluar'],
          rows,
          ringkasan: [
            { label: 'Total Penerimaan Periode', value: formatRupiah(bal.totalPenerimaan) },
            { label: 'Total Pengeluaran Periode', value: formatRupiah(bal.totalPengeluaran) },
            { label: 'Setoran kepada Pimpinan Periode', value: formatRupiah(bal.totalSetoran) },
            { label: 'Saldo Kas Tunai Periode', value: formatRupiah(bal.saldoKas) },
            { label: 'Saldo Rekening Bank Periode', value: formatRupiah(bal.saldoBank) },
            { label: 'Total Saldo Keseluruhan (Saat Ini)', value: formatRupiah(activeData.summary.totalSaldo) },
          ],
        };
      }
    }
  }, [
    scopedReportData,
    activeData,
    effectiveReportType,
    selectedYear,
    categoryFilter,
    petugasFilter,
    user.namaLengkap,
  ]);

  const reportVisuals = useMemo(() => {
    const { receipts, expenses, deposits, bal } = scopedReportData;
    const categoryRows = computeLaporanKategori({ receipts, expenses });
    const penerimaanCats = categoryRows
      .filter((r) => r.jenis === 'PENERIMAAN')
      .map((r) => ({ label: r.kategori, total: r.totalNominal, count: r.jumlahTransaksi, pct: r.persentase }));
    const pengeluaranCats = categoryRows
      .filter((r) => r.jenis === 'PENGELUARAN')
      .map((r) => ({ label: r.kategori, total: r.totalNominal, count: r.jumlahTransaksi, pct: r.persentase }));

    const chartYr = String(Number(selectedYear) || new Date().getFullYear());
    let runningSaldo = 0;
    for (const r of activeData.receipts) {
      if (!r.isVoided && r.statusVerifikasi === 'TERVERIFIKASI' && r.tanggal.slice(0, 4) < chartYr) {
        runningSaldo += r.nominal;
      }
    }
    for (const e of activeData.expenses) {
      if (!e.isVoided && e.statusPemeriksaan === 'TERVERIFIKASI' && e.tanggal.slice(0, 4) < chartYr) {
        runningSaldo -= e.nominal;
      }
    }
    for (const d of activeData.deposits) {
      if (d.statusPemeriksaan === 'TERVERIFIKASI' && d.tanggal.slice(0, 4) < chartYr) {
        runningSaldo -= d.nominal;
      }
    }

    const monthlySeries = SHORT_MONTHS.map((label, idx) => {
      const mStr = `${chartYr}-${String(idx + 1).padStart(2, '0')}`;
      const penerimaan = activeData.receipts
        .filter((r) => !r.isVoided && r.statusVerifikasi === 'TERVERIFIKASI' && r.tanggal.startsWith(mStr))
        .reduce((sum, r) => sum + r.nominal, 0);
      const pengeluaran = activeData.expenses
        .filter((e) => !e.isVoided && e.statusPemeriksaan === 'TERVERIFIKASI' && e.tanggal.startsWith(mStr))
        .reduce((sum, e) => sum + e.nominal, 0);
      const setoranPimpinan = activeData.deposits
        .filter((d) => d.statusPemeriksaan === 'TERVERIFIKASI' && d.tanggal.startsWith(mStr))
        .reduce((sum, d) => sum + d.nominal, 0);
      runningSaldo += penerimaan - pengeluaran - setoranPimpinan;
      return { monthIndex: idx, label, penerimaan, pengeluaran, saldoAkhir: runningSaldo };
    });

    const tunaiIn = receipts.filter((r) => r.metodePembayaran === 'TUNAI').reduce((s, r) => s + r.nominal, 0);
    const transferIn = receipts.filter((r) => r.metodePembayaran === 'TRANSFER').reduce((s, r) => s + r.nominal, 0);
    const kasOut = expenses.filter((e) => e.sumberDana === 'KAS').reduce((s, e) => s + e.nominal, 0);
    const bankOut = expenses.filter((e) => e.sumberDana === 'BANK').reduce((s, e) => s + e.nominal, 0);
    const setorKas = deposits.filter((d) => (d.sumberDana || 'KAS') === 'KAS').reduce((s, d) => s + d.nominal, 0);
    const setorBank = deposits.filter((d) => d.sumberDana === 'BANK').reduce((s, d) => s + d.nominal, 0);

    return {
      penerimaanCats,
      pengeluaranCats,
      monthlySeries,
      bal,
      tunaiIn,
      transferIn,
      kasOut,
      bankOut,
      setorKas,
      setorBank,
    };
  }, [scopedReportData, activeData.receipts, activeData.expenses, activeData.deposits, selectedYear]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            Pusat Laporan Keuangan
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Seluruh tiga petugas memiliki akses penuh terhadap 17 laporan keuangan resmi pondok, lengkap dengan grafik analisis &amp; rincian per kategori.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
          >
            <Printer className="w-4 h-4" />
            Cetak Halaman
          </button>
          <button
            type="button"
            onClick={() => void exportToExcel(config)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            Unduh Excel (.xlsx)
          </button>
          <button
            type="button"
            onClick={() => exportToPdf(config)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg ${palette.primaryButton}`}
          >
            <FileText className="w-4 h-4" />
            Unduh PDF Resmi
          </button>
        </div>
      </div>

      <SimulationBanner
        active={simActive}
        onToggle={() => setSimActive((v) => !v)}
        moduleName="Pusat Laporan Keuangan"
        description={
          simActive
            ? 'Menampilkan simulasi 17 laporan keuangan beserta grafik arus kas, rincian kategori, dan setoran kepada pimpinan.'
            : 'Aktifkan mode simulasi untuk mencoba seluruh jenis laporan, filter periode, grafik analitik, dan ekspor contoh.'
        }
      />

      {/* Report Controls */}
      <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3 no-print">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div className="md:col-span-2">
            <label htmlFor="lap-jenis" className="block text-xs font-medium text-slate-500 mb-1">
              Jenis Laporan ({availableReports.length} Tersedia)
            </label>
            <select
              id="lap-jenis"
              value={effectiveReportType}
              onChange={(e) => setReportType(e.target.value as ReportTypeId)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            >
              {availableReports.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="lap-tahun" className="block text-xs font-medium text-slate-500 mb-1">
              Tahun
            </label>
            <select
              id="lap-tahun"
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              disabled={Boolean(dateFrom || dateTo)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 disabled:opacity-50"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="lap-bulan" className="block text-xs font-medium text-slate-500 mb-1">
              Bulan (Untuk Laporan Bulanan)
            </label>
            <select
              id="lap-bulan"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              disabled={Boolean(dateFrom || dateTo)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 disabled:opacity-50"
            >
              {BULAN_INDONESIA.map((name, idx) => (
                <option key={name} value={String(idx + 1).padStart(2, '0')}>
                  {name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Advanced Filters: Date Range, Category, Officer */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <div>
            <label htmlFor="lap-date-from" className="flex items-center gap-1 text-xs font-medium text-slate-500 mb-1">
              <Filter className="w-3 h-3" />
              Dari Tanggal (Opsional)
            </label>
            <input
              id="lap-date-from"
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>

          <div>
            <label htmlFor="lap-date-to" className="block text-xs font-medium text-slate-500 mb-1">
              Sampai Tanggal (Opsional)
            </label>
            <input
              id="lap-date-to"
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>

          <div>
            <label htmlFor="lap-kategori" className="block text-xs font-medium text-slate-500 mb-1">
              Filter Kategori Dana
            </label>
            <select
              id="lap-kategori"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            >
              <option value="ALL">Semua Kategori</option>
              {categoryOptions.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="lap-petugas" className="block text-xs font-medium text-slate-500 mb-1">
              Filter Petugas
            </label>
            <select
              id="lap-petugas"
              value={petugasFilter}
              onChange={(e) => setPetugasFilter(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            >
              <option value="ALL">Semua Petugas</option>
              {petugasOptions.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>

          <div>
            <button
              type="button"
              onClick={resetFilters}
              disabled={!hasCustomFilters}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Filter
            </button>
          </div>
        </div>
      </div>

      {/* Printable Official Preview Sheet */}
      <div className="p-4 sm:p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-6">
        {/* Kop Surat */}
        <div className="flex items-center gap-4 pb-5 border-b-2 border-emerald-800 dark:border-emerald-600">
          <PesantrenCrest
            className="w-12 h-12 shrink-0"
            logoDataUrl={data.settings.logoDataUrl}
            alt={data.settings.namaPondok}
          />
          <div>
            <h2 className="text-lg font-bold uppercase tracking-wide text-slate-900 dark:text-slate-100">
              {data.settings.namaPondok}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">{data.settings.alamatPondok}</p>
          </div>
        </div>

        <div>
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
            {config.judulLaporan}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Periode: {config.periodeLabel} · Tanggal Pembuatan: {formatTanggalId(new Date().toISOString().slice(0, 10))} · Disusun oleh: {config.petugasPenyusun}
          </p>
        </div>

        {config.ringkasan && config.ringkasan.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 p-4 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
            {config.ringkasan.map((item) => (
              <div key={item.label}>
                <p className="text-xs text-slate-500 dark:text-slate-400">{item.label}</p>
                <p className="mt-0.5 text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {item.value}
                </p>
              </div>
            ))}
          </div>
        )}

        {/* Visualisasi Grafik & Rincian Detail Keuangan */}
        <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                Visualisasi Grafik &amp; Rincian Analitik Keuangan
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Ringkasan arus kas tahun {selectedYear}, perbandingan posisi Kas vs Bank, serta rincian per kategori &amp; metode transaksi
              </p>
            </div>
            <div className="flex flex-wrap gap-2 text-[11px] font-mono tabular-nums">
              <span className="px-2.5 py-1 rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                Masuk Tunai: {formatRupiah(reportVisuals.tunaiIn)} · Transfer: {formatRupiah(reportVisuals.transferIn)}
              </span>
              <span className="px-2.5 py-1 rounded-md bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                Keluar Kas: {formatRupiah(reportVisuals.kasOut)} · Bank: {formatRupiah(reportVisuals.bankOut)}
              </span>
              <span className="px-2.5 py-1 rounded-md bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                Setor Pimpinan (Kas/Bank): {formatRupiah(reportVisuals.setorKas)} / {formatRupiah(reportVisuals.setorBank)}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            <div className="xl:col-span-7 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40">
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 mb-2 inline-flex items-center gap-1.5">
                <BarChart3 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                Grafik Arus Kas Bulanan Tahun {selectedYear}
              </p>
              <MonthlyCashflowChart data={reportVisuals.monthlySeries} />
            </div>
            <div className="xl:col-span-5">
              <LaporanAccountComparisonChart
                penerimaan={reportVisuals.bal.totalPenerimaan}
                pengeluaran={reportVisuals.bal.totalPengeluaran}
                setoranPimpinan={reportVisuals.bal.totalSetoran}
                saldoKas={reportVisuals.bal.saldoKas}
                saldoBank={reportVisuals.bal.saldoBank}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <LaporanCategoryBarChart
              title="Rincian Penerimaan per Kategori (Periode/Filter)"
              items={reportVisuals.penerimaanCats}
              tone="emerald"
            />
            <LaporanCategoryBarChart
              title="Rincian Pengeluaran per Kategori (Periode/Filter)"
              items={reportVisuals.pengeluaranCats}
              tone="rose"
            />
          </div>
        </div>

        {config.rows.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Tidak ada data terverifikasi untuk laporan dan periode yang dipilih.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border border-slate-200 dark:border-slate-800">
              <thead>
                <tr className="bg-emerald-800 text-white text-left">
                  {config.columns.map((col) => (
                    <th key={col} className="px-2.5 py-2 font-medium border-r border-emerald-700 last:border-r-0">
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {config.rows.map((row, idx) => (
                  <tr key={idx} className="even:bg-slate-50/70 dark:even:bg-slate-950/40 align-top">
                    {row.map((cell, cIdx) => {
                      const val = String(cell);
                      const isNumeric = val.includes('Rp') || /^\d+$/.test(val);
                      const isSingleNumeric = isNumeric && !val.includes('/');
                      return (
                        <td
                          key={cIdx}
                          className={`px-2.5 py-2 border-r border-slate-200 dark:border-slate-800 last:border-r-0 ${
                            isNumeric ? 'font-mono tabular-nums' : ''
                          } ${isSingleNumeric ? 'whitespace-nowrap' : ''}`}
                        >
                          {val}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Signature Block */}
        <div className="pt-8 grid grid-cols-1 sm:grid-cols-2 gap-8 text-sm">
          <div>
            <p className="text-slate-600 dark:text-slate-400">Mengetahui,</p>
            <p className="font-medium">Pengasuh Pondok Pesantren</p>
            <div className="h-16" />
            <p className="font-semibold underline">{data.settings.namaPengasuh}</p>
          </div>
          <div className="sm:text-right">
            <p className="text-slate-600 dark:text-slate-400">
              {formatTanggalId(new Date().toISOString().slice(0, 10))}
            </p>
            <p className="font-medium">Petugas Penyusun Laporan</p>
            <div className="h-16" />
            <p className="font-semibold underline">{config.petugasPenyusun}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

