import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { incidentApi } from "../services/api.js";
import History from "./History.jsx";

const openIncident = {
  incident_id: "inc-1",
  incident_title: "Database timeout",
  error_summary: "Database calls timed out.",
  application_name: "Billing API",
  severity: "High",
  status: "Open",
  created_at: "2026-12-17T10:00:00Z",
  resolved_at: null,
  possible_root_cause: "Connection saturation.",
  root_cause_confidence: "Medium",
  recommended_solutions: ["Check connection usage."],
  prevention_tips: ["Monitor pool saturation."],
  error_logs: "Connection timed out.",
  additional_context: null,
  confirmed_resolution: null,
  memory_used: false,
  related_past_incidents: [],
  memory_sync_status: "not_applicable",
};

function renderHistory() {
  const onUpdate = vi.fn();
  const onRefresh = vi.fn().mockResolvedValue([openIncident]);
  render(
    <MemoryRouter>
      <History incidents={[openIncident]} loading={false} error="" onUpdate={onUpdate} onRefresh={onRefresh} />
    </MemoryRouter>,
  );
  return { onUpdate, onRefresh };
}

describe("Incident history resolution", () => {
  it("renders stored logs as text rather than interpreting embedded markup", async () => {
    const unsafeMarkup = '<img src=x onerror="alert(1)">';
    const { container } = render(
      <MemoryRouter>
        <History
          incidents={[openIncident]}
          loading={false}
          error=""
          onUpdate={vi.fn()}
          onRefresh={vi.fn().mockResolvedValue([openIncident])}
        />
      </MemoryRouter>,
    );
    vi.spyOn(incidentApi, "get").mockResolvedValue({ ...openIncident, error_logs: unsafeMarkup });

    fireEvent.click(screen.getByRole("button", { name: "View details for Database timeout" }));

    expect(await screen.findByText(unsafeMarkup)).toBeTruthy();
    expect(container.querySelector("img")).toBeNull();
  });

  it("keeps details accessible and prevents whitespace-only confirmed resolutions", async () => {
    vi.spyOn(incidentApi, "get").mockResolvedValue(openIncident);
    const resolve = vi.spyOn(incidentApi, "resolve");
    renderHistory();

    fireEvent.click(screen.getByRole("button", { name: "View details for Database timeout" }));
    expect(await screen.findByText("Connection timed out.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Mark as resolved" }));
    fireEvent.change(screen.getByLabelText(/Developer-confirmed resolution/), { target: { value: "   " } });

    expect(screen.getByRole("button", { name: "Mark resolved" }).disabled).toBe(true);
    expect(resolve).not.toHaveBeenCalled();
  });

  it("keeps resolution success distinct from a failed Hindsight sync and retries sync separately", async () => {
    const resolvedWithSyncFailure = {
      ...openIncident,
      status: "Resolved",
      confirmed_resolution: "Rolled back the deployment.",
      resolved_at: "2026-12-17T10:30:00Z",
      memory_sync_status: "failed",
      memory_sync_error: "Hindsight connection failed or timed out.",
    };
    vi.spyOn(incidentApi, "get").mockResolvedValue(openIncident);
    const resolve = vi.spyOn(incidentApi, "resolve").mockResolvedValue(resolvedWithSyncFailure);
    const syncMemory = vi.spyOn(incidentApi, "syncMemory").mockResolvedValue({
      ...resolvedWithSyncFailure,
      memory_sync_status: "synced",
      memory_sync_error: null,
      memory_synced_at: "2026-12-17T10:35:00Z",
    });
    const { onUpdate, onRefresh } = renderHistory();

    fireEvent.click(screen.getByRole("button", { name: "View details for Database timeout" }));
    expect(await screen.findByRole("heading", { name: "Incident details" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Mark as resolved" }));
    fireEvent.change(screen.getByLabelText(/Developer-confirmed resolution/), { target: { value: "  Rolled back the deployment.  " } });
    fireEvent.click(screen.getByRole("button", { name: "Mark resolved" }));

    expect(await screen.findByText(/Incident resolved\. Hindsight synchronization failed/)).toBeTruthy();
    expect(resolve).toHaveBeenCalledWith("inc-1", "Rolled back the deployment.");
    expect(screen.getByText("failed", { selector: ".sync-summary span" })).toBeTruthy();
    expect(screen.getByText("Resolution is saved; Hindsight synchronization failed.")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Retry sync" }));
    await waitFor(() => expect(syncMemory).toHaveBeenCalledWith("inc-1"));
    expect(await screen.findByText("Confirmed resolution synchronized to Hindsight.")).toBeTruthy();
    expect(onUpdate).toHaveBeenCalledWith(expect.objectContaining({ status: "Resolved", memory_sync_status: "synced" }));
    expect(onRefresh).toHaveBeenCalled();
  });
});
