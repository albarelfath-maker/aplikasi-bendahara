import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CalendarClock,
  CheckCircle2,
  Clock,
  Send,
  UserCheck,
} from 'lucide-react';
import { Modal } from './Modal';
import { submitHandover } from '../utils/api';
import { getThemePalette } from '../utils/themeUtils';
import { formatTanggalId } from '../shared/accounting';
import {
  formatLimpahanLabel,
  getIndonesianDayName,
  getTaskOverdueDays,
  isTaskDelayedOver3Days,
  validateHandoverSubmissions,
} from '../shared/handover';
import type {
  DutyAssignmentInfo,
  HandoverTargetInfo,
  ScheduleRecord,
  ThemeColorPreset,
  UserSessionInfo,
} from '../shared/types';

interface HandoverModalProps {
  open: boolean;
  tasks: ScheduleRecord[];
  dutyTomorrow: DutyAssignmentInfo | null;
  handoverTarget?: HandoverTargetInfo | null;
  currentUser: UserSessionInfo;
  accentColor?: ThemeColorPreset;
  onCancel: () => void;
  onCompleted: () => Promise<void>;
}

type ChoiceMap = Record<number, 'SELESAI' | 'LANJUTKAN_BESOK' | ''>;
type NoteMap = Record<number, string>;

