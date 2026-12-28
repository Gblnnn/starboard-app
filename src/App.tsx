// Push/notifications removed — no firestore notification imports here.
import { lazy, Suspense, useEffect, useRef } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import AuthGuard from "./components/AuthGuard";
import AdminOnlyRoute from "./components/admin-only-route";
import { useAuth } from "./components/AuthProvider";
import ProtectedRoutes from "./components/protectedRoute";
import { useBackgroundProcess } from "./context/BackgroundProcessContext";
import { preloadMrzWorker } from "./utils/mrzWorker";
import { preloadOcrWorker } from "./utils/ocrWorker";
import { refreshPhonebookCache } from "./utils/phonebookCache";
import "./pages/petty-cash-management/petty-cash-responsive.css";

// Import critical startup pages immediately (no lazy loading)
import { Loader2 } from "lucide-react";
import CreateAccount from "./pages/create-account";
import Login from "./pages/login";
import PageNotFound from "./pages/page-not-found";
import RequestAccess from "./pages/request-access";
import UserReset from "./pages/user-reset";
import UpdatePassword from "./pages/update-password";

// Lazy load protected pages only (loaded after authentication)
const Index = lazy(() => import("./pages"));
const AccessControl = lazy(() => import("./pages/access-control"));
const AccessRequests = lazy(() => import("./pages/access-requests"));
const AddRemarks = lazy(() => import("./pages/add-remarks"));
const AdminPage = lazy(() => import("./pages/admin-page"));
const Administrator = lazy(() => import("./pages/administrator"));
const History = lazy(() => import("./pages/history"));
const LPO = lazy(() => import("./pages/lpo"));
const Medicals = lazy(() => import("./pages/medicals"));
const MovementRegister = lazy(() => import("./pages/movement-register"));
const NewHire = lazy(() => import("./pages/new-hire"));
const OfferLetters = lazy(() => import("./pages/offer-letters"));
const EmployeeClearanceForm = lazy(() => import("./pages/employee-clearance-form"));
const Openings = lazy(() => import("./pages/openings"));
const Profile = lazy(() => import("./pages/profile"));
const ProjectLPO = lazy(() => import("./pages/project-lpo"));
const QRCodeGenerator = lazy(() => import("./pages/qr-code"));
const Projects = lazy(() => import("./pages/projects"));
const QuickLinks = lazy(() => import("./pages/quick-links"));
const RecordList = lazy(() => import("./pages/record-list"));
const Records = lazy(() => import("./pages/records"));
const Shortlist = lazy(() => import("./pages/shortlist"));
const UserPage = lazy(() => import("./pages/user"));
const Users = lazy(() => import("./pages/users"));
const ValeRecords = lazy(() => import("./pages/vale-records"));
const Website = lazy(() => import("./pages/website"));
const Phonebook = lazy(() => import("./pages/phonebook"));
const Supervisor = lazy(() => import("./pages/supervisor"));
const SiteCoordinator = lazy(() => import("./pages/site-coordinator"));
const ValeMobilisation = lazy(() => import("./pages/vale-mobilisation"));
const FuelLog = lazy(() => import("./pages/fuel-log"));
const Passports = lazy(() => import("./pages/passports"));
const AssetMaster = lazy(() => import("./pages/asset-master"));
const VehicleLogBook = lazy(() => import("./pages/vehicle-log-book"));
const Tasks = lazy(() => import("./pages/tasks"));
const ShiftLogs = lazy(() => import("./pages/shift-logs"));
const SiteAdminWorkers = lazy(() => import("./pages/site-admin-workers"));
const TransferRequests = lazy(() => import("./pages/transfer-requests"));
const AttendanceDashboard = lazy(() => import("./pages/AttendanceDashboard"));
const Tickets = lazy(() => import("./pages/tickets"));
const MobilePunch = lazy(() => import("./pages/mobile-punch"));

const ManpowerRequirements = lazy(() => import("./pages/manpower-requirements"));
const Offboarding = lazy(() => import("./pages/offboarding"));
const DocumentEditor = lazy(() => import("./pages/document-editor"));
const EmployeeTimesheetSummaryReport = lazy(() => import("./pages/EmployeeTimesheetSummaryReport"));
const TimesheetEdit = lazy(() => import("./pages/TimesheetEdit"));
const MonthlyAttendanceEntry = lazy(() => import("./pages/MonthlyAttendanceEntry"));
const ProjectTimingBreak = lazy(() => import("./pages/ProjectTimingBreak"));
const ShiftManagement = lazy(() => import("./pages/shift-management"));

