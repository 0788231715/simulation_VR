from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # Override with a .env file or TACSIM_* environment variables, e.g. TACSIM_DATABASE_URL=sqlite+aiosqlite:///./other.db
    database_url: str = "sqlite+aiosqlite:///./tacsim.db"
    # Browsers may call the API only from the same origin as the server, plus these (the Vite dev server).
    cors_origins: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]
    # Login sessions
    session_hours: int = 12
    cookie_secure: bool = False  # set true when the server is behind HTTPS
    # Copy the database file before applying schema migrations
    backup_before_migrate: bool = True
    model_config = SettingsConfigDict(env_file=".env", env_prefix="TACSIM_")


settings = Settings()
