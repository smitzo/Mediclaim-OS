# Mediclaim OS

Mediclaim OS reads medical insurance claim PDFs. It sorts the pages, extracts the patient, policy, hospital stay and bill details, shows the page each value came from, and sends anything uncertain to a person to check.

Totals, dates, required fields and evidence are checked by plain Python rules. An AI model is used to read the pages, and everything still works without one: text rules take over and the claim is marked for review.

[Watch the video explanation](https://drive.google.com/file/d/1AT5ryQddgM56CS5ozJYVw5A70nFkQiWl/view)

## Features

- **Upload:** one or many PDFs at once, with safe retries.
- **Page sorting:** claim forms, bills, discharge summaries, prescriptions, lab reports and receipts, in any order.
- **Bills kept apart:** a hospital bill, a pharmacy invoice and a receipt in one PDF are read and totalled separately.
- **Evidence:** extracted values link to their source page when one is found, and unsupported values are flagged.
- **Human review:** compare values with the PDF, correct them, then approve or reject. Every saved version is kept.
- **Bulk actions:** filter, select, export to CSV or JSON, retry and delete several claims together.
- **Untrusted documents:** hidden text, or wording aimed at an AI, sends the claim to a person.
- **Teams:** each company has a separate workspace, with uploader, reviewer and administrator roles.

## Quick start

You need Docker with Compose, OpenSSL and Node.js 22.

```bash
# Backend. Creates .env with a random database password and no AI key, unless .env exists.
[ -e .env ] || sed -e "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$(openssl rand -hex 24)/" \
  -e 's/^\(OPENAI\|GOOGLE\)_API_KEY=.*/\1_API_KEY=/' -e 's/^AUTH_DEMO_ENABLED=.*/AUTH_DEMO_ENABLED=true/' .env.example > .env
docker compose up --build -d

# Frontend
npm --prefix frontend ci
NEXT_PUBLIC_DEMO_ENABLED=true npm --prefix frontend run dev
```

Open <http://localhost:3000/workspace> and choose **Create a workspace** to upload your own PDFs. To look around first, open <http://localhost:3000/demo>: it shows the dashboard with fictional claims, needs no account or backend, and forgets your changes on reload. Signing in with `demo` / `demo` shows the same claims and cannot see any company's data.

API docs are at <http://localhost:8000/docs>. To read pages with an AI model, set `OPENAI_API_KEY` in `.env`.

`docker compose down` stops the backend and keeps your data.

## How it works

```mermaid
flowchart LR
    UI[Next.js UI] --> API[FastAPI]
    API -->|claims, PDFs, results| DB[(PostgreSQL and<br/>document store)]
    API -->|queue| REDIS[(Redis)]
    REDIS --> WORKER[Celery worker<br/>LangGraph pipeline]
    WORKER --> DB
    WORKER -. page text and images .-> LLM[OpenAI or Gemini]
    DISPATCHER[Dispatcher] -->|resend lost jobs| REDIS
    DB --> DISPATCHER
```

1. The API checks the PDF, stores it privately and saves a job together with the intent to queue it.
2. A worker sorts the pages, then reads identity, hospital stay and bills in parallel.
3. Python rules check evidence, required fields and totals. Any open problem marks the claim **Needs review**.
4. A reviewer compares the values with the PDF and saves a decision.

If Redis loses a message or a worker stops, the dispatcher queues the job again.

[How a claim becomes a reviewed result](docs/understanding.md) follows one claim through these steps, and the [system design](docs/system-design.md) covers storage and failure handling.

## Development

```bash
# Backend tests, from the repository root (needs the Python setup in the development guide)
.venv/bin/python -m pytest -q

# Frontend checks
npm --prefix frontend run typecheck
npm --prefix frontend run build && npm --prefix frontend run test:browser
```

| Path | Contents |
|---|---|
| `app/` | API, extraction agents, services and worker |
| `frontend/` | Next.js app and browser tests |
| `migrations/` | Alembic database migrations |
| `requirements/` | Python dependencies and hash-locked versions |
| `scripts/` | Dispatcher, evaluation, fixtures, backup and import tools |
| `evaluation/` | Labelled test claims and acceptance thresholds |
| `tests/` | Backend tests |
| `docs/` | Guides and design documents |

## Documentation

| Guide | Covers |
|---|---|
| [Development](docs/development.md) | Local setup, tests, evaluation |
| [Configuration](docs/configuration.md) | Environment variables and limits |
| [API](docs/api.md) | Sign-in, roles, endpoints, results and reviews |
| [Operations](docs/operations.md) | Recovery, monitoring, backups, legacy import |
| [How a claim is processed](docs/understanding.md) | Page sorting, extraction, evidence, statuses |
| [System design](docs/system-design.md) | Storage, queueing, failure handling |

The [documentation index](docs/README.md) suggests where to start and maps questions to code.
