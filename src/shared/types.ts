export type UserRole = 'PETUGAS_1' | 'PETUGAS_2' | 'PETUGAS_3';

export type PaymentMethod = 'TUNAI' | 'TRANSFER';
export type AccountTarget = 'KAS' | 'BANK';
export type VerificationStatus = 'MENUNGGU_VERIFIKASI' | 'TERVERIFIKASI' | 'DITOLAK';
export type ArrearsStatus = 'LUNAS' | 'BELUM_LUNAS' | 'MENUNGGAK_SEBAGIAN';

export const JENIS_PENERIMAAN_OPTIONS = [
  'Infak Makan',
  'Infak Listrik',
  'Infak Pembangunan',
  'Infak Pendidikan',
  'Infak Lainnya',
  'Donasi / Wakaf Tunai',
  'Pemasukan Lain-Lain',
] as const;

export const KATEGORI_PENGELUARAN_OPTIONS = [
  'Belanja Dapur & Konsumsi',
  'Tagihan Listrik & Air',
  'Pemeliharaan & Bangunan',
  'Operasional Pendidikan',
  'Kesehatan & Kebersihan',
  'Perlengkapan Administrasi',
  'Bisyarah / Honorarium',
  'Pengeluaran Lainnya',
] as const;

export type CategoryType = 'PENERIMAAN' | 'PENGELUARAN';

export interface CategoryRecord {
  id: number;
  tipe: CategoryType;
  nama: string;
  deskripsi: string;
  isActive: boolean;
  usageCount?: number;
  createdAt: string;
  updatedAt: string;
}

export type ThemeColorPreset = 'emerald' | 'teal' | 'sky' | 'indigo' | 'amber';
export type ThemeMode = 'light' | 'dark';
export type DashboardPeriodPreset = 'today' | 'week' | 'month' | 'year' | 'custom';

export interface UserSessionInfo {
  id: number;
  username: string;
  email?: string | null;
  namaLengkap: string;
  role: UserRole;
  jabatan: string;
  isAdmin: boolean;
  mustChangePassword?: boolean;
  hasPin?: boolean;
}

export interface PublicPetugasInfo {
  role: UserRole;
  namaLengkap: string;
  jabatan: string;
  isAdmin: boolean;
  hasPin: boolean;
}

export type DutyMode = 'ROTASI' | 'MANUAL';
export type DutyDayStatus = 'TERJADWAL' | 'LIBUR' | 'BELUM_DIATUR';

export interface DutyScheduleOverride {
  tanggal: string;
  roles: UserRole[];
  role?: UserRole | null; // backward compat for single-role callers
  isHoliday: boolean;
  note: string;
  updatedByName?: string | null;
  updatedAt: string;
}

export interface DutyAssignedOfficer {
  role: UserRole;
  namaLengkap: string;
  jabatan: string;
  isAdmin: boolean;
}

export interface DutyAssignmentInfo {
  tanggal: string;
  status: DutyDayStatus;
  roles: UserRole[];
  officers: DutyAssignedOfficer[];
  role: UserRole | null;
  namaLengkap: string;
  jabatan: string;
  isAdmin: boolean;
  isHoliday: boolean;
  isUnset: boolean;
  note: string;
  isManualOverride: boolean;
  mode: DutyMode;
  isWeekend: boolean;
}

export interface HandoverTargetInfo {
  tomorrowStatus: DutyDayStatus;
  targetDate: string;
  skippedHolidays: number;
  targetDuty: DutyAssignmentInfo;
  recipientDetermined: boolean;
  warningMessage: string | null;
}

export type TaskHandoverDecision = 'SELESAI' | 'LANJUTKAN_BESOK' | 'GESER_OTOMATIS';

export interface TaskHandoverItem {
  scheduleId: number;
  kodeJadwal: string;
  namaKegiatan: string;
  kategoriKegiatan: string;
  waktuMulai: string;
  waktuSelesai: string;
  aksi: TaskHandoverDecision;
  catatan: string;
  tanggalAsal: string;
  originalTanggal: string;
  overdueDays: number;
}

