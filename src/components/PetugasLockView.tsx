import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LockOpen,
  Mail,
  Moon,
  ShieldCheck,
  Sun,
  UserCheck,
} from 'lucide-react';
import { PesantrenCrest } from './PesantrenCrest';
import {
  acceptPublicHandovers,
  fetchPublicBranding,
  fetchPublicPetugas,
  forgotPasswordRequest,
  setupPetugasPinRequest,
  submitPasswordReset,
  unlockPetugasRequest,
  validateResetToken,
} from '../utils/api';
import { getThemePalette } from '../utils/themeUtils';
import { formatTanggalId } from '../shared/accounting';
import { formatHandoverTimestamp } from '../shared/handover';
import type {
  AppSettings,
  DutyAssignmentInfo,
  PublicBrandingInfo,
  PublicPetugasInfo,
  TaskHandoverRecord,
  UserRole,
  UserSessionInfo,
} from '../shared/types';

type ScreenMode = 'select' | 'forgot' | 'reset';

interface PetugasLockViewProps {
  dark: boolean;
  onToggleDark: () => void;
  onSuccess: (user: UserSessionInfo, settings: AppSettings) => void;
}

const DEFAULT_BRANDING: PublicBrandingInfo = {
  namaPondok: 'Pondok Pesantren Nurul Hidayah Alkhodijiyyah',
  alamatPondok: '',
  logoDataUrl: null,
  judulHalamanAwal: 'Selamat Datang di Sistem Informasi Keuangan Bendahara',
  kalimatSambutan: "Assalamu'alaikum Warahmatullahi Wabarakatuh",
  pesanMotivasi:
    'Pengelolaan keuangan yang tertib, transparan, dan bertanggung jawab merupakan bagian dari menjaga amanah lembaga.',
  deskripsiAplikasi:
    'Sistem pembukuan bendahara pondok pesantren yang terintegrasi, akurat, mudah diaudit, dan mendukung pelaporan resmi secara berkelanjutan.',
  warnaUtama: 'emerald',
  temaDefault: 'light',
  infoBendahara: 'Bendahara Pondok Pesantren Nurul Hidayah Alkhodijiyyah',
  requirePasswordLogin: true,
  hasAppPasscode: false,
  appPasscodeManagedByEnv: false,
};

