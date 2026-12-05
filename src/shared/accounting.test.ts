import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canDeleteCategory,
  canVerifyTransaction,
  computeArrearsStatus,
  computeBalances,
  computeBukuBesar,
  computeBukuKasBank,
  computeBukuKasUmum,
  computeJurnalUmum,
  computeLaporanKategori,
  computeLaporanPetugas,
  computeRekapInfak,
  computeRekonsiliasiSelisih,
  computeTotalPecahanKas,
  detectDuplicateReceipt,
  filterByDateRange,
  formatRibuanInput,
  getAllowedReportTypes,
  getDashboardDateRange,
  isArrearLockedByPayment,
  parsePecahanKas,
  parseRibuanInput,
  scanAuditFindings,
  validateNominalAndDate,
} from './accounting';
import type { ArrearsRecord, DepositRecord, ExpenseRecord, ReceiptRecord, ReconciliationRecord } from './types';

function makeReceipt(overrides: Partial<ReceiptRecord>): ReceiptRecord {
  return {
    id: 1,
    nomorTransaksi: 'PNR-202611-0001',
    tanggal: '2026-11-18',
    namaPembayar: 'Ahmad Fauzi',
    keterangan: 'Pembayaran infak bulanan',
    jenisPenerimaan: 'Infak Makan',
    periodePembayaran: 'November 2026',
    nominal: 1000000,
    metodePembayaran: 'TUNAI',
    tujuanAkun: 'KAS',
    buktiNama: null,
    buktiDataUrl: null,
    petugasId: 1,
    petugasNama: 'Petugas 1',
    statusVerifikasi: 'TERVERIFIKASI',
    verifiedBy: 'Petugas 2',
    verifiedAt: '2026-11-18T10:00:00Z',
    catatanVerifikasi: null,
    isVoided: false,
    createdAt: '2026-11-18T09:00:00Z',
    updatedAt: '2026-11-18T10:00:00Z',
    ...overrides,
  };
}

function makeExpense(overrides: Partial<ExpenseRecord>): ExpenseRecord {
  return {
    id: 1,
    nomorTransaksi: 'PNG-202611-0001',
    tanggal: '2026-11-18',
    kategori: 'Belanja Dapur & Konsumsi',
    uraian: 'Belanja beras dan lauk',
    nominal: 300000,
    sumberDana: 'KAS',
    penerimaDana: 'Ibu Siti (Dapur)',
    buktiNama: null,
    buktiDataUrl: null,
    petugasId: 2,
    petugasNama: 'Petugas 2',
    statusPemeriksaan: 'TERVERIFIKASI',
    verifiedBy: 'Petugas 2',
    verifiedAt: '2026-11-18T11:00:00Z',
    catatanPemeriksaan: null,
    isVoided: false,
    createdAt: '2026-11-18T11:00:00Z',
    updatedAt: '2026-11-18T11:00:00Z',
    ...overrides,
  };
}

function makeDeposit(overrides: Partial<DepositRecord>): DepositRecord {
  return {
    id: 1,
    nomorSetoran: 'STR-202611-0001',
    tanggal: '2026-11-18',
    nominal: 500000,
    sumberDana: 'KAS',
    rekeningTujuan: 'KH. Pengasuh Pondok Pesantren',
    buktiNama: 'tanda-terima-pimpinan.jpg',
    buktiDataUrl: null,
    petugasId: 2,
    petugasPenyetor: 'Petugas 2',
    keterangan: 'Setoran mingguan kepada pimpinan pondok',
    statusPemeriksaan: 'TERVERIFIKASI',
    verifiedBy: 'Petugas 2',
    verifiedAt: '2026-11-18T12:00:00Z',
    catatanPemeriksaan: null,
    createdAt: '2026-11-18T12:00:00Z',
    updatedAt: '2026-11-18T12:00:00Z',
    ...overrides,
  };
}

