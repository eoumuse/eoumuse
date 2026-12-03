(function () {
  "use strict";

  var canvas = document.getElementById("biome-canvas");
  var ctx = canvas.getContext("2d", { alpha: false, desynchronized: true });
  var instrument = document.getElementById("instrument");
  var beginButton = document.getElementById("begin");
  var transport = document.getElementById("transport");
  var fileInput = document.getElementById("audio-file");
  var sampleName = document.getElementById("sample-name");
  var timeReadout = document.getElementById("time-readout");
  var partialReadout = document.getElementById("partial-readout");
  var status = document.getElementById("status");
  var hint = document.getElementById("gesture-hint");
  var dropZone = document.getElementById("drop-zone");
  var sandControl = document.getElementById("sand");
  var waveControl = document.getElementById("wave");
  var tideControl = document.getElementById("tide");
  var sandValue = document.getElementById("sand-value");
  var waveValue = document.getElementById("wave-value");
  var tideValue = document.getElementById("tide-value");
  var seedButton = document.getElementById("seed-lock");
  var seedLabel = document.getElementById("seed-label");
  var flowButton = document.getElementById("flow-mode");
  var sourceSelect = document.getElementById("sound-source");
  var sourceStatus = document.getElementById("source-status");
  var textureControl = document.getElementById("texture");
  var harmonyControl = document.getElementById("harmony");
  var swellControl = document.getElementById("swell");
  var levelMeter = document.getElementById("level-meter");

  var clamp = function (value, min, max) {
    return Math.max(min, Math.min(max, value));
  };

  var lerp = function (a, b, amount) {
    return a + (b - a) * amount;
  };

  var smoothstep = function (edge0, edge1, value) {
    var x = clamp((value - edge0) / (edge1 - edge0), 0, 1);
    return x * x * (3 - 2 * x);
  };

  var hash = function (a, b, c) {
    var value = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453123;
    return value - Math.floor(value);
  };

  var formatTime = function (seconds) {
    var safe = Math.max(0, seconds || 0);
    var minutes = Math.floor(safe / 60);
    var remaining = safe - minutes * 60;
    return String(minutes).padStart(2, "0") + ":" + remaining.toFixed(1).padStart(4, "0");
  };

  var noteNameAt = function (frequency) {
    var names = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];
    var midi = Math.round(69 + 12 * Math.log2(Math.max(1, frequency) / 440));
    var pitchClass = ((midi % 12) + 12) % 12;
    var octave = Math.floor(midi / 12) - 1;
    return names[pitchClass] + octave;
  };

  function SpectralField(frames, bins, data, sampleRate, duration) {
    this.frames = frames;
    this.bins = bins;
    this.data = data;
    this.sampleRate = sampleRate;
    this.duration = duration;
    this.peaks = [];
    this.frameEnergy = new Float32Array(frames);
    this.highEnergy = new Float32Array(frames);
    this.findPeaks();
  }

  SpectralField.prototype.get = function (frame, bin) {
    var x = clamp(Math.round(frame), 0, this.frames - 1);
    var y = clamp(Math.round(bin), 0, this.bins - 1);
    return this.data[x * this.bins + y] || 0;
  };

  SpectralField.prototype.frequencyAt = function (bin) {
    var minFrequency = 45;
    var maxFrequency = Math.min(15000, this.sampleRate * 0.46);
    var ratio = clamp(bin / (this.bins - 1), 0, 1);
    return minFrequency * Math.pow(maxFrequency / minFrequency, ratio);
  };

  SpectralField.prototype.findPeaks = function () {
    var maximumFrameEnergy = 0;
    var maximumHighEnergy = 0;
    for (var frame = 0; frame < this.frames; frame += 1) {
      var local = [];
      var sum = 0;
      var high = 0;
      for (var bin = 1; bin < this.bins - 1; bin += 1) {
        var value = this.get(frame, bin);
        sum += value;
        if (bin > this.bins * 0.56) high += value;
        if (
          value > 0.11 &&
          value >= this.get(frame, bin - 1) &&
          value > this.get(frame, bin + 1)
        ) {
          local.push({ bin: bin, energy: value });
        }
      }
      local.sort(function (a, b) {
        return b.energy - a.energy;
      });
      this.peaks.push(local.slice(0, 9));
      this.frameEnergy[frame] = sum / Math.max(1, this.bins - 2);
      this.highEnergy[frame] = high / Math.max(1, this.bins * 0.44);
      maximumFrameEnergy = Math.max(maximumFrameEnergy, this.frameEnergy[frame]);
      maximumHighEnergy = Math.max(maximumHighEnergy, this.highEnergy[frame]);
    }

    for (frame = 0; frame < this.frames; frame += 1) {
      this.frameEnergy[frame] /= Math.max(0.0001, maximumFrameEnergy);
      this.highEnergy[frame] /= Math.max(0.0001, maximumHighEnergy);
    }
  };

  function createDemoField(seed) {
    var frames = 168;
    var bins = 76;
    var values = new Float32Array(frames * bins);

    for (var x = 0; x < frames; x += 1) {
      var time = x / (frames - 1);
      var swell =
        0.54 +
        0.22 * Math.sin(time * Math.PI * 2.3 - 0.7) +
        0.16 * Math.sin(time * Math.PI * 6.1 + 1.4);

      for (var y = 0; y < bins; y += 1) {
        var binNorm = y / (bins - 1);
        var value = 0.018 + hash(x, y, seed) * 0.045;

        for (var harmonic = 1; harmonic <= 9; harmonic += 1) {
          var center =
            8 +
            Math.log(harmonic + 0.35) * 17.2 +
            Math.sin(time * Math.PI * (1.2 + harmonic * 0.11) + harmonic) * (1.8 + harmonic * 0.18) +
            Math.sin(time * Math.PI * 5.2 + harmonic * 0.72) * 0.9;
          var width = 0.65 + harmonic * 0.1;
          var distance = (y - center) / width;
          var envelope = 0.31 + swell * 0.54 + 0.16 * Math.sin(time * Math.PI * 4 + harmonic);
          value += Math.exp(-distance * distance * 0.5) * envelope / Math.pow(harmonic, 0.35);
        }

        var tideBand = 11 + Math.sin(time * Math.PI * 3.4) * 6;
        value += Math.exp(-Math.pow((y - tideBand) / 8, 2)) * 0.16;

        var sprayA = Math.exp(-Math.pow((time - 0.28) / 0.038, 2));
        var sprayB = Math.exp(-Math.pow((time - 0.68) / 0.055, 2));
        value += (sprayA + sprayB) * binNorm * (0.12 + hash(y, x, seed + 9) * 0.32);

        values[x * bins + y] = clamp(value, 0, 1);
      }
    }

    return new SpectralField(frames, bins, values, 48000, 14);
  }

  function fftMagnitude(samples) {
    var size = samples.length;
    var real = new Float64Array(size);
    var imag = new Float64Array(size);
    var i;

    for (i = 0; i < size; i += 1) {
      var windowValue = 0.5 - 0.5 * Math.cos((Math.PI * 2 * i) / (size - 1));
      real[i] = samples[i] * windowValue;
    }

    var j = 0;
    for (i = 1; i < size; i += 1) {
      var bit = size >> 1;
      while (j & bit) {
        j ^= bit;
        bit >>= 1;
      }
      j ^= bit;
      if (i < j) {
        var temporary = real[i];
        real[i] = real[j];
        real[j] = temporary;
      }
    }

    for (var length = 2; length <= size; length <<= 1) {
      var angle = (-2 * Math.PI) / length;
      var cosineStep = Math.cos(angle);
      var sineStep = Math.sin(angle);
      for (i = 0; i < size; i += length) {
        var cosine = 1;
        var sine = 0;
        for (j = 0; j < length / 2; j += 1) {
          var even = i + j;
          var odd = even + length / 2;
          var oddReal = real[odd] * cosine - imag[odd] * sine;
          var oddImag = real[odd] * sine + imag[odd] * cosine;
          real[odd] = real[even] - oddReal;
          imag[odd] = imag[even] - oddImag;
          real[even] += oddReal;
          imag[even] += oddImag;
          var nextCosine = cosine * cosineStep - sine * sineStep;
          sine = cosine * sineStep + sine * cosineStep;
          cosine = nextCosine;
        }
      }
    }

    var result = new Float32Array(size / 2);
    for (i = 1; i < size / 2; i += 1) {
      result[i] = Math.sqrt(real[i] * real[i] + imag[i] * imag[i]) / size;
    }
    return result;
  }

  function analyzeAudioBuffer(buffer) {
    var frames = 168;
    var bins = 76;
    var fftSize = 1024;
    var values = new Float32Array(frames * bins);
    var scratch = new Float32Array(fftSize);
    var channels = [];
    var channelCount = Math.min(2, buffer.numberOfChannels);
    var i;

    for (i = 0; i < channelCount; i += 1) {
      channels.push(buffer.getChannelData(i));
    }

    var minFrequency = 45;
    var maxFrequency = Math.min(15000, buffer.sampleRate * 0.46);

    for (var frame = 0; frame < frames; frame += 1) {
      var center = Math.floor((frame / (frames - 1)) * Math.max(0, buffer.length - 1));
      var start = center - Math.floor(fftSize / 2);

      for (i = 0; i < fftSize; i += 1) {
        var sourceIndex = clamp(start + i, 0, buffer.length - 1);
        var sample = 0;
        for (var channel = 0; channel < channels.length; channel += 1) {
          sample += channels[channel][sourceIndex] || 0;
        }
        scratch[i] = sample / Math.max(1, channels.length);
      }

      var magnitudes = fftMagnitude(scratch);
      for (var bin = 0; bin < bins; bin += 1) {
        var ratio = bin / (bins - 1);
        var frequency = minFrequency * Math.pow(maxFrequency / minFrequency, ratio);
        var fftIndex = clamp(Math.round((frequency * fftSize) / buffer.sampleRate), 1, magnitudes.length - 2);
        var magnitude =
          magnitudes[fftIndex - 1] * 0.22 +
          magnitudes[fftIndex] * 0.56 +
          magnitudes[fftIndex + 1] * 0.22;
        values[frame * bins + bin] = Math.log1p(magnitude * 620);
      }
    }

    var sorted = Array.from(values).sort(function (a, b) {
      return a - b;
    });
    var floor = sorted[Math.floor(sorted.length * 0.18)] || 0;
    var ceiling = sorted[Math.floor(sorted.length * 0.985)] || 1;
    var range = Math.max(0.0001, ceiling - floor);

    for (i = 0; i < values.length; i += 1) {
      values[i] = Math.pow(clamp((values[i] - floor) / range, 0, 1), 0.78);
    }

    var softened = new Float32Array(values.length);
    for (frame = 0; frame < frames; frame += 1) {
      for (bin = 0; bin < bins; bin += 1) {
        var total = values[frame * bins + bin] * 0.54;
        var weight = 0.54;
        if (frame > 0) {
          total += values[(frame - 1) * bins + bin] * 0.16;
          weight += 0.16;
        }
        if (frame < frames - 1) {
          total += values[(frame + 1) * bins + bin] * 0.16;
          weight += 0.16;
        }
        if (bin > 0) {
          total += values[frame * bins + bin - 1] * 0.07;
          weight += 0.07;
        }
        if (bin < bins - 1) {
          total += values[frame * bins + bin + 1] * 0.07;
          weight += 0.07;
        }
        softened[frame * bins + bin] = total / weight;
      }
    }

    return new SpectralField(frames, bins, softened, buffer.sampleRate, buffer.duration);
  }

  function BiomeSampler() {
    this.width = 1;
    this.height = 1;
    this.dpr = 1;
    this.waterline = 0.305;
    this.fieldBottom = 0.92;
    this.field = createDemoField(71);
    this.seed = 71;
    this.seedLocked = true;
    this.particles = [];
    this.surfaceFlecks = [];
    this.contourPaths = [];
    this.glints = [];
    this.foam = [];
    this.pointer = { active: false, x: 0.12, y: 0.58, bend: 0 };
    this.phase = 0.08;
    this.previousPhase = this.phase;
    this.lastFrameIndex = -1;
    this.lastTimestamp = performance.now();
    this.playing = false;
    this.begun = false;
    this.reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.settings = {
      grainMs: Number(sandControl.value),
      speed: Number(waveControl.value) / 100,
      threshold: Number(tideControl.value) / 100,
      texture: Number(textureControl.value) / 100,
      motion: 0.35,
      atonality: Number(harmonyControl.value) / 100,
      swell: Number(swellControl.value) / 100,
      flow: true
    };
    this.audioContext = null;
    this.master = null;
    this.outputGain = null;
    this.outputAnalyser = null;
    this.meterData = null;
    this.meterLevel = 0;
    this.meterPeak = 0;
    this.volumeDb = 0;
    this.sourceBuffer = null;
    this.sourceLevel = 1;
    this.sourceId = "waves";
    this.sourceLoadPromise = null;
    this.bed = null;
    this.flowTimer = null;
    this.swellTimer = null;
    this.nextFlowTime = 0;
    this.audioTimeAnchor = 0;
    this.audioPhaseAnchor = this.phase;
    this.lastGestureTime = -1;
    this.activeVoices = 0;
    this.dragCounter = 0;
    this.loading = false;
    this.loopCount = 0;
    this.boundFrame = this.frame.bind(this);
    this.resize();
    this.rebuildLandscape();
    this.bindEvents();
    this.bindVolume();
    this.recorder = new BiomeRecorder(this);
    this.updateControlLabels();
    requestAnimationFrame(this.boundFrame);
  }

  BiomeSampler.prototype.bindEvents = function () {
    var self = this;

    window.addEventListener("resize", function () {
      self.resize();
    });

    beginButton.addEventListener("click", function () {
      self.startExperience(true);
    });

    transport.addEventListener("click", function () {
      self.toggleTransport();
    });

    flowButton.addEventListener("click", function () {
      self.settings.flow = !self.settings.flow;
      var flow = self.settings.flow;
      flowButton.setAttribute("aria-pressed", String(flow));
      flowButton.textContent = flow ? "FLOW / なめらか" : "GRAIN / 粒";
      sandControl.min = flow ? "320" : "22";
      sandControl.max = flow ? "1800" : "600";
      sandControl.step = flow ? "10" : "1";
      sandControl.value = flow ? "900" : "160";
      waveControl.value = flow ? "3" : "18";
      self.settings.grainMs = Number(sandControl.value);
      self.settings.motion = flow ? 0.35 : 0.65;
      if (self.audioContext) {
        self.audioPhaseAnchor = self.phaseAtAudioTime(self.audioContext.currentTime);
        self.audioTimeAnchor = self.audioContext.currentTime;
      }
      self.settings.speed = Number(waveControl.value) / 100;
      self.stopFlow();
      if (self.playing) self.startFlow();
      self.updateMix();
      self.updateControlLabels();
      self.announce(flow ? "Flow: overlapping soft grains and harmonic intervals" : "Grain: detailed texture");
    });

    sourceSelect.addEventListener("change", function () {
      self.loadPreset(sourceSelect.value, true);
    });
    textureControl.addEventListener("input", function () {
      self.settings.texture = Number(textureControl.value) / 100;
      self.updateMix();
      self.updateControlLabels();
    });
    harmonyControl.addEventListener("input", function () {
      self.settings.atonality = Number(harmonyControl.value) / 100;
      self.updateControlLabels();
    });
    swellControl.addEventListener("input", function () {
      self.settings.swell = Number(swellControl.value) / 100;
      self.updateSwell();
      self.updateControlLabels();
    });

    fileInput.addEventListener("change", function () {
      if (fileInput.files && fileInput.files[0]) self.loadFile(fileInput.files[0]);
    });

    sandControl.addEventListener("input", function () {
      self.settings.grainMs = Number(sandControl.value);
      self.updateControlLabels();
    });

    waveControl.addEventListener("input", function () {
      if (self.audioContext) {
        self.audioPhaseAnchor = self.phaseAtAudioTime(self.audioContext.currentTime);
        self.audioTimeAnchor = self.audioContext.currentTime;
      }
      self.settings.speed = Number(waveControl.value) / 100;
      self.updateControlLabels();
    });

    tideControl.addEventListener("input", function () {
      self.settings.threshold = Number(tideControl.value) / 100;
      self.updateControlLabels();
    });

    seedButton.addEventListener("click", function () {
      self.seedLocked = !self.seedLocked;
      seedButton.setAttribute("aria-pressed", String(self.seedLocked));
      seedLabel.textContent = self.seedLocked ? "SEED " + String(self.seed).padStart(3, "0") : "DRIFT";
      self.announce(self.seedLocked ? "Current seed locked" : "Current will drift each pass");
    });

    canvas.addEventListener("pointerdown", function (event) {
      if (!self.begun || event.isPrimary === false) return;
      self.pointer.active = true;
      canvas.setPointerCapture(event.pointerId);
      self.movePointer(event, true);
      hint.style.opacity = "0";
    });

    canvas.addEventListener("pointermove", function (event) {
      if (!self.pointer.active) return;
      self.movePointer(event, false);
    });

    var releasePointer = function (event) {
      if (!self.pointer.active) return;
      self.pointer.active = false;
      if (self.audioContext) {
        self.audioPhaseAnchor = self.phase;
        self.audioTimeAnchor = self.audioContext.currentTime;
      }
      self.pointer.bend *= 0.45;
      if (canvas.hasPointerCapture && canvas.hasPointerCapture(event.pointerId)) {
        canvas.releasePointerCapture(event.pointerId);
      }
    };

    canvas.addEventListener("pointerup", releasePointer);
    canvas.addEventListener("pointercancel", releasePointer);
    canvas.addEventListener("lostpointercapture", releasePointer);

    window.addEventListener("keydown", function (event) {
      var target = event.target;
      if (target && (target.tagName === "INPUT" || target.tagName === "BUTTON" || target.tagName === "SELECT")) return;
      if (event.code === "Space") {
        event.preventDefault();
        self.toggleTransport();
      }
    });

    var dragDepth = 0;
    window.addEventListener("dragenter", function (event) {
      if (!event.dataTransfer || !Array.from(event.dataTransfer.types || []).includes("Files")) return;
      event.preventDefault();
      dragDepth += 1;
      dropZone.classList.add("is-visible");
      dropZone.setAttribute("aria-hidden", "false");
    });

    window.addEventListener("dragover", function (event) {
      if (!event.dataTransfer) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
    });

    window.addEventListener("dragleave", function (event) {
      event.preventDefault();
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) {
        dropZone.classList.remove("is-visible");
        dropZone.setAttribute("aria-hidden", "true");
      }
    });

    window.addEventListener("drop", function (event) {
      event.preventDefault();
      dragDepth = 0;
      dropZone.classList.remove("is-visible");
      dropZone.setAttribute("aria-hidden", "true");
      if (event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0]) {
        self.loadFile(event.dataTransfer.files[0]);
      }
    });
  };

  BiomeSampler.prototype.updateControlLabels = function () {
    document.getElementById("swell-value").textContent = Math.round((this.settings.swell || 0) * 100) + "%";
    document.getElementById("texture-value").textContent = Math.round(this.settings.texture * 100) + "% 粒";
    var atonality = Math.round(this.settings.atonality * 100);
    document.getElementById("harmony-value").textContent = atonality + "%";
    harmonyControl.setAttribute("aria-valuetext", atonality === 0 ? "Harmonic / 協和" : atonality === 100 ? "Atonal / 無調" : "Atonal " + atonality + "%");
    sandValue.textContent = Math.round(this.settings.grainMs) + " ms";
    waveValue.textContent = this.settings.speed.toFixed(2) + "×";
    tideValue.textContent = Math.round(this.settings.threshold * 100) + "%";
  };

  BiomeSampler.prototype.bindVolume = function () {
    var self = this;
    var input = document.getElementById("volume");
    var readout = document.getElementById("volume-value");
    var update = function () {
      self.volumeDb = Number(input.value);
      var muted = self.volumeDb <= -60;
      var label = muted ? "Mute" : self.volumeDb + " dB";
      readout.textContent = label;
      input.setAttribute("aria-valuetext", label);
      input.style.setProperty("--volume", ((self.volumeDb + 60) / 60 * 100) + "%");
      if (self.outputGain) {
        self.outputGain.gain.setTargetAtTime(muted ? 0 : Math.pow(10, self.volumeDb / 20), self.audioContext.currentTime, 0.015);
      }
    };
    input.addEventListener("input", update);
    update();
  };

  BiomeSampler.prototype.announce = function (message) {
    status.textContent = "";
    window.setTimeout(function () {
      status.textContent = message;
    }, 20);
  };

  BiomeSampler.prototype.resize = function () {
    var bounds = canvas.getBoundingClientRect();
    this.width = Math.max(1, bounds.width);
    this.height = Math.max(1, bounds.height);
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(this.width * this.dpr);
    canvas.height = Math.round(this.height * this.dpr);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    this.buildContourPaths();
  };

  BiomeSampler.prototype.rebuildLandscape = function () {
    this.particles = [];
    this.surfaceFlecks = [];
    var particleCount = this.reducedMotion ? 620 : Math.round(clamp(this.width * this.height / 530, 900, 2200));
    var tries = 0;

    while (this.particles.length < particleCount && tries < particleCount * 5) {
      tries += 1;
      var x = hash(tries, this.seed, 2);
      var vertical = Math.pow(hash(tries, this.seed, 7), 0.86);
      var y = lerp(this.waterline + 0.02, this.fieldBottom, vertical);
      var frame = Math.floor(x * (this.field.frames - 1));
      var binNorm = 1 - (y - this.waterline) / (this.fieldBottom - this.waterline);
      var bin = Math.floor(clamp(binNorm, 0, 1) * (this.field.bins - 1));
      var energy = this.field.get(frame, bin);
      if (hash(tries, this.seed, 12) < 0.24 + energy * 0.78) {
        this.particles.push({
          x: x,
          y: y,
          bin: binNorm,
          energy: energy,
          size: 0.42 + hash(tries, this.seed, 18) * 1.22,
          phase: hash(tries, this.seed, 29) * Math.PI * 2,
          warm: hash(tries, this.seed, 31)
        });
      }
    }

    var fleckCount = this.reducedMotion ? 32 : 94;
    for (var i = 0; i < fleckCount; i += 1) {
      this.surfaceFlecks.push({
        x: hash(i, this.seed, 41),
        y: hash(i, this.seed, 43),
        phase: hash(i, this.seed, 47) * Math.PI * 2,
        speed: 0.004 + hash(i, this.seed, 53) * 0.017,
        scale: 0.5 + Math.pow(hash(i, this.seed, 59), 2) * 1.9,
        slant: hash(i, this.seed, 61) * 2 - 1
      });
    }

    this.buildContourPaths();
  };

  BiomeSampler.prototype.edgePoint = function (edge, x, y, level, a, b, c, d) {
    var amount;
    if (edge === 0) {
      amount = (level - a) / (b - a || 0.00001);
      return [x + clamp(amount, 0, 1), y];
    }
    if (edge === 1) {
      amount = (level - b) / (c - b || 0.00001);
      return [x + 1, y + clamp(amount, 0, 1)];
    }
    if (edge === 2) {
      amount = (level - d) / (c - d || 0.00001);
      return [x + clamp(amount, 0, 1), y + 1];
    }
    amount = (level - a) / (d - a || 0.00001);
    return [x, y + clamp(amount, 0, 1)];
  };

  BiomeSampler.prototype.buildContourPaths = function () {
    if (!this.field || !this.width || !window.Path2D) return;
    var levels = [0.17, 0.25, 0.34, 0.46, 0.61, 0.78];
    var self = this;
    this.contourPaths = levels.map(function (level) {
      var path = new Path2D();
      for (var x = 0; x < self.field.frames - 1; x += 1) {
        for (var y = 0; y < self.field.bins - 1; y += 1) {
          var a = self.field.get(x, y);
          var b = self.field.get(x + 1, y);
          var c = self.field.get(x + 1, y + 1);
          var d = self.field.get(x, y + 1);
          var crossings = [];
          if ((a < level) !== (b < level)) crossings.push(0);
          if ((b < level) !== (c < level)) crossings.push(1);
          if ((d < level) !== (c < level)) crossings.push(2);
          if ((a < level) !== (d < level)) crossings.push(3);
          if (crossings.length < 2) continue;

          for (var pair = 0; pair + 1 < crossings.length; pair += 2) {
            var start = self.edgePoint(crossings[pair], x, y, level, a, b, c, d);
            var end = self.edgePoint(crossings[pair + 1], x, y, level, a, b, c, d);
            var sx = (start[0] / (self.field.frames - 1)) * self.width;
            var sy =
              self.fieldBottom * self.height -
              (start[1] / (self.field.bins - 1)) *
                (self.fieldBottom - self.waterline) *
                self.height;
            var ex = (end[0] / (self.field.frames - 1)) * self.width;
            var ey =
              self.fieldBottom * self.height -
              (end[1] / (self.field.bins - 1)) *
                (self.fieldBottom - self.waterline) *
                self.height;
            path.moveTo(sx, sy);
            path.lineTo(ex, ey);
          }
        }
      }
      return { level: level, path: path };
    });
  };

  BiomeSampler.prototype.ensureAudio = async function (skipSource) {
    var AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextConstructor) {
      this.announce("This browser cannot start the sound engine");
      return false;
    }

    if (!this.audioContext) {
      try {
        if (window.navigator && window.navigator.audioSession) window.navigator.audioSession.type = "playback";
      } catch (error) { /* Optional on browsers without a configurable audio session. */ }
      try {
        this.audioContext = new AudioContextConstructor({ latencyHint: "interactive", sampleRate: 48000 });
      } catch (error) {
        this.audioContext = new AudioContextConstructor({ latencyHint: "interactive" });
      }
      this.master = this.audioContext.createGain();
      this.master.gain.value = 1.5;
      this.grainBus = this.audioContext.createGain();
      this.grainBus.connect(this.master);
      this.roomSend = this.audioContext.createGain();
      this.roomSend.gain.value = 0;
      this.room = this.audioContext.createConvolver();
      this.room.buffer = ShoreEngine.roomImpulse(this.audioContext);
      this.roomReturn = this.audioContext.createGain();
      this.roomReturn.gain.value = 0.5;
      this.grainBus.connect(this.roomSend);
      this.roomSend.connect(this.room);
      this.room.connect(this.roomReturn);
      this.roomReturn.connect(this.master);
      var compressor = this.audioContext.createDynamicsCompressor();
      compressor.threshold.value = -12;
      compressor.knee.value = 12;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.22;
      this.waveFilter = this.audioContext.createBiquadFilter();
      this.waveFilter.type = "lowpass";
      this.waveFilter.Q.value = 0.7;
      this.waveFilter.frequency.value = this.audioContext.sampleRate / 2;
      this.waveGain = this.audioContext.createGain();
      this.waveGain.gain.value = 1;
      this.master.connect(this.waveFilter);
      this.waveFilter.connect(this.waveGain);
      this.waveGain.connect(compressor);
      this.outputGain = this.audioContext.createGain();
      this.outputGain.gain.value = this.volumeDb <= -60 ? 0 : Math.pow(10, this.volumeDb / 20);
      this.safety = this.audioContext.createWaveShaper();
      this.safety.curve = ShoreEngine.softClipCurve();
      this.safety.oversample = "2x";
      compressor.connect(this.safety);
      this.safety.connect(this.outputGain);
      this.outputAnalyser = this.audioContext.createAnalyser();
      this.outputAnalyser.fftSize = 256;
      this.outputAnalyser.smoothingTimeConstant = 0;
      this.meterData = new Float32Array(this.outputAnalyser.fftSize);
      this.outputGain.connect(this.outputAnalyser);
      this.outputAnalyser.connect(this.audioContext.destination);
      this.updateMix();
      var sampler = this;
      this.audioContext.addEventListener("statechange", function () {
        if (sampler.audioContext.state !== "running" && sampler.playing) {
          sampler.setPlaying(false);
          sampler.announce("音声が中断されました。再生をタップして続けられます。");
        }
      });
    }

    if (this.audioContext.state !== "running") {
      await this.audioContext.resume();
      if (this.audioContext.state !== "running") {
        this.announce("再生をタップして音声を開始してください。");
        return false;
      }
    }
    if (!skipSource && !this.sourceBuffer) {
      if (!this.sourceLoadPromise) {
        var self = this;
        this.sourceLoadPromise = this.loadPreset(sourceSelect.value, false).finally(function () { self.sourceLoadPromise = null; });
      }
      if (!(await this.sourceLoadPromise)) return false;
    }
    return true;
  };

  BiomeSampler.prototype.updateMeter = function (delta) {
    var rms = 0;
    var peak = 0;
    if (this.outputAnalyser && this.audioContext && this.audioContext.state === "running") {
      this.outputAnalyser.getFloatTimeDomainData(this.meterData);
      for (var i = 0; i < this.meterData.length; i += 1) {
        var sample = Math.abs(this.meterData[i]);
        rms += sample * sample;
        peak = Math.max(peak, sample);
      }
      rms = Math.sqrt(rms / this.meterData.length);
    }
    var levelDb = rms > 0.001 ? 20 * Math.log10(rms) : -60;
    var peakDb = peak > 0.001 ? 20 * Math.log10(peak) : -60;
    var level = clamp((levelDb + 60) / 60, 0, 1);
    var peakLevel = clamp((peakDb + 60) / 60, 0, 1);
    this.meterLevel = Math.max(level, this.meterLevel - delta * 1.8);
    this.meterPeak = Math.max(peakLevel, this.meterPeak - delta * 0.55);
    levelMeter.style.setProperty("--level", (this.meterLevel * 100).toFixed(1) + "%");
    levelMeter.style.setProperty("--peak", (this.meterPeak * 100).toFixed(1) + "%");
    levelMeter.setAttribute("aria-valuenow", String(Math.round(clamp(levelDb, -60, 0))));
  };

  BiomeSampler.prototype.makeDemoBuffer = function () {
    var sampleRate = this.audioContext.sampleRate;
    var duration = 14;
    var buffer = this.audioContext.createBuffer(1, Math.floor(sampleRate * duration), sampleRate);
    var output = buffer.getChannelData(0);
    var phase = new Float64Array(10);
    var lowNoise = 0;

    for (var i = 0; i < output.length; i += 1) {
      var time = i / sampleRate;
      var normalized = time / duration;
      var fundamental =
        82 +
        23 * Math.sin(normalized * Math.PI * 2.3 - 0.6) +
        9 * Math.sin(normalized * Math.PI * 6.1);
      var envelope = 0.58 + 0.24 * Math.sin(normalized * Math.PI * 2 - 1.1);
      var value = 0;

      for (var harmonic = 1; harmonic <= 9; harmonic += 1) {
        var detune = 1 + 0.0028 * Math.sin(time * (0.31 + harmonic * 0.037) + harmonic);
        phase[harmonic] += (Math.PI * 2 * fundamental * harmonic * detune) / sampleRate;
        value +=
          Math.sin(phase[harmonic] + Math.sin(time * 0.17 + harmonic) * 0.15) *
          envelope *
          (0.12 / Math.pow(harmonic, 0.74));
      }

      var white = Math.random() * 2 - 1;
      lowNoise += (white - lowNoise) * 0.012;
      var wash = white * 0.014 + lowNoise * 0.16;
      var spray =
        Math.exp(-Math.pow((normalized - 0.28) / 0.04, 2)) +
        Math.exp(-Math.pow((normalized - 0.68) / 0.055, 2));
      value += wash * (0.8 + spray * 2.8);
      value += Math.sin(time * Math.PI * 2 * 3740) * spray * 0.009;
      output[i] = clamp(value, -0.82, 0.82);
    }
    return buffer;
  };

  BiomeSampler.prototype.startExperience = async function (shouldPlay) {
    var ready = await this.ensureAudio();
    if (!ready) return;
    this.begun = true;
    beginButton.classList.add("is-hidden");
    window.setTimeout(function () {
      beginButton.style.display = "none";
    }, 650);
    if (shouldPlay) this.setPlaying(true);
    this.announce("The current is moving");
  };

  BiomeSampler.prototype.toggleTransport = async function () {
    if (!this.begun) {
      await this.startExperience(true);
      return;
    }
    if (!(await this.ensureAudio(true))) return;
    this.setPlaying(!this.playing);
  };

  BiomeSampler.prototype.setPlaying = function (value) {
    this.playing = Boolean(value);
    if (this.playing && this.recorder && this.recorder.preview) this.recorder.preview.pause();
    if (this.playing && !this.bed) this.startBed();
    if (this.playing) this.startFlow();
    if (this.playing) this.startSwell();
    if (!this.playing) { this.stopBed(); this.stopFlow(); this.stopSwell(); }
    transport.setAttribute("aria-pressed", String(this.playing));
    transport.setAttribute("aria-label", this.playing ? "Pause sampler" : "Play sampler");
    this.lastTimestamp = performance.now();
    this.announce(this.playing ? "Playing" : "Paused");
  };

  BiomeSampler.prototype.installSource = function (buffer, name, id) {
    this.stopBed();
    this.stopFlow();
    this.sourceBuffer = buffer;
    this.sourceLevel = ShoreEngine.sourceGain(buffer);
    this.sourceId = id;
    this.field = analyzeAudioBuffer(buffer);
    this.phase = 0.02;
    this.lastFrameIndex = -1;
    this.seed = Math.floor(hash(buffer.length, buffer.duration, 91) * 899) + 100;
    seedLabel.textContent = this.seedLocked ? "SEED " + this.seed : "DRIFT";
    this.rebuildLandscape();
    sampleName.textContent = name;
    sourceSelect.value = id;
    if (this.playing) { this.startBed(); this.startFlow(); }
  };

  BiomeSampler.prototype.loadPreset = async function (id, play) {
    if (this.loading) return false;
    this.loading = true;
    sourceSelect.disabled = true;
    beginButton.disabled = true;
    sourceStatus.textContent = "音を読み込み中…";
    try {
      if (!(await this.ensureAudio(true))) throw new Error("Sound could not start");
      var buffer;
      var name;
      if (id === "waves" || id === "shore") {
        var response = await fetch(new URL(id === "waves" ? "./samples/shore-flow.mp3" : "./samples/shore-waves.mp3", document.baseURI));
        if (!response.ok) throw new Error("Wave sample is unavailable");
        buffer = await this.audioContext.decodeAudioData(await response.arrayBuffer());
        name = id === "waves" ? "穏やかな波 / flow study" : "波打ち際 / field recording";
      } else if (id === "sand") {
        buffer = ShoreEngine.sandBuffer(this.audioContext);
        name = "砂浜を歩く / synthesized footsteps";
      } else {
        buffer = this.makeDemoBuffer();
        name = "shore study 01 / original synth";
      }
      this.installSource(buffer, name, id);
      sourceStatus.textContent = id === "sand" ? "合成の足音 · 実録音も load sound で使えます" : "横：再生位置 · 縦：音程と明るさ";
      if (play) await this.startExperience(true);
      return true;
    } catch (error) {
      console.error(error);
      sourceSelect.value = this.sourceId;
      sourceStatus.textContent = "読み込めませんでした。もう一度選ぶか、load sound を使ってください。";
      return false;
    } finally {
      this.loading = false;
      sourceSelect.disabled = false;
      beginButton.disabled = false;
    }
  };

  BiomeSampler.prototype.loadFile = async function (file) {
    if (!file || this.loading) return;
    this.loading = true;
    sourceSelect.disabled = true;
    sourceStatus.textContent = "音を読み込み中…";
    try {
      if (!(await this.ensureAudio(true))) throw new Error("Audio is not supported");
      var decoded = await this.audioContext.decodeAudioData(await file.arrayBuffer());
      this.installSource(decoded, file.name.replace(/\.[^.]+$/, ""), "local");
      sourceStatus.textContent = "ローカル音源 · 横：再生位置 · 縦：音程と明るさ";
      await this.startExperience(true);
    } catch (error) {
      console.error(error);
      sourceStatus.textContent = "読み込めませんでした。WAV / MP3 / M4A / AIFF を試してください。";
    } finally {
      this.loading = false;
      sourceSelect.disabled = false;
      fileInput.value = "";
    }
  };

  BiomeSampler.prototype.updateMix = function () {
    if (!this.audioContext || !this.grainBus) return;
    var now = this.audioContext.currentTime;
    this.grainBus.gain.setTargetAtTime(Math.sqrt(this.settings.texture), now, 0.12);
    if (this.roomSend) this.roomSend.gain.setTargetAtTime(this.settings.flow ? 0.38 : 0, now, 0.3);
    if (this.bed) this.bed.gain.gain.setTargetAtTime(this.sourceLevel * Math.sqrt(1 - this.settings.texture) * 0.9, now, this.settings.flow ? 0.18 : 0.035);
  };

  BiomeSampler.prototype.startBed = function () {
    if (!this.sourceBuffer || !this.audioContext || this.bed) return;
    var source = this.audioContext.createBufferSource();
    var filter = this.audioContext.createBiquadFilter();
    var gain = this.audioContext.createGain();
    source.buffer = this.sourceBuffer;
    source.loop = true;
    filter.type = "lowpass";
    filter.frequency.value = 12000;
    filter.Q.value = 0.7;
    gain.gain.value = 0;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    if (this.roomSend) gain.connect(this.roomSend);
    source.onended = function () { source.disconnect(); filter.disconnect(); gain.disconnect(); };
    this.bed = { source: source, filter: filter, gain: gain };
    source.start(this.audioContext.currentTime, this.phase * this.sourceBuffer.duration % this.sourceBuffer.duration);
    this.updateMix();
  };

  BiomeSampler.prototype.stopBed = function () {
    if (!this.bed) return;
    var bed = this.bed;
    this.bed = null;
    var now = this.audioContext.currentTime;
    bed.gain.gain.cancelScheduledValues(now);
    var fade = this.settings.flow ? 0.09 : 0.012;
    bed.gain.gain.setTargetAtTime(0, now, fade);
    bed.source.stop(now + fade * 8);
  };

  BiomeSampler.prototype.updateBed = function () {
    if (!this.bed) return;
    var now = this.audioContext.currentTime;
    var voice = this.settings.flow
      ? ShoreEngine.flowVoice(this.settings, now - (this.flowStartTime || 0), 0, this.pointer)
      : ShoreEngine.voice(this.settings, this.phase * this.field.frames, 0.5, this.seed, this.pointer);
    this.bed.filter.frequency.setTargetAtTime(this.settings.flow ? voice.cutoff * 1.7 : voice.cutoff, now, this.settings.flow ? 0.45 : 0.06);
    this.bed.source.playbackRate.setTargetAtTime(this.settings.flow ? 1 : voice.rate, now, 0.35);
  };

  BiomeSampler.prototype.updateSwell = function () {
    if (!this.audioContext || !this.waveGain || !this.waveFilter || this.audioContext.state !== "running") return;
    var now = this.audioContext.currentTime;
    var wave = ShoreEngine.waveSwell(this.settings.swell, now, this.audioContext.sampleRate);
    this.waveGain.gain.setTargetAtTime(wave.gain, now, 0.12);
    this.waveFilter.frequency.setTargetAtTime(wave.cutoff, now, 0.18);
  };

  BiomeSampler.prototype.startSwell = function () {
    if (!this.playing || !this.audioContext || !this.waveGain || this.swellTimer != null) return;
    var self = this;
    this.updateSwell();
    this.swellTimer = window.setInterval(function () { self.updateSwell(); }, 50);
  };

  BiomeSampler.prototype.stopSwell = function () {
    if (this.swellTimer != null) window.clearInterval(this.swellTimer);
    this.swellTimer = null;
  };

  BiomeSampler.prototype.phaseAtAudioTime = function (time) {
    if (this.pointer.active) return this.phase;
    var phase = this.audioPhaseAnchor + (time - this.audioTimeAnchor) * this.settings.speed;
    return ((phase % 1) + 1) % 1;
  };

  BiomeSampler.prototype.startFlow = function () {
    if (!this.settings.flow || !this.playing || !this.audioContext || !this.sourceBuffer || this.flowTimer != null) return;
    var self = this;
    this.flowStartTime = this.audioContext.currentTime;
    this.audioTimeAnchor = this.audioContext.currentTime;
    this.audioPhaseAnchor = this.phase;
    this.nextFlowTime = this.audioContext.currentTime + 0.02;
    this.flowTimer = window.setInterval(function () { self.pumpFlow(); }, 25);
    this.pumpFlow();
  };

  BiomeSampler.prototype.stopFlow = function () {
    if (this.flowTimer != null) window.clearInterval(this.flowTimer);
    this.flowTimer = null;
  };

  BiomeSampler.prototype.pumpFlow = function () {
    if (!this.playing || !this.settings.flow || this.loading || !this.sourceBuffer || this.audioContext.state !== "running") return;
    var now = this.audioContext.currentTime;
    // Drop missed events after a stall; do not burst them all into the present.
    if (this.nextFlowTime < now) this.nextFlowTime = now + 0.02;
    var limit = now + 0.15;
    for (var count = 0; this.nextFlowTime < limit && count < 4; count += 1) {
      var phase = this.phaseAtAudioTime(this.nextFlowTime);
      var frame = Math.floor(phase * (this.field.frames - 1));
      var peak = this.field.peaks[frame][0] || { bin: Math.floor(this.field.bins * 0.4), energy: 0.45 };
      var voice;
      for (var rank = 0; rank < 2; rank += 1) {
        voice = ShoreEngine.flowVoice(this.settings, this.nextFlowTime - this.flowStartTime, rank, this.pointer);
        voice.position = phase;
        this.scheduleGrain(frame, peak, rank, this.nextFlowTime, voice);
      }
      this.nextFlowTime += voice.hop;
    }
  };

  BiomeSampler.prototype.movePointer = function (event, firstMove) {
    var bounds = canvas.getBoundingClientRect();
    var nextX = clamp((event.clientX - bounds.left) / bounds.width, 0, 1);
    var nextY = clamp((event.clientY - bounds.top) / bounds.height, 0, 1);
    var deltaX = nextX - this.pointer.x;
    this.pointer.x = nextX;
    this.pointer.y = nextY;
    this.pointer.bend = clamp((nextY - 0.55) * 0.12 + deltaX * 0.9, -0.09, 0.09);
    this.phase = nextX;
    var frameIndex = Math.floor(nextX * (this.field.frames - 1));
    this.dragCounter += 1;
    var now = this.audioContext.currentTime;
    if (firstMove || now - this.lastGestureTime > 0.045) {
      this.triggerFrame(frameIndex, true);
      this.lastGestureTime = now;
    }
    var seekDistance = Math.abs(this.phase - (this.lastSeekPhase == null ? this.phase : this.lastSeekPhase));
    var seekInterval = this.settings.flow ? 0.3 : 0.09;
    if (this.playing && (firstMove || seekDistance > 0.035) && now - (this.lastSeekTime || -1) > seekInterval) {
      this.stopBed();
      this.startBed();
      this.lastSeekTime = now;
      this.lastSeekPhase = this.phase;
    }
  };

  BiomeSampler.prototype.triggerFrame = function (frameIndex, fromGesture) {
    var peaks = this.field.peaks[frameIndex] || [];
    var threshold = this.settings.threshold;
    var candidates = peaks.filter(function (peak) {
      return peak.energy >= threshold;
    });
    if (!candidates.length && peaks.length) candidates = [peaks[0]];
    candidates = candidates.slice(0, fromGesture ? 3 : 2);

    for (var i = 0; i < candidates.length; i += 1) {
      var peak = candidates[i];
      var chance = hash(frameIndex, peak.bin, this.seed + this.loopCount * 17);
      if (!fromGesture && chance > 0.32 + peak.energy * 0.52) continue;
      // No spectral ridge is needed for the full-band source layer.
      if (!this.settings.flow) this.scheduleGrain(frameIndex, peak, i);
      this.spawnEventLight(frameIndex, peak, i);
    }

    var leadingNote = candidates.length
      ? noteNameAt(this.field.frequencyAt(candidates[0].bin))
      : "—";
    partialReadout.textContent =
      leadingNote +
      " · " +
      String(candidates.length).padStart(2, "0") +
      (candidates.length === 1 ? " ridge" : " ridges");
  };

  BiomeSampler.prototype.scheduleGrain = function (frameIndex, peak, rank, when, flowVoice) {
    if (
      !this.audioContext ||
      !this.sourceBuffer ||
      this.audioContext.state !== "running" ||
      this.activeVoices >= (this.settings.flow ? 24 : 16)
    ) {
      return;
    }

    var now = when == null ? this.audioContext.currentTime : when;
    var voice = flowVoice || ShoreEngine.voice(this.settings, frameIndex, peak.bin / this.field.bins, this.seed, this.pointer);
    var grainSeconds = voice.seconds;
    var source = this.audioContext.createBufferSource();
    var filter = this.audioContext.createBiquadFilter();
    var gain = this.audioContext.createGain();
    var panner = this.audioContext.createStereoPanner
      ? this.audioContext.createStereoPanner()
      : null;
    var normalizedFrame = flowVoice ? voice.position : frameIndex / (this.field.frames - 1);
    var offset = clamp(
      (normalizedFrame + voice.scatter) * this.sourceBuffer.duration,
      0,
      Math.max(0, this.sourceBuffer.duration - grainSeconds * voice.rate - 0.01)
    );
    var attack = Math.min(0.025, grainSeconds * 0.24);
    if (flowVoice) offset = ((normalizedFrame + voice.scatter) * this.sourceBuffer.duration % this.sourceBuffer.duration + this.sourceBuffer.duration) % this.sourceBuffer.duration;
    var amplitude = flowVoice
      ? this.sourceLevel * (0.75 + peak.energy * 0.25) / Math.sqrt(2 * voice.seconds / voice.hop)
      : this.sourceLevel * (0.42 + peak.energy * 0.46) / Math.sqrt(rank + 1);

    source.buffer = this.sourceBuffer;
    source.loop = Boolean(flowVoice);
    source.playbackRate.value = voice.rate;
    filter.type = "lowpass";
    filter.frequency.value = Math.min(voice.cutoff, this.audioContext.sampleRate * 0.44);
    filter.Q.value = 0.7;
    if (flowVoice) {
      gain.gain.setValueCurveAtTime(ShoreEngine.hannEnvelope(amplitude), now, grainSeconds);
    } else {
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(amplitude, now + attack);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + grainSeconds);
    }

    source.connect(filter);
    filter.connect(gain);
    if (panner) {
      panner.pan.value = voice.pan;
      gain.connect(panner);
      panner.connect(this.grainBus);
    } else {
      gain.connect(this.grainBus);
    }

    this.activeVoices += 1;
    var self = this;
    source.onended = function () {
      self.activeVoices = Math.max(0, self.activeVoices - 1);
      try {
        source.disconnect();
        filter.disconnect();
        gain.disconnect();
        if (panner) panner.disconnect();
      } catch (error) {
        // Nodes may already be disconnected by the browser.
      }
    };
    source.start(now, offset);
    source.stop(now + grainSeconds + 0.03);
  };

  BiomeSampler.prototype.spawnEventLight = function (frameIndex, peak, rank) {
    var now = performance.now();
    var x = frameIndex / (this.field.frames - 1);
    var binNorm = peak.bin / (this.field.bins - 1);
    var count = 1 + Math.floor(peak.energy * 3) + (binNorm > 0.58 ? 2 : 0);

    for (var i = 0; i < count; i += 1) {
      var random = hash(frameIndex + i, peak.bin, this.seed + rank * 9);
      this.glints.push({
        born: now,
        life: 520 + random * 1080,
        x: x - 0.018 + random * 0.036,
        y: 0.07 + hash(i, peak.bin, this.seed + 33) * 0.17,
        velocity: 0.000018 + binNorm * 0.000045 + random * 0.000024,
        energy: peak.energy,
        size: 0.7 + random * 2.2,
        angle: (random - 0.5) * 0.32,
        warm: hash(frameIndex, i, this.seed + 71) > 0.34
      });
    }

    this.foam.push({
      born: now,
      life: 620 + peak.energy * 520,
      x: x,
      bin: binNorm,
      energy: peak.energy,
      drift: (hash(frameIndex, peak.bin, this.seed + 5) - 0.5) * 0.025,
      note: noteNameAt(this.field.frequencyAt(peak.bin)),
      label: rank === 0 && frameIndex % 7 === 0
    });

    if (this.glints.length > 220) this.glints.splice(0, this.glints.length - 220);
    if (this.foam.length > 100) this.foam.splice(0, this.foam.length - 100);
  };

  BiomeSampler.prototype.frame = function (timestamp) {
    var delta = clamp((timestamp - this.lastTimestamp) / 1000, 0, 0.05);
    this.lastTimestamp = timestamp;

    if (this.playing && !this.pointer.active && !this.loading) {
      this.previousPhase = this.phase;
      this.phase = this.settings.flow && this.audioContext
        ? this.phaseAtAudioTime(this.audioContext.currentTime)
        : this.phase + delta * this.settings.speed;
      if (this.phase >= 1 || (this.settings.flow && this.phase < this.previousPhase)) {
        this.phase %= 1;
        this.previousPhase = 0;
        this.loopCount += 1;
        if (!this.seedLocked) {
          this.seed = 100 + ((this.seed + 137) % 899);
          seedLabel.textContent = "DRIFT";
          this.rebuildLandscape();
        }
        this.lastFrameIndex = -1;
      }

      var frameIndex = Math.floor(this.phase * (this.field.frames - 1));
      if (frameIndex !== this.lastFrameIndex) {
        var start = this.lastFrameIndex < 0 ? frameIndex : this.lastFrameIndex + 1;
        for (var crossed = start; crossed <= frameIndex; crossed += 1) {
          this.triggerFrame(crossed, false);
        }
        this.lastFrameIndex = frameIndex;
      }
    }

    var displayTime = this.phase * (this.sourceBuffer ? this.sourceBuffer.duration : this.field.duration);
    timeReadout.textContent = formatTime(displayTime);
    this.updateBed();
    this.updateMeter(delta);
    this.draw(timestamp / 1000);
    requestAnimationFrame(this.boundFrame);
  };

  BiomeSampler.prototype.currentFrame = function () {
    return clamp(Math.floor(this.phase * (this.field.frames - 1)), 0, this.field.frames - 1);
  };

  BiomeSampler.prototype.waveXAt = function (screenY, time) {
    var relative = (screenY / this.height - this.waterline) / (this.fieldBottom - this.waterline);
    var bend = this.pointer.bend * (relative - 0.34) * 1.7;
    var natural = Math.sin(relative * 10.8 + time * 0.84 + this.seed * 0.01) * 0.007;
    return this.phase + bend + natural;
  };

  BiomeSampler.prototype.draw = function (time) {
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    this.drawBackground(time);
    this.drawWater(time);
    this.drawPitchField(time);
    this.drawContours(time);
    this.drawSand(time);
    this.drawWaveform(time);
    this.drawWave(time);
    this.drawEventLights(time);
    this.drawAtmosphere(time);
  };

  BiomeSampler.prototype.drawBackground = function (time) {
    var gradient = ctx.createLinearGradient(0, 0, 0, this.height);
    gradient.addColorStop(0, "#051416");
    gradient.addColorStop(this.waterline, "#0a1b1c");
    gradient.addColorStop(0.58, "#111c1b");
    gradient.addColorStop(1, "#151b18");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, this.width, this.height);

    var sunX = this.width * (0.62 + Math.sin(time * 0.017) * 0.08);
    var sun = ctx.createRadialGradient(sunX, 0, 0, sunX, 0, this.width * 0.52);
    sun.addColorStop(0, "rgba(222, 244, 214, 0.12)");
    sun.addColorStop(0.34, "rgba(124, 207, 187, 0.045)");
    sun.addColorStop(1, "rgba(5, 20, 22, 0)");
    ctx.fillStyle = sun;
    ctx.fillRect(0, 0, this.width, this.height * 0.48);
  };

  BiomeSampler.prototype.drawWater = function (time) {
    var waterHeight = this.height * this.waterline;
    var frame = this.currentFrame();
    var highEnergy = clamp(this.field.highEnergy[frame] * 2.4, 0, 1);

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, this.width, waterHeight);
    ctx.clip();

    for (var row = 0; row < 7; row += 1) {
      var y = waterHeight * (0.24 + row * 0.102);
      ctx.beginPath();
      for (var x = -12; x <= this.width + 12; x += 12) {
        var wave =
          Math.sin(x * 0.012 + time * (0.17 + row * 0.026) + row) * (1.2 + row * 0.15) +
          Math.sin(x * 0.027 - time * 0.11 + row * 0.7) * 0.7;
        if (x === -12) ctx.moveTo(x, y + wave);
        else ctx.lineTo(x, y + wave);
      }
      ctx.strokeStyle = "rgba(145, 218, 202, " + (0.025 + row * 0.006).toFixed(3) + ")";
      ctx.lineWidth = 0.75;
      ctx.stroke();
    }

    ctx.globalCompositeOperation = "lighter";
    for (var i = 0; i < this.surfaceFlecks.length; i += 1) {
      var fleck = this.surfaceFlecks[i];
      var xNorm = (fleck.x + time * fleck.speed) % 1;
      var pathBias = 1 - Math.abs(xNorm - 0.63) * 1.15;
      var flicker = Math.max(0, Math.sin(time * (2.7 + fleck.scale) + fleck.phase));
      flicker = Math.pow(flicker, 13);
      var brightness = flicker * (0.05 + highEnergy * 0.45) * clamp(pathBias, 0.12, 1);
      if (brightness < 0.018) continue;

      var px = xNorm * this.width;
      var py =
        waterHeight * (0.18 + fleck.y * 0.64) +
        Math.sin(xNorm * 18 + time * 0.5 + fleck.phase) * 2;
      var horizontal = (2.4 + fleck.scale * 4.8) * (1 + highEnergy * 0.8);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(fleck.slant * 0.08);
      ctx.fillStyle = "rgba(240, 252, 220, " + clamp(brightness, 0, 0.7).toFixed(3) + ")";
      ctx.beginPath();
      ctx.ellipse(0, 0, horizontal, 0.48 + fleck.scale * 0.16, 0, 0, Math.PI * 2);
      ctx.fill();
      if (brightness > 0.28 && fleck.scale > 1.1) {
        ctx.strokeStyle = "rgba(255, 249, 199, " + clamp(brightness * 0.82, 0, 0.72).toFixed(3) + ")";
        ctx.lineWidth = 0.6;
        ctx.beginPath();
        ctx.moveTo(-horizontal * 1.5, 0);
        ctx.lineTo(horizontal * 1.5, 0);
        ctx.moveTo(0, -3.5 * fleck.scale);
        ctx.lineTo(0, 3.5 * fleck.scale);
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.restore();

    ctx.beginPath();
    ctx.moveTo(0, waterHeight);
    for (var horizonX = 0; horizonX <= this.width; horizonX += 8) {
      var horizonY =
        waterHeight +
        Math.sin(horizonX * 0.011 + time * 0.38) * 1.4 +
        Math.sin(horizonX * 0.031 - time * 0.21) * 0.45;
      ctx.lineTo(horizonX, horizonY);
    }
    ctx.strokeStyle = "rgba(180, 230, 216, 0.20)";
    ctx.lineWidth = 0.8;
    ctx.stroke();
  };

  BiomeSampler.prototype.drawContours = function (time) {
    if (!this.contourPaths.length) return;
    var wavePosition = this.phase * this.width;
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    for (var i = 0; i < this.contourPaths.length; i += 1) {
      var contour = this.contourPaths[i];
      var opacity = 0.055 + contour.level * 0.12;
      ctx.strokeStyle =
        i === this.contourPaths.length - 1
          ? "rgba(201, 233, 126, " + (opacity * 0.9).toFixed(3) + ")"
          : "rgba(123, 217, 196, " + opacity.toFixed(3) + ")";
      ctx.lineWidth = i > 3 ? 0.85 : 0.58;
      ctx.stroke(contour.path);
    }

    var wash = ctx.createLinearGradient(wavePosition - 90, 0, wavePosition + 70, 0);
    wash.addColorStop(0, "rgba(130, 225, 205, 0)");
    wash.addColorStop(0.48, "rgba(130, 225, 205, 0.055)");
    wash.addColorStop(1, "rgba(130, 225, 205, 0)");
    ctx.fillStyle = wash;
    ctx.fillRect(wavePosition - 90, this.height * this.waterline, 160, this.height * 0.62);
    ctx.restore();
  };

  BiomeSampler.prototype.drawPitchField = function () {
    var minFrequency = this.field.frequencyAt(0);
    var maxFrequency = this.field.frequencyAt(this.field.bins - 1);
    var range = Math.log(maxFrequency / minFrequency);
    var top = this.height * this.waterline;
    var bottom = this.height * this.fieldBottom;
    ctx.save();
    ctx.font = '9px ui-monospace, "SFMono-Regular", Consolas, monospace';
    ctx.textBaseline = "middle";
    ctx.textAlign = "right";

    for (var midi = 24; midi <= 132; midi += 12) {
      var frequency = 440 * Math.pow(2, (midi - 69) / 12);
      if (frequency < minFrequency || frequency > maxFrequency) continue;
      var ratio = Math.log(frequency / minFrequency) / range;
      var y = bottom - ratio * (bottom - top);
      var octave = Math.floor(midi / 12) - 1;

      ctx.strokeStyle = "rgba(181, 221, 208, 0.055)";
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(this.width, y);
      ctx.stroke();

      ctx.fillStyle = "rgba(204, 231, 221, 0.30)";
      ctx.fillText("C" + octave, this.width - 18, y - 6);
      ctx.fillStyle = "rgba(193, 228, 216, 0.22)";
      ctx.fillRect(this.width - 12, y, 12, 0.7);
    }

    ctx.textAlign = "left";
    ctx.fillStyle = "rgba(199, 231, 221, 0.22)";
    ctx.fillText("HIGH", 18, top + 12);
    ctx.fillText("LOW", 18, bottom - 8);
    ctx.restore();
  };

  BiomeSampler.prototype.drawSand = function (time) {
    var waveWidth = 0.022 + this.settings.grainMs / 9000;
    var frame = this.currentFrame();
    var globalEnergy = clamp(this.field.frameEnergy[frame] * 2.8, 0, 1);
    ctx.save();

    for (var i = 0; i < this.particles.length; i += 1) {
      var particle = this.particles[i];
      var baseY = particle.y * this.height;
      var waveX = this.waveXAt(baseY, time);
      var distance = Math.abs(particle.x - waveX);
      distance = Math.min(distance, 1 - distance);
      var crest = Math.exp(-(distance * distance) / (2 * waveWidth * waveWidth));
      var behind = smoothstep(-0.11, 0.01, waveX - particle.x);
      var lift = crest * (2.5 + particle.energy * 8.5);
      var px =
        particle.x * this.width -
        crest * (4 + particle.size * 3) +
        Math.sin(time * 0.9 + particle.phase) * particle.energy * 0.25;
      var py = baseY - lift + Math.sin(particle.phase + time * 0.23) * 0.25 * globalEnergy;
      var alpha =
        0.11 +
        particle.energy * 0.26 +
        crest * 0.66 +
        behind * particle.energy * 0.04;
      var size = particle.size * (1 + crest * 0.9);

      if (crest > 0.46 && particle.warm > 0.61) {
        ctx.fillStyle = "rgba(248, 244, 199, " + clamp(alpha * 0.72, 0, 0.76).toFixed(3) + ")";
      } else {
        ctx.fillStyle = "rgba(169, 213, 199, " + clamp(alpha, 0, 0.74).toFixed(3) + ")";
      }
      ctx.fillRect(px, py, size, Math.max(0.55, size * 0.62));
    }

    ctx.restore();
  };

  BiomeSampler.prototype.drawWaveform = function (time) {
    var baseY = this.height * 0.595;
    var maxAmplitude = Math.min(54, this.height * 0.072);
    var upper = new Path2D();
    var lower = new Path2D();
    var area = new Path2D();

    for (var frame = 0; frame < this.field.frames; frame += 1) {
      var x = (frame / (this.field.frames - 1)) * this.width;
      var energy = this.field.frameEnergy[frame];
      var detail =
        Math.sin(frame * 1.73 + this.seed) * 0.10 +
        Math.sin(frame * 0.47 + time * 0.08) * 0.05;
      var amplitude = clamp(energy + detail, 0.03, 1) * maxAmplitude;
      var upperY = baseY - amplitude;
      var lowerY = baseY + amplitude * 0.54;

      if (frame === 0) {
        upper.moveTo(x, upperY);
        lower.moveTo(x, lowerY);
        area.moveTo(x, upperY);
      } else {
        upper.lineTo(x, upperY);
        lower.lineTo(x, lowerY);
        area.lineTo(x, upperY);
      }
    }

    for (frame = this.field.frames - 1; frame >= 0; frame -= 1) {
      var reverseX = (frame / (this.field.frames - 1)) * this.width;
      var reverseEnergy = this.field.frameEnergy[frame];
      var reverseDetail =
        Math.sin(frame * 1.73 + this.seed) * 0.10 +
        Math.sin(frame * 0.47 + time * 0.08) * 0.05;
      var reverseAmplitude = clamp(reverseEnergy + reverseDetail, 0.03, 1) * maxAmplitude;
      area.lineTo(reverseX, baseY + reverseAmplitude * 0.54);
    }
    area.closePath();

    ctx.save();
    var fill = ctx.createLinearGradient(0, baseY - maxAmplitude, 0, baseY + maxAmplitude);
    fill.addColorStop(0, "rgba(126, 225, 204, 0.075)");
    fill.addColorStop(0.52, "rgba(126, 225, 204, 0.018)");
    fill.addColorStop(1, "rgba(126, 225, 204, 0)");
    ctx.fillStyle = fill;
    ctx.fill(area);
    ctx.strokeStyle = "rgba(151, 234, 214, 0.34)";
    ctx.lineWidth = 0.85;
    ctx.stroke(upper);
    ctx.strokeStyle = "rgba(132, 213, 196, 0.11)";
    ctx.lineWidth = 0.55;
    ctx.stroke(lower);

    var playX = this.phase * this.width;
    var currentEnergy = this.field.frameEnergy[this.currentFrame()];
    var markerY = baseY - currentEnergy * maxAmplitude;
    ctx.globalCompositeOperation = "lighter";
    ctx.fillStyle = "rgba(238, 249, 210, 0.74)";
    ctx.beginPath();
    ctx.arc(playX, markerY, 1.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(210, 241, 223, 0.16)";
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(playX, markerY - 12);
    ctx.lineTo(playX, markerY + 12);
    ctx.stroke();
    ctx.restore();
  };

  BiomeSampler.prototype.drawWave = function (time) {
    var startY = this.height * (this.waterline + 0.014);
    var endY = this.height * this.fieldBottom;
    var offsets = [-8, -3, 0, 4.5, 10];
    var colors = [
      "rgba(93, 204, 186, 0.05)",
      "rgba(126, 227, 207, 0.13)",
      "rgba(197, 244, 224, 0.52)",
      "rgba(140, 222, 201, 0.16)",
      "rgba(107, 191, 178, 0.05)"
    ];

    ctx.save();
    ctx.lineCap = "round";
    ctx.globalCompositeOperation = "lighter";

    for (var layer = 0; layer < offsets.length; layer += 1) {
      ctx.beginPath();
      for (var y = startY; y <= endY; y += 6) {
        var normalized = (y - startY) / Math.max(1, endY - startY);
        var x =
          this.waveXAt(y, time) * this.width +
          offsets[layer] +
          Math.sin(normalized * 24 + time * 1.2 + layer) * (layer === 2 ? 0.9 : 1.8);
        if (y === startY) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = colors[layer];
      ctx.lineWidth = layer === 2 ? 1.15 : 0.72;
      ctx.stroke();
    }

    var crestX = this.waveXAt(startY, time) * this.width;
    var flare = ctx.createRadialGradient(crestX, startY, 0, crestX, startY, 46);
    flare.addColorStop(0, "rgba(232, 250, 220, 0.18)");
    flare.addColorStop(1, "rgba(232, 250, 220, 0)");
    ctx.fillStyle = flare;
    ctx.fillRect(crestX - 50, startY - 32, 100, 72);
    ctx.restore();
  };

  BiomeSampler.prototype.drawEventLights = function () {
    var now = performance.now();
    var liveGlints = [];
    var liveFoam = [];
    ctx.save();
    ctx.globalCompositeOperation = "lighter";

    for (var i = 0; i < this.glints.length; i += 1) {
      var glint = this.glints[i];
      var age = now - glint.born;
      if (age >= glint.life) continue;
      liveGlints.push(glint);
      var progress = age / glint.life;
      var envelope = Math.sin(progress * Math.PI);
      envelope = Math.pow(Math.max(0, envelope), 0.72);
      var px = ((glint.x + glint.velocity * age) % 1) * this.width;
      var py =
        glint.y * this.height +
        Math.sin(progress * 8 + glint.x * 13) * (1.2 + glint.size * 0.55);
      var width = (4 + glint.size * 7) * (0.65 + progress);
      var opacity = clamp(envelope * glint.energy * 0.92, 0, 0.9);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(glint.angle);
      ctx.fillStyle = glint.warm
        ? "rgba(255, 247, 194, " + opacity.toFixed(3) + ")"
        : "rgba(192, 252, 237, " + (opacity * 0.78).toFixed(3) + ")";
      ctx.beginPath();
      ctx.ellipse(0, 0, width, 0.58 + glint.size * 0.13, 0, 0, Math.PI * 2);
      ctx.fill();

      if (opacity > 0.36 && glint.size > 1.15) {
        ctx.strokeStyle = "rgba(255, 252, 220, " + (opacity * 0.82).toFixed(3) + ")";
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.moveTo(-width * 1.35, 0);
        ctx.lineTo(width * 1.35, 0);
        ctx.moveTo(0, -4 - glint.size * 3);
        ctx.lineTo(0, 4 + glint.size * 3);
        ctx.stroke();
      }
      ctx.restore();
    }

    for (i = 0; i < this.foam.length; i += 1) {
      var mote = this.foam[i];
      var moteAge = now - mote.born;
      if (moteAge >= mote.life) continue;
      liveFoam.push(mote);
      var moteProgress = moteAge / mote.life;
      var moteEnvelope = Math.sin(moteProgress * Math.PI);
      var y =
        this.fieldBottom * this.height -
        mote.bin * (this.fieldBottom - this.waterline) * this.height -
        moteProgress * 7;
      var x = (mote.x + mote.drift * moteProgress) * this.width;
      ctx.fillStyle = "rgba(213, 244, 228, " + (moteEnvelope * mote.energy * 0.58).toFixed(3) + ")";
      ctx.beginPath();
      ctx.arc(x, y, 0.7 + mote.energy * 1.45, 0, Math.PI * 2);
      ctx.fill();

      if (mote.label && moteProgress < 0.62) {
        ctx.font = '10px ui-monospace, "SFMono-Regular", Consolas, monospace';
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillStyle =
          "rgba(224, 241, 170, " +
          (moteEnvelope * mote.energy * 0.64).toFixed(3) +
          ")";
        ctx.fillText(mote.note, x + 7, y - 7);
      }
    }

    ctx.restore();
    this.glints = liveGlints;
    this.foam = liveFoam;
  };

  BiomeSampler.prototype.drawAtmosphere = function (time) {
    var waterY = this.height * this.waterline;
    var vignette = ctx.createRadialGradient(
      this.width * 0.52,
      this.height * 0.43,
      this.width * 0.1,
      this.width * 0.5,
      this.height * 0.48,
      Math.max(this.width, this.height) * 0.76
    );
    vignette.addColorStop(0, "rgba(3, 10, 10, 0)");
    vignette.addColorStop(0.7, "rgba(3, 10, 10, 0.08)");
    vignette.addColorStop(1, "rgba(1, 7, 8, 0.52)");
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, this.width, this.height);

    ctx.fillStyle = "rgba(199, 231, 221, 0.34)";
    ctx.font = '10px ui-monospace, "SFMono-Regular", Consolas, monospace';
    ctx.textBaseline = "middle";
    ctx.letterSpacing = "0.12em";
    ctx.fillText("WATER / LIGHT", this.width - 118, waterY - 13);
    ctx.fillText("SAND / SPECTRUM", this.width - 132, waterY + 17);

    if (!this.begun) {
      var idleX = this.width * (0.08 + ((time * 0.006) % 0.11));
      ctx.fillStyle = "rgba(247, 245, 207, 0.12)";
      ctx.fillRect(idleX, waterY * 0.47, 16, 0.8);
    }
  };

  new BiomeSampler();
})();
