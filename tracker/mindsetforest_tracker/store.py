"""Local SQLite store (``%APPDATA%\\MindsetForest\\tracker.db``).

``sessions`` mirrors ``app_usage_sessions`` (without ``user_id``, which is
added at upload time) plus ``synced`` and ``rev``. Rows are keyed by
``started_at``: the open session is written again every minute with a growing
``ended_at`` and the same key, so the dashboard shows live time, and the
server upsert (``on_conflict=user_id,device_id,started_at``) merges it.

``rev`` increments whenever a row's content changes so that a sync that was
already in flight cannot mark a newer version as synced. ``synced`` is 0
(pending), 1 (uploaded) or -1 (quarantined: the server rejected the row, it is
kept for inspection but never retried unless its content changes).

A zero-length session (``ended_at == started_at``) is a tombstone from the
session tracker: it only ever updates a row that already exists.

The schema is versioned with ``PRAGMA user_version``; ``MIGRATIONS`` maps each
version to the SQL that reaches it, so a future column is one ``ALTER`` away.
"""
from __future__ import annotations

import sqlite3
import threading
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone, tzinfo
from pathlib import Path
from collections.abc import Iterable

from .sessions import Session

SCHEMA = """
CREATE TABLE IF NOT EXISTS sessions (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    device_id    TEXT    NOT NULL,
    app          TEXT    NOT NULL,
    app_key      TEXT    NOT NULL,
    window_title TEXT    NOT NULL DEFAULT '',
    started_at   TEXT    NOT NULL UNIQUE,
    ended_at     TEXT    NOT NULL,
    seconds      INTEGER NOT NULL CHECK (seconds >= 0),
    idle         INTEGER NOT NULL DEFAULT 0,
    local_date   TEXT    NOT NULL,
    created_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    synced       INTEGER NOT NULL DEFAULT 0,
    rev          INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_sessions_synced ON sessions (synced, id);
CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
"""

# version -> SQL that upgrades the database *to* that version (run in order).
MIGRATIONS: dict[int, str] = {1: SCHEMA}

UPSERT = """
INSERT INTO sessions (device_id, app, app_key, window_title, started_at, ended_at,
                      seconds, idle, local_date)
VALUES (:device_id, :app, :app_key, :window_title, :started_at, :ended_at,
        :seconds, :idle, :local_date)
ON CONFLICT (started_at) DO UPDATE SET
    app = excluded.app, app_key = excluded.app_key, window_title = excluded.window_title,
    ended_at = excluded.ended_at, seconds = excluded.seconds, idle = excluded.idle,
    local_date = excluded.local_date,
    synced = CASE WHEN sessions.ended_at = excluded.ended_at AND sessions.idle = excluded.idle
                   AND sessions.app_key = excluded.app_key
                   AND sessions.window_title = excluded.window_title
              THEN sessions.synced ELSE 0 END,
    rev = CASE WHEN sessions.ended_at = excluded.ended_at AND sessions.idle = excluded.idle
                   AND sessions.app_key = excluded.app_key
                   AND sessions.window_title = excluded.window_title
              THEN sessions.rev ELSE sessions.rev + 1 END
"""


@dataclass(frozen=True)
class SessionRow:
    id: int
    device_id: str
    app: str
    app_key: str
    window_title: str
    started_at: str
    ended_at: str
    seconds: int
    idle: bool
    local_date: str
    synced: bool        # uploaded (synced == 1)
    quarantined: bool   # rejected by the server (synced == -1)
    rev: int


