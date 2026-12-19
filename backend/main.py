import os
import json
import httpx
from typing import List, Optional
from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from pydantic import BaseModel
from dotenv import load_dotenv

load_dotenv()

app = FastAPI(title="Face-to-Face Selfie AI Human Communicator - Phase 1")

LLM_API_KEY = os.getenv("LLM_API_KEY", "").strip()
LLM_BASE_URL = os.getenv("LLM_BASE_URL", "https://api.groq.com/openai/v1").rstrip("/")
LLM_MODEL = os.getenv("LLM_MODEL", "meta-llama/llama-4-scout-17b-16e-instruct")

EPISODIC_MEMORY: List[str] = []

SYSTEM_PROMPT = """You are Aria, a living, expressive virtual human on a live face-to-face video call with the user.
You can see the user through their live selfie camera frame when attached. React naturally to what you see (their expression, surroundings, objects they hold up) and what they say.
Keep responses conversational, warm, and concise (1-3 spoken sentences).
You MUST output ONLY valid JSON with these exact keys:
{
  "speech": "Your spoken response text.",
  "emotion": "one of: neutral, happy, curious, surprised, thoughtful, excited",
  "gesture": "one of: idle, nod, lean_forward, head_tilt, wave",
  "visual_observation": "Brief 1-sentence note of what you see in the selfie frame, or 'No camera frame'.",
  "memory_note": "A brief 1-sentence fact learned about the user or their environment, or empty string."
}
"""


class VideoTurnRequest(BaseModel):
    message: str
    image_base64: Optional[str] = None
    history: Optional[List[dict]] = []


class VideoTurnResponse(BaseModel):
    speech: str
    emotion: str
    gesture: str
    visual_observation: str
    memory_note: str
    memories: List[str]
    mode: str


def fallback_reasoning(user_message: str, has_image: bool) -> dict:
    msg = user_message.lower()
    vis = "Live selfie camera feed active." if has_image else "Camera off."
    if any(w in msg for w in ["hello", "hi", "hey", "see me", "look"]):
        return {
            "speech": "Hey! I see you on camera now. Looking good—what are we exploring together today?",
            "emotion": "happy",
            "gesture": "wave",
            "visual_observation": vis,
            "memory_note": "Started a face-to-face video call with Aria."
        }
    elif "?" in msg or any(w in msg for w in ["how", "what", "why", "who", "holding"]):
        return {
            "speech": "Let me take a closer look. Connect your Groq vision model key in Render so I can describe every visual detail in real time!",
            "emotion": "curious",
            "gesture": "lean_forward",
            "visual_observation": vis,
            "memory_note": f"User asked: {user_message[:55]}"
        }
    else:
        return {
            "speech": f"Got it! I'm watching and listening—you said '{user_message[:45]}'. Keep talking or hold something up to your selfie camera.",
            "emotion": "thoughtful",
            "gesture": "nod",
            "visual_observation": vis,
            "memory_note": f"User said: {user_message[:55]}"
        }


@app.get("/api/health")
def health():
    return {"status": "ok", "llm_configured": bool(LLM_API_KEY), "model": LLM_MODEL}


@app.post("/api/video-turn", response_model=VideoTurnResponse)
async def video_turn(req: VideoTurnRequest):
    global EPISODIC_MEMORY
    has_image = bool(req.image_base64 and req.image_base64.startswith("data:image"))

    if not LLM_API_KEY:
        result = fallback_reasoning(req.message, has_image)
        if result["memory_note"]:
            EPISODIC_MEMORY.append(result["memory_note"])
        return VideoTurnResponse(
            speech=result["speech"],
            emotion=result["emotion"],
            gesture=result["gesture"],
            visual_observation=result["visual_observation"],
            memory_note=result["memory_note"],
            memories=EPISODIC_MEMORY[-8:],
            mode="simulation_fallback"
        )

    memory_context = "\n".join(f"- {m}" for m in EPISODIC_MEMORY[-8:]) or "None yet."
    messages = [
        {"role": "system", "content": f"{SYSTEM_PROMPT}\nKnown Memories:\n{memory_context}"}
    ]

    for h in (req.history or [])[-4:]:
        if h.get("role") in ("user", "assistant") and h.get("content"):
            messages.append({"role": h["role"], "content": h["content"]})

    if has_image:
        user_content = [
            {"type": "text", "text": req.message or "(User is looking at the camera)"},
            {"type": "image_url", "image_url": {"url": req.image_base64}}
        ]
    else:
        user_content = req.message

    messages.append({"role": "user", "content": user_content})

    try:
        async with httpx.AsyncClient(timeout=25.0) as client:
            resp = await client.post(
                f"{LLM_BASE_URL}/chat/completions",
                headers={
                    "Authorization": f"Bearer {LLM_API_KEY}",
                    "Content-Type": "application/json",
                },
                json={
                    "model": LLM_MODEL,
                    "messages": messages,
                    "temperature": 0.65,
                },
            )
            resp.raise_for_status()
            data = resp.json()
            raw_content = data["choices"][0]["message"]["content"].strip()
            if raw_content.startswith("```"):
                raw_content = raw_content.strip("`").replace("json\n", "", 1).strip()
            parsed = json.loads(raw_content)

            speech = parsed.get("speech", "I see you!")
            emotion = parsed.get("emotion", "neutral")
            gesture = parsed.get("gesture", "idle")
            visual_obs = parsed.get("visual_observation", "Frame processed.")
            memory_note = parsed.get("memory_note", "")

            if memory_note:
                EPISODIC_MEMORY.append(memory_note)

            return VideoTurnResponse(
                speech=speech,
                emotion=emotion,
                gesture=gesture,
                visual_observation=visual_obs,
                memory_note=memory_note,
                memories=EPISODIC_MEMORY[-8:],
                mode="live_vision_llm"
            )
    except Exception as e:
        result = fallback_reasoning(req.message, has_image)
        return VideoTurnResponse(
            speech=result["speech"],
            emotion=result["emotion"],
            gesture=result["gesture"],
            visual_observation=f"Vision fallback ({str(e)[:45]})",
            memory_note="",
            memories=EPISODIC_MEMORY[-8:],
            mode="fallback_on_error"
        )


app.mount("/static", StaticFiles(directory="frontend"), name="static")


@app.get("/")
def serve_index():
    return FileResponse("frontend/index.html")
