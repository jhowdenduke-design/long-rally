// Long Rally: ball physics, rules and opponent. No DOM, so node can test it.
// Metres, seconds, radians. x = sideways, y = up, z = along the table (player at +z, opponent at -z).
(function (root) {
  const L = 2.74, W = 1.525, TH = 0.76, NET = 0.1525, R = 0.02, DT = 1 / 240;
  const TOP = TH + R, REACH = 0.5;
  // Contact comes 0.09 s into a stroke, the follow-through lasts 0.12 s, then the arm recovers.
  const CONTACT = 0.09, SWING = 0.55, AGAIN = 0.34;
  const LEVELS = [
    { name: 'Relaxed', speed: 2.1, err: 0.24, T: 0.38, smart: 0.45, power: 0.2, leap: 0.85, read: 0.37, back: 1.6, learn: 0.8 },
    { name: 'Club', speed: 2.4, err: 0.24, T: 0.365, smart: 0.6, power: 0.35, leap: 0.7, dive: 2.1, read: 0.35, back: 1.8, learn: 0.9 },
    { name: 'Pro', speed: 3, err: 0.2, T: 0.36, smart: 0.85, power: 0.7, leap: 0.75, dive: 2.3, read: 0.33, back: 2.1, learn: 1 },
  ];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const randn = () => (Math.random() + Math.random() + Math.random() - 1.5) * 2;
  const toward = (a, b, d) => a + clamp(b - a, -d, d);

  // Drag and spin-lift coefficients measured on match play: Conti et al., arXiv 2606.28805, tables I to III.
  // shortcut: drag ignores its small spin dependence (about 10%), add table I in full if flight needs to match real data.
  const CD = [[2.5, 0.55], [7.5, 0.49], [12.5, 0.47]];
  const CM = [ // speed, then slope and offset up to spin wb, then a quadratic a, b, c above it
    [2, 0, 0.08, 150, -1.852e-7, -1.296e-4, 0.0983], [3.5, -1.1e-3, 0.31, 200, -1.667e-7, -3.333e-5, 0.1],
    [7.5, -8e-4, 0.37, 350, -2e-7, 1.7e-4, 0.0587], [10.5, -6.58e-4, 0.375, 440, -2.604e-7, 3.646e-4, -0.0225],
    [13.5, -5.6e-4, 0.383, 550, -3.571e-7, 5.357e-4, -0.0893], [17, -4.48e-4, 0.371, 650, -1e-7, 2.3e-4, -0.0375]];
  function lerpAt(rows, v, f = q => q[1]) {
    let i = 1; while (i < rows.length - 1 && v > rows[i][0]) i++;
    const a = rows[i - 1], b = rows[i], t = clamp((v - a[0]) / (b[0] - a[0]), 0, 1);
    return f(a) + (f(b) - f(a)) * t;
  }
  const magnus = (v, w) => lerpAt(CM, v, q => Math.max(0, w <= q[3] ? q[1] * w + q[2] : q[4] * w * w + q[5] * w + q[6]));

  function fly(b, dt) {
    const v = Math.hypot(b.vx, b.vy, b.vz), k = 0.279 * lerpAt(CD, v) * v, MAGNUS = 0.0149 * magnus(v, Math.hypot(b.wx, b.wy, b.wz));
    const ax = -k * b.vx + MAGNUS * (b.wy * b.vz - b.wz * b.vy);
    const ay = -9.81 - k * b.vy + MAGNUS * (b.wz * b.vx - b.wx * b.vz);
    const az = -k * b.vz + MAGNUS * (b.wx * b.vy - b.wy * b.vx);
    b.vx += ax * dt; b.vy += ay * dt; b.vz += az * dt;
    b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
  }

  // Hollow-ball bounce: friction trades spin for speed until the contact point grips.
  function bounce(b) {
    const ux = b.vx + b.wz * R, uz = b.vz - b.wx * R, u = Math.hypot(ux, uz) || 1e-9;
    const e = Math.max(0.75, 0.98 - 0.02 * Math.abs(b.vy)), j = Math.min(0.25 * (1 + e) * Math.abs(b.vy), 0.4 * u);
    const dx = -ux / u * j, dz = -uz / u * j;
    b.vx += dx; b.vz += dz; b.vy = Math.abs(b.vy) * e;
    b.wx -= 1.5 * dz / R; b.wz += 1.5 * dx / R;
  }

  // One step with collisions. Returns 'table', 'net', 'tape', 'floor' or null.
  function advance(b, dt) {
    const y0 = b.y, z0 = b.z;
    fly(b, dt);
    if (z0 * b.z < 0 && Math.abs(b.x) < W / 2 + 0.15) {
      const y = y0 + (b.y - y0) * z0 / (z0 - b.z), over = y - (TH + NET + R);
      if (y > TH && over < 0) {
        const s = Math.sign(z0);
        if (over > -0.018) { b.vz *= 0.55; b.vy = Math.abs(b.vy) * 0.3 + 0.7; b.y = TH + NET + R; return 'tape'; }
        b.z = s * R; b.vz *= -0.12; b.vx *= 0.3; b.vy *= 0.4; b.wx *= 0.2;
        return 'net';
      }
    }
    if (y0 >= TOP && b.y < TOP && Math.abs(b.x) <= W / 2 + R / 2 && Math.abs(b.z) <= L / 2 + R / 2) {
      b.y = TOP; bounce(b); return 'table';
    }
    if (b.y < R && b.vy < 0) { b.y = R; bounce(b); b.vy *= 0.85; return 'floor'; }
    return null;
  }

  // Launch velocity that lands on (tx, tz) with this spin, slowed until it clears the net.
  function solve(p, tx, tz, w, T) {
    let v;
    for (let k = 0; k < 16; k++, T *= 1.08) {
      v = [(tx - p.x) / T, (TOP - p.y) / T + 4.9 * T, (tz - p.z) / T];
      let clear = 9;
      for (let i = 0; i < 6; i++) {
        const b = { x: p.x, y: p.y, z: p.z, vx: v[0], vy: v[1], vz: v[2], wx: w[0], wy: w[1], wz: w[2] };
        const n = Math.round(T / DT); clear = 9;
        for (let s = 0; s < n; s++) { const z0 = b.z; fly(b, DT); if (z0 * b.z <= 0) clear = b.y - (TH + NET + R); }
        if (i < 5) { v[0] += (tx - b.x) / T; v[1] += (TOP - b.y) / T; v[2] += (tz - b.z) / T; }
      }
      if (clear > 0.05) break;
    }
    return v;
  }

  // A serve bounces on the server's own side first, so search for a legal double bounce.
  function solveServe(p, dir, tx, tz, w) {
    const run = v => {
      const b = { x: p.x, y: p.y, z: p.z, vx: v[0], vy: v[1], vz: v[2], wx: w[0], wy: w[1], wz: w[2] };
      let own = false;
      for (let t = 0; t < 1.6; t += DT) {
        const z0 = b.z, e = advance(b, DT);
        if (z0 * b.z < 0 && b.y < TH + NET + R + 0.03) return null;
        if (e === 'table') {
          if (b.z * dir > 0) return own ? { x: b.x, z: b.z, t } : null;
          if (own) return null;
          own = true;
        } else if (e) return null;
      }
      return null;
    };
    let best = null, cost = 1e9;
    for (let z1 = 0.4; z1 < 1.2; z1 += 0.08) for (let T = 0.08; T < 0.4; T += 0.02) {
      const v = [(tx - p.x) / (T * 4), (TOP - p.y) / T + 4.9 * T, (-dir * z1 - p.z) / T], r = run(v);
      if (r && Math.abs(r.z - tz) < cost) { cost = Math.abs(r.z - tz); best = v; }
    }
    for (let i = 0; best && i < 4; i++) { const r = run(best); if (!r) break; best[0] += (tx - r.x) / r.t; }
    return best;
  }

  // Where the ball can be hit on a side (+1 player, -1 opponent): at |z| = plane, or at its peak if it dies sooner.
  function predict(ball, side, plane, bounced) {
    const b = { ...ball }; let best = null;
    for (let t = 0; t < 2.5; t += DT) {
      const e = advance(b, DT);
      if (e === 'table' && b.z * side > 0) { if (bounced) return best; bounced = true; }
      if (e === 'floor') return best;
      if (bounced && b.z * side > 0) {
        if (!best || b.y > best.y) best = { x: b.x, y: b.y, z: b.z, t };
        if (b.z * side >= plane) return { x: b.x, y: b.y, z: b.z, t };
      }
    }
    return best;
  }

  // Players start close to the table and drop back as topspin exchanges heat up, as in match footage.
  const depth = (G, b) => clamp(1.66 + G.heat * 0.9 + clamp(Math.abs(b.vz) - 6.5, 0, 3) * 0.1, 1.66, 2.75);
  // Where to meet the ball: at that depth, or sooner if it is already dropping low.
  function spot(ball, side, deep, bounced) {
    const b = { ...ball }, at = t => ({ x: b.x, y: b.y, z: b.z, t }); let peak = null;
    for (let t = 0; t < 2.5; t += DT) {
      const e = advance(b, DT);
      if (e === 'table' && b.z * side > 0) { if (bounced) return peak; bounced = true; }
      if (e === 'floor') return peak;
      if (!bounced || b.z * side <= 0) continue;
      if (!peak || b.y > peak.y) peak = at(t);
      if (b.z * side >= deep || (b.z * side > L / 2 && b.vy < 0 && b.y < 0.93)) return at(t);
    }
    return peak;
  }
  // Eased travel: speed builds and fades instead of switching on and off.
  function glide(q, k, target, max, acc) {
    const v = 'v' + k; q[v] = toward(q[v], clamp((target - q[k]) * 9, -max, max), acc * DT); q[k] += q[v] * DT;
  }
  // A leap covers the last stretch to a wide ball. It lands about when the ball arrives, then costs a moment to recover.
  function leap(q, gap, t) {
    const dur = Math.max(0.3, t + 0.06), dir = Math.sign(gap);
    q.leap = { t: 0, dur, dir }; q.vx = dir * Math.min(4.2, (Math.abs(gap) - 0.12) / t);
  }
  // A dive is for balls a leap cannot reach: full stretch, a soft return at best, then a slide on the floor and about a second to get back up.
  const FLOOR = 0.1, KNEES = 0.9, STAND = 1.25, SPAN = 0.9; // seconds after dur: on the floor, able to move again, upright. Then how far from the body a diving bat reaches.
  function dive(q, gap, t) {
    const dir = Math.sign(gap);
    q.leap = { t: 0, dur: t + 0.06, dir, dive: true }; q.vx = dir * clamp((Math.abs(gap) - 0.72) / t, 1.8, 3.4);
  }
  const mustDive = (gap, t, from, to) => t < 0.34 && t > 0.2 && Math.abs(gap) > from && Math.abs(gap) < to;
  const diving = q => !!q.leap && q.leap.dive && q.leap.t < q.leap.dur + FLOOR, floored = q => !!q.leap && q.leap.dive && !diving(q) && q.leap.t < q.leap.dur + KNEES;
  // Only when running can no longer get there in time.
  const mustLeap = (gap, t, run, max, arm) => t < 0.34 && t > 0.12 && Math.abs(gap) > run * 0.8 * t + arm && Math.abs(gap) < max;
  // The side limit stops outward travel. It never moves a player who is already past it, which would show as a jump.
  function slide(q, max) { if (q.x * q.vx > 0 && Math.abs(q.x) >= max) q.vx = 0; q.x += q.vx * DT; }
  const leaping = q => floored(q) || q.leap && q.leap.t < q.leap.dur;
  function fall(q) { if (q.leap && (q.leap.t += DT) > q.leap.dur + (q.leap.dive ? STAND : 0.22)) q.leap = null; if (floored(q)) q.vx = toward(q.vx, 0, 13 * DT); if (leaping(q)) slide(q, 1.7); }

  // The rival remembers where you put the ball at each stage of a point: the serve, the next shot, then the rest.
  // After the serve it thinks in "same side again" or "the other side", so mirroring a trick does not hide it.
  // The more often you repeat yourself, the further it moves over early and the sooner it reacts. Mixing it up makes it guess wrong.
  const habit = G => G.habits[Math.min(G.mine, 2)], flip = G => G.mine ? G.side : 1;
  function learn(G, x) {
    const h = habit(G), lv = LEVELS[G.level], at = x * flip(G), right = Math.abs(at - h.x) < 0.4;
    const set = G.C.set = right ? h.sure * lv.learn : 0; // 0 to 1: how well it saw this ball coming
    G.C.wait = lv.read * (1 - 0.7 * set); G.C.will = Math.random() < lv.power + 0.6 * set;
    h.sure = right ? h.sure + (1 - h.sure) * 0.5 : h.sure * 0.4; h.x += (at - h.x) * (right ? 0.4 : 0.7);
    G.mine++; G.side = x < 0 ? -1 : 1;
  }
  const ready = G => { const h = habit(G); return clamp(h.x * flip(G) * h.sure * LEVELS[G.level].learn, -0.75, 0.75); };

  function newGame(level) {
    const G = {
      level, score: [0, 0], first: Math.random() < 0.5 ? 0 : 1, phase: 'serve', timer: 0, rally: 0, best: 0, games: [0, 0], time: 0, slow: null, events: [], heat: 0, habits: [0, 1, 2].map(() => ({ x: 0, sure: 0 })), mine: 0, side: 1,
      P: { x: 0.35, z: 1.75, vx: 0, vz: 0, leap: null, plan: null, sw: -1, back: false, hit: false }, C: { x: -0.35, z: -1.75, vx: 0, vz: 0, leap: null, sw: -1, back: false, hit: false, plan: null, wait: 0, home: 0, set: 0 },
      ball: { x: 0, y: 1, z: 1.6, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0 },
    };
    startServe(G);
    return G;
  }

  function serverOf(G) {
    const n = G.score[0] + G.score[1], game = G.games[0] + G.games[1], x = G.slow; // whoever served first receives first in the next game
    return (x && x.game === game ? x.who + n - x.at : G.first + game + (x || n >= 20 ? n : Math.floor(n / 2))) % 2;
  }

  // The expedite system (law 2.15): once a game passes 10 minutes with fewer than 18 points scored, serve changes every point
  // and the receiver wins any rally in which they make 13 returns. It then lasts until the end of the match.
  const overtime = G => !G.slow && G.time > 600 && G.score[0] + G.score[1] < 18;
  function expedite(G) { G.slow = { game: G.games[0] + G.games[1], at: G.score[0] + G.score[1], who: G.server }; }

  // After a point: the next serve, the next game, or the end. A match is the best of 3 games.
  function next(G) {
    if (!G.over) return startServe(G);
    G.games[G.score[0] > G.score[1] ? 0 : 1]++; G.over = false;
    if (Math.max(...G.games) === 2) { G.phase = 'over'; G.events.push({ type: 'over' }); return; }
    G.score = [0, 0]; G.time = 0; startServe(G);
  }

  function startServe(G) {
    G.server = serverOf(G); G.phase = 'serve'; G.P.want = null; G.P.serve = false; G.timer = 0; G.rally = 0; G.heat = 0; G.mine = 0; G.C.plan = G.P.plan = null;
    G.ball.vx = G.ball.vy = G.ball.vz = G.ball.wx = G.ball.wy = G.ball.wz = 0;
    G.events.push({ type: 'serve', who: G.server });
  }

  // Online (G.remote, see net.js), the player the ball is flying to is the one who judges it, so nobody waits on the connection to swing.
  const theirs = G => G.remote && G.hitter === 0;
  function point(G, who, why) { if (G.phase === 'rally' && !theirs(G)) award(G, who, why); }
  function award(G, who, why) {
    G.score[who]++; G.best = Math.max(G.best, G.rally); G.phase = 'point'; G.timer = 0;
    const [a, b] = G.score, over = Math.max(a, b) >= 11 && Math.abs(a - b) >= 2;
    G.events.push({ type: 'point', who, why, over });
    G.over = over;
    if (G.remote) G.remote.tell('point', { who, why });
  }
  function dead(G) { if (G.landed) point(G, G.hitter, 'Not returned'); else point(G, 1 - G.hitter, G.touched ? 'Into the net' : 'Out'); } // it touched the floor or a wall
  function callLet(G, late) { G.phase = 'let'; G.timer = 0; G.events.push({ type: 'let', late }); if (G.remote) G.remote.tell('let'); }

  function hit(G, who, s) {
    const b = G.ball, dir = who ? 1 : -1, serve = G.phase === 'toss';
    const spin = s.back ? -260 : s.power ? 520 : 380, w = [dir * spin * (serve ? 0.4 : 1), s.side || 0, 0];
    const tx = clamp(s.ax, -1, 1) * 0.54, tz = dir * (s.back ? 0.78 : 0.98);
    let v = serve ? solveServe(b, dir, tx, tz, w) : null;
    if (!v) v = solve(b, tx, tz, w, s.T * Math.max(1, (Math.abs(b.z) + 0.98) / 2.7) ** 0.7); // a shot from deeper takes longer to arrive
    // Incoming spin kicks off the rubber: backspin drags the return down, topspin lifts it.
    const kick = serve ? 0 : clamp(b.wx * -dir, -300, 300) * 0.0006;
    const e = serve ? s.err * 0.3 : s.err; if (serve && overtime(G)) expedite(G);
    b.vx = v[0] + randn() * e; b.vy = v[1] + kick + randn() * e * 0.6; b.vz = v[2] * (1 + randn() * e * 0.12);
    b.wx = w[0]; b.wy = w[1]; b.wz = w[2];
    struck(G, who, s, serve);
  }
  function struck(G, who, s, serve) { // the ball has just left a bat
    const b = G.ball, dir = who ? 1 : -1, q = who ? G.C : G.P; Object.assign(q, { sw: CONTACT, hit: true, back: !!s.back, power: !!s.power, serve, cx: b.x, cy: b.y, cz: b.z });
    G.hitter = who; G.serving = serve; G.own = false; G.landed = 0; G.touched = false; G.phase = 'rally'; G.rally++;
    if (!serve) G.heat = clamp(G.heat + (s.back ? -0.3 : s.power ? 0.3 : 0.12), 0, 1);
    G.events.push({ type: 'hit', who, back: s.back, power: s.power, timing: s.timing });
    G.P.plan = who ? spot(b, 1, depth(G, b) - 0.12, false) : null;
    if (who === 0) { G.C.plan = spot(b, -1, depth(G, b), false); learn(G, G.C.plan ? G.C.plan.x : 0); } else G.C.plan = null;
    if (G.remote) G.remote.tell('hit', { back: !!s.back, power: !!s.power, serve });
  }

  // input: mx (move sideways; depth and leaps are automatic), ax (aim), swing (just pressed), back, power, toss (just pressed)
  function step(G, I) {
    const { P, C, ball: b } = G, lv = LEVELS[G.level];
    if (G.phase === 'over') return;
    G.timer += DT; G.time += DT;
    fall(P); if (!G.remote) fall(C);
    if (!leaping(P)) {
      const to = I.mx * (P.leap ? 1.3 : 2.7);
      P.vx = toward(P.vx, to, (to ? 20 : 26) * DT); slide(P, 1.5);
    }
    if (P.plan) {
      P.plan.t -= DT;
      const gap = P.plan.x - P.x, t = P.plan.t;
      if (!P.leap && I.mx * gap > 0 && mustLeap(gap, t, 2.7, 1.3, 0.3)) leap(P, gap, t);
      if (!P.leap && I.mx * gap > 0 && mustDive(gap, t, 1.5, 2.4)) dive(P, gap, t);
    }
    if (G.phase !== 'serve' && !floored(P)) glide(P, 'z', G.phase !== 'rally' ? 1.75 : P.plan ? clamp(P.plan.z + 0.12, 0.95, 2.85) : depth(G, b), 2.6, 14);
    for (const q of [P, C]) if (q.sw >= 0 && (q.sw += DT) > SWING) q.sw = -1;
    if (I.swing && G.phase !== 'toss' && !floored(P) && (P.sw < 0 || P.sw > AGAIN)) Object.assign(P, { sw: 0, back: I.back, power: I.power, hit: false, serve: false });

    if (G.phase === 'serve') {
      const q = G.server ? C : P, s = G.server ? -1 : 1;
      glide(P, 'z', 1.75, 2, 10); if (!G.remote) glide(C, 'z', -1.75, 2, 10);
      if (Math.abs(q.x) > 0.6) { q.x = toward(q.x, 0, 3 * DT); q.vx = 0; }
      b.x = q.x - s * 0.12; b.y = 1; b.z = q.z - s * 0.06;
      if (!G.remote) glide(C, 'x', C.home = G.server ? -0.35 : ready(G) * 0.6, 1.5, 8);
      if (G.server ? (G.remote ? G.remote.toss : G.timer > 1.1) : I.toss) { G.phase = 'toss'; G.timer = 0; b.vy = 3.4; if (G.remote) G.remote.tossed(G.server); }
      return;
    }
    if (G.phase === 'toss') {
      b.vy -= 9.81 * DT; b.y += b.vy * DT;
      if (G.server === 0) {
        // A press at any point in the toss counts: the swing waits for the ball to drop into range.
        if (I.swing) P.want = { ax: I.ax, back: I.back };
        if (P.want && b.vy < 0 && b.y < 1.2 && (P.sw < 0 || P.sw > AGAIN)) Object.assign(P, { sw: 0, back: P.want.back, power: false, hit: false, serve: true });
        if (P.want && P.serve && !P.hit && (P.sw >= 0.06 || b.y < 0.88))
          hit(G, 0, { ax: I.ax || P.want.ax, back: P.want.back || I.back, side: I.mx * 90, err: 0.2, T: 0.5 });
        else if (b.y < 0.85) award(G, 1, 'Missed the serve'); // once it is tossed the ball is in play
      } else if (G.remote) { b.y = Math.max(b.y, R); if (G.timer > 2) startServe(G); // their hit, or their miss, arrives by itself
      } else if (b.vy < 0 && b.y < 0.98) {
        hit(G, 1, { ax: Math.random() * 2 - 1, back: Math.random() < 0.4, err: lv.err, T: lv.T });
      }
      return;
    }

    const e = advance(b, theirs(G) && G.phase === 'rally' ? DT * G.remote.pace : DT);
    if (e) G.events.push({ type: e, x: b.x, z: b.z });
    if (G.phase === 'rally' && overtime(G) && !theirs(G)) { expedite(G); callLet(G, true); }
    if (G.phase === 'rally') {
      const h = G.hitter, o = 1 - h;
      if (e === 'net' || e === 'tape') { G.touched = true; if (h === 0 && C.plan) C.plan = spot(b, -1, depth(G, b), false); if (h) P.plan = spot(b, 1, depth(G, b) - 0.12, false); }
      if (e === 'table') {
        const side = b.z > 0 ? 0 : 1;
        if (G.serving && !G.own) { if (side === h) G.own = true; else point(G, o, 'Serve missed the first bounce'); }
        else if (side === h) { if (G.landed) point(G, h, 'Not returned'); else point(G, o, G.touched ? 'Into the net' : 'Short'); } // a good shot may spin back over the net
        else if (++G.landed === 2) point(G, h, 'Double bounce');
        else if (G.serving && G.touched) { if (!theirs(G)) callLet(G); }
        else if (G.slow && G.rally === 26) point(G, h, '13 returns'); // only the receiver's 13th is shot 26
        else if (h === 0) C.plan = spot(b, -1, depth(G, b), true);
        else P.plan = spot(b, 1, depth(G, b) - 0.12, true);
      } else if (e === 'floor' || Math.abs(b.z) > 7 || Math.abs(b.x) > 5) dead(G);
    }
    if (G.phase === 'let' && G.timer > 1.1) return startServe(G);
    if (G.phase === 'point' && G.timer > (G.over ? 3 : 1.7)) return next(G);
    if (G.phase !== 'rally') return;

    if (G.hitter === 1 && G.landed === 1) {
      const past = b.z - (P.z - 0.12), dx = Math.abs(b.x - P.x), far = diving(P), power = I.power && !far;
      if (!P.hit && P.sw >= 0 && P.sw < 0.22 && past >= 0 && past < 0.5 && dx < (far ? SPAN : REACH) && b.y > 0.3 && b.y < 1.9) {
        const d = P.sw - past / Math.max(1, b.vz) - CONTACT, off = clamp(Math.abs(d) / 0.13, 0, 1);
        hit(G, 0, {
          ax: I.ax, back: I.back || P.back, power, side: I.mx * 110, T: I.back || P.back ? 0.62 : far ? 0.54 : power ? 0.27 : 0.42,
          err: 0.06 + 0.3 * off * off + 0.12 * dx / REACH + (power ? 0.08 : 0) + (far ? 0.45 : P.leap ? 0.05 : 0), timing: off < 0.4 ? 'Clean' : d > 0 ? 'Early' : 'Late',
        });
        return;
      }
    }
    if (G.remote) { if (C.plan) C.plan.t -= DT * G.remote.pace; return; }
    if (G.hitter === 0) {
      if ((C.wait -= DT) > 0) { if (!leaping(C)) glide(C, 'x', C.home, lv.speed, 22); if (!floored(C)) glide(C, 'z', -depth(G, b), 2.6, 14); return; }
      const p = C.plan;
      const off = p && p.x > 0.1 ? 0.26 : 0; // stand square to balls on the rival's backhand side, instead of running round them
      const gap = p ? p.x - off - C.x : -C.x;
      if (p && !C.leap && mustLeap(gap, p.t, lv.speed, lv.leap, 0.12)) leap(C, gap, p.t);
      if (p && !C.leap && lv.dive && mustDive(gap, p.t, lv.leap, lv.dive)) dive(C, gap, p.t);
      if (!leaping(C)) glide(C, 'x', C.x + gap, lv.speed * (C.leap ? 0.5 : 1), 22);
      if (!floored(C)) glide(C, 'z', p ? p.z : -1.75, 2.6, 14);
      if (p && (p.t -= DT) < 0.09 && (C.sw < 0 || C.sw > AGAIN) && !floored(C) && Math.abs(C.x - b.x) < (diving(C) ? 1.4 : 0.6)) { Object.assign(C, { sw: 0, hit: false, serve: false }); C.back = p.y < 0.86 || (b.wx > 60 && Math.random() < 0.5); C.power = !C.back && p.y > 0.98 && C.will && !diving(C); }
      if (p && p.t <= 0 && G.landed === 1) {
        const far = diving(C), dx = Math.abs(C.x + (far ? 0 : off) - b.x); C.plan = null;
        if (dx < (far ? SPAN : 0.34)) {
          const power = !C.back && b.y > 0.98 && C.will && !far;
          const ax = Math.random() < lv.smart + 0.4 * C.set ? -Math.sign(P.x) * (0.6 + Math.random() * 0.4) : Math.random() * 1.6 - 0.8;
          hit(G, 1, { ax, back: C.back, power, side: randn() * 40, err: lv.err * (1 + G.rally * 0.03) * (1 - 0.45 * C.set) + dx * 0.4 + (power ? 0.05 : 0), T: C.back || far ? 0.66 : power ? lv.T * 0.72 : lv.T });
        }
      }
    } else { if (!leaping(C)) glide(C, 'x', C.home = ready(G), lv.back, 12); if (!floored(C)) glide(C, 'z', -depth(G, b), 2, 10); }
  }

  const api = { L, W, TH, NET, R, DT, REACH, CONTACT, SWING, LEVELS, clamp, advance, solve, solveServe, predict, spot, newGame, step, serverOf, startServe, next, expedite, struck, award, callLet, dead };
  if (typeof module !== 'undefined') module.exports = api; else root.TT = api;
})(this);
