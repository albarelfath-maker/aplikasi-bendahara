import type {
  ActivityLog,
  AppSettings,
  ArrearsRecord,
  BackupIntegrityReport,
  BackupRecord,
  BalanceSummary,
  BukuKasBankRow,
  BukuKasUmumRow,
  CategoryRecord,
  CategoryType,
  DepositRecord,
  DutyAssignmentInfo,
  DutyMode,
  DutyScheduleOverride,
  ExpenseRecord,
  HandoverTargetInfo,
  InspectionRecord,
  PublicBrandingInfo,
  PublicPetugasInfo,
  ReceiptRecord,
  ReconciliationRecord,
  RevisionLog,
  ScheduleFrequency,
  ScheduleRecord,
  ScheduleStatus,
  TaskHandoverDecision,
  TaskHandoverRecord,
  UserRole,
  UserSessionInfo,
} from '../shared/types';
import type { RekapInfakSummary } from '../shared/accounting';

let memoryAuthToken: string | null = null;

// Bersihkan token lama di localStorage bila masih tersisa dari versi sebelumnya
try {
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.removeItem('nha_bendahara_token');
  }
} catch {
  // Abaikan bila akses storage dibatasi
}

export function getAuthToken(): string | null {
  return memoryAuthToken;
}

export function setAuthToken(token: string | null): void {
  memoryAuthToken = token ? token : null;
}

export interface OverviewPayload {
  settings: AppSettings;
  petugasList?: PublicPetugasInfo[];
  categories: CategoryRecord[];
  summary: BalanceSummary;
  receipts: ReceiptRecord[];
  expenses: ExpenseRecord[];
  deposits: DepositRecord[];
  arrears: ArrearsRecord[];
  inspections: InspectionRecord[];
  reconciliations: ReconciliationRecord[];
  schedules: ScheduleRecord[];
  backups: BackupRecord[];
  bukuKasUmum: BukuKasUmumRow[];
  bukuKasBank: BukuKasBankRow[];
  rekapInfak: RekapInfakSummary;
  dutyToday?: DutyAssignmentInfo;
  dutyTomorrow?: DutyAssignmentInfo;
  handoverTarget?: HandoverTargetInfo;
  dutyOverrides?: DutyScheduleOverride[];
  handovers?: TaskHandoverRecord[];
}

export class ApiError extends Error {
  status: number;
  data?: Record<string, unknown>;
  constructor(message: string, status: number, data?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export async function apiRequest<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getAuthToken();
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string> | undefined),
  };
  if (options.body && !(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(url, { ...options, headers });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    json = {};
  }

  if (!res.ok) {
    throw new ApiError(
      String(json.error || `Permintaan gagal (${res.status})`),
      res.status,
      json
    );
  }

  return json as T;
}

export interface PublicPetugasResponse {
  petugas: PublicPetugasInfo[];
  requirePasswordLogin: boolean;
  pendingHandoversByRole?: Record<UserRole, TaskHandoverRecord[]>;
  dutyToday?: DutyAssignmentInfo;
  dutyTomorrow?: DutyAssignmentInfo;
  handoverTarget?: HandoverTargetInfo;
}

export async function fetchPublicPetugas(): Promise<PublicPetugasResponse> {
  return apiRequest<PublicPetugasResponse>('/api/public/petugas');
}

