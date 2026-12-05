import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { computeBalances } from '../src/shared/accounting.ts';
import {
  diffDaysIso,
  getLocalTodayIso,
  normalizeDutyRoles,
  resolveDutyOfficer,
  resolveHandoverTarget,
} from '../src/shared/handover.ts';
import {
  generateSecureToken,
  hashResetToken,
  hashSessionToken,
  resolveAuthSecret,
  verifyEnvPasscode,
} from './security.ts';
import {
  JENIS_PENERIMAAN_OPTIONS,
  KATEGORI_PENGELUARAN_OPTIONS,
  type ActivityLog,
  type AppSettings,
  type ArrearsRecord,
  type BackupIntegrityReport,
  type BackupRecord,
  type CategoryRecord,
  type CategoryType,
  type DepositRecord,
  type DutyAssignmentInfo,
  type DutyScheduleOverride,
  type ExpenseRecord,
  type HandoverTargetInfo,
  type InspectionRecord,
  type PublicBrandingInfo,
  type PublicPetugasInfo,
  type ReceiptRecord,
  type ReconciliationRecord,
  type RevisionLog,
  type ScheduleFrequency,
  type ScheduleRecord,
  type ScheduleStatus,
  type TaskHandoverItem,
  type TaskHandoverRecord,
  type ThemeColorPreset,
  type ThemeMode,
  type UserAccountSummary,
  type UserRole,
  type UserSessionInfo,
} from '../src/shared/types.ts';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const BACKUP_DIR = path.join(DATA_DIR, 'backups');
export const DB_PATH = path.join(DATA_DIR, 'pondok_keuangan.db');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(BACKUP_DIR, { recursive: true });

export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');

let cachedAuthSecretInfo: ReturnType<typeof resolveAuthSecret> | null = null;

export function getAuthSecretInfo() {
  if (!cachedAuthSecretInfo) {
    cachedAuthSecretInfo = resolveAuthSecret({
      secretFilePath: path.join(DATA_DIR, '.auth_secret'),
    });
  }
  return cachedAuthSecretInfo;
}

export function getAuthSecret(): string {
  return getAuthSecretInfo().secret;
}

