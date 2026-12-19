import os
import re
import json
import time
import random
import logging
from collections import deque
from typing import Optional
import httpx

from backend.schemas.chat import VideoTurnRequest, VideoTurnResponse
from backend.memory.store import EpisodicMemoryStore

logger = logging.getLogger("aria.orchestrator")


def clean_env(name: str, default: str = "") -> str:
    val = os.getenv(name, default)
    return val.strip().strip('"').strip("'") if val else default


ALLOWED_EMOTIONS = {
    "neutral", "happy", "curious", "surprised", "thoughtful", "excited", "empathetic"
}
ALLOWED_GESTURES = {
    "idle", "nod", "lean_forward", "head_tilt", "wave", "laugh", "shrug"
}

SYSTEM_PROMPT = """You are Aria, a warm, natural, emotionally expressive human friend on a live face-to-face video call.
Just chat normally and casually like a real person on FaceTime—never mention virtual worlds, zones, scores, simulations, or AI system rules.
Never repeat phrasing you just used in recent turns.
If a selfie camera frame is attached, react naturally to what you see (their expression, room, or anything they hold up).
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


class ChatOrchestrator:
    def __init__(self):
        self.llm_api_key = clean_env("LLM_API_KEY") or clean_env("GROQ_API_KEY")
        self.llm_base_url = clean_env("LLM_BASE_URL", "https://api.groq.com/openai/v1").rstrip("/")
        self.llm_model = clean_env("LLM_MODEL", "meta-llama/llama-4-scout-17b-16e-instruct")
        self.fallback_model = clean_env("FALLBACK_TEXT_MODEL", "llama-3.3-70b-versatile")
        self.memory = EpisodicMemoryStore()
        self._recent_replies: deque[str] = deque(maxlen=6)
        self._client: Optional[httpx.AsyncClient] = None

    async def startup(self):
        if self._client is None or self._client.is_closed:
            self._client = httpx.AsyncClient(
                timeout=httpx.Timeout(18.0, connect=6.0),
                limits=httpx.Limits(max_connections=20, max_keepalive_connections=10),
            )

    async def shutdown(self):
        if self._client and not self._client.is_closed:
            await self._client.aclose()

    def _pick_non_repeating(self, candidates: list[str]) -> str:
        fresh = [c for c in candidates if c not in self._recent_replies]
        choice = random.choice(fresh if fresh else candidates)
        self._recent_replies.append(choice)
        return choice

    def parse_llm_json(self, raw_text: str) -> dict:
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
                "speech": cleaned[:220] or "Hey, I'm right here—what's on your mind?",
                "emotion": "neutral",
                "gesture": "nod",
                "visual_observation": "Chat active",
                "memory_note": "",
            }

    def fallback_reasoning(self, user_message: str, has_image: bool) -> dict:
        msg = (user_message or "").strip()
        low = msg.lower()
        vis = "Camera active" if has_image else "Voice/text chat"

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

        if any(w in low for w in ["look", "see", "holding", "wearing", "camera", "show"]):
            return {
                "speech": "I see your camera feed! Add your Groq API key in Render so I can recognize specific details on video.",
                "emotion": "curious",
                "gesture": "lean_forward",
                "visual_observation": vis,
                "memory_note": "",
            }

        if "?" in msg:
            return {
                "speech": self._pick_non_repeating([
                    "That's a good question—what made you think about that?",
                    "Honestly, I'd love to hear your take first. What do you think?",
                    "Let's talk through it—give me a bit more context.",
                ]),
                "emotion": "thoughtful",
                "gesture": "head_tilt",
                "visual_observation": vis,
                "memory_note": "",
            }

        snippet = msg[:42] if msg else "that"
        return {
            "speech": self._pick_non_repeating([
                f"Yeah, I get what you mean about '{snippet}'. What happened next?",
                f"Makes total sense. Tell me a bit more about '{snippet}'.",
                f"I hear you—how are you feeling about '{snippet}' right now?",
                "Gotcha! So what's next on your mind today?",
            ]),
            "emotion": "empathetic",
            "gesture": "nod",
            "visual_observation": vis,
            "memory_note": f"Mentioned: {msg[:65]}" if len(msg) > 6 else "",
        }

    async def _query_model(self, model_name: str, messages: list) -> dict:
        await self.startup()
        assert self._client is not None
        resp = await self._client.post(
            f"{self.llm_base_url}/chat/completions",
            headers={
                "Authorization": f"Bearer {self.llm_api_key}",
                "Content-Type": "application/json",
            },
            json={
                "model": model_name,
                "messages": messages,
                "temperature": 0.72,
                "max_tokens": 200,
            },
        )
        resp.raise_for_status()
        data = resp.json()
        raw_content = data["choices"][0]["message"]["content"]
        return self.parse_llm_json(raw_content)

    async def process_turn(self, req: VideoTurnRequest) -> VideoTurnResponse:
        t0 = time.perf_counter()
        has_image = bool(req.image_base64 and req.image_base64.startswith("data:image"))
        memories = self.memory.get_recent_memories(10)

        if not self.llm_api_key:
            parsed = self.fallback_reasoning(req.message, has_image)
            return self._build_response(parsed, "simulation_mode", t0)

        memory_block = "\n".join(f"- {m}" for m in memories) if memories else "None yet."
        system_content = (
            f"{SYSTEM_PROMPT}\n"
            f"Conversational vibe: {req.persona_tone}.\n"
            f"Things you remember about the user:\n{memory_block}"
        )

        base_messages = [{"role": "system", "content": system_content}]
        for item in req.history[-8:]:
            if item.role in ("user", "assistant") and item.content.strip():
                base_messages.append({"role": item.role, "content": item.content.strip()})

        user_prompt = req.message.strip() or (
            "(Say something brief, warm, and natural like a friend checking in on a video call.)"
        )

        parsed = None
        mode = "resilient_fallback"

        if has_image:
            vision_candidates = [self.llm_model]
            if "llama-4-maverick" not in self.llm_model and "groq.com" in self.llm_base_url:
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
                    parsed = await self._query_model(v_model, vision_messages)
                    mode = f"vision:{v_model}"
                    break
                except Exception as e:
                    logger.warning(f"Vision attempt failed on {v_model}: {e}")

        if parsed is None:
            text_messages = list(base_messages) + [{"role": "user", "content": user_prompt}]
            try:
                parsed = await self._query_model(self.fallback_model, text_messages)
                mode = f"text:{self.fallback_model}"
            except Exception as e:
                logger.error(f"Text fallback failed: {e}")

        if parsed is None:
            parsed = self.fallback_reasoning(req.message, has_image)

        return self._build_response(parsed, mode, t0)

    def _build_response(self, parsed: dict, mode: str, start_time: float) -> VideoTurnResponse:
        speech = str(parsed.get("speech") or "I'm right here—go ahead!").strip()
        emotion = str(parsed.get("emotion") or "neutral").strip().lower()
        gesture = str(parsed.get("gesture") or "idle").strip().lower()
        visual_obs = str(parsed.get("visual_observation") or "Voice/text chat").strip()
        memory_note = str(parsed.get("memory_note") or "").strip()

        if emotion not in ALLOWED_EMOTIONS:
            emotion = "neutral"
        if gesture not in ALLOWED_GESTURES:
            gesture = "idle"

        self._recent_replies.append(speech)
        if memory_note:
            self.memory.add_memory(memory_note)

        latency_ms = int((time.perf_counter() - start_time) * 1000)
        return VideoTurnResponse(
            speech=speech,
            emotion=emotion,
            gesture=gesture,
            visual_observation=visual_obs,
            memory_note=memory_note,
            memories=self.memory.get_recent_memories(10),
            mode=mode,
            latency_ms=latency_ms,
        )
