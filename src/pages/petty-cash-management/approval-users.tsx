import { useAuth } from "@/components/AuthProvider";
import Back from "@/components/back";
import { supabase } from "@/lib/supabase";
import { motion } from "framer-motion";
import { Loader2, Plus, Trash2, UserCog } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  PETTY_CASH_APPROVAL_ROLE_OPTIONS,
  PETTY_CASH_APPROVAL_ROLES,
  type PettyCashApprovalRole,
} from "./approvalRoles";
import AccessDenied from "./AccessDenied";

interface EmployeeOption {
  emp_id: string;
  name: string;
}

interface ApprovalUser {
  id: number;
  emp_id: string;
  role: PettyCashApprovalRole;
  active: boolean;
}

const INPUT_STYLE: React.CSSProperties = {
  width: "100%",
  padding: "0.75rem",
  borderRadius: "0.65rem",
  border: "1px solid rgba(100,100,100,0.2)",
  fontSize: "0.875rem",
  fontFamily: "inherit",
  boxSizing: "border-box",
};

function getErrorMessage(error: unknown, fallback: string): string {
  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof error.message === "string"
  ) {
    return error.message;
  }
  return fallback;
}

export default function ApprovalUsers() {
  const { userData } = useAuth();
  const isAdmin = userData?.role === "admin";
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [approvalUsers, setApprovalUsers] = useState<ApprovalUser[]>([]);
  const [selectedEmpId, setSelectedEmpId] = useState("");
  const [selectedRole, setSelectedRole] = useState<PettyCashApprovalRole>(
    PETTY_CASH_APPROVAL_ROLES.requestApproval,
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [employeeResult, approvalUserResult] = await Promise.all([
        supabase.from("employees").select("emp_id,name").order("name"),
        supabase
          .from("petty_cash_approval_users")
          .select("id,emp_id,role,active")
          .order("emp_id"),
      ]);
      if (employeeResult.error) throw employeeResult.error;
      if (approvalUserResult.error) throw approvalUserResult.error;
      setEmployees(employeeResult.data || []);
      setApprovalUsers((approvalUserResult.data || []) as ApprovalUser[]);
    } catch (error) {
      toast.error(getErrorMessage(error, "Failed to load approval users"));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isAdmin) void loadData();
    else setLoading(false);
  }, [isAdmin]);

  const handleAdd = async () => {
    if (!selectedEmpId) {
      toast.error("Select an employee");
      return;
    }
    setSaving(true);
    try {
      const { error } = await supabase
        .from("petty_cash_approval_users")
        .upsert(
          { emp_id: selectedEmpId, role: selectedRole, active: true },
          { onConflict: "emp_id,role" },
        );
      if (error) throw error;
      toast.success("Approval role assigned");
      setSelectedEmpId("");
      await loadData();
    } catch (error) {
      toast.error(getErrorMessage(error, "Failed to assign approval role"));
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (user: ApprovalUser) => {
    try {
      const { error } = await supabase
        .from("petty_cash_approval_users")
        .update({ active: !user.active, updated_at: new Date().toISOString() })
        .eq("id", user.id);
      if (error) throw error;
      await loadData();
    } catch (error) {
      toast.error(getErrorMessage(error, "Failed to update approval role"));
    }
  };

  const handleDelete = async (user: ApprovalUser) => {
    try {
      const { error } = await supabase
        .from("petty_cash_approval_users")
        .delete()
        .eq("id", user.id);
      if (error) throw error;
      toast.success("Approval role removed");
      await loadData();
    } catch (error) {
      toast.error(getErrorMessage(error, "Failed to remove approval role"));
    }
  };

  if (!isAdmin) {
    return (
      <AccessDenied
        title="Approval Users Restricted"
        message="Only system administrators can manage petty cash approval roles."
      />
    );
  }

  const employeeNames = new Map(employees.map((employee) => [
    employee.emp_id,
    employee.name,
  ]));

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} style={{ minHeight: "100svh", paddingBottom: "2rem" }}>
      <Back fixed blurBG title="Approval Users" icon={<UserCog width="1.125rem" />} />

      <div className="pc-page-content" style={{ padding: "5rem 1rem 2rem", maxWidth: 760, margin: "0 auto" }}>
        <div style={{ border: "1px solid rgba(100,100,100,0.15)", borderRadius: "0.875rem", padding: "1rem", marginBottom: "1.25rem" }}>
          <h2 style={{ fontWeight: 700, marginBottom: "0.75rem" }}>Assign a global role</h2>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr auto", gap: "0.75rem", alignItems: "end" }}>
            <label>
              <span style={{ display: "block", fontSize: "0.75rem", fontWeight: 600, marginBottom: "0.3rem" }}>Employee</span>
              <select value={selectedEmpId} onChange={(event) => setSelectedEmpId(event.target.value)} style={INPUT_STYLE}>
                <option value="">Select employee</option>
                {employees.map((employee) => (
                  <option key={employee.emp_id} value={employee.emp_id}>
                    {employee.emp_id} - {employee.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span style={{ display: "block", fontSize: "0.75rem", fontWeight: 600, marginBottom: "0.3rem" }}>Role</span>
              <select
                value={selectedRole}
                onChange={(event) => setSelectedRole(event.target.value as PettyCashApprovalRole)}
                style={INPUT_STYLE}
              >
                {PETTY_CASH_APPROVAL_ROLE_OPTIONS.map((role) => (
                  <option key={role.value} value={role.value}>{role.label}</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={handleAdd}
              disabled={saving}
              style={{ padding: "0.78rem 1rem", borderRadius: "0.65rem", border: "none", background: "#1e3a5f", color: "white", fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: "0.35rem" }}
            >
              {saving ? <Loader2 className="animate-spin" width="1rem" /> : <Plus width="1rem" />}
              Assign
            </button>
          </div>
        </div>

        {loading ? (
          <div style={{ textAlign: "center", padding: "3rem" }}><Loader2 className="animate-spin" /></div>
        ) : (
          PETTY_CASH_APPROVAL_ROLE_OPTIONS.map((role) => {
            const users = approvalUsers.filter((user) => user.role === role.value);
            return (
              <div key={role.value} style={{ marginBottom: "1.25rem" }}>
                <h3 style={{ fontWeight: 700, fontSize: "0.9rem", marginBottom: "0.25rem" }}>{role.label}</h3>
                <p style={{ fontSize: "0.72rem", color: "#64748b", marginBottom: "0.55rem" }}>{role.description}</p>
                {users.length === 0 ? (
                  <p style={{ padding: "0.75rem", borderRadius: "0.65rem", background: "rgba(100,100,100,0.05)", color: "#64748b", fontSize: "0.78rem" }}>No users assigned.</p>
                ) : users.map((user) => (
                  <div key={user.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem", padding: "0.75rem", border: "1px solid rgba(100,100,100,0.15)", borderRadius: "0.65rem", marginBottom: "0.45rem" }}>
                    <div>
                      <p style={{ fontWeight: 700 }}>{employeeNames.get(user.emp_id) || user.emp_id}</p>
                      <p style={{ fontSize: "0.72rem", color: "#64748b" }}>{user.emp_id}</p>
                    </div>
                    <div style={{ display: "flex", gap: "0.45rem", alignItems: "center" }}>
                      <button type="button" onClick={() => void handleToggle(user)} style={{ padding: "0.45rem 0.65rem", borderRadius: "0.55rem", border: "1px solid rgba(100,100,100,0.2)", background: user.active ? "rgba(22,163,74,0.1)" : "transparent", color: user.active ? "#16a34a" : "#64748b", fontWeight: 700, fontSize: "0.72rem", cursor: "pointer" }}>
                        {user.active ? "Active" : "Inactive"}
                      </button>
                      <button type="button" aria-label={`Remove ${user.emp_id}`} onClick={() => void handleDelete(user)} style={{ padding: "0.45rem", borderRadius: "0.55rem", border: "none", background: "#dc262620", color: "#dc2626", cursor: "pointer", display: "flex" }}>
                        <Trash2 width="1rem" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            );
          })
        )}
      </div>
    </motion.div>
  );
}
