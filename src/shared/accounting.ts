import {
  PECAHAN_NOMINAL_RUPIAH,
  type ArrearsRecord,
  type ArrearsStatus,
  type BalanceSummary,
  type BukuBesarRow,
  type BukuKasBankRow,
  type BukuKasUmumRow,
  type DashboardPeriodPreset,
  type DepositRecord,
  type ExpenseRecord,
  type JurnalUmumRow,
  type LaporanKategoriRow,
  type LaporanPetugasRow,
  type PecahanNominalCounts,
  type ReceiptRecord,
  type ReconciliationRecord,
  type UserRole,
} from './types.ts';

export const BULAN_INDONESIA = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const;

export function formatRupiah(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  const prefix = safe < 0 ? '-Rp' : 'Rp';
  return `${prefix}${Math.abs(safe).toLocaleString('id-ID')}`;
}

export function parseRibuanInput(raw: string, allowNegative = false): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const isNeg = allowNegative && trimmed.startsWith('-');
  const digits = trimmed.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
  if (!digits) return isNeg ? '-' : '';
  return isNeg ? `-${digits}` : digits;
}

export function formatRibuanInput(value: string | number, allowNegative = false): string {
  const rawStr = typeof value === 'number' ? (Number.isFinite(value) ? String(Math.round(value)) : '') : value;
  const plain = parseRibuanInput(rawStr, allowNegative);
  if (!plain) return '';
  if (plain === '-') return '-';
  const isNeg = plain.startsWith('-');
  const digits = isNeg ? plain.slice(1) : plain;
  const formatted = digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return isNeg ? `-${formatted}` : formatted;
}

export function formatTanggalId(isoDate: string): string {
  if (!isoDate) return '-';
  const parts = isoDate.slice(0, 10).split('-');
  if (parts.length !== 3) return isoDate;
  const year = Number(parts[0]);
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  if (!year || monthIdx < 0 || monthIdx > 11 || !day) return isoDate;
  return `${day} ${BULAN_INDONESIA[monthIdx]} ${year}`;
}

export function getMonthKey(isoDate: string): string {
  return isoDate.slice(0, 7); // YYYY-MM
}

export function getPeriodeLabelFromDate(isoDate: string): string {
  const parts = isoDate.slice(0, 10).split('-');
  if (parts.length < 2) return isoDate;
  const year = parts[0];
  const monthIdx = Number(parts[1]) - 1;
  if (monthIdx < 0 || monthIdx > 11) return isoDate;
  return `${BULAN_INDONESIA[monthIdx]} ${year}`;
}

/**
 * Menghitung ringkasan saldo resmi dari transaksi yang SUDAH TERVERIFIKASI.
 * Aturan akuntansi wajib:
 * 1. Penerimaan menambah kas atau bank sesuai tujuanAkun.
 * 2. Pengeluaran mengurangi kas atau bank sesuai sumberDana.
 * 3. Setoran kepada Pimpinan mengurangi Kas Tunai (atau Rekening Bank bila sumberDana = 'BANK'),
 *    TIDAK menambah saldo Bank dan TIDAK menambah totalPenerimaan.
 * 4. Transaksi belum diverifikasi / ditolak / void tidak masuk perhitungan resmi.
 */
export function computeBalances(params: {
  receipts: ReceiptRecord[];
  expenses: ExpenseRecord[];
  deposits: DepositRecord[];
}): BalanceSummary {
  const verifiedReceipts = params.receipts.filter(
    (r) => !r.isVoided && r.statusVerifikasi === 'TERVERIFIKASI'
  );
  const verifiedExpenses = params.expenses.filter(
    (e) => !e.isVoided && e.statusPemeriksaan === 'TERVERIFIKASI'
  );
  const verifiedDeposits = params.deposits.filter(
    (d) => d.statusPemeriksaan === 'TERVERIFIKASI'
  );

  const pendingCount =
    params.receipts.filter((r) => !r.isVoided && r.statusVerifikasi === 'MENUNGGU_VERIFIKASI').length +
    params.expenses.filter((e) => !e.isVoided && e.statusPemeriksaan === 'MENUNGGU_VERIFIKASI').length +
    params.deposits.filter((d) => d.statusPemeriksaan === 'MENUNGGU_VERIFIKASI').length;

  let totalPenerimaan = 0;
  let kasMasuk = 0;
  let bankMasuk = 0;

  for (const r of verifiedReceipts) {
    totalPenerimaan += r.nominal;
    if (r.tujuanAkun === 'KAS') {
      kasMasuk += r.nominal;
    } else {
      bankMasuk += r.nominal;
    }
  }

  let totalPengeluaran = 0;
  let kasKeluar = 0;
  let bankKeluar = 0;

  for (const e of verifiedExpenses) {
    totalPengeluaran += e.nominal;
    if (e.sumberDana === 'KAS') {
      kasKeluar += e.nominal;
    } else {
      bankKeluar += e.nominal;
    }
  }

  let totalSetoran = 0;
  let setoranDariKas = 0;
  let setoranDariBank = 0;
  for (const d of verifiedDeposits) {
    totalSetoran += d.nominal;
    if (d.sumberDana === 'BANK') {
      setoranDariBank += d.nominal;
    } else {
      setoranDariKas += d.nominal;
    }
  }

  const saldoKas = kasMasuk - kasKeluar - setoranDariKas;
  const saldoBank = bankMasuk - bankKeluar - setoranDariBank;
  const totalSaldo = saldoKas + saldoBank;

  return {
    totalPenerimaan,
    totalPengeluaran,
    totalSetoran,
    saldoKas,
    saldoBank,
    totalSaldo,
    jumlahPenerimaanVerified: verifiedReceipts.length,
    jumlahPengeluaranVerified: verifiedExpenses.length,
    jumlahBelumVerifikasi: pendingCount,
  };
}

/**
 * Buku Kas Umum kronologis.
 * Saldo akhir = Saldo sebelumnya + Penerimaan - Pengeluaran/Setor Pimpinan.
 * Setoran kepada Pimpinan mengurangi saldoKasBerjalan (atau saldoBankBerjalan jika dari Bank)
 * sehingga saldoBerjalan = saldoKasBerjalan + saldoBankBerjalan selalu sinkron 100%.
 */
