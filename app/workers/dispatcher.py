"""Outbox dispatcher loop: publishes accepted jobs and expires stale attempts.

It reads only the database and the broker, so it can republish intents after
a broker outage. Compose runs it as its own process (scripts/dispatch_outbox.py).
A small single-container host sets EMBEDDED_DISPATCHER=true to run it as a
thread of the API process instead, saving one Python interpreter's memory.
"""
import logging
import threading
import time

from app.core.config import settings

logger = logging.getLogger(__name__)
_wake = threading.Event()


def wake() -> None:
    """Return an idle dispatcher in this process to its normal pace (a job was just accepted)."""
    _wake.set()


def dispatch_until(stop: threading.Event, interval_seconds: float | None = None, once: bool = False) -> None:
    from app.services.attempts import AttemptService
    from app.services.storage import storage
    from app.workers.tasks import process_claim_job

    busy = settings.dispatch_interval_seconds if interval_seconds is None else interval_seconds
    while not stop.is_set():
        _wake.clear()
        delay = busy
        try:
            AttemptService(storage).reconcile()
            storage.dispatch_outbox(process_claim_job.delay)
            if not storage.has_unfinished_jobs():
                delay = max(busy, settings.dispatch_idle_seconds)
        except Exception as exc:
            logger.error("Outbox dispatch failed (%s); will retry.", type(exc).__name__)
        if once:
            return
        _pause(stop, delay)


def _pause(stop: threading.Event, seconds: float) -> None:
    deadline = time.monotonic()+seconds
    while not _wake.is_set() and (remaining := deadline-time.monotonic()) > 0:
        if stop.wait(min(1.0, remaining)): return


class EmbeddedDispatcher:
    """Runs dispatch_until in a daemon thread for the life of the API process."""

    def __init__(self, interval_seconds: float | None = None) -> None:
        self._stop = threading.Event()
        self._thread = threading.Thread(target=dispatch_until, args=(self._stop, interval_seconds),
                                        name="outbox-dispatcher", daemon=True)

    def start(self) -> None:
        self._thread.start()

    def stop(self, timeout: float = 10.0) -> None:
        self._stop.set()
        self._thread.join(timeout)
