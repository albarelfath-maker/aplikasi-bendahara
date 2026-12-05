import React, { useState } from 'react';
import { PieChart, Scale } from 'lucide-react';
import { BULAN_INDONESIA, formatRupiah } from '../shared/accounting';

interface MonthlySeriesItem {
  monthIndex: number; // 0..11
  label: string;
  penerimaan: number;
  pengeluaran: number;
  saldoAkhir: number;
}

function formatAxisCompact(val: number): string {
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 1_000_000_000) return `${sign}${(abs / 1_000_000_000).toFixed(1).replace('.0', '')}M`;
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1).replace('.0', '')}jt`;
  if (abs >= 1_000) return `${sign}${Math.round(abs / 1_000)}rb`;
  return `${sign}${abs}`;
}

export function MonthlyCashflowChart({ data }: { data: MonthlySeriesItem[] }) {
  const [hovered, setHovered] = useState<number | null>(null);
  const maxVal = Math.max(1, ...data.flatMap((d) => [d.penerimaan, d.pengeluaran]));
  const hasAnyData = data.some((d) => d.penerimaan > 0 || d.pengeluaran > 0);

  if (!hasAnyData) {
    return (
      <div className="h-52 flex items-center justify-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
        Belum ada transaksi terverifikasi pada tahun terpilih.
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
        <div className="flex items-center gap-3.5">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 dark:bg-emerald-500 inline-block" />
            Penerimaan
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-rose-500 dark:bg-rose-400 inline-block" />
            Pengeluaran
          </span>
        </div>
        {hovered !== null && data[hovered] ? (
          <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono tabular-nums text-slate-800 dark:text-slate-100">
            {BULAN_INDONESIA[hovered]}: +{formatRupiah(data[hovered].penerimaan)} | -{formatRupiah(data[hovered].pengeluaran)}
          </span>
        ) : (
          <span className="text-[11px] text-slate-400">Arahkan kursor ke batang untuk rincian</span>
        )}
      </div>

      <div className="w-full overflow-x-auto">
        <svg viewBox="0 0 640 205" className="w-full h-50 min-w-[440px]" role="img" aria-label="Grafik penerimaan dan pengeluaran per bulan">
          {[0.25, 0.5, 0.75, 1].map((ratio) => {
            const y = 170 - ratio * 140;
            return (
              <g key={ratio}>
                <line
                  x1="48"
                  x2="628"
                  y1={y}
                  y2={y}
                  className="stroke-slate-200/80 dark:stroke-slate-800"
                  strokeDasharray="3 3"
                />
                <text
                  x="43"
                  y={y + 3}
                  textAnchor="end"
                  className="fill-slate-400 dark:fill-slate-500 text-[9px] font-mono"
                >
                  {formatAxisCompact(Math.round(maxVal * ratio))}
                </text>
              </g>
            );
          })}
          <line x1="48" x2="628" y1="170" y2="170" className="stroke-slate-300 dark:stroke-slate-700" />

          {data.map((d, i) => {
            const groupX = 56 + i * 47.5;
            const recH = Math.max(d.penerimaan > 0 ? 3 : 0, (d.penerimaan / maxVal) * 140);
            const expH = Math.max(d.pengeluaran > 0 ? 3 : 0, (d.pengeluaran / maxVal) * 140);
            return (
              <g
                key={d.label}
                onMouseEnter={() => setHovered(i)}
                onMouseLeave={() => setHovered(null)}
                className="cursor-pointer"
              >
                <rect
                  x={groupX - 4}
                  y="18"
                  width="38"
                  height="160"
                  rx="4"
                  className={hovered === i ? 'fill-slate-100/90 dark:fill-slate-800/60' : 'fill-transparent'}
                />
                <rect
                  x={groupX + 2}
                  y={170 - recH}
                  width="12"
                  height={recH}
                  rx="2.5"
                  className="fill-emerald-600 dark:fill-emerald-500"
                />
                <rect
                  x={groupX + 16}
                  y={170 - expH}
                  width="12"
                  height={expH}
                  rx="2.5"
                  className="fill-rose-500 dark:fill-rose-400"
                />
                <text
                  x={groupX + 14}
                  y="188"
                  textAnchor="middle"
                  className={`text-[10px] ${
                    hovered === i
                      ? 'fill-slate-900 dark:fill-slate-100 font-semibold'
                      : 'fill-slate-500 dark:fill-slate-400'
                  }`}
                >
                  {d.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

export function BalanceTrendChart({ data }: { data: MonthlySeriesItem[] }) {
  const [hovered, setHovered] = useState<number | null>(null);
  const values = data.map((d) => d.saldoAkhir);
  const hasAny = values.some((v) => v !== 0);
  const minV = Math.min(0, ...values);
  const maxV = Math.max(1, ...values);
  const span = Math.max(1, maxV - minV);

  if (!hasAny) {
    return (
      <div className="h-52 flex items-center justify-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
        Grafik perkembangan saldo akan tampil setelah ada transaksi terverifikasi.
      </div>
    );
  }

  const points = data.map((d, i) => {
    const x = 58 + i * 48;
    const y = 166 - ((d.saldoAkhir - minV) / span) * 134;
    return { x, y, ...d };
  });

  const linePath = points.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
  const areaPath = `${linePath} L ${points[points.length - 1].x} 166 L ${points[0].x} 166 Z`;

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
        <span>Akumulasi Saldo Akhir Kas + Bank</span>
        {hovered !== null && points[hovered] ? (
          <span className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 font-mono tabular-nums text-emerald-700 dark:text-emerald-300 font-semibold">
            {BULAN_INDONESIA[hovered]}: {formatRupiah(points[hovered].saldoAkhir)}
          </span>
        ) : (
          <span className="font-mono text-slate-600 dark:text-slate-300">
            Akhir: {formatRupiah(points[points.length - 1].saldoAkhir)}
          </span>
        )}
      </div>
      <div className="w-full overflow-x-auto">
        <svg viewBox="0 0 610 205" className="w-full h-50 min-w-[400px]" role="img" aria-label="Grafik perkembangan saldo">
          <defs>
            <linearGradient id="saldoAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0f766e" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#0f766e" stopOpacity="0.02" />
            </linearGradient>
          </defs>
          {[0.25, 0.5, 0.75, 1].map((ratio) => {
            const y = 166 - ratio * 134;
            const tickVal = Math.round(minV + span * ratio);
            return (
              <g key={ratio}>
                <line
                  x1="50"
                  x2="596"
                  y1={y}
                  y2={y}
                  className="stroke-slate-200/80 dark:stroke-slate-800"
                  strokeDasharray="3 3"
                />
                <text
                  x="45"
                  y={y + 3}
                  textAnchor="end"
                  className="fill-slate-400 dark:fill-slate-500 text-[9px] font-mono"
                >
                  {formatAxisCompact(tickVal)}
                </text>
              </g>
            );
          })}
          <line x1="50" x2="596" y1="166" y2="166" className="stroke-slate-300 dark:stroke-slate-700" />
          <path d={areaPath} fill="url(#saldoAreaGrad)" />
          <path d={linePath} fill="none" stroke="#0f766e" strokeWidth="2.5" strokeLinejoin="round" />
          {points.map((p, i) => (
            <g
              key={p.label}
              onMouseEnter={() => setHovered(i)}
              onMouseLeave={() => setHovered(null)}
              className="cursor-pointer"
            >
              <circle
                cx={p.x}
                cy={p.y}
                r={hovered === i ? 5.5 : 3.5}
                className="fill-emerald-700 dark:fill-emerald-400 stroke-white dark:stroke-slate-900"
                strokeWidth="1.5"
              />
              <text
                x={p.x}
                y="186"
                textAnchor="middle"
                className={`text-[10px] ${
                  hovered === i
                    ? 'fill-slate-900 dark:fill-slate-100 font-semibold'
                    : 'fill-slate-500 dark:fill-slate-400'
                }`}
              >
                {p.label}
              </text>
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
}

const DONUT_PALETTE = [
  { stroke: 'stroke-emerald-600 dark:stroke-emerald-500', bg: 'bg-emerald-600 dark:bg-emerald-500' },
  { stroke: 'stroke-sky-600 dark:stroke-sky-500', bg: 'bg-sky-600 dark:bg-sky-500' },
  { stroke: 'stroke-amber-500 dark:stroke-amber-400', bg: 'bg-amber-500 dark:bg-amber-400' },
  { stroke: 'stroke-teal-600 dark:stroke-teal-400', bg: 'bg-teal-600 dark:bg-teal-400' },
  { stroke: 'stroke-indigo-600 dark:stroke-indigo-400', bg: 'bg-indigo-600 dark:bg-indigo-400' },
  { stroke: 'stroke-rose-500 dark:stroke-rose-400', bg: 'bg-rose-500 dark:bg-rose-400' },
  { stroke: 'stroke-slate-500 dark:stroke-slate-400', bg: 'bg-slate-500 dark:bg-slate-400' },
];

export function InfakBreakdownChart({
  items,
}: {
  items: Array<{ jenis: string; total: number; count: number }>;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const grandTotal = items.reduce((sum, i) => sum + i.total, 0);

  if (items.length === 0 || grandTotal === 0) {
    return (
      <div className="h-44 flex items-center justify-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
        Belum ada penerimaan terverifikasi pada periode ini.
      </div>
    );
  }

  const radius = 48;
  const circumference = 2 * Math.PI * radius;
  let cumulativeRatio = 0;

  const slices = items.map((item, idx) => {
    const ratio = item.total / grandTotal;
    const dash = ratio * circumference;
    const offset = -cumulativeRatio * circumference;
    cumulativeRatio += ratio;
    const pct = Math.round(ratio * 100);
    const color = DONUT_PALETTE[idx % DONUT_PALETTE.length];
    return { ...item, dash, offset, pct, color, idx };
  });

  const activeSlice = hoveredIdx !== null ? slices[hoveredIdx] : null;

  return (
    <div className="flex flex-col items-center gap-3.5">
      <div className="relative w-32 h-32 shrink-0">
        <svg
          viewBox="0 0 140 140"
          className="w-full h-full -rotate-90"
          role="img"
          aria-label="Grafik donat komposisi jenis penerimaan"
        >
          <circle
            cx="70"
            cy="70"
            r={radius}
            fill="none"
            strokeWidth="17"
            className="stroke-slate-100 dark:stroke-slate-800"
          />
          {slices.map((s) => (
            <circle
              key={s.jenis}
              cx="70"
              cy="70"
              r={radius}
              fill="none"
              strokeWidth={hoveredIdx === s.idx ? 20 : 17}
              strokeDasharray={`${s.dash} ${circumference}`}
              strokeDashoffset={s.offset}
              className={`${s.color.stroke} transition-all duration-150 cursor-pointer`}
              onMouseEnter={() => setHoveredIdx(s.idx)}
              onMouseLeave={() => setHoveredIdx(null)}
            />
          ))}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-2 pointer-events-none">
          <span className="text-[10px] text-slate-500 dark:text-slate-400 truncate max-w-[76px]">
            {activeSlice ? activeSlice.jenis : 'Total Masuk'}
          </span>
          <span className="text-[11px] font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {formatRupiah(activeSlice ? activeSlice.total : grandTotal)}
          </span>
          {activeSlice && (
            <span className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
              {activeSlice.pct}%
            </span>
          )}
        </div>
      </div>

      <div className="w-full space-y-1.5 max-h-36 overflow-y-auto pr-0.5">
        {slices.map((s) => (
          <div
            key={s.jenis}
            onMouseEnter={() => setHoveredIdx(s.idx)}
            onMouseLeave={() => setHoveredIdx(null)}
            className={`px-2 py-1 rounded-md cursor-pointer transition-colors ${
              hoveredIdx === s.idx ? 'bg-slate-100 dark:bg-slate-800/80' : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1.5 min-w-0 text-slate-700 dark:text-slate-200">
                <span className={`w-2 h-2 rounded-xs shrink-0 ${s.color.bg}`} />
                <span className="truncate font-medium">{s.jenis}</span>
              </span>
              <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100 shrink-0">
                {formatRupiah(s.total)} ({s.pct}%)
              </span>
            </div>
            <div className="mt-1 h-1 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div className={`h-full rounded-full ${s.color.bg}`} style={{ width: `${Math.max(4, s.pct)}%` }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function MethodSplitChart({
  tunai,
  transfer,
}: {
  tunai: number;
  transfer: number;
}) {
  const total = tunai + transfer;
  if (total === 0) {
    return (
      <div className="h-44 flex items-center justify-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
        Belum ada pemasukan tunai atau transfer terverifikasi.
      </div>
    );
  }

  const tunaiPct = Math.round((tunai / total) * 100);
  const transferPct = 100 - tunaiPct;
  const radius = 48;
  const circumference = 2 * Math.PI * radius;
  const tunaiDash = (tunai / total) * circumference;

  return (
    <div className="flex flex-col items-center gap-3.5">
      <div className="relative w-32 h-32 shrink-0">
        <svg viewBox="0 0 140 140" className="w-full h-full -rotate-90" role="img" aria-label="Perbandingan pemasukan tunai dan transfer">
          <circle
            cx="70"
            cy="70"
            r={radius}
            fill="none"
            strokeWidth="16"
            className="stroke-sky-600 dark:stroke-sky-500"
          />
          <circle
            cx="70"
            cy="70"
            r={radius}
            fill="none"
            strokeWidth="16"
            strokeDasharray={`${tunaiDash} ${circumference}`}
            className="stroke-emerald-600 dark:stroke-emerald-500"
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-2">
          <span className="text-[10px] text-slate-500 dark:text-slate-400">Total Masuk</span>
          <span className="text-[11px] font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {formatRupiah(total)}
          </span>
        </div>
      </div>

      <div className="w-full space-y-2">
        <div className="px-2 py-1">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-200 font-medium">
              <span className="w-2 h-2 rounded-xs bg-emerald-600 dark:bg-emerald-500 shrink-0" />
              Tunai ({tunaiPct}%)
            </span>
            <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 shrink-0">
              {formatRupiah(tunai)}
            </span>
          </div>
          <div className="mt-1 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div className="h-full rounded-full bg-emerald-600" style={{ width: `${tunaiPct}%` }} />
          </div>
        </div>

        <div className="px-2 py-1">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-200 font-medium">
              <span className="w-2 h-2 rounded-xs bg-sky-600 dark:bg-sky-500 shrink-0" />
              Transfer ({transferPct}%)
            </span>
            <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 shrink-0">
              {formatRupiah(transfer)}
            </span>
          </div>
          <div className="mt-1 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div className="h-full rounded-full bg-sky-600" style={{ width: `${transferPct}%` }} />
          </div>
        </div>
      </div>
    </div>
  );
}

