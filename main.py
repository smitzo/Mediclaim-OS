import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, Header, HTTPException
import hmac
from sqlalchemy.exc import DataError
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from app.api.routes import router
from app.core.config import settings
from app.core.upload_limits import RequestSizeLimit
from app.core.observability import flush_metrics, metrics_snapshot, request_metrics_middleware, readiness


def configure_logging() -> None:
    """Configure application-wide logging once at startup."""
    level_name = (settings.log_level or "INFO").upper()
    level = getattr(logging, level_name, logging.INFO)
    for name in ("httpx", "httpcore", "urllib3", "google", "botocore", "boto3"):
        logging.getLogger(name).setLevel(logging.WARNING)
    logging.basicConfig(
        level=level,
        format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
    )


configure_logging()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    dispatcher = None
    if settings.embedded_dispatcher:
        from app.workers.dispatcher import EmbeddedDispatcher

        dispatcher = EmbeddedDispatcher()
        dispatcher.start()
    try:
        yield
    finally:
        if dispatcher is not None:
            dispatcher.stop()
        try: flush_metrics()
        except Exception: logging.getLogger(__name__).warning("Metrics persistence unavailable")


app = FastAPI(
    lifespan=lifespan,
    title="Claim Processing Pipeline",
    description=(
        "AI-powered medical claim PDF processing using LangGraph multi-agent orchestration. "
        "Segregates, extracts, and aggregates data from multi-page claim documents."
    ),
    version="1.0",
    # The interactive API reference is for development.
    docs_url=None if settings.app_env == "production" else "/docs",
    redoc_url=None if settings.app_env == "production" else "/redoc",
    openapi_url=None if settings.app_env == "production" else "/openapi.json",
)


@app.exception_handler(RequestValidationError)
async def safe_validation_error(request: Request, exc: RequestValidationError):
    return JSONResponse(status_code=422, content={"detail": "Request fields do not match the API schema."})


@app.exception_handler(DataError)
async def unstorable_value(request: Request, exc: DataError):
    """PostgreSQL rejects values such as NUL characters; that is a bad request, not a server fault."""
    return JSONResponse(status_code=422, content={"detail": "The request contains a value that cannot be stored."})


@app.exception_handler(Exception)
async def safe_internal_error(request: Request, exc: Exception):
    logging.getLogger(__name__).error("Request failed (%s)", type(exc).__name__)
    return JSONResponse(status_code=500, content={"detail": "Request could not be completed."})

app.middleware("http")(request_metrics_middleware)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    if request.url.path.startswith("/api"):
        # Claim data must never be kept by a browser or by the proxy in front of this API.
        response.headers.setdefault("Cache-Control", "no-store")
    if settings.auth_cookie_secure:
        response.headers.setdefault("Strict-Transport-Security", "max-age=31536000")
    return response

app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin.strip() for origin in settings.allowed_origins.split(",") if origin.strip()],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-Total-Count"],
)

app.add_middleware(RequestSizeLimit)
app.include_router(router, prefix="/api")


@app.get("/", tags=["Health"])
async def root():
    return {
        "service": "Claim Processing Pipeline",
        "status": "running",
        "version": "1.0",
    }


@app.get("/health/live", tags=["Health"])
@app.get("/health", tags=["Health"])
async def health():
    return {"status": "ok"}


@app.get("/metrics", tags=["Health"])
def metrics(authorization: str | None = Header(default=None)):
    expected = "Bearer "+settings.metrics_token
    required = settings.app_env == "production" or bool(settings.metrics_token)
    if required and (not settings.metrics_token or not hmac.compare_digest((authorization or "").encode("utf-8", "surrogatepass"), expected.encode())):
        raise HTTPException(status_code=401, detail="Monitoring authentication required.")
    return metrics_snapshot()


@app.get("/health/ready", tags=["Health"])
def ready():
    checks = readiness()
    return JSONResponse(status_code=200 if all(value == "ok" for value in checks.values()) else 503, content={"status": "ready" if all(value == "ok" for value in checks.values()) else "unavailable", "checks": checks})
