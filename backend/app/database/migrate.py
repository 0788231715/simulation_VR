"""Brings the database schema up to date with Alembic at start-up.

- A database made before migrations existed (it has training_sessions but no alembic_version) is stamped at the
  baseline revision first, so its rows are kept.
- If any migration is pending and the database is a file, it is copied to <name>.bak-<UTC time> first.
"""
import shutil
from datetime import datetime, timezone
from pathlib import Path

from alembic import command
from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy import create_engine, inspect

BACKEND = Path(__file__).resolve().parents[2]


def sync_url(url: str) -> str:
    return url.replace("+aiosqlite", "")


def alembic_config(url: str) -> Config:
    cfg = Config(str(BACKEND / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND / "migrations"))
    cfg.set_main_option("sqlalchemy.url", sync_url(url))
    return cfg


def sqlite_file(url: str) -> Path | None:
    u = sync_url(url)
    if not u.startswith("sqlite:///") or ":memory:" in u:
        return None
    return Path(u[len("sqlite:///"):])


def upgrade(url: str, backup: bool = True) -> dict:
    cfg = alembic_config(url)
    head = ScriptDirectory.from_config(cfg).get_current_head()
    engine = create_engine(sync_url(url))
    with engine.connect() as conn:
        tables = set(inspect(conn).get_table_names())
        current = MigrationContext.configure(conn).get_current_revision()
    engine.dispose()
    legacy = "training_sessions" in tables and "alembic_version" not in tables
    if legacy:
        current = "0001"
    out = {"from": current, "to": head, "backup": None, "legacy": legacy}
    if current == head:
        return out
    f = sqlite_file(url)
    if backup and f and f.exists() and tables:
        stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
        dest = f.with_name(f"{f.name}.bak-{stamp}")
        shutil.copy2(f, dest)
        out["backup"] = str(dest)
    if legacy:
        command.stamp(cfg, "0001")
    command.upgrade(cfg, "head")
    return out
