"""Alembic environment: synchronous SQLite connection, batch mode for ALTER TABLE on SQLite."""
from alembic import context
from sqlalchemy import create_engine

from app.config import settings
from app.database.migrate import sync_url

config = context.config
url = config.get_main_option("sqlalchemy.url") or sync_url(settings.database_url)


def run():
    if context.is_offline_mode():
        context.configure(url=url, render_as_batch=True, literal_binds=True)
        with context.begin_transaction():
            context.run_migrations()
        return
    engine = create_engine(url)
    with engine.connect() as conn:
        context.configure(connection=conn, render_as_batch=True)
        with context.begin_transaction():
            context.run_migrations()
    engine.dispose()


run()
