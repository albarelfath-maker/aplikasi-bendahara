import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  FileText,
  Search,
  UserCheck,
} from 'lucide-react';
import { acceptHandover } from '../utils/api';
import { exportToExcel, exportToPdf } from '../utils/exportUtils';
import { formatTanggalId } from '../shared/accounting';
import { formatHandoverTimestamp, getLocalTodayIso } from '../shared/handover';
import type {
  AppSettings,
  TaskHandoverRecord,
  UserSessionInfo,
} from '../shared/types';

interface RiwayatSerahTerimaPanelProps {
  handovers: TaskHandoverRecord[];
  user: UserSessionInfo;
  settings: AppSettings;
  onRefresh: () => Promise<void>;
}

export function RiwayatSerahTerimaPanel({
  handovers,
  user,
  settings,
  onRefresh,
}: RiwayatSerahTerimaPanelProps) {
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'MENUNGGU' | 'DITERIMA' | 'GESER_OTOMATIS'>('ALL');
  const [acceptingId, setAcceptingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return handovers.filter((h) => {
      if (dateFrom && h.tanggalTujuan < dateFrom && h.tanggalAsal < dateFrom) return false;
      if (dateTo && h.tanggalTujuan > dateTo && h.tanggalAsal > dateTo) return false;
      if (statusFilter === 'MENUNGGU' && h.statusPenerimaan !== 'MENUNGGU') return false;
      if (statusFilter === 'DITERIMA' && h.statusPenerimaan !== 'DITERIMA') return false;
      if (statusFilter === 'GESER_OTOMATIS' && h.tipe !== 'GESER_OTOMATIS') return false;
      if (!q) return true;
      const taskText = h.items
        .map((it) => `${it.kodeJadwal} ${it.namaKegiatan} ${it.catatan}`)
        .join(' ')
        .toLowerCase();
      return (
        h.dariNama.toLowerCase().includes(q) ||
        h.keNama.toLowerCase().includes(q) ||
        h.catatanUmum.toLowerCase().includes(q) ||
        taskText.includes(q)
      );
    });
  }, [handovers, search, dateFrom, dateTo, statusFilter]);

  async function handleAccept(id: number) {
    setError(null);
    setAcceptingId(id);
    try {
      await acceptHandover(id);
      await onRefresh();
    } catch (err) {
      setError((err as Error).message || 'Gagal mencatat penerimaan serah terima.');
    } finally {
      setAcceptingId(null);
    }
  }

  function handleExport(type: 'excel' | 'pdf') {
    const cfg = {
      filenameBase: `Riwayat-Serah-Terima-Tugas-${getLocalTodayIso()}`,
      judulLaporan: 'RIWAYAT SERAH TERIMA TUGAS HARIAN BENDAHARA',
      periodeLabel:
        dateFrom || dateTo
          ? `${dateFrom || 'Awal'} s/d ${dateTo || 'Sekarang'}`
          : 'Semua Riwayat Serah Terima',
      petugasPenyusun: user.namaLengkap,
      settings,
      columns: [
        'Tanggal',
        'Dari Petugas',
        'Ke Petugas',
        'Daftar Tugas',
        'Catatan',
        'Status Penerimaan',
      ],
      rows: filtered.map((h) => {
        const taskSummary = h.items
          .map(
            (it) =>
              `[${it.kodeJadwal}] ${it.namaKegiatan} (${
                it.aksi === 'SELESAI'
                  ? 'Selesai'
                  : it.aksi === 'GESER_OTOMATIS'
                    ? 'Geser Otomatis'
                    : 'Dilanjutkan'
              }${it.overdueDays > 3 ? ` · >3 Hari: ${it.overdueDays} hr` : ''})`
          )
          .join('; ');
        const notesSummary = [
          ...h.items.filter((i) => i.catatan).map((i) => `${i.kodeJadwal}: ${i.catatan}`),
          h.catatanUmum ? `Umum: ${h.catatanUmum}` : '',
        ]
          .filter(Boolean)
          .join(' | ');
        const statusLabel =
          h.statusPenerimaan === 'DITERIMA'
            ? `Diterima (${h.diterimaOleh || h.keNama}, ${formatHandoverTimestamp(h.diterimaAt)})`
            : h.tipe === 'GESER_OTOMATIS'
              ? 'Belum Diserahkan (Menunggu Penerimaan)'
              : 'Menunggu Penerimaan';

        return [
          `${formatTanggalId(h.tanggalAsal)} -> ${formatTanggalId(h.tanggalTujuan)}`,
          h.dariNama,
          h.keNama,
          taskSummary || '-',
          notesSummary || '-',
          statusLabel,
        ];
      }),
      ringkasan: [
        { label: 'Total Catatan Serah Terima', value: `${filtered.length} riwayat` },
        {
          label: 'Sudah Diterima',
          value: `${filtered.filter((h) => h.statusPenerimaan === 'DITERIMA').length} riwayat`,
        },
        {
          label: 'Menunggu Penerimaan',
          value: `${filtered.filter((h) => h.statusPenerimaan === 'MENUNGGU').length} riwayat`,
        },
      ],
    };

    if (type === 'excel') void exportToExcel(cfg);
    else exportToPdf(cfg);
  }

  return (
    <div className="space-y-4">
      <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3 no-print">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Riwayat Serah Terima Tugas Harian
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Pengawasan perpindahan tugas antar petugas piket, catatan limpahan, dan keterlambatan lebih dari 3 hari
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleExport('excel')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
              Ekspor Excel
            </button>
            <button
              type="button"
              onClick={() => handleExport('pdf')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <FileText className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
              Ekspor PDF
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <div className="sm:col-span-2 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama petugas, tugas, atau catatan..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(
                e.target.value as 'ALL' | 'MENUNGGU' | 'DITERIMA' | 'GESER_OTOMATIS'
              )
            }
            aria-label="Filter status serah terima"
            className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
          >
            <option value="ALL">Semua Status</option>
            <option value="MENUNGGU">Menunggu Diterima</option>
            <option value="DITERIMA">Sudah Diterima</option>
            <option value="GESER_OTOMATIS">Geser Otomatis (Belum Diserahkan)</option>
          </select>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="Filter dari tanggal serah terima"
            className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
          />
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="Filter sampai tanggal serah terima"
            className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
          />
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300"
        >
          {error}
        </div>
      )}

      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            Belum ada riwayat serah terima tugas yang cocok dengan filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500 dark:text-slate-400">
                  <th className="px-4 py-3 font-medium">Tanggal</th>
                  <th className="px-4 py-3 font-medium">Dari Petugas</th>
                  <th className="px-4 py-3 font-medium">Ke Petugas</th>
                  <th className="px-4 py-3 font-medium">Daftar Tugas</th>
                  <th className="px-4 py-3 font-medium">Catatan</th>
                  <th className="px-4 py-3 font-medium">Status Penerimaan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 align-top">
                {filtered.map((h) => {
                  const hasOver3 = h.items.some((it) => it.overdueDays > 3);
                  const canAccept =
                    h.statusPenerimaan === 'MENUNGGU' &&
                    (h.keRole === user.role || user.isAdmin);

                  return (
                    <tr
                      key={h.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                    >
                      <td className="px-4 py-3 whitespace-nowrap text-xs">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          {formatTanggalId(h.tanggalTujuan)}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Asal: {formatTanggalId(h.tanggalAsal)}
                        </p>
                        {h.tipe === 'GESER_OTOMATIS' && (
                          <span className="mt-1 inline-block px-2 py-0.5 rounded bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 text-[10px] font-semibold">
                            Geser Otomatis
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        {h.dariNama}
                      </td>
                      <td className="px-4 py-3 text-xs font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        {h.keNama}
                      </td>
                      <td className="px-4 py-3 text-xs space-y-1.5 min-w-[220px]">
                        {h.items.map((it, idx) => (
                          <div key={`${h.id}-${it.scheduleId}-${idx}`} className="space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-[10px] text-slate-500">
                                {it.kodeJadwal}
                              </span>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                  it.aksi === 'SELESAI'
                                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                    : it.aksi === 'GESER_OTOMATIS'
                                      ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                                      : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                                }`}
                              >
                                {it.aksi === 'SELESAI'
                                  ? 'Sudah selesai'
                                  : it.aksi === 'GESER_OTOMATIS'
                                    ? 'Belum diserahkan'
                                    : 'Lanjutkan besok'}
                              </span>
                              {it.overdueDays > 3 && (
                                <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-semibold inline-flex items-center gap-0.5">
                                  <AlertTriangle className="w-2.5 h-2.5" />
                                  &gt; 3 Hari ({it.overdueDays} hr)
                                </span>
                              )}
                            </div>
                            <p className="font-semibold text-slate-900 dark:text-slate-100">
                              {it.namaKegiatan}
                            </p>
                          </div>
                        ))}
                        {hasOver3 && (
                          <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                            Perhatian: terdapat tugas tertunda &gt; 3 hari.
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300 space-y-1 min-w-[200px]">
                        {h.items.map((it, idx) =>
                          it.catatan ? (
                            <p key={`note-${h.id}-${idx}`}>
                              <span className="font-mono text-[10px] text-slate-400 mr-1">
                                {it.kodeJadwal}:
                              </span>
                              {it.catatan}
                            </p>
                          ) : null
                        )}
                        {h.catatanUmum && (
                          <p className="italic text-slate-500 dark:text-slate-400">
                            Umum: {h.catatanUmum}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs whitespace-nowrap space-y-1.5">
                        {h.statusPenerimaan === 'DITERIMA' ? (
                          <div>
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 text-[11px] font-semibold">
                              <CheckCircle2 className="w-3 h-3" />
                              Diterima
                            </span>
                            <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-1">
                              Oleh: {h.diterimaOleh || h.keNama}
                            </p>
                            <p className="text-[10px] text-slate-400">
                              {formatHandoverTimestamp(h.diterimaAt)}
                            </p>
                          </div>
                        ) : (
                          <div className="space-y-1.5">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 text-[11px] font-semibold">
                              <Clock className="w-3 h-3" />
                              Belum Diterima
                            </span>
                            {canAccept && (
                              <div>
                                <button
                                  type="button"
                                  disabled={acceptingId === h.id}
                                  onClick={() => void handleAccept(h.id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold disabled:opacity-50"
                                >
                                  <UserCheck className="w-3 h-3" />
                                  {acceptingId === h.id ? 'Mencatat...' : 'Terima'}
                                </button>
                              </div>
                            )}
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
    </div>
  );
}
