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
            conn.execute("PRAGMA journal_mode=WAL;")
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS memories (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    note TEXT NOT NULL,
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

    def add_memory(self, note: str):
        clean = re.sub(r"\s+", " ", (note or "")).strip()
        if len(clean) < 5:
            return
        try:
            with sqlite3.connect(self.db_path) as conn:
                recent = conn.execute(
                    "SELECT note FROM memories ORDER BY id DESC LIMIT 6"
                ).fetchall()
                if any(r[0].lower() == clean.lower() for r in recent):
                    return
                conn.execute("INSERT INTO memories (note) VALUES (?)", (clean[:240],))
                conn.commit()
        except Exception as e:
            logger.error(f"Memory write failed: {e}")

    def clear_all(self):
        try:
            with sqlite3.connect(self.db_path) as conn:
                conn.execute("DELETE FROM memories")
                conn.commit()
        except Exception as e:
            logger.error(f"Memory clear failed: {e}")
