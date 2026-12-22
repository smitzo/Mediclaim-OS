# Claim Processing Pipeline

Mediclaim OS takes a medical insurance claim PDF, classifies its pages and extracts patient, policy, discharge and billing details. The workspace shows the original document alongside extracted values, source evidence and findings for human review.

**[Run and test the project locally](COMMANDS.md)** · [Technical walkthrough](docs/understanding.md) · [System design](docs/system-design.md) · [Operating guide](docs/OPERATIONS.md) · [Video explanation](https://drive.google.com/file/d/1AT5ryQddgM56CS5ozJYVw5A70nFkQiWl/view)

## Choose a starting point

| Open | What you can do |
| --- | --- |
| `/` and `/demo` | Start the Next.js frontend, open `/demo` and choose **Show extracted values** for the fictional PDF. The prepared result is served by the frontend; no backend is needed. |
| `/workspace` | Start the frontend and backend, register a local company, upload a PDF and follow its queued job through extraction and review. |
| `/docs` on a development API | Inspect the FastAPI contracts for authentication, single and batch uploads, synchronous processing, job status, documents, results and reviews. |

## Follow a real upload

1. FastAPI validates the PDF, stores it privately and records a tenant-scoped job with an intent to enqueue it. Celery workers receive job IDs through Redis. A dispatcher recovers outstanding work.
2. A LangGraph classifier routes pages to identity, discharge and billing specialists in parallel. With a provider configured, extraction reads the routed page text and adds images when needed. Text-rule fallback marks the result for review.
3. The billing agent groups consecutive pages into documents. The result preserves each bill and receipt with its source pages and exposes the primary itemized bill separately. Lab report values never enter the charge totals.
4. The aggregator checks evidence, required fields and reconciliation. A job can finish as `succeeded` while its extraction says `needs_review`. In the workspace, select **Needs review** to see flagged jobs, inspect the findings and save a versioned decision.

For a worked example using a two-page hospital bill, pharmacy invoice and receipt, read the [technical walkthrough](docs/understanding.md). For what survives a broker outage or a worker restart, read the [system design](docs/system-design.md).

To follow the implementation in Git, read `ae8d912` for model-first extraction, `8389452` for per-document billing, `3906eb7` for review status and Indian date and amount handling, `030bb13` for concurrency and retries, and `c30abc7` for the realistic specimen gate.

## Where to read the code

| Question | Start here |
| --- | --- |
| What happens to an HTTP request? | [API routes](app/api/routes.py), [job storage](app/services/storage.py) |
| Which agent sees which pages? | [Graph](app/core/graph.py), [routing and result schemas](app/core/schemas.py), [agents](app/agents/) |
| Why did a result need review? | [Evidence](app/services/evidence.py), [validation](app/services/validation.py), [quality policy](app/services/quality.py) |
| What does the reviewer see? | [Workspace dashboard](frontend/components/workspace/dashboard.tsx), [review form](frontend/components/workspace/claim-review.tsx) |
| How do we catch extraction regressions? | [Realistic specimen evaluator](scripts/evaluate_realistic.py), [CI checks](.github/workflows/quality.yml) |

The evaluation uses fictional claims with labelled ground truth. Customer acceptance thresholds and additional checks are tracked in the [operating guide](docs/OPERATIONS.md).

## Deploy

The frontend runs on Vercel, the API and worker on Render, and all data (accounts, claims and PDFs) in Neon PostgreSQL. `render.yaml` starts the API, one Celery worker and the outbox dispatcher in one free Render service through `scripts/render_start.sh`, which applies database migrations first. Uploads are capped at 4 MB each. A free Render service sleeps when idle, so the first request afterwards can take about a minute.

1. **Neon:** create a project in Singapore, the same region as Render, and copy its connection string.
2. **Redis:** use a Render Key Value in the same region. Copy its *internal* URL and give this app database numbers no other app on it uses, e.g. `redis://red-xxxx:6379/2` for `CELERY_BROKER_URL` and `/3` for `CELERY_RESULT_BACKEND`.
3. **Render:** *New → Blueprint*, select this repository, and enter `DATABASE_URL`, the two queue URLs, `OPENAI_API_KEY` and `ALLOWED_ORIGINS` (the Vercel site origin, e.g. `https://mediclaim-os.vercel.app`; sign-in and uploads from any other origin are refused).
4. **Check:** `curl https://mediclaim-os-api.onrender.com/health/ready` reports `database`, `broker` and `documents` as `ok`.
5. **Vercel:** import the repository with root directory `frontend`. `frontend/vercel.json` proxies `/api` to Render, so the session cookie stays on the site's own origin; if Render assigned a different hostname, update that rewrite. Set `NEXT_PUBLIC_API_BASE_URL=/`, `NEXT_PUBLIC_DEMO_ENABLED=true` and `NEXT_PUBLIC_HOSTED_DEMO=true` (the free-hosting notice), then deploy.

Signing in as `demo` / `demo` opens a read-only workspace of fictional claims. It cannot upload, change anything or see a company's claims. It is the only built-in login; set `AUTH_DEMO_ENABLED=false` to remove it.

Anyone can register a company, so `MAX_TENANT_JOBS_PER_DAY` and `MAX_TOTAL_JOBS_PER_DAY` limit how much extraction is paid for each day.
