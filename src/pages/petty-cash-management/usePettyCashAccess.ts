import { useAuth } from "@/components/AuthProvider";
import { supabase } from "@/lib/supabase";
import { useEffect, useState } from "react";
import {
  loadPettyCashApprovalRoles,
  PETTY_CASH_APPROVAL_ROLES,
} from "./approvalRoles";

export interface PettyCashPermissions {
  loading: boolean;
  isAdmin: boolean;
  isCustodian: boolean;
  isApprover: boolean;
  isRequestApprover: boolean;
  isBillApprover: boolean;
  isVerifier: boolean;
  isFinanceApprover: boolean;
  isFinancePaymentRecorder: boolean;
  isFinanceReimbursementRecorder: boolean;
  isFinanceReportViewer: boolean;
  canAccessDashboard: boolean;
  canAccessFinance: boolean;
  canAccessCategories: boolean;
  canAccessApprovals: boolean;
  canRequestCash: boolean;
  canSubmitBills: boolean;
  canManageAssignments: boolean;
}

/**
 * Access Control Hook for Petty Cash Management
 * - Admin user has full access
 * - Finance approver user has access to dashboard, finance, categories
 * - Approver user has access to dashboard, approvals
 * - Custodian has access to request cash and submit bills
 */
export function usePettyCashAccess(): PettyCashPermissions {
  const { userData } = useAuth();
  const empId = userData?.emp_id ? String(userData.emp_id) : null;
  const isAdmin = userData?.role === "admin";
  const isFinanceRole = userData?.role === "management";

  const [loading, setLoading] = useState(true);
  const [isCustodian, setIsCustodian] = useState(false);
  const [isApprover, setIsApprover] = useState(false);
  const [isRequestApprover, setIsRequestApprover] = useState(false);
  const [isBillApprover, setIsBillApprover] = useState(false);
  const [isVerifier, setIsVerifier] = useState(false);
  const [isFinanceApprover, setIsFinanceApprover] = useState(false);
  const [isFinancePaymentRecorder, setIsFinancePaymentRecorder] = useState(false);
  const [isFinanceReimbursementRecorder, setIsFinanceReimbursementRecorder] = useState(false);
  const [isFinanceReportViewer, setIsFinanceReportViewer] = useState(false);

  useEffect(() => {
    let isMounted = true;

    async function checkRoles() {
      if (isAdmin) {
        if (isMounted) {
          setIsCustodian(true);
          setIsApprover(true);
          setIsRequestApprover(true);
          setIsBillApprover(true);
          setIsVerifier(true);
          setIsFinanceApprover(true);
          setIsFinancePaymentRecorder(true);
          setIsFinanceReimbursementRecorder(true);
          setIsFinanceReportViewer(true);
          setLoading(false);
        }
        return;
      }

      if (!empId) {
        if (isMounted) {
          setIsCustodian(false);
          setIsApprover(false);
          setIsRequestApprover(false);
          setIsBillApprover(false);
          setIsVerifier(false);
          setIsFinanceApprover(false);
          setIsFinancePaymentRecorder(false);
          setIsFinanceReimbursementRecorder(false);
          setIsFinanceReportViewer(false);
          setLoading(false);
        }
        return;
      }

      try {
        const [roles, assignmentResult] = await Promise.all([
          loadPettyCashApprovalRoles(empId),
          supabase
            .from("pettycash_user")
            .select("emp_id, verifier_id")
            .eq("active", true)
            .or(`emp_id.eq.${empId},verifier_id.eq.${empId}`),
        ]);

        if (assignmentResult.error) throw assignmentResult.error;

        const assignmentData = assignmentResult.data || [];
        const hasCustodian = assignmentData.some((row) => String(row.emp_id) === empId);
        const hasVerifier = assignmentData.some((row) =>
          String(row.verifier_id).trim().toLowerCase() === empId.toLowerCase()
        );
        const hasRequestApprover =
          roles.has(PETTY_CASH_APPROVAL_ROLES.requestApproval);
        const hasBillApprover =
          roles.has(PETTY_CASH_APPROVAL_ROLES.billApproval);
        const hasFinancePaymentRecorder =
          roles.has(PETTY_CASH_APPROVAL_ROLES.financeRecordPayment);
        const hasFinanceReimbursementRecorder =
          roles.has(PETTY_CASH_APPROVAL_ROLES.financeReimbursement);
        const hasFinanceReportViewer =
          roles.has(PETTY_CASH_APPROVAL_ROLES.financeReports);
        const hasFinanceApprover =
          isFinanceRole ||
          hasFinancePaymentRecorder ||
          hasFinanceReimbursementRecorder ||
          hasFinanceReportViewer;

        if (isMounted) {
          setIsCustodian(hasCustodian);
          setIsRequestApprover(hasRequestApprover);
          setIsBillApprover(hasBillApprover);
          setIsApprover(hasRequestApprover || hasBillApprover);
          setIsVerifier(hasVerifier);
          setIsFinanceApprover(hasFinanceApprover);
          setIsFinancePaymentRecorder(isFinanceRole || hasFinancePaymentRecorder);
          setIsFinanceReimbursementRecorder(
            isFinanceRole || hasFinanceReimbursementRecorder
          );
          setIsFinanceReportViewer(isFinanceRole || hasFinanceReportViewer);
        }
      } catch (err) {
        console.error("Error evaluating petty cash permissions:", err);
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    checkRoles();
    return () => {
      isMounted = false;
    };
  }, [empId, isAdmin, isFinanceRole]);

  return {
    loading,
    isAdmin,
    isCustodian: isAdmin || isCustodian,
    isApprover: isAdmin || isApprover,
    isRequestApprover: isAdmin || isRequestApprover,
    isBillApprover: isAdmin || isBillApprover,
    isVerifier: isAdmin || isVerifier,
    isFinanceApprover: isAdmin || isFinanceApprover,
    isFinancePaymentRecorder: isAdmin || isFinancePaymentRecorder,
    isFinanceReimbursementRecorder: isAdmin || isFinanceReimbursementRecorder,
    isFinanceReportViewer: isAdmin || isFinanceReportViewer,
    canAccessDashboard: isAdmin || isCustodian || isFinanceApprover || isApprover || isVerifier,
    canAccessFinance:
      isAdmin || isFinancePaymentRecorder || isFinanceReimbursementRecorder,
    canAccessCategories: isAdmin || isFinanceApprover,
    canAccessApprovals: isAdmin || isApprover || isVerifier,
    canRequestCash: isAdmin || isCustodian,
    canSubmitBills: isAdmin || isCustodian,
    canManageAssignments: isAdmin,
  };
}
