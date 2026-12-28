import Back from "@/components/back";
import { useAuth } from "@/components/AuthProvider";
import { supabase } from "@/lib/supabase";
import { motion } from "framer-motion";
import { Loader2, Printer, RefreshCw } from "lucide-react";
import moment from "moment";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import AccessDenied from "./AccessDenied";
import { formatOMR } from "./types";
import { usePettyCashAccess } from "./usePettyCashAccess";

interface LedgerRow {
  id: string;
  date: string;
  reference: string;
  projectCode: string;
  expenseProjectCode?: string | null;
  details: string;
  receipts: number;
  payments: number;
  runningBalance: number;
  isOpeningBalance?: boolean;
}

interface AssignmentHistoryRow {
  project_code: string;
  emp_id: string;
  op_balance: number;
  op_date: string | null;
  active: boolean;
  created_at: string;
}

interface AssignmentPeriod {
  projectCode: string;
  startDate: string;
  endDate: string | null;
  openingBalance: number;
}

const PAGE_SIZE = 1000;

async function loadAllPages<T>(
  loadPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await loadPage(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    const page = data || [];
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
  }
}

function assignmentDate(assignment: AssignmentHistoryRow): string {
  return moment(assignment.op_date || assignment.created_at).format("YYYY-MM-DD");
}

function buildAssignmentPeriods(
  selectedAssignments: AssignmentHistoryRow[],
  projectHistory: AssignmentHistoryRow[]
): AssignmentPeriod[] {
  const historyByProject = new Map<string, AssignmentHistoryRow[]>();
  projectHistory.forEach((assignment) => {
    const history = historyByProject.get(assignment.project_code) || [];
    history.push(assignment);
    historyByProject.set(assignment.project_code, history);
  });

  const selectedKeys = new Set(
    selectedAssignments.map((assignment) =>
      `${assignment.project_code}:${assignment.emp_id}:${assignment.created_at}`
    )
  );
  const periods: AssignmentPeriod[] = [];

  historyByProject.forEach((history, projectCode) => {
    history.sort((a, b) =>
      moment(a.created_at).valueOf() - moment(b.created_at).valueOf()
    );

    history.forEach((assignment, index) => {
      if (!selectedKeys.has(
        `${assignment.project_code}:${assignment.emp_id}:${assignment.created_at}`
      )) return;

      const effectiveStart = index === 0
        ? assignmentDate(assignment)
        : moment(assignmentDate(assignment)).add(1, "day").format("YYYY-MM-DD");
      const nextAssignment = history[index + 1];
      const effectiveEnd = nextAssignment
        ? assignmentDate(nextAssignment)
        : null;

      periods.push({
        projectCode,
        startDate: effectiveStart,
        endDate: effectiveEnd,
        openingBalance: Number(assignment.op_balance || 0),
      });
    });
  });

  return periods;
}