// Hourly Time Management
const HourlyTM = lazy(() => import("./pages/hourly-time-management"));
const HourlyTMProjectConfig = lazy(() => import("./pages/hourly-time-management/project-config"));
const HourlyTMEmployeeConfig = lazy(() => import("./pages/hourly-time-management/employee-config"));
const HourlyTMAttendance = lazy(() => import("./pages/hourly-time-management/attendance-entry"));
const HourlyTMExcelUpload = lazy(() => import("./pages/hourly-time-management/excel-upload"));
const HourlyTMPayroll = lazy(() => import("./pages/hourly-time-management/payroll"));
const HourlyTMTimesheetPrint = lazy(() => import("./pages/hourly-time-management/timesheet-print"));
const HourlyTMFinalize = lazy(() => import("./pages/hourly-time-management/finalize"));
const HourlyTMHolidays = lazy(() => import("./pages/hourly-time-management/holidays"));

// Petty Cash Management
const PettyCash = lazy(() => import("./pages/petty-cash-management"));
const PettyCashNewRequest = lazy(() => import("./pages/petty-cash-management/new-request"));
const PettyCashSubmitBills = lazy(() => import("./pages/petty-cash-management/submit-bills"));
const PettyCashApprovals = lazy(() => import("./pages/petty-cash-management/approvals"));
const PettyCashFinance = lazy(() => import("./pages/petty-cash-management/finance"));
const PettyCashAssignments = lazy(() => import("./pages/petty-cash-management/assignments"));
const PettyCashApprovalUsers = lazy(() => import("./pages/petty-cash-management/approval-users"));
const PettyCashCategories = lazy(() => import("./pages/petty-cash-management/categories"));
const PettyCashDashboard = lazy(() => import("./pages/petty-cash-management/dashboard"));
const PettyCashCustodianLedger = lazy(() => import("./pages/petty-cash-management/custodian-ledger"));
const PettyCashBalanceTransfer = lazy(() => import("./pages/petty-cash-management/balance-transfer"));

// Loading fallback component
const PageLoader = () => (
  <div style={{
    display: "flex",
    justifyContent: "center",
    alignItems: "center",
    height: "100svh"
  }}>
    <Loader2 className="animate-spin" style={{ fontSize: 24 }} />
  </div>
);

