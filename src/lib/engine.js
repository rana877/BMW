/**
 * A V8 engine note made in the browser: no recording, no download.
 *
 * One looped buffer holds the exhaust pulses of several engine cycles. Its playback
 * rate follows the revs, while the exhaust resonances after it stay where they are,
 * which is what makes it read as one engine speeding up instead of a tape speeding up.
 */
const IDLE = 720;
const REDLINE = 6200;
const BASE_RPM = 1500;
const CYCLES = 24;
// Which side of the exhaust each of the eight cylinders fires into (0 left, 1 right).
const BANKS = [0, 1, 0, 0, 1, 0, 1, 1];

function pulseLoop(ctx) {
  const rate = ctx.sampleRate;
  const gap = (15 / BASE_RPM) * rate; // samples between two firings
  const length = Math.round(gap * 8 * CYCLES);
  const buffer = ctx.createBuffer(2, length, rate);
  const out = [buffer.getChannelData(0), buffer.getChannelData(1)];
  const strength = BANKS.map(() => 0.82 + Math.random() * 0.36);
  const tail = Math.round(0.03 * rate);

  for (let n = 0; n < 8 * CYCLES; n++) {
    const cyl = n % 8;
    const at = Math.round((n + (Math.random() - 0.5) * 0.05) * gap);
    const amp = strength[cyl] * (0.92 + Math.random() * 0.16);
    let hiss = 0;
    for (let k = 0; k < tail; k++) {
      const t = k / rate;
      const attack = Math.min(1, t / 0.0006);
      hiss += ((Math.random() * 2 - 1) - hiss) * 0.35;
      const thump = Math.sin(2 * Math.PI * 95 * t) * Math.exp(-t / 0.0065);
      const bark = Math.sin(2 * Math.PI * 310 * t) * Math.exp(-t / 0.003) * 0.45;
      const v = amp * attack * (thump + bark + hiss * Math.exp(-t / 0.004) * 0.5);
      const i = (at + k + length) % length;
      out[BANKS[cyl]][i] += v;
      out[1 - BANKS[cyl]][i] += v * 0.55;
    }
  }
  return buffer;
}

function noiseLoop(ctx) {
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = buffer.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return buffer;
}

const node = (n, props) => {
  for (const [k, v] of Object.entries(props)) {
    if (n[k] instanceof AudioParam) n[k].value = v;
    else n[k] = v;
  }
  return n;
};

/** Builds the sound on any audio context and returns `set(rpm, load, volume, when)`. */
export function createEngine(ctx) {
  const pulses = node(ctx.createBufferSource(), { buffer: pulseLoop(ctx), loop: true });
  const drive = ctx.createGain();
  const curve = new Float32Array(1025);
  for (let i = 0; i < curve.length; i++) curve[i] = Math.tanh((i / 512 - 1) * 2.2);
  const shaper = node(ctx.createWaveShaper(), { curve, oversample: '2x' });
  const body = node(ctx.createBiquadFilter(), { type: 'peaking', frequency: 125, Q: 1.1, gain: 7 });
  const throat = node(ctx.createBiquadFilter(), { type: 'peaking', frequency: 430, Q: 1.4, gain: 5 });
  const tone = node(ctx.createBiquadFilter(), { type: 'lowpass', Q: 0.6, frequency: 700 });
  const rumble = node(ctx.createBiquadFilter(), { type: 'highpass', frequency: 32 });

  const air = node(ctx.createBufferSource(), { buffer: noiseLoop(ctx), loop: true });
  const airBand = node(ctx.createBiquadFilter(), { type: 'bandpass', frequency: 900, Q: 0.7 });
  const airGain = node(ctx.createGain(), { gain: 0 });

  const master = node(ctx.createGain(), { gain: 0 });
  const limiter = node(ctx.createDynamicsCompressor(), { threshold: -14, ratio: 8, attack: 0.004, release: 0.18 });

  pulses.connect(drive).connect(shaper).connect(body).connect(throat).connect(tone).connect(rumble).connect(master);
  air.connect(airBand).connect(airGain).connect(master);
  // the compressor adds gain of its own; this keeps full revs clear of clipping
  const output = node(ctx.createGain(), { gain: 0.5 });
  master.connect(limiter).connect(output).connect(ctx.destination);
  pulses.start();
  air.start();

  return function set(rpm, load, volume, when = ctx.currentTime) {
    const s = (rpm - IDLE) / (REDLINE - IDLE);
    const to = (param, v) => param.setTargetAtTime(v, when, 0.03);
    to(pulses.playbackRate, rpm / BASE_RPM);
    to(drive.gain, 0.5 + load * 0.7);
    to(tone.frequency, 650 + s * 2200 + load * 1800);
    to(airBand.frequency, 700 + s * 1500);
    to(airGain.gain, 0.012 + load * 0.05);
    to(master.gain, volume * (0.26 + s * 0.1 + load * 0.12));
  };
}

/** The engine a visitor starts and stops. Scrolling is the accelerator. */
export class EngineSound {
  /** @param {() => number} volumeAt  how loud the engine is at the current scroll position, 0-1 */
  constructor(volumeAt) {
    this.volumeAt = volumeAt;
    this.on = false;
    this.tick = this.tick.bind(this);
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) this.ctx.suspend();
      else if (this.on) this.ctx.resume();
    });
  }

  start() {
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.set = createEngine(this.ctx);
    }
    clearTimeout(this.sleep);
    this.ctx.resume();
    this.on = true;
    this.rpm = 250;
    this.load = 0;
    this.volume = 0;
    this.startedAt = this.last = performance.now();
    this.y = window.scrollY;
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(this.tick);
  }

  stop() {
    this.on = false;
    cancelAnimationFrame(this.raf);
    this.set(300, 0, 0);
    this.sleep = setTimeout(() => this.ctx.suspend(), 400);
  }

  tick(now) {
    if (!this.on) return;
    const dt = Math.min(0.1, Math.max(0.001, (now - this.last) / 1000));
    const speed = Math.abs(window.scrollY - this.y) / window.innerHeight / dt; // screens per second
    this.last = now;
    this.y = window.scrollY;

    // The first second is the engine catching: a quick flare that falls back to idle.
    const age = (now - this.startedAt) / 1000;
    const flare = age < 0.45 ? 0.45 : 0;
    const throttle = Math.max(flare, Math.min(1, speed / 2.4));

    const ease = (from, to, seconds) => from + (to - from) * (1 - Math.exp(-dt / seconds));
    const target = IDLE + throttle * (REDLINE - IDLE);
    this.rpm = ease(this.rpm, target, target > this.rpm ? 0.28 : 0.6);
    this.load = ease(this.load, throttle, throttle > this.load ? 0.08 : 0.25);
    this.volume = ease(this.volume, this.volumeAt(), 0.3);
    this.set(this.rpm * (1 + Math.sin(now / 190) * 0.006), this.load, this.volume);
    this.raf = requestAnimationFrame(this.tick);
  }
}
