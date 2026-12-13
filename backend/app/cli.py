"""Command-line tasks for the server's operator.

  python -m app.cli create-user <username> --role instructor [--name "Display name"]
  python -m app.cli migrate

Run from the backend folder with the virtual environment active. The password is asked for twice and never
echoed; with --password-stdin it is read from standard input instead (for scripts).
"""
import argparse
import asyncio
import getpass
import sys

from sqlalchemy import select

from app.auth.security import hash_password, password_problem
from app.config import settings
from app.database.migrate import upgrade


async def _create(username: str, role: str, name: str, password: str) -> int:
    from app.database.session import SessionLocal, engine
    from app.models.platform import User

    async with SessionLocal() as db:
        if (await db.execute(select(User).where(User.username == username))).scalar_one_or_none():
            print(f"An account named {username!r} already exists.", file=sys.stderr)
            return 1
        db.add(User(username=username, display_name=name, role=role, password_hash=hash_password(password), active=True))
        await db.commit()
    await engine.dispose()
    print(f"Created {role} account {username!r}.")
    return 0


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="python -m app.cli")
    sub = ap.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("create-user", help="create an instructor or trainee account")
    c.add_argument("username")
    c.add_argument("--role", choices=["instructor", "trainee"], default="instructor")
    c.add_argument("--name", default="")
    c.add_argument("--password-stdin", action="store_true")
    sub.add_parser("migrate", help="bring the database schema up to date")
    a = ap.parse_args(argv)

    r = upgrade(settings.database_url, settings.backup_before_migrate)
    if r["from"] != r["to"]:
        print(f"Database migrated {r['from']} -> {r['to']}" + (f" (backup: {r['backup']})" if r["backup"] else ""))
    if a.cmd == "migrate":
        print("Schema is up to date.")
        return 0
    if a.password_stdin:
        pw = sys.stdin.readline().rstrip("\n")
    else:
        pw = getpass.getpass("Password: ")
        if getpass.getpass("Repeat password: ") != pw:
            print("The passwords do not match.", file=sys.stderr)
            return 1
    if p := password_problem(pw):
        print(p, file=sys.stderr)
        return 1
    return asyncio.run(_create(a.username, a.role, a.name, pw))


if __name__ == "__main__":
    raise SystemExit(main())
