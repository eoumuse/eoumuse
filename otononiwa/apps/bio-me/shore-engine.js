(function (root) {
  "use strict";
  var clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };

  var harmonicSteps = [-24, -19, -12, -7, 0, 7, 12, 19, 24];
  function nearestHarmonic(semitones) {
    return harmonicSteps.reduce(function (nearest, step) {
      return Math.abs(step - semitones) < Math.abs(nearest - semitones) ? step : nearest;
    }, 0);
  }

  function pitchRate(harmonic, free, atonality) {
    var amount = Number.isFinite(atonality) ? clamp(atonality, 0, 1) : 0;
    // Interpolate pitch distance in semitones, so the knob travels continuously in cents.
    return Math.pow(2, clamp(harmonic + (free - harmonic) * amount, -24, 24) / 12);
  }

  function sourceGain(buffer) {
    var sum = 0, count = 0;
    var stride = Math.max(1, Math.floor(buffer.length / 240000));
    for (var ch = 0; ch < buffer.numberOfChannels; ch += 1) {
      var data = buffer.getChannelData(ch);
      for (var i = 0; i < data.length; i += stride) {
        var value = Number.isFinite(data[i]) ? data[i] : 0;
        sum += value * value;
        count += 1;
      }
    }
    var rms = Math.sqrt(sum / Math.max(1, count));
    return rms < 0.00001 ? 1 : clamp(0.16 / rms, 0.25, 12);
  }

  function voice(settings, frame, bin, seed, pointer) {
    var motion = clamp(settings.motion, 0, 1);
    var gesture = pointer.active ? clamp((0.55 - pointer.y) * 2, -1, 1) : 0;
    var drift = Math.sin(frame * 0.091 + seed) * Math.cos(frame * 0.037 + bin * 5);
    var semitones = motion * (drift * 10 + gesture * 14);
    return {
      seconds: clamp(settings.grainMs / 1000 * (1 + drift * motion * 0.45), 0.022, 0.6),
      rate: pitchRate(nearestHarmonic(semitones), semitones, settings.atonality),
      cutoff: clamp(350 * Math.pow(42, clamp(0.48 + bin * 0.32 + motion * (gesture * 0.5 + drift * 0.28), 0, 1)), 350, 14700),
      pan: clamp((frame % 37 / 36 - 0.5) * motion * 1.6 + gesture * 0.2, -0.9, 0.9),
      scatter: drift * motion * 0.045
    };
  }

  function softClipCurve() {
    var curve = new Float32Array(8193);
    for (var i = 0; i < curve.length; i += 1) {
      var x = i * 2 / (curve.length - 1) - 1;
      // Unity near zero; smoothly approach a ceiling below digital full scale.
      curve[i] = 0.94 * Math.tanh(x / 0.94);
    }
    return curve;
  }

  function hannEnvelope(amplitude) {
    var values = new Float32Array(257);
    for (var i = 0; i < values.length; i += 1) {
      values[i] = amplitude * (0.5 - 0.5 * Math.cos(Math.PI * 2 * i / (values.length - 1)));
    }
    values[0] = values[values.length - 1] = 0;
    return values;
  }

  function flowVoice(settings, time, rank, pointer) {
    // Half-time phrasing: slower events and modulation, with source pitch intact.
    time *= 0.5;
    var motion = clamp(settings.motion, 0, 1);
    var gesture = pointer.active ? clamp((0.55 - pointer.y) * 2, -1, 1) : 0;
    var intervals = [-12, -7, 0, 7, 12];
    var root = intervals[clamp(Math.round(2 + gesture * motion * 2), 0, 4)];
    var harmony = rank === 0 || motion < 0.05 ? 0 : [7, 12, 7, 0][Math.floor(time / 12) % 4];
    var drift = Math.sin(time * 0.19 + rank * 1.7);
    var freePitch = gesture * 14 + (rank === 0
      ? Math.sin(time * 0.17) * 4.7 + Math.sin(time * 0.071 + 0.9) * 3.2
      : 3.6 + Math.sin(time * 0.113 + 1.7) * 8.1 + Math.sin(time * 0.037 + 2.3) * 5.3);
    var seconds = clamp(settings.grainMs / 1000, 0.32, 1.8);
    return {
      seconds: seconds,
      hop: seconds * 2 / (4 + (1 - settings.threshold) * 1.2),
      rate: pitchRate(root + harmony, freePitch, settings.atonality),
      cutoff: 1600 * Math.pow(3, 0.5 + motion * (gesture * 0.3 + drift * 0.18)),
      pan: Math.sin(time * 0.13 + rank * Math.PI) * motion * 0.55,
      scatter: drift * motion * 0.006
    };
  }

  function roomImpulse(context) {
    var buffer = context.createBuffer(2, Math.floor(context.sampleRate * 2.8), context.sampleRate);
    var state = 7107;
    for (var ch = 0; ch < 2; ch += 1) {
      var data = buffer.getChannelData(ch), low = 0;
      for (var i = 0; i < data.length; i += 1) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        low += (state / 2147483648 - 1 - low) * 0.22;
        var time = i / context.sampleRate;
        data[i] = low * Math.exp(-time / 0.65) * Math.min(1, time / 0.025);
      }
    }
    return buffer;
  }

  function waveSwell(amount, time, sampleRate) {
    var depth = Number.isFinite(amount) ? clamp(amount, 0, 1) : 0;
    var clock = Number.isFinite(time) ? Math.max(0, time) : 0;
    var nyquist = (Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 48000) / 2;
    // A shorter incoming wash and longer retreat; slow phase drift avoids a metronomic pulse.
    var phase = clock / 10.8 + Math.sin(clock * 0.21) * 0.025 + Math.sin(clock * 0.137) * 0.018 + 0.12;
    var cycle = phase - Math.floor(phase);
    var envelope = cycle < 0.38
      ? 0.5 - 0.5 * Math.cos(Math.PI * cycle / 0.38)
      : 0.5 + 0.5 * Math.cos(Math.PI * (cycle - 0.38) / 0.62);
    // The bright foam trails the crest rather than arriving as a new transient.
    var foam = Math.pow(0.5 + 0.5 * Math.cos((cycle - 0.46) * Math.PI * 2), 8);
    var shoreCutoff = Math.min(nyquist, 1400 + envelope * 8000 + foam * 2200);
    return {
      envelope: envelope,
      gain: 1 + depth * (0.28 + envelope * 0.82 - 1),
      cutoff: nyquist * Math.pow(shoreCutoff / nyquist, depth)
    };
  }

  function sandBuffer(context) {
    var rate = context.sampleRate, duration = 20;
    var buffer = context.createBuffer(2, rate * duration, rate);
    var state = 7171;
    function random() { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; }
    for (var step = 0, onset = 0.12; onset < duration - 0.6; step += 1) {
      var start = Math.floor(onset * rate);
      var length = Math.floor((0.25 + random() * 0.13) * rate);
      var strength = 0.65 + random() * 0.3;
      var low = 0, last = 0;
      for (var i = 0; i < length; i += 1) {
        var t = i / rate;
        var noise = random() * 2 - 1;
        low += (noise - low) * 0.12;
        var grit = (noise - last) * (0.4 + 0.6 * random());
        last = noise;
        var envelope = (1 - Math.exp(-t / 0.006)) * Math.exp(-t / 0.075);
        var scuff = Math.exp(-Math.pow((t - 0.14) / 0.055, 2)) * 0.17;
        var thud = Math.sin(t * Math.PI * 2 * (70 - t * 65)) * Math.exp(-t / 0.035) * 0.34;
        var sample = strength * ((low * 2 + grit * 0.4) * envelope + low * scuff + thud);
        for (var ch = 0; ch < 2; ch += 1) {
          var side = ch === step % 2 ? 1 : 0.72;
          buffer.getChannelData(ch)[start + i] += sample * side;
        }
      }
      onset += 0.52 + random() * 0.2;
    }
    return buffer;
  }

  var api = { sourceGain: sourceGain, voice: voice, softClipCurve: softClipCurve, sandBuffer: sandBuffer,
    flowVoice: flowVoice, hannEnvelope: hannEnvelope, roomImpulse: roomImpulse, waveSwell: waveSwell };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ShoreEngine = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
