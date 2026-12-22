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
    # A named queue, so another Celery app on the same Redis database cannot take these tasks.
    task_default_queue="mediclaim",
    # Submissions publish inside the request. If Redis is unreachable, give up quickly: the
    # outbox keeps the job and the dispatcher publishes it later.
    task_publish_retry_policy={"max_retries": 1, "interval_start": 0, "interval_step": 0.2, "interval_max": 0.2},
    broker_connection_retry_on_startup=True,
    broker_transport_options={
        "socket_connect_timeout": 5,
        "socket_keepalive": True,
        "health_check_interval": 30,
        # Longer than the longest task, or Redis redelivers it while it is still running.
        "visibility_timeout": settings.task_time_limit_seconds+300,
    },
    task_acks_late=True,
    # Results are committed to SQL by the task; storing them in Redis only uses broker memory.
    task_ignore_result=True,
)
