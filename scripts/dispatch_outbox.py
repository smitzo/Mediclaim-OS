"""Run independently of Celery/Redis so broker recovery can republish intents."""
import argparse
import signal
import sys
import threading
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.workers.dispatcher import dispatch_until


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--once", action="store_true")
    args = parser.parse_args()
    stop = threading.Event()
    signal.signal(signal.SIGTERM, lambda *_: stop.set())
    signal.signal(signal.SIGINT, lambda *_: stop.set())
    dispatch_until(stop, once=args.once)


if __name__ == "__main__": main()
