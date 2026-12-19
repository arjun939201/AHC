# Aria — Live Face-to-Face AI Video Chat (v7)

A clean, optimized face-to-face selfie video call and chat app where Aria talks naturally like a real friend on FaceTime—with live voice-to-text transcripts, anti-echo & deduplication guards, pooled HTTP connections, and persistent notes.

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
