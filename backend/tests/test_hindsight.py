import asyncio
import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, Mock

import pytest
from fastapi.testclient import TestClient
from hindsight_client_api.exceptions import ApiException

from backend.app.db.database import initialize_database
from backend.app.main import app
from backend.app.schemas.incidents import (
    IncidentAnalysisRequest,
    IncidentRecord,
    IncidentSeverity,
    IncidentStatus,
    MemoryStatus,
    MemorySyncStatus,
    RootCauseConfidence,
)
from backend.app.services import groq_service, hindsight_service

MOCK_ANALYSIS = {
    "incident_title": "Database connection failure",
    "error_summary": "The application could not connect to its database.",
    "severity": "High",
    "possible_root_cause": "Uncertain: database availability may be involved.",
    "root_cause_confidence": "Uncertain",
    "recommended_solutions": ["Check database connectivity."],
    "prevention_tips": ["Monitor database health."],
}


@pytest.fixture
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    database_path = tmp_path / "test_incidents.sqlite3"
    monkeypatch.setenv("INCIDENTIQ_DATABASE_PATH", str(database_path))
    with TestClient(app, client=("127.0.0.1", 50000)) as test_client:
        yield test_client


@pytest.fixture
def mock_hindsight(monkeypatch: pytest.MonkeyPatch) -> MagicMock:
    monkeypatch.setenv("HINDSIGHT_API_KEY", "test-hindsight-key")
    monkeypatch.setenv("HINDSIGHT_BASE_URL", "https://hindsight.test")
    monkeypatch.setenv("HINDSIGHT_BANK_ID", "IncidentIQ")
    sdk_client = MagicMock()
    sdk_client.get_version.return_value = SimpleNamespace(api_version="test-version")
    sdk_client.list_memories.return_value = SimpleNamespace(items=[])
    sdk_client.recall.return_value = SimpleNamespace(results=[])
    sdk_client.retain.return_value = SimpleNamespace(success=True)
    sdk_client.__enter__.return_value = sdk_client
    sdk_client.__exit__.return_value = False
    monkeypatch.setattr(
        hindsight_service,
        "Hindsight",
        Mock(return_value=sdk_client),
    )
    return sdk_client


@pytest.fixture
def mock_groq(monkeypatch: pytest.MonkeyPatch) -> MagicMock:
    monkeypatch.setenv("GROQ_API_KEY", "test-groq-key")
    monkeypatch.setenv("GROQ_MODEL", "openai/gpt-oss-120b")
    sdk_client = MagicMock()
    sdk_client.chat.completions.create.return_value = SimpleNamespace(
        choices=[
            SimpleNamespace(
                message=SimpleNamespace(
                    content=json.dumps(MOCK_ANALYSIS)
                )
            )
        ]
    )
    monkeypatch.setattr(groq_service, "Groq", Mock(return_value=sdk_client))
    return sdk_client


def create_incident(client: TestClient) -> dict:
    response = client.post(
        "/incidents/analyze",
        json={
            "error_logs": "Database connection failed: connection refused.",
            "application_name": "Billing API",
            "additional_context": "Observed after a deployment.",
        },
    )
    assert response.status_code == 200
    return response.json()


def test_memory_test_checks_api_and_bank_without_retaining(
    client: TestClient,
    mock_hindsight: MagicMock,
) -> None:
    response = client.post("/memory/test")

    assert response.status_code == 200
    assert response.json() == {
        "status": "connected",
        "bank_id": "IncidentIQ",
        "api_version": "test-version",
    }
    mock_hindsight.list_memories.assert_called_once_with(
        bank_id="IncidentIQ",
        limit=1,
        offset=0,
    )
    mock_hindsight.retain.assert_not_called()
    hindsight_service.Hindsight.assert_called_once_with(
        base_url="https://hindsight.test",
        api_key="test-hindsight-key",
        timeout=10.0,
        max_attempts=1,
    )


