export interface MonthlyTimesheetEmployee {
  empId: string;
  name: string;
  nationality: string | null;
}

export interface MonthlyTimesheetAttendance {
  emp_id: string | number | null;
  date: string | null;
  punch_in: string | null;
  punch_out: string | null;
  timecard_status: string | null;
  timesheet_status: string | null;
  total_working_hours: number | string | null;
  overtime: number | string | null;
  weekend_ot_minutes: number | string | null;
}

export interface MonthlyTimesheetHoliday {
  day: number;
}

export interface HourlyTimesheetAttendance {
  emp_id: string | number | null;
  attendance_date: string;
  project_code: string;
  hours_worked: number | string;
}

export interface HourlyTimesheetProjectConfig {
  project_code: string;
  regular_hours: number | string;
}

export interface HourlyTimesheetHoliday {
  project_code: string;
  holiday_date: string;
}

interface MonthlyTimesheetReportInput {
  month: string;
  project: string;
  company: string;
  employees: MonthlyTimesheetEmployee[];
  attendance: MonthlyTimesheetAttendance[];
  hourlyAttendance?: HourlyTimesheetAttendance[];
  hourlyProjectConfigs?: HourlyTimesheetProjectConfig[];
  hourlyHolidays?: HourlyTimesheetHoliday[];
  holidays: MonthlyTimesheetHoliday[];
  today: string;
  generatedAt: Date;
}

const numericValue = (value: number | string | null): number => {
  if (value === null || value === '') return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const decimalHoursToMinutes = (value: number | string | null): number => {
  if (value === null || value === '') return 0;
  if (typeof value === 'string' && value.includes(':')) {
    const [hours, minutes] = value.split(':').map(Number);
    if (Number.isFinite(hours) && Number.isFinite(minutes)) {
      return Math.max(0, Math.round((hours * 60) + minutes));
    }
  }
  const hours = Number(value);
  return Number.isFinite(hours) ? Math.max(0, Math.round(hours * 60)) : 0;
};

const overtimeValueToMinutes = (value: number | string | null): number => {
  if (value === null || value === '') return 0;
  if (typeof value === 'string' && value.includes(':')) {
    const [hours, minutes] = value.split(':').map(Number);
    if (Number.isFinite(hours) && Number.isFinite(minutes)) {
      return Math.max(0, Math.round((hours * 60) + minutes));
    }
  }

  const numeric = numericValue(value);
  if (numeric <= 24) return Math.max(0, Math.round(numeric * 60));
  return Math.max(0, Math.round(numeric));
};

const weekendOvertimeValueToMinutes = (value: number | string | null): number => {
  if (value === null || value === '') return 0;
  if (typeof value === 'string' && value.includes(':')) {
    const [hours, minutes] = value.split(':').map(Number);
    if (Number.isFinite(hours) && Number.isFinite(minutes)) {
      return Math.max(0, Math.round((hours * 60) + minutes));
    }
  }
  return Math.max(0, numericValue(value));
};

const storedOvertimeMinutes = (row: MonthlyTimesheetAttendance): number =>
  overtimeValueToMinutes(row.overtime) +
  weekendOvertimeValueToMinutes(row.weekend_ot_minutes);

const minutesToReportValue = (minutes: number): string => {
  const totalMinutes = Math.max(0, Math.round(minutes));
  return `${String(Math.floor(totalMinutes / 60)).padStart(2, '0')}:${String(totalMinutes % 60).padStart(2, '0')}`;
};

const dateLabel = (date: string): string => {
  const [year, month, day] = date.split('-').map(Number);
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, day)));
};

const dateColumnLabel = (date: string): string => {
  const [year, month, day] = date.split('-').map(Number);
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, day))).replace(' ', '-');
};

