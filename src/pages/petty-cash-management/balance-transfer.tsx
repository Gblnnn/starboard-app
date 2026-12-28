import { useAuth } from "@/components/AuthProvider";
import Back from "@/components/back";
import { supabase } from "@/lib/supabase";
import { motion } from "framer-motion";
import { ArrowRightLeft, ChevronDown, Loader2, RefreshCw, Search, X } from "lucide-react";
import moment from "moment";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import AccessDenied from "./AccessDenied";
import { formatOMR } from "./types";
import { usePettyCashAccess } from "./usePettyCashAccess";

interface AssignmentOption {
  key: string;
  projectCode: string;
  empId: string;
  projectName: string;
  custodianName: string;
  availableBalance: number;
}

interface TransferRow {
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

const INPUT_STYLE: React.CSSProperties = {
  width: "100%",
  padding: "0.75rem",
  borderRadius: "0.6rem",
  border: "1px solid rgba(100,100,100,0.2)",
  fontSize: "0.875rem",
  fontFamily: "inherit",
  boxSizing: "border-box",
};

const assignmentKey = (projectCode: string, empId: string) => `${projectCode}::${empId}`;

interface SearchableOption {
  value: string;
  label: string;
}

function SearchableAssignmentSelect({
  value,
  onChange,
  options,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  options: SearchableOption[];
  placeholder: string;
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
    <div ref={containerRef} style={{ position: "relative", width: "100%", marginTop: "0.25rem" }}>
      <button
        type="button"
        onClick={() => {
          setOpen((previous) => !previous);
          setQuery("");
        }}
        style={{
          ...INPUT_STYLE,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          cursor: "pointer",
          background: "#fff",
          color: selectedOption ? "inherit" : "rgba(100,100,100,0.6)",
          textAlign: "left",
        }}
      >
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1, marginRight: "0.5rem" }}>
          {selectedOption?.label || placeholder}
        </span>
        <ChevronDown
          width="0.95rem"
          height="0.95rem"
          style={{ transition: "transform 0.2s ease", transform: open ? "rotate(180deg)" : "rotate(0deg)", opacity: 0.6, flexShrink: 0 }}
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
            <Search width="0.85rem" height="0.85rem" style={{ opacity: 0.5, flexShrink: 0 }} />
            <input
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search project or custodian..."
              style={{ width: "100%", border: "none", background: "transparent", outline: "none", fontSize: "0.82rem", fontFamily: "inherit", color: "inherit" }}
            />
            {query && (
              <button type="button" onClick={() => setQuery("")} style={{ background: "none", border: "none", cursor: "pointer", padding: 0, display: "flex" }}>
                <X width="0.8rem" height="0.8rem" />
              </button>
            )}
          </div>
          <div style={{ maxHeight: "180px", overflowY: "auto" }}>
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
                  display: "block",
                }}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default function BalanceTransfer() {
  const { userData } = useAuth();
  const empId = userData?.emp_id ? String(userData.emp_id) : null;
  const {
    loading: accessLoading,
    isAdmin,
    isFinancePaymentRecorder,
    isFinanceReimbursementRecorder,
  } = usePettyCashAccess();
  const canTransfer = isAdmin || isFinancePaymentRecorder || isFinanceReimbursementRecorder;

  const [assignments, setAssignments] = useState<AssignmentOption[]>([]);
  const [transfers, setTransfers] = useState<TransferRow[]>([]);
  const [sourceKey, setSourceKey] = useState("");
  const [destinationKey, setDestinationKey] = useState("");
  const [amount, setAmount] = useState("");
  const [transferDate, setTransferDate] = useState(moment().format("YYYY-MM-DD"));
  const [reference, setReference] = useState("");
  const [remarks, setRemarks] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [assignmentResult, transferResult] = await Promise.all([
        supabase
          .from("pettycash_user")
          .select("project_code,emp_id")
          .eq("active", true),
        supabase
          .from("petty_cash_balance_transfer")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(50),
      ]);
      if (assignmentResult.error) throw assignmentResult.error;
      if (transferResult.error) throw transferResult.error;

      const assignmentRows = assignmentResult.data || [];
      const empIds = [...new Set(assignmentRows.map((assignment) => String(assignment.emp_id)))];
      const projectCodes = [...new Set(assignmentRows.map((assignment) => String(assignment.project_code)))];
      const [employeeResult, projectResult, balanceResult] = await Promise.all([
        empIds.length
          ? supabase.from("employees").select("emp_id,name").in("emp_id", empIds)
          : Promise.resolve({ data: [], error: null }),
        projectCodes.length
          ? supabase.from("projects").select("project_code,project_name").in("project_code", projectCodes)
          : Promise.resolve({ data: [], error: null }),
        supabase.from("v_petty_cash_balance").select("*").eq("active", true),
      ]);
      if (employeeResult.error) throw employeeResult.error;
      if (projectResult.error) throw projectResult.error;
      if (balanceResult.error) throw balanceResult.error;

      const employeeNames = Object.fromEntries(
        (employeeResult.data || []).map((employee) => [employee.emp_id, employee.name || ""])
      );
      const projectNames = Object.fromEntries(
        (projectResult.data || []).map((project) => [project.project_code, project.project_name || ""])
      );
      const balances = new Map(
        (balanceResult.data || []).map((balance) => [
          assignmentKey(balance.project_code, balance.emp_id),
          Number(balance.available_balance || 0),
        ])
      );

      setAssignments(assignmentRows.map((assignment) => {
        const projectCode = String(assignment.project_code);
        const assignmentEmpId = String(assignment.emp_id);
        return {
          key: assignmentKey(projectCode, assignmentEmpId),
          projectCode,
          empId: assignmentEmpId,
          projectName: projectNames[projectCode] || "",
          custodianName: employeeNames[assignmentEmpId] || "",
          availableBalance: balances.get(assignmentKey(projectCode, assignmentEmpId)) || 0,
        };
      }));
      setTransfers((transferResult.data || []) as TransferRow[]);
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : "Failed to load petty cash balances");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!accessLoading && canTransfer) void load();
  }, [accessLoading, canTransfer]);

  const source = useMemo(
    () => assignments.find((assignment) => assignment.key === sourceKey),
    [assignments, sourceKey]
  );
  const destination = useMemo(
    () => assignments.find((assignment) => assignment.key === destinationKey),
    [assignments, destinationKey]
  );

  const handleTransfer = async () => {
    if (!empId || !source || !destination) {
      toast.error("Select both source and destination petty cash assignments");
      return;
    }
    const transferAmount = Number(amount);
    if (!Number.isFinite(transferAmount) || transferAmount <= 0) {
      toast.error("Enter a valid transfer amount");
      return;
    }
    if (transferAmount > source.availableBalance + 0.0001) {
      toast.error(`Amount exceeds available balance: ${formatOMR(source.availableBalance)}`);
      return;
    }
    if (!transferDate) {
      toast.error("Select a transfer date");
      return;
    }

    setSaving(true);
    try {
      const { data, error } = await supabase.rpc("pc_record_balance_transfer", {
        p_source_project_code: source.projectCode,
        p_source_emp_id: source.empId,
        p_destination_project_code: destination.projectCode,
        p_destination_emp_id: destination.empId,
        p_transfer_amount: transferAmount,
        p_transfer_date: transferDate,
        p_transfer_reference: reference.trim() || null,
        p_remarks: remarks.trim() || null,
        p_recorded_by: empId,
      });
      if (error) throw error;
      const result = data as { transfer_number?: string } | null;
      toast.success(`Petty cash transfer ${result?.transfer_number || ""} recorded`);
      setAmount("");
      setReference("");
      setRemarks("");
      await load();
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : "Failed to record petty cash transfer");
    } finally {
      setSaving(false);
    }
  };

  if (!accessLoading && !canTransfer) {
    return (
      <AccessDenied
        title="Transfer Restricted"
        message="Petty cash balance transfers are restricted to administrators and finance payment/reimbursement recorders."
      />
    );
  }

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} style={{ minHeight: "100svh", paddingBottom: "2rem" }}>
      <Back fixed blurBG title="Balance Transfer" icon={<ArrowRightLeft width="1.125rem" />} extra={
        <button type="button" onClick={() => void load()} disabled={loading} style={{ padding: "0.5rem", borderRadius: "0.5rem", border: "none", background: "transparent", cursor: "pointer" }}>
          <RefreshCw width="1rem" className={loading ? "animate-spin" : ""} />
        </button>
      } />

      <div style={{ padding: "5rem 1rem 2rem", maxWidth: 900, margin: "0 auto" }}>
        <section style={{ border: "1px solid rgba(100,100,100,0.12)", borderRadius: "1rem", padding: "1.25rem", marginBottom: "1rem" }}>
          <h2 style={{ margin: "0 0 0.35rem", fontSize: "1.1rem" }}>Set Off Petty Cash Balance</h2>
          <p style={{ margin: "0 0 1.25rem", color: "rgba(100,100,100,0.85)", fontSize: "0.82rem" }}>
            Move available petty cash from one project/custodian assignment to another.
          </p>

          {loading ? (
            <div style={{ padding: "2rem", textAlign: "center" }}><Loader2 className="animate-spin" /></div>
          ) : (
            <>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "0.75rem" }}>
                <div>
                  <span style={{ fontSize: "0.72rem", fontWeight: 600 }}>Source petty cash</span>
                  <SearchableAssignmentSelect
                    value={sourceKey}
                    onChange={(value) => {
                      setSourceKey(value);
                      if (value === destinationKey) setDestinationKey("");
                    }}
                    options={assignments.map((assignment) => ({
                      value: assignment.key,
                      label: `${assignment.projectCode} — ${assignment.projectName || "Project"} / ${assignment.custodianName || assignment.empId} (${formatOMR(assignment.availableBalance)})`,
                    }))}
                    placeholder="Select source"
                  />
                </div>
                <div>
                  <span style={{ fontSize: "0.72rem", fontWeight: 600 }}>Destination petty cash</span>
                  <SearchableAssignmentSelect
                    value={destinationKey}
                    onChange={setDestinationKey}
                    options={assignments
                      .filter((assignment) => assignment.key !== sourceKey)
                      .map((assignment) => ({
                        value: assignment.key,
                        label: `${assignment.projectCode} — ${assignment.projectName || "Project"} / ${assignment.custodianName || assignment.empId} (${formatOMR(assignment.availableBalance)})`,
                      }))}
                    placeholder="Select destination"
                  />
                </div>
              </div>

              {source && (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem", marginTop: "0.75rem" }}>
                  <div style={{ padding: "0.75rem", borderRadius: "0.6rem", background: "rgba(220,38,38,0.08)" }}>
                    <div style={{ fontSize: "0.68rem", opacity: 0.7 }}>Available to transfer</div>
                    <strong style={{ color: "#dc2626" }}>{formatOMR(source.availableBalance)}</strong>
                  </div>
                  <div style={{ padding: "0.75rem", borderRadius: "0.6rem", background: "rgba(22,163,74,0.08)" }}>
                    <div style={{ fontSize: "0.68rem", opacity: 0.7 }}>Destination current balance</div>
                    <strong style={{ color: "#16a34a" }}>{formatOMR(destination?.availableBalance || 0)}</strong>
                  </div>
                </div>
              )}

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem", marginTop: "0.75rem" }}>
                <label style={{ fontSize: "0.72rem", fontWeight: 600 }}>
                  Amount
                  <input type="number" min="0.001" step="0.001" value={amount} onChange={(event) => setAmount(event.target.value)} style={{ ...INPUT_STYLE, marginTop: "0.25rem" }} />
                </label>
                <label style={{ fontSize: "0.72rem", fontWeight: 600 }}>
                  Transfer date
                  <input type="date" value={transferDate} onChange={(event) => setTransferDate(event.target.value)} style={{ ...INPUT_STYLE, marginTop: "0.25rem" }} />
                </label>
                <label style={{ fontSize: "0.72rem", fontWeight: 600 }}>
                  Reference
                  <input value={reference} onChange={(event) => setReference(event.target.value)} placeholder="Optional reference" style={{ ...INPUT_STYLE, marginTop: "0.25rem" }} />
                </label>
                <label style={{ fontSize: "0.72rem", fontWeight: 600 }}>
                  Remarks
                  <input value={remarks} onChange={(event) => setRemarks(event.target.value)} placeholder="Optional remarks" style={{ ...INPUT_STYLE, marginTop: "0.25rem" }} />
                </label>
              </div>

              <button type="button" onClick={() => void handleTransfer()} disabled={saving || !source || !destination} style={{ width: "100%", marginTop: "1rem", padding: "0.8rem", borderRadius: "0.65rem", border: "none", background: "#1e3a5f", color: "white", fontWeight: 700, cursor: saving ? "wait" : "pointer", opacity: saving || !source || !destination ? 0.6 : 1 }}>
                {saving ? <Loader2 width="1rem" className="animate-spin" style={{ display: "inline", marginRight: "0.4rem" }} /> : null}
                Record Balance Transfer
              </button>
            </>
          )}
        </section>

        <section style={{ border: "1px solid rgba(100,100,100,0.12)", borderRadius: "1rem", padding: "1.25rem" }}>
          <h3 style={{ margin: "0 0 0.75rem", fontSize: "1rem" }}>Recent Transfers</h3>
          {transfers.length === 0 ? (
            <p style={{ margin: 0, opacity: 0.65, fontSize: "0.82rem" }}>No balance transfers recorded.</p>
          ) : (
            <div style={{ display: "grid", gap: "0.65rem" }}>
              {transfers.map((transfer) => (
                <div key={transfer.id} style={{ border: "1px solid rgba(100,100,100,0.12)", borderRadius: "0.65rem", padding: "0.75rem" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: "0.75rem", flexWrap: "wrap" }}>
                    <strong style={{ fontSize: "0.82rem" }}>{transfer.transfer_number}</strong>
                    <strong style={{ color: "#1e3a5f" }}>{formatOMR(transfer.transfer_amount)}</strong>
                  </div>
                  <div style={{ marginTop: "0.35rem", fontSize: "0.78rem" }}>
                    {transfer.source_project_code} / {transfer.source_emp_id}
                    {" → "}
                    {transfer.destination_project_code} / {transfer.destination_emp_id}
                  </div>
                  <div style={{ marginTop: "0.25rem", fontSize: "0.72rem", opacity: 0.65 }}>
                    {moment(transfer.transfer_date).format("DD MMM YYYY")}
                    {transfer.transfer_reference ? ` · ${transfer.transfer_reference}` : ""}
                    {transfer.remarks ? ` · ${transfer.remarks}` : ""}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </motion.div>
  );
}
