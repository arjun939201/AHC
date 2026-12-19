# Phase 1: Face-to-Face Selfie Camera AI Human Communicator

A real-time face-to-face video chat prototype where **both the user (via live selfie camera) and the AI human communicator (Aria)** appear on video together. Aria sees snapshots from your selfie camera, hears your voice, remembers context, and responds with real-time voice, facial expressions, and gestures.

## Stack
- **Backend:** Python, FastAPI, Uvicorn (Multimodal Vision + JSON Reasoning via Groq/OpenAI-compatible API, with smart fallback mode)
- **Frontend:** WebRTC Selfie Camera (`getUserMedia`), HTML5 Canvas Avatar, Web Speech API (STT + TTS)

## Render Deployment Settings
- **Build Command:** `pip install -r requirements.txt`
- **Start Command:** `uvicorn backend.main:app --host 0.0.0.0 --port $PORT`
- **Environment Variables:**
  - `PYTHON_VERSION`: `3.11.9`
  - `LLM_API_KEY`: Your Groq API key
  - `LLM_BASE_URL`: `https://api.groq.com/openai/v1`
  - `LLM_MODEL`: `meta-llama/llama-4-scout-17b-16e-instruct` (supports live selfie vision + fast reasoning)
