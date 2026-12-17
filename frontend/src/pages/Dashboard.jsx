import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Activity, BrainCircuit, CheckCircle2, CircleAlert, Plus, Siren } from "lucide-react";
import { Area, AreaChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { IncidentTable, MetricCard, PageHeading, Panel, ViewAllLink, ErrorState, LoadingState } from "../components/UI.jsx";
import { getDashboardMetrics } from "../utils/dashboardMetrics.js";

export default function Dashboard({ incidents, loading, error, onRefresh }) {
  const navigate = useNavigate();
  const metrics = useMemo(() => getDashboardMetrics(incidents), [incidents]);

  if (loading && incidents.length === 0) {
    return <><PageHeading eyebrow="OVERVIEW" title="Incident dashboard" description="Monitor, analyze, and learn from your service incidents." /><Panel><LoadingState label="Loading incidents from the backend…" /></Panel></>;
  }
  if (error && incidents.length === 0) {
    return <><PageHeading eyebrow="OVERVIEW" title="Incident dashboard" description="Monitor, analyze, and learn from your service incidents." /><Panel><ErrorState message={error} onRetry={() => void onRefresh()} /></Panel></>;
  }

  return (
    <>
      <PageHeading eyebrow="OVERVIEW" title="Incident dashboard" description="Monitor, analyze, and learn from your service incidents."
        action={<button className="button button-primary" onClick={() => navigate("/analyze")}><Plus size={16} /> Analyze incident</button>} />
      {error && <div className="api-load-warning" role="alert"><span>{error}</span><button className="button button-subtle" onClick={() => void onRefresh()}>Retry</button></div>}
      <div className="metric-grid">
        <MetricCard label="Total incidents" value={metrics.total} note="Stored incident records" icon={Activity} tone="blue" />
        <MetricCard label="Open incidents" value={metrics.open} note="Require investigation" icon={CircleAlert} tone="red" />
        <MetricCard label="Resolved incidents" value={metrics.resolved} note="Resolution recorded" icon={CheckCircle2} tone="green" />
        <MetricCard label="Memory-assisted" value={metrics.memoryAssisted} note="Hindsight recall used" icon={BrainCircuit} tone="purple" />
      </div>
      <div className="chart-grid">
        <Panel title="Incident activity" subtitle="Recorded incident timestamps · last 7 days" className="chart-panel">
          {metrics.total === 0 ? <div className="chart-empty">Activity will appear when incidents are recorded.</div> : (
            <div className="chart-wrap">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={metrics.activity} margin={{ top: 10, right: 12, left: -18, bottom: 0 }}>
                  <defs>
                    <linearGradient id="openedFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#8b7bff" stopOpacity={0.24} /><stop offset="95%" stopColor="#8b7bff" stopOpacity={0} /></linearGradient>
                    <linearGradient id="resolvedFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#38bdf8" stopOpacity={0.2} /><stop offset="95%" stopColor="#38bdf8" stopOpacity={0} /></linearGradient>
                  </defs>
                  <CartesianGrid stroke="#242638" strokeDasharray="3 5" vertical={false} />
                  <XAxis dataKey="day" tickLine={false} axisLine={false} tick={{ fill: "#85899f", fontSize: 10 }} dy={8} />
                  <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: "#85899f", fontSize: 11 }} />
                  <Tooltip contentStyle={{ background: "#151725", border: "1px solid #2a2d40", borderRadius: 10, color: "#f4f4fa" }} />
                  <Area type="monotone" dataKey="opened" name="Created" stroke="#9b8cff" strokeWidth={2} fill="url(#openedFill)" />
                  {metrics.hasResolutionTimestamps && <Area type="monotone" dataKey="resolved" name="Resolved" stroke="#43c7f5" strokeWidth={2} fill="url(#resolvedFill)" />}
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
          <div className="chart-legend"><span><i className="legend-dot legend-purple" />Created</span>{metrics.hasResolutionTimestamps ? <span><i className="legend-dot legend-blue" />Resolved</span> : <small>No resolution timestamps recorded</small>}</div>
        </Panel>
        <Panel title="Severity breakdown" subtitle={`${metrics.severityTotal} of ${metrics.total} incidents · all records`} className="chart-panel severity-panel">
          {metrics.total === 0 ? <div className="chart-empty">No incidents to classify yet.</div> : <>
            <div className="severity-chart-wrap">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={metrics.severity} dataKey="incidents" nameKey="severity" innerRadius={66} outerRadius={91} paddingAngle={4} stroke="none">
                    {metrics.severity.map((entry) => <Cell key={entry.severity} fill={entry.color} />)}
                  </Pie>
                  <Tooltip contentStyle={{ background: "#151725", border: "1px solid #2a2d40", borderRadius: 10, color: "#f4f4fa" }} />
                </PieChart>
              </ResponsiveContainer>
              <div className="donut-label"><strong>{metrics.severityTotal}</strong><span>incidents</span></div>
            </div>
            <div className="severity-legend">{metrics.severity.map((item) => <div key={item.severity}><span><i className="legend-dot" style={{ backgroundColor: item.color }} />{item.severity}</span><strong>{item.incidents}</strong></div>)}</div>
          </>}
        </Panel>
      </div>
      <Panel title="Recent incidents" subtitle="Most recently created" action={<ViewAllLink to="/history" />}>
        <IncidentTable incidents={incidents.slice(0, 5)} compact onSelect={(incident) => navigate("/history", { state: { incidentId: incident.incident_id } })} />
      </Panel>
      <div className="dashboard-bottom-note"><Siren size={15} /><span>Counts and chart values are calculated from incident records returned by the backend.</span></div>
    </>
  );
}
