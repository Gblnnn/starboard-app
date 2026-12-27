import { useAuth } from "@/components/AuthProvider";
import Back from "@/components/back";
import { supabase } from "@/lib/supabase";
import { motion, AnimatePresence } from "framer-motion";
import {
  AlertCircle, Check, CheckSquare, ChevronDown, FileText, Fuel, Loader2,
  Printer, Plus, Search, Send, Square, Trash2, X,
} from "lucide-react";
import moment from "moment";
import { Fragment, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  type PettyCashExpenseCategory,
  type FuelLogEntry,
  formatOMR,
  normalizeVerifierId,
  statusLabel,
} from "./types";
import { usePettyCashAccess } from "./usePettyCashAccess";
import AccessDenied from "./AccessDenied";

interface BillLine {
  id: string; // client-side temp id
  expense_category_id: number;
  category_name: string;
  exp_project_code: string;
  trans_date: string;
  particulars: string;
  exp_amount: string;
  fuel_log_id: string | null;
  is_fuel: boolean;
}

interface ProjectAssignment {
  project_code: string;
  emp_id: string;
  assignment_id: number;
  available_balance: number;
  verifier_id: string | null;
}

interface BillReportRow {
  id: number;
  submission_number: string;
  submission_date: string;
  status: string;
  project_code: string;
  emp_id: string;
  custodian_name: string;
  petty_cash_approver_id: string | null;
  approver_name: string;
  bills: {
    exp_project_code: string | null;
    trans_date: string;
    particulars: string;
    approved_amount: number;
  }[];
  approved_amount: number;
  reimbursed_amount: number;
  outstanding: number;
}

type BillReportPrintStatus = "pending" | "approved";

const PENDING_BILL_STATUSES = ["pending_verification", "pending_petty_cash_approval"];
const APPROVED_BILL_STATUSES = ["approved"];

const INPUT_STYLE: React.CSSProperties = {
  width: "100%",
  padding: "0.75rem 0.875rem",
  borderRadius: "0.65rem",
  border: "1px solid rgba(100,100,100,0.2)",
  fontSize: "0.9rem",
  fontFamily: "inherit",
  boxSizing: "border-box",
};

const SELECT_STYLE: React.CSSProperties = {
  ...INPUT_STYLE,
  backgroundColor: "#fff",
  color: "#111",
};

const LABEL_STYLE: React.CSSProperties = {
  fontSize: "0.75rem",
  fontWeight: 600,
  marginBottom: "0.3rem",
  display: "block",
  opacity: 0.7,
};

interface SearchableOption {
  value: string;
  label: string;
}

