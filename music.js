// Music for Long Rally: an original 24-second loop, written here as notes and built by the browser, so there is no recording to license.
// It is five parts that always play in step. A longer rally only turns more of them up.
const MUSIC = {
  parts: ['keys', 'bass', 'drums', 'arp', 'drive'],
  // How loud each part is. heat: 0 = between points, 0.7 = focus mode starts, 1 = only the table is lit.
  mix: heat => [[-1, 0], [0.05, 0.35], [0.25, 0.6], [0.5, 0.8], [0.65, 1]].map(([from, to]) => Math.min(1, Math.max(0, (heat - from) / (to - from)))),
  heat: (rally, focus, dark) => Math.max(Math.min(1, rally / 8) * 0.7, focus ? 0.7 + dark * 0.3 : 0),
  QUIET: 0.5, LOUD: 0.95, // whole-music volume in normal play and in focus mode
  // The opening's own piece lasts INTRO seconds (4 bars) over the loop's last two chords, so the menu music follows on from it in step.
  INTRO: 12,
  async build() {
    const RATE = 32000, STEP = 60 / 80 / 4, LOOP = 128 * STEP, TAIL = 4, out = []; // 80 beats a minute, 8 bars, 16 steps to a bar
    const CHORDS = [[45, 55, 59, 60, 64], [41, 57, 60, 64, 67], [38, 53, 57, 60, 64], [40, 55, 59, 62, 64]]; // A minor 9, F major 9, D minor 9, E minor 7: bass note, then the chord. Two bars each
    const TUNE = [[6, 76], [10, 74], [14, 72], [20, 69], [38, 72], [44, 71], [48, 67], [70, 69], [74, 72], [78, 76], [84, 74], [102, 71], [108, 74], [112, 67]];
    for (const part of ['intro', ...MUSIC.parts]) {
      const c = new OfflineAudioContext(2, ((part === 'intro' ? MUSIC.INTRO : LOOP) + TAIL) * RATE, RATE), hz = m => 440 * 2 ** ((m - 69) / 12), at = s => s * STEP + (s % 2 ? STEP * 0.16 : 0); // every second step a little late, for swing
      const hiss = c.createBuffer(1, RATE, RATE); hiss.getChannelData(0).forEach((_, i, d) => { d[i] = Math.random() * 2 - 1; });
      const hall = c.createBuffer(2, 1.8 * RATE, RATE); for (const ch of [0, 1]) hall.getChannelData(ch).forEach((_, i, d) => { d[i] = (Math.random() * 2 - 1) * Math.exp(-i / RATE * 3.2); });
      const echo = c.createConvolver(), wet = c.createGain(); echo.buffer = hall; wet.gain.value = 0.3; echo.connect(wet); wet.connect(c.destination);
      const voice = (src, t, vol, up, down, { cut = 0, to = 0, kind = 'lowpass', pan = 0, send = 0.4 } = {}) => { // up: seconds to full volume, down: seconds to fade out
        const g = c.createGain(), p = c.createStereoPanner(), s = c.createGain(); let from = src;
        if (cut) { from = c.createBiquadFilter(); from.type = kind; from.frequency.setValueAtTime(cut, t); if (to) from.frequency.exponentialRampToValueAtTime(to, t + up); src.connect(from); }
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + up); g.gain.exponentialRampToValueAtTime(vol * 0.001, t + up + down); p.pan.value = pan; s.gain.value = send;
        from.connect(g); g.connect(p); p.connect(c.destination); p.connect(s); s.connect(echo); src.start(t); src.stop(t + up + down);
      };
      const tone = (type, m, t, vol, up, down, o = {}) => { const s = c.createOscillator(); s.type = type; s.frequency.value = hz(m); s.detune.value = o.off || 0; voice(s, t, vol, up, down, o); return s; };
      const brush = (t, vol, down, cut, kind, pan = 0) => { const s = c.createBufferSource(); s.buffer = hiss; s.loop = true; voice(s, t, vol, 0.002, down, { cut, kind, pan, send: 0.15 }); };
      const kick = (t, vol) => { const s = tone('sine', 33, t, vol, 0.003, 0.32, { send: 0.03 }); s.frequency.setValueAtTime(150, t); s.frequency.exponentialRampToValueAtTime(48, t + 0.09); };
      const piano = (m, t, vol, down, pan) => { tone('sine', m, t, vol, 0.008, down, { pan }); tone('triangle', m, t, vol * 0.35, 0.008, down * 0.6, { pan, off: 5, cut: 1800 }); tone('sine', m + 24, t, vol * 0.1, 0.004, 0.35, { pan }); };
      const wash = (m, t, vol, cut) => { for (const off of [-7, 7]) tone('sawtooth', m, t, vol, 1.4, 5.6, { off, cut, pan: off / 14 }); };
      if (part === 'intro') {
        const tick = (s, vol, side) => { tone('sine', side < 0 ? 88 : 84, at(s), vol, 0.001, 0.07, { pan: side * 0.6, send: 0.7 }); brush(at(s), vol * 0.8, 0.03, 3200, 'bandpass', side * 0.6); }; // a ball going back and forth
        const boom = (s, vol) => { const o = tone('sine', 28, at(s), vol, 0.004, 1.8, { send: 0.25 }); o.frequency.setValueAtTime(110, at(s)); o.frequency.exponentialRampToValueAtTime(41, at(s) + 0.16); };
        const root = s => (s < 32 ? 38 : 40), chord = s => CHORDS[s < 32 ? 2 : 3].slice(1);
        boom(0, 0.4); boom(16, 0.36); boom(48, 0.5);
        for (let s = 0; s < 64; s++) {
          const t = at(s), b = s % 16, bar = s >> 4, grow = s / 48;
          if (s % 4 === 0 && bar < 2) tick(s, 0.1, s % 8 ? 1 : -1); if (bar === 2) { if (s % (s < 40 ? 4 : 2) === 0) tick(s, 0.1, s % (s < 40 ? 8 : 4) ? 1 : -1); } // the rally speeds up before the title
          if (s % 2 === 0) tone('sawtooth', root(s) + (s % 8 === 6 ? 12 : 0), t, s % 4 ? 0.09 : 0.13, 0.008, 0.34, { cut: bar < 3 ? 260 + 700 * grow : 900, send: 0.08 });
          if (bar === 1 || bar === 3) {
            if (b === 0 || b === 7 || b === 10) kick(t, b ? 0.2 : 0.27); if (b === 4 || b === 12) { brush(t, 0.24, 0.2, 1900, 'bandpass'); tone('triangle', 55, t, 0.08, 0.002, 0.09, { send: 0.3 }); }
            brush(t, s % 4 === 2 ? 0.06 : 0.026, 0.045, 7500, 'highpass', 0.3);
          }
          if (bar > 0) { const n = chord(s); tone('triangle', n[[0, 2, 1, 3, 2, 1][s % 6]] + (s % 8 > 4 ? 24 : 12), t, (bar === 3 ? 0.12 : 0.05 + grow * 0.06), 0.004, 0.5, { cut: 800 + 2400 * grow, pan: s % 2 ? 0.45 : -0.45, send: 0.6 }); }
          if (s >= 40 && s < 48) brush(t, 0.05 + (s - 40) * 0.02, 0.09, 1700, 'bandpass'); // drum roll
        }
        { const o = c.createBufferSource(); o.buffer = hiss; o.loop = true; voice(o, at(32), 0.09, 3, 0.12, { cut: 300, to: 6000, kind: 'bandpass' }); } // a rush of air into the title
        brush(at(48), 0.16, 2.6, 5000, 'highpass');
        for (const [s, m] of [[48, 76], [51, 79], [54, 83], [58, 81], [60, 79], [62, 74]]) piano(m, at(s), 0.13, 2.4, 0.1);
        for (const n of [0, 16, 32, 48]) chord(n).forEach((m, i) => { if (n === 48) piano(m, at(n) + i * 0.012, 0.1, 4, i * 0.2 - 0.3); for (const off of [-7, 7]) tone('sawtooth', m, at(n), n === 48 ? 0.05 : 0.024, n === 48 ? 0.02 : 1, 3.4, { off, cut: 500 + n * 22, pan: off / 14 }); });
        out.push(await c.startRendering()); continue;
      }
      if (part === 'keys') for (const [s, m] of TUNE) piano(m, at(s), 0.075, 4, 0.25);
      CHORDS.forEach(([low, ...notes], n) => {
        const bar = n * 32, each = f => { for (let s = 0; s < 32; s++) f(s, at(bar + s)); };
        if (part === 'keys') {
          for (const [s, vol] of [[0, 0.075], [10, 0.04], [16, 0.06], [26, 0.035]]) notes.forEach((m, i) => piano(m, at(bar + s) + i * 0.018, vol, s % 16 ? 2.6 : 5, i * 0.2 - 0.3));
          notes.forEach(m => wash(m, at(bar), 0.03, 700));
        }
        if (part === 'bass') for (const [s, up, vol] of [[0, 0, 1], [6, 0, 0.7], [10, 7, 0.7], [16, 0, 1], [22, 12, 0.6], [28, 7, 0.7]]) { tone('sine', low + up, at(bar + s), 0.17 * vol, 0.02, 1.7, { send: 0.05 }); tone('triangle', low + up, at(bar + s), 0.14 * vol, 0.012, 1.2, { cut: 700, send: 0.05 }); }
        if (part === 'drums') each((s, t) => {
          const b = s % 16;
          if (b === 0 || b === 10 || s === 23) kick(t, b ? 0.2 : 0.27);
          if (b === 4 || b === 12) { brush(t, 0.17, 0.16, 1900, 'bandpass'); tone('triangle', 55, t, 0.07, 0.002, 0.09, { send: 0.2 }); }
          if (s % 2 === 0 || s === 15 || s === 31) brush(t, s % 4 ? 0.05 : 0.03, 0.05, 7500, 'highpass', 0.3);
        });
        if (part === 'arp') each((s, t) => { const m = notes[[0, 2, 1, 3, 2, 1][s % 6]] + (s % 8 > 4 ? 24 : 12); tone('triangle', m, t, s % 4 ? 0.08 : 0.12, 0.004, 0.6, { cut: 2600, pan: s % 2 ? 0.45 : -0.45, send: 0.6 }); });
        if (part === 'drive') {
          each((s, t) => {
            if (s % 4 === 0 && s % 16) kick(t, 0.24); // the first beat already has one
            if (s % 2 === 0) tone('sawtooth', low + (s % 8 === 6 ? 12 : 0), t, s % 4 ? 0.1 : 0.13, 0.01, 0.4, { cut: 520, send: 0.08 });
            brush(t, s % 4 === 2 ? 0.05 : 0.024, 0.04, 6000, 'highpass', -0.3);
            if (n === 3 && s > 23) tone('sine', 45 + (31 - s), t, 0.05 + (s - 23) * 0.018, 0.003, 0.22); // drum roll into the next round
          });
          notes.slice(1).forEach(m => wash(m + 12, at(bar), 0.03, 1500));
        }
      });
      const all = await c.startRendering(), N = LOOP * RATE, loop = c.createBuffer(2, N, RATE);
      for (const ch of [0, 1]) { const from = all.getChannelData(ch), to = loop.getChannelData(ch); to.set(from.subarray(0, N)); for (let i = N; i < from.length; i++) to[i - N] += from[i]; } // the last notes ring on over the start, so the loop has no seam
      out.push(loop);
    }
    return { intro: out.shift(), loops: out };
  },
};
if (typeof module !== 'undefined') module.exports = MUSIC;
