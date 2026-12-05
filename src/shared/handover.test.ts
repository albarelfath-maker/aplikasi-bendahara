import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDaysIso,
  copyPreviousWeekToDraft,
  detectDutyDraftChanges,
  diffDaysIso,
  fillSequentialDraft123,
  fillWeekdayInMonthToDraft,
  formatLimpahanLabel,
  getMondayOfWeekIso,
  getTaskOverdueDays,
  getUnfinishedTasksForDate,
  isTaskDelayedOver3Days,
  isWeekendIso,
  resolveDutyOfficer,
  resolveHandoverTarget,
  validateHandoverSubmissions,
  type DutyDraftValue,
} from './handover.ts';
import type { DutyScheduleOverride, PublicPetugasInfo, ScheduleRecord } from './types.ts';

const OFFICERS: Array<Pick<PublicPetugasInfo, 'role' | 'namaLengkap' | 'jabatan' | 'isAdmin'>> = [
  { role: 'PETUGAS_1', namaLengkap: 'Ustadz Ahmad Fauzan', jabatan: 'Bendahara Pondok Pesantren', isAdmin: false },
  { role: 'PETUGAS_2', namaLengkap: 'Ustadz Hendra Wijaya', jabatan: 'Bendahara Pondok Pesantren', isAdmin: false },
  { role: 'PETUGAS_3', namaLengkap: 'Ustadz Mahmud Yunus', jabatan: 'Bendahara Pondok Pesantren', isAdmin: true },
];

function makeSchedule(overrides: Partial<ScheduleRecord> = {}): ScheduleRecord {
  return {
    id: 1,
    kodeJadwal: 'JDW-202611-0001',
    namaKegiatan: 'Rekap Infak Harian',
    kategoriKegiatan: 'Pembayaran & Penagihan Infak',
    tanggal: '2026-11-28',
    waktuMulai: '08:00',
    waktuSelesai: '09:00',
    lokasi: 'Kantor Bendahara',
    penanggungJawab: 'Ustadz Ahmad Fauzan',
    estimasiAnggaran: 0,
    frekuensi: 'HARIAN',
    status: 'TERJADWAL',
    catatan: '',
    petugasId: 1,
    createdAt: '2026-11-28T01:00:00Z',
    updatedAt: '2026-11-28T01:00:00Z',
    ...overrides,
  };
}

function makeDutyEntry(
  tanggal: string,
  roles: Array<'PETUGAS_1' | 'PETUGAS_2' | 'PETUGAS_3'>,
  isHoliday = false,
  note = ''
): DutyScheduleOverride {
  return {
    tanggal,
    roles,
    isHoliday,
    note,
    updatedAt: '2026-11-29T00:00:00Z',
  };
}

test('jadwal piket manual bebas: tanggal belum diatur tidak diisi otomatis, mendukung >1 petugas dan libur', () => {
  const entries = [
    makeDutyEntry('2026-11-29', ['PETUGAS_1', 'PETUGAS_2'], false, 'Hari penerimaan infak'),
    makeDutyEntry('2026-11-30', [], true, 'Libur pondok'),
  ];

  const today = resolveDutyOfficer({ dateIso: '2026-11-29', entries, officers: OFFICERS });
  assert.equal(today.status, 'TERJADWAL');
  assert.deepEqual(today.roles, ['PETUGAS_1', 'PETUGAS_2']);
  assert.equal(today.namaLengkap, 'Ustadz Ahmad Fauzan & Ustadz Hendra Wijaya');
  assert.equal(today.note, 'Hari penerimaan infak');

  const holiday = resolveDutyOfficer({ dateIso: '2026-11-30', entries, officers: OFFICERS });
  assert.equal(holiday.status, 'LIBUR');
  assert.equal(holiday.isHoliday, true);
  assert.deepEqual(holiday.roles, []);

  const unset = resolveDutyOfficer({ dateIso: '2026-12-01', entries, officers: OFFICERS });
  assert.equal(unset.status, 'BELUM_DIATUR');
  assert.equal(unset.isUnset, true);
  assert.equal(unset.role, null);
  assert.equal(isWeekendIso('2026-11-29'), true);
});

