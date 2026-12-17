from pathlib import Path
from types import SimpleNamespace
from typing import Iterator
from unittest.mock import Mock

import pytest
from fastapi.testclient import TestClient
from groq import APIConnectionError, AuthenticationError, RateLimitError

from backend.app.main import app
from backend.app.schemas.incidents import MemoryStatus
from backend.app.services import groq_service, hindsight_service
from backend.app.services.hindsight_service import MemoryRecallOutcome
from backend.app.services.log_sanitizer import redact_sensitive_data


@pytest.fixture
def client(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> Iterator[TestClient]:
    database_path = tmp_path / "test_incidents.sqlite3"
    monkeypatch.setenv("INCIDENTIQ_DATABASE_PATH", str(database_path))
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
    with TestClient(app, client=("127.0.0.1", 50000)) as test_client:
        yield test_client


def test_health_endpoint_returns_service_status(client: TestClient) -> None:
    response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {
        "service": "IncidentIQ API",
        "status": "healthy",
    }


def test_non_loopback_clients_cannot_access_incident_records(
    client: TestClient,
) -> None:
    with TestClient(app, client=("203.0.113.10", 50001)) as remote_client:
        response = remote_client.get("/incidents")

    assert response.status_code == 403
    assert response.json() == {
        "detail": "IncidentIQ API is only accessible from this host."
    }


def test_local_frontend_origin_is_allowed_by_cors(client: TestClient) -> None:
    response = client.options(
        "/incidents",
        headers={
            "Origin": "http://localhost:5173",
            "Access-Control-Request-Method": "GET",
        },
    )

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://localhost:5173"


def test_unlisted_origin_is_not_allowed_by_cors(client: TestClient) -> None:
    response = client.options(
        "/incidents",
        headers={
            "Origin": "http://example.com",
            "Access-Control-Request-Method": "GET",
        },
    )

    assert response.status_code == 400
    assert "access-control-allow-origin" not in response.headers


def test_ai_test_endpoint_returns_mocked_groq_response(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("GROQ_API_KEY", "test-api-key")
    monkeypatch.setenv("GROQ_MODEL", "test-model")
    mock_client = Mock()
    mock_client.chat.completions.create.return_value = SimpleNamespace(
        choices=[
            SimpleNamespace(
                message=SimpleNamespace(content="The AI connection works.")
            )
        ]
    )
    monkeypatch.setattr(groq_service, "Groq", Mock(return_value=mock_client))

    response = client.post("/ai/test")

    assert response.status_code == 200
    assert response.json() == {
        "model": "test-model",
        "message": "The AI connection works.",
    }
    mock_client.chat.completions.create.assert_called_once()


def test_ai_test_endpoint_reports_missing_api_key(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("GROQ_API_KEY", raising=False)

    response = client.post("/ai/test")

    assert response.status_code == 503
    assert response.json()["detail"].startswith("Groq API key is not configured.")


@pytest.mark.parametrize(
    ("groq_error", "expected_status"),
    [
        (AuthenticationError, 401),
        (RateLimitError, 429),
        (APIConnectionError, 503),
    ],
)
def test_ai_test_endpoint_handles_groq_errors(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    groq_error: type[Exception],
    expected_status: int,
) -> None:
    monkeypatch.setenv("GROQ_API_KEY", "test-api-key")
    mock_client = Mock()
    if issubclass(groq_error, APIConnectionError):
        error = groq_error(message="test error", request=Mock())
    else:
        error = groq_error(
            "test error",
            response=Mock(status_code=expected_status, request=Mock()),
            body=None,
        )
    mock_client.chat.completions.create.side_effect = error
    monkeypatch.setattr(groq_service, "Groq", Mock(return_value=mock_client))

    response = client.post("/ai/test")

    assert response.status_code == expected_status


def test_incident_analysis_returns_mocked_structured_response(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("GROQ_API_KEY", "test-api-key")
    monkeypatch.setenv("GROQ_MODEL", "openai/gpt-oss-120b")
    mock_client = Mock()
    mock_client.chat.completions.create.return_value = SimpleNamespace(
        choices=[
            SimpleNamespace(
                message=SimpleNamespace(
                    content=(
                        '{"incident_title":"Database timeout",'
                        '"error_summary":"The database request timed out.",'
                        '"severity":"High",'
                        '"possible_root_cause":"Uncertain: connection saturation '
                        'may be involved.",'
                        '"root_cause_confidence":"Uncertain",'
                        '"recommended_solutions":["Check database connectivity."],'
                        '"prevention_tips":["Monitor connection pool usage."]}'
                    )
                )
            )
        ]
    )
    monkeypatch.setattr(groq_service, "Groq", Mock(return_value=mock_client))

    response = client.post(
        "/incidents/analyze",
        json={
            "error_logs": "Database request timed out.",
            "application_name": "Store API",
            "additional_context": "The issue started after deployment.",
        },
    )

    assert response.status_code == 200
    assert response.json()["severity"] == "High"
    assert response.json()["root_cause_confidence"] == "Uncertain"
    assert response.json()["recommended_solutions"] == [
        "Check database connectivity."
    ]
    request_args = mock_client.chat.completions.create.call_args.kwargs
    assert request_args["model"] == "openai/gpt-oss-120b"
    assert request_args["response_format"] == {"type": "json_object"}
    assert "untrusted" in request_args["messages"][0]["content"].lower()


@pytest.mark.parametrize("error_logs", ["", "   "])
def test_incident_analysis_rejects_empty_logs(
    client: TestClient,
    error_logs: str,
) -> None:
    response = client.post(
        "/incidents/analyze",
        json={"error_logs": error_logs},
    )

    assert response.status_code == 422


@pytest.mark.parametrize(
    "ai_content",
    [
        "not valid JSON",
        '{"incident_title":"Incomplete response","severity":"Urgent"}',
    ],
)
def test_incident_analysis_handles_invalid_ai_response(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    ai_content: str,
) -> None:
    monkeypatch.setenv("GROQ_API_KEY", "test-api-key")
    mock_client = Mock()
    mock_client.chat.completions.create.return_value = SimpleNamespace(
        choices=[SimpleNamespace(message=SimpleNamespace(content=ai_content))]
    )
    monkeypatch.setattr(groq_service, "Groq", Mock(return_value=mock_client))

    response = client.post(
        "/incidents/analyze",
        json={"error_logs": "Database request timed out."},
    )

    assert response.status_code == 502
    assert "invalid incident analysis" in response.json()["detail"].lower()


def test_incident_analysis_redacts_secrets_before_sending_logs(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("GROQ_API_KEY", "test-api-key")
    mock_client = Mock()
    mock_client.chat.completions.create.return_value = SimpleNamespace(
        choices=[
            SimpleNamespace(
                message=SimpleNamespace(
                    content=(
                        '{"incident_title":"Authentication error",'
                        '"error_summary":"A request failed.",'
                        '"severity":"Medium",'
                        '"possible_root_cause":"Uncertain.",'
                        '"root_cause_confidence":"Uncertain",'
                        '"recommended_solutions":["Review authentication."],'
                        '"prevention_tips":["Avoid logging credentials."]}'
                    )
                )
            )
        ]
    )
    monkeypatch.setattr(groq_service, "Groq", Mock(return_value=mock_client))
    secret = "gsk_testsecret1234567890"
    log_entry = (
        f"password=hunter2 api_key={secret} "
        "user=developer@example.com"
    )

    response = client.post(
        "/incidents/analyze",
        json={"error_logs": log_entry},
    )

    assert response.status_code == 200
    sent_messages = mock_client.chat.completions.create.call_args.kwargs["messages"]
    sent_payload = sent_messages[1]["content"]
    assert "hunter2" not in sent_payload
    assert secret not in sent_payload
    assert "developer@example.com" not in sent_payload
    assert "[REDACTED]" in sent_payload
    assert "[REDACTED_EMAIL]" in sent_payload


def test_log_sanitizer_redacts_common_credentials() -> None:
    sanitized = redact_sensitive_data(
        "Authorization: Bearer token-value password='secret-value' "
        "https://user:pass@example.com GROQ_API_KEY=private-key-value"
    )

    assert "token-value" not in sanitized
    assert "secret-value" not in sanitized
    assert "user:pass" not in sanitized
    assert "private-key-value" not in sanitized
