from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "Aria AI Human Communicator"
    app_version: str = "13.0.0"
    groq_api_key: str | None = None
    llm_api_key: str | None = None
    groq_model: str = "openai/gpt-oss-120b"
    groq_fallback_model: str | None = None
    groq_vision_model: str | None = None
    groq_transcription_model: str = "whisper-large-v3-turbo"
    groq_tts_model: str = "canopylabs/orpheus-v1-english"
    groq_tts_voice: str = "autumn"
    request_timeout: float = 20.0

    model_config = SettingsConfigDict(env_file=".env", case_sensitive=False, extra="ignore")

    @property
    def resolved_api_key(self) -> str:
        raw = self.groq_api_key or self.llm_api_key or ""
        return raw.strip().strip('"').strip("'")


@lru_cache
def get_settings() -> Settings:
    return Settings()
