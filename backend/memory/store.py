import re
import sqlite3
import logging
from pathlib import Path
from typing import List

logger = logging.getLogger("aria.memory")

DATA_DIR = Path("data")
DATA_DIR.mkdir(exist_ok=True)
DB_PATH = DATA_DIR / "memory.db"


class EpisodicMemoryStore:
    def __init__(self, db_path: Path = DB_PATH):
        self.db_path = db_path
        self._init_db()

    def _init_db(self):
        with sqlite3.connect(self.db_path) as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS memories (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    character_id TEXT DEFAULT 'world',
                    note TEXT NOT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS world_events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    event_text TEXT NOT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
                """
            )
            conn.commit()

    def get_recent_memories(self, limit: int = 12) -> List[str]:
        try:
            with sqlite3.connect(self.db_path) as conn:
                rows = conn.execute(
                    "SELECT note FROM memories ORDER BY id DESC LIMIT ?", (limit,)
                ).fetchall()
                return [r[0] for r in reversed(rows)]
        except Exception as e:
            logger.error(f"Memory read failed: {e}")
            return []

    def add_memory(self, note: str, character_id: str = "world"):
        clean = re.sub(r"\s+", " ", (note or "")).strip()
        if len(clean) < 5:
            return
        try:
            with sqlite3.connect(self.db_path) as conn:
                recent = conn.execute(
                    "SELECT note FROM memories ORDER BY id DESC LIMIT 4"
                ).fetchall()
                if any(r[0].lower() == clean.lower() for r in recent):
                    return
                conn.execute(
                    "INSERT INTO memories (character_id, note) VALUES (?, ?)",
                    (character_id, clean[:240]),
                )
                conn.commit()
        except Exception as e:
            logger.error(f"Memory write failed: {e}")

    def log_world_event(self, event_text: str):
        clean = re.sub(r"\s+", " ", (event_text or "")).strip()
        if not clean:
            return
        try:
            with sqlite3.connect(self.db_path) as conn:
                conn.execute(
                    "INSERT INTO world_events (event_text) VALUES (?)",
                    (clean[:200],),
                )
                conn.execute(
                    "DELETE FROM world_events WHERE id NOT IN (SELECT id FROM world_events ORDER BY id DESC LIMIT 25)"
                )
                conn.commit()
        except Exception as e:
            logger.error(f"World event write failed: {e}")

    def get_recent_events(self, limit: int = 8) -> List[str]:
        try:
            with sqlite3.connect(self.db_path) as conn:
                rows = conn.execute(
                    "SELECT event_text FROM world_events ORDER BY id DESC LIMIT ?",
                    (limit,),
                ).fetchall()
                return [r[0] for r in reversed(rows)]
        except Exception as e:
            logger.error(f"World event read failed: {e}")
            return []

    def clear_all(self):
        try:
            with sqlite3.connect(self.db_path) as conn:
                conn.execute("DELETE FROM memories")
                conn.execute("DELETE FROM world_events")
                conn.commit()
        except Exception as e:
            logger.error(f"Memory clear failed: {e}")
