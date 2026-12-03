const canvas = document.getElementById("orbitCanvas");
const ctx = canvas.getContext("2d");
const app = document.getElementById("app");
const dropZone = document.getElementById("dropZone");
const fileInput = document.getElementById("fileInput");
const loadButton = document.getElementById("loadButton");
const replaceButton = document.getElementById("replaceButton");
const playButton = document.getElementById("playButton");
const recButton = document.getElementById("recButton");
const sampleName = document.getElementById("sampleName");
const stateLabel = document.getElementById("stateLabel");
const timeLabel = document.getElementById("timeLabel");
const hint = document.getElementById("hint");

const controls = {
  density: document.getElementById("density"),
  grainSize: document.getElementById("grainSize"),
  spray: document.getElementById("spray"),
  pitch: document.getElementById("pitch"),
  orbit: document.getElementById("orbit"),
  react: document.getElementById("react"),
};

const audio = {
  ctx: null,
  buffer: null,
  master: null,
  analyser: null,
  recorder: null,
  recorderSilence: null,
  data: null,
  timer: null,
  playing: false,
  recording: false,
  recorded: [],
  recordStart: 0,
  playhead: 0,
  lastTick: 0,
  lowEnergy: 0,
  rms: 0,
};

const field = {
  width: 1,
  height: 1,
  dpr: 1,
  t: 0,
  pulse: 0,
  mode: "orbit",
  stars: [],
  grains: [],
  trails: [],
  waveform: [],
};

function resize() {
  field.dpr = Math.min(window.devicePixelRatio || 1, 2);
  field.width = window.innerWidth;
  field.height = window.innerHeight;
  canvas.width = Math.floor(field.width * field.dpr);
  canvas.height = Math.floor(field.height * field.dpr);
  canvas.style.width = `${field.width}px`;
  canvas.style.height = `${field.height}px`;
  ctx.setTransform(field.dpr, 0, 0, field.dpr, 0, 0);
  seedStars();
  seedTrails();
}

function seedStars() {
  const count = Math.floor(Math.min(960, Math.max(420, field.width * field.height / 1500)));
  const old = field.stars;
  field.stars = Array.from({ length: count }, (_, i) => {
    const prev = old[i];
    return prev || {
      a: Math.random() * Math.PI * 2,
      r: Math.random(),
      z: Math.random(),
      size: 0.5 + Math.random() * 1.8,
      flicker: Math.random() * Math.PI * 2,
      lane: Math.random() > 0.5 ? 1 : 0,
    };
  });
}

function seedTrails() {
  const trailCount = Math.max(7, Math.floor(Math.min(field.width, field.height) / 86));
  field.trails = Array.from({ length: trailCount }, (_, trailIndex) => {
    const dots = [];
    let x = (Math.random() - 0.5) * 0.46;
    let y = (Math.random() - 0.5) * 0.42;
    let angle = Math.random() * Math.PI * 2;
    const length = 34 + Math.floor(Math.random() * 44);
    for (let i = 0; i < length; i += 1) {
      angle += (Math.random() - 0.5) * 0.42 + Math.sin(i * 0.22 + trailIndex) * 0.08;
      x += Math.cos(angle) * (0.006 + Math.random() * 0.009);
      y += Math.sin(angle) * (0.006 + Math.random() * 0.009);
      dots.push({
        x,
        y,
        size: 0.45 + Math.random() * 1.25,
        phase: Math.random() * Math.PI * 2,
      });
    }
    return dots;
  });
}

function starPoint(cx, cy, outer, inner, step) {
  const points = [];
  for (let i = 0; i < 10; i += 1) {
    const angle = -Math.PI / 2 + i * Math.PI / 5;
    const radius = i % 2 === 0 ? outer : inner;
    const warp = 1 + Math.sin(step * 0.9 + i * 1.7) * 0.022 + field.pulse * 0.08;
    points.push([cx + Math.cos(angle) * radius * warp, cy + Math.sin(angle) * radius * warp]);
  }
  return points;
}

function drawStarPath(cx, cy, outer, inner, step) {
  const points = starPoint(cx, cy, outer, inner, step);
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i += 1) ctx.lineTo(points[i][0], points[i][1]);
  ctx.closePath();
}

