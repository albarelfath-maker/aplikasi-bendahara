import type { ThemeColorPreset } from '../shared/types';

export interface ThemePalette {
  label: string;
  swatchClass: string;
  brandIconBg: string;
  navActive: string;
  heroGradient: string;
  primaryButton: string;
  accentText: string;
  accentBorder: string;
  accentSoftBg: string;
  pdfRgb: [number, number, number];
  excelArgb: string;
}

export const THEME_PALETTES: Record<ThemeColorPreset, ThemePalette> = {
  emerald: {
    label: 'Zamrud Pesantren (Emerald)',
    swatchClass: 'bg-emerald-700',
    brandIconBg: 'bg-emerald-700',
    navActive: 'bg-emerald-700 text-white shadow-xs',
    heroGradient: 'from-emerald-950 via-emerald-900 to-teal-900',
    primaryButton: 'bg-emerald-700 hover:bg-emerald-800 text-white',
    accentText: 'text-emerald-700 dark:text-emerald-400',
    accentBorder: 'border-emerald-200 dark:border-emerald-800',
    accentSoftBg: 'bg-emerald-50/80 dark:bg-emerald-950/40',
    pdfRgb: [4, 120, 87],
    excelArgb: 'FF047857',
  },
  teal: {
    label: 'Toska Klasik (Teal)',
    swatchClass: 'bg-teal-700',
    brandIconBg: 'bg-teal-700',
    navActive: 'bg-teal-700 text-white shadow-xs',
    heroGradient: 'from-teal-950 via-teal-900 to-emerald-900',
    primaryButton: 'bg-teal-700 hover:bg-teal-800 text-white',
    accentText: 'text-teal-700 dark:text-teal-400',
    accentBorder: 'border-teal-200 dark:border-teal-800',
    accentSoftBg: 'bg-teal-50/80 dark:bg-teal-950/40',
    pdfRgb: [15, 118, 110],
    excelArgb: 'FF0F766E',
  },
  sky: {
    label: 'Biru Amanah (Sky)',
    swatchClass: 'bg-sky-700',
    brandIconBg: 'bg-sky-700',
    navActive: 'bg-sky-700 text-white shadow-xs',
    heroGradient: 'from-slate-950 via-sky-950 to-sky-900',
    primaryButton: 'bg-sky-700 hover:bg-sky-800 text-white',
    accentText: 'text-sky-700 dark:text-sky-400',
    accentBorder: 'border-sky-200 dark:border-sky-800',
    accentSoftBg: 'bg-sky-50/80 dark:bg-sky-950/40',
    pdfRgb: [3, 105, 161],
    excelArgb: 'FF0369A1',
  },
  indigo: {
    label: 'Nila Resmi (Indigo)',
    swatchClass: 'bg-indigo-700',
    brandIconBg: 'bg-indigo-700',
    navActive: 'bg-indigo-700 text-white shadow-xs',
    heroGradient: 'from-slate-950 via-indigo-950 to-indigo-900',
    primaryButton: 'bg-indigo-700 hover:bg-indigo-800 text-white',
    accentText: 'text-indigo-700 dark:text-indigo-400',
    accentBorder: 'border-indigo-200 dark:border-indigo-800',
    accentSoftBg: 'bg-indigo-50/80 dark:bg-indigo-950/40',
    pdfRgb: [67, 56, 202],
    excelArgb: 'FF4338CA',
  },
  amber: {
    label: 'Kuning Emas (Amber)',
    swatchClass: 'bg-amber-700',
    brandIconBg: 'bg-amber-700',
    navActive: 'bg-amber-700 text-white shadow-xs',
    heroGradient: 'from-stone-950 via-amber-950 to-amber-900',
    primaryButton: 'bg-amber-700 hover:bg-amber-800 text-white',
    accentText: 'text-amber-700 dark:text-amber-400',
    accentBorder: 'border-amber-200 dark:border-amber-800',
    accentSoftBg: 'bg-amber-50/80 dark:bg-amber-950/40',
    pdfRgb: [180, 83, 9],
    excelArgb: 'FFB45309',
  },
};

export function getThemePalette(preset?: ThemeColorPreset): ThemePalette {
  return THEME_PALETTES[preset && THEME_PALETTES[preset] ? preset : 'emerald'];
}
