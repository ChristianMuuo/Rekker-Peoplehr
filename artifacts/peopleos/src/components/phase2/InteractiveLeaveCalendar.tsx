import { useState, useMemo, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, Users, Sparkles } from 'lucide-react';
import { apiGet } from '@/lib/api';

interface LeaveRequestItem {
  id: string;
  employeeId: string;
  employeeName: string;
  leaveType: string;
  startDate: string | Date;
  endDate: string | Date;
  days: number;
  reason: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  departmentName?: string;
}

interface EmployeeItem {
  id: string;
  firstName: string;
  lastName: string;
  departmentName: string;
}

export function InteractiveLeaveCalendar() {
  const today = new Date();
  const [currentYear, setCurrentYear] = useState<number>(today.getFullYear());
  const [currentMonth, setCurrentMonth] = useState<number>(today.getMonth());
  const [departmentFilter, setDepartmentFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('approved'); // default approved
  const [viewMode, setViewMode] = useState<'grid' | 'timeline'>('grid');
  const [selectedLeave, setSelectedLeave] = useState<LeaveRequestItem | null>(null);
  const [initializedDefault, setInitializedDefault] = useState(false);

  const leaveRequestsQuery = useQuery({
    queryKey: ['leave-requests-calendar'],
    queryFn: () => apiGet<LeaveRequestItem[]>('/api/leave-requests'),
  });

  const employeesQuery = useQuery({
    queryKey: ['employees-calendar'],
    queryFn: () => apiGet<{ items: EmployeeItem[] }>('/api/employees?pageSize=100'),
  });

  const holidaysQuery = useQuery({
    queryKey: ['leave-holidays-calendar'],
    queryFn: () => apiGet<{ holidays: Array<{ date: string; name: string }> }>('/api/leave/holidays'),
  });

  const requests = Array.isArray(leaveRequestsQuery.data) ? leaveRequestsQuery.data : [];
  const employees = Array.isArray(employeesQuery.data?.items) ? employeesQuery.data.items : [];
  const holidays = Array.isArray(holidaysQuery.data?.holidays) ? holidaysQuery.data.holidays : [];

  // Auto-detect month with leave requests on initial load
  useEffect(() => {
    if (!initializedDefault && requests.length > 0) {
      const firstReq = requests.find((r) => r.status === 'approved') || requests[0];
      if (firstReq) {
        const d = new Date(firstReq.startDate);
        if (!isNaN(d.getTime())) {
          setCurrentYear(d.getUTCFullYear());
          setCurrentMonth(d.getUTCMonth());
          setInitializedDefault(true);
        }
      }
    }
  }, [requests, initializedDefault]);

  // Map employeeId to departmentName
  const empDeptMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const emp of employees) {
      map.set(emp.id, emp.departmentName || 'General');
    }
    return map;
  }, [employees]);

  // Unique departments
  const departments = useMemo(() => {
    const set = new Set<string>();
    for (const emp of employees) {
      if (emp.departmentName) set.add(emp.departmentName);
    }
    for (const req of requests) {
      if (req.departmentName) set.add(req.departmentName);
    }
    return Array.from(set).sort();
  }, [employees, requests]);

  // Days in month calculation
  const daysInMonth = new Date(Date.UTC(currentYear, currentMonth + 1, 0)).getUTCDate();
  const firstDayOfWeek = new Date(Date.UTC(currentYear, currentMonth, 1)).getUTCDay(); // 0 = Sunday

  const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  const prevMonth = () => {
    if (currentMonth === 0) {
      setCurrentMonth(11);
      setCurrentYear(currentYear - 1);
    } else {
      setCurrentMonth(currentMonth - 1);
    }
  };

  const nextMonth = () => {
    if (currentMonth === 11) {
      setCurrentMonth(0);
      setCurrentYear(currentYear + 1);
    } else {
      setCurrentMonth(currentMonth + 1);
    }
  };

  const toIsoDate = (v: string | Date | undefined | null): string => {
    if (!v) return '';
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
  };

  // Filter requests matching selected month/year and filters
  const filteredRequests = useMemo(() => {
    const monthStr = String(currentMonth + 1).padStart(2, '0');
    const prefix = `${currentYear}-${monthStr}`;

    return requests.filter((req) => {
      if (statusFilter && req.status !== statusFilter) return false;
      
      const dept = req.departmentName || empDeptMap.get(req.employeeId) || 'General';
      if (departmentFilter && dept !== departmentFilter) return false;

      const start = toIsoDate(req.startDate);
      const end = toIsoDate(req.endDate);
      if (!start || !end) return false;

      // Check if leave overlaps with current month
      const monthStart = `${prefix}-01`;
      const monthEnd = `${prefix}-${String(daysInMonth).padStart(2, '0')}`;

      return start <= monthEnd && end >= monthStart;
    });
  }, [requests, currentYear, currentMonth, statusFilter, departmentFilter, empDeptMap, daysInMonth]);

  const holidayDatesMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const h of holidays) {
      map.set(h.date, h.name);
    }
    return map;
  }, [holidays]);

  return (
    <section className="surface mb-4 p-4 md:p-5" data-testid="section-interactive-leave-calendar">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <CalendarIcon size={18} className="text-[#C71D1D]" />
            <h2 className="font-display text-base font-semibold text-stone-900">
              Interactive Leave Calendar &amp; Department Timeline
            </h2>
          </div>
          <p className="mt-1 text-xs text-stone-500">
            Visualize approved and pending time-away across departments for {monthNames[currentMonth]} {currentYear}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Jump to March 2026 Demo Month Button */}
          <button
            type="button"
            onClick={() => { setCurrentYear(2026); setCurrentMonth(2); }}
            className="btn btn-secondary min-h-8 px-2.5 text-[11px]"
            title="Jump to March 2026 demo leave records"
            data-testid="button-jump-march-2026"
          >
            <Sparkles size={12} className="text-[#C71D1D]" /> Jump to Mar 2026
          </button>

          {/* Month / Year Navigator */}
          <div className="flex items-center rounded-xl border border-stone-200 bg-white p-1">
            <button
              type="button"
              onClick={prevMonth}
              className="btn btn-ghost min-h-8 px-2.5 text-xs"
              aria-label="Previous month"
              data-testid="button-calendar-prev"
            >
              <ChevronLeft size={14} />
            </button>
            <span className="px-3 text-xs font-bold text-stone-800">
              {monthNames[currentMonth]} {currentYear}
            </span>
            <button
              type="button"
              onClick={nextMonth}
              className="btn btn-ghost min-h-8 px-2.5 text-xs"
              aria-label="Next month"
              data-testid="button-calendar-next"
            >
              <ChevronRight size={14} />
            </button>
          </div>

          {/* Department Filter */}
          <select
            className="field !w-auto min-w-[168px] text-xs"
            value={departmentFilter}
            onChange={(e) => setDepartmentFilter(e.target.value)}
            data-testid="select-calendar-department"
            aria-label="Filter department"
          >
            <option value="">All Departments</option>
            {departments.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>

          {/* Status Filter */}
          <select
            className="field !w-auto min-w-[140px] text-xs"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            data-testid="select-calendar-status"
            aria-label="Filter status"
          >
            <option value="">All Statuses</option>
            <option value="approved">Approved Only</option>
            <option value="pending">Pending Only</option>
          </select>

          {/* View Mode Toggle */}
          <div className="flex rounded-xl border border-stone-200 bg-stone-50 p-1">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`rounded-lg px-3 py-1 text-xs font-bold transition-colors ${
                viewMode === 'grid' ? 'bg-[#C71D1D] text-white shadow-sm' : 'text-stone-600 hover:bg-stone-200'
              }`}
              data-testid="button-view-grid"
            >
              Grid
            </button>
            <button
              type="button"
              onClick={() => setViewMode('timeline')}
              className={`rounded-lg px-3 py-1 text-xs font-bold transition-colors ${
                viewMode === 'timeline' ? 'bg-[#C71D1D] text-white shadow-sm' : 'text-stone-600 hover:bg-stone-200'
              }`}
              data-testid="button-view-timeline"
            >
              Timeline
            </button>
          </div>
        </div>
      </div>

      {/* Calendar Grid View */}
      {viewMode === 'grid' && (
        <div className="mt-4 overflow-x-auto">
          <div className="grid min-w-[680px] grid-cols-7 gap-px overflow-hidden rounded-xl border border-stone-200 bg-stone-200 text-xs">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
              <div key={d} className="bg-stone-100 p-2 text-center font-bold uppercase tracking-wider text-stone-500">
                {d}
              </div>
            ))}

            {/* Blank padding cells before first day */}
            {Array.from({ length: firstDayOfWeek }).map((_, i) => (
              <div key={`blank-${i}`} className="bg-stone-50/60 p-2.5 min-h-24 opacity-40" />
            ))}

            {/* Days of month */}
            {Array.from({ length: daysInMonth }).map((_, index) => {
              const dayNum = index + 1;
              const dateStr = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
              const holidayName = holidayDatesMap.get(dateStr);
              const dayOfWeek = new Date(Date.UTC(currentYear, currentMonth, dayNum)).getUTCDay();
              const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;

              const dayRequests = filteredRequests.filter((req) => {
                const start = toIsoDate(req.startDate);
                const end = toIsoDate(req.endDate);
                return Boolean(start && end) && dateStr >= start && dateStr <= end;
              });

              return (
                <div
                  key={dateStr}
                  className={`bg-white p-2 min-h-28 flex flex-col justify-between transition-colors ${
                    isWeekend ? 'bg-stone-50/70' : ''
                  }`}
                  data-testid={`calendar-day-${dateStr}`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
                        dateStr === new Date().toISOString().slice(0, 10)
                          ? 'bg-[#C71D1D] text-white'
                          : 'text-stone-800'
                      }`}
                    >
                      {dayNum}
                    </span>
                    {holidayName && (
                      <span
                        className="rounded bg-red-50 px-1 py-0.5 text-[8px] font-bold text-[#C71D1D] truncate max-w-[80px]"
                        title={holidayName}
                      >
                        {holidayName}
                      </span>
                    )}
                  </div>

                  <div className="mt-1.5 space-y-1 overflow-y-auto max-h-20 pr-0.5">
                    {dayRequests.map((req) => {
                      const dept = req.departmentName || empDeptMap.get(req.employeeId) || '';
                      return (
                        <button
                          key={`${req.id}-${dateStr}`}
                          type="button"
                          onClick={() => setSelectedLeave(req)}
                          className={`w-full text-left rounded px-1.5 py-0.5 text-[10px] font-semibold truncate transition-transform hover:scale-[1.02] ${
                            req.status === 'approved'
                              ? 'bg-emerald-100 text-emerald-900 border-l-2 border-emerald-600'
                              : 'bg-amber-100 text-amber-900 border-l-2 border-amber-600'
                          }`}
                          title={`${req.employeeName} (${dept}) - ${req.leaveType} leave`}
                        >
                          <span className="font-bold">{req.employeeName}</span>
                          <span className="block text-[8px] opacity-75">{dept}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
          {filteredRequests.length === 0 && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 bg-[#faf8f5] px-4 py-2.5 text-xs text-stone-600">
              <span>
                No {statusFilter || 'leave'} requests scheduled in {monthNames[currentMonth]} {currentYear}
                {departmentFilter ? ` for ${departmentFilter}` : ''}.
              </span>
              {statusFilter !== '' && (
                <button
                  type="button"
                  onClick={() => setStatusFilter('')}
                  className="font-semibold text-[#C71D1D] hover:underline"
                >
                  Show all statuses
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Department Timeline View */}
      {viewMode === 'timeline' && (
        <div className="mt-4 space-y-3">
          {departments.filter((d) => !departmentFilter || d === departmentFilter).map((dept) => {
            const deptRequests = filteredRequests.filter(
              (req) => (req.departmentName || empDeptMap.get(req.employeeId) || 'General') === dept
            );

            if (deptRequests.length === 0) return null;

            return (
              <div key={dept} className="rounded-xl border border-stone-200 bg-white p-3.5">
                <div className="flex items-center justify-between border-b border-stone-100 pb-2">
                  <h3 className="text-xs font-bold text-stone-900 flex items-center gap-1.5">
                    <Users size={13} className="text-[#C71D1D]" /> {dept}
                  </h3>
                  <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[9px] font-bold text-stone-600">
                    {deptRequests.length} active request(s)
                  </span>
                </div>

                <div className="mt-2.5 space-y-2">
                  {deptRequests.map((req) => (
                    <div
                      key={req.id}
                      onClick={() => setSelectedLeave(req)}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-stone-100 bg-[#faf8f5] p-2.5 text-xs cursor-pointer hover:bg-stone-100 transition-colors"
                      data-testid={`timeline-request-${req.id}`}
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <strong className="text-stone-900 font-bold">{req.employeeName}</strong>
                          <span className={`rounded-full px-2 py-0.5 text-[8px] font-bold uppercase ${
                            req.status === 'approved' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                          }`}>
                            {req.status}
                          </span>
                        </div>
                        <p className="mt-0.5 text-stone-500 capitalize text-[11px]">
                          {req.leaveType} leave · {req.days} days · {req.reason}
                        </p>
                      </div>
                      <div className="font-mono text-stone-700 text-[11px] font-semibold">
                        {req.startDate.toString().slice(0, 10)} → {req.endDate.toString().slice(0, 10)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}

          {filteredRequests.length === 0 && (
            <div className="rounded-xl border border-stone-200 bg-white p-6 text-center text-xs text-stone-500">
              No leave requests found matching the current filters for {monthNames[currentMonth]} {currentYear}.
            </div>
          )}
        </div>
      )}

      {/* Leave Detail Modal */}
      {selectedLeave && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/40 p-4 backdrop-blur-[2px]"
          onClick={() => setSelectedLeave(null)}
          data-testid="dialog-leave-details"
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-stone-900">
                Leave Request Details
              </h3>
              <button
                type="button"
                onClick={() => setSelectedLeave(null)}
                className="btn btn-ghost min-h-8 px-2"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="flex justify-between border-b border-stone-100 pb-2">
                <span className="text-stone-500">Employee</span>
                <strong className="text-stone-900">{selectedLeave.employeeName}</strong>
              </div>
              <div className="flex justify-between border-b border-stone-100 pb-2">
                <span className="text-stone-500">Department</span>
                <span className="font-medium text-stone-800">{selectedLeave.departmentName || empDeptMap.get(selectedLeave.employeeId) || 'General'}</span>
              </div>
              <div className="flex justify-between border-b border-stone-100 pb-2">
                <span className="text-stone-500">Leave Type &amp; Status</span>
                <div>
                  <span className="capitalize font-semibold text-stone-800">{selectedLeave.leaveType} leave</span>
                  <span className={`ml-2 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase ${
                    selectedLeave.status === 'approved' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                  }`}>
                    {selectedLeave.status}
                  </span>
                </div>
              </div>
              <div className="flex justify-between border-b border-stone-100 pb-2">
                <span className="text-stone-500">Duration</span>
                <strong className="text-stone-900">{selectedLeave.days} working days</strong>
              </div>
              <div className="flex justify-between border-b border-stone-100 pb-2">
                <span className="text-stone-500">Dates</span>
                <span className="font-mono font-semibold text-stone-800">
                  {selectedLeave.startDate.toString().slice(0, 10)} to {selectedLeave.endDate.toString().slice(0, 10)}
                </span>
              </div>
              <div>
                <span className="block text-stone-500 mb-1">Reason / Context</span>
                <p className="rounded-xl bg-stone-50 p-3 text-stone-700 leading-relaxed">
                  {selectedLeave.reason || 'No additional notes provided.'}
                </p>
              </div>
            </div>

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedLeave(null)}
                className="btn btn-secondary min-h-9 px-4 text-xs"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
