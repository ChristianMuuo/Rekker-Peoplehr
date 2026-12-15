import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Clock, Plus, ShieldCheck, Trash2, Users, X } from 'lucide-react';
import { apiDelete, apiGet, apiPost } from '@/lib/api';

interface HolidayItem {
  date: string;
  name: string;
  sourceNote?: string;
}

interface CoverageItem {
  departmentId: string;
  departmentName: string;
  availableCount?: number;
  activeCount?: number;
  onLeaveCount?: number;
}

export function LeaveCoverageAndCalendarPanel({ canManageSettings }: { canManageSettings: boolean }) {
  const qc = useQueryClient();
  const [calModalOpen, setCalModalOpen] = useState(false);
  const [holidayModalOpen, setHolidayModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [holidaySaving, setHolidaySaving] = useState(false);
  const [holidayError, setHolidayError] = useState<string | null>(null);

  const calendarsQuery = useQuery({
    queryKey: ['work-calendars'],
    queryFn: () => apiGet<{ orgTimezone?: string; items: Array<{ name?: string; timezone?: string; restDays?: number[]; holidays?: HolidayItem[]; publicHolidays?: string[] }> }>('/api/peopleos/work-calendars'),
  });

  const holidaysQuery = useQuery({
    queryKey: ['leave-holidays'],
    queryFn: () => apiGet<{ holidays: HolidayItem[]; total: number; editableNote: string }>('/api/leave/holidays'),
  });

  const coverageQuery = useQuery({
    queryKey: ['leave-department-coverage'],
    queryFn: () => apiGet<{ items: CoverageItem[] }>('/api/leave/department-coverage'),
  });

  const calendars = calendarsQuery.data?.items ?? [];
  const defaultCal = calendars[0];
  const holidays = holidaysQuery.data?.holidays ?? [];

  const saveCalendar = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSaving(true);
    const fd = new FormData(e.currentTarget);
    const holidaysRaw = String(fd.get('publicHolidays') ?? '');
    const holidayDates = holidaysRaw
      .split(/[\n,]/)
      .map((s) => s.trim())
      .filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s));
    const workdays = [1, 2, 3, 4, 5];
    if (fd.get('restSat') !== 'on') workdays.push(6);
    if (fd.get('restSun') !== 'on') workdays.unshift(0);

    try {
      await apiPost('/api/peopleos/work-calendars', {
        name: String(fd.get('name') ?? 'Kenya HQ Work Calendar'),
        timezone: String(fd.get('timezone') ?? 'Africa/Nairobi'),
        workdays,
        holidays: holidayDates.map((date) => ({ date, name: 'Public Holiday' })),
        shiftStartTime: '08:00',
        shiftEndTime: '17:00',
        isDefault: true,
      });
      setCalModalOpen(false);
      void qc.invalidateQueries({ queryKey: ['work-calendars'] });
      void qc.invalidateQueries({ queryKey: ['leave-holidays'] });
    } finally {
      setSaving(false);
    }
  };

  const handleAddHoliday = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setHolidaySaving(true);
    setHolidayError(null);
    const fd = new FormData(e.currentTarget);
    try {
      await apiPost('/api/leave/holidays', {
        date: String(fd.get('date') ?? ''),
        name: String(fd.get('name') ?? '').trim(),
        sourceNote: String(fd.get('sourceNote') ?? '').trim() || undefined,
      });
      setHolidayModalOpen(false);
      void qc.invalidateQueries({ queryKey: ['leave-holidays'] });
      void qc.invalidateQueries({ queryKey: ['work-calendars'] });
    } catch (err) {
      setHolidayError(err instanceof Error ? err.message : 'Unable to save public holiday.');
    } finally {
      setHolidaySaving(false);
    }
  };

  const handleDeleteHoliday = async (date: string) => {
    try {
      await apiDelete(`/api/leave/holidays/${date}`);
      void qc.invalidateQueries({ queryKey: ['leave-holidays'] });
      void qc.invalidateQueries({ queryKey: ['work-calendars'] });
    } catch (err) {
      setHolidayError(err instanceof Error ? err.message : 'Unable to delete holiday.');
    }
  };

  return (
    <div className="mb-4 space-y-4">
      <section className="surface p-4 md:p-5" data-testid="section-leave-calendars-coverage">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-stone-900">
              Work Calendar, Kenya 2026 Public Holidays &amp; Department Coverage
            </h2>
            <p className="mt-1 text-xs text-stone-500">
              Timezone: <strong>{calendarsQuery.data?.orgTimezone ?? defaultCal?.timezone ?? 'Africa/Nairobi'}</strong> · Rest days and gazetted Kenya public holidays are excluded from deducted working days.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {canManageSettings && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setHolidayError(null);
                    setHolidayModalOpen(true);
                  }}
                  className="btn btn-secondary min-h-8 px-3 text-xs"
                  data-testid="button-add-kenya-holiday"
                >
                  <Plus size={13} /> Add Holiday
                </button>
                <button
                  type="button"
                  onClick={() => setCalModalOpen(true)}
                  className="btn btn-secondary min-h-8 px-3 text-xs"
                  data-testid="button-configure-work-calendar"
                >
                  <CalendarDays size={13} /> Configure Work Calendar
                </button>
              </>
            )}
          </div>
        </div>

        <div className="mt-4 grid gap-3 lg:grid-cols-3">
          <div className="rounded-xl border border-stone-200 bg-[#faf8f5] p-3.5 text-xs">
            <div className="flex items-center gap-2 font-semibold text-stone-800">
              <Users size={14} className="text-[#C71D1D]" /> Department Team Coverage Snapshot
            </div>
            {!(coverageQuery.data?.items?.length) ? (
              <p className="mt-2 text-stone-500">
                No department leave overlaps recorded across active teams.
              </p>
            ) : (
              <div className="mt-2 space-y-1.5 tabular-nums">
                {coverageQuery.data.items.slice(0, 6).map((c) => (
                  <div key={c.departmentId} className="flex items-center justify-between">
                    <span className="font-medium text-stone-700">{c.departmentName}</span>
                    <span className="font-mono text-stone-600">
                      {c.availableCount ?? c.activeCount ?? 0} available · {c.onLeaveCount ?? 0} away
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-stone-200 bg-white p-3.5 text-xs" data-testid="card-kenya-holidays">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-semibold text-stone-800">
                <CalendarDays size={14} className="text-[#C71D1D]" /> Public Holidays ({holidays.length})
              </div>
              <span className="text-[10px] font-medium text-stone-400">Kenya / Editable</span>
            </div>
            <div className="mt-2 max-h-36 space-y-1.5 overflow-y-auto pr-1 tabular-nums">
              {holidays.map((h) => (
                <div key={h.date} className="flex items-center justify-between gap-2 border-b border-stone-100 pb-1 last:border-0">
                  <div className="min-w-0">
                    <span className="font-mono text-[11px] font-semibold text-stone-700">{h.date}</span>
                    <span className="ml-2 text-stone-600">{h.name}</span>
                  </div>
                  {canManageSettings && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteHoliday(h.date)}
                      className="text-stone-400 hover:text-[#C71D1D]"
                      aria-label={`Remove ${h.name}`}
                      data-testid={`button-delete-holiday-${h.date}`}
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
              ))}
              {holidays.length === 0 && (
                <p className="text-stone-500">No holidays loaded.</p>
              )}
            </div>
            {holidayError && (
              <p className="mt-2 text-[11px] text-[#9b1c1c]">{holidayError}</p>
            )}
          </div>

          <div className="rounded-xl border border-[#ead4b1] bg-[#fbf3e4] p-3.5 text-xs text-[#6f5a30]">
            <div className="flex items-center gap-2 font-bold">
              <ShieldCheck size={14} /> Kenyan Employment Act Cap 226 §28
            </div>
            <p className="mt-1.5 leading-5">
              {holidaysQuery.data?.editableNote ??
                'Statutory reference notes 21 working days of annual leave after 12 months continuous service. Variable gazetted holidays (such as Eid) are editable by HR.'}
            </p>
            <div className="mt-2 flex items-center gap-2 text-[11px] font-semibold tabular-nums">
              <Clock size={12} /> Holidays Excluded: {holidays.length || (defaultCal?.holidays ?? defaultCal?.publicHolidays ?? []).length}
            </div>
          </div>
        </div>
      </section>

      {holidayModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/40 p-4 backdrop-blur-[2px]"
          onClick={() => setHolidayModalOpen(false)}
          data-testid="dialog-add-holiday"
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-stone-900">
                Add / Update Public Holiday
              </h3>
              <button
                type="button"
                onClick={() => setHolidayModalOpen(false)}
                className="btn btn-ghost min-h-8 px-2"
              >
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleAddHoliday} className="space-y-3 text-xs">
              <label className="block">
                <span className="label">Holiday Date (YYYY-MM-DD)</span>
                <input
                  type="date"
                  name="date"
                  required
                  className="field font-mono"
                  data-testid="input-holiday-date"
                />
              </label>
              <label className="block">
                <span className="label">Holiday Name</span>
                <input
                  name="name"
                  placeholder="e.g. Eid-ul-Fitr (Gazetted)"
                  required
                  className="field"
                  data-testid="input-holiday-name"
                />
              </label>
              <label className="block">
                <span className="label">Gazette / Source Note (Optional)</span>
                <input
                  name="sourceNote"
                  placeholder="Kenya Gazette Notice"
                  className="field"
                />
              </label>
              {holidayError && (
                <p className="text-xs text-[#9b1c1c]">{holidayError}</p>
              )}
              <div className="flex justify-end gap-2 border-t border-stone-100 pt-3">
                <button
                  type="button"
                  onClick={() => setHolidayModalOpen(false)}
                  className="btn btn-secondary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={holidaySaving}
                  className="btn btn-primary"
                  data-testid="button-save-holiday"
                >
                  {holidaySaving ? 'Saving…' : 'Save Holiday'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {calModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/40 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-[520px] rounded-2xl bg-white p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-stone-900">
                Configure Organization Work Calendar
              </h3>
              <button
                type="button"
                onClick={() => setCalModalOpen(false)}
                className="btn btn-ghost min-h-8 px-2"
              >
                <X size={16} />
              </button>
            </div>
            <form onSubmit={saveCalendar} className="space-y-3 text-xs">
              <label className="block">
                <span className="label">Calendar Name</span>
                <input
                  name="name"
                  defaultValue={defaultCal?.name ?? 'Kenya HQ Work Calendar'}
                  required
                  className="field"
                />
              </label>
              <label className="block">
                <span className="label">IANA Timezone</span>
                <input
                  name="timezone"
                  defaultValue={defaultCal?.timezone ?? 'Africa/Nairobi'}
                  required
                  className="field font-mono"
                />
              </label>
              <div className="flex gap-4 py-1">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    name="restSat"
                    defaultChecked={(defaultCal?.restDays ?? [0, 6]).includes(6)}
                  />
                  <span>Saturday Rest Day</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    name="restSun"
                    defaultChecked={(defaultCal?.restDays ?? [0, 6]).includes(0)}
                  />
                  <span>Sunday Rest Day</span>
                </label>
              </div>
              <label className="block">
                <span className="label">Public Holidays (YYYY-MM-DD, comma or newline separated)</span>
                <textarea
                  name="publicHolidays"
                  rows={4}
                  defaultValue={(defaultCal?.publicHolidays ?? holidays.map((h) => h.date)).join('\n')}
                  className="field font-mono"
                />
              </label>
              <div className="flex justify-end gap-2 border-t border-stone-100 pt-3">
                <button
                  type="button"
                  onClick={() => setCalModalOpen(false)}
                  className="btn btn-secondary"
                >
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="btn btn-primary">
                  {saving ? 'Saving…' : 'Save Work Calendar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
