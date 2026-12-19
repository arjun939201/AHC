import logging
import mimetypes

mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("text/css", ".css")

from fastapi import FastAPI, File, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, JSONResponse, Response

from backend.config import get_settings
from backend.llm import ChatEngine, SpeakRequest, VideoTurnRequest, VideoTurnResponse

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("aria.server")

settings = get_settings()
engine = ChatEngine()

app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    docs_url="/api/docs",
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
    s = get_settings()
    return {
        "status": "ok",
        "version": s.app_version,
        "llm_configured": bool(s.resolved_api_key),
        "groq_model": s.groq_model,
        "last_used_model": engine.last_used_model,
        "last_api_error": engine.last_api_error,
        "memory_count": len(engine.memory.list_recent(50)),
    }


@app.get("/api/memories")
def list_memories():
    return {"memories": engine.memory.list_recent(15)}


@app.delete("/api/memories")
def reset_memories():
    engine.memory.clear()
    return {"status": "cleared", "memories": []}


@app.post("/api/video-turn", response_model=VideoTurnResponse)
async def video_turn(req: VideoTurnRequest):
    return await engine.process_turn(req)


@app.post("/api/transcribe")
async def transcribe_audio(file: UploadFile = File(...)):
    data = await file.read()
    text = await engine.transcribe_audio(
        data,
        filename=file.filename or "speech.webm",
        content_type=file.content_type or "audio/webm",
    )
    return {"text": text}


@app.post("/api/speak")
async def speak_audio(req: SpeakRequest):
    audio = await engine.synthesize_speech(req.text, voice=req.voice)
    if not audio:
        return Response(status_code=204)
    return Response(content=audio, media_type="audio/wav")


@app.get("/favicon.ico", include_in_schema=False)
def favicon():
    return Response(status_code=204)


@app.exception_handler(Exception)
async def global_exception_handler(request, exc):
    logger.exception("Unhandled error: %s", exc)
    return JSONResponse(
        status_code=200,
        content={
            "speech": "Sorry, my connection glitched for a second—what were you saying?",
            "emotion": "empathetic",
            "gesture": "head_tilt",
            "visual_observation": "Reconnected",
            "memory_note": "",
            "memories": engine.memory.list_recent(10),
            "mode": "error_recovered",
            "latency_ms": 0,
        },
    )


app.mount("/static", StaticFiles(directory="frontend"), name="static")


@app.get("/")
def serve_index():
    return FileResponse("frontend/index.html")
