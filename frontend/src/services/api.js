const configuredBaseUrl = import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000";
export const API_BASE_URL = configuredBaseUrl.replace(/\/+$/, "");

export const apiEndpoints = {
  health: `${API_BASE_URL}/health`,
  analyze: `${API_BASE_URL}/incidents/analyze`,
  incidents: `${API_BASE_URL}/incidents`,
  incident: (incidentId) => `${API_BASE_URL}/incidents/${encodeURIComponent(incidentId)}`,
  resolve: (incidentId) => `${API_BASE_URL}/incidents/${encodeURIComponent(incidentId)}/resolve`,
  syncMemory: (incidentId) => `${API_BASE_URL}/incidents/${encodeURIComponent(incidentId)}/sync-memory`,
  groqTest: `${API_BASE_URL}/ai/test`,
  memoryTest: `${API_BASE_URL}/memory/test`,
};

export class ApiError extends Error {
  constructor(message, status = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

function errorMessage(status, payload) {
  if (status === 422 && Array.isArray(payload?.detail)) {
    const messages = payload.detail
      .map((item) => typeof item?.msg === "string" ? item.msg.replace(/^Value error,\s*/i, "") : "")
      .filter(Boolean);
    return messages.length ? `Please check the submitted information: ${messages.join(" ")}` : "The submitted information is invalid.";
  }
  if (status === 404) return "The requested incident was not found.";
  if (status === 409) return "This incident is not eligible for memory synchronization.";
  if (status === 401) return "The AI provider rejected the backend request. Check server configuration.";
  if (status === 429) return "The AI provider rate limit was reached. Please try again later.";
  if (status === 502) return "The AI service returned an invalid response. Please try again.";
  if (status === 503) return "A required service is unavailable. Check System Status and retry.";
  return `The backend request failed (HTTP ${status}).`;
}

async function request(url, { method = "GET", body, timeout = 15000 } = {}) {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), timeout);
  try {
    let response;
    try {
      response = await fetch(url, {
        method,
        signal: controller.signal,
        headers: body === undefined ? undefined : { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (error) {
      if (error?.name === "AbortError") {
        throw new ApiError("The request timed out. Please try again.");
      }
      if (error instanceof TypeError) {
        throw new ApiError("Could not reach the IncidentIQ backend. Confirm it is running and accessible.");
      }
      throw new ApiError("The request could not be completed. Please try again.");
    }

    let payload = null;
    try {
      payload = await response.json();
    } catch {
      if (response.ok) {
        throw new ApiError("The backend returned an unreadable response.", response.status);
      }
    }
    if (!response.ok) {
      throw new ApiError(errorMessage(response.status, payload), response.status);
    }
    return payload;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export const incidentApi = {
  analyze: (incident) => request(apiEndpoints.analyze, { method: "POST", body: incident, timeout: 120000 }),
  list: () => request(apiEndpoints.incidents),
  get: (incidentId) => request(apiEndpoints.incident(incidentId)),
  resolve: (incidentId, confirmedResolution) => request(apiEndpoints.resolve(incidentId), {
    method: "PATCH",
    body: { confirmed_resolution: confirmedResolution },
    timeout: 30000,
  }),
  syncMemory: (incidentId) => request(apiEndpoints.syncMemory(incidentId), { method: "POST", timeout: 30000 }),
  health: () => request(apiEndpoints.health),
  testGroq: () => request(apiEndpoints.groqTest, { method: "POST", timeout: 45000 }),
  testMemory: () => request(apiEndpoints.memoryTest, { method: "POST", timeout: 20000 }),
};
