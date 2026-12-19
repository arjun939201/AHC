const avatarCanvas = document.getElementById("avatarCanvas");
const ctx = avatarCanvas.getContext("2d");
const selfieVideo = document.getElementById("selfieVideo");
const captureCanvas = document.getElementById("captureCanvas");
const captureCtx = captureCanvas.getContext("2d");
const motionCanvas = document.getElementById("motionCanvas");
const motionCtx = motionCanvas.getContext("2d");
const selfiePip = document.getElementById("selfiePip");
const cameraOffPlaceholder = document.getElementById("cameraOffPlaceholder");

const liveDot = document.getElementById("liveDot");
const activeSpeakerName = document.getElementById("activeSpeakerName");
const modeBadge = document.getElementById("modeBadge");
const callTimer = document.getElementById("callTimer");
const zoneLabel = document.getElementById("zoneLabel");
const scoreLabel = document.getElementById("scoreLabel");
const energyLabel = document.getElementById("energyLabel");
const toneSelect = document.getElementById("toneSelect");
const emotionLabel = document.getElementById("emotionLabel");
const gestureLabel = document.getElementById("gestureLabel");
const latencyChip = document.getElementById("latencyChip");
const latencyLabel = document.getElementById("latencyLabel");
const wsLabel = document.getElementById("wsLabel");
const visionBadge = document.getElementById("visionBadge");
const listeningState = document.getElementById("listeningState");
const aiSubtitle = document.getElementById("aiSubtitle");

const callToggleBtn = document.getElementById("callToggleBtn");
const micBtn = document.getElementById("micBtn");
const camBtn = document.getElementById("camBtn");
const lookBtn = document.getElementById("lookBtn");
const flipCamBtn = document.getElementById("flipCamBtn");
const autoTriggerBtn = document.getElementById("autoTriggerBtn");
const motionBadge = document.getElementById("motionBadge");
const textForm = document.getElementById("textForm");
const textInput = document.getElementById("textInput");
const citizenBar = document.getElementById("citizenBar");

const visualConceptCard = document.getElementById("visualConceptCard");
const conceptTitle = document.getElementById("conceptTitle");
const conceptSvgHost = document.getElementById("conceptSvgHost");
const closeConceptBtn = document.getElementById("closeConceptBtn");

const worldDrawerBtn = document.getElementById("worldDrawerBtn");
const worldDrawer = document.getElementById("worldDrawer");
const closeWorldDrawerBtn = document.getElementById("closeWorldDrawerBtn");
const citizenStatusList = document.getElementById("citizenStatusList");
const worldEventList = document.getElementById("worldEventList");

const memoryDrawerBtn = document.getElementById("memoryDrawerBtn");
const memoryDrawer = document.getElementById("memoryDrawer");
const closeDrawerBtn = document.getElementById("closeDrawerBtn");
const memoryList = document.getElementById("memoryList");
const clearMemoryBtn = document.getElementById("clearMemoryBtn");

let callActive = false;
let micEnabled = false;
let camEnabled = false;
let autoVisualTrigger = false;
let lastTriggerTime = 0;
let prevGrayFrame = null;
let facingMode = "user";
let mediaStream = null;
let recognition = null;
let isRequestInFlight = false;
let callStartTime = 0;
let timerInterval = null;
let preferredVoice = null;
let worldSocket = null;

const CHAR_PALETTES = {
  aria: { hair: "#1e293b", backHair: "#161e31", jacketTop: "#1d4ed8", jacketBot: "#0f172a", iris: "#0284c7", aura: "rgba(56, 189, 248, 0.22)" },
  kael: { hair: "#0f172a", backHair: "#090d16", jacketTop: "#0f766e", jacketBot: "#042f2e", iris: "#10b981", aura: "rgba(16, 185, 129, 0.22)" },
  lyra: { hair: "#311042", backHair: "#1e0a29", jacketTop: "#6d28d9", jacketBot: "#1e1b4b", iris: "#a855f7", aura: "rgba(168, 85, 247, 0.22)" }
};

const anim = {
  t: 0,
  characterId: "aria",
  zone: "Neon Plaza",
  emotion: "neutral",
  gesture: "idle",
  isSpeaking: false,
  mouthOpen: 0,
  blinkTimer: 0,
  isBlinking: false,
  headX: 0,
  headY: 0,
  headTilt: 0,
  headScale: 1,
  eyeLookX: 0,
  eyeLookY: 0,
  history: []
};

