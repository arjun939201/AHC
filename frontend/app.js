const avatarCanvas = document.getElementById("avatarCanvas");
const ctx = avatarCanvas.getContext("2d");
const selfieVideo = document.getElementById("selfieVideo");
const captureCanvas = document.getElementById("captureCanvas");
const captureCtx = captureCanvas.getContext("2d");
const selfiePip = document.getElementById("selfiePip");
const cameraOffPlaceholder = document.getElementById("cameraOffPlaceholder");

const liveDot = document.getElementById("liveDot");
const modeBadge = document.getElementById("modeBadge");
const callTimer = document.getElementById("callTimer");
const toneSelect = document.getElementById("toneSelect");
const emotionLabel = document.getElementById("emotionLabel");
const gestureLabel = document.getElementById("gestureLabel");
const latencyChip = document.getElementById("latencyChip");
const latencyLabel = document.getElementById("latencyLabel");
const visionBadge = document.getElementById("visionBadge");
const listeningState = document.getElementById("listeningState");
const chatTranscript = document.getElementById("chatTranscript");
const liveSpeechPreview = document.getElementById("liveSpeechPreview");

const callToggleBtn = document.getElementById("callToggleBtn");
const micBtn = document.getElementById("micBtn");
const camBtn = document.getElementById("camBtn");
const lookBtn = document.getElementById("lookBtn");
const flipCamBtn = document.getElementById("flipCamBtn");
const clearChatBtn = document.getElementById("clearChatBtn");
const textForm = document.getElementById("textForm");
const textInput = document.getElementById("textInput");

const memoryDrawerBtn = document.getElementById("memoryDrawerBtn");
const memoryDrawer = document.getElementById("memoryDrawer");
const closeDrawerBtn = document.getElementById("closeDrawerBtn");
const memoryList = document.getElementById("memoryList");
const clearMemoryBtn = document.getElementById("clearMemoryBtn");

let callActive = false;
let micEnabled = false;
let camEnabled = false;
let facingMode = "user";
let mediaStream = null;
let recognition = null;
let isRequestInFlight = false;
let callStartTime = 0;
let timerInterval = null;
let preferredVoice = null;
let ttsCooldownUntil = 0;
let lastSentSpeech = "";
let lastSentAt = 0;
let faceDetector = null;
let trackedUserX = 0;
let trackedUserY = 0;

if ("FaceDetector" in window) {
  try {
    faceDetector = new window.FaceDetector({ fastMode: true, maxDetectedFaces: 1 });
  } catch {}
}

const anim = {
  t: 0,
  emotion: "neutral",
  gesture: "idle",
  isSpeaking: false,
  isListeningUser: false,
  isThinking: false,
  ackNod: 0,
  syllablePulse: 0,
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
  history: []
};

function selectBestFemaleVoice() {
  if (!("speechSynthesis" in window)) return;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return;
  preferredVoice =
    voices.find(v => /Aria|Jenny|Samantha|Google US English|Natural/i.test(v.name) && v.lang.startsWith("en")) ||
    voices.find(v => v.lang.startsWith("en")) ||
    voices[0];
}
if ("speechSynthesis" in window) {
  selectBestFemaleVoice();
  window.speechSynthesis.onvoiceschanged = selectBestFemaleVoice;
}

function resizeCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rect = avatarCanvas.getBoundingClientRect();
  avatarCanvas.width = rect.width * dpr;
  avatarCanvas.height = rect.height * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener("resize", resizeCanvas);
resizeCanvas();