test('Skenario Setoran kepada Pimpinan: Kas berkurang, Bank tetap, dan Setoran tidak menambah pendapatan', () => {
  const receipts = [
    makeReceipt({
      id: 1,
      nomorTransaksi: 'PNR-202611-0001',
      nominal: 1000000,
      metodePembayaran: 'TUNAI',
      tujuanAkun: 'KAS',
    }),
    makeReceipt({
      id: 2,
      nomorTransaksi: 'PNR-202611-0002',
      nominal: 2000000,
      metodePembayaran: 'TRANSFER',
      tujuanAkun: 'BANK',
    }),
  ];
  const expenses = [
    makeExpense({
      id: 1,
      nomorTransaksi: 'PNG-202611-0001',
      nominal: 300000,
      sumberDana: 'KAS',
    }),
  ];
  const deposits = [
    makeDeposit({
      id: 1,
      nomorSetoran: 'STR-202611-0001',
      nominal: 500000,
      sumberDana: 'KAS',
    }),
  ];

  const summary = computeBalances({ receipts, expenses, deposits });
  assert.equal(summary.saldoKas, 200000);
  assert.equal(summary.saldoBank, 2000000);
  assert.equal(summary.totalSaldo, 2200000);
  assert.equal(summary.totalPenerimaan, 3000000);
  assert.equal(summary.totalPengeluaran, 300000);
  assert.equal(summary.totalSetoran, 500000);
});

test('Transaksi belum diverifikasi tidak masuk saldo resmi maupun laporan', () => {
  const receipts = [
    makeReceipt({ id: 1, nominal: 1000000, statusVerifikasi: 'TERVERIFIKASI' }),
    makeReceipt({
      id: 2,
      nomorTransaksi: 'PNR-202611-0002',
      nominal: 750000,
      statusVerifikasi: 'MENUNGGU_VERIFIKASI',
    }),
    makeReceipt({
      id: 3,
      nomorTransaksi: 'PNR-202611-0003',
      nominal: 500000,
      statusVerifikasi: 'DITOLAK',
    }),
  ];
  const summary = computeBalances({ receipts, expenses: [], deposits: [] });
  assert.equal(summary.totalPenerimaan, 1000000);
  assert.equal(summary.saldoKas, 1000000);
  assert.equal(summary.jumlahBelumVerifikasi, 1);
});

test('Buku Kas Umum & Buku Kas Bank menghitung saldo berjalan secara akurat (Setoran Kas ke Pimpinan tidak masuk Bank)', () => {
  const receipts = [
    makeReceipt({
      id: 1,
      nomorTransaksi: 'PNR-01',
      tanggal: '2026-11-01',
      nominal: 1000000,
      tujuanAkun: 'KAS',
      createdAt: '2026-11-01T08:00:00Z',
    }),
    makeReceipt({
      id: 2,
      nomorTransaksi: 'PNR-02',
      tanggal: '2026-11-02',
      nominal: 2000000,
      metodePembayaran: 'TRANSFER',
      tujuanAkun: 'BANK',
      createdAt: '2026-11-02T08:00:00Z',
    }),
  ];
  const expenses = [
    makeExpense({
      id: 1,
      nomorTransaksi: 'PNG-01',
      tanggal: '2026-11-03',
      nominal: 300000,
      sumberDana: 'KAS',
      createdAt: '2026-11-03T08:00:00Z',
    }),
  ];
  const deposits = [
    makeDeposit({
      id: 1,
      nomorSetoran: 'STR-01',
      tanggal: '2026-11-04',
      nominal: 500000,
      sumberDana: 'KAS',
      createdAt: '2026-11-04T08:00:00Z',
    }),
  ];

  const bku = computeBukuKasUmum({ receipts, expenses, deposits });
  assert.equal(bku.length, 4);
  assert.equal(bku[3].saldoBerjalan, 2200000);
  assert.equal(bku[3].saldoKasBerjalan, 200000);
  assert.equal(bku[3].saldoBankBerjalan, 2000000);

  const bankBook = computeBukuKasBank({ receipts, expenses, deposits });
  assert.equal(bankBook.length, 1);
  assert.equal(bankBook[0].saldoBank, 2000000);
});

test('Status tunggakan otomatis (LUNAS, BELUM LUNAS, MENUNGGAK SEBAGIAN)', () => {
  assert.deepEqual(computeArrearsStatus(500000, 0), {
    sisaTunggakan: 500000,
    statusPembayaran: 'BELUM_LUNAS',
  });
  assert.deepEqual(computeArrearsStatus(500000, 200000), {
    sisaTunggakan: 300000,
    statusPembayaran: 'MENUNGGAK_SEBAGIAN',
  });
  assert.deepEqual(computeArrearsStatus(500000, 500000), {
    sisaTunggakan: 0,
    statusPembayaran: 'LUNAS',
  });
});