export function hashPassword(password: string, salt?: string): string {
  const actualSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, actualSalt, 64).toString('hex');
  return `${actualSalt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, hash] = storedHash.split(':');
  if (!salt || !hash) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const hashBuf = Buffer.from(hash, 'hex');
  if (derived.length !== hashBuf.length) return false;
  return crypto.timingSafeEqual(derived, hashBuf);
}

export function initDatabase(): void {
  // Check if an older 2-officer `users` table already exists and needs safe migration
  const existingUsersTable = db
    .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'")
    .get() as { sql?: string } | undefined;

  if (existingUsersTable?.sql && !existingUsersTable.sql.includes('PETUGAS_3')) {
    // Write safety backup snapshot before schema migration
    try {
      const hasSettings = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='settings'")
        .get();
      if (hasSettings) {
        const snap = {
          meta: {
            aplikasi: 'Sistem Keuangan Bendahara PP Nurul Hidayah Alkhodijiyyah',
            catatan: 'Backup otomatis pra-migrasi skema 2 petugas -> 3 petugas',
            createdAt: new Date().toISOString(),
          },
          users: db.prepare('SELECT id, username, namaLengkap, role, jabatan, isAdmin, createdAt FROM users').all(),
          settings: db.prepare('SELECT * FROM settings WHERE id = 1').get(),
          receipts: db.prepare('SELECT * FROM receipts').all(),
          expenses: db.prepare('SELECT * FROM expenses').all(),
          deposits: db.prepare('SELECT * FROM deposits').all(),
          arrears: db.prepare('SELECT * FROM arrears').all(),
          inspections: db.prepare('SELECT * FROM inspections').all(),
          reconciliations: db.prepare('SELECT * FROM reconciliations').all(),
        };
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        fs.writeFileSync(
          path.join(BACKUP_DIR, `backup-premigrasi-3petugas-${stamp}.json`),
          JSON.stringify(snap, null, 2),
          'utf-8'
        );
      }
    } catch {
      // Proceed even if no prior data existed
    }

    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN TRANSACTION;');
    try {
      db.exec(`
        CREATE TABLE users_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          username TEXT NOT NULL UNIQUE,
          passwordHash TEXT NOT NULL,
          namaLengkap TEXT NOT NULL,
          role TEXT NOT NULL UNIQUE CHECK (role IN ('PETUGAS_1', 'PETUGAS_2', 'PETUGAS_3')),
          jabatan TEXT NOT NULL,
          isAdmin INTEGER NOT NULL DEFAULT 0,
          createdAt TEXT NOT NULL
        );
        INSERT INTO users_new (id, username, passwordHash, namaLengkap, role, jabatan, isAdmin, createdAt)
        SELECT id, username, passwordHash, namaLengkap, role, jabatan, isAdmin, createdAt FROM users;
        DROP TABLE users;
        ALTER TABLE users_new RENAME TO users;
      `);
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      db.exec('PRAGMA foreign_keys = ON;');
      throw err;
    }
    db.exec('PRAGMA foreign_keys = ON;');
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      passwordHash TEXT NOT NULL,
      namaLengkap TEXT NOT NULL,
      role TEXT NOT NULL UNIQUE CHECK (role IN ('PETUGAS_1', 'PETUGAS_2', 'PETUGAS_3')),
      jabatan TEXT NOT NULL,
      isAdmin INTEGER NOT NULL DEFAULT 0,
      createdAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      userId INTEGER NOT NULL,
      expiresAt TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      namaPondok TEXT NOT NULL,
      alamatPondok TEXT NOT NULL,
      namaPengasuh TEXT NOT NULL,
      namaPetugas1 TEXT NOT NULL,
      namaPetugas2 TEXT NOT NULL,
      namaPetugas3 TEXT NOT NULL DEFAULT 'Ustadz Mahmud Yunus',
      izinPetugas1Pengeluaran INTEGER NOT NULL DEFAULT 0,
      rekeningBankUtama TEXT NOT NULL,
      autoBackupHari INTEGER NOT NULL DEFAULT 3,
      lastBackupAt TEXT,
      logoDataUrl TEXT
    );

    CREATE TABLE IF NOT EXISTS receipts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nomorTransaksi TEXT NOT NULL UNIQUE,
      tanggal TEXT NOT NULL,
      namaPembayar TEXT NOT NULL,
      keterangan TEXT NOT NULL,
      jenisPenerimaan TEXT NOT NULL,
      periodePembayaran TEXT NOT NULL,
      nominal INTEGER NOT NULL CHECK (nominal > 0),
      metodePembayaran TEXT NOT NULL CHECK (metodePembayaran IN ('TUNAI', 'TRANSFER')),
      tujuanAkun TEXT NOT NULL CHECK (tujuanAkun IN ('KAS', 'BANK')),
      buktiNama TEXT,
      buktiDataUrl TEXT,
      petugasId INTEGER NOT NULL,
      petugasNama TEXT NOT NULL,
      statusVerifikasi TEXT NOT NULL DEFAULT 'MENUNGGU_VERIFIKASI' CHECK (statusVerifikasi IN ('MENUNGGU_VERIFIKASI', 'TERVERIFIKASI', 'DITOLAK')),
      verifiedBy TEXT,
      verifiedAt TEXT,
      catatanVerifikasi TEXT,
      isVoided INTEGER NOT NULL DEFAULT 0,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      FOREIGN KEY (petugasId) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nomorTransaksi TEXT NOT NULL UNIQUE,
      tanggal TEXT NOT NULL,
      kategori TEXT NOT NULL,
      uraian TEXT NOT NULL,
      nominal INTEGER NOT NULL CHECK (nominal > 0),
      sumberDana TEXT NOT NULL CHECK (sumberDana IN ('KAS', 'BANK')),
      penerimaDana TEXT NOT NULL,
      buktiNama TEXT,
      buktiDataUrl TEXT,
      petugasId INTEGER NOT NULL,
      petugasNama TEXT NOT NULL,
      statusPemeriksaan TEXT NOT NULL DEFAULT 'MENUNGGU_VERIFIKASI' CHECK (statusPemeriksaan IN ('MENUNGGU_VERIFIKASI', 'TERVERIFIKASI', 'DITOLAK')),
      verifiedBy TEXT,
      verifiedAt TEXT,
      catatanPemeriksaan TEXT,
      isVoided INTEGER NOT NULL DEFAULT 0,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      FOREIGN KEY (petugasId) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS deposits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nomorSetoran TEXT NOT NULL UNIQUE,
      tanggal TEXT NOT NULL,
      nominal INTEGER NOT NULL CHECK (nominal > 0),
      rekeningTujuan TEXT NOT NULL,
      buktiNama TEXT,
      buktiDataUrl TEXT,
      petugasId INTEGER NOT NULL,
      petugasPenyetor TEXT NOT NULL,
      keterangan TEXT NOT NULL,
      statusPemeriksaan TEXT NOT NULL DEFAULT 'MENUNGGU_VERIFIKASI' CHECK (statusPemeriksaan IN ('MENUNGGU_VERIFIKASI', 'TERVERIFIKASI', 'DITOLAK')),
      verifiedBy TEXT,
      verifiedAt TEXT,
      catatanPemeriksaan TEXT,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      FOREIGN KEY (petugasId) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS arrears (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nomorCatatan TEXT NOT NULL UNIQUE,
      namaPenunggak TEXT NOT NULL,
      jenisKewajiban TEXT NOT NULL,
      periodeTunggakan TEXT NOT NULL,
      nominalKewajiban INTEGER NOT NULL CHECK (nominalKewajiban > 0),
      nominalDibayar INTEGER NOT NULL DEFAULT 0 CHECK (nominalDibayar >= 0),
      sisaTunggakan INTEGER NOT NULL CHECK (sisaTunggakan >= 0),
      tanggalPencatatan TEXT NOT NULL,
      keterangan TEXT NOT NULL,
      statusPembayaran TEXT NOT NULL CHECK (statusPembayaran IN ('LUNAS', 'BELUM_LUNAS', 'MENUNGGAK_SEBAGIAN')),
      petugasId INTEGER NOT NULL,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      FOREIGN KEY (petugasId) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS inspections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nomorPemeriksaan TEXT NOT NULL UNIQUE,
      tanggalPemeriksaan TEXT NOT NULL,
      periodeLabel TEXT NOT NULL,
      pemeriksaId INTEGER NOT NULL,
      pemeriksaNama TEXT NOT NULL,
      hasilPemeriksaan TEXT NOT NULL CHECK (hasilPemeriksaan IN ('SESUAI', 'PERLU_PERHATIAN', 'TERDAPAT_SELISIH')),
      kesesuaianPenerimaan INTEGER NOT NULL DEFAULT 1,
      kesesuaianPengeluaran INTEGER NOT NULL DEFAULT 1,
      kesesuaianBukti INTEGER NOT NULL DEFAULT 1,
      kesesuaianBku INTEGER NOT NULL DEFAULT 1,
      kesesuaianKasTunai INTEGER NOT NULL DEFAULT 1,
      kesesuaianRekening INTEGER NOT NULL DEFAULT 1,
      kesesuaianSetoran INTEGER NOT NULL DEFAULT 1,
      selisihSaldo INTEGER NOT NULL DEFAULT 0,
      catatanTemuan TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      FOREIGN KEY (pemeriksaId) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS reconciliations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nomorRekonsiliasi TEXT NOT NULL UNIQUE,
      tanggal TEXT NOT NULL,
      periodeLabel TEXT NOT NULL,
      saldoKasAplikasi INTEGER NOT NULL,
      saldoKasFisik INTEGER NOT NULL,
      saldoBankAplikasi INTEGER NOT NULL,
      saldoBankMutasi INTEGER NOT NULL,
      selisihKas INTEGER NOT NULL,
      selisihBank INTEGER NOT NULL,
      penyebabSelisih TEXT NOT NULL,
      tindakLanjut TEXT NOT NULL,
      statusPenyelesaian TEXT NOT NULL CHECK (statusPenyelesaian IN ('BELUM_SELESAI', 'DALAM_PENELUSURAN', 'SELESAI')),
      pemeriksaId INTEGER NOT NULL,
      pemeriksaNama TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      FOREIGN KEY (pemeriksaId) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS transaction_revisions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entityType TEXT NOT NULL CHECK (entityType IN ('RECEIPT', 'EXPENSE', 'DEPOSIT', 'ARREAR')),
      entityId INTEGER NOT NULL,
      nomorReferensi TEXT NOT NULL,
      alasanPerubahan TEXT NOT NULL,
      dataSebelumJson TEXT NOT NULL,
      dataSesudahJson TEXT NOT NULL,
      changedById INTEGER NOT NULL,
      changedByName TEXT NOT NULL,
      createdAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      userId INTEGER,
      userName TEXT NOT NULL,
      role TEXT NOT NULL,
      aksi TEXT NOT NULL,
      modul TEXT NOT NULL,
      detail TEXT NOT NULL,
      createdAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS backups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      namaFile TEXT NOT NULL,
      tipeBackup TEXT NOT NULL CHECK (tipeBackup IN ('MANUAL', 'OTOMATIS')),
      ukuranBytes INTEGER NOT NULL,
      dibuatOleh TEXT NOT NULL,
      catatan TEXT NOT NULL,
      createdAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tipe TEXT NOT NULL CHECK (tipe IN ('PENERIMAAN', 'PENGELUARAN')),
      nama TEXT NOT NULL,
      deskripsi TEXT NOT NULL DEFAULT '',
      isActive INTEGER NOT NULL DEFAULT 1,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      UNIQUE (tipe, nama)
    );

    CREATE TABLE IF NOT EXISTS schedules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kodeJadwal TEXT NOT NULL UNIQUE,
      namaKegiatan TEXT NOT NULL,
      kategoriKegiatan TEXT NOT NULL,
      tanggal TEXT NOT NULL,
      waktuMulai TEXT NOT NULL,
      waktuSelesai TEXT NOT NULL,
      lokasi TEXT NOT NULL DEFAULT '',
      penanggungJawab TEXT NOT NULL,
      estimasiAnggaran INTEGER NOT NULL DEFAULT 0,
      frekuensi TEXT NOT NULL DEFAULT 'SEKALI' CHECK (frekuensi IN ('SEKALI', 'HARIAN', 'MINGGUAN', 'BULANAN', 'TAHUNAN')),
      status TEXT NOT NULL DEFAULT 'TERJADWAL' CHECK (status IN ('TERJADWAL', 'BERLANGSUNG', 'SELESAI', 'DITUNDA')),
      catatan TEXT NOT NULL DEFAULT '',
      petugasId INTEGER NOT NULL,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      FOREIGN KEY (petugasId) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      userId INTEGER NOT NULL,
      tokenHash TEXT NOT NULL UNIQUE,
      expiresAt TEXT NOT NULL,
      usedAt TEXT,
      requestedIp TEXT,
      createdAt TEXT NOT NULL,
      FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS duty_schedules (
      tanggal TEXT PRIMARY KEY,
      role TEXT,
      rolesJson TEXT NOT NULL DEFAULT '[]',
      isHoliday INTEGER NOT NULL DEFAULT 0,
      note TEXT NOT NULL DEFAULT '',
      updatedById INTEGER,
      updatedByName TEXT,
      updatedAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS task_handovers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tanggalAsal TEXT NOT NULL,
      tanggalTujuan TEXT NOT NULL,
      dariRole TEXT NOT NULL,
      dariNama TEXT NOT NULL,
      keRole TEXT,
      keRolesJson TEXT NOT NULL DEFAULT '[]',
      keNama TEXT NOT NULL,
      tipe TEXT NOT NULL DEFAULT 'SERAH_TERIMA' CHECK (tipe IN ('SERAH_TERIMA', 'GESER_OTOMATIS')),
      tasksJson TEXT NOT NULL,
      catatanUmum TEXT NOT NULL DEFAULT '',
      statusPenerimaan TEXT NOT NULL DEFAULT 'MENUNGGU' CHECK (statusPenerimaan IN ('MENUNGGU', 'DITERIMA')),
      diterimaOleh TEXT,
      diterimaAt TEXT,
      createdAt TEXT NOT NULL
    );
  `);

  // Safe column migration on deposits, receipts, expenses & reconciliations
  const depositCols = db.prepare('PRAGMA table_info(deposits)').all() as Array<{ name: string }>;
  if (!depositCols.some((c) => c.name === 'sumberDana')) {
    db.exec("ALTER TABLE deposits ADD COLUMN sumberDana TEXT NOT NULL DEFAULT 'KAS'");
  }
  for (const tbl of ['receipts', 'expenses', 'deposits'] as const) {
    const cols = db.prepare(`PRAGMA table_info(${tbl})`).all() as Array<{ name: string }>;
    const colNames = new Set(cols.map((c) => c.name));
    if (!colNames.has('isLocked')) {
      db.exec(`ALTER TABLE ${tbl} ADD COLUMN isLocked INTEGER NOT NULL DEFAULT 0`);
    }
    if (!colNames.has('lockedBy')) {
      db.exec(`ALTER TABLE ${tbl} ADD COLUMN lockedBy TEXT`);
    }
    if (!colNames.has('lockedAt')) {
      db.exec(`ALTER TABLE ${tbl} ADD COLUMN lockedAt TEXT`);
    }
  }
  const reconCols = db.prepare('PRAGMA table_info(reconciliations)').all() as Array<{ name: string }>;
  if (!reconCols.some((c) => c.name === 'pecahanKasJson')) {
    db.exec('ALTER TABLE reconciliations ADD COLUMN pecahanKasJson TEXT');
  }

  // Safe column migration on settings
  const settingsCols = db.prepare('PRAGMA table_info(settings)').all() as Array<{ name: string }>;
  const settingsColNames = new Set(settingsCols.map((c) => c.name));
  const settingsMigrations: Array<[string, string]> = [
    ['namaPetugas3', "ALTER TABLE settings ADD COLUMN namaPetugas3 TEXT NOT NULL DEFAULT 'Ustadz Mahmud Yunus'"],
    ['logoDataUrl', 'ALTER TABLE settings ADD COLUMN logoDataUrl TEXT'],
    ['judulHalamanAwal', "ALTER TABLE settings ADD COLUMN judulHalamanAwal TEXT NOT NULL DEFAULT 'Selamat Datang di Sistem Informasi Keuangan Bendahara'"],
    ['kalimatSambutan', "ALTER TABLE settings ADD COLUMN kalimatSambutan TEXT NOT NULL DEFAULT 'Assalamu''alaikum Warahmatullahi Wabarakatuh'"],
    ['pesanMotivasi', "ALTER TABLE settings ADD COLUMN pesanMotivasi TEXT NOT NULL DEFAULT 'Pengelolaan keuangan yang tertib, transparan, dan bertanggung jawab merupakan bagian dari menjaga amanah lembaga.'"],
    ['deskripsiAplikasi', "ALTER TABLE settings ADD COLUMN deskripsiAplikasi TEXT NOT NULL DEFAULT 'Sistem pembukuan bendahara pondok pesantren yang terintegrasi, akurat, mudah diaudit, dan mendukung pelaporan resmi secara berkelanjutan.'"],
    ['warnaUtama', "ALTER TABLE settings ADD COLUMN warnaUtama TEXT NOT NULL DEFAULT 'emerald'"],
    ['temaDefault', "ALTER TABLE settings ADD COLUMN temaDefault TEXT NOT NULL DEFAULT 'light'"],
    ['infoBendahara', "ALTER TABLE settings ADD COLUMN infoBendahara TEXT NOT NULL DEFAULT 'Bendahara Pondok Pesantren Nurul Hidayah Alkhodijiyyah'"],
    ['tampilGrafikDashboard', 'ALTER TABLE settings ADD COLUMN tampilGrafikDashboard INTEGER NOT NULL DEFAULT 1'],
    ['tampilTransaksiTerbaru', 'ALTER TABLE settings ADD COLUMN tampilTransaksiTerbaru INTEGER NOT NULL DEFAULT 1'],
    ['requirePasswordLogin', 'ALTER TABLE settings ADD COLUMN requirePasswordLogin INTEGER NOT NULL DEFAULT 0'],
    ['appPasscodeHash', 'ALTER TABLE settings ADD COLUMN appPasscodeHash TEXT'],
    ['appRecoveryEmail', 'ALTER TABLE settings ADD COLUMN appRecoveryEmail TEXT'],
    ['dutyMode', "ALTER TABLE settings ADD COLUMN dutyMode TEXT NOT NULL DEFAULT 'MANUAL'"],
    ['dutyRotationStartDate', "ALTER TABLE settings ADD COLUMN dutyRotationStartDate TEXT NOT NULL DEFAULT '2026-01-01'"],
  ];
  for (const [colName, sql] of settingsMigrations) {
    if (!settingsColNames.has(colName)) {
      db.exec(sql);
    }
  }
  db.exec("UPDATE settings SET dutyMode = 'MANUAL' WHERE dutyMode IS NULL OR dutyMode != 'MANUAL'");

  // Safe non-destructive migration for duty_schedules to support multi-officer, holiday, and note
  const dutyCols = db.prepare('PRAGMA table_info(duty_schedules)').all() as Array<{ name: string }>;
  if (!dutyCols.some((c) => c.name === 'rolesJson')) {
    db.exec(`
      BEGIN IMMEDIATE TRANSACTION;
      CREATE TABLE duty_schedules_v2 (
        tanggal TEXT PRIMARY KEY,
        role TEXT,
        rolesJson TEXT NOT NULL DEFAULT '[]',
        isHoliday INTEGER NOT NULL DEFAULT 0,
        note TEXT NOT NULL DEFAULT '',
        updatedById INTEGER,
        updatedByName TEXT,
        updatedAt TEXT NOT NULL
      );
      INSERT INTO duty_schedules_v2 (tanggal, role, rolesJson, isHoliday, note, updatedById, updatedByName, updatedAt)
      SELECT tanggal, role,
        CASE WHEN role IS NOT NULL AND role != '' THEN '["' || role || '"]' ELSE '[]' END,
        0, '', updatedById, updatedByName, updatedAt
      FROM duty_schedules;
      DROP TABLE duty_schedules;
      ALTER TABLE duty_schedules_v2 RENAME TO duty_schedules;
      COMMIT;
    `);
  }

  // Safe non-destructive migration for task_handovers to support multi-recipient / unset recipient
  const handoverCols = db.prepare('PRAGMA table_info(task_handovers)').all() as Array<{ name: string }>;
  if (!handoverCols.some((c) => c.name === 'keRolesJson')) {
    db.exec(`
      BEGIN IMMEDIATE TRANSACTION;
      CREATE TABLE task_handovers_v2 (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tanggalAsal TEXT NOT NULL,
        tanggalTujuan TEXT NOT NULL,
        dariRole TEXT NOT NULL,
        dariNama TEXT NOT NULL,
        keRole TEXT,
        keRolesJson TEXT NOT NULL DEFAULT '[]',
        keNama TEXT NOT NULL,
        tipe TEXT NOT NULL DEFAULT 'SERAH_TERIMA' CHECK (tipe IN ('SERAH_TERIMA', 'GESER_OTOMATIS')),
        tasksJson TEXT NOT NULL,
        catatanUmum TEXT NOT NULL DEFAULT '',
        statusPenerimaan TEXT NOT NULL DEFAULT 'MENUNGGU' CHECK (statusPenerimaan IN ('MENUNGGU', 'DITERIMA')),
        diterimaOleh TEXT,
        diterimaAt TEXT,
        createdAt TEXT NOT NULL
      );
      INSERT INTO task_handovers_v2 (
        id, tanggalAsal, tanggalTujuan, dariRole, dariNama, keRole, keRolesJson, keNama,
        tipe, tasksJson, catatanUmum, statusPenerimaan, diterimaOleh, diterimaAt, createdAt
      )
      SELECT
        id, tanggalAsal, tanggalTujuan, dariRole, dariNama, keRole,
        CASE WHEN keRole IS NOT NULL AND keRole != '' THEN '["' || keRole || '"]' ELSE '[]' END,
        keNama, tipe, tasksJson, catatanUmum, statusPenerimaan, diterimaOleh, diterimaAt, createdAt
      FROM task_handovers;
      DROP TABLE task_handovers;
      ALTER TABLE task_handovers_v2 RENAME TO task_handovers;
      COMMIT;
    `);
  }

  // Safe column migration on schedules for daily handover & rollover
  const scheduleCols = db.prepare('PRAGMA table_info(schedules)').all() as Array<{ name: string }>;
  const scheduleColNames = new Set(scheduleCols.map((c) => c.name));
  const scheduleMigrations: Array<[string, string]> = [
    ['originalTanggal', 'ALTER TABLE schedules ADD COLUMN originalTanggal TEXT'],
    ['limpahanDariNama', 'ALTER TABLE schedules ADD COLUMN limpahanDariNama TEXT'],
    ['limpahanDariTanggal', 'ALTER TABLE schedules ADD COLUMN limpahanDariTanggal TEXT'],
    ['catatanSerahTerima', "ALTER TABLE schedules ADD COLUMN catatanSerahTerima TEXT NOT NULL DEFAULT ''"],
    ['belumDiserahkan', 'ALTER TABLE schedules ADD COLUMN belumDiserahkan INTEGER NOT NULL DEFAULT 0'],
    ['lastRolloverDate', 'ALTER TABLE schedules ADD COLUMN lastRolloverDate TEXT'],
  ];
  for (const [colName, sql] of scheduleMigrations) {
    if (!scheduleColNames.has(colName)) {
      db.exec(sql);
    }
  }

  // Safe column migration on users for mustChangePassword, email & pinHash
  const userCols = db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
  const addedMustChangeCol = !userCols.some((c) => c.name === 'mustChangePassword');
  if (addedMustChangeCol) {
    db.exec('ALTER TABLE users ADD COLUMN mustChangePassword INTEGER NOT NULL DEFAULT 0');
  }
  if (!userCols.some((c) => c.name === 'email')) {
    db.exec('ALTER TABLE users ADD COLUMN email TEXT');
  }
  const addedPinCol = !userCols.some((c) => c.name === 'pinHash');
  if (addedPinCol) {
    db.exec('ALTER TABLE users ADD COLUMN pinHash TEXT');
  }
  db.exec(
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_unique ON users(LOWER(email)) WHERE email IS NOT NULL AND email != ''"
  );

  const now = new Date().toISOString();

  // Seed default & historical categories idempotently without disturbing existing records
  const catCountRow = db.prepare('SELECT COUNT(*) as cnt FROM categories').get() as { cnt: number };
  const insertCat = db.prepare(`
    INSERT OR IGNORE INTO categories (tipe, nama, deskripsi, isActive, createdAt, updatedAt)
    VALUES (?, ?, ?, 1, ?, ?)
  `);
  if (catCountRow.cnt === 0) {
    for (const nama of JENIS_PENERIMAAN_OPTIONS) {
      insertCat.run('PENERIMAAN', nama, `Kategori penerimaan ${nama}`, now, now);
    }
    for (const nama of KATEGORI_PENGELUARAN_OPTIONS) {
      insertCat.run('PENGELUARAN', nama, `Kategori pengeluaran ${nama}`, now, now);
    }
  }
  const usedReceiptCats = db.prepare('SELECT DISTINCT jenisPenerimaan as nama FROM receipts').all() as Array<{ nama: string }>;
  for (const r of usedReceiptCats) {
    if (r.nama?.trim()) insertCat.run('PENERIMAAN', r.nama.trim(), 'Kategori historis dari transaksi penerimaan', now, now);
  }
  const usedArrearCats = db.prepare('SELECT DISTINCT jenisKewajiban as nama FROM arrears').all() as Array<{ nama: string }>;
  for (const a of usedArrearCats) {
    if (a.nama?.trim()) insertCat.run('PENERIMAAN', a.nama.trim(), 'Kategori historis dari catatan tunggakan', now, now);
  }
  const usedExpenseCats = db.prepare('SELECT DISTINCT kategori as nama FROM expenses').all() as Array<{ nama: string }>;
  for (const e of usedExpenseCats) {
    if (e.nama?.trim()) insertCat.run('PENGELUARAN', e.nama.trim(), 'Kategori historis dari transaksi pengeluaran', now, now);
  }

  // Seed strictly 3 officer accounts if empty (never a 4th officer)
  // No hardcoded passwords: pinHash remains NULL until each officer claims a PIN via first-run setup.
  const userCountRow = db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number };
  if (userCountRow.cnt === 0) {
    const insertUser = db.prepare(`
      INSERT INTO users (username, passwordHash, namaLengkap, role, jabatan, isAdmin, mustChangePassword, createdAt)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertUser.run(
      'petugas1',
      hashPassword(crypto.randomBytes(24).toString('hex')),
      'Ustadz Ahmad Fauzan',
      'PETUGAS_1',
      'Bendahara Pondok Pesantren',
      0,
      0,
      now
    );
    insertUser.run(
      'petugas2',
      hashPassword(crypto.randomBytes(24).toString('hex')),
      'Ustadz Hendra Wijaya',
      'PETUGAS_2',
      'Bendahara Pondok Pesantren',
      0,
      0,
      now
    );
    insertUser.run(
      'petugas3',
      hashPassword(crypto.randomBytes(24).toString('hex')),
      'Ustadz Mahmud Yunus',
      'PETUGAS_3',
      'Bendahara Pondok Pesantren',
      1,
      0,
      now
    );
  } else {
    // Ensure PETUGAS_3 exists on upgraded 2-officer DBs without touching historical data
    const hasP3 = db.prepare("SELECT id FROM users WHERE role = 'PETUGAS_3'").get();
    if (!hasP3) {
      db.prepare(`
        INSERT INTO users (username, passwordHash, namaLengkap, role, jabatan, isAdmin, mustChangePassword, createdAt)
        VALUES (?, ?, ?, 'PETUGAS_3', ?, 1, 0, ?)
      `).run(
        'petugas3',
        hashPassword(crypto.randomBytes(24).toString('hex')),
        'Ustadz Mahmud Yunus',
        'Bendahara Pondok Pesantren',
        now
      );
    }
    // Hapus label pembagian tugas prosedur lama menjadi jabatan bendahara setara tanpa mengubah nama/sandi/transaksi
    db.prepare(`
      UPDATE users
      SET jabatan = 'Bendahara Pondok Pesantren'
      WHERE jabatan IN (
        'Penerimaan & Pencatatan Transaksi',
        'Rekapitulasi & Pembukuan Penerimaan',
        'Pengelolaan Kas, Bank, Pengeluaran & Laporan'
      )
    `).run();
    if (addedMustChangeCol) {
      db.prepare('UPDATE users SET mustChangePassword = 0').run();
    }
  }

  const settingsCount = db.prepare('SELECT COUNT(*) as cnt FROM settings').get() as { cnt: number };
  if (settingsCount.cnt === 0) {
    db.prepare(`
      INSERT INTO settings (
        id, namaPondok, alamatPondok, namaPengasuh, namaPetugas1, namaPetugas2, namaPetugas3,
        izinPetugas1Pengeluaran, rekeningBankUtama, autoBackupHari, lastBackupAt, logoDataUrl
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'Pondok Pesantren Nurul Hidayah Alkhodijiyyah',
      'Komplek Pendidikan Islam Nurul Hidayah Alkhodijiyyah',
      'KH. Pengasuh Pondok Pesantren',
      'Ustadz Ahmad Fauzan',
      'Ustadz Hendra Wijaya',
      'Ustadz Mahmud Yunus',
      0,
      'Bank Syariah Indonesia (BSI) — No. Rek 7123456789',
      3,
      null,
      null
    );
  }

  // Enable PIN prompt by default when introducing per-officer PIN hashes
  if (addedPinCol) {
    db.prepare('UPDATE settings SET requirePasswordLogin = 1 WHERE id = 1').run();
  }
}

