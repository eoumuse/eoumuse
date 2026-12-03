const list = document.querySelector("#app-list");
const template = document.querySelector("#app-card");

function setState(card, running, label = running ? "起動済み" : "未起動") {
  card.classList.toggle("running", running);
  card.classList.remove("error");
  card.querySelector(".app-state b").textContent = label;
}

function render(apps) {
  document.querySelector("#device-count").textContent = String(apps.length).padStart(2, "0");
  list.replaceChildren();
  for (const app of apps) {
    const card = template.content.firstElementChild.cloneNode(true);
    const button = card.querySelector("button");
    card.dataset.appId = app.id;
    card.querySelector("h2").textContent = app.name;
    card.querySelector(".app-description").textContent = app.description;
    setState(card, app.running);

    button.addEventListener("click", async () => {
      const opened = window.open("about:blank", "_blank");
      button.disabled = true;
      button.querySelector("span").textContent = app.running ? "OPENING…" : "STARTING…";
      setState(card, false, "起動中");
      try {
        const response = await fetch(`/api/apps/${encodeURIComponent(app.id)}/start`, { method: "POST" });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "起動できませんでした");
        setState(card, true);
        app.running = true;
        if (opened) opened.location.href = result.url;
        else window.location.href = result.url;
      } catch (error) {
        opened?.close();
        card.classList.add("error");
        card.querySelector(".app-state b").textContent = error.message;
      } finally {
        button.disabled = false;
        button.querySelector("span").textContent = "START / OPEN";
      }
    });
    list.append(card);
  }
  list.setAttribute("aria-busy", "false");
}

async function refresh() {
  try {
    const response = await fetch("/api/apps");
    if (!response.ok) throw new Error("一覧を読めませんでした");
    render(await response.json());
  } catch (error) {
    list.innerHTML = `<p class="loading">${error.message}</p>`;
  }
}

refresh();

// Touch-controlled local chord instrument.
const orbit = document.querySelector(".field-orbit");
const orbitHint = orbit.querySelector(".orbit-hint");
let orbitAudio;
let orbitVoice;
let orbitPointer = null;
let orbitHeld = false;
let orbitGesture = 0;
const chordScale = [0, 2, 5, 7, 9, 12, 14, 17, 19, 21, 24];

function moveOrbit(x, y) {
  const rect = orbit.getBoundingClientRect();
  const horizontal = Math.max(0, Math.min(1, (x - rect.left) / rect.width));
  const vertical = Math.max(0, Math.min(1, (y - rect.top) / rect.height));
  orbit.style.setProperty("--touch-x", horizontal * 100 + "%");
  orbit.style.setProperty("--touch-y", vertical * 100 + "%");
  if (!orbitVoice) return;
  const now = orbitAudio.currentTime;
  const note = chordScale[Math.round(horizontal * (chordScale.length - 1))];
  const base = 130.8128 * 2 ** (note / 12);
  orbitVoice.oscillators.forEach((oscillator, index) => {
    oscillator.frequency.setTargetAtTime(base * [1, 1.5, 2][index], now, .045);
  });
  orbitVoice.upper.gain.setTargetAtTime(.025 + (1 - vertical) * .065, now, .06);
}

function stopOrbit() {
  orbitHeld = false;
  orbitPointer = null;
  orbitGesture++;
  orbit.classList.remove("sounding");
  orbitHint.textContent = "和音 · 触れる";
  if (!orbitVoice) return;
  const voice = orbitVoice;
  orbitVoice = null;
  const now = orbitAudio.currentTime;
  voice.gain.gain.setTargetAtTime(0, now, .18);
  voice.oscillators.forEach(oscillator => oscillator.stop(now + 1.2));
  voice.oscillators[0].onended = () => {
    voice.oscillators.forEach(oscillator => oscillator.disconnect());
    voice.upper.disconnect();
    voice.gain.disconnect();
  };
}

async function startOrbit(x, y) {
  orbitHeld = true;
  const gesture = ++orbitGesture;
  try {
    orbitAudio ??= new AudioContext();
    await orbitAudio.resume();
    if (!orbitHeld || gesture !== orbitGesture) return;
    const gain = orbitAudio.createGain();
    const upper = orbitAudio.createGain();
    gain.gain.value = 0;
    upper.gain.value = .06;
    gain.connect(orbitAudio.destination);
    upper.connect(gain);
    const oscillators = [0, 1, 2].map(index => {
      const oscillator = orbitAudio.createOscillator();
      oscillator.type = "sine";
      oscillator.connect(index === 0 ? gain : upper);
      oscillator.start();
      return oscillator;
    });
    orbitVoice = { gain, upper, oscillators };
    moveOrbit(x, y);
    gain.gain.setTargetAtTime(.14, orbitAudio.currentTime, .025);
    orbit.classList.add("sounding");
    orbitHint.textContent = "← 音程 → / ↑ 響き ↓";
  } catch {
    stopOrbit();
    orbitHint.textContent = "もう一度触ってください";
  }
}

orbit.addEventListener("pointerdown", event => {
  if (orbitHeld || event.button !== 0) return;
  event.preventDefault();
  orbit.focus({ preventScroll: true });
  orbitPointer = event.pointerId;
  orbit.setPointerCapture(event.pointerId);
  startOrbit(event.clientX, event.clientY);
});
orbit.addEventListener("pointermove", event => {
  if (event.pointerId === orbitPointer) moveOrbit(event.clientX, event.clientY);
});
for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
  orbit.addEventListener(type, event => {
    if (event.pointerId === orbitPointer) stopOrbit();
  });
}
orbit.addEventListener("keydown", event => {
  if (!["Space", "Enter"].includes(event.code)) return;
  event.preventDefault();
  if (event.repeat || orbitHeld) return;
  const rect = orbit.getBoundingClientRect();
  startOrbit(rect.left + rect.width / 2, rect.top + rect.height / 2);
});
orbit.addEventListener("keyup", event => {
  if (["Space", "Enter"].includes(event.code)) stopOrbit();
});
orbit.addEventListener("blur", stopOrbit);
window.addEventListener("blur", stopOrbit);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopOrbit();
});
