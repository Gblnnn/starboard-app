import { supabase } from "@/lib/supabase";
import type { PettyCashRequest, PettyCashSubmission } from "./types";
import {
  loadPettyCashApprovalRoles,
  PETTY_CASH_APPROVAL_ROLES,
} from "./approvalRoles";

export async function loadAssignedPendingApprovals(empId: string): Promise<{
  requests: PettyCashRequest[];
  submissions: PettyCashSubmission[];
}> {
  const [roles, assignmentResult] = await Promise.all([
    loadPettyCashApprovalRoles(empId),
    supabase
      .from("pettycash_user")
      .select("emp_id, project_code, verifier_id")
      .eq("active", true)
      .eq("verifier_id", empId),
  ]);
  if (assignmentResult.error) throw assignmentResult.error;

  const verificationAssignments = new Set(
    (assignmentResult.data || [])
      .map((assignment) => `${assignment.project_code}:${assignment.emp_id}`),
  );
  const [requestResult, submissionResult] = await Promise.all([
    supabase
      .from("petty_cash_request")
      .select("*")
      .in("status", ["pending_verification", "pending_approval"])
      .order("request_date", { ascending: true }),
    supabase
      .from("petty_cash_submission")
      .select("*")
      .in("status", ["pending_verification", "pending_petty_cash_approval"])
      .order("submission_date", { ascending: true }),
  ]);
  if (requestResult.error) throw requestResult.error;
  if (submissionResult.error) throw submissionResult.error;

  return {
    requests: (requestResult.data || []).filter((request) =>
      request.status === "pending_verification"
        ? request.verifier_id === empId ||
          verificationAssignments.has(`${request.project_code}:${request.emp_id}`)
        : roles.has(PETTY_CASH_APPROVAL_ROLES.requestApproval)
    ).map((request) => request.status === "pending_verification"
      ? { ...request, verifier_id: empId }
      : request),
    submissions: (submissionResult.data || []).filter((submission) =>
      submission.status === "pending_verification"
        ? submission.verifier_id === empId ||
          verificationAssignments.has(`${submission.project_code}:${submission.emp_id}`)
        : roles.has(PETTY_CASH_APPROVAL_ROLES.billApproval)
    ).map((submission) => submission.status === "pending_verification"
      ? { ...submission, verifier_id: empId }
      : submission),
  };
}