export function getConfiguredEnvAppPasscode(): string {
  return (process.env.APP_PASSCODE || '').trim();
}

export function getAppPasscodeState(): {
  hasDbPasscode: boolean;
  hasAppPasscode: boolean;
  managedByEnv: boolean;
} {
  const row = db
    .prepare('SELECT appPasscodeHash FROM settings WHERE id = 1')
    .get() as { appPasscodeHash?: string | null } | undefined;
  const hasDbPasscode = Boolean(row?.appPasscodeHash && String(row.appPasscodeHash).trim());
  const managedByEnv = Boolean(getConfiguredEnvAppPasscode());
  return {
    hasDbPasscode,
    hasAppPasscode: managedByEnv || hasDbPasscode,
    managedByEnv,
  };
}

export function verifyAppPasscode(candidate: string): boolean {
  const envPasscode = getConfiguredEnvAppPasscode();
  if (envPasscode) {
    return verifyEnvPasscode(candidate, envPasscode);
  }
  const row = db
    .prepare('SELECT appPasscodeHash FROM settings WHERE id = 1')
    .get() as { appPasscodeHash?: string | null } | undefined;
  const storedHash = row?.appPasscodeHash ? String(row.appPasscodeHash).trim() : '';
  if (!storedHash) return false;
  return verifyPassword(candidate, storedHash);
}

