import logging
import secrets
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    app_name: str = "NeuroAI - Neonatal EEG Platform"

    # MongoDB
    mongodb_url: str = "mongodb://127.0.0.1:27017"
    mongodb_database: str = "neuroai"

    # Authentication
    jwt_secret: str = "replace-this-with-a-long-random-secret"
    jwt_expire_minutes: int = 240

    # Files
    upload_dir: str = str(BACKEND_DIR / "uploads")
    report_dir: str = str(BACKEND_DIR / "reports")
    max_upload_size_mb: int = 500

    frontend_origins: str = "http://localhost:5173"
    public_url: str = "http://127.0.0.1:8000"
    timezone: str = "Asia/Kolkata"

    # Trained model checkpoint
    model_path: str = ""

    # Email. With no SMTP_HOST, messages are printed in the server window.
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from: str = ""

    # Optional language model for the parent assistant. Without a key, it uses
    # the built-in glossary only and nothing leaves this computer.
    anthropic_api_key: str = ""
    assistant_model: str = "claude-haiku-5-5"

    # Optional JSON list for video calls between different networks,
    # e.g. [{"urls":"turn:example.org","username":"u","credential":"p"}]
    ice_servers: str = "[]"

    model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", extra="ignore")


settings = Settings()


def stored_file(path):
    """A stored file, also after the whole project folder was moved or copied."""
    path = Path(path)
    if path.is_file():
        return path
    for folder in (settings.upload_dir, Path(settings.upload_dir) / "documents",
                   settings.report_dir):
        if (Path(folder) / path.name).is_file():
            return Path(folder) / path.name
    return path

# The placeholder is public, so never sign with it. A random secret is safe but
# signs everyone out on restart; set JWT_SECRET in .env to avoid that.
if settings.jwt_secret.startswith("replace-this") or len(settings.jwt_secret) < 32:
    settings.jwt_secret = secrets.token_urlsafe(48)
    logging.getLogger("neuroai").warning("JWT_SECRET is not set; using a temporary one.")
