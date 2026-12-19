export const anim = {
  t: 0,
  emotion: "neutral",
  gesture: "idle",
  isSpeaking: false,
  isListeningUser: false,
  isThinking: false,
  ackNod: 0,
  syllablePulse: 0,
  audioLevel: 0,
  mouthOpen: 0,
  blinkTimer: 0,
  nextBlinkAt: 160,
  isBlinking: false,
  headX: 0,
  headY: 0,
  headTilt: 0,
  headScale: 1,
  eyeLookX: 0,
  eyeLookY: 0,
  trackedUserX: 0,
  trackedUserY: 0,
  userSmiling: false,
  history: []
};

export function initAvatarRenderer(canvas) {
  const ctx = canvas.getContext("2d");
  let rafId = null;

  function resizeCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener("resize", resizeCanvas);
  resizeCanvas();

  function renderFrame() {
    anim.t += 0.045;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    ctx.clearRect(0, 0, w, h);

    // Center Aria in the open stage space next to the left chat panel on wide screens
    const centerX = w > 768 ? w * 0.56 : w * 0.5;

    // State-responsive ambient halo
    const pulse = anim.isSpeaking ? 1 + Math.sin(anim.t * 8) * 0.05 : 1;
    const auraColor = anim.isSpeaking
      ? "rgba(56, 189, 248, 0.22)"
      : anim.isListeningUser
      ? "rgba(34, 197, 94, 0.16)"
      : anim.isThinking
      ? "rgba(168, 85, 247, 0.16)"
      : "rgba(99, 102, 241, 0.09)";
    const bgGrad = ctx.createRadialGradient(centerX, h * 0.42, 20, centerX, h * 0.42, Math.max(w, h) * 0.55 * pulse);
    bgGrad.addColorStop(0, auraColor);
    bgGrad.addColorStop(1, "rgba(4, 7, 15, 0)");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // Randomized natural blinking (2.5s - 5.5s intervals)
    anim.blinkTimer++;
    if (anim.blinkTimer === anim.nextBlinkAt) anim.isBlinking = true;
    if (anim.blinkTimer >= anim.nextBlinkAt + 8) {
      anim.isBlinking = false;
      anim.blinkTimer = 0;
      anim.nextBlinkAt = Math.floor(140 + Math.random() * 180);
    }

    anim.ackNod *= 0.86;

    let targetX = anim.trackedUserX * 0.35;
    let targetY = Math.sin(anim.t * 0.45) * 1.1;
    let targetTilt = anim.trackedUserX * 0.008;
    let targetScale = 1.0;
    let targetEyeX = anim.trackedUserX;
    let targetEyeY = anim.trackedUserY;

    if (anim.isThinking) {
      targetEyeX = 3.4;
      targetEyeY = -2.4;
      targetTilt = 0.06;
      targetY -= 2;
    } else if (anim.isListeningUser) {
      targetScale = 1.045;
      targetTilt = 0.035 + anim.trackedUserX * 0.006;
      targetY += anim.ackNod * 7.5;
    } else if (anim.isSpeaking) {
      targetScale = 1.03;
      const beat = anim.audioLevel > 0.02 ? anim.audioLevel * 14 : (anim.syllablePulse - 0.75) * 6.5;
      targetY += beat;
    }

    if (anim.gesture === "nod") targetY += Math.sin(anim.t * 5.5) * 9;
    if (anim.gesture === "head_tilt") targetTilt = 0.11;
    if (anim.gesture === "lean_forward") targetScale = 1.08;
    if (anim.gesture === "wave") targetX += Math.sin(anim.t * 3.5) * 5;
    if (anim.gesture === "laugh") { targetY += Math.abs(Math.sin(anim.t * 7)) * -7; targetTilt = -0.05; }
    if (anim.gesture === "shrug") { targetTilt = 0.07; targetY -= 5; }

    anim.headX += (targetX - anim.headX) * 0.14;
    anim.headY += (targetY - anim.headY) * 0.14;
    anim.headTilt += (targetTilt - anim.headTilt) * 0.14;
    anim.headScale += (targetScale - anim.headScale) * 0.14;
    anim.eyeLookX += (targetEyeX - anim.eyeLookX) * 0.18;
    anim.eyeLookY += (targetEyeY - anim.eyeLookY) * 0.18;

    const baseScale = Math.min(w, h) / 480;
    ctx.save();
    ctx.translate(centerX + anim.headX, h * 0.44 + anim.headY);
    ctx.scale(baseScale * anim.headScale, baseScale * anim.headScale);
    ctx.rotate(anim.headTilt);

    // Back Hair
    ctx.fillStyle = "#161e31";
    ctx.beginPath();
    ctx.ellipse(0, 15, 96, 128, 0, 0, Math.PI * 2);
    ctx.fill();

    // Shoulders & Jacket
    const shoulderLift = anim.gesture === "shrug" ? -12 : 0;
    const jacketGrad = ctx.createLinearGradient(0, 95, 0, 220);
    jacketGrad.addColorStop(0, "#1d4ed8");
    jacketGrad.addColorStop(1, "#0f172a");
    ctx.fillStyle = jacketGrad;
    ctx.beginPath();
    ctx.ellipse(0, 175 + shoulderLift, 138, 82, 0, Math.PI, 0);
    ctx.fill();

    // Collar
    ctx.fillStyle = "#e2e8f0";
    ctx.beginPath();
    ctx.moveTo(-34, 102 + shoulderLift);
    ctx.lineTo(0, 148 + shoulderLift);
    ctx.lineTo(34, 102 + shoulderLift);
    ctx.closePath();
    ctx.fill();

    // Neck
    ctx.fillStyle = "#d99b66";
    ctx.fillRect(-23, 68, 46, 48);
    ctx.fillStyle = "rgba(0,0,0,0.16)";
    ctx.beginPath();
    ctx.ellipse(0, 82, 26, 14, 0, 0, Math.PI * 2);
    ctx.fill();

    // Face Base
    const skinGrad = ctx.createRadialGradient(-18, -22, 10, 0, 0, 105);
    skinGrad.addColorStop(0, "#fbd3a8");
    skinGrad.addColorStop(0.75, "#eab37e");
    skinGrad.addColorStop(1, "#cf8e55");
    ctx.fillStyle = skinGrad;
    ctx.beginPath();
    ctx.ellipse(0, 0, 76, 96, 0, 0, Math.PI * 2);
    ctx.fill();

    // Cheek Blush
    ctx.fillStyle = (anim.emotion === "happy" || anim.emotion === "excited" || anim.userSmiling)
      ? "rgba(244, 63, 94, 0.22)"
      : "rgba(244, 63, 94, 0.10)";
    ctx.beginPath();
    ctx.ellipse(-42, 20, 16, 10, 0, 0, Math.PI * 2);
    ctx.ellipse(42, 20, 16, 10, 0, 0, Math.PI * 2);
    ctx.fill();

    // Front Hair
    ctx.fillStyle = "#1e293b";
    ctx.beginPath();
    ctx.ellipse(0, -48, 80, 56, 0, Math.PI, 0);
    ctx.quadraticCurveTo(45, -35, 76, -15);
    ctx.quadraticCurveTo(20, -52, -76, -15);
    ctx.fill();

    // Eyebrows
    let browY = -26;
    let browTilt = 0;
    if (anim.isListeningUser) { browY = -29; browTilt = -0.08; }
    if (anim.isThinking) { browY = -28; browTilt = 0.14; }
    if (anim.emotion === "curious") { browY = -31; browTilt = -0.18; }
    if (anim.emotion === "surprised" || anim.emotion === "excited") { browY = -35; }
    if (anim.emotion === "thoughtful") { browTilt = 0.14; }
    if (anim.emotion === "empathetic") { browY = -28; browTilt = 0.12; }

    ctx.strokeStyle = "#1e293b";
    ctx.lineWidth = 4.2;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-45, browY);
    ctx.quadraticCurveTo(-30, browY - 4, -16, browY + browTilt * 24);
    ctx.moveTo(16, browY - browTilt * 24);
    ctx.quadraticCurveTo(30, browY - 4, 45, browY);
    ctx.stroke();

    // Eyes
    [-29, 29].forEach((ex) => {
      if (anim.isBlinking) {
        ctx.strokeStyle = "#1e293b";
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(ex - 12, -6);
        ctx.quadraticCurveTo(ex, -2, ex + 12, -6);
        ctx.stroke();
      } else {
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.ellipse(ex, -7, 13, 9.5, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#0284c7";
        ctx.beginPath();
        ctx.arc(ex + anim.eyeLookX, -7 + anim.eyeLookY, 6.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#090d16";
        ctx.beginPath();
        ctx.arc(ex + anim.eyeLookX, -7 + anim.eyeLookY, 3.1, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(ex + anim.eyeLookX - 2, -9 + anim.eyeLookY, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
    });

    // Nose
    ctx.strokeStyle = "rgba(161, 98, 55, 0.45)";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(0, -2);
    ctx.quadraticCurveTo(-4, 15, 2, 18);
    ctx.stroke();

    // Lip-Sync & Mouth (Web Audio waveform when HD voice active, or word-boundary cadence)
    if (anim.isSpeaking) {
      if (anim.audioLevel > 0.015) {
        const targetMouth = Math.min(14, anim.audioLevel * 48);
        anim.mouthOpen += (targetMouth - anim.mouthOpen) * 0.45;
      } else {
        anim.syllablePulse = Math.max(0.75, anim.syllablePulse * 0.94);
        const wave = (Math.abs(Math.sin(anim.t * 6.8)) * 10 + 2.5) * anim.syllablePulse;
        anim.mouthOpen += (wave - anim.mouthOpen) * 0.38;
      }
    } else {
      anim.mouthOpen += (0 - anim.mouthOpen) * 0.25;
    }

    ctx.save();
    ctx.translate(0, 42);
    if (anim.mouthOpen > 1.2) {
      ctx.fillStyle = "#7f1d1d";
      ctx.beginPath();
      ctx.ellipse(0, 0, 17, anim.mouthOpen, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(-10, -anim.mouthOpen + 1, 20, Math.min(4, anim.mouthOpen * 0.5));
    } else if (anim.isListeningUser || anim.userSmiling) {
      ctx.strokeStyle = "#991b1b";
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(0, -8, 18, 0.2 * Math.PI, 0.8 * Math.PI);
      ctx.stroke();
    } else if (anim.emotion === "happy" || anim.emotion === "excited" || anim.gesture === "laugh") {
      ctx.strokeStyle = "#991b1b";
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(0, -6, 20, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
    } else if (anim.emotion === "surprised") {
      ctx.fillStyle = "#7f1d1d";
      ctx.beginPath();
      ctx.arc(0, 2, 8, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.strokeStyle = "#991b1b";
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(-16, 0);
      ctx.quadraticCurveTo(0, 4, 16, 0);
      ctx.stroke();
    }
    ctx.restore();

    // Waving Hand
    if (anim.gesture === "wave") {
      const waveAngle = Math.sin(anim.t * 6.5) * 0.38;
      ctx.save();
      ctx.translate(124, 78);
      ctx.rotate(waveAngle);
      ctx.fillStyle = "#eab37e";
      ctx.beginPath();
      ctx.ellipse(0, -24, 16, 25, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
    rafId = requestAnimationFrame(renderFrame);
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    } else if (!rafId) {
      rafId = requestAnimationFrame(renderFrame);
    }
  });

  rafId = requestAnimationFrame(renderFrame);
}