function drawRainbowStar(cx, cy, outer, inner) {
  const layers = [
    ["rgba(0, 72, 54, 0.46)", 1.58, 0.80, 122, 100],
    ["rgba(7, 138, 128, 0.46)", 1.48, 0.75, 108, 82],
    ["rgba(55, 201, 255, 0.52)", 1.39, 0.70, 98, 66],
    ["rgba(108, 116, 255, 0.48)", 1.31, 0.65, 88, 58],
    ["rgba(215, 176, 255, 0.58)", 1.24, 0.60, 82, 52],
    ["rgba(255, 219, 61, 0.90)", 1.17, 0.55, 66, 42],
    ["rgba(255, 119, 33, 0.94)", 1.11, 0.51, 58, 36],
    ["rgba(255, 54, 42, 0.58)", 1.06, 0.48, 48, 28],
    ["rgba(224, 248, 255, 0.54)", 1.00, 0.45, 48, 22],
    ["rgba(141, 234, 255, 0.34)", 0.94, 0.42, 42, 16],
  ];

  ctx.save();
  ctx.globalCompositeOperation = "source-over";
  layers.forEach(([color, outScale, inScale, blur, width], index) => {
    ctx.save();
    ctx.shadowColor = color;
    ctx.shadowBlur = blur + field.pulse * 36;
    drawStarPath(cx, cy, outer * outScale, inner * inScale, field.t + index);
    ctx.strokeStyle = color;
    ctx.lineWidth = width + field.pulse * 24;
    ctx.lineJoin = "round";
    ctx.stroke();
    ctx.restore();
  });
  drawHeatBand(cx, cy, outer, inner);
  drawRainbowDust(cx, cy, outer, inner);
  ctx.restore();
}

function drawHeatBand(cx, cy, outer, inner) {
  const heat = [
    ["rgba(255, 77, 29, 0.62)", 1.20, 0.58, 58, 42],
    ["rgba(255, 221, 61, 0.72)", 1.15, 0.54, 42, 32],
    ["rgba(255, 138, 45, 0.58)", 1.10, 0.50, 36, 24],
  ];
  ctx.save();
  ctx.globalCompositeOperation = "source-over";
  heat.forEach(([color, outScale, inScale, blur, width], index) => {
    drawStarPath(cx, cy, outer * outScale, inner * inScale, field.t + index * 0.6);
    ctx.strokeStyle = color;
    ctx.lineWidth = width + field.pulse * 20;
    ctx.lineJoin = "round";
    ctx.shadowColor = color;
    ctx.shadowBlur = blur + field.pulse * 26;
    ctx.stroke();
  });
  ctx.restore();
}

