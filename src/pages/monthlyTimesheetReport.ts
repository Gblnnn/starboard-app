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

const punchHours = (row: MonthlyTimesheetAttendance): number => {
  if (!row.punch_in || !row.punch_out) return 0;

  const start = row.punch_in.includes('T')
    ? new Date(row.punch_in).getTime()
    : (() => {
        const [hours, minutes] = row.punch_in.split(':').map(Number);
        return (hours * 60 + minutes) * 60_000;
      })();
  const end = row.punch_out.includes('T')
    ? new Date(row.punch_out).getTime()
    : (() => {
        const [hours, minutes] = row.punch_out.split(':').map(Number);
        return (hours * 60 + minutes) * 60_000;
      })();
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 0;
  let duration = end - start;
  if (duration < 0) duration += 24 * 60 * 60_000;
  return Math.max(0, duration / 3_600_000 - 1);
};

const rowHours = (row: MonthlyTimesheetAttendance): number => {
  if (row.total_working_hours !== null && row.total_working_hours !== '') {
    const storedHours = Number(row.total_working_hours);
    if (Number.isFinite(storedHours) && storedHours >= 0) return storedHours;
  }
  return punchHours(row);
};

const hoursToReportValue = (hours: number): number => {
  const totalMinutes = Math.max(0, Math.round(hours * 60));
  return Math.floor(totalMinutes / 60) + (totalMinutes % 60) / 100;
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

  const regularHoursByProject = new Map(
    (input.hourlyProjectConfigs ?? []).map((config) => [
      config.project_code,
      numericValue(config.regular_hours),
    ]),
  );
  const hourlyHolidayDates = new Set(
    (input.hourlyHolidays ?? []).map((holiday) => `${holiday.project_code}:${holiday.holiday_date}`),
  );
  const hourlyProjectsByEmployee = new Map<string, Set<string>>();
  (input.hourlyAttendance ?? []).forEach((row) => {
    if (row.emp_id === null || row.emp_id === undefined) return;
    const regularHours = regularHoursByProject.get(row.project_code);
    if (regularHours === undefined) {
      throw new Error(`Missing regular-hours configuration for hourly attendance project ${row.project_code}.`);
    }

    const employeeId = String(row.emp_id);
    const employeeProjects = hourlyProjectsByEmployee.get(employeeId) ?? new Set<string>();
    employeeProjects.add(row.project_code);
    hourlyProjectsByEmployee.set(employeeId, employeeProjects);
    const date = row.attendance_date.slice(0, 10);
    const hours = numericValue(row.hours_worked);
    const dayOfWeek = new Date(`${date}T00:00:00Z`).getUTCDay();
    const isHoliday = hourlyHolidayDates.has(`${row.project_code}:${date}`);
    const overtime = isHoliday || dayOfWeek === 5 || dayOfWeek === 6
      ? hours
      : Math.max(0, hours - regularHours);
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
        overtime: overtime * 60,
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
    'Hours',
    'Hours',
    'Hours',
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
    let normalHours = 0;
    let overtimeHours = 0;
    let totalHours = 0;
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
        rowHours(row) > 0 ||
        Boolean(row.punch_in || row.punch_out) ||
        isPresentStatus(statuses[index]),
      );
      const hasWorked = workedRows.length > 0;
      const dayHours = workedRows.reduce((sum, row) => sum + rowHours(row), 0);
      const dayOvertime = Math.min(
        dayHours,
        workedRows.reduce(
          (sum, row) => sum + (numericValue(row.overtime) + numericValue(row.weekend_ot_minutes)) / 60,
          0,
        ),
      );
      if (holiday) holidayDays += 1;
      if (weekend) weekendDays += 1;
      if (hasWorked) {
        totalHours += dayHours;
        overtimeHours += dayOvertime;
        normalHours += dayHours - dayOvertime;
        presentDays += 1;
        return hoursToReportValue(dayHours);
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
      hoursToReportValue(normalHours),
      hoursToReportValue(overtimeHours),
      hoursToReportValue(totalHours),
      presentDays,
      absentDays,
      holidayDays,
      weekendDays,
    ]);
  });

  return output;
}