export default function App() {
  const { addProcess, updateProcess } = useBackgroundProcess();
  const { user, userData, cachedAuthState } = useAuth();
  const phonebookInitialized = useRef(false);

  // Initialize phonebook cache in the background on app launch (only once)
  useEffect(() => {
    if (!phonebookInitialized.current) {
      phonebookInitialized.current = true;
      const processId = "phonebook-cache-init";
      addProcess(processId, "Phonebook Sync");

      refreshPhonebookCache((status, message) => {
        updateProcess(processId, { status, message });
      });
    }
  }, []); // Empty dependency array ensures this only runs once

  // Push/notifications feature removed — no runtime listeners or SW cleanup here.

  useEffect(() => {
    const isAuthenticated = Boolean((user && userData) || cachedAuthState);
    if (!isAuthenticated) {
      return;
    }

    const warmup = () => {
      void preloadOcrWorker().catch((error) => {
        console.warn("OCR warmup skipped:", error);
      });

      if (navigator.onLine) {
        void preloadMrzWorker().catch((error) => {
          console.warn("MRZ warmup skipped:", error);
        });
      }
    };

    if (typeof globalThis !== "undefined" && "requestIdleCallback" in globalThis) {
      const requestIdle = globalThis.requestIdleCallback as (callback: IdleRequestCallback) => number;
      const cancelIdle = globalThis.cancelIdleCallback as (handle: number) => void;
      const handle = requestIdle(() => warmup());
      return () => {
        cancelIdle(handle);
      };
    }

    const timer = setTimeout(warmup, 300);
    return () => {
      clearTimeout(timer);
    };
  }, [user, userData, cachedAuthState]);

  return (
    <AuthGuard>
      <Suspense fallback={<PageLoader />}>
        <Routes>
          {/* Public routes */}
          <Route path="/" element={<Login />} />
          <Route path="/user-reset" element={<UserReset />} />
          <Route path="/update-password" element={<UpdatePassword />} />
          <Route path="/request-access" element={<RequestAccess />} />
          <Route path="/create-account" element={<CreateAccount />} />
          <Route path="/supervisor" element={<Supervisor />} />
          <Route path="/quick-links" element={<QuickLinks />} />

          {/* Protected routes */}
          <Route
            element={
              <AuthGuard>
                <ProtectedRoutes />
              </AuthGuard>
            }
          >
            <Route path="/index" element={<Index />} />
            <Route path="/administrator" element={<AdminOnlyRoute><Administrator /></AdminOnlyRoute>} />
            <Route path="/tasks" element={<Tasks />} />
            <Route path="/shift-logs" element={<ShiftLogs />} />
            <Route path="/site-admin-workers" element={<SiteAdminWorkers />} />

            <Route path="/record-list" element={<RecordList />} />
            <Route path="/mobilizacao" element={<ValeMobilisation />} />
            <Route path="/admin" element={<AdminPage />} />
            <Route path="/users" element={<AdminOnlyRoute><Users /></AdminOnlyRoute>} />
            <Route path="/site-coordinator" element={<SiteCoordinator />} />
            <Route path="/access-control" element={<AccessControl />} />
            <Route path="access-requests" element={<AccessRequests />} />
            <Route path="/user" element={<UserPage />} />
            <Route path="/new-hire" element={<NewHire />} />
            <Route path="/offer-letters" element={<OfferLetters />} />
            <Route path="/employee-clearance-form" element={<EmployeeClearanceForm />} />
            <Route path="/phonebook" element={<Phonebook />} />
            <Route path="/devices" element={<Navigate to="/asset-master" replace />} />
            <Route path="/shortlist" element={<Shortlist />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="/openings" element={<Openings />} />
            <Route path="/website" element={<Website />} />
            <Route path="/add-remarks" element={<AddRemarks />} />
            <Route path="/lpos" element={<LPO />} />
            <Route path="/qr-code-generator" element={<QRCodeGenerator />} />
            <Route path="/fuel-log" element={<FuelLog />} />
            <Route path="/passports" element={<Passports />} />
            <Route path="/asset-master" element={<AdminOnlyRoute><AssetMaster /></AdminOnlyRoute>} />
            <Route path="/vehicles" element={<AdminOnlyRoute><VehicleLogBook /></AdminOnlyRoute>} />
            <Route path="/vehicle-log-book" element={<AdminOnlyRoute><VehicleLogBook /></AdminOnlyRoute>} />
            <Route path="/projects" element={<Projects />} />
            <Route path="/project-lpo" element={<ProjectLPO />} />
            <Route path="/movement-register" element={<MovementRegister />} />
            <Route path="/transfer-requests" element={<TransferRequests />} />
            <Route path="/tickets" element={<Tickets />} />
            <Route path="/attendance" element={<AttendanceDashboard />} />
            <Route path="/attendance/monthly-entry" element={<AdminOnlyRoute><MonthlyAttendanceEntry /></AdminOnlyRoute>} />
            {/* Hourly Time Management */}
            <Route path="/hourly-tm" element={<HourlyTM />} />
            <Route path="/hourly-time-management" element={<Navigate to="/hourly-tm" replace />} />
            <Route path="/hourly-tm/project-config" element={<HourlyTMProjectConfig />} />
            <Route path="/hourly-tm/employee-config" element={<HourlyTMEmployeeConfig />} />
            <Route path="/hourly-tm/attendance" element={<HourlyTMAttendance />} />
            <Route path="/hourly-tm/excel-upload" element={<HourlyTMExcelUpload />} />
            <Route path="/hourly-tm/payroll" element={<HourlyTMPayroll />} />
            <Route path="/hourly-tm/timesheet-print" element={<HourlyTMTimesheetPrint />} />
            <Route path="/hourly-tm/finalize" element={<HourlyTMFinalize />} />
            <Route path="/hourly-tm/holidays" element={<HourlyTMHolidays />} />
            <Route path="/shift-management" element={<ShiftManagement />} />
            <Route path="/employee-timesheet-summary" element={<EmployeeTimesheetSummaryReport />} />
            <Route path="/timesheet-edit" element={<TimesheetEdit />} />
            <Route path="/project-timing-break" element={<AdminOnlyRoute><ProjectTimingBreak /></AdminOnlyRoute>} />
            <Route path="/mobile-punch" element={<MobilePunch />} />
            <Route path="/manpower-requirements" element={<ManpowerRequirements />} />
            <Route path="/offboarding" element={<Offboarding />} />
            <Route path="/document-editor" element={<DocumentEditor />} />
            <Route path="/records" element={<Records />} />
            <Route path="/vale-records" element={<ValeRecords />} />
            <Route path="/medicals" element={<Medicals />} />
            <Route path="/history" element={<History />} />

            {/* Petty Cash Management */}
            <Route path="/petty-cash" element={<PettyCash />} />
            <Route path="/petty-cash/new-request" element={<PettyCashNewRequest />} />
            <Route path="/petty-cash/submit-bills" element={<PettyCashSubmitBills />} />
            <Route path="/petty-cash/approvals" element={<PettyCashApprovals />} />
            <Route path="/petty-cash/finance" element={<PettyCashFinance />} />
            <Route path="/petty-cash/assignments" element={<PettyCashAssignments />} />
            <Route path="/petty-cash/approval-users" element={<PettyCashApprovalUsers />} />
            <Route path="/petty-cash/categories" element={<PettyCashCategories />} />
            <Route path="/petty-cash/dashboard" element={<PettyCashDashboard />} />
            <Route path="/petty-cash/custodian-ledger" element={<PettyCashCustodianLedger />} />
            <Route path="/petty-cash/balance-transfer" element={<PettyCashBalanceTransfer />} />
          </Route>

          <Route path="*" element={<PageNotFound />} />
        </Routes>
      </Suspense>
    </AuthGuard>
  );
}