export function computeBukuKasUmum(params: {
  receipts: ReceiptRecord[];
  expenses: ExpenseRecord[];
  deposits: DepositRecord[];
}): BukuKasUmumRow[] {
  type RawEntry = {
    tanggal: string;
    sortTime: string;
    nomorTransaksi: string;
    jenisSumber: 'PENERIMAAN' | 'PENGELUARAN' | 'SETORAN';
    keterangan: string;
    akunLabel: string;
    penerimaan: number;
    pengeluaran: number;
    deltaKas: number;
    deltaBank: number;
  };

  const entries: RawEntry[] = [];

  for (const r of params.receipts) {
    if (r.isVoided || r.statusVerifikasi !== 'TERVERIFIKASI') continue;
    entries.push({
      tanggal: r.tanggal,
      sortTime: r.createdAt || r.tanggal,
      nomorTransaksi: r.nomorTransaksi,
      jenisSumber: 'PENERIMAAN',
      keterangan: `${r.jenisPenerimaan} — ${r.namaPembayar} (${r.periodePembayaran})`,
      akunLabel: r.tujuanAkun === 'KAS' ? 'Kas Tunai' : 'Rekening Bank',
      penerimaan: r.nominal,
      pengeluaran: 0,
      deltaKas: r.tujuanAkun === 'KAS' ? r.nominal : 0,
      deltaBank: r.tujuanAkun === 'BANK' ? r.nominal : 0,
    });
  }

  for (const e of params.expenses) {
    if (e.isVoided || e.statusPemeriksaan !== 'TERVERIFIKASI') continue;
    entries.push({
      tanggal: e.tanggal,
      sortTime: e.createdAt || e.tanggal,
      nomorTransaksi: e.nomorTransaksi,
      jenisSumber: 'PENGELUARAN',
      keterangan: `${e.kategori} — ${e.uraian} (Penerima: ${e.penerimaDana})`,
      akunLabel: e.sumberDana === 'KAS' ? 'Kas Tunai' : 'Rekening Bank',
      penerimaan: 0,
      pengeluaran: e.nominal,
      deltaKas: e.sumberDana === 'KAS' ? -e.nominal : 0,
      deltaBank: e.sumberDana === 'BANK' ? -e.nominal : 0,
    });
  }

  for (const d of params.deposits) {
    if (d.statusPemeriksaan !== 'TERVERIFIKASI') continue;
    const fromBank = d.sumberDana === 'BANK';
    entries.push({
      tanggal: d.tanggal,
      sortTime: d.createdAt || d.tanggal,
      nomorTransaksi: d.nomorSetoran,
      jenisSumber: 'SETORAN',
      keterangan: `Setoran kepada Pimpinan (${d.rekeningTujuan})${d.keterangan ? ` — ${d.keterangan}` : ''}`,
      akunLabel: fromBank ? 'Bank -> Pimpinan' : 'Kas -> Pimpinan',
      penerimaan: 0,
      pengeluaran: d.nominal,
      deltaKas: fromBank ? 0 : -d.nominal,
      deltaBank: fromBank ? -d.nominal : 0,
    });
  }

  entries.sort((a, b) => {
    if (a.tanggal !== b.tanggal) return a.tanggal.localeCompare(b.tanggal);
    if (a.sortTime !== b.sortTime) return a.sortTime.localeCompare(b.sortTime);
    return a.nomorTransaksi.localeCompare(b.nomorTransaksi);
  });

  let saldoBerjalan = 0;
  let saldoKasBerjalan = 0;
  let saldoBankBerjalan = 0;

  return entries.map((entry) => {
    saldoBerjalan = saldoBerjalan + entry.penerimaan - entry.pengeluaran;
    saldoKasBerjalan += entry.deltaKas;
    saldoBankBerjalan += entry.deltaBank;
    return {
      tanggal: entry.tanggal,
      nomorTransaksi: entry.nomorTransaksi,
      jenisSumber: entry.jenisSumber,
      keterangan: entry.keterangan,
      akunLabel: entry.akunLabel,
      penerimaan: entry.penerimaan,
      pengeluaran: entry.pengeluaran,
      saldoBerjalan,
      saldoKasBerjalan,
      saldoBankBerjalan,
    };
  });
}

/**
 * Buku Kas Bank kronologis.
 * Mencatat penerimaan tujuan BANK, pengeluaran sumber BANK, serta setoran kepada Pimpinan
 * apabila sumber dananya berasal dari Rekening Bank. Setoran Kas Tunai ke Pimpinan tidak masuk Bank.
 */
