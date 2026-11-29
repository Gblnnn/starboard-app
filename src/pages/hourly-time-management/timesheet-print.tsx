import Back from '@/components/back';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase';
import { endOfMonth, format, parseISO, startOfMonth } from 'date-fns';
import { motion } from 'framer-motion';
import { Loader2, Lock, Printer } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useAuth } from '@/components/AuthProvider';
import { useHTMAccess } from './useHTMAccess';
import { fetchAttendanceRecords } from './attendanceQueries';
import { buildPayrollLines, calculatePayroll, generateDateRange } from './payrollEngine';
import type {
  HTMAttendance,
  HTMEmployeeConfig,
  HTMHoliday,
  HTMProjectConfig,
  PayrollLineResult,
} from './types';
import { PAY_CATEGORY_LABELS } from './types';

interface EmployeeOption {
  emp_id: string;
  name: string;
  config: HTMEmployeeConfig;
}

interface TimesheetReport {
  line: PayrollLineResult;
  dates: string[];
  dailyOtHours: Record<string, number>;
  remarks: Record<string, string | null>;
  companyName: string | null;
}

const CARD: React.CSSProperties = {
  background: 'var(--card, rgba(255,255,255,0.04))',
  border: '1px solid rgba(255,255,255,0.08)',
  borderRadius: '1rem',
  padding: '1.25rem',
};

const selectStyle: React.CSSProperties = {
  width: '100%',
  padding: '0.6rem 0.75rem',
  borderRadius: '0.6rem',
  border: '1px solid rgba(255,255,255,0.15)',
  background: 'var(--background, #0f172a)',
  color: 'inherit',
  fontSize: '0.875rem',
};

const formatHours = (hours: number | null): string =>
  hours === null ? '' : Number(hours).toFixed(2).replace(/\.?0+$/, '');

const formatAmount = (amount: number): string =>
  Number(amount).toLocaleString('en-US', {
    minimumFractionDigits: 3,
    maximumFractionDigits: 3,
  });

