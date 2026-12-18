import logging
import secrets
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


# Backend directory:
# Frontend/backend/
BACKEND_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):

    app_name: str = "NeuroAI - Neonatal EEG Platform"

    # SQLite database
    database_url: str = (
        f"sqlite:///{(BACKEND_DIR / 'neuroai.db').as_posix()}"
    )

    # Authentication
    jwt_secret: str = "replace-this-with-a-long-random-secret"
    jwt_expire_minutes: int = 60

    # File storage
    upload_dir: str = str(BACKEND_DIR / "uploads")
    report_dir: str = str(BACKEND_DIR / "reports")

    # Maximum upload size
    max_upload_size_mb: int = 500

    # Demo account creation
    seed_demo_user: bool = False

    # React frontend
    frontend_origins: str = "http://localhost:5173"

    # Trained model checkpoint
    model_path: str = ""

    model_config = SettingsConfigDict(
        env_file=".env",
        extra="ignore",
    )


settings = Settings()

# The placeholder is public, so never sign with it. A random secret is safe but
# signs everyone out on restart; set JWT_SECRET in .env to avoid that.
if settings.jwt_secret.startswith("replace-this") or len(settings.jwt_secret) < 32:
    settings.jwt_secret = secrets.token_urlsafe(48)
    logging.getLogger("neuroai").warning("JWT_SECRET is not set; using a temporary one.")
