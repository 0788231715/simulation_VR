from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles

from app.api.auth import router as auth_router
from app.api.foundation import router as foundation_router
from app.api.platform import router as platform_router
from app.api.records import router as records_router
from app.api.training import router as training_router
from app.api.personnel import router as personnel_router
from app.api.logistics import router as logistics_router
from app.api.support import router as support_router
from app.api.humanitarian import router as humanitarian_router
from app.api.comms import router as comms_router
from app.api.analytics import router as analytics_router
from app.api.overview import router as overview_router
from app.api.sessions import router
from app.config import settings
from app.database.session import engine, init_db

ROOT = Path(__file__).resolve().parents[2]


@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_db()
    yield
    await engine.dispose()   # close pooled database connections on shutdown


app = FastAPI(title="TacSim", lifespan=lifespan)
# Browsers may call the API from the same origin and from the origins listed in settings (Vite dev server).
app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origins, allow_credentials=True,
                   allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"], allow_headers=["Content-Type", "Authorization"])

# The dashboard loads only its own scripts and styles and calls only this server; it inserts server text with
# textContent, and this policy is a second line of defence if that is ever missed. The trainer is not covered: its
# WebAssembly decoders and workers need their own policy, tested on the target machine first.
DASHBOARD_CSP = ("default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; "
                 "object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'")


@app.middleware("http")
async def security_headers(request, call_next):
    response = await call_next(request)
    h = response.headers
    h.setdefault("X-Content-Type-Options", "nosniff")
    h.setdefault("Referrer-Policy", "same-origin")
    h.setdefault("X-Frame-Options", "DENY")
    if request.url.path.startswith("/dashboard"):
        h.setdefault("Content-Security-Policy", DASHBOARD_CSP)
    if request.url.path.startswith("/api"):
        h.setdefault("Cache-Control", "no-store")     # personal records are not kept in browser or proxy caches
    return response
app.include_router(router)
app.include_router(auth_router)
app.include_router(platform_router)
app.include_router(foundation_router)
app.include_router(training_router)
app.include_router(personnel_router)
app.include_router(logistics_router)
app.include_router(support_router)
app.include_router(humanitarian_router)
app.include_router(comms_router)
app.include_router(analytics_router)
app.include_router(overview_router)
app.include_router(records_router)
app.mount("/dashboard", StaticFiles(directory=ROOT / "dashboard", html=True), name="dashboard")

# The trainer is built by Vite into frontend/dist (`npm run build` in frontend/).
FRONTEND_DIST = ROOT / "frontend" / "dist"
if FRONTEND_DIST.is_dir():
    app.mount("/", StaticFiles(directory=FRONTEND_DIST, html=True), name="frontend")
else:

    @app.get("/", include_in_schema=False)
    async def frontend_not_built():
        return HTMLResponse(
            "<h1>TacSim trainer not built</h1><p>Run <code>npm install</code> and "
            "<code>npm run build</code> in the <code>frontend</code> folder, then restart the server.</p>"
            '<p>The <a href="/dashboard/">instructor dashboard</a> works without a build.</p>',
            status_code=503,
        )
