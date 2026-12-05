import type { OverviewPayload } from '../utils/api';

export const FIREBASE_SCHEMA_LIMITS = {
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  ID_MIN: 1,
  ID_MAX: 128,
  DISPLAY_NAME_MAX: 120,
  OWNER_NAME_MAX: 120,
  PONDOK_NAME_MAX: 160,
  EMAIL_MAX: 254,
  NOTE_MAX: 300,
  DETAIL_MAX: 300,
  HIGHLIGHT_ITEM_MAX: 200,
  HIGHLIGHTS_MAX_ITEMS: 20,
  LEDGER_LIST_MAX_ITEMS: 500,
  MAX_DOCUMENT_BYTES: 900_000,
} as const;

export const FIREBASE_ROLE_LABELS = ['PETUGAS', 'ADMIN'] as const;
export const CLOUD_BACKUP_STATUSES = ['ACTIVE', 'ARCHIVED'] as const;
export const BACKUP_AUDIT_ACTIONS = ['CREATED', 'VERIFIED', 'ARCHIVED', 'RESTORED'] as const;

export type CloudBackupStatus = (typeof CLOUD_BACKUP_STATUSES)[number];
export type BackupAuditAction = (typeof BACKUP_AUDIT_ACTIONS)[number];

export interface CloudBackupSummaryMap {
  totalPenerimaan: number;
  totalPengeluaran: number;
  saldoKas: number;
  saldoBank: number;
  totalSaldo: number;
  totalSetoran: number;
  totalTunggakan: number;
  receiptsCount: number;
  expensesCount: number;
  depositsCount: number;
  arrearsCount: number;
}

export interface SanitizedCloudLedgerData {
  meta: {
    aplikasi: string;
    pondok: string;
    versi: string;
    createdAt: string;
    strippedAttachmentsCount: number;
  };
  settings: Record<string, unknown>;
  categories: Array<Record<string, unknown>>;
  receipts: Array<Record<string, unknown>>;
  expenses: Array<Record<string, unknown>>;
  deposits: Array<Record<string, unknown>>;
  arrears: Array<Record<string, unknown>>;
  inspections: Array<Record<string, unknown>>;
  reconciliations: Array<Record<string, unknown>>;
  schedules: Array<Record<string, unknown>>;
}

export interface CloudBackupDocumentData {
  id: string;
  ownerUid: string;
  ownerName: string;
  pondokName: string;
  note: string;
  status: CloudBackupStatus;
  summary: CloudBackupSummaryMap;
  highlights: string[];
  ledgerData: SanitizedCloudLedgerData;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export function isValidFirestoreId(value: string): boolean {
  return (
    typeof value === 'string' &&
    value.length >= FIREBASE_SCHEMA_LIMITS.ID_MIN &&
    value.length <= FIREBASE_SCHEMA_LIMITS.ID_MAX &&
    FIREBASE_SCHEMA_LIMITS.ID_PATTERN.test(value)
  );
}

export function clampText(value: string, maxLen: number, fallback = '-'): string {
  const cleaned = String(value ?? '').trim();
  if (!cleaned) return fallback;
  return cleaned.slice(0, maxLen);
}

export function stripInlineBinaryFields<T extends Record<string, unknown>>(
  row: T,
  onStripped: () => void
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if ((k === 'buktiDataUrl' || k === 'logoDataUrl') && typeof v === 'string' && v.length > 0) {
      out[k] = null;
      onStripped();
    } else if (v !== undefined) {
      out[k] = v;
    }
  }
  return out;
}

