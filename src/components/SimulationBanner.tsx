import React from 'react';
import { FlaskConical, RotateCcw, Sparkles } from 'lucide-react';

interface SimulationBannerProps {
  active: boolean;
  onToggle: () => void;
  onFillSample?: () => void;
  fillLabel?: string;
  moduleName: string;
  description?: string;
}

export const SimulationBanner: React.FC<SimulationBannerProps> = ({
  active,
  onToggle,
  onFillSample,
  fillLabel = 'Isi Contoh Simulasi di Form',
  moduleName,
  description,
}) => {
  return (
    <div
      className={`rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 no-print transition-colors ${
        active
          ? 'bg-indigo-50 dark:bg-indigo-950/40 border-indigo-300 dark:border-indigo-700'
          : 'bg-slate-50/90 dark:bg-slate-900/70 border-slate-200 dark:border-slate-800'
      }`}
    >
      <div className="flex items-start sm:items-center gap-2.5 min-w-0">
        <div
          className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
            active
              ? 'bg-indigo-600 text-white'
              : 'bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
          }`}
        >
          <FlaskConical className="w-3.5 h-3.5" />
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
              {active ? `Mode Simulasi Aktif — ${moduleName}` : `Simulasi Fitur ${moduleName}`}
            </span>
            {active && (
              <span className="px-1.5 py-0.5 rounded bg-indigo-600 text-white text-[10px] font-semibold">
                Pratinjau Aman (Data Asli Tidak Berubah)
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {description ||
              (active
                ? 'Menampilkan data simulasi interaktif untuk latihan & pengujian alur kerja bendahara tanpa mengubah database.'
                : 'Aktifkan mode simulasi untuk melihat contoh alur kerja & perhitungan pada modul ini tanpa menyentuh pembukuan asli.')}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        {onFillSample && (
          <button
            type="button"
            onClick={onFillSample}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-xs font-medium"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {fillLabel}
          </button>
        )}
        <button
          type="button"
          onClick={onToggle}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
            active
              ? 'bg-indigo-600 hover:bg-indigo-700 text-white'
              : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
          }`}
        >
          {active ? (
            <>
              <RotateCcw className="w-3.5 h-3.5" />
              Kembali ke Data Asli
            </>
          ) : (
            <>
              <FlaskConical className="w-3.5 h-3.5" />
              Aktifkan Simulasi
            </>
          )}
        </button>
      </div>
    </div>
  );
};