class Store:
    """Thread-safe wrapper around one SQLite connection."""

    def __init__(self, path: Path | str = ":memory:") -> None:
        if path != ":memory:":
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(str(path), check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._lock = threading.Lock()
        with self._lock:
            if path != ":memory:":
                self._conn.execute("PRAGMA journal_mode=WAL")
            self._migrate()

    def _migrate(self) -> None:
        version = self.schema_version()
        for target in sorted(MIGRATIONS):
            if version < target:
                self._conn.executescript(MIGRATIONS[target])
                self._conn.execute(f"PRAGMA user_version = {target}")
                version = target

    def schema_version(self) -> int:
        """Current ``PRAGMA user_version`` (0 = empty database)."""
        return int(self._conn.execute("PRAGMA user_version").fetchone()[0])

    def close(self) -> None:
        with self._lock:
            self._conn.close()

    # -- sessions ------------------------------------------------------------

    def upsert_session(self, session: Session, device_id: str, tz: tzinfo | None = None) -> None:
        """Insert or update (by ``started_at``) one session.

        A zero-length session is a tombstone: it zeroes an existing row (so the
        server copy is zeroed by the next upsert) but never creates one.
        """
        row = session.to_row(tz)
        row["idle"] = int(row["idle"])
        row["device_id"] = device_id
        with self._lock, self._conn:
            if row["seconds"] == 0:
                exists = self._conn.execute(
                    "SELECT 1 FROM sessions WHERE started_at = ?", (row["started_at"],)
                ).fetchone()
                if not exists:
                    return
            self._conn.execute(UPSERT, row)

    def delete_session(self, started_at: str) -> bool:
        """Remove a local row (used by "don't track"). Returns True if it existed."""
        with self._lock, self._conn:
            cur = self._conn.execute("DELETE FROM sessions WHERE started_at = ?", (started_at,))
        return cur.rowcount > 0

    def get_session(self, started_at: str) -> SessionRow | None:
        with self._lock:
            row = self._conn.execute("SELECT * FROM sessions WHERE started_at = ?", (started_at,)).fetchone()
        return _to_row(row) if row else None

    def unsynced(self, limit: int = 200) -> list[SessionRow]:
        """Oldest-first rows that still need uploading."""
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM sessions WHERE synced = 0 ORDER BY id LIMIT ?", (limit,)
            ).fetchall()
        return [_to_row(r) for r in rows]

    def mark_synced(self, rows: Iterable[SessionRow]) -> int:
        """Mark rows synced unless they changed since they were read."""
        pairs = [(r.id, r.rev) for r in rows]
        with self._lock, self._conn:
            cur = self._conn.executemany(
                "UPDATE sessions SET synced = 1 WHERE id = ? AND rev = ?", pairs
            )
        return cur.rowcount if cur.rowcount >= 0 else 0

    def quarantine(self, rows: Iterable[SessionRow]) -> int:
        """Mark rows the server rejected (``synced = -1``) so they stop blocking uploads."""
        pairs = [(r.id, r.rev) for r in rows]
        with self._lock, self._conn:
            cur = self._conn.executemany(
                "UPDATE sessions SET synced = -1 WHERE id = ? AND rev = ?", pairs
            )
        return cur.rowcount if cur.rowcount >= 0 else 0

    def quarantined(self) -> list[SessionRow]:
        with self._lock:
            rows = self._conn.execute("SELECT * FROM sessions WHERE synced = -1 ORDER BY id").fetchall()
        return [_to_row(r) for r in rows]

    def all_sessions(self) -> list[SessionRow]:
        """Every row, oldest first (diagnostics and tests)."""
        with self._lock:
            rows = self._conn.execute("SELECT * FROM sessions ORDER BY started_at").fetchall()
        return [_to_row(r) for r in rows]

    def purge_synced_older_than(self, days: int = 90, now: datetime | None = None) -> int:
        """Delete synced rows whose ``ended_at`` is older than ``days``."""
        now = now or datetime.now(timezone.utc)
        cutoff = (now - timedelta(days=days)).strftime("%Y-%m-%dT%H:%M:%SZ")
        with self._lock, self._conn:
            cur = self._conn.execute(
                "DELETE FROM sessions WHERE synced = 1 AND ended_at < ?", (cutoff,)
            )
        return cur.rowcount

    def count(self) -> int:
        with self._lock:
            return int(self._conn.execute("SELECT COUNT(*) FROM sessions").fetchone()[0])

    # -- kv ------------------------------------------------------------------

    def get_kv(self, key: str, default: str | None = None) -> str | None:
        with self._lock:
            row = self._conn.execute("SELECT value FROM kv WHERE key = ?", (key,)).fetchone()
        return row[0] if row else default

    def set_kv(self, key: str, value: str) -> None:
        with self._lock, self._conn:
            self._conn.execute(
                "INSERT INTO kv (key, value) VALUES (?, ?) "
                "ON CONFLICT (key) DO UPDATE SET value = excluded.value",
                (key, value),
            )

    def delete_kv_prefix(self, prefix: str, keep: str = "") -> None:
        """Drop every kv key starting with ``prefix`` except ``keep`` (e.g. yesterday's ``echo:<date>``)."""
        escaped = prefix.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        with self._lock, self._conn:
            self._conn.execute("DELETE FROM kv WHERE key LIKE ? ESCAPE '\\' AND key <> ?", (escaped + "%", keep))

    def device_id(self) -> str:
        """Stable per-installation id, generated once."""
        existing = self.get_kv("device_id")
        if existing:
            return existing
        fresh = str(uuid.uuid4())
        self.set_kv("device_id", fresh)
        return fresh


def read_kv(path: Path | str, keys: Iterable[str]) -> dict[str, str]:
    """Read some kv values from another process's tracker.db, read-only; {} when it cannot.

    The setup window uses it for the tracker's status ("Śledzę od", last Archive save)
    without a file of its own and without ever writing to the tracker's database.
    """
    keys = list(keys)
    try:
        if not Path(path).exists():
            return {}
        conn = sqlite3.connect(Path(path).resolve().as_uri() + "?mode=ro", uri=True, timeout=1.0)
        try:
            marks = ",".join("?" * len(keys))
            return dict(conn.execute(f"SELECT key, value FROM kv WHERE key IN ({marks})", keys).fetchall())
        finally:
            conn.close()
    except sqlite3.Error:
        return {}


def _to_row(row: sqlite3.Row) -> SessionRow:
    return SessionRow(
        id=row["id"], device_id=row["device_id"], app=row["app"], app_key=row["app_key"],
        window_title=row["window_title"], started_at=row["started_at"], ended_at=row["ended_at"],
        seconds=row["seconds"], idle=bool(row["idle"]), local_date=row["local_date"],
        synced=row["synced"] == 1, quarantined=row["synced"] == -1, rev=row["rev"],
    )
