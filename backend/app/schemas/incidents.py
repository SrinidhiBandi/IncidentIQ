from datetime import datetime
from enum import Enum

from pydantic import BaseModel, Field, field_validator


class IncidentAnalysisRequest(BaseModel):
    error_logs: str = Field(min_length=1)
    application_name: str | None = None
    additional_context: str | None = None

    @field_validator("error_logs")
    @classmethod
    def error_logs_must_not_be_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Error logs must not be blank.")
        return value


class IncidentSeverity(str, Enum):
    LOW = "Low"
    MEDIUM = "Medium"
    HIGH = "High"
    CRITICAL = "Critical"


class RootCauseConfidence(str, Enum):
    HIGH = "High"
    MEDIUM = "Medium"
    LOW = "Low"
    UNCERTAIN = "Uncertain"


class IncidentStatus(str, Enum):
    OPEN = "Open"
    RESOLVED = "Resolved"


class MemoryStatus(str, Enum):
    AVAILABLE = "available"
    NOT_CONFIGURED = "not_configured"
    UNAVAILABLE = "unavailable"
    NOT_CHECKED = "not_checked"


class MemorySyncStatus(str, Enum):
    NOT_APPLICABLE = "not_applicable"
    PENDING = "pending"
    SYNCED = "synced"
    FAILED = "failed"


class IncidentAnalysisResponse(BaseModel):
    incident_title: str
    error_summary: str
    severity: IncidentSeverity
    possible_root_cause: str
    root_cause_confidence: RootCauseConfidence
    recommended_solutions: list[str] = Field(min_length=1)
    prevention_tips: list[str] = Field(min_length=1)


class RelatedPastIncident(BaseModel):
    incident_id: str
    memory_id: str
    text: str
    memory_type: str | None = None


class IncidentAnalysisResult(IncidentAnalysisResponse):
    memory_used: bool = False
    related_past_incidents: list[RelatedPastIncident] = Field(default_factory=list)
    memory_status: MemoryStatus = MemoryStatus.NOT_CHECKED
    memory_error: str | None = None


class IncidentResolutionRequest(BaseModel):
    confirmed_resolution: str = Field(min_length=1)

    @field_validator("confirmed_resolution")
    @classmethod
    def resolution_must_not_be_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Confirmed resolution must not be blank.")
        return value


class IncidentRecord(IncidentAnalysisResult):
    incident_id: str
    application_name: str | None
    error_logs: str
    additional_context: str | None
    status: IncidentStatus
    confirmed_resolution: str | None
    created_at: datetime
    resolved_at: datetime | None
    memory_sync_status: MemorySyncStatus = MemorySyncStatus.NOT_APPLICABLE
    memory_sync_error: str | None = None
    memory_synced_at: datetime | None = None