export function computeBukuKasBank(params: {
  receipts: ReceiptRecord[];
  expenses: ExpenseRecord[];
  deposits: DepositRecord[];
}): BukuKasBankRow[] {
  type RawBankEntry = {
    tanggal: string;
    sortTime: string;
    nomorTransaksi: string;
    jenisSumber: 'PENERIMAAN_BANK' | 'PENGELUARAN_BANK' | 'SETORAN_PIMPINAN_BANK';
    keterangan: string;
    danaMasuk: number;
    danaKeluar: number;
    buktiNama: string | null;
  };

  const entries: RawBankEntry[] = [];

  for (const r of params.receipts) {
    if (r.isVoided || r.statusVerifikasi !== 'TERVERIFIKASI' || r.tujuanAkun !== 'BANK') continue;
    entries.push({
      tanggal: r.tanggal,
      sortTime: r.createdAt || r.tanggal,
      nomorTransaksi: r.nomorTransaksi,
      jenisSumber: 'PENERIMAAN_BANK',
      keterangan: `${r.jenisPenerimaan} — ${r.namaPembayar} (${r.periodePembayaran})`,
      danaMasuk: r.nominal,
      danaKeluar: 0,
      buktiNama: r.buktiNama,
    });
  }

  for (const d of params.deposits) {
    if (d.statusPemeriksaan !== 'TERVERIFIKASI' || d.sumberDana !== 'BANK') continue;
    entries.push({
      tanggal: d.tanggal,
      sortTime: d.createdAt || d.tanggal,
      nomorTransaksi: d.nomorSetoran,
      jenisSumber: 'SETORAN_PIMPINAN_BANK',
      keterangan: `Setoran Bank kepada Pimpinan: ${d.rekeningTujuan} (${d.petugasPenyetor})`,
      danaMasuk: 0,
      danaKeluar: d.nominal,
      buktiNama: d.buktiNama,
    });
  }

  for (const e of params.expenses) {
    if (e.isVoided || e.statusPemeriksaan !== 'TERVERIFIKASI' || e.sumberDana !== 'BANK') continue;
    entries.push({
      tanggal: e.tanggal,
      sortTime: e.createdAt || e.tanggal,
      nomorTransaksi: e.nomorTransaksi,
      jenisSumber: 'PENGELUARAN_BANK',
      keterangan: `${e.kategori} — ${e.uraian} (Penerima: ${e.penerimaDana})`,
      danaMasuk: 0,
      danaKeluar: e.nominal,
      buktiNama: e.buktiNama,
    });
  }

  entries.sort((a, b) => {
    if (a.tanggal !== b.tanggal) return a.tanggal.localeCompare(b.tanggal);
    if (a.sortTime !== b.sortTime) return a.sortTime.localeCompare(b.sortTime);
    return a.nomorTransaksi.localeCompare(b.nomorTransaksi);
  });

  let saldoBank = 0;
  return entries.map((entry) => {
    saldoBank = saldoBank + entry.danaMasuk - entry.danaKeluar;
    return {
      tanggal: entry.tanggal,
      nomorTransaksi: entry.nomorTransaksi,
      jenisSumber: entry.jenisSumber,
      keterangan: entry.keterangan,
      danaMasuk: entry.danaMasuk,
      danaKeluar: entry.danaKeluar,
      saldoBank,
      buktiNama: entry.buktiNama,
    };
  });
}

export function computeArrearsStatus(
  nominalKewajiban: number,
  nominalDibayar: number
): { sisaTunggakan: number; statusPembayaran: ArrearsStatus } {
  const kewajiban = Math.max(0, Math.round(nominalKewajiban));
  const dibayar = Math.max(0, Math.min(kewajiban, Math.round(nominalDibayar)));
  const sisaTunggakan = Math.max(0, kewajiban - dibayar);

  let statusPembayaran: ArrearsStatus = 'BELUM_LUNAS';
  if (kewajiban > 0 && sisaTunggakan === 0) {
    statusPembayaran = 'LUNAS';
  } else if (dibayar > 0 && sisaTunggakan > 0) {
    statusPembayaran = 'MENUNGGAK_SEBAGIAN';
  }

  return { sisaTunggakan, statusPembayaran };
}

export interface RekapInfakSummary {
  totalInfakMakan: number;
  totalInfakListrik: number;
  totalInfakLainnya: number;
  totalInfakDiterima: number;
  totalKewajibanTunggakan: number;
  totalTerbayarTunggakan: number;
  totalSisaTunggakan: number;
  perBulan: Array<{
    periode: string;
    makan: number;
    listrik: number;
    lainnya: number;
    total: number;
    jumlahTransaksi: number;
  }>;
  belumLunas: ArrearsRecord[];
}

/**
 * Rekap Infak berdasarkan transaksi terverifikasi tanpa menghitung transaksi yang sama dua kali
 * (deduplikasi berdasarkan nomorTransaksi).
 */
export function computeRekapInfak(params: {
  receipts: ReceiptRecord[];
  arrears: ArrearsRecord[];
}): RekapInfakSummary {
  const seenNumbers = new Set<string>();
  let totalInfakMakan = 0;
  let totalInfakListrik = 0;
  let totalInfakLainnya = 0;

  const perBulanMap = new Map<
    string,
    { periode: string; makan: number; listrik: number; lainnya: number; total: number; jumlahTransaksi: number }
  >();

  for (const r of params.receipts) {
    if (r.isVoided || r.statusVerifikasi !== 'TERVERIFIKASI') continue;
    if (seenNumbers.has(r.nomorTransaksi)) continue;
    seenNumbers.add(r.nomorTransaksi);

    const jenisLower = r.jenisPenerimaan.toLowerCase();
    const isInfak = jenisLower.includes('infak');
    if (!isInfak) continue;

    const periode = r.periodePembayaran || getPeriodeLabelFromDate(r.tanggal);
    const bucket = perBulanMap.get(periode) ?? {
      periode,
      makan: 0,
      listrik: 0,
      lainnya: 0,
      total: 0,
      jumlahTransaksi: 0,
    };

    if (jenisLower.includes('makan')) {
      totalInfakMakan += r.nominal;
      bucket.makan += r.nominal;
    } else if (jenisLower.includes('listrik')) {
      totalInfakListrik += r.nominal;
      bucket.listrik += r.nominal;
    } else {
      totalInfakLainnya += r.nominal;
      bucket.lainnya += r.nominal;
    }

    bucket.total += r.nominal;
    bucket.jumlahTransaksi += 1;
    perBulanMap.set(periode, bucket);
  }

  let totalKewajibanTunggakan = 0;
  let totalTerbayarTunggakan = 0;
  let totalSisaTunggakan = 0;
  const belumLunas: ArrearsRecord[] = [];

  for (const a of params.arrears) {
    totalKewajibanTunggakan += a.nominalKewajiban;
    totalTerbayarTunggakan += a.nominalDibayar;
    totalSisaTunggakan += a.sisaTunggakan;
    if (a.statusPembayaran !== 'LUNAS') {
      belumLunas.push(a);
    }
  }

  return {
    totalInfakMakan,
    totalInfakListrik,
    totalInfakLainnya,
    totalInfakDiterima: totalInfakMakan + totalInfakListrik + totalInfakLainnya,
    totalKewajibanTunggakan,
    totalTerbayarTunggakan,
    totalSisaTunggakan,
    perBulan: Array.from(perBulanMap.values()),
    belumLunas,
  };
}