function updateCallTimer() {
  if (!callActive) return;
  const elapsed = Math.floor((Date.now() - callStartTime) / 1000);
  const mins = String(Math.floor(elapsed / 60)).padStart(2, "0");
  const secs = String(elapsed % 60).padStart(2, "0");
  callTimer.textContent = `${mins}:${secs}`;
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

function appendChatLine(role, text) {
  if (!text) return;
  const div = document.createElement("div");
  div.className = role === "user" ? "msg-line user-line" : "msg-line ai-line";
  const prefix = role === "user" ? "You: " : "Aria: ";
  div.innerHTML = `<strong>${prefix}</strong>${escapeHtml(text)}`;
  chatTranscript.appendChild(div);
  while (chatTranscript.children.length > 12) {
    chatTranscript.removeChild(chatTranscript.firstChild);
  }
  chatTranscript.scrollTop = chatTranscript.scrollHeight;
}

async function checkServerStatus() {
  try {
    const res = await fetch("/api/health");
    const data = await res.json();
    if (data.llm_configured) {
      liveDot.className = "dot online";
      modeBadge.textContent = "Live";
    } else {
      liveDot.className = "dot sim";
      modeBadge.textContent = "Offline Reply Mode";
    }
  } catch {
    liveDot.className = "dot offline";
    modeBadge.textContent = "Disconnected";
  }
}

async function loadMemories() {
  try {
    const res = await fetch("/api/memories");
    const data = await res.json();
    renderMemories(data.memories);
  } catch {}
}

function renderMemories(memories) {
  if (!memories || memories.length === 0) {
    memoryList.innerHTML = "<li>No notes saved yet.</li>";
    return;
  }
  memoryList.innerHTML = memories.map(m => `<li>${escapeHtml(m)}</li>`).join("");
}

function sampleSelfieFrame() {
  if (!callActive || !camEnabled || !selfieVideo.videoWidth) return null;
  captureCtx.drawImage(selfieVideo, 0, 0, captureCanvas.width, captureCanvas.height);
  return captureCanvas.toDataURL("image/jpeg", 0.65);
}

// Track user's live face position on webcam so Aria's eyes follow you naturally
async function trackUserFaceLoop() {
  if (callActive && camEnabled && selfieVideo.videoWidth && faceDetector) {
    try {
      const faces = await faceDetector.detect(selfieVideo);
      if (faces && faces.length > 0) {
        const box = faces[0].boundingBox;
        const cx = (box.x + box.width * 0.5) / selfieVideo.videoWidth;
        const cy = (box.y + box.height * 0.5) / selfieVideo.videoHeight;
        const mirrorSign = facingMode === "user" ? -1 : 1;
        trackedUserX = (cx - 0.5) * 6.5 * mirrorSign;
        trackedUserY = (cy - 0.5) * 4.5;
      }
    } catch {}
  } else {
    trackedUserX *= 0.85;
    trackedUserY *= 0.85;
  }
  setTimeout(trackUserFaceLoop, 220);
}

function speakText(text) {
  if (!("speechSynthesis" in window)) return;
  if (recognition) { try { recognition.stop(); } catch {} }
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  if (preferredVoice) utter.voice = preferredVoice;
  utter.rate = 1.03;
  utter.pitch = 1.06;

  utter.onstart = () => {
    anim.isSpeaking = true;
    anim.isListeningUser = false;
    anim.isThinking = false;
    anim.syllablePulse = 1;
    listeningState.textContent = "Aria Speaking";
    listeningState.classList.remove("active");
  };

  utter.onboundary = () => {
    anim.syllablePulse = 1.28;
  };

  utter.onend = () => {
    anim.isSpeaking = false;
    anim.syllablePulse = 0;
    ttsCooldownUntil = Date.now() + 1150;
    setTimeout(resumeListeningIfReady, 1200);
  };

  utter.onerror = () => {
    anim.isSpeaking = false;
    anim.syllablePulse = 0;
    ttsCooldownUntil = Date.now() + 800;
    setTimeout(resumeListeningIfReady, 850);
  };

  window.speechSynthesis.speak(utter);
}

function resumeListeningIfReady() {
  if (callActive && micEnabled && recognition && !isRequestInFlight && !anim.isSpeaking) {
    listeningState.textContent = "Listening...";
    listeningState.classList.add("active");
    try { recognition.start(); } catch {}
  } else if (callActive) {
    listeningState.textContent = micEnabled ? "Mic Ready" : "Mic Muted";
    listeningState.classList.remove("active");
  }
}

async function sendTurn(userText, isAmbient = false) {
  if (isRequestInFlight) return;
  const cleanUser = (userText || "").trim();
  if (!cleanUser && !isAmbient) return;

  isRequestInFlight = true;
  anim.isListeningUser = false;
  anim.isThinking = true;
  if (recognition) { try { recognition.stop(); } catch {} }

  liveSpeechPreview.classList.add("hidden");
  liveSpeechPreview.textContent = "";
  listeningState.textContent = "Thinking...";
  listeningState.classList.remove("active");

  const frame = sampleSelfieFrame();
  if (cleanUser && !isAmbient) {
    anim.history.push({ role: "user", content: cleanUser });
    appendChatLine("user", cleanUser);
  }

  try {
    const res = await fetch("/api/video-turn", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: cleanUser,
        image_base64: frame,
        history: anim.history.slice(-8),
        persona_tone: toneSelect.value,
        is_ambient_checkin: isAmbient
      })
    });
    const data = await res.json();

    anim.isThinking = false;
    anim.emotion = data.emotion || "neutral";
    anim.gesture = data.gesture || "idle";
    emotionLabel.textContent = anim.emotion;
    gestureLabel.textContent = anim.gesture;
    visionBadge.textContent = frame ? `Camera: ${data.visual_observation}` : "Camera: Off (Text Chat)";

    if (data.latency_ms > 0) {
      latencyChip.classList.remove("hidden");
      latencyLabel.textContent = `${data.latency_ms}ms`;
    }

    anim.history.push({ role: "assistant", content: data.speech });
    appendChatLine("assistant", data.speech);
    renderMemories(data.memories);
    speakText(data.speech);

    setTimeout(() => {
      anim.gesture = "idle";
      gestureLabel.textContent = "idle";
    }, 3400);
  } catch {
    anim.isThinking = false;
    appendChatLine("assistant", "Sorry, signal glitched—say that again?");
    resumeListeningIfReady();
  } finally {
    isRequestInFlight = false;
    anim.isThinking = false;
  }
}

