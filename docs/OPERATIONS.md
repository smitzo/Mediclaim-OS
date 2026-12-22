# ClaimOps operating guide

## Validation boundary

The local development implementation includes authenticated tenant access,
transactional records, private document adapters, an enqueue outbox, processing
leases, source-span evidence, decimal amounts, validation findings, and versioned
human reviews. Synthetic fixtures and provider stubs exercise the local contract.
They do not establish accuracy on customer documents, legal compliance, provider
availability, supported production load, or production acceptance.

`evaluation/acceptance.json` intentionally leaves customer-specific production
thresholds unset. `python scripts/evaluate_quality.py --production` exits with
status 2 while production is blocked. Set measured, owner-approved thresholds
and attach all required staging evidence before changing that gate. The current
supported evaluation profile is synthetic English text; scans require review.
Field precision/recall cover declared labeled fields. Span integrity is distinct
from semantic evidence correctness. No calibrated confidence or estimated cost is
claimed.

## Reproducible local startup

The [local command reference](../COMMANDS.md) includes setup, service startup, health checks, API examples and tests. Keep the same database and document configuration across API, worker, dispatcher and administrative commands. Compose runs the migrations before starting those services. Native development defaults to SQLite under `DATA_DIR`.

## Authentication and API changes

Company registration creates a new tenant administrator. Administrators can add
members through `POST /api/auth/users` with username, password, and role. Uploader
can submit/retry/read; reviewer can review/read; administrator can do both and
request deletion. Permissions are loaded from current server-controlled
membership on each request. Administrators have no cross-tenant permission.

For a browser or cookie-jar API client:

1. `GET /api/auth/csrf`; retain the HttpOnly cookie and returned `csrf_token`.
2. Send `X-CSRF-Token` with registration/sign-in JSON and retain response cookies.
3. Use the **new** CSRF token returned by successful authentication for mutations.
4. Send cookies on every claim request. `GET /api/me` restores session metadata.
5. `POST /api/auth/sign-out` revokes the session. Legacy bearer/localStorage
   sessions are invalid; the dashboard clears its old localStorage entry.

Every claim endpoint, including `/api/process` and `/document`, requires a session.
A conflicting `X-Tenant-ID` is rejected. Caller-supplied reviewer identity is
ignored. Uploads accept `Idempotency-Key`; reuse returns the original job and a
changed payload returns 409. Batch keys are scoped to ordered file positions;
batches can partially succeed and are not one atomic submission.

Sessions are opaque and stored hashed, with expiry and revocation. Production
requires `APP_ENV=production`, `AUTH_COOKIE_SECURE=true`, explicit HTTPS
`ALLOWED_ORIGINS`, PostgreSQL, `DOCUMENT_STORE=database` or a private S3 bucket, and a
monitoring token of at least 32 characters. TLS termination, encryption of database volumes/backups,
secret injection and rotation, and S3 bucket access policy are deployment duties.
Do not use the development Compose configuration as a production security claim.
Demo login requires `AUTH_DEMO_ENABLED=true`. A demo session is read-only: the API
refuses every write except sign-out, storage refuses its workspace, and its claim
lists are empty. The sample claims it shows are bundled with the frontend. Set
`NEXT_PUBLIC_DEMO_ENABLED=true` to offer it on the sign-in screen.

Sign-in attempts are limited per client address, per account and per nearest proxy
address. The last one matters because a caller who reaches the API directly can forge
the first `X-Forwarded-For` entry. Successful sign-ins do not use the allowance.
Passwords use PBKDF2-SHA256 with 600,000 iterations; older hashes are upgraded at sign-in.

Deleted claims and manual retries count toward `MAX_TENANT_JOBS_PER_DAY` and
`MAX_TOTAL_JOBS_PER_DAY`, because each one used the extraction provider.

## Result and review contract

Money uses finite decimal strings, two fractional places, `ROUND_HALF_UP`, and a
0.01 reconciliation tolerance. Each billing document is reconciled independently.
The primary bill also appears in `itemized_bill`. Currency accepts a three-letter
code or the INR markers Rs./₹. An absent currency remains null. Numeric dates use
`DATE_ORDER=DMY` by default. Use `MDY` for month-first sources or `STRICT` to
flag dates with two valid readings.

A completed extraction can return `needs_review` while its job is `succeeded`.
Inspect `validation_findings` and `processing_summary.quality` for details. The
job list supports `review_required=true`. A saved approval, rejection or correction
clears the flag. Reopening the review sets it again. Evidence can contain an exact
text span, a page-only token-overlap match for prose, or a missing or derived state.
Field confidence stays null pending calibration. See the [result walkthrough](understanding.md).

Review writes require `expected_version` and `result_version`. A stale write
returns 409. Corrections remain separate from the original result and are checked
against section schemas. Resolve blocking findings before approval; acknowledge
remaining findings with notes. The UI preserves an unsaved draft on conflict.
Review history is append-only during normal operations. Explicit claim deletion
removes content-bearing review/audit records under the deletion policy and keeps
a minimal tombstone and deletion event.