function drawRainbowDust(cx, cy, outer, inner) {
  const dustCount = Math.floor(outer * 1.15);
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < dustCount; i += 1) {
    const angle = (i / dustCount) * Math.PI * 10 - Math.PI / 2;
    const point = i % 2 === 0 ? outer : inner;
    const band = 0.78 + ((i * 17) % 29) / 120;
    const jitter = Math.sin(field.t * 0.7 + i * 12.989) * 8 + Math.cos(i * 78.233) * 18;
    const x = cx + Math.cos(angle) * point * band + Math.cos(i) * jitter;
    const y = cy + Math.sin(angle) * point * band + Math.sin(i * 0.7) * jitter;
    const warm = i % 5 < 2;
    ctx.fillStyle = warm ? "rgba(255, 213, 104, 0.24)" : "rgba(198, 244, 255, 0.20)";
    ctx.beginPath();
    ctx.arc(x, y, 0.35 + (i % 7) * 0.16, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawBlackStar(cx, cy, outer, inner) {
  ctx.save();
  drawStarPath(cx, cy, outer * 0.84, inner * 0.46, field.t);
  const gradient = ctx.createRadialGradient(cx, cy, 1, cx, cy, outer * 0.95);
  gradient.addColorStop(0, "rgba(0, 0, 0, 1)");
  gradient.addColorStop(0.54, "rgba(0, 0, 0, 1)");
  gradient.addColorStop(0.78, "rgba(0, 2, 2, 0.98)");
  gradient.addColorStop(1, "rgba(0, 31, 21, 0.72)");
  ctx.fillStyle = gradient;
  ctx.shadowColor = "rgba(0, 0, 0, 0.9)";
  ctx.shadowBlur = 52;
  ctx.fill();

  const rim = [
    ["rgba(0, 74, 50, 0.68)", 40, 36],
    ["rgba(218, 188, 255, 0.38)", 24, 28],
    ["rgba(136, 241, 255, 0.28)", 14, 24],
    ["rgba(255, 179, 66, 0.18)", 7, 18],
  ];
  ctx.globalCompositeOperation = "screen";
  rim.forEach(([color, width, blur], index) => {
    drawStarPath(cx, cy, outer * (0.84 - index * 0.012), inner * (0.46 - index * 0.008), field.t + index * 0.3);
    ctx.strokeStyle = color;
    ctx.lineWidth = width + field.pulse * 18;
    ctx.lineJoin = "round";
    ctx.shadowColor = color;
    ctx.shadowBlur = blur + field.pulse * 24;
    ctx.stroke();
  });

  ctx.globalCompositeOperation = "source-over";
  drawStarPath(cx, cy, outer * 0.75, inner * 0.40, field.t);
  ctx.fillStyle = "rgba(0, 0, 0, 0.92)";
  ctx.shadowBlur = 0;
  ctx.fill();
  ctx.restore();
}

function drawStars(cx, cy, outer, inner) {
  ctx.save();
  drawStarPath(cx, cy, outer * 0.75, inner * 0.40, field.t);
  ctx.clip();
  ctx.globalCompositeOperation = "lighter";
  const orbit = Number(controls.orbit.value) / 100;
  const react = Number(controls.react.value) / 100;
  const wobble = 1 + field.pulse * react * 0.35;

  field.trails.forEach((trail, trailIndex) => {
    trail.forEach((dot, dotIndex) => {
      const drift = Math.sin(field.t * 0.7 + dot.phase) * 0.012 * react;
      const twist = field.t * (0.008 + orbit * 0.012) * (trailIndex % 2 ? -1 : 1);
      const xNorm = dot.x * Math.cos(twist) - dot.y * Math.sin(twist);
      const yNorm = dot.x * Math.sin(twist) + dot.y * Math.cos(twist);
      const x = cx + (xNorm + drift) * outer * wobble;
      const y = cy + (yNorm - drift * 0.5) * outer * wobble;
      const alpha = 0.35 + Math.sin(field.t * 1.5 + dot.phase + dotIndex * 0.1) * 0.18 + field.pulse * 0.7;
      ctx.fillStyle = `rgba(247, 255, 255, ${Math.min(0.96, alpha)})`;
      ctx.beginPath();
      ctx.arc(x, y, dot.size * (1 + field.pulse * 1.4), 0, Math.PI * 2);
      ctx.fill();
    });
  });

  field.stars.forEach((star, index) => {
    const laneCurl = star.lane ? Math.sin(field.t * 0.42 + star.r * 9) * 0.33 : 0;
    const spin = field.t * (0.05 + orbit * 0.16) * (star.lane ? 1 : -0.5);
    const a = star.a + spin + laneCurl;
    const radial = Math.pow(star.r, 0.78) * outer * 0.43 * wobble;
    const drift = Math.sin(field.t * 0.8 + index * 0.13) * outer * 0.018 * react;
    const x = cx + Math.cos(a) * (radial + drift);
    const y = cy + Math.sin(a) * (radial * 0.86 + drift) + Math.sin(a * 2 + field.t) * 10 * orbit;
    const glow = 0.35 + Math.sin(field.t * 2 + star.flicker) * 0.18 + field.pulse * react;
    const size = star.size * (0.45 + star.z * 0.72 + field.pulse * 1.5);
    ctx.fillStyle = `rgba(245, 255, 255, ${Math.min(0.95, glow)})`;
    ctx.beginPath();
    ctx.arc(x, y, size, 0, Math.PI * 2);
    ctx.fill();
  });

  field.grains.forEach((grain) => {
    const life = 1 - grain.age / grain.ttl;
    ctx.strokeStyle = `rgba(${grain.hue}, ${220 + life * 35}, 255, ${life * 0.75})`;
    ctx.lineWidth = Math.max(0.8, grain.size * life);
    ctx.beginPath();
    ctx.arc(grain.x, grain.y, grain.radius * (1.1 - life * 0.4), grain.a, grain.a + life * 1.6);
    ctx.stroke();
  });
  ctx.restore();
}

function drawWaveform(cx, cy, outer) {
  if (!field.waveform.length) return;
  ctx.save();
  drawStarPath(cx, cy, outer * 0.78, outer * 0.34, field.t);
  ctx.clip();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  const span = outer * 1.05;
  field.waveform.forEach((v, i) => {
    const x = cx - span / 2 + (i / (field.waveform.length - 1)) * span;
    const y = cy + v * outer * 0.22;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  const progressX = cx - span / 2 + audio.playhead * span;
  ctx.strokeStyle = "rgba(255, 189, 67, 0.72)";
  ctx.beginPath();
  ctx.moveTo(progressX, cy - outer * 0.28);
  ctx.lineTo(progressX, cy + outer * 0.28);
  ctx.stroke();
  ctx.restore();
}

function render(now = 0) {
  field.t = now * 0.001;
  field.pulse += ((audio.rms || 0) - field.pulse) * 0.045;

  const w = field.width;
  const h = field.height;
  const cx = w / 2;
  const cy = h / 2 + Math.sin(field.t * 0.4) * 10;
  const outer = Math.min(w * 0.58, h * 0.84) * 1.25;
  const inner = outer * 0.46;

  ctx.clearRect(0, 0, w, h);
  const bg = ctx.createRadialGradient(cx, cy, 5, cx, cy, Math.max(w, h) * 0.72);
  bg.addColorStop(0, "rgba(0, 0, 0, 1)");
  bg.addColorStop(0.52, "rgba(3, 5, 7, 1)");
  bg.addColorStop(0.82, "rgba(11, 9, 21, 1)");
  bg.addColorStop(1, "rgba(0, 0, 0, 1)");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  drawRainbowStar(cx, cy, outer, inner);
  drawBlackStar(cx, cy, outer, inner);
  drawWaveform(cx, cy, outer);
  drawStars(cx, cy, outer, inner);
  tickVisualGrains(cx, cy, outer);

  requestAnimationFrame(render);
}

function tickVisualGrains(cx, cy, outer) {
  const dt = 1 / 60;
  field.grains = field.grains.filter((grain) => {
    grain.age += dt;
    grain.x += grain.vx;
    grain.y += grain.vy;
    grain.radius += grain.grow;
    return grain.age < grain.ttl;
  });

  if (audio.playing && Math.random() < 0.42 + audio.rms * 0.9) {
    const angle = audio.playhead * Math.PI * 2 + field.t * 0.6;
    const spread = Number(controls.spray.value) / 100;
    const radius = outer * (0.08 + spread * 0.38 + Math.random() * 0.14);
    field.grains.push({
      x: cx + Math.cos(angle) * radius,
      y: cy + Math.sin(angle) * radius * 0.8,
      vx: Math.cos(angle + Math.PI / 2) * (0.2 + spread * 1.3),
      vy: Math.sin(angle + Math.PI / 2) * (0.2 + spread * 1.0),
      radius: 4 + Math.random() * 28,
      grow: 0.22 + Math.random() * 0.7,
      a: angle,
      ttl: 0.6 + Math.random() * 1.5,
      age: 0,
      size: 0.8 + Math.random() * 2.2,
      hue: 150 + Math.floor(Math.random() * 105),
    });
  }
}

async function ensureAudio() {
  if (audio.ctx) return;
  try {
    audio.ctx = new AudioContext({ sampleRate: 48000 });
  } catch (error) {
    audio.ctx = new AudioContext();
  }
  audio.master = audio.ctx.createGain();
  audio.master.gain.value = 0.82;
  audio.analyser = audio.ctx.createAnalyser();
  audio.analyser.fftSize = 1024;
  audio.data = new Uint8Array(audio.analyser.frequencyBinCount);
  audio.recorder = audio.ctx.createScriptProcessor(4096, 2, 2);
  audio.recorder.onaudioprocess = recordProcess;
  audio.recorderSilence = audio.ctx.createGain();
  audio.recorderSilence.gain.value = 0;
  audio.master.connect(audio.analyser);
  audio.master.connect(audio.recorder);
  audio.recorder.connect(audio.recorderSilence);
  audio.recorderSilence.connect(audio.ctx.destination);
  audio.analyser.connect(audio.ctx.destination);
}

async function loadFile(file) {
  await ensureAudio();
  const bytes = await file.arrayBuffer();
  audio.buffer = await audio.ctx.decodeAudioData(bytes.slice(0));
  audio.playhead = 0;
  replaceButton.disabled = false;
  playButton.disabled = false;
  recButton.disabled = false;
  sampleName.textContent = file.name;
  stateLabel.textContent = "loaded";
  hint.textContent = `48k engine ready: ${Math.round(audio.ctx.sampleRate / 1000)}kHz`;
  dropZone.classList.add("loaded");
  dropZone.classList.remove("playing");
  buildWaveform(audio.buffer);
}

function buildWaveform(buffer) {
  const channel = buffer.getChannelData(0);
  const bins = 180;
  field.waveform = Array.from({ length: bins }, (_, i) => {
    const start = Math.floor((i / bins) * channel.length);
    const end = Math.floor(((i + 1) / bins) * channel.length);
    let peak = 0;
    for (let j = start; j < end; j += 64) peak += Math.abs(channel[j] || 0);
    return (peak / Math.max(1, (end - start) / 64)) * 2 - 0.4;
  });
}

function start() {
  if (!audio.buffer || audio.playing) return;
  audio.ctx.resume();
  audio.playing = true;
  playButton.textContent = "STOP";
  stateLabel.textContent = "orbiting";
  dropZone.classList.add("playing");
  audio.lastTick = audio.ctx.currentTime;
  audio.timer = window.setInterval(scheduleGrains, 24);
}

function stop() {
  audio.playing = false;
  playButton.textContent = "PLAY";
  stateLabel.textContent = audio.recording ? "recording" : audio.buffer ? "loaded" : "waiting";
  dropZone.classList.remove("playing");
  window.clearInterval(audio.timer);
}

function startRecording() {
  if (!audio.ctx || audio.recording) return;
  audio.recorded = [];
  audio.recordStart = audio.ctx.currentTime;
  audio.recording = true;
  recButton.textContent = "STOP REC";
  recButton.classList.add("recording");
  stateLabel.textContent = "recording";
  hint.textContent = `recording WAV at ${audio.ctx.sampleRate}Hz`;
}

function stopRecording() {
  if (!audio.recording) return;
  audio.recording = false;
  recButton.textContent = "REC";
  recButton.classList.remove("recording");
  stateLabel.textContent = audio.playing ? "orbiting" : "loaded";
  const wav = encodeWav(audio.recorded, audio.ctx.sampleRate);
  audio.recorded = [];
  const url = URL.createObjectURL(wav);
  const link = document.createElement("a");
  const khz = Math.round(audio.ctx.sampleRate / 1000);
  link.href = url;
  link.download = `granular-orbit-${new Date().toISOString().replace(/[:.]/g, "-")}-${khz}k.wav`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  hint.textContent = `${audio.ctx.sampleRate}Hz WAV exported`;
}

function recordProcess(event) {
  if (!audio.recording) return;
  const input = event.inputBuffer;
  audio.recorded.push([
    new Float32Array(input.getChannelData(0)),
    new Float32Array(input.numberOfChannels > 1 ? input.getChannelData(1) : input.getChannelData(0)),
  ]);
}

function encodeWav(blocks, sampleRate) {
  const frames = blocks.reduce((total, block) => total + block[0].length, 0);
  const bytesPerSample = 2;
  const channels = 2;
  const buffer = new ArrayBuffer(44 + frames * channels * bytesPerSample);
  const view = new DataView(buffer);
  writeString(view, 0, "RIFF");
  view.setUint32(4, 36 + frames * channels * bytesPerSample, true);
  writeString(view, 8, "WAVE");
  writeString(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * bytesPerSample, true);
  view.setUint16(32, channels * bytesPerSample, true);
  view.setUint16(34, bytesPerSample * 8, true);
  writeString(view, 36, "data");
  view.setUint32(40, frames * channels * bytesPerSample, true);

  let offset = 44;
  blocks.forEach(([left, right]) => {
    for (let i = 0; i < left.length; i += 1) {
      view.setInt16(offset, floatToInt16(left[i]), true);
      offset += 2;
      view.setInt16(offset, floatToInt16(right[i]), true);
      offset += 2;
    }
  });

  return new Blob([view], { type: "audio/wav" });
}

function writeString(view, offset, value) {
  for (let i = 0; i < value.length; i += 1) view.setUint8(offset + i, value.charCodeAt(i));
}

function floatToInt16(value) {
  const clipped = Math.max(-1, Math.min(1, value));
  return clipped < 0 ? clipped * 0x8000 : clipped * 0x7fff;
}

function scheduleGrains() {
  if (!audio.playing || !audio.buffer) return;
  const now = audio.ctx.currentTime;
  const elapsed = Math.max(0, now - audio.lastTick);
  audio.lastTick = now;

  const density = Number(controls.density.value);
  const grainMs = Number(controls.grainSize.value);
  const spray = Number(controls.spray.value) / 100;
  const pitch = 2 ** (Number(controls.pitch.value) / 1200);
  const orbit = Number(controls.orbit.value) / 100;
  const grainsPerTick = Math.max(1, Math.round(density / 18));
  const loopSpeed = 0.035 + orbit * 0.16;
  audio.playhead = (audio.playhead + elapsed * loopSpeed) % 1;

  for (let i = 0; i < grainsPerTick; i += 1) {
    const jitter = (Math.random() - 0.5) * spray * 0.18;
    const modeOffset = field.mode === "rain" ? Math.random() * 0.42 : field.mode === "drift" ? Math.sin(now * 0.13) * 0.2 : 0;
    const position = wrap01(audio.playhead + jitter + modeOffset);
    const duration = (grainMs / 1000) * (0.55 + Math.random() * 0.9);
    const when = now + i * 0.012;
    playGrain(position, duration, pitch * (0.985 + Math.random() * 0.03), when);
  }

  if (audio.analyser) {
    audio.analyser.getByteFrequencyData(audio.data);
    let sum = 0;
    let low = 0;
    for (let i = 0; i < audio.data.length; i += 1) {
      const v = audio.data[i] / 255;
      sum += v * v;
      if (i < 24) low += v;
    }
    audio.rms = Math.sqrt(sum / audio.data.length);
    audio.lowEnergy = low / 24;
  }

  timeLabel.textContent = formatTime(audio.playhead * audio.buffer.duration);
}

function playGrain(position, duration, rate, when) {
  const source = audio.ctx.createBufferSource();
  const amp = audio.ctx.createGain();
  const pan = audio.ctx.createStereoPanner();
  source.buffer = audio.buffer;
  source.playbackRate.value = rate;

  const start = Math.min(audio.buffer.duration - 0.02, Math.max(0, position * audio.buffer.duration));
  const fade = Math.min(duration * 0.42, 0.045);
  amp.gain.setValueAtTime(0.0001, when);
  amp.gain.exponentialRampToValueAtTime(0.12, when + fade);
  amp.gain.setValueAtTime(0.12, when + Math.max(fade, duration - fade));
  amp.gain.exponentialRampToValueAtTime(0.0001, when + duration);
  pan.pan.value = Math.sin(position * Math.PI * 2 + field.t) * 0.74;

  source.connect(amp);
  amp.connect(pan);
  pan.connect(audio.master);
  source.start(when, start, duration + 0.03);
  source.stop(when + duration + 0.06);
}

function wrap01(value) {
  return ((value % 1) + 1) % 1;
}

function formatTime(seconds) {
  const mins = Math.floor(seconds / 60).toString().padStart(2, "0");
  const secs = Math.floor(seconds % 60).toString().padStart(2, "0");
  return `${mins}:${secs}`;
}

function chooseSample() {
  fileInput.value = "";
  fileInput.click();
}

loadButton.addEventListener("click", chooseSample);
replaceButton.addEventListener("click", chooseSample);
fileInput.addEventListener("change", (event) => {
  const file = event.target.files && event.target.files[0];
  if (file) loadFile(file);
});

playButton.addEventListener("click", () => {
  if (audio.playing) stop();
  else start();
});

recButton.addEventListener("click", () => {
  if (audio.recording) stopRecording();
  else startRecording();
});

document.querySelectorAll(".mode").forEach((button) => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".mode").forEach((item) => item.classList.remove("active"));
    button.classList.add("active");
    field.mode = button.dataset.mode;
  });
});

["dragenter", "dragover"].forEach((type) => {
  window.addEventListener(type, (event) => {
    event.preventDefault();
    dropZone.classList.add("hot");
    dropZone.classList.remove("playing");
  });
});

["dragleave", "drop"].forEach((type) => {
  window.addEventListener(type, (event) => {
    event.preventDefault();
    if (type === "drop") {
      const file = event.dataTransfer.files && event.dataTransfer.files[0];
      if (file) loadFile(file);
      else if (audio.playing) dropZone.classList.add("playing");
    }
    dropZone.classList.remove("hot");
    if (type === "dragleave" && audio.playing) dropZone.classList.add("playing");
  });
});

window.addEventListener("resize", resize);
resize();
requestAnimationFrame(render);
