/* Stereo signed 24-bit PCM WAV at the actual AudioContext sample rate. */
(function (root) {
  "use strict";
  function makeWav(chunks, frames, sampleRate) {
    sampleRate = sampleRate === undefined ? 48000 : sampleRate;
    if (!Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > 192000) {
      throw new Error("Recording sample rate cannot be written to WAV.");
    }
    var bytes = frames * 6;
    if (!Number.isSafeInteger(frames) || frames < 1 || bytes > 0xffffffff - 36) {
      throw new Error("Recording length cannot be written to WAV.");
    }
    if (chunks.reduce(function (sum, chunk) { return sum + chunk.byteLength; }, 0) !== bytes) {
      throw new Error("Recording data is incomplete.");
    }
    var header = new ArrayBuffer(44);
    var view = new DataView(header);
    function tag(at, value) {
      for (var i = 0; i < value.length; i += 1) view.setUint8(at + i, value.charCodeAt(i));
    }
    tag(0, "RIFF"); view.setUint32(4, 36 + bytes, true); tag(8, "WAVE");
    tag(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
    view.setUint16(22, 2, true); view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 6, true); view.setUint16(32, 6, true);
    view.setUint16(34, 24, true); tag(36, "data"); view.setUint32(40, bytes, true);
    return new Blob([header].concat(chunks), { type: "audio/wav" });
  }
  root.makeBiomeWav = makeWav;
})(globalThis);
