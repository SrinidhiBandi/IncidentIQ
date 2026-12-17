import os
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator


DEFAULT_DATABASE_PATH = Path(__file__).resolve().parents[2] / "incidents.db"


def get_database_path() -> Path:
    configured_path = os.getenv("INCIDENTIQ_DATABASE_PATH")
    if configured_path:
        return Path(configured_path)
    return DEFAULT_DATABASE_PATH


@contextmanager
def get_connection() -> Iterator[sqlite3.Connection]:
    database_path = get_database_path()
    database_path.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(database_path)
    connection.row_factory = sqlite3.Row

    try:
        with connection:
            yield connection
    finally:
        connection.close()


def initialize_database() -> None:
    with get_connection() as connection:
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS incidents (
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
                status TEXT NOT NULL CHECK (status IN ('Open', 'Resolved')),
                confirmed_resolution TEXT,
                created_at TEXT NOT NULL,
                resolved_at TEXT,
                memory_used INTEGER NOT NULL DEFAULT 0,
                related_past_incidents TEXT NOT NULL DEFAULT '[]',
                memory_status TEXT NOT NULL DEFAULT 'not_checked',
                memory_error TEXT,
                memory_sync_status TEXT NOT NULL DEFAULT 'not_synced',
                memory_sync_error TEXT,
                memory_synced_at TEXT
            )
            """
        )

        columns = {
            row["name"]
            for row in connection.execute("PRAGMA table_info(incidents)").fetchall()
        }
        new_columns = {
            "memory_used": "INTEGER NOT NULL DEFAULT 0",
            "related_past_incidents": "TEXT NOT NULL DEFAULT '[]'",
            "memory_status": "TEXT NOT NULL DEFAULT 'not_checked'",
            "memory_error": "TEXT",
            "memory_sync_status": "TEXT NOT NULL DEFAULT 'not_synced'",
            "memory_sync_error": "TEXT",
            "memory_synced_at": "TEXT",
        }
        for column_name, column_definition in new_columns.items():
            if column_name not in columns:
                connection.execute(
                    f"ALTER TABLE incidents ADD COLUMN {column_name} {column_definition}"
                )

        connection.execute(
            """
            UPDATE incidents
            SET memory_sync_status = CASE
                WHEN status = 'Resolved'
                    AND confirmed_resolution IS NOT NULL
                    AND TRIM(confirmed_resolution) != ''
                THEN 'pending'
                ELSE 'not_applicable'
            END
            WHERE memory_sync_status = 'not_synced'
            """
        )
