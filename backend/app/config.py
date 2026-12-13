from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # Override with a .env file, e.g. TACSIM_DATABASE_URL=sqlite+aiosqlite:///./other.db
    database_url: str = "sqlite+aiosqlite:///./tacsim.db"
    model_config = SettingsConfigDict(env_file=".env", env_prefix="TACSIM_")


settings = Settings()