function selectBestVoice() {
  if (!("speechSynthesis" in window)) return;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return;
  preferredVoice =
    voices.find(v => /Aria|Jenny|Samantha|Google US English|Natural/i.test(v.name) && v.lang.startsWith("en")) ||
    voices.find(v => v.lang.startsWith("en")) ||
    voices[0];
}
if ("speechSynthesis" in window) {
  selectBestVoice();
  window.speechSynthesis.onvoiceschanged = selectBestVoice;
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

function applyWorldSnapshot(wsState) {
  if (!wsState) return;
  zoneLabel.textContent = wsState.zone || anim.zone;
  scoreLabel.textContent = wsState.score ?? 100;
  energyLabel.textContent = `${wsState.energy ?? 100}%`;

  if (Array.isArray(wsState.characters)) {
    citizenStatusList.innerHTML = wsState.characters
      .map(c => `<li><strong>${c.name}</strong> (${c.zone}) · <em>${c.emotion}</em><br/><span style="color:#94a3b8;font-size:0.75rem;">${c.activity}</span></li>`)
      .join("");
  }
  if (Array.isArray(wsState.recent_events)) {
    worldEventList.innerHTML = wsState.recent_events
      .slice()
      .reverse()
      .map(ev => `<li>${ev}</li>`)
      .join("");
  }
}

function connectWorldWebSocket() {
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  const url = `${proto}//${window.location.host}/ws/world`;
  try {
    worldSocket = new WebSocket(url);
    worldSocket.onopen = () => {
      wsLabel.textContent = "WS LIVE";
    };
    worldSocket.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.world_state) applyWorldSnapshot(msg.world_state);
        if (msg.type === "world_tick" && msg.event && !anim.isSpeaking) {
          visionBadge.textContent = `World Pulse: ${msg.event}`;
        }
      } catch {}
    };
    worldSocket.onclose = () => {
      wsLabel.textContent = "HTTP";
      setTimeout(connectWorldWebSocket, 5000);
    };
  } catch {
    wsLabel.textContent = "HTTP";
  }
}

async function checkServerStatus() {
  try {
    const res = await fetch("/api/health");
    const data = await res.json();
    if (data.llm_configured) {
      liveDot.className = "dot online";
      modeBadge.textContent = "World AI Live";
    } else {
      liveDot.className = "dot sim";
      modeBadge.textContent = "Simulation Mode";
    }
    if (data.world_state) applyWorldSnapshot(data.world_state);
  } catch {
    liveDot.className = "dot offline";
    modeBadge.textContent = "Offline";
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
    memoryList.innerHTML = "<li>No memories stored yet.</li>";
    return;
  }
  memoryList.innerHTML = memories.map(m => `<li>${m}</li>`).join("");
}

function sampleSelfieFrame() {
  if (!callActive || !camEnabled || !selfieVideo.videoWidth) return null;
  captureCtx.drawImage(selfieVideo, 0, 0, captureCanvas.width, captureCanvas.height);
  return captureCanvas.toDataURL("image/jpeg", 0.65);
}

// Camera Visual Trigger Detector (PUBG/AR camera-to-world action loop)
function monitorCameraMotion() {
  if (callActive && camEnabled && autoVisualTrigger && selfieVideo.videoWidth && !isRequestInFlight) {
    motionCtx.drawImage(selfieVideo, 0, 0, 64, 48);
    const frame = motionCtx.getImageData(0, 0, 64, 48).data;
    if (prevGrayFrame) {
      let diff = 0;
      for (let i = 0; i < frame.length; i += 16) {
        diff += Math.abs(frame[i] - prevGrayFrame[i]);
      }
      const avgDiff = diff / (frame.length / 16);
      const now = Date.now();
      if (avgDiff > 26 && now - lastTriggerTime > 9000) {
        lastTriggerTime = now;
        motionBadge.textContent = "Trigger!";
        sendTurn("Visual camera trigger detected! React to what changed in front of my camera.", false, true);
        setTimeout(() => { motionBadge.textContent = "You"; }, 2200);
      }
    }
    prevGrayFrame = new Uint8ClampedArray(frame);
  }
  requestAnimationFrame(monitorCameraMotion);
}

let ttsCooldownUntil = 0;

