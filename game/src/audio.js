// All sound is synthesised: twin-engine hum from detuned saws through a
// low-pass, wind from filtered noise, and small chimes/thuds for events.
// Nothing starts until the first user gesture, per browser rules.

let ctx = null;
let engine = null;
let windGain = null;
let master = null;
let muted = false;

export function ensureAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.8;
  master.connect(ctx.destination);

  // Engine: two saws a few cents apart (the twin props beating) + sub sine.
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 420;
  const gain = ctx.createGain();
  gain.gain.value = 0;
  const oscA = ctx.createOscillator(); oscA.type = 'sawtooth';
  const oscB = ctx.createOscillator(); oscB.type = 'sawtooth';
  const sub = ctx.createOscillator(); sub.type = 'sine';
  oscA.connect(filter); oscB.connect(filter); sub.connect(filter);
  filter.connect(gain); gain.connect(master);
  oscA.start(); oscB.start(); sub.start();
  engine = { oscA, oscB, sub, filter, gain };

  // Wind: looping noise buffer through a band-pass.
  const len = ctx.sampleRate * 2;
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    last = last * 0.72 + white * 0.28;
    data[i] = last * 1.6;
  }
  const noise = ctx.createBufferSource();
  noise.buffer = buffer; noise.loop = true;
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass'; band.frequency.value = 640; band.Q.value = 0.6;
  windGain = ctx.createGain(); windGain.gain.value = 0;
  noise.connect(band); band.connect(windGain); windGain.connect(master);
  noise.start();
}

/** Per-frame engine/wind levels from throttle and airspeed. */
export function updateAudio(throttle, speedKt, running) {
  if (!ctx || !engine) return;
  const t = ctx.currentTime;
  const rpm = running ? 0.25 + throttle * 0.75 : 0;
  const base = 42 + rpm * 68;
  engine.oscA.frequency.setTargetAtTime(base, t, 0.08);
  engine.oscB.frequency.setTargetAtTime(base * 1.011 + 1.3, t, 0.08);
  engine.sub.frequency.setTargetAtTime(base / 2, t, 0.08);
  engine.filter.frequency.setTargetAtTime(300 + rpm * 900, t, 0.1);
  engine.gain.gain.setTargetAtTime(running ? 0.028 + throttle * 0.05 : 0, t, 0.12);
  windGain.gain.setTargetAtTime(running ? Math.min(0.09, speedKt / 1600) : 0, t, 0.2);
}

function tone(freq, dur, type = 'sine', vol = 0.12, slideTo = null, delay = 0) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(vol, t + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(gain); gain.connect(master);
  osc.start(t); osc.stop(t + dur + 0.05);
}

export const sfx = {
  gate(centre) {
    tone(centre ? 880 : 659, 0.32, 'sine', 0.14);
    tone(centre ? 1318 : 988, 0.42, 'sine', 0.11, null, 0.09);
  },
  drop() { tone(520, 0.5, 'sine', 0.07, 180); },
  delivered() { tone(587, 0.25, 'triangle', 0.13); tone(880, 0.4, 'triangle', 0.12, null, 0.12); },
  thud(hard) { tone(hard ? 64 : 88, 0.28, 'sine', hard ? 0.3 : 0.18, 38); },
  scrape() { tone(190, 0.18, 'sawtooth', 0.05, 120); },
  warn() { tone(1175, 0.12, 'square', 0.035); },
  click() { tone(740, 0.06, 'triangle', 0.08); },
  fanfare() {
    [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.5, 'triangle', 0.12, null, i * 0.13));
  },
  crash() { tone(120, 0.9, 'sawtooth', 0.22, 30); tone(58, 1.1, 'sine', 0.3, 26); },
};

export function toggleMute() {
  muted = !muted;
  if (master) master.gain.value = muted ? 0 : 0.8;
  return muted;
}
export const isMuted = () => muted;
