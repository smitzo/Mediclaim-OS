from pathlib import Path
from contextlib import contextmanager
from sqlalchemy import create_engine, event, insert, inspect, update
from sqlalchemy.exc import IntegrityError
from app.db.schema_v1 import metadata


class Database:
    def __init__(self, url: str, initialize: bool = True):
        self.url = url
        if url.startswith("sqlite:///"):
            Path(url.removeprefix("sqlite:///")).parent.mkdir(parents=True, exist_ok=True)
        if url.startswith("sqlite"):
            options = {"connect_args": {"check_same_thread": False, "timeout": 30}}
        else:
            # Hosted Postgres closes idle connections and pools them in transaction mode,
            # where server-side prepared statements are not reliable.
            options = {"pool_size": 5, "max_overflow": 5, "pool_recycle": 280,
                       "connect_args": {"connect_timeout": 15, "prepare_threshold": None}}
        self.engine = create_engine(url, pool_pre_ping=True, **options)
        if url.startswith("sqlite"):
            @event.listens_for(self.engine, "connect")
            def configure(connection, _):
                connection.execute("PRAGMA foreign_keys=ON")
                connection.execute("PRAGMA busy_timeout=30000")
                connection.execute("PRAGMA journal_mode=WAL")
        # PostgreSQL schemas are owned by Alembic; creating tables here would break its next upgrade.
        if initialize and url.startswith("sqlite"):
            from app.db.operations import create_indexes, metadata as operations_metadata
            metadata.create_all(self.engine)
            operations_metadata.create_all(self.engine)
            with self.engine.begin() as connection:
                create_indexes(connection)

    @contextmanager
    def transaction(self):
        with self.engine.begin() as connection:
            if self.engine.dialect.name == "sqlite":
                connection.exec_driver_sql("BEGIN IMMEDIATE")
            yield connection

    @staticmethod
    def increment(connection, table, key, initial=None, **amounts):
        """Add to a counter row atomically. The row is inserted on first use, with `initial` for its
        other columns; a lost insert race retries the update."""
        change = update(table).where(table.c.key == key).values({name: table.c[name]+amount for name, amount in amounts.items()})
        if connection.execute(change).rowcount: return
        try:
            with connection.begin_nested():
                connection.execute(insert(table).values(key=key, **(initial or {}), **amounts))
        except IntegrityError:
            connection.execute(change)

    def check(self):
        from sqlalchemy import text
        with self.engine.connect() as connection:
            connection.execute(text("SELECT 1"))
            if "jobs" not in inspect(connection).get_table_names():
                raise RuntimeError("Database migrations are required.")
