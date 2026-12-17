import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import Memory from "./Memory.jsx";

describe("AI memory page", () => {
  it("labels simulated confirmed records in synchronization and recalled-memory context", () => {
    const confirmedIncident = {
      incident_id: "simulated-1",
      incident_title: "Application fails to start",
      application_name: "Inventory API",
      status: "Resolved",
      confirmed_resolution: "Simulated test resolution: installed the missing package.",
      resolved_at: "2026-12-17T10:00:00Z",
      memory_sync_status: "synced",
      related_past_incidents: [],
    };
    const memoryAssistedIncident = {
      incident_id: "analysis-1",
      incident_title: "Dependency import error",
      application_name: "Inventory API",
      status: "Open",
      memory_used: true,
      related_past_incidents: [{
        memory_id: "memory-1",
        incident_id: confirmedIncident.incident_id,
        text: "The application restarted after installing the missing package.",
      }],
    };

    render(<Memory incidents={[confirmedIncident, memoryAssistedIncident]} loading={false} error="" onUpdate={() => {}} onRefresh={async () => []} />);

    expect(screen.getAllByText("SIMULATED DATA").length).toBeGreaterThan(0);
    expect(screen.getByText("SIMULATED SOURCE")).toBeTruthy();
    expect(screen.getAllByText(confirmedIncident.confirmed_resolution)).toHaveLength(2);
  });
});