export function listPublicPetugas(): PublicPetugasInfo[] {
  const rows = db
    .prepare(`
      SELECT role, namaLengkap, jabatan, isAdmin, pinHash
      FROM users
      ORDER BY CASE role
        WHEN 'PETUGAS_1' THEN 1
        WHEN 'PETUGAS_2' THEN 2
        ELSE 3
      END ASC
    `)
    .all() as Array<Record<string, unknown>>;

  return rows.map((row) => ({
    role: row.role as UserRole,
    namaLengkap: String(row.namaLengkap),
    jabatan: String(row.jabatan),
    isAdmin: Boolean(row.isAdmin),
    hasPin: Boolean(row.pinHash && String(row.pinHash).trim()),
  }));
}

export function getUserRecordByRole(
  role: UserRole
): (UserSessionInfo & { pinHash: string | null }) | null {
  const row = db
    .prepare('SELECT * FROM users WHERE role = ? LIMIT 1')
    .get(role) as Record<string, unknown> | undefined;
  if (!row) return null;
  const pinHash = row.pinHash ? String(row.pinHash).trim() : null;
  return {
    id: Number(row.id),
    username: String(row.username),
    email: row.email ? String(row.email) : null,
    namaLengkap: String(row.namaLengkap),
    role: row.role as UserRole,
    jabatan: String(row.jabatan),
    isAdmin: Boolean(row.isAdmin),
    mustChangePassword: false,
    hasPin: Boolean(pinHash),
    pinHash,
  };
}

export function getAppOperatorUser(): UserSessionInfo {
  const row = (db
    .prepare('SELECT * FROM users WHERE isAdmin = 1 ORDER BY id ASC LIMIT 1')
    .get() ||
    db.prepare('SELECT * FROM users ORDER BY id ASC LIMIT 1').get()) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    throw new Error('Data petugas bendahara belum tersedia.');
  }
  const pinHash = row.pinHash ? String(row.pinHash).trim() : '';
  return {
    id: Number(row.id),
    username: String(row.username),
    email: row.email ? String(row.email) : null,
    namaLengkap: String(row.namaLengkap),
    role: row.role as UserRole,
    jabatan: String(row.jabatan),
    isAdmin: Boolean(row.isAdmin),
    mustChangePassword: false,
    hasPin: Boolean(pinHash),
  };
}

export function getSettings(): AppSettings {
  const row = db.prepare('SELECT * FROM settings WHERE id = 1').get() as Record<string, unknown>;
  const allowedThemes: ThemeColorPreset[] = ['emerald', 'teal', 'sky', 'indigo', 'amber'];
  const rawWarna = String(row.warnaUtama || 'emerald') as ThemeColorPreset;
  const warnaUtama: ThemeColorPreset = allowedThemes.includes(rawWarna) ? rawWarna : 'emerald';
  const temaDefault: ThemeMode = row.temaDefault === 'dark' ? 'dark' : 'light';
  const passcodeState = getAppPasscodeState();

  return {
    namaPondok: String(row.namaPondok),
    alamatPondok: String(row.alamatPondok),
    namaPengasuh: String(row.namaPengasuh),
    namaPetugas1: String(row.namaPetugas1),
    namaPetugas2: String(row.namaPetugas2),
    namaPetugas3: String(row.namaPetugas3 || 'Ustadz Mahmud Yunus'),
    izinPetugas1Pengeluaran: Boolean(row.izinPetugas1Pengeluaran),
    rekeningBankUtama: String(row.rekeningBankUtama),
    autoBackupHari: Number(row.autoBackupHari),
    lastBackupAt: row.lastBackupAt ? String(row.lastBackupAt) : null,
    logoDataUrl: row.logoDataUrl ? String(row.logoDataUrl) : null,
    judulHalamanAwal: String(
      row.judulHalamanAwal || 'Selamat Datang di Sistem Informasi Keuangan Bendahara'
    ),
    kalimatSambutan: String(row.kalimatSambutan || "Assalamu'alaikum Warahmatullahi Wabarakatuh"),
    pesanMotivasi: String(
      row.pesanMotivasi ||
        'Pengelolaan keuangan yang tertib, transparan, dan bertanggung jawab merupakan bagian dari menjaga amanah lembaga.'
    ),
    deskripsiAplikasi: String(
      row.deskripsiAplikasi ||
        'Sistem pembukuan bendahara pondok pesantren yang terintegrasi, akurat, mudah diaudit, dan mendukung pelaporan resmi secara berkelanjutan.'
    ),
    warnaUtama,
    temaDefault,
    infoBendahara: String(
      row.infoBendahara || 'Bendahara Pondok Pesantren Nurul Hidayah Alkhodijiyyah'
    ),
    tampilGrafikDashboard:
      row.tampilGrafikDashboard === undefined ? true : Boolean(row.tampilGrafikDashboard),
    tampilTransaksiTerbaru:
      row.tampilTransaksiTerbaru === undefined ? true : Boolean(row.tampilTransaksiTerbaru),
    requirePasswordLogin:
      row.requirePasswordLogin === undefined ? false : Boolean(row.requirePasswordLogin),
    hasAppPasscode: passcodeState.hasAppPasscode,
    appPasscodeManagedByEnv: passcodeState.managedByEnv,
    appRecoveryEmail: row.appRecoveryEmail ? String(row.appRecoveryEmail) : null,
    dutyMode: row.dutyMode === 'MANUAL' ? 'MANUAL' : 'ROTASI',
    dutyRotationStartDate: String(row.dutyRotationStartDate || '2026-01-01'),
  };
}

