import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bell, CalendarClock, CheckCheck, Clock, MapPin, User } from 'lucide-react';
import { formatTanggalId } from '../shared/accounting';
import type { ScheduleRecord, UserSessionInfo } from '../shared/types';

interface AgendaNotificationBellProps {
  schedules: ScheduleRecord[];
  user: UserSessionInfo;
  onNavigateToSchedule: () => void;
}

type AgendaUrgency = 'TERLAMBAT' | 'HARI_INI' | 'MENDATANG';

interface AgendaAlertItem {
  schedule: ScheduleRecord;
  urgency: AgendaUrgency;
  daysDiff: number;
}

function getLocalIsoDate(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function classifyUpcomingSchedules(schedules: ScheduleRecord[]): AgendaAlertItem[] {
  const todayStr = getLocalIsoDate(0);
  const nextWeekStr = getLocalIsoDate(7);
  const todayUtc = new Date(`${todayStr}T00:00:00Z`).getTime();

  const list: AgendaAlertItem[] = [];
  for (const sch of schedules) {
    if (sch.status === 'SELESAI' || sch.status === 'DITUNDA') continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(sch.tanggal)) continue;
    const itemUtc = new Date(`${sch.tanggal}T00:00:00Z`).getTime();
    const daysDiff = Math.round((itemUtc - todayUtc) / (1000 * 60 * 60 * 24));

    if (sch.tanggal < todayStr) {
      list.push({ schedule: sch, urgency: 'TERLAMBAT', daysDiff });
    } else if (sch.tanggal === todayStr) {
      list.push({ schedule: sch, urgency: 'HARI_INI', daysDiff: 0 });
    } else if (sch.tanggal <= nextWeekStr) {
      list.push({ schedule: sch, urgency: 'MENDATANG', daysDiff });
    }
  }

  const order: Record<AgendaUrgency, number> = { TERLAMBAT: 0, HARI_INI: 1, MENDATANG: 2 };
  list.sort((a, b) => {
    const uDiff = order[a.urgency] - order[b.urgency];
    if (uDiff !== 0) return uDiff;
    if (a.schedule.tanggal !== b.schedule.tanggal) {
      return a.schedule.tanggal.localeCompare(b.schedule.tanggal);
    }
    return a.schedule.waktuMulai.localeCompare(b.schedule.waktuMulai);
  });

  return list;
}

export function AgendaNotificationBell({
  schedules,
  user,
  onNavigateToSchedule,
}: AgendaNotificationBellProps) {
  const storageKey = `nha_read_sched_notif_${user.id}`;
  const [open, setOpen] = useState(false);
  const [readIds, setReadIds] = useState<number[]>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((n) => typeof n === 'number') : [];
    } catch {
      return [];
    }
  });
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      const parsed = raw ? JSON.parse(raw) : [];
      setReadIds(Array.isArray(parsed) ? parsed.filter((n) => typeof n === 'number') : []);
    } catch {
      setReadIds([]);
    }
  }, [storageKey]);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const alerts = useMemo(() => classifyUpcomingSchedules(schedules), [schedules]);
  const readSet = useMemo(() => new Set(readIds), [readIds]);
  const unreadAlerts = useMemo(
    () => alerts.filter((item) => !readSet.has(item.schedule.id)),
    [alerts, readSet]
  );

  function saveReadIds(next: number[]) {
    setReadIds(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // Abaikan jika penyimpanan lokal penuh
    }
  }

  function markOneRead(id: number) {
    if (readSet.has(id)) return;
    saveReadIds([...readIds, id]);
  }

  function markAllRead() {
    const merged = Array.from(new Set([...readIds, ...alerts.map((a) => a.schedule.id)]));
    saveReadIds(merged);
  }

  const hasOverdueOrToday = unreadAlerts.some(
    (a) => a.urgency === 'TERLAMBAT' || a.urgency === 'HARI_INI'
  );

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={`Notifikasi Jadwal & Agenda (${unreadAlerts.length} belum dibaca)`}
        aria-expanded={open}
        title="Notifikasi Jadwal & Agenda"
        className="relative p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
      >
        <Bell className="w-4 h-4" />
        {unreadAlerts.length > 0 && (
          <span
            className={`absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold text-white flex items-center justify-center shadow-xs ${
              hasOverdueOrToday ? 'bg-rose-600' : 'bg-amber-600'
            }`}
          >
            {unreadAlerts.length > 9 ? '9+' : unreadAlerts.length}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Daftar Notifikasi Agenda Pondok"
          className="fixed sm:absolute right-3 sm:right-0 top-16 sm:top-full sm:mt-2 w-[calc(100vw-1.5rem)] sm:w-96 max-w-[26rem] rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl z-50 overflow-hidden"
        >
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-800/40">
            <div className="flex items-center gap-2 min-w-0">
              <CalendarClock className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                  Notifikasi Agenda & Jadwal
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  Akun aktif: {user.namaLengkap}
                </p>
              </div>
            </div>
            {unreadAlerts.length > 0 && (
              <button
                type="button"
                onClick={markAllRead}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 whitespace-nowrap"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                Tandai Dibaca
              </button>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {alerts.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Tidak ada agenda mendesak dalam 7 hari ke depan.
                </p>
                <p className="text-[11px] text-slate-400 mt-1">
                  Jadwal yang berstatus Terjadwal atau Berlangsung akan tampil di sini.
                </p>
              </div>
            ) : (
              alerts.map(({ schedule, urgency, daysDiff }) => {
                const isRead = readSet.has(schedule.id);
                const badgeClass =
                  urgency === 'TERLAMBAT'
                    ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                    : urgency === 'HARI_INI'
                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                      : 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300';
                const badgeText =
                  urgency === 'TERLAMBAT'
                    ? `Terlambat ${Math.abs(daysDiff)} hr`
                    : urgency === 'HARI_INI'
                      ? 'Hari Ini'
                      : `${daysDiff} hr lagi`;

                return (
                  <div
                    key={schedule.id}
                    className={`px-4 py-3 transition-colors ${
                      isRead
                        ? 'bg-white dark:bg-slate-900 opacity-75'
                        : 'bg-emerald-50/35 dark:bg-emerald-950/15'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold ${badgeClass}`}>
                        {badgeText}
                      </span>
                      {!isRead ? (
                        <button
                          type="button"
                          onClick={() => markOneRead(schedule.id)}
                          className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap"
                        >
                          Tandai dibaca
                        </button>
                      ) : (
                        <span className="text-[10px] text-slate-400">Sudah dibaca</span>
                      )}
                    </div>
                    <p className="mt-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                      {schedule.namaKegiatan}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {formatTanggalId(schedule.tanggal)} ({schedule.waktuMulai})
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <User className="w-3 h-3" />
                        {schedule.penanggungJawab}
                      </span>
                      {schedule.lokasi && (
                        <span className="inline-flex items-center gap-1 truncate max-w-full">
                          <MapPin className="w-3 h-3 shrink-0" />
                          {schedule.lokasi}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex items-center justify-between">
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {alerts.length} agenda aktif
            </span>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onNavigateToSchedule();
              }}
              className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
            >
              Buka Jadwal Kegiatan →
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
