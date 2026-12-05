import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Check,
  Database,
  Download,
  Eye,
  HardDrive,
  History,
  ImagePlus,
  KeyRound,
  LayoutTemplate,
  Lock,
  Palette,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { CloudBackupPanel } from './CloudBackupPanel';
import { ConfirmDialog, Modal } from './Modal';
import { NotificationBanner, PesantrenCrest } from './PesantrenCrest';
import {
  apiRequest,
  ApiError,
  downloadBackupFile,
  fetchAuditLogs,
  resetPetugasPinRequest,
  updateAppLockRequest,
  verifyBackupIntegrity,
} from '../utils/api';
import { formatRupiah, formatTanggalId } from '../shared/accounting';
import { getThemePalette, THEME_PALETTES } from '../utils/themeUtils';
import type { OverviewPayload } from '../utils/api';
import type {
  ActivityLog,
  BackupIntegrityReport,
  PublicPetugasInfo,
  ThemeColorPreset,
  ThemeMode,
  UserSessionInfo,
} from '../shared/types';

interface SistemViewProps {
  mode: 'backup' | 'audit' | 'pengaturan';
  data: OverviewPayload;
  user: UserSessionInfo;
  onRefresh: () => Promise<void>;
}

const COLOR_PRESET_KEYS: ThemeColorPreset[] = ['emerald', 'teal', 'sky', 'indigo', 'amber'];

