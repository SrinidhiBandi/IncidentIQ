from contextlib import asynccontextmanager
from ipaddress import ip_address
from typing import AsyncIterator, Awaitable, Callable

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from starlette.responses import JSONResponse, Response

from backend.app.db.database import initialize_database
from backend.app.db.incidents import (
    get_incident,
    get_incidents,
    resolve_incident,
    save_incident,
    update_memory_sync,
)
from backend.app.schemas.incidents import (
    IncidentAnalysisRequest,
    IncidentAnalysisResult,
    IncidentRecord,
    IncidentResolutionRequest,
    IncidentStatus,
    MemorySyncStatus,
)
from backend.app.services import hindsight_service
from backend.app.services.groq_service import (
    analyze_incident,
    test_groq_connection,
)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    initialize_database()
    yield


app = FastAPI(title="IncidentIQ API", lifespan=lifespan)


@app.middleware("http")
async def restrict_to_loopback(
    request: Request,
    call_next: Callable[[Request], Awaitable[Response]],
) -> Response:
    client = request.client
    try:
        is_loopback = client is not None and ip_address(client.host).is_loopback
    except ValueError:
        is_loopback = False
    if not is_loopback:
        return JSONResponse(
            status_code=403,
            content={"detail": "IncidentIQ API is only accessible from this host."},
        )
    return await call_next(request)


app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_credentials=False,
    allow_methods=["GET", "POST", "PATCH"],
    allow_headers=["Content-Type"],
)


@app.get("/health")
def health_check() -> dict[str, str]:
    return {"service": "IncidentIQ API", "status": "healthy"}


@app.post("/ai/test")
def ai_test() -> dict[str, str]:
    return test_groq_connection()


@app.post(
    "/incidents/analyze",
    response_model=IncidentRecord,
)
def analyze_incident_endpoint(
    incident: IncidentAnalysisRequest,
) -> IncidentRecord:
    recall = hindsight_service.recall_related_incidents(incident)
    analysis = analyze_incident(
        incident,
        [memory.text for memory in recall.memories],
    )
    result = IncidentAnalysisResult(
        **analysis.model_dump(),
        memory_used=bool(recall.memories),
        related_past_incidents=recall.memories,
        memory_status=recall.status,
        memory_error=recall.error,
    )
    return save_incident(incident, result)


@app.get("/incidents", response_model=list[IncidentRecord])
def incident_history() -> list[IncidentRecord]:
    return get_incidents()


@app.get("/incidents/{incident_id}", response_model=IncidentRecord)
def incident_details(incident_id: str) -> IncidentRecord:
    incident = get_incident(incident_id)
    if incident is None:
        raise HTTPException(status_code=404, detail="Incident not found.")
    return incident


@app.patch("/incidents/{incident_id}/resolve", response_model=IncidentRecord)
def resolve_incident_endpoint(
    incident_id: str,
    resolution: IncidentResolutionRequest,
) -> IncidentRecord:
    incident = resolve_incident(
        incident_id,
        resolution.confirmed_resolution,
    )
    if incident is None:
        raise HTTPException(status_code=404, detail="Incident not found.")
    return _sync_resolved_incident(incident)


@app.post("/incidents/{incident_id}/sync-memory", response_model=IncidentRecord)
def sync_incident_memory_endpoint(incident_id: str) -> IncidentRecord:
    incident = get_incident(incident_id)
    if incident is None:
        raise HTTPException(status_code=404, detail="Incident not found.")
    if (
        incident.status != IncidentStatus.RESOLVED
        or not incident.confirmed_resolution
        or not incident.confirmed_resolution.strip()
    ):
        raise HTTPException(
            status_code=409,
            detail="Only resolved incidents with a confirmed resolution can be synced.",
        )
    return _sync_resolved_incident(incident)


@app.post("/memory/test")
def memory_test() -> dict[str, str]:
    try:
        return hindsight_service.test_hindsight_connection()
    except hindsight_service.HindsightServiceError as error:
        raise HTTPException(status_code=503, detail=error.message) from None


def _sync_resolved_incident(incident: IncidentRecord) -> IncidentRecord:
    if incident.memory_sync_status == MemorySyncStatus.SYNCED:
        return incident

    pending = update_memory_sync(
        incident.incident_id,
        MemorySyncStatus.PENDING,
    )
    if pending is None:
        raise HTTPException(status_code=404, detail="Incident not found.")

    try:
        hindsight_service.retain_confirmed_resolution(pending)
    except hindsight_service.HindsightServiceError as error:
        failed = update_memory_sync(
            incident.incident_id,
            MemorySyncStatus.FAILED,
            error.message,
        )
        if failed is None:
            raise HTTPException(status_code=404, detail="Incident not found.")
        return failed

    synced = update_memory_sync(
        incident.incident_id,
        MemorySyncStatus.SYNCED,
    )
    if synced is None:
        raise HTTPException(status_code=404, detail="Incident not found.")
    return synced