test('serah terima melewati hari libur ke hari piket berikutnya dan memberi peringatan bila besok belum diatur', () => {
  // Besok (2026-11-30) libur, lusa (2026-12-01) libur, 2026-12-02 petugas 2 piket
  const entriesWithHolidaySkip = [
    makeDutyEntry('2026-11-29', ['PETUGAS_1']),
    makeDutyEntry('2026-11-30', [], true, 'Libur pekanan'),
    makeDutyEntry('2026-12-01', [], true, 'Rapat pimpinan'),
    makeDutyEntry('2026-12-02', ['PETUGAS_2']),
  ];
  const targetSkipped = resolveHandoverTarget({
    todayIso: '2026-11-29',
    entries: entriesWithHolidaySkip,
    officers: OFFICERS,
  });
  assert.equal(targetSkipped.tomorrowStatus, 'LIBUR');
  assert.equal(targetSkipped.targetDate, '2026-12-02');
  assert.equal(targetSkipped.skippedHolidays, 2);
  assert.equal(targetSkipped.recipientDetermined, true);
  assert.deepEqual(targetSkipped.targetDuty.roles, ['PETUGAS_2']);

  // Besok belum diatur sama sekali -> peringatan penerima belum ditentukan
  const targetUnset = resolveHandoverTarget({
    todayIso: '2026-11-29',
    entries: [makeDutyEntry('2026-11-29', ['PETUGAS_1'])],
    officers: OFFICERS,
  });
  assert.equal(targetUnset.tomorrowStatus, 'BELUM_DIATUR');
  assert.equal(targetUnset.recipientDetermined, false);
  assert.ok(targetUnset.warningMessage && targetUnset.warningMessage.includes('belum diatur'));
});

test('pengisian cepat draf (salin minggu lalu, isi hari yang sama, draf bergilir 1-2-3) & alasan perubahan hari ini/besok', () => {
  const savedMap: Record<string, DutyDraftValue> = {
    '2026-11-23': { roles: ['PETUGAS_1'], isHoliday: false, note: 'Senin lalu' },
    '2026-11-24': { roles: ['PETUGAS_2'], isHoliday: false, note: '' },
    '2026-11-29': { roles: ['PETUGAS_3'], isHoliday: false, note: '' },
  };

  // Salin minggu lalu ke minggu mulai 2026-11-30
  assert.equal(getMondayOfWeekIso('2026-12-02'), '2026-11-30');
  const copiedDraft = copyPreviousWeekToDraft({
    targetWeekStartIso: '2026-11-30',
    savedMap,
    draftMap: { ...savedMap },
  });
  assert.deepEqual(copiedDraft['2026-11-30']?.roles, ['PETUGAS_1']);
  assert.equal(copiedDraft['2026-11-30']?.note, 'Senin lalu');
  assert.deepEqual(copiedDraft['2026-12-01']?.roles, ['PETUGAS_2']);

  // Isi seluruh hari Senin (1) di bulan Desember 2026 dengan Petugas 1
  const mondayDraft = fillWeekdayInMonthToDraft({
    year: 2026,
    monthIndex0: 11, // Desember
    weekday0To6: 1, // Senin
    roles: ['PETUGAS_1'],
    isHoliday: false,
    note: 'Piket Senin',
    draftMap: {},
  });
  assert.deepEqual(mondayDraft['2026-12-07']?.roles, ['PETUGAS_1']);
  assert.deepEqual(mondayDraft['2026-12-14']?.roles, ['PETUGAS_1']);
  assert.equal(mondayDraft['2026-12-08'], undefined);

  // Draf bergilir 1-2-3
  const rotDraft = fillSequentialDraft123({
    year: 2026,
    monthIndex0: 11,
    draftMap: {},
  });
  assert.deepEqual(rotDraft['2026-12-01']?.roles, ['PETUGAS_1']);
  assert.deepEqual(rotDraft['2026-12-02']?.roles, ['PETUGAS_2']);
  assert.deepEqual(rotDraft['2026-12-03']?.roles, ['PETUGAS_3']);
  assert.deepEqual(rotDraft['2026-12-04']?.roles, ['PETUGAS_1']);

  // Deteksi perubahan hari ini atau besok membutuhkan alasan
  const diffSensitive = detectDutyDraftChanges({
    todayIso: '2026-11-29',
    tomorrowIso: '2026-11-30',
    savedMap,
    draftMap: {
      ...savedMap,
      '2026-11-30': { roles: ['PETUGAS_2'], isHoliday: false, note: 'Pengganti' },
    },
  });
  assert.equal(diffSensitive.requiresReason, true);
  assert.deepEqual(diffSensitive.affectedSensitiveDates, ['2026-11-30']);

  const diffFutureOnly = detectDutyDraftChanges({
    todayIso: '2026-11-29',
    tomorrowIso: '2026-11-30',
    savedMap,
    draftMap: {
      ...savedMap,
      '2026-12-05': { roles: ['PETUGAS_2'], isHoliday: false, note: '' },
    },
  });
  assert.equal(diffFutureOnly.requiresReason, false);
});

