# Aria — World-Class Face-to-Face AI Human Communicator (v4)

A production-ready, zero-defect, face-to-face selfie video call platform where **you (via live selfie camera + voice)** and **Aria (a real-time 2.5D expressive virtual human)** communicate naturally with live visual awareness, audio-reactive lip-sync, ambient presence, and persistent episodic memory.

## What Makes v4 World-Class & Bulletproof
- **Zero-Mistake Configuration:** Works out of the box on Render with `GROQ_API_KEY` or `LLM_API_KEY` (automatically trims accidental quotes/whitespace), pins `PYTHON_VERSION=3.11.9`, and uses unpinned wheels in `requirements.txt` for instant builds.
- **Resilient Multimodal Vision Pipeline:**
  - Automatically tries your primary vision model (`meta-llama/llama-4-scout-17b-16e-instruct`), seamlessly cascades to `meta-llama/llama-4-maverick-17b-128e-instruct` or `llama-3.3-70b-versatile` if a model is temporarily busy or rate-limited, and never drops the call.
  - Built-in client-side rate-limit guard + automatic ambient presence check-ins so Aria feels alive even during quiet moments.
- **Studio Video Call UX (`frontend/`):**
  - Full-bleed mobile & desktop glassmorphic call stage with live call timer, audio activity visualizer ring around Aria, draggable Picture-in-Picture (PiP) selfie camera preview, front/rear camera flip, voice barge-in interruption, and natural voice selection.
  - Persistent SQLite episodic memory (`data/memory.db`) with a slide-over memory inspector and one-tap reset.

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