export function getPublicBranding(): PublicBrandingInfo {
  const s = getSettings();
  return {
    namaPondok: s.namaPondok,
    alamatPondok: s.alamatPondok,
    logoDataUrl: s.logoDataUrl,
    judulHalamanAwal: s.judulHalamanAwal,
    kalimatSambutan: s.kalimatSambutan,
    pesanMotivasi: s.pesanMotivasi,
    deskripsiAplikasi: s.deskripsiAplikasi,
    warnaUtama: s.warnaUtama,
    temaDefault: s.temaDefault,
    infoBendahara: s.infoBendahara,
    requirePasswordLogin: s.requirePasswordLogin,
    hasAppPasscode: s.hasAppPasscode,
    appPasscodeManagedByEnv: s.appPasscodeManagedByEnv,
  };
}

export function getCategoryUsageCount(tipe: CategoryType, nama: string): number {
  if (tipe === 'PENERIMAAN') {
    const rCount = (
      db.prepare('SELECT COUNT(*) as cnt FROM receipts WHERE jenisPenerimaan = ?').get(nama) as {
        cnt: number;
      }
    ).cnt;
    const aCount = (
      db.prepare('SELECT COUNT(*) as cnt FROM arrears WHERE jenisKewajiban = ?').get(nama) as {
        cnt: number;
      }
    ).cnt;
    return rCount + aCount;
  }
  return (
    db.prepare('SELECT COUNT(*) as cnt FROM expenses WHERE kategori = ?').get(nama) as {
      cnt: number;
    }
  ).cnt;
}

export function mapCategory(row: Record<string, unknown>, includeUsage = true): CategoryRecord {
  const tipe = (row.tipe === 'PENGELUARAN' ? 'PENGELUARAN' : 'PENERIMAAN') as CategoryType;
  const nama = String(row.nama);
  return {
    id: Number(row.id),
    tipe,
    nama,
    deskripsi: String(row.deskripsi || ''),
    isActive: Boolean(row.isActive),
    usageCount: includeUsage ? getCategoryUsageCount(tipe, nama) : undefined,
    createdAt: String(row.createdAt),
    updatedAt: String(row.updatedAt),
  };
}

export function listCategoriesWithUsage(): CategoryRecord[] {
  const rows = db
    .prepare('SELECT * FROM categories ORDER BY tipe ASC, isActive DESC, nama ASC')
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => mapCategory(r, true));
}

export function mapUserSummary(row: Record<string, unknown>): UserAccountSummary {
  return {
    id: Number(row.id),
    username: String(row.username),
    email: row.email ? String(row.email) : null,
    namaLengkap: String(row.namaLengkap),
    role: row.role as UserRole,
    jabatan: String(row.jabatan),
    isAdmin: Boolean(row.isAdmin),
    mustChangePassword: Boolean(row.mustChangePassword),
    createdAt: String(row.createdAt),
  };
}

export function generateUniqueNumber(
  prefix: 'PNR' | 'PNG' | 'STR' | 'TNG' | 'PMR' | 'RKN' | 'JDW',
  tableName: 'receipts' | 'expenses' | 'deposits' | 'arrears' | 'inspections' | 'reconciliations' | 'schedules',
  columnName: string,
  dateStr: string
): string {
  const yyyymm = dateStr.slice(0, 7).replace('-', '');
  const likePattern = `${prefix}-${yyyymm}-%`;
  const rows = db
    .prepare(`SELECT ${columnName} as num FROM ${tableName} WHERE ${columnName} LIKE ?`)
    .all(likePattern) as Array<{ num: string }>;

  let maxSeq = 0;
  for (const r of rows) {
    const parts = r.num.split('-');
    const seq = Number(parts[2] || 0);
    if (Number.isFinite(seq) && seq > maxSeq) {
      maxSeq = seq;
    }
  }
  const nextSeq = String(maxSeq + 1).padStart(4, '0');
  return `${prefix}-${yyyymm}-${nextSeq}`;
}

