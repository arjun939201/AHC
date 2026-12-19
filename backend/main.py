import logging
from contextlib import asynccontextmanager
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel

from backend.schemas.world import VideoTurnRequest, VideoTurnResponse
from backend.core.orchestrator import WorldOrchestrator

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("aria.server")

orchestrator = WorldOrchestrator()


@asynccontextmanager
async def lifespan(app: FastAPI):
    orchestrator.start_background_loop()
    yield
    await orchestrator.stop_background_loop()


app = FastAPI(
    title="Aria — AI-Powered Personalized World & Human Communicator",
    version="5.0.0",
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


class SelectCharacterRequest(BaseModel):
    character_id: str
    zone: str | None = None


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "version": "5.0.0",
        "llm_configured": bool(orchestrator.llm_api_key),
        "vision_model": orchestrator.llm_model,
        "fallback_model": orchestrator.fallback_model,
        "memory_count": len(orchestrator.memory.get_recent_memories(50)),
        "world_state": orchestrator.get_world_snapshot().model_dump(),
    }


@app.get("/api/world/state")
def get_world_state():
    return orchestrator.get_world_snapshot().model_dump()


@app.post("/api/world/select-character")
async def select_character(req: SelectCharacterRequest):
    snapshot = orchestrator.select_character(req.character_id, req.zone)
    await orchestrator.broadcast({
        "type": "world_snapshot",
        "world_state": snapshot.model_dump(),
    })
    return snapshot.model_dump()


@app.get("/api/memories")
def list_memories():
    return {
        "memories": orchestrator.memory.get_recent_memories(15),
        "events": orchestrator.memory.get_recent_events(10),
    }


@app.delete("/api/memories")
def reset_memories():
    orchestrator.memory.clear_all()
    return {"status": "cleared", "memories": [], "events": []}


@app.post("/api/video-turn", response_model=VideoTurnResponse)
async def video_turn(req: VideoTurnRequest):
    return await orchestrator.process_turn(req)


@app.websocket("/ws/world")
async def world_websocket(websocket: WebSocket):
    await orchestrator.connect_ws(websocket)
    try:
        while True:
            raw = await websocket.receive_json()
            msg_type = raw.get("type")
            if msg_type == "ping":
                await websocket.send_json({"type": "pong"})
            elif msg_type == "select_character":
                snap = orchestrator.select_character(
                    raw.get("character_id", "aria"), raw.get("zone")
                )
                await orchestrator.broadcast({
                    "type": "world_snapshot",
                    "world_state": snap.model_dump(),
                })
    except WebSocketDisconnect:
        orchestrator.disconnect_ws(websocket)
    except Exception:
        orchestrator.disconnect_ws(websocket)


@app.exception_handler(Exception)
async def global_exception_handler(request, exc):
    logger.exception(f"Unhandled error: {exc}")
    return JSONResponse(
        status_code=200,
        content={
            "speaker_id": orchestrator.active_character_id,
            "speaker_name": "Aria",
            "speech": "I hit a brief signal ripple in the world grid, but I'm right here with you—say that again?",
            "emotion": "empathetic",
            "gesture": "head_tilt",
            "visual_observation": "Recovered from transient error",
            "memory_note": "",
            "memories": orchestrator.memory.get_recent_memories(10),
            "world_state": orchestrator.get_world_snapshot().model_dump(),
            "visual_concept": None,
            "mode": "error_recovered",
            "latency_ms": 0,
        },
    )


app.mount("/static", StaticFiles(directory="frontend"), name="static")


@app.get("/")
def serve_index():
    return FileResponse("frontend/index.html")
