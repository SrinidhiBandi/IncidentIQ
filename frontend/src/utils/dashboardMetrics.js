const severityColors = {
  Critical: "#f87171",
  High: "#fb923c",
  Medium: "#facc15",
  Low: "#34d399",
  Unknown: "#8b90a4",
};

function dayKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function validDate(value) {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function getDashboardMetrics(incidents, now = new Date()) {
  const severityCounts = new Map(
    Object.keys(severityColors).map((severity) => [severity, 0]),
  );
  for (const incident of incidents) {
    const severity = severityCounts.has(incident.severity) ? incident.severity : "Unknown";
    severityCounts.set(severity, severityCounts.get(severity) + 1);
  }

  const severity = [...severityCounts]
    .map(([name, count]) => ({ severity: name, incidents: count, color: severityColors[name] }))
    .filter((item) => item.incidents > 0);

  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index);
    return {
      date: dayKey(date),
      day: date.toLocaleDateString(undefined, { weekday: "short", day: "numeric" }),
      opened: 0,
      resolved: 0,
    };
  });
  const activityByDate = new Map(days.map((day) => [day.date, day]));

  for (const incident of incidents) {
    const createdAt = validDate(incident.created_at);
    const createdDay = createdAt && activityByDate.get(dayKey(createdAt));
    if (createdDay) createdDay.opened += 1;

    const resolvedAt = validDate(incident.resolved_at);
    const resolvedDay = resolvedAt && activityByDate.get(dayKey(resolvedAt));
    if (resolvedDay) resolvedDay.resolved += 1;
  }

  return {
    total: incidents.length,
    open: incidents.filter((incident) => incident.status === "Open").length,
    resolved: incidents.filter((incident) => incident.status === "Resolved").length,
    memoryAssisted: incidents.filter((incident) => incident.memory_used).length,
    severity,
    severityTotal: severity.reduce((total, item) => total + item.incidents, 0),
    activity: days,
    hasResolutionTimestamps: incidents.some((incident) => validDate(incident.resolved_at)),
  };
}