function SearchableSelect({
  value,
  onChange,
  options,
  placeholder,
  disabled = false,
  allowClear = false,
}: {
  value: string;
  onChange: (value: string) => void;
  options: SearchableOption[];
  placeholder: string;
  disabled?: boolean;
  allowClear?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const selectedOption = options.find((option) => option.value === value);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    if (open) document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open]);

  const normalizedQuery = query.trim().toLowerCase();
  const filteredOptions = options.filter((option) =>
    option.label.toLowerCase().includes(normalizedQuery) ||
    option.value.toLowerCase().includes(normalizedQuery)
  );

  return (
    <div ref={containerRef} style={{ position: "relative", width: "100%" }}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          if (!disabled) {
            setOpen((previous) => !previous);
            setQuery("");
          }
        }}
        style={{
          ...SELECT_STYLE,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          cursor: disabled ? "not-allowed" : "pointer",
          textAlign: "left",
          color: selectedOption ? "#111" : "rgba(100,100,100,0.6)",
        }}
      >
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}>
          {selectedOption?.label || placeholder}
        </span>
        <ChevronDown
          width="0.95rem"
          style={{
            transition: "transform 0.2s ease",
            transform: open ? "rotate(180deg)" : "rotate(0deg)",
            opacity: 0.6,
            flexShrink: 0,
          }}
        />
      </button>

      {open && (
        <div style={{
          position: "absolute",
          top: "calc(100% + 4px)",
          left: 0,
          right: 0,
          zIndex: 150,
          background: "#fff",
          border: "1px solid rgba(100,100,100,0.25)",
          borderRadius: "0.75rem",
          boxShadow: "0 10px 25px -5px rgba(0,0,0,0.2)",
          padding: "0.5rem",
        }}>
          <div style={{
            display: "flex",
            alignItems: "center",
            gap: "0.4rem",
            padding: "0.4rem 0.6rem",
            borderRadius: "0.5rem",
            border: "1px solid rgba(100,100,100,0.2)",
            marginBottom: "0.4rem",
          }}>
            <Search width="0.85rem" style={{ opacity: 0.5, flexShrink: 0 }} />
            <input
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Type to search..."
              style={{
                width: "100%",
                border: "none",
                background: "transparent",
                outline: "none",
                fontSize: "0.82rem",
                fontFamily: "inherit",
              }}
            />
            {query && (
              <button type="button" onClick={() => setQuery("")} style={{ background: "none", border: "none", cursor: "pointer", padding: 0, display: "flex" }}>
                <X width="0.8rem" />
              </button>
            )}
          </div>
          <div style={{ maxHeight: "180px", overflowY: "auto" }}>
            {allowClear && (
              <button
                type="button"
                onClick={() => {
                  onChange("");
                  setOpen(false);
                }}
                style={{
                  width: "100%",
                  textAlign: "left",
                  padding: "0.5rem 0.6rem",
                  borderRadius: "0.45rem",
                  border: "none",
                  background: !value ? "rgba(30,58,95,0.1)" : "transparent",
                  cursor: "pointer",
                  fontSize: "0.82rem",
                }}
              >
                {placeholder}
              </button>
            )}
            {filteredOptions.length === 0 ? (
              <div style={{ padding: "0.75rem", textAlign: "center", fontSize: "0.8rem", opacity: 0.6 }}>No results found</div>
            ) : filteredOptions.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
                style={{
                  width: "100%",
                  textAlign: "left",
                  padding: "0.5rem 0.6rem",
                  borderRadius: "0.45rem",
                  border: "none",
                  background: option.value === value ? "rgba(30,58,95,0.1)" : "transparent",
                  color: option.value === value ? "#1e3a5f" : "inherit",
                  fontWeight: option.value === value ? 700 : 400,
                  fontSize: "0.82rem",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "0.5rem",
                }}
              >
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{option.label}</span>
                {option.value === value && <Check width="0.85rem" style={{ flexShrink: 0 }} />}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default function SubmitBills() {
  const { userData } = useAuth();
  const navigate = useNavigate();
  const empId = userData?.emp_id ? String(userData.emp_id) : null;
  const { loading: accessLoading, isAdmin, canSubmitBills } = usePettyCashAccess();

  // Assignment / project state
  const [assignments, setAssignments] = useState<ProjectAssignment[]>([]);
  const [selectedProject, setSelectedProject] = useState("");
  const [loadingAssignments, setLoadingAssignments] = useState(true);
  const [projects, setProjects] = useState<{ project_code: string; project_name: string }[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(true);

  // Categories
  const [categories, setCategories] = useState<PettyCashExpenseCategory[]>([]);

  // Submission form state
  const [submissionDate, setSubmissionDate] = useState(moment().format("YYYY-MM-DD"));
  const [bills, setBills] = useState<BillLine[]>([]);

  // New bill line form
  const [newCategoryId, setNewCategoryId] = useState<number | "">("");
  const [newExpenseProjectCode, setNewExpenseProjectCode] = useState("");
  const [newDate, setNewDate] = useState(moment().format("YYYY-MM-DD"));
  const [newParticulars, setNewParticulars] = useState("");
  const [newAmount, setNewAmount] = useState("");

  // Fuel bills
  const [fuelBills, setFuelBills] = useState<FuelLogEntry[]>([]);
  const [loadingFuel, setLoadingFuel] = useState(false);
  const [selectedFuelIds, setSelectedFuelIds] = useState<Set<string>>(new Set());

  const [submitting, setSubmitting] = useState(false);
  const [reportFrom, setReportFrom] = useState(moment().startOf("month").format("YYYY-MM-DD"));
  const [reportTo, setReportTo] = useState(moment().format("YYYY-MM-DD"));
  const [billReportRows, setBillReportRows] = useState<BillReportRow[]>([]);
  const [loadingReport, setLoadingReport] = useState(false);
  const [reportLoaded, setReportLoaded] = useState(false);
  const [printStatus, setPrintStatus] = useState<BillReportPrintStatus | null>(null);

  const selectedAssignment = assignments.find((a) => a.project_code === selectedProject);
  const projectNameByCode = new Map(projects.map((project) => [project.project_code, project.project_name]));
  const projectOptions = isAdmin
    ? projects.map((project) => ({
      ...project,
      assignment: assignments.find((assignment) => assignment.project_code === project.project_code),
    }))
    : assignments.map((assignment) => ({
      project_code: assignment.project_code,
      project_name: projectNameByCode.get(assignment.project_code) || "",
      assignment,
    }));
  const statusesForPrint = printStatus === "pending"
    ? PENDING_BILL_STATUSES
    : APPROVED_BILL_STATUSES;
  const reportRowsForDisplay = printStatus
    ? billReportRows.filter((submission) => statusesForPrint.includes(submission.status))
    : billReportRows;
  const hasApprovedSubmissions = billReportRows.some((submission) =>
    APPROVED_BILL_STATUSES.includes(submission.status)
  );
  const reportCustodians = [...new Set(reportRowsForDisplay.map(
    (submission) => `${submission.custodian_name || "Unknown"} (${submission.emp_id})`
  ))];
  const reportApprovers = [...new Map(reportRowsForDisplay
    .filter((submission) => submission.petty_cash_approver_id)
    .map((submission) => [
      submission.petty_cash_approver_id!,
      `${submission.approver_name || "Unknown"} (${submission.petty_cash_approver_id})`,
    ])).values()];
  const loadBillSubmissions = async () => {
    if (!empId && !isAdmin) {
      toast.error("Employee ID not found");
      return;
    }
    if (!selectedProject) {
      toast.error("Select a project");
      return;
    }
    if (!reportFrom || !reportTo || reportFrom > reportTo) {
      toast.error("Select a valid date range");
      return;
    }

    setLoadingReport(true);
    setReportLoaded(false);
    try {
      const reportSelect = "id,submission_number,submission_date,status,project_code,emp_id,petty_cash_approver_id,petty_cash_transaction(exp_project_code,trans_date,particulars,exp_amount,approved_amount,fin_approved_amount),petty_cash_reimbursement_payment(payment_amount)";
      const pendingQuery = supabase
        .from("petty_cash_submission")
        .select(reportSelect)
        .eq("project_code", selectedProject)
        .in("status", ["pending_verification", "pending_petty_cash_approval"])
        .gte("submission_date", reportFrom)
        .lte("submission_date", reportTo)
        .order("submission_date", { ascending: true });
      if (!isAdmin) pendingQuery.eq("emp_id", empId!);

      const [approvedResult, pendingResult] = await Promise.all([
        supabase
          .from("petty_cash_submission")
          .select(reportSelect)
          .eq("project_code", selectedProject)
          .eq("status", "approved")
          .gte("submission_date", reportFrom)
          .lte("submission_date", reportTo)
          .order("submission_date", { ascending: true }),
        pendingQuery,
      ]);
      if (approvedResult.error) throw approvedResult.error;
      if (pendingResult.error) throw pendingResult.error;
      const submissions = [
        ...(approvedResult.data || []),
        ...(pendingResult.data || []),
      ].sort((a, b) => a.submission_date.localeCompare(b.submission_date));

      const employeeIds = [...new Set(submissions.flatMap((submission) => [
        submission.emp_id,
        ...(submission.petty_cash_approver_id ? [submission.petty_cash_approver_id] : []),
      ]))];
      const { data: employees, error: employeesError } = employeeIds.length
        ? await supabase.from("employees").select("emp_id, name").in("emp_id", employeeIds)
        : { data: [], error: null };
      if (employeesError) throw employeesError;
      const employeeNames = new Map((employees || []).map((employee) => [employee.emp_id, employee.name]));
      const rows: BillReportRow[] = submissions.map((submission) => {
        const transactions = submission.petty_cash_transaction || [];
        const approvedAmount = transactions.reduce(
          (total, transaction) => total + Number(transaction.fin_approved_amount ?? transaction.approved_amount ?? transaction.exp_amount),
          0
        );
        const reimbursedAmount = submission.status === "approved"
          ? (submission.petty_cash_reimbursement_payment || []).reduce(
            (total, payment) => total + Number(payment.payment_amount || 0),
            0
          )
          : 0;
        return {
          id: submission.id,
          submission_number: submission.submission_number,
          submission_date: submission.submission_date,
          status: submission.status,
          project_code: submission.project_code,
          emp_id: submission.emp_id,
          custodian_name: employeeNames.get(submission.emp_id) || (submission.emp_id === empId ? userData?.name || "" : ""),
          petty_cash_approver_id: submission.petty_cash_approver_id,
          approver_name: submission.petty_cash_approver_id ? employeeNames.get(submission.petty_cash_approver_id) || "" : "",
          bills: transactions.map((transaction) => ({
            exp_project_code: transaction.exp_project_code,
            trans_date: transaction.trans_date,
            particulars: transaction.particulars,
            approved_amount: Number(
              transaction.fin_approved_amount ?? transaction.approved_amount ?? transaction.exp_amount
            ),
          })),
          approved_amount: approvedAmount,
          reimbursed_amount: reimbursedAmount,
          outstanding: submission.status === "approved"
            ? Math.max(0, approvedAmount - reimbursedAmount)
            : 0,
        };
      });
      setBillReportRows(rows);
      setReportLoaded(true);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to load bill submissions");
    } finally {
      setLoadingReport(false);
    }
  };

  useEffect(() => {
    if (!printStatus) return;
    document.body.classList.add("pc-print-mode");
    window.print();
  }, [printStatus]);

  useEffect(() => {
    const clearPrintMode = () => {
      document.body.classList.remove("pc-print-mode");
      setPrintStatus(null);
    };
    window.addEventListener("afterprint", clearPrintMode);
    return () => {
      window.removeEventListener("afterprint", clearPrintMode);
      document.body.classList.remove("pc-print-mode");
    };
  }, []);

  useEffect(() => {
    const loadProjects = async () => {
      try {
        const { data, error } = await supabase
          .from("projects")
          .select("project_code, project_name")
          .eq("Active_YN", "Yes")
          .order("project_code");
        if (error) throw error;
        setProjects(data || []);
      } catch (err: unknown) {
        toast.error(err instanceof Error ? err.message : "Failed to load projects");
      } finally {
        setLoadingProjects(false);
      }
    };
    void loadProjects();
  }, []);

  useEffect(() => {
    setNewExpenseProjectCode(selectedProject);
  }, [selectedProject]);

  // Load assignments
  useEffect(() => {
    if (!empId && !isAdmin) {
      setLoadingAssignments(false);
      return;
    }
    const load = async () => {
      setLoadingAssignments(true);
      try {
        const { data, error } = empId
          ? await supabase
            .from("pettycash_user")
            .select("id, project_code, emp_id, verifier_id")
            .eq("emp_id", empId)
            .eq("active", true)
          : { data: [], error: null };
        if (error) throw error;

        const withBalance = await Promise.all(
          (data || []).map(async (a) => {
            const { data: bal } = await supabase
              .from("v_petty_cash_balance")
              .select("available_balance")
              .eq("project_code", a.project_code)
              .eq("emp_id", a.emp_id)
              .maybeSingle();
            return {
              project_code: a.project_code,
              emp_id: a.emp_id,
              assignment_id: a.id,
              available_balance: Number(bal?.available_balance ?? 0),
              verifier_id: a.verifier_id,
            };
          })
        );
        setAssignments(withBalance);
        if (!isAdmin && withBalance.length === 1) setSelectedProject(withBalance[0].project_code);
      } catch (err: any) {
        toast.error(err?.message || "Failed to load assignments");
      } finally {
        setLoadingAssignments(false);
      }
    };
    load();
  }, [empId, isAdmin]);

  // Load categories
  useEffect(() => {
    supabase
      .from("petty_cash_expense_category")
      .select("*")
      .eq("active", true)
      .order("sort_order", { ascending: true })
      .then(({ data }) => setCategories(data || []));
  }, []);

  // Load eligible fuel bills when project changes
  useEffect(() => {
    if (!selectedProject || !empId) {
      setFuelBills([]);
      setSelectedFuelIds(new Set());
      return;
    }
    const load = async () => {
      setLoadingFuel(true);
      try {
        // Eligible: employee_code matches empId, project matches, not claimed
        const { data, error } = await supabase
          .from("fuel_log")
          .select("id, date, bill_date, employee_code, employee_name, project, vehicle_number, odometer_reading, amount_spent, litres, petty_cash_submission_id")
          .eq("employee_code", empId)
          .eq("project", selectedProject)
          .is("petty_cash_submission_id", null)
          .order("date", { ascending: false });
        if (error) throw error;

        // Filter out bills already in bills list as fuel entries
        const alreadySelected = new Set(bills.filter((b) => b.fuel_log_id !== null).map((b) => b.fuel_log_id!));
        setFuelBills((data || []).filter((f) => !alreadySelected.has(f.id)) as FuelLogEntry[]);
      } catch (err: any) {
        toast.error(err?.message || "Failed to load fuel bills");
      } finally {
        setLoadingFuel(false);
      }
    };
    load();
  }, [selectedProject, empId]);

  const addBillLine = () => {
    if (!selectedProject) { toast.error("Select a petty cash project first"); return; }
    if (!selectedAssignment) { toast.error("An active petty cash assignment is required to submit bills for this project"); return; }
    if (!newCategoryId) { toast.error("Select an expense category"); return; }
    if (!newParticulars.trim()) { toast.error("Enter a description"); return; }
    const amount = parseFloat(newAmount);
    if (!amount || amount <= 0) { toast.error("Enter a valid amount"); return; }
    const cat = categories.find((c) => c.id === newCategoryId);

    setBills((prev) => [
      ...prev,
      {
        id: `bill-${Date.now()}`,
        expense_category_id: newCategoryId as number,
        category_name: cat?.category_name || "",
        exp_project_code: newExpenseProjectCode,
        trans_date: newDate,
        particulars: newParticulars.trim(),
        exp_amount: String(amount),
        fuel_log_id: null,
        is_fuel: false,
      },
    ]);
    setNewCategoryId("");
    setNewParticulars("");
    setNewAmount("");
    setNewDate(moment().format("YYYY-MM-DD"));
  };

  const removeBill = (id: string) => {
    const bill = bills.find((b) => b.id === id);
    if (bill?.fuel_log_id) {
      setSelectedFuelIds((prev) => {
        const next = new Set(prev);
        next.delete(bill.fuel_log_id!);
        return next;
      });
    }
    setBills((prev) => prev.filter((b) => b.id !== id));
  };

  const toggleFuelBill = (fuel: FuelLogEntry) => {
    if (selectedFuelIds.has(fuel.id)) {
      // Deselect
      setSelectedFuelIds((prev) => { const n = new Set(prev); n.delete(fuel.id); return n; });
      setBills((prev) => prev.filter((b) => b.fuel_log_id !== fuel.id));
    } else {
      // Select — find fuel category
      const fuelCat = categories.find((c) => c.category_name.toLowerCase() === "fuel");
      if (!fuelCat) {
        toast.error("Fuel expense category is unavailable. Please try again.");
        return;
      }
      setSelectedFuelIds((prev) => new Set([...prev, fuel.id]));
      setBills((prev) => [
        ...prev,
        {
          id: `fuel-${fuel.id}`,
          expense_category_id: fuelCat.id,
          category_name: "Fuel",
          exp_project_code: selectedProject,
          trans_date: fuel.date,
          particulars: `Fuel – ${fuel.vehicle_number || ""} – ${fuel.odometer_reading ? fuel.odometer_reading + " km" : ""} – Bill Date: ${moment(fuel.bill_date || fuel.date).format("DD MMM YYYY")}`.trim().replace(/–\s*$/, ""),
          exp_amount: String(fuel.amount_spent),
          fuel_log_id: fuel.id,
          is_fuel: true,
        },
      ]);
    }
  };

  const totalClaimed = bills.reduce((s, b) => s + parseFloat(b.exp_amount || "0"), 0);
  const personalFunded = Math.max(0, totalClaimed - (selectedAssignment?.available_balance ?? 0));

  const handleSubmit = async () => {
    if (!empId) { toast.error("Employee ID not found"); return; }
    if (!selectedProject) { toast.error("Select a project"); return; }
    if (!selectedAssignment) { toast.error("An active petty cash assignment is required to submit bills for this project"); return; }
    if (bills.length === 0) { toast.error("Add at least one expense bill"); return; }
    const verifierId = normalizeVerifierId(selectedAssignment?.verifier_id);

    setSubmitting(true);
    try {
      // Insert submission header
      const { data: subData, error: subErr } = await supabase
        .from("petty_cash_submission")
        .insert({
          submission_date: submissionDate,
          project_code: selectedProject,
          emp_id: empId,
          submitted_by: empId,
          verifier_id: verifierId,
          petty_cash_approver_id: null,
          status: verifierId ? "pending_verification" : "pending_petty_cash_approval",
        })
        .select("id, submission_number")
        .single();
      if (subErr) throw subErr;

      // Insert transaction lines
      const lines = bills.map((b) => ({
        submission_id: subData.id,
        trans_date: b.trans_date,
        project_code: selectedProject,
        exp_project_code: b.exp_project_code,
        emp_id: empId,
        expense_category_id: b.expense_category_id,
        particulars: b.particulars,
        exp_amount: parseFloat(b.exp_amount),
        fuel_log_id: b.fuel_log_id ?? null,
      }));
      const { error: txnErr } = await supabase
        .from("petty_cash_transaction")
        .insert(lines);
      if (txnErr) throw txnErr;

      const fuelIds = bills.filter((b) => b.fuel_log_id).map((b) => b.fuel_log_id!);
      if (fuelIds.length > 0) {
        const { error: fuelErr } = await supabase.rpc("pc_reserve_fuel_bills", {
          p_submission_id: subData.id,
          p_fuel_log_ids: fuelIds,
        });
        if (fuelErr) throw fuelErr;
      }

      toast.success(`Submission ${subData.submission_number} submitted ${verifierId ? "for verification" : "for approval"}`);
      navigate("/petty-cash");
    } catch (err: any) {
      toast.error(err?.message || "Failed to save submission");
    } finally {
      setSubmitting(false);
    }
  };

  if (!accessLoading && !canSubmitBills) {
    return (
      <AccessDenied
        title="Submission Restricted"
        message="Only designated project custodians and administrators can submit expense bills and claims."
      />
    );
  }

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} style={{ minHeight: "100svh", paddingBottom: "3rem" }}>
      <Back fixed blurBG title="Submit Bills" icon={<FileText width="1.125rem" />} />

      <div className="pc-page-content" style={{ paddingTop: "5rem", padding: "5rem 1rem 2rem", maxWidth: 640, margin: "0 auto" }}>

        {/* Project */}
        <div style={{ marginBottom: "1rem" }}>
          <label style={LABEL_STYLE}>Project *</label>
          {loadingAssignments || (isAdmin && loadingProjects) ? (
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", color: "#64748b", fontSize: "0.85rem" }}>
              <Loader2 className="animate-spin" width="0.9rem" /> Loading...
            </div>
          ) : projectOptions.length === 0 ? (
            <p style={{ color: "#dc2626", fontSize: "0.85rem" }}>{isAdmin ? "No active projects are available." : "You have no active petty cash assignments."}</p>
          ) : (
            <SearchableSelect
              value={selectedProject}
              onChange={(projectCode) => {
                setSelectedProject(projectCode);
                setBills([]);
                setSelectedFuelIds(new Set());
                setReportLoaded(false);
                setBillReportRows([]);
              }}
              options={projectOptions.map((project) => ({
                value: project.project_code,
                label: `${project.project_code}${project.project_name ? ` — ${project.project_name}` : ""}${project.assignment
                  ? ` · Balance: ${formatOMR(project.assignment.available_balance)}`
                  : ""}`,
              }))}
              placeholder="— Select Project —"
              allowClear
            />
          )}
        </div>

        {/* Date */}
        <div style={{ marginBottom: "1rem" }}>
          <label htmlFor="pc-sub-date" style={LABEL_STYLE}>Submission Date *</label>
          <input id="pc-sub-date" type="date" value={submissionDate} onChange={(e) => setSubmissionDate(e.target.value)} style={INPUT_STYLE} />
        </div>

        {/* Balance indicator */}
        {selectedAssignment && (
          <div className="pc-bill-balance-metrics" style={{
            padding: "0.875rem 1rem", borderRadius: "0.75rem",
            background: "rgba(30,58,95,0.08)", border: "1px solid rgba(30,58,95,0.15)",
            marginBottom: "1.25rem", display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "0.5rem",
          }}>
            <div>
              <p style={{ fontSize: "0.65rem", opacity: 0.6 }}>Available</p>
              <p style={{ fontWeight: 700, fontSize: "0.9rem", color: selectedAssignment.available_balance < 0 ? "#dc2626" : "#16a34a" }}>
                {formatOMR(selectedAssignment.available_balance)}
              </p>
            </div>
            <div>
              <p style={{ fontSize: "0.65rem", opacity: 0.6 }}>Total Claimed</p>
              <p style={{ fontWeight: 700, fontSize: "0.9rem" }}>{formatOMR(totalClaimed)}</p>
            </div>
            <div>
              <p style={{ fontSize: "0.65rem", opacity: 0.6 }}>Personal Funded</p>
              <p style={{ fontWeight: 700, fontSize: "0.9rem", color: personalFunded > 0 ? "#dc2626" : "inherit" }}>
                {formatOMR(personalFunded)}
              </p>
            </div>
          </div>
        )}

        {/* === ADD EXPENSE BILL === */}
        <div style={{
          border: "1px solid rgba(100,100,100,0.15)",
          borderRadius: "1rem",
          padding: "1rem",
          marginBottom: "1.25rem",
          background: "rgba(100,100,100,0.02)",
        }}>
          <h3 style={{ fontWeight: 700, fontSize: "0.875rem", marginBottom: "0.875rem", display: "flex", alignItems: "center", gap: "0.4rem" }}>
            <Plus width="0.9rem" /> Add Expense Bill
          </h3>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
            <div style={{ gridColumn: "1/-1" }}>
              <label style={LABEL_STYLE}>Category *</label>
              <SearchableSelect
                value={newCategoryId === "" ? "" : String(newCategoryId)}
                onChange={(value) => setNewCategoryId(value ? Number(value) : "")}
                options={categories.map((category) => ({
                  value: String(category.id),
                  label: category.category_name,
                }))}
                placeholder="— Select —"
                allowClear
              />
            </div>
            <div style={{ gridColumn: "1/-1" }}>
              <label style={LABEL_STYLE}>Expense Project *</label>
              <SearchableSelect
                value={newExpenseProjectCode}
                onChange={setNewExpenseProjectCode}
                options={[
                  ...projects.map((project) => ({
                    value: project.project_code,
                    label: `${project.project_code} — ${project.project_name}`,
                  })),
                  ...(!projects.some((project) => project.project_code === newExpenseProjectCode) && newExpenseProjectCode
                    ? [{ value: newExpenseProjectCode, label: newExpenseProjectCode }]
                    : []),
                ]}
                placeholder="— Select Expense Project —"
                disabled={!selectedProject}
              />
            </div>
            <div>
              <label style={LABEL_STYLE}>Bill Date *</label>
              <input type="date" value={newDate} onChange={(e) => setNewDate(e.target.value)} style={INPUT_STYLE} max={moment().format("YYYY-MM-DD")} />
            </div>
            <div>
              <label style={LABEL_STYLE}>Amount (OMR) *</label>
              <input type="number" step="0.001" min="0.001" placeholder="0.000" value={newAmount} onChange={(e) => setNewAmount(e.target.value)} style={INPUT_STYLE} />
            </div>
            <div style={{ gridColumn: "1/-1" }}>
              <label style={LABEL_STYLE}>Description *</label>
              <input type="text" placeholder="Describe the expense..." value={newParticulars} onChange={(e) => setNewParticulars(e.target.value)} style={INPUT_STYLE} />
            </div>
          </div>
          <motion.button
            whileTap={{ scale: 0.97 }}
            onClick={addBillLine}
            style={{
              marginTop: "0.875rem", width: "100%",
              padding: "0.7rem", borderRadius: "0.65rem",
              border: "none", background: "#1e3a5f",
              color: "white", fontWeight: 600, fontSize: "0.875rem",
              cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: "0.4rem",
            }}
          >
            <Plus width="0.9rem" /> Add Bill
          </motion.button>
        </div>

        {/* === FUEL BILLS === */}
        {selectedProject && (
          <div style={{ marginBottom: "1.25rem" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.75rem" }}>
              <Fuel width="0.9rem" color="#d97706" />
              <h3 style={{ fontWeight: 700, fontSize: "0.875rem" }}>Unpaid Fuel Bills</h3>
              {loadingFuel && <Loader2 className="animate-spin" width="0.8rem" />}
            </div>
            {!loadingFuel && fuelBills.length === 0 && (
              <p style={{ fontSize: "0.8rem", color: "#64748b", padding: "0.75rem 0" }}>
                No eligible fuel bills found for this project.
              </p>
            )}
            {fuelBills.map((fuel) => {
              const selected = selectedFuelIds.has(fuel.id);
              return (
                <motion.div
                  key={fuel.id}
                  whileTap={{ scale: 0.99 }}
                  onClick={() => toggleFuelBill(fuel)}
                  style={{
                    display: "flex", alignItems: "center", gap: "0.75rem",
                    padding: "0.75rem 1rem", borderRadius: "0.65rem",
                    border: `1px solid ${selected ? "#d97706" : "rgba(100,100,100,0.15)"}`,
                    background: selected ? "rgba(217,119,6,0.07)" : "transparent",
                    marginBottom: "0.5rem", cursor: "pointer",
                  }}
                >
                  {selected ? <CheckSquare width="1.1rem" color="#d97706" /> : <Square width="1.1rem" opacity={0.4} />}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <p style={{ fontWeight: 600, fontSize: "0.82rem", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {moment(fuel.date).format("DD MMM YYYY")} · {fuel.vehicle_number || "—"}
                    </p>
                    <p style={{ fontSize: "0.72rem", color: "#64748b" }}>
                      Fuel Bill Date: {moment(fuel.bill_date || fuel.date).format("DD MMM YYYY")}
                    </p>
                    <p style={{ fontSize: "0.72rem", color: "#64748b" }}>
                      {fuel.odometer_reading ? `${fuel.odometer_reading} km` : ""} {fuel.litres ? `· ${fuel.litres}L` : ""}
                    </p>
                  </div>
                  <p style={{ fontWeight: 700, fontSize: "0.9rem", whiteSpace: "nowrap" }}>
                    {formatOMR(fuel.amount_spent)}
                  </p>
                </motion.div>
              );
            })}
          </div>
        )}

        {/* === BILLS LIST === */}
        {bills.length > 0 && (
          <div style={{ marginBottom: "1.5rem" }}>
            <h3 style={{ fontWeight: 700, fontSize: "0.875rem", marginBottom: "0.75rem" }}>
              Bills to Submit ({bills.length})
            </h3>
            <AnimatePresence>
              {bills.map((bill) => (
                <motion.div
                  key={bill.id}
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  style={{
                    display: "flex", alignItems: "center", gap: "0.75rem",
                    padding: "0.75rem 0.875rem", borderRadius: "0.65rem",
                    border: "1px solid rgba(100,100,100,0.12)",
                    marginBottom: "0.5rem",
                    background: bill.is_fuel ? "rgba(217,119,6,0.04)" : "transparent",
                  }}
                >
                  {bill.is_fuel && <Fuel width="0.9rem" color="#d97706" style={{ flexShrink: 0 }} />}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <p style={{ fontWeight: 600, fontSize: "0.82rem" }}>{bill.category_name}</p>
                    <p style={{ fontSize: "0.72rem", color: "#64748b", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {moment(bill.trans_date).format("DD MMM")} · {bill.particulars}
                    </p>
                    <p style={{ fontSize: "0.72rem", color: "#64748b" }}>
                      Expense project: {bill.exp_project_code}
                      {projectNameByCode.get(bill.exp_project_code) ? ` — ${projectNameByCode.get(bill.exp_project_code)}` : ""}
                    </p>
                  </div>
                  <p style={{ fontWeight: 700, fontSize: "0.9rem", whiteSpace: "nowrap" }}>
                    {formatOMR(parseFloat(bill.exp_amount))}
                  </p>
                  <button
                    onClick={() => removeBill(bill.id)}
                    style={{ background: "none", border: "none", cursor: "pointer", padding: "0.25rem", color: "#dc2626" }}
                  >
                    <Trash2 width="0.9rem" />
                  </button>
                </motion.div>
              ))}
            </AnimatePresence>

            {/* Total */}
            <div style={{ display: "flex", justifyContent: "space-between", padding: "0.75rem 0.875rem", borderTop: "1px solid rgba(100,100,100,0.15)", marginTop: "0.25rem" }}>
              <span style={{ fontWeight: 700 }}>Total</span>
              <span style={{ fontWeight: 700 }}>{formatOMR(totalClaimed)}</span>
            </div>
            {personalFunded > 0 && (
              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", padding: "0.6rem 0.875rem", background: "rgba(220,38,38,0.07)", borderRadius: "0.5rem", marginTop: "0.5rem" }}>
                <AlertCircle width="0.9rem" color="#dc2626" />
                <span style={{ fontSize: "0.78rem", color: "#dc2626", fontWeight: 600 }}>
                  {formatOMR(personalFunded)} will be personally funded (exceeds available balance)
                </span>
              </div>
            )}
          </div>
        )}

        {/* Submit buttons */}
        <div style={{ display: "flex", gap: "0.75rem" }}>
          <motion.button
            whileTap={{ scale: 0.97 }}
            disabled={submitting}
            onClick={handleSubmit}
            style={{
              flex: 1, padding: "0.875rem", borderRadius: "0.75rem",
              border: "none", background: "#1e3a5f",
              color: "white", fontSize: "0.9rem", fontWeight: 600,
              cursor: submitting ? "not-allowed" : "pointer",
              display: "flex", alignItems: "center", justifyContent: "center", gap: "0.4rem",
            }}
          >
            {submitting ? <Loader2 className="animate-spin" width="1rem" /> : <Send width="1rem" />}
            Submit for Approval
          </motion.button>
        </div>

        {/* Bill submission report */}
        <section style={{ marginTop: "1.5rem", padding: "1rem", border: "1px solid rgba(100,100,100,0.15)", borderRadius: "0.875rem" }}>
          <h3 style={{ fontWeight: 700, fontSize: "0.9rem", marginBottom: "0.25rem" }}>Bill Submission Report</h3>
          <p style={{ fontSize: "0.75rem", color: "#64748b", marginBottom: "0.875rem" }}>{isAdmin ? "All pending and approved submissions" : "Approved submissions and your pending submissions"} for the selected project in the selected date range are included.</p>
          <div className="pc-report-controls" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem", marginBottom: "0.75rem" }}>
            <label style={LABEL_STYLE}>From<input type="date" value={reportFrom} onChange={(e) => { setReportFrom(e.target.value); setReportLoaded(false); }} style={{ ...INPUT_STYLE, marginTop: "0.3rem" }} /></label>
            <label style={LABEL_STYLE}>To<input type="date" value={reportTo} onChange={(e) => { setReportTo(e.target.value); setReportLoaded(false); }} style={{ ...INPUT_STYLE, marginTop: "0.3rem" }} /></label>
          </div>
          <div className="pc-report-controls" style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", marginBottom: "0.75rem" }}>
            <button type="button" onClick={loadBillSubmissions} disabled={loadingReport} style={{ flex: "1 1 100%", padding: "0.7rem", borderRadius: "0.6rem", border: "none", background: "#1e3a5f", color: "white", fontWeight: 600, cursor: "pointer" }}>
              {loadingReport ? "Loading..." : "Load Pending & Approved Submissions"}
            </button>
            {reportLoaded && PENDING_BILL_STATUSES.some((status) => billReportRows.some((submission) => submission.status === status)) && (
              <button type="button" onClick={() => setPrintStatus("pending")} style={{ flex: "1 1 0", padding: "0.7rem 0.5rem", borderRadius: "0.6rem", border: "1px solid rgba(100,100,100,0.2)", background: "transparent", fontWeight: 600, cursor: "pointer", display: "flex", justifyContent: "center", alignItems: "center", gap: "0.4rem", whiteSpace: "nowrap" }}>
                <Printer width="0.9rem" /> Print Pending
              </button>
            )}
            {reportLoaded && (
              <button
                type="button"
                onClick={() => setPrintStatus("approved")}
                disabled={!hasApprovedSubmissions}
                title={!hasApprovedSubmissions ? "No approved submissions in the selected date range" : undefined}
                style={{ flex: "1 1 0", padding: "0.7rem 0.5rem", borderRadius: "0.6rem", border: "1px solid rgba(100,100,100,0.2)", background: "transparent", fontWeight: 600, cursor: hasApprovedSubmissions ? "pointer" : "not-allowed", opacity: hasApprovedSubmissions ? 1 : 0.5, display: "flex", justifyContent: "center", alignItems: "center", gap: "0.4rem", whiteSpace: "nowrap" }}
              >
                <Printer width="0.9rem" /> Print Approved
              </button>
            )}
          </div>
          {reportLoaded && (
            <div className="pc-print-report" style={{ overflowX: "auto" }}>
              <header className="pc-report-heading" style={{ textAlign: "center", marginBottom: "1rem" }}>
                <h2 style={{ fontWeight: 700 }}>Sohar Star United LLC</h2>
                <p>Petty Cash Bill Submission Report</p>
                <p>{moment(reportFrom).format("DD MMM YYYY")} – {moment(reportTo).format("DD MMM YYYY")}</p>
              </header>
              <div className="pc-report-details">
                <p><strong>Custodian(s):</strong> {reportCustodians.join(", ") || "—"}</p>
              </div>
              {reportRowsForDisplay.length === 0 ? (
                <p style={{ textAlign: "center", color: "#64748b", padding: "1rem" }}>No bill submissions in this date range.</p>
              ) : (
                <>
                  {reportRowsForDisplay.map((submission, index) => (
                    <Fragment key={submission.id}>
                      <div className="pc-report-submission-heading" style={{ border: "1px solid #111", padding: "0.35rem 0.5rem", marginTop: index === 0 ? 0 : "0.5rem" }}>
                        {index + 1}. {submission.submission_number} - {moment(submission.submission_date).format("DD MMM YYYY")} - {statusLabel[submission.status] || submission.status}
                      </div>
                      <table className="pc-report-table" style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed", fontSize: "0.63rem" }}>
                        <colgroup>
                          <col style={{ width: "14%" }} /><col style={{ width: "27%" }} /><col style={{ width: "15%" }} />
                          <col style={{ width: "15%" }} /><col style={{ width: "14%" }} /><col style={{ width: "15%" }} />
                        </colgroup>
                        <thead><tr style={{ background: "#e5e7eb" }}>
                          {["Bill Date", "Bill Details", "Expense Project", "Bill Amount", "Reimbursed", "Outstanding"].map((heading) => (
                            <th key={heading} style={{ border: "1px solid #111", padding: "0.4rem", textAlign: ["Bill Amount", "Reimbursed", "Outstanding"].includes(heading) ? "right" : "left", whiteSpace: heading === "Bill Date" ? "nowrap" : undefined }}>{heading}</th>
                          ))}
                        </tr></thead>
                        <tbody>
                          {(submission.bills.length > 0
                            ? submission.bills
                            : [{ exp_project_code: null, trans_date: "", particulars: "No bill details", approved_amount: 0 }]
                          ).map((bill, billIndex) => (
                            <tr key={`${submission.id}-${billIndex}`}>
                              <td style={{ border: "1px solid #111", padding: "0.4rem", whiteSpace: "nowrap" }}>{bill.trans_date ? moment(bill.trans_date).format("DD MMM YYYY") : "—"}</td>
                              <td style={{ border: "1px solid #111", padding: "0.4rem" }}>{bill.particulars}</td>
                              <td style={{ border: "1px solid #111", padding: "0.4rem" }}>{bill.exp_project_code || "—"}</td>
                              <td style={{ border: "1px solid #111", padding: "0.4rem", textAlign: "right" }}>{bill.approved_amount.toFixed(3)}</td>
                              <td style={{ border: "1px solid #111", padding: "0.4rem", textAlign: "right" }}>—</td>
                              <td style={{ border: "1px solid #111", padding: "0.4rem", textAlign: "right" }}>—</td>
                            </tr>
                          ))}
                          <tr>
                            <td colSpan={3} style={{ border: "1px solid #111", padding: "0.4rem", textAlign: "right", fontWeight: 700 }}>
                              Submission Total — {submission.submission_number}
                            </td>
                            <td style={{ border: "1px solid #111", padding: "0.4rem", textAlign: "right", fontWeight: 700 }}>{formatOMR(submission.approved_amount)}</td>
                            <td style={{ border: "1px solid #111", padding: "0.4rem", textAlign: "right", fontWeight: 700 }}>{formatOMR(submission.reimbursed_amount)}</td>
                            <td style={{ border: "1px solid #111", padding: "0.4rem", textAlign: "right", fontWeight: 700 }}>{formatOMR(submission.outstanding)}</td>
                          </tr>
                        </tbody>
                      </table>
                    </Fragment>
                  ))}
                  <table className="pc-report-table pc-report-total" style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed", fontSize: "0.63rem" }}>
                    <colgroup>
                      <col style={{ width: "14%" }} /><col style={{ width: "27%" }} /><col style={{ width: "15%" }} />
                      <col style={{ width: "15%" }} /><col style={{ width: "14%" }} /><col style={{ width: "15%" }} />
                    </colgroup>
                    <tbody><tr>
                      <td colSpan={5} style={{ border: "1px solid #111", padding: "0.4rem", textAlign: "right", fontWeight: 700 }}>Total Outstanding</td>
                      <td style={{ border: "1px solid #111", padding: "0.4rem", textAlign: "right", fontWeight: 700 }}>{formatOMR(reportRowsForDisplay.reduce((total, submission) => total + submission.outstanding, 0))}</td>
                    </tr></tbody>
                  </table>
                </>
              )}
              <div className="pc-report-signatures" style={{ display: "flex", justifyContent: "space-between", gap: "1rem", marginTop: "1.25rem" }}>
                <div><div>Prepared By (Custodian)</div>{reportCustodians.map((custodian) => <div key={custodian}>{custodian}</div>)}</div>
                <div><div>Approver(s)</div>{reportApprovers.map((approver) => <div key={approver}>{approver}</div>)}</div>
              </div>
            </div>
          )}
        </section>
      </div>
      <style>{`@media print {
        @page { size: A4 portrait; margin: 8mm; }
        body.pc-print-mode { margin: 0 !important; overflow: visible !important; }
        body.pc-print-mode * { visibility: hidden !important; }
        body.pc-print-mode *:not(.pc-print-report):not(.pc-print-report *):not(:has(.pc-print-report)) { display: none !important; }
        body.pc-print-mode *:has(.pc-print-report):not(.pc-print-report) { display: contents !important; }
        body.pc-print-mode .pc-print-report, body.pc-print-mode .pc-print-report * { visibility: visible !important; }
        body.pc-print-mode .pc-print-report { display: block !important; position: static; width: 100%; overflow: visible !important; background: white; color: black; padding: 0; font-size: 10px; }
        body.pc-print-mode .pc-report-controls { display: none !important; }
        body.pc-print-mode .pc-report-heading { margin: 0 0 6px !important; }
        body.pc-print-mode .pc-report-details { margin-bottom: 6px; font-size: 0.63rem; }
        body.pc-print-mode .pc-report-table th, body.pc-print-mode .pc-report-table td { padding: 2px 3px !important; overflow-wrap: anywhere; }
        body.pc-print-mode .pc-report-table thead { display: table-header-group; }
        body.pc-print-mode .pc-report-submission-heading { margin-top: 4px !important; break-after: avoid; }
        body.pc-print-mode .pc-report-table tr, body.pc-print-mode .pc-report-submission-heading, body.pc-print-mode .pc-report-signatures { break-inside: avoid; }
        body.pc-print-mode .pc-report-signatures { font-size: 10px; }
      }`}</style>
    </motion.div>
  );
}
