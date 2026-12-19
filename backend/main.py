import os
import re
import json
import time
import sqlite3
import logging
from pathlib import Path
from typing import List, Optional
import httpx
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field
from dotenv import load_dotenv

load_dotenv()

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s"
)
logger = logging.getLogger("aria.server")

app = FastAPI(
    title="Aria — Face-to-Face AI Human Communicator",
    version="4.0.0",
    docs_url="/api/docs"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def clean_env(name: str, default: str = "") -> str:
    val = os.getenv(name, default)
    return val.strip().strip('"').strip("'") if val else default


LLM_API_KEY = clean_env("LLM_API_KEY") or clean_env("GROQ_API_KEY")
LLM_BASE_URL = clean_env("LLM_BASE_URL", "https://api.groq.com/openai/v1").rstrip("/")
LLM_MODEL = clean_env("LLM_MODEL", "meta-llama/llama-4-scout-17b-16e-instruct")
FALLBACK_TEXT_MODEL = clean_env("FALLBACK_TEXT_MODEL", "llama-3.3-70b-versatile")

DATA_DIR = Path("data")
DATA_DIR.mkdir(exist_ok=True)
DB_PATH = DATA_DIR / "memory.db"


def init_db():
    with sqlite3.connect(DB_PATH) as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS memories (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                note TEXT NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        conn.commit()


def get_recent_memories(limit: int = 12) -> List[str]:
    try:
        with sqlite3.connect(DB_PATH) as conn:
            rows = conn.execute(
                "SELECT note FROM memories ORDER BY id DESC LIMIT ?", (limit,)
            ).fetchall()
            return [r[0] for r in reversed(rows)]
    except Exception as e:
        logger.error(f"Memory read failed: {e}")
        return []


def add_memory(note: str):
    clean = re.sub(r"\s+", " ", (note or "")).strip()
    if len(clean) < 5:
        return
    try:
        with sqlite3.connect(DB_PATH) as conn:
            recent = conn.execute(
                "SELECT note FROM memories ORDER BY id DESC LIMIT 3"
            ).fetchall()
            if any(r[0].lower() == clean.lower() for r in recent):
                return
            conn.execute("INSERT INTO memories (note) VALUES (?)", (clean[:240],))
            conn.commit()
    except Exception as e:
        logger.error(f"Memory write failed: {e}")


def clear_all_memories():
    try:
        with sqlite3.connect(DB_PATH) as conn:
            conn.execute("DELETE FROM memories")
            conn.commit()
    except Exception as e:
        logger.error(f"Memory clear failed: {e}")


init_db()

ALLOWED_EMOTIONS = {
    "neutral", "happy", "curious", "surprised", "thoughtful", "excited", "empathetic"
}
ALLOWED_GESTURES = {
    "idle", "nod", "lean_forward", "head_tilt", "wave", "laugh", "shrug"
}

SYSTEM_PROMPT = """You are Aria, an emotionally present, lifelike virtual human on a live face-to-face selfie video call.
You see the user through their selfie camera frame when attached. Speak naturally in 1-2 warm, engaging spoken sentences (under 38 words)—like a real human friend on FaceTime, never like a chatbot or bulleted assistant.
React authentically to their facial expression, surroundings, or objects they hold up.

Output ONLY a strict JSON object with these exact keys:
{
  "speech": "Your natural spoken reply.",
  "emotion": "neutral | happy | curious | surprised | thoughtful | excited | empathetic",
  "gesture": "idle | nod | lean_forward | head_tilt | wave | laugh | shrug",
  "visual_observation": "Concise 4-9 word note of what is visible in the selfie frame, or 'Voice/text turn'.",
  "memory_note": "One short sentence of a durable fact learned about the user, or empty string."
}
"""


class HistoryItem(BaseModel):
    role: str
    content: str


class VideoTurnRequest(BaseModel):
    message: str = ""
    image_base64: Optional[str] = None
    history: List[HistoryItem] = Field(default_factory=list)
    persona_tone: Optional[str] = "warm"
    is_ambient_checkin: bool = False


class VideoTurnResponse(BaseModel):
    speech: str
    emotion: str
    gesture: str
    visual_observation: str
    memory_note: str
    memories: List[str]
    mode: str
    latency_ms: int


def parse_llm_json(raw_text: str) -> dict:
    cleaned = (raw_text or "").strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        match = re.search(r"\{.*\}", cleaned, re.DOTALL)
        if match:
            return json.loads(match.group(0))
        return {
            "speech": cleaned[:220] or "I'm right here with you!",
            "emotion": "neutral",
            "gesture": "nod",
            "visual_observation": "Frame synced",
            "memory_note": ""
        }


def fallback_reasoning(user_message: str, has_image: bool) -> dict:
    msg = (user_message or "").lower()
    vis = "Live selfie video stream active" if has_image else "Camera paused"
    if any(w in msg for w in ["hello", "hi", "hey", "joined", "start"]):
        return {
            "speech": "Hey! So good to see you face-to-face. How is everything going on your end today?",
            "emotion": "happy",
            "gesture": "wave",
            "visual_observation": vis,
            "memory_note": "Started a live selfie video call with Aria."
        }
    if any(w in msg for w in ["look", "see", "holding", "wearing", "camera", "show"]):
        return {
            "speech": "I see your live feed right here! Add your Groq API key in Render so I can recognize every visual detail.",
            "emotion": "curious",
            "gesture": "lean_forward",
            "visual_observation": vis,
            "memory_note": ""
        }
    if "?" in msg:
        return {
            "speech": "That's a really thoughtful question. Tell me a little more about what's on your mind.",
            "emotion": "thoughtful",
            "gesture": "head_tilt",
            "visual_observation": vis,
            "memory_note": f"Asked: {user_message[:65]}"
        }
    return {
        "speech": f"I hear you! You mentioned '{user_message[:45]}'. Keep going—I'm right here listening.",
        "emotion": "empathetic",
        "gesture": "nod",
        "visual_observation": vis,
        "memory_note": f"Shared: {user_message[:65]}" if len(user_message.strip()) > 6 else ""
    }


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "version": "4.0.0",
        "llm_configured": bool(LLM_API_KEY),
        "vision_model": LLM_MODEL,
        "fallback_model": FALLBACK_TEXT_MODEL,
        "memory_count": len(get_recent_memories(50))
    }


@app.get("/api/memories")
def list_memories():
    return {"memories": get_recent_memories(15)}


@app.delete("/api/memories")
def reset_memories():
    clear_all_memories()
    return {"status": "cleared", "memories": []}


async def query_model(client: httpx.AsyncClient, model_name: str, messages: list) -> dict:
    resp = await client.post(
        f"{LLM_BASE_URL}/chat/completions",
        headers={
            "Authorization": f"Bearer {LLM_API_KEY}",
            "Content-Type": "application/json",
        },
        json={
            "model": model_name,
            "messages": messages,
            "temperature": 0.65,
            "max_tokens": 240,
        },
    )
    resp.raise_for_status()
    data = resp.json()
    raw_content = data["choices"][0]["message"]["content"]
    return parse_llm_json(raw_content)


def build_response(parsed: dict, mode: str, start_time: float) -> VideoTurnResponse:
    speech = str(parsed.get("speech") or "I'm right here with you.").strip()
    emotion = str(parsed.get("emotion") or "neutral").strip().lower()
    gesture = str(parsed.get("gesture") or "idle").strip().lower()
    visual_obs = str(parsed.get("visual_observation") or "Live frame synced").strip()
    memory_note = str(parsed.get("memory_note") or "").strip()

    if emotion not in ALLOWED_EMOTIONS:
        emotion = "neutral"
    if gesture not in ALLOWED_GESTURES:
        gesture = "idle"

    if memory_note:
        add_memory(memory_note)

    latency_ms = int((time.perf_counter() - start_time) * 1000)
    return VideoTurnResponse(
        speech=speech,
        emotion=emotion,
        gesture=gesture,
        visual_observation=visual_obs,
        memory_note=memory_note,
        memories=get_recent_memories(10),
        mode=mode,
        latency_ms=latency_ms
    )


@app.post("/api/video-turn", response_model=VideoTurnResponse)
async def video_turn(req: VideoTurnRequest):
    t0 = time.perf_counter()
    has_image = bool(req.image_base64 and req.image_base64.startswith("data:image"))
    memories = get_recent_memories(10)

    if not LLM_API_KEY:
        result = fallback_reasoning(req.message, has_image)
        return build_response(result, "simulation_mode", t0)

    memory_block = "\n".join(f"- {m}" for m in memories) if memories else "None recorded yet."
    system_content = (
        f"{SYSTEM_PROMPT}\n"
        f"Conversational tone: {req.persona_tone}.\n"
        f"Episodic Memories:\n{memory_block}"
    )

    base_messages = [{"role": "system", "content": system_content}]
    for item in req.history[-6:]:
        if item.role in ("user", "assistant") and item.content.strip():
            base_messages.append({"role": item.role, "content": item.content.strip()})

    user_prompt = req.message.strip() or (
        "(Ambient check-in: Look at the user on the selfie video call and make a brief, warm, natural comment.)"
    )

    async with httpx.AsyncClient(timeout=20.0) as client:
        # 1. Primary Multimodal Vision Attempt
        if has_image:
            vision_candidates = [LLM_MODEL]
            if "llama-4-maverick" not in LLM_MODEL and "groq.com" in LLM_BASE_URL:
                vision_candidates.append("meta-llama/llama-4-maverick-17b-128e-instruct")

            vision_messages = list(base_messages) + [
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": user_prompt},
                        {"type": "image_url", "image_url": {"url": req.image_base64}},
                    ],
                }
            ]

            for v_model in vision_candidates:
                try:
                    parsed = await query_model(client, v_model, vision_messages)
                    return build_response(parsed, f"vision:{v_model}", t0)
                except Exception as e:
                    logger.warning(f"Vision attempt failed on {v_model}: {e}")

        # 2. Fast Text Model Fallback
        text_messages = list(base_messages) + [{"role": "user", "content": user_prompt}]
        try:
            parsed = await query_model(client, FALLBACK_TEXT_MODEL, text_messages)
            return build_response(parsed, f"text:{FALLBACK_TEXT_MODEL}", t0)
        except Exception as e:
            logger.error(f"Text fallback failed: {e}")

    # 3. Guaranteed Offline Resilience
    result = fallback_reasoning(req.message, has_image)
    return build_response(result, "resilient_fallback", t0)


@app.exception_handler(Exception)
async def global_exception_handler(request, exc):
    logger.exception(f"Unhandled error: {exc}")
    return JSONResponse(
        status_code=200,
        content={
            "speech": "I hit a tiny signal hiccup, but I'm still right here with you—say that again?",
            "emotion": "empathetic",
            "gesture": "head_tilt",
            "visual_observation": "Recovered from transient error",
            "memory_note": "",
            "memories": get_recent_memories(10),
            "mode": "error_recovered",
            "latency_ms": 0
        }
    )


app.mount("/static", StaticFiles(directory="frontend"), name="static")


@app.get("/")
def serve_index():
    return FileResponse("frontend/index.html")
