import Back from "@/components/back";
import { useAuth } from "@/components/AuthProvider";
import { supabase } from "@/lib/supabase";
import { motion } from "framer-motion";
import {
  BarChart3, Loader2, Printer, RefreshCw, Search, TrendingDown, TrendingUp, Wallet,
} from "lucide-react";
import moment from "moment";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { type PettyCashBalance, formatOMR, statusLabel } from "./types";
import { usePettyCashAccess } from "./usePettyCashAccess";
import AccessDenied from "./AccessDenied";

const CARD: React.CSSProperties = {
  border: "1px solid rgba(100,100,100,0.12)",
  borderRadius: "1rem",
  padding: "1.25rem",
};

interface LedgerRow {
  id: string;
  date: string;
  reference: string;
  project_code: string;
  exp_project_code?: string | null;
  emp_id: string;
  details: string;
  receipts: number;
  payments: number;
  runningBalance: number;
  isOpeningBalance?: boolean;
}

interface ActivityPayment {
  id: number;
  date: string;
  amount: number;
  reference: string | null;
  recordedBy: string | null;
}

interface ActivityBillLine {
  id: number;
  date: string;
  reference: string;
  category: string;
  projectCode: string | null;
  particulars: string;
  claimedAmount: number;
  verifiedAmount: number | null;
  approvedAmount: number | null;
  receiptPath: string | null;
}

interface ActivityReportRow {
  id: number;
  kind: "Cash Request" | "Bill Submission" | "Balance Transfer";
  date: string;
  reference: string;
  status: string;
  projectCode: string;
  empId: string;
  custodianName: string;
  summary: string;
  requestAmount: number | null;
  claimedAmount: number | null;
  verifiedAmount: number | null;
  approvedAmount: number | null;
  paidAmount: number;
  outstanding: number | null;
  createdBy: string | null;
  createdAt: string;
  verifierId: string | null;
  verifiedDate: string | null;
  verifierRemarks: string | null;
  approverId: string | null;
  approvalDate: string | null;
  financeApproverId: string | null;
  financeApprovalDate: string | null;
  approvalRemarks: string | null;
  lines: ActivityBillLine[];
  payments: ActivityPayment[];
  destinationProjectCode?: string;
  destinationEmpId?: string;
  destinationCustodianName?: string;
  transferAmount?: number;
  transferReference?: string | null;
  remarks?: string | null;
  recordedBy?: string | null;
}

interface RequestActivitySource {
  id: number;
  request_number: string;
  request_date: string;
  status: string;
  project_code: string;
  emp_id: string;
  particulars: string;
  request_amount: number;
  verified_amount: number | null;
  verified_date: string | null;
  verifier_id: string | null;
  verifier_remarks: string | null;
  approved_amount: number | null;
  approver_id: string | null;
  approval_date: string | null;
  approval_remarks: string | null;
  created_by: string;
  created_at: string;
  petty_cash_request_payment: {
    id: number;
    payment_amount: number;
    payment_date: string;
    payment_reference: string | null;
    recorded_by: string;
  }[];
}

interface SubmissionActivitySource {
  id: number;
  submission_number: string;
  submission_date: string;
  status: string;
  project_code: string;
  emp_id: string;
  submitted_by: string;
  verifier_id: string | null;
  verified_amount: number | null;
  verified_date: string | null;
  verifier_remarks: string | null;
  petty_cash_approver_id: string | null;
  petty_cash_approval_date: string | null;
  fin_approver_id: string | null;
  fin_approval_date: string | null;
  approval_remarks: string | null;
  created_at: string;
  petty_cash_transaction: {
    id: number;
    trans_number: string;
    trans_date: string;
    exp_project_code: string | null;
    expense_category_id: number;
    particulars: string;
    exp_amount: number;
    verified_amount: number | null;
    approved_amount: number | null;
    fin_approved_amount: number | null;
    receipt_path: string | null;
  }[];
  petty_cash_reimbursement_payment: {
    id: number;
    payment_amount: number;
    payment_date: string;
    payment_reference: string | null;
    recorded_by: string;
  }[];
}

interface TransferActivitySource {
  id: number;
  transfer_number: string;
  source_project_code: string;
  source_emp_id: string;
  destination_project_code: string;
  destination_emp_id: string;
  transfer_amount: number;
  transfer_date: string;
  transfer_reference: string | null;
  remarks: string | null;
  recorded_by: string;
  created_at: string;
}

const REPORT_PAGE_SIZE = 1000;

async function loadReportPages<T>(
  loadPage: (from: number, to: number) => PromiseLike<{
    data: T[] | null;
    error: { message: string } | null;
  }>
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += REPORT_PAGE_SIZE) {
    const { data, error } = await loadPage(from, from + REPORT_PAGE_SIZE - 1);
    if (error) throw error;
    const page = data || [];
    rows.push(...page);
    if (page.length < REPORT_PAGE_SIZE) return rows;
  }
}

