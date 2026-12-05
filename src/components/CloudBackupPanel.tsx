import React, { useEffect, useState } from 'react';
import { Archive, Cloud, CloudUpload, LogIn, LogOut, RotateCcw, Trash2 } from 'lucide-react';
import { useFirebase } from './FirebaseContext';
import { NotificationBanner } from './PesantrenCrest';
import {
  archiveCloudBackupSnapshot,
  createCloudBackupSnapshot,
  deleteCloudBackupSnapshot,
  subscribeCloudBackups,
  type CloudBackupListItem,
} from '../services/firebaseSync';
import { formatRupiah } from '../shared/accounting';
import { getThemePalette } from '../utils/themeUtils';
import type { OverviewPayload } from '../utils/api';
import type { UserSessionInfo } from '../shared/types';

interface CloudBackupPanelProps {
  data: OverviewPayload;
  user: UserSessionInfo;
  onRestoreCloudSnapshot: (snapshot: unknown, label: string) => void;
}

function formatCloudError(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : fallback;
  try {
    const parsed = JSON.parse(raw) as { error?: string };
    if (parsed && typeof parsed.error === 'string' && parsed.error.trim()) {
      return parsed.error;
    }
  } catch {
    // Plain message
  }
  return raw || fallback;
}

export function CloudBackupPanel({ data, user, onRestoreCloudSnapshot }: CloudBackupPanelProps) {
  const palette = getThemePalette(data.settings.warnaUtama);
  const {
    authReady,
    firebaseUser,
    firestoreOnline,
    connectingGoogle,
    firebaseAuthError,
    connectGoogle,
    disconnectGoogle,
  } = useFirebase();

  const [cloudNote, setCloudNote] = useState('Cadangan cloud pembukuan pondok');
  const [cloudBackups, setCloudBackups] = useState<CloudBackupListItem[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [savingCloud, setSavingCloud] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [panelSuccess, setPanelSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!authReady || !firebaseUser) {
      setCloudBackups([]);
      return;
    }

    setLoadingList(true);
    const unsub = subscribeCloudBackups(
      firebaseUser.uid,
      (items) => {
        setCloudBackups(items);
        setLoadingList(false);
      },
      (err) => {
        setPanelError(formatCloudError(err, 'Gagal memuat daftar cadangan cloud.'));
        setLoadingList(false);
      }
    );

    return () => unsub();
  }, [authReady, firebaseUser]);

  async function handleSaveToCloud() {
    if (!firebaseUser) return;
    setPanelError(null);
    setPanelSuccess(null);
    setSavingCloud(true);
    try {
      await createCloudBackupSnapshot({
        user: firebaseUser,
        ownerName: user.namaLengkap,
        note: cloudNote,
        overview: data,
      });
      setPanelSuccess('Snapshot pembukuan berhasil disinkronkan ke Cloud Firestore.');
    } catch (err) {
      setPanelError(formatCloudError(err, 'Gagal menyimpan cadangan ke Cloud Firestore.'));
    } finally {
      setSavingCloud(false);
    }
  }

  async function handleArchive(item: CloudBackupListItem) {
    setPanelError(null);
    setPanelSuccess(null);
    setBusyId(item.id);
    try {
      await archiveCloudBackupSnapshot(item.id, `${item.note} (Diarsipkan)`);
      setPanelSuccess('Snapshot cloud berhasil diarsipkan.');
    } catch (err) {
      setPanelError(formatCloudError(err, 'Gagal mengarsipkan snapshot cloud.'));
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(item: CloudBackupListItem) {
    setPanelError(null);
    setPanelSuccess(null);
    setBusyId(item.id);
    try {
      await deleteCloudBackupSnapshot(item.id);
      setPanelSuccess('Snapshot cloud berhasil dihapus.');
    } catch (err) {
      setPanelError(formatCloudError(err, 'Gagal menghapus snapshot cloud.'));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 shrink-0">
            <Cloud className={`w-5 h-5 ${palette.accentText}`} />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Cadangan Cloud Firebase (Firestore)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Simpan snapshot terstruktur pembukuan pondok ke Cloud Firestore melalui akun Google terverifikasi sebagai cadangan lintas perangkat.
            </p>
          </div>
        </div>

        {firebaseUser ? (
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-xs text-slate-600 dark:text-slate-300 truncate max-w-[200px]">
              {firebaseUser.email || firebaseUser.displayName}
            </span>
            <button
              type="button"
              onClick={() => void disconnectGoogle()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <LogOut className="w-3.5 h-3.5" />
              Putuskan Google
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={!authReady || connectingGoogle}
            onClick={() => void connectGoogle()}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg shrink-0 disabled:opacity-50 ${palette.primaryButton}`}
          >
            <LogIn className="w-4 h-4" />
            {connectingGoogle ? 'Menghubungkan...' : 'Hubungkan Akun Google (Firebase)'}
          </button>
        )}
      </div>

      {firestoreOnline === false && (
        <NotificationBanner
          tone="warning"
          message="Koneksi ke Cloud Firestore sedang offline atau konfigurasi jaringan belum terjangkau."
        />
      )}

      {(firebaseAuthError || panelError) && (
        <NotificationBanner
          tone="danger"
          message={firebaseAuthError || panelError || 'Terjadi kesalahan pada Firebase.'}
        />
      )}

      {panelSuccess && <NotificationBanner tone="success" message={panelSuccess} />}

      {firebaseUser && (
        <div className="space-y-4 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
            <div className="flex-1">
              <label htmlFor="cloud-bkp-note" className="block text-xs font-medium mb-1">
                Catatan Snapshot Cloud
              </label>
              <input
                id="cloud-bkp-note"
                type="text"
                maxLength={300}
                value={cloudNote}
                onChange={(e) => setCloudNote(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <button
              type="button"
              disabled={savingCloud}
              onClick={() => void handleSaveToCloud()}
              className={`inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg shrink-0 disabled:opacity-50 ${palette.primaryButton}`}
            >
              <CloudUpload className="w-4 h-4" />
              {savingCloud ? 'Mengunggah Snapshot...' : 'Simpan Cadangan ke Cloud'}
            </button>
          </div>

          {loadingList ? (
            <p className="text-xs text-slate-500 py-4 text-center">Memuat daftar cadangan cloud...</p>
          ) : cloudBackups.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">
              Belum ada snapshot cloud untuk akun Google ini.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-left text-slate-500 dark:text-slate-400">
                    <th className="px-3.5 py-2.5 font-medium">Waktu</th>
                    <th className="px-3.5 py-2.5 font-medium">Catatan</th>
                    <th className="px-3.5 py-2.5 font-medium text-right">Total Saldo</th>
                    <th className="px-3.5 py-2.5 font-medium">Status</th>
                    <th className="px-3.5 py-2.5 font-medium text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {cloudBackups.map((item) => (
                    <tr key={item.id}>
                      <td className="px-3.5 py-2.5 font-mono whitespace-nowrap text-slate-600 dark:text-slate-300">
                        {item.updatedAtIso ? item.updatedAtIso.slice(0, 16).replace('T', ' ') : 'Sinkron...'}
                      </td>
                      <td className="px-3.5 py-2.5 text-slate-800 dark:text-slate-200">
                        <p className="font-medium">{item.note}</p>
                        <p className="text-[11px] text-slate-500">
                          {item.summary.receiptsCount} penerimaan · {item.summary.expensesCount} pengeluaran
                        </p>
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono font-semibold">
                        {formatRupiah(item.summary.totalSaldo)}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[11px] font-medium ${
                            item.status === 'ARCHIVED'
                              ? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                              : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                          }`}
                        >
                          {item.status === 'ARCHIVED' ? 'Diarsipkan' : 'Aktif'}
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() =>
                              onRestoreCloudSnapshot(item.ledgerData, `Cloud Firestore (${item.id})`)
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/50"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Pulihkan
                          </button>
                          {item.status === 'ACTIVE' && (
                            <button
                              type="button"
                              disabled={busyId === item.id}
                              onClick={() => void handleArchive(item)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                            >
                              <Archive className="w-3 h-3" />
                              Arsipkan
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() => void handleDelete(item)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                          >
                            <Trash2 className="w-3 h-3" />
                            Hapus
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
      )}
    </div>
  );
}
