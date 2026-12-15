from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

from app.config import settings

engine = create_async_engine(settings.database_url)
SessionLocal = async_sessionmaker(engine, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


async def get_db():
    async with SessionLocal() as session:
        yield session


async def init_db():
    """Apply schema migrations (Alembic). Replaces create_all; existing databases are kept and backed up first."""
    import asyncio
    import logging

    import app.models.foundation  # noqa: F401  (registers the tables)
    import app.models.platform  # noqa: F401
    import app.models.session  # noqa: F401
    import app.models.training  # noqa: F401
    import app.models.personnel  # noqa: F401
    import app.models.logistics  # noqa: F401
    import app.models.support  # noqa: F401
    import app.models.humanitarian  # noqa: F401
    import app.models.comms  # noqa: F401
    import app.models.analytics  # noqa: F401
    import app.models.overview  # noqa: F401
    from app.database.migrate import upgrade

    result = await asyncio.to_thread(upgrade, settings.database_url, settings.backup_before_migrate)
    if result["from"] != result["to"]:
        logging.getLogger("tacsim").warning("Database migrated %s -> %s (backup: %s)", result["from"], result["to"], result["backup"])
