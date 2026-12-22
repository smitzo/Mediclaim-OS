import pytest
from pydantic import ValidationError
from app.core.config import Settings, settings


def test_production_requires_safe_session_configuration():
    with pytest.raises(ValidationError):
        Settings(_env_file=None, app_env="production")
    config = Settings(_env_file=None, app_env="production", allowed_origins="https://claims.example", auth_cookie_secure=True, database_url="postgresql+psycopg://localhost/claims", document_store="s3", s3_bucket="private-test", metrics_token="x"*32)
    assert not config.auth_demo_enabled


def test_production_accepts_database_documents_and_plain_postgres_urls():
    config = Settings(_env_file=None, app_env="production", allowed_origins="https://claims.example", auth_cookie_secure=True, database_url="postgresql://user:pw@host/claims?sslmode=require", document_store="database", metrics_token="x"*32)
    assert config.database_url == "postgresql+psycopg://user:pw@host/claims?sslmode=require"
    with pytest.raises(ValidationError):
        Settings(_env_file=None, app_env="production", allowed_origins="https://claims.example", auth_cookie_secure=True, database_url="postgresql://host/claims", document_store="local", metrics_token="x"*32)


def test_demo_requires_the_flag_even_for_existing_sessions(client, monkeypatch):
    assert client.post("/api/auth/sign-in", json={"username": "demo", "password": "demo"}).status_code == 401
    monkeypatch.setattr(settings, "auth_demo_enabled", True)
    response = client.post("/api/auth/sign-in", json={"username": "demo", "password": "demo"})
    assert response.status_code == 200
    client.headers["X-CSRF-Token"] = response.json()["csrf_token"]
    monkeypatch.setattr(settings, "auth_demo_enabled", False)
    assert client.get("/api/me").status_code == 401
    assert client.post("/api/auth/sign-in", json={"username": "demo", "password": "demo"}).status_code == 401


def test_authentication_throttle(client, monkeypatch):
    monkeypatch.setattr(settings, "auth_rate_limit", 2)
    for _ in range(2):
        assert client.post("/api/auth/sign-in", json={"username": "wrong", "password": "wrong"}).status_code == 401
    assert client.post("/api/auth/sign-in", json={"username": "another", "password": "wrong"}).status_code == 429
