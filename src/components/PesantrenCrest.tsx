import React from 'react';
import { AlertTriangle, CheckCircle2, Clock, Info, XCircle } from 'lucide-react';
import { formatTanggalId } from '../shared/accounting';
import type { AppSettings, ArrearsStatus, VerificationStatus } from '../shared/types';

export function PesantrenCrest({
  className = 'w-10 h-10',
  logoDataUrl,
  alt = 'Logo Pondok Pesantren',
}: {
  className?: string;
  logoDataUrl?: string | null;
  alt?: string;
}) {
  if (logoDataUrl) {
    return (
      <div
        className={`${className} rounded-xl overflow-hidden bg-white dark:bg-slate-800 border border-emerald-200/80 dark:border-emerald-700/70 flex items-center justify-center shrink-0 shadow-xs`}
      >
        <img
          src={logoDataUrl}
          alt={alt}
          className="w-full h-full object-contain p-0.5"
        />
      </div>
    );
  }

  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect x="4" y="4" width="56" height="56" rx="14" className="fill-emerald-800 dark:fill-emerald-700" />
      <rect
        x="16"
        y="16"
        width="32"
        height="32"
        rx="2"
        className="stroke-amber-300/80"
        strokeWidth="1.5"
      />
      <rect
        x="16"
        y="16"
        width="32"
        height="32"
        rx="2"
        transform="rotate(45 32 32)"
        className="stroke-amber-300/80"
        strokeWidth="1.5"
      />
      <path
        d="M22 25.5C25.5 24 29 24.5 32 26.8C35 24.5 38.5 24 42 25.5V39.5C38.5 38 35 38.5 32 40.8C29 38.5 25.5 38 22 39.5V25.5Z"
        className="fill-white/95 stroke-emerald-950"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <line x1="32" y1="26.8" x2="32" y2="40.8" className="stroke-emerald-800" strokeWidth="1.2" />
    </svg>
  );
}

export function NotificationBanner({
  tone = 'info',
  title,
  message,
  action,
}: {
  tone?: 'success' | 'warning' | 'danger' | 'info';
  title?: string;
  message: React.ReactNode;
  action?: React.ReactNode;
}) {
  const styles =
    tone === 'success'
      ? 'bg-emerald-50/90 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/80 text-emerald-950 dark:text-emerald-100'
      : tone === 'warning'
        ? 'bg-amber-50/90 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800/80 text-amber-950 dark:text-amber-100'
        : tone === 'danger'
          ? 'bg-rose-50/90 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800/80 text-rose-950 dark:text-rose-100'
          : 'bg-sky-50/90 dark:bg-sky-950/50 border-sky-200 dark:border-sky-800/80 text-sky-950 dark:text-sky-100';

  const Icon =
    tone === 'success'
      ? CheckCircle2
      : tone === 'warning'
        ? AlertTriangle
        : tone === 'danger'
          ? XCircle
          : Info;

  const iconTone =
    tone === 'success'
      ? 'text-emerald-700 dark:text-emerald-400'
      : tone === 'warning'
        ? 'text-amber-700 dark:text-amber-400'
        : tone === 'danger'
          ? 'text-rose-700 dark:text-rose-400'
          : 'text-sky-700 dark:text-sky-400';

  return (
    <div
      role={tone === 'danger' || tone === 'warning' ? 'alert' : 'status'}
      className={`p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${styles}`}
    >
      <div className="flex items-start gap-3">
        <Icon className={`w-5 h-5 shrink-0 mt-0.5 ${iconTone}`} />
        <div className="text-xs sm:text-sm leading-relaxed">
          {title && <p className="font-semibold mb-0.5">{title}</p>}
          <div>{message}</div>
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function VerificationStatusLabel({ status }: { status: VerificationStatus }) {
  if (status === 'TERVERIFIKASI') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        Terverifikasi
      </span>
    );
  }
  if (status === 'DITOLAK') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-700 dark:text-rose-400 whitespace-nowrap">
        <XCircle className="w-3.5 h-3.5 shrink-0" />
        Ditolak
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap">
      <Clock className="w-3.5 h-3.5 shrink-0" />
      Menunggu Verifikasi
    </span>
  );
}

export function ArrearsStatusLabel({ status }: { status: ArrearsStatus }) {
  if (status === 'LUNAS') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        Lunas
      </span>
    );
  }
  if (status === 'MENUNGGAK_SEBAGIAN') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap">
        <Clock className="w-3.5 h-3.5 shrink-0" />
        Menunggak Sebagian
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-700 dark:text-rose-400 whitespace-nowrap">
      <XCircle className="w-3.5 h-3.5 shrink-0" />
      Belum Lunas
    </span>
  );
}

export function PrintLetterhead({
  settings,
  judul,
  periodeLabel,
}: {
  settings: AppSettings;
  judul: string;
  periodeLabel?: string;
}) {
  return (
    <div className="hidden print:block border-b-2 border-slate-800 pb-3 mb-4">
      <div className="flex items-center gap-3">
        <PesantrenCrest className="w-12 h-12" logoDataUrl={settings.logoDataUrl} />
        <div className="flex-1 text-center pr-12">
          <p className="text-base font-bold uppercase tracking-wide text-slate-900">
            {settings.namaPondok}
          </p>
          <p className="text-xs text-slate-600">{settings.alamatPondok}</p>
        </div>
      </div>
      <div className="mt-2.5 pt-2 border-t border-slate-300 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700">
        <span className="font-bold text-slate-900">{judul}</span>
        <span>
          {periodeLabel ? `Periode: ${periodeLabel} · ` : ''}
          Dicetak: {formatTanggalId(new Date().toISOString().slice(0, 10))}
        </span>
      </div>
    </div>
  );
}