export function HandoverModal({
  open,
  tasks,
  dutyTomorrow,
  handoverTarget,
  currentUser,
  accentColor,
  onCancel,
  onCompleted,
}: HandoverModalProps) {
  const palette = getThemePalette(accentColor);
  const [choices, setChoices] = useState<ChoiceMap>({});
  const [notes, setNotes] = useState<NoteMap>({});
  const [catatanUmum, setCatatanUmum] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    const initChoices: ChoiceMap = {};
    const initNotes: NoteMap = {};
    for (const t of tasks) {
      initChoices[t.id] = '';
      initNotes[t.id] = '';
    }
    setChoices(initChoices);
    setNotes(initNotes);
    setCatatanUmum('');
    setError(null);
  }, [open, tasks]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const payloadItems = tasks.map((t) => ({
      scheduleId: t.id,
      decision: (choices[t.id] || '') as 'SELESAI' | 'LANJUTKAN_BESOK',
      catatan: (notes[t.id] || '').trim(),
    }));

    const validationErr = validateHandoverSubmissions(payloadItems);
    if (validationErr) {
      setError(validationErr);
      return;
    }

    setSubmitting(true);
    try {
      await submitHandover({
        items: payloadItems,
        catatanUmum: catatanUmum.trim(),
      });
      await onCompleted();
    } catch (err) {
      setError((err as Error).message || 'Gagal menyimpan serah terima tugas.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={open}
      title="Serah Terima Tugas Harian"
      subtitle="Terdapat agenda/tugas hari ini yang belum selesai sebelum pergantian petugas."
      onClose={onCancel}
      maxWidthClass="max-w-2xl"
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div
          className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
            handoverTarget && !handoverTarget.recipientDetermined
              ? 'bg-amber-50/85 dark:bg-amber-950/35 border-amber-300 dark:border-amber-800'
              : 'bg-emerald-50/80 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-800'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {handoverTarget && !handoverTarget.recipientDetermined ? (
              <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
            ) : (
              <UserCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
            )}
            <div className="text-xs">
              {handoverTarget && !handoverTarget.recipientDetermined ? (
                <>
                  <p className="text-amber-900 dark:text-amber-200 font-semibold">
                    Penerima Serah Terima Belum Ditentukan
                  </p>
                  <p className="text-amber-800 dark:text-amber-300 mt-0.5">
                    Jadwal piket besok belum diatur oleh Petugas 3. Tugas yang dilanjutkan tetap tersimpan ke{' '}
                    {formatTanggalId(handoverTarget.targetDate)} agar dapat diterima petugas berikutnya.
                  </p>
                </>
              ) : handoverTarget?.tomorrowStatus === 'LIBUR' && handoverTarget.recipientDetermined ? (
                <>
                  <p className="text-emerald-900 dark:text-emerald-200 font-semibold">
                    Besok Libur — Dilimpahkan ke Hari Piket Berikutnya
                  </p>
                  <p className="text-emerald-800 dark:text-emerald-300 mt-0.5">
                    {handoverTarget.targetDuty.namaLengkap} · {getIndonesianDayName(handoverTarget.targetDate)},{' '}
                    {formatTanggalId(handoverTarget.targetDate)}
                  </p>
                </>
              ) : (
                <>
                  <p className="text-emerald-900 dark:text-emerald-200 font-semibold">
                    Penerima Otomatis (Petugas Piket Besok)
                  </p>
                  <p className="text-emerald-800 dark:text-emerald-300 mt-0.5">
                    {handoverTarget?.targetDuty
                      ? `${handoverTarget.targetDuty.namaLengkap} · ${formatTanggalId(handoverTarget.targetDate)}`
                      : dutyTomorrow && !dutyTomorrow.isUnset && !dutyTomorrow.isHoliday
                      ? `${dutyTomorrow.namaLengkap} · ${formatTanggalId(dutyTomorrow.tanggal)}`
                      : 'Penerima serah terima belum ditentukan'}
                  </p>
                </>
              )}
            </div>
          </div>
          <span
            className={`text-[11px] font-medium shrink-0 ${
              handoverTarget && !handoverTarget.recipientDetermined
                ? 'text-amber-800 dark:text-amber-300'
                : 'text-emerald-800 dark:text-emerald-300'
            }`}
          >
            Diserahkan oleh: <strong>{currentUser.namaLengkap}</strong>
          </span>
        </div>

        {error && (
          <div
            role="alert"
            className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300"
          >
            {error}
          </div>
        )}

        <div className="space-y-3 max-h-[48vh] overflow-y-auto pr-1">
          {tasks.map((task) => {
            const choice = choices[task.id] || '';
            const note = notes[task.id] || '';
            const overdueDays = getTaskOverdueDays(task);
            const over3Days = isTaskDelayedOver3Days(task);

            return (
              <div
                key={task.id}
                data-testid={`handover-task-${task.id}`}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        {task.kodeJadwal}
                      </span>
                      <span className="text-[11px] text-slate-500 inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {task.waktuMulai}–{task.waktuSelesai}
                      </span>
                      {task.belumDiserahkan && (
                        <span className="px-2 py-0.5 rounded bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 text-[10px] font-semibold">
                          Belum diserahkan
                        </span>
                      )}
                      {over3Days && (
                        <span className="px-2 py-0.5 rounded bg-rose-600 text-white text-[10px] font-semibold inline-flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3" />
                          Tertunda {overdueDays} Hari (&gt; 3 Hari)
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-1">
                      {task.namaKegiatan}
                    </p>
                    {task.limpahanDariNama && task.limpahanDariTanggal && (
                      <p className="text-[11px] text-amber-700 dark:text-amber-300 mt-0.5">
                        {formatLimpahanLabel(task.limpahanDariNama, task.limpahanDariTanggal)}
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setChoices((prev) => ({ ...prev, [task.id]: 'SELESAI' }))}
                    className={`px-3 py-2 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                      choice === 'SELESAI'
                        ? 'bg-emerald-600 border-emerald-600 text-white'
                        : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Sudah selesai
                  </button>
                  <button
                    type="button"
                    onClick={() => setChoices((prev) => ({ ...prev, [task.id]: 'LANJUTKAN_BESOK' }))}
                    className={`px-3 py-2 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                      choice === 'LANJUTKAN_BESOK'
                        ? 'bg-amber-700 border-amber-700 text-white'
                        : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5" />
                    Lanjutkan besok
                  </button>
                </div>

                <div>
                  <label
                    htmlFor={`handover-note-${task.id}`}
                    className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1"
                  >
                    {choice === 'LANJUTKAN_BESOK'
                      ? 'Catatan Serah Terima (Wajib diisi untuk tugas yang dilanjutkan besok) *'
                      : 'Catatan Serah Terima (Opsional)'}
                  </label>
                  <textarea
                    id={`handover-note-${task.id}`}
                    rows={2}
                    value={note}
                    onChange={(e) => setNotes((prev) => ({ ...prev, [task.id]: e.target.value }))}
                    placeholder={
                      choice === 'LANJUTKAN_BESOK'
                        ? 'Jelaskan progres terakhir, berkas yang perlu ditindaklanjuti besok...'
                        : 'Tambahkan keterangan singkat bila diperlukan...'
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            );
          })}
        </div>

        <div>
          <label
            htmlFor="handover-general-note"
            className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
          >
            Catatan Umum Pergantian Piket (Opsional)
          </label>
          <input
            id="handover-general-note"
            type="text"
            value={catatanUmum}
            onChange={(e) => setCatatanUmum(e.target.value)}
            placeholder="Contoh: Kunci laci kas disimpan di tempat biasa..."
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
        </div>

        <div className="p-2.5 rounded-lg bg-slate-100 dark:bg-slate-800/70 text-[11px] text-slate-600 dark:text-slate-400 flex items-center gap-2">
          <CalendarClock className="w-4 h-4 shrink-0 text-slate-500" />
          <span>
            Penguncian otomatis 15 menit tetap berjalan jika layar ditinggalkan tanpa aktivitas.
          </span>
        </div>

        <div className="pt-1 flex flex-wrap items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            Kembali Bekerja
          </button>
          <button
            type="submit"
            disabled={submitting}
            className={`px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 ${palette.primaryButton}`}
          >
            <Send className="w-3.5 h-3.5" />
            {submitting ? 'Menyimpan Serah Terima...' : 'Simpan Serah Terima & Ganti Petugas'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
