"""Tables and indexes added after the immutable initial schema (migrations 0002 and 0003)."""
from sqlalchemy import MetaData, Table, Column, String, Integer, Float, LargeBinary, text

metadata = MetaData()
http_metrics = Table("http_metrics", metadata, Column("key", String(256), primary_key=True), Column("count", Integer, nullable=False), Column("latency_ms", Float, nullable=False))
# PDFs for DOCUMENT_STORE=database. Keys are server-generated, like the other document stores.
document_objects = Table("document_objects", metadata, Column("key", String(512), primary_key=True), Column("content", LargeBinary, nullable=False))

# The dispatcher and quota checks run these lookups continuously.
INDEXES = {
    "ix_attempts_status_lease": "attempts (status, lease_until)",
    "ix_outbox_published_available": "enqueue_outbox (published, available_at)",
    "ix_outbox_job": "enqueue_outbox (job_id)",
    "ix_jobs_status": "jobs (status)",
    "ix_jobs_created": "jobs (created_at)",
    "ix_audit_job": "audit_events (job_id)",
}


def create_indexes(connection):
    for name, target in INDEXES.items():
        connection.execute(text(f"CREATE INDEX IF NOT EXISTS {name} ON {target}"))
