# Claim Processing Pipeline

FastAPI + LangGraph service for medical claim PDF processing.

The backend operating guide is [docs/OPERATIONS.md](docs/OPERATIONS.md).
Customer production release remains blocked by unset acceptance thresholds and
outstanding staging checks.

This project accepts PDF claim documents, stores them as durable jobs, classifies each page into a document type, routes only the relevant pages to specialist extraction agents, and stores one aggregated JSON result per claim.

Video explanation: https://drive.google.com/file/d/1AT5ryQddgM56CS5ozJYVw5A70nFkQiWl/view

## Public demo showcase

The Next.js frontend opens the Mediclaim OS landing page at `/`, and the public
demo lives at `/demo`. Select the included fictional claim PDF and choose
**Run demo** to see its matching patient details, discharge summary, itemized
bill, source pages, and exportable JSON. The demo uses clearly
labeled prepared results and works without the backend or an account.

The existing authenticated dashboard remains at `/workspace` for real uploads,
processing, and review. To deploy the frontend on Vercel, set Root Directory to
`frontend`, use the Next.js preset, and keep the standard `npm ci` and
`npm run build` commands.

## Workflow

The LangGraph workflow follows this structure:

`START -> Segregator -> [ID Agent, Discharge Summary Agent, Itemized Bill Agent] -> Aggregator -> END`

### Node Responsibilities

- `Segregator`
  Classifies PDF pages into the required document types:
  `claim_forms`, `cheque_or_bank_details`, `identity_document`, `itemized_bill`, `discharge_summary`, `prescription`, `investigation_report`, `cash_receipt`, `other`

- `ID Agent`
  Processes only pages related to identity, claim forms, and bank details.
  Extracts patient, policy, and bank-related fields.

- `Discharge Summary Agent`
  Processes only discharge summary and prescription pages.
  Extracts diagnosis, admission/discharge dates, physician, and medication details.

- `Itemized Bill Agent`
  Processes only bill, receipt, and investigation pages.
  Extracts billing line items and totals.

- `Aggregator`
  Merges all outputs into one final API response.

## How It Works

### 1. API Input

The service exposes the asynchronous API:

- `POST /api/claims`
- `POST /api/claims/batch`
- `GET /api/claims`
- `GET /api/claims/{job_id}`
- `GET /api/claims/{job_id}/result`

It also keeps the original compatibility endpoint:

- `POST /api/process`

Inputs:

- `claim_id`: string
- `file`: PDF upload

Async output:

- job metadata with a `job_id`
- status transitions: `queued`, `processing`, `succeeded`, `partial`, `failed`
- `review_required` on the job, and result status `needs_review`, when the run finished but validation, evidence or quality gaps need a human (cleared when a review decision is saved)
- result JSON once processing is complete

Synchronous output:

- JSON with page classifications, extracted structured data, errors, and a processing summary.

### 2. Segregation

The segregator first extracts page text from the PDF and renders page images.

To improve reliability and memory use, segregation uses a hybrid strategy:

- local text heuristics first for obvious pages
- the configured LLM only for pages that are still ambiguous
- fallback page-level classification if a chunk fails
- lazy page rendering so hundreds of text-based invoice pages are not all converted to images

This reduces API usage and keeps the workflow stable for larger PDFs.

### 3. Page Routing

After classification, only relevant pages are sent to each extraction agent:

- `ID Agent` gets `claim_forms`, `cheque_or_bank_details`, `identity_document`
- `Discharge Agent` gets `discharge_summary`, `prescription`
- `Bill Agent` gets `itemized_bill`, `cash_receipt`, `investigation_report`

This follows the assignment rule that extraction agents should not process the whole PDF.

### 4. Extraction

Each extraction agent is model-first:

- the configured LLM reads the full text of the agent's pages (images too for pages without a text layer)
- regex rules are a fallback when no provider is configured or the call fails, and such results always require review

### 5. Aggregation

The aggregator combines:

- page classifications
- extracted identity data
- extracted discharge summary data
- extracted bill data
- processing summary
- error list

Then it returns one final `ClaimResponse`.

## Project Structure

```text
app/
  agents/
    segregator.py
    id_agent.py
    discharge_agent.py
    bill_agent.py
    aggregator.py
  api/
    routes.py
  core/
    graph.py
    schemas.py
    config.py
  utils/
    llm_client.py
    pdf_utils.py
    text_extractors.py
main.py
requirements.txt
```

## Tech Stack

- FastAPI
- LangGraph
- Pydantic
- PyMuPDF
- OpenAI API by default, optional Gemini fallback

## Local Installation

The project has two runtimes:

- backend: FastAPI, Celery, LangGraph, PyMuPDF
- frontend: Next.js dashboard

The backend should be installed inside a Python virtual environment. The frontend uses `npm` from the `frontend/` directory.

### 1. Create and activate a Python virtual environment

From the repository root:

```bash
python3 -m venv .venv
source .venv/bin/activate
```

