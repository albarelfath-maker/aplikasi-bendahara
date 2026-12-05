import React from 'react';
import { formatRibuanInput, parseRibuanInput } from '../shared/accounting';

interface RupiahInputProps {
  id: string;
  value: string;
  onChange: (rawDigits: string) => void;
  placeholder?: string;
  required?: boolean;
  allowNegative?: boolean;
  disabled?: boolean;
  className?: string;
}

/**
 * Input nominal uang dengan pemisah ribuan Indonesia (1.000.000).
 * Nilai yang dikirim ke parent via `onChange` tetap string angka bersih (misal "1000000")
 * agar perhitungan akuntansi dan payload API tetap konsisten.
 */
export function RupiahInput({
  id,
  value,
  onChange,
  placeholder = 'Contoh: 500.000',
  required = false,
  allowNegative = false,
  disabled = false,
  className = '',
}: RupiahInputProps) {
  const displayValue = formatRibuanInput(value, allowNegative);

  return (
    <div className="relative flex items-center">
      <span className="pointer-events-none absolute left-3 text-xs font-semibold text-slate-500 dark:text-slate-400 select-none">
        Rp
      </span>
      <input
        id={id}
        type="text"
        inputMode={allowNegative ? 'text' : 'numeric'}
        autoComplete="off"
        required={required}
        disabled={disabled}
        value={displayValue}
        placeholder={placeholder}
        onChange={(e) => {
          const parsed = parseRibuanInput(e.target.value, allowNegative);
          onChange(parsed);
        }}
        className={`w-full pl-9 pr-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600 disabled:opacity-60 ${className}`}
      />
    </div>
  );
}
