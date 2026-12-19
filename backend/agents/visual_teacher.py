import html
from typing import Optional
from backend.schemas.world import VisualConceptCard

LEARN_TRIGGERS = (
    "how does", "how do", "explain", "teach me", "what is", "show me", "learn", "visualize", "diagram", "architecture"
)


def should_generate_visual(message: str) -> bool:
    low = (message or "").lower().strip()
    return len(low) > 6 and any(t in low for t in LEARN_TRIGGERS)


def build_visual_concept_card(topic: str, summary: str, points: list[str] | None = None) -> VisualConceptCard:
    clean_topic = (topic or "Interactive Concept").strip()[:64]
    clean_summary = (summary or "Live generative spatial breakdown.").strip()[:220]
    pts = [p.strip()[:90] for p in (points or []) if p and p.strip()][:3]
    if not pts:
        pts = [
            "Real-time perception & state capture",
            "Reasoning engine maps cause-and-effect",
            "Interactive feedback updates world loop",
        ]

    t_esc = html.escape(clean_topic)
    p1 = html.escape(pts[0][:34])
    p2 = html.escape(pts[1][:34])
    p3 = html.escape(pts[2][:34])

    svg = f'''<svg viewBox="0 0 420 140" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:auto;border-radius:10px;background:#091122;">
  <defs>
    <linearGradient id="g1" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0284c7" stop-opacity="0.35"/>
      <stop offset="100%" stop-color="#6366f1" stop-opacity="0.25"/>
    </linearGradient>
  </defs>
  <rect x="8" y="8" width="404" height="124" rx="10" fill="url(#g1)" stroke="#38bdf8" stroke-opacity="0.35"/>
  <text x="20" y="28" fill="#38bdf8" font-size="11" font-family="sans-serif" font-weight="bold">VISUAL MODEL: {t_esc}</text>
  <rect x="18" y="44" width="116" height="68" rx="8" fill="#0f172a" stroke="#38bdf8" stroke-opacity="0.6"/>
  <text x="76" y="72" text-anchor="middle" fill="#f8fafc" font-size="9.5" font-family="sans-serif">1. INPUT / SENSOR</text>
  <text x="76" y="90" text-anchor="middle" fill="#94a3b8" font-size="8" font-family="sans-serif">{p1}</text>
  <line x1="134" y1="78" x2="152" y2="78" stroke="#38bdf8" stroke-width="2"/>
  <rect x="152" y="44" width="116" height="68" rx="8" fill="#0f172a" stroke="#818cf8" stroke-opacity="0.7"/>
  <text x="210" y="72" text-anchor="middle" fill="#f8fafc" font-size="9.5" font-family="sans-serif">2. AI CORE LOGIC</text>
  <text x="210" y="90" text-anchor="middle" fill="#94a3b8" font-size="8" font-family="sans-serif">{p2}</text>
  <line x1="268" y1="78" x2="286" y2="78" stroke="#818cf8" stroke-width="2"/>
  <rect x="286" y="44" width="116" height="68" rx="8" fill="#0f172a" stroke="#34d399" stroke-opacity="0.7"/>
  <text x="344" y="72" text-anchor="middle" fill="#f8fafc" font-size="9.5" font-family="sans-serif">3. WORLD OUTPUT</text>
  <text x="344" y="90" text-anchor="middle" fill="#94a3b8" font-size="8" font-family="sans-serif">{p3}</text>
</svg>'''

    return VisualConceptCard(
        title=clean_topic,
        summary=clean_summary,
        diagram_svg=svg,
        key_points=pts,
    )
