import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  BACKUP_DIR,
  autoRolloverForgottenTasks,
  consumePasswordResetTokenRecord,
  createJsonBackupSnapshot,
  createPasswordResetTokenRecord,
  db,
  generateUniqueNumber,
  getAppOperatorUser,
  getAuthSecret,
  getAuthSecretInfo,
  getCategoryUsageCount,
  getDutyAssignmentForDate,
  getHandoverTargetForToday,
  getPendingHandoversByRole,
  getPublicBranding,
  getSettings,
  getUserBySessionToken,
  getUserRecordByRole,
  hashPassword,
  initDatabase,
  listCategoriesWithUsage,
  listDutyOverrides,
  listPublicPetugas,
  listTaskHandovers,
  logActivity,
  mapActivityLog,
  mapArrear,
  mapBackup,
  mapCategory,
  mapDeposit,
  mapExpense,
  mapInspection,
  mapReceipt,
  mapReconciliation,
  mapRevision,
  mapSchedule,
  mapTaskHandover,
  validatePasswordResetTokenRecord,
  verifyBackupSnapshotIntegrity,
  verifyPassword,
} from './server/db.ts';
import { sendPasswordResetNotification } from './server/mailer.ts';
import {
  SlidingWindowRateLimiter,
  buildPasswordResetUrl,
  generateSecureToken,
  hashSessionToken,
  validateEmailAddress,
  validateOfficerPin,
} from './server/security.ts';
import {
  canDeleteCategory,
  canVerifyTransaction,
  computeArrearsStatus,
  computeBalances,
  computeBukuKasBank,
  computeBukuKasUmum,
  computeRekapInfak,
  computeRekonsiliasiSelisih,
  computeTotalPecahanKas,
  detectDuplicateReceipt,
  isArrearLockedByPayment,
  parsePecahanKas,
  validateNominalAndDate,
} from './src/shared/accounting.ts';
import {
  addDaysIso,
  detectDutyDraftChanges,
  diffDaysIso,
  getLocalTodayIso,
  isValidIsoDate,
  normalizeDutyRoles,
  validateHandoverSubmissions,
  type DutyDraftValue,
} from './src/shared/handover.ts';
import type {
  CategoryType,
  DutyMode,
  ScheduleFrequency,
  ScheduleStatus,
  TaskHandoverItem,
  ThemeColorPreset,
  ThemeMode,
  UserRole,
  UserSessionInfo,
} from './src/shared/types.ts';

initDatabase();
autoRolloverForgottenTasks();

interface AuthedRequest extends Request {
  user?: UserSessionInfo;
  authToken?: string;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ error: 'Sesi tidak ditemukan. Silakan masuk kembali.' });
    return;
  }
  const user = getUserBySessionToken(token);
  if (!user) {
    res.status(401).json({ error: 'Sesi telah berakhir atau tidak valid.' });
    return;
  }
  req.user = user;
  req.authToken = token;
  next();
}

// All 3 officer accounts share full operational capabilities for recording, verifying, and reporting.

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user || !req.user.isAdmin) {
    res.status(403).json({
      error: 'Akses ditolak. Fitur ini khusus untuk Petugas dengan hak Administrator.',
    });
    return;
  }
  next();
}

function checkAndRunAutoBackup(userName: string): void {
  const settings = getSettings();
  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM receipts').get() as { cnt: number };
  if (countRow.cnt === 0) return;

  if (!settings.lastBackupAt) {
    createJsonBackupSnapshot({
      tipeBackup: 'OTOMATIS',
      dibuatOleh: `Sistem (${userName})`,
      catatan: 'Backup otomatis awal saat transaksi aktif tersedia',
    });
    return;
  }

  const diffDays = (Date.now() - new Date(settings.lastBackupAt).getTime()) / (1000 * 60 * 60 * 24);
  if (diffDays >= Math.max(1, settings.autoBackupHari)) {
    createJsonBackupSnapshot({
      tipeBackup: 'OTOMATIS',
      dibuatOleh: `Sistem (${userName})`,
      catatan: `Backup otomatis berkala (${settings.autoBackupHari} hari)`,
    });
  }
}

function getCliArg(flag: string): string | undefined {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === flag && args[i + 1]) return args[i + 1];
    if (arg.startsWith(`${flag}=`)) return arg.slice(flag.length + 1);
  }
  return undefined;
}

const authRateLimiter = new SlidingWindowRateLimiter();
const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function resolvePublicBaseUrl(req: Request): string {
  const envUrl = (process.env.APP_URL || '').trim();
  if (envUrl && /^https?:\/\//i.test(envUrl) && !envUrl.includes('MY_APP_URL')) {
    return envUrl.replace(/\/+$/, '');
  }
  const host = req.get('host') || 'localhost:3000';
  const proto = req.protocol || 'http';
  return `${proto}://${host}`;
}

