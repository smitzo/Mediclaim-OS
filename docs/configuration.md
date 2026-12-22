# Configuration

Copy `.env.example` to `.env`. The API, worker, dispatcher and scripts must share the same database, document store and Redis settings. Compose overrides the database and Redis addresses with its own. All settings and defaults are in [`app/core/config.py`](../app/core/config.py).

## Services and storage

| Variable | Default | Purpose |
|---|---|---|
| `APP_ENV` | `development` | `production` turns on the startup checks below and hides `/docs` |
| `DATABASE_URL` | empty | PostgreSQL URL; empty uses SQLite in `DATA_DIR` |
| `DATA_DIR` | `data` | SQLite database and local PDFs |
| `DOCUMENT_STORE` | `local` | `local` (in `DATA_DIR`), `database` or `s3` |
| `S3_BUCKET`, `S3_ENDPOINT_URL`, `S3_REGION` | empty, empty, `us-east-1` | Private bucket for `s3` |
| `CELERY_BROKER_URL`, `CELERY_RESULT_BACKEND` | Redis databases `0` and `1` | Queue and short-lived task results |
| `POSTGRES_PASSWORD` | placeholder | Database password for Compose; use URL-safe characters |
| `LOG_LEVEL` | `INFO` | Log detail |

## Extraction

| Variable | Default | Purpose |
|---|---|---|
| `LLM_PROVIDER` | `openai` | `openai` or `gemini` |
| `OPENAI_API_KEY`, `OPENAI_MODEL` | empty, `gpt-4o-mini` | Without a key, text rules are used and claims go to review |
| `GOOGLE_API_KEY`, `GEMINI_MODEL` | empty, `gemini-3-flash-preview` | The same for Gemini |
| `DATE_ORDER` | `DMY` | Numeric dates: `DMY`, `MDY`, or `STRICT` to flag dates readable both ways |
| `PROVIDER_PARALLEL_PAGES` | `4` | Bill pages of one claim read at the same time |
| `PROVIDER_MAX_CALLS`, `PROVIDER_MAX_OUTPUT_TOKENS` | `12`, `16000` | Base budget per claim; it grows with the page count |
| `PROVIDER_RETRY_ATTEMPTS` | `2` | Retries inside a call after a 429 or 5xx |

## Sign-in

| Variable | Default | Purpose |
|---|---|---|
| `ALLOWED_ORIGINS` | local frontend | Comma-separated site origins allowed to sign in and upload |
| `AUTH_COOKIE_SECURE` | `false` | Send session cookies over HTTPS only |
| `AUTH_DEMO_ENABLED` | `false` | Accept `demo` / `demo`, the only built-in login; read-only |
| `AUTH_TOKEN_TTL_SECONDS` | `86400` | Session lifetime |
| `AUTH_RATE_LIMIT`, `AUTH_NETWORK_RATE_LIMIT` | `10`, `200` | Sign-in attempts per window: by account and client address, and by nearest proxy address |
| `AUTH_RATE_WINDOW_SECONDS` | `300` | Length of that window |
| `METRICS_TOKEN` | empty | Bearer token for `/metrics`; required in production |

## Limits

| Variable | Default | Purpose |
|---|---|---|
| `MAX_UPLOAD_BYTES`, `MAX_PDF_PAGES` | 200 MB, `500` | Per PDF |
| `MAX_BATCH_FILES`, `MAX_BATCH_BYTES` | `20`, 200 MB | Per batch |
| `MAX_REQUEST_BYTES` | 220 MB | Whole request body |
| `MAX_TENANT_ACTIVE_JOBS` | `20` | Unfinished claims per company |
| `MAX_TENANT_JOBS_PER_DAY` | `1000` | Processing runs per company, including retries and deleted claims |
| `MAX_TOTAL_JOBS_PER_DAY` | `0` (off) | Runs across all companies; set it when registration is open |
| `MAX_TENANT_STORAGE_BYTES` | 1 GB | Stored PDFs per company |
| `MAX_MANUAL_RETRIES` | `5` | Manual retries per claim |

## Worker and dispatcher

| Variable | Default | Purpose |
|---|---|---|
| `WORKER_CONCURRENCY` | `2` | Claims processed at the same time |
| `TASK_TIME_LIMIT_SECONDS` | `3600` | Longest run for one claim |
| `WORKER_LEASE_SECONDS` | `120` | How long a silent worker keeps a claim |
| `PROCESSING_MAX_ATTEMPTS` | `3` | Automatic attempts per run |
| `REPUBLISH_AFTER_SECONDS` | `600` | Send a job again if it is still queued this long after sending |
| `DISPATCH_INTERVAL_SECONDS`, `DISPATCH_IDLE_SECONDS` | `2`, `30` | Dispatcher interval with and without unfinished work |
| `EMBEDDED_DISPATCHER` | `false` | Run the dispatcher inside the API process |

## Frontend

Set these in `frontend/.env.local`. They are read when the frontend is built.

| Variable | Default | Purpose |
|---|---|---|
| `NEXT_PUBLIC_API_BASE_URL` | `http://localhost:8000` | API address; `/` uses the site's own origin |
| `API_PROXY_TARGET` | empty | Backend origin that `/api` is forwarded to when the address above is `/` |
| `NEXT_PUBLIC_DEMO_ENABLED` | `false` | Offer the demo on the sign-in screen |
| `NEXT_PUBLIC_HOSTED_DEMO` | `false` | Show the free-hosting notice |

## Production checks

With `APP_ENV=production` the backend refuses to start without secure cookies, explicit HTTPS origins, PostgreSQL, a `database` or `s3` document store, and a `METRICS_TOKEN` of at least 32 characters.
