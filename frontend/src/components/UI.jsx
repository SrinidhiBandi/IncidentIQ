import { AlertCircle, ArrowUpRight, ChevronRight, LoaderCircle, Search } from "lucide-react";
import { Link } from "react-router-dom";

export function PageHeading({ eyebrow, title, description, action }) {
  return (
    <div className="page-heading">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {action}
    </div>
  );
}

export function Panel({ title, subtitle, action, children, className = "" }) {
  return (
    <section className={`panel ${className}`}>
      {(title || action) && (
        <div className="panel-heading">
          <div>{title && <h2>{title}</h2>}{subtitle && <p>{subtitle}</p>}</div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function MetricCard({ label, value, note, icon: Icon, tone = "blue" }) {
  return (
    <div className="metric-card">
      <div className="metric-top">
        <span>{label}</span>
        <div className={`metric-icon tone-${tone}`}><Icon size={18} /></div>
      </div>
      <div className="metric-value">{value}</div>
      <div className="metric-note">{note}</div>
    </div>
  );
}

export function SeverityBadge({ severity }) {
  return <span className={`badge severity-${(severity || "low").toLowerCase()}`}>{severity}</span>;
}

export function StatusBadge({ status }) {
  return <span className={`badge status-${(status || "").toLowerCase()}`}>{status}</span>;
}

export function IncidentTable({ incidents, onSelect, compact = false }) {
  if (!incidents.length) {
    return <div className="empty-state"><div className="empty-icon"><Search size={20} /></div><strong>No incidents yet</strong><p>Analyzed incidents will appear here.</p></div>;
  }
  return (
    <div className="table-scroll">
      <table className={compact ? "incident-table compact-table" : "incident-table"}>
        <thead><tr><th>INCIDENT</th><th>SEVERITY</th><th>STATUS</th><th>APPLICATION</th><th>CREATED</th><th>DETAILS</th></tr></thead>
        <tbody>
          {incidents.map((incident) => (
            <tr
              key={incident.incident_id}
              onClick={() => onSelect?.(incident)}
              tabIndex={onSelect ? 0 : undefined}
              onKeyDown={(event) => {
                if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
                event.preventDefault();
                onSelect?.(incident);
              }}
            >
              <td><div className="incident-name">{incident.incident_title}</div><div className="incident-id">{incident.incident_id}</div></td>
              <td><SeverityBadge severity={incident.severity} /></td>
              <td><StatusBadge status={incident.status} /></td>
              <td className="muted-cell">{incident.application_name || "—"}</td>
              <td className="muted-cell">{formatCreatedDate(incident.created_at)}<span className="table-time">{formatCreatedTime(incident.created_at)}</span></td>
              <td>{onSelect && <button type="button" className="row-action" aria-label={`View details for ${incident.incident_title}`} onClick={(event) => { event.stopPropagation(); onSelect(incident); }}><span>Details</span><ChevronRight size={15} aria-hidden="true" /></button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function formatCreatedDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function formatCreatedTime(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

export function ViewAllLink({ to, children = "View all" }) {
  return <Link className="text-link" to={to}>{children}<ArrowUpRight size={14} /></Link>;
}

export function LoadingState({ label = "Loading incident data…" }) {
  return <div className="workspace-state" role="status" aria-live="polite"><LoaderCircle size={20} className="spin" /><span>{label}</span></div>;
}

export function ErrorState({ message, onRetry }) {
  return (
    <div className="workspace-error" role="alert">
      <AlertCircle size={20} />
      <div><strong>Unable to load incident data</strong><p>{message}</p></div>
      {onRetry && <button className="button button-subtle" onClick={onRetry}>Retry</button>}
    </div>
  );
}
