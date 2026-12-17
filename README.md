# IncidentIQ

IncidentIQ is an AI-assisted incident response workspace. It combines Groq-powered analysis with a SQLite incident history and Hindsight persistent memory so responders can review relevant past incidents and developer-confirmed fixes.

## Problem

Incident responders often start with fragmented logs and limited context. Similar failures can recur, while useful investigation details and confirmed fixes are difficult to find during the next incident.

## Proposed solution

IncidentIQ accepts application logs and optional context, asks Groq for a structured incident analysis, and asks Hindsight for related retained incident knowledge. The API stores each analysis in SQLite. Developers can record a confirmed resolution; the backend then attempts to retain that confirmed incident in Hindsight for future recall.

AI-generated recommendations are suggestions, not verified fixes. IncidentIQ does not execute recommended commands. Hindsight supplies persistent context; it does not retrain the Groq model.

## Features

- Dashboard totals and severity distribution computed from backend incident records.
- Seven-day activity chart based on recorded creation and resolution timestamps.
- Incident analysis with title, summary, severity, possible cause, confidence, recommendations, and prevention tips.
- Hindsight recall details and memory availability/error status alongside analysis.
- Searchable incident history, severity/status filters, and incident details.
- Developer-confirmed resolution form with distinct resolution and memory-sync states.
- Retry for failed Hindsight synchronization.
- Manually triggered backend, Groq, and Hindsight connectivity checks.
- Responsive dark dashboard and keyboard-accessible incident detail actions.

The application does not seed demo incidents. Visible incident records and memory information come from the backend. Automated frontend tests use mocked responses that are not shown in the application.
If stored incident or resolution text explicitly identifies a simulation/demo, the interface labels that record and related memory; it does not guess whether unmarked records are simulated.

## Technology

- Python, FastAPI, Pydantic, SQLite
- Groq API for structured incident analysis
- Hindsight for persistent memory retain and semantic recall
- React, JavaScript/JSX, Vite, Tailwind CSS, React Router
- Lucide React icons, Recharts, Vitest, Testing Library

## Architecture

```mermaid
flowchart LR
    Browser["React dashboard<br/>Vite"] -->|"HTTP / JSON<br/>restricted local CORS"| API["FastAPI"]
    API -->|"incident records"| DB[("SQLite")]
    API -->|"analysis request<br/>manual connection test"| Groq["Groq"]
    API -->|"Recall during analysis<br/>Retain confirmed resolution"| Hindsight["Hindsight"]
    Hindsight -->|"related past incidents"| API
    API -->|"analysis, history,<br/>resolution and sync status"| Browser
```

### Incident analysis workflow

1. A responder submits error logs and optional application/context fields from the Analyze page.
2. The backend validates and sanitizes the input, then requests relevant past incidents from Hindsight.
3. If recall is unavailable, the backend records the memory status/error and continues with Groq analysis.
4. Groq receives the sanitized incident and recalled memories as untrusted context and returns structured analysis.
5. The backend stores the incident and its analysis in SQLite and returns the saved record.
6. The frontend distinguishes new AI recommendations from recalled memory and any separately stored developer-confirmed resolution.

### Hindsight Retain and Recall

- **Recall:** during analysis, Hindsight is queried with the current incident context. Matching past incidents are attached to the saved incident response; the backend currently limits accepted recall results to five.
- **Retain:** only after a developer records a confirmed resolution does the backend submit the sanitized resolved incident and confirmed fix to Hindsight.
- A Hindsight failure does not undo a successful incident resolution. The saved record reports the sync state and exposes a retry action.
- Retained memory is context for later analysis; it does not update model weights or guarantee that a suggested fix is correct.

## Project structure

```text
IncidentIQ/
├── backend/
│   ├── app/
│   │   ├── db/                 # SQLite setup and incident persistence
│   │   ├── schemas/            # Pydantic request/response models
│   │   ├── services/           # Groq, Hindsight, and log sanitization
│   │   └── main.py             # FastAPI routes and local CORS
│   ├── tests/                  # Backend API, persistence, and memory tests
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── components/         # Shared navigation and UI
│   │   ├── pages/              # Dashboard, Analyze, History, Memory, Status
│   │   ├── services/           # Centralized API client
│   │   └── utils/              # Dashboard metric calculations
│   ├── package.json
│   └── package-lock.json
├── .env.example
├── .gitignore
└── README.md
```

The local SQLite database is created at `backend\incidents.db` by default. It is local runtime data and is excluded from source control.

## Prerequisites

- Windows 10/11 and Windows CMD
- Python 3.10 or later
- Node.js and npm (the project has been validated with Node.js 24 and npm 11)
- Groq API credentials for analysis and the optional Groq connectivity test
- Hindsight API credentials and a memory bank for persistent recall/retention

## Environment configuration

The backend reads environment settings from the root `.env` file. If it does not exist, copy `.env.example` to `.env` and replace placeholders locally. Do not overwrite an existing `.env`, commit credentials, or add secret values to frontend files.

Backend variables:

```dotenv
GROQ_API_KEY=replace_with_your_Groq_API_key
GROQ_MODEL=openai/gpt-oss-120b
HINDSIGHT_API_KEY=replace_with_your_Hindsight_API_key
HINDSIGHT_BASE_URL=https://api.hindsight.ai
HINDSIGHT_BANK_ID=replace_with_your_Hindsight_bank_id
```

