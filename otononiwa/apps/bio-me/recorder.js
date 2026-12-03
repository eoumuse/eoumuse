(function (root) {
  "use strict";
  var captureModules = new WeakMap();
  function loadCaptureModule(context) {
    if (captureModules.has(context)) return captureModules.get(context);
    var pending = (async function () {
      if (typeof root.BiomeCaptureSource !== "string") {
        throw new Error("録音プログラムを読み込めませんでした。ページを開き直して、もう一度RECを押してください。");
      }
      // A separate worklet network request can miss private-site authentication.
      var url = URL.createObjectURL(new Blob([root.BiomeCaptureSource], { type: "text/javascript" }));
      try {
        await context.audioWorklet.addModule(url);
      } finally {
        URL.revokeObjectURL(url);
      }
    })();
    captureModules.set(context, pending);
    pending.catch(function () {
      if (captureModules.get(context) === pending) captureModules.delete(context);
    });
    return pending;
  }
  function BiomeRecorder(sampler) {
    this.sampler = sampler;
    this.button = document.getElementById("record");
    this.label = document.getElementById("record-label");
    this.time = document.getElementById("record-time");
    this.status = document.getElementById("record-status");
    this.download = document.getElementById("record-download");
    this.result = document.getElementById("record-result");
    this.preview = document.getElementById("record-preview");
    this.shareButton = document.getElementById("record-share");
    this.format = document.getElementById("record-format");
    this.help = document.getElementById("record-help");
    this.sampleRate = 48000;
    this.file = null;
    this.node = null;
    this.state = "idle";
    this.chunks = [];
    this.frames = 0;
    this.url = null;
    this.timer = null;
    this.button.addEventListener("click", () => {
      if (this.state === "recording") this.stop();
      else if (this.state === "idle") this.start();
    });
    this.shareButton.addEventListener("click", () => this.share());
    this.preview.addEventListener("play", () => {
      if (this.state !== "idle") { this.preview.pause(); return; }
      this.sampler.setPlaying(false);
    });
    window.addEventListener("beforeunload", (event) => {
      if (this.state !== "idle") {
        event.preventDefault();
        event.returnValue = "";
      }
    });
  }
  BiomeRecorder.prototype.showTime = function (frames) {
    var seconds = Math.floor(frames / this.sampleRate);
    this.time.textContent = String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");
  };
  BiomeRecorder.prototype.start = async function () {
    if (this.state !== "idle") return;
    this.state = "starting";
    this.button.disabled = true;
    this.shareButton.disabled = true;
    this.preview.pause();
    this.preview.hidden = true;
    this.label.textContent = "Preparing…";
    this.status.textContent = "";
    try {
      if (!(await this.sampler.ensureAudio())) throw new Error("Sound could not start.");
      var context = this.sampler.audioContext;
      if (!context.audioWorklet || !root.AudioWorkletNode) throw new Error("WAV recording needs a browser with AudioWorklet support.");
      this.sampleRate = context.sampleRate;
      this.format.textContent = "WAV · " + this.sampleRate / 1000 + " kHz / 24 bit · stereo · max 5 min";
      if (!this.node) {
        await loadCaptureModule(context);
        this.node = new AudioWorkletNode(context, "biome-capture", {
          numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2],
          channelCount: 2, channelCountMode: "explicit"
        });
        this.node.port.onmessage = (event) => this.receive(event.data);
        this.node.onprocessorerror = () => this.recover("Recording was interrupted. Any captured audio is available below.");
        this.sampler.outputGain.connect(this.node);
        this.node.connect(context.destination);
        context.addEventListener("statechange", () => {
          if (this.state === "recording" && context.state !== "running") this.stop();
        });
      }
      this.chunks = [];
      this.frames = 0;
      this.showTime(0);
      this.sampler.begun = true;
      document.getElementById("begin").style.display = "none";
      this.node.port.postMessage({ type: "start" });
      this.timer = setTimeout(() => this.recover("Recording did not start. Try again."), 3000);
    } catch (error) {
      this.reset();
      this.status.textContent = error.message || "Recording could not start.";
    }
  };
  BiomeRecorder.prototype.receive = function (message) {
    if (message.type === "started" && this.state === "starting") {
      clearTimeout(this.timer);
      this.state = "recording";
      this.button.disabled = false;
      this.button.setAttribute("aria-pressed", "true");
      this.label.textContent = "STOP";
      this.status.textContent = "Recording master output.";
      this.sampler.setPlaying(true);
    } else if (message.type === "chunk" && this.state !== "idle") {
      this.chunks.push(message.buffer);
      this.frames = message.frames;
      this.showTime(this.frames);
    } else if (message.type === "stopped" && this.state !== "idle") {
      this.frames = message.frames;
      this.save(message.limited ? "5分の録音ができました。画面下から保存できます。" : "録音できました。聴き返してから保存できます。");
    }
  };
  BiomeRecorder.prototype.stop = function () {
    if (this.state !== "recording") return;
    this.state = "stopping";
    this.button.disabled = true;
    this.label.textContent = "Saving…";
    this.node.port.postMessage({ type: "stop" });
    this.timer = setTimeout(() => this.recover("Recording interrupted. The captured portion is available below."), 3000);
  };
  BiomeRecorder.prototype.reset = function () {
    clearTimeout(this.timer);
    this.state = "idle";
    this.button.disabled = false;
    this.shareButton.disabled = false;
    this.preview.hidden = !this.url;
    this.button.setAttribute("aria-pressed", "false");
    this.label.textContent = "REC";
  };
  BiomeRecorder.prototype.recover = function (message) {
    if (this.node) {
      this.node.port.onmessage = null;
      this.node.onprocessorerror = null;
      this.node.port.postMessage({ type: "stop" });
      this.sampler.outputGain.disconnect(this.node);
      this.node.disconnect();
      this.node = null;
    }
    this.frames = this.chunks.reduce((sum, chunk) => sum + chunk.byteLength / 6, 0);
    this.save(message);
  };
  BiomeRecorder.prototype.save = function (message) {
    try {
      if (!this.frames) throw new Error("No audio captured. Press REC to start a take.");
      var blob = root.makeBiomeWav(this.chunks, this.frames, this.sampleRate);
      this.preview.pause();
      if (this.url) URL.revokeObjectURL(this.url);
      this.url = URL.createObjectURL(blob);
      this.download.href = this.url;
      this.download.download = "bio-me-" + new Date().toISOString().replace(/[:.]/g, "-") + "-" + this.sampleRate / 1000 + "k-24bit.wav";
      this.download.hidden = false;
      this.preview.src = this.url;
      this.preview.hidden = false;
      this.result.hidden = false;
      this.file = typeof root.File === "function" ? new root.File([blob], this.download.download, { type: "audio/wav" }) : null;
      var nav = root.navigator;
      var canShare = false;
      if (this.file && nav && typeof nav.share === "function" && typeof nav.canShare === "function") {
        try { canShare = nav.canShare({ files: [this.file] }); } catch (error) { /* Keep the direct WAV link. */ }
      }
      this.shareButton.hidden = !canShare;
      this.help.textContent = canShare
        ? "共有メニューの「ファイルに保存」で保存できます。録音は画面を閉じる前に保存してください。"
        : "「WAVを保存」から保存できます。録音は画面を閉じる前に保存してください。";
      this.showTime(this.frames);
      this.download.textContent = "WAVを保存 · " + this.time.textContent;
      this.status.textContent = message;
    } catch (error) {
      this.status.textContent = error.message || "Could not save this recording.";
    } finally {
      this.chunks = [];
      this.reset();
    }
  };
  BiomeRecorder.prototype.share = async function () {
    if (!this.file || this.state !== "idle") return;
    var file = this.file;
    this.shareButton.disabled = true;
    this.preview.pause();
    try {
      // Call directly from the tap; the File was prepared when recording stopped.
      await root.navigator.share({ files: [file], title: "bio + m(e) recording" });
      this.status.textContent = "共有メニューに録音を渡しました。";
    } catch (error) {
      this.status.textContent = error && error.name === "AbortError"
        ? "共有をキャンセルしました。録音はこの画面から保存できます。"
        : "共有できませんでした。「WAVを保存」を使ってください。";
    } finally {
      this.shareButton.disabled = false;
    }
  };
  root.BiomeRecorder = BiomeRecorder;
})(globalThis);
