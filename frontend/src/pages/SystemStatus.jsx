import { useRef, useState } from "react";
import { Activity, Check, Clock3, Database, LoaderCircle, RotateCw, Server, Sparkles } from "lucide-react";
import { incidentApi } from "../services/api.js";
import { PageHeading, Panel } from "../components/UI.jsx";

const checks = [
  { key: "backend", name: "Backend API", detail: "FastAPI incident endpoints", icon: Server, action: "Check backend" },
  { key: "groq", name: "Groq AI", detail: "AI analysis provider", icon: Sparkles, action: "Test Groq" },
  { key: "hindsight", name: "Hindsight memory", detail: "Persistent retain and recall", icon: Database, action: "Test Hindsight" },
];

const checkFunctions = {
  backend: () => incidentApi.health(),
  groq: () => incidentApi.testGroq(),
  hindsight: () => incidentApi.testMemory(),
};

const initialState = Object.fromEntries(checks.map(({ key }) => [key, { status: "Not checked", message: "", checkedAt: "" }]));

export default function SystemStatus() {
  const [states, setStates] = useState(initialState);
  const checking = useRef(new Set());

  const runCheck = async (key) => {
    if (checking.current.has(key)) return;
    checking.current.add(key);
    setStates((current) => ({ ...current, [key]: { ...current[key], status: "Checking", message: "" } }));
    try {
      const response = await checkFunctions[key]();
      const available = key === "backend" ? response?.status === "healthy" : key === "hindsight" ? response?.status === "connected" : true;
      setStates((current) => ({
        ...current,
        [key]: {
          status: available ? "Available" : "Unavailable",
          message: available ? "Connection test completed successfully." : "The service did not report a healthy status.",
          checkedAt: new Date().toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
        },
      }));
    } catch (error) {
      setStates((current) => ({
        ...current,
        [key]: {
          status: "Unavailable",
          message: error.message || "The service check failed.",
          checkedAt: new Date().toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
        },
      }));
    } finally {
      checking.current.delete(key);
    }
  };

  const runAllChecks = () => checks.forEach(({ key }) => { void runCheck(key); });

  return (
    <>
      <PageHeading eyebrow="ENVIRONMENT" title="System status" description="Manually check connectivity to IncidentIQ services."
        action={<button className="button button-subtle" onClick={runAllChecks}><RotateCw size={15} /> Check all services</button>} />
      <Panel title="Service connections" subtitle="Groq and Hindsight are contacted only when you start a manual check.">
        {checks.map(({ key, name, detail, icon: Icon, action }) => {
          const service = states[key];
          const isChecking = service.status === "Checking";
          return (
            <div className="service-row" key={key}>
              <div className="service-icon"><Icon size={18} /></div>
              <div className="service-details"><strong>{name}</strong><span>{detail}</span>{service.message && <span className={service.status === "Available" ? "service-message service-message-ok" : "service-message"} role="status">{service.message}</span>}{service.checkedAt && <span>Last checked {service.checkedAt}</span>}</div>
              <span className={`service-state service-${service.status.toLowerCase().replace(" ", "-")}`} role="status" aria-live="polite"><span className="service-state-dot" />{service.status}</span>
              <button className="button button-subtle service-check-button" onClick={() => void runCheck(key)} disabled={isChecking}>{isChecking ? <LoaderCircle size={13} className="spin" /> : <RotateCw size={13} />}{action}</button>
            </div>
          );
        })}
      </Panel>
      <div className="status-information-grid">
        <Panel title="Connection state" subtitle="Only explicit checks are shown">
          <div className="connection-summary">
            {checks.map(({ key, name }) => <div key={key}><span>{name}</span><strong className={`service-${states[key].status.toLowerCase().replace(" ", "-")}`}>{states[key].status}</strong></div>)}
          </div>
        </Panel>
        <Panel title="Frontend runtime" subtitle="Current browser session">
          <div className="runtime-card"><div className="runtime-icon"><Activity size={17} /></div><div><strong>IncidentIQ interface</strong><p>Service reachability is checked separately above.</p></div><span className="runtime-ok"><Check size={14} />READY</span></div>
          <div className="runtime-foot"><Clock3 size={14} />No automatic or background service checks are running.</div>
        </Panel>
      </div>
    </>
  );
}
