import { anim, initAvatarRenderer } from "./avatar.js";
import { MediaController } from "./media.js";

const avatarCanvas = document.getElementById("avatarCanvas");
const selfieVideo = document.getElementById("selfieVideo");
const captureCanvas = document.getElementById("captureCanvas");
const selfiePip = document.getElementById("selfiePip");
const cameraOffPlaceholder = document.getElementById("cameraOffPlaceholder");

const liveDot = document.getElementById("liveDot");
const modeBadge = document.getElementById("modeBadge");
const callTimer = document.getElementById("callTimer");
const menuToggleBtn = document.getElementById("menuToggleBtn");
const overflowMenu = document.getElementById("overflowMenu");
const toneSelect = document.getElementById("toneSelect");
const toggleHdVoiceBtn = document.getElementById("toggleHdVoiceBtn");
const toggleDebugBtn = document.getElementById("toggleDebugBtn");
const telemetryPills = document.getElementById("telemetryPills");

const emotionLabel = document.getElementById("emotionLabel");
const gestureLabel = document.getElementById("gestureLabel");
const latencyChip = document.getElementById("latencyChip");
const latencyLabel = document.getElementById("latencyLabel");
const visionBadge = document.getElementById("visionBadge");
const listeningState = document.getElementById("listeningState");

const leftChatPanel = document.getElementById("leftChatPanel");
const chatTranscript = document.getElementById("chatTranscript");
const liveSpeechPreview = document.getElementById("liveSpeechPreview");
const textForm = document.getElementById("textForm");
const textInput = document.getElementById("textInput");

const callToggleBtn = document.getElementById("callToggleBtn");
const micBtn = document.getElementById("micBtn");
const camBtn = document.getElementById("camBtn");
const lookBtn = document.getElementById("lookBtn");
const flipCamBtn = document.getElementById("flipCamBtn");
const chatToggleBtn = document.getElementById("chatToggleBtn");
const clearChatBtn = document.getElementById("clearChatBtn");

const memoryDrawerBtn = document.getElementById("memoryDrawerBtn");
const memoryDrawer = document.getElementById("memoryDrawer");
const closeDrawerBtn = document.getElementById("closeDrawerBtn");
const memoryList = document.getElementById("memoryList");
const clearMemoryBtn = document.getElementById("clearMemoryBtn");

let callStartTime = 0;
let timerInterval = null;
let debugVisible = false;

initAvatarRenderer(avatarCanvas);

const media = new MediaController({
  selfieVideo,
  captureCanvas,
  cameraOffPlaceholder,
  onInterimSpeech: (text) => {
    liveSpeechPreview.textContent = `You: ${text}...`;
    liveSpeechPreview.classList.remove("hidden");
  },
  onFinalSpeech: (cleanText) => {
    liveSpeechPreview.classList.add("hidden");
    liveSpeechPreview.textContent = "";
    sendTurn(cleanText, false);
  },
  onListeningStateChange: (label, isActive) => {
    listeningState.textContent = label;
    listeningState.classList.toggle("active", Boolean(isActive));
  }
});

if (!media.hasSpeechApi()) {
  micBtn.textContent = "No Mic";
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

function appendMessage(role, text) {
  if (!text) return;
  const div = document.createElement("div");
  div.className = role === "user" ? "msg-line user-line" : "msg-line ai-line";
  const prefix = role === "user" ? "You: " : "Aria: ";
  div.innerHTML = `<strong>${prefix}</strong>${escapeHtml(text)}`;
  chatTranscript.appendChild(div);
  while (chatTranscript.children.length > 40) {
    chatTranscript.removeChild(chatTranscript.firstChild);
  }
  chatTranscript.scrollTop = chatTranscript.scrollHeight;
}

function updateCallTimer() {
  if (!media.callActive) return;
  const elapsed = Math.floor((Date.now() - callStartTime) / 1000);
  const mins = String(Math.floor(elapsed / 60)).padStart(2, "0");
  const secs = String(elapsed % 60).padStart(2, "0");
  callTimer.textContent = `${mins}:${secs}`;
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
      modeBadge.textContent = "Offline Mode";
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

async function sendTurn(userText, isAmbient = false) {
  if (media.isRequestInFlight) return;
  const cleanUser = (userText || "").trim();
  if (!cleanUser && !isAmbient) return;

  media.isRequestInFlight = true;
  anim.isListeningUser = false;
  anim.isThinking = true;
  media.stopListening();

  liveSpeechPreview.classList.add("hidden");
  liveSpeechPreview.textContent = "";
  listeningState.textContent = "Thinking...";
  listeningState.classList.remove("active");

  const frame = media.sampleFrame();
  if (cleanUser && !isAmbient) {
    anim.history.push({ role: "user", content: cleanUser });
    appendMessage("user", cleanUser);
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
    appendMessage("assistant", data.speech);
    renderMemories(data.memories);
    await media.speak(data.speech);

    setTimeout(() => {
      anim.gesture = "idle";
      gestureLabel.textContent = "idle";
    }, 3400);
  } catch {
    anim.isThinking = false;
    appendMessage("assistant", "Sorry, signal glitched—say that again?");
    media.resumeListening();
  } finally {
    media.isRequestInFlight = false;
    anim.isThinking = false;
  }
}

// Top Overflow Menu
menuToggleBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  overflowMenu.classList.toggle("hidden");
});
document.addEventListener("click", (e) => {
  if (!overflowMenu.contains(e.target) && e.target !== menuToggleBtn) {
    overflowMenu.classList.add("hidden");
  }
});