export interface TaskHandoverRecord {
  id: number;
  tanggalAsal: string;
  tanggalTujuan: string;
  dariRole: UserRole | 'SISTEM';
  dariNama: string;
  keRole: UserRole | null;
  keRoles: UserRole[];
  keNama: string;
  tipe: 'SERAH_TERIMA' | 'GESER_OTOMATIS';
  items: TaskHandoverItem[];
  catatanUmum: string;
  statusPenerimaan: 'MENUNGGU' | 'DITERIMA';
  diterimaOleh: string | null;
  diterimaAt: string | null;
  createdAt: string;
}

export interface UserAccountSummary extends UserSessionInfo {
  createdAt: string;
}

export interface PublicBrandingInfo {
  namaPondok: string;
  alamatPondok: string;
  logoDataUrl: string | null;
  judulHalamanAwal: string;
  kalimatSambutan: string;
  pesanMotivasi: string;
  deskripsiAplikasi: string;
  warnaUtama: ThemeColorPreset;
  temaDefault: ThemeMode;
  infoBendahara: string;
  requirePasswordLogin: boolean;
  hasAppPasscode: boolean;
  appPasscodeManagedByEnv: boolean;
}

export interface AppSettings {
  namaPondok: string;
  alamatPondok: string;
  namaPengasuh: string;
  namaPetugas1: string;
  namaPetugas2: string;
  namaPetugas3: string;
  izinPetugas1Pengeluaran: boolean;
  rekeningBankUtama: string;
  autoBackupHari: number;
  lastBackupAt: string | null;
  logoDataUrl: string | null;
  judulHalamanAwal: string;
  kalimatSambutan: string;
  pesanMotivasi: string;
  deskripsiAplikasi: string;
  warnaUtama: ThemeColorPreset;
  temaDefault: ThemeMode;
  infoBendahara: string;
  tampilGrafikDashboard: boolean;
  tampilTransaksiTerbaru: boolean;
  requirePasswordLogin: boolean;
  hasAppPasscode: boolean;
  appPasscodeManagedByEnv: boolean;
  appRecoveryEmail: string | null;
  dutyMode?: DutyMode;
  dutyRotationStartDate?: string;
}

