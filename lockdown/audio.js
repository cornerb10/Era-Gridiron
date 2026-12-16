/* Lockdown sound: tiny WebAudio synth, no audio files. */
'use strict';
const SFX = (() => {
  let ac = null, master = null, noiseBuf = null;
  let muted = false;
  try { muted = localStorage.getItem('lockdown:muted') === '1'; } catch (e) {}

  function ctx() {
    if (ac) return ac;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ac = new AC();
    master = ac.createGain(); master.gain.value = 0.55; master.connect(ac.destination);
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return ac;
  }
  function unlock() { const a = ctx(); if (a && a.state === 'suspended') a.resume(); }

  function tone(freq, dur, { type = 'sine', vol = 0.3, at = 0, slide = 0, attack = 0.005 } = {}) {
    const a = ctx(); if (!a) return;
    const t = a.currentTime + at;
    const o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(dur, { vol = 0.3, at = 0, freq = 1000, q = 1, type = 'bandpass', attack = 0.005, swell = false } = {}) {
    const a = ctx(); if (!a) return;
    const t = a.currentTime + at;
    const s = a.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    const f = a.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = a.createGain();
    g.gain.setValueAtTime(0.0001, t);
    if (swell) { g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.35); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); }
    else { g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); }
    s.connect(f); f.connect(g); g.connect(master); s.start(t); s.stop(t + dur + 0.05);
  }

  const sounds = {
    tick: () => tone(880, 0.05, { type: 'square', vol: 0.05 }),
    select: () => { tone(520, 0.06, { type: 'triangle', vol: 0.12 }); tone(780, 0.08, { type: 'triangle', vol: 0.1, at: 0.04 }); },
    set: () => tone(160, 0.12, { type: 'triangle', vol: 0.18 }),
    hut: () => { noise(0.12, { vol: 0.35, freq: 300, q: 0.8, type: 'lowpass' }); tone(95, 0.18, { vol: 0.5, slide: -40 }); },
    throw: () => noise(0.25, { vol: 0.12, freq: 2400, q: 2, swell: true }),
    catch: () => { tone(300, 0.06, { type: 'square', vol: 0.12 }); noise(0.08, { vol: 0.2, freq: 900, q: 1.5 }); },
    hit: () => { noise(0.16, { vol: 0.55, freq: 220, q: 0.7, type: 'lowpass' }); tone(70, 0.22, { vol: 0.5, slide: -30 }); },
    whistle: () => { tone(2900, 0.32, { vol: 0.09, attack: 0.02 }); tone(3150, 0.32, { vol: 0.06, attack: 0.02 }); },
    cheer: () => { noise(1.6, { vol: 0.32, freq: 1400, q: 0.5, swell: true }); noise(1.3, { vol: 0.18, freq: 3000, q: 0.8, swell: true, at: 0.1 }); },
    groan: () => { noise(1.2, { vol: 0.25, freq: 500, q: 0.6, swell: true }); tone(220, 0.9, { type: 'sawtooth', vol: 0.04, slide: -90, attack: 0.1 }); },
    pick: () => { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.16, { type: 'triangle', vol: 0.16, at: i * 0.07 })); },
    good: () => { tone(660, 0.1, { type: 'triangle', vol: 0.14 }); tone(990, 0.16, { type: 'triangle', vol: 0.12, at: 0.08 }); },
    bad: () => { tone(300, 0.18, { type: 'sawtooth', vol: 0.06 }); tone(200, 0.26, { type: 'sawtooth', vol: 0.06, at: 0.12 }); },
  };

  return {
    unlock,
    play(name) { if (muted) return; try { unlock(); sounds[name] && sounds[name](); } catch (e) {} },
    get muted() { return muted; },
    toggle() { muted = !muted; try { localStorage.setItem('lockdown:muted', muted ? '1' : '0'); } catch (e) {} if (!muted) { unlock(); sounds.select(); } return muted; },
  };
})();
function buzz(ms) { try { if (!SFX.muted && navigator.vibrate) navigator.vibrate(ms); } catch (e) {} }