export function buildSanitizedCloudBackupPayload(params: {
  id: string;
  ownerUid: string;
  ownerName: string;
  note: string;
  overview: OverviewPayload;
}): CloudBackupDocumentData {
  if (!isValidFirestoreId(params.id)) {
    throw new Error('ID snapshot cloud tidak memenuhi pola karakter yang diizinkan.');
  }
  if (!isValidFirestoreId(params.ownerUid)) {
    throw new Error('UID pemilik tidak valid.');
  }

  let strippedAttachmentsCount = 0;
  const markStripped = () => {
    strippedAttachmentsCount += 1;
  };

  const { overview } = params;
  const settings = stripInlineBinaryFields(
    overview.settings as unknown as Record<string, unknown>,
    markStripped
  );

  const sliceList = <T extends object>(items: T[]) =>
    items
      .slice(0, FIREBASE_SCHEMA_LIMITS.LEDGER_LIST_MAX_ITEMS)
      .map((item) => stripInlineBinaryFields(item as Record<string, unknown>, markStripped));

  const receipts = sliceList(overview.receipts);
  const expenses = sliceList(overview.expenses);
  const deposits = sliceList(overview.deposits);
  const arrears = sliceList(overview.arrears);
  const inspections = sliceList(overview.inspections);
  const reconciliations = sliceList(overview.reconciliations);
  const schedules = sliceList(overview.schedules);
  const categories = sliceList(overview.categories);

  const summary: CloudBackupSummaryMap = {
    totalPenerimaan: Number(overview.summary.totalPenerimaan || 0),
    totalPengeluaran: Number(overview.summary.totalPengeluaran || 0),
    saldoKas: Number(overview.summary.saldoKas || 0),
    saldoBank: Number(overview.summary.saldoBank || 0),
    totalSaldo: Number(overview.summary.totalSaldo || 0),
    totalSetoran: Number(overview.summary.totalSetoran || 0),
    totalTunggakan: Number(overview.rekapInfak?.totalSisaTunggakan || 0),
    receiptsCount: overview.receipts.length,
    expensesCount: overview.expenses.length,
    depositsCount: overview.deposits.length,
    arrearsCount: overview.arrears.length,
  };

  const pondokName = clampText(
    overview.settings.namaPondok,
    FIREBASE_SCHEMA_LIMITS.PONDOK_NAME_MAX,
    'Pondok Pesantren'
  );

  const highlights = [
    `Saldo Total: Rp${summary.totalSaldo.toLocaleString('id-ID')}`,
    `Kas Tunai: Rp${summary.saldoKas.toLocaleString('id-ID')}`,
    `Rekening Bank: Rp${summary.saldoBank.toLocaleString('id-ID')}`,
    `Penerimaan: ${summary.receiptsCount} | Pengeluaran: ${summary.expensesCount}`,
    `Setoran ke Pimpinan: ${summary.depositsCount} | Tunggakan: ${summary.arrearsCount}`,
  ]
    .slice(0, FIREBASE_SCHEMA_LIMITS.HIGHLIGHTS_MAX_ITEMS)
    .map((line) => clampText(line, FIREBASE_SCHEMA_LIMITS.HIGHLIGHT_ITEM_MAX));

  const payload: CloudBackupDocumentData = {
    id: params.id,
    ownerUid: params.ownerUid,
    ownerName: clampText(params.ownerName, FIREBASE_SCHEMA_LIMITS.OWNER_NAME_MAX, 'Petugas'),
    pondokName,
    note: clampText(params.note, FIREBASE_SCHEMA_LIMITS.NOTE_MAX, 'Cadangan cloud pembukuan'),
    status: 'ACTIVE',
    summary,
    highlights,
    ledgerData: {
      meta: {
        aplikasi: 'Sistem Keuangan Bendahara PP Nurul Hidayah Alkhodijiyyah',
        pondok: pondokName,
        versi: 'cloud-firestore-v1',
        createdAt: new Date().toISOString(),
        strippedAttachmentsCount,
      },
      settings,
      categories,
      receipts,
      expenses,
      deposits,
      arrears,
      inspections,
      reconciliations,
      schedules,
    },
  };

  const approxBytes = new TextEncoder().encode(JSON.stringify(payload)).length;
  if (approxBytes > FIREBASE_SCHEMA_LIMITS.MAX_DOCUMENT_BYTES) {
    throw new Error(
      `Ukuran snapshot cloud (${Math.round(approxBytes / 1024)} KB) melebihi batas aman dokumen Firestore (900 KB). Gunakan ekspor JSON lokal untuk arsip berukuran besar.`
    );
  }

  return payload;
}
