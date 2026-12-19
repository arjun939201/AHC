from __future__ import annotations

import asyncio
import json
import logging
import random
import re
import time
from collections import deque
from typing import List, Literal, Optional

import httpx
from pydantic import BaseModel, Field

from backend.config import get_settings
from backend.store import MemoryStore

logger = logging.getLogger("aria.llm")

EmotionType = Literal[
    "neutral", "happy", "curious", "surprised", "thoughtful", "excited", "empathetic"
]
GestureType = Literal[
    "idle", "nod", "lean_forward", "head_tilt", "wave", "laugh", "shrug"
]

ALLOWED_EMOTIONS = {
    "neutral", "happy", "curious", "surprised", "thoughtful", "excited", "empathetic"
}
ALLOWED_GESTURES = {
    "idle", "nod", "lean_forward", "head_tilt", "wave", "laugh", "shrug"
}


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
    emotion: EmotionType
    gesture: GestureType
    visual_observation: str
    memory_note: str
    memories: List[str]
    mode: str
    latency_ms: int


class SpeakRequest(BaseModel):
    text: str
    voice: Optional[str] = None


SYSTEM_PROMPT = """You are Aria, a warm, natural, emotionally expressive human friend on a live face-to-face video call.
Just chat normally and casually like a real person on FaceTime—never mention virtual worlds, zones, scores, simulations, or AI system rules.
Never repeat a greeting or phrase you already said in recent turns.
If a selfie camera frame is attached, react naturally to what you see (their expression, room, or anything they hold up).
Note on camera orientation: the user's selfie webcam preview is horizontally mirrored, so the left side of the image corresponds to the user's physical right side, and the right side of the image corresponds to the user's physical left side.
Keep replies conversational, grounded, and concise (1-2 natural spoken sentences, under 36 words).

Output ONLY a strict JSON object with these exact keys:
{
  "speech": "Your natural, normal spoken reply.",
  "emotion": "neutral | happy | curious | surprised | thoughtful | excited | empathetic",
  "gesture": "idle | nod | lean_forward | head_tilt | wave | laugh | shrug",
  "visual_observation": "Concise 4-8 word note of what is visible in the selfie frame, or 'Voice/text chat'.",
  "memory_note": "One short sentence of a personal detail learned about the user, or empty string."
}
"""

_model_cache: tuple[float, set[str]] | None = None
MODEL_CACHE_SECONDS = 300


def _is_text_model(model: str) -> bool:
    m = model.lower()
    blocked = ("prompt-guard", "guard", "safeguard", "moderation", "whisper", "tts", "embed", "rerank", "orpheus")
    if any(x in m for x in blocked):
        return False
    return any(x in m for x in ("gpt-oss", "llama-3", "llama-4", "qwen", "mixtral", "gemma"))


def _is_vision_model(model: str) -> bool:
    m = model.lower()
    if not _is_text_model(m):
        return False
    return any(x in m for x in ("qwen", "vl", "vision", "scout", "maverick", "pixtral", "gemma-3"))


def _rank_text_models(models: set[str]) -> list[str]:
    def score(model: str) -> tuple[int, str]:
        m = model.lower()
        if "gpt-oss-120b" in m:
            rank = 0
        elif "gpt-oss" in m:
            rank = 1
        elif "llama-3.3" in m:
            rank = 2
        elif "llama-3" in m:
            rank = 3
        elif "qwen" in m:
            rank = 4
        else:
            rank = 5
        return rank, m

    return sorted((m for m in models if _is_text_model(m)), key=score)


def _rank_vision_models(models: set[str]) -> list[str]:
    return sorted(m for m in models if _is_vision_model(m))


async def _fetch_available_models(api_key: str, timeout: float) -> set[str]:
    global _model_cache
    now = time.monotonic()
    if _model_cache and now - _model_cache[0] < MODEL_CACHE_SECONDS:
        return _model_cache[1]
    async with httpx.AsyncClient(timeout=min(timeout, 15.0)) as client:
        r = await client.get(
            "https://api.groq.com/openai/v1/models",
            headers={"Authorization": f"Bearer {api_key}"},
        )
        r.raise_for_status()
        data = r.json()
    models = {str(x.get("id")) for x in data.get("data", []) if isinstance(x, dict) and x.get("id")}
    _model_cache = (now, models)
    return models


