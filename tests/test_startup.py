def test_application_starts(client):
    assert client.get("/health").json() == {"status": "ok"}
    assert client.get("/openapi.json").status_code == 200


def test_queueing_claims_does_not_load_the_extraction_pipeline():
    import subprocess
    import sys
    code = ("import sys, app.main, app.workers.dispatcher, app.workers.tasks as tasks\n"
            "heavy = {'langgraph', 'google.genai', 'app.core.graph'}\n"
            "assert not heavy & set(sys.modules), heavy & set(sys.modules)\n"
            "tasks.load_pipeline()\n"
            "assert 'app.core.graph' in sys.modules")
    done = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True)
    assert done.returncode == 0, done.stderr