const weekdayColumnLabel = (date: string): string =>
  new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`));

const isWeekend = (date: string, nationality: string | null): boolean => {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return weekday === 5 || (weekday === 6 && nationality?.trim().toLowerCase() === 'omani');
};

const isPresentStatus = (status: string): boolean =>
  status === 'present' ||
  status === 'present with ot';

export function buildMonthlyTimesheetReportRows(input: MonthlyTimesheetReportInput): (string | number)[][] {
  const [year, monthNumber] = input.month.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const dates = Array.from({ length: daysInMonth }, (_, index) =>
    `${input.month}-${String(index + 1).padStart(2, '0')}`,
  );
  const holidays = new Set([
    ...input.holidays.map((holiday) =>
      `${input.month}-${String(holiday.day).padStart(2, '0')}`,
    ),
    ...(input.hourlyHolidays ?? [])
      .filter((holiday) => input.project && holiday.project_code === input.project)
      .map((holiday) => holiday.holiday_date.slice(0, 10)),
  ]);
  const attendanceByEmployee = new Map<string, Map<string, MonthlyTimesheetAttendance[]>>();

  input.attendance.forEach((row) => {
    if (row.emp_id === null || row.emp_id === undefined || !row.date) return;
    const employeeId = String(row.emp_id);
    const date = row.date.slice(0, 10);
    const rowsByDate = attendanceByEmployee.get(employeeId) ?? new Map<string, MonthlyTimesheetAttendance[]>();
    rowsByDate.set(date, [...(rowsByDate.get(date) ?? []), row]);
    attendanceByEmployee.set(employeeId, rowsByDate);
  });

  const hourlyHolidayDates = new Set(
    (input.hourlyHolidays ?? []).map((holiday) => `${holiday.project_code}:${holiday.holiday_date}`),
  );
  const hourlyProjectsByEmployee = new Map<string, Set<string>>();
  (input.hourlyAttendance ?? []).forEach((row) => {
    if (row.emp_id === null || row.emp_id === undefined) return;

    const employeeId = String(row.emp_id);
    const employeeProjects = hourlyProjectsByEmployee.get(employeeId) ?? new Set<string>();
    employeeProjects.add(row.project_code);
    hourlyProjectsByEmployee.set(employeeId, employeeProjects);
    const date = row.attendance_date.slice(0, 10);
    const hours = numericValue(row.hours_worked);
    const isHoliday = hourlyHolidayDates.has(`${row.project_code}:${date}`);
    const rowsByDate = attendanceByEmployee.get(employeeId) ?? new Map<string, MonthlyTimesheetAttendance[]>();
    rowsByDate.set(date, [
      ...(rowsByDate.get(date) ?? []),
      {
        emp_id: row.emp_id,
        date,
        punch_in: null,
        punch_out: null,
        timecard_status: isHoliday ? 'holiday' : null,
        timesheet_status: null,
        total_working_hours: hours,
        overtime: 0,
        weekend_ot_minutes: 0,
      },
    ]);
    attendanceByEmployee.set(employeeId, rowsByDate);
  });

  const headers = [
    'Sl No',
    'Employee ID',
    'Employee Name',
    ...dates.map(dateColumnLabel),
    'Normal',
    'OT',
    'Total',
    'Total',
    'Total',
    'Total',
    'Total',
  ];
  const units = [
    '',
    '',
    '',
    ...dates.map(weekdayColumnLabel),
    'HH:MM',
    'HH:MM',
    'HH:MM',
    'Present',
    'Absent',
    'Holidays',
    'Weekends',
  ];
  const generatedParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Muscat',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(input.generatedAt);
  const generated = Object.fromEntries(generatedParts.map(({ type, value }) => [type, value]));
  const output: (string | number)[][] = [
    ['TIMESHEET'],
    [`Project: ${input.project || 'All Projects'} | Company: ${input.company || 'All Companies'}`],
    [`Period: ${dateLabel(dates[0])} to ${dateLabel(dates[dates.length - 1])}`],
    [`Generated: ${generated.day}-${generated.month}-${generated.year} ${generated.hour}:${generated.minute}`],
    [],
    headers,
    units,
  ];

  input.employees.forEach((employee, index) => {
    const rowsByDate = attendanceByEmployee.get(employee.empId);
    let normalMinutes = 0;
    let overtimeMinutes = 0;
    let totalMinutes = 0;
    let presentDays = 0;
    let absentDays = 0;
    let holidayDays = 0;
    let weekendDays = 0;

    const dailyValues = dates.map((date) => {
      const dayRows = rowsByDate?.get(date) ?? [];
      const statuses = dayRows.map((row) =>
        String(row.timecard_status || row.timesheet_status || '').trim().toLowerCase(),
      );
      const hourlyProjectHoliday = Array.from(hourlyProjectsByEmployee.get(employee.empId) ?? [])
        .some((projectCode) => hourlyHolidayDates.has(`${projectCode}:${date}`));
      const holiday = holidays.has(date) || statuses.includes('holiday') || hourlyProjectHoliday;
      const weekend = isWeekend(date, employee.nationality) || statuses.includes('weekend');
      const workedRows = dayRows.filter((row, index) =>
        decimalHoursToMinutes(row.total_working_hours) > 0 ||
        isPresentStatus(statuses[index]),
      );
      const hasWorked = workedRows.length > 0;
      const dayMinutes = workedRows.reduce(
        (sum, row) => sum + decimalHoursToMinutes(row.total_working_hours),
        0,
      );
      const dayOvertimeMinutes = Math.min(
        dayMinutes,
        workedRows.reduce((sum, row) => sum + storedOvertimeMinutes(row), 0),
      );
      if (holiday) holidayDays += 1;
      if (weekend) weekendDays += 1;
      if (hasWorked) {
        totalMinutes += dayMinutes;
        overtimeMinutes += dayOvertimeMinutes;
        normalMinutes += dayMinutes - dayOvertimeMinutes;
        presentDays += 1;
        return minutesToReportValue(dayMinutes);
      }

      if (weekend || holiday) {
        return holiday && !weekend ? 'H' : 'W';
      }

      if (statuses.includes('absent')) {
        if (date <= input.today) absentDays += 1;
        return 'A';
      }

      if (statuses.includes('leave')) return 'L';
      if (statuses.includes('off')) return 'OFF';

      if (date <= input.today && !dayRows.length) {
        absentDays += 1;
        return 'A';
      }

      return '';
    });

    output.push([
      index + 1,
      employee.empId,
      employee.name,
      ...dailyValues,
      minutesToReportValue(normalMinutes),
      minutesToReportValue(overtimeMinutes),
      minutesToReportValue(totalMinutes),
      presentDays,
      absentDays,
      holidayDays,
      weekendDays,
    ]);
  });

  return output;
}
