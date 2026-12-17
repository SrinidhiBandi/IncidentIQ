import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { Menu, Bell, Search } from "lucide-react";
import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import Sidebar from "./components/Sidebar.jsx";
import { incidentApi } from "./services/api.js";

const Dashboard = lazy(() => import("./pages/Dashboard.jsx"));
const Analyze = lazy(() => import("./pages/Analyze.jsx"));
const History = lazy(() => import("./pages/History.jsx"));
const Memory = lazy(() => import("./pages/Memory.jsx"));
const SystemStatus = lazy(() => import("./pages/SystemStatus.jsx"));

const labels = {
  "/": "Dashboard",
  "/analyze": "Analyze incident",
  "/history": "Incident history",
  "/memory": "AI memory",
  "/status": "System status",
};

export default function App() {
  const [incidents, setIncidents] = useState([]);
  const [incidentsLoading, setIncidentsLoading] = useState(true);
  const [incidentsError, setIncidentsError] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  const refreshIncidents = useCallback(async () => {
    setIncidentsLoading(true);
    setIncidentsError("");
    try {
      const records = await incidentApi.list();
      if (!Array.isArray(records)) throw new Error("The backend returned an invalid incident list.");
      setIncidents(records);
      return records;
    } catch (error) {
      setIncidentsError(error.message || "Could not load incidents.");
      return null;
    } finally {
      setIncidentsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshIncidents();
  }, [refreshIncidents]);

  const saveIncident = useCallback((record) => {
    setIncidents((current) => [record, ...current.filter((item) => item.incident_id !== record.incident_id)]);
  }, []);
  const updateIncident = useCallback((record) => {
    setIncidents((current) => current.map((item) => item.incident_id === record.incident_id ? record : item));
  }, []);

  return (
    <div className="app-shell">
      <Sidebar open={sidebarOpen} onNavigate={() => setSidebarOpen(false)} />
      <div className="main-shell">
        <header className="topbar">
          <div className="topbar-left">
            <button className="icon-button mobile-menu" aria-label="Open navigation" onClick={() => setSidebarOpen(true)}><Menu size={19} /></button>
            <span className="breadcrumb-muted">Workspace</span><span className="breadcrumb-separator">/</span><strong>{labels[location.pathname] || "IncidentIQ"}</strong>
          </div>
          <div className="topbar-right">
            <span className="environment-label"><span className="dot dot-purple" /> INCIDENTIQ</span>
            <button className="icon-button" aria-label="Search incidents" onClick={() => navigate("/history")}><Search size={17} /></button>
            <button className="icon-button notification-button" aria-label="Notifications"><Bell size={17} /><i /></button>
          </div>
        </header>
        <main className="main-content">
          {incidentsError && incidents.length > 0 && (
            <div className="api-load-warning" role="alert">
              <span>{incidentsError} Showing the last loaded records.</span>
              <button className="button button-subtle" onClick={() => void refreshIncidents()}>Retry</button>
            </div>
          )}
          <Suspense fallback={<div className="page-loading">Loading workspace…</div>}>
            <Routes>
              <Route path="/" element={<Dashboard incidents={incidents} loading={incidentsLoading} error={incidentsError} onRefresh={refreshIncidents} />} />
              <Route path="/analyze" element={<Analyze incidents={incidents} onSaved={saveIncident} onRefresh={refreshIncidents} />} />
              <Route path="/history" element={<History incidents={incidents} loading={incidentsLoading} error={incidentsError} onUpdate={updateIncident} onRefresh={refreshIncidents} />} />
              <Route path="/memory" element={<Memory incidents={incidents} loading={incidentsLoading} error={incidentsError} onUpdate={updateIncident} onRefresh={refreshIncidents} />} />
              <Route path="/status" element={<SystemStatus />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </main>
        <footer className="app-footer"><span>IncidentIQ <span className="footer-divider">·</span> Incident response workspace</span><span>API requests use the configured local backend</span></footer>
      </div>
    </div>
  );
}
