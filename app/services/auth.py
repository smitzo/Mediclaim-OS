"""Server-controlled memberships and hashed, revocable opaque sessions."""
from __future__ import annotations
import hashlib
import hmac
import secrets
import time
from pathlib import Path
from fastapi import HTTPException
from sqlalchemy import select, insert, update, delete
from sqlalchemy.exc import IntegrityError
from app.core.config import settings
from app.core.schemas import AuthSession
from app.db.database import Database
from app.db.schema_v1 import tenants, users, memberships, sessions, auth_limits
from app.services.storage import DEMO_TENANT, storage

PASSWORD_ITERATIONS = 600_000
# Hashes written before the work factor was stored with them.
LEGACY_ITERATIONS = 120_000
DEMO_ACCOUNT = {"tenant_id": DEMO_TENANT, "company_name": "Sample workspace", "username": "demo", "role": "reviewer"}


def _token_hash(token): return hashlib.sha256(token.encode("utf-8", "surrogatepass")).hexdigest()


def _derive(password, salt, iterations):
    return hashlib.pbkdf2_hmac("sha256", password.encode("utf-8", "surrogatepass"), salt.encode(), iterations).hex()


def _hash_password(password, salt):
    return f"{PASSWORD_ITERATIONS}${_derive(password, salt, PASSWORD_ITERATIONS)}"


def _verify_password(password, salt, stored):
    iterations, _, digest = stored.rpartition("$")
    return hmac.compare_digest(digest, _derive(password, salt, int(iterations or LEGACY_ITERATIONS)))


