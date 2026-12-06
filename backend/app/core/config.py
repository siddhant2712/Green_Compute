from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

DEV_SECRET_KEY = "dev-only-insecure-key"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    PROJECT_NAME: str = "Green-Compute"
    # "production" turns on the safety checks in check_production_settings()
    ENVIRONMENT: str = "development"

    DATABASE_URL: str = "sqlite:///./greencompute.db"

    # Gemini
    GOOGLE_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-3.5-flash-lite"

    # HMAC key that signs certificates. Must be a long random value in production.
    SECRET_KEY: str = DEV_SECRET_KEY

    # Public URL of the frontend; certificate QR codes point at {FRONTEND_URL}/verify/<id>
    FRONTEND_URL: str = "http://localhost:3006"
    # Comma-separated list of origins allowed to call the API ("*" = any)
    ALLOWED_ORIGINS: str = "*"

    # Energy model: estimated data-centre energy per 1,000 tokens processed (Wh).
    # Used to turn a task's real token count into kWh. See README "How savings are calculated".
    ENERGY_WH_PER_1K_TOKENS: float = 0.3

    # Abuse protection for public demos: tasks one IP may submit per hour (0 = unlimited)
    RATE_LIMIT_PER_HOUR: int = 20

    # Run the paused-task worker inside the API process
    INTERNAL_WORKER: bool = True
    WORKER_INTERVAL_SECONDS: int = 60

    @field_validator("DATABASE_URL")
    @classmethod
    def normalise_postgres_url(cls, v: str) -> str:
        # Hosts such as Render hand out postgres:// URLs; SQLAlchemy needs the psycopg driver named.
        for prefix in ("postgres://", "postgresql://"):
            if v.startswith(prefix):
                return "postgresql+psycopg://" + v[len(prefix):]
        return v

    @property
    def is_production(self) -> bool:
        return self.ENVIRONMENT.lower() == "production"

    @property
    def allowed_origins(self) -> list[str]:
        return [o.strip().rstrip("/") for o in self.ALLOWED_ORIGINS.split(",") if o.strip()]

    @property
    def frontend_url(self) -> str:
        return self.FRONTEND_URL.rstrip("/")


def check_production_settings(s: "Settings") -> None:
    """Refuse to start a production server with settings that would make it insecure or fake."""
    if not s.is_production:
        return
    problems = []
    if s.SECRET_KEY == DEV_SECRET_KEY or len(s.SECRET_KEY) < 32:
        problems.append("SECRET_KEY must be set to a random value of at least 32 characters")
    if not s.GOOGLE_API_KEY:
        problems.append("GOOGLE_API_KEY must be set (otherwise tasks run on the mock model)")
    if "localhost" in s.FRONTEND_URL:
        problems.append("FRONTEND_URL must be the public frontend URL (used in certificate QR codes)")
    if problems:
        raise RuntimeError("Unsafe production settings: " + "; ".join(problems))


settings = Settings()
