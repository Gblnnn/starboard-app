import Back from '@/components/back';
import { useAuth } from '@/components/AuthProvider';
import { supabase } from '@/lib/supabase';
import { CalendarDays, ChevronDown, Loader2, Save, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

type Employee = {
  device_user_id: string;
  emp_id: string | null;
  name: string;
  emp_type: string | null;
};

type Project = {
  project_code: string;
  project_name: string | null;
  project_in_time: string | null;
  project_out_time: string | null;
};

type Punch = {
  user_id: string;
  punch_time: string;
  punch_type: number | null;
  device_serial: string | null;
};

type SavedTimesheet = {
  employee_code: string;
  date: string;
  project_code: string | null;
  punch_in: string | null;
  punch_out: string | null;
  overtime: number | string | null;
  remarks: string | null;
  status: string | null;
  verify_type: string | null;
  attested_by: string | null;
  machine: string | null;
  verified_by: string | null;
  approved_by: string | null;
  approval: boolean | null;
};

type DayEntry = {
  date: string;
  project_code: string;
  punch_in: string;
  punch_out: string;
  overtime: string;
  remarks: string;
  status: string;
  punches: Punch[];
  saved: SavedTimesheet | null;
};

type SearchableProjectSelectProps = {
  value: string;
  projects: Project[];
  onChange: (value: string) => void;
  disabled?: boolean;
  ariaLabel: string;
};

function SearchableProjectSelect({
  value,
  projects,
  onChange,
  disabled = false,
  ariaLabel,
}: SearchableProjectSelectProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);

  const selectedProject = projects.find((project) => project.project_code === value);
  const filteredProjects = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return projects;
    return projects.filter((project) =>
      `${project.project_code} ${project.project_name ?? ''}`
        .toLowerCase()
        .includes(query),
    );
  }, [projects, search]);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => {
          setSearch('');
          setOpen((current) => !current);
        }}
        className="inline-flex h-10 w-full items-center justify-between gap-2 rounded-md border border-slate-300 bg-white px-3 text-left disabled:bg-slate-100"
      >
        <span className="truncate">
          {selectedProject
            ? `${selectedProject.project_code}${selectedProject.project_name ? ` — ${selectedProject.project_name}` : ''}`
            : 'Select project'}
        </span>
        <ChevronDown size={16} className="shrink-0 text-slate-400" />
      </button>
      {open && (
        <div className="absolute left-0 top-11 z-50 w-full min-w-72 rounded-md border border-slate-200 bg-white p-2 shadow-lg">
          <div className="flex items-center gap-2 rounded-md border border-slate-200 px-2">
            <Search size={14} className="shrink-0 text-slate-400" />
            <input
              autoFocus
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search project code or name..."
              aria-label="Search projects by code or name"
              className="h-8 w-full text-sm outline-none"
            />
          </div>
          <div className="mt-1 max-h-56 overflow-y-auto" role="listbox" aria-label="Projects">
            <button
              type="button"
              role="option"
              aria-selected={!value}
              onClick={() => {
                onChange('');
                setOpen(false);
              }}
              className="w-full rounded px-2 py-2 text-left text-sm hover:bg-slate-50"
            >
              Select project
            </button>
            {filteredProjects.map((project) => (
              <button
                key={project.project_code}
                type="button"
                role="option"
                aria-selected={value === project.project_code}
                onClick={() => {
                  onChange(project.project_code);
                  setOpen(false);
                  setSearch('');
                }}
                className="w-full truncate rounded px-2 py-2 text-left text-sm hover:bg-slate-50"
              >
                {project.project_code}{project.project_name ? ` — ${project.project_name}` : ''}
              </button>
            ))}
            {!filteredProjects.length && (
              <p className="px-2 py-2 text-sm text-slate-400">No matching projects.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

const REMARK_OPTIONS = [
  'Present',
  'Forgot to Punch',
  'Forgot to Punch In',
  'Forgot to Punch Out',
  'Sick Leave',
  'Unpaid Leave',
  'Casual Leave',
  'Emergency Leave',
  'No Device',
  'Half Day',
  'Weekend',
  'Holiday',
];

const todayISO = () =>
  new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' });

const lastDateOfMonth = (date: string) => {
  const [year, month] = date.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${date.slice(0, 7)}-${String(lastDay).padStart(2, '0')}`;
};

const datesBetween = (from: string, to: string): string[] => {
  const dates: string[] = [];
  const current = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  while (current <= end) {
    dates.push(current.toISOString().slice(0, 10));
    current.setUTCDate(current.getUTCDate() + 1);
  }
  return dates;
};

const toDateKey = (value: string): string => {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(parsed);
};

const extractTime = (value: string | null | undefined): string => {
  if (!value) return '';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'Asia/Dubai',
  }).format(parsed);
};

const buildTimestamp = (date: string, time: string): string | null =>
  time ? `${date}T${time}:00+04:00` : null;

const toProjectTime = (value: string | null): string => {
  if (!value) return '';
  const timeOnly = value.match(/^(\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?$/);
  if (timeOnly) return timeOnly[1];
  return extractTime(value);
};

const formatDate = (date: string) =>
  new Date(`${date}T12:00:00`).toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });

const isValidTime = (value: string) => !value || /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);

const calculateTotalHours = (punchIn: string, punchOut: string) => {
  if (!punchIn || !punchOut) return '—';
  const [inHours, inMinutes] = punchIn.split(':').map(Number);
  const [outHours, outMinutes] = punchOut.split(':').map(Number);
  let minutes = outHours * 60 + outMinutes - (inHours * 60 + inMinutes);
  if (minutes < 0) minutes += 24 * 60;
  minutes = Math.max(0, minutes - 60);
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
};

const getRemarkValue = (remarks: string) =>
  REMARK_OPTIONS.includes(remarks) ? remarks : remarks ? 'CUSTOM' : 'NONE';

export default function MonthlyAttendanceEntry() {
  const { userData } = useAuth();
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [dateRange, setDateRange] = useState(() => {
    const today = todayISO();
    return { from: `${today.slice(0, 7)}-01`, to: today };
  });
  const [employeeCode, setEmployeeCode] = useState('');
  const [employeeSearch, setEmployeeSearch] = useState('');
  const [employeePickerOpen, setEmployeePickerOpen] = useState(false);
  const [defaultProjectCode, setDefaultProjectCode] = useState('');
  const [entries, setEntries] = useState<DayEntry[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loadingOptions, setLoadingOptions] = useState(true);
  const [loadingMonth, setLoadingMonth] = useState(false);
  const [saving, setSaving] = useState(false);
  const today = todayISO();
  const maxToDate = dateRange.from
    ? [lastDateOfMonth(dateRange.from), today].sort()[0]
    : today;

  const selectedEmployee = useMemo(
    () => employees.find((employee) => employee.device_user_id === employeeCode),
    [employeeCode, employees],
  );
  const selectedProject = useMemo(
    () => projects.find((project) => project.project_code === defaultProjectCode),
    [defaultProjectCode, projects],
  );
  const filteredEmployees = useMemo(() => {
    const query = employeeSearch.trim().toLowerCase();
    if (!query) return employees;
    return employees.filter((employee) =>
      `${employee.name} ${employee.emp_id ?? ''} ${employee.device_user_id}`
        .toLowerCase()
        .includes(query),
    );
  }, [employeeSearch, employees]);

  useEffect(() => {
    const loadOptions = async () => {
      try {
        const [{ data: employeeData, error: employeeError }, { data: projectData, error: projectError }] =
          await Promise.all([
            supabase
              .from('employees')
              .select('device_user_id, emp_id, name, emp_type')
              .or('status.ilike.active,status.is.null')
              .not('device_user_id', 'is', null)
              .order('name'),
            supabase
              .from('projects')
              .select('project_code, project_name, project_in_time, project_out_time')
              .order('project_code'),
          ]);
        if (employeeError) throw employeeError;
        if (projectError) throw projectError;
        setEmployees((employeeData ?? []) as Employee[]);
        setProjects((projectData ?? []) as Project[]);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Unable to load employees and projects.');
      } finally {
        setLoadingOptions(false);
      }
    };
    void loadOptions();
  }, []);

  const updateEntry = (date: string, patch: Partial<DayEntry>) => {
    setEntries((current) =>
      current.map((entry) => (entry.date === date ? { ...entry, ...patch } : entry)),
    );
  };

  const updateStatus = (entry: DayEntry, status: string) => {
    const project = projects.find((item) => item.project_code === entry.project_code) ?? selectedProject;
    const updates: Partial<DayEntry> = { status };

    if (status === 'absent' || status === 'no status' || status === 'weekend') {
      updates.punch_in = '';
      updates.punch_out = '';
      updates.overtime = '0';
    } else if (status === 'present' || status === 'present with OT' || status === 'holiday') {
      if (!entry.punch_in && !entry.punch_out) {
        updates.punch_in = toProjectTime(project?.project_in_time ?? null) || '08:00';
        updates.punch_out = toProjectTime(project?.project_out_time ?? null) || '17:00';
      }
    }

    if (status === 'weekend' || status === 'holiday') {
      updates.remarks = status === 'holiday' ? 'Holiday' : 'Weekend';
    } else if (status === 'absent' || status === 'no status') {
      updates.remarks = '';
    } else if (entry.remarks === 'Weekend' || entry.remarks === 'Holiday') {
      updates.remarks = '';
    }
    updateEntry(entry.date, updates);
  };

  const loadMonth = async () => {
    const currentToday = todayISO();
    if (!employeeCode || !dateRange.from || !dateRange.to || !defaultProjectCode) {
      toast.error('Select a date range, employee, and project first.');
      return;
    }
    if (
      dateRange.from > dateRange.to ||
      dateRange.from.slice(0, 7) !== dateRange.to.slice(0, 7) ||
      dateRange.from > currentToday ||
      dateRange.to > currentToday
    ) {
      toast.error('Choose a valid date range within one month and not after today.');
      return;
    }
    const dates = datesBetween(dateRange.from, dateRange.to);
    const firstDate = dateRange.from;
    const lastDate = dateRange.to;
    setLoadingMonth(true);
    try {
      const [
        { data: timesheetData, error: timesheetError },
        { data: punchData, error: punchError },
      ] = await Promise.all([
        supabase
          .from('timesheet')
          .select('*')
          .eq('employee_code', employeeCode)
          .gte('date', firstDate)
          .lte('date', lastDate),
        supabase
          .from('punches')
          .select('user_id, punch_time, punch_type, device_serial')
          .eq('user_id', employeeCode)
          .gte('punch_time', `${firstDate}T00:00:00+04:00`)
          .lte('punch_time', `${lastDate}T23:59:59+04:00`)
          .order('punch_time', { ascending: true }),
      ]);
      if (timesheetError) throw timesheetError;
      if (punchError) throw punchError;

      const savedByDate = new Map(
        ((timesheetData ?? []) as SavedTimesheet[]).map((row) => [toDateKey(row.date), row]),
      );
      const punchesByDate = new Map<string, Punch[]>();
      ((punchData ?? []) as Punch[]).forEach((punch) => {
        const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(
          new Date(punch.punch_time),
        );
        const current = punchesByDate.get(date) ?? [];
        current.push(punch);
        punchesByDate.set(date, current);
      });

      setEntries(
        dates.map((date) => {
          const saved = savedByDate.get(date) ?? null;
          const punches = punchesByDate.get(date) ?? [];
          const firstPunch = punches[0] ?? null;
          const lastPunch =
            punches.length > 1 &&
            new Date(punches[punches.length - 1].punch_time).getTime() -
              new Date(punches[0].punch_time).getTime() >
              5 * 60 * 1000
              ? punches[punches.length - 1]
              : null;
          const punchIn = saved
            ? extractTime(saved.punch_in)
            : extractTime(firstPunch?.punch_time);
          const punchOut = saved
            ? extractTime(saved.punch_out)
            : extractTime(lastPunch?.punch_time);

          return {
            date,
            project_code: saved?.project_code || defaultProjectCode,
            punch_in: punchIn,
            punch_out: punchOut,
            overtime: String(saved?.overtime ?? 0),
            remarks: saved?.remarks ?? '',
            status:
              saved?.status ??
              (punchIn || punchOut ? 'present' : 'no status'),
            punches,
            saved,
          };
        }),
      );
      setHasLoaded(true);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to load monthly attendance.');
    } finally {
      setLoadingMonth(false);
    }
  };

  const validateEntries = (): string | null => {
    for (const entry of entries) {
      if (!entry.status || entry.status === 'no status') {
        return `${formatDate(entry.date)}: select an attendance status.`;
      }
      if (entry.status === 'weekend' || entry.status === 'holiday') {
        if (entry.remarks !== (entry.status === 'holiday' ? 'Holiday' : 'Weekend')) {
          return `${formatDate(entry.date)}: the remark must match the selected status.`;
        }
        continue;
      }
      if (entry.status !== 'absent') {
        if (!entry.project_code || entry.project_code === 'UNASSIGNED') {
          return `${formatDate(entry.date)}: select a project.`;
        }
        if (!entry.punch_in || !entry.punch_out) {
          return `${formatDate(entry.date)}: both punch times are required.`;
        }
      }
      if (!isValidTime(entry.punch_in) || !isValidTime(entry.punch_out)) {
        return `${formatDate(entry.date)}: enter punch times in HH:MM format.`;
      }
      const needsRemark =
        entry.status === 'absent' ||
        ((entry.status === 'present' || entry.status === 'present with OT') &&
          entry.punches.length < 2);
      if (
        needsRemark &&
        (!entry.remarks.trim() || entry.remarks === 'Custom: ')
      ) {
        return `${formatDate(entry.date)}: a remark is required.`;
      }
      if (
        selectedEmployee?.emp_type === 'staff' &&
        Number(entry.overtime) > 0
      ) {
        return `${formatDate(entry.date)}: overtime is not available for staff.`;
      }
      if (!Number.isFinite(Number(entry.overtime)) || Number(entry.overtime) < 0 || Number(entry.overtime) > 24) {
        return `${formatDate(entry.date)}: overtime must be between 0 and 24 hours.`;
      }
    }
    return null;
  };

  const saveMonth = async () => {
    if (!entries.length || !selectedEmployee) {
      toast.error('Load an employee date range before saving.');
      return;
    }
    const validationError = validateEntries();
    if (validationError) {
      toast.error(validationError);
      return;
    }

    setSaving(true);
    try {
      for (const entry of entries) {
        const isWeekendOrHoliday = entry.status === 'weekend' || entry.status === 'holiday';
        const machineCodes = [...new Set(entry.punches.map((punch) => punch.device_serial).filter(Boolean))];
        const machine = machineCodes.join('/') || entry.saved?.machine || null;
        const payload = {
          date: entry.date,
          employee_code: employeeCode,
          project_code: entry.project_code || null,
          punch_in: buildTimestamp(entry.date, entry.punch_in),
          punch_out: buildTimestamp(entry.date, entry.punch_out),
          overtime: Number(entry.overtime) || 0,
          verify_type: 'Manual Input',
          attested_by: machine || userData?.email || 'Timekeeper',
          machine,
          verified_by: userData?.email || null,
          approved_by: userData?.email || null,
          approval: isWeekendOrHoliday,
          remarks: entry.remarks.startsWith('Custom: ')
            ? entry.remarks.substring(8).trim() || null
            : entry.remarks.trim() || null,
          status: entry.status,
          last_updated: new Date().toISOString(),
        };

        const result = await supabase
          .from('timesheet')
          .upsert(payload, { onConflict: 'employee_code,date' });
        if (result.error) {
          throw new Error(`${entry.date}: ${result.error.message}`);
        }
      }
      toast.success(
        `Saved attendance for ${selectedEmployee.name} from ${dateRange.from} to ${dateRange.to}.`,
      );
      await loadMonth();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to save monthly attendance.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <Back fixed top={0} left={0} blurBG title="Monthly Attendance Entry" icon={<CalendarDays size={20} />} />
      <main className="mx-auto w-full max-w-[1600px] px-4 pb-8 pt-20">
        <section className="mb-5 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="grid gap-4 md:grid-cols-5">
            <label className="text-sm font-medium text-slate-700">
              From date
              <input
                type="date"
                value={dateRange.from}
                max={today}
                onChange={(event) => {
                  const from = event.target.value;
                  if (!from) {
                    setDateRange({ from: '', to: '' });
                    setHasLoaded(false);
                    return;
                  }
                  if (from > today) return;
                  const rangeEnd = [lastDateOfMonth(from), today].sort()[0];
                  setDateRange((current) => {
                    const candidateTo =
                      current.to.slice(0, 7) === from.slice(0, 7)
                        ? current.to
                        : rangeEnd;
                    return {
                      from,
                      to: candidateTo < from
                        ? from
                        : candidateTo > rangeEnd ? rangeEnd : candidateTo,
                    };
                  });
                  setHasLoaded(false);
                }}
                className="mt-1 block h-10 w-full rounded-md border border-slate-300 bg-white px-3"
              />
            </label>
            <label className="text-sm font-medium text-slate-700">
              To date
              <input
                type="date"
                value={dateRange.to}
                min={dateRange.from || undefined}
                max={maxToDate}
                disabled={!dateRange.from}
                onChange={(event) => {
                  const to = event.target.value;
                  if (
                    to &&
                    (to < dateRange.from ||
                      to > maxToDate ||
                      to.slice(0, 7) !== dateRange.from.slice(0, 7))
                  ) return;
                  setDateRange((current) => ({ ...current, to }));
                  setHasLoaded(false);
                }}
                className="mt-1 block h-10 w-full rounded-md border border-slate-300 bg-white px-3 disabled:bg-slate-100"
              />
            </label>
            <div className="text-sm font-medium text-slate-700">
              <span>Employee</span>
              <div className="relative mt-1">
                <button
                  type="button"
                  aria-haspopup="listbox"
                  aria-expanded={employeePickerOpen}
                  disabled={loadingOptions}
                  onClick={() => {
                    setEmployeeSearch('');
                    setEmployeePickerOpen((open) => !open);
                  }}
                  className="inline-flex h-10 w-full items-center justify-between gap-2 rounded-md border border-slate-300 bg-white px-3 text-left disabled:bg-slate-100"
                >
                  <span className="truncate">
                    {selectedEmployee
                      ? `${selectedEmployee.name}${selectedEmployee.emp_id ? ` [${selectedEmployee.emp_id}]` : ''}`
                      : 'Select employee'}
                  </span>
                  <ChevronDown size={16} className="shrink-0 text-slate-400" />
                </button>
                {employeePickerOpen && (
                  <div className="absolute left-0 top-11 z-30 w-full rounded-md border border-slate-200 bg-white p-2 shadow-lg">
                    <div className="flex items-center gap-2 rounded-md border border-slate-200 px-2">
                      <Search size={14} className="shrink-0 text-slate-400" />
                      <input
                        autoFocus
                        value={employeeSearch}
                        onChange={(event) => setEmployeeSearch(event.target.value)}
                        placeholder="Search name or employee ID..."
                        aria-label="Search employees by name or employee ID"
                        className="h-8 w-full text-sm outline-none"
                      />
                    </div>
                    <div className="mt-1 max-h-56 overflow-y-auto" role="listbox" aria-label="Employees">
                      {filteredEmployees.map((employee) => (
                        <button
                          key={employee.device_user_id}
                          type="button"
                          role="option"
                          aria-selected={employeeCode === employee.device_user_id}
                          onClick={() => {
                            setEmployeeCode(employee.device_user_id);
                            setEmployeePickerOpen(false);
                            setEmployeeSearch('');
                            setHasLoaded(false);
                          }}
                          className="w-full truncate rounded px-2 py-2 text-left text-sm hover:bg-slate-50"
                        >
                          {employee.name}{employee.emp_id ? ` [${employee.emp_id}]` : ''}
                        </button>
                      ))}
                      {!filteredEmployees.length && (
                        <p className="px-2 py-2 text-sm text-slate-400">No matching employees.</p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
            <div className="text-sm font-medium text-slate-700">
              <span>Default project</span>
              <div className="mt-1">
                <SearchableProjectSelect
                  value={defaultProjectCode}
                  projects={projects}
                  onChange={(projectCode) => {
                    setDefaultProjectCode(projectCode);
                    setHasLoaded(false);
                  }}
                  disabled={loadingOptions}
                  ariaLabel="Select default project"
                />
              </div>
            </div>
            <div className="flex items-end">
              <button
                type="button"
                onClick={loadMonth}
                disabled={loadingOptions || loadingMonth}
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-slate-900 px-4 text-sm font-semibold text-white disabled:opacity-50"
              >
                {loadingMonth ? <Loader2 size={16} className="animate-spin" /> : <CalendarDays size={16} />}
                Load dates
              </button>
            </div>
          </div>
          {selectedEmployee && (
            <p className="mt-3 text-xs text-slate-500">
              {selectedEmployee.name} · {selectedEmployee.device_user_id} · {selectedEmployee.emp_type || 'Employee'}
            </p>
          )}
        </section>

        {hasLoaded && (
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <div
              className="border-b border-slate-200 px-4 py-3"
              style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}
            >
              <div>
                <h2 className="font-semibold text-slate-900">Daily attendance</h2>
                <p className="text-xs text-slate-500">
                  {entries.length} dates · existing records are edited and missing records are inserted
                </p>
              </div>
              <button
                type="button"
                onClick={saveMonth}
                disabled={saving || loadingMonth}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-emerald-700 px-4 text-sm font-semibold text-white disabled:opacity-50"
              >
                {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                {saving ? 'Saving…' : 'Save dates'}
              </button>
            </div>
            <div className="max-h-[calc(100vh-250px)] overflow-auto">
              <table className="min-w-[1450px] w-full border-collapse text-sm">
                <thead className="sticky top-0 z-10 bg-slate-100 text-left text-xs uppercase text-slate-600">
                  <tr>
                    <th className="px-3 py-3">Date</th>
                    <th className="min-w-52 px-3 py-3">Punch details</th>
                    <th className="px-3 py-3">Status</th>
                    <th className="px-3 py-3">Punch in</th>
                    <th className="px-3 py-3">Punch out</th>
                    <th className="px-3 py-3">Total hours</th>
                    <th className="px-3 py-3">OT hours</th>
                    <th className="min-w-56 px-3 py-3">Project</th>
                    <th className="min-w-56 px-3 py-3">Remarks</th>
                    <th className="px-3 py-3">Record</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {entries.map((entry) => {
                    const customRemark = entry.remarks && getRemarkValue(entry.remarks) === 'CUSTOM';
                    return (
                      <tr key={entry.date} className="align-top">
                        <td className="whitespace-nowrap px-3 py-3 font-medium text-slate-800">
                          {formatDate(entry.date)}
                          <div className="text-xs font-normal text-slate-400">{entry.date}</div>
                        </td>
                        <td className="px-3 py-3 text-xs text-slate-600">
                          {entry.punches.length ? (
                            <div className="space-y-1">
                              {entry.punches.map((punch, index) => (
                                <div key={`${punch.punch_time}-${index}`}>
                                  {extractTime(punch.punch_time)} · {punch.punch_type === 0 ? 'In' : punch.punch_type === 1 ? 'Out' : 'Punch'}
                                  {punch.device_serial ? ` · ${punch.device_serial}` : ''}
                                </div>
                              ))}
                            </div>
                          ) : <span className="text-slate-400">No punches</span>}
                        </td>
                        <td className="px-3 py-3">
                          <select
                            value={entry.status}
                            onChange={(event) => updateStatus(entry, event.target.value)}
                            className="h-9 w-36 rounded-md border border-slate-300 bg-white px-2"
                          >
                            <option value="no status">No status</option>
                            <option value="present">Present</option>
                            <option value="absent">Absent</option>
                            <option value="weekend">Weekend</option>
                            <option value="holiday">Holiday</option>
                            {selectedEmployee?.emp_type !== 'staff' && (
                              <option value="present with OT">Present with OT</option>
                            )}
                          </select>
                        </td>
                        <td className="px-3 py-3">
                          <input
                            type="time"
                            value={entry.punch_in}
                            onChange={(event) => {
                              const punchIn = event.target.value;
                              updateEntry(entry.date, {
                                punch_in: punchIn,
                                status: punchIn || entry.punch_out
                                  ? Number(entry.overtime) > 0 ? 'present with OT' : 'present'
                                  : 'absent',
                              });
                            }}
                            className="h-9 rounded-md border border-slate-300 px-2"
                          />
                        </td>
                        <td className="px-3 py-3">
                          <input
                            type="time"
                            value={entry.punch_out}
                            onChange={(event) => {
                              const punchOut = event.target.value;
                              updateEntry(entry.date, {
                                punch_out: punchOut,
                                status: punchOut || entry.punch_in
                                  ? Number(entry.overtime) > 0 ? 'present with OT' : 'present'
                                  : 'absent',
                              });
                            }}
                            className="h-9 rounded-md border border-slate-300 px-2"
                          />
                        </td>
                        <td className="px-3 py-3 text-center font-medium text-slate-700">
                          {calculateTotalHours(entry.punch_in, entry.punch_out)}
                        </td>
                        <td className="px-3 py-3">
                          <input
                            type="number"
                            min="0"
                            max="24"
                            step="0.5"
                            value={entry.overtime}
                            disabled={selectedEmployee?.emp_type === 'staff'}
                            onChange={(event) => {
                              const overtime = event.target.value;
                              const project = projects.find((item) => item.project_code === entry.project_code) ?? selectedProject;
                              updateEntry(entry.date, {
                                overtime,
                                ...(Number(overtime) > 0 && !entry.punch_in && !entry.punch_out
                                  ? {
                                      punch_in: toProjectTime(project?.project_in_time ?? null) || '08:00',
                                      punch_out: toProjectTime(project?.project_out_time ?? null) || '17:00',
                                    }
                                  : {}),
                                status: Number(overtime) > 0
                                  ? 'present with OT'
                                  : entry.punch_in || entry.punch_out ? 'present' : entry.status,
                              });
                            }}
                            className="h-9 w-24 rounded-md border border-slate-300 px-2 disabled:bg-slate-100"
                          />
                        </td>
                        <td className="px-3 py-3">
                          <SearchableProjectSelect
                            value={entry.project_code}
                            projects={projects}
                            onChange={(projectCode) =>
                              updateEntry(entry.date, { project_code: projectCode })
                            }
                            ariaLabel={`Select project for ${formatDate(entry.date)}`}
                          />
                        </td>
                        <td className="px-3 py-3">
                          <select
                            value={getRemarkValue(entry.remarks)}
                            onChange={(event) => {
                              const value = event.target.value;
                              updateEntry(entry.date, {
                                remarks: value === 'NONE' ? '' : value === 'CUSTOM' ? 'Custom: ' : value,
                              });
                            }}
                            disabled={!entry.status || entry.status === 'no status'}
                            className="h-9 w-full rounded-md border border-slate-300 bg-white px-2 disabled:bg-slate-100"
                          >
                            <option value="NONE">No remark</option>
                            {REMARK_OPTIONS.map((remark) => (
                              <option key={remark} value={remark}>{remark}</option>
                            ))}
                            <option value="CUSTOM">Custom</option>
                          </select>
                          {customRemark && (
                            <input
                              value={entry.remarks.replace(/^Custom:\s*/, '')}
                              onChange={(event) => updateEntry(entry.date, { remarks: `Custom: ${event.target.value}` })}
                              placeholder="Enter remark"
                              className="mt-1 h-9 w-full rounded-md border border-slate-300 px-2"
                            />
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-xs">
                          {entry.saved
                            ? <span className="rounded-full bg-emerald-50 px-2 py-1 font-medium text-emerald-700">Existing</span>
                            : <span className="rounded-full bg-amber-50 px-2 py-1 font-medium text-amber-700">New</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
