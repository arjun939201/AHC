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

app = FastAPI(title="AI Human Communicator - Phase 1")

LLM_API_KEY = os.getenv("LLM_API_KEY", "").strip()
LLM_BASE_URL = os.getenv("LLM_BASE_URL", "https://api.x.ai/v1").rstrip("/")
LLM_MODEL = os.getenv("LLM_MODEL", "grok-3-mini")

# In-memory episodic memory store (persists during server runtime)
EPISODIC_MEMORY: List[str] = []

SYSTEM_PROMPT = """You are Aria, a living, expressive virtual human inhabitant in a persistent AI ecosystem.
Respond naturally, concisely (1-3 sentences), and in character.
You MUST output ONLY valid JSON with these exact keys:
{
  "speech": "Your spoken response text.",
  "emotion": "one of: neutral, happy, curious, surprised, thoughtful, excited",
  "gesture": "one of: idle, nod, lean_forward, head_tilt, wave",
  "memory_note": "A brief 1-sentence fact learned about the user or context, or empty string if none."
}
"""


class ChatRequest(BaseModel):
    message: str
    history: Optional[List[dict]] = []


class ChatResponse(BaseModel):
    speech: str
    emotion: str
    gesture: str
    memory_note: str
    memories: List[str]
    mode: str


def fallback_reasoning(user_message: str) -> dict:
    msg = user_message.lower()
    if any(w in msg for w in ["hello", "hi", "hey"]):
        return {
            "speech": "Hey there! Good to see you. I'm online and ready—what's happening in your world right now?",
            "emotion": "happy",
            "gesture": "wave",
            "memory_note": "User greeted Aria."
        }
    elif "?" in msg or any(w in msg for w in ["how", "what", "why", "who"]):
        return {
            "speech": "That's an interesting angle. Let me think through how that connects to what we're building together.",
            "emotion": "curious",
            "gesture": "head_tilt",
            "memory_note": f"User asked about: {user_message[:60]}"
        }
    elif any(w in msg for w in ["awesome", "great", "amazing", "build", "world"]):
        return {
            "speech": "I love that energy! Every interaction helps me adapt and feel a little more alive in this space.",
            "emotion": "excited",
            "gesture": "lean_forward",
            "memory_note": f"User shared enthusiasm: {user_message[:60]}"
        }
    else:
        return {
            "speech": f"I hear you. You mentioned '{user_message[:50]}'—tell me more so I can remember how this fits into our world.",
            "emotion": "thoughtful",
            "gesture": "nod",
            "memory_note": f"User noted: {user_message[:60]}"
        }


@app.get("/api/health")
def health():
    return {"status": "ok", "llm_configured": bool(LLM_API_KEY)}


@app.get("/api/memories")
def get_memories():
    return {"memories": EPISODIC_MEMORY[-15:]}


@app.post("/api/chat", response_model=ChatResponse)
async def chat(req: ChatRequest):
    global EPISODIC_MEMORY

    if not LLM_API_KEY:
        result = fallback_reasoning(req.message)
        if result["memory_note"]:
            EPISODIC_MEMORY.append(result["memory_note"])
        return ChatResponse(
            speech=result["speech"],
            emotion=result["emotion"],
            gesture=result["gesture"],
            memory_note=result["memory_note"],
            memories=EPISODIC_MEMORY[-10:],
            mode="simulation_fallback (set LLM_API_KEY in Render for live LLM)"
        )

    memory_context = "\n".join(f"- {m}" for m in EPISODIC_MEMORY[-10:]) or "None yet."
    messages = [
        {"role": "system", "content": f"{SYSTEM_PROMPT}\nKnown Memories:\n{memory_context}"}
    ]
    for h in (req.history or [])[-6:]:
        if h.get("role") in ("user", "assistant") and h.get("content"):
            messages.append({"role": h["role"], "content": h["content"]})
    messages.append({"role": "user", "content": req.message})

    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.post(
                f"{LLM_BASE_URL}/chat/completions",
                headers={
                    "Authorization": f"Bearer {LLM_API_KEY}",
                    "Content-Type": "application/json",
                },
                json={
                    "model": LLM_MODEL,
                    "messages": messages,
                    "temperature": 0.7,
                },
            )
            resp.raise_for_status()
            data = resp.json()
            raw_content = data["choices"][0]["message"]["content"].strip()
            if raw_content.startswith("```"):
                raw_content = raw_content.strip("`").replace("json\n", "", 1).strip()
            parsed = json.loads(raw_content)

            speech = parsed.get("speech", "I'm listening.")
            emotion = parsed.get("emotion", "neutral")
            gesture = parsed.get("gesture", "idle")
            memory_note = parsed.get("memory_note", "")

            if memory_note:
                EPISODIC_MEMORY.append(memory_note)

            return ChatResponse(
                speech=speech,
                emotion=emotion,
                gesture=gesture,
                memory_note=memory_note,
                memories=EPISODIC_MEMORY[-10:],
                mode="live_llm"
            )
    except Exception as e:
        result = fallback_reasoning(req.message)
        return ChatResponse(
            speech=result["speech"],
            emotion=result["emotion"],
            gesture=result["gesture"],
            memory_note=f"Fallback triggered: {str(e)[:40]}",
            memories=EPISODIC_MEMORY[-10:],
            mode="fallback_on_error"
        )


app.mount("/static", StaticFiles(directory="frontend"), name="static")


@app.get("/")
def serve_index():
    return FileResponse("frontend/index.html")