function initSpeechRecognition() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    micBtn.textContent = "No Voice API";
    return;
  }
  recognition = new SpeechRecognition();
  recognition.lang = "en-US";
  recognition.continuous = false;
  recognition.interimResults = true;

  recognition.onresult = (e) => {
    if (anim.isSpeaking || Date.now() < ttsCooldownUntil || isRequestInFlight) return;

    let interim = "";
    let finalTranscript = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const piece = e.results[i][0].transcript;
      if (e.results[i].isFinal) finalTranscript += piece;
      else interim += piece;
    }

    if (interim) {
      listeningState.textContent = "Hearing you...";
      anim.isListeningUser = true;
      anim.ackNod = 0.9; // Real-time acknowledgment nod while you speak
      liveSpeechPreview.textContent = `You: ${interim}...`;
      liveSpeechPreview.classList.remove("hidden");
    }

    if (finalTranscript.trim()) {
      const clean = finalTranscript.trim();
      const now = Date.now();
      if (clean.toLowerCase() === lastSentSpeech.toLowerCase() && now - lastSentAt < 4000) return;

      const lastAi = anim.history.filter(m => m.role === "assistant").slice(-1)[0]?.content || "";
      if (lastAi && clean.toLowerCase().includes(lastAi.toLowerCase().slice(0, 25))) return;

      lastSentSpeech = clean;
      lastSentAt = now;
      anim.isListeningUser = false;
      liveSpeechPreview.classList.add("hidden");
      sendTurn(clean, false);
    }
  };

  recognition.onend = () => {
    anim.isListeningUser = false;
    liveSpeechPreview.classList.add("hidden");
    if (callActive && micEnabled && !anim.isSpeaking && !isRequestInFlight) {
      setTimeout(() => {
        if (callActive && micEnabled && !anim.isSpeaking && !isRequestInFlight && Date.now() >= ttsCooldownUntil) {
          try { recognition.start(); } catch {}
        }
      }, 650);
    }
  };
}

async function startCameraStream() {
  if (mediaStream) {
    mediaStream.getTracks().forEach(t => t.stop());
  }
  mediaStream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode, width: { ideal: 640 }, height: { ideal: 480 } },
    audio: false
  });
  selfieVideo.srcObject = mediaStream;
  selfieVideo.classList.toggle("mirrored", facingMode === "user");
  cameraOffPlaceholder.style.display = "none";
  camEnabled = true;
  camBtn.textContent = "Cam On";
  camBtn.classList.add("active-toggle");
  flipCamBtn.disabled = false;
}