function speakText(text) {
  if (!("speechSynthesis" in window)) return;
  if (recognition) { try { recognition.stop(); } catch {} }
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  if (preferredVoice) utter.voice = preferredVoice;
  utter.rate = anim.characterId === "kael" ? 1.06 : 1.02;
  utter.pitch = anim.characterId === "kael" ? 0.92 : (anim.characterId === "lyra" ? 1.12 : 1.06);

  utter.onstart = () => {
    anim.isSpeaking = true;
    listeningState.textContent = `${activeSpeakerName.textContent} Speaking`;
    listeningState.classList.remove("active");
  };

  utter.onend = () => {
    anim.isSpeaking = false;
    ttsCooldownUntil = Date.now() + 1100;
    setTimeout(resumeListeningIfReady, 1150);
  };

  utter.onerror = () => {
    anim.isSpeaking = false;
    ttsCooldownUntil = Date.now() + 800;
    setTimeout(resumeListeningIfReady, 850);
  };

  window.speechSynthesis.speak(utter);
}

function resumeListeningIfReady() {
  if (callActive && micEnabled && recognition && !isRequestInFlight) {
    listeningState.textContent = "Listening...";
    listeningState.classList.add("active");
    try { recognition.start(); } catch {}
  } else if (callActive) {
    listeningState.textContent = micEnabled ? "Mic Ready" : "Mic Muted";
    listeningState.classList.remove("active");
  }
}

async function sendTurn(userText, isAmbient = false, isCameraTrigger = false) {
  if (isRequestInFlight) return;
  isRequestInFlight = true;
  if (recognition) { try { recognition.stop(); } catch {} }

  listeningState.textContent = isCameraTrigger ? "Visual Trigger..." : "Thinking...";
  listeningState.classList.remove("active");

  const frame = sampleSelfieFrame();
  if (userText && !isAmbient && !isCameraTrigger) {
    anim.history.push({ role: "user", content: userText });
    aiSubtitle.innerHTML = `<span style="color:#38bdf8;font-weight:600;">You:</span> ${userText}`;
  }

  try {
    const res = await fetch("/api/video-turn", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: userText,
        image_base64: frame,
        history: anim.history.slice(-8),
        persona_tone: toneSelect.value,
        active_character_id: anim.characterId,
        zone: anim.zone,
        is_ambient_checkin: isAmbient,
        is_camera_trigger: isCameraTrigger
      })
    });
    const data = await res.json();

    anim.emotion = data.emotion || "neutral";
    anim.gesture = data.gesture || "idle";
    emotionLabel.textContent = anim.emotion;
    gestureLabel.textContent = anim.gesture;
    visionBadge.textContent = `Vision: ${data.visual_observation}`;
    textInput.value = "";
    const lastUserMsg = anim.history.filter(m => m.role === "user").slice(-1)[0]?.content;
    if (lastUserMsg) {
      aiSubtitle.innerHTML = `<div style="font-size:0.78rem;color:#94a3b8;margin-bottom:3px;"><strong style="color:#38bdf8;">You:</strong> ${lastUserMsg}</div><div><strong style="color:#e2e8f0;">${data.speaker_name || activeSpeakerName.textContent}:</strong> ${data.speech}</div>`;
    } else {
      aiSubtitle.textContent = data.speech;
    }

    if (data.latency_ms > 0) {
      latencyChip.classList.remove("hidden");
      latencyLabel.textContent = `${data.latency_ms}ms`;
    }

    if (data.world_state) applyWorldSnapshot(data.world_state);

    if (data.visual_concept && data.visual_concept.diagram_svg) {
      conceptTitle.textContent = data.visual_concept.title || "Visual Breakdown";
      conceptSvgHost.innerHTML = data.visual_concept.diagram_svg;
      visualConceptCard.classList.remove("hidden");
    }

    anim.history.push({ role: "assistant", content: data.speech });
    renderMemories(data.memories);
    speakText(data.speech);

    setTimeout(() => {
      anim.gesture = "idle";
      gestureLabel.textContent = "idle";
    }, 3400);
  } catch {
    aiSubtitle.textContent = "Signal hiccup—try speaking again.";
    resumeListeningIfReady();
  } finally {
    isRequestInFlight = false;
  }
}

// Switch between AI World Citizens (Aria, Kael, Lyra)
citizenBar.addEventListener("click", async (e) => {
  const btn = e.target.closest(".citizen-pill");
  if (!btn) return;
  document.querySelectorAll(".citizen-pill").forEach(b => b.classList.remove("active"));
  btn.classList.add("active");

  const cid = btn.dataset.char;
  const zone = btn.dataset.zone;
  anim.characterId = cid;
  anim.zone = zone;
  activeSpeakerName.textContent = cid.charAt(0).toUpperCase() + cid.slice(1);
  zoneLabel.textContent = zone;

  try {
    const res = await fetch("/api/world/select-character", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ character_id: cid, zone })
    });
    const snap = await res.json();
    applyWorldSnapshot(snap);
  } catch {}

  if (callActive) {
    sendTurn(`Hey ${activeSpeakerName.textContent}, I just walked into ${zone}. What's happening here?`, false, false);
  }
});