`GROQ_MODEL` uses the backend default if omitted. `INCIDENTIQ_DATABASE_PATH` can optionally point to a different local SQLite file for isolated development/testing.

The frontend does not need provider credentials. Its API URL defaults to `http://127.0.0.1:8000`; optionally set `VITE_API_BASE_URL` in the frontend environment or in the CMD session before starting Vite.

## Windows CMD setup and startup

### 1. Prepare backend dependencies

From the project root:

```cmd
cd /d <path-to-IncidentIQ>
py -3 -m venv backend\.venv
backend\.venv\Scripts\activate.bat
python -m pip install -r backend\requirements.txt
```

If `backend\.venv` already exists, activate it rather than recreating it. Configure `.env` as described above.

### 2. Start the backend

In the activated backend CMD window, from the project root:

```cmd
python -m uvicorn backend.app.main:app --reload --host 127.0.0.1 --port 8000
```

Backend health: `http://127.0.0.1:8000/health`  
Interactive API documentation: `http://127.0.0.1:8000/docs`

### 3. Install and start the frontend

Open a second CMD window:

```cmd
cd /d <path-to-IncidentIQ>\frontend
npm ci
npm run dev
```

Open `http://localhost:5173`. To override the backend URL for the current CMD window, run `set VITE_API_BASE_URL=http://127.0.0.1:8000` before `npm run dev`.

The backend allows browser requests only from `http://localhost:5173` and `http://127.0.0.1:5173`, and rejects requests whose immediate client IP is not loopback. This is a local-development restriction, not user authentication; do not expose the API through a network-facing proxy or deployment without adding authentication and authorization.

## API endpoints

All payloads and responses use JSON. `incident_id` is the identifier returned in an `IncidentRecord`.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/health` | Backend health status |
| `POST` | `/ai/test` | Manually test Groq connectivity; sends a provider request |
| `POST` | `/incidents/analyze` | Analyze and save an incident |
| `GET` | `/incidents` | List stored incidents, newest first |
| `GET` | `/incidents/{incident_id}` | Retrieve a stored incident |
| `PATCH` | `/incidents/{incident_id}/resolve` | Save a non-empty developer-confirmed resolution and attempt Hindsight retention |
| `POST` | `/incidents/{incident_id}/sync-memory` | Retry Hindsight retention for an eligible resolved incident |
| `POST` | `/memory/test` | Manually test Hindsight connectivity without retaining a memory |

### Request bodies

`POST /incidents/analyze`:

```json
{
  "application_name": "Payments API",
  "error_logs": "upstream request timed out",
  "additional_context": "Observed after a deployment"
}
```

`error_logs` is required and must not be blank. `application_name` and `additional_context` are optional and may be `null`.

`PATCH /incidents/{incident_id}/resolve`:

```json
{
  "confirmed_resolution": "Developer-verified description of the fix"
}
```

The resolution is required and must not be blank. A resolution can be saved while `memory_sync_status` is `failed`; use the sync endpoint to retry. Analysis responses include `memory_used`, `related_past_incidents`, `memory_status`, and `memory_error`. Incident records additionally include status, confirmed resolution, timestamps, and memory synchronization state.

## Testing and quality checks

From the project root, run backend tests in the existing backend environment:

```cmd
backend\.venv\Scripts\python.exe -m pytest backend\tests -q
```

Frontend checks:

```cmd
cd /d <path-to-IncidentIQ>\frontend
npm run test
npm run build
npm audit
```

Backend tests use temporary SQLite databases and mocked external providers. Frontend tests mock the API; they do not create incidents or contact paid services.

## Demo walkthrough

1. Start the backend and frontend and open the Dashboard. Confirm totals and severity distribution reflect records returned by `/incidents`.
2. Open **System Status** and manually check Backend, Groq, or Hindsight. Groq checks make a provider request; checks are not run automatically.
3. Open **Analyze Incident**, submit a relevant sanitized log sample, and review the saved record, AI recommendations, and any Hindsight memories returned.
4. Open **Incident History** to search/filter and inspect the saved incident. The row action is labeled **Details**.
5. After a developer verifies a fix, record it as the confirmed resolution. Review incident resolution and Hindsight sync status separately; retry sync if it failed.
6. Open **AI Memory** to review actual recalled context, confirmed resolutions, sync timestamps, and safe memory error messages.

Do not treat AI suggestions as confirmed fixes or execute commands merely because they appear in a recommendation.

## Current limitations

- Analysis depends on Groq availability; Hindsight recall can be unavailable or return no relevant memories.
- The dashboard loads the complete incident list; pagination is not currently provided.
- Activity charts use the stored `created_at` and `resolved_at` timestamps. Missing resolution timestamps are not inferred.
- The service checks are manual. The Groq check invokes the provider and may consume API quota.
- The application is local-development only. The API rejects non-loopback clients, but this is not user authentication; add authentication and authorization before any network-facing deployment.

## Future enhancements

- Add authenticated user and role management before any shared or public deployment.
- Add pagination and server-side filtering for larger incident histories.
- Add audit history and configurable incident retention policies.
- Improve observability for background/retry workflows while keeping provider errors sanitized.
- Add deployment-specific configuration and operational health monitoring.