export function computeTotalPecahanKas(counts: PecahanNominalCounts): number {
  let total = 0;
  for (const item of PECAHAN_NOMINAL_RUPIAH) {
    const qty = Math.max(0, Math.floor(Number(counts[item.key] || 0)));
    if (Number.isFinite(qty)) {
      total += qty * item.nominal;
    }
  }
  return total;
}

export function parsePecahanKas(raw: string | null | undefined): PecahanNominalCounts {
  const result: PecahanNominalCounts = {};
  for (const item of PECAHAN_NOMINAL_RUPIAH) {
    result[item.key] = 0;
  }
  if (!raw) return result;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return result;
    for (const item of PECAHAN_NOMINAL_RUPIAH) {
      const val = Math.max(0, Math.floor(Number(parsed[item.key] || 0)));
      result[item.key] = Number.isFinite(val) ? val : 0;
    }
  } catch {
    return result;
  }
  return result;
}

export function formatPecahanSummary(raw: string | null | undefined): string {
  const counts = parsePecahanKas(raw);
  const parts: string[] = [];
  for (const item of PECAHAN_NOMINAL_RUPIAH) {
    const qty = counts[item.key] || 0;
    if (qty > 0) {
      parts.push(`${item.label} × ${qty}`);
    }
  }
  return parts.length > 0 ? parts.join(', ') : '-';
}

export function computeRekonsiliasiSelisih(params: {
  saldoKasAplikasi: number;
  saldoKasFisik: number;
  saldoBankAplikasi: number;
  saldoBankMutasi: number;
}): { selisihKas: number; selisihBank: number } {
  return {
    selisihKas: Math.round(params.saldoKasFisik - params.saldoKasAplikasi),
    selisihBank: Math.round(params.saldoBankMutasi - params.saldoBankAplikasi),
  };
}

export function validateNominalAndDate(params: {
  nominal: number;
  tanggal: string;
  keterangan: string;
  requireReason?: string;
}): string | null {
  if (!Number.isFinite(params.nominal) || params.nominal <= 0) {
    return 'Nominal harus lebih besar dari Rp0.';
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(params.tanggal)) {
    return 'Format tanggal tidak valid (harus YYYY-MM-DD).';
  }
  const parsedDate = new Date(`${params.tanggal}T00:00:00Z`);
  if (Number.isNaN(parsedDate.getTime())) {
    return 'Tanggal transaksi tidak valid.';
  }
  if (!params.keterangan || params.keterangan.trim().length < 3) {
    return 'Keterangan / uraian wajib diisi minimal 3 karakter.';
  }
  if (params.requireReason !== undefined && params.requireReason.trim().length < 5) {
    return 'Alasan perubahan transaksi wajib diisi minimal 5 karakter.';
  }
  return null;
}

export function detectDuplicateReceipt(
  existing: ReceiptRecord[],
  candidate: {
    tanggal: string;
    namaPembayar: string;
    jenisPenerimaan: string;
    periodePembayaran: string;
    nominal: number;
  }
): ReceiptRecord | null {
  const normName = candidate.namaPembayar.trim().toLowerCase();
  const normPeriod = candidate.periodePembayaran.trim().toLowerCase();
  return (
    existing.find(
      (r) =>
        !r.isVoided &&
        r.statusVerifikasi !== 'DITOLAK' &&
        r.tanggal === candidate.tanggal &&
        r.namaPembayar.trim().toLowerCase() === normName &&
        r.jenisPenerimaan === candidate.jenisPenerimaan &&
        r.periodePembayaran.trim().toLowerCase() === normPeriod &&
        r.nominal === candidate.nominal
    ) ?? null
  );
}

/**
 * Aturan Pemeriksaan Transaksi Tiga Petugas:
 * Ketiga akun petugas aktif memiliki kewenangan penuh untuk mencatat, memeriksa,
 * dan mengesahkan transaksi sesuai kebutuhan operasional, dengan seluruh jejak
 * pemeriksa tercatat otomatis pada log aktivitas.
 */
export function canVerifyTransaction(params: {
  verifierRole: UserRole;
  verifierId: number;
  creatorId: number;
}): { allowed: boolean; reason?: string } {
  const validRoles: UserRole[] = ['PETUGAS_1', 'PETUGAS_2', 'PETUGAS_3'];
  if (!validRoles.includes(params.verifierRole) || !params.verifierId) {
    return {
      allowed: false,
      reason: 'Akun petugas tidak valid untuk melakukan pemeriksaan.',
    };
  }
  return { allowed: true };
}

export type ReportTypeId =
  | 'bulanan'
  | 'tahunan'
  | 'saldo-akhir'
  | 'saldo-kas'
  | 'penerimaan'
  | 'pengeluaran'
  | 'kas-umum'
  | 'setoran'
  | 'kas-bank'
  | 'tunggakan'
  | 'rekap-infak'
  | 'pemeriksaan'
  | 'rekonsiliasi'
  | 'laporan-kategori'
  | 'laporan-petugas'
  | 'jurnal-umum'
  | 'buku-besar';

const ALL_REPORT_TYPES: ReportTypeId[] = [
  'bulanan',
  'tahunan',
  'saldo-akhir',
  'saldo-kas',
  'penerimaan',
  'pengeluaran',
  'kas-umum',
  'setoran',
  'kas-bank',
  'tunggakan',
  'rekap-infak',
  'pemeriksaan',
  'rekonsiliasi',
  'laporan-kategori',
  'laporan-petugas',
  'jurnal-umum',
  'buku-besar',
];

export function getAllowedReportTypes(role: UserRole): ReportTypeId[] {
  const validRoles: UserRole[] = ['PETUGAS_1', 'PETUGAS_2', 'PETUGAS_3'];
  if (!validRoles.includes(role)) return [];
  return [...ALL_REPORT_TYPES];
}

