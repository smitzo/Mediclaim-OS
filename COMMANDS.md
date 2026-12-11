# Local commands

Run each Bash block from the **repository root**, including in new terminals. For the public demo, start with the frontend. For real uploads, run the frontend plus **one** backend option below. The API uses port 8000 and the frontend uses port 3000.

## Run the frontend and public demo

Use Node.js 22 and npm. The committed lockfile is in `frontend/`.

```bash
npm --prefix frontend ci
npm --prefix frontend run dev
```

Open [the public demo](http://localhost:3000/demo), select the sample and click **Run demo**. The PDF, page previews and matching JSON ship with the frontend. To upload a different PDF, open [the workspace](http://localhost:3000/workspace) after starting a backend and register a local company account. Use `localhost` for both services so the browser sends the session cookies correctly. The frontend defaults to `http://localhost:8000`. For a custom API address, set `NEXT_PUBLIC_API_BASE_URL` in `frontend/.env.local` and restart Next.js.

## Option A — run the backend with Docker Compose

Requires Docker with Compose and OpenSSL. On first setup, this block uses the example settings, clears the example provider keys for offline processing and generates a local PostgreSQL password. It preserves an existing `.env`. If using an existing file, ensure it has a unique, URL-safe `POSTGRES_PASSWORD` and blank provider keys for an offline run.

```bash
if [ ! -e .env ]; then
  (
    umask 077
    password=$(openssl rand -hex 24) &&
    sed -e "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$password/" \
        -e 's/^OPENAI_API_KEY=.*/OPENAI_API_KEY=/' \
        -e 's/^GOOGLE_API_KEY=.*/GOOGLE_API_KEY=/' .env.example > .env
  )
fi
docker compose config --quiet
docker compose up --build -d
docker compose ps -a
```

PostgreSQL stores records, Redis carries tasks, and the one-shot `migrate` service should exit with code 0. The API, worker and dispatcher use the same database and document volume. Only the API publishes a host port. Wait until it is healthy before uploading.

```bash
docker compose logs --tail=50 migrate api worker dispatcher
docker compose exec redis redis-cli ping
docker compose exec postgres pg_isready -U claims -d claims
docker compose exec api alembic current
```

To follow a submitted job, stream the logs. Press Ctrl-C to leave the log viewer.

```bash
docker compose logs -f api worker dispatcher
```

Stop the stack with the following command. Its named volumes are kept for the next run.

```bash
docker compose down
```

## Option B — run the backend processes on the host

Install Python 3.12 and use the development lockfile to include pytest and the fixture tools. The following blocks use the virtual environment's executables directly so each works in a fresh terminal.

```bash
python3.12 -m venv .venv
.venv/bin/python -m pip install --require-hashes -r requirements-dev.lock
```

With the development defaults, the API creates SQLite records and private PDF storage under `data/`. A root `.env` is optional. If one exists, use `APP_ENV=development`, `DOCUMENT_STORE=local`, a blank `DATABASE_URL` for SQLite, and blank provider keys for offline processing. Keep the same settings and working directory for all three Python processes.

**Terminal 1, Redis.** If a local Redis is already listening on 6379, use it. Otherwise this command starts a loopback-only Redis for the worker and dispatcher. Leave it running.

```bash
docker run --rm -p 127.0.0.1:6379:6379 redis:7-alpine
```

**Terminal 2, API**

```bash
.venv/bin/uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

**Terminal 3, worker**

```bash
.venv/bin/celery -A app.workers.celery_app.celery_app worker --loglevel=INFO --concurrency=2
```

**Terminal 4, dispatcher**

```bash
.venv/bin/python scripts/dispatch_outbox.py
```

Stop foreground processes with Ctrl-C. The synchronous `POST /api/process` path needs only the API and its storage. Queued uploads in the workspace use Redis and the worker, and the dispatcher recovers unpublished work and expired worker attempts.

### If ports 3000 or 8000 are in use

For the native backend, these two commands run the API and frontend on 8020 and 3020. Run them in separate terminals, alongside the same Redis, worker and dispatcher. Open [the alternate workspace](http://localhost:3020/workspace) and use port 8020 in the API checks below.

```bash
ALLOWED_ORIGINS=http://localhost:3020 .venv/bin/uvicorn main:app --reload --host 127.0.0.1 --port 8020
```

```bash
NEXT_PUBLIC_API_BASE_URL=http://localhost:8020 npm --prefix frontend run dev -- --port 3020
```

## Check the API and process a fictional PDF

```bash
curl -fsS http://localhost:8000/health/live
curl -fsS http://localhost:8000/health/ready
curl -fsS http://localhost:8000/metrics
```

Liveness returns `{"status":"ok"}`. Readiness checks the database, broker and document store. If it returns HTTP 503, use `curl -sS http://localhost:8000/health/ready` to see which check failed. Browse [the API schema](http://localhost:8000/docs) for request and response formats.

For an end-to-end check with either backend, register a local company at `/workspace`, then paste this block. It uses the Python environment from Option B and prompts for that account's credentials. It signs in, uploads the bundled fictional PDF, polls a queued job for up to two minutes, prints its result status and review reasons, and signs out. A configured provider will be used for this upload.

```bash
.venv/bin/python - <<'PY'
import time
from getpass import getpass
from pathlib import Path

import httpx

pdf = Path("frontend/public/demo/sample-medical-claim.pdf")
with httpx.Client(base_url="http://localhost:8000", timeout=30) as api:
    token = api.get("/api/auth/csrf").raise_for_status().json()["csrf_token"]
    username = getpass("Workspace username: ")
    password = getpass("Workspace password: ")
    login = api.post("/api/auth/sign-in", headers={"X-CSRF-Token": token},
                     json={"username": username, "password": password})
    api.headers["X-CSRF-Token"] = login.raise_for_status().json()["csrf_token"]
    try:
        with pdf.open("rb") as stream:
            submit = api.post("/api/claims", data={"claim_id": "local-smoke"},
                              files={"file": (pdf.name, stream, "application/pdf")})
        job_id = submit.raise_for_status().json()["job"]["job_id"]
        print("Job ID:", job_id)
        path = f"/api/claims/{job_id}"
        deadline = time.monotonic() + 120
        while time.monotonic() < deadline:
            job = api.get(path).raise_for_status().json()
            if job["status"] not in {"queued", "processing"}:
                print("Job:", job["status"], "Review required:", job["review_required"])
                if job["status"] != "failed":
                    result = api.get(path + "/result").raise_for_status().json()
                    print("Result:", result["status"])
                    print("Quality:", result["processing_summary"]["quality"])
                break
            time.sleep(2)
        else:
            print("Still processing. Follow this job in the workspace:", job_id)
    finally:
        api.post("/api/auth/sign-out").raise_for_status()
PY
```

## Run the backend tests

Use the Python setup from Option B. The ordinary suite uses local fixtures and provider stubs. The PostgreSQL-specific test skips unless you supply a dedicated test database.

```bash
.venv/bin/python -m compileall -q app scripts main.py
APP_ENV=development DATABASE_URL='' DOCUMENT_STORE=local .venv/bin/python -m pytest -q
.venv/bin/python scripts/check_showcase.py
.venv/bin/python scripts/check_secrets.py
```

Use this smaller group when working on extraction, evidence or retries.

```bash
.venv/bin/python -m pytest -q tests/test_pipeline_integration.py tests/test_billing_documents.py tests/test_evidence.py tests/test_provider_contract.py tests/test_outbox.py
```

To run the PostgreSQL test locally, the following starts a disposable PostgreSQL 16 container on an available loopback port, migrates its database, runs the repository round trip and stops that container. Its temporary database is discarded when the block exits. Requires Docker, OpenSSL and the Python environment.

```bash
(
  set -eu
  POSTGRES_PASSWORD=$(openssl rand -hex 24)
  export POSTGRES_PASSWORD
  pg=$(docker run -d --rm -p 127.0.0.1::5432 -e POSTGRES_PASSWORD \
       -e POSTGRES_USER=claims -e POSTGRES_DB=claims_test postgres:16-alpine)
  trap 'docker stop "$pg" >/dev/null' EXIT
  for attempt in {1..60}; do
    if docker exec "$pg" pg_isready -h 127.0.0.1 -U claims -d claims_test >/dev/null; then break; fi
    sleep 1
  done
  address=$(docker port "$pg" 5432/tcp)
  export TEST_POSTGRES_URL="postgresql+psycopg://claims:$POSTGRES_PASSWORD@$address/claims_test"
  DATABASE_URL="$TEST_POSTGRES_URL" .venv/bin/alembic upgrade head
  DATABASE_URL='' DOCUMENT_STORE=local .venv/bin/python -m pytest -q tests/test_postgres.py
)
```

## Evaluate extraction quality

The first command checks deterministic components. The next two generate three specimen PDFs and their ground truth, then run the full pipeline offline even if a key is present in `.env`. Use a separate output folder for any fixtures you want to keep.

```bash
.venv/bin/python scripts/evaluate_quality.py
.venv/bin/python scripts/create_realistic_claims.py artifacts/realistic
OPENAI_API_KEY='' GOOGLE_API_KEY='' .venv/bin/python scripts/evaluate_realistic.py \
  artifacts/realistic --output artifacts/realistic/text-report.json
```

Read the field and page scores alongside the count of silent wrong answers. The default gate fails if a labelled field is wrong on a claim reported as `success`. For a paid model-backed comparison, configure the selected provider in the root `.env` (`LLM_PROVIDER=openai` and `OPENAI_API_KEY`, or `LLM_PROVIDER=gemini` and `GOOGLE_API_KEY`). Then run the same fixtures with a minimum field accuracy of 90%. The evaluator prints its mode at startup and exits nonzero on a gate failure.

```bash
.venv/bin/python scripts/evaluate_realistic.py artifacts/realistic \
  --min-field-accuracy 0.9 --output artifacts/realistic/model-report.json
```

The optional older sample-layout check requires Poppler's `pdfinfo` and the local 18-page `data/sample_data.pdf`. That source PDF is absent from a fresh clone. The realistic generator and showcase check above use repository inputs.

```bash
.venv/bin/python scripts/evaluate_sample_dataset.py
```

## Run the frontend tests

Install frontend dependencies as in the first section. Playwright starts the built Next.js app on port 3210 and exercises the landing page and prepared demo at desktop and mobile sizes. Build before running the browser tests.

```bash
npm --prefix frontend run typecheck
npm --prefix frontend run build
(cd frontend && npx playwright install chromium)
npm --prefix frontend run test:browser
```

On Linux, if Playwright reports missing system libraries, use `(cd frontend && npx playwright install --with-deps chromium)`. This project also supports running the suite with an existing Google Chrome installation.

```bash
PLAYWRIGHT_CHANNEL=chrome npm --prefix frontend run test:browser
```
