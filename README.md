# Aria — AI-Powered Personalized Living World & Human Communicator (v5)

An expansionist, modular architecture upgrading the **Single-Frame AI Human Communicator (`arjun939201/AHC`)** into a living, AI-backed simulation world with autonomous citizens, WebSocket world state sync, camera visual triggers, and generative visual concept cards.

## Architecture Overview
- `backend/core/orchestrator.py` — **World Director** coordinating multimodal turns, WebSocket broadcasts, and an autonomous 18-second background simulation tick.
- `backend/agents/personas.py` — Multi-citizen roster (**Aria** in Neon Plaza, **Kael** in Cyber Forge, **Lyra** in Chrono Library) with persistent affinity, zones, and states.
- `backend/agents/visual_teacher.py` — Generative visual concept card engine that renders interactive SVG flow diagrams whenever the user asks to learn or visualize a concept.
- `backend/memory/store.py` — SQLite episodic memory & live world event log (`data/memory.db`).
- `backend/schemas/world.py` — Strict Pydantic schemas for character states, world snapshots, visual concept cards, and multimodal turns.
- `frontend/` — Real-time 60FPS expressive avatar stage, citizen switcher, draggable selfie camera PiP with motion-based visual trigger mode, and live world feed drawer.

## Quick Deploy on Render (`arjun939201/AHC`)
1. Extract this zip and upload all files to the root of your GitHub repository.
2. In Render (**Web Service**):
   - **Build Command:** `pip install -r requirements.txt`
   - **Start Command:** `uvicorn backend.main:app --host 0.0.0.0 --port $PORT`
3. Environment Variables:
   - `PYTHON_VERSION`: `3.11.9`
   - `GROQ_API_KEY` (or `LLM_API_KEY`): Your Groq API key
   - `LLM_BASE_URL`: `https://api.groq.com/openai/v1`
   - `LLM_MODEL`: `meta-llama/llama-4-scout-17b-16e-instruct`