async function toggleCall() {
  if (!callActive) {
    try {
      await startCameraStream();
      callActive = true;
      callStartTime = Date.now();
      callTimer.classList.remove("hidden");
      timerInterval = setInterval(updateCallTimer, 1000);

      callToggleBtn.textContent = "End Call";
      callToggleBtn.className = "ctrl-btn call-end";
      micBtn.disabled = false;
      camBtn.disabled = false;
      lookBtn.disabled = false;

      micEnabled = true;
      micBtn.textContent = "Mic Live";
      micBtn.classList.add("active-toggle");
      resumeListeningIfReady();

      setTimeout(() => {
        sendTurn("Hey Aria!", false);
      }, 700);
    } catch {
      appendChatLine("assistant", "Please allow camera access in your browser to start the video call.");
    }
  } else {
    callActive = false;
    micEnabled = false;
    camEnabled = false;
    anim.isListeningUser = false;
    anim.isThinking = false;
    clearInterval(timerInterval);
    callTimer.classList.add("hidden");
    callTimer.textContent = "00:00";

    if (recognition) { try { recognition.stop(); } catch {} }
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    if (mediaStream) mediaStream.getTracks().forEach(t => t.stop());
    selfieVideo.srcObject = null;
    cameraOffPlaceholder.style.display = "flex";

    callToggleBtn.textContent = "Start Video Call";
    callToggleBtn.className = "ctrl-btn call-start";
    micBtn.disabled = true;
    micBtn.textContent = "Mic Off";
    micBtn.classList.remove("active-toggle");
    camBtn.disabled = true;
    camBtn.textContent = "Cam Off";
    camBtn.classList.remove("active-toggle");
    lookBtn.disabled = true;
    flipCamBtn.disabled = true;
    listeningState.textContent = "Call Ended";
    listeningState.classList.remove("active");
    visionBadge.textContent = "Camera: Off (Text Chat)";
  }
}

callToggleBtn.addEventListener("click", toggleCall);

micBtn.addEventListener("click", () => {
  micEnabled = !micEnabled;
  micBtn.textContent = micEnabled ? "Mic Live" : "Mic Muted";
  micBtn.classList.toggle("active-toggle", micEnabled);
  if (micEnabled) {
    resumeListeningIfReady();
  } else {
    anim.isListeningUser = false;
    if (recognition) { try { recognition.stop(); } catch {} }
    listeningState.textContent = "Mic Muted";
    listeningState.classList.remove("active");
  }
});

camBtn.addEventListener("click", async () => {
  if (!callActive) return;
  if (camEnabled) {
    if (mediaStream) mediaStream.getTracks().forEach(t => t.stop());
    selfieVideo.srcObject = null;
    cameraOffPlaceholder.style.display = "flex";
    camEnabled = false;
    camBtn.textContent = "Cam Off";
    camBtn.classList.remove("active-toggle");
    visionBadge.textContent = "Camera: Paused";
  } else {
    try {
      await startCameraStream();
      visionBadge.textContent = "Camera: Active";
    } catch {}
  }
});

flipCamBtn.addEventListener("click", async () => {
  facingMode = facingMode === "user" ? "environment" : "user";
  try { await startCameraStream(); } catch {}
});

lookBtn.addEventListener("click", () => {
  sendTurn("Look at my camera right now and tell me what you see!", false);
});

clearChatBtn.addEventListener("click", () => {
  anim.history = [];
  chatTranscript.innerHTML = '<div class="msg-line ai-line">Chat cleared. Say or type anything to keep talking!</div>';
});

textForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const val = textInput.value.trim();
  if (!val) return;
  textInput.value = "";
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  anim.isSpeaking = false;
  sendTurn(val, false);
});

// Also react subtly while the user is typing in the text box
textInput.addEventListener("input", () => {
  if (textInput.value.trim().length > 0 && !anim.isSpeaking && !anim.isThinking) {
    anim.isListeningUser = true;
    anim.ackNod = 0.45;
  } else if (!micEnabled) {
    anim.isListeningUser = false;
  }
});

// Memory Drawer
memoryDrawerBtn.addEventListener("click", () => {
  loadMemories();
  memoryDrawer.classList.remove("hidden");
});
closeDrawerBtn.addEventListener("click", () => memoryDrawer.classList.add("hidden"));
clearMemoryBtn.addEventListener("click", async () => {
  await fetch("/api/memories", { method: "DELETE" });
  renderMemories([]);
});

// Draggable PiP
let isDraggingPip = false, dragOffsetX = 0, dragOffsetY = 0;
selfiePip.addEventListener("pointerdown", (e) => {
  if (e.target === flipCamBtn) return;
  isDraggingPip = true;
  const rect = selfiePip.getBoundingClientRect();
  dragOffsetX = e.clientX - rect.left;
  dragOffsetY = e.clientY - rect.top;
  selfiePip.setPointerCapture(e.pointerId);
});
selfiePip.addEventListener("pointermove", (e) => {
  if (!isDraggingPip) return;
  const parent = selfiePip.parentElement.getBoundingClientRect();
  const x = Math.max(8, Math.min(parent.width - selfiePip.offsetWidth - 8, e.clientX - parent.left - dragOffsetX));
  const y = Math.max(54, Math.min(parent.height - selfiePip.offsetHeight - 90, e.clientY - parent.top - dragOffsetY));
  selfiePip.style.left = `${x}px`;
  selfiePip.style.top = `${y}px`;
  selfiePip.style.right = "auto";
});
selfiePip.addEventListener("pointerup", () => { isDraggingPip = false; });