test('penyaringan tugas belum selesai hari ini: semua selesai tidak memicu panel', () => {
  const allDone = [
    makeSchedule({ id: 1, tanggal: '2026-11-29', status: 'SELESAI' }),
    makeSchedule({ id: 2, tanggal: '2026-11-30', status: 'TERJADWAL' }),
  ];
  assert.equal(getUnfinishedTasksForDate(allDone, '2026-11-29').length, 0);

  const partial = [
    makeSchedule({ id: 1, tanggal: '2026-11-29', status: 'SELESAI' }),
    makeSchedule({ id: 2, tanggal: '2026-11-29', status: 'BERLANGSUNG', waktuMulai: '10:00' }),
    makeSchedule({ id: 3, tanggal: '2026-11-29', status: 'TERJADWAL', waktuMulai: '08:00' }),
  ];
  const unfinished = getUnfinishedTasksForDate(partial, '2026-11-29');
  assert.deepEqual(
    unfinished.map((t) => t.id),
    [3, 2]
  );
});

test('validasi serah terima: catatan wajib jika memilih Lanjutkan besok, opsional jika Sudah selesai', () => {
  const invalid = validateHandoverSubmissions([
    { scheduleId: 1, decision: 'LANJUTKAN_BESOK', catatan: '  ' },
  ]);
  assert.ok(invalid && invalid.includes('Catatan serah terima wajib diisi'));

  const valid = validateHandoverSubmissions([
    { scheduleId: 1, decision: 'SELESAI', catatan: '' },
    { scheduleId: 2, decision: 'LANJUTKAN_BESOK', catatan: 'Menunggu tanda tangan pengasuh besok pagi' },
  ]);
  assert.equal(valid, null);
});

test('penanda tugas bergeser lebih dari 3 hari & format label limpahan', () => {
  assert.equal(addDaysIso('2026-11-30', 1), '2026-12-01');
  assert.equal(diffDaysIso('2026-11-25', '2026-11-29'), 4);

  const day3 = makeSchedule({ originalTanggal: '2026-11-26', tanggal: '2026-11-29' });
  assert.equal(getTaskOverdueDays(day3), 3);
  assert.equal(isTaskDelayedOver3Days(day3), false);

  const day4 = makeSchedule({ originalTanggal: '2026-11-25', tanggal: '2026-11-29' });
  assert.equal(getTaskOverdueDays(day4), 4);
  assert.equal(isTaskDelayedOver3Days(day4), true);

  assert.equal(
    formatLimpahanLabel('Ustadz Ahmad Fauzan', '2026-11-28'),
    'Limpahan dari Ustadz Ahmad Fauzan, 28 November 2026'
  );
});
