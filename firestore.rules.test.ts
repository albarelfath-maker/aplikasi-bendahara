import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  FIREBASE_SCHEMA_LIMITS,
  buildSanitizedCloudBackupPayload,
  isValidFirestoreId,
} from './src/shared/firebaseSchema.ts';
import type { OverviewPayload } from './src/utils/api.ts';

interface MockAuth {
  uid: string;
  email: string;
  emailVerified: boolean;
}

const SERVER_TIME = Symbol('request.time');

function isAdminAuth(auth: MockAuth | null, adminUids: Set<string>): boolean {
  return Boolean(
    auth &&
      auth.emailVerified === true &&
      (auth.email === 'admin-pondok@example.com' || adminUids.has(auth.uid))
  );
}

function assertCloudBackupCreateAllowed(params: {
  auth: MockAuth | null;
  backupId: string;
  payload: Record<string, unknown>;
  adminUids?: Set<string>;
}): { allowed: boolean; reason?: string } {
  const { auth, backupId, payload } = params;
  if (!auth || auth.emailVerified !== true) {
    return { allowed: false, reason: 'PERMISSION_DENIED: unauthenticated or unverified email' };
  }
  if (!isValidFirestoreId(backupId)) {
    return { allowed: false, reason: 'PERMISSION_DENIED: invalid backupId' };
  }
  const requiredKeys = [
    'id',
    'ownerUid',
    'ownerName',
    'pondokName',
    'note',
    'status',
    'summary',
    'highlights',
    'ledgerData',
    'createdAt',
    'updatedAt',
  ];
  const keys = Object.keys(payload);
  if (!requiredKeys.every((k) => keys.includes(k)) || !keys.every((k) => requiredKeys.includes(k))) {
    return { allowed: false, reason: 'PERMISSION_DENIED: ghost or missing keys' };
  }
  if (payload.id !== backupId || payload.ownerUid !== auth.uid) {
    return { allowed: false, reason: 'PERMISSION_DENIED: ownerUid/id spoofing' };
  }
  if (payload.status !== 'ACTIVE') {
    return { allowed: false, reason: 'PERMISSION_DENIED: initial status must be ACTIVE' };
  }
  if (payload.createdAt !== SERVER_TIME || payload.updatedAt !== SERVER_TIME) {
    return { allowed: false, reason: 'PERMISSION_DENIED: timestamp forgery' };
  }
  if (
    !Array.isArray(payload.highlights) ||
    payload.highlights.length > FIREBASE_SCHEMA_LIMITS.HIGHLIGHTS_MAX_ITEMS ||
    (payload.highlights.length > 0 &&
      (typeof payload.highlights[0] !== 'string' ||
        payload.highlights[0].length > FIREBASE_SCHEMA_LIMITS.HIGHLIGHT_ITEM_MAX))
  ) {
    return { allowed: false, reason: 'PERMISSION_DENIED: invalid highlights array' };
  }
  return { allowed: true };
}

