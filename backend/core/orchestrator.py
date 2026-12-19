import os
import re
import json
import time
import random
import asyncio
import logging
from datetime import datetime
from typing import Dict, List, Optional, Set
import httpx
from fastapi import WebSocket

from backend.schemas.world import (
    CharacterState,
    WorldStateSnapshot,
    VideoTurnRequest,
    VideoTurnResponse,
)
from backend.memory.store import EpisodicMemoryStore
from backend.agents.personas import CHARACTER_REGISTRY, build_initial_characters
from backend.agents.visual_teacher import should_generate_visual, build_visual_concept_card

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

AUTONOMOUS_WORLD_BEATS = [
    ("aria", "happy", "wave", "Scanning Neon Plaza foot traffic and waving to passersby", "Aria noticed rising activity near Neon Plaza."),
    ("kael", "thoughtful", "lean_forward", "Testing a new real-time physics shader at Cyber Forge", "Kael updated the Cyber Forge simulation rig."),
    ("lyra", "curious", "head_tilt", "Cross-referencing citizen memories in Chrono Library", "Lyra archived a new chapter in the Chrono Library."),
    ("aria", "curious", "head_tilt", "Listening to ambient city pulse and checking user presence", "Aria tuned into the city ambient frequency."),
]


class WorldOrchestrator:
    def __init__(self):
        self.llm_api_key = clean_env("LLM_API_KEY") or clean_env("GROQ_API_KEY")
        self.llm_base_url = clean_env("LLM_BASE_URL", "https://api.groq.com/openai/v1").rstrip("/")
        self.llm_model = clean_env("LLM_MODEL", "meta-llama/llama-4-scout-17b-16e-instruct")
        self.fallback_model = clean_env("FALLBACK_TEXT_MODEL", "llama-3.3-70b-versatile")

        self.memory = EpisodicMemoryStore()
        self.characters: Dict[str, CharacterState] = build_initial_characters()
        self.active_character_id: str = "aria"
        self.current_zone: str = "Neon Plaza"
        self.score: int = 100
        self.energy: int = 92
        self.tick_count: int = 0
        self.clients: Set[WebSocket] = set()
        self._tick_task: Optional[asyncio.Task] = None

    def start_background_loop(self):
        if self._tick_task is None or self._tick_task.done():
            self._tick_task = asyncio.create_task(self._world_tick_worker())

    async def stop_background_loop(self):
        if self._tick_task and not self._tick_task.done():
            self._tick_task.cancel()
            try:
                await self._tick_task
            except asyncio.CancelledError:
                pass

    async def connect_ws(self, ws: WebSocket):
        await ws.accept()
        self.clients.add(ws)
        await ws.send_json({
            "type": "world_snapshot",
            "world_state": self.get_world_snapshot().model_dump(),
        })

    def disconnect_ws(self, ws: WebSocket):
        self.clients.discard(ws)

    async def broadcast(self, payload: dict):
        if not self.clients:
            return
        dead: List[WebSocket] = []
        for ws in list(self.clients):
            try:
                await ws.send_json(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.clients.discard(ws)

    def get_world_snapshot(self) -> WorldStateSnapshot:
        now_str = datetime.now().strftime("%H:%M")
        events = self.memory.get_recent_events(6)
        if not events:
            events = ["World simulation initialized — citizens active across zones."]
        return WorldStateSnapshot(
            world_time=now_str,
            zone=self.current_zone,
            energy=self.energy,
            score=self.score,
            active_character_id=self.active_character_id,
            characters=list(self.characters.values()),
            recent_events=events,
        )

    async def _world_tick_worker(self):
        while True:
            await asyncio.sleep(18)
            self.tick_count += 1
            cid, emo, gest, activity, event_msg = random.choice(AUTONOMOUS_WORLD_BEATS)
            char = self.characters.get(cid)
            if char:
                char.emotion = emo
                char.gesture = gest
                char.activity = activity
            self.energy = min(100, self.energy + 1)
            self.memory.log_world_event(event_msg)
            await self.broadcast({
                "type": "world_tick",
                "event": event_msg,
                "world_state": self.get_world_snapshot().model_dump(),
            })

    def select_character(self, character_id: str, zone: Optional[str] = None) -> WorldStateSnapshot:
        if character_id in self.characters:
            self.active_character_id = character_id
            if zone:
                self.current_zone = zone
            else:
                self.current_zone = self.characters[character_id].zone
            self.memory.log_world_event(
                f"User switched focus to {self.characters[character_id].name} in {self.current_zone}."
            )
        return self.get_world_snapshot()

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
                "speech": cleaned[:220] or "I'm right here with you in the world!",
                "emotion": "neutral",
                "gesture": "nod",
                "visual_observation": "Frame synced",
                "memory_note": "",
                "visual_points": [],
            }

    def fallback_reasoning(self, char: CharacterState, user_message: str, has_image: bool, is_cam_trigger: bool) -> dict:
        msg = (user_message or "").lower()
        vis = "Live camera visual trigger active" if has_image else "Camera paused"

        if is_cam_trigger:
            return {
                "speech": f"Visual trigger locked! {char.name} detected movement in your camera feed—world score boosted!",
                "emotion": "excited",
                "gesture": "lean_forward",
                "visual_observation": "Camera visual trigger detected",
                "memory_note": "Triggered a real-world camera interaction event.",
                "visual_points": [],
            }

        if any(w in msg for w in ["hello", "hi", "hey", "joined", "start"]):
            return {
                "speech": f"Hey! Welcome to {self.current_zone}. I'm {char.name}—ready to explore or build whenever you are.",
                "emotion": "happy",
                "gesture": "wave",
                "visual_observation": vis,
                "memory_note": f"Connected with {char.name} in {self.current_zone}.",
                "visual_points": [],
            }

        if should_generate_visual(user_message):
            return {
                "speech": f"I projected a live visual concept card for you right here in {self.current_zone}. Check the flow below!",
                "emotion": "curious",
                "gesture": "lean_forward",
                "visual_observation": vis,
                "memory_note": f"Explored concept: {user_message[:60]}",
                "visual_points": [
                    "Camera & text signals captured",
                    "AI world director links context",
                    "Interactive visual state rendered",
                ],
            }

        variants = [
            f"Got it—'{user_message[:45]}'. {char.name} updated {self.current_zone} around that. What's our next move?",
            f"Interesting point about '{user_message[:45]}'. How do you want {char.name} to respond in this world?",
            f"Logged in {self.current_zone}! Tell {char.name} what you want to explore or test next.",
            f"Heard you clearly on '{user_message[:45]}'. Want a visual breakdown or a live camera scan next?",
        ]
        return {
            "speech": random.choice(variants),
            "emotion": "empathetic",
            "gesture": "nod",
            "visual_observation": vis,
            "memory_note": f"Shared: {user_message[:65]}" if len(user_message.strip()) > 6 else "",
            "visual_points": [],
        }

    async def _query_model(self, client: httpx.AsyncClient, model_name: str, messages: list) -> dict:
        resp = await client.post(
            f"{self.llm_base_url}/chat/completions",
            headers={
                "Authorization": f"Bearer {self.llm_api_key}",
                "Content-Type": "application/json",
            },
            json={
                "model": model_name,
                "messages": messages,
                "temperature": 0.65,
                "max_tokens": 280,
            },
        )
        resp.raise_for_status()
        data = resp.json()
        raw_content = data["choices"][0]["message"]["content"]
        return self.parse_llm_json(raw_content)

    async def process_turn(self, req: VideoTurnRequest) -> VideoTurnResponse:
        t0 = time.perf_counter()
        cid = req.active_character_id if req.active_character_id in self.characters else self.active_character_id
        self.active_character_id = cid
        char = self.characters[cid]
        meta = CHARACTER_REGISTRY[cid]
        if req.zone:
            self.current_zone = req.zone

        has_image = bool(req.image_base64 and req.image_base64.startswith("data:image"))
        memories = self.memory.get_recent_memories(10)
        recent_events = self.memory.get_recent_events(4)
        wants_visual = should_generate_visual(req.message)

        if not self.llm_api_key:
            parsed = self.fallback_reasoning(char, req.message, has_image, req.is_camera_trigger)
            return await self._finalize_turn(char, req.message, parsed, "simulation_mode", t0, wants_visual, req.is_camera_trigger)

        memory_block = "\n".join(f"- {m}" for m in memories) if memories else "None yet."
        world_block = "\n".join(f"- {e}" for e in recent_events) if recent_events else "Calm world state."

        system_content = f"""{meta['persona_prompt']}
Current World Zone: {self.current_zone} | User Score: {self.score} | Energy: {self.energy}%.
Tone: {req.persona_tone}.
Speak naturally in 1-2 engaging spoken sentences (under 40 words)—like a living inhabitant of this AI world.
Recent World Events:
{world_block}
Episodic Memories:
{memory_block}

Output ONLY strict JSON:
{{
  "speech": "Your natural spoken reply.",
  "emotion": "neutral | happy | curious | surprised | thoughtful | excited | empathetic",
  "gesture": "idle | nod | lean_forward | head_tilt | wave | laugh | shrug",
  "visual_observation": "Concise 4-9 word note of camera frame or 'Voice/text interaction'.",
  "memory_note": "One short sentence of a durable fact learned, or empty string.",
  "visual_points": ["3 short bullet points if user asked to learn/explain something, else empty list"]
}}
"""

        base_messages = [{"role": "system", "content": system_content}]
        for item in req.history[-6:]:
            if item.role in ("user", "assistant") and item.content.strip():
                base_messages.append({"role": item.role, "content": item.content.strip()})

        if req.is_camera_trigger:
            user_prompt = req.message.strip() or "(Camera Visual Trigger fired! React to what you see in the live camera frame as an in-world event.)"
        else:
            user_prompt = req.message.strip() or "(Ambient check-in: Observe the user on camera and share a brief in-world comment.)"

        parsed = None
        mode = "resilient_fallback"

        async with httpx.AsyncClient(timeout=20.0) as client:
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
                        parsed = await self._query_model(client, v_model, vision_messages)
                        mode = f"vision:{v_model}"
                        break
                    except Exception as e:
                        logger.warning(f"Vision failed on {v_model}: {e}")

            if parsed is None:
                text_messages = list(base_messages) + [{"role": "user", "content": user_prompt}]
                try:
                    parsed = await self._query_model(client, self.fallback_model, text_messages)
                    mode = f"text:{self.fallback_model}"
                except Exception as e:
                    logger.error(f"Text fallback failed: {e}")

        if parsed is None:
            parsed = self.fallback_reasoning(char, req.message, has_image, req.is_camera_trigger)

        return await self._finalize_turn(char, req.message, parsed, mode, t0, wants_visual, req.is_camera_trigger)

    async def _finalize_turn(
        self,
        char: CharacterState,
        user_message: str,
        parsed: dict,
        mode: str,
        start_time: float,
        wants_visual: bool,
        is_camera_trigger: bool,
    ) -> VideoTurnResponse:
        speech = str(parsed.get("speech") or f"I'm right here with you in {self.current_zone}.").strip()
        emotion = str(parsed.get("emotion") or "neutral").strip().lower()
        gesture = str(parsed.get("gesture") or "idle").strip().lower()
        visual_obs = str(parsed.get("visual_observation") or "Live frame synced").strip()
        memory_note = str(parsed.get("memory_note") or "").strip()
        visual_points = parsed.get("visual_points") if isinstance(parsed.get("visual_points"), list) else []

        if emotion not in ALLOWED_EMOTIONS:
            emotion = "neutral"
        if gesture not in ALLOWED_GESTURES:
            gesture = "idle"

        # Update character & world simulation state
        char.emotion = emotion
        char.gesture = gesture
        char.last_line = speech
        char.activity = f"Conversing with user in {self.current_zone}"
        char.affinity = min(100, char.affinity + 2)

        if is_camera_trigger:
            self.score += 25
            self.energy = max(10, self.energy - 3)
            self.memory.log_world_event(f"Camera visual trigger event with {char.name} (+25 Score).")
        else:
            self.score += 10
            self.memory.log_world_event(f"{char.name} responded in {self.current_zone}.")

        if memory_note:
            self.memory.add_memory(memory_note, character_id=char.id)

        visual_card = None
        if wants_visual or visual_points:
            visual_card = build_visual_concept_card(
                topic=user_message or "World Concept",
                summary=speech,
                points=[str(x) for x in visual_points],
            )

        snapshot = self.get_world_snapshot()
        await self.broadcast({
            "type": "character_turn",
            "speaker_id": char.id,
            "speech": speech,
            "emotion": emotion,
            "gesture": gesture,
            "world_state": snapshot.model_dump(),
        })

        latency_ms = int((time.perf_counter() - start_time) * 1000)
        return VideoTurnResponse(
            speaker_id=char.id,
            speaker_name=char.name,
            speech=speech,
            emotion=emotion,
            gesture=gesture,
            visual_observation=visual_obs,
            memory_note=memory_note,
            memories=self.memory.get_recent_memories(10),
            world_state=snapshot,
            visual_concept=visual_card,
            mode=mode,
            latency_ms=latency_ms,
        )