export interface ReceiptRecord {
  id: number;
  nomorTransaksi: string;
  tanggal: string; // YYYY-MM-DD
  namaPembayar: string;
  keterangan: string;
  jenisPenerimaan: string;
  periodePembayaran: string; // e.g., "November 2026"
  nominal: number;
  metodePembayaran: PaymentMethod;
  tujuanAkun: AccountTarget;
  buktiNama: string | null;
  buktiDataUrl: string | null;
  petugasId: number;
  petugasNama: string;
  statusVerifikasi: VerificationStatus;
  verifiedBy: string | null;
  verifiedAt: string | null;
  catatanVerifikasi: string | null;
  isVoided: boolean;
  isLocked?: boolean;
  lockedBy?: string | null;
  lockedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExpenseRecord {
  id: number;
  nomorTransaksi: string;
  tanggal: string; // YYYY-MM-DD
  kategori: string;
  uraian: string;
  nominal: number;
  sumberDana: AccountTarget;
  penerimaDana: string;
  buktiNama: string | null;
  buktiDataUrl: string | null;
  petugasId: number;
  petugasNama: string;
  statusPemeriksaan: VerificationStatus;
  verifiedBy: string | null;
  verifiedAt: string | null;
  catatanPemeriksaan: string | null;
  isVoided: boolean;
  isLocked?: boolean;
  lockedBy?: string | null;
  lockedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DepositRecord {
  id: number;
  nomorSetoran: string;
  tanggal: string; // YYYY-MM-DD
  nominal: number;
  sumberDana?: AccountTarget;
  rekeningTujuan: string; // Nama Pimpinan / Pengasuh penerima setoran
  buktiNama: string | null;
  buktiDataUrl: string | null;
  petugasId: number;
  petugasPenyetor: string;
  keterangan: string;
  statusPemeriksaan: VerificationStatus;
  verifiedBy: string | null;
  verifiedAt: string | null;
  catatanPemeriksaan: string | null;
  isLocked?: boolean;
  lockedBy?: string | null;
  lockedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ArrearsRecord {
  id: number;
  nomorCatatan: string;
  namaPenunggak: string;
  jenisKewajiban: string;
  periodeTunggakan: string;
  nominalKewajiban: number;
  nominalDibayar: number;
  sisaTunggakan: number;
  tanggalPencatatan: string;
  keterangan: string;
  statusPembayaran: ArrearsStatus;
  petugasId: number;
  createdAt: string;
  updatedAt: string;
}

export interface InspectionRecord {
  id: number;
  nomorPemeriksaan: string;
  tanggalPemeriksaan: string;
  periodeLabel: string;
  pemeriksaId: number;
  pemeriksaNama: string;
  hasilPemeriksaan: 'SESUAI' | 'PERLU_PERHATIAN' | 'TERDAPAT_SELISIH';
  kesesuaianPenerimaan: boolean;
  kesesuaianPengeluaran: boolean;
  kesesuaianBukti: boolean;
  kesesuaianBku: boolean;
  kesesuaianKasTunai: boolean;
  kesesuaianRekening: boolean;
  kesesuaianSetoran: boolean;
  selisihSaldo: number;
  catatanTemuan: string;
  createdAt: string;
}

export const PECAHAN_NOMINAL_RUPIAH = [
  { key: '100000', nominal: 100000, label: 'Rp100.000', jenis: 'Kertas' },
  { key: '50000', nominal: 50000, label: 'Rp50.000', jenis: 'Kertas' },
  { key: '20000', nominal: 20000, label: 'Rp20.000', jenis: 'Kertas' },
  { key: '10000', nominal: 10000, label: 'Rp10.000', jenis: 'Kertas' },
  { key: '5000', nominal: 5000, label: 'Rp5.000', jenis: 'Kertas' },
  { key: '2000', nominal: 2000, label: 'Rp2.000', jenis: 'Kertas' },
  { key: '1000', nominal: 1000, label: 'Rp1.000', jenis: 'Kertas/Logam' },
  { key: '500', nominal: 500, label: 'Rp500', jenis: 'Logam' },
  { key: '200', nominal: 200, label: 'Rp200', jenis: 'Logam' },
  { key: '100', nominal: 100, label: 'Rp100', jenis: 'Logam' },
] as const;

export type PecahanNominalCounts = Record<string, number>;

export interface ReconciliationRecord {
  id: number;
  nomorRekonsiliasi: string;
  tanggal: string;
  periodeLabel: string;
  saldoKasAplikasi: number;
  saldoKasFisik: number;
  pecahanKasJson?: string | null;
  saldoBankAplikasi: number;
  saldoBankMutasi: number;
  selisihKas: number;
  selisihBank: number;
  penyebabSelisih: string;
  tindakLanjut: string;
  statusPenyelesaian: 'BELUM_SELESAI' | 'DALAM_PENELUSURAN' | 'SELESAI';
  pemeriksaId: number;
  pemeriksaNama: string;
  createdAt: string;
  updatedAt: string;
}

export type ScheduleStatus = 'TERJADWAL' | 'BERLANGSUNG' | 'SELESAI' | 'DITUNDA';
export type ScheduleFrequency = 'SEKALI' | 'HARIAN' | 'MINGGUAN' | 'BULANAN' | 'TAHUNAN';

export const KATEGORI_JADWAL_OPTIONS = [
  'Pembayaran & Penagihan Infak',
  'Belanja & Pengeluaran Rutin',
  'Setoran kepada Pimpinan',
  'Pemeriksaan & Rekonsiliasi',
  'Kegiatan Pendidikan & Santri',
  'Pembangunan & Pemeliharaan',
  'Rapat & Pelaporan',
  'Kegiatan Lainnya',
] as const;

export interface ScheduleRecord {
  id: number;
  kodeJadwal: string;
  namaKegiatan: string;
  kategoriKegiatan: string;
  tanggal: string; // YYYY-MM-DD
  waktuMulai: string; // HH:MM
  waktuSelesai: string; // HH:MM
  lokasi: string;
  penanggungJawab: string;
  estimasiAnggaran: number;
  frekuensi: ScheduleFrequency;
  status: ScheduleStatus;
  catatan: string;
  petugasId: number;
  originalTanggal?: string | null;
  limpahanDariNama?: string | null;
  limpahanDariTanggal?: string | null;
  catatanSerahTerima?: string;
  belumDiserahkan?: boolean;
  lastRolloverDate?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RevisionLog {
  id: number;
  entityType: 'RECEIPT' | 'EXPENSE' | 'DEPOSIT' | 'ARREAR';
  entityId: number;
  nomorReferensi: string;
  alasanPerubahan: string;
  dataSebelumJson: string;
  dataSesudahJson: string;
  changedById: number;
  changedByName: string;
  createdAt: string;
}

export interface ActivityLog {
  id: number;
  userId: number | null;
  userName: string;
  role: string;
  aksi: string;
  modul: string;
  detail: string;
  createdAt: string;
}

export interface BackupRecord {
  id: number;
  namaFile: string;
  tipeBackup: 'MANUAL' | 'OTOMATIS';
  ukuranBytes: number;
  dibuatOleh: string;
  catatan: string;
  createdAt: string;
}

export interface BukuKasUmumRow {
  tanggal: string;
  nomorTransaksi: string;
  jenisSumber: 'PENERIMAAN' | 'PENGELUARAN' | 'SETORAN';
  keterangan: string;
  akunLabel: string;
  penerimaan: number;
  pengeluaran: number;
  saldoBerjalan: number;
  saldoKasBerjalan: number;
  saldoBankBerjalan: number;
}

export interface BukuKasBankRow {
  tanggal: string;
  nomorTransaksi: string;
  jenisSumber: 'PENERIMAAN_BANK' | 'PENGELUARAN_BANK' | 'SETORAN_PIMPINAN_BANK';
  keterangan: string;
  danaMasuk: number;
  danaKeluar: number;
  saldoBank: number;
  buktiNama: string | null;
}

export interface BalanceSummary {
  totalPenerimaan: number;
  totalPengeluaran: number;
  totalSetoran: number;
  saldoKas: number;
  saldoBank: number;
  totalSaldo: number;
  jumlahPenerimaanVerified: number;
  jumlahPengeluaranVerified: number;
  jumlahBelumVerifikasi: number;
}

export interface JurnalUmumRow {
  tanggal: string;
  nomorBukti: string;
  sumberTransaksi: 'PENERIMAAN' | 'PENGELUARAN' | 'SETORAN';
  keterangan: string;
  akunDebit: string;
  akunKredit: string;
  debit: number;
  kredit: number;
  petugas: string;
}

export interface BukuBesarRow {
  kodeAkun: string;
  namaAkun: string;
  tanggal: string;
  nomorBukti: string;
  keterangan: string;
  debit: number;
  kredit: number;
  saldoAkun: number;
}

export interface LaporanKategoriRow {
  jenis: 'PENERIMAAN' | 'PENGELUARAN';
  kategori: string;
  jumlahTransaksi: number;
  totalNominal: number;
  persentase: number;
}

export interface LaporanPetugasRow {
  petugasNama: string;
  penerimaanTerverifikasiCount: number;
  penerimaanTerverifikasiTotal: number;
  penerimaanPendingCount: number;
  pengeluaranTerverifikasiCount: number;
  pengeluaranTerverifikasiTotal: number;
  setoranTerverifikasiCount: number;
  setoranTerverifikasiTotal: number;
}

export interface BackupIntegrityReport {
  valid: boolean;
  issues: string[];
  meta: {
    aplikasi?: string;
    createdAt?: string;
    dibuatOleh?: string;
  };
  summary: {
    receiptsCount: number;
    expensesCount: number;
    depositsCount: number;
    arrearsCount: number;
    inspectionsCount: number;
    reconciliationsCount: number;
    totalPenerimaanVerified: number;
    totalPengeluaranVerified: number;
    saldoKas: number;
    saldoBank: number;
    totalSaldo: number;
  };
}

