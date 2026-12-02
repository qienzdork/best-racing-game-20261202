// audio.js — every sound is synthesised with WebAudio: no audio files, no
// network. Engine hum follows speed, tyres hiss in a drift, lights beep,
// the finish plays a short jingle. Starts only after a user gesture.

const AudioEngine = (() => {
  'use strict';

  let ctx = null;
  let master = null;
  let engineOsc = null;
  let engineOsc2 = null;
  let engineFilter = null;
  let engineGain = null;
  let skidSrc = null;
  let skidGain = null;
  let skidFilter = null;
  let muted = false;
  let started = false;

  function ensure() {
    if (started) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.5;
      master.connect(ctx.destination);

      // Engine: a sawtooth plus a detuned square, through a lowpass.
      engineOsc = ctx.createOscillator();
      engineOsc.type = 'sawtooth';
      engineOsc2 = ctx.createOscillator();
      engineOsc2.type = 'square';
      engineFilter = ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 900;
      engineFilter.Q.value = 2;
      engineGain = ctx.createGain();
      engineGain.gain.value = 0;
      engineOsc.connect(engineFilter);
      engineOsc2.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(master);
      engineOsc.start();
      engineOsc2.start();

      // Skid: looped white noise through a bandpass.
      const len = ctx.sampleRate * 1;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      skidSrc = ctx.createBufferSource();
      skidSrc.buffer = buf;
      skidSrc.loop = true;
      skidFilter = ctx.createBiquadFilter();
      skidFilter.type = 'bandpass';
      skidFilter.frequency.value = 1100;
      skidFilter.Q.value = 0.8;
      skidGain = ctx.createGain();
      skidGain.gain.value = 0;
      skidSrc.connect(skidFilter);
      skidFilter.connect(skidGain);
      skidGain.connect(master);
      skidSrc.start();
      started = true;
      return true;
    } catch (e) {
      return false;
    }
  }

  function resume() {
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
  }

  // Called every frame while racing: speed 0..640, drift 0..1.
  function updateEngine(speed, drift, racing) {
    if (!started || !ctx) return;
    const t = ctx.currentTime;
    const ratio = Math.max(0, Math.min(1, speed / 640));
    const freq = 55 + ratio * 240 + Math.sin(t * 31) * 3;
    engineOsc.frequency.setTargetAtTime(freq, t, 0.05);
    engineOsc2.frequency.setTargetAtTime(freq * 1.494, t, 0.05);
    engineFilter.frequency.setTargetAtTime(500 + ratio * 2600, t, 0.08);
    engineGain.gain.setTargetAtTime(racing ? 0.05 + ratio * 0.075 : 0, t, 0.1);
    skidGain.gain.setTargetAtTime(drift > 0.08 ? Math.min(0.16, drift * 0.4) : 0, t, 0.06);
  }

  function beep(freq, dur, when, type) {
    if (!ensure()) return;
    resume();
    const t0 = ctx.currentTime + (when || 0);
    const osc = ctx.createOscillator();
    osc.type = type || 'sine';
    osc.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.22, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(g);
    g.connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  function countdownBeeps() {
    beep(440, 0.16, 0, 'square');
    beep(440, 0.16, 0.7, 'square');
    beep(440, 0.16, 1.4, 'square');
    beep(880, 0.45, 2.1, 'square');
  }

  function finishJingle() {
    const notes = [523, 659, 784, 1047];
    notes.forEach((f, i) => beep(f, 0.22, i * 0.13, 'triangle'));
  }

  function toggleMute() {
    muted = !muted;
    if (master && ctx) master.gain.setTargetAtTime(muted ? 0 : 0.5, ctx.currentTime, 0.02);
    return muted;
  }

  function isMuted() { return muted; }

  return { ensure, resume, updateEngine, countdownBeeps, finishJingle, toggleMute, isMuted };
})();
