import asyncio
import json
import logging
import os
from collections import Counter
from dataclasses import dataclass
from typing import Callable, TypeVar
from urllib.parse import urlparse

import aiohttp
from dotenv import load_dotenv
from hindsight_client import Hindsight
from hindsight_client_api.exceptions import ApiException

from backend.app.schemas.incidents import (
    IncidentAnalysisRequest,
    IncidentRecord,
    IncidentStatus,
    MemoryStatus,
    RelatedPastIncident,
)
from backend.app.services.log_sanitizer import redact_sensitive_data

load_dotenv()

DEFAULT_HINDSIGHT_BASE_URL = "https://api.hindsight.ai"
HINDSIGHT_TIMEOUT_SECONDS = 10.0
logger = logging.getLogger(__name__)
T = TypeVar("T")


class HindsightServiceError(Exception):
    def __init__(self, status: MemoryStatus, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message


@dataclass
class MemoryRecallOutcome:
    memories: list[RelatedPastIncident]
    status: MemoryStatus
    error: str | None = None


def _settings() -> tuple[str, str, str]:
    api_key = os.getenv("HINDSIGHT_API_KEY", "").strip()
    base_url = os.getenv("HINDSIGHT_BASE_URL", DEFAULT_HINDSIGHT_BASE_URL).strip()
    bank_id = os.getenv("HINDSIGHT_BANK_ID", "").strip()

    if not api_key or not bank_id:
        raise HindsightServiceError(
            MemoryStatus.NOT_CONFIGURED,
            "Hindsight API key or memory bank ID is not configured.",
        )

    parsed_url = urlparse(base_url)
    if parsed_url.scheme not in ("http", "https") or not parsed_url.netloc:
        raise HindsightServiceError(
            MemoryStatus.NOT_CONFIGURED,
            "Hindsight base URL is not valid.",
        )

    return api_key, base_url, bank_id


def _api_error_message(status_code: int | None) -> str:
    if status_code == 401:
        return "Hindsight rejected the configured API key."
    if status_code == 402:
        return "Hindsight reports that the account has insufficient credits."
    if status_code == 403:
        return "Hindsight denied access to the configured memory bank."
    if status_code == 404:
        return "The configured Hindsight memory bank was not found."
    if status_code:
        return f"Hindsight returned HTTP {status_code}."
    return "Could not connect to Hindsight."


def _run_hindsight(operation: Callable[[Hindsight, str], T]) -> T:
    api_key, base_url, bank_id = _settings()
    try:
        with Hindsight(
            base_url=base_url,
            api_key=api_key,
            timeout=HINDSIGHT_TIMEOUT_SECONDS,
            max_attempts=1,
        ) as client:
            return operation(client, bank_id)
    except ApiException as error:
        raise HindsightServiceError(
            MemoryStatus.UNAVAILABLE,
            _api_error_message(error.status),
        ) from None
    except (aiohttp.ClientError, asyncio.TimeoutError) as error:
        raise HindsightServiceError(
            MemoryStatus.UNAVAILABLE,
            "Hindsight connection failed or timed out.",
        ) from None


def test_hindsight_connection() -> dict[str, str]:
    def check(client: Hindsight, bank_id: str) -> dict[str, str]:
        version = client.get_version()
        client.list_memories(bank_id=bank_id, limit=1, offset=0)
        return {
            "status": "connected",
            "bank_id": bank_id,
            "api_version": version.api_version,
        }

    return _run_hindsight(check)


def recall_related_incidents(
    incident: IncidentAnalysisRequest,
) -> MemoryRecallOutcome:
    incident_context = {
        "application_name": redact_sensitive_data(incident.application_name or ""),
        "error_logs": redact_sensitive_data(incident.error_logs),
        "additional_context": redact_sensitive_data(
            incident.additional_context or ""
        ),
    }
    query = (
        "Find previously resolved software incidents with confirmed developer "
        "fixes that are relevant to this current incident. Current incident:\n"
        + json.dumps(incident_context, ensure_ascii=False)
    )

    try:
        result = _run_hindsight(
            lambda client, bank_id: client.recall(
                bank_id=bank_id,
                query=query,
                max_tokens=2048,
                budget="low",
            )
        )
    except HindsightServiceError as error:
        return MemoryRecallOutcome(
            memories=[],
            status=error.status,
            error=error.message,
        )

    memories: list[RelatedPastIncident] = []
    seen_documents: set[str] = set()
    result_types = Counter(
        memory.type
        if memory.type in {"world", "experience", "observation"}
        else "other"
        for memory in result.results
    )
    filtered_results = Counter()
    logger.info(
        "Hindsight recall returned %d results by type %s.",
        len(result.results),
        dict(result_types),
    )

    for memory in result.results:
        document_id = memory.document_id or ""
        if not document_id:
            filtered_results["missing_document_id"] += 1
            continue
        if not document_id.startswith("incident-"):
            filtered_results["unrelated_document"] += 1
            continue
        if document_id in seen_documents:
            filtered_results["duplicate_document"] += 1
            continue

        text = redact_sensitive_data(memory.text).strip()
        if not text:
            filtered_results["empty_text"] += 1
            continue

        seen_documents.add(document_id)
        if len(memories) == 5:
            filtered_results["result_limit"] += 1
            continue

        memories.append(
            RelatedPastIncident(
                incident_id=document_id.removeprefix("incident-"),
                memory_id=memory.id,
                text=text,
                memory_type=memory.type,
            )
        )

    logger.info(
        "Hindsight recall filtering: accepted=%d missing_document_id=%d "
        "unrelated_document=%d duplicate_document=%d empty_text=%d "
        "result_limit=%d.",
        len(memories),
        filtered_results["missing_document_id"],
        filtered_results["unrelated_document"],
        filtered_results["duplicate_document"],
        filtered_results["empty_text"],
        filtered_results["result_limit"],
    )

    return MemoryRecallOutcome(
        memories=memories,
        status=MemoryStatus.AVAILABLE,
    )


def retain_confirmed_resolution(incident: IncidentRecord) -> None:
    if (
        incident.status != IncidentStatus.RESOLVED
        or not incident.confirmed_resolution
        or not incident.confirmed_resolution.strip()
    ):
        raise ValueError("Only incidents with a confirmed resolution can be retained.")

    incident_id = incident.incident_id
    content = "\n".join(
        [
            f"Resolved incident ID: {incident_id}",
            f"Application: {incident.application_name or 'Not provided'}",
            f"Incident title: {incident.incident_title}",
            f"Error summary: {incident.error_summary}",
            f"Severity: {incident.severity.value}",
            f"Sanitized error logs: {incident.error_logs}",
            f"Additional context: {incident.additional_context or 'Not provided'}",
            "Confirmed developer resolution: "
            + incident.confirmed_resolution,
        ]
    )
    content = redact_sensitive_data(content)

    response = _run_hindsight(
        lambda client, bank_id: client.retain(
            bank_id=bank_id,
            content=content,
            timestamp=incident.resolved_at,
            context="A resolved incident with a developer-confirmed fix.",
            document_id=f"incident-{incident_id}",
            metadata={
                "source": "IncidentIQ",
                "incident_id": incident_id,
                "status": "Resolved",
            },
            update_mode="replace",
            retain_async=False,
        )
    )
    if not response.success:
        raise HindsightServiceError(
            MemoryStatus.UNAVAILABLE,
            "Hindsight did not confirm that the memory was retained.",
        )