closeConceptBtn.addEventListener("click", () => visualConceptCard.classList.add("hidden"));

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
    if (anim.isSpeaking || Date.now() < ttsCooldownUntil) return;

    let interim = "";
    let finalTranscript = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const piece = e.results[i][0].transcript;
      if (e.results[i].isFinal) finalTranscript += piece;
      else interim += piece;
    }

    if (interim) {
      listeningState.textContent = "Hearing you...";
      aiSubtitle.innerHTML = `<span style="color:#38bdf8;font-weight:600;">You:</span> ${interim}...`;
    }

    if (finalTranscript.trim()) {
      const clean = finalTranscript.trim();
      const lastAi = anim.history.filter(m => m.role === "assistant").slice(-1)[0]?.content || "";
      if (lastAi && clean.toLowerCase().includes(lastAi.toLowerCase().slice(0, 25))) return;

      aiSubtitle.innerHTML = `<span style="color:#38bdf8;font-weight:600;">You:</span> ${clean}`;
      textInput.value = clean;
      sendTurn(clean, false, false);
    }
  };

  recognition.onend = () => {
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

      callToggleBtn.textContent = "End Link";
      callToggleBtn.className = "ctrl-btn call-end";
      micBtn.disabled = false;
      camBtn.disabled = false;
      lookBtn.disabled = false;

      micEnabled = true;
      micBtn.textContent = "Mic Live";
      micBtn.classList.add("active-toggle");
      resumeListeningIfReady();

      setTimeout(() => {
        sendTurn(`Hi ${activeSpeakerName.textContent}! I just linked into ${anim.zone}.`, false, false);
      }, 750);
    } catch {
      aiSubtitle.textContent = "Please allow camera access in your browser to link your live feed into the world.";
    }
  } else {
    callActive = false;
    micEnabled = false;
    camEnabled = false;
    clearInterval(timerInterval);
    callTimer.classList.add("hidden");
    callTimer.textContent = "00:00";

    if (recognition) { try { recognition.stop(); } catch {} }
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    if (mediaStream) mediaStream.getTracks().forEach(t => t.stop());
    selfieVideo.srcObject = null;
    cameraOffPlaceholder.style.display = "flex";

    callToggleBtn.textContent = "Start World Link";
    callToggleBtn.className = "ctrl-btn call-start";
    micBtn.disabled = true;
    micBtn.textContent = "Mic Off";
    micBtn.classList.remove("active-toggle");
    camBtn.disabled = true;
    camBtn.textContent = "Cam Off";
    camBtn.classList.remove("active-toggle");
    lookBtn.disabled = true;
    flipCamBtn.disabled = true;
    listeningState.textContent = "Link Closed";
    listeningState.classList.remove("active");
    visionBadge.textContent = "Selfie Vision: Offline";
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
    visionBadge.textContent = "Selfie Vision: Camera Paused";
  } else {
    try {
      await startCameraStream();
      visionBadge.textContent = "Selfie Vision: Active";
    } catch {}
  }
});

autoTriggerBtn.addEventListener("click", () => {
  autoVisualTrigger = !autoVisualTrigger;
  prevGrayFrame = null;
  autoTriggerBtn.textContent = autoVisualTrigger ? "Trigger: On" : "Trigger: Off";
  autoTriggerBtn.classList.toggle("on", autoVisualTrigger);
});

flipCamBtn.addEventListener("click", async () => {
  facingMode = facingMode === "user" ? "environment" : "user";
  try { await startCameraStream(); } catch {}
});

lookBtn.addEventListener("click", () => {
  sendTurn("Scan my camera view right now and react to what you see!", false, true);
});

textForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const val = textInput.value.trim();
  if (!val) return;
  textInput.value = "";
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  anim.isSpeaking = false;
  sendTurn(val, false, false);
});

// Drawers
worldDrawerBtn.addEventListener("click", () => worldDrawer.classList.remove("hidden"));
closeWorldDrawerBtn.addEventListener("click", () => worldDrawer.classList.add("hidden"));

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
  if (e.target.closest("button")) return;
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