test('Rekap Infak tidak menghitung transaksi yang sama dua kali', () => {
  const r1 = makeReceipt({
    id: 1,
    nomorTransaksi: 'PNR-202611-0001',
    jenisPenerimaan: 'Infak Makan',
    nominal: 400000,
  });
  const r1Duplicate = makeReceipt({
    id: 2,
    nomorTransaksi: 'PNR-202611-0001',
    jenisPenerimaan: 'Infak Makan',
    nominal: 400000,
  });
  const r2 = makeReceipt({
    id: 3,
    nomorTransaksi: 'PNR-202611-0002',
    jenisPenerimaan: 'Infak Listrik',
    nominal: 150000,
  });

  const arrears: ArrearsRecord[] = [
    {
      id: 1,
      nomorCatatan: 'TNG-001',
      namaPenunggak: 'Zaid',
      jenisKewajiban: 'Infak Makan',
      periodeTunggakan: 'November 2026',
      nominalKewajiban: 400000,
      nominalDibayar: 150000,
      sisaTunggakan: 250000,
      tanggalPencatatan: '2026-11-10',
      keterangan: 'Cicilan pertama',
      statusPembayaran: 'MENUNGGAK_SEBAGIAN',
      petugasId: 2,
      createdAt: '2026-11-10T00:00:00Z',
      updatedAt: '2026-11-10T00:00:00Z',
    },
  ];

  const rekap = computeRekapInfak({ receipts: [r1, r1Duplicate, r2], arrears });
  assert.equal(rekap.totalInfakMakan, 400000);
  assert.equal(rekap.totalInfakListrik, 150000);
  assert.equal(rekap.totalInfakDiterima, 550000);
  assert.equal(rekap.totalSisaTunggakan, 250000);
  assert.equal(rekap.belumLunas.length, 1);
});

test('Validasi input, deteksi transaksi ganda, selisih rekonsiliasi & kalkulator pecahan nominal kas fisik', () => {
  assert.ok(validateNominalAndDate({ nominal: 0, tanggal: '2026-11-18', keterangan: 'Tes' }));
  assert.ok(validateNominalAndDate({ nominal: 10000, tanggal: '2026-13-99', keterangan: 'Tes' }));
  assert.equal(
    validateNominalAndDate({ nominal: 50000, tanggal: '2026-11-18', keterangan: 'Infak Makan' }),
    null
  );

  const dup = detectDuplicateReceipt([makeReceipt({ nominal: 250000 })], {
    tanggal: '2026-11-18',
    namaPembayar: 'ahmad fauzi',
    jenisPenerimaan: 'Infak Makan',
    periodePembayaran: 'november 2026',
    nominal: 250000,
  });
  assert.ok(dup !== null);

  const pecahanTotal = computeTotalPecahanKas({
    '100000': 1,
    '50000': 1,
    '20000': 2,
    '5000': 1,
  });
  assert.equal(pecahanTotal, 195000);

  const parsedPecahan = parsePecahanKas(JSON.stringify({ '100000': 2, '500': 4 }));
  assert.equal(computeTotalPecahanKas(parsedPecahan), 202000);

  const diff = computeRekonsiliasiSelisih({
    saldoKasAplikasi: 200000,
    saldoKasFisik: pecahanTotal,
    saldoBankAplikasi: 2000000,
    saldoBankMutasi: 2000000,
  });
  assert.equal(diff.selisihKas, -5000);
  assert.equal(diff.selisihBank, 0);
});

test('Aturan Pemeriksaan 3 Petugas: seluruh petugas aktif dapat memeriksa transaksi tanpa alur berurutan kaku', () => {
  assert.equal(
    canVerifyTransaction({ verifierRole: 'PETUGAS_1', verifierId: 1, creatorId: 1 }).allowed,
    true
  );
  assert.equal(
    canVerifyTransaction({ verifierRole: 'PETUGAS_2', verifierId: 2, creatorId: 1 }).allowed,
    true
  );
  assert.equal(
    canVerifyTransaction({ verifierRole: 'PETUGAS_3', verifierId: 3, creatorId: 2 }).allowed,
    true
  );
  assert.equal(
    canVerifyTransaction({ verifierRole: 'PETUGAS_1', verifierId: 0, creatorId: 1 }).allowed,
    false
  );
});

test('Hak akses laporan keuangan mencakup seluruh 17 laporan resmi untuk ketiga petugas', () => {
  for (const role of ['PETUGAS_1', 'PETUGAS_2', 'PETUGAS_3'] as const) {
    const reports = getAllowedReportTypes(role);
    assert.equal(reports.length, 17);
    assert.ok(reports.includes('penerimaan'));
    assert.ok(reports.includes('pengeluaran'));
    assert.ok(reports.includes('rekonsiliasi'));
    assert.ok(reports.includes('kas-umum'));
    assert.ok(reports.includes('kas-bank'));
    assert.ok(reports.includes('jurnal-umum'));
    assert.ok(reports.includes('buku-besar'));
  }
});

