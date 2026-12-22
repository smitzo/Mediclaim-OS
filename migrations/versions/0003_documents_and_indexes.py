"""PDF storage in the database and indexes for the dispatcher and quota lookups."""
from alembic import op
import sqlalchemy as sa
from app.db.operations import INDEXES, create_indexes
revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("document_objects", sa.Column("key", sa.String(512), primary_key=True), sa.Column("content", sa.LargeBinary(), nullable=False))
    create_indexes(op.get_bind())


def downgrade():
    for name in INDEXES:
        op.execute(sa.text(f"DROP INDEX IF EXISTS {name}"))
    op.drop_table("document_objects")
