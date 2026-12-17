import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { incidentApi } from "../services/api.js";
import SystemStatus from "./SystemStatus.jsx";

describe("System status page", () => {
  it("does not call providers on render and shows explicit check loading and success states", async () => {
    let finishCheck;
    vi.spyOn(incidentApi, "testGroq").mockImplementation(() => new Promise((resolve) => { finishCheck = resolve; }));
    const { container } = render(<SystemStatus />);

    expect(incidentApi.testGroq).not.toHaveBeenCalled();
    expect(container.querySelectorAll(".service-state.service-not-checked")).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "Test Groq" }));
    await waitFor(() => expect(container.querySelectorAll(".service-state.service-checking")).toHaveLength(1));
    finishCheck({ model: "configured-model", message: "ok" });

    await waitFor(() => expect(container.querySelectorAll(".service-state.service-available")).toHaveLength(1));
    expect(screen.getByText("Connection test completed successfully.")).toBeTruthy();
    expect(screen.queryByText("configured-model")).toBeNull();
  });

  it("shows a safe unavailable state after a failed manual service check", async () => {
    vi.spyOn(incidentApi, "health").mockRejectedValue(new Error("Could not reach the IncidentIQ backend. Confirm it is running and accessible."));
    const { container } = render(<SystemStatus />);

    fireEvent.click(container.querySelector(".service-row button"));
    await waitFor(() => expect(container.querySelectorAll(".service-state.service-unavailable")).toHaveLength(1));
    expect(screen.getByText(/Could not reach the IncidentIQ backend/)).toBeTruthy();
  });
});
