import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Archive,
  ArrowDownCircle,
  ArrowRightLeft,
  ArrowUpCircle,
  BarChart3,
  BookOpen,
  CalendarCheck2,
  CalendarDays,
  ClipboardCheck,
  Clock,
  FileSpreadsheet,
  FolderKanban,
  HardDrive,
  KeyRound,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PieChart,
  Receipt,
  Scale,
  Settings,
  Sun,
  WalletCards,
  X,
} from 'lucide-react';
import { AgendaNotificationBell } from './components/AgendaNotificationBell';
import { ArsipView } from './components/ArsipView';
import { BukuKasView } from './components/BukuKasView';
import { DashboardView, type DashboardNavigationOptions } from './components/DashboardView';
import { HandoverModal } from './components/HandoverModal';
import { JadwalView } from './components/JadwalView';
import { KategoriView } from './components/KategoriView';
import { LaporanView } from './components/LaporanView';
import { Modal } from './components/Modal';
import { PemeriksaanView } from './components/PemeriksaanView';
import { PenerimaanView } from './components/PenerimaanView';
import { PengeluaranView } from './components/PengeluaranView';
import { NotificationBanner, PesantrenCrest } from './components/PesantrenCrest';
import { PetugasLockView } from './components/PetugasLockView';
import { PiketView } from './components/PiketView';
import { RekapInfakView } from './components/RekapInfakView';
import { RekapitulasiView } from './components/RekapitulasiView';
import { SetoranView } from './components/SetoranView';
import { SistemView } from './components/SistemView';
import { TunggakanView } from './components/TunggakanView';
import {
  apiRequest,
  changeOwnPinRequest,
  fetchOverview,
  getAuthToken,
  logoutRequest,
  setAuthToken,
  type OverviewPayload,
} from './utils/api';
import { getThemePalette } from './utils/themeUtils';
import { getLocalTodayIso, getUnfinishedTasksForDate } from './shared/handover';
import type { AppSettings, ThemeMode, UserSessionInfo } from './shared/types';

interface NavItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  adminOnly?: boolean;
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    title: 'Utama',
    items: [{ id: 'dashboard', label: 'Dashboard Utama', icon: LayoutDashboard }],
  },
  {
    title: 'Transaksi Harian',
    items: [
      { id: 'penerimaan', label: 'Penerimaan', icon: ArrowDownCircle },
      { id: 'pengeluaran', label: 'Pengeluaran', icon: ArrowUpCircle },
      { id: 'setoran', label: 'Buku Setor ke Pimpinan', icon: ArrowRightLeft },
      { id: 'jadwal', label: 'Jadwal Kegiatan', icon: CalendarDays },
      { id: 'piket', label: 'Atur Jadwal Piket', icon: CalendarCheck2 },
    ],
  },
  {
    title: 'Rekap & Kewajiban',
    items: [
      { id: 'rekap-penerimaan', label: 'Rekapitulasi Penerimaan', icon: BarChart3 },
      { id: 'rekap-pengeluaran', label: 'Rekapitulasi Pengeluaran', icon: PieChart },
      { id: 'tunggakan', label: 'Buku Tunggakan', icon: Receipt },
      { id: 'rekap-infak', label: 'Buku Rekap Infak', icon: WalletCards },
    ],
  },
  {
    title: 'Buku Kas & Pemeriksaan',
    items: [
      { id: 'bku', label: 'Buku Kas Umum', icon: BookOpen },
      { id: 'kas-bank', label: 'Buku Kas Bank', icon: Landmark },
      { id: 'pemeriksaan', label: 'Buku Pemeriksaan', icon: ClipboardCheck },
      { id: 'rekonsiliasi', label: 'Rekonsiliasi Keuangan', icon: Scale },
      { id: 'laporan', label: 'Laporan Keuangan', icon: FileSpreadsheet },
      { id: 'arsip', label: 'Arsip Bukti Transaksi', icon: Archive },
    ],
  },
  {
    title: 'Keamanan & Sistem',
    items: [
      { id: 'kategori', label: 'Pengaturan Kategori', icon: FolderKanban },
      { id: 'backup', label: 'Backup & Pemulihan', icon: HardDrive },
      { id: 'audit', label: 'Riwayat Aktivitas', icon: Activity },
      { id: 'pengaturan', label: 'Pengaturan & Panduan', icon: Settings, adminOnly: true },
    ],
  },
];

