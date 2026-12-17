import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { AlertCircle, BrainCircuit, CheckCircle2, ClipboardList, LoaderCircle, Search, Send, X } from "lucide-react";
import { incidentApi } from "../services/api.js";
import { ErrorState, IncidentTable, LoadingState, PageHeading, Panel, SeverityBadge, StatusBadge } from "../components/UI.jsx";
import { isSimulatedIncident } from "../utils/incidentContext.js";

function formatDate(value) {
  if (!value) return "Not recorded";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Not recorded" : date.toLocaleString();
}

export default function History({ incidents, loading, error, onUpdate, onRefresh }) {
  const location = useLocation();
  const [query, setQuery] = useState("");
  const [severity, setSeverity] = useState("All severities");
  const [status, setStatus] = useState("All statuses");
  const [selectedId, setSelectedId] = useState(location.state?.incidentId || "");
  const [detailVersion, setDetailVersion] = useState(0);
  const [selected, setSelected] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [resolution, setResolution] = useState("");
  const [feedback, setFeedback] = useState(null);
  const [actionError, setActionError] = useState("");
  const [actionLoading, setActionLoading] = useState(false);
  const actionInProgress = useRef(false);
  const [showResolve, setShowResolve] = useState(false);

  const filtered = useMemo(() => incidents.filter((incident) => {
    const searchText = `${incident.incident_title} ${incident.incident_id} ${incident.application_name || ""}`.toLowerCase();
    return searchText.includes(query.toLowerCase())
      && (severity === "All severities" || incident.severity === severity)
      && (status === "All statuses" || incident.status === status);
  }), [incidents, query, severity, status]);

  useEffect(() => {
    if (!selectedId) {
      setSelected(null);
      setDetailError("");
      return undefined;
    }
    let active = true;
    setSelected(null);
    setDetailLoading(true);
    setDetailError("");
    incidentApi.get(selectedId)
      .then((record) => { if (active) setSelected(record); })
      .catch((requestError) => { if (active) setDetailError(requestError.message); })
      .finally(() => { if (active) setDetailLoading(false); });
    return () => { active = false; };
  }, [selectedId, detailVersion]);

  const resolveIncident = async (event) => {
    event.preventDefault();
    const confirmedResolution = resolution.trim();
    if (!selected || !confirmedResolution || actionInProgress.current) return;
    actionInProgress.current = true;
    setActionLoading(true);
    setActionError("");
    setFeedback(null);
    try {
      const record = await incidentApi.resolve(selected.incident_id, confirmedResolution);
      setSelected(record);
      onUpdate(record);
      setResolution("");
      setShowResolve(false);
      if (record.memory_sync_status === "synced") {
        setFeedback({ type: "success", text: "Incident resolved and confirmed resolution synchronized to Hindsight." });
      } else if (record.memory_sync_status === "failed") {
        setFeedback({ type: "warning", text: "Incident resolved. Hindsight synchronization failed; retry it separately below." });
      } else {
        setFeedback({ type: "warning", text: "Incident resolved. Hindsight synchronization status is pending." });
      }
      await onRefresh();
    } catch (requestError) {
      const records = await onRefresh();
      const current = records?.find((record) => record.incident_id === selected.incident_id);
      if (current) {
        setSelected(current);
        if (current.status === "Resolved") {
          setActionError("");
          setFeedback({ type: current.memory_sync_status === "synced" ? "success" : "warning", text: current.memory_sync_status === "synced" ? "Incident resolved and Hindsight synchronization confirmed." : "Incident resolution is saved; check the Hindsight synchronization status below." });
        } else {
          setActionError(requestError.message || "Could not resolve this incident.");
        }
      } else {
        setActionError(requestError.message || "Could not resolve this incident.");
      }
    } finally {
      actionInProgress.current = false;
      setActionLoading(false);
    }
  };

  const retrySync = async () => {
    if (!selected || actionInProgress.current) return;
    actionInProgress.current = true;
    setActionLoading(true);
    setActionError("");
    setFeedback(null);
    try {
      const record = await incidentApi.syncMemory(selected.incident_id);
      setSelected(record);
      onUpdate(record);
      setFeedback(record.memory_sync_status === "synced"
        ? { type: "success", text: "Confirmed resolution synchronized to Hindsight." }
        : { type: "warning", text: record.memory_sync_error || "Incident remains resolved, but Hindsight synchronization failed." });
      await onRefresh();
    } catch (requestError) {
      const records = await onRefresh();
      const current = records?.find((record) => record.incident_id === selected.incident_id);
      if (current) {
        setSelected(current);
        if (current.memory_sync_status === "synced") {
          setActionError("");
          setFeedback({ type: "success", text: "Confirmed resolution synchronization is complete." });
        } else {
          setActionError(requestError.message || "Could not retry memory synchronization.");
        }
      } else {
        setActionError(requestError.message || "Could not retry memory synchronization.");
      }
    } finally {
      actionInProgress.current = false;
      setActionLoading(false);
    }
  };

  if (loading && incidents.length === 0) {
    return <><PageHeading eyebrow="INVESTIGATION LOG" title="Incident history" description="Search and inspect incidents stored by the backend." /><Panel><LoadingState label="Loading incidents…" /></Panel></>;
  }
  if (error && incidents.length === 0) {
    return <><PageHeading eyebrow="INVESTIGATION LOG" title="Incident history" description="Search and inspect incidents stored by the backend." /><Panel><ErrorState message={error} onRetry={() => void onRefresh()} /></Panel></>;
  }

  return (
    <>
      <PageHeading eyebrow="INVESTIGATION LOG" title="Incident history" description="Search and inspect incidents stored by the backend." />
      <Panel title="Incidents" subtitle={`${filtered.length} of ${incidents.length} stored records`}>
        <div className="filter-toolbar">
          <label className="search-field"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search title, ID, or application" aria-label="Search incidents" />{query && <button aria-label="Clear search" onClick={() => setQuery("")}><X size={14} /></button>}</label>
          <select className="select-input" value={severity} onChange={(event) => setSeverity(event.target.value)} aria-label="Filter by severity">
            <option>All severities</option><option>Critical</option><option>High</option><option>Medium</option><option>Low</option>
          </select>
          <select className="select-input" value={status} onChange={(event) => setStatus(event.target.value)} aria-label="Filter by status">
            <option>All statuses</option><option>Open</option><option>Resolved</option>
          </select>
        </div>
        {filtered.length === 0 ? <div className="empty-state"><div className="empty-icon"><Search size={20} /></div><strong>{incidents.length ? "No matching incidents" : "No incidents yet"}</strong><p>{incidents.length ? "Try changing the search or filters." : "Analyzed incidents will appear here."}</p></div> : (
          <IncidentTable incidents={filtered} onSelect={(incident) => { setSelectedId(incident.incident_id); setShowResolve(false); setFeedback(null); setActionError(""); }} />
        )}
      </Panel>
      {selectedId && (
        <Panel className="detail-panel" title="Incident details" subtitle={selected ? `${selected.incident_id} · ${formatDate(selected.created_at)}` : selectedId} action={<button className="icon-button close-detail" aria-label="Close details" onClick={() => setSelectedId("")}><X size={17} /></button>}>
          {detailLoading && !selected && <LoadingState label="Loading incident details…" />}
          {detailError && <ErrorState message={detailError} onRetry={() => setDetailVersion((version) => version + 1)} />}
          {selected && <div className="detail-content">
            <div className="detail-title-line"><h2>{selected.incident_title}</h2><div className="detail-badges">{isSimulatedIncident(selected) && <span className="simulation-badge">SIMULATED DATA</span>}<SeverityBadge severity={selected.severity} /><StatusBadge status={selected.status} /></div></div>
            <div className="detail-meta"><span>APPLICATION</span><strong>{selected.application_name || "Not specified"}</strong></div>
            <div className="detail-section"><h3>Error summary</h3><p>{selected.error_summary}</p></div>
            <div className="detail-section"><h3>Possible root cause <span className="confidence">Confidence: {selected.root_cause_confidence}</span></h3><p>{selected.possible_root_cause}</p></div>
            <div className="detail-columns">
              <div className="detail-section"><h3>AI-recommended solutions</h3><p className="recommendation-disclaimer">Recommendations are not verified fixes. Review before acting; IncidentIQ never executes commands automatically.</p><ul>{selected.recommended_solutions.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul></div>
              <div className="detail-section"><h3>Prevention tips</h3><ul>{selected.prevention_tips.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul></div>
            </div>
            <div className="detail-section"><h3>Error logs</h3><pre className="incident-logs">{selected.error_logs}</pre></div>
            {selected.additional_context && <div className="detail-section"><h3>Additional context</h3><p>{selected.additional_context}</p></div>}
            {selected.confirmed_resolution && <div className="resolution-record"><CheckCircle2 size={16} /><div><strong>Developer-confirmed resolution</strong><p>{selected.confirmed_resolution}</p></div></div>}
            {selected.memory_used && <div className="detail-memory"><BrainCircuit size={16} /><div><strong>Recalled Hindsight context</strong>{selected.related_past_incidents.map((memory) => {
              const sourceIncident = incidents.find((incident) => incident.incident_id === memory.incident_id);
              return <p key={`${memory.memory_id}-${memory.incident_id}`}>{isSimulatedIncident(sourceIncident) && <span className="simulation-badge">SIMULATED SOURCE</span>} {memory.incident_id}: {memory.text}</p>;
            })}</div></div>}
            {selected.status === "Resolved" && <div className={`sync-summary sync-result-${selected.memory_sync_status}`}>
              <span><strong>Incident resolution:</strong> Resolved</span>
              <span><strong>Hindsight sync:</strong> {(selected.memory_sync_status || "not_applicable").replaceAll("_", " ")}</span>
              {selected.memory_synced_at && <span><strong>Synced:</strong> {formatDate(selected.memory_synced_at)}</span>}
              {selected.memory_sync_error && <span className="sync-error-text">{selected.memory_sync_error}</span>}
            </div>}
            {feedback && <div className={feedback.type === "success" ? "inline-success" : "inline-warning"} role="status"><CheckCircle2 size={15} />{feedback.text}</div>}
            {actionError && <div className="inline-error" role="alert"><AlertCircle size={15} />{actionError}</div>}
            {showResolve && selected.status !== "Resolved" && (
              <form className="resolve-form" onSubmit={resolveIncident}>
                <label className="field-label" htmlFor="resolution">Developer-confirmed resolution <span className="required-label">Required</span></label>
                <textarea id="resolution" className="text-input context-input" value={resolution} onChange={(event) => setResolution(event.target.value)} placeholder="Describe the verified fix…" required />
                <div className="form-actions"><button type="button" className="button button-subtle" onClick={() => setShowResolve(false)} disabled={actionLoading}>Cancel</button><button type="submit" className="button button-primary" disabled={actionLoading || !resolution.trim()}>{actionLoading ? <LoaderCircle size={14} className="spin" /> : <Send size={14} />} Mark resolved</button></div>
              </form>
            )}
            {selected.status === "Resolved" && selected.memory_sync_status === "failed" && <div className="sync-failed"><AlertCircle size={16} /><span>Resolution is saved; Hindsight synchronization failed.</span><button className="button button-subtle" onClick={retrySync} disabled={actionLoading}>{actionLoading ? <LoaderCircle size={14} className="spin" /> : <ClipboardList size={14} />} Retry sync</button></div>}
            {!showResolve && selected.status !== "Resolved" && <button className="button button-primary resolve-action" onClick={() => { setShowResolve(true); setFeedback(null); }}><CheckCircle2 size={16} /> Mark as resolved</button>}
          </div>}
        </Panel>
      )}
    </>
  );
}
