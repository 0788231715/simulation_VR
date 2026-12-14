from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles

from app.api.auth import router as auth_router
from app.api.foundation import router as foundation_router
from app.api.platform import router as platform_router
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
                   allow_methods=["GET", "POST", "PATCH", "DELETE"], allow_headers=["Content-Type", "Authorization"])
app.include_router(router)
app.include_router(auth_router)
app.include_router(platform_router)
app.include_router(foundation_router)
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
