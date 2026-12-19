# Aria — Live Face-to-Face AI Video Chat (v10)

Reactionary, state-driven face-to-face AI video communicator powered by Groq (`openai/gpt-oss-120b` + vision auto-discovery) with real-time listening nods, live webcam face-tracking gaze, JSON truncation guards, and live voice-to-text transcripts.

## Quick Deploy on Render (`arjun939201/AHC`)
1. Extract this zip and upload all files to the root of your GitHub repository.
2. In Render (**Web Service**):
   - **Build Command:** `python -m pip install --upgrade pip && python -m pip install -r requirements.txt`
   - **Start Command:** `python -m uvicorn backend.main:app --host 0.0.0.0 --port $PORT --proxy-headers`
3. Environment Variables:
   - `PYTHON_VERSION`: `3.13.5`
   - `GROQ_API_KEY`: Your Groq API key (`gsk_...`)
   - `GROQ_MODEL`: `openai/gpt-oss-120b`