const ADMIN_ONLY_TABS = new Set(['pengaturan']);
const IDLE_WARN_MS = 14 * 60 * 1000;
const IDLE_LOGOUT_MS = 15 * 60 * 1000;

export default function App() {
  const [dark, setDark] = useState<boolean>(() => {
    return localStorage.getItem('nha_theme') === 'dark';
  });
  const [user, setUser] = useState<UserSessionInfo | null>(null);
  const [booting, setBooting] = useState(true);
  const [overview, setOverview] = useState<OverviewPayload | null>(null);
  const [activeTab, setActiveTab] = useState<string>('dashboard');
  const [penerimaanFilter, setPenerimaanFilter] = useState<string | undefined>(undefined);
  const [laporanType, setLaporanType] = useState<string | undefined>(undefined);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [idleCountdown, setIdleCountdown] = useState<number | null>(null);
  const [autoLogoutReason, setAutoLogoutReason] = useState<string | null>(null);
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinCurrent, setPinCurrent] = useState('');
  const [pinNew, setPinNew] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinSuccess, setPinSuccess] = useState<string | null>(null);
  const [pinSaving, setPinSaving] = useState(false);
  const [handoverModalOpen, setHandoverModalOpen] = useState(false);

  const lastActivityRef = useRef<number>(Date.now());
  const idleModalOpenRef = useRef<boolean>(false);
  const lastSettingsThemeRef = useRef<ThemeMode | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (dark) {
      root.classList.add('dark');
      localStorage.setItem('nha_theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('nha_theme', 'light');
    }
  }, [dark]);

  useEffect(() => {
    const nextDefault = overview?.settings.temaDefault;
    if (!nextDefault) return;
    if (lastSettingsThemeRef.current === null) {
      lastSettingsThemeRef.current = nextDefault;
      if (!localStorage.getItem('nha_theme_manual')) {
        setDark(nextDefault === 'dark');
      }
      return;
    }
    if (lastSettingsThemeRef.current !== nextDefault) {
      lastSettingsThemeRef.current = nextDefault;
      localStorage.removeItem('nha_theme_manual');
      setDark(nextDefault === 'dark');
    }
  }, [overview?.settings.temaDefault]);

  const loadData = useCallback(async () => {
    try {
      setLoadError(null);
      const payload = await fetchOverview();
      setOverview(payload);
    } catch (err) {
      setLoadError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    async function restoreSession() {
      const params = new URLSearchParams(window.location.search);
      const hasResetToken = Boolean((params.get('reset_token') || params.get('token') || '').trim());

      if (hasResetToken) {
        setBooting(false);
        return;
      }

      const token = getAuthToken();
      if (token) {
        try {
          const me = await apiRequest<{ user: UserSessionInfo; settings: AppSettings }>('/api/auth/me');
          setUser(me.user);
          lastActivityRef.current = Date.now();
          await loadData();
          setBooting(false);
          return;
        } catch {
          setAuthToken(null);
        }
      }

      setBooting(false);
    }
    void restoreSession();
  }, [loadData]);

  const handleLogoutImmediate = useCallback(async (reason?: string) => {
    setHandoverModalOpen(false);
    await logoutRequest();
    setUser(null);
    setOverview(null);
    setIdleCountdown(null);
    idleModalOpenRef.current = false;
    setAutoLogoutReason(reason ?? null);
  }, []);

  const unfinishedToday = React.useMemo(() => {
    if (!overview?.schedules) return [];
    const today = overview.dutyToday?.tanggal || getLocalTodayIso();
    return getUnfinishedTasksForDate(overview.schedules, today);
  }, [overview]);

  const handleGantiPetugasClick = useCallback(() => {
    setIdleCountdown(null);
    idleModalOpenRef.current = false;
    if (unfinishedToday.length > 0) {
      setHandoverModalOpen(true);
      return;
    }
    void handleLogoutImmediate();
  }, [unfinishedToday.length, handleLogoutImmediate]);

  useEffect(() => {
    if (!user) return;

    lastActivityRef.current = Date.now();
    idleModalOpenRef.current = false;

    const markActive = () => {
      if (!idleModalOpenRef.current) {
        lastActivityRef.current = Date.now();
      }
    };

    const events: Array<keyof WindowEventMap> = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart'];
    for (const ev of events) {
      window.addEventListener(ev, markActive, { passive: true });
    }

    const timer = window.setInterval(() => {
      const elapsed = Date.now() - lastActivityRef.current;
      if (elapsed >= IDLE_LOGOUT_MS) {
        void handleLogoutImmediate('Sesi petugas otomatis dikunci karena tidak ada aktivitas selama 15 menit.');
      } else if (elapsed >= IDLE_WARN_MS) {
        const remainingSec = Math.max(1, Math.ceil((IDLE_LOGOUT_MS - elapsed) / 1000));
        idleModalOpenRef.current = true;
        setIdleCountdown(remainingSec);
      } else if (idleModalOpenRef.current) {
        idleModalOpenRef.current = false;
        setIdleCountdown(null);
      }
    }, 1000);

    return () => {
      window.clearInterval(timer);
      for (const ev of events) {
        window.removeEventListener(ev, markActive);
      }
    };
  }, [user, handleLogoutImmediate]);

  function stayLoggedIn() {
    lastActivityRef.current = Date.now();
    idleModalOpenRef.current = false;
    setIdleCountdown(null);
  }

  const handleLoginSuccess = useCallback(
    async (loggedUser: UserSessionInfo) => {
      lastActivityRef.current = Date.now();
      setAutoLogoutReason(null);
      setUser(loggedUser);
      setActiveTab('dashboard');
      await loadData();
    },
    [loadData]
  );

  async function handleLoadSopSample() {
    await apiRequest('/api/system/seed-sop-test', {
      method: 'POST',
      body: JSON.stringify({ confirmOverwrite: false }),
    });
    await loadData();
  }

  function navigateTo(tab: string, options?: DashboardNavigationOptions) {
    if (!user?.isAdmin && ADMIN_ONLY_TABS.has(tab)) {
      setActiveTab('dashboard');
      setMobileMenuOpen(false);
      return;
    }
    if (tab === 'penerimaan') {
      setPenerimaanFilter(options?.statusFilter || 'ALL');
    }
    if (tab === 'laporan' && options?.reportType) {
      setLaporanType(options.reportType);
    }
    setActiveTab(tab);
    setMobileMenuOpen(false);
  }

  function handleToggleDark() {
    localStorage.setItem('nha_theme_manual', '1');
    setDark((d) => !d);
  }

  function openPinModal() {
    setPinCurrent('');
    setPinNew('');
    setPinConfirm('');
    setPinError(null);
    setPinSuccess(null);
    setPinModalOpen(true);
    setMobileMenuOpen(false);
  }

  async function handleSubmitPinModal(e: React.FormEvent) {
    e.preventDefault();
    setPinError(null);
    setPinSuccess(null);

    if (pinNew.trim().length < 4) {
      setPinError('PIN petugas minimal 4 karakter.');
      return;
    }
    if (pinNew !== pinConfirm) {
      setPinError('Konfirmasi PIN baru tidak cocok.');
      return;
    }

    try {
      setPinSaving(true);
      const res = await changeOwnPinRequest({
        currentPin: user?.hasPin ? pinCurrent : undefined,
        newPin: pinNew,
        confirmPin: pinConfirm,
      });
      setUser(res.user);
      await loadData();
      setPinCurrent('');
      setPinNew('');
      setPinConfirm('');
      setPinSuccess('PIN pribadi Anda berhasil diperbarui.');
      window.setTimeout(() => {
        setPinModalOpen(false);
        setPinSuccess(null);
      }, 900);
    } catch (err) {
      setPinError((err as Error).message);
    } finally {
      setPinSaving(false);
    }
  }

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 text-sm">
        Memuat sistem pembukuan bendahara...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="relative">
        {autoLogoutReason && (
          <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 w-[92%] max-w-lg">
            <NotificationBanner
              tone="warning"
              title="Sesi Petugas Dikunci Otomatis"
              message={autoLogoutReason}
              action={
                <button
                  type="button"
                  onClick={() => setAutoLogoutReason(null)}
                  className="px-2.5 py-1 rounded-lg bg-amber-600 text-white text-xs font-medium"
                >
                  Tutup
                </button>
              }
            />
          </div>
        )}
        <PetugasLockView
          dark={dark}
          onToggleDark={handleToggleDark}
          onSuccess={(u) => void handleLoginSuccess(u)}
        />
      </div>
    );
  }

  const palette = getThemePalette(overview?.settings.warnaUtama);

  const visibleGroups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => !item.adminOnly || user.isAdmin),
  })).filter((group) => group.items.length > 0);

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Mobile Drawer Overlay */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/50 lg:hidden no-print"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Left Sidebar */}
      <aside
        aria-label="Navigasi Utama"
        className={`fixed lg:sticky top-0 left-0 z-50 h-screen w-64 shrink-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col transition-transform duration-200 no-print ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="px-4 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <PesantrenCrest
              className="w-9 h-9 shrink-0"
              logoDataUrl={overview?.settings.logoDataUrl}
              alt={overview?.settings.namaPondok}
            />
            <div className="min-w-0">
              <p className={`text-xs font-semibold truncate ${palette.accentText}`}>
                Bendahara Pondok
              </p>
              <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                {overview?.settings.namaPondok?.replace(/^Pondok Pesantren\s+/i, '') || 'Nurul Hidayah Alkhodijiyyah'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Tutup Menu"
            className="p-1.5 rounded-lg lg:hidden text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {visibleGroups.map((group) => (
            <div key={group.title}>
              <p className="px-3 mb-1.5 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                {group.title}
              </p>
              <ul className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => navigateTo(item.id)}
                        className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors text-left whitespace-nowrap ${
                          active
                            ? palette.navActive
                            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="p-3 border-t border-slate-200 dark:border-slate-800 text-xs space-y-2">
          <div>
            <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
              {user.namaLengkap}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {user.jabatan || 'Bendahara Pondok'}
              {user.isAdmin ? ' · Admin' : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={openPinModal}
            className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <KeyRound className="w-3.5 h-3.5" />
            {user.hasPin ? 'Ubah PIN Saya' : 'Buat PIN Saya'}
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Header */}
        <header className="sticky top-0 z-30 h-14 sm:h-15 px-3 sm:px-6 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 sm:gap-4 no-print">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Buka Menu Navigasi"
              className="p-2 rounded-lg lg:hidden text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <p className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
              {overview?.settings.namaPondok || 'Pondok Pesantren Nurul Hidayah Alkhodijiyyah'}
            </p>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <span className="hidden md:inline text-xs font-medium text-slate-600 dark:text-slate-300">
              {user.namaLengkap}
              {user.isAdmin ? ' · Admin' : ''}
            </span>
            <AgendaNotificationBell
              schedules={overview?.schedules || []}
              user={user}
              onNavigateToSchedule={() => navigateTo('jadwal')}
            />
            <button
              type="button"
              onClick={handleToggleDark}
              aria-label={dark ? 'Aktifkan Mode Terang' : 'Aktifkan Mode Gelap'}
              title={dark ? 'Mode Terang' : 'Mode Gelap'}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={handleGantiPetugasClick}
              aria-label="Ganti Petugas"
              title="Ganti Petugas"
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Ganti Petugas</span>
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-3 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {loadError && (
            <div className="mb-6">
              <NotificationBanner tone="danger" title="Gagal Memuat Data" message={loadError} />
            </div>
          )}

          {!overview ? (
            <div className="py-16 text-center text-sm text-slate-500">Memuat data pembukuan...</div>
          ) : (
            <>
              {activeTab === 'dashboard' && (
                <DashboardView
                  data={overview}
                  user={user}
                  onNavigate={navigateTo}
                  onLoadSopSample={handleLoadSopSample}
                />
              )}
              {activeTab === 'penerimaan' && (
                <PenerimaanView
                  receipts={overview.receipts}
                  categories={overview.categories}
                  user={user}
                  settings={overview.settings}
                  initialStatusFilter={penerimaanFilter}
                  onRefresh={loadData}
                />
              )}
              {activeTab === 'pengeluaran' && (
                <PengeluaranView
                  expenses={overview.expenses}
                  categories={overview.categories}
                  user={user}
                  settings={overview.settings}
                  onRefresh={loadData}
                />
              )}
              {activeTab === 'setoran' && (
                <SetoranView
                  deposits={overview.deposits}
                  saldoKas={overview.summary.saldoKas}
                  saldoBank={overview.summary.saldoBank}
                  user={user}
                  settings={overview.settings}
                  onRefresh={loadData}
                />
              )}
              {activeTab === 'jadwal' && (
                <JadwalView
                  schedules={overview.schedules || []}
                  user={user}
                  settings={overview.settings}
                  petugasList={overview.petugasList || []}
                  dutyToday={overview.dutyToday}
                  dutyTomorrow={overview.dutyTomorrow}
                  dutyOverrides={overview.dutyOverrides || []}
                  handoverTarget={overview.handoverTarget}
                  handovers={overview.handovers || []}
                  onNavigateToPiket={() => navigateTo('piket')}
                  onRefresh={loadData}
                />
              )}
              {activeTab === 'piket' && (
                <PiketView
                  user={user}
                  settings={overview.settings}
                  petugasList={overview.petugasList || []}
                  dutyOverrides={overview.dutyOverrides || []}
                  dutyToday={overview.dutyToday}
                  dutyTomorrow={overview.dutyTomorrow}
                  handoverTarget={overview.handoverTarget}
                  onRefresh={loadData}
                />
              )}
              {activeTab === 'rekap-penerimaan' && (
                <RekapitulasiView
                  mode="penerimaan"
                  receipts={overview.receipts}
                  expenses={overview.expenses}
                  user={user}
                  settings={overview.settings}
                />
              )}
              {activeTab === 'rekap-pengeluaran' && (
                <RekapitulasiView
                  mode="pengeluaran"
                  receipts={overview.receipts}
                  expenses={overview.expenses}
                  user={user}
                  settings={overview.settings}
                />
              )}
              {activeTab === 'tunggakan' && (
                <TunggakanView
                  arrears={overview.arrears}
                  categories={overview.categories}
                  user={user}
                  settings={overview.settings}
                  onRefresh={loadData}
                />
              )}
              {activeTab === 'rekap-infak' && (
                <RekapInfakView
                  rekapInfak={overview.rekapInfak}
                  user={user}
                  settings={overview.settings}
                />
              )}
              {activeTab === 'bku' && (
                <BukuKasView
                  mode="bku"
                  bukuKasUmum={overview.bukuKasUmum}
                  bukuKasBank={overview.bukuKasBank}
                  user={user}
                  settings={overview.settings}
                  onNavigate={navigateTo}
                />
              )}
              {activeTab === 'kas-bank' && (
                <BukuKasView
                  mode="bank"
                  bukuKasUmum={overview.bukuKasUmum}
                  bukuKasBank={overview.bukuKasBank}
                  user={user}
                  settings={overview.settings}
                  onNavigate={navigateTo}
                />
              )}
              {activeTab === 'pemeriksaan' && (
                <PemeriksaanView
                  mode="pemeriksaan"
                  data={overview}
                  user={user}
                  onRefresh={loadData}
                  onNavigate={navigateTo}
                />
              )}
              {activeTab === 'rekonsiliasi' && (
                <PemeriksaanView
                  mode="rekonsiliasi"
                  data={overview}
                  user={user}
                  onRefresh={loadData}
                  onNavigate={navigateTo}
                />
              )}
              {activeTab === 'laporan' && (
                <LaporanView
                  data={overview}
                  user={user}
                  initialReportType={laporanType}
                />
              )}
              {activeTab === 'arsip' && (
                <ArsipView
                  receipts={overview.receipts}
                  expenses={overview.expenses}
                  deposits={overview.deposits}
                  settings={overview.settings}
                />
              )}
              {activeTab === 'kategori' && (
                <KategoriView data={overview} onRefresh={loadData} />
              )}
              {activeTab === 'backup' && (
                <SistemView mode="backup" data={overview} user={user} onRefresh={loadData} />
              )}
              {activeTab === 'audit' && (
                <SistemView mode="audit" data={overview} user={user} onRefresh={loadData} />
              )}
              {activeTab === 'pengaturan' && (
                <SistemView mode="pengaturan" data={overview} user={user} onRefresh={loadData} />
              )}
            </>
          )}
        </main>
      </div>

      {/* Modal Ubah / Buat PIN Pribadi Petugas */}
      <Modal
        open={pinModalOpen}
        title={user.hasPin ? 'Ubah PIN Pribadi' : 'Buat PIN Pribadi'}
        subtitle={`Atur PIN masuk atas nama ${user.namaLengkap}`}
        onClose={() => setPinModalOpen(false)}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={(e) => void handleSubmitPinModal(e)} className="space-y-4">
          {pinError && <NotificationBanner tone="danger" title="Gagal Menyimpan" message={pinError} />}
          {pinSuccess && <NotificationBanner tone="success" title="Berhasil" message={pinSuccess} />}

          {user.hasPin && (
            <div>
              <label
                htmlFor="modal-current-pin"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
              >
                PIN Saat Ini
              </label>
              <input
                id="modal-current-pin"
                type="password"
                required
                value={pinCurrent}
                onChange={(e) => setPinCurrent(e.target.value)}
                placeholder="Masukkan PIN saat ini"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
              />
            </div>
          )}

          <div>
            <label
              htmlFor="modal-new-pin"
              className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
            >
              PIN Baru (min. 4 karakter)
            </label>
            <input
              id="modal-new-pin"
              type="password"
              required
              minLength={4}
              value={pinNew}
              onChange={(e) => setPinNew(e.target.value)}
              placeholder="Minimal 4 karakter"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
            />
          </div>

          <div>
            <label
              htmlFor="modal-confirm-pin"
              className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
            >
              Konfirmasi PIN Baru
            </label>
            <input
              id="modal-confirm-pin"
              type="password"
              required
              minLength={4}
              value={pinConfirm}
              onChange={(e) => setPinConfirm(e.target.value)}
              placeholder="Ulangi PIN baru"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setPinModalOpen(false)}
              className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={pinSaving}
              className={`px-4 py-2 rounded-lg text-xs font-semibold ${palette.primaryButton} disabled:opacity-50`}
            >
              {pinSaving ? 'Menyimpan...' : 'Simpan PIN'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Idle Auto-Lock Warning Modal */}
      <Modal
        open={idleCountdown !== null}
        title="Konfirmasi Keamanan Sesi"
        subtitle="Sistem mendeteksi tidak ada aktivitas pada layar bendahara"
        onClose={stayLoggedIn}
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex items-center gap-3">
            <Clock className="w-6 h-6 text-amber-600 dark:text-amber-400 shrink-0" />
            <p className="text-sm text-amber-950 dark:text-amber-100">
              Untuk menjaga kerahasiaan data kas pondok, sesi petugas akan dikunci otomatis dalam{' '}
              <span className="font-mono font-bold text-base">{idleCountdown ?? 0}</span> detik.
            </p>
          </div>
          <div className="flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={handleGantiPetugasClick}
              className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Ganti Petugas
            </button>
            <button
              type="button"
              onClick={stayLoggedIn}
              className={`px-4 py-2 rounded-lg text-sm font-semibold ${palette.primaryButton}`}
            >
              Tetap Buka
            </button>
          </div>
        </div>
      </Modal>

      {/* Modal Serah Terima Tugas Harian saat Ganti Petugas */}
      <HandoverModal
        open={handoverModalOpen}
        tasks={unfinishedToday}
        dutyTomorrow={overview?.dutyTomorrow || null}
        handoverTarget={overview?.handoverTarget || null}
        currentUser={user}
        accentColor={overview?.settings.warnaUtama}
        onCancel={() => setHandoverModalOpen(false)}
        onCompleted={() => handleLogoutImmediate()}
      />
    </div>
  );
}