export function SistemView({ mode, data, user, onRefresh }: SistemViewProps) {
  const palette = getThemePalette(data.settings.warnaUtama);
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  // Backup states
  const [backupNote, setBackupNote] = useState('Backup berkala pembukuan pondok');
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [restoreConfirmOpen, setRestoreConfirmOpen] = useState(false);
  const [pendingSnapshot, setPendingSnapshot] = useState<unknown>(null);
  const [restoreFilename, setRestoreFilename] = useState('');

  // Institutional & Homepage Settings states
  const [namaPondok, setNamaPondok] = useState(data.settings.namaPondok);
  const [alamatPondok, setAlamatPondok] = useState(data.settings.alamatPondok);
  const [namaPengasuh, setNamaPengasuh] = useState(data.settings.namaPengasuh);
  const [namaPetugas1, setNamaPetugas1] = useState(data.settings.namaPetugas1);
  const [namaPetugas2, setNamaPetugas2] = useState(data.settings.namaPetugas2);
  const [namaPetugas3, setNamaPetugas3] = useState(data.settings.namaPetugas3);
  const [rekeningBankUtama, setRekeningBankUtama] = useState(data.settings.rekeningBankUtama);
  const [autoBackupHari, setAutoBackupHari] = useState(String(data.settings.autoBackupHari));
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(data.settings.logoDataUrl);

  // Homepage & Appearance settings
  const [judulHalamanAwal, setJudulHalamanAwal] = useState(data.settings.judulHalamanAwal);
  const [kalimatSambutan, setKalimatSambutan] = useState(data.settings.kalimatSambutan);
  const [pesanMotivasi, setPesanMotivasi] = useState(data.settings.pesanMotivasi);
  const [deskripsiAplikasi, setDeskripsiAplikasi] = useState(data.settings.deskripsiAplikasi);
  const [infoBendahara, setInfoBendahara] = useState(data.settings.infoBendahara);
  const [warnaUtama, setWarnaUtama] = useState<ThemeColorPreset>(data.settings.warnaUtama || 'emerald');
  const [temaDefault, setTemaDefault] = useState<ThemeMode>(data.settings.temaDefault || 'light');
  const [tampilGrafikDashboard, setTampilGrafikDashboard] = useState(
    data.settings.tampilGrafikDashboard ?? true
  );
  const [tampilTransaksiTerbaru, setTampilTransaksiTerbaru] = useState(
    data.settings.tampilTransaksiTerbaru ?? true
  );
  const [lockEnabled, setLockEnabled] = useState(
    data.settings.requirePasswordLogin ?? true
  );
  const [lockRecoveryEmail, setLockRecoveryEmail] = useState(data.settings.appRecoveryEmail || '');
  const [lockFeedback, setLockFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [resetPinTarget, setResetPinTarget] = useState<PublicPetugasInfo | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  // Backup verification report modal
  const [verifyReport, setVerifyReport] = useState<{
    source: string;
    report: BackupIntegrityReport;
  } | null>(null);

  // Reset / SOP Seed confirm
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [seedConfirmOpen, setSeedConfirmOpen] = useState(false);
  const [seedForceConfirmMsg, setSeedForceConfirmMsg] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setNamaPondok(data.settings.namaPondok);
    setAlamatPondok(data.settings.alamatPondok);
    setNamaPengasuh(data.settings.namaPengasuh);
    setNamaPetugas1(data.settings.namaPetugas1);
    setNamaPetugas2(data.settings.namaPetugas2);
    setNamaPetugas3(data.settings.namaPetugas3);
    setRekeningBankUtama(data.settings.rekeningBankUtama);
    setAutoBackupHari(String(data.settings.autoBackupHari));
    setLogoDataUrl(data.settings.logoDataUrl);
    setJudulHalamanAwal(data.settings.judulHalamanAwal);
    setKalimatSambutan(data.settings.kalimatSambutan);
    setPesanMotivasi(data.settings.pesanMotivasi);
    setDeskripsiAplikasi(data.settings.deskripsiAplikasi);
    setInfoBendahara(data.settings.infoBendahara);
    setWarnaUtama(data.settings.warnaUtama || 'emerald');
    setTemaDefault(data.settings.temaDefault || 'light');
    setTampilGrafikDashboard(data.settings.tampilGrafikDashboard ?? true);
    setTampilTransaksiTerbaru(data.settings.tampilTransaksiTerbaru ?? true);
    setLockEnabled(data.settings.requirePasswordLogin ?? false);
    setLockRecoveryEmail(data.settings.appRecoveryEmail || '');
  }, [data.settings]);

  useEffect(() => {
    if (mode === 'audit') {
      setLoadingLogs(true);
      void fetchAuditLogs()
        .then(setLogs)
        .finally(() => setLoadingLogs(false));
    }
  }, [mode]);

  const backupOverdue = (() => {
    if (!data.settings.lastBackupAt) return true;
    const diffDays = (Date.now() - new Date(data.settings.lastBackupAt).getTime()) / (1000 * 60 * 60 * 24);
    return diffDays >= data.settings.autoBackupHari;
  })();

  async function handleCreateBackup() {
    setFeedback(null);
    setCreatingBackup(true);
    try {
      await apiRequest('/api/backups/create', {
        method: 'POST',
        body: JSON.stringify({ catatan: backupNote }),
      });
      setFeedback({ type: 'ok', text: 'Backup database berhasil dibuat dan disimpan.' });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'err', text: (err as Error).message });
    } finally {
      setCreatingBackup(false);
    }
  }

  function handleSelectRestoreFile(ev: React.ChangeEvent<HTMLInputElement>) {
    const file = ev.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        setPendingSnapshot(parsed);
        setRestoreFilename(file.name);
        setRestoreConfirmOpen(true);
      } catch {
        setFeedback({ type: 'err', text: 'File backup bukan JSON yang valid.' });
      }
    };
    reader.readAsText(file);
  }

  async function executeRestore() {
    if (!pendingSnapshot) return;
    setBusy(true);
    try {
      await apiRequest('/api/backups/restore', {
        method: 'POST',
        body: JSON.stringify({ snapshot: pendingSnapshot }),
      });
      setRestoreConfirmOpen(false);
      setPendingSnapshot(null);
      setFeedback({ type: 'ok', text: 'Pemulihan database berhasil dijalankan.' });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'err', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  function handleSelectLogoFile(ev: React.ChangeEvent<HTMLInputElement>) {
    const file = ev.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setFeedback({ type: 'err', text: 'Ukuran file logo maksimal 2 MB.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setLogoDataUrl(String(reader.result || ''));
      setFeedback(null);
    };
    reader.readAsDataURL(file);
  }

  async function handleVerifyStoredBackup(filename: string) {
    setBusy(true);
    setFeedback(null);
    try {
      const report = await verifyBackupIntegrity({ filename });
      setVerifyReport({ source: filename, report });
    } catch (err) {
      setFeedback({ type: 'err', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  function handleVerifyUploadedBackup(ev: React.ChangeEvent<HTMLInputElement>) {
    const file = ev.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      setBusy(true);
      setFeedback(null);
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        const report = await verifyBackupIntegrity({ snapshot: parsed });
        setVerifyReport({ source: file.name, report });
      } catch (err) {
        setFeedback({
          type: 'err',
          text: err instanceof SyntaxError ? 'File bukan format JSON yang valid.' : (err as Error).message,
        });
      } finally {
        setBusy(false);
        ev.target.value = '';
      }
    };
    reader.readAsText(file);
  }

  async function handleSaveSettings(ev: React.FormEvent) {
    ev.preventDefault();
    setFeedback(null);
    setBusy(true);
    try {
      await apiRequest('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          namaPondok,
          alamatPondok,
          namaPengasuh,
          namaPetugas1,
          namaPetugas2,
          namaPetugas3,
          rekeningBankUtama,
          autoBackupHari: Number(autoBackupHari),
          logoDataUrl,
          judulHalamanAwal,
          kalimatSambutan,
          pesanMotivasi,
          deskripsiAplikasi,
          infoBendahara,
          warnaUtama,
          temaDefault,
          tampilGrafikDashboard,
          tampilTransaksiTerbaru,
        }),
      });
      setFeedback({
        type: 'ok',
        text: 'Pengaturan lembaga, halaman awal, tema tampilan, dan dashboard berhasil disimpan.',
      });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'err', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveAppLock(ev: React.FormEvent) {
    ev.preventDefault();
    setLockFeedback(null);

    setBusy(true);
    try {
      await updateAppLockRequest({
        requirePasswordLogin: lockEnabled,
        appRecoveryEmail: lockRecoveryEmail.trim() || null,
      });
      setLockFeedback({
        type: 'ok',
        text: lockEnabled
          ? 'Kewajiban PIN saat memilih petugas telah diaktifkan.'
          : 'Mode akses terbuka (tanpa PIN) telah diaktifkan.',
      });
      await onRefresh();
    } catch (err) {
      setLockFeedback({ type: 'err', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function executeResetOfficerPin() {
    if (!resetPinTarget) return;
    setBusy(true);
    setLockFeedback(null);
    try {
      await resetPetugasPinRequest(resetPinTarget.role);
      setLockFeedback({
        type: 'ok',
        text: `PIN untuk ${resetPinTarget.namaLengkap} berhasil direset. Petugas dapat membuat PIN baru saat memilih kartunya.`,
      });
      setResetPinTarget(null);
      await onRefresh();
    } catch (err) {
      setLockFeedback({ type: 'err', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function executeResetLedger() {
    setBusy(true);
    try {
      await apiRequest('/api/system/reset-ledger', { method: 'POST' });
      setResetConfirmOpen(false);
      setFeedback({
        type: 'ok',
        text: 'Data transaksi berhasil dikosongkan (backup pengaman otomatis telah dibuat).',
      });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'err', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function executeSeedSop(confirmOverwrite = false) {
    setBusy(true);
    try {
      await apiRequest('/api/system/seed-sop-test', {
        method: 'POST',
        body: JSON.stringify({ confirmOverwrite }),
      });
      setSeedConfirmOpen(false);
      setSeedForceConfirmMsg(null);
      setFeedback({ type: 'ok', text: 'Skenario data uji coba SOP berhasil dimuat ke database.' });
      await onRefresh();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setSeedConfirmOpen(false);
        setSeedForceConfirmMsg(err.message);
      } else {
        setFeedback({ type: 'err', text: (err as Error).message });
      }
    } finally {
      setBusy(false);
    }
  }

  const previewPalette = getThemePalette(warnaUtama);

  if (mode === 'audit') {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
              Riwayat Aktivitas Petugas
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Jejak audit seluruh tindakan masuk sistem, pencatatan, koreksi, pemeriksaan, rekonsiliasi, dan cadangan data
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setLoadingLogs(true);
              void fetchAuditLogs().then(setLogs).finally(() => setLoadingLogs(false));
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Muat Ulang
          </button>
        </div>

        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
          {loadingLogs ? (
            <p className="p-8 text-center text-sm text-slate-500">Memuat riwayat aktivitas...</p>
          ) : logs.length === 0 ? (
            <p className="p-8 text-center text-sm text-slate-500">Belum ada aktivitas tercatat.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500 dark:text-slate-400">
                    <th className="px-4 py-3 font-medium">Waktu</th>
                    <th className="px-4 py-3 font-medium">Petugas</th>
                    <th className="px-4 py-3 font-medium">Modul</th>
                    <th className="px-4 py-3 font-medium">Aksi</th>
                    <th className="px-4 py-3 font-medium">Detail Aktivitas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {logs.map((l) => (
                    <tr key={l.id} className="text-xs">
                      <td className="px-4 py-2.5 font-mono whitespace-nowrap text-slate-500">
                        {l.createdAt.slice(0, 19).replace('T', ' ')}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                        {l.userName} ({l.role})
                      </td>
                      <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{l.modul}</td>
                      <td className={`px-4 py-2.5 font-mono ${palette.accentText}`}>{l.aksi}</td>
                      <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{l.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (mode === 'backup') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            Cadangan &amp; Pemulihan Data
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Cadangan manual, cadangan otomatis berkala, unduh arsip lokal, dan pemulihan basis data pondok
          </p>
        </div>

        {feedback && (
          <NotificationBanner
            tone={feedback.type === 'ok' ? 'success' : 'danger'}
            message={feedback.text}
          />
        )}

        {backupOverdue && (
          <NotificationBanner
            tone="warning"
            title="Pengingat Cadangan Data Berkala"
            message={
              <span>
                {data.settings.lastBackupAt
                  ? `Cadangan terakhir dilakukan pada ${formatTanggalId(data.settings.lastBackupAt)}.`
                  : 'Belum pernah dilakukan pencadangan manual.'}{' '}
                Segera buat dan unduh cadangan data ke media penyimpanan lokal Anda.
              </span>
            }
          />
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center gap-2.5">
              <HardDrive className={`w-5 h-5 ${palette.accentText}`} />
              <h2 className="text-base font-semibold">Buat Cadangan Manual Sekarang</h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Menyimpan salinan seluruh transaksi, kategori, buku tunggakan, pemeriksaan, rekonsiliasi, dan log perubahan dalam file arsip JSON terstruktur.
            </p>
            <div>
              <label htmlFor="bkp-note" className="block text-xs font-medium mb-1">Catatan Cadangan</label>
              <input
                id="bkp-note"
                type="text"
                value={backupNote}
                onChange={(e) => setBackupNote(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <button
              type="button"
              onClick={handleCreateBackup}
              disabled={creatingBackup}
              className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg ${palette.primaryButton}`}
            >
              <Save className="w-4 h-4" />
              {creatingBackup ? 'Membuat Cadangan...' : 'Buat Cadangan Sekarang'}
            </button>
          </div>

          <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center gap-2.5">
              <Upload className="w-5 h-5 text-sky-600 dark:text-sky-400" />
              <h2 className="text-base font-semibold">Uji Integritas &amp; Pemulihan Data</h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Anda dapat menguji kelayakan file cadangan JSON terlebih dahulu tanpa mengubah data aktif, atau memulihkan basis data dengan cadangan pengaman otomatis.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="verify-file" className="block text-xs font-medium mb-1.5">
                  Uji Validasi File Cadangan (.json)
                </label>
                <input
                  id="verify-file"
                  type="file"
                  accept=".json,application/json"
                  onChange={handleVerifyUploadedBackup}
                  className="block w-full text-xs text-slate-500 file:mr-2 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-sky-50 dark:file:bg-sky-950/60 file:text-sky-700 dark:file:text-sky-300 file:font-medium"
                />
              </div>
              <div>
                <label htmlFor="restore-file" className="block text-xs font-medium mb-1.5">
                  Pulihkan Data dari Cadangan (.json)
                </label>
                <input
                  id="restore-file"
                  type="file"
                  accept=".json,application/json"
                  onChange={handleSelectRestoreFile}
                  className="block w-full text-xs text-slate-500 file:mr-2 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-amber-50 dark:file:bg-amber-950/60 file:text-amber-700 dark:file:text-amber-300 file:font-medium"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Riwayat Cadangan */}
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
            <History className="w-4 h-4 text-slate-500" />
            <h2 className="text-base font-semibold">Riwayat Cadangan Tersimpan</h2>
          </div>
          {data.backups.length === 0 ? (
            <p className="p-8 text-center text-sm text-slate-500">Belum ada riwayat cadangan.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500 dark:text-slate-400">
                    <th className="px-4 py-3 font-medium">Nama File</th>
                    <th className="px-4 py-3 font-medium">Tipe</th>
                    <th className="px-4 py-3 font-medium">Dibuat Oleh</th>
                    <th className="px-4 py-3 font-medium">Catatan</th>
                    <th className="px-4 py-3 font-medium text-right">Ukuran</th>
                    <th className="px-4 py-3 font-medium text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.backups.map((b) => (
                    <tr key={b.id} className="text-xs">
                      <td className="px-4 py-3 font-mono">{b.namaFile}</td>
                      <td className="px-4 py-3">{b.tipeBackup}</td>
                      <td className="px-4 py-3">{b.dibuatOleh}</td>
                      <td className="px-4 py-3 text-slate-500">{b.catatan}</td>
                      <td className="px-4 py-3 text-right font-mono">
                        {(b.ukuranBytes / 1024).toFixed(1)} KB
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleVerifyStoredBackup(b.namaFile)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/50"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            Uji Integritas
                          </button>
                          <button
                            type="button"
                            onClick={() => void downloadBackupFile(b.namaFile)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            <Download className="w-3.5 h-3.5" />
                            Simpan Lokal
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <CloudBackupPanel
          data={data}
          user={user}
          onRestoreCloudSnapshot={(snapshot, label) => {
            setPendingSnapshot(snapshot);
            setRestoreFilename(label);
            setRestoreConfirmOpen(true);
          }}
        />

        <ConfirmDialog
          open={restoreConfirmOpen}
          title="Konfirmasi Pemulihan Data"
          message={`Anda akan memulihkan pembukuan dari file "${restoreFilename}". Sistem akan memvalidasi struktur dan membuat cadangan pengaman terlebih dahulu sebelum memproses pemulihan. Lanjutkan?`}
          confirmLabel="Ya, Pulihkan Data"
          tone="amber"
          loading={busy}
          onConfirm={() => void executeRestore()}
          onCancel={() => setRestoreConfirmOpen(false)}
        />

        <Modal
          open={Boolean(verifyReport)}
          title="Hasil Uji Integritas & Kesiapan Pemulihan"
          subtitle={verifyReport ? `Sumber: ${verifyReport.source}` : ''}
          onClose={() => setVerifyReport(null)}
          maxWidthClass="max-w-xl"
        >
          {verifyReport && (
            <div className="space-y-4 text-sm">
              <NotificationBanner
                tone={verifyReport.report.valid ? 'success' : 'danger'}
                title={
                  verifyReport.report.valid
                    ? 'Struktur Cadangan Valid & Siap Dipulihkan'
                    : 'Ditemukan Kendala pada Struktur Cadangan'
                }
                message={
                  verifyReport.report.valid
                    ? 'Seluruh tabel transaksi lolos validasi nomor unik, nominal positif, dan konsistensi perhitungan saldo tanpa mengubah data aktif.'
                    : verifyReport.report.issues.join(' · ')
                }
              />

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <p className="text-slate-500">Penerimaan</p>
                  <p className="mt-1 font-bold font-mono text-base">{verifyReport.report.summary.receiptsCount}</p>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <p className="text-slate-500">Pengeluaran</p>
                  <p className="mt-1 font-bold font-mono text-base">{verifyReport.report.summary.expensesCount}</p>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <p className="text-slate-500">Setoran &amp; Tunggakan</p>
                  <p className="mt-1 font-bold font-mono text-base">
                    {verifyReport.report.summary.depositsCount} / {verifyReport.report.summary.arrearsCount}
                  </p>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span>Total Penerimaan Terverifikasi:</span>
                  <strong className="font-mono">{formatRupiah(verifyReport.report.summary.totalPenerimaanVerified)}</strong>
                </div>
                <div className="flex justify-between">
                  <span>Total Pengeluaran Terverifikasi:</span>
                  <strong className="font-mono">{formatRupiah(verifyReport.report.summary.totalPengeluaranVerified)}</strong>
                </div>
                <div className="flex justify-between">
                  <span>Saldo Kas Tunai / Bank:</span>
                  <strong className="font-mono">
                    {formatRupiah(verifyReport.report.summary.saldoKas)} / {formatRupiah(verifyReport.report.summary.saldoBank)}
                  </strong>
                </div>
                <div className="flex justify-between pt-1.5 border-t border-emerald-200 dark:border-emerald-800">
                  <span className="font-semibold">Total Saldo Akhir Arsip:</span>
                  <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                    {formatRupiah(verifyReport.report.summary.totalSaldo)}
                  </strong>
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setVerifyReport(null)}
                  className="px-4 py-2 text-sm font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900"
                >
                  Tutup Laporan Uji
                </button>
              </div>
            </div>
          )}
        </Modal>
      </div>
    );
  }

  // ==================== PENGATURAN HALAMAN AWAL, LEMBAGA & PANDUAN ====================
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          Pengaturan Aplikasi, Halaman Awal &amp; Panduan
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Sesuaikan identitas lembaga, logo pondok, teks sambutan halaman awal, tema warna tampilan, dan pengaturan dashboard tanpa mengubah kode aplikasi
        </p>
      </div>

      {feedback && (
        <NotificationBanner
          tone={feedback.type === 'ok' ? 'success' : 'danger'}
          message={feedback.text}
        />
      )}

      {!user.isAdmin ? (
        <NotificationBanner
          tone="warning"
          title="Akses Khusus Admin Utama"
          message="Menu Pengaturan & Panduan hanya dapat diakses oleh Admin Utama (Petugas 3). Anda tetap dapat mengubah PIN pribadi Anda melalui tombol 'Ubah PIN Saya' di panel samping."
        />
      ) : (
        <>
          <form onSubmit={handleSaveSettings} className="space-y-6">
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            {/* Pengaturan Halaman Awal & Tampilan */}
            <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex items-center gap-2">
                <LayoutTemplate className={`w-5 h-5 ${palette.accentText}`} />
                <h2 className="text-base font-semibold">Pengaturan Halaman Awal &amp; Tampilan</h2>
              </div>

              <div>
                <label htmlFor="set-judul-awal" className="block text-xs font-medium mb-1">
                  Judul Halaman Awal
                </label>
                <input
                  id="set-judul-awal"
                  type="text"
                  required
                  value={judulHalamanAwal}
                  onChange={(e) => setJudulHalamanAwal(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="set-sambutan" className="block text-xs font-medium mb-1">
                    Kalimat Sambutan
                  </label>
                  <input
                    id="set-sambutan"
                    type="text"
                    required
                    value={kalimatSambutan}
                    onChange={(e) => setKalimatSambutan(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label htmlFor="set-info-bendahara" className="block text-xs font-medium mb-1">
                    Informasi Identitas Bendahara
                  </label>
                  <input
                    id="set-info-bendahara"
                    type="text"
                    required
                    value={infoBendahara}
                    onChange={(e) => setInfoBendahara(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="set-motivasi" className="block text-xs font-medium mb-1">
                  Pesan Amanah &amp; Pengelolaan Keuangan
                </label>
                <textarea
                  id="set-motivasi"
                  rows={2}
                  required
                  value={pesanMotivasi}
                  onChange={(e) => setPesanMotivasi(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <div>
                <label htmlFor="set-deskripsi-app" className="block text-xs font-medium mb-1">
                  Deskripsi Singkat Aplikasi
                </label>
                <textarea
                  id="set-deskripsi-app"
                  rows={2}
                  required
                  value={deskripsiAplikasi}
                  onChange={(e) => setDeskripsiAplikasi(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              {/* Warna Utama & Tema */}
              <div className="pt-1 space-y-3">
                <div>
                  <span className="flex items-center gap-1.5 text-xs font-medium mb-2">
                    <Palette className="w-3.5 h-3.5" />
                    Warna Utama Tampilan
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {COLOR_PRESET_KEYS.map((key) => {
                      const item = THEME_PALETTES[key];
                      const selected = warnaUtama === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setWarnaUtama(key)}
                          className={`p-2 rounded-lg border text-left flex items-center gap-2 text-xs transition-all ${
                            selected
                              ? 'border-slate-900 dark:border-white ring-1 ring-slate-900 dark:ring-white bg-slate-50 dark:bg-slate-800'
                              : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                          }`}
                        >
                          <span className={`w-4 h-4 rounded-full shrink-0 flex items-center justify-center ${item.swatchClass}`}>
                            {selected && <Check className="w-2.5 h-2.5 text-white" />}
                          </span>
                          <span className="truncate font-medium capitalize">{key}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="set-tema-default" className="block text-xs font-medium mb-1">
                      Tema Bawaan Aplikasi
                    </label>
                    <select
                      id="set-tema-default"
                      value={temaDefault}
                      onChange={(e) => setTemaDefault(e.target.value as ThemeMode)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="light">Tema Terang (Siang)</option>
                      <option value="dark">Tema Gelap (Malam)</option>
                    </select>
                  </div>
                  <div className="space-y-2 pt-1">
                    <span className="block text-xs font-medium">Pengaturan Tampilan Dashboard</span>
                    <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={tampilGrafikDashboard}
                        onChange={(e) => setTampilGrafikDashboard(e.target.checked)}
                      />
                      Tampilkan grafik pembukuan di Dashboard
                    </label>
                    <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={tampilTransaksiTerbaru}
                        onChange={(e) => setTampilTransaksiTerbaru(e.target.checked)}
                      />
                      Tampilkan tabel transaksi terbaru di Dashboard
                    </label>
                  </div>
                </div>
              </div>
            </div>

            {/* Identitas Lembaga, Logo & Petugas */}
            <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
              <h2 className="text-base font-semibold">Identitas Pondok, Logo &amp; Pejabat</h2>

              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <PesantrenCrest
                    className="w-14 h-14 shrink-0"
                    logoDataUrl={logoDataUrl}
                    alt={namaPondok}
                  />
                  <div>
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      Logo Resmi Pondok Pesantren
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      Ditampilkan di Halaman Masuk, Sidebar, Header Cetak, dan Ekspor PDF (maks 2 MB).
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <label className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap ${palette.primaryButton}`}>
                    <ImagePlus className="w-3.5 h-3.5" />
                    <span>Ganti Logo</span>
                    <input
                      id="set-logo-file"
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/svg+xml"
                      onChange={handleSelectLogoFile}
                      className="sr-only"
                    />
                  </label>
                  {logoDataUrl && (
                    <button
                      type="button"
                      onClick={() => setLogoDataUrl(null)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-400 text-xs font-medium hover:bg-rose-50 dark:hover:bg-rose-950/40 whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Reset Bawaan
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label htmlFor="set-pondok" className="block text-xs font-medium mb-1">Nama Lembaga / Pondok Pesantren</label>
                <input
                  id="set-pondok"
                  type="text"
                  value={namaPondok}
                  onChange={(e) => setNamaPondok(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label htmlFor="set-alamat" className="block text-xs font-medium mb-1">Alamat Pondok</label>
                <input
                  id="set-alamat"
                  type="text"
                  value={alamatPondok}
                  onChange={(e) => setAlamatPondok(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="set-p1" className="block text-xs font-medium mb-1">Nama Petugas 1</label>
                  <input
                    id="set-p1"
                    type="text"
                    value={namaPetugas1}
                    onChange={(e) => setNamaPetugas1(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label htmlFor="set-p2" className="block text-xs font-medium mb-1">Nama Petugas 2</label>
                  <input
                    id="set-p2"
                    type="text"
                    value={namaPetugas2}
                    onChange={(e) => setNamaPetugas2(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label htmlFor="set-p3" className="block text-xs font-medium mb-1">Nama Petugas 3</label>
                  <input
                    id="set-p3"
                    type="text"
                    value={namaPetugas3}
                    onChange={(e) => setNamaPetugas3(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="set-pengasuh" className="block text-xs font-medium mb-1">Nama Pengasuh (Tanda Tangan)</label>
                  <input
                    id="set-pengasuh"
                    type="text"
                    value={namaPengasuh}
                    onChange={(e) => setNamaPengasuh(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label htmlFor="set-bkp" className="block text-xs font-medium mb-1">Interval Pengingat Cadangan (Hari)</label>
                  <input
                    id="set-bkp"
                    type="number"
                    min="1"
                    max="30"
                    value={autoBackupHari}
                    onChange={(e) => setAutoBackupHari(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="set-rek" className="block text-xs font-medium mb-1">Rekening Bank Utama Pondok</label>
                <input
                  id="set-rek"
                  type="text"
                  value={rekeningBankUtama}
                  onChange={(e) => setRekeningBankUtama(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="submit"
                  disabled={busy}
                  className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg ${palette.primaryButton}`}
                >
                  <Save className="w-4 h-4" />
                  Simpan Pengaturan
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewOpen(true)}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <Eye className="w-4 h-4" />
                  Pratinjau Tampilan
                </button>
              </div>
            </div>
          </div>
        </form>

      {/* Keamanan PIN Petugas & Utilitas Simulasi */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Lock className={`w-5 h-5 ${palette.accentText}`} />
              <h2 className="text-base font-semibold">Keamanan &amp; PIN Petugas</h2>
            </div>
            <span
              className={`px-2.5 py-0.5 rounded-md text-[11px] font-medium ${
                data.settings.requirePasswordLogin
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {data.settings.requirePasswordLogin ? 'PIN Wajib Aktif' : 'Mode Terbuka'}
            </span>
          </div>

          {lockFeedback && (
            <NotificationBanner
              tone={lockFeedback.type === 'ok' ? 'success' : 'danger'}
              message={lockFeedback.text}
            />
          )}

          <form onSubmit={handleSaveAppLock} className="space-y-3">
            <label className="flex items-start gap-2.5 p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={lockEnabled}
                onChange={(e) => setLockEnabled(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                <strong className="block text-slate-900 dark:text-slate-100">
                  Wajibkan PIN saat memilih petugas
                </strong>
                Jika aktif, setiap petugas harus memasukkan PIN pribadinya (atau membuat PIN jika baru pertama kali) pada halaman pemilihan petugas.
              </span>
            </label>

            <div>
              <label htmlFor="lock-email" className="block text-xs font-medium mb-1">
                Email Pemulihan PIN (Opsional, untuk Lupa PIN)
              </label>
              <input
                id="lock-email"
                type="email"
                value={lockRecoveryEmail}
                onChange={(e) => setLockRecoveryEmail(e.target.value)}
                placeholder="Contoh: bendaharapondok@gmail.com"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900"
            >
              <KeyRound className="w-4 h-4" />
              Simpan Pengaturan PIN
            </button>
          </form>

          {/* Status & Reset PIN per Petugas */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Status &amp; Reset PIN Masing-Masing Petugas
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Jika petugas lupa PIN pribadinya, Admin dapat mereset PIN di sini agar petugas membuat PIN baru saat masuk berikutnya.
              </p>
            </div>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden">
              {(data.petugasList || []).map((officer) => (
                <div
                  key={officer.role}
                  className="p-3 bg-slate-50/70 dark:bg-slate-950/60 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {officer.namaLengkap}
                      {officer.isAdmin ? ' (Admin Utama)' : ''}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Status:{' '}
                      <span
                        className={
                          officer.hasPin
                            ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                            : 'font-semibold text-amber-700 dark:text-amber-400'
                        }
                      >
                        {officer.hasPin ? 'Sudah Ada PIN' : 'Belum Buat PIN'}
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busy || !officer.hasPin}
                    onClick={() => setResetPinTarget(officer)}
                    className="px-2.5 py-1.5 rounded-lg border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-400 text-[11px] font-medium hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-40 whitespace-nowrap"
                  >
                    Reset PIN
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3 h-fit">
          <h2 className="text-base font-semibold">Utilitas Uji Coba &amp; Pembukuan Bersih</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Gunakan tombol di bawah untuk menguji perhitungan akuntansi SOP (Kas Rp200.000, Bank Rp2.000.000, Total Rp2.200.000 setelah Setor ke Pimpinan Rp500.000) atau mengosongkan data simulasi sebelum pembukuan nyata dimulai.
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => setSeedConfirmOpen(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Database className={`w-4 h-4 ${palette.accentText}`} />
              Muat Skenario Data Uji SOP
            </button>
            <button
              type="button"
              onClick={() => setResetConfirmOpen(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
            >
              <RotateCcw className="w-4 h-4" />
              Kosongkan &amp; Mulai Buku Baru
            </button>
          </div>
        </div>
      </div>

      {/* Panduan Penggunaan */}
      <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
        <div className="flex items-center gap-2">
          <BookOpen className={`w-5 h-5 ${palette.accentText}`} />
          <h2 className="text-base font-semibold">Panduan Penggunaan &amp; Keamanan Petugas</h2>
        </div>

        <div className={`p-3.5 rounded-lg border text-xs sm:text-sm ${palette.accentSoftBg} ${palette.accentBorder}`}>
          <strong>Prinsip Pembukuan Terpadu:</strong> Saat membuka aplikasi, petugas memilih kartu namanya masing-masing (Petugas 1, Petugas 2, atau Petugas 3) lalu memasukkan PIN pribadi yang dibuat sendiri. Seluruh 3 petugas memiliki hak akses kerja penuh atas pembukuan harian, pemeriksaan, rekonsiliasi, cadangan data, dan 17 laporan keuangan, sedangkan menu Pengaturan &amp; Panduan dikhususkan bagi Admin Utama (Petugas 3).
        </div>
      </div>
        </>
      )}

      {/* Modal Pratinjau Tampilan */}
      <Modal
        open={previewOpen}
        title="Pratinjau Tampilan Halaman Awal & Dashboard"
        subtitle="Tampilan simulasi berdasarkan pengaturan yang sedang Anda susun"
        onClose={() => setPreviewOpen(false)}
        maxWidthClass="max-w-3xl"
      >
        <div className={temaDefault === 'dark' ? 'dark' : ''}>
          <div className="space-y-4 rounded-xl p-4 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className={`rounded-xl p-6 bg-gradient-to-br ${previewPalette.heroGradient} text-white space-y-3`}>
              <div className="flex items-center gap-3">
                <PesantrenCrest className="w-11 h-11" logoDataUrl={logoDataUrl} alt={namaPondok} />
                <div>
                  <p className="text-xs text-white/80">{infoBendahara}</p>
                  <p className="text-sm font-bold">{namaPondok}</p>
                </div>
              </div>
              <p className="text-xs font-medium text-amber-200">{kalimatSambutan}</p>
              <h3 className="text-xl font-bold leading-snug">{judulHalamanAwal}</h3>
              <p className="text-xs text-white/85">{deskripsiAplikasi}</p>
              <p className="text-xs italic bg-white/10 p-3 rounded-lg border border-white/15">
                &ldquo;{pesanMotivasi}&rdquo;
              </p>
            </div>

            <div className={`rounded-xl p-4 border ${previewPalette.accentBorder} ${previewPalette.accentSoftBg} flex items-center justify-between gap-3`}>
              <div>
                <p className={`text-xs font-semibold ${previewPalette.accentText}`}>
                  {kalimatSambutan} · {infoBendahara}
                </p>
                <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Pratinjau Header Dashboard ({temaDefault === 'dark' ? 'Mode Gelap' : 'Mode Terang'})
                </p>
              </div>
              <span className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${previewPalette.primaryButton}`}>
                Catat Penerimaan
              </span>
            </div>

            <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300 px-1">
              <span>Grafik Dashboard: {tampilGrafikDashboard ? 'Ditampilkan' : 'Disembunyikan'}</span>
              <span>Transaksi Terbaru: {tampilTransaksiTerbaru ? 'Ditampilkan' : 'Disembunyikan'}</span>
            </div>
          </div>
        </div>
        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={() => setPreviewOpen(false)}
            className={`px-4 py-2 text-sm font-semibold rounded-lg ${previewPalette.primaryButton}`}
          >
            Tutup Pratinjau
          </button>
        </div>
      </Modal>

      <ConfirmDialog
        open={seedConfirmOpen}
        title="Muat Data Simulasi Uji SOP?"
        message="Tindakan ini akan memuat skenario uji SOP (Penerimaan Tunai Rp1.000.000, Transfer Rp2.000.000, Pengeluaran Tunai Rp300.000, Setoran Rp500.000 + 1 transaksi menunggu verifikasi). Lanjutkan?"
        confirmLabel="Ya, Muat Simulasi"
        loading={busy}
        onConfirm={() => void executeSeedSop(false)}
        onCancel={() => setSeedConfirmOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(seedForceConfirmMsg)}
        title="Peringatan Perlindungan Data Transaksi Aktif"
        message={`${seedForceConfirmMsg || ''} Jika Anda melanjutkan, sistem akan membuat cadangan otomatis terlebih dahulu sebelum menimpa data uji.`}
        confirmLabel="Cadangkan & Timpa Data Uji"
        tone="amber"
        loading={busy}
        onConfirm={() => void executeSeedSop(true)}
        onCancel={() => setSeedForceConfirmMsg(null)}
      />

      <ConfirmDialog
        open={resetConfirmOpen}
        title="Kosongkan Pembukuan?"
        message="Sistem akan membuat cadangan pengaman otomatis terlebih dahulu, lalu mengosongkan seluruh tabel transaksi agar Anda dapat memulai pembukuan nyata dari Rp0. Lanjutkan?"
        confirmLabel="Ya, Kosongkan"
        tone="rose"
        loading={busy}
        onConfirm={() => void executeResetLedger()}
        onCancel={() => setResetConfirmOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(resetPinTarget)}
        title="Reset PIN Petugas?"
        message={`Anda akan menghapus PIN untuk ${resetPinTarget?.namaLengkap || ''}. Petugas tersebut akan diminta membuat PIN baru saat masuk berikutnya. Lanjutkan?`}
        confirmLabel="Ya, Reset PIN"
        tone="amber"
        loading={busy}
        onConfirm={() => void executeResetOfficerPin()}
        onCancel={() => setResetPinTarget(null)}
      />
    </div>
  );
}