toggleHdVoiceBtn.addEventListener("click", () => {
  media.hdVoiceEnabled = !media.hdVoiceEnabled;
  toggleHdVoiceBtn.textContent = media.hdVoiceEnabled ? "HD Voice: On" : "HD Voice: Off";
});

toggleDebugBtn.addEventListener("click", () => {
  debugVisible = !debugVisible;
  telemetryPills.classList.toggle("hidden", !debugVisible);
  toggleDebugBtn.textContent = debugVisible ? "Telemetry: On" : "Telemetry: Off";
});

// Call Lifecycle (One-Time Greeting Guard)
callToggleBtn.addEventListener("click", async () => {
  if (!media.callActive) {
    try {
      await media.startCamera();
      media.callActive = true;
      media.hasGreeted = false;
      callStartTime = Date.now();
      callTimer.classList.remove("hidden");
      timerInterval = setInterval(updateCallTimer, 1000);

      anim.history = [];
      chatTranscript.innerHTML = "";

      callToggleBtn.textContent = "End";
      callToggleBtn.className = "dock-btn call-end";
      micBtn.disabled = false;
      camBtn.disabled = false;
      lookBtn.disabled = false;
      flipCamBtn.disabled = false;

      media.micEnabled = true;
      micBtn.classList.add("active-toggle");
      camBtn.classList.add("active-toggle");

      media.resumeListening();
      if (!media.hasGreeted) {
        media.hasGreeted = true;
        setTimeout(() => sendTurn("Hey Aria!", false), 650);
      }
    } catch {
      appendMessage("assistant", "Please allow camera access in your browser to start the video call.");
    }
  } else {
    media.callActive = false;
    media.micEnabled = false;
    media.hasGreeted = false;
    anim.isListeningUser = false;
    anim.isThinking = false;
    clearInterval(timerInterval);
    callTimer.classList.add("hidden");
    callTimer.textContent = "00:00";

    media.stopListening();
    media.cancelSpeech();
    media.stopCamera();

    callToggleBtn.textContent = "Call";
    callToggleBtn.className = "dock-btn call-start";
    micBtn.disabled = true;
    micBtn.classList.remove("active-toggle");
    camBtn.disabled = true;
    camBtn.classList.remove("active-toggle");
    lookBtn.disabled = true;
    flipCamBtn.disabled = true;

    listeningState.textContent = "Call Ended";
    listeningState.classList.remove("active");
    visionBadge.textContent = "Camera: Off (Text Chat)";
  }
});

micBtn.addEventListener("click", () => {
  media.micEnabled = !media.micEnabled;
  micBtn.classList.toggle("active-toggle", media.micEnabled);
  if (media.micEnabled) {
    media.resumeListening();
  } else {
    anim.isListeningUser = false;
    media.stopListening();
    listeningState.textContent = "Mic Muted";
    listeningState.classList.remove("active");
  }
});

camBtn.addEventListener("click", async () => {
  if (!media.callActive) return;
  if (media.camEnabled) {
    media.stopCamera();
    camBtn.classList.remove("active-toggle");
    visionBadge.textContent = "Camera: Paused";
  } else {
    try {
      await media.startCamera();
      camBtn.classList.add("active-toggle");
      visionBadge.textContent = "Camera: Active";
    } catch {}
  }
});

flipCamBtn.addEventListener("click", async () => {
  try { await media.flipCamera(); } catch {}
});

lookBtn.addEventListener("click", () => {
  sendTurn("Look at my camera right now and tell me what you see!", false);
});

chatToggleBtn.addEventListener("click", () => {
  const isHidden = leftChatPanel.classList.toggle("hidden");
  chatToggleBtn.classList.toggle("active-toggle", !isHidden);
  if (!isHidden) textInput.focus();
});

clearChatBtn.addEventListener("click", () => {
  anim.history = [];
  chatTranscript.innerHTML = '<div class="msg-line ai-line">Chat cleared—what's on your mind?</div>';
  overflowMenu.classList.add("hidden");
});

textForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const val = textInput.value.trim();
  if (!val) return;
  textInput.value = "";
  media.cancelSpeech();
  sendTurn(val, false);
});

textInput.addEventListener("input", () => {
  if (textInput.value.trim().length > 0 && !anim.isSpeaking && !anim.isThinking) {
    anim.isListeningUser = true;
    anim.ackNod = 0.45;
  } else if (!media.micEnabled) {
    anim.isListeningUser = false;
  }
});

// Saved Notes Drawer
memoryDrawerBtn.addEventListener("click", () => {
  overflowMenu.classList.add("hidden");
  loadMemories();
  memoryDrawer.classList.remove("hidden");
});
closeDrawerBtn.addEventListener("click", () => memoryDrawer.classList.add("hidden"));
clearMemoryBtn.addEventListener("click", async () => {
  await fetch("/api/memories", { method: "DELETE" });
  renderMemories([]);
});

// Draggable Selfie PiP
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

checkServerStatus();
loadMemories();
