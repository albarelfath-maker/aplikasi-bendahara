import React, { useMemo, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Edit3,
  FolderKanban,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { CategoryRecord, CategoryType } from '../shared/types';
import {
  createCategory,
  deleteCategory,
  toggleCategoryStatus,
  updateCategory,
  type OverviewPayload,
} from '../utils/api';
import { canDeleteCategory } from '../shared/accounting';
import { buildSimulationDataset } from '../shared/simulationData';
import { getThemePalette } from '../utils/themeUtils';
import { NotificationBanner } from './PesantrenCrest';
import { SimulationBanner } from './SimulationBanner';

export function KategoriView({
  data,
  onRefresh,
}: {
  data: OverviewPayload;
  onRefresh: () => Promise<void>;
}) {
  const palette = getThemePalette(data.settings.warnaUtama);
  const [simActive, setSimActive] = useState(false);
  const [tipeFilter, setTipeFilter] = useState<'SEMUA' | CategoryType>('SEMUA');
  const [statusFilter, setStatusFilter] = useState<'SEMUA' | 'AKTIF' | 'ARSIP'>('SEMUA');
  const [search, setSearch] = useState('');
  const simData = useMemo(() => buildSimulationDataset(data.settings), [data.settings]);
  const activeCategories = simActive ? simData.categories : (data.categories || []);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<CategoryRecord | null>(null);
  const [formTipe, setFormTipe] = useState<CategoryType>('PENERIMAAN');
  const [formNama, setFormNama] = useState('');
  const [formDeskripsi, setFormDeskripsi] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const [banner, setBanner] = useState<{ tone: 'success' | 'danger' | 'warning'; text: string } | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeCategories.filter((c) => {
      if (tipeFilter !== 'SEMUA' && c.tipe !== tipeFilter) return false;
      if (statusFilter === 'AKTIF' && !c.isActive) return false;
      if (statusFilter === 'ARSIP' && c.isActive) return false;
      if (q) {
        const hay = `${c.nama} ${c.deskripsi} ${c.tipe}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [activeCategories, tipeFilter, statusFilter, search]);

  const counts = useMemo(() => {
    const all = activeCategories;
    return {
      total: all.length,
      penerimaanAktif: all.filter((c) => c.tipe === 'PENERIMAAN' && c.isActive).length,
      pengeluaranAktif: all.filter((c) => c.tipe === 'PENGELUARAN' && c.isActive).length,
      arsip: all.filter((c) => !c.isActive).length,
    };
  }, [activeCategories]);

  function openCreate(defaultTipe: CategoryType = 'PENERIMAAN') {
    setEditingItem(null);
    setFormTipe(defaultTipe);
    setFormNama('');
    setFormDeskripsi('');
    setFormError('');
    setModalOpen(true);
  }

  function openEdit(item: CategoryRecord) {
    setEditingItem(item);
    setFormTipe(item.tipe);
    setFormNama(item.nama);
    setFormDeskripsi(item.deskripsi || '');
    setFormError('');
    setModalOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      if (editingItem) {
        await updateCategory(editingItem.id, {
          nama: formNama.trim(),
          deskripsi: formDeskripsi.trim(),
        });
        setBanner({
          tone: 'success',
          text: `Kategori "${formNama.trim()}" berhasil diperbarui. Riwayat transaksi lama dan nominalnya tetap terjaga utuh.`,
        });
      } else {
        await createCategory({
          tipe: formTipe,
          nama: formNama.trim(),
          deskripsi: formDeskripsi.trim(),
        });
        setBanner({
          tone: 'success',
          text: `Kategori baru "${formNama.trim()}" berhasil ditambahkan.`,
        });
      }
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleStatus(item: CategoryRecord) {
    setBanner(null);
    try {
      const nextState = !item.isActive;
      await toggleCategoryStatus(item.id, nextState);
      setBanner({
        tone: 'success',
        text: nextState
          ? `Kategori "${item.nama}" diaktifkan kembali dan tersedia di formulir transaksi.`
          : `Kategori "${item.nama}" telah diarsipkan. Transaksi lama tetap tampil utuh pada laporan.`,
      });
      await onRefresh();
    } catch (err) {
      setBanner({ tone: 'danger', text: (err as Error).message });
    }
  }

  async function handleDelete(item: CategoryRecord) {
    setBanner(null);
    try {
      await deleteCategory(item.id);
      setBanner({
        tone: 'success',
        text: `Kategori "${item.nama}" yang belum pernah digunakan berhasil dihapus.`,
      });
      await onRefresh();
    } catch (err) {
      setBanner({ tone: 'warning', text: (err as Error).message });
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Pengaturan Kategori Keuangan
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Kelola daftar kategori penerimaan dan pengeluaran tanpa memengaruhi riwayat maupun nominal transaksi sebelumnya.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => openCreate('PENERIMAAN')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg flex items-center gap-1.5 ${palette.primaryButton}`}
          >
            <Plus className="w-4 h-4" />
            Tambah Kategori Penerimaan
          </button>
          <button
            type="button"
            onClick={() => openCreate('PENGELUARAN')}
            className="px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            Tambah Kategori Pengeluaran
          </button>
        </div>
      </div>

      <SimulationBanner
        active={simActive}
        onToggle={() => setSimActive((v) => !v)}
        onFillSample={() => {
          openCreate('PENERIMAAN');
          setFormNama('Infak Perpustakaan & Kitab');
          setFormDeskripsi('Simulasi kategori penerimaan untuk pengadaan kitab kuning & perpustakaan santri.');
        }}
        fillLabel="Isi Contoh Kategori Baru"
        moduleName="Pengaturan Kategori"
      />

      {banner && <NotificationBanner tone={banner.tone} message={banner.text} />}

      <NotificationBanner
        tone="info"
        title="Perlindungan Riwayat Transaksi"
        message="Kategori yang sudah tercatat dalam transaksi penerimaan, pengeluaran, atau tunggakan tidak dapat dihapus permanen. Gunakan tombol Arsipkan agar kategori tidak muncul pada pilihan baru namun tetap tampil utuh pada laporan lama."
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Total Kategori</p>
          <p className="text-xl font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
            {counts.total}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Penerimaan Aktif</p>
          <p className="text-xl font-bold text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">
            {counts.penerimaanAktif}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Pengeluaran Aktif</p>
          <p className="text-xl font-bold text-rose-700 dark:text-rose-400 mt-1 tabular-nums">
            {counts.pengeluaranAktif}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Kategori Diarsipkan</p>
          <p className="text-xl font-bold text-amber-700 dark:text-amber-400 mt-1 tabular-nums">
            {counts.arsip}
          </p>
        </div>
      </div>

      {/* Filter & Pencarian */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama atau deskripsi kategori..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          />
        </div>
        <select
          aria-label="Filter jenis kategori"
          value={tipeFilter}
          onChange={(e) => setTipeFilter(e.target.value as typeof tipeFilter)}
          className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
        >
          <option value="SEMUA">Semua Jenis Kategori</option>
          <option value="PENERIMAAN">Kategori Penerimaan</option>
          <option value="PENGELUARAN">Kategori Pengeluaran</option>
        </select>
        <select
          aria-label="Filter status kategori"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
          className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
        >
          <option value="SEMUA">Semua Status</option>
          <option value="AKTIF">Aktif</option>
          <option value="ARSIP">Diarsipkan</option>
        </select>
      </div>

      {/* Tabel Kategori */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300 uppercase">
              <tr>
                <th className="px-4 py-3">Jenis</th>
                <th className="px-4 py-3">Nama Kategori</th>
                <th className="px-4 py-3">Deskripsi</th>
                <th className="px-4 py-3 text-center">Dipakai di Transaksi</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                    Tidak ada kategori yang sesuai dengan pencarian atau filter saat ini.
                  </td>
                </tr>
              ) : (
                filtered.map((item) => {
                  const usage = item.usageCount ?? 0;
                  const deletable = canDeleteCategory(usage);
                  return (
                    <tr key={item.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded text-xs font-semibold ${
                            item.tipe === 'PENERIMAAN'
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                          }`}
                        >
                          {item.tipe === 'PENERIMAAN' ? 'Penerimaan' : 'Pengeluaran'}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-semibold text-slate-900 dark:text-slate-100">
                        {item.nama}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300 max-w-sm">
                        {item.deskripsi || '-'}
                      </td>
                      <td className="px-4 py-3 text-center font-mono text-xs">
                        {usage} catatan
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {item.isActive ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Aktif
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400">
                            <Archive className="w-3.5 h-3.5" />
                            Diarsipkan
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {simActive ? (
                          <span className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                            Data Simulasi
                          </span>
                        ) : (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEdit(item)}
                            title="Ubah Nama / Deskripsi"
                            className="px-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1"
                          >
                            <Edit3 className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />
                            Ubah
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleStatus(item)}
                            title={item.isActive ? 'Arsipkan kategori' : 'Aktifkan kembali'}
                            className="px-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 hover:bg-amber-50 dark:hover:bg-amber-950/30 inline-flex items-center gap-1 text-amber-700 dark:text-amber-400"
                          >
                            {item.isActive ? (
                              <>
                                <Archive className="w-3.5 h-3.5" />
                                Arsipkan
                              </>
                            ) : (
                              <>
                                <RotateCcw className="w-3.5 h-3.5" />
                                Aktifkan
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(item)}
                            title={
                              deletable
                                ? 'Hapus kategori permanen'
                                : 'Kategori sudah digunakan dalam transaksi sehingga tidak dapat dihapus'
                            }
                            className={`px-2 py-1 text-xs rounded border inline-flex items-center gap-1 ${
                              deletable
                                ? 'border-rose-200 text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-400'
                                : 'border-slate-200 text-slate-400 dark:border-slate-800 dark:text-slate-600 cursor-not-allowed'
                            }`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Hapus
                          </button>
                        </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Tambah / Ubah Kategori */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-md shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FolderKanban className={`w-5 h-5 ${palette.accentText}`} />
                <h3 className="font-bold text-slate-900 dark:text-slate-100">
                  {editingItem ? 'Ubah Kategori Keuangan' : 'Tambah Kategori Baru'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="p-5 space-y-4">
              {formError && <NotificationBanner tone="danger" message={formError} />}
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Jenis Kategori
                </label>
                <select
                  value={formTipe}
                  disabled={Boolean(editingItem)}
                  onChange={(e) => setFormTipe(e.target.value as CategoryType)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 disabled:opacity-70"
                >
                  <option value="PENERIMAAN">Kategori Penerimaan</option>
                  <option value="PENGELUARAN">Kategori Pengeluaran</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Nama Kategori
                </label>
                <input
                  type="text"
                  required
                  value={formNama}
                  onChange={(e) => setFormNama(e.target.value)}
                  placeholder="Contoh: Infak Kesehatan atau Pemeliharaan Asrama"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Deskripsi / Keterangan Penggunaan
                </label>
                <textarea
                  rows={3}
                  value={formDeskripsi}
                  onChange={(e) => setFormDeskripsi(e.target.value)}
                  placeholder="Jelaskan cakupan transaksi untuk kategori ini..."
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className={`px-4 py-2 text-sm font-semibold rounded-lg disabled:opacity-60 ${palette.primaryButton}`}
                >
                  {saving ? 'Menyimpan...' : editingItem ? 'Simpan Perubahan' : 'Tambah Kategori'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
