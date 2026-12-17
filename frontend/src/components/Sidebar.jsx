import { NavLink } from "react-router-dom";
import {
  Activity,
  BrainCircuit,
  LayoutDashboard,
  Network,
  ShieldAlert,
  Sparkles,
} from "lucide-react";

const links = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/analyze", label: "Analyze incident", icon: Sparkles },
  { to: "/history", label: "Incident history", icon: Activity },
  { to: "/memory", label: "AI memory", icon: BrainCircuit },
  { to: "/status", label: "System status", icon: Network },
];

export default function Sidebar({ open, onNavigate }) {
  return (
    <>
      {open && <button className="sidebar-backdrop" aria-label="Close navigation" onClick={onNavigate} />}
      <aside className={`sidebar ${open ? "sidebar-open" : ""}`}>
        <div className="brand">
          <div className="brand-mark"><ShieldAlert size={20} /></div>
          <div><strong>IncidentIQ</strong><span>RESPONSE CONSOLE</span></div>
        </div>
        <div className="nav-caption">WORKSPACE</div>
        <nav className="nav-list" aria-label="Main navigation">
          {links.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} onClick={onNavigate} className={({ isActive }) => `nav-link ${isActive ? "nav-link-active" : ""}`}>
              <Icon size={18} strokeWidth={1.8} /><span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="workspace-side-card">
            <span className="workspace-pill"><span className="dot dot-purple" /> INCIDENTIQ WORKSPACE</span>
              <p>Incident records and confirmed resolutions are stored by the backend.</p>
          </div>
          <div className="profile">
            <div className="avatar">IQ</div>
            <div><strong>IncidentIQ</strong><span>Workspace admin</span></div>
            <span className="profile-menu">•••</span>
          </div>
        </div>
      </aside>
    </>
  );
}
