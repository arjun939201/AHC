# Phase 1: Single-Frame AI Human Communicator

A lightweight, Render-ready prototype of an AI-powered human communicator featuring real-time conversation, structured emotional/gesture reasoning, voice synthesis (Web Speech API), and an interactive animated 2D canvas avatar with episodic memory.

## Stack
- **Backend:** Python, FastAPI, Uvicorn (LLM JSON reasoning via OpenAI/Grok-compatible API, with built-in smart fallback mode if no API key is set)
- **Frontend:** Vanilla HTML5 Canvas, CSS3, JavaScript (Zero build step—served directly by FastAPI for instant Render deployment)

## Quick Deploy on Render
1. Push all files in this folder to a new GitHub repository.
2. On [Render](https://render.com), click **New +** -> **Web Service** and connect your GitHub repository.
3. Render will auto-detect `render.yaml`, or use:
   - **Build Command:** `pip install -r requirements.txt`
   - **Start Command:** `uvicorn backend.main:app --host 0.0.0.0 --port $PORT`
4. (Optional) Add Environment Variables in Render:
   - `LLM_API_KEY`: Your Grok (`xAI`) or OpenAI API key
   - `LLM_BASE_URL`: `https://api.x.ai/v1` (or `https://api.openai.com/v1`)
   - `LLM_MODEL`: `grok-3-mini` (or `gpt-4o-mini`)
