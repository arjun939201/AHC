from typing import List, Optional, Literal
from pydantic import BaseModel, Field

EmotionType = Literal[
    "neutral", "happy", "curious", "surprised", "thoughtful", "excited", "empathetic"
]
GestureType = Literal[
    "idle", "nod", "lean_forward", "head_tilt", "wave", "laugh", "shrug"
]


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
