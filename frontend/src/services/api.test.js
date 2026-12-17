import { afterEach, describe, expect, it, vi } from "vitest";
import { API_BASE_URL, ApiError, incidentApi } from "./api.js";

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("central incident API service", () => {
  it("uses the local backend default and the documented methods and request schemas", async () => {
    expect(API_BASE_URL).toBe("http://127.0.0.1:8000");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ incident_id: "inc-1" }))
      .mockResolvedValueOnce(jsonResponse([{ incident_id: "inc-1" }]))
      .mockResolvedValueOnce(jsonResponse({ incident_id: "inc/2" }))
      .mockResolvedValueOnce(jsonResponse({ incident_id: "inc-1", status: "Resolved" }))
      .mockResolvedValueOnce(jsonResponse({ incident_id: "inc-1", memory_sync_status: "synced" }))
      .mockResolvedValueOnce(jsonResponse({ status: "healthy" }))
      .mockResolvedValueOnce(jsonResponse({ message: "ok" }))
      .mockResolvedValueOnce(jsonResponse({ status: "connected" }));
    vi.stubGlobal("fetch", fetchMock);

    await incidentApi.analyze({ error_logs: "timeout", application_name: null, additional_context: null });
    await incidentApi.list();
    await incidentApi.get("inc/2");
    await incidentApi.resolve("inc-1", "Restarted service.");
    await incidentApi.syncMemory("inc-1");
    await incidentApi.health();
    await incidentApi.testGroq();
    await incidentApi.testMemory();

    expect(fetchMock.mock.calls.map(([url, options]) => [url, options.method || "GET"])).toEqual([
      [`${API_BASE_URL}/incidents/analyze`, "POST"],
      [`${API_BASE_URL}/incidents`, "GET"],
      [`${API_BASE_URL}/incidents/inc%2F2`, "GET"],
      [`${API_BASE_URL}/incidents/inc-1/resolve`, "PATCH"],
      [`${API_BASE_URL}/incidents/inc-1/sync-memory`, "POST"],
      [`${API_BASE_URL}/health`, "GET"],
      [`${API_BASE_URL}/ai/test`, "POST"],
      [`${API_BASE_URL}/memory/test`, "POST"],
    ]);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      error_logs: "timeout",
      application_name: null,
      additional_context: null,
    });
    expect(JSON.parse(fetchMock.mock.calls[3][1].body)).toEqual({ confirmed_resolution: "Restarted service." });
  });

  it("turns validation responses into readable messages without exposing submitted values", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({
      detail: [{ loc: ["body", "error_logs"], msg: "Value error, Error logs must not be blank.", input: "sensitive-user-input" }],
    }, 422)));

    await expect(incidentApi.analyze({ error_logs: "sensitive-user-input" }))
      .rejects.toMatchObject({ name: "ApiError", status: 422, message: "Please check the submitted information: Error logs must not be blank." });
  });

  it("preserves long diagnostic logs in the analysis request body", async () => {
    const logs = `Traceback:\n${"x".repeat(120000)}`;
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ incident_id: "inc-long" }));
    vi.stubGlobal("fetch", fetchMock);

    await incidentApi.analyze({ error_logs: logs, application_name: null, additional_context: null });

    expect(JSON.parse(fetchMock.mock.calls[0][1].body).error_logs).toHaveLength(logs.length);
  });

  it("maps network and service failures to safe actionable errors", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("secret transport detail")));
    await expect(incidentApi.list()).rejects.toThrow("Could not reach the IncidentIQ backend.");

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ detail: "private provider configuration" }, 503)));
    const error = await incidentApi.testMemory().catch((requestError) => requestError);
    expect(error).toMatchObject({
      name: "ApiError",
      status: 503,
      message: "A required service is unavailable. Check System Status and retry.",
    });
    expect(error.message).not.toContain("private provider configuration");
  });

  it("reports request timeouts", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn((_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
    })));

    const request = incidentApi.list();
    const assertion = expect(request).rejects.toMatchObject({
      name: "ApiError",
      message: "The request timed out. Please try again.",
    });
    await vi.advanceTimersByTimeAsync(15000);
    await assertion;
  });
});
