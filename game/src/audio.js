/* Aurora Ridge sound: everything synthesised with WebAudio — engine, wind,
   ring chimes, warnings and the finish fanfare. No audio files, no network. */
'use strict';
const SkyAudio = (() => {
  let ctx = null, engineOsc = null, engineGain = null, windGain = null, muted = false;

  function ensure() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    // Engine: two detuned saws through a low-pass, pitch follows throttle/speed.
    engineOsc = ctx.createOscillator(); engineOsc.type = 'sawtooth';
    const sub = ctx.createOscillator(); sub.type = 'triangle';
    const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 420;
    engineGain = ctx.createGain(); engineGain.gain.value = 0;
    engineOsc.connect(filter); sub.connect(filter); filter.connect(engineGain); engineGain.connect(ctx.destination);
    engineOsc.start(); sub.start(); engineOsc._sub = sub;
    // Wind: looping filtered noise, louder with airspeed.
    const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource(); noise.buffer = buf; noise.loop = true;
    const band = ctx.createBiquadFilter(); band.type = 'bandpass'; band.frequency.value = 900; band.Q.value = 0.6;
    windGain = ctx.createGain(); windGain.gain.value = 0;
    noise.connect(band); band.connect(windGain); windGain.connect(ctx.destination);
    noise.start();
  }

  function setFlight(speed, boost) { // speed in m/s
    if (!ctx) return;
    const t = ctx.currentTime, on = muted ? 0 : 1;
    const rpm = 52 + speed * 0.85 + (boost ? 26 : 0);
    engineOsc.frequency.setTargetAtTime(rpm, t, 0.08);
    engineOsc._sub.frequency.setTargetAtTime(rpm / 2, t, 0.08);
    engineGain.gain.setTargetAtTime(0.035 * on, t, 0.15);
    windGain.gain.setTargetAtTime(Math.min(0.09, speed / 2200) * on, t, 0.2);
  }

  function tone(freq, at, dur, type, vol) {
    if (!ctx || muted) return;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type || 'sine'; o.frequency.value = freq;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(vol || 0.14, at + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g); g.connect(ctx.destination); o.start(at); o.stop(at + dur + 0.05);
  }

  return {
    ensure, setFlight,
    toggleMute() { muted = !muted; return muted; },
    get muted() { return muted; },
    ring(combo) { if (!ctx) return; const t = ctx.currentTime, base = 660 * Math.pow(1.059, Math.min(combo, 8));
      [1, 1.25, 1.5, 2].forEach((m, i) => tone(base * m, t + i * 0.07, 0.5, 'sine', 0.13)); },
    perfect() { if (!ctx) return; const t = ctx.currentTime;
      [880, 1108, 1318, 1760].forEach((f, i) => tone(f, t + i * 0.06, 0.65, 'triangle', 0.15)); },
    warn() { if (ctx) tone(196, ctx.currentTime, 0.16, 'square', 0.05); },
    crash() { if (!ctx || muted) return; const t = ctx.currentTime;
      tone(70, t, 0.7, 'sawtooth', 0.22); tone(46, t + 0.05, 0.9, 'triangle', 0.24); },
    fanfare() { if (!ctx) return; const t = ctx.currentTime;
      [523, 659, 784, 1046, 784, 1046].forEach((f, i) => tone(f, t + i * 0.14, 0.7, 'triangle', 0.15)); },
    click() { if (ctx) tone(880, ctx.currentTime, 0.08, 'sine', 0.07); },
  };
})();
