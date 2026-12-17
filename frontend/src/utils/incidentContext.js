const SIMULATION_MARKER = /\b(?:simulated|simulation|demo)\b/i;

export function isSimulatedIncident(incident) {
  if (!incident) return false;
  return [
    incident.incident_title,
    incident.application_name,
    incident.error_summary,
    incident.error_logs,
    incident.additional_context,
    incident.confirmed_resolution,
  ].some((value) => typeof value === "string" && SIMULATION_MARKER.test(value));
}