// 60FPS Expressive Virtual Human Renderer
function renderAvatar() {
  anim.t += 0.045;
  const w = avatarCanvas.clientWidth;
  const h = avatarCanvas.clientHeight;
  ctx.clearRect(0, 0, w, h);

  const pal = CHAR_PALETTES[anim.characterId] || CHAR_PALETTES.aria;

  // Ambient Halo / Voice Pulse
  const pulse = anim.isSpeaking ? 1 + Math.sin(anim.t * 8) * 0.06 : 1;
  const auraColor = anim.isSpeaking ? pal.aura : "rgba(99, 102, 241, 0.11)";
  const bgGrad = ctx.createRadialGradient(w * 0.5, h * 0.42, 20, w * 0.5, h * 0.42, Math.max(w, h) * 0.55 * pulse);
  bgGrad.addColorStop(0, auraColor);
  bgGrad.addColorStop(1, "rgba(4, 7, 15, 0)");
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  // Natural Blinking
  anim.blinkTimer++;
  if (anim.blinkTimer > 175) anim.isBlinking = true;
  if (anim.blinkTimer > 184) { anim.isBlinking = false; anim.blinkTimer = 0; }

  // Gesture & Breathing Physics
  let targetX = Math.sin(anim.t * 0.45) * 3;
  let targetY = Math.sin(anim.t * 0.8) * 4;
  let targetTilt = Math.sin(anim.t * 0.35) * 0.02;
  let targetScale = 1.0;

  if (anim.gesture === "nod") targetY += Math.sin(anim.t * 5) * 12;
  if (anim.gesture === "head_tilt") targetTilt = 0.11;
  if (anim.gesture === "lean_forward") targetScale = 1.08;
  if (anim.gesture === "wave") targetX += Math.sin(anim.t * 3) * 7;
  if (anim.gesture === "laugh") { targetY += Math.abs(Math.sin(anim.t * 7)) * -8; targetTilt = -0.05; }
  if (anim.gesture === "shrug") { targetTilt = 0.07; targetY -= 5; }

  anim.headX += (targetX - anim.headX) * 0.12;
  anim.headY += (targetY - anim.headY) * 0.12;
  anim.headTilt += (targetTilt - anim.headTilt) * 0.12;
  anim.headScale += (targetScale - anim.headScale) * 0.12;

  anim.eyeLookX = Math.sin(anim.t * 0.6) * 2.2;
  anim.eyeLookY = Math.cos(anim.t * 0.5) * 1.4;

  const baseScale = Math.min(w, h) / 480;
  ctx.save();
  ctx.translate(w * 0.5 + anim.headX, h * 0.44 + anim.headY);
  ctx.scale(baseScale * anim.headScale, baseScale * anim.headScale);
  ctx.rotate(anim.headTilt);

  // Back Hair
  ctx.fillStyle = pal.backHair;
  ctx.beginPath();
  ctx.ellipse(0, 15, 96, 128, 0, 0, Math.PI * 2);
  ctx.fill();

  // Shoulders & Jacket
  const shoulderLift = anim.gesture === "shrug" ? -12 : 0;
  const jacketGrad = ctx.createLinearGradient(0, 95, 0, 220);
  jacketGrad.addColorStop(0, pal.jacketTop);
  jacketGrad.addColorStop(1, pal.jacketBot);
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
  ctx.fillStyle = pal.hair;
  ctx.beginPath();
  ctx.ellipse(0, -48, 80, 56, 0, Math.PI, 0);
  ctx.quadraticCurveTo(45, -35, 76, -15);
  ctx.quadraticCurveTo(20, -52, -76, -15);
  ctx.fill();

  // Eyebrows
  let browY = -26;
  let browTilt = 0;
  if (anim.emotion === "curious") { browY = -31; browTilt = -0.18; }
  if (anim.emotion === "surprised" || anim.emotion === "excited") { browY = -35; }
  if (anim.emotion === "thoughtful") { browTilt = 0.14; }
  if (anim.emotion === "empathetic") { browY = -28; browTilt = 0.12; }

  ctx.strokeStyle = pal.hair;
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
      ctx.strokeStyle = pal.hair;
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

      ctx.fillStyle = pal.iris;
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

  // Lip-Sync & Mouth
  if (anim.isSpeaking) {
    const wave = Math.abs(Math.sin(anim.t * 6.5)) * 11 + 3;
    anim.mouthOpen += (wave - anim.mouthOpen) * 0.35;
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
connectWorldWebSocket();
renderAvatar();
monitorCameraMotion();
