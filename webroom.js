// Website only: gives online.js the live room it gets from Claude elsewhere. Browsers find each other through public relays
// (Trystero, MIT), then talk directly. That shows players each other's internet address, so nothing connects until someone looks for a match.
// shortcut: everyone looking connects to everyone else, which suits a few dozen players; add Trystero's scale() plugin beyond that.
// shortcut: no TURN relay, so some strict networks cannot connect; add turnConfig with a hosted service if players report it.
(() => {
  const LOBBY = '', rooms = {}, seen = new Map(); // seen: everyone connected, by their verified id
  let self = 'me', net = null, action = null, lost = () => {}, fade = 0;
  const hint = (text, ms) => { clearTimeout(fade); ONLINE.hint = text; ONLINE.change(); if (ms) fade = setTimeout(hint, ms, ''); }; // why nobody shows up, in the menu
  const entry = (peer, by, presence) => ({ peer, by, sameTab: peer === self, kind: 'viewer', presence });
  const other = name => name.slice(2).split('-').find(id => id !== self); // a table is named after its two players
  function make(name) {
    const mine = {}, all = new Map(), subs = new Set(); let list = [], due = 0, open = true;
    const up = () => { list = [entry(self, null, { ...mine }), ...all.values()]; subs.forEach(f => f()); };
    const post = to => { if (action && open) action.send({ r: name, p: mine }, to ? { target: to } : {}).catch(() => {}); };
    const send = () => { due = 0; if (!name) post(); else if (seen.has(other(name))) post(other(name)); };
    const again = name ? setInterval(send, 500) : 0; // the other player may sit down a moment after us
    const r = rooms[name] = {
      up, post, heard(id, p) { all.set(id, entry(id, seen.get(id), p)); up(); }, left(id) { if (all.delete(id)) up(); },
      api: {
        name, peers: () => list, connected: () => navigator.onLine,
        async presence(patch) { for (const k in patch) if (patch[k] === null) delete mine[k]; else mine[k] = patch[k]; up(); if (!name && mine.seek) connect(); due ||= setTimeout(send, 30); },
        onPeers(f, gone) { subs.add(f); if (gone) lost = gone; setTimeout(up); },
        async leave() { clearInterval(again); open = false; subs.clear(); delete rooms[name]; },
      },
    };
    up(); return r.api;
  }
  async function connect() {
    if (net) return; net = true;
    try {
      const { joinRoom } = await import('https://cdn.jsdelivr.net/npm/trystero@0.27.1/+esm'), local = /^(localhost|127\.)/.test(location.hostname);
      net = joinRoom({ appId: 'jhowdenduke-design.github.io/long-rally' + (local ? '/test' : ''), identity: local ? 'none' : 'local', maxReceiveBytes: 65536 }, 'lobby-1'); // new number whenever the rules or messages change
      const me = await net.getSelf(); self = me.peerId; action = net.makeAction('state'); rooms[LOBBY].up();
      action.onMessage((m, { peerId, userId }) => {
        if (userId === me.userId) return hint('The game is also open in another tab of this browser. Two tabs in one browser cannot play each other.'); // your own other tabs are not opponents
        if (!m || typeof m.r !== 'string' || !m.p || typeof m.p !== 'object' || JSON.stringify(m.p).length > 4096) return;
        if (m.r !== LOBBY && other(m.r) !== peerId) return; // only the two players at a table may speak there
        seen.set(peerId, userId); if (Object.hasOwn(rooms, m.r)) rooms[m.r].heard(peerId, m.p);
      });
      net.onPeerLeave(({ peerId }) => { hint(''); seen.delete(peerId); for (const k in rooms) rooms[k].left(peerId); });
      net.onPeerJoin(({ peerId }) => rooms[LOBBY].post(peerId), { replay: true });
      net.onError(e => { console.warn('Online play:', e.code || e.message); if (e.code === 'peer-connect-failed') hint('Found a player, but a network, VPN or privacy setting blocked the connection. Still trying.', 60000); if (e.code === 'relay-failed') hint('Could not reach the matchmaking servers. Check your connection, then reload.'); });
      rooms[LOBBY].post();
    } catch (e) { console.warn('Online play:', e); lost(); }
  }
  const lobby = make(LOBBY); lobby.join = async name => rooms[name] ? rooms[name].api : make(name);
  window.claude = { use: async kind => (kind === 'room' ? lobby : null) };
  addEventListener('pagehide', () => { if (net && net.leave) net.leave(); });
  addEventListener('click', async e => {
    const b = e.target.closest('#invite'); if (!b) return; const url = location.origin + location.pathname;
    try { await navigator.clipboard.writeText(url); b.textContent = 'Link copied'; } catch { prompt('Send this link to a friend:', url); }
    setTimeout(() => { b.textContent = 'Invite a friend'; }, 2000);
  });
})();
