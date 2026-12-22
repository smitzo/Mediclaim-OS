"""
Application Configuration
==========================
Reads environment variables (from .env or shell).
"""

from __future__ import annotations
from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # LLM provider
    llm_provider: str = "openai"
    openai_api_key: str = ""
    openai_model: str = "gpt-4o-mini"
    google_api_key: str = ""
    gemini_model: str = "gemini-3-flash-preview"

    # App
    app_env: str = "development"
    log_level: str = "INFO"
    metrics_token: str = ""
    data_dir: str = "data"
    database_url: str = ""
    # local (DATA_DIR), database (PDFs in the SQL database, for hosts without a persistent disk) or s3
    document_store: str = "local"
    s3_bucket: str = ""
    s3_endpoint_url: str = ""
    s3_region: str = "us-east-1"
    allowed_origins: str = "http://localhost:3000,http://127.0.0.1:3000"
    max_upload_bytes: int = 200 * 1024 * 1024
    max_pdf_pages: int = 500
    max_request_bytes: int = 220 * 1024 * 1024
    max_batch_files: int = 20
    max_batch_bytes: int = 200 * 1024 * 1024
    max_render_pixels: int = 20_000_000
    max_page_text_chars: int = 100_000
    # Numeric dates: DMY (India default), MDY, or STRICT to flag dates readable both ways
    date_order: str = "DMY"
    max_tenant_active_jobs: int = 20
    max_tenant_storage_bytes: int = 1024 * 1024 * 1024
    max_tenant_jobs_per_day: int = 1000
    # Across all companies, so open registration cannot run up the provider bill. 0 disables it.
    max_total_jobs_per_day: int = 0
    max_manual_retries: int = 5
    auth_token_ttl_seconds: int = 24 * 60 * 60
    auth_cookie_secure: bool = False
    auth_demo_enabled: bool = False
    # Failed sign-ins per account, and attempts per client address, in one window
    auth_rate_limit: int = 10
    # The client address comes from a header a direct caller can forge, so the address the
    # nearest proxy saw is limited too. It can be shared by many visitors, hence the higher limit.
    auth_network_rate_limit: int = 200
    auth_rate_window_seconds: int = 300

    # Distributed worker
    celery_broker_url: str = "redis://localhost:6379/0"
    celery_result_backend: str = "redis://localhost:6379/1"
    worker_concurrency: int = 2
    worker_lease_seconds: int = 120
    processing_max_attempts: int = 3
    processing_deadline_seconds: int = 3600
    retry_base_seconds: int = 2
    provider_max_calls: int = 12
    # In-call retries for provider 429/5xx before the attempt fails (and is retried as a whole)
    provider_retry_attempts: int = 2
    provider_max_output_tokens: int = 16000
    # Billing pages of one claim sent to the provider at the same time
    provider_parallel_pages: int = 4
    # The base budget grows with page count, since billing pages are extracted one call each
    provider_calls_per_page: int = 1
    provider_output_tokens_per_page: int = 2048
    task_time_limit_seconds: int = 60 * 60
    # Publish again when a job is still queued this long after its message was sent
    republish_after_seconds: int = 600
    dispatch_interval_seconds: float = 2.0
    # With no unfinished work the dispatcher slows to this interval, so a serverless database can sleep
    dispatch_idle_seconds: float = 30.0
    # Run the outbox dispatcher as a thread of the API process (single-container hosts)
    embedded_dispatcher: bool = False

    @field_validator("database_url")
    @classmethod
    def use_psycopg(cls, value: str) -> str:
        """Accept the URL as hosts print it (Neon, Render): postgres:// or postgresql://."""
        value = value.strip()
        for prefix in ("postgres://", "postgresql://"):
            if value.startswith(prefix):
                return "postgresql+psycopg://" + value.removeprefix(prefix)
        return value

    @model_validator(mode="after")
    def production_security(self):
        if self.app_env == "production":
            origins = [v.strip() for v in self.allowed_origins.split(",")]
            if not self.auth_cookie_secure or not origins or any(not v.startswith("https://") or "*" in v for v in origins):
                raise ValueError("Production requires secure cookies and explicit HTTPS origins.")
            if not self.database_url.startswith("postgresql+psycopg://"):
                raise ValueError("Production requires PostgreSQL.")
            if self.document_store not in {"database", "s3"} or (self.document_store == "s3" and not self.s3_bucket):
                raise ValueError("Production requires DOCUMENT_STORE=database, or s3 with a private bucket.")
            if len(self.metrics_token) < 32:
                raise ValueError("Production requires a monitoring token of at least 32 characters.")
        return self


settings = Settings()
