"""Celery application for distributed claim processing."""

from __future__ import annotations

from celery import Celery

from app.core.config import settings


celery_app = Celery(
    "document_processor",
    broker=settings.celery_broker_url,
    backend=settings.celery_result_backend,
    include=["app.workers.tasks"],
)

celery_app.conf.update(
    task_serializer="json",
    result_serializer="json",
    accept_content=["json"],
    timezone="UTC",
    enable_utc=True,
    task_track_started=True,
    task_time_limit=settings.task_time_limit_seconds,
    worker_prefetch_multiplier=1,
    task_acks_late=True,
    # Results are committed to SQL by the task; storing them in Redis only uses broker memory.
    task_ignore_result=True,
)
