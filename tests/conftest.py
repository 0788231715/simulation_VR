"""Shared pytest setup.

- Puts backend/ on the import path so tests can `import app`.
- Points the app at a throwaway SQLite file BEFORE the app is imported, so tests
  never read or write the real backend/tacsim.db.
"""
import os
import pathlib
import sys
import tempfile

BACKEND = pathlib.Path(__file__).resolve().parents[1] / "backend"
sys.path.insert(0, str(BACKEND))

_tmp = tempfile.mkdtemp(prefix="tacsim-test-")
os.environ["TACSIM_DATABASE_URL"] = "sqlite+aiosqlite:///" + pathlib.Path(_tmp, "test.db").as_posix()