export function getDashboardDateRange(
  preset: DashboardPeriodPreset,
  nowDateStr: string,
  customFrom?: string,
  customTo?: string
): { dateFrom: string; dateTo: string; label: string } {
  const baseStr = /^\d{4}-\d{2}-\d{2}$/.test(nowDateStr)
    ? nowDateStr
    : new Date().toISOString().slice(0, 10);
  const [y, m, d] = baseStr.split('-').map(Number);
  const pad = (n: number) => String(n).padStart(2, '0');

  if (preset === 'today') {
    return {
      dateFrom: baseStr,
      dateTo: baseStr,
      label: `Hari Ini (${formatTanggalId(baseStr)})`,
    };
  }

  if (preset === 'week') {
    const dt = new Date(Date.UTC(y, m - 1, d));
    const dayOfWeek = dt.getUTCDay(); // 0=Sun..6=Sat
    const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const start = new Date(dt);
    start.setUTCDate(dt.getUTCDate() + mondayOffset);
    const end = new Date(start);
    end.setUTCDate(start.getUTCDate() + 6);
    const dateFrom = `${start.getUTCFullYear()}-${pad(start.getUTCMonth() + 1)}-${pad(start.getUTCDate())}`;
    const dateTo = `${end.getUTCFullYear()}-${pad(end.getUTCMonth() + 1)}-${pad(end.getUTCDate())}`;
    return {
      dateFrom,
      dateTo,
      label: `Minggu Ini (${formatTanggalId(dateFrom)} - ${formatTanggalId(dateTo)})`,
    };
  }

  if (preset === 'month') {
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const dateFrom = `${y}-${pad(m)}-01`;
    const dateTo = `${y}-${pad(m)}-${pad(lastDay)}`;
    return {
      dateFrom,
      dateTo,
      label: `Bulan ${BULAN_INDONESIA[m - 1]} ${y}`,
    };
  }

  if (preset === 'year') {
    return {
      dateFrom: `${y}-01-01`,
      dateTo: `${y}-12-31`,
      label: `Tahun ${y}`,
    };
  }

  const from = customFrom && /^\d{4}-\d{2}-\d{2}$/.test(customFrom) ? customFrom : `${y}-${pad(m)}-01`;
  const to = customTo && /^\d{4}-\d{2}-\d{2}$/.test(customTo) ? customTo : baseStr;
  const safeFrom = from <= to ? from : to;
  const safeTo = from <= to ? to : from;
  return {
    dateFrom: safeFrom,
    dateTo: safeTo,
    label: `${formatTanggalId(safeFrom)} - ${formatTanggalId(safeTo)}`,
  };
}

export function filterByDateRange<T>(
  items: T[],
  getDate: (item: T) => string,
  dateFrom: string,
  dateTo: string
): T[] {
  return items.filter((item) => {
    const tgl = getDate(item).slice(0, 10);
    if (dateFrom && tgl < dateFrom) return false;
    if (dateTo && tgl > dateTo) return false;
    return true;
  });
}

export function canDeleteCategory(usageCount: number): boolean {
  return Number.isFinite(usageCount) && usageCount === 0;
}

export function computeJurnalUmum(params: {
  receipts: ReceiptRecord[];
  expenses: ExpenseRecord[];
  deposits: DepositRecord[];
}): JurnalUmumRow[] {
  type RawJournal = JurnalUmumRow & { sortTime: string };
  const rows: RawJournal[] = [];

  for (const r of params.receipts) {
    if (r.isVoided || r.statusVerifikasi !== 'TERVERIFIKASI') continue;
    rows.push({
      tanggal: r.tanggal,
      sortTime: r.createdAt || r.tanggal,
      nomorBukti: r.nomorTransaksi,
      sumberTransaksi: 'PENERIMAAN',
      keterangan: `${r.jenisPenerimaan} — ${r.namaPembayar} (${r.periodePembayaran})`,
      akunDebit: r.tujuanAkun === 'KAS' ? '1-101 Kas Tunai' : '1-102 Rekening Bank',
      akunKredit: `4-101 Pendapatan (${r.jenisPenerimaan})`,
      debit: r.nominal,
      kredit: r.nominal,
      petugas: r.petugasNama,
    });
  }

  for (const e of params.expenses) {
    if (e.isVoided || e.statusPemeriksaan !== 'TERVERIFIKASI') continue;
    rows.push({
      tanggal: e.tanggal,
      sortTime: e.createdAt || e.tanggal,
      nomorBukti: e.nomorTransaksi,
      sumberTransaksi: 'PENGELUARAN',
      keterangan: `${e.kategori} — ${e.uraian} (Penerima: ${e.penerimaDana})`,
      akunDebit: `5-101 Beban (${e.kategori})`,
      akunKredit: e.sumberDana === 'KAS' ? '1-101 Kas Tunai' : '1-102 Rekening Bank',
      debit: e.nominal,
      kredit: e.nominal,
      petugas: e.petugasNama,
    });
  }

  for (const d of params.deposits) {
    if (d.statusPemeriksaan !== 'TERVERIFIKASI') continue;
    const fromBank = d.sumberDana === 'BANK';
    rows.push({
      tanggal: d.tanggal,
      sortTime: d.createdAt || d.tanggal,
      nomorBukti: d.nomorSetoran,
      sumberTransaksi: 'SETORAN',
      keterangan: `Setoran kepada Pimpinan (${d.rekeningTujuan})`,
      akunDebit: '3-101 Setoran kepada Pimpinan',
      akunKredit: fromBank ? '1-102 Rekening Bank' : '1-101 Kas Tunai',
      debit: d.nominal,
      kredit: d.nominal,
      petugas: d.petugasPenyetor,
    });
  }

  rows.sort((a, b) => {
    if (a.tanggal !== b.tanggal) return a.tanggal.localeCompare(b.tanggal);
    if (a.sortTime !== b.sortTime) return a.sortTime.localeCompare(b.sortTime);
    return a.nomorBukti.localeCompare(b.nomorBukti);
  });

  return rows.map(({ sortTime: _sortTime, ...rest }) => rest);
}

