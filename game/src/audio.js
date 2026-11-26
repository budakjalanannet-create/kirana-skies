// Kirana Skies — all sound is synthesized with WebAudio; there are no audio
// files. Engine hum follows throttle, wind follows airspeed, and every event
// (ring, stall, touchdown, success) has its own little voice.

export class SoundFX {
  constructor() {
    this.ctx = null;
    this.started = false;
    this.stallOn = false;
    this.stallTimer = 0;
  }

  /** Must be called from a user gesture at least once. Safe to call again. */
  ensure() {
    if (this.started) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(ctx.destination);

    // Engine: two detuned saws through a lowpass, pitch tracks RPM.
    this.engineOsc = ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc2 = ctx.createOscillator();
    this.engineOsc2.type = 'square';
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 420;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineOsc.connect(this.engineFilter);
    this.engineOsc2.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.master);
    this.engineOsc.start();
    this.engineOsc2.start();

    // Wind: looped noise through a bandpass, gain tracks airspeed.
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    this.wind = ctx.createBufferSource();
    this.wind.buffer = buf;
    this.wind.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 700;
    this.windFilter.Q.value = 0.6;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    this.wind.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.master);
    this.wind.start();

    this.started = true;
  }

  /** Called every frame with the plane's state. */
  update(dt, throttle, speedMs, stalled) {
    if (!this.started) return;
    const t = this.ctx.currentTime;
    const rpm = 55 + throttle * 105;
    this.engineOsc.frequency.setTargetAtTime(rpm, t, 0.08);
    this.engineOsc2.frequency.setTargetAtTime(rpm * 0.5 + 1, t, 0.08);
    this.engineFilter.frequency.setTargetAtTime(300 + throttle * 700, t, 0.1);
    this.engineGain.gain.setTargetAtTime(0.05 + throttle * 0.10, t, 0.1);
    const windAmt = Math.min(0.22, Math.max(0, (speedMs - 12) / 90) * 0.22);
    this.windGain.gain.setTargetAtTime(windAmt, t, 0.15);
    this.windFilter.frequency.setTargetAtTime(500 + speedMs * 9, t, 0.2);

    // Stall warning: a patient double-beep while the wing is stalled.
    if (stalled) {
      this.stallTimer -= dt;
      if (this.stallTimer <= 0) {
        this.stallTimer = 0.42;
        this.beep(1180, 0.09, 0.05, 'square');
        setTimeout(() => this.started && this.beep(1180, 0.09, 0.05, 'square'), 130);
      }
    }
  }

  beep(freq, dur, vol, type = 'sine', when = 0, slideTo = 0) {
    if (!this.started) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(vol, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  ring() {
    this.beep(1318, 0.16, 0.12);
    this.beep(1760, 0.28, 0.12, 'sine', 0.07);
  }

  thud() {
    if (!this.started) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 160;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.5, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.28);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start();
    src.stop(ctx.currentTime + 0.3);
  }

  splash() {
    this.beep(300, 0.5, 0.15, 'sawtooth', 0, 60);
    this.thud();
  }

  success() {
    const notes = [523, 659, 784, 1046, 1318];
    notes.forEach((n, i) => this.beep(n, 0.34, 0.11, 'triangle', i * 0.11));
  }

  click() {
    this.beep(880, 0.05, 0.06, 'triangle');
  }
}
