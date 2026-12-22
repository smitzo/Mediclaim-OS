# Operations

Setup is in [Development](development.md), settings are in [Configuration](configuration.md) and access rules are in [API](api.md).

## Recovery: broker outage, duplicate delivery and worker loss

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

## Monitoring and incidents

`/health/live` reports process liveness; `/health/ready` checks database, broker and
document dependency access and returns 503 when unavailable. Readiness does not
prove worker availability or customer acceptance. `/metrics` reports shared route
counters (atomic per-route increments, written off the event loop), total latency, aggregate job states, queue age and expired leases.
Request counts are buffered in memory for up to 10 seconds. Metrics require `Authorization: Bearer <METRICS_TOKEN>` in
production and wherever a token is set. Never put tokens in URLs or log document content.

| Watch | Signal |
|---|---|
| A dependency is down | `/health/ready` is not 200 |
| A worker stopped | Expired leases above 0 |
| The queue is backing up | Oldest queue age |
| Claims are failing | Failed jobs per period |
| Extraction hits its budget | Exhausted provider budgets per period |

Set thresholds from measured load. For an incident, stop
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

## Importing legacy data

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

## What has been validated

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
