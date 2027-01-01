// Who is here, finding an opponent, and the rating. Uses the page's own live room and small database, when this view has them.
const ONLINE = (() => {
  const now = () => performance.now(), int = (v, lo, hi, or) => (Number.isFinite(+v) && v !== null ? Math.round(Math.min(hi, Math.max(lo, +v))) : or);
  const tidy = s => String(s ?? '').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 16).trim();
  const me = { name: 'Player ' + (100 + Math.random() * 900 | 0), rating: 1000, won: 0, lost: 0, best: 0 };
  const take = d => { if (!d) return; me.name = tidy(d.name) || me.name; me.rating = int(d.rating, 100, 3000, me.rating); for (const k of ['won', 'lost', 'best']) me[k] = int(d[k], 0, 1e6, me[k]); };
  let kept = null; try { kept = JSON.parse(localStorage.getItem('me')); } catch {} take(kept);
  const keep = () => { try { localStorage.setItem('me', JSON.stringify(me)); } catch {} }; keep();
  let room = null, id = null, uid = null, row = null, offer = null, game = null, writing = Promise.resolve(), nonce = 0, part = null; // part: leaves the last match's room
  // status: connecting, off (this view cannot play online) or on. seek: null, 'casual' or 'ranked'. saved: false once the shared rating list refuses this player.
  const api = { me, status: 'connecting', seek: null, ready: false, saved: true, top: null, players: [], begin: null, ended: null, change() {} };

  const save = () => { keep(); if (row && api.saved) { const d = { name: me.name, rating: me.rating, won: me.won, lost: me.lost }; writing = writing.then(() => row.set(d)).catch(e => { if (e.code === 'invalid_argument') api.saved = false; console.warn('Rating not shared:', e.message); api.change(); }); } };
  const tell = patch => room && room.presence(patch).catch(() => {});
  const card = () => ({ name: me.name, rating: me.rating });
  const read = p => ({ id: p.peer, by: p.by || null, me: p.sameTab, mode: p.presence.seek === 'casual' || p.presence.seek === 'ranked' ? p.presence.seek : null, at: typeof p.presence.at === 'string' ? p.presence.at : null, busy: !!p.presence.busy, n: int(p.presence.n, 0, 1e6, 0), name: tidy(p.presence.name) || 'Someone', rating: int(p.presence.rating, 100, 3000, 1000) });

  async function connect() {
    if (!window.claude) { api.status = 'off'; api.ready = true; return api.change(); }
    const soon = (p, ms) => Promise.race([p, new Promise(r => setTimeout(r, ms, null))]);
    const [r, db, user] = await Promise.all(['room', 'db', 'user'].map(k => claude.use(k).catch(() => null)));
    if (!r) api.status = 'off';
    else {
      const gone = () => { api.status = 'off'; room = null; api.seek = offer = null; api.players = []; api.change(); };
      room = r; api.status = 'on'; tell(card()); r.onPeers(look, gone);
    }
    api.change();
    uid = user ? await soon(user.id(), 10000) : null;
    if (db) {
      if (uid) { row = db.doc('ratings/' + uid); const s = await soon(row.get().catch(() => null), 10000); if (s && s.exists && !game) { const best = me.best; take(s.data()); me.best = Math.max(best, me.best); keep(); tell(card()); } }
      db.collection('ratings').orderBy('rating', 'desc').limit(10).onSnapshot(q => { api.top = q.docs.map(d => ({ id: d.id, me: d.id === uid, name: tidy(d.data().name) || 'Someone', rating: int(d.data().rating, 100, 3000, 1000), won: int(d.data().won, 0, 1e6, 0), lost: int(d.data().lost, 0, 1e6, 0) })); api.change(); }, () => {});
    } else api.saved = false;
    api.ready = true; api.change();
  }

  function look() {
    if (!room) return;
    const all = room.peers().filter(p => p.kind === 'viewer').map(read), mine = all.find(p => p.me); if (mine) id = mine.id;
    api.players = all; if (api.seek && id) pair(all); api.change();
  }
  // Both sides work out the same partner, both say so, and only then does either of them sit down.
  function pair(all) {
    if (offer) {
      const p = all.find(q => q.id === offer.id);
      if (p && p.at === offer.table) return sit(p);
      if (p && !p.at && now() - offer.t < 4000) return;
    }
    const self = { id, by: uid, mode: api.seek, rating: me.rating };
    const free = all.filter(p => !p.me && p.mode && !p.busy && (!p.at || p.at === LINK.table(p.id, id))), pick = LINK.partner(self, [self, ...free]);
    const table = pick && LINK.table(id, pick); if (table === (offer && offer.table) && !pick) return;
    offer = pick ? { id: pick, table, t: now() } : null; tell({ at: table });
  }
  async function sit(p) {
    const mode = api.seek, o = offer; api.seek = offer = null; tell({ seek: null, busy: true });
    const g = game = { mode, foe: p, room: null, link: null, sent: 0, last: null, gone: 0, over: false }; api.change();
    try {
      g.room = await room.join(o.table); await g.room.presence({ hi: nonce, bye: null, claim: null, s: null });
      for (const t = now(); !other(g); await new Promise(r => setTimeout(r, 50))) if (now() - t > 8000 || game !== g) throw 0;
    } catch { if (g.room) g.room.leave(); if (game === g) { game = null; api.find(mode); } return; } // they never sat down: keep looking
    if (mode === 'ranked') { g.was = { ...me }; me.rating = LINK.elo(me.rating, p.rating, false); me.lost++; save(); } // counted as a loss until it is finished, so closing the page does not dodge one
    g.link = api.begin({ mode, name: p.name, rating: p.rating, side: id < p.id ? 0 : 1, first: ((nonce + p.n) % 2 === 0) === (id < p.id) ? 0 : 1 });
  }
  const other = g => g.room.peers().find(q => q.peer === g.foe.id && q.presence.hi === g.foe.n);

  api.find = mode => { if (!room || game || (mode === 'ranked' && !api.ready)) return; if (part) part(); api.seek = mode; offer = null; nonce = Math.random() * 1e6 | 0; tell({ seek: mode, at: null, busy: false, n: nonce, ...card() }); look(); };
  api.cancel = () => { if (!api.seek) return; api.seek = offer = null; tell({ seek: null, at: null }); api.change(); };
  api.waiting = () => !!game && !game.link;
  api.tick = () => { // every frame of a match
    const g = game, t = now(); if (!g || !g.link || g.over) return;
    const away = t - (g.tick || t); g.tick = t; if (away > 7000) return api.ended('lost'); // this tab was hidden so long that the other side has already been given the match
    if (t - g.sent > 32) { g.sent = t; g.room.presence({ s: g.link.state() }).catch(() => {}); }
    const p = other(g);
    if (p && p !== g.last) { g.last = p; g.gone = 0; if (p.presence.s) g.link.hear(p.presence.s); }
    if (!p) g.gone = g.gone || t;
    if (p && p.presence.claim) return api.ended('lost'); // they waited, gave up and took the match
    if ((p && p.presence.bye) || (g.gone && t - g.gone > 4000) || g.link.quiet() > 8000) { g.claim = !(p && p.presence.bye); api.ended(room && room.connected() && g.room.connected() ? 'left' : 'lost'); }
  };
  // The match is over. Returns what happened to the rating.
  api.finish = won => {
    const g = game; if (!g) return ''; let text = '';
    if (g.was) { const from = g.was.rating; if (won) { me.rating = LINK.elo(from, g.foe.rating, true); me.won++; me.lost--; save(); } const d = me.rating - from; text = `Rating ${me.rating} (${d < 0 ? '−' : '+'}${Math.abs(d)}).`; }
    g.over = true; g.room.presence({ s: g.link.state(), claim: won && g.claim ? true : null }).catch(() => {}); // stay a while, so the last point, or the claim, reaches them
    const go = part = () => { clearTimeout(wait); if (part === go) part = null; g.room.leave(); }, wait = setTimeout(go, g.claim ? 15000 : 2000);
    game = null; tell({ busy: false, at: null, ...card() }); api.change(); return text;
  };
  api.leave = () => { if (game && game.room) game.room.presence({ bye: true }).catch(() => {}); return api.finish(false); };
  api.named = (s = me.name) => !!tidy(s) && !/^player ?\d*$/i.test(tidy(s)); // false until they have chosen a name of their own
  api.rename = s => { me.name = tidy(s) || me.name; if (me.won + me.lost) save(); else keep(); tell(card()); api.change(); };
  api.rally = n => { if (n > me.best) { me.best = n; keep(); api.change(); } };
  setInterval(() => { if (api.seek) look(); }, 500);
  connect().catch(e => { console.warn('Online play:', e); if (!room) api.status = 'off'; api.ready = true; api.change(); });
  return api;
})();