export default function TimesheetPrint() {
  const { userData } = useAuth();
  const perms = useHTMAccess();
  const [projects, setProjects] = useState<HTMProjectConfig[]>([]);
  const [selectedProject, setSelectedProject] = useState('');
  const [month, setMonth] = useState(format(new Date(), 'yyyy-MM'));
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [selectedEmployee, setSelectedEmployee] = useState('');
  const [report, setReport] = useState<TimesheetReport | null>(null);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [loadingEmployees, setLoadingEmployees] = useState(false);
  const [loadingReport, setLoadingReport] = useState(false);

  useEffect(() => {
    const loadProjects = async () => {
      try {
        const { data: projectConfigs, error: projectConfigError } = await supabase
          .from('hourly_tm_project_config')
          .select('*')
          .eq('active', true)
          .order('project_code');
        if (projectConfigError) throw projectConfigError;

        const configs = (projectConfigs ?? []) as HTMProjectConfig[];
        const codes = configs.map((project) => project.project_code);
        let projectNames = new Map<string, string>();
        if (codes.length > 0) {
          const { data: projectMasters, error: projectMasterError } = await supabase
            .from('projects')
            .select('project_code, project_name')
            .in('project_code', codes);
          if (projectMasterError) throw projectMasterError;
          projectNames = new Map(
            (projectMasters ?? []).map((project) => [project.project_code, project.project_name]),
          );
        }

        const enrichedProjects = configs.map((project) => ({
          ...project,
          project_name: projectNames.get(project.project_code) ?? project.project_code,
        }));
        setProjects(enrichedProjects);
        if (enrichedProjects.length > 0) setSelectedProject(enrichedProjects[0].project_code);
      } catch (error: unknown) {
        toast.error(error instanceof Error ? error.message : 'Failed to load projects');
      } finally {
        setLoadingProjects(false);
      }
    };

    void loadProjects();
  }, []);

  useEffect(() => {
    if (!selectedProject || !month) {
      setEmployees([]);
      setSelectedEmployee('');
      setReport(null);
      return;
    }

    let cancelled = false;
    const loadEmployees = async () => {
      setLoadingEmployees(true);
      setEmployees([]);
      setReport(null);
      try {
        const monthStart = format(startOfMonth(parseISO(`${month}-01`)), 'yyyy-MM-dd');
        const monthEnd = format(endOfMonth(parseISO(`${month}-01`)), 'yyyy-MM-dd');
        const { data: configRows, error: configError } = await supabase
          .from('hourly_tm_employee_config')
          .select('*')
          .eq('project_code', selectedProject)
          .eq('active', true)
          .lte('effective_from', monthEnd);
        if (configError) throw configError;

        const activeConfigs = ((configRows ?? []) as HTMEmployeeConfig[]).filter(
          (config) => !config.effective_to || config.effective_to >= monthStart,
        );
        const employeeIds = [...new Set(activeConfigs.map((config) => config.emp_id))];
        let namesById = new Map<string, string>();
        if (employeeIds.length > 0) {
          const { data: employeeRows, error: employeeError } = await supabase
            .from('employees')
            .select('emp_id, name')
            .in('emp_id', employeeIds);
          if (employeeError) throw employeeError;
          namesById = new Map((employeeRows ?? []).map((employee) => [employee.emp_id, employee.name]));
        }

        const options: EmployeeOption[] = [];
        for (const config of activeConfigs) {
          if (options.some((employee) => employee.emp_id === config.emp_id)) continue;
          options.push({
            emp_id: config.emp_id,
            name: namesById.get(config.emp_id) ?? config.emp_id,
            config,
          });
        }
        options.sort((a, b) => a.name.localeCompare(b.name));

        if (!cancelled) {
          setEmployees(options);
          setSelectedEmployee((current) =>
            options.some((employee) => employee.emp_id === current)
              ? current
              : options[0]?.emp_id ?? '',
          );
        }
      } catch (error: unknown) {
        if (!cancelled) {
          toast.error(error instanceof Error ? error.message : 'Failed to load employees');
        }
      } finally {
        if (!cancelled) setLoadingEmployees(false);
      }
    };

    void loadEmployees();
    return () => {
      cancelled = true;
    };
  }, [selectedProject, month]);

  const loadReport = async () => {
    const project = projects.find((item) => item.project_code === selectedProject);
    const employee = employees.find((item) => item.emp_id === selectedEmployee);
    if (!project || !employee || !month) {
      toast.error('Select a project, month, and employee');
      return;
    }

    setLoadingReport(true);
    setReport(null);
    try {
      const monthStart = format(startOfMonth(parseISO(`${month}-01`)), 'yyyy-MM-dd');
      const monthEnd = format(endOfMonth(parseISO(`${month}-01`)), 'yyyy-MM-dd');
      const dates = generateDateRange(monthStart, monthEnd);
      const [attendance, holidayResult, companyResult] = await Promise.all([
        fetchAttendanceRecords(selectedProject, [selectedEmployee], monthStart, monthEnd),
        supabase
          .from('hourly_tm_holidays')
          .select('*')
          .eq('project_code', selectedProject)
          .gte('holiday_date', monthStart)
          .lte('holiday_date', monthEnd),
        supabase.from('company_master').select('alfa_code, company_name'),
      ]);
      if (holidayResult.error) throw holidayResult.error;
      if (companyResult.error) throw companyResult.error;

      const holidays = (holidayResult.data ?? []) as HTMHoliday[];
      const attendanceRows = attendance as HTMAttendance[];
      const [line] = buildPayrollLines({
        projectConfig: project,
        employeeConfigs: [employee.config],
        attendanceRecords: attendanceRows,
        holidays,
        dates,
        employeeNames: { [employee.emp_id]: employee.name },
      });
      if (!line) throw new Error('Unable to calculate payroll for the selected employee');

      const attendanceByDate = new Map(
        attendanceRows.map((record) => [record.attendance_date, record]),
      );
      const attendanceMap = Object.fromEntries(
        dates.map((date) => [date, line.daily_hours[date]]),
      );
      const calculation = calculatePayroll({
        empConfig: employee.config,
        projectConfig: project,
        attendanceMap,
        holidaySet: new Set(holidays.map((holiday) => holiday.holiday_date)),
        dates,
      });

      const companyCode = employee.emp_id.slice(0, 2).toUpperCase();
      const matchedCompany = companyResult.data?.find(
        (company) => String(company.alfa_code).trim().toUpperCase() === companyCode,
      );
      const remarks = Object.fromEntries(
        dates.map((date) => [date, attendanceByDate.get(date)?.remarks ?? null]),
      );

      setReport({
        line,
        dates,
        dailyOtHours: Object.fromEntries(
          Object.entries(calculation.date_breakdown).map(([date, detail]) => [date, detail.ot_hours]),
        ),
        remarks,
        companyName: matchedCompany?.company_name ?? null,
      });
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Failed to load timesheet report');
    } finally {
      setLoadingReport(false);
    }
  };

  if (!perms.canViewPayroll && !perms.isAdmin) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '100svh', gap: '1rem', color: '#64748b' }}>
        <Lock size={48} style={{ opacity: 0.4 }} />
        <h2 style={{ fontWeight: 700, fontSize: '1.25rem' }}>Access Denied</h2>
        <p style={{ fontSize: '0.875rem' }}>You do not have clearance to view Timesheet Print.</p>
      </div>
    );
  }

  const selectedProjectConfig = projects.find((project) => project.project_code === selectedProject);
  const selectedEmployeeConfig = employees.find((employee) => employee.emp_id === selectedEmployee);
  const isHourlyPay = report?.line.pay_category === 'hourly_pay';

  return (
    <motion.div className="individual-timesheet-root" initial={{ opacity: 0 }} animate={{ opacity: 1 }} style={{ minHeight: '100svh', paddingBottom: '2rem' }}>
      <style>{`
        @media print {
          @page { size: A4 portrait; margin: 8mm; }
          html, body, #root { margin: 0 !important; padding: 0 !important; width: 100% !important; }
          body * { visibility: hidden !important; }
          .individual-timesheet-root, .individual-timesheet-root * { visibility: visible !important; }
          .individual-timesheet-root {
            position: fixed !important; inset: 0 !important; width: 100% !important;
            min-height: 0 !important; padding: 0 !important; margin: 0 !important;
            background: #fff !important; color: #000 !important; overflow: visible !important;
          }
          .timesheet-no-print { display: none !important; }
          .timesheet-print-content { max-width: none !important; padding: 0 !important; margin: 0 !important; }
          .timesheet-paper { border: 0 !important; border-radius: 0 !important; padding: 0 !important; box-shadow: none !important; }
          .timesheet-table { width: 100% !important; font-size: 8pt !important; }
          .timesheet-table th, .timesheet-table td { padding: 2px 3px !important; }
          .timesheet-table tr { break-inside: avoid; page-break-inside: avoid; }
        }
      `}</style>

      <div className="timesheet-no-print">
        <Back
          fixed
          blurBG
          title="Timesheet Print"
          icon={<Printer width="1.1rem" />}
          extra={report ? (
            <Button size="sm" variant="outline" onClick={() => window.print()} style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <Printer size={14} /> Print
            </Button>
          ) : undefined}
        />
      </div>

      <div className="timesheet-print-content" style={{ padding: '5rem 1rem 2rem', maxWidth: 1000, margin: '0 auto' }}>
        <div className="timesheet-no-print" style={{ ...CARD, marginBottom: '1.25rem' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.85rem', alignItems: 'end' }}>
            <label style={{ fontSize: '0.75rem', fontWeight: 600 }}>
              Project
              <select
                value={selectedProject}
                onChange={(event) => {
                  setSelectedProject(event.target.value);
                  setSelectedEmployee('');
                  setReport(null);
                }}
                disabled={loadingProjects}
                style={{ ...selectStyle, display: 'block', marginTop: '0.35rem' }}
              >
                <option value="">Select project</option>
                {projects.map((project) => (
                  <option key={project.project_code} value={project.project_code}>
                    {project.project_code} - {project.project_name}
                  </option>
                ))}
              </select>
            </label>

            <label style={{ fontSize: '0.75rem', fontWeight: 600 }}>
              Month
              <input
                type="month"
                value={month}
                onChange={(event) => {
                  setMonth(event.target.value);
                  setReport(null);
                }}
                style={{ ...selectStyle, display: 'block', marginTop: '0.35rem' }}
              />
            </label>

            <label style={{ fontSize: '0.75rem', fontWeight: 600 }}>
              Employee
              <select
                value={selectedEmployee}
                onChange={(event) => {
                  setSelectedEmployee(event.target.value);
                  setReport(null);
                }}
                disabled={loadingEmployees || employees.length === 0}
                style={{ ...selectStyle, display: 'block', marginTop: '0.35rem' }}
              >
                <option value="">{loadingEmployees ? 'Loading employees...' : 'Select employee'}</option>
                {employees.map((employee) => (
                  <option key={employee.emp_id} value={employee.emp_id}>
                    {employee.name} [{employee.emp_id}]
                  </option>
                ))}
              </select>
            </label>

            <Button
              onClick={() => void loadReport()}
              disabled={loadingReport || loadingEmployees || !selectedProjectConfig || !selectedEmployeeConfig}
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem' }}
            >
              {loadingReport ? <Loader2 className="animate-spin" size={16} /> : null}
              View Report
            </Button>
          </div>
        </div>

        {loadingProjects ? (
          <div className="timesheet-no-print" style={{ display: 'flex', justifyContent: 'center', padding: '3rem' }}>
            <Loader2 className="animate-spin" size={28} />
          </div>
        ) : !report ? (
          <div className="timesheet-no-print" style={{ ...CARD, textAlign: 'center', color: '#64748b' }}>
            Select a project, month, and employee, then choose View Report.
          </div>
        ) : (
          <section className="timesheet-paper" style={{ background: '#fff', color: '#111827', padding: '1rem', border: '1px solid #e2e8f0', borderRadius: '0.5rem' }}>
            <header style={{ marginBottom: '1rem' }}>
              <h1 style={{ fontSize: '1.15rem', fontWeight: 700, margin: 0 }}>
                Timesheet for the Month of {format(parseISO(`${month}-01`), 'MMMM yyyy')}
              </h1>
              <p style={{ fontSize: '0.9rem', margin: '0.15rem 0' }}>
                {report.line.employee_name} [{report.line.emp_id}] [{report.companyName ?? `Company not found (${report.line.emp_id.slice(0, 2).toUpperCase()})`}]
              </p>
              <p style={{ fontSize: '0.82rem', margin: '0.65rem 0 0' }}>
                Pay Category&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; {PAY_CATEGORY_LABELS[report.line.pay_category]}
              </p>
              <p style={{ fontSize: '0.82rem', margin: '0.15rem 0' }}>
                OT Multiplier&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; {report.line.ot_multiplier ? `${report.line.ot_multiplier}x` : 'N/A'}
              </p>
            </header>

            <table className="timesheet-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem', tableLayout: 'fixed' }}>
              <thead>
                <tr style={{ background: '#e5e7eb' }}>
                  {[
                    ['Date', '8%'],
                    ['Day', '6%'],
                    ['Total Hours', '12%'],
                    ['Normal Hours', '14%'],
                    ['OT Hours', '12%'],
                    ['Remarks', '30%'],
                    ['Verified', '18%'],
                  ].map(([label, width]) => (
                    <th key={label} style={{ width, border: '1px solid #555', padding: '0.35rem', textAlign: label === 'Remarks' || label === 'Verified' ? 'left' : 'center' }}>
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {report.dates.map((date) => {
                  const hours = report.line.daily_hours[date];
                  const otHours = report.dailyOtHours[date] ?? 0;
                  const normalHours = hours === null || isHourlyPay ? null : Math.max(0, hours - otHours);
                  return (
                    <tr key={date}>
                      <td style={{ border: '1px solid #555', padding: '0.2rem 0.35rem', textAlign: 'right' }}>{format(parseISO(date), 'dd-MMM')}</td>
                      <td style={{ border: '1px solid #555', padding: '0.2rem 0.35rem', textAlign: 'center' }}>{format(parseISO(date), 'EEE')}</td>
                      <td style={{ border: '1px solid #555', padding: '0.2rem 0.35rem', textAlign: 'right' }}>{formatHours(hours)}</td>
                      <td style={{ border: '1px solid #555', padding: '0.2rem 0.35rem', textAlign: 'right' }}>{formatHours(normalHours)}</td>
                      <td style={{ border: '1px solid #555', padding: '0.2rem 0.35rem', textAlign: 'right' }}>{hours === null || isHourlyPay ? '' : formatHours(otHours)}</td>
                      <td style={{ border: '1px solid #555', padding: '0.2rem 0.35rem', overflowWrap: 'anywhere' }}>{report.remarks[date] ?? ''}</td>
                      <td style={{ border: '1px solid #555', padding: '0.2rem 0.35rem' }} />
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={2} style={{ borderTop: '1px solid #555', padding: '0.25rem 0.35rem', fontWeight: 700 }}>Total Hours</td>
                  <td style={{ borderTop: '1px solid #555', padding: '0.25rem 0.35rem', textAlign: 'right', fontWeight: 700 }}>{formatAmount(report.line.total_hours_worked)}</td>
                  <td style={{ borderTop: '1px solid #555' }} />
                  <td style={{ borderTop: '1px solid #555', padding: '0.25rem 0.35rem', textAlign: 'right', fontWeight: 700 }}>{formatAmount(report.line.total_ot_hours)}</td>
                  <td colSpan={2} style={{ borderTop: '1px solid #555' }} />
                </tr>
              </tfoot>
            </table>

            <div style={{ marginTop: '0.35rem', fontSize: '0.8rem', lineHeight: 1.45 }}>
              <div>Total Hours <span style={{ display: 'inline-block', minWidth: 96, textAlign: 'right' }}>{formatAmount(report.line.total_hours_worked)}</span></div>
              <div>OT Hours <span style={{ display: 'inline-block', minWidth: 96, textAlign: 'right' }}>{formatAmount(report.line.total_ot_hours)}</span></div>
              <div>Pay Category <span style={{ display: 'inline-block', minWidth: 96, textAlign: 'right' }}>{PAY_CATEGORY_LABELS[report.line.pay_category]}</span></div>
              <div>OT Multiplier <span style={{ display: 'inline-block', minWidth: 96, textAlign: 'right' }}>{report.line.ot_multiplier ? `${report.line.ot_multiplier}x` : 'N/A'}</span></div>
              <div>Normal Pay (OMR) <span style={{ display: 'inline-block', minWidth: 96, textAlign: 'right' }}>{formatAmount(report.line.normal_pay)}</span></div>
              <div>OT Pay (OMR) <span style={{ display: 'inline-block', minWidth: 96, textAlign: 'right' }}>{formatAmount(report.line.ot_pay)}</span></div>
              <div>Allowance (OMR) <span style={{ display: 'inline-block', minWidth: 96, textAlign: 'right' }}>{formatAmount(report.line.allowance_pay)}</span></div>
              <div style={{ fontWeight: 700 }}>Gross Pay (OMR) <span style={{ display: 'inline-block', minWidth: 96, textAlign: 'right' }}>{formatAmount(report.line.gross_pay)}</span></div>
            </div>

            <footer style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', marginTop: '2.5rem', fontSize: '0.75rem' }}>
              <span>Printed by {userData?.emp_id || userData?.email || 'Unknown'} &nbsp; {format(new Date(), 'dd/MM/yyyy HH:mm')}</span>
              <span>Verified by ____________________</span>
            </footer>
          </section>
        )}
      </div>
    </motion.div>
  );
}