export async function unlockPetugasRequest(payload: {
  role: UserRole;
  pin?: string;
}): Promise<{
  token: string;
  user: UserSessionInfo;
  settings: AppSettings;
}> {
  const data = await apiRequest<{
    token: string;
    user: UserSessionInfo;
    settings: AppSettings;
  }>('/api/auth/petugas-unlock', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  setAuthToken(data.token);
  return data;
}

export async function setupPetugasPinRequest(payload: {
  role: UserRole;
  pin: string;
  confirmPin: string;
}): Promise<{
  token: string;
  user: UserSessionInfo;
  settings: AppSettings;
}> {
  const data = await apiRequest<{
    token: string;
    user: UserSessionInfo;
    settings: AppSettings;
  }>('/api/auth/petugas-setup-pin', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  setAuthToken(data.token);
  return data;
}

export async function changeOwnPinRequest(payload: {
  currentPin?: string;
  newPin: string;
  confirmPin: string;
}): Promise<{ ok: boolean; user: UserSessionInfo }> {
  return apiRequest<{ ok: boolean; user: UserSessionInfo }>('/api/auth/change-pin', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function resetPetugasPinRequest(
  role: UserRole
): Promise<{ ok: boolean; petugas: PublicPetugasInfo[] }> {
  return apiRequest<{ ok: boolean; petugas: PublicPetugasInfo[] }>('/api/auth/reset-petugas-pin', {
    method: 'POST',
    body: JSON.stringify({ role }),
  });
}

export async function updateAppLockRequest(payload: {
  requirePasswordLogin: boolean;
  appRecoveryEmail?: string | null;
}): Promise<{ settings: AppSettings }> {
  return apiRequest<{ settings: AppSettings }>('/api/auth/app-lock', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function logoutRequest(): Promise<void> {
  try {
    await apiRequest('/api/auth/logout', { method: 'POST' });
  } finally {
    setAuthToken(null);
  }
}

export async function forgotPasswordRequest(
  identifier: string,
  role?: UserRole
): Promise<{ ok: boolean; message: string }> {
  return apiRequest<{ ok: boolean; message: string }>('/api/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify(role ? { identifier, role } : { identifier }),
  });
}

export async function validateResetToken(token: string): Promise<{ valid: boolean }> {
  return apiRequest<{ valid: boolean }>(
    `/api/auth/password-reset/validate?token=${encodeURIComponent(token)}`
  );
}

export async function submitPasswordReset(payload: {
  token: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<{ ok: boolean; message: string }> {
  return apiRequest<{ ok: boolean; message: string }>('/api/auth/password-reset', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchOverview(): Promise<OverviewPayload> {
  return apiRequest<OverviewPayload>('/api/overview');
}

export async function fetchRevisions(
  entityType: 'RECEIPT' | 'EXPENSE' | 'DEPOSIT' | 'ARREAR',
  entityId: number
): Promise<RevisionLog[]> {
  const data = await apiRequest<{ revisions: RevisionLog[] }>(
    `/api/revisions/${entityType}/${entityId}`
  );
  return data.revisions;
}

export async function fetchAuditLogs(): Promise<ActivityLog[]> {
  const data = await apiRequest<{ logs: ActivityLog[] }>('/api/audit-logs');
  return data.logs;
}

export async function downloadBackupFile(filename: string): Promise<void> {
  const token = getAuthToken();
  const res = await fetch(`/api/backups/download/${encodeURIComponent(filename)}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    throw new Error('Gagal mengunduh file backup.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function fetchPublicBranding(): Promise<PublicBrandingInfo> {
  const data = await apiRequest<{ branding: PublicBrandingInfo }>('/api/public/branding');
  return data.branding;
}

export async function verifyBackupIntegrity(payload: {
  filename?: string;
  snapshot?: unknown;
}): Promise<BackupIntegrityReport> {
  const data = await apiRequest<{ report: BackupIntegrityReport }>('/api/backups/verify', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return data.report;
}

export async function createCategory(payload: {
  tipe: CategoryType;
  nama: string;
  deskripsi: string;
}): Promise<CategoryRecord> {
  const data = await apiRequest<{ category: CategoryRecord }>('/api/categories', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return data.category;
}

export async function updateCategory(
  id: number,
  payload: { nama: string; deskripsi: string }
): Promise<CategoryRecord> {
  const data = await apiRequest<{ category: CategoryRecord }>(`/api/categories/${id}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  return data.category;
}

export async function toggleCategoryStatus(id: number, isActive: boolean): Promise<CategoryRecord> {
  const data = await apiRequest<{ category: CategoryRecord }>(`/api/categories/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ isActive }),
  });
  return data.category;
}

export async function deleteCategory(id: number): Promise<void> {
  await apiRequest<{ ok: boolean }>(`/api/categories/${id}`, {
    method: 'DELETE',
  });
}

export interface SchedulePayload {
  namaKegiatan: string;
  kategoriKegiatan: string;
  tanggal: string;
  waktuMulai: string;
  waktuSelesai: string;
  lokasi: string;
  penanggungJawab: string;
  estimasiAnggaran: number;
  frekuensi: ScheduleFrequency;
  status: ScheduleStatus;
  catatan: string;
}

export async function createSchedule(payload: SchedulePayload): Promise<ScheduleRecord> {
  const data = await apiRequest<{ schedule: ScheduleRecord }>('/api/schedules', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return data.schedule;
}

export async function updateSchedule(id: number, payload: Partial<SchedulePayload>): Promise<ScheduleRecord> {
  const data = await apiRequest<{ schedule: ScheduleRecord }>(`/api/schedules/${id}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  return data.schedule;
}

export async function updateScheduleStatus(id: number, status: ScheduleStatus): Promise<ScheduleRecord> {
  const data = await apiRequest<{ schedule: ScheduleRecord }>(`/api/schedules/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
  return data.schedule;
}

export async function deleteSchedule(id: number): Promise<void> {
  await apiRequest<{ ok: boolean }>(`/api/schedules/${id}`, {
    method: 'DELETE',
  });
}

export async function updateDutyRosterSettings(payload: {
  dutyMode: DutyMode;
  dutyRotationStartDate?: string;
}): Promise<{
  settings: AppSettings;
  dutyToday: DutyAssignmentInfo;
  dutyTomorrow: DutyAssignmentInfo;
  dutyOverrides: DutyScheduleOverride[];
}> {
  return apiRequest('/api/duty-roster/settings', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function saveDutyRosterBulk(payload: {
  entries: Array<{
    tanggal: string;
    roles: UserRole[];
    isHoliday: boolean;
    note: string;
    remove?: boolean;
  }>;
  alasanPerubahan?: string;
}): Promise<{
  dutyOverrides: DutyScheduleOverride[];
  dutyToday: DutyAssignmentInfo;
  dutyTomorrow: DutyAssignmentInfo;
  handoverTarget: HandoverTargetInfo;
}> {
  return apiRequest('/api/duty-roster/bulk', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function setDutyDateOverride(payload: {
  tanggal: string;
  roles?: UserRole[];
  role?: UserRole;
  isHoliday?: boolean;
  note?: string;
  alasanPerubahan?: string;
}): Promise<{
  dutyOverrides: DutyScheduleOverride[];
  dutyToday: DutyAssignmentInfo;
  dutyTomorrow: DutyAssignmentInfo;
  handoverTarget: HandoverTargetInfo;
}> {
  return apiRequest('/api/duty-roster/override', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function deleteDutyDateOverride(
  tanggal: string,
  alasanPerubahan?: string
): Promise<{
  dutyOverrides: DutyScheduleOverride[];
  dutyToday: DutyAssignmentInfo;
  dutyTomorrow: DutyAssignmentInfo;
  handoverTarget: HandoverTargetInfo;
}> {
  const qs = alasanPerubahan ? `?alasan=${encodeURIComponent(alasanPerubahan)}` : '';
  return apiRequest(`/api/duty-roster/override/${encodeURIComponent(tanggal)}${qs}`, {
    method: 'DELETE',
  });
}

export async function fetchHandovers(filters?: {
  dateFrom?: string;
  dateTo?: string;
}): Promise<TaskHandoverRecord[]> {
  const qs = new URLSearchParams();
  if (filters?.dateFrom) qs.set('dateFrom', filters.dateFrom);
  if (filters?.dateTo) qs.set('dateTo', filters.dateTo);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const data = await apiRequest<{ handovers: TaskHandoverRecord[] }>(`/api/handovers${suffix}`);
  return data.handovers;
}

export async function submitHandover(payload: {
  items: Array<{
    scheduleId: number;
    decision: Extract<TaskHandoverDecision, 'SELESAI' | 'LANJUTKAN_BESOK'>;
    catatan: string;
  }>;
  catatanUmum?: string;
}): Promise<{
  handover: TaskHandoverRecord;
  dutyTomorrow: DutyAssignmentInfo;
  handoverTarget: HandoverTargetInfo;
}> {
  return apiRequest('/api/handovers', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function acceptHandover(id: number): Promise<TaskHandoverRecord> {
  const data = await apiRequest<{ handover: TaskHandoverRecord }>(`/api/handovers/${id}/accept`, {
    method: 'POST',
  });
  return data.handover;
}

export async function acceptPublicHandovers(payload: {
  role: UserRole;
  pin?: string;
  handoverIds?: number[];
}): Promise<{
  acceptedCount: number;
  diterimaOleh: string;
  diterimaAt: string;
  pendingHandoversByRole: Record<UserRole, TaskHandoverRecord[]>;
}> {
  return apiRequest('/api/handovers/accept-public', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function lockReceipt(id: number): Promise<ReceiptRecord> {
  const data = await apiRequest<{ receipt: ReceiptRecord }>(`/api/receipts/${id}/lock`, {
    method: 'POST',
  });
  return data.receipt;
}

export async function deleteReceipt(id: number): Promise<void> {
  await apiRequest<{ ok: boolean }>(`/api/receipts/${id}`, {
    method: 'DELETE',
  });
}

export async function lockExpense(id: number): Promise<ExpenseRecord> {
  const data = await apiRequest<{ expense: ExpenseRecord }>(`/api/expenses/${id}/lock`, {
    method: 'POST',
  });
  return data.expense;
}

export async function deleteExpense(id: number): Promise<void> {
  await apiRequest<{ ok: boolean }>(`/api/expenses/${id}`, {
    method: 'DELETE',
  });
}

export async function lockDeposit(id: number): Promise<DepositRecord> {
  const data = await apiRequest<{ deposit: DepositRecord }>(`/api/deposits/${id}/lock`, {
    method: 'POST',
  });
  return data.deposit;
}

export async function deleteDeposit(id: number): Promise<void> {
  await apiRequest<{ ok: boolean }>(`/api/deposits/${id}`, {
    method: 'DELETE',
  });
}

export async function deleteArrear(id: number): Promise<void> {
  await apiRequest<{ ok: boolean }>(`/api/arrears/${id}`, {
    method: 'DELETE',
  });
}

export async function deleteInspection(id: number): Promise<void> {
  await apiRequest<{ ok: boolean }>(`/api/inspections/${id}`, {
    method: 'DELETE',
  });
}

export async function deleteReconciliation(id: number): Promise<void> {
  await apiRequest<{ ok: boolean }>(`/api/reconciliations/${id}`, {
    method: 'DELETE',
  });
}

export async function lockAuditBatch(
  items: Array<{ type: 'receipt' | 'expense' | 'deposit'; id: number }>
): Promise<{ lockedCount: number }> {
  return apiRequest<{ lockedCount: number }>('/api/audit/lock-batch', {
    method: 'POST',
    body: JSON.stringify({ items }),
  });
}