function makeMockOverview(): OverviewPayload {
  return {
    settings: {
      namaPondok: 'Pondok Pesantren Nurul Hidayah Alkhodijiyyah',
      alamatPondok: 'Jl. Pesantren No. 1',
      namaPengasuh: 'KH. Ahmad',
      namaPetugas1: 'Petugas 1',
      namaPetugas2: 'Petugas 2',
      namaPetugas3: 'Petugas 3',
      izinPetugas1Pengeluaran: true,
      rekeningBankUtama: 'BSI 123456',
      autoBackupHari: 7,
      lastBackupAt: null,
      logoDataUrl: 'data:image/png;base64,' + 'A'.repeat(5000),
      judulHalamanAwal: 'Selamat Datang',
      kalimatSambutan: 'Assalamualaikum',
      pesanMotivasi: 'Amanah',
      deskripsiAplikasi: 'Sistem Bendahara',
      infoBendahara: 'Bendahara',
      warnaUtama: 'emerald',
      temaDefault: 'light',
      tampilGrafikDashboard: true,
      tampilTransaksiTerbaru: true,
      requirePasswordLogin: false,
      hasAppPasscode: false,
      appPasscodeManagedByEnv: false,
      appRecoveryEmail: null,
    },
    categories: [],
    summary: {
      totalPenerimaan: 2500000,
      totalPengeluaran: 300000,
      totalSetoran: 500000,
      saldoKas: 200000,
      saldoBank: 2000000,
      totalSaldo: 2200000,
      jumlahPenerimaanVerified: 1,
      jumlahPengeluaranVerified: 1,
      jumlahBelumVerifikasi: 0,
    },
    receipts: [
      {
        id: 1,
        nomorTransaksi: 'PNR-2026-0001',
        tanggal: '2026-11-20',
        namaPembayar: 'Santri Uji',
        keterangan: 'Uji',
        jenisPenerimaan: 'Infak Bulanan',
        periodePembayaran: 'November 2026',
        nominal: 500000,
        metodePembayaran: 'TUNAI',
        tujuanAkun: 'KAS',
        buktiNama: 'bukti.png',
        buktiDataUrl: 'data:image/png;base64,' + 'B'.repeat(4000),
        petugasId: 1,
        petugasNama: 'Petugas 1',
        statusVerifikasi: 'TERVERIFIKASI',
        verifiedBy: 'Petugas 2',
        verifiedAt: '2026-11-20T00:00:00.000Z',
        catatanVerifikasi: null,
        isVoided: false,
        createdAt: '2026-11-20T00:00:00.000Z',
        updatedAt: '2026-11-20T00:00:00.000Z',
      },
    ],
    expenses: [],
    deposits: [],
    arrears: [],
    inspections: [],
    reconciliations: [],
    schedules: [],
    backups: [],
    bukuKasUmum: [],
    bukuKasBank: [],
    rekapInfak: {
      totalInfakMakan: 0,
      totalInfakListrik: 0,
      totalInfakLainnya: 0,
      totalInfakDiterima: 0,
      totalKewajibanTunggakan: 0,
      totalTerbayarTunggakan: 0,
      totalSisaTunggakan: 0,
      perBulan: [],
      belumLunas: [],
    },
  };
}

test('buildSanitizedCloudBackupPayload menghapus blob gambar base64 agar dokumen tetap di bawah batas 1MB Firestore', () => {
  const payload = buildSanitizedCloudBackupPayload({
    id: 'bkp_2026_01',
    ownerUid: 'uid_petugas_1',
    ownerName: 'Ustadz Ahmad',
    note: 'Cadangan harian',
    overview: makeMockOverview(),
  });

  assert.equal(payload.ledgerData.meta.strippedAttachmentsCount, 2);
  assert.equal(payload.ledgerData.settings.logoDataUrl, null);
  assert.equal(payload.ledgerData.receipts[0].buktiDataUrl, null);
});