export default function Dashboard() {
  const { userData } = useAuth();
  const empId = userData?.emp_id ? String(userData.emp_id) : null;
  const {
    loading: accessLoading,
    canAccessDashboard,
    isAdmin,
    isApprover,
    isFinanceApprover,
  } = usePettyCashAccess();
  const canViewAll = isAdmin || isApprover || isFinanceApprover;

  const [balances, setBalances] = useState<PettyCashBalance[]>([]);
  const [custodianNames, setCustodianNames] = useState<Record<string, string>>({});
  const [balanceSearch, setBalanceSearch] = useState("");
  const [selectedProject, setSelectedProject] = useState<string | null>(null);
  const [selectedEmpId, setSelectedEmpId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [monthExpenses, setMonthExpenses] = useState(0);
  const [pendingRequests, setPendingRequests] = useState(0);
  const [pendingSubmissions, setPendingSubmissions] = useState(0);
  const [fundingAwaiting, setFundingAwaiting] = useState(0);
  const [outstandingReimb, setOutstandingReimb] = useState(0);

  // Ledger params
  const [fromDate, setFromDate] = useState(moment().startOf("month").format("YYYY-MM-DD"));
  const [toDate, setToDate] = useState(moment().format("YYYY-MM-DD"));
  const [ledgerRows, setLedgerRows] = useState<LedgerRow[]>([]);
  const [ledgerLoaded, setLedgerLoaded] = useState(false);
  const [loadingLedger, setLoadingLedger] = useState(false);
  const [ledgerClosingBalance, setLedgerClosingBalance] = useState(0);
  const [activityReportRows, setActivityReportRows] = useState<ActivityReportRow[]>([]);
  const [activityReportLoaded, setActivityReportLoaded] = useState(false);
  const [loadingActivityReport, setLoadingActivityReport] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      let balancesQuery = supabase
        .from("v_petty_cash_balance")
        .select("*")
        .eq("active", true);
      if (!canViewAll && empId) balancesQuery = balancesQuery.eq("emp_id", empId);
      const { data: balData, error: balError } = await balancesQuery;
      if (balError) throw balError;
      setBalances(balData || []);

      const custodianIds = [...new Set((balData || []).map((balance) => balance.emp_id))];
      const { data: employees, error: employeesError } = custodianIds.length
        ? await supabase.from("employees").select("emp_id, name").in("emp_id", custodianIds)
        : { data: [], error: null };
      if (employeesError) throw employeesError;
      setCustodianNames(Object.fromEntries((employees || []).map((employee) => [employee.emp_id, employee.name])));

      const totals = (balData || []).reduce((acc, b) => ({
        fundingAwaiting: acc.fundingAwaiting + b.approved_funding_awaiting_payment,
        outstandingReimb: acc.outstandingReimb + b.outstanding_reimbursement,
      }), { fundingAwaiting: 0, outstandingReimb: 0 });
      setFundingAwaiting(totals.fundingAwaiting);
      setOutstandingReimb(totals.outstandingReimb);

      // Current month approved expenses
      const startOfMonth = moment().startOf("month").format("YYYY-MM-DD");
      let monthQuery = supabase
        .from("petty_cash_transaction")
        .select("fin_approved_amount, petty_cash_submission!inner(petty_cash_approval_date, status)")
        .eq("petty_cash_submission.status", "approved")
        .gte("petty_cash_submission.petty_cash_approval_date", startOfMonth);
      if (!canViewAll && empId) monthQuery = monthQuery.eq("emp_id", empId);
      const { data: monthData, error: monthError } = await monthQuery;
      if (monthError) throw monthError;
      const monthTotal = (monthData || []).reduce((s: number, r: any) => s + Number(r.fin_approved_amount || 0), 0);
      setMonthExpenses(monthTotal);

      // Pending counts
      let requestsQuery = supabase.from("petty_cash_request").select("id", { count: "exact", head: true }).in("status", ["pending_verification", "pending_approval"]);
      let submissionsQuery = supabase.from("petty_cash_submission").select("id", { count: "exact", head: true }).in("status", ["pending_verification", "pending_petty_cash_approval"]);
      if (!canViewAll && empId) {
        requestsQuery = requestsQuery.eq("emp_id", empId);
        submissionsQuery = submissionsQuery.eq("emp_id", empId);
      }
      const { count: rCount, error: requestCountError } = await requestsQuery;
      if (requestCountError) throw requestCountError;
      setPendingRequests(rCount || 0);
      const { count: sCount, error: submissionCountError } = await submissionsQuery;
      if (submissionCountError) throw submissionCountError;
      setPendingSubmissions(sCount || 0);
    } catch (err: any) {
      toast.error(err?.message || "Failed to load dashboard");
    } finally {
      setLoading(false);
    }
  };

  const loadLedger = async (
    projectCode: string | null = selectedProject,
    custodianId: string | null = selectedEmpId
  ) => {
    if (!fromDate || !toDate || fromDate > toDate) {
      toast.error("Select a valid date range");
      return;
    }

    setLoadingLedger(true);
    setLedgerLoaded(false);
    try {
      let assignmentsQuery = supabase
        .from("pettycash_user")
        .select("project_code,emp_id,op_balance,op_date")
        .eq("active", true);
      if (projectCode) assignmentsQuery = assignmentsQuery.eq("project_code", projectCode);
      if (custodianId) assignmentsQuery = assignmentsQuery.eq("emp_id", custodianId);
      else if (!canViewAll && empId) assignmentsQuery = assignmentsQuery.eq("emp_id", empId);

      const { data: assignmentData, error: assignmentError } = await assignmentsQuery;
      if (assignmentError) throw assignmentError;
      const assignments = assignmentData || [];
      if (assignments.length === 0) {
        setLedgerRows([]);
        setLedgerClosingBalance(0);
        setLedgerLoaded(true);
        return;
      }

      const projectCodes = [...new Set(assignments.map((assignment) => assignment.project_code))];
      const custodianIds = [...new Set(assignments.map((assignment) => assignment.emp_id))];
      let receiptsQuery = supabase
        .from("petty_cash_request_payment")
        .select("id,request_id,project_code,payment_amount,payment_date,payment_reference")
        .in("project_code", projectCodes)
        .lte("payment_date", toDate)
        .order("payment_date");
      let transactionsQuery = supabase
        .from("petty_cash_transaction")
        .select("id,submission_id,project_code,exp_project_code,emp_id,expense_category_id,trans_date,particulars,fin_approved_amount,approved_amount,exp_amount")
        .in("project_code", projectCodes)
        .lte("trans_date", toDate)
        .order("trans_date");
      if (custodianIds.length) {
        receiptsQuery = receiptsQuery.in("project_code", projectCodes);
        transactionsQuery = transactionsQuery.in("emp_id", custodianIds);
      }

      const [receiptsResult, transactionsResult, transfersResult] = await Promise.all([
        receiptsQuery,
        transactionsQuery,
        supabase
          .from("petty_cash_balance_transfer")
          .select("id,transfer_number,source_project_code,source_emp_id,destination_project_code,destination_emp_id,transfer_amount,transfer_date,transfer_reference,remarks")
          .lte("transfer_date", toDate)
          .order("transfer_date"),
      ]);
      if (receiptsResult.error) throw receiptsResult.error;
      if (transactionsResult.error) throw transactionsResult.error;
      if (transfersResult.error) throw transfersResult.error;

      const requestIds = [...new Set((receiptsResult.data || []).map((payment) => payment.request_id))];
      const submissionIds = [...new Set((transactionsResult.data || []).map((transaction) => transaction.submission_id))];
      const categoryIds = [...new Set((transactionsResult.data || []).map((transaction) => transaction.expense_category_id))];
      const [requestsResult, submissionsResult, categoriesResult, reimbursementPaymentsResult] = await Promise.all([
        requestIds.length
          ? supabase.from("petty_cash_request").select("id,request_number,emp_id,particulars").in("id", requestIds)
          : Promise.resolve({ data: [], error: null }),
        submissionIds.length
          ? supabase.from("petty_cash_submission").select("id,submission_number,status").in("id", submissionIds).eq("status", "approved")
          : Promise.resolve({ data: [], error: null }),
        categoryIds.length
          ? supabase.from("petty_cash_expense_category").select("id,category_name").in("id", categoryIds)
          : Promise.resolve({ data: [], error: null }),
        submissionIds.length
          ? supabase.from("petty_cash_reimbursement_payment").select("submission_id,payment_amount,payment_date,payment_reference").in("submission_id", submissionIds).lte("payment_date", toDate).order("payment_date")
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (requestsResult.error) throw requestsResult.error;
      if (submissionsResult.error) throw submissionsResult.error;
      if (categoriesResult.error) throw categoriesResult.error;
      if (reimbursementPaymentsResult.error) throw reimbursementPaymentsResult.error;

      const requestsById = new Map((requestsResult.data || []).map((request) => [request.id, request]));
      const submissionsById = new Map((submissionsResult.data || []).map((submission) => [submission.id, submission]));
      const categoriesById = new Map((categoriesResult.data || []).map((category) => [category.id, category.category_name]));
      const reimbursementPaymentsBySubmission = new Map<number, string[]>();
      (reimbursementPaymentsResult.data || []).forEach((payment) => {
        const payments = reimbursementPaymentsBySubmission.get(payment.submission_id) || [];
        payments.push(`${moment(payment.payment_date).format("DD MMM YYYY")} ${formatOMR(Number(payment.payment_amount))}${payment.payment_reference ? ` (Ref: ${payment.payment_reference})` : ""}`);
        reimbursementPaymentsBySubmission.set(payment.submission_id, payments);
      });

      const events: Omit<LedgerRow, "runningBalance">[] = [];

      (receiptsResult.data || []).forEach((p) => {
        const request = requestsById.get(p.request_id);
        if (!request || (custodianId && request.emp_id !== custodianId) ||
          (!canViewAll && empId && request.emp_id !== empId)) return;
        events.push({
          id: `receipt-${p.id}`,
          date: p.payment_date,
          reference: request.request_number,
          project_code: p.project_code,
          emp_id: request.emp_id,
          details: `Cash received — ${request.particulars}${p.payment_reference ? ` (Ref: ${p.payment_reference})` : ""}`,
          receipts: Number(p.payment_amount),
          payments: 0,
        });
      });

      (transactionsResult.data || []).forEach((bill) => {
        const submission = submissionsById.get(bill.submission_id);
        if (!submission || (custodianId && bill.emp_id !== custodianId) ||
          (!canViewAll && empId && bill.emp_id !== empId)) return;
        const approvedAmount = Number(bill.fin_approved_amount ?? bill.approved_amount ?? bill.exp_amount);
        const reimbursements = reimbursementPaymentsBySubmission.get(bill.submission_id) || [];
        events.push({
          id: `bill-${bill.id}`,
          date: bill.trans_date,
          reference: submission.submission_number,
          project_code: bill.project_code,
          exp_project_code: bill.exp_project_code,
          emp_id: bill.emp_id,
          details: `${categoriesById.get(bill.expense_category_id) || "Expense"} — ${bill.particulars}${reimbursements.length ? `\nFinance reimbursement: ${reimbursements.join("; ")}` : "\nPaid from petty cash balance"}`,
          receipts: 0,
          payments: approvedAmount,
        });
      });

      (transfersResult.data || []).forEach((transfer) => {
        const sourceIsSelected = assignments.some((assignment) =>
          assignment.project_code === transfer.source_project_code &&
          assignment.emp_id === transfer.source_emp_id
        );
        const destinationIsSelected = assignments.some((assignment) =>
          assignment.project_code === transfer.destination_project_code &&
          assignment.emp_id === transfer.destination_emp_id
        );
        const transferReference = transfer.transfer_reference ? ` (Ref: ${transfer.transfer_reference})` : "";
        const remarks = transfer.remarks ? ` — ${transfer.remarks}` : "";

        if (sourceIsSelected) {
          events.push({
            id: `transfer-out-${transfer.id}`,
            date: transfer.transfer_date,
            reference: transfer.transfer_number,
            project_code: transfer.source_project_code,
            emp_id: transfer.source_emp_id,
            details: `Balance transferred to ${transfer.destination_project_code} / ${transfer.destination_emp_id}${transferReference}${remarks}`,
            receipts: 0,
            payments: Number(transfer.transfer_amount),
          });
        }
        if (destinationIsSelected) {
          events.push({
            id: `transfer-in-${transfer.id}`,
            date: transfer.transfer_date,
            reference: transfer.transfer_number,
            project_code: transfer.destination_project_code,
            emp_id: transfer.destination_emp_id,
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
      const accountBalances = new Map<string, number>();
      assignments.forEach((assignment) => {
        const accountKey = `${assignment.project_code}:${assignment.emp_id}`;
        accountBalances.set(accountKey, Number(assignment.op_balance || 0));
      });

      const applyEvent = (event: Omit<LedgerRow, "runningBalance">) => {
        const accountKey = `${event.project_code}:${event.emp_id}`;
        const updatedBalance = (accountBalances.get(accountKey) || 0) + event.receipts - event.payments;
        accountBalances.set(accountKey, updatedBalance);
        return updatedBalance;
      };

      events.filter((event) => event.date < fromDate).forEach((event) => {
        applyEvent(event);
      });
      const openingBalances = new Map(accountBalances);

      const rangeRows: LedgerRow[] = [];
      events.filter((event) => event.date >= fromDate).forEach((event) => {
        if (!assignments.some((item) =>
          item.project_code === event.project_code && item.emp_id === event.emp_id
        )) return;
        rangeRows.push({ ...event, runningBalance: applyEvent(event) });
      });

      const openingRows: LedgerRow[] = assignments.map((assignment) => {
        const accountKey = `${assignment.project_code}:${assignment.emp_id}`;
        return {
          id: `opening-${accountKey}`,
          date: fromDate,
          reference: "—",
          project_code: assignment.project_code,
          emp_id: assignment.emp_id,
          details: "Opening balance brought forward",
          receipts: 0,
          payments: 0,
          runningBalance: openingBalances.get(accountKey) || 0,
          isOpeningBalance: true,
        };
      });

      setLedgerRows([...openingRows, ...rangeRows]);
      setLedgerClosingBalance([...accountBalances.values()].reduce((total, balance) => total + balance, 0));
      setLedgerLoaded(true);
    } catch (err: any) {
      toast.error(err?.message || "Failed to load ledger");
    } finally {
      setLoadingLedger(false);
    }
  };

  const loadActivityReport = async () => {
    if (!fromDate || !toDate || fromDate > toDate) {
      toast.error("Select a valid date range");
      return;
    }

    setLoadingActivityReport(true);
    setActivityReportLoaded(false);
    try {
      const requestRows = await loadReportPages<RequestActivitySource>((from, to) => {
        let query = supabase
          .from("petty_cash_request")
          .select("id,request_number,request_date,status,project_code,emp_id,particulars,request_amount,verified_amount,verified_date,verifier_id,verifier_remarks,approved_amount,approver_id,approval_date,approval_remarks,created_by,created_at,petty_cash_request_payment(id,payment_amount,payment_date,payment_reference,recorded_by)")
          .gte("request_date", fromDate)
          .lte("request_date", toDate)
          .order("request_date", { ascending: false });
        if (selectedProject) query = query.eq("project_code", selectedProject);
        if (selectedEmpId) query = query.eq("emp_id", selectedEmpId);
        return query.range(from, to);
      });

      const submissionRows = await loadReportPages<SubmissionActivitySource>((from, to) => {
        let query = supabase
          .from("petty_cash_submission")
          .select("id,submission_number,submission_date,status,project_code,emp_id,submitted_by,verifier_id,verified_amount,verified_date,verifier_remarks,petty_cash_approver_id,petty_cash_approval_date,fin_approver_id,fin_approval_date,approval_remarks,created_at,petty_cash_transaction(id,trans_number,trans_date,exp_project_code,expense_category_id,particulars,exp_amount,verified_amount,approved_amount,fin_approved_amount,receipt_path),petty_cash_reimbursement_payment(id,payment_amount,payment_date,payment_reference,recorded_by)")
          .gte("submission_date", fromDate)
          .lte("submission_date", toDate)
          .order("submission_date", { ascending: false });
        if (selectedProject) query = query.eq("project_code", selectedProject);
        if (selectedEmpId) query = query.eq("emp_id", selectedEmpId);
        return query.range(from, to);
      });

      const transferRows = await loadReportPages<TransferActivitySource>((from, to) =>
        supabase
          .from("petty_cash_balance_transfer")
          .select("id,transfer_number,source_project_code,source_emp_id,destination_project_code,destination_emp_id,transfer_amount,transfer_date,transfer_reference,remarks,recorded_by,created_at")
          .gte("transfer_date", fromDate)
          .lte("transfer_date", toDate)
          .order("transfer_date", { ascending: false })
          .range(from, to)
      );
      const filteredTransferRows = transferRows.filter((transfer) => {
        const sourceMatches = (!selectedProject || transfer.source_project_code === selectedProject) &&
          (!selectedEmpId || transfer.source_emp_id === selectedEmpId);
        const destinationMatches = (!selectedProject || transfer.destination_project_code === selectedProject) &&
          (!selectedEmpId || transfer.destination_emp_id === selectedEmpId);
        return sourceMatches || destinationMatches;
      });

      const categoryIds = [...new Set(submissionRows.flatMap((submission) =>
        (submission.petty_cash_transaction || []).map((line) => line.expense_category_id)
      ))];
      const { data: categories, error: categoriesError } = categoryIds.length
        ? await supabase.from("petty_cash_expense_category").select("id,category_name").in("id", categoryIds)
        : { data: [], error: null };
      if (categoriesError) throw categoriesError;
      const categoryNames = new Map((categories || []).map((category) => [category.id, category.category_name]));

      const employeeIds = Array.from(new Set([
        ...requestRows.flatMap((request) => [
          request.emp_id, request.created_by, request.verifier_id, request.approver_id,
          ...(request.petty_cash_request_payment || []).map((payment) => payment.recorded_by),
        ]),
        ...submissionRows.flatMap((submission) => [
          submission.emp_id, submission.submitted_by, submission.verifier_id,
          submission.petty_cash_approver_id, submission.fin_approver_id,
          ...(submission.petty_cash_reimbursement_payment || []).map((payment) => payment.recorded_by),
        ]),
        ...filteredTransferRows.flatMap((transfer) => [
          transfer.source_emp_id,
          transfer.destination_emp_id,
          transfer.recorded_by,
        ]),
      ].filter((id): id is string => Boolean(id))));
      const { data: employees, error: employeesError } = employeeIds.length
        ? await supabase.from("employees").select("emp_id,name").in("emp_id", employeeIds)
        : { data: [], error: null };
      if (employeesError) throw employeesError;
      const employeeNames = new Map((employees || []).map((employee) => [employee.emp_id, employee.name]));
      const getName = (id: string | null) => id ? employeeNames.get(id) || id : "—";
      const getPersonLabel = (id: string | null) => id ? `${getName(id)} (${id})` : null;

      const requestActivity: ActivityReportRow[] = requestRows.map((request) => {
        const payments = (request.petty_cash_request_payment || []).map((payment) => ({
          id: payment.id,
          date: payment.payment_date,
          amount: Number(payment.payment_amount),
          reference: payment.payment_reference,
          recordedBy: getPersonLabel(payment.recorded_by),
        }));
        const paidAmount = payments.reduce((total, payment) => total + payment.amount, 0);
        const approvedAmount = request.approved_amount === null ? null : Number(request.approved_amount);
        return {
          id: request.id,
          kind: "Cash Request",
          date: request.request_date,
          reference: request.request_number,
          status: request.status,
          projectCode: request.project_code,
          empId: request.emp_id,
          custodianName: getName(request.emp_id),
          summary: request.particulars,
          requestAmount: Number(request.request_amount),
          claimedAmount: null,
          verifiedAmount: request.verified_amount === null ? null : Number(request.verified_amount),
          approvedAmount,
          paidAmount,
          outstanding: approvedAmount === null ? null : Math.max(0, approvedAmount - paidAmount),
          createdBy: getPersonLabel(request.created_by),
          createdAt: request.created_at,
          verifierId: getPersonLabel(request.verifier_id),
          verifiedDate: request.verified_date,
          verifierRemarks: request.verifier_remarks,
          approverId: getPersonLabel(request.approver_id),
          approvalDate: request.approval_date,
          financeApproverId: null,
          financeApprovalDate: null,
          approvalRemarks: request.approval_remarks,
          lines: [],
          payments,
        };
      });

      const submissionActivity: ActivityReportRow[] = submissionRows.map((submission) => {
        const lines = (submission.petty_cash_transaction || []).map((line) => ({
          id: line.id,
          date: line.trans_date,
          reference: line.trans_number,
          category: categoryNames.get(line.expense_category_id) || "Expense",
          projectCode: line.exp_project_code,
          particulars: line.particulars,
          claimedAmount: Number(line.exp_amount),
          verifiedAmount: line.verified_amount === null ? null : Number(line.verified_amount),
          approvedAmount: line.fin_approved_amount !== null
            ? Number(line.fin_approved_amount)
            : line.approved_amount !== null ? Number(line.approved_amount) : null,
          receiptPath: line.receipt_path,
        }));
        const actualApprovedAmounts = lines
          .map((line) => line.approvedAmount)
          .filter((amount): amount is number => amount !== null);
        const approvedAmount = actualApprovedAmounts.length
          ? actualApprovedAmounts.reduce((total, amount) => total + amount, 0)
          : null;
        const payments = (submission.petty_cash_reimbursement_payment || []).map((payment) => ({
          id: payment.id,
          date: payment.payment_date,
          amount: Number(payment.payment_amount),
          reference: payment.payment_reference,
          recordedBy: getPersonLabel(payment.recorded_by),
        }));
        const paidAmount = payments.reduce((total, payment) => total + payment.amount, 0);
        return {
          id: submission.id,
          kind: "Bill Submission",
          date: submission.submission_date,
          reference: submission.submission_number,
          status: submission.status,
          projectCode: submission.project_code,
          empId: submission.emp_id,
          custodianName: getName(submission.emp_id),
          summary: `${lines.length} bill${lines.length === 1 ? "" : "s"}`,
          requestAmount: null,
          claimedAmount: lines.reduce((total, line) => total + line.claimedAmount, 0),
          verifiedAmount: submission.verified_amount === null ? null : Number(submission.verified_amount),
          approvedAmount,
          paidAmount,
          outstanding: approvedAmount === null ? null : Math.max(0, approvedAmount - paidAmount),
          createdBy: getPersonLabel(submission.submitted_by),
          createdAt: submission.created_at,
          verifierId: getPersonLabel(submission.verifier_id),
          verifiedDate: submission.verified_date,
          verifierRemarks: submission.verifier_remarks,
          approverId: getPersonLabel(submission.petty_cash_approver_id),
          approvalDate: submission.petty_cash_approval_date,
          financeApproverId: getPersonLabel(submission.fin_approver_id),
          financeApprovalDate: submission.fin_approval_date,
          approvalRemarks: submission.approval_remarks,
          lines,
          payments,
        };
      });

      const transferActivity: ActivityReportRow[] = filteredTransferRows.map((transfer) => ({
        id: transfer.id,
        kind: "Balance Transfer",
        date: transfer.transfer_date,
        reference: transfer.transfer_number,
        status: "recorded",
        projectCode: transfer.source_project_code,
        empId: transfer.source_emp_id,
        custodianName: getName(transfer.source_emp_id),
        summary: `Transferred to ${transfer.destination_project_code} / ${getName(transfer.destination_emp_id)} (${transfer.destination_emp_id})`,
        requestAmount: null,
        claimedAmount: null,
        verifiedAmount: null,
        approvedAmount: Number(transfer.transfer_amount),
        paidAmount: 0,
        outstanding: null,
        createdBy: getPersonLabel(transfer.recorded_by),
        createdAt: transfer.created_at,
        verifierId: null,
        verifiedDate: null,
        verifierRemarks: null,
        approverId: null,
        approvalDate: null,
        financeApproverId: null,
        financeApprovalDate: null,
        approvalRemarks: transfer.remarks,
        lines: [],
        payments: [],
        destinationProjectCode: transfer.destination_project_code,
        destinationEmpId: transfer.destination_emp_id,
        destinationCustodianName: getName(transfer.destination_emp_id),
        transferAmount: Number(transfer.transfer_amount),
        transferReference: transfer.transfer_reference,
        remarks: transfer.remarks,
        recordedBy: getPersonLabel(transfer.recorded_by),
      }));

      setActivityReportRows([...requestActivity, ...submissionActivity, ...transferActivity].sort((a, b) =>
        b.date.localeCompare(a.date) || a.reference.localeCompare(b.reference)
      ));
      setActivityReportLoaded(true);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to load petty cash activity report");
    } finally {
      setLoadingActivityReport(false);
    }
  };

  useEffect(() => {
    if (!accessLoading) void load();
  }, [accessLoading, canViewAll, empId]);

  const totalAvailable = balances.reduce((s, b) => s + b.available_balance, 0);
  const totalFunding = balances.reduce((s, b) => s + b.total_funding_received, 0);
  const normalizedBalanceSearch = balanceSearch.trim().toLowerCase();
  const filteredBalances = normalizedBalanceSearch
    ? balances.filter((balance) =>
      balance.project_code.toLowerCase().includes(normalizedBalanceSearch) ||
      balance.emp_id.toLowerCase().includes(normalizedBalanceSearch) ||
      (custodianNames[balance.emp_id] || "").toLowerCase().includes(normalizedBalanceSearch)
    )
    : balances;

  const printLedger = () => {
    const report = document.querySelector<HTMLElement>(".pc-ledger-report");
    if (!report) {
      toast.error("Ledger report is not available to print");
      return;
    }

    const printWindow = window.open("", "_blank");
    if (!printWindow) {
      toast.error("Allow pop-ups to print the ledger report");
      return;
    }

    const printDocument = printWindow.document;
    printDocument.open();
    printDocument.write("<!doctype html><html><head><title>Petty Cash Transaction Ledger</title></head><body></body></html>");
    printDocument.close();

    const reportCopy = report.cloneNode(true) as HTMLElement;
    reportCopy.querySelectorAll(".pc-ledger-controls, button").forEach((element) => element.remove());
    const heading = reportCopy.querySelector<HTMLElement>(".pc-ledger-heading");
    if (heading) heading.style.display = "block";
    reportCopy.querySelectorAll<HTMLElement>("div").forEach((element) => {
      element.style.overflow = "visible";
    });

    const printStyles = printDocument.createElement("style");
    printStyles.textContent = `
      @page { size: landscape; margin: 8mm; }
      body { margin: 0; color: #111; font-family: Arial, sans-serif; }
      .pc-ledger-report { width: 100%; margin: 0 !important; }
      .pc-ledger-report table { width: 100%; border-collapse: collapse; font-size: 9px !important; }
      .pc-ledger-report thead { display: table-header-group; }
      .pc-ledger-report tr { break-inside: avoid; page-break-inside: avoid; }
      .pc-ledger-report th { background: #e5e7eb !important; color: #111 !important; }
    `;
    printDocument.head.appendChild(printStyles);
    printDocument.body.appendChild(reportCopy);
    printWindow.addEventListener("afterprint", () => printWindow.close(), { once: true });
    printWindow.focus();
    printWindow.print();
  };

  if (!accessLoading && !canAccessDashboard) {
    return (
      <AccessDenied
        title="Dashboard Restricted"
        message="Access to the petty cash dashboard is restricted to assigned custodians, Finance Approvers, Petty Cash Approvers, and Administrators."
      />
    );
  }

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} style={{ minHeight: "100svh", paddingBottom: "2rem" }}>
      <Back fixed blurBG title="Dashboard" icon={<BarChart3 width="1.125rem" />}
        extra={
          <button onClick={() => load()} style={{ padding: "0.5rem", borderRadius: "0.5rem", border: "none", background: "transparent", cursor: "pointer" }}>
            <RefreshCw width="1rem" className={loading ? "animate-spin" : ""} />
          </button>
        }
      />

      <div className="pc-page-content" style={{ paddingTop: "5rem", padding: "5rem 1rem 2rem", maxWidth: 720, margin: "0 auto" }}>

        {loading ? (
          <div style={{ textAlign: "center", padding: "3rem" }}><Loader2 className="animate-spin" /></div>
        ) : (
          <>
            {/* Summary Cards */}
            <div className="pc-summary-grid" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem", marginBottom: "1.25rem" }}>
              <div style={{ ...CARD, background: "linear-gradient(135deg,#1e3a5f,#0f2540)", color: "white", gridColumn: "1/-1" }}>
                <p style={{ fontSize: "0.72rem", opacity: 0.65, textTransform: "uppercase", letterSpacing: "0.04em" }}>Total Available Balance</p>
                <p style={{ fontSize: "1.75rem", fontWeight: 700, marginTop: "0.25rem" }}>{formatOMR(totalAvailable)}</p>
                <p style={{ fontSize: "0.75rem", opacity: 0.55, marginTop: "0.25rem" }}>Across {balances.length} active projects · Total funded: {formatOMR(totalFunding)}</p>
              </div>

              {[
                { label: "This Month Expenses", value: monthExpenses, color: "#dc2626", icon: <TrendingDown width="1rem" /> },
                { label: "Pending Requests", value: pendingRequests, isCount: true, color: "#d97706", icon: <Wallet width="1rem" /> },
                { label: "Funding Awaiting Payment", value: fundingAwaiting, color: "#7c3aed", icon: <TrendingUp width="1rem" /> },
                { label: "Outstanding Reimbursement", value: outstandingReimb, color: "#dc2626", icon: <TrendingDown width="1rem" /> },
                { label: "Submissions Pending", value: pendingSubmissions, isCount: true, color: "#d97706", icon: <Wallet width="1rem" /> },
              ].map((item, i) => (
                <div key={i} style={CARD}>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", marginBottom: "0.4rem", color: item.color }}>
                    {item.icon}
                    <p style={{ fontSize: "0.7rem", fontWeight: 600, opacity: 0.8 }}>{item.label}</p>
                  </div>
                  <p style={{ fontWeight: 700, fontSize: "1.05rem" }}>
                    {(item as any).isCount ? item.value : formatOMR(item.value as number)}
                  </p>
                </div>
              ))}
            </div>

            {/* Project-wise Balances */}
            <h3 style={{ fontWeight: 700, fontSize: "0.9rem", marginBottom: "0.75rem" }}>Project Balances</h3>
            <div style={{ position: "relative", marginBottom: "0.75rem" }}>
              <Search width="0.9rem" height="0.9rem" style={{ position: "absolute", left: "0.75rem", top: "50%", transform: "translateY(-50%)", opacity: 0.5, pointerEvents: "none" }} />
              <input
                type="search"
                aria-label="Search projects or custodians"
                placeholder="Search projects or custodians..."
                value={balanceSearch}
                onChange={(event) => setBalanceSearch(event.target.value)}
                style={{ width: "100%", boxSizing: "border-box", padding: "0.65rem 0.75rem 0.65rem 2.25rem", borderRadius: "0.65rem", border: "1px solid rgba(100,100,100,0.2)", fontSize: "0.85rem", fontFamily: "inherit" }}
              />
            </div>
            <div className="pc-project-balances">
              {filteredBalances.length === 0 ? (
                <p style={{ textAlign: "center", color: "#64748b", padding: "1rem 0.5rem", fontSize: "0.85rem" }}>
                  {balances.length === 0 ? "No project balances available." : "No projects or custodians match your search."}
                </p>
              ) : filteredBalances.map((b) => (
                <button
                  key={`${b.project_code}-${b.emp_id}`}
                  type="button"
                  onClick={() => {
                    setSelectedProject(b.project_code);
                    setSelectedEmpId(b.emp_id);
                    setActivityReportLoaded(false);
                    void loadLedger(b.project_code, b.emp_id);
                  }}
                  style={{ ...CARD, width: "100%", marginBottom: "0.5rem", display: "flex", justifyContent: "space-between", alignItems: "center", textAlign: "left", color: "inherit", background: selectedProject === b.project_code && selectedEmpId === b.emp_id ? "rgba(30,58,95,0.06)" : "transparent", cursor: "pointer" }}
                >
                  <div>
                    <p style={{ fontWeight: 700 }}>{b.project_code}</p>
                    <p style={{ fontSize: "0.72rem", color: "#64748b" }}>
                      Custodian: {b.emp_id}{custodianNames[b.emp_id] ? ` · ${custodianNames[b.emp_id]}` : ""}
                    </p>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <p style={{ fontWeight: 700, color: b.available_balance < 0 ? "#dc2626" : "#16a34a" }}>{formatOMR(b.available_balance)}</p>
                    {b.outstanding_reimbursement > 0 && (
                      <p style={{ fontSize: "0.7rem", color: "#dc2626" }}>Reimb: {formatOMR(b.outstanding_reimbursement)}</p>
                    )}
                  </div>
                </button>
              ))}
            </div>

            <section className="pc-activity-report" style={{ ...CARD, marginTop: "1.75rem" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem", marginBottom: "0.5rem" }}>
                <h3 style={{ fontWeight: 700, fontSize: "0.95rem" }}>Petty Cash Transaction Report</h3>
                {selectedProject && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedProject(null);
                      setSelectedEmpId(null);
                      setLedgerRows([]);
                      setLedgerClosingBalance(0);
                      setLedgerLoaded(false);
                      setActivityReportLoaded(false);
                    }}
                    style={{ border: "none", background: "transparent", color: "#1e3a5f", fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap" }}
                  >
                    All projects
                  </button>
                )}
              </div>
              <p style={{ fontSize: "0.75rem", color: "#64748b", marginBottom: "0.875rem" }}>
                Includes every request and bill submission status for {selectedProject ? `${selectedProject}${selectedEmpId ? ` · Custodian ${selectedEmpId}` : ""}` : "all projects"} in the selected date range. Select a project balance above to narrow the report.
              </p>
              <div className="pc-activity-controls" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem", marginBottom: "0.75rem" }}>
                <label style={{ fontSize: "0.72rem", fontWeight: 600 }}>From
                  <input type="date" value={fromDate} onChange={(event) => { setFromDate(event.target.value); setActivityReportLoaded(false); }} style={{ width: "100%", marginTop: "0.25rem", padding: "0.6rem", borderRadius: "0.5rem", border: "1px solid rgba(100,100,100,0.2)", fontSize: "0.85rem", fontFamily: "inherit" }} />
                </label>
                <label style={{ fontSize: "0.72rem", fontWeight: 600 }}>To
                  <input type="date" value={toDate} onChange={(event) => { setToDate(event.target.value); setActivityReportLoaded(false); }} style={{ width: "100%", marginTop: "0.25rem", padding: "0.6rem", borderRadius: "0.5rem", border: "1px solid rgba(100,100,100,0.2)", fontSize: "0.85rem", fontFamily: "inherit" }} />
                </label>
              </div>
              <button
                type="button"
                onClick={loadActivityReport}
                disabled={loadingActivityReport}
                style={{ width: "100%", padding: "0.7rem", borderRadius: "0.6rem", border: "none", background: "#1e3a5f", color: "white", fontWeight: 600, cursor: loadingActivityReport ? "wait" : "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: "0.4rem" }}
              >
                {loadingActivityReport ? <Loader2 className="animate-spin" width="0.9rem" /> : "Load Transaction Report"}
              </button>

              {activityReportLoaded && activityReportRows.length === 0 && (
                <p style={{ textAlign: "center", color: "#64748b", padding: "1.5rem 0.5rem" }}>
                  No petty cash requests, bill submissions, or balance transfers in this date range.
                </p>
              )}
              {activityReportLoaded && activityReportRows.length > 0 && (
                <>
                  <p style={{ fontSize: "0.75rem", color: "#64748b", margin: "0.875rem 0" }}>
                    {activityReportRows.length} record{activityReportRows.length === 1 ? "" : "s"} · sorted newest first
                  </p>
                  <div className="pc-activity-grid">
                    {activityReportRows.map((row) => (
                      <article key={`${row.kind}-${row.id}`} className="pc-activity-card" style={{ border: "1px solid rgba(100,100,100,0.14)", borderRadius: "0.75rem", padding: "1rem", minWidth: 0 }}>
                        <header style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.75rem", marginBottom: "0.5rem" }}>
                          <div style={{ minWidth: 0 }}>
                            <p style={{ fontSize: "0.7rem", textTransform: "uppercase", letterSpacing: "0.04em", color: "#64748b" }}>{row.kind}</p>
                            <h4 style={{ fontSize: "0.9rem", fontWeight: 700, overflowWrap: "anywhere" }}>{row.reference}</h4>
                          </div>
                          <span style={{ flexShrink: 0, borderRadius: "999px", background: "rgba(100,100,100,0.09)", padding: "0.3rem 0.55rem", fontSize: "0.7rem", fontWeight: 600 }}>
                            {statusLabel[row.status] || row.status}
                          </span>
                        </header>
                        <p style={{ fontSize: "0.75rem", color: "#64748b", marginBottom: "0.5rem" }}>
                          {moment(row.date).format("DD MMM YYYY")} · {row.projectCode} · {row.empId}{row.custodianName !== row.empId ? ` — ${row.custodianName}` : ""}
                        </p>
                        <p style={{ fontSize: "0.82rem", marginBottom: "0.75rem", overflowWrap: "anywhere" }}>{row.summary}</p>

                        {row.kind === "Balance Transfer" && (
                          <div className="pc-activity-workflow" style={{ marginBottom: "0.75rem" }}>
                            <p><strong>Transfer amount:</strong> {formatOMR(row.transferAmount || 0)}</p>
                            <p><strong>Destination:</strong> {row.destinationProjectCode} / {row.destinationCustodianName} ({row.destinationEmpId})</p>
                            {row.transferReference && <p><strong>Reference:</strong> {row.transferReference}</p>}
                            {row.remarks && <p><strong>Remarks:</strong> {row.remarks}</p>}
                            <p><strong>Recorded by:</strong> {row.recordedBy || "—"} · {moment(row.createdAt).format("DD MMM YYYY, HH:mm")}</p>
                          </div>
                        )}

                        {row.kind !== "Balance Transfer" && <div className="pc-activity-metrics">
                          {row.requestAmount !== null && <div><span>Requested</span><strong>{formatOMR(row.requestAmount)}</strong></div>}
                          {row.claimedAmount !== null && <div><span>Claimed</span><strong>{formatOMR(row.claimedAmount)}</strong></div>}
                          <div><span>Verified</span><strong>{row.verifiedAmount === null ? "—" : formatOMR(row.verifiedAmount)}</strong></div>
                          <div><span>Approved</span><strong>{row.approvedAmount === null ? "—" : formatOMR(row.approvedAmount)}</strong></div>
                          <div><span>Paid</span><strong>{formatOMR(row.paidAmount)}</strong></div>
                          <div><span>Outstanding</span><strong>{row.outstanding === null ? "—" : formatOMR(row.outstanding)}</strong></div>
                        </div>}

                        {row.kind !== "Balance Transfer" && <div className="pc-activity-workflow">
                          <p><strong>Entered by:</strong> {row.createdBy || "—"} · {moment(row.createdAt).format("DD MMM YYYY, HH:mm")}</p>
                          <p><strong>Verifier:</strong> {row.verifierId || "Not assigned"} · {row.verifiedDate ? moment(row.verifiedDate).format("DD MMM YYYY, HH:mm") : row.verifiedAmount === null ? "Not verified" : "Verified"}</p>
                          {row.verifierRemarks && <p><strong>Verifier remarks:</strong> {row.verifierRemarks}</p>}
                          <p><strong>{row.kind === "Cash Request" ? "Approver" : "Petty Cash approver"}:</strong> {row.approverId || "Not assigned"} · {row.approvalDate ? moment(row.approvalDate).format("DD MMM YYYY, HH:mm") : "No approval date"}</p>
                          {row.financeApproverId && <p><strong>Finance approver:</strong> {row.financeApproverId} · {row.financeApprovalDate ? moment(row.financeApprovalDate).format("DD MMM YYYY, HH:mm") : "No finance approval date"}</p>}
                          {row.approvalRemarks && <p><strong>Approval remarks:</strong> {row.approvalRemarks}</p>}
                        </div>}

                        {row.lines.length > 0 && (
                          <div className="pc-activity-table-scroll">
                            <table className="pc-activity-table">
                              <thead><tr>{["Bill Date", "Category", "Particulars", "Claimed", "Verified", "Approved", "Receipt", "Bill No.", "Expense Project"].map((heading) => <th key={heading} style={{ textAlign: ["Claimed", "Verified", "Approved"].includes(heading) ? "right" : "left" }}>{heading}</th>)}</tr></thead>
                              <tbody>
                                {row.lines.map((line) => (
                                  <tr key={line.id}>
                                    <td>{moment(line.date).format("DD MMM YYYY")}</td>
                                    <td>{line.category}</td>
                                    <td>{line.particulars}</td>
                                    <td style={{ textAlign: "right" }}>{line.claimedAmount.toFixed(3)}</td>
                                    <td style={{ textAlign: "right" }}>{line.verifiedAmount === null ? "—" : line.verifiedAmount.toFixed(3)}</td>
                                    <td style={{ textAlign: "right" }}>{line.approvedAmount === null ? "—" : line.approvedAmount.toFixed(3)}</td>
                                    <td>{line.receiptPath || "—"}</td>
                                    <td>{line.reference}</td>
                                    <td>{line.projectCode || "—"}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}

                        <div style={{ marginTop: "0.75rem" }}>
                          <p style={{ fontSize: "0.72rem", fontWeight: 700, marginBottom: "0.25rem" }}>Payments ({row.payments.length})</p>
                          {row.payments.length === 0 ? (
                            <p style={{ fontSize: "0.75rem", color: "#64748b" }}>No payment recorded</p>
                          ) : row.payments.map((payment) => (
                            <p key={payment.id} style={{ fontSize: "0.75rem", color: "#475569", overflowWrap: "anywhere" }}>
                              {moment(payment.date).format("DD MMM YYYY")} · {formatOMR(payment.amount)}{payment.reference ? ` · Ref: ${payment.reference}` : ""} · Recorded by {payment.recordedBy || "—"}
                            </p>
                          ))}
                        </div>
                      </article>
                    ))}
                  </div>
                </>
              )}
            </section>

            {/* Ledger section */}
            <div className="pc-ledger-report" style={{ marginTop: "1.75rem" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "0.875rem" }}>
                <h3 style={{ fontWeight: 700, fontSize: "0.9rem" }}>
                {selectedProject ? `${selectedProject} Details` : "Transaction Ledger"}
                </h3>
                {selectedProject && (
                <button type="button" onClick={() => { setSelectedProject(null); setSelectedEmpId(null); setLedgerRows([]); setLedgerClosingBalance(0); setLedgerLoaded(false); setActivityReportLoaded(false); }} style={{ border: "none", background: "transparent", color: "#1e3a5f", fontWeight: 600, cursor: "pointer" }}>
                  All projects
                </button>
                )}
              </div>
              <header className="pc-ledger-heading" style={{ display: "none", textAlign: "center", marginBottom: "0.75rem" }}>
                <h2 style={{ fontWeight: 700 }}>Sohar Star United LLC</h2>
                <p>Petty Cash Transaction Ledger</p>
                <p>{moment(fromDate).format("DD MMM YYYY")} – {moment(toDate).format("DD MMM YYYY")}</p>
                {selectedProject && <p>{selectedProject} · Custodian {selectedEmpId}</p>}
              </header>
              <p className="pc-ledger-controls" style={{ fontSize: "0.75rem", color: "#64748b", marginBottom: "0.75rem" }}>
                Click a project balance above to view cash receipts, approved bill payments, and petty cash balance transfers for this date range.
              </p>

              <div className="pc-ledger-controls" style={{ display: "flex", gap: "0.5rem", marginBottom: "1rem" }}>
                <button onClick={() => loadLedger()} disabled={loadingLedger} style={{ flex: 1, padding: "0.7rem", borderRadius: "0.6rem", border: "none", background: "#1e3a5f", color: "white", fontWeight: 600, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: "0.4rem" }}>
                  {loadingLedger ? <Loader2 className="animate-spin" width="0.9rem" /> : "Load Ledger"}
                </button>
                {ledgerRows.length > 0 && (
                  <button onClick={printLedger} style={{ padding: "0.7rem 1rem", borderRadius: "0.6rem", border: "1px solid rgba(100,100,100,0.2)", background: "transparent", fontWeight: 600, cursor: "pointer", display: "flex", alignItems: "center", gap: "0.4rem", fontSize: "0.85rem" }}>
                    <Printer width="0.9rem" /> Print
                  </button>
                )}
              </div>

              {ledgerLoaded && !ledgerRows.some((row) => !row.isOpeningBalance) && (
                <p style={{ textAlign: "center", color: "#64748b", padding: "1.5rem" }}>
                  No cash receipts, approved bills, or balance transfers in this date range.
                </p>
              )}
              {ledgerRows.length > 0 && (
                <div style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.8rem" }}>
                    <thead>
                      <tr style={{ background: "#1e3a5f", color: "white" }}>
                        {["Sl. No.", "Date", "Reference", "Project", "Expense Project", "Custodian", "Details", "Cash Received", "Payments (Approved Bills)", "Running Balance"].map((h) => (
                          <th key={h} style={{ padding: "0.6rem 0.75rem", textAlign: ["Cash Received", "Payments (Approved Bills)", "Running Balance"].includes(h) ? "right" : "left", fontWeight: 600, fontSize: "0.75rem", whiteSpace: "nowrap" }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {ledgerRows.map((row, i) => (
                        <tr key={row.id} style={{ borderBottom: "1px solid rgba(100,100,100,0.1)", background: i % 2 === 0 ? "transparent" : "rgba(100,100,100,0.02)", verticalAlign: "top" }}>
                          <td style={{ padding: "0.5rem 0.75rem" }}>{row.isOpeningBalance ? "—" : ledgerRows.slice(0, i).filter((entry) => !entry.isOpeningBalance).length + 1}</td>
                          <td style={{ padding: "0.5rem 0.75rem", whiteSpace: "nowrap" }}>{row.isOpeningBalance ? "—" : moment(row.date).format("DD MMM YYYY")}</td>
                          <td style={{ padding: "0.5rem 0.75rem" }}>{row.reference}</td>
                          <td style={{ padding: "0.5rem 0.75rem" }}>{row.project_code}</td>
                          <td style={{ padding: "0.5rem 0.75rem" }}>{row.exp_project_code || "—"}</td>
                          <td style={{ padding: "0.5rem 0.75rem" }}>{row.emp_id}</td>
                          <td style={{ padding: "0.5rem 0.75rem", minWidth: 280, whiteSpace: "pre-line" }}>{row.details}</td>
                          <td style={{ padding: "0.5rem 0.75rem", textAlign: "right", color: "#16a34a", fontWeight: row.receipts > 0 ? 600 : undefined }}>
                            {row.receipts > 0 ? formatOMR(row.receipts) : "—"}
                          </td>
                          <td style={{ padding: "0.5rem 0.75rem", textAlign: "right", color: "#dc2626", fontWeight: row.payments > 0 ? 600 : undefined }}>
                            {row.payments > 0 ? formatOMR(row.payments) : "—"}
                          </td>
                          <td style={{ padding: "0.5rem 0.75rem", textAlign: "right", fontWeight: 600, color: row.runningBalance < 0 ? "#dc2626" : "#16a34a", whiteSpace: "nowrap" }}>
                            {formatOMR(row.runningBalance)}
                          </td>
                        </tr>
                      ))}
                      <tr style={{ borderTop: "2px solid #1e3a5f", fontWeight: 700 }}>
                        <td colSpan={7} style={{ padding: "0.6rem 0.75rem" }}>Total</td>
                        <td style={{ padding: "0.6rem 0.75rem", textAlign: "right", color: "#16a34a" }}>
                          {formatOMR(ledgerRows.reduce((s, r) => s + r.receipts, 0))}
                        </td>
                        <td style={{ padding: "0.6rem 0.75rem", textAlign: "right", color: "#dc2626" }}>
                          {formatOMR(ledgerRows.reduce((s, r) => s + r.payments, 0))}
                        </td>
                        <td style={{ padding: "0.6rem 0.75rem", textAlign: "right", color: ledgerClosingBalance < 0 ? "#dc2626" : "#16a34a" }}>
                          {formatOMR(ledgerClosingBalance)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </motion.div>
  );
}