export function computeBukuBesar(params: {
  receipts: ReceiptRecord[];
  expenses: ExpenseRecord[];
  deposits: DepositRecord[];
}): BukuBesarRow[] {
  const jurnal = computeJurnalUmum(params);
  type AccountMeta = { kodeAkun: string; namaAkun: string; normalSide: 'DEBIT' | 'KREDIT' };

  const accounts: AccountMeta[] = [
    { kodeAkun: '1-101', namaAkun: 'Kas Tunai Pondok', normalSide: 'DEBIT' },
    { kodeAkun: '1-102', namaAkun: 'Rekening Bank Pondok', normalSide: 'DEBIT' },
    { kodeAkun: '3-101', namaAkun: 'Penyerahan / Setoran kepada Pimpinan', normalSide: 'DEBIT' },
    { kodeAkun: '4-101', namaAkun: 'Pendapatan & Infak', normalSide: 'KREDIT' },
    { kodeAkun: '5-101', namaAkun: 'Beban & Pengeluaran Operasional', normalSide: 'DEBIT' },
  ];

  const ledgerRows: BukuBesarRow[] = [];

  for (const acc of accounts) {
    let running = 0;
    for (const j of jurnal) {
      const isDebit = j.akunDebit.startsWith(acc.kodeAkun);
      const isKredit = j.akunKredit.startsWith(acc.kodeAkun);
      if (!isDebit && !isKredit) continue;

      const debit = isDebit ? j.debit : 0;
      const kredit = isKredit ? j.kredit : 0;
      running += acc.normalSide === 'DEBIT' ? debit - kredit : kredit - debit;

      ledgerRows.push({
        kodeAkun: acc.kodeAkun,
        namaAkun: acc.namaAkun,
        tanggal: j.tanggal,
        nomorBukti: j.nomorBukti,
        keterangan: j.keterangan,
        debit,
        kredit,
        saldoAkun: running,
      });
    }
  }

  return ledgerRows;
}

export function computeLaporanKategori(params: {
  receipts: ReceiptRecord[];
  expenses: ExpenseRecord[];
}): LaporanKategoriRow[] {
  const verifiedReceipts = params.receipts.filter(
    (r) => !r.isVoided && r.statusVerifikasi === 'TERVERIFIKASI'
  );
  const verifiedExpenses = params.expenses.filter(
    (e) => !e.isVoided && e.statusPemeriksaan === 'TERVERIFIKASI'
  );

  const totalPenerimaan = verifiedReceipts.reduce((s, r) => s + r.nominal, 0);
  const totalPengeluaran = verifiedExpenses.reduce((s, e) => s + e.nominal, 0);

  const recMap = new Map<string, { count: number; total: number }>();
  for (const r of verifiedReceipts) {
    const cur = recMap.get(r.jenisPenerimaan) || { count: 0, total: 0 };
    cur.count += 1;
    cur.total += r.nominal;
    recMap.set(r.jenisPenerimaan, cur);
  }

  const expMap = new Map<string, { count: number; total: number }>();
  for (const e of verifiedExpenses) {
    const cur = expMap.get(e.kategori) || { count: 0, total: 0 };
    cur.count += 1;
    cur.total += e.nominal;
    expMap.set(e.kategori, cur);
  }

  const rows: LaporanKategoriRow[] = [];
  for (const [kategori, info] of recMap.entries()) {
    rows.push({
      jenis: 'PENERIMAAN',
      kategori,
      jumlahTransaksi: info.count,
      totalNominal: info.total,
      persentase: totalPenerimaan > 0 ? Number(((info.total / totalPenerimaan) * 100).toFixed(1)) : 0,
    });
  }
  for (const [kategori, info] of expMap.entries()) {
    rows.push({
      jenis: 'PENGELUARAN',
      kategori,
      jumlahTransaksi: info.count,
      totalNominal: info.total,
      persentase: totalPengeluaran > 0 ? Number(((info.total / totalPengeluaran) * 100).toFixed(1)) : 0,
    });
  }

  return rows.sort((a, b) => {
    if (a.jenis !== b.jenis) return a.jenis.localeCompare(b.jenis);
    return b.totalNominal - a.totalNominal;
  });
}

export function computeLaporanPetugas(params: {
  receipts: ReceiptRecord[];
  expenses: ExpenseRecord[];
  deposits: DepositRecord[];
}): LaporanPetugasRow[] {
  const map = new Map<string, LaporanPetugasRow>();

  function getOrCreate(name: string): LaporanPetugasRow {
    const key = name.trim() || 'Petugas Tidak Tercatat';
    let row = map.get(key);
    if (!row) {
      row = {
        petugasNama: key,
        penerimaanTerverifikasiCount: 0,
        penerimaanTerverifikasiTotal: 0,
        penerimaanPendingCount: 0,
        pengeluaranTerverifikasiCount: 0,
        pengeluaranTerverifikasiTotal: 0,
        setoranTerverifikasiCount: 0,
        setoranTerverifikasiTotal: 0,
      };
      map.set(key, row);
    }
    return row;
  }

  for (const r of params.receipts) {
    if (r.isVoided) continue;
    const row = getOrCreate(r.petugasNama);
    if (r.statusVerifikasi === 'TERVERIFIKASI') {
      row.penerimaanTerverifikasiCount += 1;
      row.penerimaanTerverifikasiTotal += r.nominal;
    } else if (r.statusVerifikasi === 'MENUNGGU_VERIFIKASI') {
      row.penerimaanPendingCount += 1;
    }
  }

  for (const e of params.expenses) {
    if (e.isVoided || e.statusPemeriksaan !== 'TERVERIFIKASI') continue;
    const row = getOrCreate(e.petugasNama);
    row.pengeluaranTerverifikasiCount += 1;
    row.pengeluaranTerverifikasiTotal += e.nominal;
  }

  for (const d of params.deposits) {
    if (d.statusPemeriksaan !== 'TERVERIFIKASI') continue;
    const row = getOrCreate(d.petugasPenyetor);
    row.setoranTerverifikasiCount += 1;
    row.setoranTerverifikasiTotal += d.nominal;
  }

  return Array.from(map.values()).sort((a, b) => a.petugasNama.localeCompare(b.petugasNama));
}

export function isArrearLockedByPayment(arrear: Pick<ArrearsRecord, 'nominalDibayar'>): boolean {
  return Number(arrear.nominalDibayar || 0) > 0;
}