On Windows PowerShell:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
```

Upgrade packaging tools:

```bash
python -m pip install --upgrade pip setuptools wheel
```

### 2. Install backend dependencies

With the virtual environment activated:

```bash
pip install --require-hashes -r requirements.lock
```

Quick sanity check:

```bash
python -m compileall app
```

For development and regression tests, install `requirements-dev.lock` with
`pip install --require-hashes -r requirements-dev.lock`, then run `pytest -q`.
The locks include transitive dependencies and distribution hashes. Regenerate
them from the input files with `uv pip compile --python-version 3.12
--generate-hashes requirements.txt -o requirements.lock` (and the corresponding
development input/output).

### 3. Configure backend environment variables

Copy the example environment file:

```bash
cp .env.example .env
```

Then edit `.env`:

```env
LLM_PROVIDER=openai
OPENAI_API_KEY=your_openai_api_key
OPENAI_MODEL=gpt-4o-mini
GOOGLE_API_KEY=your_google_gemini_api_key_optional
GEMINI_MODEL=gemini-3-flash-preview
APP_ENV=development
LOG_LEVEL=INFO
DATA_DIR=data
MAX_UPLOAD_BYTES=209715200
MAX_PDF_PAGES=500
CELERY_BROKER_URL=redis://localhost:6379/0
CELERY_RESULT_BACKEND=redis://localhost:6379/1
WORKER_CONCURRENCY=2
TASK_TIME_LIMIT_SECONDS=3600
```

`OPENAI_API_KEY` is needed for OpenAI-backed extraction. Some local/demo flows still work without it, but full pipeline extraction depends on the configured LLM provider.

To use Gemini instead, set:

```env
LLM_PROVIDER=gemini
GOOGLE_API_KEY=your_google_gemini_api_key
```

### 4. Start Redis locally

Async claim jobs require Redis because Celery uses it as the broker/result backend.

If Docker is available:

```bash
docker run --rm -p 6379:6379 redis:7-alpine
```

Alternatively, run Redis from your OS package manager if you already have it installed.

### 5. Run the backend API

In one terminal, with `.venv` activated:

```bash
uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

Open:

```text
http://localhost:8000/docs
```

Health and metrics:

```text
http://localhost:8000/health
http://localhost:8000/metrics
```

### 6. Run the Celery worker

In a second terminal, with `.venv` activated:

```bash
celery -A app.workers.celery_app.celery_app worker --loglevel=INFO --concurrency=2
```

Use this worker when testing:

- `POST /api/claims`
- `POST /api/claims/batch`
- dashboard uploads
- queued background processing

The legacy `POST /api/process` endpoint runs synchronously and does not require Celery.

### 7. Install frontend dependencies

In a third terminal:

```bash
cd frontend
npm install
```

Copy the frontend environment file:

```bash
cp .env.example .env.local
```

The default value points to the local backend:

```env
NEXT_PUBLIC_API_BASE_URL=http://localhost:8000
```

### 8. Run the frontend dashboard

```bash
npm run dev
```

Open:

```text
http://localhost:3000
```

If port `3000` is busy:

```bash
npm run dev -- --port 3001
```

### 9. Public demo and optional local demo login

The landing page at `http://localhost:3000/` and the public demo at
`http://localhost:3000/demo` need no login or environment flags. Its fictional PDF and prepared results ship with the frontend.

The company dashboard at `http://localhost:3000/workspace` retains the optional
local backend demo flow below.

Demo authentication is disabled by default. For local synthetic demonstrations,
set `AUTH_DEMO_ENABLED=true` in the backend and `NEXT_PUBLIC_DEMO_ENABLED=true`
in the frontend environment, then use:

```text
username: demo
password: demo
```

When signed in as the demo user, the upload panel shows sample PDFs generated from `data/sample_data.pdf`. Select one demo PDF and click `Process demo PDF data` to populate demo outputs in the dashboard.

### 10. Verification commands

Run these before committing changes:

```bash
python -m compileall app
pytest -q
python scripts/evaluate_quality.py
python scripts/evaluate_sample_dataset.py
python scripts/check_showcase.py
cd frontend
npm run typecheck
```

`scripts/evaluate_sample_dataset.py` checks the committed sample PDF fixtures and does not call external LLM services.

Realistic specimen claims (three fictional Indian claims with multi-page bills,
lakh-grouped amounts, a scanned page, shuffled pages and a lab report) are
generated, not committed, and scored against their ground truth:

```bash
python scripts/create_realistic_claims.py artifacts/realistic
python scripts/evaluate_realistic.py artifacts/realistic
```

The evaluation fails on any silent wrong answer: a field that differs from ground
truth in a result reported as `success`. Without a provider key it runs on text
rules (every result needs review). With `OPENAI_API_KEY` set it calls the model
for three claims (about 20 calls); add `--min-field-accuracy 0.9` to enforce
accuracy. The generated PDFs can also be uploaded in the `/workspace` dashboard.

## Docker Compose Setup

You can run the API, worker, Redis, and shared data volume together:

```bash
cp .env.example .env
# Set a unique POSTGRES_PASSWORD in .env before starting.
docker compose up --build
```

This starts:

- FastAPI API server on `http://localhost:8000`
- Celery worker
- PostgreSQL records and a migration service
- Redis queue and result backend
- an independent durable-outbox dispatcher
- shared private document volume for uploaded PDFs, jobs, auth documents; records and hashed sessions live in PostgreSQL

The frontend is still run separately from `frontend/` unless you add it to Compose.

## Example API Flow

1. User uploads a claim PDF.
2. The segregator classifies every page.
3. Relevant pages are routed to the three extraction agents.
4. Each agent extracts structured information from only its assigned pages.
5. The aggregator combines everything into one JSON response.

## Notes

- Without a provider the pipeline still runs on text rules, but every such result is marked for review.
- Large batches should use the async job endpoints so HTTP workers are not blocked.
- Large PDFs may still depend on LLM quota and rate limits, but text-only prompts and lazy rendering reduce unnecessary vision calls and memory usage.
- The system logs every stage to make debugging easier.

## Submission Summary

This project satisfies the assignment requirements by:

- exposing `POST /api/process`
- using LangGraph orchestration
- including one AI-powered segregator node
- routing only relevant pages to the extraction agents
- using three required extraction agents
- aggregating all outputs into one final JSON response

## Documentation

- [Technical understanding](docs/understanding.md)
- [System design](docs/system-design.md)
- [Operating guide](docs/OPERATIONS.md)
