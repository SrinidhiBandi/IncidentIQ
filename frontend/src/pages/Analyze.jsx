import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertCircle, ArrowRight, BrainCircuit, Check, Clock3, LoaderCircle, Sparkles } from "lucide-react";
import { incidentApi } from "../services/api.js";
import { PageHeading, Panel, SeverityBadge } from "../components/UI.jsx";
import { isSimulatedIncident } from "../utils/incidentContext.js";

function memoryStatusText(status) {
  if (status === "available") return "Hindsight recall available";
  if (status === "not_configured") return "Hindsight is not configured";
  if (status === "unavailable") return "Hindsight is unavailable";
  return "Memory status was not checked";
}

export default function Analyze({ incidents, onSaved, onRefresh }) {
  const [form, setForm] = useState({ application_name: "", error_logs: "", additional_context: "" });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const submitting = useRef(false);
  const navigate = useNavigate();

  const submit = async (event) => {
    event.preventDefault();
    if (submitting.current) return;
    if (!form.error_logs.trim()) {
      setError("Error logs are required.");
      return;
    }
    setError("");
    setResult(null);
    submitting.current = true;
    setLoading(true);
    try {
      const record = await incidentApi.analyze({
        application_name: form.application_name.trim() || null,
        error_logs: form.error_logs,
        additional_context: form.additional_context.trim() || null,
      });
      setResult(record);
      onSaved(record);
      void onRefresh();
    } catch (requestError) {
      if (requestError.status === null) {
        setError(`${requestError.message} The analysis may have been saved; check Incident History before submitting it again.`);
        void onRefresh();
      } else {
        setError(requestError.message || "Incident analysis failed.");
      }
    } finally {
      submitting.current = false;
      setLoading(false);
    }
  };

  const update = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));

  return (
    <>
      <PageHeading eyebrow="INVESTIGATION" title="Analyze incident" description="Analyze an error signal with AI and relevant incident memory." />
      <form className="analyze-grid" onSubmit={submit}>
        <div className="analyze-form-column">
          <Panel title="Incident details" subtitle="Provide the information available to your response team.">
            <div className="form-content">
              <label className="field-label" htmlFor="application">Application name <span>Optional</span></label>
              <input id="application" className="text-input" value={form.application_name} onChange={update("application_name")} placeholder="e.g. Payments API" />
              <label className="field-label field-label-spaced" htmlFor="logs">Error logs <span className="required-label">Required</span></label>
              <textarea id="logs" className="text-input log-input" value={form.error_logs} onChange={update("error_logs")} placeholder={"Paste relevant error logs here…\n\nExample: upstream request timed out after 30000ms"} required />
              <div className="field-hint">Sensitive values are redacted by the backend before storage and AI analysis.</div>
              <label className="field-label field-label-spaced" htmlFor="context">Additional context <span>Optional</span></label>
              <textarea id="context" className="text-input context-input" value={form.additional_context} onChange={update("additional_context")} placeholder="Recent changes, user impact, or troubleshooting already attempted…" />
              {error && <div className="inline-error" role="alert"><AlertCircle size={16} />{error}</div>}
              <button type="submit" className="button button-primary analyze-submit" disabled={loading}>
                {loading ? <><LoaderCircle size={16} className="spin" /> Analyzing incident…</> : <><Sparkles size={16} /> Analyze incident <ArrowRight size={15} /></>}
              </button>
            </div>
          </Panel>
          <div className="privacy-note"><AlertCircle size={15} /><span>Analysis runs only after you submit. Recommendations are guidance and are never executed automatically.</span></div>
        </div>
        <div className="analyze-result-column">
          {loading && <Panel className="loading-panel"><div className="analysis-loading"><LoaderCircle className="spin loading-icon" size={28} /><strong>Analyzing incident</strong><span>Waiting for Groq analysis and Hindsight recall…</span></div></Panel>}
          {!loading && !result && <Panel className="result-placeholder"><div className="placeholder-icon"><BrainCircuit size={22} /></div><h2>Analysis will appear here</h2><p>Submit incident details to see the AI summary, recommendations, and any recalled memory.</p><div className="placeholder-steps"><span><i>1</i>Review error signal</span><span><i>2</i>Explore likely causes</span><span><i>3</i>Review related history</span></div></Panel>}
          {!loading && result && <AnalysisResult result={result} incidents={incidents} onOpenHistory={() => navigate("/history")} />}
        </div>
      </form>
    </>
  );
}

