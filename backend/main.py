import logging
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, JSONResponse

from backend.schemas.chat import VideoTurnRequest, VideoTurnResponse
from backend.core.orchestrator import ChatOrchestrator

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("aria.server")

orchestrator = ChatOrchestrator()


@asynccontextmanager
async def lifespan(app: FastAPI):
    await orchestrator.startup()
    yield
    await orchestrator.shutdown()


app = FastAPI(
    title="Aria — Face-to-Face AI Human Communicator",
    version="7.0.0",
    docs_url="/api/docs",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "version": "7.0.0",
        "llm_configured": bool(orchestrator.llm_api_key),
        "vision_model": orchestrator.llm_model,
        "fallback_model": orchestrator.fallback_model,
        "memory_count": len(orchestrator.memory.get_recent_memories(50)),
    }


@app.get("/api/memories")
def list_memories():
    return {"memories": orchestrator.memory.get_recent_memories(15)}


@app.delete("/api/memories")
def reset_memories():
    orchestrator.memory.clear_all()
    return {"status": "cleared", "memories": []}


@app.post("/api/video-turn", response_model=VideoTurnResponse)
async def video_turn(req: VideoTurnRequest):
    return await orchestrator.process_turn(req)


@app.exception_handler(Exception)
async def global_exception_handler(request, exc):
    logger.exception(f"Unhandled error: {exc}")
    return JSONResponse(
        status_code=200,
        content={
            "speech": "Sorry, my connection glitched for a second—what were you saying?",
            "emotion": "empathetic",
            "gesture": "head_tilt",
            "visual_observation": "Reconnected",
            "memory_note": "",
            "memories": orchestrator.memory.get_recent_memories(10),
            "mode": "error_recovered",
            "latency_ms": 0,
        },
    )


app.mount("/static", StaticFiles(directory="frontend"), name="static")


@app.get("/")
def serve_index():
    return FileResponse("frontend/index.html")
