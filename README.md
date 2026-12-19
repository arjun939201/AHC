# Aria — Live Face-to-Face AI Video Chat (v9)

Built using the exact `pydantic-settings` + `openai/gpt-oss-120b` + `/openai/v1/models` Groq pipeline proven in **Factygo**, paired with live voice-to-text transcripts and anti-echo guards.

## Quick Deploy on Render (`arjun939201/AHC`)
1. Extract this zip and upload all files to the root of your GitHub repository.
2. In Render (**Web Service**):
   - **Build Command:** `python -m pip install --upgrade pip && python -m pip install -r requirements.txt`
   - **Start Command:** `python -m uvicorn backend.main:app --host 0.0.0.0 --port $PORT --proxy-headers`
3. Environment Variables (same as Factygo):
   - `PYTHON_VERSION`: `3.13.5`
   - `GROQ_API_KEY`: Your Groq API key (`gsk_...`)
   - `GROQ_MODEL`: `openai/gpt-oss-120b`