export default function CustodianLedger() {
  const { userData } = useAuth();
  const empId = userData?.emp_id ? String(userData.emp_id) : null;
  const {
    loading: accessLoading,
    canAccessDashboard,
    isAdmin,
    isApprover,
    isVerifier,
    isFinanceApprover,
  } = usePettyCashAccess();
  const canViewAll = isAdmin || isApprover || isFinanceApprover;

  const [custodianIds, setCustodianIds] = useState<string[]>([]);
  const [custodianNames, setCustodianNames] = useState<Record<string, string>>({});
  const [selectedEmpId, setSelectedEmpId] = useState<string | null>(null);
  const [fromDate, setFromDate] = useState(moment().startOf("month").format("YYYY-MM-DD"));
  const [toDate, setToDate] = useState(moment().format("YYYY-MM-DD"));
  const [rows, setRows] = useState<LedgerRow[]>([]);
  const [closingBalance, setClosingBalance] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (accessLoading) return;
    const loadCustodians = async () => {
      try {
        let query = supabase.from("pettycash_user").select("emp_id");
        if (!canViewAll && isVerifier && empId) {
          query = query.eq("verifier_id", empId);
        } else if (!canViewAll && empId) {
          query = query.eq("emp_id", empId);
        }
        const { data, error } = await query;
        if (error) throw error;

        const ids = [...new Set((data || []).map((assignment) => String(assignment.emp_id)))];
        setCustodianIds(ids);
        if (!selectedEmpId && ids.length) setSelectedEmpId(ids.includes(empId || "") ? empId : ids[0]);

        if (ids.length) {
          const { data: employees, error: employeeError } = await supabase
            .from("employees")
            .select("emp_id,name")
            .in("emp_id", ids);
          if (employeeError) throw employeeError;
          setCustodianNames(Object.fromEntries((employees || []).map((employee) => [employee.emp_id, employee.name])));
        }
      } catch (error: unknown) {
        toast.error(error instanceof Error ? error.message : "Failed to load custodians");
      }
    };
    void loadCustodians();
  }, [accessLoading, canViewAll, isVerifier, empId]);

  const loadLedger = async (custodianId: string | null = selectedEmpId) => {
    if (!custodianId) {
      toast.error("Select a custodian");
      return;
    }
    if (!fromDate || !toDate || fromDate > toDate) {
      toast.error("Select a valid date range");
      return;
    }

    setLoading(true);
    setLoaded(false);
    try {
      const selectedAssignments = await loadAllPages<AssignmentHistoryRow>((from, to) => supabase
        .from("pettycash_user")
        .select("project_code,emp_id,op_balance,op_date,active,created_at")
        .eq("emp_id", custodianId)
        .order("created_at")
        .range(from, to));
      if (!selectedAssignments.length) {
        setRows([]);
        setClosingBalance(0);
        setLoaded(true);
        return;
      }

      const projectCodes = [...new Set(selectedAssignments.map((assignment) => assignment.project_code))];
      const projectHistory = await loadAllPages<AssignmentHistoryRow>((from, to) => supabase
        .from("pettycash_user")
        .select("project_code,emp_id,op_balance,op_date,active,created_at")
        .in("project_code", projectCodes)
        .order("project_code")
        .order("created_at")
        .range(from, to));
      const periods = buildAssignmentPeriods(selectedAssignments, projectHistory);
      const relevantPeriods = periods.filter((period) =>
        period.startDate <= toDate && (!period.endDate || period.endDate >= fromDate)
      );
      if (!relevantPeriods.length) {
        setRows([]);
        setClosingBalance(0);
        setLoaded(true);
        return;
      }

      const isWithinCustodianPeriod = (projectCode: string, date: string) =>
        relevantPeriods.some((period) =>
          period.projectCode === projectCode &&
          period.startDate <= date &&
          (!period.endDate || period.endDate >= date)
        );

      const openingTotal = relevantPeriods.reduce((total, period) => total + period.openingBalance, 0);
      const openingBreakdown = relevantPeriods
        .map((period) => `${period.projectCode}: ${formatOMR(period.openingBalance)}`)
        .join("; ");

      const paymentRows = await loadAllPages<any>((from, to) => supabase
        .from("petty_cash_request_payment")
        .select("id,request_id,project_code,payment_amount,payment_date,payment_reference")
        .lte("payment_date", toDate)
        .order("payment_date")
        .range(from, to));
      const requestIds = [...new Set(paymentRows.map((payment) => payment.request_id))];
      const requestRows = requestIds.length
        ? await loadAllPages<any>((from, to) => supabase
          .from("petty_cash_request")
          .select("id,request_number,emp_id,particulars")
          .in("id", requestIds)
          .eq("emp_id", custodianId)
          .range(from, to))
        : [];
      const requestsById = new Map(requestRows.map((request) => [request.id, request]));

      const transactionRows = await loadAllPages<any>((from, to) => supabase
        .from("petty_cash_transaction")
        .select("id,submission_id,project_code,exp_project_code,emp_id,expense_category_id,trans_date,particulars,fin_approved_amount,approved_amount,exp_amount")
        .eq("emp_id", custodianId)
        .lte("trans_date", toDate)
        .order("trans_date")
        .range(from, to));
      const submissionIds = [...new Set(transactionRows.map((transaction) => transaction.submission_id))];
      const submissionRows = submissionIds.length
        ? await loadAllPages<any>((from, to) => supabase
          .from("petty_cash_submission")
          .select("id,submission_number,status")
          .in("id", submissionIds)
          .eq("status", "approved")
          .range(from, to))
        : [];
      const submissionsById = new Map(submissionRows.map((submission) => [submission.id, submission]));
      const categoryIds = [...new Set(transactionRows.map((transaction) => transaction.expense_category_id))];
      const categoryRows = categoryIds.length
        ? await loadAllPages<any>((from, to) => supabase
          .from("petty_cash_expense_category")
          .select("id,category_name")
          .in("id", categoryIds)
          .range(from, to))
        : [];
      const categoriesById = new Map(categoryRows.map((category) => [category.id, category.category_name]));

      const transferRows = await loadAllPages<any>((from, to) => supabase
        .from("petty_cash_balance_transfer")
        .select("id,transfer_number,source_project_code,source_emp_id,destination_project_code,destination_emp_id,transfer_amount,transfer_date,transfer_reference,remarks")
        .or(`source_emp_id.eq.${custodianId},destination_emp_id.eq.${custodianId}`)
        .lte("transfer_date", toDate)
        .order("transfer_date")
        .range(from, to));

      const events: Omit<LedgerRow, "runningBalance" | "isOpeningBalance">[] = [];
      paymentRows.forEach((payment) => {
        const request = requestsById.get(payment.request_id);
        if (!request) return;
        if (!isWithinCustodianPeriod(payment.project_code, payment.payment_date)) return;
        events.push({
          id: `receipt-${payment.id}`,
          date: payment.payment_date,
          reference: request.request_number,
          projectCode: payment.project_code,
          details: `Cash received — ${request.particulars}${payment.payment_reference ? ` (Ref: ${payment.payment_reference})` : ""}`,
          receipts: Number(payment.payment_amount),
          payments: 0,
        });
      });
      transactionRows.forEach((transaction) => {
        const submission = submissionsById.get(transaction.submission_id);
        if (!submission) return;
        if (!isWithinCustodianPeriod(transaction.project_code, transaction.trans_date)) return;
        events.push({
          id: `payment-${transaction.id}`,
          date: transaction.trans_date,
          reference: submission.submission_number,
          projectCode: transaction.project_code,
          expenseProjectCode: transaction.exp_project_code,
          details: `${categoriesById.get(transaction.expense_category_id) || "Expense"} — ${transaction.particulars}`,
          receipts: 0,
          payments: Number(transaction.fin_approved_amount ?? transaction.approved_amount ?? transaction.exp_amount),
        });
      });
      transferRows.forEach((transfer) => {
        const transferReference = transfer.transfer_reference ? ` (Ref: ${transfer.transfer_reference})` : "";
        const remarks = transfer.remarks ? ` — ${transfer.remarks}` : "";
        if (
          transfer.source_emp_id === custodianId &&
          isWithinCustodianPeriod(transfer.source_project_code, transfer.transfer_date)
        ) {
          events.push({
            id: `transfer-out-${transfer.id}`,
            date: transfer.transfer_date,
            reference: transfer.transfer_number,
            projectCode: transfer.source_project_code,
            details: `Balance transferred to ${transfer.destination_project_code} / ${transfer.destination_emp_id}${transferReference}${remarks}`,
            receipts: 0,
            payments: Number(transfer.transfer_amount),
          });
        }
        if (
          transfer.destination_emp_id === custodianId &&
          isWithinCustodianPeriod(transfer.destination_project_code, transfer.transfer_date)
        ) {
          events.push({
            id: `transfer-in-${transfer.id}`,
            date: transfer.transfer_date,
            reference: transfer.transfer_number,
            projectCode: transfer.destination_project_code,
            details: `Balance received from ${transfer.source_project_code} / ${transfer.source_emp_id}${transferReference}${remarks}`,
            receipts: Number(transfer.transfer_amount),
            payments: 0,
          });
        }
      });

      events.sort((a, b) =>
        a.date.localeCompare(b.date) ||
        Number(b.receipts > 0) - Number(a.receipts > 0) ||
        a.id.localeCompare(b.id)
      );

      let runningBalance = openingTotal;
      events.filter((event) => event.date < fromDate).forEach((event) => {
        runningBalance += event.receipts - event.payments;
      });
      const openingBalanceAtRangeStart = runningBalance;
      const rangeRows = events
        .filter((event) => event.date >= fromDate)
        .map((event) => {
          runningBalance += event.receipts - event.payments;
          return { ...event, runningBalance };
        });

      setRows([
        {
          id: "opening",
          date: fromDate,
          reference: "—",
          projectCode: "All projects",
          details: `Opening balance brought forward${openingBreakdown ? `\n${openingBreakdown}` : ""}`,
          receipts: 0,
          payments: 0,
          runningBalance: openingBalanceAtRangeStart,
          isOpeningBalance: true,
        },
        ...rangeRows,
      ]);
      setClosingBalance(runningBalance);
      setLoaded(true);
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : "Failed to load custodian ledger");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (selectedEmpId && !accessLoading) void loadLedger(selectedEmpId);
  }, [selectedEmpId]);

  const printLedger = () => {
    const printWindow = window.open("", "_blank");
    if (!printWindow) {
      toast.error("Allow pop-ups to print the ledger");
      return;
    }
    const name = custodianNames[selectedEmpId || ""] || selectedEmpId || "";
    printWindow.document.write(`
      <!doctype html><html><head><title>Custodian Ledger</title>
      <style>
        @page { size: landscape; margin: 8mm; }
        body { font-family: Arial, sans-serif; color: #111; margin: 0; }
        h2,p { text-align: center; margin: 4px 0; }
        table { width: 100%; border-collapse: collapse; font-size: 9px; }
        th,td { border: 1px solid #aaa; padding: 5px; text-align: left; vertical-align: top; }
        th { background: #e5e7eb; }
        td.number, th.number { text-align: right; white-space: nowrap; }
      </style></head><body>
      <h2>Sohar Star United LLC</h2>
      <p>Custodian Ledger</p>
      <p>${name} (${selectedEmpId || ""})</p>
      <p>${moment(fromDate).format("DD MMM YYYY")} - ${moment(toDate).format("DD MMM YYYY")}</p>
      ${document.querySelector(".custodian-ledger-table")?.outerHTML || ""}
      </body></html>
    `);
    printWindow.document.close();
    printWindow.focus();
    printWindow.print();
  };

  if (!accessLoading && !canAccessDashboard) {
    return (
      <AccessDenied
        title="Ledger Restricted"
        message="Access to the petty cash ledger is restricted to assigned custodians, Finance Approvers, Petty Cash Approvers, and Administrators."
      />
    );
  }

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} style={{ minHeight: "100svh", paddingBottom: "2rem" }}>
      <Back fixed blurBG title="Custodian Ledger" icon={<Printer width="1.125rem" />}
        extra={
          <button onClick={() => void loadLedger()} disabled={loading} style={{ padding: "0.5rem", borderRadius: "0.5rem", border: "none", background: "transparent", cursor: "pointer" }}>
            <RefreshCw width="1rem" className={loading ? "animate-spin" : ""} />
          </button>
        }
      />
      <div style={{ padding: "5rem 1rem 2rem", maxWidth: 1440, margin: "0 auto" }}>
        <section style={{ border: "1px solid rgba(100,100,100,0.12)", borderRadius: "1rem", padding: "1.25rem" }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "0.75rem", marginBottom: "1rem" }}>
            <label style={{ fontSize: "0.72rem", fontWeight: 600 }}>Custodian
              <select value={selectedEmpId || ""} onChange={(event) => setSelectedEmpId(event.target.value)} style={{ width: "100%", marginTop: "0.25rem", padding: "0.6rem", borderRadius: "0.5rem", border: "1px solid rgba(100,100,100,0.2)" }}>
                <option value="" disabled>Select custodian</option>
                {custodianIds.map((id) => (
                  <option key={id} value={id}>{custodianNames[id] ? `${custodianNames[id]} (${id})` : id}</option>
                ))}
              </select>
            </label>
            <label style={{ fontSize: "0.72rem", fontWeight: 600 }}>From
              <input type="date" value={fromDate} onChange={(event) => { setFromDate(event.target.value); setLoaded(false); }} style={{ width: "100%", marginTop: "0.25rem", padding: "0.6rem", borderRadius: "0.5rem", border: "1px solid rgba(100,100,100,0.2)" }} />
            </label>
            <label style={{ fontSize: "0.72rem", fontWeight: 600 }}>To
              <input type="date" value={toDate} onChange={(event) => { setToDate(event.target.value); setLoaded(false); }} style={{ width: "100%", marginTop: "0.25rem", padding: "0.6rem", borderRadius: "0.5rem", border: "1px solid rgba(100,100,100,0.2)" }} />
            </label>
          </div>
          <div style={{ display: "flex", gap: "0.5rem", marginBottom: "1rem" }}>
            <button type="button" onClick={() => void loadLedger()} disabled={loading} style={{ flex: 1, padding: "0.7rem", borderRadius: "0.6rem", border: "none", background: "#1e3a5f", color: "white", fontWeight: 600, cursor: "pointer" }}>
              {loading ? <Loader2 className="animate-spin" width="0.9rem" style={{ display: "inline", marginRight: "0.4rem" }} /> : null}
              Load Ledger
            </button>
            {rows.length > 0 && (
              <button type="button" onClick={printLedger} style={{ padding: "0.7rem 1rem", borderRadius: "0.6rem", border: "1px solid rgba(100,100,100,0.2)", background: "transparent", fontWeight: 600, cursor: "pointer" }}>
                <Printer width="0.9rem" style={{ display: "inline", marginRight: "0.35rem" }} /> Print
              </button>
            )}
          </div>

          {loaded && rows.length === 1 && (
            <p style={{ textAlign: "center", color: "#64748b", padding: "1.5rem" }}>No receipts or approved payments in this date range.</p>
          )}
          {rows.length > 0 && (
            <div style={{ overflowX: "auto" }}>
              <table className="custodian-ledger-table" style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.8rem" }}>
                <thead>
                  <tr style={{ background: "#1e3a5f", color: "white" }}>
                    {["Date", "Reference", "Project", "Expense Project", "Details", "Cash Received", "Payments", "Running Balance"].map((header) => (
                      <th key={header} style={{ padding: "0.6rem", textAlign: ["Cash Received", "Payments", "Running Balance"].includes(header) ? "right" : "left", whiteSpace: "nowrap" }}>{header}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, index) => (
                    <tr key={row.id} style={{ borderBottom: "1px solid rgba(100,100,100,0.12)", background: index % 2 ? "rgba(100,100,100,0.02)" : "transparent", verticalAlign: "top" }}>
                      <td style={{ padding: "0.5rem", whiteSpace: "nowrap" }}>{row.isOpeningBalance ? "—" : moment(row.date).format("DD MMM YYYY")}</td>
                      <td style={{ padding: "0.5rem" }}>{row.reference}</td>
                      <td style={{ padding: "0.5rem" }}>{row.projectCode}</td>
                      <td style={{ padding: "0.5rem" }}>{row.expenseProjectCode || "—"}</td>
                      <td style={{ padding: "0.5rem", minWidth: 280, whiteSpace: "pre-line" }}>{row.details}</td>
                      <td style={{ padding: "0.5rem", textAlign: "right", color: "#16a34a", fontWeight: row.receipts ? 600 : undefined }}>{row.receipts ? formatOMR(row.receipts) : "—"}</td>
                      <td style={{ padding: "0.5rem", textAlign: "right", color: "#dc2626", fontWeight: row.payments ? 600 : undefined }}>{row.payments ? formatOMR(row.payments) : "—"}</td>
                      <td style={{ padding: "0.5rem", textAlign: "right", fontWeight: 700, color: row.runningBalance < 0 ? "#dc2626" : "#16a34a", whiteSpace: "nowrap" }}>{formatOMR(row.runningBalance)}</td>
                    </tr>
                  ))}
                  <tr style={{ borderTop: "2px solid #1e3a5f", fontWeight: 700 }}>
                    <td colSpan={5} style={{ padding: "0.6rem" }}>Cash with custodian</td>
                    <td style={{ padding: "0.6rem", textAlign: "right", color: "#16a34a" }}>{formatOMR(rows.reduce((sum, row) => sum + row.receipts, 0))}</td>
                    <td style={{ padding: "0.6rem", textAlign: "right", color: "#dc2626" }}>{formatOMR(rows.reduce((sum, row) => sum + row.payments, 0))}</td>
                    <td style={{ padding: "0.6rem", textAlign: "right", color: closingBalance < 0 ? "#dc2626" : "#16a34a" }}>{formatOMR(closingBalance)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </motion.div>
  );
}