def test_recall_uses_actual_matching_hindsight_results(
    monkeypatch: pytest.MonkeyPatch,
    mock_hindsight: MagicMock,
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level("INFO", logger=hindsight_service.__name__)
    mock_hindsight.recall.return_value = SimpleNamespace(
        results=[
            SimpleNamespace(
                id="memory-1",
                document_id="incident-old-incident",
                text="Confirmed developer resolution: Rebuilt the cache.",
                type="world",
            ),
            SimpleNamespace(
                id="memory-2",
                document_id="unrelated-document",
                text="This is not an IncidentIQ incident.",
                type="world",
            ),
            SimpleNamespace(
                id="memory-3",
                document_id="incident-old-incident",
                text="Duplicate document result.",
                type="world",
            ),
            SimpleNamespace(
                id="memory-4",
                document_id=None,
                text="password=private-value",
                type="experience",
            ),
        ]
    )
    monkeypatch.setenv("HINDSIGHT_API_KEY", "test-hindsight-key")

    result = hindsight_service.recall_related_incidents(
        IncidentAnalysisRequest(
            error_logs="password=private-value database timeout",
            application_name="Billing API",
        )
    )

    assert result.status == MemoryStatus.AVAILABLE
    assert len(result.memories) == 1
    assert result.memories[0].incident_id == "old-incident"
    assert result.memories[0].text.startswith("Confirmed developer resolution:")
    query = mock_hindsight.recall.call_args.kwargs["query"]
    assert "private-value" not in query
    assert "database timeout" in query
    assert "types" not in mock_hindsight.recall.call_args.kwargs
    assert "returned 4 results by type {'world': 3, 'experience': 1}" in caplog.text
    assert "accepted=1 missing_document_id=1 unrelated_document=1" in caplog.text
    assert "duplicate_document=1" in caplog.text
    assert "private-value" not in caplog.text


def test_analysis_passes_recalled_memory_as_untrusted_context(
    client: TestClient,
    mock_hindsight: MagicMock,
    mock_groq: MagicMock,
) -> None:
    recalled_text = "Confirmed developer resolution: Rebuilt the cache."
    mock_hindsight.recall.return_value = SimpleNamespace(
        results=[
            SimpleNamespace(
                id="memory-1",
                document_id="incident-old-incident",
                text=recalled_text,
                type="world",
            )
        ]
    )

    incident = create_incident(client)

    assert incident["memory_used"] is True
    assert incident["memory_status"] == "available"
    assert incident["related_past_incidents"][0]["text"] == recalled_text
    assert incident["related_past_incidents"][0]["memory_type"] == "world"
    assert "types" not in mock_hindsight.recall.call_args.kwargs
    sent_context = mock_groq.chat.completions.create.call_args.kwargs["messages"]
    assert "untrusted" in sent_context[0]["content"].lower()
    assert recalled_text in sent_context[1]["content"]


def test_unavailable_hindsight_does_not_block_groq_analysis(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    mock_groq: MagicMock,
) -> None:
    monkeypatch.delenv("HINDSIGHT_API_KEY", raising=False)
    monkeypatch.delenv("HINDSIGHT_BANK_ID", raising=False)
    monkeypatch.setattr(
        hindsight_service,
        "Hindsight",
        Mock(side_effect=AssertionError("Client should not be created.")),
    )

    response = client.post(
        "/incidents/analyze",
        json={"error_logs": "Database timeout."},
    )

    assert response.status_code == 200
    assert response.json()["memory_used"] is False
    assert response.json()["memory_status"] == "not_configured"
    assert response.json()["memory_error"]
    mock_groq.chat.completions.create.assert_called_once()


def test_memory_api_failure_is_reported_without_blocking_analysis(
    client: TestClient,
    mock_hindsight: MagicMock,
    mock_groq: MagicMock,
) -> None:
    mock_hindsight.recall.side_effect = ApiException(
        status=401,
        reason="Unauthorized",
    )

    response = client.post(
        "/incidents/analyze",
        json={"error_logs": "Database timeout."},
    )

    assert response.status_code == 200
    assert response.json()["memory_status"] == "unavailable"
    assert "API key" in response.json()["memory_error"]
    mock_groq.chat.completions.create.assert_called_once()


def test_hindsight_timeout_is_reported_as_unavailable(
    mock_hindsight: MagicMock,
) -> None:
    mock_hindsight.recall.side_effect = asyncio.TimeoutError()

    result = hindsight_service.recall_related_incidents(
        IncidentAnalysisRequest(error_logs="Database timeout.")
    )

    assert result.status == MemoryStatus.UNAVAILABLE
    assert result.memories == []
    assert "timed out" in result.error


def test_memory_test_reports_missing_configuration(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("HINDSIGHT_API_KEY", raising=False)
    monkeypatch.delenv("HINDSIGHT_BANK_ID", raising=False)
    mock_client_factory = Mock(
        side_effect=AssertionError("Client should not be created.")
    )
    monkeypatch.setattr(hindsight_service, "Hindsight", mock_client_factory)

    response = client.post("/memory/test")

    assert response.status_code == 503
    assert "not configured" in response.json()["detail"].lower()
    mock_client_factory.assert_not_called()


def make_resolved_record() -> IncidentRecord:
    return IncidentRecord(
        incident_id="old-incident",
        application_name="Billing API",
        error_logs="database timeout",
        additional_context=None,
        incident_title="Database timeout",
        error_summary="The database request timed out.",
        severity=IncidentSeverity.HIGH,
        possible_root_cause="Uncertain.",
        root_cause_confidence=RootCauseConfidence.UNCERTAIN,
        recommended_solutions=["Unverified AI recommendation."],
        prevention_tips=["Unverified AI prevention tip."],
        status=IncidentStatus.RESOLVED,
        confirmed_resolution="Rebuilt cache; password=private-value",
        created_at=datetime.now(timezone.utc),
        resolved_at=datetime.now(timezone.utc),
        memory_sync_status=MemorySyncStatus.PENDING,
    )


def test_retain_stores_only_sanitized_confirmed_resolution(
    mock_hindsight: MagicMock,
) -> None:
    incident = make_resolved_record()
    incident.error_logs = "GROQ_API_KEY=gsk_sensitivevalue123456"

    hindsight_service.retain_confirmed_resolution(incident)

    retain_args = mock_hindsight.retain.call_args.kwargs
    assert retain_args["document_id"] == "incident-old-incident"
    assert retain_args["update_mode"] == "replace"
    assert retain_args["retain_async"] is False
    assert "Confirmed developer resolution:" in retain_args["content"]
    assert "private-value" not in retain_args["content"]
    assert "gsk_sensitivevalue123456" not in retain_args["content"]
    assert "Unverified AI recommendation." not in retain_args["content"]
    assert "Unverified AI prevention tip." not in retain_args["content"]


def test_open_incident_cannot_be_retained_as_confirmed_memory(
    mock_hindsight: MagicMock,
) -> None:
    incident = make_resolved_record()
    incident.status = IncidentStatus.OPEN

    with pytest.raises(ValueError, match="confirmed resolution"):
        hindsight_service.retain_confirmed_resolution(incident)

    mock_hindsight.retain.assert_not_called()


def test_resolution_sync_is_idempotent_for_already_synced_incident(
    client: TestClient,
    mock_hindsight: MagicMock,
    mock_groq: MagicMock,
) -> None:
    created = create_incident(client)
    resolved = client.patch(
        f"/incidents/{created['incident_id']}/resolve",
        json={"confirmed_resolution": "Rebuilt the cache."},
    )
    retried = client.post(
        f"/incidents/{created['incident_id']}/sync-memory"
    )

    assert resolved.status_code == 200
    assert resolved.json()["memory_sync_status"] == "synced"
    assert resolved.json()["memory_synced_at"]
    assert retried.status_code == 200
    assert retried.json()["memory_sync_status"] == "synced"
    assert mock_hindsight.retain.call_count == 1
    assert (
        mock_hindsight.retain.call_args.kwargs["document_id"]
        == f"incident-{created['incident_id']}"
    )


def test_failed_memory_sync_is_saved_and_can_be_retried(
    client: TestClient,
    mock_hindsight: MagicMock,
    mock_groq: MagicMock,
) -> None:
    created = create_incident(client)
    mock_hindsight.retain.side_effect = ApiException(
        status=503,
        reason="Unavailable",
    )

    failed = client.patch(
        f"/incidents/{created['incident_id']}/resolve",
        json={"confirmed_resolution": "Rebuilt the cache."},
    )

    assert failed.status_code == 200
    assert failed.json()["status"] == "Resolved"
    assert failed.json()["memory_sync_status"] == "failed"
    assert failed.json()["confirmed_resolution"] == "Rebuilt the cache."

    mock_hindsight.retain.side_effect = None
    mock_hindsight.retain.return_value = SimpleNamespace(success=True)
    retried = client.post(
        f"/incidents/{created['incident_id']}/sync-memory"
    )

    assert retried.status_code == 200
    assert retried.json()["memory_sync_status"] == "synced"
    assert mock_hindsight.retain.call_count == 2
    assert {
        call.kwargs["document_id"]
        for call in mock_hindsight.retain.call_args_list
    } == {f"incident-{created['incident_id']}"}
    assert all(
        call.kwargs["update_mode"] == "replace"
        for call in mock_hindsight.retain.call_args_list
    )


def test_open_incident_cannot_be_synchronized(
    client: TestClient,
    mock_groq: MagicMock,
    mock_hindsight: MagicMock,
) -> None:
    created = create_incident(client)

    response = client.post(
        f"/incidents/{created['incident_id']}/sync-memory"
    )

    assert response.status_code == 409
    mock_hindsight.retain.assert_not_called()


def test_database_migration_preserves_existing_incidents(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    database_path = tmp_path / "legacy.sqlite3"
    monkeypatch.setenv("INCIDENTIQ_DATABASE_PATH", str(database_path))
    connection = sqlite3.connect(database_path)
    try:
        connection.execute(
            """
            CREATE TABLE incidents (
                incident_id TEXT PRIMARY KEY,
                application_name TEXT,
                error_logs TEXT NOT NULL,
                additional_context TEXT,
                incident_title TEXT NOT NULL,
                error_summary TEXT NOT NULL,
                severity TEXT NOT NULL,
                possible_root_cause TEXT NOT NULL,
                root_cause_confidence TEXT NOT NULL,
                recommended_solutions TEXT NOT NULL,
                prevention_tips TEXT NOT NULL,
                status TEXT NOT NULL,
                confirmed_resolution TEXT,
                created_at TEXT NOT NULL,
                resolved_at TEXT
            )
            """
        )
        connection.execute(
            """
            INSERT INTO incidents VALUES (
                ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
            )
            """,
            (
                "preserved-incident",
                "Billing API",
                "Database timeout",
                None,
                "Database timeout",
                "Connection timed out.",
                "High",
                "Uncertain.",
                "Uncertain",
                '["Check the database."]',
                '["Monitor the database."]',
                "Resolved",
                "Rebuilt the cache.",
                "2026-01-01T00:00:00+00:00",
                "2026-01-01T01:00:00+00:00",
            ),
        )
        connection.commit()
    finally:
        connection.close()

    initialize_database()

    connection = sqlite3.connect(database_path)
    try:
        preserved = connection.execute(
            """
            SELECT incident_id, confirmed_resolution, memory_sync_status
            FROM incidents WHERE incident_id = ?
            """,
            ("preserved-incident",),
        ).fetchone()
        count = connection.execute(
            "SELECT COUNT(*) FROM incidents"
        ).fetchone()[0]
    finally:
        connection.close()

    assert count == 1
    assert preserved == (
        "preserved-incident",
        "Rebuilt the cache.",
        "pending",
    )
