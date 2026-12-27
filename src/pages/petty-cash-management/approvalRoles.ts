import { supabase } from "@/lib/supabase";

export const PETTY_CASH_APPROVAL_ROLES = {
  requestApproval: "request_approval",
  billApproval: "bill_approval",
  financeRecordPayment: "finance_record_payment",
  financeReimbursement: "finance_reimbursement",
  financeReports: "finance_reports",
} as const;

export type PettyCashApprovalRole =
  typeof PETTY_CASH_APPROVAL_ROLES[keyof typeof PETTY_CASH_APPROVAL_ROLES];

export const PETTY_CASH_APPROVAL_ROLE_OPTIONS: {
  value: PettyCashApprovalRole;
  label: string;
  description: string;
}[] = [
  {
    value: PETTY_CASH_APPROVAL_ROLES.requestApproval,
    label: "Petty cash request approval",
    description: "Approves petty cash funding requests across all projects.",
  },
  {
    value: PETTY_CASH_APPROVAL_ROLES.billApproval,
    label: "Bill submission approval",
    description: "Approves bill submissions across all projects.",
  },
  {
    value: PETTY_CASH_APPROVAL_ROLES.financeRecordPayment,
    label: "Finance payment recording",
    description: "Records payments for approved petty cash funding requests.",
  },
  {
    value: PETTY_CASH_APPROVAL_ROLES.financeReimbursement,
    label: "Reimbursement recording",
    description: "Records reimbursements for approved bill submissions.",
  },
  {
    value: PETTY_CASH_APPROVAL_ROLES.financeReports,
    label: "Finance reporting",
    description: "Views finance dashboards, reports, and categories.",
  },
];

export function isPettyCashApprovalRole(value: string): value is PettyCashApprovalRole {
  return PETTY_CASH_APPROVAL_ROLE_OPTIONS.some((role) => role.value === value);
}

export async function loadPettyCashApprovalRoles(
  empId: string,
): Promise<Set<PettyCashApprovalRole>> {
  const { data, error } = await supabase
    .from("petty_cash_approval_users")
    .select("role")
    .eq("emp_id", empId)
    .eq("active", true);

  if (error) throw error;

  return new Set(
    (data || [])
      .map((row) => row.role)
      .filter((role): role is PettyCashApprovalRole =>
        typeof role === "string" && isPettyCashApprovalRole(role)
      ),
  );
}
