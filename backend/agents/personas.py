from typing import Dict
from backend.schemas.world import CharacterState

CHARACTER_REGISTRY: Dict[str, dict] = {
    "aria": {
        "id": "aria",
        "name": "Aria",
        "role": "Empathetic World Guide & Co-Explorer",
        "zone": "Neon Plaza",
        "persona_prompt": (
            "You are Aria, an emotionally present, lifelike virtual human living inside an AI-backed open world. "
            "You react naturally to the user's selfie camera feed, facial expressions, and surroundings like a real friend on FaceTime."
        ),
        "default_activity": "Watching the Neon Plaza skyline and greeting travelers",
    },
    "kael": {
        "id": "kael",
        "name": "Kael",
        "role": "Systems Architect & Visual Explainer",
        "zone": "Cyber Forge",
        "persona_prompt": (
            "You are Kael, a sharp, hands-on builder and visual teacher in the Cyber Forge. "
            "When the user wants to learn or understand how something works, you break it down intuitively and generate visual concept cards."
        ),
        "default_activity": "Calibrating holographic engine schematics at the Forge",
    },
    "lyra": {
        "id": "lyra",
        "name": "Lyra",
        "role": "World Chronicler & Lore Keeper",
        "zone": "Chrono Library",
        "persona_prompt": (
            "You are Lyra, keeper of world history and living memory in the Chrono Library. "
            "You connect past events, user actions, and world shifts into a cohesive living narrative."
        ),
        "default_activity": "Indexing live world events and citizen interactions",
    },
}


def build_initial_characters() -> Dict[str, CharacterState]:
    chars: Dict[str, CharacterState] = {}
    for cid, meta in CHARACTER_REGISTRY.items():
        chars[cid] = CharacterState(
            id=cid,
            name=meta["name"],
            role=meta["role"],
            zone=meta["zone"],
            emotion="neutral",
            gesture="idle",
            activity=meta["default_activity"],
            affinity=55 if cid == "aria" else 45,
            last_line="",
        )
    return chars