export function ArrearsTrendChart({
  data,
}: {
  data: Array<{ label: string; sisa: number; dibayar: number }>;
}) {
  const hasAny = data.some((d) => d.sisa > 0 || d.dibayar > 0);
  if (!hasAny) {
    return (
      <div className="h-44 flex items-center justify-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
        Tidak ada catatan tunggakan pada tahun terpilih.
      </div>
    );
  }

  const maxVal = Math.max(1, ...data.map((d) => d.sisa + d.dibayar));

  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs bg-amber-500 inline-block" />
          Sisa Tunggakan
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" />
          Sudah Terbayar
        </span>
      </div>
      <div className="w-full overflow-x-auto">
        <svg viewBox="0 0 600 175" className="w-full h-44 min-w-[360px]" role="img" aria-label="Grafik tunggakan per bulan">
          {[0.5, 1].map((ratio) => {
            const y = 142 - ratio * 114;
            return (
              <line
                key={ratio}
                x1="14"
                x2="588"
                y1={y}
                y2={y}
                className="stroke-slate-200/80 dark:stroke-slate-800"
                strokeDasharray="3 3"
              />
            );
          })}
          <line x1="14" x2="588" y1="142" y2="142" className="stroke-slate-300 dark:stroke-slate-700" />
          {data.map((d, i) => {
            const x = 22 + i * 47;
            const totalH = ((d.sisa + d.dibayar) / maxVal) * 114;
            const paidH = (d.dibayar / maxVal) * 114;
            const remH = Math.max(0, totalH - paidH);
            return (
              <g key={d.label}>
                <rect
                  x={x}
                  y={142 - paidH}
                  width="24"
                  height={paidH}
                  className="fill-emerald-600 dark:fill-emerald-500"
                />
                <rect
                  x={x}
                  y={142 - paidH - remH}
                  width="24"
                  height={remH}
                  rx="2"
                  className="fill-amber-500 dark:fill-amber-400"
                />
                <text
                  x={x + 12}
                  y="160"
                  textAnchor="middle"
                  className="fill-slate-500 dark:fill-slate-400 text-[11px]"
                >
                  {d.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

export function LaporanCategoryBarChart({
  title,
  items,
  tone = 'emerald',
}: {
  title: string;
  items: Array<{ label: string; total: number; count: number; pct: number }>;
  tone?: 'emerald' | 'rose';
}) {
  const barCls =
    tone === 'rose'
      ? 'bg-rose-500 dark:bg-rose-400'
      : 'bg-emerald-600 dark:bg-emerald-500';
  const badgeCls =
    tone === 'rose'
      ? 'text-rose-700 dark:text-rose-300'
      : 'text-emerald-700 dark:text-emerald-300';

  if (items.length === 0) {
    return (
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40">
        <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 mb-2">{title}</p>
        <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
          Belum ada data kategori terverifikasi pada filter ini.
        </p>
      </div>
    );
  }

  return (
    <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5">
          <PieChart className={`w-3.5 h-3.5 shrink-0 ${tone === 'rose' ? 'text-rose-500' : 'text-emerald-600'}`} />
          {title}
        </p>
        <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0">{items.length} kategori</span>
      </div>
      <div className="space-y-2">
        {items.map((item) => (
          <div key={item.label} className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-200 truncate">
                {item.label}{' '}
                <span className="text-[11px] text-slate-400">({item.count} trx)</span>
              </span>
              <span className={`font-mono tabular-nums font-semibold shrink-0 ${badgeCls}`}>
                {formatRupiah(item.total)} ({item.pct}%)
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full ${barCls}`}
                style={{ width: `${Math.max(4, item.pct)}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function LaporanAccountComparisonChart({
  penerimaan,
  pengeluaran,
  setoranPimpinan,
  saldoKas,
  saldoBank,
}: {
  penerimaan: number;
  pengeluaran: number;
  setoranPimpinan: number;
  saldoKas: number;
  saldoBank: number;
}) {
  const maxFlow = Math.max(1, penerimaan, pengeluaran, setoranPimpinan);
  const totalSaldo = Math.max(1, saldoKas + saldoBank);
  const kasPct = Math.round((Math.max(0, saldoKas) / totalSaldo) * 100);
  const bankPct = Math.max(0, 100 - kasPct);

  const flowBars = [
    { label: 'Total Penerimaan', value: penerimaan, color: 'bg-emerald-600 dark:bg-emerald-500' },
    { label: 'Total Pengeluaran', value: pengeluaran, color: 'bg-rose-500 dark:bg-rose-400' },
    { label: 'Setoran ke Pimpinan', value: setoranPimpinan, color: 'bg-indigo-600 dark:bg-indigo-400' },
  ];

  return (
    <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 space-y-3.5">
      <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5">
        <Scale className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
        Ringkasan Arus Dana &amp; Komposisi Saldo Kas vs Bank
      </p>
      <div className="space-y-2">
        {flowBars.map((b) => {
          const w = Math.round((b.value / maxFlow) * 100);
          return (
            <div key={b.label} className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-600 dark:text-slate-300">{b.label}</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                  {formatRupiah(b.value)}
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                <div className={`h-full rounded-full ${b.color}`} style={{ width: `${b.value > 0 ? Math.max(4, w) : 0}%` }} />
              </div>
            </div>
          );
        })}
      </div>

      <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
        <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300">
          <span>Kas Tunai ({kasPct}%)</span>
          <span>Rekening Bank ({bankPct}%)</span>
        </div>
        <div className="h-2.5 w-full rounded-full bg-sky-500 overflow-hidden flex">
          <div className="h-full bg-teal-600" style={{ width: `${kasPct}%` }} />
          <div className="h-full bg-sky-600" style={{ width: `${bankPct}%` }} />
        </div>
        <div className="flex items-center justify-between text-[11px] font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200">
          <span>{formatRupiah(saldoKas)}</span>
          <span>{formatRupiah(saldoBank)}</span>
        </div>
      </div>
    </div>
  );
}
