from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles

from app.api.sessions import router
from app.database.session import init_db

ROOT = Path(__file__).resolve().parents[2]


@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_db()
    yield


app = FastAPI(title="TacSim", lifespan=lifespan)
# Open CORS is fine for local development only. Restrict it before any network deployment.
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
app.include_router(router)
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