test('Dirty Dozen Security TDD: 12 payload berbahaya ditolak & aturan firestore.rules mencakup seluruh koleksi blueprint', () => {
  const blueprint = JSON.parse(fs.readFileSync('firebase-blueprint.json', 'utf-8'));
  const rulesText = fs.readFileSync('firestore.rules', 'utf-8');

  // Pastikan seluruh koleksi di blueprint punya match block di firestore.rules
  assert.ok(rulesText.includes('match /users/{userId}'));
  assert.ok(rulesText.includes('match /private/{docId}'));
  assert.ok(rulesText.includes('match /admins/{userId}'));
  assert.ok(rulesText.includes('match /cloudBackups/{backupId}'));
  assert.ok(rulesText.includes('match /revisions/{revisionId}'));
  assert.ok(Object.keys(blueprint.firestore).length === 5);

  const validAuth: MockAuth = {
    uid: 'uid_user_a',
    email: 'petugas@pondok.id',
    emailVerified: true,
  };
  const validPayload = {
    ...buildSanitizedCloudBackupPayload({
      id: 'bkp_valid_1',
      ownerUid: validAuth.uid,
      ownerName: 'Petugas A',
      note: 'Sah',
      overview: makeMockOverview(),
    }),
    createdAt: SERVER_TIME,
    updatedAt: SERVER_TIME,
  };

  // Valid baseline passes
  assert.equal(
    assertCloudBackupCreateAllowed({ auth: validAuth, backupId: 'bkp_valid_1', payload: validPayload }).allowed,
    true
  );

  // 1. Ghost field injection
  assert.equal(
    assertCloudBackupCreateAllowed({
      auth: validAuth,
      backupId: 'bkp_valid_1',
      payload: { ...validPayload, isVerified: true },
    }).allowed,
    false
  );

  // 2. Privilege escalation (roleLabel: ADMIN blocked in rules)
  assert.match(rulesText, /incoming\(\)\.roleLabel == 'PETUGAS' \|\| isAdmin\(\)/);

  // 3. Admins collection write blocked from client
  assert.match(rulesText, /match \/admins\/\{userId\}[\s\S]*allow write: if false;/);

  // 4. Identity spoofing (ownerUid != auth.uid)
  assert.equal(
    assertCloudBackupCreateAllowed({
      auth: validAuth,
      backupId: 'bkp_valid_1',
      payload: { ...validPayload, ownerUid: 'uid_user_b' },
    }).allowed,
    false
  );

  // 5. Unverified email spoof for admin
  const spoofedAdmin: MockAuth = {
    uid: 'uid_attacker',
    email: 'admin-pondok@example.com',
    emailVerified: false,
  };
  assert.equal(isAdminAuth(spoofedAdmin, new Set()), false);
  assert.equal(
    assertCloudBackupCreateAllowed({ auth: spoofedAdmin, backupId: 'bkp_valid_1', payload: validPayload }).allowed,
    false
  );

  // 6. Oversized / invalid path ID poisoning
  assert.equal(isValidFirestoreId('a'.repeat(129)), false);
  assert.equal(isValidFirestoreId('bad/id with space'), false);
  assert.equal(
    assertCloudBackupCreateAllowed({ auth: validAuth, backupId: 'bad/id', payload: validPayload }).allowed,
    false
  );

  // 7. Timestamp forgery
  assert.equal(
    assertCloudBackupCreateAllowed({
      auth: validAuth,
      backupId: 'bkp_valid_1',
      payload: { ...validPayload, createdAt: '2020-01-01T00:00:00Z' },
    }).allowed,
    false
  );

  // 8. Immutable field tampering guard in rules
  assert.match(rulesText, /incoming\(\)\.ownerUid == existing\(\)\.ownerUid/);

  // 9. Terminal state lock (ARCHIVED) in rules
  assert.match(rulesText, /existing\(\)\.status != 'ARCHIVED' \|\| isAdmin\(\)/);

  // 10. PII Isolation (private subcollection restricted to owner or admin)
  assert.match(rulesText, /match \/private\/\{docId\}[\s\S]*\(isOwner\(userId\) \|\| isAdmin\(\)\)/);

  // 11. Unbounded array or invalid element type in highlights
  assert.equal(
    assertCloudBackupCreateAllowed({
      auth: validAuth,
      backupId: 'bkp_valid_1',
      payload: { ...validPayload, highlights: Array(25).fill('x') },
    }).allowed,
    false
  );
  assert.equal(
    assertCloudBackupCreateAllowed({
      auth: validAuth,
      backupId: 'bkp_valid_1',
      payload: { ...validPayload, highlights: [12345] },
    }).allowed,
    false
  );

  // 12. Secure list query enforcement (resource.data.ownerUid check in allow list, no get()/exists() in list)
  assert.match(
    rulesText,
    /allow list: if isVerifiedUser\(\)\s*&& \(existing\(\)\.ownerUid == request\.auth\.uid \|\| isAdmin\(\)\);/
  );
});
