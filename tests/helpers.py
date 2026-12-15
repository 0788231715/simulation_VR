"""Test helpers: create accounts directly in the test database."""
from contextlib import closing
import os
import sqlite3
from datetime import datetime, timezone

from app.auth.security import hash_password

PASSWORD = "correct horse battery"


def migration_head() -> str:
    """The newest migration revision (file names start with it)."""
    from pathlib import Path
    return sorted(p.name[:4] for p in (Path(__file__).resolve().parents[1] / "backend" / "migrations" / "versions").glob("0*.py"))[-1]


def db_path() -> str:
    return os.environ["TACSIM_DATABASE_URL"].split(":///", 1)[1]


def make_user(username: str, role: str, password: str = PASSWORD, department_id: int | None = None) -> int:
    with closing(sqlite3.connect(db_path())) as db, db:
        row = db.execute("SELECT id FROM users WHERE username = ?", (username,)).fetchone()
        if row:
            return row[0]
        cur = db.execute("INSERT INTO users (username, display_name, role, password_hash, active, created_at, department_id) VALUES (?, ?, ?, ?, 1, ?, ?)",
                         (username, username.title(), role, hash_password(password), datetime.now(timezone.utc).isoformat(" "), department_id))
        return cur.lastrowid
