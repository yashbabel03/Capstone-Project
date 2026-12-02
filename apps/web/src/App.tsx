import { useEffect } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "./lib/auth";
import { Layout } from "./components/Layout";
import { Login } from "./pages/Login";
import { Signup } from "./pages/Signup";
import { ApprovalPending } from "./pages/ApprovalPending";
import { Dashboard } from "./pages/Dashboard";
import { Assistant } from "./pages/Assistant";
import { Knowledge } from "./pages/Knowledge";
import { Incidents } from "./pages/Incidents";
import { IncidentDetail } from "./pages/IncidentDetail";
import { AnalyticsPage } from "./pages/Analytics";
import { IoT } from "./pages/IoT";
import { AuditPage } from "./pages/Audit";
import { UsersPage } from "./pages/Users";
import { organizationDashboardUrl } from "./lib/urls";

function Guard({ children, min = "staff" }: { children: React.ReactNode; min?: string }) {
  const { user, loading } = useAuth();
  const rank: Record<string, number> = { staff: 1, chef: 2, manager: 3, admin: 4 };
  if (loading) return <p style={{ padding: 40 }}>Loading session…</p>;
  if (!user) return <Navigate to="/login" replace />;
  // Keep the restaurant app on its own origin even when this browser has a
  // platform-owner session. The organization portal has a separate link.
  if (user.platformOwner || !user.restaurant) return <Navigate to="/login" replace />;
  if (rank[user.role] < rank[min]) return <Navigate to="/" replace />;
  return children;
}

function PlatformOwnerRedirect() {
  useEffect(() => {
    window.location.replace(organizationDashboardUrl());
  }, []);
  return <p style={{ padding: 40 }}>Opening the organization dashboard…</p>;
}

function PlatformGuard({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <p style={{ padding: 40 }}>Loading session…</p>;
  if (!user) return <Navigate to="/login" replace />;
  if (!user.platformOwner) return <Navigate to="/" replace />;
  return children;
}

export default function App() {
  const { user, loading } = useAuth();
  return (
    <Routes>
      <Route path="/login" element={user && !loading && !user.platformOwner ? <Navigate to="/" /> : <Login />} />
      <Route path="/signup" element={<Signup />} />
      <Route path="/approval-pending" element={<ApprovalPending />} />
      <Route path="/platform" element={<PlatformGuard><PlatformOwnerRedirect /></PlatformGuard>} />
      <Route
        element={
          <Guard>
            <Layout />
          </Guard>
        }
      >
        <Route path="/" element={<Dashboard />} />
        <Route path="/assistant" element={<Assistant />} />
        <Route path="/knowledge" element={<Knowledge />} />
        <Route path="/incidents" element={<Incidents />} />
        <Route path="/incidents/:id" element={<IncidentDetail />} />
        <Route path="/iot" element={<IoT />} />
        <Route
          path="/analytics"
          element={
            <Guard min="manager">
              <AnalyticsPage />
            </Guard>
          }
        />
        <Route
          path="/audit"
          element={
            <Guard min="manager">
              <AuditPage />
            </Guard>
          }
        />
        <Route
          path="/users"
          element={
            <Guard min="admin">
              <UsersPage />
            </Guard>
          }
        />
      </Route>
    </Routes>
  );
}
