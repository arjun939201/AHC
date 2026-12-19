const avatarCanvas = document.getElementById("avatarCanvas");
const ctx = avatarCanvas.getContext("2d");
const selfieVideo = document.getElementById("selfieVideo");
const captureCanvas = document.getElementById("captureCanvas");
const captureCtx = captureCanvas.getContext("2d");

const statusPill = document.getElementById("statusPill");
const emotionLabel = document.getElementById("emotionLabel");
const gestureLabel = document.getElementById("gestureLabel");
const visionNote = document.getElementById("visionNote");
const aiSubtitle = document.getElementById("aiSubtitle");
const memoryTicker = document.getElementById("memoryTicker");

const startCallBtn = document.getElementById("startCallBtn");
const micToggleBtn = document.getElementById("micToggleBtn");
const lookNowBtn = document.getElementById("lookNowBtn");
const quickPromptForm = document.getElementById("quickPromptForm");
const quickInput = document.getElementById("quickInput");

let callActive = false;
let micActive = false;
let mediaStream = null;
let recognition = null;
let isProcessingTurn = false;

let state = {
  emotion: "neutral",
  gesture: "idle",
  isSpeaking: false,
  mouthOpen: 0,
  blinkTimer: 0,
  isBlinking: false,
  t: 0,
  history: []
};

async function checkHealth() {
  try {
    const res = await fetch("/api/health");
    const data = await res.json();
    statusPill.textContent = data.llm_configured ? "Vision LLM Ready" : "Simulation Mode";
  } catch {
    statusPill.textContent = "Offline";
  }
}

function captureSelfieFrame() {
  if (!callActive || !selfieVideo.videoWidth) return null;
  captureCtx.drawImage(selfieVideo, 0, 0, captureCanvas.width, captureCanvas.height);
  return captureCanvas.toDataURL("image/jpeg", 0.65);
}

function speakResponse(text) {
  if (!("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  utter.rate = 1.03;
  utter.pitch = 1.08;
  utter.onstart = () => { state.isSpeaking = true; };
  utter.onend = () => {
    state.isSpeaking = false;
    state.mouthOpen = 0;
    // Resume continuous listening after Aria finishes speaking
    if (callActive && micActive && recognition) {
      try { recognition.start(); } catch {}
    }
  };
  window.speechSynthesis.speak(utter);
}

async function sendVideoTurn(spokenText) {
  if (isProcessingTurn) return;
  isProcessingTurn = true;
  aiSubtitle.textContent = "Aria is looking & thinking...";

  const frameBase64 = captureSelfieFrame();
  if (spokenText) {
    state.history.push({ role: "user", content: spokenText });
  }

  try {
    const res = await fetch("/api/video-turn", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: spokenText || "React to what you see on my selfie camera right now.",
        image_base64: frameBase64,
        history: state.history
      })
    });
    const data = await res.json();

    state.emotion = data.emotion || "neutral";
    state.gesture = data.gesture || "idle";
    emotionLabel.textContent = state.emotion;
    gestureLabel.textContent = state.gesture;
    visionNote.textContent = `Selfie Vision: ${data.visual_observation}`;
    aiSubtitle.textContent = data.speech;

    state.history.push({ role: "assistant", content: data.speech });
    if (data.memories && data.memories.length > 0) {
      memoryTicker.textContent = data.memories.slice(-3).join(" | ");
    }

    speakResponse(data.speech);

    setTimeout(() => {
      state.gesture = "idle";
      gestureLabel.textContent = "idle";
    }, 3200);
  } catch {
    aiSubtitle.textContent = "Connection hiccup—try speaking again.";
  } finally {
    isProcessingTurn = false;
  }
}

function setupSpeechRecognition() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    micToggleBtn.textContent = "Mic Unsupported";
    return;
  }
  recognition = new SpeechRecognition();
  recognition.lang = "en-US";
  recognition.continuous = false;
  recognition.interimResults = false;

  recognition.onresult = (event) => {
    const transcript = event.results[0][0].transcript.trim();
    if (transcript) {
      sendVideoTurn(transcript);
    }
  };

  recognition.onend = () => {
    if (callActive && micActive && !state.isSpeaking && !isProcessingTurn) {
      try { recognition.start(); } catch {}
    }
  };
}

async function toggleSelfieCall() {
  if (!callActive) {
    try {
      mediaStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: 640, height: 480 },
        audio: false
      });
      selfieVideo.srcObject = mediaStream;
      callActive = true;
      startCallBtn.textContent = "End Video Call";
      startCallBtn.classList.add("active");
      micToggleBtn.disabled = false;
      lookNowBtn.disabled = false;

      // Auto-enable continuous voice conversation
      micActive = true;
      micToggleBtn.textContent = "Mic: Live";
      micToggleBtn.classList.add("listening");
      if (recognition) {
        try { recognition.start(); } catch {}
      }

      // Greet user right after selfie video locks in
      setTimeout(() => sendVideoTurn("Hi Aria, I just joined the selfie video call!"), 900);
    } catch (err) {
      aiSubtitle.textContent = "Camera permission denied. Please allow selfie camera access.";
    }
  } else {
    callActive = false;
    micActive = false;
    if (recognition) recognition.stop();
    if (mediaStream) mediaStream.getTracks().forEach(t => t.stop());
    selfieVideo.srcObject = null;
    startCallBtn.textContent = "Start Selfie Call";
    startCallBtn.classList.remove("active");
    micToggleBtn.disabled = true;
    micToggleBtn.textContent = "Mic: Off";
    micToggleBtn.classList.remove("listening");
    lookNowBtn.disabled = true;
    visionNote.textContent = "Selfie Vision: Call ended.";
  }
}

