import json
import sqlite3
from datetime import datetime, timezone
from uuid import uuid4

from backend.app.db.database import get_connection
from backend.app.schemas.incidents import (
    IncidentAnalysisRequest,
    IncidentAnalysisResult,
    IncidentRecord,
    MemorySyncStatus,
    IncidentStatus,
)
from backend.app.services.log_sanitizer import redact_sensitive_data


def _record_from_row(row: sqlite3.Row) -> IncidentRecord:
    record_data = dict(row)
    record_data["recommended_solutions"] = json.loads(
        record_data["recommended_solutions"]
    )
    record_data["prevention_tips"] = json.loads(record_data["prevention_tips"])
    record_data["related_past_incidents"] = json.loads(
        record_data["related_past_incidents"]
    )
    record_data["memory_used"] = bool(record_data["memory_used"])
    return IncidentRecord.model_validate(record_data)


def save_incident(
    incident: IncidentAnalysisRequest,
    analysis: IncidentAnalysisResult,
) -> IncidentRecord:
    incident_id = str(uuid4())
    created_at = datetime.now(timezone.utc)
    application_name = (
        redact_sensitive_data(incident.application_name)
        if incident.application_name is not None
        else None
    )
    error_logs = redact_sensitive_data(incident.error_logs)
    additional_context = (
        redact_sensitive_data(incident.additional_context)
        if incident.additional_context is not None
        else None
    )
    incident_title = redact_sensitive_data(analysis.incident_title)
    error_summary = redact_sensitive_data(analysis.error_summary)
    possible_root_cause = redact_sensitive_data(analysis.possible_root_cause)
    recommended_solutions = [
        redact_sensitive_data(solution)
        for solution in analysis.recommended_solutions
    ]
    prevention_tips = [
        redact_sensitive_data(tip) for tip in analysis.prevention_tips
    ]
    related_past_incidents = [
        memory.model_copy(update={"text": redact_sensitive_data(memory.text)})
        for memory in analysis.related_past_incidents
    ]
    memory_error = (
        redact_sensitive_data(analysis.memory_error)
        if analysis.memory_error is not None
        else None
    )

    record = IncidentRecord(
        incident_id=incident_id,
        application_name=application_name,
        error_logs=error_logs,
        additional_context=additional_context,
        incident_title=incident_title,
        error_summary=error_summary,
        severity=analysis.severity,
        possible_root_cause=possible_root_cause,
        root_cause_confidence=analysis.root_cause_confidence,
        recommended_solutions=recommended_solutions,
        prevention_tips=prevention_tips,
        memory_used=analysis.memory_used,
        related_past_incidents=related_past_incidents,
        memory_status=analysis.memory_status,
        memory_error=memory_error,
        status=IncidentStatus.OPEN,
        confirmed_resolution=None,
        created_at=created_at,
        resolved_at=None,
        memory_sync_status=MemorySyncStatus.NOT_APPLICABLE,
        memory_sync_error=None,
        memory_synced_at=None,
    )

    with get_connection() as connection:
        connection.execute(
            """
            INSERT INTO incidents (
                incident_id, application_name, error_logs, additional_context,
                incident_title, error_summary, severity, possible_root_cause,
                root_cause_confidence, recommended_solutions, prevention_tips,
                status, confirmed_resolution, created_at, resolved_at,
                memory_used, related_past_incidents, memory_status, memory_error,
                memory_sync_status, memory_sync_error, memory_synced_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                record.incident_id,
                record.application_name,
                record.error_logs,
                record.additional_context,
                record.incident_title,
                record.error_summary,
                record.severity.value,
                record.possible_root_cause,
                record.root_cause_confidence.value,
                json.dumps(record.recommended_solutions),
                json.dumps(record.prevention_tips),
                record.status.value,
                record.confirmed_resolution,
                record.created_at.isoformat(),
                None,
                int(record.memory_used),
                json.dumps(
                    [
                        memory.model_dump(mode="json")
                        for memory in record.related_past_incidents
                    ]
                ),
                record.memory_status.value,
                record.memory_error,
                record.memory_sync_status.value,
                record.memory_sync_error,
                None,
            ),
        )

    return record


def get_incidents() -> list[IncidentRecord]:
    with get_connection() as connection:
        rows = connection.execute(
            "SELECT * FROM incidents ORDER BY created_at DESC, incident_id DESC"
        ).fetchall()
    return [_record_from_row(row) for row in rows]


def get_incident(incident_id: str) -> IncidentRecord | None:
    with get_connection() as connection:
        row = connection.execute(
            "SELECT * FROM incidents WHERE incident_id = ?",
            (incident_id,),
        ).fetchone()
    if row is None:
        return None
    return _record_from_row(row)


def resolve_incident(
    incident_id: str,
    confirmed_resolution: str,
) -> IncidentRecord | None:
    safe_resolution = redact_sensitive_data(confirmed_resolution)
    resolved_at = datetime.now(timezone.utc).isoformat()

    with get_connection() as connection:
        result = connection.execute(
            """
            UPDATE incidents
            SET status = ?, confirmed_resolution = ?, resolved_at = ?,
                memory_sync_status = ?, memory_sync_error = ?, memory_synced_at = ?
            WHERE incident_id = ?
            """,
            (
                IncidentStatus.RESOLVED.value,
                safe_resolution,
                resolved_at,
                MemorySyncStatus.PENDING.value,
                None,
                None,
                incident_id,
            ),
        )
        if result.rowcount == 0:
            return None

    return get_incident(incident_id)


def update_memory_sync(
    incident_id: str,
    status: MemorySyncStatus,
    error: str | None = None,
) -> IncidentRecord | None:
    safe_error = redact_sensitive_data(error) if error is not None else None
    synced_at = (
        datetime.now(timezone.utc).isoformat()
        if status == MemorySyncStatus.SYNCED
        else None
    )

    with get_connection() as connection:
        result = connection.execute(
            """
            UPDATE incidents
            SET memory_sync_status = ?, memory_sync_error = ?, memory_synced_at = ?
            WHERE incident_id = ?
            """,
            (status.value, safe_error, synced_at, incident_id),
        )
        if result.rowcount == 0:
            return None

    return get_incident(incident_id)
