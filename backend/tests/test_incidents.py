import json
import sqlite3
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from fastapi.testclient import TestClient

from backend.app.main import app
from backend.app.schemas.incidents import MemoryStatus
from backend.app.services import groq_service, hindsight_service
from backend.app.services.hindsight_service import MemoryRecallOutcome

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
def database_path(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    path = tmp_path / "test_incidents.sqlite3"
    monkeypatch.setenv("INCIDENTIQ_DATABASE_PATH", str(path))
    return path


@pytest.fixture(autouse=True)
def isolate_hindsight(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        hindsight_service,
        "recall_related_incidents",
        lambda incident: MemoryRecallOutcome(
            memories=[],
            status=MemoryStatus.NOT_CONFIGURED,
            error="Hindsight is not configured in this test.",
        ),
    )
    monkeypatch.setattr(
        hindsight_service,
        "retain_confirmed_resolution",
        lambda incident: None,
    )


@pytest.fixture
def client(database_path: Path) -> TestClient:
    with TestClient(app, client=("127.0.0.1", 50000)) as test_client:
        yield test_client


@pytest.fixture
def mocked_groq(monkeypatch: pytest.MonkeyPatch) -> Mock:
    monkeypatch.setenv("GROQ_API_KEY", "test-api-key")
    monkeypatch.setenv("GROQ_MODEL", "openai/gpt-oss-120b")
    mock_client = Mock()
    mock_client.chat.completions.create.return_value = SimpleNamespace(
        choices=[
            SimpleNamespace(
                message=SimpleNamespace(content=json.dumps(MOCK_ANALYSIS))
            )
        ]
    )
    monkeypatch.setattr(groq_service, "Groq", Mock(return_value=mock_client))
    return mock_client


def create_incident(client: TestClient, error_logs: str = "Database timeout.") -> dict:
    response = client.post(
        "/incidents/analyze",
        json={
            "error_logs": error_logs,
            "application_name": "Billing API",
            "additional_context": "Observed after a deployment.",
        },
    )
    assert response.status_code == 200
    return response.json()


def test_database_is_created_when_application_starts(
    client: TestClient,
    database_path: Path,
) -> None:
    assert database_path.exists()

    connection = sqlite3.connect(database_path)
    try:
        table = connection.execute(
            "SELECT name FROM sqlite_master WHERE type = ? AND name = ?",
            ("table", "incidents"),
        ).fetchone()
    finally:
        connection.close()

    assert table is not None
    assert client.get("/incidents").json() == []


def test_analysis_saves_sanitized_incident(
    client: TestClient,
    database_path: Path,
    mocked_groq: Mock,
) -> None:
    secret = "gsk_sensitivevalue123456"
    incident = create_incident(
        client,
        "password=do-not-store "
        f"GROQ_API_KEY={secret} user=person@example.com",
    )

    assert incident["incident_id"]
    assert incident["status"] == "Open"
    assert incident["confirmed_resolution"] is None
    assert incident["resolved_at"] is None
    assert incident["severity"] == "High"
    assert "do-not-store" not in incident["error_logs"]
    assert secret not in incident["error_logs"]
    assert "person@example.com" not in incident["error_logs"]
    mocked_groq.chat.completions.create.assert_called_once()

    connection = sqlite3.connect(database_path)
    try:
        stored_logs = connection.execute(
            "SELECT error_logs FROM incidents WHERE incident_id = ?",
            (incident["incident_id"],),
        ).fetchone()[0]
    finally:
        connection.close()

    assert secret not in stored_logs
    assert "do-not-store" not in stored_logs


def test_analysis_persists_long_error_logs_without_truncating(
    client: TestClient,
    mocked_groq: Mock,
) -> None:
    error_logs = "Traceback:\n" + ("diagnostic-line\n" * 8000)

    incident = create_incident(client, error_logs)

    assert len(incident["error_logs"]) == len(error_logs)
    assert incident["error_logs"] == error_logs


def test_incident_history_is_newest_first(
    client: TestClient,
    mocked_groq: Mock,
) -> None:
    first = create_incident(client, "First incident.")
    second = create_incident(client, "Second incident.")

    response = client.get("/incidents")

    assert response.status_code == 200
    assert [item["incident_id"] for item in response.json()] == [
        second["incident_id"],
        first["incident_id"],
    ]


def test_get_incident_returns_the_requested_record(
    client: TestClient,
    mocked_groq: Mock,
) -> None:
    created = create_incident(client)

    response = client.get(f"/incidents/{created['incident_id']}")

    assert response.status_code == 200
    assert response.json()["incident_id"] == created["incident_id"]
    assert response.json()["application_name"] == "Billing API"


def test_get_nonexistent_incident_returns_404(client: TestClient) -> None:
    response = client.get("/incidents/missing-incident")

    assert response.status_code == 404


def test_resolution_marks_incident_resolved_and_sanitizes_text(
    client: TestClient,
    mocked_groq: Mock,
) -> None:
    created = create_incident(client)
    secret = "password=private-value"

    response = client.patch(
        f"/incidents/{created['incident_id']}/resolve",
        json={"confirmed_resolution": f"Restarted the database; {secret}"},
    )

    assert response.status_code == 200
    assert response.json()["status"] == "Resolved"
    assert response.json()["resolved_at"] is not None
    assert "private-value" not in response.json()["confirmed_resolution"]


@pytest.mark.parametrize("resolution", ["", "   "])
def test_empty_resolution_is_rejected(
    client: TestClient,
    mocked_groq: Mock,
    resolution: str,
) -> None:
    created = create_incident(client)

    response = client.patch(
        f"/incidents/{created['incident_id']}/resolve",
        json={"confirmed_resolution": resolution},
    )

    assert response.status_code == 422


def test_resolving_nonexistent_incident_returns_404(client: TestClient) -> None:
    response = client.patch(
        "/incidents/missing-incident/resolve",
        json={"confirmed_resolution": "Restarted the service."},
    )

    assert response.status_code == 404


def test_incidents_persist_after_application_restart(
    database_path: Path,
    mocked_groq: Mock,
) -> None:
    with TestClient(app, client=("127.0.0.1", 50000)) as first_client:
        created = create_incident(first_client)

    with TestClient(app, client=("127.0.0.1", 50000)) as second_client:
        response = second_client.get(f"/incidents/{created['incident_id']}")

    assert response.status_code == 200
    assert response.json()["incident_id"] == created["incident_id"]