export type AuditFindingCategory =
  | 'NO_PROOF'
  | 'LARGE_AMOUNT'
  | 'UNRESOLVED_RECON'
  | 'ACTIVE_ARREAR'
  | 'UNLOCKED_RECORD'
  | 'POTENTIAL_DUPLICATE';

export type AuditFindingSeverity = 'HIGH' | 'MEDIUM' | 'INFO';

export interface AuditFindingItem {
  id: string;
  category: AuditFindingCategory;
  severity: AuditFindingSeverity;
  entityType: 'RECEIPT' | 'EXPENSE' | 'DEPOSIT' | 'ARREAR' | 'RECONCILIATION';
  entityId: number;
  referenceNumber: string;
  tanggal: string;
  title: string;
  detail: string;
  nominal: number;
  targetTab: 'penerimaan' | 'pengeluaran' | 'setoran' | 'tunggakan' | 'rekonsiliasi';
}

export interface AuditScanSummary {
  findings: AuditFindingItem[];
  counts: Record<AuditFindingCategory, number>;
  highCount: number;
  mediumCount: number;
  infoCount: number;
  unlockedTotalCount: number;
}

export function scanAuditFindings(params: {
  receipts: ReceiptRecord[];
  expenses: ExpenseRecord[];
  deposits: DepositRecord[];
  arrears: ArrearsRecord[];
  reconciliations: ReconciliationRecord[];
  largeThreshold?: number;
}): AuditScanSummary {
  const largeThreshold = params.largeThreshold ?? 2_000_000;
  const findings: AuditFindingItem[] = [];
  const counts: Record<AuditFindingCategory, number> = {
    NO_PROOF: 0,
    LARGE_AMOUNT: 0,
    UNRESOLVED_RECON: 0,
    ACTIVE_ARREAR: 0,
    UNLOCKED_RECORD: 0,
    POTENTIAL_DUPLICATE: 0,
  };

  const activeReceipts = params.receipts.filter((r) => !r.isVoided && r.statusVerifikasi !== 'DITOLAK');
  const activeExpenses = params.expenses.filter((e) => !e.isVoided && e.statusPemeriksaan !== 'DITOLAK');
  const activeDeposits = params.deposits.filter((d) => d.statusPemeriksaan !== 'DITOLAK');

  // 1. Pemindai potensi duplikasi penerimaan (tanggal + pembayar + nominal sama)
  const dupBuckets = new Map<string, ReceiptRecord[]>();
  for (const r of activeReceipts) {
    const key = `${r.tanggal}::${r.namaPembayar.trim().toLowerCase()}::${r.nominal}`;
    const arr = dupBuckets.get(key) || [];
    arr.push(r);
    dupBuckets.set(key, arr);
  }
  for (const group of dupBuckets.values()) {
    if (group.length > 1) {
      counts.POTENTIAL_DUPLICATE += 1;
      const first = group[0];
      findings.push({
        id: `dup-${first.id}`,
        category: 'POTENTIAL_DUPLICATE',
        severity: 'HIGH',
        entityType: 'RECEIPT',
        entityId: first.id,
        referenceNumber: group.map((g) => g.nomorTransaksi).join(', '),
        tanggal: first.tanggal,
        title: `Indikasi Penerimaan Ganda (${group.length}x)`,
        detail: `${first.namaPembayar} pada ${formatTanggalId(first.tanggal)} nominal ${formatRupiah(first.nominal)}.`,
        nominal: first.nominal * group.length,
        targetTab: 'penerimaan',
      });
    }
  }

  // 2. Rekonsiliasi dengan selisih belum selesai
  for (const rec of params.reconciliations) {
    if (rec.statusPenyelesaian !== 'SELESAI') {
      counts.UNRESOLVED_RECON += 1;
      findings.push({
        id: `recon-${rec.id}`,
        category: 'UNRESOLVED_RECON',
        severity: 'HIGH',
        entityType: 'RECONCILIATION',
        entityId: rec.id,
        referenceNumber: rec.nomorRekonsiliasi,
        tanggal: rec.tanggal,
        title: `Rekonsiliasi Belum Selesai (${rec.statusPenyelesaian.replace('_', ' ')})`,
        detail: `Selisih Kas ${formatRupiah(rec.selisihKas)}, Selisih Bank ${formatRupiah(rec.selisihBank)}. ${rec.penyebabSelisih || ''}`.trim(),
        nominal: Math.abs(rec.selisihKas) + Math.abs(rec.selisihBank),
        targetTab: 'rekonsiliasi',
      });
    }
  }

  // 3. Lampiran bukti kosong
  for (const r of activeReceipts) {
    if (!r.buktiNama && !r.buktiDataUrl) {
      counts.NO_PROOF += 1;
      findings.push({
        id: `noproof-r-${r.id}`,
        category: 'NO_PROOF',
        severity: 'MEDIUM',
        entityType: 'RECEIPT',
        entityId: r.id,
        referenceNumber: r.nomorTransaksi,
        tanggal: r.tanggal,
        title: 'Penerimaan Tanpa Bukti Lampiran',
        detail: `${r.jenisPenerimaan} — ${r.namaPembayar} (${formatRupiah(r.nominal)})`,
        nominal: r.nominal,
        targetTab: 'penerimaan',
      });
    }
    if (r.nominal >= largeThreshold) {
      counts.LARGE_AMOUNT += 1;
      findings.push({
        id: `large-r-${r.id}`,
        category: 'LARGE_AMOUNT',
        severity: 'INFO',
        entityType: 'RECEIPT',
        entityId: r.id,
        referenceNumber: r.nomorTransaksi,
        tanggal: r.tanggal,
        title: `Penerimaan Nilai Besar (>= ${formatRupiah(largeThreshold)})`,
        detail: `${r.jenisPenerimaan} — ${r.namaPembayar} (${formatRupiah(r.nominal)})`,
        nominal: r.nominal,
        targetTab: 'penerimaan',
      });
    }
    if (!r.isLocked) {
      counts.UNLOCKED_RECORD += 1;
      findings.push({
        id: `unlock-r-${r.id}`,
        category: 'UNLOCKED_RECORD',
        severity: 'MEDIUM',
        entityType: 'RECEIPT',
        entityId: r.id,
        referenceNumber: r.nomorTransaksi,
        tanggal: r.tanggal,
        title: 'Penerimaan Belum Dikunci Permanen',
        detail: `${r.namaPembayar} — ${r.jenisPenerimaan} (${formatRupiah(r.nominal)}) masih dapat diubah/dihapus sebelum dikunci.`,
        nominal: r.nominal,
        targetTab: 'penerimaan',
      });
    }
  }

  for (const e of activeExpenses) {
    if (!e.buktiNama && !e.buktiDataUrl) {
      counts.NO_PROOF += 1;
      findings.push({
        id: `noproof-e-${e.id}`,
        category: 'NO_PROOF',
        severity: 'MEDIUM',
        entityType: 'EXPENSE',
        entityId: e.id,
        referenceNumber: e.nomorTransaksi,
        tanggal: e.tanggal,
        title: 'Pengeluaran Tanpa Nota / Bukti',
        detail: `${e.kategori} — ${e.uraian} (${formatRupiah(e.nominal)})`,
        nominal: e.nominal,
        targetTab: 'pengeluaran',
      });
    }
    if (e.nominal >= largeThreshold) {
      counts.LARGE_AMOUNT += 1;
      findings.push({
        id: `large-e-${e.id}`,
        category: 'LARGE_AMOUNT',
        severity: 'INFO',
        entityType: 'EXPENSE',
        entityId: e.id,
        referenceNumber: e.nomorTransaksi,
        tanggal: e.tanggal,
        title: `Pengeluaran Nilai Besar (>= ${formatRupiah(largeThreshold)})`,
        detail: `${e.kategori} — ${e.penerimaDana} (${formatRupiah(e.nominal)})`,
        nominal: e.nominal,
        targetTab: 'pengeluaran',
      });
    }
    if (!e.isLocked) {
      counts.UNLOCKED_RECORD += 1;
      findings.push({
        id: `unlock-e-${e.id}`,
        category: 'UNLOCKED_RECORD',
        severity: 'MEDIUM',
        entityType: 'EXPENSE',
        entityId: e.id,
        referenceNumber: e.nomorTransaksi,
        tanggal: e.tanggal,
        title: 'Pengeluaran Belum Dikunci Permanen',
        detail: `${e.kategori} — ${e.uraian} (${formatRupiah(e.nominal)}) belum dikunci dalam audit buku.`,
        nominal: e.nominal,
        targetTab: 'pengeluaran',
      });
    }
  }

  for (const d of activeDeposits) {
    if (!d.buktiNama && !d.buktiDataUrl) {
      counts.NO_PROOF += 1;
      findings.push({
        id: `noproof-d-${d.id}`,
        category: 'NO_PROOF',
        severity: 'MEDIUM',
        entityType: 'DEPOSIT',
        entityId: d.id,
        referenceNumber: d.nomorSetoran,
        tanggal: d.tanggal,
        title: 'Setoran ke Pimpinan Tanpa Tanda Terima',
        detail: `Setoran ke ${d.rekeningTujuan} oleh ${d.petugasPenyetor} (${formatRupiah(d.nominal)})`,
        nominal: d.nominal,
        targetTab: 'setoran',
      });
    }
    if (d.nominal >= largeThreshold) {
      counts.LARGE_AMOUNT += 1;
      findings.push({
        id: `large-d-${d.id}`,
        category: 'LARGE_AMOUNT',
        severity: 'INFO',
        entityType: 'DEPOSIT',
        entityId: d.id,
        referenceNumber: d.nomorSetoran,
        tanggal: d.tanggal,
        title: `Setoran Pimpinan Nilai Besar (>= ${formatRupiah(largeThreshold)})`,
        detail: `Tujuan: ${d.rekeningTujuan} (${formatRupiah(d.nominal)})`,
        nominal: d.nominal,
        targetTab: 'setoran',
      });
    }
    if (!d.isLocked) {
      counts.UNLOCKED_RECORD += 1;
      findings.push({
        id: `unlock-d-${d.id}`,
        category: 'UNLOCKED_RECORD',
        severity: 'MEDIUM',
        entityType: 'DEPOSIT',
        entityId: d.id,
        referenceNumber: d.nomorSetoran,
        tanggal: d.tanggal,
        title: 'Setoran Pimpinan Belum Dikunci Permanen',
        detail: `Tujuan: ${d.rekeningTujuan} (${formatRupiah(d.nominal)}) belum dikunci dalam audit buku.`,
        nominal: d.nominal,
        targetTab: 'setoran',
      });
    }
  }

  // 4. Tunggakan masih berjalan
  for (const a of params.arrears) {
    if (a.sisaTunggakan > 0) {
      counts.ACTIVE_ARREAR += 1;
      findings.push({
        id: `arrear-${a.id}`,
        category: 'ACTIVE_ARREAR',
        severity: a.nominalDibayar === 0 ? 'MEDIUM' : 'INFO',
        entityType: 'ARREAR',
        entityId: a.id,
        referenceNumber: a.nomorCatatan,
        tanggal: a.tanggalPencatatan,
        title: `Tunggakan Aktif (${a.statusPembayaran.replace('_', ' ')})`,
        detail: `${a.namaPenunggak} (${a.jenisKewajiban} - ${a.periodeTunggakan}) sisa ${formatRupiah(a.sisaTunggakan)}.`,
        nominal: a.sisaTunggakan,
        targetTab: 'tunggakan',
      });
    }
  }

  const severityOrder: Record<AuditFindingSeverity, number> = { HIGH: 0, MEDIUM: 1, INFO: 2 };
  findings.sort((a, b) => {
    const sDiff = severityOrder[a.severity] - severityOrder[b.severity];
    if (sDiff !== 0) return sDiff;
    return b.tanggal.localeCompare(a.tanggal);
  });

  return {
    findings,
    counts,
    highCount: findings.filter((f) => f.severity === 'HIGH').length,
    mediumCount: findings.filter((f) => f.severity === 'MEDIUM').length,
    infoCount: findings.filter((f) => f.severity === 'INFO').length,
    unlockedTotalCount: counts.UNLOCKED_RECORD,
  };
}



