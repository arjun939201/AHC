from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "Aria AI Human Communicator"
    app_version: str = "10.0.0"
    groq_api_key: str | None = None
    llm_api_key: str | None = None
    groq_model: str = "openai/gpt-oss-120b"
    groq_fallback_model: str | None = None
    groq_vision_model: str | None = None
    request_timeout: float = 20.0

    model_config = SettingsConfigDict(env_file=".env", case_sensitive=False, extra="ignore")

    @property
    def resolved_api_key(self) -> str:
        raw = self.groq_api_key or self.llm_api_key or ""
        return raw.strip().strip('"').strip("'")


@lru_cache
def get_settings() -> Settings:
    return Settings()