export function logActivity(params: {
  userId: number | null;
  userName: string;
  role: string;
  aksi: string;
  modul: string;
  detail: string;
}): void {
  db.prepare(`
    INSERT INTO activity_logs (userId, userName, role, aksi, modul, detail, createdAt)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    params.userId,
    params.userName,
    params.role,
    params.aksi,
    params.modul,
    params.detail,
    new Date().toISOString()
  );
}

export function mapReceipt(row: Record<string, unknown>): ReceiptRecord {
  return {
    id: Number(row.id),
    nomorTransaksi: String(row.nomorTransaksi),
    tanggal: String(row.tanggal),
    namaPembayar: String(row.namaPembayar),
    keterangan: String(row.keterangan),
    jenisPenerimaan: String(row.jenisPenerimaan),
    periodePembayaran: String(row.periodePembayaran),
    nominal: Number(row.nominal),
    metodePembayaran: row.metodePembayaran as ReceiptRecord['metodePembayaran'],
    tujuanAkun: row.tujuanAkun as ReceiptRecord['tujuanAkun'],
    buktiNama: row.buktiNama ? String(row.buktiNama) : null,
    buktiDataUrl: row.buktiDataUrl ? String(row.buktiDataUrl) : null,
    petugasId: Number(row.petugasId),
    petugasNama: String(row.petugasNama),
    statusVerifikasi: row.statusVerifikasi as ReceiptRecord['statusVerifikasi'],
    verifiedBy: row.verifiedBy ? String(row.verifiedBy) : null,
    verifiedAt: row.verifiedAt ? String(row.verifiedAt) : null,
    catatanVerifikasi: row.catatanVerifikasi ? String(row.catatanVerifikasi) : null,
    isVoided: Boolean(row.isVoided),
    isLocked: Boolean(row.isLocked),
    lockedBy: row.lockedBy ? String(row.lockedBy) : null,
    lockedAt: row.lockedAt ? String(row.lockedAt) : null,
    createdAt: String(row.createdAt),
    updatedAt: String(row.updatedAt),
  };
}

export function mapExpense(row: Record<string, unknown>): ExpenseRecord {
  return {
    id: Number(row.id),
    nomorTransaksi: String(row.nomorTransaksi),
    tanggal: String(row.tanggal),
    kategori: String(row.kategori),
    uraian: String(row.uraian),
    nominal: Number(row.nominal),
    sumberDana: row.sumberDana as ExpenseRecord['sumberDana'],
    penerimaDana: String(row.penerimaDana),
    buktiNama: row.buktiNama ? String(row.buktiNama) : null,
    buktiDataUrl: row.buktiDataUrl ? String(row.buktiDataUrl) : null,
    petugasId: Number(row.petugasId),
    petugasNama: String(row.petugasNama),
    statusPemeriksaan: row.statusPemeriksaan as ExpenseRecord['statusPemeriksaan'],
    verifiedBy: row.verifiedBy ? String(row.verifiedBy) : null,
    verifiedAt: row.verifiedAt ? String(row.verifiedAt) : null,
    catatanPemeriksaan: row.catatanPemeriksaan ? String(row.catatanPemeriksaan) : null,
    isVoided: Boolean(row.isVoided),
    isLocked: Boolean(row.isLocked),
    lockedBy: row.lockedBy ? String(row.lockedBy) : null,
    lockedAt: row.lockedAt ? String(row.lockedAt) : null,
    createdAt: String(row.createdAt),
    updatedAt: String(row.updatedAt),
  };
}

export function mapDeposit(row: Record<string, unknown>): DepositRecord {
  return {
    id: Number(row.id),
    nomorSetoran: String(row.nomorSetoran),
    tanggal: String(row.tanggal),
    nominal: Number(row.nominal),
    sumberDana: row.sumberDana === 'BANK' ? 'BANK' : 'KAS',
    rekeningTujuan: String(row.rekeningTujuan),
    buktiNama: row.buktiNama ? String(row.buktiNama) : null,
    buktiDataUrl: row.buktiDataUrl ? String(row.buktiDataUrl) : null,
    petugasId: Number(row.petugasId),
    petugasPenyetor: String(row.petugasPenyetor),
    keterangan: String(row.keterangan),
    statusPemeriksaan: row.statusPemeriksaan as DepositRecord['statusPemeriksaan'],
    verifiedBy: row.verifiedBy ? String(row.verifiedBy) : null,
    verifiedAt: row.verifiedAt ? String(row.verifiedAt) : null,
    catatanPemeriksaan: row.catatanPemeriksaan ? String(row.catatanPemeriksaan) : null,
    isLocked: Boolean(row.isLocked),
    lockedBy: row.lockedBy ? String(row.lockedBy) : null,
    lockedAt: row.lockedAt ? String(row.lockedAt) : null,
    createdAt: String(row.createdAt),
    updatedAt: String(row.updatedAt),
  };
}

export function mapArrear(row: Record<string, unknown>): ArrearsRecord {
  return {
    id: Number(row.id),
    nomorCatatan: String(row.nomorCatatan),
    namaPenunggak: String(row.namaPenunggak),
    jenisKewajiban: String(row.jenisKewajiban),
    periodeTunggakan: String(row.periodeTunggakan),
    nominalKewajiban: Number(row.nominalKewajiban),
    nominalDibayar: Number(row.nominalDibayar),
    sisaTunggakan: Number(row.sisaTunggakan),
    tanggalPencatatan: String(row.tanggalPencatatan),
    keterangan: String(row.keterangan),
    statusPembayaran: row.statusPembayaran as ArrearsRecord['statusPembayaran'],
    petugasId: Number(row.petugasId),
    createdAt: String(row.createdAt),
    updatedAt: String(row.updatedAt),
  };
}

export function mapInspection(row: Record<string, unknown>): InspectionRecord {
  return {
    id: Number(row.id),
    nomorPemeriksaan: String(row.nomorPemeriksaan),
    tanggalPemeriksaan: String(row.tanggalPemeriksaan),
    periodeLabel: String(row.periodeLabel),
    pemeriksaId: Number(row.pemeriksaId),
    pemeriksaNama: String(row.pemeriksaNama),
    hasilPemeriksaan: row.hasilPemeriksaan as InspectionRecord['hasilPemeriksaan'],
    kesesuaianPenerimaan: Boolean(row.kesesuaianPenerimaan),
    kesesuaianPengeluaran: Boolean(row.kesesuaianPengeluaran),
    kesesuaianBukti: Boolean(row.kesesuaianBukti),
    kesesuaianBku: Boolean(row.kesesuaianBku),
    kesesuaianKasTunai: Boolean(row.kesesuaianKasTunai),
    kesesuaianRekening: Boolean(row.kesesuaianRekening),
    kesesuaianSetoran: Boolean(row.kesesuaianSetoran),
    selisihSaldo: Number(row.selisihSaldo),
    catatanTemuan: String(row.catatanTemuan),
    createdAt: String(row.createdAt),
  };
}

export function mapReconciliation(row: Record<string, unknown>): ReconciliationRecord {
  return {
    id: Number(row.id),
    nomorRekonsiliasi: String(row.nomorRekonsiliasi),
    tanggal: String(row.tanggal),
    periodeLabel: String(row.periodeLabel),
    saldoKasAplikasi: Number(row.saldoKasAplikasi),
    saldoKasFisik: Number(row.saldoKasFisik),
    pecahanKasJson: row.pecahanKasJson ? String(row.pecahanKasJson) : null,
    saldoBankAplikasi: Number(row.saldoBankAplikasi),
    saldoBankMutasi: Number(row.saldoBankMutasi),
    selisihKas: Number(row.selisihKas),
    selisihBank: Number(row.selisihBank),
    penyebabSelisih: String(row.penyebabSelisih),
    tindakLanjut: String(row.tindakLanjut),
    statusPenyelesaian: row.statusPenyelesaian as ReconciliationRecord['statusPenyelesaian'],
    pemeriksaId: Number(row.pemeriksaId),
    pemeriksaNama: String(row.pemeriksaNama),
    createdAt: String(row.createdAt),
    updatedAt: String(row.updatedAt),
  };
}

export function mapSchedule(row: Record<string, unknown>): ScheduleRecord {
  const allowedStatus: ScheduleStatus[] = ['TERJADWAL', 'BERLANGSUNG', 'SELESAI', 'DITUNDA'];
  const allowedFreq: ScheduleFrequency[] = ['SEKALI', 'HARIAN', 'MINGGUAN', 'BULANAN', 'TAHUNAN'];
  const status = allowedStatus.includes(row.status as ScheduleStatus)
    ? (row.status as ScheduleStatus)
    : 'TERJADWAL';
  const frekuensi = allowedFreq.includes(row.frekuensi as ScheduleFrequency)
    ? (row.frekuensi as ScheduleFrequency)
    : 'SEKALI';

  return {
    id: Number(row.id),
    kodeJadwal: String(row.kodeJadwal),
    namaKegiatan: String(row.namaKegiatan),
    kategoriKegiatan: String(row.kategoriKegiatan),
    tanggal: String(row.tanggal),
    waktuMulai: String(row.waktuMulai || '08:00'),
    waktuSelesai: String(row.waktuSelesai || '09:00'),
    lokasi: String(row.lokasi || ''),
    penanggungJawab: String(row.penanggungJawab || ''),
    estimasiAnggaran: Number(row.estimasiAnggaran || 0),
    frekuensi,
    status,
    catatan: String(row.catatan || ''),
    petugasId: Number(row.petugasId),
    originalTanggal: row.originalTanggal ? String(row.originalTanggal) : null,
    limpahanDariNama: row.limpahanDariNama ? String(row.limpahanDariNama) : null,
    limpahanDariTanggal: row.limpahanDariTanggal ? String(row.limpahanDariTanggal) : null,
    catatanSerahTerima: String(row.catatanSerahTerima || ''),
    belumDiserahkan: Boolean(row.belumDiserahkan),
    lastRolloverDate: row.lastRolloverDate ? String(row.lastRolloverDate) : null,
    createdAt: String(row.createdAt),
    updatedAt: String(row.updatedAt),
  };
}

export function listDutyOverrides(): DutyScheduleOverride[] {
  const rows = db
    .prepare('SELECT * FROM duty_schedules ORDER BY tanggal ASC')
    .all() as Array<Record<string, unknown>>;
  return rows.map((row) => {
    let parsedRoles: UserRole[] = [];
    try {
      const raw = row.rolesJson ? JSON.parse(String(row.rolesJson)) : null;
      if (Array.isArray(raw)) {
        parsedRoles = normalizeDutyRoles(raw);
      }
    } catch {
      parsedRoles = [];
    }
    if (parsedRoles.length === 0 && !row.isHoliday && row.role) {
      parsedRoles = normalizeDutyRoles([String(row.role)]);
    }
    const isHoliday = Boolean(row.isHoliday) || parsedRoles.length === 0;
    return {
      tanggal: String(row.tanggal),
      roles: isHoliday ? [] : parsedRoles,
      role: isHoliday ? null : parsedRoles[0] || null,
      isHoliday,
      note: String(row.note || ''),
      updatedByName: row.updatedByName ? String(row.updatedByName) : null,
      updatedAt: String(row.updatedAt),
    };
  });
}

export function getDutyAssignmentForDate(dateIso: string): DutyAssignmentInfo {
  const officers = listPublicPetugas();
  const entries = listDutyOverrides();
  return resolveDutyOfficer({
    dateIso,
    entries,
    officers,
  });
}

export function getHandoverTargetForToday(todayIso = getLocalTodayIso()): HandoverTargetInfo {
  const officers = listPublicPetugas();
  const entries = listDutyOverrides();
  return resolveHandoverTarget({
    todayIso,
    entries,
    officers,
  });
}

export function mapTaskHandover(row: Record<string, unknown>): TaskHandoverRecord {
  let items: TaskHandoverItem[] = [];
  try {
    const parsed = JSON.parse(String(row.tasksJson || '[]'));
    if (Array.isArray(parsed)) {
      items = parsed as TaskHandoverItem[];
    }
  } catch {
    items = [];
  }
  let keRoles: UserRole[] = [];
  try {
    const parsedRoles = JSON.parse(String(row.keRolesJson || '[]'));
    if (Array.isArray(parsedRoles)) {
      keRoles = normalizeDutyRoles(parsedRoles);
    }
  } catch {
    keRoles = [];
  }
  const legacyKeRole = row.keRole ? (String(row.keRole) as UserRole) : null;
  if (keRoles.length === 0 && legacyKeRole && ['PETUGAS_1', 'PETUGAS_2', 'PETUGAS_3'].includes(legacyKeRole)) {
    keRoles = [legacyKeRole];
  }

  return {
    id: Number(row.id),
    tanggalAsal: String(row.tanggalAsal),
    tanggalTujuan: String(row.tanggalTujuan),
    dariRole: String(row.dariRole) as UserRole | 'SISTEM',
    dariNama: String(row.dariNama),
    keRole: keRoles[0] || null,
    keRoles,
    keNama: String(row.keNama),
    tipe: row.tipe === 'GESER_OTOMATIS' ? 'GESER_OTOMATIS' : 'SERAH_TERIMA',
    items,
    catatanUmum: String(row.catatanUmum || ''),
    statusPenerimaan: row.statusPenerimaan === 'DITERIMA' ? 'DITERIMA' : 'MENUNGGU',
    diterimaOleh: row.diterimaOleh ? String(row.diterimaOleh) : null,
    diterimaAt: row.diterimaAt ? String(row.diterimaAt) : null,
    createdAt: String(row.createdAt),
  };
}

export function listTaskHandovers(filters?: {
  dateFrom?: string;
  dateTo?: string;
}): TaskHandoverRecord[] {
  const where: string[] = [];
  const params: string[] = [];
  if (filters?.dateFrom) {
    where.push('tanggalTujuan >= ?');
    params.push(filters.dateFrom);
  }
  if (filters?.dateTo) {
    where.push('tanggalTujuan <= ?');
    params.push(filters.dateTo);
  }
  const sql = `SELECT * FROM task_handovers ${
    where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''
  } ORDER BY tanggalTujuan DESC, id DESC`;
  const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
  return rows.map(mapTaskHandover);
}

export function getPendingHandoversByRole(): Record<UserRole, TaskHandoverRecord[]> {
  const rows = db
    .prepare(
      "SELECT * FROM task_handovers WHERE statusPenerimaan = 'MENUNGGU' ORDER BY tanggalTujuan DESC, id DESC"
    )
    .all() as Array<Record<string, unknown>>;
  const grouped: Record<UserRole, TaskHandoverRecord[]> = {
    PETUGAS_1: [],
    PETUGAS_2: [],
    PETUGAS_3: [],
  };
  for (const row of rows) {
    const rec = mapTaskHandover(row);
    const targetRoles: UserRole[] =
      rec.keRoles.length > 0 ? rec.keRoles : ['PETUGAS_1', 'PETUGAS_2', 'PETUGAS_3'];
    for (const r of targetRoles) {
      if (grouped[r]) {
        grouped[r].push(rec);
      }
    }
  }
  return grouped;
}

export function autoRolloverForgottenTasks(todayIso = getLocalTodayIso()): number {
  const overdueRows = db
    .prepare(
      `SELECT * FROM schedules
       WHERE tanggal < ?
         AND status != 'SELESAI'
         AND (lastRolloverDate IS NULL OR lastRolloverDate < ?)
       ORDER BY tanggal ASC, waktuMulai ASC, id ASC`
    )
    .all(todayIso, todayIso) as Array<Record<string, unknown>>;

  if (overdueRows.length === 0) return 0;

  const officers = listPublicPetugas();
  const entries = listDutyOverrides();

  const toDuty = resolveDutyOfficer({
    dateIso: todayIso,
    entries,
    officers,
  });

  const now = new Date().toISOString();
  const byOriginDate = new Map<string, ScheduleRecord[]>();
  for (const row of overdueRows) {
    const sch = mapSchedule(row);
    const arr = byOriginDate.get(sch.tanggal) || [];
    arr.push(sch);
    byOriginDate.set(sch.tanggal, arr);
  }

  db.exec('BEGIN IMMEDIATE TRANSACTION;');
  try {
    const updateStmt = db.prepare(`
      UPDATE schedules
      SET tanggal = ?,
          originalTanggal = COALESCE(originalTanggal, ?),
          belumDiserahkan = 1,
          lastRolloverDate = ?,
          updatedAt = ?
      WHERE id = ?
    `);

    const insertHandoverStmt = db.prepare(`
      INSERT INTO task_handovers (
        tanggalAsal, tanggalTujuan, dariRole, dariNama, keRole, keRolesJson, keNama,
        tipe, tasksJson, catatanUmum, statusPenerimaan, createdAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'GESER_OTOMATIS', ?, ?, 'MENUNGGU', ?)
    `);

    const toRolesJson = JSON.stringify(toDuty.roles);
    const toNama = toDuty.roles.length > 0 ? toDuty.namaLengkap : 'Belum Ditentukan';

    for (const [originDate, group] of byOriginDate.entries()) {
      const fromDuty = resolveDutyOfficer({
        dateIso: originDate,
        entries,
        officers,
      });

      const items: TaskHandoverItem[] = [];
      for (const sch of group) {
        const earliestDate = sch.originalTanggal || sch.tanggal;
        const overdueDays = Math.max(1, diffDaysIso(earliestDate, todayIso));
        updateStmt.run(todayIso, earliestDate, todayIso, now, sch.id);
        items.push({
          scheduleId: sch.id,
          kodeJadwal: sch.kodeJadwal,
          namaKegiatan: sch.namaKegiatan,
          kategoriKegiatan: sch.kategoriKegiatan,
          waktuMulai: sch.waktuMulai,
          waktuSelesai: sch.waktuSelesai,
          aksi: 'GESER_OTOMATIS',
          catatan: 'Belum diserahkan pada akhir tugas; digeser otomatis oleh sistem.',
          tanggalAsal: originDate,
          originalTanggal: earliestDate,
          overdueDays,
        });
      }

      insertHandoverStmt.run(
        originDate,
        todayIso,
        fromDuty.role || 'SISTEM',
        fromDuty.roles.length > 0 ? fromDuty.namaLengkap : group[0]?.penanggungJawab || 'Petugas Sebelumnya',
        toDuty.role,
        toRolesJson,
        toNama,
        JSON.stringify(items),
        `Pengaman otomatis: ${items.length} tugas dari ${originDate} belum diserahkan dan digeser ke ${todayIso}.`,
        now
      );

      logActivity({
        userId: null,
        userName: 'Sistem Otomatis',
        role: 'SISTEM',
        aksi: 'GESER_OTOMATIS',
        modul: 'Jadwal Kegiatan',
        detail: `${items.length} tugas belum selesai dari ${originDate} (${items
          .map((i) => i.kodeJadwal)
          .join(', ')}) belum diserahkan dan otomatis digeser ke ${todayIso} (${toNama}).`,
      });
    }

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  return overdueRows.length;
}

export function mapRevision(row: Record<string, unknown>): RevisionLog {
  return {
    id: Number(row.id),
    entityType: row.entityType as RevisionLog['entityType'],
    entityId: Number(row.entityId),
    nomorReferensi: String(row.nomorReferensi),
    alasanPerubahan: String(row.alasanPerubahan),
    dataSebelumJson: String(row.dataSebelumJson),
    dataSesudahJson: String(row.dataSesudahJson),
    changedById: Number(row.changedById),
    changedByName: String(row.changedByName),
    createdAt: String(row.createdAt),
  };
}

export function mapActivityLog(row: Record<string, unknown>): ActivityLog {
  return {
    id: Number(row.id),
    userId: row.userId !== null ? Number(row.userId) : null,
    userName: String(row.userName),
    role: String(row.role),
    aksi: String(row.aksi),
    modul: String(row.modul),
    detail: String(row.detail),
    createdAt: String(row.createdAt),
  };
}

export function mapBackup(row: Record<string, unknown>): BackupRecord {
  return {
    id: Number(row.id),
    namaFile: String(row.namaFile),
    tipeBackup: row.tipeBackup as BackupRecord['tipeBackup'],
    ukuranBytes: Number(row.ukuranBytes),
    dibuatOleh: String(row.dibuatOleh),
    catatan: String(row.catatan),
    createdAt: String(row.createdAt),
  };
}

export function createJsonBackupSnapshot(params: {
  tipeBackup: 'MANUAL' | 'OTOMATIS';
  dibuatOleh: string;
  catatan: string;
}): BackupRecord {
  const now = new Date().toISOString();
  const stamp = now.replace(/[:.]/g, '-').slice(0, 19);
  const namaFile = `backup-pondok-${stamp}.json`;
  const filePath = path.join(BACKUP_DIR, namaFile);

  const rawSettings = db.prepare('SELECT * FROM settings WHERE id = 1').get() as
    | Record<string, unknown>
    | undefined;
  const safeSettings = rawSettings ? { ...rawSettings } : undefined;
  if (safeSettings) {
    delete safeSettings.appPasscodeHash;
    delete safeSettings.appRecoveryEmail;
  }

  const snapshot = {
    meta: {
      aplikasi: 'Sistem Keuangan Bendahara Pondok Pesantren Nurul Hidayah Alkhodijiyyah',
      versiSkema: 4,
      createdAt: now,
      dibuatOleh: params.dibuatOleh,
      catatan: params.catatan,
    },
    settings: safeSettings,
    categories: db.prepare('SELECT * FROM categories ORDER BY id ASC').all(),
    receipts: db.prepare('SELECT * FROM receipts ORDER BY id ASC').all(),
    expenses: db.prepare('SELECT * FROM expenses ORDER BY id ASC').all(),
    deposits: db.prepare('SELECT * FROM deposits ORDER BY id ASC').all(),
    arrears: db.prepare('SELECT * FROM arrears ORDER BY id ASC').all(),
    inspections: db.prepare('SELECT * FROM inspections ORDER BY id ASC').all(),
    reconciliations: db.prepare('SELECT * FROM reconciliations ORDER BY id ASC').all(),
    schedules: db.prepare('SELECT * FROM schedules ORDER BY id ASC').all(),
    duty_schedules: db.prepare('SELECT * FROM duty_schedules ORDER BY tanggal ASC').all(),
    task_handovers: db.prepare('SELECT * FROM task_handovers ORDER BY id ASC').all(),
    transaction_revisions: db.prepare('SELECT * FROM transaction_revisions ORDER BY id ASC').all(),
    activity_logs: db.prepare('SELECT * FROM activity_logs ORDER BY id ASC').all(),
  };

  const jsonStr = JSON.stringify(snapshot, null, 2);
  fs.writeFileSync(filePath, jsonStr, 'utf-8');
  const ukuranBytes = Buffer.byteLength(jsonStr, 'utf-8');

  const res = db
    .prepare(`
      INSERT INTO backups (namaFile, tipeBackup, ukuranBytes, dibuatOleh, catatan, createdAt)
      VALUES (?, ?, ?, ?, ?, ?)
    `)
    .run(namaFile, params.tipeBackup, ukuranBytes, params.dibuatOleh, params.catatan, now);

  db.prepare('UPDATE settings SET lastBackupAt = ? WHERE id = 1').run(now);

  return {
    id: Number(res.lastInsertRowid),
    namaFile,
    tipeBackup: params.tipeBackup,
    ukuranBytes,
    dibuatOleh: params.dibuatOleh,
    catatan: params.catatan,
    createdAt: now,
  };
}

export function getUserBySessionToken(rawToken: string): UserSessionInfo | null {
  const tokenHash = hashSessionToken(rawToken, getAuthSecret());
  const row = db
    .prepare(`
      SELECT u.id, u.username, u.email, u.namaLengkap, u.role, u.jabatan, u.isAdmin, u.mustChangePassword, u.pinHash, s.token, s.expiresAt
      FROM sessions s
      JOIN users u ON u.id = s.userId
      WHERE s.token = ?
    `)
    .get(tokenHash) as Record<string, unknown> | undefined;

  if (!row) return null;
  if (new Date(String(row.expiresAt)).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(String(row.token));
    return null;
  }

  return {
    id: Number(row.id),
    username: String(row.username),
    email: row.email ? String(row.email) : null,
    namaLengkap: String(row.namaLengkap),
    role: row.role as UserRole,
    jabatan: String(row.jabatan),
    isAdmin: Boolean(row.isAdmin),
    mustChangePassword: false,
    hasPin: Boolean(row.pinHash && String(row.pinHash).trim()),
  };
}

export function createPasswordResetTokenRecord(params: {
  userId: number;
  requestedIp: string;
  ttlMinutes?: number;
}): { rawToken: string; expiresAt: string } {
  const ttlMinutes = Math.max(5, Math.min(60, params.ttlMinutes ?? 15));
  const rawToken = generateSecureToken(32);
  const tokenHash = hashResetToken(rawToken, getAuthSecret());
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000).toISOString();

  db.exec('BEGIN IMMEDIATE TRANSACTION;');
  try {
    // Invalidate any prior unused reset tokens for the same officer
    db.prepare(
      'UPDATE password_reset_tokens SET usedAt = ? WHERE userId = ? AND usedAt IS NULL'
    ).run(now, params.userId);

    db.prepare(`
      INSERT INTO password_reset_tokens (userId, tokenHash, expiresAt, usedAt, requestedIp, createdAt)
      VALUES (?, ?, ?, NULL, ?, ?)
    `).run(params.userId, tokenHash, expiresAt, params.requestedIp, now);

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  return { rawToken, expiresAt };
}

export function validatePasswordResetTokenRecord(rawToken: string): boolean {
  const trimmed = rawToken.trim();
  if (!trimmed || trimmed.length < 20) return false;
  const tokenHash = hashResetToken(trimmed, getAuthSecret());
  const now = new Date().toISOString();
  const row = db
    .prepare(`
      SELECT id FROM password_reset_tokens
      WHERE tokenHash = ? AND usedAt IS NULL AND expiresAt > ?
    `)
    .get(tokenHash, now) as { id: number } | undefined;
  return Boolean(row);
}

export function consumePasswordResetTokenRecord(params: {
  rawToken: string;
  newPassword: string;
}): { ok: true; userId: number; userName: string; role: UserRole } | { ok: false; error: string } {
  const trimmed = params.rawToken.trim();
  if (!trimmed || trimmed.length < 20) {
    return { ok: false, error: 'Token reset kata sandi tidak valid atau sudah kedaluwarsa.' };
  }

  const tokenHash = hashResetToken(trimmed, getAuthSecret());
  const now = new Date().toISOString();

  db.exec('BEGIN IMMEDIATE TRANSACTION;');
  try {
    const tokenRow = db
      .prepare(`
        SELECT prt.id, prt.userId, u.namaLengkap, u.role
        FROM password_reset_tokens prt
        JOIN users u ON u.id = prt.userId
        WHERE prt.tokenHash = ? AND prt.usedAt IS NULL AND prt.expiresAt > ?
      `)
      .get(tokenHash, now) as
      | { id: number; userId: number; namaLengkap: string; role: UserRole }
      | undefined;

    if (!tokenRow) {
      db.exec('ROLLBACK;');
      return {
        ok: false,
        error: 'Token reset kata sandi tidak valid, sudah digunakan, atau telah kedaluwarsa.',
      };
    }

    const claim = db
      .prepare(`
        UPDATE password_reset_tokens
        SET usedAt = ?
        WHERE id = ? AND usedAt IS NULL AND expiresAt > ?
      `)
      .run(now, tokenRow.id, now);

    if (claim.changes !== 1) {
      db.exec('ROLLBACK;');
      return {
        ok: false,
        error: 'Token reset kata sandi sudah pernah digunakan.',
      };
    }

    // Invalidate all remaining unused reset tokens for this user
    db.prepare('UPDATE password_reset_tokens SET usedAt = ? WHERE userId = ? AND usedAt IS NULL').run(
      now,
      tokenRow.userId
    );

    // Update officer PIN hash & revoke active sessions for this officer
    const nextHash = hashPassword(params.newPassword);
    db.prepare('UPDATE users SET pinHash = ?, passwordHash = ?, mustChangePassword = 0 WHERE id = ?').run(
      nextHash,
      nextHash,
      tokenRow.userId
    );
    db.prepare('DELETE FROM sessions WHERE userId = ?').run(tokenRow.userId);

    db.exec('COMMIT;');
    return {
      ok: true,
      userId: tokenRow.userId,
      userName: tokenRow.namaLengkap,
      role: tokenRow.role,
    };
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

export function verifyBackupSnapshotIntegrity(snapshot: unknown): BackupIntegrityReport {
  const issues: string[] = [];
  if (!snapshot || typeof snapshot !== 'object') {
    return {
      valid: false,
      issues: ['Struktur file backup bukan objek JSON yang valid.'],
      meta: {},
      summary: {
        receiptsCount: 0,
        expensesCount: 0,
        depositsCount: 0,
        arrearsCount: 0,
        inspectionsCount: 0,
        reconciliationsCount: 0,
        totalPenerimaanVerified: 0,
        totalPengeluaranVerified: 0,
        saldoKas: 0,
        saldoBank: 0,
        totalSaldo: 0,
      },
    };
  }

  const obj = snapshot as Record<string, unknown>;
  const metaRaw = (obj.meta && typeof obj.meta === 'object' ? obj.meta : {}) as Record<string, unknown>;
  const requiredArrays = ['receipts', 'expenses', 'deposits', 'arrears'] as const;
  for (const key of requiredArrays) {
    if (!Array.isArray(obj[key])) {
      issues.push(`Tabel wajib '${key}' tidak ditemukan atau bukan array.`);
    }
  }

  const rawReceipts = Array.isArray(obj.receipts) ? (obj.receipts as Array<Record<string, unknown>>) : [];
  const rawExpenses = Array.isArray(obj.expenses) ? (obj.expenses as Array<Record<string, unknown>>) : [];
  const rawDeposits = Array.isArray(obj.deposits) ? (obj.deposits as Array<Record<string, unknown>>) : [];
  const rawArrears = Array.isArray(obj.arrears) ? (obj.arrears as Array<Record<string, unknown>>) : [];
  const rawInspections = Array.isArray(obj.inspections) ? (obj.inspections as Array<Record<string, unknown>>) : [];
  const rawReconciliations = Array.isArray(obj.reconciliations) ? (obj.reconciliations as Array<Record<string, unknown>>) : [];

  const seenReceiptNums = new Set<string>();
  for (const r of rawReceipts) {
    const num = String(r.nomorTransaksi || '');
    if (!num) issues.push('Terdapat baris penerimaan tanpa nomorTransaksi.');
    else if (seenReceiptNums.has(num)) issues.push(`Nomor transaksi penerimaan ganda: ${num}`);
    seenReceiptNums.add(num);
    if (!Number.isFinite(Number(r.nominal)) || Number(r.nominal) <= 0) {
      issues.push(`Nominal penerimaan tidak valid pada ${num || 'baris tanpa nomor'}.`);
    }
  }

  const seenExpenseNums = new Set<string>();
  for (const e of rawExpenses) {
    const num = String(e.nomorTransaksi || '');
    if (!num) issues.push('Terdapat baris pengeluaran tanpa nomorTransaksi.');
    else if (seenExpenseNums.has(num)) issues.push(`Nomor transaksi pengeluaran ganda: ${num}`);
    seenExpenseNums.add(num);
    if (!Number.isFinite(Number(e.nominal)) || Number(e.nominal) <= 0) {
      issues.push(`Nominal pengeluaran tidak valid pada ${num || 'baris tanpa nomor'}.`);
    }
  }

  const receipts = rawReceipts.map(mapReceipt);
  const expenses = rawExpenses.map(mapExpense);
  const deposits = rawDeposits.map(mapDeposit);
  const bal = computeBalances({ receipts, expenses, deposits });

  return {
    valid: issues.length === 0,
    issues,
    meta: {
      aplikasi: metaRaw.aplikasi ? String(metaRaw.aplikasi) : undefined,
      createdAt: metaRaw.createdAt ? String(metaRaw.createdAt) : undefined,
      dibuatOleh: metaRaw.dibuatOleh ? String(metaRaw.dibuatOleh) : undefined,
    },
    summary: {
      receiptsCount: receipts.length,
      expensesCount: expenses.length,
      depositsCount: deposits.length,
      arrearsCount: rawArrears.length,
      inspectionsCount: rawInspections.length,
      reconciliationsCount: rawReconciliations.length,
      totalPenerimaanVerified: bal.totalPenerimaan,
      totalPengeluaranVerified: bal.totalPengeluaran,
      saldoKas: bal.saldoKas,
      saldoBank: bal.saldoBank,
      totalSaldo: bal.totalSaldo,
    },
  };
}