class AuthStore:
    def __init__(self, base_dir: str | Path, database: Database | None = None):
        self.db = database or Database(settings.database_url or f"sqlite:///{Path(settings.data_dir)}/claims.sqlite3", initialize=settings.app_env != "production")

    @staticmethod
    def _limit_keys(address, network, username):
        """Demo sign-ins skip the per-account limit: everyone shares that account."""
        keys = {"ip:"+_token_hash(address): settings.auth_rate_limit,
                "net:"+_token_hash(network): settings.auth_network_rate_limit}
        if username != "demo":
            # Higher than the address limit, so one address cannot lock someone else's account.
            keys["user:"+_token_hash(username)] = settings.auth_rate_limit*5
        return keys

    def limit_auth(self, address, username, network=None):
        """Count this attempt before checking it, so parallel guesses cannot slip past the limit."""
        now = time.time()
        expired = now-settings.auth_rate_window_seconds
        with self.db.transaction() as connection:
            connection.execute(delete(auth_limits).where(auth_limits.c.window_start <= expired))
        blocked = False
        for key, limit in self._limit_keys(address, network or address, username.strip().lower()).items():
            with self.db.transaction() as connection:
                increment = update(auth_limits).where(auth_limits.c.key == key).values(count=auth_limits.c.count+1)
                if not connection.execute(increment).rowcount:
                    try:
                        with connection.begin_nested():
                            connection.execute(insert(auth_limits).values(key=key, count=1, window_start=now))
                    except IntegrityError:
                        connection.execute(increment)
                count = connection.execute(select(auth_limits.c.count).where(auth_limits.c.key == key)).scalar() or 0
            blocked = blocked or count > limit
        if blocked:
            raise HTTPException(status_code=429, detail="Too many sign-in attempts. Try again in a few minutes.", headers={"Retry-After": str(settings.auth_rate_window_seconds)})

    def forgive_auth(self, address, username, network=None):
        """A successful sign-in does not use up the allowance."""
        keys = list(self._limit_keys(address, network or address, username.strip().lower()))
        with self.db.transaction() as connection:
            for key in sorted(keys):
                connection.execute(update(auth_limits).where(auth_limits.c.key == key, auth_limits.c.count > 0).values(count=auth_limits.c.count-1))

    @staticmethod
    def _credentials(username, password):
        username = username.strip().lower()
        if not username or username == "demo" or len(username) > 128 or not username.isprintable() or not 8 <= len(password) <= 1024:
            raise HTTPException(status_code=400, detail="Use a valid username and a password of 8–1024 characters.")
        salt = secrets.token_hex(16)
        # Hashing is slow on purpose; callers do it before opening a transaction.
        return dict(username=username, salt=salt, password_hash=_hash_password(password, salt), created_at=int(time.time()))

    def register(self, company_name, username, password):
        company_name = company_name.strip()
        if not company_name or len(company_name) > 256 or not company_name.isprintable():
            raise HTTPException(status_code=400, detail="Company name is required (maximum 256 characters).")
        user = self._credentials(username, password)
        tenant_id = "tenant-"+secrets.token_hex(16)
        try:
            with self.db.transaction() as connection:
                connection.execute(insert(users).values(**user))
                connection.execute(insert(tenants).values(id=tenant_id, name=company_name))
                connection.execute(insert(memberships).values(tenant_id=tenant_id, username=user["username"], role="administrator"))
                return self._create_session(connection, dict(tenant_id=tenant_id, company_name=company_name, username=user["username"], role="administrator"), False)
        except IntegrityError:
            raise HTTPException(status_code=409, detail="That username is already registered.")

    def add_member(self, principal, username, password, role):
        if principal.role != "administrator" or principal.demo: raise HTTPException(status_code=403, detail="Administrator permission required.")
        user = self._credentials(username, password)
        try:
            with self.db.transaction() as connection:
                connection.execute(insert(users).values(**user))
                connection.execute(insert(memberships).values(tenant_id=principal.tenant_id, username=user["username"], role=role))
            return {"username": user["username"], "role": role}
        except IntegrityError:
            raise HTTPException(status_code=409, detail="That username is already registered.")

    def signin(self, username, password):
        username = username.strip().lower()
        if username == "demo":
            # The only built-in login. Its sessions are read-only and never see stored claims.
            if password != "demo" or not settings.auth_demo_enabled:
                raise HTTPException(status_code=401, detail="Invalid username or password.")
            with self.db.transaction() as connection:
                if not connection.execute(select(tenants).where(tenants.c.id == DEMO_TENANT)).first():
                    try:
                        with connection.begin_nested():
                            connection.execute(insert(tenants).values(id=DEMO_TENANT, name=DEMO_ACCOUNT["company_name"]))
                    except IntegrityError: pass
                return self._create_session(connection, DEMO_ACCOUNT, True)
        row = None
        if username.isprintable():
            with self.db.engine.connect() as connection:
                row = connection.execute(select(users, memberships.c.tenant_id, memberships.c.role, tenants.c.name.label("company_name")).join(memberships, users.c.username == memberships.c.username).join(tenants, tenants.c.id == memberships.c.tenant_id).where(users.c.username == username)).mappings().first()
        stored = row["password_hash"] if row else f"{PASSWORD_ITERATIONS}$"+"0"*64
        # Unknown accounts take the same time as known ones.
        if not _verify_password(password[:1025], row["salt"] if row else "0"*32, stored) or row is None:
            raise HTTPException(status_code=401, detail="Invalid username or password.")
        upgraded = None if stored.startswith(f"{PASSWORD_ITERATIONS}$") else _hash_password(password, row["salt"])
        with self.db.transaction() as connection:
            if upgraded:
                connection.execute(update(users).where(users.c.username == username, users.c.password_hash == stored).values(password_hash=upgraded))
            return self._create_session(connection, row, False)

    def authenticate(self, token):
        if not token: raise HTTPException(status_code=401, detail="Authentication required.")
        with self.db.engine.connect() as connection:
            row = connection.execute(select(sessions).where(sessions.c.token_hash == _token_hash(token), sessions.c.expires_at > time.time())).mappings().first()
            if row is None: raise HTTPException(status_code=401, detail="Session expired or invalid.")
            data = dict(row["data"])
            if data["demo"]:
                if not settings.auth_demo_enabled:
                    raise HTTPException(status_code=401, detail="Demo authentication is disabled.")
                data.update(DEMO_ACCOUNT)
            else:
                role = connection.execute(select(memberships.c.role).where(memberships.c.username == row["username"], memberships.c.tenant_id == row["tenant_id"])).scalar()
                if role is None: raise HTTPException(status_code=401, detail="Account is unavailable.")
                data["role"] = role
            return AuthSession(token=token, expires_at=int(row["expires_at"]), **data)

    def verify_csrf(self, token, csrf):
        with self.db.engine.connect() as connection:
            expected = connection.execute(select(sessions.c.csrf_hash).where(sessions.c.token_hash == _token_hash(token), sessions.c.expires_at > time.time())).scalar()
            return bool(expected) and hmac.compare_digest(expected, _token_hash(csrf))

    def signout(self, token):
        with self.db.transaction() as connection:
            connection.execute(delete(sessions).where(sessions.c.token_hash == _token_hash(token or "")))

    def _create_session(self, connection, account, demo):
        token, csrf = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
        expires = int(time.time())+settings.auth_token_ttl_seconds
        data = {key: account[key] for key in ("tenant_id", "company_name", "username", "role")}
        data["demo"] = demo
        connection.execute(delete(sessions).where(sessions.c.expires_at <= time.time()))
        connection.execute(insert(sessions).values(token_hash=_token_hash(token), tenant_id=account["tenant_id"], username=account["username"], expires_at=expires, csrf_hash=_token_hash(csrf), data=data))
        return AuthSession(token=token, csrf_token=csrf, expires_at=expires, **data)


auth_store = AuthStore(Path(settings.data_dir)/"auth", storage.db)