## Legacy migration and rollback

Keep the old application stopped. Export an independent current deletion ledger,
back up legacy files and destination records, and rehearse in staging first.

```sh
python scripts/import_legacy.py legacy-data
python scripts/import_legacy.py legacy-data --target migrated-data --apply --backup-dir private-backups
```

The first command is a dry run. Apply requires a backup outside the source and an
explicit target. The importer preserves IDs and timestamps, checks document sizes,
rejects conflicting accounts/jobs and ambiguous tenant ownership, and skips
already imported records. `--tenant-map verified-map.json` resolves ownership
only from an operator-verified mapping. Legacy sessions are never imported.

Compare record counts, tenant memberships, object checksums, latest results and
reviews, and restart persistence. Keep imports read-only until reconciliation is
complete. Never resume legacy JSON writers against newer data. Use compatible
expand/contract migrations for rollback; preserve newer snapshots and keep writes
stopped if the old application cannot represent the new schema.

## Broker outage, duplicate delivery and worker loss

Accepted jobs and enqueue intents commit together. The dispatcher claims due
intents with a 30-second lease, commits, publishes with no transaction open, then
marks each intent, so a slow broker never holds database locks. Broker errors back
off per intent. A crash after publish may duplicate a message; a worker can acquire
only a queued job. A lease heartbeat preserves active ownership. Completion checks
that ownership and atomically commits a versioned result with terminal state.
A job still queued `REPUBLISH_AFTER_SECONDS` after its message was sent is published
again, which covers a Redis restart without persistence. With no unfinished work the
dispatcher slows to `DISPATCH_IDLE_SECONDS`; a new upload wakes an embedded dispatcher.
The dispatcher requeues expired leases, with bounded attempts, jitter and a
deadline. A stale worker cannot commit. Provider billing is not exactly once.
Provider 429/5xx responses are retried inside the call (`PROVIDER_RETRY_ATTEMPTS`,
using numeric OpenAI `Retry-After` when supplied, with a capped base delay and jitter) before the attempt fails and the
job-level retry applies. The per-claim provider budget is the configured base plus
one call and 2,048 output tokens per page.

In staging, interrupt Redis and submit a synthetic claim; record the accepted job
and unsent intent. Restart Redis and verify completion. Terminate a worker during
processing, wait for lease expiry/reconciliation, and verify eventual terminal
status and retained prior results. Check transient retry and permanent-failure
paths separately. Never repair stuck work by editing database statuses directly.

## Monitoring and incident response

`/health/live` reports process liveness; `/health/ready` checks database, broker and
document dependency access and returns 503 when unavailable. Readiness does not
prove worker availability or customer acceptance. `/metrics` reports shared route
counters (atomic per-route increments, written off the event loop), total latency, aggregate job states, queue age and expired leases.
Request counts are buffered in memory for up to 10 seconds. Metrics require `Authorization: Bearer <METRICS_TOKEN>` in
production and wherever a token is set. Never put tokens in URLs or log document content.

Use `ops/alerts.json` as initial monitoring conditions, then set thresholds from
recorded load/recovery targets. Exercise dependency loss, queue backlog, expired
leases, failure spikes and budget exhaustion in staging. For an incident, stop
new submissions, preserve private snapshots and version metadata, isolate the
failed dependency, and verify recovery with synthetic claims before reopening.
Keep patient information and provider payloads out of routine incident logs.

## Backups, deletion and restore

Local-adapter tooling requires API, worker, dispatcher, and administrative writers
stopped. Backups are private and checksum verified; encrypt their storage and
choose backup expiry according to the approved retention policy.

```sh
python scripts/data_lifecycle.py deletion-ledger current-data > latest-deletion-ledger.json
python scripts/data_lifecycle.py backup current-data --target private-backups/snapshot --quiesced
python scripts/data_lifecycle.py restore private-backups/snapshot --target isolated-restore --latest-deletion-ledger latest-deletion-ledger.json --quiesced
```

Restore only to an empty, isolated target. Supply the **latest independent**
deletion ledger, including deletions after the snapshot; an old snapshot's ledger
alone cannot prevent resurrection. Verify counts, tenant access, checksums and
representative results before enabling access. Deleted jobs retain a minimal
server-generated identifier tombstone, cannot be retried, and cannot receive
stale worker results. Repeating deletion retries failed object cleanup safely.

For PostgreSQL, take a transaction-consistent `pg_dump` with credentials injected
through the secret manager/environment and restore with `pg_restore` into a new
database. Back up the corresponding private object inventory and checksums while
writes are quiesced. Reconcile the latest deletion ledger **before** permitting
API/worker access. This production procedure still requires a recorded staging
rehearsal; local SQLite restoration is separate evidence.

Set the customer-approved retention interval and deletion exceptions before
production. No guessed automatic retention or backup expiry policy is enabled.