export function PetugasLockView({ dark, onToggleDark, onSuccess }: PetugasLockViewProps) {
  const [branding, setBranding] = useState<PublicBrandingInfo | null>(null);
  const [petugasList, setPetugasList] = useState<PublicPetugasInfo[] | null>(null);
  const [requirePin, setRequirePin] = useState<boolean>(true);
  const [pendingHandoversByRole, setPendingHandoversByRole] = useState<
    Record<UserRole, TaskHandoverRecord[]>
  >({
    PETUGAS_1: [],
    PETUGAS_2: [],
    PETUGAS_3: [],
  });
  const [dutyToday, setDutyToday] = useState<DutyAssignmentInfo | null>(null);
  const [mode, setMode] = useState<ScreenMode>('select');

  const [selectedRole, setSelectedRole] = useState<UserRole | null>(null);
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [showPin, setShowPin] = useState(false);

  const [loading, setLoading] = useState(false);
  const [acceptingHandover, setAcceptingHandover] = useState(false);
  const [acceptedReceipt, setAcceptedReceipt] = useState<{
    role: UserRole;
    diterimaOleh: string;
    diterimaAt: string;
    count: number;
  } | null>(null);
  const [submittingRole, setSubmittingRole] = useState<UserRole | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Lupa & reset PIN
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [resetTokenChecking, setResetTokenChecking] = useState(false);
  const [resetTokenValid, setResetTokenValid] = useState<boolean | null>(null);
  const [resetNewPin, setResetNewPin] = useState('');
  const [resetConfirmPin, setResetConfirmPin] = useState('');
  const [showResetPin, setShowResetPin] = useState(false);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams(window.location.search);
    const urlToken = (params.get('reset_token') || params.get('token') || '').trim();

    void Promise.allSettled([fetchPublicBranding(), fetchPublicPetugas()]).then(
      ([brandingRes, petugasRes]) => {
        if (!active) return;

        if (brandingRes.status === 'fulfilled') {
          setBranding(brandingRes.value);
        } else {
          setBranding(DEFAULT_BRANDING);
        }

        if (petugasRes.status === 'fulfilled') {
          setPetugasList(petugasRes.value.petugas);
          setRequirePin(petugasRes.value.requirePasswordLogin);
          if (petugasRes.value.pendingHandoversByRole) {
            setPendingHandoversByRole(petugasRes.value.pendingHandoversByRole);
          }
          if (petugasRes.value.dutyToday) {
            setDutyToday(petugasRes.value.dutyToday);
          }
        } else {
          setPetugasList([]);
          setRequirePin(true);
          setError('Gagal memuat daftar petugas dari server. Silakan muat ulang halaman.');
        }
      }
    );

    if (urlToken) {
      setMode('reset');
      setResetToken(urlToken);
      setResetTokenChecking(true);
      void validateResetToken(urlToken)
        .then((res) => {
          if (active) {
            setResetTokenValid(res.valid);
            if (!res.valid) {
              setError('Tautan atur ulang PIN tidak valid, sudah digunakan, atau telah kedaluwarsa.');
            }
          }
        })
        .catch(() => {
          if (active) {
            setResetTokenValid(false);
            setError('Gagal memverifikasi tautan atur ulang PIN.');
          }
        })
        .finally(() => {
          if (active) setResetTokenChecking(false);
        });
    }

    return () => {
      active = false;
    };
  }, []);

  const activeBranding = branding || DEFAULT_BRANDING;
  const palette = getThemePalette(activeBranding.warnaUtama);
  const selectedOfficer = petugasList?.find((p) => p.role === selectedRole) || null;
  const selectedPendingHandovers = selectedOfficer
    ? pendingHandoversByRole[selectedOfficer.role] || []
    : [];

  function switchMode(next: ScreenMode) {
    setMode(next);
    setError(null);
    setStatusMessage(null);
    setPin('');
    setConfirmPin('');
    if (next === 'select' && window.location.search) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  }

  function handleSelectCancel() {
    setSelectedRole(null);
    setPin('');
    setConfirmPin('');
    setShowPin(false);
    setError(null);
    setAcceptedReceipt(null);
  }

  async function handleCardClick(officer: PublicPetugasInfo) {
    if (loading || petugasList === null) return;
    setError(null);
    setStatusMessage(null);
    setAcceptedReceipt(null);

    const officerPending = pendingHandoversByRole[officer.role] || [];
    if (!requirePin && officerPending.length === 0) {
      setLoading(true);
      setSubmittingRole(officer.role);
      try {
        const res = await unlockPetugasRequest({ role: officer.role });
        onSuccess(res.user, res.settings);
      } catch (err) {
        setError((err as Error).message || 'Gagal membuka sesi petugas.');
      } finally {
        setLoading(false);
        setSubmittingRole(null);
      }
      return;
    }

    setSelectedRole(officer.role);
    setPin('');
    setConfirmPin('');
    setShowPin(false);
  }

  async function handleAcceptPendingHandovers() {
    if (!selectedOfficer || selectedPendingHandovers.length === 0) return;
    setError(null);
    setStatusMessage(null);

    if (requirePin) {
      if (!selectedOfficer.hasPin) {
        setError('Silakan buat PIN pribadi Anda terlebih dahulu pada formulir di bawah sebelum menerima serah terima.');
        return;
      }
      if (!pin.trim()) {
        setError('Masukkan PIN pribadi Anda di kolom PIN di bawah terlebih dahulu, lalu tekan "Terima".');
        const pinInput = document.getElementById('petugas-pin-input');
        pinInput?.focus();
        return;
      }
    }

    setAcceptingHandover(true);
    try {
      const res = await acceptPublicHandovers({
        role: selectedOfficer.role,
        pin: requirePin ? pin : undefined,
        handoverIds: selectedPendingHandovers.map((h) => h.id),
      });
      setPendingHandoversByRole(res.pendingHandoversByRole);
      setAcceptedReceipt({
        role: selectedOfficer.role,
        diterimaOleh: res.diterimaOleh,
        diterimaAt: res.diterimaAt,
        count: res.acceptedCount,
      });
    } catch (err) {
      setError((err as Error).message || 'Gagal menerima serah terima tugas.');
    } finally {
      setAcceptingHandover(false);
    }
  }

  async function handleOpenSelectedOpenMode() {
    if (!selectedOfficer || requirePin) return;
    setLoading(true);
    setSubmittingRole(selectedOfficer.role);
    setError(null);
    try {
      const res = await unlockPetugasRequest({ role: selectedOfficer.role });
      onSuccess(res.user, res.settings);
    } catch (err) {
      setError((err as Error).message || 'Gagal membuka sesi petugas.');
    } finally {
      setLoading(false);
      setSubmittingRole(null);
    }
  }

  async function handleUnlockWithPin(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedOfficer) return;
    setError(null);
    setStatusMessage(null);
    setLoading(true);
    setSubmittingRole(selectedOfficer.role);

    try {
      const res = await unlockPetugasRequest({
        role: selectedOfficer.role,
        pin,
      });
      setPin('');
      onSuccess(res.user, res.settings);
    } catch (err) {
      const msg = (err as Error).message || 'PIN petugas tidak sesuai.';
      setError(msg);
      // Jika admin baru mereset PIN petugas, sinkronkan ulang status petugas
      const latest = await fetchPublicPetugas().catch(() => null);
      if (latest) {
        setPetugasList(latest.petugas);
        setRequirePin(latest.requirePasswordLogin);
      }
    } finally {
      setLoading(false);
      setSubmittingRole(null);
    }
  }

  async function handleSetupFirstPin(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedOfficer) return;
    setError(null);
    setStatusMessage(null);

    if (pin.trim().length < 4) {
      setError('PIN petugas minimal 4 karakter.');
      return;
    }
    if (pin !== confirmPin) {
      setError('Konfirmasi PIN tidak cocok.');
      return;
    }

    setLoading(true);
    setSubmittingRole(selectedOfficer.role);
    try {
      const res = await setupPetugasPinRequest({
        role: selectedOfficer.role,
        pin,
        confirmPin,
      });
      setPin('');
      setConfirmPin('');
      onSuccess(res.user, res.settings);
    } catch (err) {
      setError((err as Error).message || 'Gagal menyimpan PIN petugas.');
      const latest = await fetchPublicPetugas().catch(() => null);
      if (latest) {
        setPetugasList(latest.petugas);
        setRequirePin(latest.requirePasswordLogin);
      }
    } finally {
      setLoading(false);
      setSubmittingRole(null);
    }
  }

  async function handleForgotSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setStatusMessage(null);
    setLoading(true);
    try {
      const res = await forgotPasswordRequest(
        recoveryEmail.trim(),
        selectedOfficer?.role || undefined
      );
      setStatusMessage(res.message);
      setRecoveryEmail('');
    } catch (err) {
      setError((err as Error).message || 'Gagal memproses permintaan pemulihan PIN.');
    } finally {
      setLoading(false);
    }
  }

  async function handleResetSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setStatusMessage(null);

    if (resetNewPin.trim().length < 4) {
      setError('PIN baru minimal 4 karakter.');
      return;
    }
    if (resetNewPin !== resetConfirmPin) {
      setError('Konfirmasi PIN baru tidak cocok.');
      return;
    }

    setLoading(true);
    try {
      const res = await submitPasswordReset({
        token: resetToken,
        newPassword: resetNewPin,
        confirmPassword: resetConfirmPin,
      });
      setResetNewPin('');
      setResetConfirmPin('');
      setResetToken('');
      setResetTokenValid(null);
      window.history.replaceState({}, '', window.location.pathname);

      const latest = await fetchPublicPetugas().catch(() => null);
      if (latest) {
        setPetugasList(latest.petugas);
        setRequirePin(latest.requirePasswordLogin);
      }
      setMode('select');
      setSelectedRole(null);
      setStatusMessage(res.message);
    } catch (err) {
      setError((err as Error).message || 'Gagal mengatur ulang PIN petugas.');
    } finally {
      setLoading(false);
    }
  }

  const headingText =
    mode === 'forgot'
      ? 'Lupa PIN Petugas'
      : mode === 'reset'
        ? 'Atur Ulang PIN Petugas'
        : 'Siapa yang bertugas?';

  const subtitleText =
    mode === 'forgot'
      ? `Masukkan email pemulihan yang terdaftar${
          selectedOfficer ? ` untuk mengatur ulang PIN ${selectedOfficer.namaLengkap}` : ''
        }.`
      : mode === 'reset'
        ? 'Buat PIN petugas baru (minimal 4 karakter).'
        : petugasList === null
          ? 'Memuat daftar petugas bendahara...'
          : requirePin
            ? 'Pilih kartu nama Anda, lalu masukkan PIN pribadi yang telah dibuat (atau buat PIN jika baru pertama kali).'
            : 'Mode akses terbuka aktif. Pilih nama petugas di bawah ini untuk langsung mencatat pembukuan atas nama Anda.';

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Panel Identitas Lembaga (di desktop kiri, di HP tampil di bawah kartu petugas) */}
      <div
        className={`order-2 lg:order-1 lg:w-[44%] bg-gradient-to-br ${palette.heroGradient} text-white p-7 sm:p-10 lg:p-12 flex flex-col justify-between border-t lg:border-t-0 lg:border-r border-white/10`}
      >
        <div>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3.5 min-w-0">
              <PesantrenCrest
                className="w-12 h-12 shrink-0"
                logoDataUrl={activeBranding.logoDataUrl}
                alt={activeBranding.namaPondok}
              />
              <div className="min-w-0">
                <p className="text-xs font-medium text-white/80 tracking-wide truncate">
                  {activeBranding.infoBendahara}
                </p>
                <p className="text-base font-semibold text-white truncate">
                  {activeBranding.namaPondok}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onToggleDark}
              aria-label={dark ? 'Aktifkan Mode Terang' : 'Aktifkan Mode Gelap'}
              className="hidden lg:inline-flex p-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors shrink-0"
            >
              {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>

          <div className="mt-6 lg:mt-12 max-w-lg space-y-4">
            <p className="text-sm font-medium text-amber-200 tracking-wide">
              {activeBranding.kalimatSambutan}
            </p>
            <h1 className="text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-white leading-tight [text-wrap:balance]">
              {activeBranding.judulHalamanAwal}
            </h1>
            <p className="text-sm lg:text-base text-white/85 leading-relaxed">
              {activeBranding.deskripsiAplikasi}
            </p>

            <blockquote className="p-4 rounded-xl bg-white/10 border border-white/15 text-sm text-white/95 italic leading-relaxed">
              &ldquo;{activeBranding.pesanMotivasi}&rdquo;
            </blockquote>
          </div>
        </div>

        <div className="mt-8 p-4 rounded-xl bg-white/10 border border-white/15 space-y-2.5">
          <div className="flex items-center gap-2 text-amber-200 text-xs font-semibold uppercase tracking-wide">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>Identitas Petugas &amp; PIN Pribadi</span>
          </div>
          <p className="text-xs text-white/85 leading-relaxed">
            Setiap catatan transaksi, verifikasi, pemeriksaan, dan jejak audit tercatat langsung
            atas nama petugas yang dipilih. Semua petugas memiliki akses kerja yang sama, kecuali menu Pengaturan.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-xs text-white/90">
            <div className="flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
              <span>PIN pribadi per petugas (min. 4 karakter)</span>
            </div>
            <div className="flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
              <span>Ganti petugas cepat &amp; kunci otomatis</span>
            </div>
          </div>
        </div>
      </div>

      {/* Panel Pemilihan Petugas & PIN */}
      <div className="order-1 lg:order-2 flex-1 flex items-center justify-center p-4 sm:p-8 lg:p-12">
        <div className="w-full max-w-2xl">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-8 shadow-sm">
            {/* Bar Identitas untuk Mobile/Tablet */}
            <div className="flex items-center justify-between gap-3 mb-5 pb-4 border-b border-slate-100 dark:border-slate-800 lg:hidden">
              <div className="flex items-center gap-3 min-w-0">
                <PesantrenCrest
                  className="w-10 h-10 shrink-0"
                  logoDataUrl={activeBranding.logoDataUrl}
                  alt={activeBranding.namaPondok}
                />
                <div className="min-w-0">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    Sistem Keuangan Bendahara
                  </p>
                  <p className={`text-sm font-semibold truncate ${palette.accentText}`}>
                    {activeBranding.namaPondok}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onToggleDark}
                aria-label={dark ? 'Aktifkan Mode Terang' : 'Aktifkan Mode Gelap'}
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
              >
                {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            </div>

            <div className="flex items-center gap-3">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${palette.accentSoftBg} ${palette.accentText}`}
              >
                {mode === 'forgot' ? (
                  <Mail className="w-5 h-5" />
                ) : mode === 'reset' ? (
                  <KeyRound className="w-5 h-5" />
                ) : (
                  <UserCheck className="w-5 h-5" />
                )}
              </div>
              <div className="min-w-0">
                <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100">
                  {headingText}
                </h2>
              </div>
            </div>

            <p className="mt-2 text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
              {subtitleText}
            </p>

            {error && (
              <div
                role="alert"
                className="mt-4 p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-sm text-rose-700 dark:text-rose-300"
              >
                {error}
              </div>
            )}

            {statusMessage && (
              <div
                role="status"
                className="mt-4 p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-sm text-emerald-800 dark:text-emerald-200"
              >
                {statusMessage}
              </div>
            )}

            {/* Mode Pemilihan Petugas */}
            {mode === 'select' && (
              <div className="mt-6 space-y-5">
                {petugasList === null ? (
                  <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                    Menghubungkan ke server pembukuan...
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {petugasList.map((officer, index) => {
                      const isSelected = selectedRole === officer.role;
                      const isSubmittingThis = submittingRole === officer.role && loading;
                      const pendingCount = (pendingHandoversByRole[officer.role] || []).length;
                      const isDutyToday = Boolean(
                        dutyToday?.roles?.includes(officer.role) || dutyToday?.role === officer.role
                      );

                      return (
                        <button
                          key={officer.role}
                          type="button"
                          disabled={loading}
                          onClick={() => void handleCardClick(officer)}
                          aria-pressed={isSelected}
                          className={`group h-full min-h-[144px] p-4 rounded-xl border text-left flex flex-col justify-between transition-all focus:outline-none focus:ring-2 focus:ring-emerald-600 disabled:opacity-60 ${
                            isSelected
                              ? `${palette.accentBorder} ${palette.accentSoftBg} ring-2 ring-emerald-500/40 dark:ring-emerald-400/40 shadow-sm`
                              : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 hover:bg-white dark:hover:bg-slate-800/70 hover:border-slate-300 dark:hover:border-slate-700'
                          }`}
                        >
                          <div className="w-full space-y-2.5">
                            <div className="flex items-center justify-between gap-1.5 flex-wrap">
                              <span
                                className={`w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold shrink-0 ${
                                  isSelected
                                    ? palette.primaryButton
                                    : `${palette.accentSoftBg} ${palette.accentText}`
                                }`}
                              >
                                {index + 1}
                              </span>
                              <div className="flex flex-wrap items-center gap-1 justify-end">
                                {isDutyToday && (
                                  <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300">
                                    Piket Hari Ini
                                  </span>
                                )}
                                {officer.isAdmin && (
                                  <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                                    Admin
                                  </span>
                                )}
                              </div>
                            </div>

                            <div>
                              <p className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug">
                                {officer.namaLengkap}
                              </p>
                              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                                {officer.jabatan}
                              </p>
                              {pendingCount > 0 && (
                                <p className="mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 text-[10px] font-semibold">
                                  <ClipboardList className="w-3 h-3" />
                                  {pendingCount} Serah Terima
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="mt-3 pt-2.5 border-t border-slate-200/70 dark:border-slate-800 w-full flex items-center justify-between gap-1.5 text-[11px]">
                            {isSubmittingThis ? (
                              <span className={`font-semibold ${palette.accentText}`}>
                                Membuka...
                              </span>
                            ) : !requirePin ? (
                              <>
                                <span className="font-medium text-emerald-700 dark:text-emerald-400">
                                  {pendingCount > 0 ? 'Lihat serah terima' : 'Ketuk untuk masuk'}
                                </span>
                                <LockOpen className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                              </>
                            ) : officer.hasPin ? (
                              <>
                                <span className="font-medium text-slate-700 dark:text-slate-300">
                                  PIN Aktif
                                </span>
                                <Lock className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                              </>
                            ) : (
                              <>
                                <span className="font-semibold text-amber-700 dark:text-amber-400">
                                  Belum Ada PIN
                                </span>
                                <KeyRound className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                              </>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Kotak Serah Terima dari Hari Sebelumnya */}
                {selectedOfficer &&
                  (selectedPendingHandovers.length > 0 ||
                    acceptedReceipt?.role === selectedOfficer.role) && (
                    <div
                      data-testid="previous-handover-box"
                      className="p-4 sm:p-5 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/25 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <ClipboardList className="w-4 h-4 text-amber-700 dark:text-amber-300 shrink-0" />
                          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                            Serah terima dari hari sebelumnya
                          </h3>
                        </div>
                        {selectedPendingHandovers.length > 0 && (
                          <button
                            type="button"
                            disabled={acceptingHandover}
                            onClick={() => void handleAcceptPendingHandovers()}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {acceptingHandover ? 'Mencatat...' : 'Terima'}
                          </button>
                        )}
                      </div>

                      {acceptedReceipt?.role === selectedOfficer.role &&
                        selectedPendingHandovers.length === 0 && (
                          <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-900 dark:text-emerald-200 space-y-1">
                            <p className="font-semibold flex items-center gap-1.5">
                              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                              Serah terima berhasil diterima ({acceptedReceipt.count} catatan)
                            </p>
                            <p>
                              Diterima oleh <strong>{acceptedReceipt.diterimaOleh}</strong> pada{' '}
                              <strong>{formatHandoverTimestamp(acceptedReceipt.diterimaAt)}</strong>.
                            </p>
                          </div>
                        )}

                      {selectedPendingHandovers.length > 0 && (
                        <div className="space-y-2.5">
                          {selectedPendingHandovers.map((h) => (
                            <div
                              key={h.id}
                              className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-900/70 space-y-2 text-xs"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-1.5">
                                <span className="font-semibold text-slate-800 dark:text-slate-200">
                                  Dari: {h.dariNama} ({formatTanggalId(h.tanggalAsal)})
                                </span>
                                {h.tipe === 'GESER_OTOMATIS' ? (
                                  <span className="px-2 py-0.5 rounded bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 text-[10px] font-semibold">
                                    Belum diserahkan · Geser Otomatis
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded bg-sky-100 dark:bg-sky-950 text-sky-700 dark:text-sky-300 text-[10px] font-semibold">
                                    Serah Terima Tugas
                                  </span>
                                )}
                              </div>
                              <ul className="space-y-1.5">
                                {h.items
                                  .filter((it) => it.aksi !== 'SELESAI')
                                  .map((it, idx) => (
                                    <li
                                      key={`${h.id}-${it.scheduleId}-${idx}`}
                                      className="pl-2.5 border-l-2 border-amber-400 dark:border-amber-600 space-y-0.5"
                                    >
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="font-mono text-[10px] text-slate-500">
                                          {it.kodeJadwal}
                                        </span>
                                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                                          {it.namaKegiatan}
                                        </span>
                                        {it.overdueDays > 3 && (
                                          <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-semibold inline-flex items-center gap-0.5">
                                            <AlertTriangle className="w-2.5 h-2.5" />
                                            &gt; 3 Hari ({it.overdueDays} hr)
                                          </span>
                                        )}
                                      </div>
                                      {it.catatan && (
                                        <p className="text-slate-600 dark:text-slate-300">
                                          Catatan: {it.catatan}
                                        </p>
                                      )}
                                    </li>
                                  ))}
                              </ul>
                              {h.catatanUmum && (
                                <p className="text-[11px] italic text-slate-500 dark:text-slate-400">
                                  Catatan umum: {h.catatanUmum}
                                </p>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      {!requirePin && (
                        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={handleSelectCancel}
                            className="px-3.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            Kembali
                          </button>
                          <button
                            type="button"
                            disabled={loading}
                            onClick={() => void handleOpenSelectedOpenMode()}
                            className={`px-4 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 ${palette.primaryButton}`}
                          >
                            <LockOpen className="w-3.5 h-3.5" />
                            {loading ? 'Membuka...' : `Masuk sebagai ${selectedOfficer.namaLengkap}`}
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                {/* Panel Inline Masukkan PIN (petugas sudah memiliki PIN) */}
                {requirePin && selectedOfficer && selectedOfficer.hasPin && (
                  <form
                    onSubmit={(e) => void handleUnlockWithPin(e)}
                    className="p-4 sm:p-5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                          Verifikasi PIN Petugas
                        </p>
                        <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                          {selectedOfficer.namaLengkap}
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => switchMode('forgot')}
                        className={`text-xs font-medium hover:underline shrink-0 ${palette.accentText}`}
                      >
                        Lupa PIN?
                      </button>
                    </div>

                    <div>
                      <label
                        htmlFor="petugas-pin-input"
                        className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        Masukkan PIN Pribadi Anda
                      </label>
                      <div className="relative">
                        <input
                          id="petugas-pin-input"
                          type={showPin ? 'text' : 'password'}
                          autoComplete="current-password"
                          autoFocus
                          required
                          value={pin}
                          onChange={(e) => setPin(e.target.value)}
                          placeholder="Masukkan PIN petugas"
                          className="w-full px-3.5 py-2.5 pr-10 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPin((v) => !v)}
                          aria-label={showPin ? 'Sembunyikan PIN' : 'Tampilkan PIN'}
                          className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
                        >
                          {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2.5">
                      <button
                        type="button"
                        onClick={handleSelectCancel}
                        className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        Batal
                      </button>
                      <button
                        type="submit"
                        disabled={loading}
                        className={`px-5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-50 ${palette.primaryButton}`}
                      >
                        <Lock className="w-3.5 h-3.5" />
                        {loading ? 'Memeriksa PIN...' : 'Masuk'}
                      </button>
                    </div>
                  </form>
                )}

                {/* Panel Inline Buat PIN Pertama Kali (petugas belum punya PIN) */}
                {requirePin && selectedOfficer && !selectedOfficer.hasPin && (
                  <form
                    onSubmit={(e) => void handleSetupFirstPin(e)}
                    className="p-4 sm:p-5 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/70 space-y-4"
                  >
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-300">
                        Buat PIN Pertama Kali
                      </p>
                      <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                        {selectedOfficer.namaLengkap}
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                        Petugas ini belum memiliki PIN. Silakan buat PIN pribadi (minimal 4 karakter) yang akan digunakan setiap kali Anda bertugas.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label
                          htmlFor="setup-pin-input"
                          className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                        >
                          PIN Baru (min. 4 karakter)
                        </label>
                        <div className="relative">
                          <input
                            id="setup-pin-input"
                            type={showPin ? 'text' : 'password'}
                            autoComplete="new-password"
                            autoFocus
                            required
                            minLength={4}
                            value={pin}
                            onChange={(e) => setPin(e.target.value)}
                            placeholder="Buat PIN pribadi"
                            className="w-full px-3.5 py-2.5 pr-10 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPin((v) => !v)}
                            aria-label={showPin ? 'Sembunyikan PIN' : 'Tampilkan PIN'}
                            className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
                          >
                            {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="setup-confirm-pin-input"
                          className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                        >
                          Konfirmasi PIN
                        </label>
                        <input
                          id="setup-confirm-pin-input"
                          type={showPin ? 'text' : 'password'}
                          autoComplete="new-password"
                          required
                          minLength={4}
                          value={confirmPin}
                          onChange={(e) => setConfirmPin(e.target.value)}
                          placeholder="Ulangi PIN"
                          className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2.5">
                      <button
                        type="button"
                        onClick={handleSelectCancel}
                        className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        Batal
                      </button>
                      <button
                        type="submit"
                        disabled={loading}
                        className={`px-5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-50 ${palette.primaryButton}`}
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        {loading ? 'Menyimpan PIN...' : 'Simpan PIN & Masuk'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}

            {/* Mode Lupa PIN */}
            {mode === 'forgot' && (
              <form onSubmit={(e) => void handleForgotSubmit(e)} className="mt-6 space-y-4">
                <div>
                  <label
                    htmlFor="forgot-recovery-email"
                    className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Email Pemulihan Pondok / Petugas
                  </label>
                  <input
                    id="forgot-recovery-email"
                    type="email"
                    required
                    value={recoveryEmail}
                    onChange={(e) => setRecoveryEmail(e.target.value)}
                    placeholder="Contoh: bendaharapondok@gmail.com"
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className={`w-full py-2.5 px-4 rounded-lg text-sm font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-50 ${palette.primaryButton}`}
                >
                  <Mail className="w-4 h-4" />
                  {loading ? 'Mengirim Permintaan...' : 'Kirim Tautan Reset PIN'}
                </button>

                <button
                  type="button"
                  onClick={() => switchMode('select')}
                  className="w-full py-2 px-4 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Kembali ke Pilihan Petugas
                </button>
              </form>
            )}

            {/* Mode Reset PIN via Token */}
            {mode === 'reset' && (
              <div className="mt-6 space-y-4">
                {resetTokenChecking ? (
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    Memeriksa keabsahan tautan atur ulang PIN...
                  </p>
                ) : resetTokenValid ? (
                  <form onSubmit={(e) => void handleResetSubmit(e)} className="space-y-4">
                    <div>
                      <label
                        htmlFor="reset-new-pin"
                        className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        PIN Baru (min. 4 karakter)
                      </label>
                      <div className="relative">
                        <input
                          id="reset-new-pin"
                          type={showResetPin ? 'text' : 'password'}
                          autoComplete="new-password"
                          required
                          minLength={4}
                          value={resetNewPin}
                          onChange={(e) => setResetNewPin(e.target.value)}
                          placeholder="Masukkan PIN baru"
                          className="w-full px-3.5 py-2.5 pr-10 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                        />
                        <button
                          type="button"
                          onClick={() => setShowResetPin((v) => !v)}
                          aria-label={showResetPin ? 'Sembunyikan PIN baru' : 'Tampilkan PIN baru'}
                          className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
                        >
                          {showResetPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="reset-confirm-pin"
                        className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        Konfirmasi PIN Baru
                      </label>
                      <input
                        id="reset-confirm-pin"
                        type={showResetPin ? 'text' : 'password'}
                        autoComplete="new-password"
                        required
                        minLength={4}
                        value={resetConfirmPin}
                        onChange={(e) => setResetConfirmPin(e.target.value)}
                        placeholder="Ulangi PIN baru"
                        className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={loading}
                      className={`w-full py-2.5 px-4 rounded-lg text-sm font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-50 ${palette.primaryButton}`}
                    >
                      <KeyRound className="w-4 h-4" />
                      {loading ? 'Menyimpan PIN...' : 'Simpan PIN Baru'}
                    </button>
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => switchMode('forgot')}
                    className={`w-full py-2.5 px-4 rounded-lg text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${palette.primaryButton}`}
                  >
                    <Mail className="w-4 h-4" />
                    Minta Tautan Reset Baru
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => switchMode('select')}
                  className="w-full py-2 px-4 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Kembali ke Pilihan Petugas
                </button>
              </div>
            )}

            <div className="mt-6 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 flex items-start gap-2.5 leading-relaxed">
              <ShieldCheck className={`w-4 h-4 shrink-0 mt-0.5 ${palette.accentText}`} />
              <span>
                {requirePin
                  ? 'Keamanan Petugas: Jika lupa PIN, hubungi Admin Utama (Petugas 3) untuk mereset PIN Anda melalui menu Pengaturan & Panduan.'
                  : 'Mode Akses Terbuka: Pemilihan petugas tidak meminta PIN dan dapat diaktifkan kembali kapan saja oleh Admin di Pengaturan & Panduan.'}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
