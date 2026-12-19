const canvas = document.getElementById("avatarCanvas");
const ctx = canvas.getContext("2d");
const chatLog = document.getElementById("chatLog");
const chatForm = document.getElementById("chatForm");
const userInput = document.getElementById("userInput");
const emotionLabel = document.getElementById("emotionLabel");
const gestureLabel = document.getElementById("gestureLabel");
const voiceLabel = document.getElementById("voiceLabel");
const memoryList = document.getElementById("memoryList");
const statusPill = document.getElementById("status-pill");
const micBtn = document.getElementById("micBtn");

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
    statusPill.textContent = data.llm_configured ? "Live LLM Connected" : "Simulation Mode (No API Key)";
  } catch {
    statusPill.textContent = "Offline";
  }
}

function addMessage(text, sender) {
  const div = document.createElement("div");
  div.className = `msg ${sender}`;
  div.textContent = text;
  chatLog.appendChild(div);
  chatLog.scrollTop = chatLog.scrollHeight;
}

function renderMemories(memories) {
  if (!memories || memories.length === 0) return;
  memoryList.innerHTML = memories.map(m => `<li>• ${m}</li>`).join("");
}

function speakText(text) {
  if (!("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  utter.rate = 1.02;
  utter.pitch = 1.08;
  utter.onstart = () => {
    state.isSpeaking = true;
    voiceLabel.textContent = "speaking";
  };
  utter.onend = () => {
    state.isSpeaking = false;
    state.mouthOpen = 0;
    voiceLabel.textContent = "ready";
  };
  window.speechSynthesis.speak(utter);
}

async function sendMessage(text) {
  addMessage(text, "user");
  state.history.push({ role: "user", content: text });

  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: text, history: state.history })
    });
    const data = await res.json();

    state.emotion = data.emotion || "neutral";
    state.gesture = data.gesture || "idle";
    emotionLabel.textContent = state.emotion;
    gestureLabel.textContent = state.gesture;

    addMessage(data.speech, "ai");
    state.history.push({ role: "assistant", content: data.speech });
    renderMemories(data.memories);
    speakText(data.speech);

    setTimeout(() => {
      state.gesture = "idle";
      gestureLabel.textContent = "idle";
    }, 3200);
  } catch (err) {
    addMessage("Connection error reaching backend.", "ai");
  }
}

chatForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const text = userInput.value.trim();
  if (!text) return;
  userInput.value = "";
  sendMessage(text);
});

// Speech-to-Text via Browser Web Speech API
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
if (SpeechRecognition) {
  const recognition = new SpeechRecognition();
  recognition.lang = "en-US";
  micBtn.addEventListener("click", () => {
    micBtn.classList.add("listening");
    recognition.start();
  });
  recognition.onresult = (event) => {
    const transcript = event.results[0][0].transcript;
    micBtn.classList.remove("listening");
    sendMessage(transcript);
  };
  recognition.onerror = () => micBtn.classList.remove("listening");
  recognition.onend = () => micBtn.classList.remove("listening");
} else {
  micBtn.style.display = "none";
}

// 60FPS Procedural Avatar Renderer
function drawAvatar() {
  state.t += 0.05;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Blinking logic
  state.blinkTimer++;
  if (state.blinkTimer > 180) state.isBlinking = true;
  if (state.blinkTimer > 190) { state.isBlinking = false; state.blinkTimer = 0; }

  // Gesture offsets
  let offsetX = 0;
  let offsetY = Math.sin(state.t * 0.7) * 4;
  let tilt = 0;
  let scale = 1.0;

  if (state.gesture === "nod") offsetY += Math.sin(state.t * 4) * 10;
  if (state.gesture === "head_tilt") tilt = 0.08;
  if (state.gesture === "lean_forward") scale = 1.06;
  if (state.gesture === "wave") offsetX = Math.sin(state.t * 2.5) * 6;

  ctx.save();
  ctx.translate(canvas.width / 2 + offsetX, canvas.height / 2 + 20 + offsetY);
  ctx.scale(scale, scale);
  ctx.rotate(tilt);

  // Shoulders / Torso
  ctx.fillStyle = "#1e3a8a";
  ctx.beginPath();
  ctx.ellipse(0, 145, 115, 70, 0, Math.PI, 0);
  ctx.fill();

  // Neck
  ctx.fillStyle = "#e0ac69";
  ctx.fillRect(-22, 65, 44, 45);

  // Head
  ctx.fillStyle = "#f1c27d";
  ctx.beginPath();
  ctx.ellipse(0, 0, 72, 92, 0, 0, Math.PI * 2);
  ctx.fill();

  // Hair
  ctx.fillStyle = "#1e293b";
  ctx.beginPath();
  ctx.ellipse(0, -35, 76, 65, 0, Math.PI, 0);
  ctx.fill();

  // Eyebrows based on emotion
  let browY = -24;
  let browAngle = 0;
  if (state.emotion === "curious") { browY = -30; browAngle = -0.15; }
  if (state.emotion === "surprised" || state.emotion === "excited") browY = -34;
  if (state.emotion === "thoughtful") browAngle = 0.12;

  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(-42, browY);
  ctx.lineTo(-16, browY + browAngle * 25);
  ctx.moveTo(16, browY - browAngle * 25);
  ctx.lineTo(42, browY);
  ctx.stroke();

  // Eyes
  ctx.fillStyle = "#0f172a";
  if (state.isBlinking) {
    ctx.fillRect(-38, -8, 20, 3);
    ctx.fillRect(18, -8, 20, 3);
  } else {
    ctx.beginPath();
    ctx.arc(-28, -8, 7, 0, Math.PI * 2);
    ctx.arc(28, -8, 7, 0, Math.PI * 2);
    ctx.fill();
  }

  // Mouth / Lip-Sync
  if (state.isSpeaking) {
    state.mouthOpen = Math.abs(Math.sin(state.t * 5.5)) * 14 + 3;
  } else {
    state.mouthOpen = 0;
  }

  ctx.fillStyle = "#7f1d1d";
  ctx.strokeStyle = "#7f1d1d";
  ctx.lineWidth = 3;
  ctx.beginPath();
  if (state.isSpeaking) {
    ctx.ellipse(0, 38, 18, state.mouthOpen, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (state.emotion === "happy" || state.emotion === "excited") {
    ctx.arc(0, 32, 20, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
  } else {
    ctx.moveTo(-16, 38);
    ctx.lineTo(16, 38);
    ctx.stroke();
  }

  // Waving Hand Gesture
  if (state.gesture === "wave") {
    const waveAngle = Math.sin(state.t * 6) * 0.35;
    ctx.save();
    ctx.translate(115, 75);
    ctx.rotate(waveAngle);
    ctx.fillStyle = "#f1c27d";
    ctx.beginPath();
    ctx.ellipse(0, -25, 16, 24, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.restore();
  requestAnimationFrame(drawAvatar);
}

checkHealth();
drawAvatar();
addMessage("Hello! I am Aria, your Phase 1 communicator prototype. Talk or type to test my expressions, gestures, and memory.", "ai");