test('Filter periode dashboard (hari ini, minggu ini, bulan ini, tahun ini, khusus) dan proteksi hapus kategori', () => {
  assert.deepEqual(
    getDashboardDateRange('today', '2026-11-18'),
    { dateFrom: '2026-11-18', dateTo: '2026-11-18', label: 'Hari Ini (18 November 2026)' }
  );
  const weekRange = getDashboardDateRange('week', '2026-11-18'); // Rabu -> Sen 16 - Min 22
  assert.equal(weekRange.dateFrom, '2026-11-16');
  assert.equal(weekRange.dateTo, '2026-11-22');

  const monthRange = getDashboardDateRange('month', '2026-11-18');
  assert.equal(monthRange.dateFrom, '2026-11-01');
  assert.equal(monthRange.dateTo, '2026-11-30');

  const yearRange = getDashboardDateRange('year', '2026-11-18');
  assert.equal(yearRange.dateFrom, '2026-01-01');
  assert.equal(yearRange.dateTo, '2026-12-31');

  const customRange = getDashboardDateRange('custom', '2026-11-18', '2026-11-20', '2026-11-05');
  assert.equal(customRange.dateFrom, '2026-11-05');
  assert.equal(customRange.dateTo, '2026-11-20');

  const filtered = filterByDateRange(
    [
      makeReceipt({ id: 1, tanggal: '2026-11-01' }),
      makeReceipt({ id: 2, tanggal: '2026-11-18' }),
      makeReceipt({ id: 3, tanggal: '2026-12-01' }),
    ],
    (r) => r.tanggal,
    '2026-11-01',
    '2026-11-30'
  );
  assert.equal(filtered.length, 2);

  assert.equal(canDeleteCategory(0), true);
  assert.equal(canDeleteCategory(1), false);
  assert.equal(canDeleteCategory(5), false);
});

test('Format & parsing pemisah ribuan Indonesia (1.000.000) dan nilai negatif rekonsiliasi', () => {
  assert.equal(formatRibuanInput('1000000'), '1.000.000');
  assert.equal(formatRibuanInput('Rp 2.500.000'), '2.500.000');
  assert.equal(parseRibuanInput('1.250.000'), '1250000');
  assert.equal(formatRibuanInput('-50000', true), '-50.000');
  assert.equal(parseRibuanInput('-50.000', true), '-50000');
  assert.equal(formatRibuanInput('00045000'), '45.000');
});

test('Jurnal Umum, Buku Besar, Laporan Kategori & Petugas sinkron dengan saldo resmi (Setoran ke Pimpinan)', () => {
  const receipts = [
    makeReceipt({
      id: 1,
      nomorTransaksi: 'PNR-202611-0001',
      tanggal: '2026-11-01',
      jenisPenerimaan: 'Infak Makan',
      nominal: 1000000,
      tujuanAkun: 'KAS',
      petugasNama: 'Petugas 1',
    }),
    makeReceipt({
      id: 2,
      nomorTransaksi: 'PNR-202611-0002',
      tanggal: '2026-11-02',
      jenisPenerimaan: 'Infak Listrik',
      nominal: 2000000,
      metodePembayaran: 'TRANSFER',
      tujuanAkun: 'BANK',
      petugasNama: 'Petugas 1',
    }),
  ];
  const expenses = [
    makeExpense({
      id: 1,
      nomorTransaksi: 'PNG-202611-0001',
      tanggal: '2026-11-03',
      kategori: 'Belanja Dapur & Konsumsi',
      nominal: 300000,
      sumberDana: 'KAS',
      petugasNama: 'Petugas 3',
    }),
  ];
  const deposits = [
    makeDeposit({
      id: 1,
      nomorSetoran: 'STR-202611-0001',
      tanggal: '2026-11-04',
      nominal: 500000,
      sumberDana: 'KAS',
      petugasPenyetor: 'Petugas 3',
    }),
  ];

  const jurnal = computeJurnalUmum({ receipts, expenses, deposits });
  assert.equal(jurnal.length, 4);
  const sumDebit = jurnal.reduce((s, r) => s + r.debit, 0);
  const sumKredit = jurnal.reduce((s, r) => s + r.kredit, 0);
  assert.equal(sumDebit, sumKredit);
  assert.equal(sumDebit, 3800000);

  const bukuBesar = computeBukuBesar({ receipts, expenses, deposits });
  const kasRows = bukuBesar.filter((b) => b.kodeAkun === '1-101');
  const bankRows = bukuBesar.filter((b) => b.kodeAkun === '1-102');
  const pimpinanRows = bukuBesar.filter((b) => b.kodeAkun === '3-101');
  assert.equal(kasRows[kasRows.length - 1].saldoAkun, 200000);
  assert.equal(bankRows[bankRows.length - 1].saldoAkun, 2000000);
  assert.equal(pimpinanRows[pimpinanRows.length - 1].saldoAkun, 500000);

  const perKat = computeLaporanKategori({ receipts, expenses });
  assert.equal(perKat.length, 3);
  const perPetugas = computeLaporanPetugas({ receipts, expenses, deposits });
  assert.equal(perPetugas.length, 2);
});