startCallBtn.addEventListener("click", toggleSelfieCall);

micToggleBtn.addEventListener("click", () => {
  micActive = !micActive;
  if (micActive) {
    micToggleBtn.textContent = "Mic: Live";
    micToggleBtn.classList.add("listening");
    if (recognition) { try { recognition.start(); } catch {} }
  } else {
    micToggleBtn.textContent = "Mic: Muted";
    micToggleBtn.classList.remove("listening");
    if (recognition) recognition.stop();
  }
});

lookNowBtn.addEventListener("click", () => {
  sendVideoTurn("Look closely at my selfie camera right now and tell me what you see.");
});

quickPromptForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const text = quickInput.value.trim();
  if (!text) return;
  quickInput.value = "";
  sendVideoTurn(text);
});

// 60FPS Expressive Avatar Renderer
function drawAvatar() {
  state.t += 0.05;
  ctx.clearRect(0, 0, avatarCanvas.width, avatarCanvas.height);

  state.blinkTimer++;
  if (state.blinkTimer > 180) state.isBlinking = true;
  if (state.blinkTimer > 190) { state.isBlinking = false; state.blinkTimer = 0; }

  let offsetX = 0;
  let offsetY = Math.sin(state.t * 0.7) * 4;
  let tilt = 0;
  let scale = 1.0;

  if (state.gesture === "nod") offsetY += Math.sin(state.t * 4) * 10;
  if (state.gesture === "head_tilt") tilt = 0.08;
  if (state.gesture === "lean_forward") scale = 1.07;
  if (state.gesture === "wave") offsetX = Math.sin(state.t * 2.5) * 6;

  ctx.save();
  ctx.translate(avatarCanvas.width / 2 + offsetX, avatarCanvas.height / 2 + 10 + offsetY);
  ctx.scale(scale, scale);
  ctx.rotate(tilt);

  // Shoulders
  ctx.fillStyle = "#1e3a8a";
  ctx.beginPath();
  ctx.ellipse(0, 155, 130, 75, 0, Math.PI, 0);
  ctx.fill();

  // Neck
  ctx.fillStyle = "#e0ac69";
  ctx.fillRect(-24, 70, 48, 50);

  // Head
  ctx.fillStyle = "#f1c27d";
  ctx.beginPath();
  ctx.ellipse(0, 0, 78, 98, 0, 0, Math.PI * 2);
  ctx.fill();

  // Hair
  ctx.fillStyle = "#1e293b";
  ctx.beginPath();
  ctx.ellipse(0, -38, 82, 68, 0, Math.PI, 0);
  ctx.fill();

  // Eyebrows
  let browY = -26;
  let browAngle = 0;
  if (state.emotion === "curious") { browY = -32; browAngle = -0.15; }
  if (state.emotion === "surprised" || state.emotion === "excited") browY = -36;
  if (state.emotion === "thoughtful") browAngle = 0.12;

  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(-45, browY);
  ctx.lineTo(-18, browY + browAngle * 25);
  ctx.moveTo(18, browY - browAngle * 25);
  ctx.lineTo(45, browY);
  ctx.stroke();

  // Eyes
  ctx.fillStyle = "#0f172a";
  if (state.isBlinking) {
    ctx.fillRect(-40, -8, 22, 3);
    ctx.fillRect(18, -8, 22, 3);
  } else {
    ctx.beginPath();
    ctx.arc(-30, -8, 7.5, 0, Math.PI * 2);
    ctx.arc(30, -8, 7.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Mouth / Lip-Sync
  if (state.isSpeaking) {
    state.mouthOpen = Math.abs(Math.sin(state.t * 5.5)) * 15 + 3;
  } else {
    state.mouthOpen = 0;
  }

  ctx.fillStyle = "#7f1d1d";
  ctx.strokeStyle = "#7f1d1d";
  ctx.lineWidth = 3;
  ctx.beginPath();
  if (state.isSpeaking) {
    ctx.ellipse(0, 42, 19, state.mouthOpen, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (state.emotion === "happy" || state.emotion === "excited") {
    ctx.arc(0, 35, 22, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
  } else {
    ctx.moveTo(-18, 42);
    ctx.lineTo(18, 42);
    ctx.stroke();
  }

  // Wave gesture
  if (state.gesture === "wave") {
    const waveAngle = Math.sin(state.t * 6) * 0.35;
    ctx.save();
    ctx.translate(125, 80);
    ctx.rotate(waveAngle);
    ctx.fillStyle = "#f1c27d";
    ctx.beginPath();
    ctx.ellipse(0, -25, 17, 25, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.restore();
  requestAnimationFrame(drawAvatar);
}

setupSpeechRecognition();
checkHealth();
drawAvatar();
