"""Outbox dispatcher loop: publishes accepted jobs and expires stale attempts.

It reads only the database and the broker, so it can republish intents after
a broker outage. Compose runs it as its own process (scripts/dispatch_outbox.py).
A small single-container host sets EMBEDDED_DISPATCHER=true to run it as a
thread of the API process instead, saving one Python interpreter's memory.
"""
import logging
import threading

logger = logging.getLogger(__name__)


def dispatch_until(stop: threading.Event, interval_seconds: float = 2.0, once: bool = False) -> None:
    from app.services.attempts import AttemptService
    from app.services.storage import storage
    from app.workers.tasks import process_claim_job

    while not stop.is_set():
        try:
            AttemptService(storage).reconcile()
            storage.dispatch_outbox(process_claim_job.delay)
        except Exception:
            logger.error("Outbox dispatch failed; will retry.")
        if once:
            return
        stop.wait(interval_seconds)


class EmbeddedDispatcher:
    """Runs dispatch_until in a daemon thread for the life of the API process."""

    def __init__(self, interval_seconds: float = 2.0) -> None:
        self._stop = threading.Event()
        self._thread = threading.Thread(target=dispatch_until, args=(self._stop, interval_seconds),
                                        name="outbox-dispatcher", daemon=True)

    def start(self) -> None:
        self._thread.start()

    def stop(self, timeout: float = 10.0) -> None:
        self._stop.set()
        self._thread.join(timeout)
