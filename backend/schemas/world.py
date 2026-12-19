from typing import List, Optional, Literal
from pydantic import BaseModel, Field

EmotionType = Literal[
    "neutral", "happy", "curious", "surprised", "thoughtful", "excited", "empathetic"
]
GestureType = Literal[
    "idle", "nod", "lean_forward", "head_tilt", "wave", "laugh", "shrug"
]
WorldZoneType = Literal[
    "Neon Plaza", "Cyber Forge", "Chrono Library", "Harbor Overlook"
]


class HistoryItem(BaseModel):
    role: str
    content: str


class CharacterState(BaseModel):
    id: str
    name: str
    role: str
    zone: str
    emotion: EmotionType = "neutral"
    gesture: GestureType = "idle"
    activity: str = "Observing the plaza"
    affinity: int = Field(default=50, ge=0, le=100)
    last_line: str = ""


class WorldStateSnapshot(BaseModel):
    world_time: str
    zone: str
    energy: int = Field(default=100, ge=0, le=100)
    score: int = Field(default=0, ge=0)
    active_character_id: str = "aria"
    characters: List[CharacterState]
    recent_events: List[str] = Field(default_factory=list)


class VisualConceptCard(BaseModel):
    title: str
    summary: str
    diagram_svg: str = ""
    key_points: List[str] = Field(default_factory=list)


class VideoTurnRequest(BaseModel):
    message: str = ""
    image_base64: Optional[str] = None
    history: List[HistoryItem] = Field(default_factory=list)
    persona_tone: Optional[str] = "warm"
    active_character_id: str = "aria"
    zone: str = "Neon Plaza"
    is_ambient_checkin: bool = False
    is_camera_trigger: bool = False


class VideoTurnResponse(BaseModel):
    speaker_id: str
    speaker_name: str
    speech: str
    emotion: EmotionType
    gesture: GestureType
    visual_observation: str
    memory_note: str
    memories: List[str]
    world_state: WorldStateSnapshot
    visual_concept: Optional[VisualConceptCard] = None
    mode: str
    latency_ms: int
