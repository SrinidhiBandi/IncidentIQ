import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { incidentApi } from "../services/api.js";
import Analyze from "./Analyze.jsx";

const incidentRecord = {
  incident_id: "inc-1",
  incident_title: "Database timeout",
  error_summary: "Database calls timed out.",
  severity: "High",
  possible_root_cause: "Connection saturation.",
  root_cause_confidence: "Medium",
  recommended_solutions: ["Check connection usage."],
  prevention_tips: ["Monitor pool saturation."],
  memory_used: false,
  related_past_incidents: [],
  memory_status: "available",
  memory_error: null,
};

function renderAnalyze() {
  const onSaved = vi.fn();
  const onRefresh = vi.fn();
  const { container } = render(
    <MemoryRouter>
      <Analyze incidents={[]} onSaved={onSaved} onRefresh={onRefresh} />
    </MemoryRouter>,
  );
  return { onSaved, onRefresh, container };
}

describe("Analyze incident page", () => {
  it("shows loading state, prevents a duplicate submit, and renders the real response", async () => {
    let finishRequest;
    vi.spyOn(incidentApi, "analyze").mockImplementation(() => new Promise((resolve) => { finishRequest = resolve; }));
    const { onSaved, container } = renderAnalyze();
    fireEvent.change(screen.getByLabelText(/Error logs/), { target: { value: "Database connection timed out" } });
    fireEvent.click(screen.getByRole("button", { name: "Analyze incident", exact: true }));

    expect(await screen.findByText("Analyzing incident")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Analyzing incident/ }).disabled).toBe(true);
    expect(incidentApi.analyze).toHaveBeenCalledTimes(1);
    fireEvent.submit(container.querySelector("form"));
    expect(incidentApi.analyze).toHaveBeenCalledTimes(1);
    finishRequest(incidentRecord);

    expect(await screen.findByRole("heading", { name: "Database timeout" })).toBeTruthy();
    expect(screen.getByText("No relevant past incidents were recalled for this analysis.")).toBeTruthy();
    expect(screen.getByText("Recommendations are not verified fixes. Review before acting; IncidentIQ never executes commands automatically.")).toBeTruthy();
    expect(onSaved).toHaveBeenCalledWith(incidentRecord);
  });

  it("rejects empty and whitespace-only logs without calling the API", () => {
    const analyze = vi.spyOn(incidentApi, "analyze");
    const { container } = renderAnalyze();
    fireEvent.submit(container.querySelector("form"));
    expect(screen.getByRole("alert").textContent).toContain("Error logs are required.");
    fireEvent.change(screen.getByLabelText(/Error logs/), { target: { value: "   \n\t  " } });
    fireEvent.submit(container.querySelector("form"));
    expect(screen.getByRole("alert").textContent).toContain("Error logs are required.");
    expect(analyze).not.toHaveBeenCalled();
  });

  it("shows API failures and makes the form available for retry", async () => {
    vi.spyOn(incidentApi, "analyze").mockRejectedValue(new Error("Groq is unavailable."));
    renderAnalyze();
    fireEvent.change(screen.getByLabelText(/Error logs/), { target: { value: "Database connection timed out" } });
    fireEvent.click(document.querySelector(".analyze-submit"));

    expect((await screen.findByRole("alert")).textContent).toContain("Groq is unavailable.");
    await waitFor(() => expect(document.querySelector(".analyze-submit").disabled).toBe(false));
  });
});