test('Tunggakan terkunci jika uang sudah masuk (nominalDibayar > 0) dan pemindai audit Buku Pemeriksaan mendeteksi temuan akurat', () => {
  assert.equal(isArrearLockedByPayment({ nominalDibayar: 0 }), false);
  assert.equal(isArrearLockedByPayment({ nominalDibayar: 150000 }), true);

  const receipts: ReceiptRecord[] = [
    makeReceipt({
      id: 1,
      nomorTransaksi: 'PNR-202611-0001',
      tanggal: '2026-11-18',
      namaPembayar: 'Budi Santoso',
      nominal: 2500000,
      buktiNama: null,
      isLocked: false,
    }),
    makeReceipt({
      id: 2,
      nomorTransaksi: 'PNR-202611-0002',
      tanggal: '2026-11-18',
      namaPembayar: 'budi santoso',
      nominal: 2500000,
      buktiNama: 'kwitansi.jpg',
      isLocked: true,
    }),
  ];

  const expenses: ExpenseRecord[] = [
    makeExpense({
      id: 1,
      nomorTransaksi: 'PNG-202611-0001',
      nominal: 500000,
      buktiNama: null,
      isLocked: true,
    }),
  ];

  const reconciliations: ReconciliationRecord[] = [
    {
      id: 1,
      nomorRekonsiliasi: 'RKN-202611-0001',
      tanggal: '2026-11-18',
      periodeLabel: 'November 2026',
      saldoKasAplikasi: 5000000,
      saldoKasFisik: 4950000,
      pecahanKasJson: null,
      saldoBankAplikasi: 1000000,
      saldoBankMutasi: 1000000,
      selisihKas: -50000,
      selisihBank: 0,
      penyebabSelisih: 'Uang receh belum dihitung',
      tindakLanjut: 'Hitung ulang laci kas',
      statusPenyelesaian: 'BELUM_SELESAI',
      pemeriksaId: 3,
      pemeriksaNama: 'Petugas 3',
      createdAt: '2026-11-18T12:00:00Z',
      updatedAt: '2026-11-18T12:00:00Z',
    },
  ];

  const arrears: ArrearsRecord[] = [
    {
      id: 1,
      nomorCatatan: 'TNG-202611-0001',
      namaPenunggak: 'Hasan',
      jenisKewajiban: 'Infak Makan',
      periodeTunggakan: 'November 2026',
      nominalKewajiban: 400000,
      nominalDibayar: 100000,
      sisaTunggakan: 300000,
      tanggalPencatatan: '2026-11-10',
      keterangan: 'Cicilan',
      statusPembayaran: 'MENUNGGAK_SEBAGIAN',
      petugasId: 2,
      createdAt: '2026-11-10T00:00:00Z',
      updatedAt: '2026-11-10T00:00:00Z',
    },
  ];

  const scan = scanAuditFindings({
    receipts,
    expenses,
    deposits: [],
    arrears,
    reconciliations,
    largeThreshold: 2_000_000,
  });

  assert.equal(scan.counts.POTENTIAL_DUPLICATE, 1);
  assert.equal(scan.counts.UNRESOLVED_RECON, 1);
  assert.equal(scan.counts.NO_PROOF, 2); // 1 receipt + 1 expense without proof
  assert.equal(scan.counts.LARGE_AMOUNT, 2); // 2 receipts >= 2M
  assert.equal(scan.counts.UNLOCKED_RECORD, 1); // receipt #1 unlocked
  assert.equal(scan.counts.ACTIVE_ARREAR, 1);
  assert.equal(scan.unlockedTotalCount, 1);
});