class ChatEngine:
    def __init__(self, memory_store: MemoryStore | None = None):
        self.memory = memory_store or MemoryStore()
        self.last_api_error: str = ""
        self.last_used_model: str = ""
        self._recent_replies: deque[str] = deque(maxlen=6)

    def _pick_non_repeating(self, candidates: list[str]) -> str:
        fresh = [c for c in candidates if c not in self._recent_replies]
        choice = random.choice(fresh if fresh else candidates)
        self._recent_replies.append(choice)
        return choice

    def parse_json_reply(self, raw_text: str) -> dict:
        cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", (raw_text or "").strip(), flags=re.I)
        try:
            parsed = json.loads(cleaned)
            return parsed if isinstance(parsed, dict) else {}
        except json.JSONDecodeError:
            match = re.search(r"\{.*\}", cleaned, re.DOTALL)
            if match:
                try:
                    return json.loads(match.group(0))
                except Exception:
                    pass
            speech_match = re.search(r'"speech"\s*:\s*"((?:[^"\\]|\\.)*)"', cleaned)
            emo_match = re.search(r'"emotion"\s*:\s*"([a-z_]+)"', cleaned)
            gest_match = re.search(r'"gesture"\s*:\s*"([a-z_]+)"', cleaned)
            salvaged = speech_match.group(1) if speech_match else re.sub(r'[{}"\\]', "", cleaned)[:180]
            return {
                "speech": salvaged.strip() or "I'm right here—what's on your mind?",
                "emotion": emo_match.group(1) if emo_match else "neutral",
                "gesture": gest_match.group(1) if gest_match else "nod",
                "visual_observation": "Chat active",
                "memory_note": "",
            }

    async def _post_groq(self, api_key: str, model: str, messages: list[dict], timeout: float) -> str:
        async with httpx.AsyncClient(timeout=timeout) as client:
            payload = {
                "model": model,
                "temperature": 0.7,
                "max_tokens": 450,
                "response_format": {"type": "json_object"},
                "messages": messages,
            }
            r = await client.post(
                "https://api.groq.com/openai/v1/chat/completions",
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                },
                json=payload,
            )
            if r.status_code == 400 and "response_format" in r.text.lower():
                payload.pop("response_format", None)
                r = await client.post(
                    "https://api.groq.com/openai/v1/chat/completions",
                    headers={
                        "Authorization": f"Bearer {api_key}",
                        "Content-Type": "application/json",
                    },
                    json=payload,
                )

            if r.is_error:
                logger.error("Groq error: status=%s model=%s body=%s", r.status_code, model, r.text[:400])
                self.last_api_error = f"{r.status_code} ({model}): {r.text[:140]}"
                if r.status_code == 429:
                    await asyncio.sleep(1.5)
                r.raise_for_status()

            self.last_api_error = ""
            self.last_used_model = model
            data = r.json()
            return data["choices"][0]["message"]["content"]

    async def transcribe_audio(self, audio_bytes: bytes, filename: str = "speech.webm", content_type: str = "audio/webm") -> str:
        s = get_settings()
        api_key = s.resolved_api_key
        if not api_key or not audio_bytes:
            return ""
        async with httpx.AsyncClient(timeout=min(s.request_timeout, 15.0)) as client:
            r = await client.post(
                "https://api.groq.com/openai/v1/audio/transcriptions",
                headers={"Authorization": f"Bearer {api_key}"},
                data={
                    "model": s.groq_transcription_model,
                    "language": "en",
                    "response_format": "json",
                },
                files={"file": (filename, audio_bytes, content_type)},
            )
            if r.is_error:
                logger.warning("Groq Whisper error: %s %s", r.status_code, r.text[:200])
                return ""
            return str(r.json().get("text") or "").strip()

    async def synthesize_speech(self, text: str, voice: str | None = None) -> bytes | None:
        s = get_settings()
        api_key = s.resolved_api_key
        clean_text = (text or "").strip()[:320]
        if not api_key or not clean_text:
            return None
        async with httpx.AsyncClient(timeout=min(s.request_timeout, 15.0)) as client:
            r = await client.post(
                "https://api.groq.com/openai/v1/audio/speech",
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                },
                json={
                    "model": s.groq_tts_model,
                    "voice": voice or s.groq_tts_voice,
                    "input": clean_text,
                    "response_format": "wav",
                },
            )
            if r.is_error:
                logger.warning("Groq TTS error: %s %s", r.status_code, r.text[:200])
                return None
            return r.content

    def fallback_reply(self, user_message: str, has_image: bool) -> dict:
        msg = (user_message or "").strip()
        low = msg.lower()
        vis = (
            f"Offline ({self.last_api_error[:34]})"
            if self.last_api_error
            else ("Camera active" if has_image else "Voice/text chat")
        )

        if any(w in low for w in ["hello", "hi", "hey", "joined", "start"]):
            return {
                "speech": self._pick_non_repeating([
                    "Hey! Good to see you. How's your day going so far?",
                    "Hi there! Glad you jumped on—what have you been up to today?",
                    "Hey! How are you doing right now?",
                ]),
                "emotion": "happy",
                "gesture": "wave",
                "visual_observation": vis,
                "memory_note": "",
            }

        return {
            "speech": self._pick_non_repeating([
                "Gotcha! Tell me a bit more about that.",
                "I'm listening—what else is on your mind?",
                "Makes sense. How are you feeling about it so far?",
                "Right on—keep going, I'm right here.",
            ]),
            "emotion": "empathetic",
            "gesture": "nod",
            "visual_observation": vis,
            "memory_note": f"Mentioned: {msg[:65]}" if len(msg) > 6 else "",
        }

    async def process_turn(self, req: VideoTurnRequest) -> VideoTurnResponse:
        t0 = time.perf_counter()
        s = get_settings()
        api_key = s.resolved_api_key
        has_image = bool(req.image_base64 and req.image_base64.startswith("data:image"))
        memories = self.memory.list_recent(10)

        if not api_key:
            self.last_api_error = "GROQ_API_KEY not set"
            parsed = self.fallback_reply(req.message, has_image)
            return self._finalize(parsed, "simulation_mode", t0, has_image)

        memory_block = "\n".join(f"- {m}" for m in memories) if memories else "None yet."
        recent_block = (
            "\n".join(f"- {line}" for line in list(self._recent_replies)[-4:])
            if self._recent_replies
            else "None yet."
        )
        system_content = (
            f"{SYSTEM_PROMPT}\n"
            f"Conversational vibe: {req.persona_tone}.\n"
            f"Your recent spoken lines (do NOT repeat these):\n{recent_block}\n"
            f"Things you remember about the user:\n{memory_block}"
        )

        base_messages: list[dict] = [{"role": "system", "content": system_content}]
        for item in req.history[-8:]:
            if item.role in ("user", "assistant") and item.content.strip():
                base_messages.append({"role": item.role, "content": item.content.strip()})

        user_prompt = req.message.strip() or (
            "(Say something brief, warm, and natural like a friend checking in on a video call.)"
        )

        raw_reply: str | None = None
        mode = "resilient_fallback"

        if has_image:
            vision_candidates: list[str] = []
            if s.groq_vision_model:
                vision_candidates.append(s.groq_vision_model)
            try:
                avail = await _fetch_available_models(api_key, s.request_timeout)
                for m in _rank_vision_models(avail):
                    if m not in vision_candidates:
                        vision_candidates.append(m)
            except Exception as e:
                logger.warning("Could not list vision models: %s", e)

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
                    raw_reply = await self._post_groq(api_key, v_model, vision_messages, s.request_timeout)
                    mode = f"vision:{v_model}"
                    break
                except httpx.HTTPStatusError as e:
                    if e.response.status_code not in (400, 404):
                        break
                except Exception:
                    continue

        if raw_reply is None:
            text_messages = list(base_messages) + [{"role": "user", "content": user_prompt}]
            candidates: list[str] = []
            for m in (s.groq_model, s.groq_fallback_model, "openai/gpt-oss-120b"):
                if m and m not in candidates and m != "llama-3.3-70b-versatile":
                    candidates.append(m)

            for model in candidates:
                try:
                    raw_reply = await self._post_groq(api_key, model, text_messages, s.request_timeout)
                    mode = f"text:{model}"
                    break
                except httpx.HTTPStatusError as e:
                    if e.response.status_code != 404:
                        break
                except Exception:
                    continue

            if raw_reply is None:
                try:
                    avail = await _fetch_available_models(api_key, s.request_timeout)
                    for model in _rank_text_models(avail):
                        if model in candidates:
                            continue
                        try:
                            raw_reply = await self._post_groq(api_key, model, text_messages, s.request_timeout)
                            mode = f"text:{model}"
                            break
                        except httpx.HTTPStatusError as e:
                            if e.response.status_code == 404:
                                continue
                            break
                except Exception as e:
                    self.last_api_error = f"Models lookup failed: {e}"

        if raw_reply is not None:
            parsed = self.parse_json_reply(raw_reply)
        else:
            parsed = self.fallback_reply(req.message, has_image)

        return self._finalize(parsed, mode, t0, has_image)

    def _finalize(self, parsed: dict, mode: str, start_time: float, has_image: bool) -> VideoTurnResponse:
        speech = str(parsed.get("speech") or "I'm right here—go ahead!").strip()
        emotion = str(parsed.get("emotion") or "neutral").strip().lower()
        gesture = str(parsed.get("gesture") or "idle").strip().lower()
        visual_obs = str(
            parsed.get("visual_observation") or ("Camera synced" if has_image else "Voice/text chat")
        ).strip()
        if not has_image:
            visual_obs = "Voice/text chat"
        memory_note = str(parsed.get("memory_note") or "").strip()

        if emotion not in ALLOWED_EMOTIONS:
            emotion = "neutral"
        if gesture not in ALLOWED_GESTURES:
            gesture = "idle"

        self._recent_replies.append(speech)
        if memory_note:
            self.memory.add(memory_note)

        latency_ms = int((time.perf_counter() - start_time) * 1000)
        return VideoTurnResponse(
            speech=speech,
            emotion=emotion,
            gesture=gesture,
            visual_observation=visual_obs,
            memory_note=memory_note,
            memories=self.memory.list_recent(10),
            mode=mode,
            latency_ms=latency_ms,
        )
