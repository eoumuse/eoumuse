/* Capture branch only. Its output remains silent; monitoring uses the direct output. */
(function (root) {
  "use strict";
  function registerCapture() {
    class BiomeCapture extends AudioWorkletProcessor {
      constructor() {
        super();
        this.recording = false;
        this.total = 0;
        this.used = 0;
        this.buffer = new Uint8Array(4096 * 6);
        this.port.onmessage = ({ data }) => {
          if (data.type === "start" && !this.recording) {
            this.total = 0;
            this.used = 0;
            this.recording = true;
            this.port.postMessage({ type: "started" });
          } else if (data.type === "stop") {
            this.finish(false);
          }
        };
      }
      flush() {
        if (!this.used) return;
        const block = this.buffer.slice(0, this.used);
        this.port.postMessage({ type: "chunk", buffer: block.buffer, frames: this.total }, [block.buffer]);
        this.used = 0;
      }
      finish(limited) {
        if (!this.recording) return;
        this.recording = false;
        this.flush();
        this.port.postMessage({ type: "stopped", frames: this.total, limited });
      }
      process(inputs, outputs) {
        if (!this.recording) return true;
        const input = inputs[0] || [];
        const count = outputs[0][0].length;
        for (let i = 0; i < count; i += 1) {
          for (let channel = 0; channel < 2; channel += 1) {
            const samples = input[channel] || input[0];
            const raw = samples ? samples[i] : 0;
            const sample = Number.isFinite(raw) ? Math.max(-1, Math.min(1, raw)) : 0;
            const pcm = Math.max(-8388608, Math.min(8388607, Math.round(sample * 8388608)));
            this.buffer[this.used++] = pcm & 255;
            this.buffer[this.used++] = (pcm >> 8) & 255;
            this.buffer[this.used++] = (pcm >> 16) & 255;
          }
          this.total += 1;
          if (this.used === this.buffer.length) this.flush();
          if (this.total >= sampleRate * 300) {
            this.finish(true);
            break;
          }
        }
        return true;
      }
    }
    registerProcessor("biome-capture", BiomeCapture);
  }
  if (typeof registerProcessor === "function") {
    registerCapture();
  } else {
    // Load through the authenticated page, then give the worklet the same self-contained code.
    root.BiomeCaptureSource = "(" + registerCapture.toString() + ")();";
  }
})(globalThis);
