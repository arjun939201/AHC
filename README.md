# Aria — Live Face-to-Face AI Video Chat (v11)

Streamlined, mobile-first face-to-face AI video communicator powered by Groq (`openai/gpt-oss-120b` + vision auto-discovery), featuring a modular ES-module frontend, 4-state reactionary avatar behavior, live webcam face-tracking gaze, and flat backend architecture.

## Project Structure
```text
├── backend/
│   ├── main.py          # FastAPI routes, static mount & error handling
│   ├── config.py        # Pydantic Settings environment loader
│   ├── llm.py           # Groq model discovery, vision/text routing & JSON salvage
│   └── memory.py        # SQLite WAL persistent notes store
├── frontend/
│   ├── index.html       # Clean 3-layer mobile call stage & thumb-zone dock
│   ├── style.css        # GPU-optimized glassmorphic styling
│   └── js/
│       ├── avatar.js    # 60FPS reactionary 2D avatar & visibility battery guard
│       ├── media.js     # Webcam 320x240 sampler, FaceDetector gaze & speech I/O
│       └── main.js      # UI state, drawer log & API wiring
├── tests/
│   └── test_api.py      # Health & video-turn endpoint smoke tests
├── render.yaml
└── requirements.txt
```

## Quick Deploy on Render (`arjun939201/AHC`)
1. Extract this zip and upload all files to the root of your GitHub repository.
2. In Render (**Web Service**):
   - **Build Command:** `python -m pip install --upgrade pip && python -m pip install -r requirements.txt`
   - **Start Command:** `python -m uvicorn backend.main:app --host 0.0.0.0 --port $PORT --proxy-headers`
3. Environment Variables:
   - `PYTHON_VERSION`: `3.13.5`
   - `GROQ_API_KEY`: Your Groq API key (`gsk_...`)
   - `GROQ_MODEL`: `openai/gpt-oss-120b`
