from fastapi.testclient import TestClient
from backend.main import app

client = TestClient(app)


def test_health_endpoint():
    res = client.get("/api/health")
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "ok"
    assert data["version"] == "13.1.0"


def test_video_turn_text_fallback():
    res = client.post("/api/video-turn", json={"message": "Hello Aria"})
    assert res.status_code == 200
    data = res.json()
    assert isinstance(data["speech"], str) and len(data["speech"]) > 0
    assert data["visual_observation"] == "Voice/text chat"
