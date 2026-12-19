import { anim } from "./avatar.js";

export class MediaController {
  constructor({
    selfieVideo,
    captureCanvas,
    cameraOffPlaceholder,
    onInterimSpeech,
    onFinalSpeech,
    onListeningStateChange
  }) {
    this.selfieVideo = selfieVideo;
    this.captureCanvas = captureCanvas;
    this.captureCtx = captureCanvas.getContext("2d");
    this.cameraOffPlaceholder = cameraOffPlaceholder;
    this.onInterimSpeech = onInterimSpeech;
    this.onFinalSpeech = onFinalSpeech;
    this.onListeningStateChange = onListeningStateChange;

    this.callActive = false;
    this.micEnabled = false;
    this.camEnabled = false;
    this.hdVoiceEnabled = false;
    this.facingMode = "user";
    this.mediaStream = null;
    this.recognition = null;
    this.isRequestInFlight = false;
    this.preferredVoice = null;
    this.ttsCooldownUntil = 0;
    this.lastSentSpeech = "";
    this.lastSentAt = 0;
    this.hasGreeted = false;

    this.faceDetector = null;
    this.mpLandmarker = null;
    this.activeAudio = null;
    this.audioCtx = null;

    if ("FaceDetector" in window) {
      try {
        this.faceDetector = new window.FaceDetector({ fastMode: true, maxDetectedFaces: 1 });
      } catch {}
    }

    this._initVoice();
    this._initSpeechRecognition();
    this._startFaceTrackLoop();
    this._loadMediaPipeAsync();
  }

