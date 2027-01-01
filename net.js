// Online play. link() keeps two games in step, one on each player's computer. ONLINE finds opponents and keeps the rating.
// Both players see themselves at the near end, so everything received is turned half way round.
const LINK = (() => {
  const fin = (v, m = 1000) => { v = +v; if (!Number.isFinite(v)) throw 0; return Math.max(-m, Math.min(m, v)); }; // what arrives is another person's data: numbers only, within bounds
  const BALL = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'wx', 'wy', 'wz'], turn = k => (k.endsWith('y') ? 1 : -1);
  // T = the rules (core.js), G = this player's game, clock = milliseconds
  function link(T, G, clock) {
    const { C, ball } = G; let seq = 0, ev = null, tosses = 0, heardToss = 0, deaf = false, echo = null, seen = null, seenAt = 0, waited = 0;
    const r = G.remote = {
      toss: false, pace: 1, lag: 0.12, skew: [0, 0, 0],
      tossed(who) { r.toss = false; if (!who) tosses++; },
      tell(kind, data = {}) { // something this side decided: number it and keep sending it until there is something newer
        if (deaf) return;
        ev = { n: ++seq, kind, ...data, score: [...G.score], games: [...G.games], slow: !!G.slow, rally: G.rally, heat: +G.heat.toFixed(3) };
        if (kind === 'hit') { ev.ball = BALL.map(k => +ball[k].toFixed(4)); const t = C.plan ? C.plan.t : 0.5; r.pace = Math.max(0.55, t / (t + r.lag)); } // the ball travels out a little slower, to hide the wait for their answer
      },
      state() {
        const P = G.P, f = v => +v.toFixed(3);
        return { t: Math.round(clock()), echo: echo && [echo[0], Math.round(clock() - echo[1])], toss: tosses, ev, p: [P.x, P.z, P.vx, P.vz, P.sw].map(f), stroke: [!!P.back, !!P.power, !!P.serve], leap: P.leap && [P.leap.t, P.leap.dur, P.leap.dir, +!!P.leap.dive].map(f) };
      },
      hear(s) {
        try {
          const now = clock(), p = s.p.map(v => fin(v, 20)); if (p.length !== 5) return;
          if (Array.isArray(s.echo)) r.lag += (Math.max(0, Math.min(0.4, (now - fin(s.echo[0], 1e12) - fin(s.echo[1], 1e6)) / 1000)) - r.lag) * 0.1;
          echo = [fin(s.t, 1e12), now]; seen = { x: -p[0], z: -p[1], vx: -p[2], vz: -p[3] }; seenAt = now;
          if (p[4] >= 0 && (C.sw < 0 || Math.abs(C.sw - p[4]) > 0.12)) Object.assign(C, { sw: p[4], hit: p[4] >= T.CONTACT, back: !!s.stroke[0], power: !!s.stroke[1], serve: !!s.stroke[2] });
          C.leap = Array.isArray(s.leap) ? { t: fin(s.leap[0], 5), dur: Math.max(0.1, fin(s.leap[1], 5)), dir: -Math.sign(fin(s.leap[2])), dive: fin(s.leap[3] || 0) > 0 } : null;
          if (fin(s.toss, 1e6) > heardToss) { heardToss = s.toss; r.toss = true; waited = 0; }
          if (s.ev && fin(s.ev.n, 1e6) > seq) obey(s.ev);
        } catch { /* not a state this game could have sent */ }
      },
      step(dt) { // once per physics step: the other player glides along the last known path
        if (r.toss && (waited += dt) > 1) r.toss = false; // a toss that never found its serve
        if (!seen) return;
        const age = Math.min(0.15, (clock() - seenAt) / 1000), k = 1 - Math.exp(-dt * 18);
        C.x += (seen.x + seen.vx * age - C.x) * k; C.z += (seen.z + seen.vz * age - C.z) * k; C.vx = seen.vx; C.vz = seen.vz; if (C.leap) C.leap.t += dt;
        for (const i of [0, 1, 2]) r.skew[i] *= Math.exp(-dt * 22);
      },
      quiet: () => clock() - (seenAt || born),
    }, born = clock();
    function obey(e) {
      const score = [fin(e.score[1], 99) | 0, fin(e.score[0], 99) | 0], v = e.kind === 'hit' ? e.ball.map((q, i) => fin(q) * turn(BALL[i])) : null; // read everything first, so a bad message changes nothing
      if (v && v.length !== 9) return;
      const games = [fin(e.games[1], 2) | 0, fin(e.games[0], 2) | 0], agree = () => { G.score = score; G.games = games; if (e.slow && !G.slow) T.expedite(G); };
      seq = e.n; deaf = true;
      try {
        if (e.kind === 'hit') {
          if (e.serve && G.phase !== 'serve' && G.phase !== 'toss') T.next(G); // they were a moment ahead of us
          agree(); const was = [ball.x, ball.y, ball.z];
          BALL.forEach((k, i) => { ball[k] = v[i]; }); r.skew = was.map((q, i) => (Math.abs(q - v[i]) < 1 ? q - v[i] : 0));
          r.toss = false; T.struck(G, 1, { back: !!e.back, power: !!e.power }, !!e.serve); G.rally = fin(e.rally, 9999) | 0; G.heat = Math.max(0, fin(e.heat, 1));
        } else if (e.kind === 'point') { const who = e.who ? 0 : 1; score[who]--; agree(); G.rally = fin(e.rally, 9999) | 0; T.award(G, who, String(e.why).slice(0, 40)); }
        else if (e.kind === 'let') { const late = e.slow && !G.slow; agree(); T.callLet(G, late); }
      } finally { deaf = false; }
    }
    return r;
  }
  // Elo rating. Everyone starts at 1000.
  const elo = (mine, theirs, won) => Math.round(mine + 32 * ((won ? 1 : 0) - 1 / (1 + 10 ** ((theirs - mine) / 400))));
  const TIERS = [[0, 'Rookie'], [950, 'Club'], [1100, 'County'], [1250, 'National'], [1400, 'Pro']];
  const tier = v => { let i = TIERS.length - 1; while (i && v < TIERS[i][0]) i--; return { name: TIERS[i][1], next: TIERS[i + 1], part: TIERS[i + 1] ? Math.max(0, (v - (i ? TIERS[i][0] : 800)) / (TIERS[i + 1][0] - (i ? TIERS[i][0] : 800))) : 1 }; };
  // Everyone looking works out the same pairs from the same list: ranked by rating, casual by id.
  function partner(me, seekers) {
    const same = seekers.filter(s => s.mode === me.mode).sort((a, b) => (me.mode === 'ranked' ? a.rating - b.rating : 0) || (a.id < b.id ? -1 : 1)), left = [...same];
    while (left.length > 1) {
      const a = left.shift(), i = left.findIndex(b => me.mode !== 'ranked' || !a.by || a.by !== b.by); // nobody plays ranked against themself in another tab
      if (i < 0) continue; const b = left.splice(i, 1)[0];
      if (a.id === me.id) return b.id; if (b.id === me.id) return a.id;
    }
    return null;
  }
  const table = (a, b) => 'g-' + [a, b].sort().join('-');
  return { link, elo, tier, partner, table };
})();
if (typeof module !== 'undefined') module.exports = LINK;
