"""
Application Configuration
==========================
Reads environment variables (from .env or shell).
"""

from __future__ import annotations
from pydantic import model_validator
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
    auth_token_ttl_seconds: int = 24 * 60 * 60
    auth_cookie_secure: bool = False
    auth_demo_enabled: bool = False
    auth_rate_limit: int = 10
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
    # The base budget grows with page count, since billing pages are extracted one call each
    provider_calls_per_page: int = 1
    provider_output_tokens_per_page: int = 2048
    task_time_limit_seconds: int = 60 * 60
    # Run the outbox dispatcher as a thread of the API process (single-container hosts)
    embedded_dispatcher: bool = False

    @model_validator(mode="after")
    def production_security(self):
        if self.app_env == "production":
            origins = [v.strip() for v in self.allowed_origins.split(",")]
            if not self.auth_cookie_secure or not origins or any(not v.startswith("https://") or "*" in v for v in origins):
                raise ValueError("Production requires secure cookies and explicit HTTPS origins.")
            if not self.database_url.startswith("postgresql+psycopg://") or self.document_store != "s3" or not self.s3_bucket:
                raise ValueError("Production requires PostgreSQL and configured private S3 storage.")
            if len(self.metrics_token) < 32:
                raise ValueError("Production requires a monitoring token of at least 32 characters.")
            if self.auth_demo_enabled:
                raise ValueError("Demo authentication cannot be enabled in production.")
        return self


settings = Settings()