  async _loadMediaPipeAsync() {
    try {
      const vision = await import("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/+esm");
      const fileset = await vision.FilesetResolver.forVisionTasks(
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm"
      );
      this.mpLandmarker = await vision.FaceLandmarker.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath:
            "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
          delegate: "GPU"
        },
        outputFaceBlendshapes: true,
        runningMode: "VIDEO",
        numFaces: 1
      });
    } catch {
      // Falls back seamlessly to native FaceDetector / center gaze
    }
  }

  _initVoice() {
    if (!("speechSynthesis" in window)) return;
    const pick = () => {
      const voices = window.speechSynthesis.getVoices();
      if (!voices.length) return;
      this.preferredVoice =
        voices.find(v => /Aria|Jenny|Samantha|Google US English|Natural/i.test(v.name) && v.lang.startsWith("en")) ||
        voices.find(v => v.lang.startsWith("en")) ||
        voices[0];
    };
    pick();
    window.speechSynthesis.onvoiceschanged = pick;
  }

  _initSpeechRecognition() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) return;

    this.recognition = new SpeechRecognition();
    this.recognition.lang = "en-US";
    this.recognition.continuous = false;
    this.recognition.interimResults = true;

    this.recognition.onresult = (e) => {
      if (anim.isSpeaking || Date.now() < this.ttsCooldownUntil || this.isRequestInFlight) return;

      let interim = "";
      let finalTranscript = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const piece = e.results[i][0].transcript;
        if (e.results[i].isFinal) finalTranscript += piece;
        else interim += piece;
      }

      if (interim) {
        anim.isListeningUser = true;
        anim.ackNod = 0.9;
        this.onListeningStateChange("Hearing you...", true);
        this.onInterimSpeech(interim);
      }

      if (finalTranscript.trim()) {
        const clean = finalTranscript.trim();
        const now = Date.now();
        if (clean.toLowerCase() === this.lastSentSpeech.toLowerCase() && now - this.lastSentAt < 4000) return;

        const lastAi = anim.history.filter(m => m.role === "assistant").slice(-1)[0]?.content || "";
        if (lastAi && clean.toLowerCase().includes(lastAi.toLowerCase().slice(0, 25))) return;

        this.lastSentSpeech = clean;
        this.lastSentAt = now;
        anim.isListeningUser = false;
        this.onFinalSpeech(clean);
      }
    };

    this.recognition.onend = () => {
      anim.isListeningUser = false;
      if (this.callActive && this.micEnabled && !anim.isSpeaking && !this.isRequestInFlight) {
        setTimeout(() => {
          if (
            this.callActive &&
            this.micEnabled &&
            !anim.isSpeaking &&
            !this.isRequestInFlight &&
            Date.now() >= this.ttsCooldownUntil
          ) {
            try { this.recognition.start(); } catch {}
          }
        }, 650);
      }
    };
  }

  hasSpeechApi() {
    return Boolean(this.recognition);
  }

  stopListening() {
    if (this.recognition) {
      try { this.recognition.stop(); } catch {}
    }
  }

  resumeListening() {
    if (this.callActive && this.micEnabled && this.recognition && !this.isRequestInFlight && !anim.isSpeaking) {
      this.onListeningStateChange("Listening...", true);
      try { this.recognition.start(); } catch {}
    } else if (this.callActive) {
      this.onListeningStateChange(this.micEnabled ? "Mic Ready" : "Mic Muted", false);
    }
  }

  async speak(text) {
    this.stopListening();
    this.cancelSpeech();

    if (this.hdVoiceEnabled) {
      try {
        const res = await fetch("/api/speak", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text })
        });
        if (res.status === 200) {
          const blob = await res.blob();
          const url = URL.createObjectURL(blob);
          await this._playAudioWithLipSync(url);
          return;
        }
      } catch {}
    }

    this._speakBrowserTts(text);
  }

  async _playAudioWithLipSync(url) {
    const audio = new Audio(url);
    this.activeAudio = audio;
    let raf = null;

    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!this.audioCtx) this.audioCtx = new AudioCtx();
      if (this.audioCtx.state === "suspended") await this.audioCtx.resume();
      const src = this.audioCtx.createMediaElementSource(audio);
      const analyser = this.audioCtx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      analyser.connect(this.audioCtx.destination);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const pump = () => {
        if (!anim.isSpeaking) return;
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < 24; i++) sum += data[i];
        anim.audioLevel = sum / (24 * 255);
        raf = requestAnimationFrame(pump);
      };
      audio.onplay = () => {
        anim.isSpeaking = true;
        anim.isListeningUser = false;
        anim.isThinking = false;
        this.onListeningStateChange("Aria Speaking", false);
        pump();
      };
    } catch {
      audio.onplay = () => {
        anim.isSpeaking = true;
        anim.syllablePulse = 1.1;
        this.onListeningStateChange("Aria Speaking", false);
      };
    }

    const cleanup = () => {
      if (raf) cancelAnimationFrame(raf);
      anim.isSpeaking = false;
      anim.audioLevel = 0;
      anim.syllablePulse = 0;
      URL.revokeObjectURL(url);
      this.activeAudio = null;
      this.ttsCooldownUntil = Date.now() + 1000;
      setTimeout(() => this.resumeListening(), 1050);
    };

    audio.onended = cleanup;
    audio.onerror = cleanup;
    await audio.play();
  }

  _speakBrowserTts(text) {
    if (!("speechSynthesis" in window)) return;
    const utter = new SpeechSynthesisUtterance(text);
    if (this.preferredVoice) utter.voice = this.preferredVoice;
    utter.rate = 1.03;
    utter.pitch = 1.06;

    utter.onstart = () => {
      anim.isSpeaking = true;
      anim.isListeningUser = false;
      anim.isThinking = false;
      anim.syllablePulse = 1;
      this.onListeningStateChange("Aria Speaking", false);
    };

    utter.onboundary = () => {
      anim.syllablePulse = 1.28;
    };

    utter.onend = () => {
      anim.isSpeaking = false;
      anim.syllablePulse = 0;
      this.ttsCooldownUntil = Date.now() + 1150;
      setTimeout(() => this.resumeListening(), 1200);
    };

    utter.onerror = () => {
      anim.isSpeaking = false;
      anim.syllablePulse = 0;
      this.ttsCooldownUntil = Date.now() + 800;
      setTimeout(() => this.resumeListening(), 850);
    };

    window.speechSynthesis.speak(utter);
  }

  cancelSpeech() {
    if (this.activeAudio) {
      try { this.activeAudio.pause(); } catch {}
      this.activeAudio = null;
    }
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    anim.isSpeaking = false;
    anim.audioLevel = 0;
  }

  async startCamera() {
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach(t => t.stop());
    }
    this.mediaStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: this.facingMode, width: { ideal: 640 }, height: { ideal: 480 } },
      audio: false
    });
    this.selfieVideo.srcObject = this.mediaStream;
    this.selfieVideo.classList.toggle("mirrored", this.facingMode === "user");
    this.cameraOffPlaceholder.style.display = "none";
    this.camEnabled = true;
  }

  stopCamera() {
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach(t => t.stop());
      this.mediaStream = null;
    }
    this.selfieVideo.srcObject = null;
    this.cameraOffPlaceholder.style.display = "flex";
    this.camEnabled = false;
    anim.userSmiling = false;
  }

  async flipCamera() {
    this.facingMode = this.facingMode === "user" ? "environment" : "user";
    await this.startCamera();
  }

  sampleFrame() {
    if (!this.callActive || !this.camEnabled || !this.selfieVideo.videoWidth) return null;
    this.captureCtx.drawImage(this.selfieVideo, 0, 0, this.captureCanvas.width, this.captureCanvas.height);
    return this.captureCanvas.toDataURL("image/jpeg", 0.55);
  }

  async _startFaceTrackLoop() {
    let lastVideoTime = -1;
    const tick = async () => {
      if (this.callActive && this.camEnabled && this.selfieVideo.videoWidth) {
        const mirrorSign = this.facingMode === "user" ? -1 : 1;
        if (this.mpLandmarker && this.selfieVideo.currentTime !== lastVideoTime) {
          lastVideoTime = this.selfieVideo.currentTime;
          try {
            const res = this.mpLandmarker.detectForVideo(this.selfieVideo, performance.now());
            if (res.faceLandmarks && res.faceLandmarks.length > 0) {
              const nose = res.faceLandmarks[0][1];
              anim.trackedUserX = (nose.x - 0.5) * 7.0 * mirrorSign;
              anim.trackedUserY = (nose.y - 0.5) * 4.8;
            }
            if (res.faceBlendshapes && res.faceBlendshapes.length > 0) {
              const cats = res.faceBlendshapes[0].categories || [];
              const smileL = cats.find(c => c.categoryName === "mouthSmileLeft")?.score || 0;
              const smileR = cats.find(c => c.categoryName === "mouthSmileRight")?.score || 0;
              anim.userSmiling = (smileL + smileR) * 0.5 > 0.42;
            }
          } catch {}
        } else if (this.faceDetector) {
          try {
            const faces = await this.faceDetector.detect(this.selfieVideo);
            if (faces && faces.length > 0) {
              const box = faces[0].boundingBox;
              const cx = (box.x + box.width * 0.5) / this.selfieVideo.videoWidth;
              const cy = (box.y + box.height * 0.5) / this.selfieVideo.videoHeight;
              anim.trackedUserX = (cx - 0.5) * 6.5 * mirrorSign;
              anim.trackedUserY = (cy - 0.5) * 4.5;
            }
          } catch {}
        }
      } else {
        anim.trackedUserX *= 0.85;
        anim.trackedUserY *= 0.85;
        anim.userSmiling = false;
      }
      setTimeout(tick, 140);
    };
    tick();
  }
}