// 60FPS Reactionary Virtual Human Renderer (State-Driven, No Robotic Swaying)
function renderAvatar() {
  anim.t += 0.045;
  const w = avatarCanvas.clientWidth;
  const h = avatarCanvas.clientHeight;
  ctx.clearRect(0, 0, w, h);

  // State-responsive ambient halo
  const pulse = anim.isSpeaking ? 1 + Math.sin(anim.t * 8) * 0.05 : 1;
  const auraColor = anim.isSpeaking
    ? "rgba(56, 189, 248, 0.22)"
    : anim.isListeningUser
    ? "rgba(34, 197, 94, 0.16)"
    : anim.isThinking
    ? "rgba(168, 85, 247, 0.16)"
    : "rgba(99, 102, 241, 0.09)";
  const bgGrad = ctx.createRadialGradient(w * 0.5, h * 0.42, 20, w * 0.5, h * 0.42, Math.max(w, h) * 0.55 * pulse);
  bgGrad.addColorStop(0, auraColor);
  bgGrad.addColorStop(1, "rgba(4, 7, 15, 0)");
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  // Randomized Natural Blinking (2.5s - 5.5s intervals)
  anim.blinkTimer++;
  if (anim.blinkTimer === anim.nextBlinkAt) anim.isBlinking = true;
  if (anim.blinkTimer >= anim.nextBlinkAt + 8) {
    anim.isBlinking = false;
    anim.blinkTimer = 0;
    anim.nextBlinkAt = Math.floor(140 + Math.random() * 180);
  }

  // Decay real-time acknowledgment nod
  anim.ackNod *= 0.86;

  // Reactionary Behavior Targets (driven by user speech, thinking, or AI speech)
  let targetX = trackedUserX * 0.35;
  let targetY = Math.sin(anim.t * 0.45) * 1.1; // Minimal natural breathing only
  let targetTilt = trackedUserX * 0.008;
  let targetScale = 1.0;
  let targetEyeX = trackedUserX;
  let targetEyeY = trackedUserY;

  if (anim.isThinking) {
    // Contemplative upward-side gaze while processing LLM response
    targetEyeX = 3.4;
    targetEyeY = -2.4;
    targetTilt = 0.06;
    targetY -= 2;
  } else if (anim.isListeningUser) {
    // Attentive lean-in, locked eye contact, and live micro-nods as user speaks
    targetEyeX = trackedUserX;
    targetEyeY = trackedUserY;
    targetScale = 1.045;
    targetTilt = 0.035;
    targetY += anim.ackNod * 7.5;
  } else if (anim.isSpeaking) {
    // Locked eye contact + syllable-driven emphasis beats
    targetEyeX = trackedUserX;
    targetEyeY = trackedUserY;
    targetScale = 1.03;
    targetY += (anim.syllablePulse - 0.75) * 6.5;
  }

  // Explicit LLM-triggered gesture overrides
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
  ctx.translate(w * 0.5 + anim.headX, h * 0.44 + anim.headY);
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
  ctx.fillStyle = (anim.emotion === "happy" || anim.emotion === "excited")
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

  // Eyebrows (reactive to listening/thinking + LLM emotion)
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

  // Lip-Sync & Mouth (word-boundary modulated)
  if (anim.isSpeaking) {
    anim.syllablePulse = Math.max(0.75, anim.syllablePulse * 0.94);
    const wave = (Math.abs(Math.sin(anim.t * 6.8)) * 10 + 2.5) * anim.syllablePulse;
    anim.mouthOpen += (wave - anim.mouthOpen) * 0.38;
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
  } else if (anim.isListeningUser) {
    // Subtle attentive closed-lip smile while listening to user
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
  requestAnimationFrame(renderAvatar);
}

initSpeechRecognition();
checkServerStatus();
loadMemories();
renderAvatar();
trackUserFaceLoop();
