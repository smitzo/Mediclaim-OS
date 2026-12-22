import threading
import time

from app.services import attempts, storage as storage_module
from app.workers import dispatcher


def _record(monkeypatch, calls, fail_first=False):
    class Attempts:
        def __init__(self, _storage): pass

        def reconcile(self):
            calls.append("reconcile")
            if fail_first and calls.count("reconcile") == 1:
                raise ConnectionError("database briefly unavailable")

    monkeypatch.setattr(attempts, "AttemptService", Attempts)
    monkeypatch.setattr(storage_module.storage, "dispatch_outbox", lambda publish: calls.append("dispatch") or 0)


def test_dispatch_once_reconciles_then_publishes(monkeypatch):
    calls = []
    _record(monkeypatch, calls)
    dispatcher.dispatch_until(threading.Event(), once=True)
    assert calls == ["reconcile", "dispatch"]


def test_embedded_dispatcher_keeps_running_after_an_error_and_stops(monkeypatch):
    calls = []
    _record(monkeypatch, calls, fail_first=True)
    monkeypatch.setattr(dispatcher.settings, "dispatch_idle_seconds", 0)
    embedded = dispatcher.EmbeddedDispatcher(interval_seconds=0.01)
    embedded.start()
    deadline = time.monotonic() + 2
    while calls.count("dispatch") < 2 and time.monotonic() < deadline:
        time.sleep(0.01)
    embedded.stop(timeout=1)
    assert calls.count("dispatch") >= 2
    assert not embedded._thread.is_alive()


def test_api_runs_the_dispatcher_only_when_embedded(monkeypatch):
    from fastapi.testclient import TestClient

    from app import main

    started = []

    class Fake:
        def start(self): started.append("start")
        def stop(self): started.append("stop")

    monkeypatch.setattr(dispatcher, "EmbeddedDispatcher", Fake)
    for enabled, expected in [(False, []), (True, ["start", "stop"])]:
        started.clear()
        monkeypatch.setattr(main.settings, "embedded_dispatcher", enabled)
        with TestClient(main.app):
            pass
        assert started == expected
