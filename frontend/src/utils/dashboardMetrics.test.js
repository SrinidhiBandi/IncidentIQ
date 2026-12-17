import { describe, expect, it } from "vitest";
import { getDashboardMetrics } from "./dashboardMetrics.js";

describe("dashboard metrics", () => {
  it("derives totals, severity distribution, and activity only from incident timestamps", () => {
    const now = new Date(2026, 11, 17, 12);
    const incidents = [
      { severity: "High", status: "Open", memory_used: true, created_at: "2026-12-17T08:00:00Z", resolved_at: null },
      { severity: "Low", status: "Resolved", memory_used: false, created_at: "2026-12-16T08:00:00Z", resolved_at: "2026-12-17T09:00:00Z" },
      { severity: "Unmapped", status: "Resolved", memory_used: true, created_at: "not-a-date", resolved_at: "not-a-date" },
    ];

    const metrics = getDashboardMetrics(incidents, now);

    expect(metrics).toMatchObject({ total: 3, open: 1, resolved: 2, memoryAssisted: 2, severityTotal: 3, hasResolutionTimestamps: true });
    expect(metrics.severity.map(({ severity, incidents: count }) => [severity, count])).toEqual([
      ["High", 1],
      ["Low", 1],
      ["Unknown", 1],
    ]);
    expect(metrics.activity.find((day) => day.date === "2026-12-17")).toMatchObject({ opened: 1, resolved: 1 });
    expect(metrics.activity.find((day) => day.date === "2026-12-16")).toMatchObject({ opened: 1, resolved: 0 });
  });

  it("reports missing resolution timestamps instead of inventing resolved activity", () => {
    const metrics = getDashboardMetrics([
      { severity: "Critical", status: "Resolved", memory_used: false, created_at: "2026-12-17T08:00:00Z", resolved_at: null },
    ], new Date(2026, 11, 17, 12));

    expect(metrics.hasResolutionTimestamps).toBe(false);
    expect(metrics.activity.every((day) => day.resolved === 0)).toBe(true);
  });
});
