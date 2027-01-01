// The main menu: profile, play cards, players, room. game.js starts matches, online.js knows the people.
const MENU = (() => {
  const $ = id => document.getElementById(id), el = (tag, cls, ...kids) => { const n = document.createElement(tag); if (cls) n.className = cls; n.append(...kids); return n; };
  const person = (p, side, i) => el('li', p.me ? 'you' : '', ...(i === undefined ? [] : [el('i', '', String(i + 1))]), el('span', '', p.name + (p.me ? ' (you)' : '')), el('em', '', side), el('strong', '', String(p.rating)));
  let was = '';
  const greet = () => { $('title').textContent = `Welcome, ${ONLINE.me.name}`; };
  function draw() {
    const o = ONLINE, me = o.me, t = LINK.tier(me.rating), key = JSON.stringify([o.status, o.seek, o.ready, o.saved, o.top, o.players, me, o.waiting(), o.hint]); if (key === was) return; was = key; // players' presence changes often, the menu rarely
    if ($('menu').classList.contains('login') === o.named()) { $('menu').classList.toggle('login', !o.named()); greet(); } // no name yet: the sign-in page covers the menu
    $('tier').textContent = t.name; $('rating').textContent = me.rating; if (document.activeElement !== $('name')) $('name').value = me.name;
    $('next').textContent = t.next ? `${t.next[0] - me.rating} to ${t.next[1]}` : 'Top rank'; $('bar').style.width = t.part * 100 + '%';
    $('won').textContent = me.won; $('lost').textContent = me.lost; $('best').textContent = me.best; $('rate').textContent = me.won + me.lost ? Math.round(100 * me.won / (me.won + me.lost)) + '%' : '–';
    for (const mode of ['casual', 'ranked']) {
      const b = $(mode), on = o.seek === mode; b.disabled = o.status !== 'on' || o.waiting() || (mode === 'ranked' && !o.ready); b.classList.toggle('seek', on);
      b.lastChild.nodeValue = on ? 'Cancel search' : o.waiting() ? 'Starting…' : 'Find a match';
    }
    $('net').textContent = o.status === 'connecting' ? 'Connecting…' : o.status === 'off' ? 'Online play could not connect. Reload the page to try again.' : o.seek ? (o.players.length < 2 ? o.hint || 'Searching. Nobody else is here yet, so keep this open or invite a friend.' : `Searching for a ${o.seek} match…`) : '';
    $('count').textContent = o.players.length || '';
    $('people').replaceChildren(...(o.players.length ? o.players.slice(0, 12).map(p => person(p, p.busy ? 'Playing' : p.mode ? 'Looking' : ''))
      : [el('li', 'none', o.status === 'off' ? 'Not connected' : 'Connecting…')]));
    const top = o.top || [], none = () => el('li', 'none', o.top ? 'No ranked matches yet. Win one to take first place.' : 'The leaderboard appears when you are online.');
    $('top').replaceChildren(...(top.length ? top.slice(0, 3).map((p, i) => person(p, '', i)) : [none()]));
    $('board').replaceChildren(...(top.length ? top.map((p, i) => person(p, `${p.won} won, ${p.lost} lost`, i)) : [none()]));
  }
  // Settings, remembered in this browser. Volumes run 0 to 100, and 70 is the mix the game was balanced at.
  const set = { music: 70, fx: 70, gfx: 'auto', focus: true, intro: true };
  try { const s = JSON.parse(localStorage.getItem('settings')) || {}; for (const k in set) if (typeof s[k] === typeof set[k]) set[k] = s[k]; } catch {}
  for (const k of ['music', 'fx']) set[k] = Math.min(100, Math.max(0, Number.isFinite(set[k]) ? set[k] : 70));
  const QUALITY = { auto: -1, high: 0, medium: 2, low: 5 }; if (!Object.hasOwn(QUALITY, set.gfx)) set.gfx = 'auto'; // steps in gfx.js; auto starts high and steps down only if the game slows
  const show = () => { for (const k of ['music', 'fx']) { $('set-' + k).value = set[k]; $('out-' + k).textContent = set[k] ? set[k] + '%' : 'Off'; } for (const k of ['focus', 'intro']) $('set-' + k).checked = set[k]; for (const q in QUALITY) $('gfx-' + q).setAttribute('aria-pressed', q === set.gfx); };
  const change = (k, v) => { set[k] = v; show(); try { localStorage.setItem('settings', JSON.stringify(set)); } catch {} api.changed(k); };
  for (const k of ['music', 'fx']) { $('set-' + k).addEventListener('input', e => change(k, +e.target.value)); $('set-' + k).addEventListener('change', () => api.changed(k + ' done')); }
  for (const k of ['focus', 'intro']) $('set-' + k).addEventListener('change', e => change(k, e.target.checked));
  for (const q in QUALITY) $('gfx-' + q).addEventListener('click', () => change('gfx', q));
  show();
  const TABS = ['home', 'ranks', 'help', 'set'];
  function tab(name) { for (const k of TABS) { $('v-' + k).hidden = k !== name; $('d-' + k).setAttribute('aria-pressed', k === name); } }
  for (const k of TABS) $('d-' + k).addEventListener('click', () => tab(k));
  $('all').addEventListener('click', () => tab('ranks')); $('ask').addEventListener('click', () => tab('help'));
  const seek = mode => (ONLINE.seek === mode ? ONLINE.cancel() : ONLINE.find(mode));
  for (const mode of ['casual', 'ranked']) $(mode).addEventListener('click', () => seek(mode));
  $('name').addEventListener('change', e => { ONLINE.rename(e.target.value); e.target.value = ONLINE.me.name; }); $('name').addEventListener('keydown', e => { if (e.key === 'Enter') e.target.blur(); });
  $('login').addEventListener('submit', e => { e.preventDefault(); const s = $('nick').value, ok = ONLINE.named(s); $('oops').textContent = ok ? '' : 'Choose a name of your own.'; if (ok) ONLINE.rename(s); else $('nick').focus(); });
  const api = { greet, tab, seek, set, quality: () => QUALITY[set.gfx], changed() {} };
  ONLINE.change = draw; draw(); tab('home');
  return api;
})();
