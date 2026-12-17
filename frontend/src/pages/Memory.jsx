import { useMemo, useRef, useState } from "react";
import { ArrowDownToLine, ArrowUpFromLine, BrainCircuit, CheckCircle2, CircleHelp, Clock3, LoaderCircle, RotateCw, Sparkles } from "lucide-react";
import { incidentApi } from "../services/api.js";
import { ErrorState, LoadingState, PageHeading, Panel } from "../components/UI.jsx";
import { isSimulatedIncident } from "../utils/incidentContext.js";

function formatDate(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toLocaleString();
}

export default function Memory({ incidents, loading, error, onUpdate, onRefresh }) {
  const [message, setMessage] = useState(null);
  const [actionError, setActionError] = useState("");
  const [syncingId, setSyncingId] = useState("");
  const syncInProgress = useRef(false);
  const memoryIncidents = useMemo(() => incidents.filter((incident) => incident.memory_used), [incidents]);
  const confirmed = incidents.filter((incident) => incident.status === "Resolved" && incident.confirmed_resolution?.trim());
  const relatedMemories = memoryIncidents.flatMap((incident) => (incident.related_past_incidents || []).map((memory) => ({
    ...memory,
    sourceId: incident.incident_id,
    sourceTitle: incident.incident_title,
    sourceApplication: incident.application_name,
  })));
  const syncableIncidents = incidents.filter((incident) => incident.status === "Resolved" && incident.confirmed_resolution?.trim());

  const retry = async (incident) => {
    if (syncInProgress.current) return;
    syncInProgress.current = true;
    setSyncingId(incident.incident_id);
    setMessage(null);
    setActionError("");
    try {
      const updated = await incidentApi.syncMemory(incident.incident_id);
      onUpdate(updated);
      if (updated.memory_sync_status === "synced") {
        setMessage(`${incident.incident_id}: confirmed resolution synchronized successfully.`);
      } else {
        setActionError(updated.memory_sync_error || "Incident remains resolved, but memory synchronization failed.");
      }
      await onRefresh();
    } catch (requestError) {
      const records = await onRefresh();
      const updated = records?.find((record) => record.incident_id === incident.incident_id);
      if (updated) {
        onUpdate(updated);
        if (updated.memory_sync_status === "synced") {
          setActionError("");
          setMessage(`${incident.incident_id}: confirmed resolution synchronization completed.`);
        } else {
          setActionError(requestError.message || "Could not retry memory synchronization.");
        }
      } else {
        setActionError(requestError.message || "Could not retry memory synchronization.");
      }
    } finally {
      syncInProgress.current = false;
      setSyncingId("");
    }
  };

  if (loading && incidents.length === 0) {
    return <><PageHeading eyebrow="LEARNING LOOP" title="AI memory" description="Review incident context recalled by Hindsight and confirmed fixes eligible for retention." /><Panel><LoadingState label="Loading memory details from stored incidents…" /></Panel></>;
  }
  if (error && incidents.length === 0) {
    return <><PageHeading eyebrow="LEARNING LOOP" title="AI memory" description="Review incident context recalled by Hindsight and confirmed fixes eligible for retention." /><Panel><ErrorState message={error} onRetry={() => void onRefresh()} /></Panel></>;
  }

  return (
    <>
      <PageHeading eyebrow="LEARNING LOOP" title="AI memory" description="Review incident context recalled by Hindsight and confirmed fixes eligible for retention." />
      <div className="memory-overview-grid">
        <Panel className="memory-concept-card">
          <div className="concept-icon concept-purple"><ArrowUpFromLine size={19} /></div><div className="eyebrow">AFTER RESOLUTION</div><h2>Retain confirmed fixes</h2>
          <p>When an incident is resolved with a developer-confirmed resolution, the backend sends the sanitized incident and fix to Hindsight for retention.</p>
          <div className="concept-flow"><span>Confirmed fix</span><i /><span>Hindsight retain</span></div>
        </Panel>
        <Panel className="memory-concept-card">
          <div className="concept-icon concept-blue"><ArrowDownToLine size={19} /></div><div className="eyebrow">DURING ANALYSIS</div><h2>Recall related context</h2>
          <p>During incident analysis, Hindsight can return related past incidents. Groq receives those memories as context, separate from its new recommendations.</p>
          <div className="concept-flow"><span>New incident</span><i /><span>Hindsight recall</span></div>
        </Panel>
      </div>
      <div className="metric-grid memory-metrics">
        <div className="metric-card"><div className="metric-top"><span>Memory-assisted incidents</span><div className="metric-icon tone-purple"><BrainCircuit size={18} /></div></div><div className="metric-value">{memoryIncidents.length}</div><div className="metric-note">Stored records with memory_used=true</div></div>
        <div className="metric-card"><div className="metric-top"><span>Confirmed resolutions</span><div className="metric-icon tone-green"><CheckCircle2 size={18} /></div></div><div className="metric-value">{confirmed.length}</div><div className="metric-note">Developer-confirmed in incident history</div></div>
        <div className="metric-card"><div className="metric-top"><span>Recalled contexts</span><div className="metric-icon tone-blue"><BrainCircuit size={18} /></div></div><div className="metric-value">{relatedMemories.length}</div><div className="metric-note">Returned by Hindsight for saved incidents</div></div>
      </div>
      {actionError && <div className="inline-error" role="alert">{actionError}</div>}
      {message && <div className="inline-success" role="status"><CheckCircle2 size={15} />{message}</div>}
      <Panel title="Memory synchronization" subtitle="Status and timestamps are taken from stored incident records">
        {syncableIncidents.length === 0 ? <div className="empty-inline"><CircleHelp size={17} />No developer-confirmed resolutions are available to synchronize.</div> : syncableIncidents.map((incident) => {
          const syncedAt = formatDate(incident.memory_synced_at);
          return (
            <div className="sync-item" key={incident.incident_id}>
              <div className="sync-item-main"><strong>{incident.incident_title}</strong>{isSimulatedIncident(incident) && <span className="simulation-badge">SIMULATED DATA</span>}<span>{incident.incident_id} · Confirmed resolution recorded</span>{syncedAt && <span>Last synchronized {syncedAt}</span>}{incident.memory_sync_error && <span className="sync-error-text">{incident.memory_sync_error}</span>}</div>
              <span className={`sync-state sync-state-${incident.memory_sync_status}`}>{(incident.memory_sync_status || "not_applicable").replaceAll("_", " ")}</span>
              {incident.memory_sync_status === "failed" && <button className="button button-subtle retry-button" onClick={() => void retry(incident)} disabled={Boolean(syncingId)}>{syncingId === incident.incident_id ? <LoaderCircle size={14} className="spin" /> : <RotateCw size={14} />} Retry sync</button>}
            </div>
          );
        })}
      </Panel>
      <Panel title="Previously confirmed resolutions" subtitle="Resolutions recorded by developers; AI recommendations are not included">
        {confirmed.length ? <div className="solution-cards">{confirmed.map((incident) => <article className="confirmed-card" key={incident.incident_id}><div className="confirmed-card-heading"><span className="history-tag">{incident.incident_id}</span><strong>{incident.application_name || "Application not specified"}</strong>{isSimulatedIncident(incident) && <span className="simulation-badge">SIMULATED DATA</span>}</div><p>{incident.confirmed_resolution}</p><small><CheckCircle2 size={13} />Developer-confirmed · {formatDate(incident.resolved_at) || "Resolution date not recorded"}</small></article>)}</div> : <div className="empty-inline"><CircleHelp size={17} />No confirmed resolutions are recorded.</div>}
      </Panel>
      <Panel title="Related past incidents" subtitle="Memories returned by Hindsight during stored incident analysis">
        <div className="related-memory-list">
          {relatedMemories.map((memory, index) => {
            const confirmedRecord = incidents.find((incident) => incident.incident_id === memory.incident_id && incident.status === "Resolved" && incident.confirmed_resolution?.trim());
            const simulated = isSimulatedIncident(confirmedRecord);
            return (
              <article className="related-memory-item" key={`${memory.memory_id}-${memory.sourceId}-${index}`}>
                <div className="related-memory-icon"><BrainCircuit size={16} /></div>
                <div><div className="related-memory-heading"><strong>{confirmedRecord?.incident_title || `Incident ${memory.incident_id}`}</strong>{simulated && <span className="simulation-badge">SIMULATED SOURCE</span>}<span>Recalled for {memory.sourceTitle} · {memory.sourceApplication || "Application not specified"}</span></div><p>{memory.text}</p>
                  {confirmedRecord && <p className="memory-confirmed-line"><strong>Confirmed resolution in incident history:</strong> {confirmedRecord.confirmed_resolution}</p>}
                </div>
                <span className="memory-source-chip">RECALLED</span>
              </article>
            );
          })}
          {relatedMemories.length === 0 && <div className="empty-inline"><CircleHelp size={17} />No related Hindsight memories are recorded for these incidents.</div>}
        </div>
      </Panel>
      {incidents.filter((incident) => incident.memory_error).length > 0 && (
        <Panel title="Memory retrieval notices" subtitle="Safe service messages stored with incident records">
          {incidents.filter((incident) => incident.memory_error).map((incident) => <div className="memory-error-row" key={incident.incident_id}><AlertCircleIcon /> <div><strong>{incident.incident_title}</strong><p>{incident.memory_error}</p></div></div>)}
        </Panel>
      )}
    </>
  );
}

function AlertCircleIcon() {
  return <span className="memory-error-icon"><CircleHelp size={15} /></span>;
}
