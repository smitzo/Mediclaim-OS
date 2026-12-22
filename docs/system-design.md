# System design

The authenticated workspace accepts a PDF, tracks the work independently of the browser session, and keeps the extraction and subsequent review as separate records. The public demo at `/demo` is the same workspace with fictional claims held in the browser tab; it never calls the API. The diagram follows a real upload.

```mermaid
flowchart LR
    UI["Next.js /workspace"] --> API[FastAPI]
    API -->|private PDF| PDF[Document store]
    API -->|job and enqueue intent| DB[(SQL database)]
    API -->|immediate dispatch| Redis
    Dispatcher -->|claim due intents| DB
    Dispatcher -->|publish job ID| Redis
    Redis --> Worker[Celery worker]
    Worker -->|read PDF| PDF
    Worker --> Graph[LangGraph]
    Graph -->|versioned extraction via worker| DB
    API -->|read results and save reviews| DB
```

## What persists where

| Component | Responsibility |
| --- | --- |
| SQLAlchemy database | Tenants and memberships, hashed sessions, job metadata, idempotency keys, enqueue intents, worker attempts, result versions, review state, audit and metrics. Native development defaults to SQLite at `DATA_DIR/claims.sqlite3`. Compose uses PostgreSQL and runs Alembic migrations. |
| Document store | Original PDFs. The local adapter uses `DATA_DIR/documents`. Compose mounts a named volume shared by the backend services. `DOCUMENT_STORE=database` keeps PDFs in PostgreSQL for hosts without a persistent disk; it suits small upload limits, because PDFs then share the database's storage quota and backups. An S3 adapter implements the same interface. The server generates object keys and verifies the stored checksum when reading a claim. |
| Redis | Celery broker. Task results are not stored in it. The claims API reads the extraction from the SQL result record. |
| Next.js | Serves the landing page, the in-browser demo and the workspace. The workspace submits PDFs and polls the API for job metadata before fetching results and review state. |

See the [records schema](../app/db/schema_v1.py), [document adapters](../app/services/documents.py) and [Compose topology](../docker-compose.yml).

## From upload to a durable job

1. Registration creates a tenant administrator. On sign-in, the API issues an opaque session cookie and rotates the CSRF token. Mutations send that token in a header. The backend resolves the current tenant and role from the session and membership. Uploaders submit and retry, reviewers save decisions, and administrators can do both and manage members. See the [auth store](../app/services/auth.py).
2. The API checks the request and upload limits, PDF signature, readability and page count. A batch reports individual accepted and rejected files. Tenant quotas for active jobs, stored bytes and submissions in the last 24 hours are computed with SQL aggregates within the creation transaction. See the [routes](../app/api/routes.py) and [storage transactions](../app/services/storage.py).
3. The service stores the PDF and commits a job row and an **outbox** row together. The outbox records the intent to publish a task. The API tries to dispatch it immediately. If Redis is unavailable the intent stays in SQL for the dispatcher. A repeated request with the same tenant-scoped idempotency key and payload returns the existing job. A different payload with that key returns HTTP 409.
4. A worker takes the job ID from Redis and atomically moves a queued job into processing. It reads the private PDF, runs the graph and commits the result version and terminal job state together. The browser can reconnect later and read the same job. See the [worker entry point](../app/workers/tasks.py).

The compatibility endpoint `POST /api/process` also validates and persists a job. It acquires an attempt and runs the graph in the API process, returning the result in the same HTTP response. Queued uploads return HTTP 202 and a job ID. Both paths use the same [claim processor](../app/services/processor.py).

## What happens when a service is slow or stops

| Event | Behavior |
| --- | --- |
| A PDF takes seconds to process | The synchronous endpoint moves blocking work to the thread pool. Upload handlers also offload page counting, storage and enqueue work. Blocking auth and database routes use synchronous FastAPI handlers. The event loop can continue serving other requests while the calling client waits. |
| Redis is slow, or a publisher stops after sending | The dispatcher leases due outbox rows for 30 seconds, commits, publishes outside the transaction, then records each outcome. A crash can cause redelivery after expiry. Only a queued job can be acquired. |
| Redis loses a message it had accepted | The job stays queued in SQL. After ten minutes the dispatcher publishes it again. If the first message does arrive, only one delivery can acquire the job. |
| A worker loses ownership mid-claim | A heartbeat renews the attempt lease. The dispatcher reconciles expired attempts. Retryable jobs are requeued within the attempt and deadline limits. A unique attempt token, checked on completion, prevents a late worker from overwriting the current result. A repeated attempt may still make additional provider calls. |
| The provider rate-limits or returns a server error | The client retries transient errors within the call, twice by default. It uses bounded backoff with jitter and a numeric OpenAI `Retry-After` when supplied. A transient error that escapes extraction can trigger a later worker attempt. Missing credentials and spent budgets bypass classifier retries. |
| Several requests finish on the same route | Request counts and cumulative latency are incremented atomically in SQL off the event loop. `/metrics` also reports job counts, oldest queue age and expired leases. `/health/ready` checks database, document store and broker access. A processed test claim also exercises the worker. |

See the [dispatcher](../scripts/dispatch_outbox.py), [attempt service](../app/services/attempts.py), [provider client](../app/utils/llm_client.py) and [request metrics](../app/core/observability.py).

## How one claim shares provider capacity

The parallel specialists share a claim-level reservation budget. For a PDF with *p* pages, the defaults allow `12 + p` logical calls and `16,000 + 2,048 × p` reserved output tokens. Billing reads charge pages individually, so a fixed per-claim ceiling could exhaust the budget on longer itemized bills. A reservation uses the call's requested maximum output. Usage reported by the provider is tracked separately. An in-call retry shares its original reservation. A fresh processing attempt opens a fresh budget. See the [budget implementation](../app/services/provider_budget.py) and [defaults](../app/core/config.py).

## Result ownership and review

The worker writes extraction versions. Stored results leave out empty evidence values and the two per-field summaries that follow from the evidence; the API rebuilds them when it [reads a result](../app/services/storage.py). A human review refers to a specific result version and has a separate review version. The client submits both when it saves. If another reviewer saved first, or a new extraction superseded that result, the API returns HTTP 409 so the reviewer can reload. Corrections are schema-checked, validation runs again, and approval requires resolving blocking findings and acknowledging remaining warnings or errors with notes. The server records the authenticated reviewer and the decision in the audit history. See the [correction and approval rules](../app/services/review.py).

For a concrete trace of page routing, per-document billing, evidence and status, read [How a claim becomes a reviewed result](understanding.md). For local startup, inspection and tests, use the [development guide](development.md).