function AnalysisResult({ result, incidents, onOpenHistory }) {
  const memories = result.related_past_incidents || [];
  return (
    <div className="result-stack">
      <div className="saved-record-label"><Check size={13} />SAVED INCIDENT · {result.incident_id}</div>
      <Panel className="result-main">
        <div className="result-title-row"><div><div className="eyebrow">GROQ INCIDENT ANALYSIS</div><h2>{result.incident_title}</h2></div><SeverityBadge severity={result.severity} /></div>
        <p className="result-summary">{result.error_summary}</p>
        <div className="result-divider" />
        <div className="result-subheading"><AlertCircle size={16} /><strong>Possible root cause</strong><span className="confidence">Confidence: {result.root_cause_confidence}</span></div>
        <p className="result-body">{result.possible_root_cause}</p>
        <div className="result-subheading solutions-heading"><Check size={16} /><strong>AI-generated recommendations</strong></div>
        <p className="recommendation-disclaimer">Recommendations are not verified fixes. Review before acting; IncidentIQ never executes commands automatically.</p>
        <ul className="solution-list">{result.recommended_solutions.map((solution, index) => <li key={`${index}-${solution}`}><span><Check size={13} /></span>{solution}</li>)}</ul>
        <div className="result-subheading solutions-heading"><Clock3 size={16} /><strong>Prevention tips</strong></div>
        <ul className="prevention-list">{result.prevention_tips.map((tip, index) => <li key={`${index}-${tip}`}>{tip}</li>)}</ul>
      </Panel>
      <Panel className="memory-insight-panel">
        <div className="memory-title-row">
          <div className="memory-heading-icon"><BrainCircuit size={17} /></div>
          <div><h2>Hindsight memory insights</h2><p>{memoryStatusText(result.memory_status)}</p></div>
          {result.memory_used && <span className="memory-used-badge"><span className="dot dot-green" />Memory assisted</span>}
        </div>
        {result.memory_status === "unavailable" || result.memory_status === "not_configured" ? (
          <div className="memory-unavailable" role="status"><AlertCircle size={16} /><div><strong>Memory retrieval unavailable</strong><p>{result.memory_error || "Hindsight could not provide related incident memories. The Groq analysis above was still saved successfully."}</p></div></div>
        ) : memories.length ? (
          <>
            <div className="related-label">RELATED INCIDENTS RECALLED FROM HINDSIGHT</div>
            {memories.map((memory) => {
              const stored = incidents.find((incident) => incident.incident_id === memory.incident_id);
              const confirmed = stored?.status === "Resolved" && stored.confirmed_resolution?.trim();
              const simulated = isSimulatedIncident(stored);
              return (
                <div className="memory-result" key={`${memory.memory_id}-${memory.incident_id}`}>
                  <div className="memory-result-top"><span>{stored?.incident_title || `Incident ${memory.incident_id}`}</span><span className="memory-result-badges">{simulated && <span className="simulation-badge">SIMULATED SOURCE</span>}<span className="memory-type">{memory.memory_type || "RECALLED MEMORY"}</span></span></div>
                  <p>{memory.text}</p>
                  {confirmed && <div className="recalled-confirmed"><Check size={13} /><span><strong>Previously confirmed resolution</strong>{stored.confirmed_resolution}</span></div>}
                </div>
              );
            })}
          </>
        ) : (
          <div className="memory-empty"><BrainCircuit size={16} /><span>{result.memory_status === "available" ? "No relevant past incidents were recalled for this analysis." : "This analysis did not include related past incident memories."}</span></div>
        )}
        {result.memory_error && result.memory_status === "available" && <div className="memory-note">{result.memory_error}</div>}
        <button type="button" className="button button-subtle memory-history-link" onClick={onOpenHistory}>Explore incident history <ArrowRight size={14} /></button>
      </Panel>
    </div>
  );
}