async function startServer(): Promise<void> {
  const authSecretInfo = getAuthSecretInfo();
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '15mb' }));

  // Header keamanan HTTP standar (kompatibel dengan iframe preview AI Studio)
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, status: 'ready' });
  });

  // ==================== PUBLIC BRANDING & OFFICER LIST (NO SENSITIVE DATA) ====================
  app.get('/api/public/branding', (_req: Request, res: Response) => {
    res.json({ branding: getPublicBranding() });
  });

  app.get('/api/public/petugas', (_req: Request, res: Response) => {
    autoRolloverForgottenTasks();
    const settings = getSettings();
    const todayIso = getLocalTodayIso();
    const tomorrowIso = addDaysIso(todayIso, 1);
    res.json({
      petugas: listPublicPetugas(),
      requirePasswordLogin: settings.requirePasswordLogin,
      pendingHandoversByRole: getPendingHandoversByRole(),
      dutyToday: getDutyAssignmentForDate(todayIso),
      dutyTomorrow: getDutyAssignmentForDate(tomorrowIso),
      handoverTarget: getHandoverTargetForToday(todayIso),
    });
  });

  function issueAppSession(operator: UserSessionInfo): string {
    const rawToken = generateSecureToken(32);
    const tokenHash = hashSessionToken(rawToken, authSecretInfo.secret);
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 12).toISOString();

    db.prepare('INSERT INTO sessions (token, userId, expiresAt, createdAt) VALUES (?, ?, ?, ?)').run(
      tokenHash,
      operator.id,
      expiresAt,
      now
    );
    return rawToken;
  }

  function stripPinHash(record: UserSessionInfo & { pinHash?: string | null }): UserSessionInfo {
    const { pinHash: _omit, ...safeUser } = record;
    return safeUser;
  }

  const ALLOWED_ROLES: UserRole[] = ['PETUGAS_1', 'PETUGAS_2', 'PETUGAS_3'];

  // ==================== OFFICER SELECTION & PIN AUTH ROUTES ====================
  app.post('/api/auth/petugas-unlock', (req: Request, res: Response) => {
    const clientIp = getClientIp(req);
    const ipLimit = authRateLimiter.checkAndConsume(`unlock-ip:${clientIp}`, 20, FIFTEEN_MINUTES_MS);
    if (!ipLimit.allowed) {
      res.status(429).json({
        error: `Terlalu banyak percobaan masuk. Silakan tunggu ${ipLimit.retryAfterSeconds} detik.`,
      });
      return;
    }

    const role = String(req.body?.role || '').trim() as UserRole;
    if (!ALLOWED_ROLES.includes(role)) {
      res.status(400).json({ error: 'Pilihan petugas tidak valid.' });
      return;
    }

    const roleLimit = authRateLimiter.checkAndConsume(`unlock-role:${clientIp}:${role}`, 10, FIFTEEN_MINUTES_MS);
    if (!roleLimit.allowed) {
      res.status(429).json({
        error: `Terlalu banyak percobaan PIN untuk petugas ini. Silakan tunggu ${roleLimit.retryAfterSeconds} detik.`,
      });
      return;
    }

    const officerRecord = getUserRecordByRole(role);
    if (!officerRecord) {
      res.status(404).json({ error: 'Data petugas tidak ditemukan.' });
      return;
    }

    const settings = getSettings();
    const pin = String(req.body?.pin ?? req.body?.passcode ?? req.body?.password ?? '');

    if (settings.requirePasswordLogin) {
      if (!officerRecord.pinHash) {
        res.status(409).json({
          error: `PIN untuk ${officerRecord.namaLengkap} belum dibuat. Silakan buat PIN terlebih dahulu.`,
          requiresSetup: true,
        });
        return;
      }
      if (!pin) {
        res.status(400).json({ error: 'Masukkan PIN petugas untuk melanjutkan.' });
        return;
      }
      if (!verifyPassword(pin, officerRecord.pinHash)) {
        res.status(401).json({ error: 'PIN petugas tidak sesuai.' });
        return;
      }
    }

    const safeUser = stripPinHash(officerRecord);
    const rawToken = issueAppSession(safeUser);

    logActivity({
      userId: safeUser.id,
      userName: safeUser.namaLengkap,
      role: safeUser.role,
      aksi: settings.requirePasswordLogin ? 'MASUK_PIN_PETUGAS' : 'PILIH_PETUGAS_TERBUKA',
      modul: 'Keamanan & Akses',
      detail: settings.requirePasswordLogin
        ? `${safeUser.namaLengkap} masuk menggunakan PIN petugas.`
        : `${safeUser.namaLengkap} masuk melalui mode akses terbuka.`,
    });

    checkAndRunAutoBackup(safeUser.namaLengkap);

    res.json({ token: rawToken, user: safeUser, settings });
  });

  app.post('/api/auth/petugas-setup-pin', (req: Request, res: Response) => {
    const clientIp = getClientIp(req);
    const ipLimit = authRateLimiter.checkAndConsume(`setup-pin:${clientIp}`, 12, FIFTEEN_MINUTES_MS);
    if (!ipLimit.allowed) {
      res.status(429).json({
        error: `Terlalu banyak permintaan pembuatan PIN. Silakan tunggu ${ipLimit.retryAfterSeconds} detik.`,
      });
      return;
    }

    const role = String(req.body?.role || '').trim() as UserRole;
    if (!ALLOWED_ROLES.includes(role)) {
      res.status(400).json({ error: 'Pilihan petugas tidak valid.' });
      return;
    }

    const officerRecord = getUserRecordByRole(role);
    if (!officerRecord) {
      res.status(404).json({ error: 'Data petugas tidak ditemukan.' });
      return;
    }

    if (officerRecord.pinHash) {
      res.status(409).json({
        error: `PIN untuk ${officerRecord.namaLengkap} sudah dibuat sebelumnya. Masukkan PIN Anda untuk masuk.`,
      });
      return;
    }

    const pin = String(req.body?.pin ?? req.body?.passcode ?? '');
    const confirmPin =
      req.body?.confirmPin !== undefined ? String(req.body.confirmPin) : undefined;
    const pinErr = validateOfficerPin(pin, confirmPin);
    if (pinErr) {
      res.status(400).json({ error: pinErr });
      return;
    }

    const nextHash = hashPassword(pin);
    const claim = db
      .prepare(`
        UPDATE users
        SET pinHash = ?, passwordHash = ?, mustChangePassword = 0
        WHERE id = ? AND (pinHash IS NULL OR pinHash = '')
      `)
      .run(nextHash, nextHash, officerRecord.id);

    if (claim.changes !== 1) {
      res.status(409).json({
        error: `PIN untuk ${officerRecord.namaLengkap} baru saja dikonfigurasi. Silakan masukkan PIN untuk masuk.`,
      });
      return;
    }

    const updatedOfficer = stripPinHash(getUserRecordByRole(role)!);
    const rawToken = issueAppSession(updatedOfficer);
    const settings = getSettings();

    logActivity({
      userId: updatedOfficer.id,
      userName: updatedOfficer.namaLengkap,
      role: updatedOfficer.role,
      aksi: 'BUAT_PIN_PETUGAS',
      modul: 'Keamanan & Akses',
      detail: `${updatedOfficer.namaLengkap} membuat PIN petugas untuk pertama kali.`,
    });

    checkAndRunAutoBackup(updatedOfficer.namaLengkap);

    res.status(201).json({ token: rawToken, user: updatedOfficer, settings });
  });

  app.post('/api/auth/change-pin', requireAuth, (req: AuthedRequest, res: Response) => {
    const officerRecord = getUserRecordByRole(req.user!.role);
    if (!officerRecord) {
      res.status(404).json({ error: 'Data petugas tidak ditemukan.' });
      return;
    }

    const currentPin = String(req.body?.currentPin || '');
    const newPin = String(req.body?.newPin || '');
    const confirmPin =
      req.body?.confirmPin !== undefined ? String(req.body.confirmPin) : undefined;

    const pinErr = validateOfficerPin(newPin, confirmPin);
    if (pinErr) {
      res.status(400).json({ error: pinErr });
      return;
    }

    if (officerRecord.pinHash && !verifyPassword(currentPin, officerRecord.pinHash)) {
      res.status(401).json({ error: 'PIN saat ini tidak cocok.' });
      return;
    }

    const nextHash = hashPassword(newPin);
    db.prepare('UPDATE users SET pinHash = ?, passwordHash = ?, mustChangePassword = 0 WHERE id = ?').run(
      nextHash,
      nextHash,
      officerRecord.id
    );

    const updatedUser = stripPinHash(getUserRecordByRole(req.user!.role)!);

    logActivity({
      userId: updatedUser.id,
      userName: updatedUser.namaLengkap,
      role: updatedUser.role,
      aksi: 'UBAH_PIN_PETUGAS',
      modul: 'Keamanan & Akses',
      detail: `${updatedUser.namaLengkap} memperbarui PIN petugas pribadi.`,
    });

    res.json({ ok: true, user: updatedUser });
  });

  app.post('/api/auth/reset-petugas-pin', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
    const role = String(req.body?.role || '').trim() as UserRole;
    if (!ALLOWED_ROLES.includes(role)) {
      res.status(400).json({ error: 'Pilihan petugas tidak valid.' });
      return;
    }

    const officerRecord = getUserRecordByRole(role);
    if (!officerRecord) {
      res.status(404).json({ error: 'Data petugas tidak ditemukan.' });
      return;
    }

    db.prepare('UPDATE users SET pinHash = NULL WHERE id = ?').run(officerRecord.id);
    db.prepare('DELETE FROM sessions WHERE userId = ?').run(officerRecord.id);

    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'RESET_PIN_PETUGAS',
      modul: 'Keamanan & Akses',
      detail: `Mereset PIN ${officerRecord.namaLengkap} agar petugas dapat membuat PIN baru saat masuk berikutnya.`,
    });

    res.json({ ok: true, petugas: listPublicPetugas() });
  });

  app.put('/api/auth/app-lock', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
    const currentSettings = getSettings();
    const requirePasswordLogin =
      req.body?.requirePasswordLogin !== undefined
        ? Boolean(req.body.requirePasswordLogin)
        : currentSettings.requirePasswordLogin;

    const rawRecoveryEmail =
      req.body?.appRecoveryEmail !== undefined
        ? String(req.body.appRecoveryEmail || '').trim().toLowerCase()
        : currentSettings.appRecoveryEmail || '';
    const appRecoveryEmail = rawRecoveryEmail ? rawRecoveryEmail : null;

    if (appRecoveryEmail && !validateEmailAddress(appRecoveryEmail)) {
      res.status(400).json({ error: 'Format email pemulihan tidak valid.' });
      return;
    }

    db.prepare(
      'UPDATE settings SET requirePasswordLogin = ?, appRecoveryEmail = ? WHERE id = 1'
    ).run(requirePasswordLogin ? 1 : 0, appRecoveryEmail);

    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'UBAH_PENGATURAN_PIN',
      modul: 'Keamanan & Akses',
      detail: `${requirePasswordLogin ? 'Mengaktifkan' : 'Menonaktifkan'} kewajiban PIN saat memilih petugas.`,
    });

    res.json({ settings: getSettings() });
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res: Response) => {
    if (req.authToken) {
      const tokenHash = hashSessionToken(req.authToken, getAuthSecret());
      db.prepare('DELETE FROM sessions WHERE token = ? OR token = ?').run(tokenHash, req.authToken);
    }
    if (req.user) {
      logActivity({
        userId: req.user.id,
        userName: req.user.namaLengkap,
        role: req.user.role,
        aksi: 'GANTI_PETUGAS',
        modul: 'Keamanan & Akses',
        detail: `${req.user.namaLengkap} mengakhiri sesi bertugas.`,
      });
    }
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res: Response) => {
    const settings = getSettings();
    res.json({
      user: req.user,
      settings: req.user?.isAdmin ? settings : { ...settings, appRecoveryEmail: null },
    });
  });

  // ==================== FORGOT & RESET PIN PETUGAS ====================
  app.post('/api/auth/forgot-password', async (req: Request, res: Response) => {
    const identifier = String(req.body?.identifier ?? req.body?.email ?? '').trim().toLowerCase();
    const requestedRole = String(req.body?.role || '').trim() as UserRole;
    const clientIp = getClientIp(req);

    const ipLimit = authRateLimiter.checkAndConsume(`forgot-ip:${clientIp}`, 5, FIFTEEN_MINUTES_MS);
    if (!ipLimit.allowed) {
      res.status(429).json({
        error: `Permintaan pemulihan terlalu sering. Silakan tunggu ${ipLimit.retryAfterSeconds} detik.`,
      });
      return;
    }

    if (!identifier || !validateEmailAddress(identifier)) {
      res.status(400).json({ error: 'Masukkan alamat email pemulihan yang valid.' });
      return;
    }

    const idLimit = authRateLimiter.checkAndConsume(`forgot-id:${identifier}`, 3, FIFTEEN_MINUTES_MS);
    if (!idLimit.allowed) {
      res.status(429).json({
        error: `Permintaan untuk email tersebut sudah mencapai batas sementara. Coba lagi dalam ${idLimit.retryAfterSeconds} detik.`,
      });
      return;
    }

    const genericSuccessMessage =
      'Jika email pemulihan tersebut terdaftar, tautan pengaturan ulang PIN telah dikirimkan.';

    const settings = getSettings();
    const targetOfficer =
      (ALLOWED_ROLES.includes(requestedRole) ? getUserRecordByRole(requestedRole) : null) ||
      getAppOperatorUser();

    const configuredEmails = [
      settings.appRecoveryEmail?.toLowerCase(),
      targetOfficer.email?.toLowerCase(),
    ].filter((e): e is string => Boolean(e && validateEmailAddress(e)));

    if (configuredEmails.includes(identifier)) {
      const { rawToken } = createPasswordResetTokenRecord({
        userId: targetOfficer.id,
        requestedIp: clientIp,
        ttlMinutes: 15,
      });
      const resetUrl = buildPasswordResetUrl(resolvePublicBaseUrl(req), rawToken);

      const delivery = await sendPasswordResetNotification({
        toEmail: identifier,
        recipientName: targetOfficer.namaLengkap,
        resetUrl,
        expiresInMinutes: 15,
        appName: settings.namaPondok,
        authSecret: authSecretInfo.secret,
      });

      logActivity({
        userId: targetOfficer.id,
        userName: targetOfficer.namaLengkap,
        role: targetOfficer.role,
        aksi: 'PERMINTAAN_RESET_PIN',
        modul: 'Keamanan & Akses',
        detail: `Permintaan tautan reset PIN untuk ${targetOfficer.namaLengkap} (${delivery.delivered ? `terkirim via ${delivery.channel}` : `menunggu konfigurasi email: ${delivery.channel}`}).`,
      });
    }

    res.json({ ok: true, message: genericSuccessMessage });
  });

  const handleValidateResetToken = (req: Request, res: Response) => {
    const clientIp = getClientIp(req);
    const ipLimit = authRateLimiter.checkAndConsume(`validate-reset:${clientIp}`, 20, FIFTEEN_MINUTES_MS);
    if (!ipLimit.allowed) {
      res.status(429).json({
        error: `Terlalu banyak pengecekan token. Silakan coba lagi dalam ${ipLimit.retryAfterSeconds} detik.`,
      });
      return;
    }

    const token = String(req.query?.token || '');
    const valid = validatePasswordResetTokenRecord(token);
    res.json({ valid });
  };

  app.get('/api/auth/password-reset/validate', handleValidateResetToken);
  app.get('/api/auth/reset-password/validate', handleValidateResetToken);

  const handleCompletePasswordReset = (req: Request, res: Response) => {
    const clientIp = getClientIp(req);
    const ipLimit = authRateLimiter.checkAndConsume(`reset-ip:${clientIp}`, 10, FIFTEEN_MINUTES_MS);
    if (!ipLimit.allowed) {
      res.status(429).json({
        error: `Terlalu banyak percobaan pengaturan ulang. Silakan tunggu ${ipLimit.retryAfterSeconds} detik.`,
      });
      return;
    }

    const token = String(req.body?.token || '').trim();
    const newPassword = String(req.body?.newPassword || '');
    const confirmPassword =
      req.body?.confirmPassword !== undefined ? String(req.body.confirmPassword) : undefined;

    if (!token) {
      res.status(400).json({ error: 'Token pemulihan wajib disertakan.' });
      return;
    }

    const pwdError = validateOfficerPin(newPassword, confirmPassword);
    if (pwdError) {
      res.status(400).json({ error: pwdError });
      return;
    }

    const result = consumePasswordResetTokenRecord({ rawToken: token, newPassword });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }

    logActivity({
      userId: result.userId,
      userName: result.userName,
      role: result.role,
      aksi: 'RESET_PIN_PETUGAS',
      modul: 'Keamanan & Akses',
      detail: `PIN petugas ${result.userName} berhasil diatur ulang menggunakan tautan satu kali pakai.`,
    });

    res.json({
      ok: true,
      message: `PIN untuk ${result.userName} berhasil diperbarui. Silakan pilih nama Anda dan masukkan PIN baru.`,
    });
  };

  app.post('/api/auth/password-reset', handleCompletePasswordReset);
  app.post('/api/auth/reset-password', handleCompletePasswordReset);

  // ==================== DASHBOARD & UNIFIED SNAPSHOT ====================
  app.get('/api/overview', requireAuth, (req: AuthedRequest, res: Response) => {
    autoRolloverForgottenTasks();
    const todayIso = getLocalTodayIso();
    const tomorrowIso = addDaysIso(todayIso, 1);
    const receipts = (db.prepare('SELECT * FROM receipts ORDER BY tanggal DESC, id DESC').all() as Array<Record<string, unknown>>).map(mapReceipt);
    const expenses = (db.prepare('SELECT * FROM expenses ORDER BY tanggal DESC, id DESC').all() as Array<Record<string, unknown>>).map(mapExpense);
    const deposits = (db.prepare('SELECT * FROM deposits ORDER BY tanggal DESC, id DESC').all() as Array<Record<string, unknown>>).map(mapDeposit);
    const arrears = (db.prepare('SELECT * FROM arrears ORDER BY tanggalPencatatan DESC, id DESC').all() as Array<Record<string, unknown>>).map(mapArrear);
    const inspections = (db.prepare('SELECT * FROM inspections ORDER BY tanggalPemeriksaan DESC, id DESC').all() as Array<Record<string, unknown>>).map(mapInspection);
    const reconciliations = (db.prepare('SELECT * FROM reconciliations ORDER BY tanggal DESC, id DESC').all() as Array<Record<string, unknown>>).map(mapReconciliation);
    const schedules = (db.prepare('SELECT * FROM schedules ORDER BY tanggal ASC, waktuMulai ASC, id DESC').all() as Array<Record<string, unknown>>).map(mapSchedule);
    const backups = (db.prepare('SELECT * FROM backups ORDER BY id DESC LIMIT 30').all() as Array<Record<string, unknown>>).map(mapBackup);
    const categories = listCategoriesWithUsage();

    const summary = computeBalances({ receipts, expenses, deposits });
    const bukuKasUmum = computeBukuKasUmum({ receipts, expenses, deposits });
    const bukuKasBank = computeBukuKasBank({ receipts, expenses, deposits });
    const rekapInfak = computeRekapInfak({ receipts, arrears });
    const settings = getSettings();

    res.json({
      settings: req.user?.isAdmin ? settings : { ...settings, appRecoveryEmail: null },
      petugasList: listPublicPetugas(),
      categories,
      summary,
      receipts,
      expenses,
      deposits,
      arrears,
      inspections,
      reconciliations,
      schedules,
      backups,
      bukuKasUmum,
      bukuKasBank,
      rekapInfak,
      dutyToday: getDutyAssignmentForDate(todayIso),
      dutyTomorrow: getDutyAssignmentForDate(tomorrowIso),
      handoverTarget: getHandoverTargetForToday(todayIso),
      dutyOverrides: listDutyOverrides(),
      handovers: listTaskHandovers(),
    });
  });

  // ==================== PENGATURAN KATEGORI ====================
  app.get('/api/categories', requireAuth, (_req: AuthedRequest, res: Response) => {
    res.json({ categories: listCategoriesWithUsage() });
  });

  app.post('/api/categories', requireAuth, (req: AuthedRequest, res: Response) => {
    const tipe: CategoryType = req.body?.tipe === 'PENGELUARAN' ? 'PENGELUARAN' : 'PENERIMAAN';
    const nama = String(req.body?.nama || '').trim();
    const deskripsi = String(req.body?.deskripsi || '').trim();

    if (nama.length < 2) {
      res.status(400).json({ error: 'Nama kategori minimal 2 karakter.' });
      return;
    }

    const dup = db
      .prepare('SELECT id FROM categories WHERE tipe = ? AND LOWER(nama) = LOWER(?)')
      .get(tipe, nama);
    if (dup) {
      res.status(409).json({ error: `Kategori "${nama}" pada jenis ${tipe.toLowerCase()} sudah ada.` });
      return;
    }

    const now = new Date().toISOString();
    const result = db
      .prepare(`
        INSERT INTO categories (tipe, nama, deskripsi, isActive, createdAt, updatedAt)
        VALUES (?, ?, ?, 1, ?, ?)
      `)
      .run(tipe, nama, deskripsi, now, now);

    const created = mapCategory(
      db.prepare('SELECT * FROM categories WHERE id = ?').get(Number(result.lastInsertRowid)) as Record<string, unknown>
    );

    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'TAMBAH_KATEGORI',
      modul: 'Pengaturan Kategori',
      detail: `Menambahkan kategori ${tipe}: ${nama}`,
    });

    res.status(201).json({ category: created });
  });

  app.put('/api/categories/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    const existingRow = db.prepare('SELECT * FROM categories WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existingRow) {
      res.status(404).json({ error: 'Kategori tidak ditemukan.' });
      return;
    }

    const existing = mapCategory(existingRow);
    const nama = String(req.body?.nama ?? existing.nama).trim();
    const deskripsi = String(req.body?.deskripsi ?? existing.deskripsi).trim();

    if (nama.length < 2) {
      res.status(400).json({ error: 'Nama kategori minimal 2 karakter.' });
      return;
    }

    const dup = db
      .prepare('SELECT id FROM categories WHERE tipe = ? AND LOWER(nama) = LOWER(?) AND id != ?')
      .get(existing.tipe, nama, id);
    if (dup) {
      res.status(409).json({ error: `Nama kategori "${nama}" sudah digunakan.` });
      return;
    }

    const now = new Date().toISOString();
    db.prepare('UPDATE categories SET nama = ?, deskripsi = ?, updatedAt = ? WHERE id = ?').run(
      nama,
      deskripsi,
      now,
      id
    );

    const updated = mapCategory(
      db.prepare('SELECT * FROM categories WHERE id = ?').get(id) as Record<string, unknown>
    );

    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'UBAH_KATEGORI',
      modul: 'Pengaturan Kategori',
      detail: `Memperbarui kategori ${existing.tipe}: "${existing.nama}" -> "${nama}" (transaksi lama tetap aman)`,
    });

    res.json({ category: updated });
  });

  app.patch('/api/categories/:id/status', requireAuth, (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    const existingRow = db.prepare('SELECT * FROM categories WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existingRow) {
      res.status(404).json({ error: 'Kategori tidak ditemukan.' });
      return;
    }

    const isActive = req.body?.isActive !== undefined ? Boolean(req.body.isActive) : !Boolean(existingRow.isActive);
    const now = new Date().toISOString();
    db.prepare('UPDATE categories SET isActive = ?, updatedAt = ? WHERE id = ?').run(isActive ? 1 : 0, now, id);

    const updated = mapCategory(
      db.prepare('SELECT * FROM categories WHERE id = ?').get(id) as Record<string, unknown>
    );

    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: isActive ? 'AKTIFKAN_KATEGORI' : 'ARSIPKAN_KATEGORI',
      modul: 'Pengaturan Kategori',
      detail: `${isActive ? 'Mengaktifkan kembali' : 'Mengarsipkan'} kategori ${updated.tipe}: ${updated.nama}`,
    });

    res.json({ category: updated });
  });

  app.delete('/api/categories/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    const existingRow = db.prepare('SELECT * FROM categories WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existingRow) {
      res.status(404).json({ error: 'Kategori tidak ditemukan.' });
      return;
    }

    const existing = mapCategory(existingRow);
    const usageCount = getCategoryUsageCount(existing.tipe, existing.nama);
    if (!canDeleteCategory(usageCount)) {
      res.status(409).json({
        error: `Kategori "${existing.nama}" telah digunakan pada ${usageCount} transaksi/catatan sehingga tidak boleh dihapus agar riwayat laporan tetap utuh. Silakan gunakan fitur Arsipkan.`,
      });
      return;
    }

    db.prepare('DELETE FROM categories WHERE id = ?').run(id);
    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'HAPUS_KATEGORI',
      modul: 'Pengaturan Kategori',
      detail: `Menghapus kategori belum terpakai (${existing.tipe}): ${existing.nama}`,
    });

    res.json({ ok: true });
  });

  // ==================== PENERIMAAN (RECEIPTS) ====================
  app.post('/api/receipts', requireAuth, (req: AuthedRequest, res: Response) => {
    const tanggal = String(req.body?.tanggal || '').trim();
    const namaPembayar = String(req.body?.namaPembayar || '').trim();
    const keterangan = String(req.body?.keterangan || '').trim();
    const jenisPenerimaan = String(req.body?.jenisPenerimaan || '').trim();
    const periodePembayaran = String(req.body?.periodePembayaran || '').trim();
    const nominal = Number(req.body?.nominal || 0);
    const metodePembayaran = req.body?.metodePembayaran === 'TRANSFER' ? 'TRANSFER' : 'TUNAI';
    const tujuanAkun = req.body?.tujuanAkun === 'BANK' ? 'BANK' : 'KAS';
    const buktiNama = req.body?.buktiNama ? String(req.body.buktiNama) : null;
    const buktiDataUrl = req.body?.buktiDataUrl ? String(req.body.buktiDataUrl) : null;
    const forceDuplicate = Boolean(req.body?.forceDuplicate);

    if (!namaPembayar || namaPembayar.length < 2) {
      res.status(400).json({ error: 'Nama pembayar wajib diisi secara manual.' });
      return;
    }
    if (!jenisPenerimaan || !periodePembayaran) {
      res.status(400).json({ error: 'Jenis penerimaan dan periode pembayaran wajib diisi.' });
      return;
    }
    const errMsg = validateNominalAndDate({ nominal, tanggal, keterangan });
    if (errMsg) {
      res.status(400).json({ error: errMsg });
      return;
    }

    const existing = (db.prepare('SELECT * FROM receipts').all() as Array<Record<string, unknown>>).map(mapReceipt);
    const duplicate = detectDuplicateReceipt(existing, {
      tanggal,
      namaPembayar,
      jenisPenerimaan,
      periodePembayaran,
      nominal: Math.round(nominal),
    });
    if (duplicate && !forceDuplicate) {
      res.status(409).json({
        error: `Terdeteksi transaksi serupa (${duplicate.nomorTransaksi}) pada tanggal, pembayar, jenis, periode, dan nominal yang sama. Aktifkan konfirmasi jika memang transaksi terpisah.`,
        duplicateNomor: duplicate.nomorTransaksi,
      });
      return;
    }

    const nomorTransaksi = generateUniqueNumber('PNR', 'receipts', 'nomorTransaksi', tanggal);
    const now = new Date().toISOString();
    const isLocked = Boolean(req.body?.isLocked);

    const result = db
      .prepare(`
        INSERT INTO receipts (
          nomorTransaksi, tanggal, namaPembayar, keterangan, jenisPenerimaan, periodePembayaran,
          nominal, metodePembayaran, tujuanAkun, buktiNama, buktiDataUrl,
          petugasId, petugasNama, statusVerifikasi, verifiedBy, verifiedAt,
          isVoided, isLocked, lockedBy, lockedAt, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'TERVERIFIKASI', ?, ?, 0, ?, ?, ?, ?, ?)
      `)
      .run(
        nomorTransaksi,
        tanggal,
        namaPembayar,
        keterangan,
        jenisPenerimaan,
        periodePembayaran,
        Math.round(nominal),
        metodePembayaran,
        tujuanAkun,
        buktiNama,
        buktiDataUrl,
        req.user!.id,
        req.user!.namaLengkap,
        req.user!.namaLengkap,
        now,
        isLocked ? 1 : 0,
        isLocked ? req.user!.namaLengkap : null,
        isLocked ? now : null,
        now,
        now
      );

    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'CATAT_PENERIMAAN',
      modul: 'Penerimaan',
      detail: `Mencatat ${nomorTransaksi} dari ${namaPembayar} (${jenisPenerimaan}) sebesar Rp${Math.round(nominal).toLocaleString('id-ID')}${isLocked ? ' [Terkunci Permanen]' : ''}`,
    });

    const created = db.prepare('SELECT * FROM receipts WHERE id = ?').get(Number(result.lastInsertRowid)) as Record<string, unknown>;
    res.status(201).json({ receipt: mapReceipt(created) });
  });

  app.put('/api/receipts/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    const existingRow = db.prepare('SELECT * FROM receipts WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existingRow) {
      res.status(404).json({ error: 'Transaksi penerimaan tidak ditemukan.' });
      return;
    }
    const existing = mapReceipt(existingRow);
    if (existing.isLocked) {
      res.status(403).json({
        error: 'Transaksi penerimaan ini sudah dikunci karena uang telah masuk ke pembukuan sehingga tidak dapat diubah atau dihapus.',
      });
      return;
    }

    const tanggal = String(req.body?.tanggal ?? existing.tanggal).trim();
    const namaPembayar = String(req.body?.namaPembayar ?? existing.namaPembayar).trim();
    const keterangan = String(req.body?.keterangan ?? existing.keterangan).trim();
    const jenisPenerimaan = String(req.body?.jenisPenerimaan ?? existing.jenisPenerimaan).trim();
    const periodePembayaran = String(req.body?.periodePembayaran ?? existing.periodePembayaran).trim();
    const nominal = Number(req.body?.nominal ?? existing.nominal);
    const metodePembayaran = req.body?.metodePembayaran === 'TRANSFER' ? 'TRANSFER' : 'TUNAI';
    const tujuanAkun = req.body?.tujuanAkun === 'BANK' ? 'BANK' : 'KAS';
    const buktiNama = req.body?.buktiNama !== undefined ? (req.body.buktiNama ? String(req.body.buktiNama) : null) : existing.buktiNama;
    const buktiDataUrl = req.body?.buktiDataUrl !== undefined ? (req.body.buktiDataUrl ? String(req.body.buktiDataUrl) : null) : existing.buktiDataUrl;
    const alasanPerubahan = String(req.body?.alasanPerubahan || '').trim();

    const errMsg = validateNominalAndDate({
      nominal,
      tanggal,
      keterangan,
      requireReason: alasanPerubahan,
    });
    if (errMsg) {
      res.status(400).json({ error: errMsg });
      return;
    }

    const now = new Date().toISOString();
    const nextStatus = existing.statusVerifikasi === 'DITOLAK' ? 'TERVERIFIKASI' : existing.statusVerifikasi;

    db.prepare(`
      UPDATE receipts SET
        tanggal = ?, namaPembayar = ?, keterangan = ?, jenisPenerimaan = ?, periodePembayaran = ?,
        nominal = ?, metodePembayaran = ?, tujuanAkun = ?, buktiNama = ?, buktiDataUrl = ?,
        statusVerifikasi = ?, updatedAt = ?
      WHERE id = ?
    `).run(
      tanggal,
      namaPembayar,
      keterangan,
      jenisPenerimaan,
      periodePembayaran,
      Math.round(nominal),
      metodePembayaran,
      tujuanAkun,
      buktiNama,
      buktiDataUrl,
      nextStatus,
      now,
      id
    );

    const updated = mapReceipt(db.prepare('SELECT * FROM receipts WHERE id = ?').get(id) as Record<string, unknown>);

    db.prepare(`
      INSERT INTO transaction_revisions (
        entityType, entityId, nomorReferensi, alasanPerubahan, dataSebelumJson, dataSesudahJson,
        changedById, changedByName, createdAt
      ) VALUES ('RECEIPT', ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      existing.nomorTransaksi,
      alasanPerubahan,
      JSON.stringify({ ...existing, buktiDataUrl: existing.buktiDataUrl ? '[LAMPIRAN]' : null }),
      JSON.stringify({ ...updated, buktiDataUrl: updated.buktiDataUrl ? '[LAMPIRAN]' : null }),
      req.user!.id,
      req.user!.namaLengkap,
      now
    );

    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'KOREKSI_PENERIMAAN',
      modul: 'Penerimaan',
      detail: `Mengoreksi ${existing.nomorTransaksi} dengan alasan: ${alasanPerubahan}`,
    });

    res.json({ receipt: updated });
  });

  app.post('/api/receipts/:id/lock', requireAuth, (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    const existingRow = db.prepare('SELECT * FROM receipts WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existingRow) {
      res.status(404).json({ error: 'Transaksi penerimaan tidak ditemukan.' });
      return;
    }
    const existing = mapReceipt(existingRow);
    if (existing.isLocked) {
      res.json({ receipt: existing });
      return;
    }
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE receipts SET isLocked = 1, lockedBy = ?, lockedAt = ?, statusVerifikasi = 'TERVERIFIKASI',
      verifiedBy = COALESCE(verifiedBy, ?), verifiedAt = COALESCE(verifiedAt, ?), updatedAt = ?
      WHERE id = ?
    `).run(req.user!.namaLengkap, now, req.user!.namaLengkap, now, now, id);

    const updated = mapReceipt(db.prepare('SELECT * FROM receipts WHERE id = ?').get(id) as Record<string, unknown>);
    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'KUNCI_PENERIMAAN',
      modul: 'Penerimaan',
      detail: `Mengunci permanen ${updated.nomorTransaksi} (${updated.namaPembayar}, uang masuk resmi Rp${updated.nominal.toLocaleString('id-ID')})`,
    });
    res.json({ receipt: updated });
  });

  app.post('/api/receipts/:id/verify', requireAuth, (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    const status = req.body?.status === 'DITOLAK' ? 'DITOLAK' : 'TERVERIFIKASI';
    const catatan = String(req.body?.catatan || '').trim();
    const existingRow = db.prepare('SELECT * FROM receipts WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existingRow) {
      res.status(404).json({ error: 'Transaksi tidak ditemukan.' });
      return;
    }
    const existing = mapReceipt(existingRow);

    const crossCheck = canVerifyTransaction({
      verifierRole: req.user!.role,
      verifierId: req.user!.id,
      creatorId: existing.petugasId,
    });
    if (!crossCheck.allowed) {
      res.status(403).json({ error: crossCheck.reason });
      return;
    }

    if (status === 'DITOLAK' && catatan.length < 3) {
      res.status(400).json({ error: 'Alasan penolakan wajib diisi minimal 3 karakter.' });
      return;
    }

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE receipts SET statusVerifikasi = ?, verifiedBy = ?, verifiedAt = ?, catatanVerifikasi = ?, updatedAt = ?
      WHERE id = ?
    `).run(status, req.user!.namaLengkap, now, catatan || null, now, id);

    const updated = mapReceipt(db.prepare('SELECT * FROM receipts WHERE id = ?').get(id) as Record<string, unknown>);
    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: status === 'TERVERIFIKASI' ? 'VERIFIKASI_PENERIMAAN' : 'TOLAK_PENERIMAAN',
      modul: 'Buku Pemeriksaan',
      detail: `${status} untuk ${updated.nomorTransaksi} (${updated.namaPembayar})${catatan ? ` — Catatan: ${catatan}` : ''}`,
    });

    res.json({ receipt: updated });
  });

  app.delete('/api/receipts/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    const existingRow = db.prepare('SELECT * FROM receipts WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existingRow) {
      res.status(404).json({ error: 'Transaksi penerimaan tidak ditemukan.' });
      return;
    }
    const existing = mapReceipt(existingRow);
    if (existing.isLocked) {
      res.status(403).json({
        error: 'Transaksi penerimaan sudah dikunci karena uang masuk telah disahkan, sehingga tidak dapat dihapus.',
      });
      return;
    }
    db.prepare('DELETE FROM receipts WHERE id = ?').run(id);
    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'HAPUS_PENERIMAAN',
      modul: 'Penerimaan',
      detail: `Menghapus catatan penerimaan ${existing.nomorTransaksi} (${existing.namaPembayar}, Rp${existing.nominal.toLocaleString('id-ID')})`,
    });
    res.json({ ok: true });
  });

  // ==================== PENGELUARAN (EXPENSES) ====================
  app.post('/api/expenses', requireAuth, (req: AuthedRequest, res: Response) => {
    const tanggal = String(req.body?.tanggal || '').trim();
    const kategori = String(req.body?.kategori || '').trim();
    const uraian = String(req.body?.uraian || '').trim();
    const nominal = Number(req.body?.nominal || 0);
    const sumberDana = req.body?.sumberDana === 'BANK' ? 'BANK' : 'KAS';
    const penerimaDana = String(req.body?.penerimaDana || '').trim();
    const buktiNama = req.body?.buktiNama ? String(req.body.buktiNama) : null;
    const buktiDataUrl = req.body?.buktiDataUrl ? String(req.body.buktiDataUrl) : null;
    const isLocked = Boolean(req.body?.isLocked);

    if (!kategori || !penerimaDana) {
      res.status(400).json({ error: 'Kategori dan penerima dana wajib diisi.' });
      return;
    }
    const errMsg = validateNominalAndDate({ nominal, tanggal, keterangan: uraian });
    if (errMsg) {
      res.status(400).json({ error: errMsg });
      return;
    }

    const nomorTransaksi = generateUniqueNumber('PNG', 'expenses', 'nomorTransaksi', tanggal);
    const now = new Date().toISOString();

    const result = db
      .prepare(`
        INSERT INTO expenses (
          nomorTransaksi, tanggal, kategori, uraian, nominal, sumberDana, penerimaDana,
          buktiNama, buktiDataUrl, petugasId, petugasNama, statusPemeriksaan,
          verifiedBy, verifiedAt, isVoided, isLocked, lockedBy, lockedAt, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'TERVERIFIKASI', ?, ?, 0, ?, ?, ?, ?, ?)
      `)
      .run(
        nomorTransaksi,
        tanggal,
        kategori,
        uraian,
        Math.round(nominal),
        sumberDana,
        penerimaDana,
        buktiNama,
        buktiDataUrl,
        req.user!.id,
        req.user!.namaLengkap,
        req.user!.namaLengkap,
        now,
        isLocked ? 1 : 0,
        isLocked ? req.user!.namaLengkap : null,
        isLocked ? now : null,
        now,
        now
      );

    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'CATAT_PENGELUARAN',
      modul: 'Pengeluaran',
      detail: `Mencatat ${nomorTransaksi} (${kategori}) sebesar Rp${Math.round(nominal).toLocaleString('id-ID')} dari ${sumberDana}${isLocked ? ' [Terkunci Permanen]' : ''}`,
    });

    const created = db.prepare('SELECT * FROM expenses WHERE id = ?').get(Number(result.lastInsertRowid)) as Record<string, unknown>;
    res.status(201).json({ expense: mapExpense(created) });
  });

  app.put('/api/expenses/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    const existingRow = db.prepare('SELECT * FROM expenses WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existingRow) {
      res.status(404).json({ error: 'Transaksi pengeluaran tidak ditemukan.' });
      return;
    }
    const existing = mapExpense(existingRow);
    if (existing.isLocked) {
      res.status(403).json({
        error: 'Transaksi pengeluaran ini sudah dikunci dalam pembukuan sehingga tidak dapat diubah atau dihapus.',
      });
      return;
    }

    const tanggal = String(req.body?.tanggal ?? existing.tanggal).trim();
    const kategori = String(req.body?.kategori ?? existing.kategori).trim();
    const uraian = String(req.body?.uraian ?? existing.uraian).trim();
    const nominal = Number(req.body?.nominal ?? existing.nominal);
    const sumberDana = req.body?.sumberDana === 'BANK' ? 'BANK' : 'KAS';
    const penerimaDana = String(req.body?.penerimaDana ?? existing.penerimaDana).trim();
    const buktiNama = req.body?.buktiNama !== undefined ? (req.body.buktiNama ? String(req.body.buktiNama) : null) : existing.buktiNama;
    const buktiDataUrl = req.body?.buktiDataUrl !== undefined ? (req.body.buktiDataUrl ? String(req.body.buktiDataUrl) : null) : existing.buktiDataUrl;
    const alasanPerubahan = String(req.body?.alasanPerubahan || '').trim();

    const errMsg = validateNominalAndDate({
      nominal,
      tanggal,
      keterangan: uraian,
      requireReason: alasanPerubahan,
    });
    if (errMsg) {
      res.status(400).json({ error: errMsg });
      return;
    }

    const now = new Date().toISOString();
    const nextStatus = existing.statusPemeriksaan === 'DITOLAK' ? 'TERVERIFIKASI' : existing.statusPemeriksaan;

    db.prepare(`
      UPDATE expenses SET
        tanggal = ?, kategori = ?, uraian = ?, nominal = ?, sumberDana = ?, penerimaDana = ?,
        buktiNama = ?, buktiDataUrl = ?, statusPemeriksaan = ?, updatedAt = ?
      WHERE id = ?
    `).run(tanggal, kategori, uraian, Math.round(nominal), sumberDana, penerimaDana, buktiNama, buktiDataUrl, nextStatus, now, id);

    const updated = mapExpense(db.prepare('SELECT * FROM expenses WHERE id = ?').get(id) as Record<string, unknown>);

    db.prepare(`
      INSERT INTO transaction_revisions (
        entityType, entityId, nomorReferensi, alasanPerubahan, dataSebelumJson, dataSesudahJson,
        changedById, changedByName, createdAt
      ) VALUES ('EXPENSE', ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      existing.nomorTransaksi,
      alasanPerubahan,
      JSON.stringify({ ...existing, buktiDataUrl: null }),
      JSON.stringify({ ...updated, buktiDataUrl: null }),
      req.user!.id,
      req.user!.namaLengkap,
      now
    );

    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'KOREKSI_PENGELUARAN',
      modul: 'Pengeluaran',
      detail: `Mengoreksi ${existing.nomorTransaksi} dengan alasan: ${alasanPerubahan}`,
    });

    res.json({ expense: updated });
  });

  app.post('/api/expenses/:id/lock', requireAuth, (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    const existingRow = db.prepare('SELECT * FROM expenses WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existingRow) {
      res.status(404).json({ error: 'Transaksi pengeluaran tidak ditemukan.' });
      return;
    }
    const existing = mapExpense(existingRow);
    if (existing.isLocked) {
      res.json({ expense: existing });
      return;
    }
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE expenses SET isLocked = 1, lockedBy = ?, lockedAt = ?, statusPemeriksaan = 'TERVERIFIKASI',
      verifiedBy = COALESCE(verifiedBy, ?), verifiedAt = COALESCE(verifiedAt, ?), updatedAt = ?
      WHERE id = ?
    `).run(req.user!.namaLengkap, now, req.user!.namaLengkap, now, now, id);

    const updated = mapExpense(db.prepare('SELECT * FROM expenses WHERE id = ?').get(id) as Record<string, unknown>);
    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'KUNCI_PENGELUARAN',
      modul: 'Pengeluaran',
      detail: `Mengunci permanen ${updated.nomorTransaksi} (${updated.kategori}, Rp${updated.nominal.toLocaleString('id-ID')})`,
    });
    res.json({ expense: updated });
  });

  app.post('/api/expenses/:id/verify', requireAuth, (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    const status = req.body?.status === 'DITOLAK' ? 'DITOLAK' : 'TERVERIFIKASI';
    const catatan = String(req.body?.catatan || '').trim();
    const existingRow = db.prepare('SELECT * FROM expenses WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existingRow) {
      res.status(404).json({ error: 'Transaksi pengeluaran tidak ditemukan.' });
      return;
    }
    const existing = mapExpense(existingRow);

    const crossCheck = canVerifyTransaction({
      verifierRole: req.user!.role,
      verifierId: req.user!.id,
      creatorId: existing.petugasId,
    });
    if (!crossCheck.allowed) {
      res.status(403).json({ error: crossCheck.reason });
      return;
    }

    if (status === 'DITOLAK' && catatan.length < 3) {
      res.status(400).json({ error: 'Alasan penolakan wajib diisi.' });
      return;
    }

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE expenses SET statusPemeriksaan = ?, verifiedBy = ?, verifiedAt = ?, catatanPemeriksaan = ?, updatedAt = ?
      WHERE id = ?
    `).run(status, req.user!.namaLengkap, now, catatan || null, now, id);

    const updated = mapExpense(db.prepare('SELECT * FROM expenses WHERE id = ?').get(id) as Record<string, unknown>);
    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: status === 'TERVERIFIKASI' ? 'VERIFIKASI_PENGELUARAN' : 'TOLAK_PENGELUARAN',
      modul: 'Buku Pemeriksaan',
      detail: `${status} untuk ${updated.nomorTransaksi} (${updated.kategori})`,
    });

    res.json({ expense: updated });
  });

  app.delete('/api/expenses/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    const existingRow = db.prepare('SELECT * FROM expenses WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existingRow) {
      res.status(404).json({ error: 'Transaksi pengeluaran tidak ditemukan.' });
      return;
    }
    const existing = mapExpense(existingRow);
    if (existing.isLocked) {
      res.status(403).json({
        error: 'Transaksi pengeluaran sudah dikunci dalam pembukuan sehingga tidak dapat dihapus.',
      });
      return;
    }
    db.prepare('DELETE FROM expenses WHERE id = ?').run(id);
    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'HAPUS_PENGELUARAN',
      modul: 'Pengeluaran',
      detail: `Menghapus catatan pengeluaran ${existing.nomorTransaksi} (${existing.kategori}, Rp${existing.nominal.toLocaleString('id-ID')})`,
    });
    res.json({ ok: true });
  });

  // ==================== BUKU SETOR KEPADA PIMPINAN ====================
  app.post('/api/deposits', requireAuth, (req: AuthedRequest, res: Response) => {
    const tanggal = String(req.body?.tanggal || '').trim();
    const nominal = Number(req.body?.nominal || 0);
    const sumberDana = req.body?.sumberDana === 'BANK' ? 'BANK' : 'KAS';
    const rekeningTujuan = String(req.body?.rekeningTujuan || '').trim();
    const petugasPenyetor = String(req.body?.petugasPenyetor || req.user!.namaLengkap).trim();
    const keterangan = String(req.body?.keterangan || 'Penyerahan setoran dana kepada Pimpinan Pondok').trim();
    const buktiNama = req.body?.buktiNama ? String(req.body.buktiNama) : null;
    const buktiDataUrl = req.body?.buktiDataUrl ? String(req.body.buktiDataUrl) : null;
    const isLocked = Boolean(req.body?.isLocked);

    if (!rekeningTujuan) {
      res.status(400).json({ error: 'Nama Pimpinan penerima setoran wajib diisi.' });
      return;
    }
    const errMsg = validateNominalAndDate({ nominal, tanggal, keterangan });
    if (errMsg) {
      res.status(400).json({ error: errMsg });
      return;
    }

    const nomorSetoran = generateUniqueNumber('STR', 'deposits', 'nomorSetoran', tanggal);
    const now = new Date().toISOString();

    const result = db
      .prepare(`
        INSERT INTO deposits (
          nomorSetoran, tanggal, nominal, sumberDana, rekeningTujuan, buktiNama, buktiDataUrl,
          petugasId, petugasPenyetor, keterangan, statusPemeriksaan, verifiedBy, verifiedAt,
          isLocked, lockedBy, lockedAt, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'TERVERIFIKASI', ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        nomorSetoran,
        tanggal,
        Math.round(nominal),
        sumberDana,
        rekeningTujuan,
        buktiNama,
        buktiDataUrl,
        req.user!.id,
        petugasPenyetor,
        keterangan,
        req.user!.namaLengkap,
        now,
        isLocked ? 1 : 0,
        isLocked ? req.user!.namaLengkap : null,
        isLocked ? now : null,
        now,
        now
      );

    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'CATAT_SETORAN',
      modul: 'Buku Setor kepada Pimpinan',
      detail: `Mencatat setoran ${nomorSetoran} sebesar Rp${Math.round(nominal).toLocaleString('id-ID')} dari ${sumberDana === 'BANK' ? 'Rekening Bank' : 'Kas Tunai'} kepada ${rekeningTujuan}${isLocked ? ' [Terkunci Permanen]' : ''}`,
    });

    const created = db.prepare('SELECT * FROM deposits WHERE id = ?').get(Number(result.lastInsertRowid)) as Record<string, unknown>;
    res.status(201).json({ deposit: mapDeposit(created) });
  });

  app.put('/api/deposits/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    const existingRow = db.prepare('SELECT * FROM deposits WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existingRow) {
      res.status(404).json({ error: 'Catatan setoran tidak ditemukan.' });
      return;
    }
    const existing = mapDeposit(existingRow);
    if (existing.isLocked) {
      res.status(403).json({
        error: 'Catatan setoran kepada pimpinan ini sudah dikunci sehingga tidak dapat diubah atau dihapus.',
      });
      return;
    }

    const tanggal = String(req.body?.tanggal ?? existing.tanggal).trim();
    const nominal = Number(req.body?.nominal ?? existing.nominal);
    const sumberDana = req.body?.sumberDana === 'BANK' ? 'BANK' : req.body?.sumberDana === 'KAS' ? 'KAS' : (existing.sumberDana || 'KAS');
    const rekeningTujuan = String(req.body?.rekeningTujuan ?? existing.rekeningTujuan).trim();
    const petugasPenyetor = String(req.body?.petugasPenyetor ?? existing.petugasPenyetor).trim();
    const keterangan = String(req.body?.keterangan ?? existing.keterangan).trim();
    const buktiNama = req.body?.buktiNama !== undefined ? (req.body.buktiNama ? String(req.body.buktiNama) : null) : existing.buktiNama;
    const buktiDataUrl = req.body?.buktiDataUrl !== undefined ? (req.body.buktiDataUrl ? String(req.body.buktiDataUrl) : null) : existing.buktiDataUrl;
    const alasanPerubahan = String(req.body?.alasanPerubahan || '').trim();

    if (!rekeningTujuan) {
      res.status(400).json({ error: 'Nama Pimpinan penerima setoran wajib diisi.' });
      return;
    }

    const errMsg = validateNominalAndDate({
      nominal,
      tanggal,
      keterangan,
      requireReason: alasanPerubahan,
    });
    if (errMsg) {
      res.status(400).json({ error: errMsg });
      return;
    }

    const now = new Date().toISOString();
    const nextStatus = existing.statusPemeriksaan === 'DITOLAK' ? 'TERVERIFIKASI' : existing.statusPemeriksaan;

    db.prepare(`
      UPDATE deposits SET
        tanggal = ?, nominal = ?, sumberDana = ?, rekeningTujuan = ?, petugasPenyetor = ?, keterangan = ?,
        buktiNama = ?, buktiDataUrl = ?, statusPemeriksaan = ?, updatedAt = ?
      WHERE id = ?
    `).run(tanggal, Math.round(nominal), sumberDana, rekeningTujuan, petugasPenyetor, keterangan, buktiNama, buktiDataUrl, nextStatus, now, id);

    const updated = mapDeposit(db.prepare('SELECT * FROM deposits WHERE id = ?').get(id) as Record<string, unknown>);
    db.prepare(`
      INSERT INTO transaction_revisions (
        entityType, entityId, nomorReferensi, alasanPerubahan, dataSebelumJson, dataSesudahJson,
        changedById, changedByName, createdAt
      ) VALUES ('DEPOSIT', ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      existing.nomorSetoran,
      alasanPerubahan,
      JSON.stringify({ ...existing, buktiDataUrl: null }),
      JSON.stringify({ ...updated, buktiDataUrl: null }),
      req.user!.id,
      req.user!.namaLengkap,
      now
    );

    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'KOREKSI_SETORAN',
      modul: 'Buku Setor kepada Pimpinan',
      detail: `Mengoreksi ${existing.nomorSetoran} dengan alasan: ${alasanPerubahan}`,
    });

    res.json({ deposit: updated });
  });

  app.post('/api/deposits/:id/lock', requireAuth, (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    const existingRow = db.prepare('SELECT * FROM deposits WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existingRow) {
      res.status(404).json({ error: 'Catatan setoran tidak ditemukan.' });
      return;
    }
    const existing = mapDeposit(existingRow);
    if (existing.isLocked) {
      res.json({ deposit: existing });
      return;
    }
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE deposits SET isLocked = 1, lockedBy = ?, lockedAt = ?, statusPemeriksaan = 'TERVERIFIKASI',
      verifiedBy = COALESCE(verifiedBy, ?), verifiedAt = COALESCE(verifiedAt, ?), updatedAt = ?
      WHERE id = ?
    `).run(req.user!.namaLengkap, now, req.user!.namaLengkap, now, now, id);

    const updated = mapDeposit(db.prepare('SELECT * FROM deposits WHERE id = ?').get(id) as Record<string, unknown>);
    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'KUNCI_SETORAN',
      modul: 'Buku Setor kepada Pimpinan',
      detail: `Mengunci permanen setoran ${updated.nomorSetoran} kepada ${updated.rekeningTujuan} (Rp${updated.nominal.toLocaleString('id-ID')})`,
    });
    res.json({ deposit: updated });
  });

  app.post('/api/deposits/:id/verify', requireAuth, (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    const status = req.body?.status === 'DITOLAK' ? 'DITOLAK' : 'TERVERIFIKASI';
    const catatan = String(req.body?.catatan || '').trim();
    const existingRow = db.prepare('SELECT * FROM deposits WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existingRow) {
      res.status(404).json({ error: 'Catatan setoran tidak ditemukan.' });
      return;
    }
    const existing = mapDeposit(existingRow);

    const crossCheck = canVerifyTransaction({
      verifierRole: req.user!.role,
      verifierId: req.user!.id,
      creatorId: existing.petugasId,
    });
    if (!crossCheck.allowed) {
      res.status(403).json({ error: crossCheck.reason });
      return;
    }

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE deposits SET statusPemeriksaan = ?, verifiedBy = ?, verifiedAt = ?, catatanPemeriksaan = ?, updatedAt = ?
      WHERE id = ?
    `).run(status, req.user!.namaLengkap, now, catatan || null, now, id);

    const updated = mapDeposit(db.prepare('SELECT * FROM deposits WHERE id = ?').get(id) as Record<string, unknown>);
    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: status === 'TERVERIFIKASI' ? 'VERIFIKASI_SETORAN' : 'TOLAK_SETORAN',
      modul: 'Buku Setor kepada Pimpinan',
      detail: `${status} setoran kepada pimpinan ${updated.nomorSetoran} sebesar Rp${updated.nominal.toLocaleString('id-ID')}`,
    });

    res.json({ deposit: updated });
  });

  app.delete('/api/deposits/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    const existingRow = db.prepare('SELECT * FROM deposits WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existingRow) {
      res.status(404).json({ error: 'Catatan setoran tidak ditemukan.' });
      return;
    }
    const existing = mapDeposit(existingRow);
    if (existing.isLocked) {
      res.status(403).json({
        error: 'Catatan setoran sudah dikunci sehingga tidak dapat dihapus.',
      });
      return;
    }
    db.prepare('DELETE FROM deposits WHERE id = ?').run(id);
    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'HAPUS_SETORAN',
      modul: 'Buku Setor kepada Pimpinan',
      detail: `Menghapus catatan setoran ${existing.nomorSetoran} kepada ${existing.rekeningTujuan} (Rp${existing.nominal.toLocaleString('id-ID')})`,
    });
    res.json({ ok: true });
  });

  // ==================== BUKU TUNGGAKAN (ARREARS) ====================
  app.post('/api/arrears', requireAuth, (req: AuthedRequest, res: Response) => {
    const namaPenunggak = String(req.body?.namaPenunggak || '').trim();
    const jenisKewajiban = String(req.body?.jenisKewajiban || '').trim();
    const periodeTunggakan = String(req.body?.periodeTunggakan || '').trim();
    const nominalKewajiban = Number(req.body?.nominalKewajiban || 0);
    const nominalDibayar = Number(req.body?.nominalDibayar || 0);
    const tanggalPencatatan = String(req.body?.tanggalPencatatan || '').trim();
    const keterangan = String(req.body?.keterangan || 'Catatan kewajiban pembayaran').trim();

    if (!namaPenunggak || !jenisKewajiban || !periodeTunggakan) {
      res.status(400).json({ error: 'Nama, jenis kewajiban, dan periode tunggakan wajib diisi.' });
      return;
    }
    const errMsg = validateNominalAndDate({ nominal: nominalKewajiban, tanggal: tanggalPencatatan, keterangan });
    if (errMsg) {
      res.status(400).json({ error: errMsg });
      return;
    }
    if (nominalDibayar < 0 || nominalDibayar > nominalKewajiban) {
      res.status(400).json({ error: 'Nominal sudah dibayar tidak boleh negatif atau melebihi nominal kewajiban.' });
      return;
    }

    const { sisaTunggakan, statusPembayaran } = computeArrearsStatus(nominalKewajiban, nominalDibayar);
    const nomorCatatan = generateUniqueNumber('TNG', 'arrears', 'nomorCatatan', tanggalPencatatan);
    const now = new Date().toISOString();

    const result = db
      .prepare(`
        INSERT INTO arrears (
          nomorCatatan, namaPenunggak, jenisKewajiban, periodeTunggakan,
          nominalKewajiban, nominalDibayar, sisaTunggakan, tanggalPencatatan,
          keterangan, statusPembayaran, petugasId, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        nomorCatatan,
        namaPenunggak,
        jenisKewajiban,
        periodeTunggakan,
        Math.round(nominalKewajiban),
        Math.round(nominalDibayar),
        sisaTunggakan,
        tanggalPencatatan,
        keterangan,
        statusPembayaran,
        req.user!.id,
        now,
        now
      );

    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'CATAT_TUNGGAKAN',
      modul: 'Buku Tunggakan',
      detail: `Mencatat ${nomorCatatan} atas nama ${namaPenunggak} (${jenisKewajiban} — ${periodeTunggakan}) sebesar Rp${Math.round(nominalKewajiban).toLocaleString('id-ID')}`,
    });

    const created = db.prepare('SELECT * FROM arrears WHERE id = ?').get(Number(result.lastInsertRowid)) as Record<string, unknown>;
    res.status(201).json({ arrear: mapArrear(created) });
  });

  app.post('/api/arrears/:id/pay', requireAuth, (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    const jumlahBayar = Number(req.body?.jumlahBayar || 0);
    const keterangan = String(req.body?.keterangan || '').trim();
    const existingRow = db.prepare('SELECT * FROM arrears WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existingRow) {
      res.status(404).json({ error: 'Catatan tunggakan tidak ditemukan.' });
      return;
    }
    const existing = mapArrear(existingRow);
    if (!Number.isFinite(jumlahBayar) || jumlahBayar <= 0) {
      res.status(400).json({ error: 'Nominal pelunasan harus lebih besar dari Rp0.' });
      return;
    }
    if (jumlahBayar > existing.sisaTunggakan) {
      res.status(400).json({ error: 'Nominal pelunasan melebihi sisa tunggakan.' });
      return;
    }

    const nextDibayar = existing.nominalDibayar + Math.round(jumlahBayar);
    const { sisaTunggakan, statusPembayaran } = computeArrearsStatus(existing.nominalKewajiban, nextDibayar);
    const now = new Date().toISOString();
    const nextKet = keterangan ? `${existing.keterangan} | Pelunasan: ${keterangan}` : existing.keterangan;

    db.prepare(`
      UPDATE arrears SET nominalDibayar = ?, sisaTunggakan = ?, statusPembayaran = ?, keterangan = ?, updatedAt = ?
      WHERE id = ?
    `).run(nextDibayar, sisaTunggakan, statusPembayaran, nextKet, now, id);

    const updated = mapArrear(db.prepare('SELECT * FROM arrears WHERE id = ?').get(id) as Record<string, unknown>);
    db.prepare(`
      INSERT INTO transaction_revisions (
        entityType, entityId, nomorReferensi, alasanPerubahan, dataSebelumJson, dataSesudahJson,
        changedById, changedByName, createdAt
      ) VALUES ('ARREAR', ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      existing.nomorCatatan,
      `Pembayaran tunggakan sebesar Rp${Math.round(jumlahBayar).toLocaleString('id-ID')}`,
      JSON.stringify(existing),
      JSON.stringify(updated),
      req.user!.id,
      req.user!.namaLengkap,
      now
    );

    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'BAYAR_TUNGGAKAN',
      modul: 'Buku Tunggakan',
      detail: `Memperbarui ${existing.nomorCatatan} (${existing.namaPenunggak}) — dibayar Rp${Math.round(jumlahBayar).toLocaleString('id-ID')}, status: ${statusPembayaran}`,
    });

    res.json({ arrear: updated });
  });

  app.delete('/api/arrears/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    const existingRow = db.prepare('SELECT * FROM arrears WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existingRow) {
      res.status(404).json({ error: 'Catatan tunggakan tidak ditemukan.' });
      return;
    }
    const existing = mapArrear(existingRow);
    if (isArrearLockedByPayment(existing)) {
      res.status(403).json({
        error: 'Catatan tunggakan tidak dapat dihapus karena uang pembayaran sudah masuk. Gunakan catatan pembayaran pelunasan.',
      });
      return;
    }
    db.prepare('DELETE FROM arrears WHERE id = ?').run(id);
    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'HAPUS_TUNGGAKAN',
      modul: 'Buku Tunggakan',
      detail: `Menghapus catatan tunggakan ${existing.nomorCatatan} (${existing.namaPenunggak}, Rp${existing.nominalKewajiban.toLocaleString('id-ID')})`,
    });
    res.json({ ok: true });
  });

  // ==================== BUKU PEMERIKSAAN & REKONSILIASI ====================
  app.post('/api/inspections', requireAuth, (req: AuthedRequest, res: Response) => {
    const tanggalPemeriksaan = String(req.body?.tanggalPemeriksaan || '').trim();
    const periodeLabel = String(req.body?.periodeLabel || '').trim();
    const hasilPemeriksaan = ['SESUAI', 'PERLU_PERHATIAN', 'TERDAPAT_SELISIH'].includes(req.body?.hasilPemeriksaan)
      ? req.body.hasilPemeriksaan
      : 'SESUAI';
    const selisihSaldo = Math.round(Number(req.body?.selisihSaldo || 0));
    const catatanTemuan = String(req.body?.catatanTemuan || '').trim();

    if (!tanggalPemeriksaan || !periodeLabel || catatanTemuan.length < 5) {
      res.status(400).json({ error: 'Tanggal, periode, dan catatan temuan pemeriksaan (min 5 karakter) wajib diisi.' });
      return;
    }

    const nomorPemeriksaan = generateUniqueNumber('PMR', 'inspections', 'nomorPemeriksaan', tanggalPemeriksaan);
    const now = new Date().toISOString();

    const result = db
      .prepare(`
        INSERT INTO inspections (
          nomorPemeriksaan, tanggalPemeriksaan, periodeLabel, pemeriksaId, pemeriksaNama,
          hasilPemeriksaan, kesesuaianPenerimaan, kesesuaianPengeluaran, kesesuaianBukti,
          kesesuaianBku, kesesuaianKasTunai, kesesuaianRekening, kesesuaianSetoran,
          selisihSaldo, catatanTemuan, createdAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        nomorPemeriksaan,
        tanggalPemeriksaan,
        periodeLabel,
        req.user!.id,
        req.user!.namaLengkap,
        hasilPemeriksaan,
        req.body?.kesesuaianPenerimaan ? 1 : 0,
        req.body?.kesesuaianPengeluaran ? 1 : 0,
        req.body?.kesesuaianBukti ? 1 : 0,
        req.body?.kesesuaianBku ? 1 : 0,
        req.body?.kesesuaianKasTunai ? 1 : 0,
        req.body?.kesesuaianRekening ? 1 : 0,
        req.body?.kesesuaianSetoran ? 1 : 0,
        selisihSaldo,
        catatanTemuan,
        now
      );

    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'BUKU_PEMERIKSAAN',
      modul: 'Buku Pemeriksaan',
      detail: `Mencatat hasil pemeriksaan ${nomorPemeriksaan} (${periodeLabel}): ${hasilPemeriksaan}`,
    });

    const created = db.prepare('SELECT * FROM inspections WHERE id = ?').get(Number(result.lastInsertRowid)) as Record<string, unknown>;
    res.status(201).json({ inspection: mapInspection(created) });
  });

  app.delete('/api/inspections/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    const existingRow = db.prepare('SELECT * FROM inspections WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existingRow) {
      res.status(404).json({ error: 'Berita acara pemeriksaan tidak ditemukan.' });
      return;
    }
    const existing = mapInspection(existingRow);
    db.prepare('DELETE FROM inspections WHERE id = ?').run(id);
    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'HAPUS_PEMERIKSAAN',
      modul: 'Buku Pemeriksaan',
      detail: `Menghapus berita acara pemeriksaan ${existing.nomorPemeriksaan} (${existing.periodeLabel})`,
    });
    res.json({ ok: true });
  });

  app.post('/api/audit/lock-batch', requireAuth, (req: AuthedRequest, res: Response) => {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    if (items.length === 0) {
      res.status(400).json({ error: 'Pilih minimal satu transaksi untuk dikunci permanen.' });
      return;
    }

    const now = new Date().toISOString();
    let lockedCount = 0;

    db.exec('BEGIN TRANSACTION;');
    try {
      for (const item of items) {
        const id = Number(item?.id);
        const type = String(item?.type || '');
        if (!Number.isFinite(id) || id <= 0) continue;

        if (type === 'receipt') {
          const info = db.prepare(`
            UPDATE receipts SET isLocked = 1, lockedBy = ?, lockedAt = ?, statusVerifikasi = 'TERVERIFIKASI',
            verifiedBy = COALESCE(verifiedBy, ?), verifiedAt = COALESCE(verifiedAt, ?), updatedAt = ?
            WHERE id = ? AND isLocked = 0
          `).run(req.user!.namaLengkap, now, req.user!.namaLengkap, now, now, id);
          lockedCount += Number(info.changes || 0);
        } else if (type === 'expense') {
          const info = db.prepare(`
            UPDATE expenses SET isLocked = 1, lockedBy = ?, lockedAt = ?, statusPemeriksaan = 'TERVERIFIKASI',
            verifiedBy = COALESCE(verifiedBy, ?), verifiedAt = COALESCE(verifiedAt, ?), updatedAt = ?
            WHERE id = ? AND isLocked = 0
          `).run(req.user!.namaLengkap, now, req.user!.namaLengkap, now, now, id);
          lockedCount += Number(info.changes || 0);
        } else if (type === 'deposit') {
          const info = db.prepare(`
            UPDATE deposits SET isLocked = 1, lockedBy = ?, lockedAt = ?, statusPemeriksaan = 'TERVERIFIKASI',
            verifiedBy = COALESCE(verifiedBy, ?), verifiedAt = COALESCE(verifiedAt, ?), updatedAt = ?
            WHERE id = ? AND isLocked = 0
          `).run(req.user!.namaLengkap, now, req.user!.namaLengkap, now, now, id);
          lockedCount += Number(info.changes || 0);
        }
      }
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      res.status(500).json({ error: (err as Error).message });
      return;
    }

    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'KUNCI_MASAL_AUDIT',
      modul: 'Buku Pemeriksaan',
      detail: `Mengunci permanen ${lockedCount} transaksi pembukuan agar aman dari penghapusan dan perubahan.`,
    });

    res.json({ lockedCount });
  });

  app.post('/api/reconciliations', requireAuth, (req: AuthedRequest, res: Response) => {
    const tanggal = String(req.body?.tanggal || '').trim();
    const periodeLabel = String(req.body?.periodeLabel || '').trim();
    const rawPecahan = req.body?.pecahanKasJson ? String(req.body.pecahanKasJson) : null;
    const parsedPecahan = parsePecahanKas(rawPecahan);
    const pecahanTotal = parsedPecahan ? computeTotalPecahanKas(parsedPecahan) : 0;
    const hasPecahan = parsedPecahan !== null && Object.values(parsedPecahan).some((v) => Number(v) > 0);
    const saldoKasFisik = hasPecahan && req.body?.gunakanPecahan !== false
      ? pecahanTotal
      : Math.round(Number(req.body?.saldoKasFisik ?? 0));
    const normalizedPecahanJson = hasPecahan ? JSON.stringify(parsedPecahan) : null;
    const saldoBankMutasi = Math.round(Number(req.body?.saldoBankMutasi ?? 0));
    const penyebabSelisih = String(req.body?.penyebabSelisih || '').trim();
    const tindakLanjut = String(req.body?.tindakLanjut || '').trim();

    if (!tanggal || !periodeLabel) {
      res.status(400).json({ error: 'Tanggal dan periode rekonsiliasi wajib diisi.' });
      return;
    }

    const receipts = (db.prepare('SELECT * FROM receipts').all() as Array<Record<string, unknown>>).map(mapReceipt);
    const expenses = (db.prepare('SELECT * FROM expenses').all() as Array<Record<string, unknown>>).map(mapExpense);
    const deposits = (db.prepare('SELECT * FROM deposits').all() as Array<Record<string, unknown>>).map(mapDeposit);
    const balances = computeBalances({ receipts, expenses, deposits });

    const { selisihKas, selisihBank } = computeRekonsiliasiSelisih({
      saldoKasAplikasi: balances.saldoKas,
      saldoKasFisik,
      saldoBankAplikasi: balances.saldoBank,
      saldoBankMutasi,
    });

    const adaSelisih = selisihKas !== 0 || selisihBank !== 0;
    if (adaSelisih && penyebabSelisih.length < 3) {
      res.status(400).json({
        error: 'Terdapat selisih saldo kas atau bank. Keterangan penyebab selisih wajib dicatat (selisih tidak dihilangkan otomatis).',
      });
      return;
    }

    const statusPenyelesaian = !adaSelisih
      ? 'SELESAI'
      : req.body?.statusPenyelesaian === 'DALAM_PENELUSURAN'
        ? 'DALAM_PENELUSURAN'
        : 'BELUM_SELESAI';

    const nomorRekonsiliasi = generateUniqueNumber('RKN', 'reconciliations', 'nomorRekonsiliasi', tanggal);
    const now = new Date().toISOString();

    const result = db
      .prepare(`
        INSERT INTO reconciliations (
          nomorRekonsiliasi, tanggal, periodeLabel, saldoKasAplikasi, saldoKasFisik, pecahanKasJson,
          saldoBankAplikasi, saldoBankMutasi, selisihKas, selisihBank, penyebabSelisih,
          tindakLanjut, statusPenyelesaian, pemeriksaId, pemeriksaNama, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        nomorRekonsiliasi,
        tanggal,
        periodeLabel,
        balances.saldoKas,
        saldoKasFisik,
        normalizedPecahanJson,
        balances.saldoBank,
        saldoBankMutasi,
        selisihKas,
        selisihBank,
        penyebabSelisih || 'Tidak ada selisih',
        tindakLanjut || (adaSelisih ? 'Menunggu penelusuran bukti fisik/mutasi' : 'Saldo cocok'),
        statusPenyelesaian,
        req.user!.id,
        req.user!.namaLengkap,
        now,
        now
      );

    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'REKONSILIASI_SALDO',
      modul: 'Rekonsiliasi Keuangan',
      detail: `Rekonsiliasi ${nomorRekonsiliasi} (${periodeLabel}): Selisih Kas Rp${selisihKas.toLocaleString('id-ID')}, Selisih Bank Rp${selisihBank.toLocaleString('id-ID')}${hasPecahan ? ' [Dengan Rincian Pecahan]' : ''}`,
    });

    const created = db.prepare('SELECT * FROM reconciliations WHERE id = ?').get(Number(result.lastInsertRowid)) as Record<string, unknown>;
    res.status(201).json({ reconciliation: mapReconciliation(created) });
  });

  app.put('/api/reconciliations/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    const existingRow = db.prepare('SELECT * FROM reconciliations WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existingRow) {
      res.status(404).json({ error: 'Data rekonsiliasi tidak ditemukan.' });
      return;
    }
    const penyebabSelisih = String(req.body?.penyebabSelisih || existingRow.penyebabSelisih).trim();
    const tindakLanjut = String(req.body?.tindakLanjut || existingRow.tindakLanjut).trim();
    const statusPenyelesaian = ['BELUM_SELESAI', 'DALAM_PENELUSURAN', 'SELESAI'].includes(req.body?.statusPenyelesaian)
      ? req.body.statusPenyelesaian
      : String(existingRow.statusPenyelesaian);

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE reconciliations SET penyebabSelisih = ?, tindakLanjut = ?, statusPenyelesaian = ?, updatedAt = ?
      WHERE id = ?
    `).run(penyebabSelisih, tindakLanjut, statusPenyelesaian, now, id);

    const updated = mapReconciliation(db.prepare('SELECT * FROM reconciliations WHERE id = ?').get(id) as Record<string, unknown>);
    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'UPDATE_REKONSILIASI',
      modul: 'Rekonsiliasi Keuangan',
      detail: `Memperbarui tindak lanjut ${updated.nomorRekonsiliasi} menjadi ${statusPenyelesaian}`,
    });
    res.json({ reconciliation: updated });
  });

  app.delete('/api/reconciliations/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    const existingRow = db.prepare('SELECT * FROM reconciliations WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existingRow) {
      res.status(404).json({ error: 'Data rekonsiliasi tidak ditemukan.' });
      return;
    }
    const existing = mapReconciliation(existingRow);
    db.prepare('DELETE FROM reconciliations WHERE id = ?').run(id);
    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'HAPUS_REKONSILIASI',
      modul: 'Rekonsiliasi Keuangan',
      detail: `Menghapus catatan rekonsiliasi ${existing.nomorRekonsiliasi} (${existing.periodeLabel})`,
    });
    res.json({ ok: true });
  });

  // ==================== JADWAL KEGIATAN PONDOK ====================
  app.post('/api/schedules', requireAuth, (req: AuthedRequest, res: Response) => {
    const namaKegiatan = String(req.body?.namaKegiatan || '').trim();
    const kategoriKegiatan = String(req.body?.kategoriKegiatan || '').trim();
    const tanggal = String(req.body?.tanggal || '').trim();
    const waktuMulai = String(req.body?.waktuMulai || '08:00').trim();
    const waktuSelesai = String(req.body?.waktuSelesai || '09:30').trim();
    const lokasi = String(req.body?.lokasi || '').trim();
    const penanggungJawab = String(req.body?.penanggungJawab || req.user!.namaLengkap).trim();
    const estimasiAnggaran = Math.max(0, Math.round(Number(req.body?.estimasiAnggaran || 0)));
    const allowedFreq: ScheduleFrequency[] = ['SEKALI', 'HARIAN', 'MINGGUAN', 'BULANAN', 'TAHUNAN'];
    const frekuensi: ScheduleFrequency = allowedFreq.includes(req.body?.frekuensi) ? req.body.frekuensi : 'SEKALI';
    const allowedStatus: ScheduleStatus[] = ['TERJADWAL', 'BERLANGSUNG', 'SELESAI', 'DITUNDA'];
    const status: ScheduleStatus = allowedStatus.includes(req.body?.status) ? req.body.status : 'TERJADWAL';
    const catatan = String(req.body?.catatan || '').trim();

    if (namaKegiatan.length < 3 || !kategoriKegiatan || !tanggal) {
      res.status(400).json({ error: 'Nama kegiatan (min 3 karakter), kategori, dan tanggal kegiatan wajib diisi.' });
      return;
    }

    const kodeJadwal = generateUniqueNumber('JDW', 'schedules', 'kodeJadwal', tanggal);
    const now = new Date().toISOString();

    const result = db
      .prepare(`
        INSERT INTO schedules (
          kodeJadwal, namaKegiatan, kategoriKegiatan, tanggal, waktuMulai, waktuSelesai,
          lokasi, penanggungJawab, estimasiAnggaran, frekuensi, status, catatan,
          petugasId, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        kodeJadwal,
        namaKegiatan,
        kategoriKegiatan,
        tanggal,
        waktuMulai,
        waktuSelesai,
        lokasi,
        penanggungJawab,
        estimasiAnggaran,
        frekuensi,
        status,
        catatan,
        req.user!.id,
        now,
        now
      );

    const created = mapSchedule(
      db.prepare('SELECT * FROM schedules WHERE id = ?').get(Number(result.lastInsertRowid)) as Record<string, unknown>
    );

    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'TAMBAH_JADWAL',
      modul: 'Jadwal Kegiatan',
      detail: `Menambahkan jadwal ${created.kodeJadwal}: ${created.namaKegiatan} (${created.tanggal} ${created.waktuMulai})`,
    });

    res.status(201).json({ schedule: created });
  });

  app.put('/api/schedules/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    const existingRow = db.prepare('SELECT * FROM schedules WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existingRow) {
      res.status(404).json({ error: 'Jadwal kegiatan tidak ditemukan.' });
      return;
    }
    const existing = mapSchedule(existingRow);

    const namaKegiatan = String(req.body?.namaKegiatan ?? existing.namaKegiatan).trim();
    const kategoriKegiatan = String(req.body?.kategoriKegiatan ?? existing.kategoriKegiatan).trim();
    const tanggal = String(req.body?.tanggal ?? existing.tanggal).trim();
    const waktuMulai = String(req.body?.waktuMulai ?? existing.waktuMulai).trim();
    const waktuSelesai = String(req.body?.waktuSelesai ?? existing.waktuSelesai).trim();
    const lokasi = String(req.body?.lokasi ?? existing.lokasi).trim();
    const penanggungJawab = String(req.body?.penanggungJawab ?? existing.penanggungJawab).trim();
    const estimasiAnggaran = Math.max(0, Math.round(Number(req.body?.estimasiAnggaran ?? existing.estimasiAnggaran)));
    const allowedFreq: ScheduleFrequency[] = ['SEKALI', 'HARIAN', 'MINGGUAN', 'BULANAN', 'TAHUNAN'];
    const frekuensi: ScheduleFrequency = allowedFreq.includes(req.body?.frekuensi) ? req.body.frekuensi : existing.frekuensi;
    const allowedStatus: ScheduleStatus[] = ['TERJADWAL', 'BERLANGSUNG', 'SELESAI', 'DITUNDA'];
    const status: ScheduleStatus = allowedStatus.includes(req.body?.status) ? req.body.status : existing.status;
    const catatan = String(req.body?.catatan ?? existing.catatan).trim();

    if (namaKegiatan.length < 3 || !kategoriKegiatan || !tanggal) {
      res.status(400).json({ error: 'Nama kegiatan, kategori, dan tanggal wajib diisi.' });
      return;
    }

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE schedules SET
        namaKegiatan = ?, kategoriKegiatan = ?, tanggal = ?, waktuMulai = ?, waktuSelesai = ?,
        lokasi = ?, penanggungJawab = ?, estimasiAnggaran = ?, frekuensi = ?, status = ?, catatan = ?, updatedAt = ?
      WHERE id = ?
    `).run(
      namaKegiatan,
      kategoriKegiatan,
      tanggal,
      waktuMulai,
      waktuSelesai,
      lokasi,
      penanggungJawab,
      estimasiAnggaran,
      frekuensi,
      status,
      catatan,
      now,
      id
    );

    const updated = mapSchedule(db.prepare('SELECT * FROM schedules WHERE id = ?').get(id) as Record<string, unknown>);
    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'UBAH_JADWAL',
      modul: 'Jadwal Kegiatan',
      detail: `Memperbarui jadwal ${updated.kodeJadwal}: ${updated.namaKegiatan} (${updated.status})`,
    });

    res.json({ schedule: updated });
  });

  app.patch('/api/schedules/:id/status', requireAuth, (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    const existingRow = db.prepare('SELECT * FROM schedules WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existingRow) {
      res.status(404).json({ error: 'Jadwal kegiatan tidak ditemukan.' });
      return;
    }
    const allowedStatus: ScheduleStatus[] = ['TERJADWAL', 'BERLANGSUNG', 'SELESAI', 'DITUNDA'];
    if (!allowedStatus.includes(req.body?.status)) {
      res.status(400).json({ error: 'Status kegiatan tidak valid.' });
      return;
    }

    const now = new Date().toISOString();
    const clearBelum = req.body.status === 'SELESAI' ? 1 : 0;
    db.prepare(
      `UPDATE schedules SET status = ?, belumDiserahkan = CASE WHEN ? = 1 THEN 0 ELSE belumDiserahkan END, updatedAt = ? WHERE id = ?`
    ).run(req.body.status, clearBelum, now, id);
    const updated = mapSchedule(db.prepare('SELECT * FROM schedules WHERE id = ?').get(id) as Record<string, unknown>);

    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'UBAH_STATUS_JADWAL',
      modul: 'Jadwal Kegiatan',
      detail: `Status ${updated.kodeJadwal} (${updated.namaKegiatan}) diubah menjadi ${updated.status}`,
    });

    res.json({ schedule: updated });
  });

  app.delete('/api/schedules/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    const existingRow = db.prepare('SELECT * FROM schedules WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existingRow) {
      res.status(404).json({ error: 'Jadwal kegiatan tidak ditemukan.' });
      return;
    }
    const existing = mapSchedule(existingRow);
    db.prepare('DELETE FROM schedules WHERE id = ?').run(id);

    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'HAPUS_JADWAL',
      modul: 'Jadwal Kegiatan',
      detail: `Menghapus jadwal ${existing.kodeJadwal}: ${existing.namaKegiatan}`,
    });

    res.json({ ok: true });
  });

  // ==================== PETUGAS PIKET HARIAN (MANUAL BEBAS OLEH PETUGAS 3) & SERAH TERIMA TUGAS ====================
  app.put('/api/duty-roster/bulk', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
    const rawEntries = Array.isArray(req.body?.entries) ? req.body.entries : [];
    const alasanPerubahan = String(req.body?.alasanPerubahan || '').trim();

    if (rawEntries.length === 0) {
      res.status(400).json({ error: 'Tidak ada perubahan jadwal piket yang dikirim.' });
      return;
    }

    const todayIso = getLocalTodayIso();
    const tomorrowIso = addDaysIso(todayIso, 1);

    const existingList = listDutyOverrides();
    const savedMap: Record<string, DutyDraftValue> = {};
    for (const item of existingList) {
      savedMap[item.tanggal] = {
        roles: item.roles,
        isHoliday: item.isHoliday,
        note: item.note,
      };
    }

    const draftMap: Record<string, DutyDraftValue> = { ...savedMap };
    const normalizedItems: Array<{
      tanggal: string;
      roles: UserRole[];
      isHoliday: boolean;
      note: string;
      remove: boolean;
    }> = [];

    for (const raw of rawEntries as Array<Record<string, unknown>>) {
      const tanggal = String(raw?.tanggal || '').trim();
      if (!isValidIsoDate(tanggal)) {
        res.status(400).json({ error: `Format tanggal jadwal piket tidak valid: ${tanggal || '-'}` });
        return;
      }
      const remove = Boolean(raw?.remove);
      const isHoliday = !remove && (Boolean(raw?.isHoliday) || !Array.isArray(raw?.roles) || raw.roles.length === 0);
      const roles = isHoliday || remove ? [] : normalizeDutyRoles(raw?.roles);
      const note = remove ? '' : String(raw?.note || '').trim().slice(0, 160);

      normalizedItems.push({ tanggal, roles, isHoliday, note, remove });
      if (remove) {
        draftMap[tanggal] = { roles: [], isHoliday: false, note: '', removed: true };
      } else {
        draftMap[tanggal] = { roles, isHoliday, note };
      }
    }

    const diff = detectDutyDraftChanges({
      todayIso,
      tomorrowIso,
      savedMap,
      draftMap,
    });

    if (diff.changedDates.length === 0) {
      res.json({
        dutyOverrides: existingList,
        dutyToday: getDutyAssignmentForDate(todayIso),
        dutyTomorrow: getDutyAssignmentForDate(tomorrowIso),
        handoverTarget: getHandoverTargetForToday(todayIso),
      });
      return;
    }

    if (diff.requiresReason && alasanPerubahan.length < 3) {
      res.status(400).json({
        error: 'Perubahan jadwal piket untuk hari ini atau besok wajib menyertakan alasan singkat (minimal 3 karakter).',
      });
      return;
    }

    const now = new Date().toISOString();
    const upsertStmt = db.prepare(`
      INSERT INTO duty_schedules (tanggal, role, rolesJson, isHoliday, note, updatedById, updatedByName, updatedAt)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(tanggal) DO UPDATE SET
        role = excluded.role,
        rolesJson = excluded.rolesJson,
        isHoliday = excluded.isHoliday,
        note = excluded.note,
        updatedById = excluded.updatedById,
        updatedByName = excluded.updatedByName,
        updatedAt = excluded.updatedAt
    `);
    const deleteStmt = db.prepare('DELETE FROM duty_schedules WHERE tanggal = ?');

    db.exec('BEGIN IMMEDIATE TRANSACTION;');
    try {
      for (const item of normalizedItems) {
        if (!diff.changedDates.includes(item.tanggal)) continue;
        if (item.remove) {
          deleteStmt.run(item.tanggal);
        } else {
          upsertStmt.run(
            item.tanggal,
            item.roles[0] || null,
            JSON.stringify(item.roles),
            item.isHoliday ? 1 : 0,
            item.note,
            req.user!.id,
            req.user!.namaLengkap,
            now
          );
        }
      }

      const reasonNote = diff.requiresReason ? ` Alasan: ${alasanPerubahan}.` : '';
      const previewDates = diff.changedDates.slice(0, 5).join(', ') + (diff.changedDates.length > 5 ? ` (+${diff.changedDates.length - 5} lainnya)` : '');
      logActivity({
        userId: req.user!.id,
        userName: req.user!.namaLengkap,
        role: req.user!.role,
        aksi: 'ATUR_PIKET_HARIAN',
        modul: 'Atur Jadwal Piket',
        detail: `Menyimpan ${diff.changedDates.length} perubahan jadwal piket manual (${previewDates}).${reasonNote}`,
      });

      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      res.status(400).json({ error: (err as Error).message });
      return;
    }

    res.json({
      dutyOverrides: listDutyOverrides(),
      dutyToday: getDutyAssignmentForDate(todayIso),
      dutyTomorrow: getDutyAssignmentForDate(tomorrowIso),
      handoverTarget: getHandoverTargetForToday(todayIso),
    });
  });

  app.put('/api/duty-roster/settings', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
    const rawStart = String(
      req.body?.dutyRotationStartDate ?? '2026-01-01'
    ).trim();

    if (!isValidIsoDate(rawStart)) {
      res.status(400).json({ error: 'Format tanggal acuan tidak valid (YYYY-MM-DD).' });
      return;
    }

    db.prepare('UPDATE settings SET dutyMode = ?, dutyRotationStartDate = ? WHERE id = 1').run(
      'MANUAL',
      rawStart
    );

    const todayIso = getLocalTodayIso();
    const tomorrowIso = addDaysIso(todayIso, 1);
    res.json({
      settings: getSettings(),
      dutyToday: getDutyAssignmentForDate(todayIso),
      dutyTomorrow: getDutyAssignmentForDate(tomorrowIso),
      handoverTarget: getHandoverTargetForToday(todayIso),
      dutyOverrides: listDutyOverrides(),
    });
  });

  app.put('/api/duty-roster/override', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
    const tanggal = String(req.body?.tanggal || '').trim();
    const rawRoles = Array.isArray(req.body?.roles)
      ? req.body.roles
      : req.body?.role
        ? [req.body.role]
        : [];
    const isHoliday = Boolean(req.body?.isHoliday) || rawRoles.length === 0;
    const roles = isHoliday ? [] : normalizeDutyRoles(rawRoles);
    const note = String(req.body?.note || '').trim().slice(0, 160);
    const alasanPerubahan = String(req.body?.alasanPerubahan || '').trim();

    if (!isValidIsoDate(tanggal)) {
      res.status(400).json({ error: 'Tanggal jadwal piket tidak valid (YYYY-MM-DD).' });
      return;
    }
    if (!isHoliday && roles.length === 0) {
      res.status(400).json({ error: 'Pilihan petugas piket tidak valid.' });
      return;
    }

    const todayIso = getLocalTodayIso();
    const tomorrowIso = addDaysIso(todayIso, 1);
    if ((tanggal === todayIso || tanggal === tomorrowIso) && alasanPerubahan.length < 3) {
      res.status(400).json({
        error: 'Perubahan jadwal piket untuk hari ini atau besok wajib menyertakan alasan singkat (minimal 3 karakter).',
      });
      return;
    }

    const officerNames = roles
      .map((r) => getUserRecordByRole(r)?.namaLengkap || r)
      .join(' & ');
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO duty_schedules (tanggal, role, rolesJson, isHoliday, note, updatedById, updatedByName, updatedAt)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(tanggal) DO UPDATE SET
        role = excluded.role,
        rolesJson = excluded.rolesJson,
        isHoliday = excluded.isHoliday,
        note = excluded.note,
        updatedById = excluded.updatedById,
        updatedByName = excluded.updatedByName,
        updatedAt = excluded.updatedAt
    `).run(
      tanggal,
      roles[0] || null,
      JSON.stringify(roles),
      isHoliday ? 1 : 0,
      note,
      req.user!.id,
      req.user!.namaLengkap,
      now
    );

    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'ATUR_PIKET_HARIAN',
      modul: 'Atur Jadwal Piket',
      detail: `${isHoliday ? `Menandai tanggal ${tanggal} sebagai Libur / Kosong` : `Menetapkan petugas piket tanggal ${tanggal} kepada ${officerNames}`}.${note ? ` Keterangan: ${note}.` : ''}${alasanPerubahan ? ` Alasan: ${alasanPerubahan}.` : ''}`,
    });

    res.json({
      dutyOverrides: listDutyOverrides(),
      dutyToday: getDutyAssignmentForDate(todayIso),
      dutyTomorrow: getDutyAssignmentForDate(tomorrowIso),
      handoverTarget: getHandoverTargetForToday(todayIso),
    });
  });

  app.delete('/api/duty-roster/override/:tanggal', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
    const tanggal = String(req.params.tanggal || '').trim();
    const alasanPerubahan = String(req.body?.alasanPerubahan || req.query?.alasan || '').trim();
    if (!isValidIsoDate(tanggal)) {
      res.status(400).json({ error: 'Tanggal jadwal piket tidak valid.' });
      return;
    }

    const todayIso = getLocalTodayIso();
    const tomorrowIso = addDaysIso(todayIso, 1);
    if ((tanggal === todayIso || tanggal === tomorrowIso) && alasanPerubahan.length < 3) {
      res.status(400).json({
        error: 'Penghapusan jadwal piket untuk hari ini atau besok wajib menyertakan alasan singkat (minimal 3 karakter).',
      });
      return;
    }

    db.prepare('DELETE FROM duty_schedules WHERE tanggal = ?').run(tanggal);
    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'ATUR_PIKET_HARIAN',
      modul: 'Atur Jadwal Piket',
      detail: `Menghapus jadwal piket tanggal ${tanggal} menjadi Belum Diatur.${alasanPerubahan ? ` Alasan: ${alasanPerubahan}.` : ''}`,
    });

    res.json({
      dutyOverrides: listDutyOverrides(),
      dutyToday: getDutyAssignmentForDate(todayIso),
      dutyTomorrow: getDutyAssignmentForDate(tomorrowIso),
      handoverTarget: getHandoverTargetForToday(todayIso),
    });
  });

  app.get('/api/handovers', requireAuth, (req: AuthedRequest, res: Response) => {
    const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom.trim() : undefined;
    const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo.trim() : undefined;
    res.json({ handovers: listTaskHandovers({ dateFrom, dateTo }) });
  });

  app.post('/api/handovers', requireAuth, (req: AuthedRequest, res: Response) => {
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    const catatanUmum = String(req.body?.catatanUmum || '').trim();

    const normalized = rawItems.map((it: Record<string, unknown>) => ({
      scheduleId: Number(it.scheduleId),
      decision: (it.decision === 'SELESAI' ? 'SELESAI' : 'LANJUTKAN_BESOK') as 'SELESAI' | 'LANJUTKAN_BESOK',
      catatan: String(it.catatan || '').trim(),
    }));

    const validationErr = validateHandoverSubmissions(normalized);
    if (validationErr) {
      res.status(400).json({ error: validationErr });
      return;
    }

    const todayIso = getLocalTodayIso();
    const handoverTarget = getHandoverTargetForToday(todayIso);
    const targetDateIso = handoverTarget.targetDate;
    const targetDuty = handoverTarget.targetDuty;
    const recipientRoles = handoverTarget.recipientDetermined ? targetDuty.roles : [];
    const recipientName = handoverTarget.recipientDetermined
      ? targetDuty.namaLengkap
      : 'Belum Ditentukan';
    const now = new Date().toISOString();

    let createdHandoverId = 0;
    const handoverItems: TaskHandoverItem[] = [];
    let completedCount = 0;
    let continuedCount = 0;

    db.exec('BEGIN IMMEDIATE TRANSACTION;');
    try {
      for (const item of normalized) {
        const schRow = db
          .prepare('SELECT * FROM schedules WHERE id = ?')
          .get(item.scheduleId) as Record<string, unknown> | undefined;
        if (!schRow) {
          throw new Error(`Jadwal tugas #${item.scheduleId} tidak ditemukan.`);
        }
        const sch = mapSchedule(schRow);
        const earliestDate = sch.originalTanggal || sch.tanggal;

        if (item.decision === 'SELESAI') {
          completedCount += 1;
          db.prepare(
            `UPDATE schedules
             SET status = 'SELESAI',
                 belumDiserahkan = 0,
                 catatanSerahTerima = CASE WHEN ? != '' THEN ? ELSE catatanSerahTerima END,
                 updatedAt = ?
             WHERE id = ?`
          ).run(item.catatan, item.catatan, now, sch.id);

          handoverItems.push({
            scheduleId: sch.id,
            kodeJadwal: sch.kodeJadwal,
            namaKegiatan: sch.namaKegiatan,
            kategoriKegiatan: sch.kategoriKegiatan,
            waktuMulai: sch.waktuMulai,
            waktuSelesai: sch.waktuSelesai,
            aksi: 'SELESAI',
            catatan: item.catatan || 'Diselesaikan sebelum pergantian petugas.',
            tanggalAsal: sch.tanggal,
            originalTanggal: earliestDate,
            overdueDays: Math.max(0, diffDaysIso(earliestDate, sch.tanggal)),
          });
        } else {
          continuedCount += 1;
          const overdueDays = Math.max(1, diffDaysIso(earliestDate, targetDateIso));
          db.prepare(
            `UPDATE schedules
             SET tanggal = ?,
                 originalTanggal = COALESCE(originalTanggal, ?),
                 limpahanDariNama = ?,
                 limpahanDariTanggal = ?,
                 catatanSerahTerima = ?,
                 belumDiserahkan = 0,
                 status = CASE WHEN status = 'DITUNDA' THEN 'TERJADWAL' ELSE status END,
                 updatedAt = ?
             WHERE id = ?`
          ).run(
            targetDateIso,
            earliestDate,
            req.user!.namaLengkap,
            sch.tanggal,
            item.catatan,
            now,
            sch.id
          );

          handoverItems.push({
            scheduleId: sch.id,
            kodeJadwal: sch.kodeJadwal,
            namaKegiatan: sch.namaKegiatan,
            kategoriKegiatan: sch.kategoriKegiatan,
            waktuMulai: sch.waktuMulai,
            waktuSelesai: sch.waktuSelesai,
            aksi: 'LANJUTKAN_BESOK',
            catatan: item.catatan,
            tanggalAsal: sch.tanggal,
            originalTanggal: earliestDate,
            overdueDays,
          });
        }
      }

      const statusPenerimaan = continuedCount === 0 ? 'DITERIMA' : 'MENUNGGU';
      const insertRes = db
        .prepare(`
          INSERT INTO task_handovers (
            tanggalAsal, tanggalTujuan, dariRole, dariNama, keRole, keRolesJson, keNama,
            tipe, tasksJson, catatanUmum, statusPenerimaan, diterimaOleh, diterimaAt, createdAt
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'SERAH_TERIMA', ?, ?, ?, ?, ?, ?)
        `)
        .run(
          todayIso,
          targetDateIso,
          req.user!.role,
          req.user!.namaLengkap,
          recipientRoles[0] || null,
          JSON.stringify(recipientRoles),
          recipientName,
          JSON.stringify(handoverItems),
          catatanUmum,
          statusPenerimaan,
          continuedCount === 0 ? req.user!.namaLengkap : null,
          continuedCount === 0 ? now : null,
          now
        );
      createdHandoverId = Number(insertRes.lastInsertRowid);

      logActivity({
        userId: req.user!.id,
        userName: req.user!.namaLengkap,
        role: req.user!.role,
        aksi: 'SERAH_TERIMA_TUGAS',
        modul: 'Jadwal Kegiatan',
        detail: `${req.user!.namaLengkap} menyerahkan tugas harian (${completedCount} selesai, ${continuedCount} dilanjutkan ke ${recipientName} tanggal ${targetDateIso}${handoverTarget.skippedHolidays > 0 ? ' melewati hari libur' : ''}).`,
      });

      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      res.status(400).json({ error: (err as Error).message });
      return;
    }

    const handover = mapTaskHandover(
      db.prepare('SELECT * FROM task_handovers WHERE id = ?').get(createdHandoverId) as Record<string, unknown>
    );

    res.status(201).json({ handover, dutyTomorrow: targetDuty, handoverTarget });
  });

  app.post('/api/handovers/:id/accept', requireAuth, (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    const existingRow = db.prepare('SELECT * FROM task_handovers WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existingRow) {
      res.status(404).json({ error: 'Data serah terima tugas tidak ditemukan.' });
      return;
    }
    const existing = mapTaskHandover(existingRow);
    if (existing.statusPenerimaan === 'DITERIMA') {
      res.json({ handover: existing });
      return;
    }
    const isTargetOfficer =
      existing.keRoles.length === 0 || existing.keRoles.includes(req.user!.role);
    if (!isTargetOfficer && !req.user!.isAdmin) {
      res.status(403).json({ error: `Serah terima ini ditujukan untuk ${existing.keNama}.` });
      return;
    }

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE task_handovers
      SET statusPenerimaan = 'DITERIMA', diterimaOleh = ?, diterimaAt = ?
      WHERE id = ?
    `).run(req.user!.namaLengkap, now, id);

    // Clear red belumDiserahkan flag on handed-over tasks once explicitly received
    for (const item of existing.items) {
      if (item.aksi !== 'SELESAI') {
        db.prepare('UPDATE schedules SET belumDiserahkan = 0, updatedAt = ? WHERE id = ?').run(now, item.scheduleId);
      }
    }

    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'TERIMA_SERAH_TERIMA',
      modul: 'Jadwal Kegiatan',
      detail: `${req.user!.namaLengkap} menerima serah terima tugas dari ${existing.dariNama} (${existing.tanggalAsal} -> ${existing.tanggalTujuan}).`,
    });

    const updated = mapTaskHandover(
      db.prepare('SELECT * FROM task_handovers WHERE id = ?').get(id) as Record<string, unknown>
    );
    res.json({ handover: updated });
  });

  app.post('/api/handovers/accept-public', (req: Request, res: Response) => {
    const clientIp = getClientIp(req);
    const ipLimit = authRateLimiter.checkAndConsume(`accept-handover:${clientIp}`, 20, FIFTEEN_MINUTES_MS);
    if (!ipLimit.allowed) {
      res.status(429).json({
        error: `Terlalu banyak percobaan. Silakan tunggu ${ipLimit.retryAfterSeconds} detik.`,
      });
      return;
    }

    const role = String(req.body?.role || '').trim() as UserRole;
    if (!ALLOWED_ROLES.includes(role)) {
      res.status(400).json({ error: 'Pilihan petugas tidak valid.' });
      return;
    }

    const roleLimit = authRateLimiter.checkAndConsume(`unlock-role:${clientIp}:${role}`, 10, FIFTEEN_MINUTES_MS);
    if (!roleLimit.allowed) {
      res.status(429).json({
        error: `Terlalu banyak percobaan PIN untuk petugas ini. Silakan tunggu ${roleLimit.retryAfterSeconds} detik.`,
      });
      return;
    }

    const officerRecord = getUserRecordByRole(role);
    if (!officerRecord) {
      res.status(404).json({ error: 'Data petugas tidak ditemukan.' });
      return;
    }

    const settings = getSettings();
    const pin = String(req.body?.pin ?? '');
    if (settings.requirePasswordLogin) {
      if (!officerRecord.pinHash) {
        res.status(409).json({
          error: `Buat PIN terlebih dahulu untuk ${officerRecord.namaLengkap} sebelum menerima serah terima.`,
          requiresSetup: true,
        });
        return;
      }
      if (!pin) {
        res.status(400).json({ error: 'Masukkan PIN pribadi Anda di bawah untuk mengonfirmasi penerimaan serah terima.' });
        return;
      }
      if (!verifyPassword(pin, officerRecord.pinHash)) {
        res.status(401).json({ error: 'PIN petugas tidak sesuai.' });
        return;
      }
    }

    const requestedIds = Array.isArray(req.body?.handoverIds)
      ? (req.body.handoverIds as unknown[]).map(Number).filter((n) => Number.isFinite(n) && n > 0)
      : [];

    const allPending = (
      db
        .prepare("SELECT * FROM task_handovers WHERE statusPenerimaan = 'MENUNGGU'")
        .all() as Array<Record<string, unknown>>
    )
      .map(mapTaskHandover)
      .filter((h) => h.keRoles.length === 0 || h.keRoles.includes(role));

    const targets =
      requestedIds.length > 0
        ? allPending.filter((h) => requestedIds.includes(h.id))
        : allPending;

    if (targets.length === 0) {
      res.json({
        acceptedCount: 0,
        diterimaOleh: officerRecord.namaLengkap,
        diterimaAt: new Date().toISOString(),
        pendingHandoversByRole: getPendingHandoversByRole(),
      });
      return;
    }

    const now = new Date().toISOString();
    db.exec('BEGIN IMMEDIATE TRANSACTION;');
    try {
      for (const h of targets) {
        db.prepare(`
          UPDATE task_handovers
          SET statusPenerimaan = 'DITERIMA', diterimaOleh = ?, diterimaAt = ?
          WHERE id = ? AND statusPenerimaan = 'MENUNGGU'
        `).run(officerRecord.namaLengkap, now, h.id);

        for (const item of h.items) {
          if (item.aksi !== 'SELESAI') {
            db.prepare('UPDATE schedules SET belumDiserahkan = 0, updatedAt = ? WHERE id = ?').run(now, item.scheduleId);
          }
        }

        logActivity({
          userId: officerRecord.id,
          userName: officerRecord.namaLengkap,
          role: officerRecord.role,
          aksi: 'TERIMA_SERAH_TERIMA',
          modul: 'Jadwal Kegiatan',
          detail: `${officerRecord.namaLengkap} menerima serah terima tugas dari ${h.dariNama} (${h.tanggalAsal} -> ${h.tanggalTujuan}) pada panel pilih petugas.`,
        });
      }
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      res.status(500).json({ error: (err as Error).message });
      return;
    }

    res.json({
      acceptedCount: targets.length,
      diterimaOleh: officerRecord.namaLengkap,
      diterimaAt: now,
      pendingHandoversByRole: getPendingHandoversByRole(),
    });
  });

  // ==================== REVISIONS & AUDIT LOGS ====================
  app.get('/api/revisions/:entityType/:entityId', requireAuth, (req: AuthedRequest, res: Response) => {
    const rows = db
      .prepare('SELECT * FROM transaction_revisions WHERE entityType = ? AND entityId = ? ORDER BY id DESC')
      .all(String(req.params.entityType).toUpperCase(), Number(req.params.entityId)) as Array<Record<string, unknown>>;
    res.json({ revisions: rows.map(mapRevision) });
  });

  app.get('/api/audit-logs', requireAuth, (_req: AuthedRequest, res: Response) => {
    const rows = db.prepare('SELECT * FROM activity_logs ORDER BY id DESC LIMIT 250').all() as Array<Record<string, unknown>>;
    res.json({ logs: rows.map(mapActivityLog) });
  });

  // ==================== SETTINGS & BACKUP / RESTORE ====================
  app.put('/api/settings', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
    const current = getSettings();
    const namaPondok = String(req.body?.namaPondok ?? current.namaPondok).trim();
    const alamatPondok = String(req.body?.alamatPondok ?? current.alamatPondok).trim();
    const namaPengasuh = String(req.body?.namaPengasuh ?? current.namaPengasuh).trim();
    const namaPetugas1 = String(req.body?.namaPetugas1 ?? current.namaPetugas1).trim();
    const namaPetugas2 = String(req.body?.namaPetugas2 ?? current.namaPetugas2).trim();
    const namaPetugas3 = String(req.body?.namaPetugas3 ?? current.namaPetugas3).trim();
    const izinPetugas1Pengeluaran = req.body?.izinPetugas1Pengeluaran !== undefined
      ? Boolean(req.body.izinPetugas1Pengeluaran)
      : current.izinPetugas1Pengeluaran;
    const rekeningBankUtama = String(req.body?.rekeningBankUtama ?? current.rekeningBankUtama).trim();
    const autoBackupHari = Math.max(1, Math.min(30, Number(req.body?.autoBackupHari ?? current.autoBackupHari)));

    const judulHalamanAwal = String(req.body?.judulHalamanAwal ?? current.judulHalamanAwal).trim() || current.judulHalamanAwal;
    const kalimatSambutan = String(req.body?.kalimatSambutan ?? current.kalimatSambutan).trim() || current.kalimatSambutan;
    const pesanMotivasi = String(req.body?.pesanMotivasi ?? current.pesanMotivasi).trim() || current.pesanMotivasi;
    const deskripsiAplikasi = String(req.body?.deskripsiAplikasi ?? current.deskripsiAplikasi).trim() || current.deskripsiAplikasi;
    const infoBendahara = String(req.body?.infoBendahara ?? current.infoBendahara).trim() || current.infoBendahara;

    const allowedColors: ThemeColorPreset[] = ['emerald', 'teal', 'sky', 'indigo', 'amber'];
    const rawColor = String(req.body?.warnaUtama ?? current.warnaUtama) as ThemeColorPreset;
    const warnaUtama: ThemeColorPreset = allowedColors.includes(rawColor) ? rawColor : current.warnaUtama;
    const temaDefault: ThemeMode = req.body?.temaDefault === 'dark' ? 'dark' : req.body?.temaDefault === 'light' ? 'light' : current.temaDefault;
    const tampilGrafikDashboard = req.body?.tampilGrafikDashboard !== undefined
      ? Boolean(req.body.tampilGrafikDashboard)
      : current.tampilGrafikDashboard;
    const tampilTransaksiTerbaru = req.body?.tampilTransaksiTerbaru !== undefined
      ? Boolean(req.body.tampilTransaksiTerbaru)
      : current.tampilTransaksiTerbaru;

    let logoDataUrl: string | null = current.logoDataUrl;
    if (req.body?.logoDataUrl !== undefined) {
      if (req.body.logoDataUrl === null || req.body.logoDataUrl === '') {
        logoDataUrl = null;
      } else {
        const rawLogo = String(req.body.logoDataUrl).trim();
        const isAllowedImage = /^data:image\/(png|jpeg|jpg|webp|svg\+xml);/i.test(rawLogo);
        if (!isAllowedImage) {
          res.status(400).json({ error: 'Format logo tidak valid. Gunakan PNG, JPG, WEBP, atau SVG.' });
          return;
        }
        if (rawLogo.length > 2_800_000) {
          res.status(400).json({ error: 'Ukuran logo terlalu besar (maksimal sekitar 2 MB).' });
          return;
        }
        logoDataUrl = rawLogo;
      }
    }

    db.prepare(`
      UPDATE settings SET
        namaPondok = ?, alamatPondok = ?, namaPengasuh = ?, namaPetugas1 = ?, namaPetugas2 = ?, namaPetugas3 = ?,
        izinPetugas1Pengeluaran = ?, rekeningBankUtama = ?, autoBackupHari = ?, logoDataUrl = ?,
        judulHalamanAwal = ?, kalimatSambutan = ?, pesanMotivasi = ?, deskripsiAplikasi = ?,
        warnaUtama = ?, temaDefault = ?, infoBendahara = ?, tampilGrafikDashboard = ?, tampilTransaksiTerbaru = ?
      WHERE id = 1
    `).run(
      namaPondok,
      alamatPondok,
      namaPengasuh,
      namaPetugas1,
      namaPetugas2,
      namaPetugas3,
      izinPetugas1Pengeluaran ? 1 : 0,
      rekeningBankUtama,
      autoBackupHari,
      logoDataUrl,
      judulHalamanAwal,
      kalimatSambutan,
      pesanMotivasi,
      deskripsiAplikasi,
      warnaUtama,
      temaDefault,
      infoBendahara,
      tampilGrafikDashboard ? 1 : 0,
      tampilTransaksiTerbaru ? 1 : 0
    );

    // Keep officer names synced on the 3 user rows
    db.prepare("UPDATE users SET namaLengkap = ? WHERE role = 'PETUGAS_1'").run(namaPetugas1);
    db.prepare("UPDATE users SET namaLengkap = ? WHERE role = 'PETUGAS_2'").run(namaPetugas2);
    db.prepare("UPDATE users SET namaLengkap = ? WHERE role = 'PETUGAS_3'").run(namaPetugas3);

    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'UBAH_PENGATURAN',
      modul: 'Pengaturan',
      detail: `Memperbarui pengaturan lembaga, halaman awal, dan tema tampilan (${warnaUtama}/${temaDefault})`,
    });

    res.json({ settings: getSettings() });
  });

  app.post('/api/backups/create', requireAuth, (req: AuthedRequest, res: Response) => {
    const catatan = String(req.body?.catatan || 'Backup manual oleh petugas').trim();
    const backup = createJsonBackupSnapshot({
      tipeBackup: 'MANUAL',
      dibuatOleh: req.user!.namaLengkap,
      catatan,
    });
    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'BACKUP_MANUAL',
      modul: 'Backup & Pemulihan',
      detail: `Membuat file backup ${backup.namaFile} (${backup.ukuranBytes} byte)`,
    });
    res.status(201).json({ backup, settings: getSettings() });
  });

  function resolveBackupFilePath(rawFilename: string): { filePath: string; safeName: string } | null {
    const trimmed = rawFilename.trim();
    const safeName = path.basename(trimmed);
    if (!safeName || safeName !== trimmed || !/^[a-zA-Z0-9._-]+\.json$/.test(safeName)) {
      return null;
    }
    const baseDir = path.resolve(BACKUP_DIR);
    const filePath = path.resolve(baseDir, safeName);
    if (!filePath.startsWith(baseDir + path.sep)) {
      return null;
    }
    return { filePath, safeName };
  }

  app.get('/api/backups/download/:filename', requireAuth, (req: AuthedRequest, res: Response) => {
    const resolved = resolveBackupFilePath(String(req.params.filename || ''));
    if (!resolved || !fs.existsSync(resolved.filePath)) {
      res.status(404).json({ error: 'File backup tidak ditemukan di server.' });
      return;
    }
    res.download(resolved.filePath, resolved.safeName);
  });

  app.post('/api/backups/verify', requireAuth, (req: AuthedRequest, res: Response) => {
    let targetSnapshot: unknown = req.body?.snapshot;
    let sourceLabel = 'File Unggahan';

    if (!targetSnapshot && req.body?.filename) {
      const resolved = resolveBackupFilePath(String(req.body.filename || ''));
      if (!resolved || !fs.existsSync(resolved.filePath)) {
        res.status(404).json({ error: 'File backup tidak ditemukan di server.' });
        return;
      }
      sourceLabel = resolved.safeName;
      try {
        targetSnapshot = JSON.parse(fs.readFileSync(resolved.filePath, 'utf-8'));
      } catch {
        res.status(400).json({ error: 'File backup rusak atau bukan format JSON yang dapat dibaca.' });
        return;
      }
    }

    const report = verifyBackupSnapshotIntegrity(targetSnapshot);
    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'UJI_VALIDASI_BACKUP',
      modul: 'Backup & Pemulihan',
      detail: `Menguji integritas ${sourceLabel}: ${report.valid ? 'VALID' : `Ditemukan ${report.issues.length} kendala`} (${report.summary.receiptsCount} penerimaan, ${report.summary.expensesCount} pengeluaran).`,
    });

    res.json({ report });
  });

  app.post('/api/backups/restore', requireAuth, (req: AuthedRequest, res: Response) => {
    const snapshot = req.body?.snapshot;
    const integrity = verifyBackupSnapshotIntegrity(snapshot);
    if (!integrity.valid) {
      res.status(400).json({
        error: `File backup gagal melewati uji integritas: ${integrity.issues[0] || 'Format tidak valid.'}`,
      });
      return;
    }

    // Create safety backup before restoring
    createJsonBackupSnapshot({
      tipeBackup: 'OTOMATIS',
      dibuatOleh: `Sistem Sebelum Restore (${req.user!.namaLengkap})`,
      catatan: 'Backup pengaman otomatis sebelum proses pemulihan data',
    });

    const p1 = db.prepare("SELECT id FROM users WHERE role = 'PETUGAS_1'").get() as { id: number };
    const p2 = db.prepare("SELECT id FROM users WHERE role = 'PETUGAS_2'").get() as { id: number };
    const p3 = db.prepare("SELECT id FROM users WHERE role = 'PETUGAS_3'").get() as { id: number };
    const validUserIds = new Set([p1.id, p2.id, p3.id]);
    const fallbackUid = p3.id;

    db.exec('BEGIN TRANSACTION;');
    try {
      db.exec(`
        DELETE FROM transaction_revisions;
        DELETE FROM inspections;
        DELETE FROM reconciliations;
        DELETE FROM arrears;
        DELETE FROM deposits;
        DELETE FROM expenses;
        DELETE FROM receipts;
      `);
      if (Array.isArray(snapshot.schedules)) {
        db.exec('DELETE FROM schedules;');
      }

      for (const r of snapshot.receipts || []) {
        const uid = validUserIds.has(Number(r.petugasId)) ? Number(r.petugasId) : fallbackUid;
        db.prepare(`
          INSERT INTO receipts (
            id, nomorTransaksi, tanggal, namaPembayar, keterangan, jenisPenerimaan, periodePembayaran,
            nominal, metodePembayaran, tujuanAkun, buktiNama, buktiDataUrl, petugasId, petugasNama,
            statusVerifikasi, verifiedBy, verifiedAt, catatanVerifikasi, isVoided,
            isLocked, lockedBy, lockedAt, createdAt, updatedAt
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          r.id, r.nomorTransaksi, r.tanggal, r.namaPembayar, r.keterangan, r.jenisPenerimaan,
          r.periodePembayaran, r.nominal, r.metodePembayaran, r.tujuanAkun, r.buktiNama ?? null,
          r.buktiDataUrl ?? null, uid, r.petugasNama, r.statusVerifikasi, r.verifiedBy ?? null,
          r.verifiedAt ?? null, r.catatanVerifikasi ?? null, r.isVoided ? 1 : 0,
          r.isLocked ? 1 : 0, r.lockedBy ?? null, r.lockedAt ?? null, r.createdAt, r.updatedAt
        );
      }

      for (const e of snapshot.expenses || []) {
        const uid = validUserIds.has(Number(e.petugasId)) ? Number(e.petugasId) : fallbackUid;
        db.prepare(`
          INSERT INTO expenses (
            id, nomorTransaksi, tanggal, kategori, uraian, nominal, sumberDana, penerimaDana,
            buktiNama, buktiDataUrl, petugasId, petugasNama, statusPemeriksaan, verifiedBy, verifiedAt,
            catatanPemeriksaan, isVoided, isLocked, lockedBy, lockedAt, createdAt, updatedAt
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          e.id, e.nomorTransaksi, e.tanggal, e.kategori, e.uraian, e.nominal, e.sumberDana,
          e.penerimaDana, e.buktiNama ?? null, e.buktiDataUrl ?? null, uid, e.petugasNama,
          e.statusPemeriksaan, e.verifiedBy ?? null, e.verifiedAt ?? null, e.catatanPemeriksaan ?? null,
          e.isVoided ? 1 : 0, e.isLocked ? 1 : 0, e.lockedBy ?? null, e.lockedAt ?? null, e.createdAt, e.updatedAt
        );
      }

      for (const d of snapshot.deposits || []) {
        const uid = validUserIds.has(Number(d.petugasId)) ? Number(d.petugasId) : fallbackUid;
        db.prepare(`
          INSERT INTO deposits (
            id, nomorSetoran, tanggal, nominal, sumberDana, rekeningTujuan, buktiNama, buktiDataUrl,
            petugasId, petugasPenyetor, keterangan, statusPemeriksaan, verifiedBy, verifiedAt,
            catatanPemeriksaan, isLocked, lockedBy, lockedAt, createdAt, updatedAt
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          d.id, d.nomorSetoran, d.tanggal, d.nominal, d.sumberDana === 'BANK' ? 'BANK' : 'KAS',
          d.rekeningTujuan, d.buktiNama ?? null,
          d.buktiDataUrl ?? null, uid, d.petugasPenyetor, d.keterangan, d.statusPemeriksaan,
          d.verifiedBy ?? null, d.verifiedAt ?? null, d.catatanPemeriksaan ?? null,
          d.isLocked ? 1 : 0, d.lockedBy ?? null, d.lockedAt ?? null, d.createdAt, d.updatedAt
        );
      }

      for (const a of snapshot.arrears || []) {
        const uid = validUserIds.has(Number(a.petugasId)) ? Number(a.petugasId) : fallbackUid;
        db.prepare(`
          INSERT INTO arrears (
            id, nomorCatatan, namaPenunggak, jenisKewajiban, periodeTunggakan, nominalKewajiban,
            nominalDibayar, sisaTunggakan, tanggalPencatatan, keterangan, statusPembayaran, petugasId,
            createdAt, updatedAt
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          a.id, a.nomorCatatan, a.namaPenunggak, a.jenisKewajiban, a.periodeTunggakan,
          a.nominalKewajiban, a.nominalDibayar, a.sisaTunggakan, a.tanggalPencatatan, a.keterangan,
          a.statusPembayaran, uid, a.createdAt, a.updatedAt
        );
      }

      for (const ins of snapshot.inspections || []) {
        const uid = validUserIds.has(Number(ins.pemeriksaId)) ? Number(ins.pemeriksaId) : fallbackUid;
        db.prepare(`
          INSERT INTO inspections (
            id, nomorPemeriksaan, tanggalPemeriksaan, periodeLabel, pemeriksaId, pemeriksaNama,
            hasilPemeriksaan, kesesuaianPenerimaan, kesesuaianPengeluaran, kesesuaianBukti,
            kesesuaianBku, kesesuaianKasTunai, kesesuaianRekening, kesesuaianSetoran,
            selisihSaldo, catatanTemuan, createdAt
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          ins.id, ins.nomorPemeriksaan, ins.tanggalPemeriksaan, ins.periodeLabel, uid,
          ins.pemeriksaNama, ins.hasilPemeriksaan, ins.kesesuaianPenerimaan ? 1 : 0,
          ins.kesesuaianPengeluaran ? 1 : 0, ins.kesesuaianBukti ? 1 : 0, ins.kesesuaianBku ? 1 : 0,
          ins.kesesuaianKasTunai ? 1 : 0, ins.kesesuaianRekening ? 1 : 0, ins.kesesuaianSetoran ? 1 : 0,
          ins.selisihSaldo, ins.catatanTemuan, ins.createdAt
        );
      }

      for (const rec of snapshot.reconciliations || []) {
        const uid = validUserIds.has(Number(rec.pemeriksaId)) ? Number(rec.pemeriksaId) : fallbackUid;
        db.prepare(`
          INSERT INTO reconciliations (
            id, nomorRekonsiliasi, tanggal, periodeLabel, saldoKasAplikasi, saldoKasFisik, pecahanKasJson,
            saldoBankAplikasi, saldoBankMutasi, selisihKas, selisihBank, penyebabSelisih,
            tindakLanjut, statusPenyelesaian, pemeriksaId, pemeriksaNama, createdAt, updatedAt
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          rec.id, rec.nomorRekonsiliasi, rec.tanggal, rec.periodeLabel, rec.saldoKasAplikasi,
          rec.saldoKasFisik, rec.pecahanKasJson ?? null, rec.saldoBankAplikasi, rec.saldoBankMutasi, rec.selisihKas,
          rec.selisihBank, rec.penyebabSelisih, rec.tindakLanjut, rec.statusPenyelesaian,
          uid, rec.pemeriksaNama, rec.createdAt, rec.updatedAt
        );
      }

      if (Array.isArray(snapshot.schedules)) {
        for (const sch of snapshot.schedules) {
          const uid = validUserIds.has(Number(sch.petugasId)) ? Number(sch.petugasId) : fallbackUid;
          db.prepare(`
            INSERT INTO schedules (
              id, kodeJadwal, namaKegiatan, kategoriKegiatan, tanggal, waktuMulai, waktuSelesai,
              lokasi, penanggungJawab, estimasiAnggaran, frekuensi, status, catatan,
              petugasId, originalTanggal, limpahanDariNama, limpahanDariTanggal,
              catatanSerahTerima, belumDiserahkan, lastRolloverDate, createdAt, updatedAt
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            sch.id, sch.kodeJadwal, sch.namaKegiatan, sch.kategoriKegiatan, sch.tanggal,
            sch.waktuMulai || '08:00', sch.waktuSelesai || '09:30', sch.lokasi || '',
            sch.penanggungJawab || '', Number(sch.estimasiAnggaran || 0), sch.frekuensi || 'SEKALI',
            sch.status || 'TERJADWAL', sch.catatan || '', uid,
            sch.originalTanggal ?? null, sch.limpahanDariNama ?? null, sch.limpahanDariTanggal ?? null,
            sch.catatanSerahTerima || '', sch.belumDiserahkan ? 1 : 0, sch.lastRolloverDate ?? null,
            sch.createdAt || new Date().toISOString(), sch.updatedAt || new Date().toISOString()
          );
        }
      }

      if (Array.isArray(snapshot.duty_schedules)) {
        db.exec('DELETE FROM duty_schedules;');
        for (const ds of snapshot.duty_schedules) {
          if (ds?.tanggal) {
            let roles: UserRole[] = [];
            try {
              const raw = ds.rolesJson ? JSON.parse(String(ds.rolesJson)) : ds.roles;
              roles = normalizeDutyRoles(raw);
            } catch {
              roles = [];
            }
            if (roles.length === 0 && ds.role && ALLOWED_ROLES.includes(ds.role)) {
              roles = [ds.role];
            }
            const isHoliday = Boolean(ds.isHoliday) || roles.length === 0;
            db.prepare(`
              INSERT OR REPLACE INTO duty_schedules (tanggal, role, rolesJson, isHoliday, note, updatedById, updatedByName, updatedAt)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            `).run(
              ds.tanggal,
              isHoliday ? null : roles[0] || null,
              JSON.stringify(isHoliday ? [] : roles),
              isHoliday ? 1 : 0,
              String(ds.note || ''),
              ds.updatedById ?? null,
              ds.updatedByName ?? null,
              ds.updatedAt || new Date().toISOString()
            );
          }
        }
      }

      if (Array.isArray(snapshot.task_handovers)) {
        db.exec('DELETE FROM task_handovers;');
        for (const th of snapshot.task_handovers) {
          const keRoles = th.keRolesJson
            ? String(th.keRolesJson)
            : JSON.stringify(th.keRoles || (th.keRole ? [th.keRole] : []));
          db.prepare(`
            INSERT INTO task_handovers (
              id, tanggalAsal, tanggalTujuan, dariRole, dariNama, keRole, keRolesJson, keNama,
              tipe, tasksJson, catatanUmum, statusPenerimaan, diterimaOleh, diterimaAt, createdAt
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            th.id, th.tanggalAsal, th.tanggalTujuan, th.dariRole, th.dariNama,
            th.keRole ?? null, keRoles, th.keNama,
            th.tipe === 'GESER_OTOMATIS' ? 'GESER_OTOMATIS' : 'SERAH_TERIMA',
            typeof th.tasksJson === 'string' ? th.tasksJson : JSON.stringify(th.items || []),
            th.catatanUmum || '',
            th.statusPenerimaan === 'DITERIMA' ? 'DITERIMA' : 'MENUNGGU',
            th.diterimaOleh ?? null, th.diterimaAt ?? null,
            th.createdAt || new Date().toISOString()
          );
        }
      }

      for (const rev of snapshot.transaction_revisions || []) {
        const uid = validUserIds.has(Number(rev.changedById)) ? Number(rev.changedById) : fallbackUid;
        db.prepare(`
          INSERT INTO transaction_revisions (
            id, entityType, entityId, nomorReferensi, alasanPerubahan, dataSebelumJson,
            dataSesudahJson, changedById, changedByName, createdAt
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          rev.id, rev.entityType, rev.entityId, rev.nomorReferensi, rev.alasanPerubahan,
          rev.dataSebelumJson, rev.dataSesudahJson, uid, rev.changedByName, rev.createdAt
        );
      }

      if (Array.isArray(snapshot.categories) && snapshot.categories.length > 0) {
        db.exec('DELETE FROM categories;');
        for (const cat of snapshot.categories) {
          db.prepare(`
            INSERT OR IGNORE INTO categories (id, tipe, nama, deskripsi, isActive, createdAt, updatedAt)
            VALUES (?, ?, ?, ?, ?, ?, ?)
          `).run(
            cat.id,
            cat.tipe === 'PENGELUARAN' ? 'PENGELUARAN' : 'PENERIMAAN',
            cat.nama,
            cat.deskripsi ?? '',
            cat.isActive ? 1 : 0,
            cat.createdAt || new Date().toISOString(),
            cat.updatedAt || new Date().toISOString()
          );
        }
      }

      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      res.status(500).json({ error: `Gagal memulihkan database: ${(err as Error).message}` });
      return;
    }

    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'RESTORE_BACKUP',
      modul: 'Backup & Pemulihan',
      detail: 'Memulihkan data pembukuan dari file backup JSON.',
    });

    res.json({ ok: true });
  });

  // ==================== SOP SIMULATION TEST DATA (PROTECTED AGAINST OVERWRITE) ====================
  app.post('/api/system/seed-sop-test', requireAuth, (req: AuthedRequest, res: Response) => {
    const existingCounts = db
      .prepare(`
        SELECT
          (SELECT COUNT(*) FROM receipts) +
          (SELECT COUNT(*) FROM expenses) +
          (SELECT COUNT(*) FROM deposits) +
          (SELECT COUNT(*) FROM arrears) AS totalRows
      `)
      .get() as { totalRows: number };

    const confirmOverwrite = Boolean(req.body?.confirmOverwrite);
    if (existingCounts.totalRows > 0 && !confirmOverwrite) {
      res.status(409).json({
        error: `Pembukuan saat ini sudah memiliki ${existingCounts.totalRows} catatan transaksi/tunggakan. Untuk melindungi data nyata pondok, muat ulang simulasi diblokir kecuali Anda mengonfirmasi penimpaan data uji.`,
        requiresConfirmation: true,
        existingCount: existingCounts.totalRows,
      });
      return;
    }

    if (existingCounts.totalRows > 0) {
      createJsonBackupSnapshot({
        tipeBackup: 'OTOMATIS',
        dibuatOleh: `Sistem Sebelum Simulasi SOP (${req.user!.namaLengkap})`,
        catatan: 'Backup pengaman otomatis sebelum memuat skenario uji SOP 3 Petugas',
      });
    }

    const p1 = db.prepare("SELECT id, namaLengkap FROM users WHERE role = 'PETUGAS_1'").get() as { id: number; namaLengkap: string };
    const p2 = db.prepare("SELECT id, namaLengkap FROM users WHERE role = 'PETUGAS_2'").get() as { id: number; namaLengkap: string };
    const p3 = db.prepare("SELECT id, namaLengkap FROM users WHERE role = 'PETUGAS_3'").get() as { id: number; namaLengkap: string };
    const settings = getSettings();
    const now = new Date().toISOString();

    db.exec('BEGIN TRANSACTION;');
    try {
      db.exec(`
        DELETE FROM transaction_revisions;
        DELETE FROM inspections;
        DELETE FROM reconciliations;
        DELETE FROM schedules;
        DELETE FROM arrears;
        DELETE FROM deposits;
        DELETE FROM expenses;
        DELETE FROM receipts;
      `);

      // Seed SOP test scenario with direct TERVERIFIKASI posting & audit locks
      db.prepare(`
        INSERT INTO receipts (
          nomorTransaksi, tanggal, namaPembayar, keterangan, jenisPenerimaan, periodePembayaran,
          nominal, metodePembayaran, tujuanAkun, petugasId, petugasNama, statusVerifikasi,
          verifiedBy, verifiedAt, isVoided, isLocked, lockedBy, lockedAt, createdAt, updatedAt
        ) VALUES
        ('PNR-202611-0001', '2026-11-02', 'H. Ridwan (Pembayaran Uji 1)', 'Uji SOP: Penerimaan Tunai Infak Makan', 'Infak Makan', 'November 2026', 1000000, 'TUNAI', 'KAS', ?, ?, 'TERVERIFIKASI', ?, ?, 0, 1, ?, ?, '2026-11-02T09:00:00Z', ?),
        ('PNR-202611-0002', '2026-11-05', 'Ibu Hj. Aminah (Pembayaran Uji 2)', 'Uji SOP: Penerimaan Transfer Infak Listrik & Pendidikan', 'Infak Listrik', 'November 2026', 2000000, 'TRANSFER', 'BANK', ?, ?, 'TERVERIFIKASI', ?, ?, 0, 1, ?, ?, '2026-11-05T10:00:00Z', ?),
        ('PNR-202611-0003', '2026-11-18', 'Bpk. M. Yusuf', 'Pembayaran Infak Makan (belum dikunci audit)', 'Infak Makan', 'November 2026', 450000, 'TUNAI', 'KAS', ?, ?, 'TERVERIFIKASI', ?, ?, 0, 0, NULL, NULL, '2026-11-18T08:30:00Z', ?)
      `).run(
        p1.id, p1.namaLengkap, p2.namaLengkap, now, p3.namaLengkap, now, now,
        p1.id, p1.namaLengkap, p2.namaLengkap, now, p3.namaLengkap, now, now,
        p1.id, p1.namaLengkap, p1.namaLengkap, now, now
      );

      db.prepare(`
        INSERT INTO expenses (
          nomorTransaksi, tanggal, kategori, uraian, nominal, sumberDana, penerimaDana,
          petugasId, petugasNama, statusPemeriksaan, verifiedBy, verifiedAt, isVoided,
          isLocked, lockedBy, lockedAt, createdAt, updatedAt
        ) VALUES
        ('PNG-202611-0001', '2026-11-07', 'Belanja Dapur & Konsumsi', 'Uji SOP: Pengeluaran Tunai Kebutuhan Dapur', 300000, 'KAS', 'Unit Dapur Pondok', ?, ?, 'TERVERIFIKASI', ?, ?, 0, 1, ?, ?, '2026-11-07T11:00:00Z', ?)
      `).run(p3.id, p3.namaLengkap, p2.namaLengkap, now, p3.namaLengkap, now, now);

      db.prepare(`
        INSERT INTO deposits (
          nomorSetoran, tanggal, nominal, sumberDana, rekeningTujuan, petugasId, petugasPenyetor,
          keterangan, statusPemeriksaan, verifiedBy, verifiedAt, isLocked, lockedBy, lockedAt, createdAt, updatedAt
        ) VALUES
        ('STR-202611-0001', '2026-11-10', 500000, 'KAS', ?, ?, ?, 'Uji SOP: Setoran Kas Tunai kepada Pimpinan Pondok', 'TERVERIFIKASI', ?, ?, 1, ?, ?, '2026-11-10T13:00:00Z', ?)
      `).run(settings.namaPengasuh, p3.id, p3.namaLengkap, p2.namaLengkap, now, p3.namaLengkap, now, now);

      db.prepare(`
        INSERT INTO arrears (
          nomorCatatan, namaPenunggak, jenisKewajiban, periodeTunggakan, nominalKewajiban,
          nominalDibayar, sisaTunggakan, tanggalPencatatan, keterangan, statusPembayaran,
          petugasId, createdAt, updatedAt
        ) VALUES
        ('TNG-202611-0001', 'Sdr. Rahmat Hidayat', 'Infak Makan', 'November 2026', 450000, 200000, 250000, '2026-11-12', 'Uji catatan tunggakan sebagian', 'MENUNGGAK_SEBAGIAN', ?, '2026-11-12T09:00:00Z', ?),
        ('TNG-202611-0002', 'Sdr. Fajar Maulana', 'Infak Listrik', 'November 2026', 150000, 0, 150000, '2026-11-14', 'Belum ada pembayaran bulan November', 'BELUM_LUNAS', ?, '2026-11-14T09:00:00Z', ?)
      `).run(p2.id, now, p2.id, now);

      db.prepare(`
        INSERT INTO schedules (
          kodeJadwal, namaKegiatan, kategoriKegiatan, tanggal, waktuMulai, waktuSelesai,
          lokasi, penanggungJawab, estimasiAnggaran, frekuensi, status, catatan,
          petugasId, createdAt, updatedAt
        ) VALUES
        ('JDW-202611-0001', 'Penyerahan Laporan & Setoran kepada Pimpinan', 'Setoran kepada Pimpinan', '2026-11-20', '09:00', '10:30', 'Kantor Pengasuh Pondok', ?, 500000, 'BULANAN', 'TERJADWAL', 'Menyerahkan rekap bulanan dan setoran kas kepada pimpinan.', ?, '2026-11-15T08:00:00Z', ?),
        ('JDW-202611-0002', 'Rekonsiliasi & Hitung Pecahan Kas Tunai', 'Pemeriksaan & Rekonsiliasi', '2026-11-28', '13:30', '15:00', 'Ruang Bendahara Pondok', ?, 0, 'BULANAN', 'TERJADWAL', 'Pemeriksaan kesesuaian fisik pecahan rupiah dengan Buku Kas Umum.', ?, '2026-11-15T08:00:00Z', ?)
      `).run(p3.namaLengkap, p3.id, now, p2.namaLengkap, p2.id, now);

      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      res.status(500).json({ error: (err as Error).message });
      return;
    }

    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'MUAT_SIMULASI_SOP',
      modul: 'Sistem',
      detail: 'Memuat skenario data uji SOP 3 Petugas (Kas Rp200.000, Bank Rp2.000.000, Total Rp2.200.000, Setoran ke Pimpinan Rp500.000 + jadwal kegiatan).',
    });

    res.json({ ok: true });
  });

  app.post('/api/system/reset-ledger', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
    createJsonBackupSnapshot({
      tipeBackup: 'OTOMATIS',
      dibuatOleh: `Sistem Sebelum Reset (${req.user!.namaLengkap})`,
      catatan: 'Backup otomatis sebelum mengosongkan data simulasi / memulai pembukuan baru',
    });

    db.exec(`
      DELETE FROM transaction_revisions;
      DELETE FROM inspections;
      DELETE FROM reconciliations;
      DELETE FROM schedules;
      DELETE FROM arrears;
      DELETE FROM deposits;
      DELETE FROM expenses;
      DELETE FROM receipts;
    `);

    logActivity({
      userId: req.user!.id,
      userName: req.user!.namaLengkap,
      role: req.user!.role,
      aksi: 'RESET_PEMBUKUAN',
      modul: 'Sistem',
      detail: 'Mengosongkan data transaksi uji untuk memulai pembukuan pondok pesantren yang bersih.',
    });

    res.json({ ok: true });
  });

  // Return explicit JSON 404 for unknown /api/* endpoints instead of falling through to SPA index.html
  app.use('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  // ==================== VITE / STATIC SERVING ====================
  const distDir = path.resolve(process.cwd(), 'dist');
  const distIndexPath = path.join(distDir, 'index.html');
  const isDevLifecycle =
    process.env.npm_lifecycle_event === 'dev' || process.env.NODE_ENV === 'development';
  const isProductionMode =
    process.env.NODE_ENV === 'production' ||
    (!isDevLifecycle && fs.existsSync(distIndexPath));

  if (isProductionMode) {
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      if (!fs.existsSync(distIndexPath)) {
        res.status(503).send('Aplikasi belum dibuild. Jalankan npm run build terlebih dahulu.');
        return;
      }
      res.sendFile(distIndexPath);
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const cliPort = Number(getCliArg('--port'));
  const PORT = Number.isFinite(cliPort) && cliPort > 0
    ? cliPort
    : Number(process.env.PORT) || 3000;
  const HOST = getCliArg('--host') || '0.0.0.0';

  app.listen(PORT, HOST, () => {
    console.log(
      `Server Bendahara PP Nurul Hidayah Alkhodijiyyah berjalan di http://${HOST}:${PORT} (${isProductionMode ? 'production' : 'development'})`
    );
    if (!authSecretInfo.isConfiguredInEnv) {
      console.warn(
        '[Keamanan] AUTH_SECRET belum diatur di environment variables; menggunakan kunci acak lokal di data/.auth_secret. Disarankan mengatur AUTH_SECRET pada environment variables production.'
      );
    }
  });
}

startServer();
