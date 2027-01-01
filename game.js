// Rendering, sound and keyboard for Long Rally. Rules and physics live in core.js.
{
const $ = id => document.getElementById(id), { L, W, TH, NET, R, DT, LEVELS, clamp } = TT;
let G = TT.newGame(1), running = false, muted = false, acc = 0, last = 0, msgT = 0, audio = null, net = null, guide = null, ahead = 0, ink = 0, clock = 0;
// Focus mode: on = a rally got intense, dive = camera from third (0) to first person (1), dark = room lights down.
const mood = { on: false, from: 0, dive: 0, dark: 0, beat: 0, close: false }, calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const keys = new Set(), press = { swing: false, toss: false };

/* ---------- scene ---------- */
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.outputEncoding = THREE.LinearEncoding; renderer.toneMapping = THREE.NoToneMapping; // gfx.js tone maps and converts at the end
document.body.prepend(renderer.domElement); GFX.start(renderer);
const { bake, surface, metric, soften } = GFX;
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(60, 1, 0.05, 90);
let home = scene; // where new objects go: each room in turn, then the table, then the scene itself
const lin = c => new THREE.Color(c).convertSRGBToLinear();
const mat = (color, o) => new THREE.MeshStandardMaterial({ color: lin(color), roughness: 0.75, ...o });
const glow = (color, k) => new THREE.MeshBasicMaterial({ color: lin(color).multiplyScalar(k) });
const add = (geo, m, x, y, z, parent = home) => {
  const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; parent.add(o); return o;
};
const box = (w, h, d, m, x, y, z, parent) => add(metric(new THREE.BoxGeometry(w, h, d), 0.5), m, x, y, z, parent);
const still = o => { o.castShadow = false; return o; };
const rod = (r, a, b, m, parent = home) => { // a round bar from a to b
  const o = add(new THREE.CylinderGeometry(r, r, a.distanceTo(b), r < 0.01 ? 6 : 12), m, 0, 0, 0, parent); o.position.copy(a).add(b).multiplyScalar(0.5); o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()); return o;
};

/* Light: soft light from above, and afternoon sun coming in through the tall windows on the left. */
const lamp = (color, k, at, to, half, near, far, spread, bias, share, res = 2048) => {
  const o = new THREE.DirectionalLight(lin(color), k), s = o.shadow; o.position.copy(at); o.target.position.copy(to); scene.add(o, o.target);
  o.castShadow = true; s.mapSize.set(res, res); Object.assign(s.camera, { left: -half, right: half, top: half, bottom: -half, near, far }); s.normalBias = bias; s.bias = -0.0006;
  o.userData.share = share; o.userData.spread = spread * (far - near) / (half * 2); return o; // how much a shadow edge widens over the light's depth range
};
const P3 = (x, y, z) => new THREE.Vector3(x, y, z), SUN = P3(-0.80, 0.50, -0.30).normalize(), DAY = [0.4, 1, 2.6]; // DAY: sun through the gyms' windows
const lamps = [
  lamp('#fff1de', 1.0, P3(0.7, 7.2, 0.5), P3(0, 0, 0), 7, 2.4, 8, 0.28, 0.008, 1),
  lamp('#ffdcae', 4.2, SUN.clone().multiplyScalar(16), P3(0, 0, 0), 7.6, 1, 34, 0.012, 0.02, 0.5, 4096),
];

// Every place: half width, height, half length, overhead light, sunlight, height of the third-person camera and of the focus lamp,
// how far the overhead light leans, and the height its shadows start from: below the ceiling at every corner, above any leap.
// Outdoors (open) also: where the sun or moon is, its colour, and how far a lost ball may roll.
const rooms = [
  { name: 'Loft', x: 4, y: 4.6, z: 6.5, over: 1.0, sun: 4.2, eye: 2.5, lamp: 3.4, lean: 1, lid: 3.7 },
  { name: 'Basement', x: 3.3, y: 2.9, z: 6.2, over: 1.1, sun: 3.2, eye: 2.2, lamp: 2.38, lean: 0.25, lid: 2.6 },
  { name: 'Park', x: 5.5, y: 6, z: 6.6, over: 0.35, sun: 3.3, expose: 0.86, eye: 2.4, lamp: 3.42, lean: 0.3, lid: 3.6, open: true, from: [-0.62, 0.72, 0.30], tint: '#ffe6c2', roam: { x: 9, z: 10.4 }, air: 'birds' },
  { name: 'Rooftop', x: 4.3, y: 6, z: 6.5, over: 1.25, sun: 0.3, film: 0.45, eye: 2.4, lamp: 3.05, lean: 0.3, lid: 3.2, open: true, from: [0.5, 0.7, 0.45], tint: '#a9c0ff', glow: '#ffdcae', air: 'city' },
  { name: 'Club', boost: 4.5, x: 5.5, y: 4.4, z: 6.5, over: 0.95, sun: 4.8, from: DAY, tint: '#ffe9cc', eye: 2.4, lamp: 3.1, lean: 0.3, lid: 3.3, blue: true, roam: { x: 4.2, z: 6.4 }, games: [[-7.6, -3.6, 0], [7.8, -4.4, 0], [-9, -12.8, 0], [-3.4, -12.8, 0], [3.4, -12.8, 0], [9, -12.8, 0]] },
  { name: 'Sports hall', boost: 8, x: 5.5, y: 4.4, z: 6.5, over: 1.0, sun: 3.6, from: DAY, tint: '#ffe9cc', eye: 2.4, lamp: 3.1, lean: 0.3, lid: 3.3, blue: true, roam: { x: 4.2, z: 6.4 }, games: [[-7.8, -4.2, 0], [7.6, -3.4, 0], [-6.4, -13.2, Math.PI / 2], [0, -13.2, Math.PI / 2], [6.4, -13.2, Math.PI / 2]] },
  { name: 'Tennis court', x: 5.5, y: 6, z: 6.6, over: 0.35, sun: 3.3, expose: 0.86, eye: 2.4, lamp: 3.42, lean: 0.3, lid: 3.6, open: true, blue: true, from: [-0.5, 0.75, 0.42], tint: '#ffe6c2', roam: { x: 10, z: 7.8 }, air: 'birds', games: [[-6.7, -2.9, 0.3], [6.9, -4.2, -0.25], [-3.9, -13.6, 0.12], [4.6, -14.6, 1.25], [-7.6, -19.5, -0.5]] },
];
let here = 0, street; // street: the view from the indoor windows
function light(n) {
  const r = rooms[n], c = lamps[0].shadow.camera; here = n; lamps[0].intensity = r.over; lamps[1].intensity = r.sun; lamps[0].color.copy(lin(r.glow || '#fff1de')); if (r.env) scene.environment = r.env;
  lamps[0].position.set(0.7 * r.lean, 7.2, 0.5 * r.lean); c.near = 7.2 - r.lid; c.far = 8; c.updateProjectionMatrix();
  const s = lamps[1], half = r.open ? 13 : 7.6; s.position.copy(r.from ? P3(...r.from).normalize() : SUN).multiplyScalar(16); s.color.copy(lin(r.tint || '#ffdcae')); s.userData.spread = r.open ? 0.015 : 0.012 * 33 / 15.2; // gfx.js reads an edge under .02 as outdoors
  Object.assign(s.shadow.camera, { left: -half, right: half, top: half, bottom: -half }); s.shadow.camera.updateProjectionMatrix(); street.visible = !r.open;
}

// An unseen sheet high over a place that only stops sunlight: leaves above the courts, wall between the hall's windows.
// body: float open(vec2 g), above 0 where light gets through to the ground at g (metres).
const wind = { value: 0 };
const veil = (y, from, body, wall) => { // wall: stands upright at this z instead
  const o = add(new THREE.PlaneGeometry(60, 60).rotateX(wall ? 0 : -Math.PI / 2), new THREE.ShaderMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false, colorWrite: false, vertexShader: 'void main() { gl_Position = vec4(2., 2., 2., 1.); }', fragmentShader: 'void main() { gl_FragColor = vec4(0.); }' }), 0, y, wall || 0);
  o.customDepthMaterial = new THREE.ShaderMaterial({ uniforms: { wind }, vertexShader: `varying vec2 g; void main() { vec4 w = modelMatrix * vec4(position, 1.); g = w.xz - vec2(${(from[0] / from[1]).toFixed(4)}, ${(from[2] / from[1]).toFixed(4)}) * w.y; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: '#include <packing>\nvarying vec2 g; uniform float wind;\n' + GFX.NOISE + body + '\nvoid main() { if (open(g) > 0.) discard; gl_FragColor = packDepthToRGBA(gl_FragCoord.z); }' });
};
// Leaf shade everywhere but on the table and the strip the ball crosses, where the light stays even.
const LEAVES = `float open(vec2 g) {
  vec2 p = g + .05 * vec2(sin(wind * .9 + g.y * 1.3), sin(wind * .7 + g.x * 1.7));
  float big = vn(p * .42 + 7.) * .6 + vn(p * 1.05) * .4, fine = vn(mat2(.8, .6, -.6, .8) * p * 5.5) * .6 + vn(p * 12.) * .4;
  float cover = smoothstep(.36, .66, big) * smoothstep(1., 1.7, length(g / vec2(1.35, 2.2))); return fine - cover * .74; }`;

/* Surfaces */
const WOOD = `
vec3 plank(vec2 q, float id, vec3 a, vec3 b) { // q in metres, grain along y
  float bend = vn(q * vec2(9., 1.3) + id * 37.) + .5 * vn(q * vec2(24., 3.) + id * 11.);
  float rings = .5 + .5 * sin((q.x * 90. + bend * 13. + id * 40.) * (1. + .6 * id));
  float fibre = vn(q * vec2(850., 9.) + id * 91.), pore = smoothstep(.72, .95, vn(q * vec2(620., 26.) + id * 17.)), cloud = vn(q * vec2(5., 1.1) + id * 53.);
  float k = .16 + rings * .3 + fibre * .22 + cloud * .26; return mix(a, b, k) * (1. - pore * .22);
}`;
const planks = mat('#ffffff', surface(2048, 3.36, 4.8, WOOD + `
void surf(vec2 uv, out vec3 c, out float r, out float h) {
  float bx = floor(uv.x * 24.), ly = uv.y * 4. + hash(vec2(mod(bx, 24.), 7.)), id = hash(vec2(mod(bx, 24.), mod(floor(ly), 4.) + 40.)), tone = hash(vec2(id * 999., 3.));
  vec2 f = vec2(fract(uv.x * 24.) * .14, fract(ly) * 1.2);
  c = plank(f + id * 3., id, mix(vec3(.60, .36, .215), vec3(.73, .47, .29), tone), mix(vec3(.36, .185, .10), vec3(.50, .285, .16), tone));
  float gap = min(min(f.x, .14 - f.x), min(f.y, 1.2 - f.y)) * 1000., seam = smoothstep(.2, 1.7, gap), worn = fbm(uv, vec2(7.));
  c *= mix(.34, 1., seam); r = .34 + .20 * worn + .08 * vn(f * vec2(500., 12.) + id * 9.) + (1. - seam) * .4;
  h = seam * .6 + (id - .5) * .08 * smoothstep(1., 9., gap) + vn(f * vec2(500., 12.) + id * 9.) * .02;
}`));
const BRICK = 1.8, CAST = 2.4; // tile sizes in metres
const bricks = mat('#ffffff', surface(2048, BRICK, BRICK, `
void surf(vec2 uv, out vec3 c, out float r, out float h) {
  vec2 j = (vec2(fbm(uv, vec2(60.)), fbm(uv + .4, vec2(60.))) - .5) * .006; vec2 p = (uv + j / 1.8) * vec2(8., 24.); float row = floor(p.y); p.x += .5 * mod(row, 2.);
  vec2 k = vec2(mod(floor(p.x), 8.), mod(row, 24.)), f = fract(p) * vec2(.225, .075); float a = hash(k), b = hash(k + 31.), g = hash(k + 77.);
  float e = min(min(f.x, .225 - f.x), min(f.y, .075 - f.y)) * 1000., body = smoothstep(4., 7.5, e + (fbm(uv, vec2(180.)) - .5) * 4.);
  float grain = fbm(uv, vec2(220.)), blot = fbm(uv + a, vec2(26., 40.));
  vec3 q = mix(vec3(.60, .40, .33), vec3(.71, .52, .43), a); q = mix(q, vec3(.49, .355, .335), step(.76, b)); q = mix(q, vec3(.79, .67, .56), step(.86, g)); // mostly red, some burnt, some pale
  q *= .72 + .5 * blot + .22 * (grain - .5); q = mix(q, vec3(.74, .69, .62), smoothstep(.60, .74, fbm(uv + .7, vec2(9., 14.))) * smoothstep(.40, .62, grain) * .6); // old limewash
  vec3 mortar = vec3(.74, .70, .64) * (.72 + .5 * grain);
  c = mix(mortar, q, body); r = .93; h = body * (5. + 2.5 * a) + blot * 1.6 * body + grain * 1.3;
}`));
const concrete = mat('#ffffff', surface(2048, CAST, CAST, `
void surf(vec2 uv, out vec3 c, out float r, out float h) {
  vec2 m = uv * vec2(2., 1.); float id = hash(floor(m) + 5.); vec2 f = fract(m) * vec2(1.2, 2.4), t = abs(abs(f - vec2(.6, 1.2)) - vec2(.32, .72));
  float big = fbm(uv, vec2(3.)), mid = fbm(uv + .3 * big, vec2(12., 8.)), fine = fbm(uv, vec2(150.)), joint = smoothstep(.5, 3., min(min(f.x, 1.2 - f.x), min(f.y, 2.4 - f.y)) * 1000.);
  float hole = smoothstep(.013, .010, length(t)), ring = smoothstep(.030, .012, length(t)), pit = smoothstep(.80, .90, tn(uv, vec2(230.))) * smoothstep(.5, .7, tn(uv + .2, vec2(20.))), drip = smoothstep(.55, .8, tn(uv, vec2(70., 3.))) * mid;
  c = vec3(.90, .89, .87) * (.84 + .20 * id * .4 + .30 * mid + .10 * (fine - .5)) - drip * .06; c *= mix(.62, 1., joint) * (1. - .75 * hole - .12 * ring) * (1. - .3 * pit);
  r = .82 + .12 * mid; h = joint * 1.6 + mid * 1.2 + fine * .35 - hole * 14. - pit * 1.4;
}`));
const slatWood = surface([512, 1024], 0.6, 2.4, WOOD + `
void surf(vec2 uv, out vec3 c, out float r, out float h) {
  float q = vn(uv * vec2(400., 20.)); c = plank(uv * vec2(.6, 2.4), .37, vec3(.56, .37, .235), vec3(.33, .195, .115)); r = .50 + .16 * q; h = q * .12 + lum(c) * .25;
}`);
const powder = surface(256, 0.5, 0.5, `void surf(vec2 uv, out vec3 c, out float r, out float h) { h = tn(uv, vec2(128.)) * .08 + tn(uv, vec2(64.)) * .06; c = vec3(1.); r = .9 + .1 * tn(uv, vec2(9.)); }`);
const steel = mat('#34383d', { roughnessMap: powder.roughnessMap, normalMap: powder.normalMap, roughness: 0.62, metalness: 0 }), chrome = mat('#b9bcc0', { roughness: 0.28, metalness: 1 });
const weave = surface(512, 0.12, 0.12, `void surf(vec2 uv, out vec3 c, out float r, out float h) {
  vec2 p = uv * 64.; float over = step(.5, fract((floor(p.x) + floor(p.y)) * .5)); vec2 f = abs(fract(p) - .5); float t = mix(1. - f.x * 1.6, 1. - f.y * 1.6, over);
  c = vec3(.72 + .28 * t) * (.9 + .1 * tn(uv, vec2(64.))); r = .95; h = t * .4; }`);
const hide = surface(1024, 0.8, 0.8, `void surf(vec2 uv, out vec3 c, out float r, out float h) {
  float big = fbm(uv, vec2(4.)), a = fbm(uv + big * .06, vec2(26.)), crease = 1. - smoothstep(0., .07, abs(a - .5)), pebble = fbm(uv, vec2(120.)), wear = smoothstep(.48, .75, fbm(uv + .4, vec2(6.)));
  c = mix(vec3(.30, .165, .105), vec3(.47, .285, .18), wear * .8 + pebble * .2) * (.85 + .3 * pebble) * (1. - crease * .22); r = .46 + .2 * wear + .1 * pebble; h = pebble * .35 - crease * .5 + big * 2.; }`);
const slateRug = surface(1024, 1.2, 1.2, `void surf(vec2 uv, out vec3 c, out float r, out float h) { // grey felt squares sewn together
  vec2 k = floor(uv * 2.), f = fract(uv * 2.) * .6; float id = hash(k + 3.), fuzz = fbm(uv, vec2(260.)), cloud = fbm(uv + id, vec2(5.)), seam = smoothstep(1., 7., min(min(f.x, .6 - f.x), min(f.y, .6 - f.y)) * 1000.);
  c = vec3(.40, .41, .42) * (.72 + .42 * id) * (.72 + .5 * cloud) * (.8 + .4 * fuzz) * mix(.6, 1., seam); r = .96; h = fuzz * 1.1 + seam * 1.4; }`);
const black = mat('#141517', { roughness: 0.85 }), oak = mat('#ffffff', { ...slatWood }), leather = mat('#ffffff', { ...hide }), white = mat('#d9d4ca', { roughness: 0.8, normalMap: powder.normalMap });

/* Loft: brick and cast concrete, tall steel windows on the left, stairs up to a sleeping deck at the back */
rooms[0].group = home = new THREE.Group(); scene.add(home);
const RX = GFX.ROOM.x, RZ = GFX.ROOM.z, TOP = GFX.ROOM.y;
const block = (w, h, d, m, size, x, y, z, parent) => add(metric(new THREE.BoxGeometry(w, h, d), size), m, x, y, z, parent);
const plain = (w, d, m, y, tx, ty) => { const g = new THREE.PlaneGeometry(w, d), u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * w / tx, u.getY(i) * d / ty); const o = still(add(g, m, 0, y, 0)); o.rotation.x = -Math.PI / 2; return o; };
// Stuffed shapes: a box whose edges are rounded by r and whose faces swell by puff.
const soft = (w, h, d, r, m, x, y, z, parent, puff = 0, k = 14) => {
  const g = new THREE.BoxGeometry(w, h, d, k, k, k), p = g.attributes.position, v = P3(0, 0, 0), c = P3(0, 0, 0), half = P3(w / 2, h / 2, d / 2); metric(g, 0.8);
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const q = v.clone().divide(half); c.set(clamp(v.x, r - half.x, half.x - r), clamp(v.y, r - half.y, half.y - r), clamp(v.z, r - half.z, half.z - r)); v.sub(c).normalize().multiplyScalar(r).add(c); v.y += Math.sign(q.y) * puff * Math.max(0, (1 - q.x * q.x) * (1 - q.z * q.z)) * Math.abs(q.y); p.setXYZ(i, v.x, v.y, v.z); }
  g.computeVertexNormals(); // the six sides do not share points, so join their normals along the edges
  const n = g.attributes.normal, seen = new Map(); for (let i = 0; i < p.count; i++) { const k = [p.getX(i), p.getY(i), p.getZ(i)].map(a => Math.round(a * 1e4)).join(); if (!seen.has(k)) seen.set(k, []); seen.get(k).push(i); }
  for (const set of seen.values()) { v.set(0, 0, 0); for (const i of set) v.add(c.fromBufferAttribute(n, i)); v.normalize(); for (const i of set) n.setXYZ(i, v.x, v.y, v.z); }
  return add(g, m, x, y, z, parent);
};
plain(RX * 2 + 0.2, RZ * 2 + 0.2, planks, 0, 3.36, 4.8);
box(3.9, 0.012, 5.9, mat('#ffffff', { ...slateRug }), 0, 0.006, 0); metric(home.children[home.children.length - 1].geometry, 1.2);

// Glass adds what it reflects and takes a little away from what is behind it.
const glass = new THREE.MeshStandardMaterial({ color: 0, roughness: 0.06, transparent: true, opacity: 0.12, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, envMapIntensity: 0.5 });
// wins: where along the wall its windows are centred. They are real openings with deep brick reveals and steel frames.
const wall = (w, x, z, ry, m, size, wins = [], { sill: SILL = 0.95, head: HEAD = 3.95, win: WIN = 2.05, top = TOP, cols = 4, rows = 7 } = {}) => {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; home.add(g);
  const s = new THREE.Shape(); const o = w / 2 + 0.05; s.moveTo(-o, -0.05); s.lineTo(o, -0.05); s.lineTo(o, top + 0.05); s.lineTo(-o, top + 0.05); // overlaps its neighbours, so no daylight shows in the corners
  for (const c of wins) { const h = new THREE.Path(); h.moveTo(c - WIN / 2, SILL); h.lineTo(c - WIN / 2, HEAD); h.lineTo(c + WIN / 2, HEAD); h.lineTo(c + WIN / 2, SILL); s.holes.push(h); }
  const face = new THREE.ShapeGeometry(s), u = face.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) / size, u.getY(i) / size); add(face, m, 0, 0, 0, g);
  const mid = (SILL + HEAD) / 2, tall = HEAD - SILL;
  for (const c of wins) {
    for (const q of [-1, 1]) block(0.02, tall, 0.36, m, size, c + q * (WIN / 2 + 0.01), mid, -0.18, g); block(WIN, 0.02, 0.36, m, size, c, HEAD + 0.01, -0.18, g);
    block(WIN + 0.12, 0.05, 0.44, concrete, CAST, c, SILL - 0.02, -0.15, g); block(WIN + 0.3, 0.2, 0.02, steel, 0.5, c, HEAD + 0.1, 0.008, g); // sill and lintel
    for (let i = 0; i <= cols; i++) box(i % cols ? 0.026 : 0.06, tall, 0.05, steel, c + clamp((i / cols - 0.5) * WIN, 0.03 - WIN / 2, WIN / 2 - 0.03), mid, -0.25, g);
    for (let i = 0; i <= rows; i++) box(WIN, i === 5 || !(i % rows) ? 0.06 : 0.026, 0.05, steel, c, clamp(SILL + i / rows * tall, SILL + 0.03, HEAD - 0.03), -0.25, g);
    const pane = still(add(new THREE.PlaneGeometry(WIN, tall), glass, c, mid, -0.255, g));
  }
  if (!wins.length) still(box(w, 0.12, 0.03, steel, 0, 0.06, 0.015, g));
  return g;
};
wall(RX * 2, 0, -RZ, 0, bricks, BRICK); wall(RX * 2, 0, RZ, Math.PI, bricks, BRICK); wall(RZ * 2, RX, 0, -Math.PI / 2, concrete, CAST);
wall(RZ * 2, -RX, 0, Math.PI / 2, bricks, BRICK, [-3, 0, 3]);
for (const z of [4.5, 1.5, -1.5, -4.5]) block(0.26, TOP, 0.62, bricks, BRICK, -RX + 0.13, TOP / 2, z); // piers
// Old cast radiators under two of the windows.
for (const z of [3, -3]) for (let i = 0; i < 15; i++) soft(0.13, 0.62, 0.05, 0.022, white, -RX + 0.17, 0.46, z + (i - 7) * 0.072, home, 0, 5);

// Outside: pale afternoon sky over old brick warehouses across the street.
{
  const view = bake(4096, 1024, `
  vec4 px(vec2 uv) {
    float e = uv.y * 47. - 7., x = uv.x; vec3 c = mix(vec3(.93, .90, .84), vec3(.66, .77, .88), smoothstep(4., 40., e));
    float cl = fbm(uv + fbm(uv, vec2(12., 6.)) * .04, vec2(18., 12.)); c = mix(c, vec3(.97, .95, .92), smoothstep(.42, .72, cl) * .8);
    for (int i = 0; i < 2; i++) {
      float s = float(i), N = 34. - s * 10., k = floor(x * N), f = fract(x * N), top = 11. - s * 3. + 9. * hash(vec2(k, s + 2.)), t = hash(vec2(k, s + 8.));
      if (e < top) {
        vec3 b = mix(vec3(.50, .33, .26), vec3(.66, .57, .47), t) * (.86 + .2 * fbm(uv, vec2(300., 200.))); vec2 g = vec2(f * (5. + floor(t * 3.)), (e + 7.) / 2.6), q = fract(g);
        float inwin = step(.24, q.x) * step(q.x, .76) * step(.22, q.y) * step(q.y, .80) * step(e, top - 1.6); b = mix(b, mix(vec3(.20, .23, .27), vec3(.72, .78, .84), hash(floor(g) + k * 7.) * .7) , inwin);
        b *= 1. - .35 * smoothstep(top - .5, top - .3, e) * step(e, top - .2); c = mix(b, c, .34 - s * .14);
      }
    }
    float leaf = fbm(uv, vec2(1500., 300.)), crown = -3. + 9. * tn(uv * vec2(1., 0.), vec2(41., 1.)); c = mix(c, mix(vec3(.22, .25, .14), vec3(.52, .52, .30), leaf), smoothstep(-.4, .5, crown - e + (leaf - .5) * 5.) * step(.45, tn(uv * vec2(1., 0.), vec2(11., 1.))) * .85);
    return vec4(c, 1.);
  }`, { srgb: true });
  const D = 45, y = d => Math.tan(d * Math.PI / 180) * D + 1.9, lift = 3.2, sky = new THREE.Mesh(new THREE.CylinderGeometry(D, D, y(60) - y(-60), 96, 90, true), new THREE.MeshBasicMaterial({ map: view, side: THREE.BackSide, color: new THREE.Color(lift, lift * 0.97, lift * 0.92) }));
  const p = sky.geometry.attributes.position, u = sky.geometry.attributes.uv; for (let i = 0; i < u.count; i++) { const e = Math.atan((p.getY(i) + (y(60) + y(-60)) / 2 - 1.9) / D) * 180 / Math.PI; u.setXY(i, u.getX(i), clamp((e + 7) / 47, 0.004, 0.996)); }
  sky.position.y = (y(60) + y(-60)) / 2; scene.add(sky); street = sky;
}
// Ceiling: concrete slab on timber beams, with a few hanging lamps clear of the ball's background.
block(RX * 2 + 1, 0.2, RZ * 2 + 1, concrete, CAST, 0, TOP + 0.1, 0);
for (let z = -4.8; z < 5; z += 3.2) still(block(RX * 2, 0.3, 0.2, oak, 0.9, 0, TOP - 0.15, z));
for (const x of [-1.7, 1.7]) still(box(0.12, 0.16, RZ * 2, steel, x, TOP - 0.38, 0));
const bulb = glow('#ffd9a0', 7);
const pendant = (x, y, z, light = bulb, top = TOP) => { still(rod(0.005, P3(x, y + 0.16, z), P3(x, top, z), black)); const s = still(add(new THREE.CylinderGeometry(0.045, 0.21, 0.19, 36, 1, true), mat('#1f2326', { side: THREE.DoubleSide, roughness: 0.4 }), x, y + 0.08, z)); s.receiveShadow = false; still(add(new THREE.SphereGeometry(0.05, 20, 14), light, x, y + 0.02, z)); };
for (const z of [-3.2, 0, 3.2]) for (const x of [-1.7, 1.7]) pendant(x, 3.6, z);
const spot = glow('#ffe2b8', 7); pendant(0, 3.4, 0, spot); // over the table: the one light left on in focus mode

// Sleeping deck across the back, with railings, reached by open stairs along the concrete wall.
const DECK = 2.75, EDGE = -4.4, TREADS = 13, SW = 0.95, SX = RX - 0.12 - SW / 2, FOOT = EDGE + 0.32 * TREADS;
block(RX * 2, 0.06, RZ + EDGE, oak, 0.9, 0, DECK - 0.03, (EDGE - RZ) / 2); for (const y of [DECK - 0.075, DECK - 0.265]) box(RX * 2, 0.02, 0.12, steel, 0, y, EDGE + 0.02); box(RX * 2, 0.2, 0.016, steel, 0, DECK - 0.17, EDGE + 0.02);
for (let x = -3.6; x < 3.7; x += 1.2) box(0.07, 0.16, RZ + EDGE, steel, x, DECK - 0.15, (EDGE - RZ) / 2);
for (const x of [-RX + 0.5, SX - SW / 2 - 0.1]) box(0.11, DECK - 0.27, 0.11, steel, x, (DECK - 0.27) / 2, EDGE - 0.05);
const iron = mat('#8d9094', { roughness: 0.42, metalness: 0.75 }), railEnd = SX - SW / 2;
for (const y of [0.08, 0.98]) rod(y > 0.5 ? 0.021 : 0.012, P3(-RX, DECK + y, EDGE), P3(railEnd, DECK + y, EDGE), iron);
for (let x = -RX + 0.13, i = 0; x <= railEnd + 0.01; x += 0.1295, i++) rod(i % 8 ? 0.0065 : 0.016, P3(x, DECK, EDGE), P3(x, DECK + 0.98, EDGE), iron);
for (let i = 0; i < TREADS; i++) { block(SW, 0.05, 0.3, oak, 0.9, SX, (i + 1) * DECK / TREADS - 0.025, FOOT - (i + 0.5) * 0.32); for (const q of [-1, 1]) box(0.03, 0.09, 0.2, steel, SX + q * (SW / 2 - 0.12), (i + 1) * DECK / TREADS - 0.09, FOOT - (i + 0.5) * 0.32); }
{
  const slope = Math.atan2(DECK, FOOT - EDGE), long = Math.hypot(DECK, FOOT - EDGE);
  for (const q of [-1, 1]) { const o = box(0.045, 0.2, long, steel, SX + q * (SW / 2 - 0.12), DECK / 2 - 0.17, (FOOT + EDGE) / 2); o.rotation.x = slope; }
  const at = (t, up) => P3(SX - SW / 2 + 0.03, t * DECK + up, FOOT - t * (FOOT - EDGE)); rod(0.021, at(0.04, 0.95), at(1, 0.98), iron); for (const u of [0.35, 0.65]) rod(0.008, at(0.04, u), at(1, u), iron);
  for (let i = 0; i < TREADS; i += 3) rod(0.015, at((i + 0.5) / TREADS, 0.03), at((i + 0.5) / TREADS, 0.96), iron);
}
// Books: rows of spines in a handful of faded colours.
const SPINE = ['#7d3a2c', '#c9b48e', '#33485a', '#4e5d47', '#b9793c', '#d5cfc2', '#2b2a2c', '#8b8d8f'].map(c => mat(c, { roughness: 0.8 }));
let shuffle = 7; const rnd = () => (shuffle = (shuffle * 16807) % 2147483647) / 2147483647;
const books = (g, x, y, z, w) => { for (let q = 0; q < w - 0.03;) { const t = 0.018 + rnd() * 0.03, h = 0.19 + rnd() * 0.09; if (rnd() > 0.08) box(t - 0.002, h, 0.13 + rnd() * 0.05, SPINE[rnd() * 8 | 0], x + q + t / 2, y + h / 2, z, g); q += t; } };
{ // up on the deck: shelves, a low bed, a lamp
  const g = new THREE.Group(); g.position.set(-1.6, DECK, -RZ + 0.2); home.add(g);
  for (const y of [0.05, 0.42, 0.79, 1.16]) block(2.6, 0.035, 0.32, oak, 0.9, 0, y, 0, g); for (const x of [-1.3, 0, 1.3]) box(0.035, 1.2, 0.32, steel, x, 0.6, 0, g); for (const y of [0.07, 0.44, 0.81]) for (const x of [-1.27, 0.03]) books(g, x, y, 0.02, 0.75 + rnd() * 0.45);
  const b = new THREE.Group(); b.position.set(2.3, DECK, -RZ + 1.05); home.add(b); block(1.6, 0.2, 2, oak, 0.9, 0, 0.12, 0, b); soft(1.55, 0.26, 1.95, 0.09, white, 0, 0.35, 0, b, 0.03); soft(1.62, 0.12, 1.3, 0.05, mat('#59656e', { ...weave }), 0, 0.46, 0.32, b, 0.03); for (const x of [-0.38, 0.38]) soft(0.62, 0.17, 0.4, 0.08, white, x, 0.53, -0.7, b, 0.04);
}
{ // under the deck: a long sideboard, two wall lamps and one plain picture, all low and dark so the ball stands out
  const g = new THREE.Group(); g.position.set(-0.3, 0, -RZ + 0.27); home.add(g);
  block(3, 0.5, 0.44, oak, 0.9, 0, 0.4, 0, g); block(3.06, 0.03, 0.48, oak, 0.9, 0, 0.665, 0, g); for (let i = 0; i < 4; i++) { block(0.72, 0.44, 0.015, oak, 0.9, -1.125 + i * 0.75, 0.4, 0.226, g); box(0.12, 0.012, 0.015, iron, -1.125 + i * 0.75, 0.55, 0.24, g); } for (const x of [-1.35, 1.35]) box(0.05, 0.15, 0.4, steel, x, 0.075, 0, g);
  books(g, -1.4, 0.68, 0, 0.55); add(new THREE.CylinderGeometry(0.05, 0.085, 0.26, 28), mat('#4d6d6a', { roughness: 0.3 }), 1.2, 0.81, 0, g);
  box(1.5, 0.95, 0.03, black, 0, 1.55, -0.24, g); box(1.42, 0.87, 0.012, mat('#56696f', { roughness: 0.9, normalMap: powder.normalMap }), 0, 1.55, -0.22, g);
  for (const x of [-1.35, 1.35]) { box(0.1, 0.24, 0.1, black, x, 1.75, -0.2, g); still(box(0.07, 0.01, 0.07, bulb, x, 1.625, -0.2, g)); }
}
{ // leather sofa under the stairs' foot
  const g = new THREE.Group(); g.position.set(RX - 0.55, 0, 0.55 + 1.05); g.rotation.y = -Math.PI / 2; home.add(g);
  soft(2.2, 0.26, 0.92, 0.05, leather, 0, 0.25, 0, g); soft(2.2, 0.62, 0.24, 0.1, leather, 0, 0.5, -0.36, g); for (const q of [-1, 1]) { soft(0.24, 0.5, 0.94, 0.1, leather, q * 1.0, 0.4, 0, g); const s = soft(0.86, 0.2, 0.68, 0.075, leather, q * 0.435, 0.44, 0.1, g, 0.035); s.rotation.y = q * 0.012; const b = soft(0.84, 0.44, 0.2, 0.09, leather, q * 0.435, 0.7, -0.2, g, 0.02); b.rotation.x = -0.2; b.rotation.z = q * 0.015; }
  const c = soft(0.44, 0.44, 0.15, 0.07, mat('#a8a294', { ...weave }), -0.6, 0.73, 0, g); c.rotation.set(-0.35, 0.3, 0.1); for (const x of [-0.95, 0.95]) for (const z of [-0.36, 0.36]) box(0.06, 0.13, 0.06, black, x, 0.065, z, g);
}
{ // floor lamp and side table by the sofa
  const x = RX - 0.45, z = 3.2; add(new THREE.CylinderGeometry(0.14, 0.15, 0.025, 36), black, x, 0.0125, z); rod(0.011, P3(x, 0, z), P3(x, 1.5, z), iron);
  const s = still(add(new THREE.CylinderGeometry(0.17, 0.2, 0.3, 40, 1, true), new THREE.MeshStandardMaterial({ color: lin('#e8dcc4'), map: weave.map, emissive: lin('#ffcf94'), emissiveIntensity: 0.9, side: THREE.DoubleSide, roughness: 0.9 }), x, 1.55, z)); s.receiveShadow = false;
}
{ // a low armchair, crates of records and a pair of speakers along the windows
  const linen = mat('#b9b2a6', { ...weave }), a = new THREE.Group(); a.position.set(-3.0, 0, -3.95); a.rotation.y = 0.7; home.add(a);
  soft(0.86, 0.24, 0.8, 0.06, linen, 0, 0.26, 0, a); soft(0.86, 0.62, 0.2, 0.09, linen, 0, 0.5, -0.32, a); for (const q of [-1, 1]) soft(0.17, 0.42, 0.8, 0.075, linen, q * 0.4, 0.4, 0, a); soft(0.62, 0.17, 0.62, 0.07, linen, 0, 0.44, 0.08, a, 0.03);
  const c = soft(0.42, 0.42, 0.14, 0.065, mat('#a4532f', { ...weave }), 0.05, 0.68, -0.1, a); c.rotation.set(-0.3, 0.1, 0.12); for (const x of [-0.34, 0.34]) for (const z of [-0.3, 0.3]) rod(0.016, P3(x * 1.05, 0, z * 1.05), P3(x, 0.15, z), oak, a);
  const s = new THREE.Group(); s.position.set(-RX + 0.5, 0, 0.1); home.add(s); block(0.42, 0.42, 1.7, oak, 0.9, 0, 0.33, 0, s); for (const z of [-0.75, 0.75]) box(0.36, 0.12, 0.05, steel, 0, 0.06, z, s);
  for (const z of [-0.55, 0, 0.55]) box(0.012, 0.36, 0.5, z ? mat('#b4622c', { roughness: 0.55 }) : black, 0.214, 0.33, z, s);
  for (const z of [-0.62, 0.62]) { box(0.24, 0.42, 0.22, white, -0.02, 0.75, z, s); for (const [y, r] of [[0.68, 0.075], [0.86, 0.032]]) { const o = add(new THREE.CylinderGeometry(r, r * 0.92, 0.012, 32), black, 0.103, y, z, s); o.rotation.z = -Math.PI / 2; } }
  box(0.34, 0.09, 0.42, black, -0.02, 0.585, 0, s); const disc = add(new THREE.CylinderGeometry(0.145, 0.145, 0.012, 48), mat('#0b0b0c', { roughness: 0.25 }), -0.02, 0.64, 0.02, s); disc.castShadow = false;
  const crate = new THREE.Group(); crate.position.set(-RX + 0.6, 0, -2.95 + 6.1); crate.rotation.y = 0.15; home.add(crate); // records leaning in a crate
  for (const q of [-1, 1]) { for (const y of [0.06, 0.17, 0.28]) { block(0.44, 0.085, 0.014, oak, 0.9, 0, y, q * 0.19, crate); block(0.014, 0.085, 0.38, oak, 0.9, q * 0.215, y, 0, crate); } } for (let i = 0; i < 22; i++) { const o = box(0.008, 0.31, 0.31, SPINE[rnd() * 8 | 0], -0.17 + i * 0.0155, 0.185, 0, crate); o.rotation.z = -0.13; }
}
{ // cardboard box and a wire basket of practice balls
  const card = mat('#a87f52', { roughness: 0.9, normalMap: powder.normalMap }), g = new THREE.Group(); g.position.set(2.2, 0, -5.4); g.rotation.y = 0.35; home.add(g);
  for (const q of [-1, 1]) { box(0.6, 0.4, 0.008, card, 0, 0.2, q * 0.22, g); box(0.008, 0.4, 0.44, card, q * 0.3, 0.2, 0, g); const a = box(0.6, 0.008, 0.2, card, 0, 0.43, q * 0.3, g); a.rotation.x = q * -0.5; } box(0.6, 0.008, 0.44, card, 0, 0.3, 0, g);
}
{
  const g = new THREE.Group(); g.position.set(2.9, 0, 4.3); g.rotation.y = 0.4; home.add(g); const r = 0.25, lo = 0.5, hi = 0.78;
  for (let i = 0; i < 20; i++) { const a = i / 20 * Math.PI * 2, q = V => P3(Math.cos(a) * r * V, 0, Math.sin(a) * r * V); rod(0.0025, q(0.82).setY(lo), q(1).setY(hi), chrome, g); if (i % 5 === 0) rod(0.011, q(1.1).setY(0.03), q(0.84).setY(lo), steel, g); }
  for (const [y, k, t] of [[lo, 0.82, 0.005], [0.64, 0.91, 0.0025], [hi, 1, 0.007]]) { const o = add(new THREE.TorusGeometry(r * k, t, 8, 48), chrome, 0, y, 0, g); o.rotation.x = Math.PI / 2; }
  const base = add(new THREE.CylinderGeometry(r * 0.82, r * 0.82, 0.006, 32), chrome, 0, lo, 0, g); base.castShadow = false;
  const balls = new THREE.InstancedMesh(new THREE.SphereGeometry(R, 10, 8), mat('#f1eee6', { roughness: 0.5 }), 130), m = new THREE.Matrix4();
  for (let i = 0; i < 130; i++) { const a = i * 2.39996, q = Math.sqrt((i % 32 + 0.5) / 32) * 0.19; balls.setMatrixAt(i, m.makeTranslation(Math.cos(a) * q, lo + 0.026 + (i >> 5) * 0.034 + (i % 3) * 0.004, Math.sin(a) * q)); }
  balls.castShadow = balls.receiveShadow = true; g.add(balls);
}
// Photograph a finished room from its middle, twice, so the second picture includes bounced light. It lights everything.
function photograph(n) {
  rooms.forEach((r, i) => { if (r.group) r.group.visible = i === n; }); light(n);
  const pm = new THREE.PMREMGenerator(renderer), panes = []; scene.traverse(o => { if (o.material && o.material.transparent && o.visible && !o.customDepthMaterial) panes.push(o); }); // see-through things would spoil the picture's packed colours
  panes.forEach(o => { o.visible = false; });
  lamps.forEach(o => { o.shadow.radius = 16 + o.userData.spread; });
  const r = rooms[n], shell = new THREE.Scene(); shell.add(new THREE.Mesh(new THREE.BoxGeometry(r.x * 2, r.y, r.z * 2), new THREE.MeshBasicMaterial({ color: lin('#8b7a68'), side: THREE.BackSide }))); let old = pm.fromScene(shell, 0.04); scene.environment = old.texture;
  if (r.tube) r.tube.color.multiplyScalar(r.boost || 12); // thin tubes: brighter in the picture than on screen, so they light the room
  scene.position.y = -GFX.ROOM.eye;
  for (let i = 0; i < 2; i++) { const next = pm.fromScene(scene, 0, 0.1, 100); old.dispose(); old = next; scene.environment = next.texture; }
  scene.position.y = 0; scene.updateMatrixWorld(true); panes.forEach(o => { o.visible = true; }); if (r.tube) r.tube.color.multiplyScalar(1 / (r.boost || 12)); pm.dispose(); r.env = scene.environment;
}
photograph(0);

/* Basement: a low family games room. Painted block walls, dark panelling behind the rival, open joists, workshop lights */
rooms[1].group = home = new THREE.Group(); scene.add(home);
{
  const { x: BX, z: BZ, y: BY } = rooms[1], tile = 1.6;
  const cinder = mat('#ffffff', surface(1024, tile, tile, `
void surf(vec2 uv, out vec3 c, out float r, out float h) { // 40 by 20 cm blocks under many coats of paint
  vec2 p = uv * vec2(4., 8.); float row = floor(p.y); p.x += .5 * mod(row, 2.); vec2 k = vec2(mod(floor(p.x), 4.), mod(row, 8.)), f = fract(p) * vec2(.4, .2);
  float e = min(min(f.x, .4 - f.x), min(f.y, .2 - f.y)) * 1000., body = smoothstep(2., 9., e), pore = fbm(uv, vec2(150.)), big = fbm(uv, vec2(3.)), damp = smoothstep(.5, .8, fbm(uv + .3, vec2(4., 2.)));
  c = vec3(.74, .72, .65) * (.80 + .22 * big + .10 * hash(k) + .12 * (pore - .5)) * mix(.74, 1., body) * (1. - .12 * damp); r = .62 + .2 * pore; h = body * 3.4 + pore * 1.1;
}`));
  const slab = mat('#ffffff', surface(2048, 3, 3, `
void surf(vec2 uv, out vec3 c, out float r, out float h) { // old floor paint, worn through to the concrete in places
  float big = fbm(uv, vec2(3.)), mid = fbm(uv + big * .2, vec2(14.)), fine = fbm(uv, vec2(260.)), bare = smoothstep(.56, .68, mid * .6 + big * .5), crack = 1. - smoothstep(0., .006, abs(fbm(uv + .1 * mid, vec2(4.)) - .5));
  c = mix(vec3(.30, .315, .32), vec3(.47, .455, .43), bare) * (.82 + .22 * mid + .16 * (fine - .5)) * (1. - .35 * crack * bare); r = .42 + .34 * bare + .12 * fine; h = fine * .3 + (1. - bare) * .25 - crack * bare * .8;
}`));
  const panel = mat('#ffffff', surface([1024, 1024], 1.2, 2.4, WOOD + `
void surf(vec2 uv, out vec3 c, out float r, out float h) {
  float b = floor(uv.x * 8.), f = fract(uv.x * 8.) * .15, id = hash(vec2(b, 9.)), gap = smoothstep(1., 5., min(f, .15 - f) * 1000.);
  c = plank(vec2(f, uv.y * 2.4) + id * 5., id, vec3(.56, .35, .21), vec3(.31, .18, .11)) * (.8 + .35 * id) * mix(.25, 1., gap); r = .40 + .14 * vn(uv * vec2(300., 30.)); h = gap * 2.2;
}`));
  const pile = mat('#ffffff', surface([1024, 1536], 3.5, 5.6, `
void surf(vec2 uv, out vec3 c, out float r, out float h) { // worn red rug with a woven border
  vec2 m = uv * vec2(3.5, 5.6), e = min(m, vec2(3.5, 5.6) - m); float d = min(e.x, e.y), fuzz = fbm(uv, vec2(420., 660.)), worn = fbm(uv, vec2(5., 8.));
  float band = smoothstep(.16, .165, d) * smoothstep(.40, .395, d), line = smoothstep(.010, .006, abs(d - .13)) + smoothstep(.010, .006, abs(d - .43)), zig = step(.5, fract((m.x + m.y) * 5.)) * step(.5, fract((m.x - m.y) * 5.));
  c = mix(vec3(.36, .10, .085), vec3(.13, .15, .21), band); c = mix(c, vec3(.62, .50, .34), clamp(line + band * zig * .7, 0., 1.)); c = mix(c, vec3(lum(c)) * vec3(1.1, 1., .9), .25 + .3 * worn) * (.62 + .5 * fuzz) * (.85 + .3 * worn); r = .97; h = fuzz * 1.3;
}`));
  { const o = plain(BX * 2 + 0.2, BZ * 2 + 0.2, slab, 0, 3, 3); o.receiveShadow = true; plain(3.5, 5.6, pile, 0.012, 3.5, 5.6); }
  const small = { sill: 1.88, head: 2.42, win: 1.15, top: BY, cols: 2, rows: 1 };
  wall(BX * 2, 0, -BZ, 0, panel, 1.2, [], small); wall(BX * 2, 0, BZ, Math.PI, cinder, tile, [], small); wall(BZ * 2, BX, 0, -Math.PI / 2, cinder, tile, [], small); wall(BZ * 2, -BX, 0, Math.PI / 2, cinder, tile, [-3.4, -0.9, 1.6], small);
  // Overhead: floorboards of the room above on open joists, with a duct, pipes and two workshop lights between them.
  block(BX * 2 + 1, 0.12, BZ * 2 + 1, oak, 0.9, 0, BY + 0.06, 0); for (let z = -BZ + 0.2; z < BZ; z += 0.42) still(block(BX * 2, 0.2, 0.045, oak, 0.9, 0, BY - 0.1, z)); still(block(0.16, 0.24, BZ * 2, oak, 0.9, -2.35, BY - 0.32, 0));
  const tin = mat('#9a9d9e', { roughness: 0.45, metalness: 0.7, normalMap: powder.normalMap }), copper = mat('#a5643f', { roughness: 0.38, metalness: 0.85 }), post = mat('#5d2b22', { roughness: 0.55, normalMap: powder.normalMap });
  still(box(0.42, 0.24, BZ * 2, tin, 2.1, BY - 0.33, 0)); for (let z = -5; z < 6; z += 1.25) still(box(0.45, 0.27, 0.03, tin, 2.1, BY - 0.33, z));
  for (const [x, r, m] of [[-2.75, 0.03, copper], [-2.87, 0.022, copper], [-3.08, 0.055, white]]) still(rod(r, P3(x, BY - 0.29, -BZ), P3(x, BY - 0.29, BZ), m));
  const tube = rooms[1].tube = glow('#fff1dc', 5); for (const x of [-1.25, 1.25]) for (const z of [-2.1, 1.7]) { still(box(0.2, 0.05, 1.3, white, x, BY - 0.215, z)); for (const q of [-0.05, 0.05]) still(rod(0.014, P3(x + q, BY - 0.255, z - 0.6), P3(x + q, BY - 0.255, z + 0.6), tube)); }
  for (const z of [-3.9, 3.6]) { rod(0.05, P3(-2.35, 0, z), P3(-2.35, BY - 0.44, z), post); for (const y of [0.01, BY - 0.45]) box(0.2, 0.02, 0.2, post, -2.35, y, z); }
  pendant(0, 2.38, 0, spot, BY);
  { // plain wooden stairs up the right wall into a dark opening
    const N = 14, SW = 0.9, x = BX - 0.03 - SW / 2, foot = -1.5, run = 0.25, rise = (BY + 0.1) / N, long = Math.hypot(BY + 0.1, N * run);
    for (let i = 0; i < N; i++) block(SW, 0.04, 0.27, oak, 0.9, x, (i + 1) * rise - 0.02, foot - (i + 0.5) * run);
    for (const q of [-1, 1]) { const o = block(0.04, 0.26, long, oak, 0.9, x + q * (SW / 2 - 0.02), (BY + 0.1) / 2 - 0.08, foot - N * run / 2); o.rotation.x = Math.atan2(BY + 0.1, N * run); }
    still(box(SW + 0.04, 0.02, 1.5, black, x, BY - 0.205, foot - N * run + 0.75)); const r = t => P3(x - SW / 2, t * (BY + 0.1) + 0.88, foot - t * N * run); rod(0.022, r(0.03), r(0.62), oak); for (const t of [0.03, 0.32, 0.62]) rod(0.018, r(t).add(P3(0, -0.88, 0)), r(t), oak);
    const card = mat('#97744f', { roughness: 0.9, normalMap: powder.normalMap }); for (const [y, z, w, h] of [[0, -4.15, 0.5, 0.38], [0.38, -4.2, 0.42, 0.3], [0, -4.75, 0.55, 0.45], [0.45, -4.72, 0.44, 0.34], [0, -5.4, 0.5, 0.6]]) box(0.55, h, w, card, x, y + h / 2, z);
  }
  { // sagging old couch against the panelling, with a crate for a side table
    const cord = mat('#4c5440', { ...weave }), g = new THREE.Group(); g.position.set(-0.55, 0, -BZ + 0.55); home.add(g);
    soft(2.1, 0.26, 0.86, 0.06, cord, 0, 0.24, 0, g); soft(2.1, 0.58, 0.24, 0.1, cord, 0, 0.5, -0.33, g); for (const q of [-1, 1]) { soft(0.24, 0.46, 0.88, 0.1, cord, q * 0.97, 0.38, 0, g); const s = soft(0.83, 0.18, 0.64, 0.075, cord, q * 0.42, 0.42, 0.09, g, 0.03); s.rotation.y = q * -0.015; const b = soft(0.82, 0.4, 0.18, 0.08, cord, q * 0.42, 0.66, -0.18, g, 0.02); b.rotation.x = -0.2; }
    const c = soft(0.42, 0.4, 0.14, 0.065, mat('#8a4a2a', { ...weave }), 0.62, 0.68, 0.0, g); c.rotation.set(-0.3, -0.25, 0.12); for (const x of [-0.9, 0.9]) for (const z of [-0.32, 0.32]) box(0.06, 0.12, 0.06, black, x, 0.06, z, g);
    block(0.45, 0.42, 0.4, oak, 0.9, 1.0, 0.21, -BZ + 0.35); books(home, 0.82, 0.42, -BZ + 0.33, 0.34);
  }
  { // washer, dryer and water heater along the left wall
    const enamel = mat('#c9c8c2', { roughness: 0.32 }), dark = mat('#1d2226', { roughness: 0.12 });
    for (const [z, door] of [[-0.35, 1], [0.32, 0]]) { const g = new THREE.Group(); g.position.set(-BX + 0.36, 0, z); home.add(g); soft(0.62, 0.86, 0.6, 0.025, enamel, 0, 0.45, 0, g, 0, 6); box(0.1, 0.13, 0.58, enamel, -0.25, 0.94, 0, g); box(0.006, 0.09, 0.56, black, -0.196, 0.95, 0, g); for (const q of [-0.2, 0.2]) { const k = add(new THREE.CylinderGeometry(0.024, 0.026, 0.03, 20), chrome, -0.18, 0.95, q, g); k.rotation.z = Math.PI / 2; }
      const o = add(new THREE.TorusGeometry(0.17, door ? 0.024 : 0.012, 12, 48), door ? chrome : enamel, 0.312, 0.45, 0, g), d = add(new THREE.CylinderGeometry(0.165, 0.165, 0.01, 40), door ? dark : enamel, 0.31, 0.45, 0, g); o.rotation.y = Math.PI / 2; d.rotation.z = Math.PI / 2; }
    const t = -BX + 0.38, z = -5.55; add(new THREE.CylinderGeometry(0.27, 0.27, 1.45, 48), enamel, t, 0.9, z); add(new THREE.SphereGeometry(0.27, 40, 12, 0, Math.PI * 2, 0, Math.PI / 2), enamel, t, 1.625, z).scale.y = 0.3; add(new THREE.CylinderGeometry(0.2, 0.2, 0.18, 32), black, t, 0.09, z); for (const q of [-0.1, 0.1]) rod(0.014, P3(t + q, 1.65, z), P3(t + q, BY - 0.25, z), copper); rod(0.05, P3(t, 1.7, z), P3(t, BY, z), tin);
  }
  { // steel shelving with tins and boxes, front right
    const g = new THREE.Group(); g.position.set(BX - 0.28, 0, 0.5); home.add(g); for (const y of [0.1, 0.62, 1.14, 1.66]) box(0.42, 0.025, 1.7, steel, 0, y, 0, g); for (const x of [-0.2, 0.2]) for (const z of [-0.84, 0.84]) box(0.03, 1.75, 0.03, steel, x, 0.875, z, g);
    for (const y of [0.115, 0.635, 1.155]) for (let z = -0.68; z < 0.7; z += 0.26 + rnd() * 0.12) { const h = 0.18 + rnd() * 0.2; if (rnd() < 0.45) add(new THREE.CylinderGeometry(0.085, 0.085, h * 0.7, 24), SPINE[rnd() * 8 | 0], 0, y + h * 0.35, z, g); else box(0.3, h, 0.22, SPINE[rnd() * 8 | 0], 0, y + h / 2, z, g); }
  }
  { // home-made neon: a bat and a ball, high on the panelling and clear of where the ball flies
    const g = new THREE.Group(), red = glow('#ff4a36', 4), cool = glow('#9fe8ff', 4); g.position.set(-2.05, 1.85, -BZ + 0.05); g.rotation.z = -0.5; home.add(g);
    still(add(new THREE.TorusGeometry(0.2, 0.0085, 10, 64), red, 0, 0, 0, g)); for (const q of [-0.03, 0.03]) still(rod(0.0085, P3(q, -0.2, 0), P3(q, -0.38, 0), red, g)); still(rod(0.0085, P3(-0.03, -0.38, 0), P3(0.03, -0.38, 0), red, g)); still(add(new THREE.TorusGeometry(0.05, 0.0075, 10, 40), cool, 0.33, 0.14, 0, g));
  }
}
photograph(1);

/* Outdoors. Leaves and grass are flat cards cut out by their texture; shading them as round clumps makes them read as full crowns. */
const cutout = (map, o) => { const m = mat('#ffffff', { map, alphaTest: 0.42, vertexColors: true, roughness: 0.8, envMapIntensity: 0.8, ...o }); return m; };
// put: calls back with a function that adds one card: centre, two half edges, the direction it is lit from, and its tint.
function cards(m, put) {
  const p = [], n = [], t = [], c = [], ix = []; let k = 0;
  put((at, a, b, up, tint) => {
    for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { p.push(at.x + a.x * x + b.x * y, at.y + a.y * x + b.y * y, at.z + a.z * x + b.z * y); n.push(up.x, up.y, up.z); t.push((x + 1) / 2, (y + 1) / 2); c.push(...tint); }
    ix.push(k, k + 1, k + 2, k + 2, k + 1, k + 3, k, k + 2, k + 1, k + 2, k + 3, k + 1); k += 4; // both faces, so neither is lit from behind
  });
  const g = new THREE.BufferGeometry(); for (const [name, v, z] of [['position', p, 3], ['normal', n, 3], ['uv', t, 2], ['color', c, 3]]) g.setAttribute(name, new THREE.Float32BufferAttribute(v, z)); g.setIndex(ix);
  const o = add(g, m, 0, 0, 0); o.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: m.map, alphaTest: 0.42 }); return o;
}
const ball3 = () => { const u = rnd() * 2 - 1, a = rnd() * Math.PI * 2, r = Math.sqrt(1 - u * u); return P3(r * Math.cos(a), u, r * Math.sin(a)); };
// The far view, wrapped round the place: elevation lo to hi degrees over the picture's height.
const backdrop = (view, lift, lo, hi) => {
  const D = 44, g = new THREE.SphereGeometry(D, 128, 64, 0, Math.PI * 2, 0, (90 - lo) * Math.PI / 180), p = g.attributes.position, u = g.attributes.uv;
  for (let i = 0; i < u.count; i++) u.setY(i, clamp((Math.asin(p.getY(i) / D) * 180 / Math.PI - lo) / (hi - lo), 0.002, 0.998));
  const o = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: view, side: THREE.BackSide, color: new THREE.Color(lift, lift, lift) })); o.position.y = 1.6; home.add(o); return o;
};

/* Park: a table on a paved square in a sunny clearing */
rooms[2].group = home = new THREE.Group(); scene.add(home);
let sky, lawn, clump, grove, gantry; // used again by the tennis court
{
  sky = backdrop(bake(4096, 1024, `
  vec4 px(vec2 uv) {
    float e = uv.y * 94. - 4.; vec3 c = mix(vec3(.80, .87, .92), vec3(.27, .47, .76), smoothstep(-2., 58., e)); float q = fbm(uv, vec2(10., 9.)), cl = fbm(uv + q * vec2(.03, .05), vec2(14., 16.));
    c = mix(c, vec3(.99, .98, .96), smoothstep(.50, .70, cl) * smoothstep(5., 16., e) * .85 * (.8 + .3 * q));
    for (int i = 0; i < 2; i++) { float s = float(i), top = 5.5 - s * 2.6 + 3. * tn(uv * vec2(1., 0.), vec2(23. + s * 14., 1.)) + .9 * fbm(uv * vec2(1., 0.) + s * .3, vec2(150., 1.)); c = mix(c, mix(vec3(.55, .65, .66), vec3(.32, .42, .29), s) * (.86 + .28 * fbm(uv, vec2(260., 90.))), smoothstep(.3, -.3, e - top)); } // hazy woods
    return vec4(c, 1.);
  }`, { srgb: true }), 0.95, -4, 90);
  // Lawn: close-up blades in the texture, broad patches, wear and the shade under far trees in the corner colours.
  const turf = mat('#ffffff', { ...surface(1024, 2, 2, `
void surf(vec2 uv, out vec3 c, out float r, out float h) {
  float a = tn(uv + .02 * fbm(uv, vec2(20.)), vec2(260., 90.)), b = tn(uv + .02 * fbm(uv + .5, vec2(20.)), vec2(90., 260.)), k = max(a, b), big = fbm(uv, vec2(6.)), dry = smoothstep(.62, .8, fbm(uv + .3, vec2(30.)));
  c = mix(vec3(.17, .25, .085), vec3(.42, .52, .20), k * .75 + big * .25); c = mix(c, vec3(.56, .52, .30), dry * .35); r = .92; h = k * 7. + big * 6.;
}`), vertexColors: true, envMapIntensity: 0.7 });
  const spots = []; // every tree: x, z, height, crown radius
  for (const [x, z, h, r] of [[-7.4, -5.6, 7.4, 2.7], [7.8, -7.8, 8.2, 3], [-8.8, 3.6, 8, 2.9], [8.6, 4.4, 7.2, 2.7]]) spots.push({ x, z, h, r, near: 1 });
  for (let i = 0; i < 34; i++) { const a = i / 34 * Math.PI * 2 + rnd() * 0.1, d = 17 + (i % 3) * 5 + rnd() * 3; spots.push({ x: Math.sin(a) * d, z: Math.cos(a) * d, h: 7 + rnd() * 5, r: 2.7 + rnd() * 1.4 }); }
  lawn = (spots, path) => {
    const g = new THREE.PlaneGeometry(90, 90, 150, 150), p = g.attributes.position, u = g.attributes.uv, c = [];
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = -p.getY(i), far = Math.hypot(x, z); u.setXY(i, x / 2, -z / 2);
      let k = 0.94 + 0.10 * Math.sin(x * 0.7 + Math.sin(z * 0.5) * 1.7) * Math.sin(z * 0.6 + Math.sin(x * 0.33) * 2); for (const s of spots) if (!s.near) k *= 1 - 0.55 * Math.exp(-(((x - s.x - 1.2) ** 2 + (z - s.z - 0.8) ** 2) / (s.r * s.r * 0.9)));
      const worn = !path ? 0 : Math.max(0, 1 - Math.abs(x - 5.6 - Math.sin(z * 0.22) * 1.1) / 0.75) * 0.75; c.push(k * (1 + worn * 0.75), k * (1 + worn * 0.22), k * (1 + worn * 1.1)); if (far > 43) p.setZ(i, 1);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); const o = still(add(g, turf, 0, -0.025, 0)); o.rotation.x = -Math.PI / 2;
  };
  lawn(spots, true);
  const paver = mat('#ffffff', surface(2048, 2.4, 2.4, `
void surf(vec2 uv, out vec3 c, out float r, out float h) { // 60 cm slabs with moss in the joints
  vec2 k = floor(uv * 4.), f = fract(uv * 4.) * .6; float id = hash(k + 3.), e = min(min(f.x, .6 - f.x), min(f.y, .6 - f.y)) * 1000. + (fbm(uv, vec2(60.)) - .5) * 5., body = smoothstep(3., 8., e), mid = fbm(uv + id, vec2(7.)), fine = fbm(uv, vec2(240.)), moss = smoothstep(.45, .7, fbm(uv + .3, vec2(16.)));
  c = mix(vec3(.47, .44, .40), vec3(.58, .54, .48), id) * (.72 + .3 * mid + .3 * (fine - .5)); c = mix(mix(vec3(.24, .22, .17), vec3(.22, .29, .11), moss), c, body); r = .86 + .1 * fine; h = body * 4. + fine * .9 + id * .8;
}`));
  block(6.6, 0.08, 10.8, paver, 2.4, 0, -0.04, 0);
  for (const x of [-3.36, 3.36]) block(0.12, 0.12, 11.04, paver, 2.4, x, -0.035, 0); for (const z of [-5.46, 5.46]) block(6.6, 0.12, 0.12, paver, 2.4, 0, -0.035, z);
  const grass = bake(512, 256, `vec4 px(vec2 uv) { float a = 0.; vec3 c = vec3(.30, .40, .13); for (int i = 0; i < 46; i++) { float k = float(i), x = .06 + .88 * hash(vec2(k, 1.)), t = .45 + .5 * hash(vec2(k, 2.)), y = uv.y / t; x += (hash(vec2(k, 3.)) - .5) * .22 * y * y; if (abs(uv.x - x) < .011 * (1. - y) + .001 && y < 1.) { a = 1.; c = mix(vec3(.20, .29, .09), vec3(.50, .58, .24), y * .7 + .3 * hash(vec2(k, 4.))); } } return vec4(c, a); }`, { srgb: true, wrap: false });
  cards(cutout(grass, { envMapIntensity: 0.7 }), one => {
    const up = P3(0, 1, 0); for (let i = 0; i < 7000; i++) {
      const edge = i < 1500, side = rnd() < 0.7, s = rnd() < 0.5 ? -1 : 1; let x = edge ? (side ? s * (3.44 + rnd() * 0.12) : (rnd() - 0.5) * 7) : (rnd() - 0.5) * 20, z = edge ? (side ? (rnd() - 0.5) * 11 : s * (5.54 + rnd() * 0.12)) : (rnd() - 0.5) * 22;
      if (Math.abs(x) < 3.44 && Math.abs(z) < 5.54) continue; if (!edge && Math.abs(x - 5.6 - Math.sin(z * 0.22) * 1.1) < 0.6) continue;
      const a = rnd() * Math.PI, w = 0.10 + rnd() * 0.08, h = (edge ? 0.055 : 0.03) + rnd() * 0.035, k = 0.8 + rnd() * 0.35; one(P3(x, h - 0.03, z), P3(Math.cos(a) * w, 0, Math.sin(a) * w), P3((rnd() - 0.5) * 0.03, h, (rnd() - 0.5) * 0.03), up, [k, k, k * 0.95]);
    }
  }).castShadow = false;
  const leaf = bake(1024, 1024, `vec4 px(vec2 uv) { // a spray of leaves
    float a = 0.; vec3 c = vec3(.27, .37, .13); for (int i = 0; i < 96; i++) {
      float k = float(i), q = 6.2832 * hash(vec2(k, 1.)), d = sqrt(hash(vec2(k, 2.))) * .41, t = q + (hash(vec2(k, 3.)) - .5) * 2.4; vec2 o = uv - .5 - vec2(cos(q), sin(q)) * d; o = vec2(dot(o, vec2(cos(t), sin(t))), dot(o, vec2(-sin(t), cos(t)))) / (.062 + .03 * hash(vec2(k, 4.)));
      if (abs(o.x) < 1. && abs(o.y) < .42 * (1. - o.x * o.x) * (1. - .25 * o.x)) { a = 1.; c = mix(vec3(.20, .31, .10), vec3(.40, .50, .17), hash(vec2(k, 5.))) * (.82 + .35 * smoothstep(.0, .3, abs(o.y))) * (.9 + .2 * step(0., o.y)); }
    } return vec4(c, a); }`, { srgb: true, wrap: false });
  const bark = mat('#ffffff', surface([512, 1024], 0.8, 1.6, `
void surf(vec2 uv, out vec3 c, out float r, out float h) { float w = fbm(uv, vec2(5., 8.)), f = tn(uv + w * vec2(.05, .02), vec2(26., 9.)), g = fbm(uv, vec2(120., 60.)), k = smoothstep(.2, .7, f * .8 + g * .3); c = mix(vec3(.17, .135, .10), vec3(.47, .41, .34), k) * (.8 + .4 * w); r = .95; h = k * 14. + g * 3.; }`));
  const trunks = spots => { for (const s of spots) { // trunks and main branches
    const g = metric(new THREE.CylinderGeometry(s.r * 0.055, s.r * 0.095, s.h * 0.72, s.near ? 14 : 7), 0.8, 1.6); add(g, bark, s.x, s.h * 0.36, s.z);
    if (s.near) for (let i = 0; i < 6; i++) { const a = i * 2.4 + s.x, y = s.h * (0.44 + i * 0.04); rod(0.045, P3(s.x, y, s.z), P3(s.x + Math.cos(a) * s.r * 0.62, y + s.h * 0.17, s.z + Math.sin(a) * s.r * 0.62), bark); }
  } };
  clump = (one, c, r, n, size, tone, light = 1) => { for (let i = 0; i < n; i++) {
    const d = ball3(), q = 0.45 + 0.55 * Math.sqrt(rnd()), at = P3(c.x + d.x * r.x * q, c.y + d.y * r.y * q, c.z + d.z * r.z * q), a = ball3(), b = ball3().cross(a).normalize(), s = size * (0.75 + rnd() * 0.5), k = light * (0.35 + 0.65 * q) * (0.82 + 0.2 * d.y) * (0.85 + rnd() * 0.3);
    one(at, a.multiplyScalar(s), b.multiplyScalar(s), d.add(P3(0, 0.35, 0)).normalize(), tone.map(v => v * k));
  } };
  const crowns = (spots, near, more) => one => {
    for (const s of spots) { if (!s.near === near) continue;
      const tone = [0.85 + rnd() * 0.35, 0.92 + rnd() * 0.2, 0.75 + rnd() * 0.3], N = s.near ? 15 : 9;
      for (let i = 0; i < N; i++) { const a = i * 2.39996, q = Math.sqrt((i + 0.3) / N) * 0.62, y = s.h * (0.50 + 0.30 * (1 - q) + (i % 3) * 0.07), r = s.r * (0.56 - 0.1 * q); clump(one, P3(s.x + Math.cos(a) * s.r * q, y, s.z + Math.sin(a) * s.r * q), P3(r, r * 0.82, r), s.near ? 62 : 24, s.near ? 0.32 : 0.7, tone, 0.8 + 0.28 * (y / s.h)); }
    }
    if (!near) more(one);
  };
  grove = (spots, more) => { trunks(spots); if (spots.some(s => s.near)) cards(cutout(leaf), crowns(spots, true)); cards(cutout(leaf), crowns(spots, false, more)).castShadow = false; }; // far trees: too far off for their shadows to be missed
  grove(spots, one => {
    for (let x = -13; x <= 13; x += 0.7) for (const y of [0.3, 0.95]) clump(one, P3(x, y, -11.1), P3(0.7, 0.42, 0.5), 62, 0.17, [0.62, 0.74, 0.6], 0.6 + y * 0.35); // a clipped dark hedge behind the rival, so the ball stands out
    for (let i = 0; i < 90; i++) { const a = i / 90 * Math.PI * 2, d = 25 + (i % 3) * 4; clump(one, P3(Math.sin(a) * d, 1.1, Math.cos(a) * d), P3(1.9, 1.5 + rnd() * 0.9, 1.6), 17, 0.62, [0.7, 0.8, 0.7], 0.85); } // undergrowth, closing the view between the trunks
  });
  still(box(26, 1.0, 0.3, mat('#1d2a12', { roughness: 1 }), 0, 0.5, -11.2));
  { // two benches, a bin, and a lamp slung over the table between two posts
    const slats = mat('#ffffff', { ...slatWood, color: lin('#c98a5a') });
    for (const [x, z, ry] of [[4.25, -1.4, -Math.PI / 2], [-4.25, 2.2, Math.PI / 2]]) {
      const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; home.add(g);
      for (let i = 0; i < 4; i++) block(1.7, 0.032, 0.095, slats, 0.9, 0, 0.44, -0.16 + i * 0.115, g); for (let i = 0; i < 3; i++) { const b = block(1.7, 0.095, 0.028, slats, 0.9, 0, 0.58 + i * 0.125, -0.24 - i * 0.03, g); b.rotation.x = -0.22; }
      for (const q of [-0.68, 0.68]) { for (const [a, b] of [[P3(q, -0.02, 0.2), P3(q, 0.42, 0.18)], [P3(q, -0.02, -0.26), P3(q, 0.42, -0.2)], [P3(q, 0.42, -0.22), P3(q, 0.9, -0.33)], [P3(q, 0.42, -0.22), P3(q, 0.42, 0.22)]]) rod(0.02, a, b, black, g); }
    }
    add(new THREE.CylinderGeometry(0.23, 0.2, 0.75, 28, 1, false), mat('#2f4a3a', { roughness: 0.55, normalMap: powder.normalMap }), 4.35, 0.35, 0.35); add(new THREE.CylinderGeometry(0.245, 0.245, 0.04, 28), black, 4.35, 0.74, 0.35);
    gantry = () => { const T = 3.85; for (const x of [-3.62, 3.62]) { rod(0.045, P3(x, -0.05, 0), P3(x, T, 0), black); add(new THREE.CylinderGeometry(0.085, 0.1, 0.3, 20), black, x, 0.12, 0); add(new THREE.SphereGeometry(0.06, 16, 12), black, x, T, 0); }
    const rope = new THREE.CatmullRomCurve3([-1, -0.5, 0, 0.5, 1].map(k => P3(k * 3.62, T - 0.02 - 0.19 * (1 - k * k), 0))); still(add(new THREE.TubeGeometry(rope, 40, 0.007, 6), black, 0, 0, 0)); pendant(0, 3.42, 0, spot, T - 0.21); }; gantry();
  }
}
veil(5.6, rooms[2].from, LEAVES);
photograph(2);

/* Rooftop: night over the city, under strings of warm bulbs */
rooms[3].group = home = new THREE.Group(); scene.add(home);
{
  const { x: AX, z: AZ } = rooms[3];
  backdrop(bake(Math.min(8192, renderer.capabilities.maxTextureSize), 1024, `
  vec4 px(vec2 uv) {
    float e = uv.y * 74. - 14., x = uv.x; vec3 c = mix(vec3(.30, .20, .25), vec3(.035, .05, .10), smoothstep(-2., 34., e)); c += vec3(.10, .05, .02) * exp(-max(e, 0.) * .16);
    c += vec3(.55, .6, .7) * step(.9985, hash(floor(uv * vec2(3000., 620.)))) * smoothstep(12., 30., e) * hash(floor(uv * vec2(3000., 620.)) + 9.);
    for (int i = 0; i < 3; i++) {
      float s = float(i), N = 84. - s * 18., k = floor(x * N), f = fract(x * N), t = hash(vec2(k, s + 8.)), top = 6. - s * 3.5 + (15. - s * 4.) * pow(hash(vec2(k, s + 2.)), 1.6), in1 = step(.03 + .05 * t, f) * step(f, .97 - .06 * hash(vec2(k, 4.)));
      if (e < top && in1 > .5) {
        float n = 8. + floor(t * 6.) + s * 2.; vec2 g = vec2(f * n, e * (2.3 - s * .3)), q = fract(g), id = floor(g); float win = step(.22, q.x) * step(q.x, .78) * step(.25, q.y) * step(q.y, .78) * step(e, top - .7);
        float on = step(.60 + .22 * t, hash(id + vec2(k * 17., s * 31.))), warm = hash(id + k * 5.); vec3 b = mix(vec3(.10, .085, .12), vec3(.045, .042, .06), s * .5) * (.8 + .4 * t);
        vec3 l = mix(vec3(1., .72, .38), vec3(.75, .85, 1.), step(.8, warm)) * (.35 + .65 * hash(id + 3.)); c = mix(b, mix(b * 1.3, l * (.55 + .22 * s), on), win);
      }
    }
    return vec4(c, 1.);
  }`, { srgb: true }), 0.62, -14, 60);
  const deck = mat('#ffffff', surface(2048, 2.4, 2.4, WOOD + `
void surf(vec2 uv, out vec3 c, out float r, out float h) { // weathered boards
  float b = floor(uv.x * 16.), f = fract(uv.x * 16.) * .15, ly = uv.y + hash(vec2(b, 7.)), id = hash(vec2(b, 40.)), end = min(fract(ly), 1. - fract(ly)) * 2.4, gap = smoothstep(1.5, 4.5, min(min(f, .15 - f), end) * 1000.);
  c = plank(vec2(f, fract(ly) * 2.4) + id * 3., id, vec3(.55, .43, .33), vec3(.32, .24, .185)); c = mix(c, vec3(lum(c)) * vec3(1.05, 1., .95), .35) * (.8 + .35 * id) * mix(.12, 1., gap); r = .62 + .2 * fbm(uv, vec2(9.)); h = gap * 3. + vn(vec2(f * 400., uv.y * 40.) + id * 9.) * .15;
}`));
  plain(AX * 2, AZ * 2, deck, 0, 2.4, 2.4);
  for (const x of [-1, 1]) { block(0.24, 1.1, AZ * 2 + 0.48, bricks, BRICK, x * (AX + 0.12), 0.55, 0); block(0.34, 0.07, AZ * 2 + 0.6, concrete, CAST, x * (AX + 0.12), 1.13, 0); }
  for (const z of [-1, 1]) { block(AX * 2, 1.1, 0.24, bricks, BRICK, 0, 0.55, z * (AZ + 0.12)); block(AX * 2, 0.07, 0.34, concrete, CAST, 0, 1.13, z * (AZ + 0.12)); }
  { // the stair house behind the rival: plain dark brick, so the ball stands out
    const z = -AZ - 0.98, front = -AZ + 0.12; block(5, 2.75, 2.2, bricks, BRICK, -0.5, 1.375, z); block(5.3, 0.12, 2.5, concrete, CAST, -0.5, 2.8, z);
    const door = mat('#27424a', { roughness: 0.5, normalMap: powder.normalMap }); box(1.0, 2.06, 0.06, steel, 1.25, 1.03, front + 0.02); box(0.88, 2.0, 0.05, door, 1.25, 1.0, front + 0.045); rod(0.012, P3(1.56, 0.95, front + 0.1), P3(1.56, 1.12, front + 0.1), chrome);
    const warm = glow('#ffc98a', 6); for (const x of [-2.3, 0.45]) { box(0.12, 0.2, 0.12, black, x, 2.2, front + 0.06); still(box(0.08, 0.015, 0.08, warm, x, 2.09, front + 0.06)); }
  }
  // Bulbs on sagging cables between six posts, and one shaded lamp over the table.
  const T = 3.3, bulbs = rooms[3].tube = glow('#ffc27a', 6), geo = new THREE.SphereGeometry(0.032, 14, 10), socket = new THREE.CylinderGeometry(0.014, 0.018, 0.05, 10);
  const hang = (a, b, sag, n) => { const at = k => a.clone().lerp(b, k).add(P3(0, -sag * 4 * k * (1 - k), 0)); still(add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 9 }, (_, i) => at(i / 8))), 32, 0.005, 5), black, 0, 0, 0)); for (let i = 0; i < n; i++) { const p = at((i + 0.5) / n); still(add(socket, black, p.x, p.y - 0.03, p.z)); still(add(geo, bulbs, p.x, p.y - 0.08, p.z)); } };
  const Z = AZ - 0.25, X = AX - 0.12; for (const x of [-X, X]) for (const z of [-Z, 0, Z]) rod(0.028, P3(x, 0, z), P3(x, T, z), steel);
  for (const x of [-X, X]) { hang(P3(x, T, -Z), P3(x, T, 0), 0.28, 9); hang(P3(x, T, 0), P3(x, T, Z), 0.28, 9); } for (const z of [-Z, Z]) hang(P3(-X, T, z), P3(X, T, z), 0.22, 10);
  hang(P3(-X, T, 0), P3(X, T, 0), 0.02, 0); pendant(0, 3.05, 0, spot, T - 0.02);
  { // planters, a low bench of pallets with cushions, and an air conditioner
    const leafy = mat('#3d5a33', { roughness: 0.85 }), pot = mat('#5b5d5e', { roughness: 0.8, normalMap: powder.normalMap });
    for (const [x, z] of [[-X + 0.35, -4.4], [-X + 0.35, 1.9], [X - 0.35, 3.6]]) { block(0.42, 0.42, 0.42, pot, 0.5, x, 0.21, z); for (let i = 0; i < 70; i++) { const a = i * 2.4, lean = 0.1 + rnd() * 0.32, h = 0.45 + rnd() * 0.5; const o = add(new THREE.ConeGeometry(0.011, h, 4), leafy, x + Math.cos(a) * (0.05 + lean * 0.3), 0.42 + h * 0.46, z + Math.sin(a) * (0.05 + lean * 0.3)); o.rotation.set(Math.sin(a) * lean, 0, -Math.cos(a) * lean); } }
    const g = new THREE.Group(); g.position.set(X - 0.42, 0, 0.2); g.rotation.y = -Math.PI / 2; home.add(g); for (const y of [0.07, 0.21]) { for (let i = 0; i < 6; i++) block(2.3, 0.022, 0.1, oak, 0.9, 0, y + 0.05, -0.33 + i * 0.132, g); for (const x of [-1.1, 0, 1.1]) block(0.09, 0.09, 0.78, oak, 0.9, x, y - 0.01, 0, g); }
    for (const q of [-0.57, 0.57]) { soft(1.1, 0.15, 0.74, 0.06, mat('#7c8a8c', { ...weave }), q, 0.35, 0, g, 0.02); const c = soft(0.46, 0.42, 0.14, 0.065, mat(q > 0 ? '#b4622c' : '#d9d4ca', { ...weave }), q * 1.3, 0.6, -0.24, g); c.rotation.x = -0.25; }
    soft(0.9, 0.95, 0.75, 0.03, mat('#8d9290', { roughness: 0.5, metalness: 0.4 }), -X + 0.6, 0.5, -2.2, home, 0, 5); const fan = add(new THREE.TorusGeometry(0.28, 0.02, 10, 40), black, -X + 0.6, 0.98, -2.2); fan.rotation.x = Math.PI / 2; for (let i = 0; i < 6; i++) { const a = i * Math.PI / 6; rod(0.006, P3(-X + 0.6 - Math.cos(a) * 0.28, 0.985, -2.2 - Math.sin(a) * 0.28), P3(-X + 0.6 + Math.cos(a) * 0.28, 0.985, -2.2 + Math.sin(a) * 0.28), black); }
  }
  { // a water tank on the next roof
    const x = 9.5, z = -14, timber = mat('#ffffff', { ...slatWood, color: lin('#8a6a55') }); add(metric(new THREE.CylinderGeometry(1.5, 1.6, 2.6, 40), 0.9), timber, x, 5.2, z); add(new THREE.ConeGeometry(1.75, 1.1, 40), black, x, 7.05, z); for (const y of [4.3, 5.2, 6.1]) { const o = add(new THREE.TorusGeometry(1.57, 0.02, 6, 48), black, x, y, z); o.rotation.x = Math.PI / 2; }
    for (const q of [-1, 1]) for (const p of [-1, 1]) { rod(0.07, P3(x + q * 1.15, -4, z + p * 1.15), P3(x + q * 1.0, 3.9, z + p * 1.0), black); rod(0.03, P3(x + q * 1.1, 1, z + p * 1.1), P3(x - q * 1.05, 3.6, z + p * 1.05), black); }
  }
}
photograph(3);

const court = home = new THREE.Group(), stand = new THREE.Group(); scene.add(court, stand); let cord;
/* Table: matte painted top with crisp lines, thick bevelled edge, steel frame; woven net on clamps */
const topCode = `void surf(vec2 uv, out vec3 c, out float r, out float h) {
  vec2 m = uv * vec2(${W}, ${L}), e = min(m, vec2(${W}, ${L}) - m); float soft = .0004, line = max(1. - smoothstep(.02 - soft, .02 + soft, min(e.x, e.y)), 1. - smoothstep(.0015 - soft, .0015 + soft, abs(m.x - ${W / 2})));
  float mott = fbm(uv, vec2(9., 16.)), peel = vn(m * 620.), rub = fbm(uv + .2, vec2(5., 9.));
  // Years of play, kept faint so nothing on the table can be taken for the ball: pale prints where balls landed, dust, wiped streaks, scratches and chipped edges.
  vec2 cell = floor(m / .11), at = (cell + .25 + .5 * vec2(hash(cell + 11.), hash(cell + 57.))) * .11 - m; float k = hash(cell + 91.), lie = (hash(cell + 41.) - .5) * 1.6; at = vec2(at.x + at.y * lie, at.y * mix(.4, .95, hash(cell + 77.))); float size = .0035 + .003 * hash(cell + 5.), print = step(.5, k) * (smoothstep(size, size * .3, length(at)) * .6 + smoothstep(.0016, .0004, abs(length(at) - size)) * .5 * smoothstep(.35, .7, vn(m * 330.))) * pow(k, 3.) * (.5 + .7 * vn(m * 900.));
  float dust = smoothstep(.42, .78, fbm(uv + .4, vec2(6., 11.))) * (.55 + .6 * fbm(uv, vec2(90., 160.))), wipe = smoothstep(.45, .8, tn(uv + vec2(.0, .05 * sin(uv.x * 5. + 1.)), vec2(3., 260.))) * smoothstep(.45, .7, fbm(uv + .7, vec2(4., 7.)));
  vec2 big = floor(m / .27), mid = (big + .5) * .27; float turn = 6.2832 * hash(big + 23.); vec2 s = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * (m - mid - .05 * (vec2(hash(big + 3.), hash(big + 8.)) - .5)); s.y += s.x * s.x * 2. * (hash(big + 31.) - .5);
  float scratch = step(.45, hash(big + 71.)) * smoothstep(.0007, .0002, abs(s.y)) * smoothstep(.10, .03, abs(s.x)) * (.4 + .6 * vn(m * 260.));
  float chip = smoothstep(.0045, .001, min(e.x, e.y) + .004 * vn(m * 70.)) * smoothstep(.52, .7, vn(m * 45. + 9.)), worn = line * smoothstep(.45, .8, fbm(uv + .1, vec2(40., 70.))) * .22;
  c = mix(vec3(.075, .245, .165) * (.95 + .09 * mott) * (.985 + .03 * peel), vec3(.90, .885, .85), line * (1. - worn)) + (print * .13 + dust * .030 + scratch * .10) * (1. - line) - (print * .10 + dust * .03) * line; c = mix(c, vec3(.36, .32, .26), chip);
  r = .47 + .12 * rub + .04 * peel + dust * .12 - wipe * .13 + print * .15 + scratch * .1 + line * .05; h = peel * .05 + line * .06 - scratch * .05 - chip * .3;
}`;
const paint = mat('#ffffff', surface([2048, 4096], W, L, topCode, [1024, 2048])), rim = mat('#1c1d20', { roughness: 0.5, normalMap: powder.normalMap, metalness: 0.1 });
{
  const b = 0.0025, s = new THREE.Shape(); s.moveTo(-W / 2 + b, -L / 2 + b); s.lineTo(W / 2 - b, -L / 2 + b); s.lineTo(W / 2 - b, L / 2 - b); s.lineTo(-W / 2 + b, L / 2 - b);
  const slab = add(new THREE.ExtrudeGeometry(s, { depth: 0.025 - b * 2, bevelThickness: b, bevelSize: b, bevelSegments: 3 }), rim, 0, TH - 0.025 + b - 0.0004, 0); slab.rotation.x = -Math.PI / 2;
  const face = court.face = still(add(new THREE.PlaneGeometry(W - b, L - b), paint, 0, TH, 0)); face.rotation.x = -Math.PI / 2;
}
for (const x of [-1, 1]) box(0.022, 0.055, L - 0.14, steel, x * (W / 2 - 0.05), TH - 0.0525, 0);
for (const z of [-1, 1]) {
  for (const q of [L / 2 - 0.07, 0.04]) box(W - 0.12, 0.055, 0.022, steel, 0, TH - 0.0525, z * q);
  home = stand; // One wide pedestal under each half: a solid panel with an arch cut out of its foot.
  const s = new THREE.Shape(), y = TH - 0.08; s.moveTo(-0.62, 0); s.quadraticCurveTo(-0.55, y * 0.55, -0.36, y); s.lineTo(0.36, y); s.quadraticCurveTo(0.55, y * 0.55, 0.62, 0); s.lineTo(0.47, 0); s.quadraticCurveTo(0, y * 0.95, -0.47, 0);
  add(metric(new THREE.ExtrudeGeometry(s, { depth: 0.07, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 3, curveSegments: 28 }), 0.5), rim, 0, 0.008, z * 0.8 - 0.035);
  for (const x of [-0.545, 0.545]) box(0.2, 0.016, 0.2, rim, x, 0.02, z * 0.8); home = court;
}
{
  const NW = W + 0.3, sag = x => -0.0045 * (1 - (2 * x / NW) ** 2);
  const thread = cord = bake(2048, 256, `vec4 px(vec2 uv) { // knotted cord, 12 mm holes
    vec2 g = uv * vec2(152., 12.), f = abs(fract(g) - .5), j = (vn(uv * vec2(900., 80.)) - .5) * vec2(.03); float t = max(smoothstep(.40, .455, f.x + j.x), smoothstep(.40, .455, f.y + j.y)); t = max(t, smoothstep(.20, .12, length(.5 - f)));
    return vec4(vec3(.055, .06, .065) * (.7 + .6 * vn(uv * vec2(3000., 300.))), t); }`, { srgb: true });
  const drape = (h, y, m, dz = 0) => { const g = new THREE.PlaneGeometry(NW, h, 40, 1), p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + sag(p.getX(i)) * (p.getY(i) > 0 || h < 0.03 ? 1 : 0.2)); g.computeVertexNormals(); return add(g, m, 0, y, dz); };
  drape(NET - 0.012, TH + (NET - 0.012) / 2 + 0.002, mat('#ffffff', { map: thread, transparent: true, side: THREE.DoubleSide, roughness: 0.9, depthWrite: false })).castShadow = false;
  // White tape folded over the top cord: two faces and a rounded crown.
  const canvas = mat('#f4f1ea', { map: weave.map, normalMap: weave.normalMap, roughness: 0.85, side: THREE.DoubleSide }); weave.map.repeat.set(1, 1);
  const tapeUv = o => { const u = o.geometry.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * NW / 0.12, u.getY(i) * 0.015 / 0.12); };
  for (const z of [-0.0022, 0.0022]) tapeUv(drape(0.015, TH + NET - 0.0078, canvas, z));
  const pts = Array.from({ length: 21 }, (_, i) => { const x = (i / 20 - 0.5) * NW; return P3(x, TH + NET - 0.0012 + sag(x), 0); }); add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, 0.0024, 8), mat('#f4f1ea', { roughness: 0.85 }), 0, 0, 0);
  for (const x of [-1, 1]) { // post, cord hook, clamp jaws and screw
    const px = x * NW / 2, ex = x * W / 2; rod(0.0075, P3(px, TH - 0.05, 0), P3(px, TH + NET + 0.004, 0), steel); add(new THREE.SphereGeometry(0.0085, 16, 12), steel, px, TH + NET + 0.004, 0);
    box(0.155, 0.012, 0.045, steel, px - x * 0.07, TH - 0.052, 0); box(0.05, 0.006, 0.045, steel, ex - x * 0.02, TH + 0.003, 0); box(0.008, 0.05, 0.045, steel, ex + x * 0.006, TH - 0.022, 0);
    rod(0.005, P3(ex - x * 0.03, TH - 0.095, 0), P3(ex - x * 0.03, TH - 0.03, 0), chrome); const knob = add(new THREE.CylinderGeometry(0.014, 0.014, 0.014, 10), black, ex - x * 0.03, TH - 0.098, 0); knob.castShadow = false;
  }
}
court.visible = stand.visible = false; // not in the pictures of the halls

/* Clubs: big halls with other tables. Every place with games lists them as x, z, turn; the people playing there are added further down. */
const HALL = { x: 12.5, y: 4.4, z: 13, back: 4 }, inHall = m => { m.defines.HALL = `vec4(${HALL.x.toFixed(1)}, ${HALL.y.toFixed(1)}, ${HALL.z.toFixed(1)}, ${HALL.back.toFixed(1)})`; return m; };
const blue = mat('#ffffff', surface([1024, 2048], W, L, topCode.replace('vec3(.075, .245, .165)', 'vec3(.085, .135, .40)'))), legs = mat('#17181b', { roughness: 0.5 }), rubber = mat('#0d0d0f', { roughness: 0.9 });
const mesh = mat('#ffffff', { map: cord, transparent: true, side: THREE.DoubleSide, depthWrite: false, roughness: 0.9 }), tape = mat('#eeeae0', { roughness: 0.85 });
const pool = bake(256, 256, 'vec4 px(vec2 uv) { vec2 d = abs(uv - .5) * 2.; return vec4(0., 0., 0., smoothstep(1., .35, d.x) * smoothstep(1., .45, d.y)); }', { wrap: false }), poolMat = new THREE.MeshBasicMaterial({ map: pool, transparent: true, opacity: 0.55, depthWrite: false });
function clubTable(x, z, ry, whole = true) { // folding table on wheels. The one you play on brings its own top
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; home.add(g);
  for (const s of [-1, 1]) {
    for (const q of [-1, 1]) { box(0.05, TH - 0.07, 0.05, legs, q * 0.6, (TH - 0.07) / 2, s * 1.12, g); box(0.045, TH - 0.2, 0.045, legs, q * 0.52, (TH - 0.2) / 2 + 0.12, s * 0.34, g); const w = add(new THREE.CylinderGeometry(0.05, 0.05, 0.035, 16), rubber, q * 0.52, 0.05, s * 0.34, g); w.rotation.z = Math.PI / 2; box(0.04, 0.04, 0.75, legs, q * 0.52, 0.12, s * 0.5, g); }
    box(1.24, 0.04, 0.03, legs, 0, 0.3, s * 1.12, g); box(1.08, 0.05, 0.05, legs, 0, 0.14, s * 0.34, g);
  }
  const p = add(new THREE.PlaneGeometry(2.5, 3.7), poolMat, 0, 0.018, 0, g); p.rotation.x = -Math.PI / 2; p.castShadow = p.receiveShadow = false;
  if (!whole) return;
  box(W, 0.05, L, legs, 0, TH - 0.027, 0, g); const top = still(add(new THREE.PlaneGeometry(W, L), blue, 0, TH, 0, g)); top.rotation.x = -Math.PI / 2;
  const n = still(add(new THREE.PlaneGeometry(W + 0.3, NET), mesh, 0, TH + NET / 2, 0, g)); n.receiveShadow = false; still(box(W + 0.3, 0.015, 0.006, tape, 0, TH + NET - 0.007, 0, g)); for (const q of [-1, 1]) box(0.02, NET + 0.06, 0.02, legs, q * (W / 2 + 0.15), TH + NET / 2 - 0.03, 0, g);
}
const emblem = c => mat('#ffffff', { map: bake(1024, 512, `vec4 px(vec2 uv) { // a bat and a ball
  vec2 p = (uv - .5) * vec2(2., 1.); vec3 c = vec3(${c}) * (.86 + .14 * fbm(uv, vec2(6., 3.))) * (.93 + .07 * tn(uv, vec2(300., 150.))); vec2 q = mat2(.8, .6, -.6, .8) * (p - vec2(-.03, .02));
  float bat = max(smoothstep(.165, .160, length(q * vec2(1., .94))), step(abs(q.x), .028) * step(-.29, q.y) * step(q.y, 0.)); bat *= 1. - smoothstep(.006, .002, abs(q.y + .115)) * step(abs(q.x), .13); float ball = smoothstep(.05, .046, length(p - vec2(.24, .16)));
  c = mix(c, vec3(.86, .92, .93), max(bat, ball) * .9); float e = min(min(uv.x, 1. - uv.x) * 2., min(uv.y, 1. - uv.y)); return vec4(c * (.7 + .3 * smoothstep(.0, .03, e)), 1.); }`, { srgb: true }), roughness: 0.8, normalMap: weave.normalMap });
const navy = emblem('.075, .14, .27'), royal = emblem('.05, .20, .50');
const barrier = (m, x0, z0, x1, z1) => { // a row of low folding screens
  const long = Math.hypot(x1 - x0, z1 - z0), n = Math.round(long / 1.42), a = Math.atan2(-(z1 - z0), x1 - x0); for (let i = 0; i < n; i++) { const k = (i + 0.5) / n, x = x0 + (x1 - x0) * k, z = z0 + (z1 - z0) * k, o = add(new THREE.BoxGeometry(long / n - 0.03, 0.72, 0.018), m, x, 0.4, z); o.rotation.y = a; for (const q of [-1, 1]) { const f = box(0.02, 0.02, 0.3, legs, x + Math.cos(a) * q * (long / n / 2 - 0.05), 0.02, z - Math.sin(a) * q * (long / n / 2 - 0.05)); f.rotation.y = a; } }
};
const painted = surface(1024, 1.6, 1.6, `
void surf(vec2 uv, out vec3 c, out float r, out float h) { // smooth painted blocks
  vec2 p = uv * vec2(4., 8.); p.x += .5 * mod(floor(p.y), 2.); vec2 f = fract(p) * vec2(.4, .2); float e = min(min(f.x, .4 - f.x), min(f.y, .2 - f.y)) * 1000., body = smoothstep(2., 8., e), big = fbm(uv, vec2(3.)), fine = fbm(uv, vec2(170.));
  c = vec3(.90) * (.88 + .16 * big + .06 * (fine - .5)) * mix(.86, 1., body); r = .58 + .15 * fine; h = body * 1.8 + fine * .5; }`);
const paintwork = c => inHall(mat(c, { ...painted }));
const sign = (lines, w, h, ink, paper) => { const c = document.createElement('canvas'); c.width = 1024; c.height = Math.round(1024 * h / w); const x = c.getContext('2d'); x.fillStyle = paper; x.fillRect(0, 0, c.width, c.height); x.fillStyle = ink; x.textAlign = 'center'; x.textBaseline = 'middle'; for (const [text, y, size] of lines) { x.font = `700 ${size * c.height}px "Barlow Condensed", "Arial Narrow", sans-serif`; x.fillText(text, 512, y * c.height, 960); } const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = 8; return mat('#ffffff', { map: t, roughness: 0.85 }); };
const bench = (x, z, ry, bag) => { const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; home.add(g); block(1.5, 0.05, 0.34, oak, 0.9, 0, 0.43, 0, g); for (const q of [-0.6, 0.6]) block(0.06, 0.41, 0.3, oak, 0.9, q, 0.205, 0, g); if (bag) { const m = mat(bag, { ...weave }), dark = mat('#26282c', { ...weave }); soft(0.52, 0.25, 0.26, 0.06, m, -0.3, 0.58, 0, g, 0.015, 8); box(0.44, 0.008, 0.012, dark, -0.3, 0.72, 0, g); for (const q of [-0.07, 0.07]) { const h = add(new THREE.TorusGeometry(0.11, 0.011, 6, 20, Math.PI), dark, -0.3, 0.68, q, g); h.scale.y = 0.8; } soft(0.3, 0.42, 0.2, 0.06, dark, 0.4, 0.21, 0.34, g, 0.015, 8); } };
const hall = (floor, wallMat, ceiling) => { // floor, four walls and a roof
  const { x, y, z, back } = HALL; plain(x * 2, z * 2, floor, 0, 4, 4).position.z = -back; still(block(x * 2, 0.1, z * 2, ceiling, 2.4, 0, y + 0.05, -back));
  for (const q of [-1, 1]) { still(block(0.1, y, z * 2, wallMat, 1.6, q * (x + 0.05), y / 2, -back)); still(block(x * 2, y, 0.1, wallMat, 1.6, 0, y / 2, -back + q * (z + 0.05))); }
  for (const q of [-8.8, -4.8, -0.8, 3.2, 7.2]) { const o = still(box(1.5, 2.1, 0.02, glow('#dfeaf4', 1.6), q, 2.55, z - back - 0.03)); o.receiveShadow = false; for (const k of [-0.75, 0, 0.75]) still(box(0.05, 2.1, 0.05, steel, q + k, 2.55, z - back - 0.05)); for (const k of [-1.05, 0, 1.05]) still(box(1.55, 0.05, 0.05, steel, q, 2.55 + k, z - back - 0.05)); } // tall windows behind you, placed so their light falls either side of the table
  veil(0, DAY, `float open(vec2 g) { float y = (${(z - back).toFixed(2)} - g.y) * ${(DAY[1] / DAY[2]).toFixed(4)}, x = g.x + y * ${(DAY[0] / DAY[1]).toFixed(4)}; vec2 w = abs(vec2(mod(x + 2.8, 4.) - 2., y - 2.55)); return abs(x) < 9. && w.x < .75 && w.y < 1.05 && w.x > .04 && w.y > .04 ? 1. : 0.; }`, z - back + 0.2);
};
const door = (x, z, ry, m) => { const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; home.add(g); box(1.9, 2.15, 0.06, steel, 0, 1.075, 0, g); for (const q of [-1, 1]) { box(0.86, 2.05, 0.05, m, q * 0.45, 1.03, 0.03, g); box(0.05, 0.3, 0.05, chrome, q * 0.1, 1.05, 0.07, g); } const e = still(box(0.42, 0.16, 0.05, glow('#59e08a', 1.6), 0, 2.4, 0.02, g)); e.receiveShadow = false; };

/* Club: red floor, pale blue walls, white and red posts, rows of strip lights */
rooms[4].group = home = new THREE.Group(); scene.add(home);
{
  const red = inHall(mat('#ffffff', surface(1024, 4, 4, `
void surf(vec2 uv, out vec3 c, out float r, out float h) { // sprung vinyl, scuffed where people play
  float big = fbm(uv, vec2(4.)), fine = fbm(uv, vec2(300.)), scuff = smoothstep(.62, .8, tn(uv + .03 * big, vec2(90., 14.))) * smoothstep(.45, .7, big), seam = smoothstep(.6, 1.6, min(uv.x, 1. - uv.x) * 4000.);
  c = vec3(.50, .115, .105) * (.90 + .16 * big + .10 * (fine - .5)) * mix(.75, 1., seam) + scuff * .025; r = .40 + .16 * big + .12 * scuff; h = fine * .22 + seam * .3; }`)));
  const roof = mat('#4a4643', { roughness: 0.95 }), upper = mat('#d9d6cf', { roughness: 0.7 }), lower = mat('#8e2320', { roughness: 0.6 }), T = HALL.y, tube = rooms[4].tube = glow('#fff6e8', 4.5);
  hall(red, paintwork('#c4e6f4'), roof);
  for (let z = -16; z < 9; z += 2.1) still(box(25, 0.14, 0.1, legs, 0, T - 0.08, z)); for (const x of [-4.75, 4.75]) still(box(0.24, 0.34, 26, roof, x, T - 0.3, -4));
  for (const x of [-10.2, -6.6, -2.6, 2.6, 6.6, 10.2]) for (let z = -15; z < 8; z += 3.6) { still(box(0.16, 0.06, 2.9, upper, x, T - 0.5, z)); const o = still(box(0.09, 0.03, 2.8, tube, x, T - 0.54, z)); o.receiveShadow = false; }
  for (const x of [-4.75, 4.75]) for (const z of [-8, 0.6, 7.4]) { rod(0.1, P3(x, 1.5, z), P3(x, T - 0.4, z), upper); rod(0.105, P3(x, 0, z), P3(x, 1.5, z), lower); }
  barrier(navy, -4.3, -6.5, 4.3, -6.5); for (const x of [-4.3, 4.3]) barrier(navy, x, -6.5, x, 6.6); barrier(navy, -12.2, -8.8, -4.4, -8.8); barrier(navy, 4.4, -8.8, 12.2, -8.8);
  const m = sign([['LONG RALLY', 0.40, 0.42], ['TABLE TENNIS CLUB', 0.76, 0.19]], 4.6, 1.7, '#16302c', '#f2efe6'); add(new THREE.PlaneGeometry(4.6, 1.7), m, 6.6, 2.75, -HALL.z - HALL.back + 0.02).castShadow = false;
  door(-6.4, -HALL.z - HALL.back + 0.03, 0, mat('#4d4a47', { roughness: 0.6 })); for (const x of [-2.4, 2.4]) { soft(1.0, 0.3, 0.22, 0.04, upper, x, 3.2, -HALL.z - HALL.back + 0.13, home, 0, 5); }
  { const c = add(new THREE.CylinderGeometry(0.24, 0.24, 0.05, 40), upper, 0, 3.15, -HALL.z - HALL.back + 0.04); c.rotation.x = Math.PI / 2; const e = add(new THREE.TorusGeometry(0.24, 0.022, 10, 40), legs, 0, 3.15, -HALL.z - HALL.back + 0.07); for (const [l, a] of [[0.13, 0.9], [0.19, -0.5]]) { const d = still(box(0.014, l, 0.006, legs, -Math.sin(a) * l / 2, 3.15 + Math.cos(a) * l / 2, -HALL.z - HALL.back + 0.075)); d.rotation.z = a; } }
  for (const [x, z, ry, bag] of [[-3.8, 1.6, Math.PI / 2, '#a32a3c'], [3.8, -2.6, Math.PI / 2, '#2a4f8c'], [-11.9, -5, Math.PI / 2, '#d8762c'], [11.9, -4, Math.PI / 2, '#3a6b4c'], [0, -16.4, 0, '#7d2f6b']]) bench(x, z, ry, bag);
  for (const g of rooms[4].games) clubTable(...g); clubTable(0, 0, 0, false); pendant(0, rooms[4].lamp, 0, spot, T - 0.1);
}
photograph(4);

/* Sports hall: maple floor with painted lines, timber beams, strings of flags */
rooms[5].group = home = new THREE.Group(); scene.add(home);
{
  const maple = inHall(mat('#ffffff', surface(2048, 4, 4, WOOD + `
void surf(vec2 uv, out vec3 c, out float r, out float h) { // narrow strips under old varnish
  float bx = floor(uv.x * 64.), ly = uv.y * 4. + hash(vec2(bx, 7.)), id = hash(vec2(bx, mod(floor(ly), 4.) + 40.)), tone = hash(vec2(id * 999., 3.)), gap = min(min(fract(uv.x * 64.), 1. - fract(uv.x * 64.)) * 62.5, min(fract(ly), 1. - fract(ly)) * 1000.), seam = smoothstep(.2, 1.4, gap), worn = fbm(uv, vec2(5.));
  c = plank(vec2(fract(uv.x * 64.) * .0625, fract(ly)) + id * 3., id, mix(vec3(.80, .56, .31), vec3(.88, .67, .41), tone), mix(vec3(.60, .37, .18), vec3(.72, .48, .25), tone)) * mix(.55, 1., seam); r = .24 + .18 * worn; h = seam * .3 + worn * .4; }`)));
  const T = HALL.y, cream = paintwork('#dccfae'), pale = mat('#e9e6de', { roughness: 0.85 }), timber = mat('#ffffff', { ...slatWood, color: new THREE.Color(1.9, 1.75, 1.45) }), line = inHall(mat('#1b1d22', { roughness: 0.35 })), bright = rooms[5].tube = glow('#fff2da', 5), edge = -HALL.z - HALL.back;
  hall(maple, cream, pale); for (const q of [-1, 1]) still(block(0.02, 1.7, 26, pale, 1.6, q * (HALL.x - 0.01), T - 0.85, -4)); still(block(25, 1.7, 0.02, pale, 1.6, 0, T - 0.85, edge + 0.01));
  for (const [w, d, x, z] of [[0.05, 24, -5.2, -4], [0.05, 24, 5.2, -4], [10.4, 0.05, 0, -7.6], [10.4, 0.05, 0, 7], [23, 0.05, 0, -15.9]]) { const o = still(add(new THREE.PlaneGeometry(w, d), line, x, 0.004, z)); o.rotation.x = -Math.PI / 2; }
  { const o = still(add(new THREE.RingGeometry(1.78, 1.83, 64), line, 0, 0.004, -7.6)); o.rotation.x = -Math.PI / 2; }
  const beams = [-15, -11, -7, -3, 1, 5]; for (const z of beams) still(block(25, 0.5, 0.2, timber, 0.9, 0, T - 0.25, z)); for (const x of [-12.35, 12.35]) for (const z of beams) block(0.3, T - 0.5, 0.26, timber, 0.9, x, (T - 0.5) / 2, z);
  for (const x of [-8.6, -3, 3, 8.6]) for (const z of [-13, -9, -5, -1, 3]) { still(add(new THREE.CylinderGeometry(0.2, 0.24, 0.16, 28), legs, x, T - 0.14, z)); const o = still(add(new THREE.CylinderGeometry(0.19, 0.19, 0.02, 28), bright, x, T - 0.225, z)); o.receiveShadow = false; }
  const cloth = mat('#ffffff', { side: THREE.DoubleSide, roughness: 0.9, map: bake(2048, 128, `vec4 px(vec2 uv) { // sixteen made-up flags
    float k = floor(uv.x * 16.); vec2 f = vec2(fract(uv.x * 16.), uv.y); float t = mod(k, 8.); vec3 a = vec3(.80, .11, .12), b = vec3(.93, .92, .88); if (hash(vec2(k, 1.)) > .4) a = vec3(.07, .16, .50); if (hash(vec2(k, 2.)) > .72) a = vec3(.05, .36, .24); if (hash(vec2(k, 3.)) > .5) b = vec3(.95, .76, .12);
    float m = t < 1. ? step(.5, f.x) : t < 2. ? step(.33, f.y) * step(f.y, .67) : t < 3. ? step(abs(f.x - .5), .12) + step(abs(f.y - .5), .12) : t < 4. ? step(length(f - .5), .26) : t < 5. ? step(f.x + f.y, 1.) : t < 6. ? mod(floor(f.x * 3.) + floor(f.y * 3.), 2.) : t < 7. ? step(.25, f.x) * step(f.x, .75) * step(.25, f.y) * step(f.y, .75) : step(abs(f.x - f.y), .16) + step(abs(1. - f.x - f.y), .16); return vec4(mix(a, b, min(m, 1.)), 1.); }`, { srgb: true, wrap: false }) });
  const string = mat('#cfcabd'); let n = 0; for (const [z, sag] of [[-13, 0.35], [-9, 0.4], [-5, 0.35]]) { const y = x => T - 0.62 - sag * (1 - (x / 12.3) ** 2); still(add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 13 }, (_, i) => P3((i / 6 - 1) * 12.3, y((i / 6 - 1) * 12.3), z))), 48, 0.005, 5), string, 0, 0, 0));
    for (let x = -11.8; x < 12; x += 0.62, n++) { const pen = n % 3 === 1, g = new THREE.PlaneGeometry(pen ? 0.26 : 0.4, pen ? 0.4 : 0.32, 4, 1), p = g.attributes.position, u = g.attributes.uv; for (let i = 0; i < p.count; i++) { u.setX(i, (n * 5 % 16 + 0.03 + u.getX(i) * 0.94) / 16); if (pen && p.getY(i) < 0) p.setX(i, p.getX(i) * 0.12); p.setZ(i, Math.sin(p.getX(i) * 14 + n) * 0.02 * (p.getY(i) < 0 ? 1 : 0.2)); } g.computeVertexNormals(); const o = still(add(g, cloth, x, y(x) - (pen ? 0.2 : 0.16), z)); o.rotation.x = Math.sin(n * 2.3) * 0.1; } }
  barrier(royal, -4.3, -6.5, 4.3, -6.5); for (const x of [-4.3, 4.3]) barrier(royal, x, -6.5, x, 6.6); barrier(royal, -12.1, -9.3, 12.1, -9.3);
  const dark = mat('#34373d', { roughness: 0.6 }); door(-7.6, edge + 0.03, 0, dark); door(7.6, edge + 0.03, 0, dark); const m = sign([['LONG RALLY', 0.36, 0.36], ['SPORTS HALL', 0.72, 0.26]], 2.6, 1.1, '#f6f9f8', '#1d3f73'); add(new THREE.PlaneGeometry(2.6, 1.1), m, 0, 2.05, edge + 0.03).castShadow = false;
  const day = glow('#dfeaf4', 2.6); for (const z of [-13, -9, -5, -1, 3]) { still(box(0.05, 0.62, 1.7, steel, HALL.x - 0.03, 3.05, z)); for (const q of [-0.4, 0.4]) { const o = still(box(0.02, 0.52, 0.74, day, HALL.x - 0.06, 3.05, z + q)); o.receiveShadow = false; } }
  for (const [x, z, ry, bag] of [[3.8, -3.2, Math.PI / 2, '#2a6b5c'], [-11.7, -6, Math.PI / 2, '#a32a3c'], [11.7, -5, Math.PI / 2, '#d8a22c'], [-3.4, -16.2, 0, '#2a4f8c'], [3.6, -16.2, 0, 0]]) bench(x, z, ry, bag);
  for (const g of rooms[5].games) clubTable(...g); clubTable(0, 0, 0, false); pendant(0, rooms[5].lamp, 0, spot, T);
}
photograph(5);

/* Tennis court: an open day, with tables spread over a hard court */
rooms[6].group = home = new THREE.Group(); scene.add(home);
{
  const C = -8; home.add(sky.clone()); const list = []; for (let i = 0; i < 34; i++) { const a = i / 34 * Math.PI * 2 + rnd() * 0.1, d = 21 + (i % 3) * 4 + rnd() * 3; const x = Math.sin(a) * d, z = C + Math.cos(a) * d; if (Math.abs(x) > 13 || Math.abs(z - C) > 18.5) list.push({ x, z, h: 7 + rnd() * 5, r: 2.7 + rnd() * 1.4 }); }
  lawn(list, false); grove(list, one => { for (let i = 0; i < 70; i++) { const a = i / 70 * Math.PI * 2, d = 28 + (i % 3) * 3; clump(one, P3(Math.sin(a) * d, 1.1, C + Math.cos(a) * d), P3(1.9, 1.5 + rnd() * 0.9, 1.6), 17, 0.62, [0.7, 0.8, 0.7], 0.85); } });
  const acrylic = surface(1024, 3, 3, 'void surf(vec2 uv, out vec3 c, out float r, out float h) { float big = fbm(uv, vec2(3.)), fine = fbm(uv, vec2(340.)), mark = smoothstep(.66, .8, tn(uv + .02 * big, vec2(16., 70.))) * big; c = vec3(.93) * (.84 + .2 * big + .16 * (fine - .5)) - mark * .08; r = .78 + .16 * fine; h = fine * 1.1; }');
  const inner = mat('#3f7358', { ...acrylic }), outer = mat('#8a4a3a', { ...acrylic }), paintLine = mat('#e6e4dc', { roughness: 0.75 }), X = 10.4, near = 8, far = C - 16;
  const lay = (w, d, m, x, y, z) => { const o = plain(w, d, m, y, 3, 3); o.position.x = x; o.position.z = z; return o; }; lay(X * 2, near - far, outer, 0, 0, (near + far) / 2); lay(10.97, 23.77, inner, 0, 0.003, C);
  for (const [w, d, x, z] of [[0.05, 23.77, -5.46, C], [0.05, 23.77, 5.46, C], [0.05, 23.77, -4.09, C], [0.05, 23.77, 4.09, C], [10.97, 0.09, 0, C - 11.84], [10.97, 0.09, 0, C + 11.84], [8.23, 0.05, 0, C - 6.4], [8.23, 0.05, 0, C + 6.4], [0.05, 12.8, 0, C]]) lay(w, d, paintLine, x, 0.006, z);
  for (const x of [-1, 1]) { rod(0.04, P3(x * 6.4, 0, C), P3(x * 6.4, 1.07, C), black); } { const o = still(metric(add(new THREE.PlaneGeometry(12.8, 0.94), mesh, 0, 0.5, C).geometry, 1.6, 0.94) && home.children[home.children.length - 1]); o.receiveShadow = false; still(box(12.8, 0.07, 0.012, tape, 0, 0.97, C)); }
  const screen = mat('#1f3d2e', { ...weave, side: THREE.DoubleSide }), wire = new THREE.MeshStandardMaterial({ color: lin('#4a5a52'), roughness: 0.6, transparent: true, depthWrite: false, side: THREE.DoubleSide, map: bake(256, 256, 'vec4 px(vec2 uv) { vec2 p = fract(vec2(uv.x + uv.y, uv.x - uv.y) * 4.); float d = min(min(p.x, 1. - p.x), min(p.y, 1. - p.y)); return vec4(vec3(1.), smoothstep(.09, .05, d)); }') });
  for (const [x, z, w, ry] of [[0, far, X * 2, 0], [0, near, X * 2, 0], [-X, (near + far) / 2, near - far, Math.PI / 2], [X, (near + far) / 2, near - far, Math.PI / 2]]) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; home.add(g); const s = block(w, 1.85, 0.01, screen, 0.12, 0, 0.98, 0, g); s.castShadow = true; const o = still(metric(add(new THREE.PlaneGeometry(w, 1.2), wire, 0, 2.5, 0, g).geometry, 0.3) && g.children[g.children.length - 1]); o.receiveShadow = false;
    for (let i = 0, n = Math.round(w / 3); i <= n; i++) rod(0.03, P3((i / n - 0.5) * w, 0, 0), P3((i / n - 0.5) * w, 3.1, 0), black, g); for (const y of [1.9, 3.1]) rod(0.022, P3(-w / 2, y, 0), P3(w / 2, y, 0), black, g);
  }
  for (const [x, z, ry, bag] of [[-9.7, -1.5, Math.PI / 2, '#a32a3c'], [9.7, -7.4, Math.PI / 2, '#2a4f8c'], [9.7, 0.5, Math.PI / 2, '#d8a22c'], [-9.7, -12, Math.PI / 2, 0]]) bench(x, z, ry, bag);
  for (const g of rooms[6].games) clubTable(...g); clubTable(0, 0, 0, false); gantry();
}
veil(5.6, rooms[6].from, LEAVES);
photograph(6);
court.visible = true;

for (const m of [bricks, concrete, planks]) m.userData.last = 1; // drawn after everything in front of them, so hidden parts cost nothing
for (const o of [...rooms.map(r => r.group), court, stand]) GFX.join(o);
home = scene;

/* Ball: matte plastic with a faint seam and a small printed mark, so its spin can be read; streak, contact shadow, guide ring */
const shade = bake(128, 128, 'vec4 px(vec2 uv) { float d = length(uv - .5) * 2.; return vec4(0., 0., 0., .5 * exp(-d * d * 5.) * smoothstep(1., .8, d)); }', { wrap: false });
const shellTex = bake(1024, 512, `vec4 px(vec2 uv) {
  vec2 q = (uv - vec2(.25, .66)) * vec2(2., 1.); vec2 q2 = (uv - vec2(.75, .34)) * vec2(2., 1.); float seam = smoothstep(.004, .001, abs(uv.y - .5));
  float mark = 0.; for (int i = -1; i <= 1; i++) { vec2 o = vec2(float(i) * .085, 0.); mark = max(mark, max(smoothstep(.030, .026, length(q - o)), smoothstep(.030, .026, length(q2 - o)))); } // three dots, like a competition mark
  return vec4(mix(vec3(.965, .955, .93) * (1. - seam * .10), vec3(.42, .13, .24), mark * .85), 1.); }`, { srgb: true });
const ball = add(new THREE.SphereGeometry(R, 40, 28), soften(mat('#ffffff', { map: shellTex, roughness: 0.46, emissive: lin('#fff6ea'), emissiveIntensity: 0.1 }), [0.45, 0.42, 0.36], 'ball'), 0, 1, 0);
const basic = (color, opacity) => new THREE.MeshBasicMaterial({ color: lin(color), transparent: true, opacity, depthWrite: false });
// One soft ribbon behind the ball: its first few centimetres are motion blur, the rest fades out in the spin colour.
const TRAIL = 17, trail = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { tint: { value: new THREE.Color(1, 1, 1) } },
  vertexShader: 'attribute vec2 k; varying vec2 vK; void main() { vK = k; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }',
  fragmentShader: 'uniform vec3 tint; varying vec2 vK; void main() { float e = 1. - vK.x * vK.x; gl_FragColor = vec4(mix(tint, vec3(1.), clamp(1. - vK.y * 5., 0., 1.) * .6), e * e * (.55 * exp(-vK.y * 9.) + .16 * (1. - vK.y))); }' }));
{
  const n = TRAIL, ix = []; for (let i = 0; i < n - 1; i++) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); trail.geometry.setIndex(ix);
  trail.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6), 3)); trail.geometry.setAttribute('k', new THREE.BufferAttribute(new Float32Array(n * 4).map((_, i) => i % 2 ? (i >> 2) / (n - 1) : i % 4 ? 1 : -1), 2)); trail.frustumCulled = false; scene.add(trail);
}
// Focus mode's lighting: everything but the overhead lamp fades out, and a faint beam shows in the air above the table.
const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 1.5, 2.5, 48, 1, true), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { k: { value: 0 } },
  vertexShader: 'varying vec3 vN, vP; varying float vY; void main() { vY = uv.y; vN = normalMatrix * normal; vec4 p = modelViewMatrix * vec4(position, 1.); vP = p.xyz; gl_Position = projectionMatrix * p; }',
  fragmentShader: 'uniform float k; varying vec3 vN, vP; varying float vY; void main() { float f = abs(dot(normalize(vN), normalize(vP))); gl_FragColor = vec4(vec3(1., .86, .66) * k * f * f * vY * vY, 1.); }' }));
beam.visible = false; scene.add(beam);
const lit = new Set(), fades = []; // lit: surfaces that reflect the room. fades: things that shine by themselves
function wire() { // finds every material, again each time focus starts, because the players load late
  scene.traverse(o => {
    const m = o.material; if (!m || lit.has(m)) return;
    if (m.isMeshStandardMaterial) { m.userData.env = m.envMapIntensity; m.userData.keep = m.userData.keep || (o.isSkinnedMesh ? 0.32 : 0.04); lit.add(m); }
  });
}
scene.traverse(o => { const m = o.material; if (m && !m.transparent && (m.isMeshBasicMaterial || (!o.receiveShadow && o.visible)) && m !== spot && !fades.some(f => f[0] === m.color)) { fades.push([m.color, m.color.clone()]); if (m.emissive) fades.push([m.emissive, m.emissive.clone()]); } });
function dim(d) {
  const left = 1 - d; view.film = rooms[here].film ?? 1; view.u.exposure.value = 1.5 * (rooms[here].expose || 1); view.dim(d); lamps[0].intensity = rooms[here].over + d * (1.6 - rooms[here].over); lamps[1].intensity = rooms[here].sun * left * left;
  for (const m of lit) m.envMapIntensity = m.userData.env * (m.userData.keep + (1 - m.userData.keep) * left);
  for (const [c, was] of fades) c.copy(was).multiplyScalar(0.002 + left * left);
  ball.material.emissiveIntensity = 0.1 + d * 0.3; beam.visible = d > 0.02; beam.material.uniforms.k.value = d * 0.16;
}
function enter(n) { // switches room
  rooms.forEach((r, i) => { r.group.visible = i === n; }); $('place').textContent = rooms[n].name; $('which').textContent = `Place ${n + 1} of ${rooms.length}`; $('vista').src = `models/${rooms[n].name.toLowerCase().replace(' ', '-')}.jpg`; court.face.material = rooms[n].blue ? blue : paint; stand.visible = !rooms[n].blue; light(n); crowd.seat(); dim(mood.dark); view.fresh();
  try { localStorage.setItem('room', n); } catch {} // storage can be blocked; the game then just opens in the loft
  const top = rooms[n].lamp, tall = top - 1.1; beam.scale.y = tall / 2.5; beam.position.y = 1.1 + tall / 2;
}
const flat = (geo, m) => { const o = new THREE.Mesh(geo, m); o.rotation.x = -Math.PI / 2; scene.add(o); return o; };
const blob = flat(new THREE.PlaneGeometry(0.13, 0.13), new THREE.MeshBasicMaterial({ map: shade, transparent: true, depthWrite: false }));
const ring = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.0032, 8, 64), basic('#7fe0c3', 0.7)); scene.add(ring);

/* paddles and players */
// Rubber that has been played with: dull prints where the ball bites, thickest around the middle, a few scratches, a rim knocked on tables, and the pimples under the sheet just showing.
const played = (color, seed) => { const c = new THREE.Color(color); return mat('#ffffff', { ...surface(512, 0.16, 0.16, `void surf(vec2 uv, out vec3 c, out float r, out float h) {
  vec2 p = (uv - .5) * .16, g = p / .0021; float fine = vn(p * 5200.), cloud = fbm(uv + ${seed}., vec2(7.)), prints = 0., cuts = 0.;
  for (int i = 0; i < 44; i++) { float k = float(i) + ${seed}. * 50.; vec2 o = p - vec2(0., .012) - vec2(cos(k * 2.4), sin(k * 2.4)) * .058 * pow(hash(vec2(k, 1.)), .8); o = vec2(o.x + o.y * (hash(vec2(k, 4.)) - .5), o.y * .55); float d = .0045 + .0035 * hash(vec2(k, 2.)); prints += smoothstep(d, d * .35, length(o)) * (.25 + .5 * hash(vec2(k, 3.))); }
  for (int i = 0; i < 9; i++) { float k = float(i) + ${seed}. * 20., a = hash(vec2(k, 6.)) * 3.1416; vec2 o = p - (vec2(hash(vec2(k, 7.)), hash(vec2(k, 8.))) - .5) * .12; o = vec2(dot(o, vec2(cos(a), sin(a))), dot(o, vec2(-sin(a), cos(a)))); cuts = max(cuts, smoothstep(.0005, .0001, abs(o.y + o.x * o.x * 4.)) * smoothstep(.016, .006, abs(o.x))); }
  prints = min(prints, 1.) * (.55 + .6 * fine) * (.6 + .6 * cloud); float rim = 1. - length(p / vec2(.0746, .0786)), knock = smoothstep(.055, .0, rim) * smoothstep(.5, .68, vn(p * 210. + ${seed}. * 7.)) * smoothstep(-.02, .03, p.y);
  float pip = smoothstep(.34, .22, length(fract(vec2(g.x, g.y * 1.1547 + .5 * floor(g.x))) - .5)); vec3 base = vec3(${[c.r, c.g, c.b].map(v => v.toFixed(3))});
  c = base * (.90 + .16 * cloud) * (1. - .035 * pip) + prints * .062 + cuts * .08 + smoothstep(.09, .0, rim) * .02; c = mix(c, vec3(.66, .47, .28), knock * .8);
  r = .36 + .10 * cloud + prints * .30 + cuts * .2 + knock * .3; h = pip * .012 + fine * .006 - cuts * .05 - knock * .25;
}`) }); };
// side: which rubber is coloured, so each player's coloured side faces the camera.
function paddle(color, side) {
  const g = new THREE.Group(), wood = mat('#f0cfa4', { map: slatWood.map, roughness: 0.42 }), ply = mat('#e9cda0', { roughness: 0.7 });
  // Blade outline: a slightly tall oval that narrows into the handle.
  const outline = (k, cut) => {
    const o = new THREE.Shape();
    for (let i = 0; i <= 48; i++) { const a = i / 48 * Math.PI * 2, x = Math.sin(a) * 0.076 * k, y = Math.cos(a) * 0.08 * k; o[i ? 'lineTo' : 'moveTo'](x, Math.max(y, cut)); }
    return o;
  };
  const slab = (o, d, m, z) => add(new THREE.ExtrudeGeometry(o, { depth: d, bevelEnabled: false, curveSegments: 24 }), m, 0, 0, z, g);
  slab(outline(1, -0.08), 0.006, ply, -0.003);
  const sponge = mat('#e0953a', { roughness: 0.95 }), sheet = (c, q) => played(c, side + 2 + q * 0.5 + 0.5);
  for (const q of [1, -1]) { slab(outline(0.985, -0.062), 0.0021, sponge, q > 0 ? 0.003 : -0.0051); const o = slab(outline(0.982, -0.0622), 0.0016, sheet(q === side ? color : '#17171a', q), q > 0 ? 0.0051 : -0.0067), p = o.geometry.attributes.position, u = o.geometry.attributes.uv; for (let i = 0; i < p.count; i++) u.setXY(i, p.getX(i) / 0.16 + 0.5, p.getY(i) / 0.16 + 0.5); if (q === side) g.face = o; }
  // Flared handle: two scales either side of the blade, with a dark inlay.
  const grip = new THREE.LatheGeometry([[0, -0.053], [0.0135, -0.053], [0.0158, -0.0515], [0.0166, -0.047], [0.0142, -0.024], [0.0132, 0.008], [0.0136, 0.036], [0.0128, 0.046], [0.0098, 0.051], [0, 0.052]].map(q => new THREE.Vector2(...q)), 32); grip.scale(1.1, 1, 0.82);
  const u = grip.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * 0.15, u.getY(i) * 0.045);
  add(grip, wood, 0, -0.118, 0, g); for (const q of [-1, 1]) box(0.0035, 0.084, 0.001, mat('#6d1f35', { roughness: 0.4 }), 0, -0.117, q * 0.0108, g);
  scene.add(g); return g;
}
const UP = new THREE.Vector3(0, 1, 0), V = (x, y, z) => new THREE.Vector3(x, y, z);
const Q = () => new THREE.Quaternion(), posOf = o => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
// The rotation whose y axis runs along dir, with z leaning toward side.
function basis(dir, side) {
  const y = dir.clone().normalize(), z = side.clone().addScaledVector(y, -side.dot(y)).normalize();
  return Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(y.clone().cross(z), y, z));
}
// How far 'to' is rolled about axis compared with 'from', in -pi..pi.
function rollOf(to, from, axis) {
  const d = to.clone().multiply(from.clone().invert()), h = 2 * Math.atan2(V(d.x, d.y, d.z).dot(axis), d.w);
  return Math.atan2(Math.sin(h), Math.cos(h));
}
// What each texel shows: r skin, g hair, b cloth, a eye. Judged by colour, and by place where colour is not enough.
const KINDS = (() => {
  const soft = one => `uniform sampler2D src; vec4 one(vec2 uv) { vec3 c = texture2D(src, uv).rgb; float l = lum(c); vec2 q = vec2(uv.x, 1. - uv.y); ${one} }
    vec4 px(vec2 uv) { vec4 s = vec4(0.); for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) s += one(uv + vec2(i, j) / 700.); return s / 9.; }`;
  const skin = 'float warm = smoothstep(.02, .08, c.r - c.g) * smoothstep(.05, .13, c.r - c.b) * smoothstep(.12, .2, c.r);';
  return {
    head: soft(`float eye = step(.2, q.x) * step(q.x, .355) * step(.845, q.y), mouth = step(q.x, .22) * step(.6, q.y) * smoothstep(.45, .35, l), face = max(step(abs(q.x - .5), .14) * step(.225, q.y), max(step(abs(q.x - .5), .178) * step(.28, q.y), step(abs(q.x - .5), .26) * step(.395, q.y))) * step(q.y, .5);
      float hair = smoothstep(.42, .29, l) * step(q.y, .5) * (1. - face); hair = max(hair, step(.38, q.x) * step(.62, q.y) * smoothstep(.4, .3, l)); return vec4((1. - hair) * (1. - eye) * (1. - mouth), hair, 0., eye);`),
    you: soft(`${skin} warm *= step(q.y, .86) + step(q.x, .22) + step(.76, q.x); warm = min(warm, 1.); return vec4(warm, 0., 1. - warm, 0.);`),
    rival: soft(`${skin} warm *= smoothstep(2.3, 1.9, c.r / max(c.g, .01)) * step(.2, l); warm = smoothstep(.15, .5, warm); return vec4(warm, 0., 1. - warm, 0.);`),
  };
})();
// Fine relief too small for the photo textures. rg: skin pores and creases, ba: woven thread.
const micro = bake(1024, 1024, `
float pores(vec2 uv) { vec2 p = uv * 56., i = floor(p); float d = 1., e = 1.; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 o = i + vec2(x, y), k = mod(o, 56.); float l = length(p - o - vec2(hash(k), hash(k + 71.))); if (l < d) { e = d; d = l; } else e = min(e, l); } return smoothstep(0., .22, e - d) * .7 + smoothstep(0., .3, d) * .5; }
float thread(vec2 uv) { vec2 p = uv * 72.; float over = step(.5, fract((floor(p.x) + floor(p.y)) * .5)); vec2 f = abs(fract(p) - .5); return mix(1. - f.x * 1.6, 1. - f.y * 1.6, over); }
vec4 px(vec2 uv) { float e = 1. / 1024.; vec2 x = vec2(e, 0.), y = vec2(0., e);
  return vec4(vec2(pores(uv - x) - pores(uv + x), pores(uv - y) - pores(uv + y)) * 1.1, vec2(thread(uv - x) - thread(uv + x), thread(uv - y) - thread(uv + y)) * 1.3) * .5 + .5; }`);
const fibres = bake(1024, 1024, 'vec4 px(vec2 uv) { float bend = (fbm(uv, vec2(5., 4.)) - .5) * .035; vec2 q = vec2(uv.x + bend, uv.y); return vec4(tn(q, vec2(256., 7.)) * .65 + tn(q, vec2(512., 11.)) * .35, fbm(uv, vec2(24., 5.)), tn(uv, vec2(32.)), 1.); }');
const ALONG = `{ // direction of the strands: down the texture
  vec3 a = dFdx(-vViewPosition), b = dFdy(-vViewPosition); vec2 s = dFdx(vUv), t = dFdy(vUv); hairDir = normalize(cross(b, normal) * s.y + cross(normal, a) * t.y + vec3(1e-5)); }`;
// Sweat drops: relief in red and green, the drop in blue, and in alpha how soaked the skin must be before that drop appears.
const beads = bake(1024, 1024, `vec4 px(vec2 uv) {
  vec2 n = vec2(24.), p = uv * n, i = floor(p); float id = i.x + i.y * 24.; vec2 c = vec2(hash(vec2(id, 1.)), hash(vec2(id, 2.))) * .4 + .3, o = (fract(p) - c) * vec2(1., .85); float r = .12 + .17 * hash(vec2(id, 3.)), d = length(o) / r;
  float in1 = smoothstep(1., .8, d); return vec4(.5 + .5 * o / r * in1, in1, (.37 + 2.33 * hash(vec2(id, 4.))) / 2.7); }`); // most cells never get one
function person(s, mask, tiles, wet) {
  Object.assign(s.uniforms, { uWet: wet, uBeads: { value: beads }, uMask: mask, uMicro: { value: micro }, uFibre: { value: fibres } });
  const put = (a, b) => { s.fragmentShader = s.fragmentShader.replace(a, b); };
  if (tiles < 10) s.fragmentShader = '#define HEAD\n' + s.fragmentShader;
  put('#include <map_pars_fragment>', '#include <map_pars_fragment>\nuniform sampler2D uMask, uMicro, uFibre, uBeads; uniform float uWet;');
  put('#include <map_fragment>', `#include <map_fragment>
    vec4 part = texture2D(uMask, vUv), fine = texture2D(uMicro, vUv * ${tiles}.) * 2. - 1., fibre = texture2D(uFibre, vUv * vec2(3., 2.));
    diffuseColor.rgb *= mix(vec3(1.), vec3(.55 + .8 * fibre.r), part.g) * mix(vec3(1.), vec3(1., .985, .96) * (.94 + .12 * fibre.b), part.r) * (1. - .12 * part.a);
    // Sweat: an even sheen, then drops standing on it.
    float damp = uWet * part.r * (.72 + .28 * fibre.b); vec4 bead = texture2D(uBeads, vUv * ${tiles}.); bead.b *= part.r * smoothstep(bead.a * 2.7 - .1, bead.a * 2.7 + .05, uWet);
    diffuseColor.rgb *= mix(vec3(1.), vec3(.94, .87, .84), uWet * part.r);`);
  put('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
    roughnessFactor = dot(part, vec4(clamp(.30 + roughnessFactor * .28 + .10 * (fibre.b - .5), .36, .72), .62, max(roughnessFactor, .82), .05)) / max(dot(part, vec4(1.)), .01);
    roughnessFactor = mix(mix(roughnessFactor, .26, sqrt(damp) * .9), .16, bead.b);`);
  put('#include <normal_fragment_maps>', `vec3 mapN = texture2D(normalMap, vUv, ${tiles < 10 ? '2.6 * part.r' : '0.'}).xyz * 2. - 1.; mapN.xy *= 1. + part.b * .55 - part.r * .2; // the face map has blocky dents: blurred on skin
    mapN.xy += fine.xy * part.r * ${tiles > 9 ? '.30' : '.34'} + fine.zw * part.b * .8;
    mapN.xy += (bead.xy * 2. - 1.) * bead.b * .5;
    mapN.x += (fibre.r - .5) * part.g * .9; normal = normalize(mix(perturbNormal2Arb(-vViewPosition, normal, mapN, faceDirection), geometryNormal, part.a));`);
  put('#include <lights_fragment_begin>', 'softPart = part.r; hairPart = part.g * fibre.r * fibre.g * 1.6; ' + ALONG + '\n#include <lights_fragment_begin>');
  put('#include <lights_fragment_end>', `#include <lights_fragment_end>
    { float rim = pow(1. - saturate(dot(geometry.normal, geometry.viewDir)), 3.); reflectedLight.indirectDiffuse += part.b * rim * .4 * iblIrradiance * RECIPROCAL_PI * (diffuseColor.rgb * .7 + .02); // cloth fuzz
      reflectedLight.indirectSpecular *= 1. - .55 * part.g - .25 * part.r - .2 * damp; reflectedLight.directSpecular *= 1. + damp * 1.1; }`);
}
// Loose hair: thin see-through layers, each a little further from the scalp and drawn only where a strand reaches that far.
function strands(m, key, layers) {
  return soften(m, [0.2, 0.15, 0.12], key, s => {
    s.uniforms.uFibre = { value: fibres }; s.fragmentShader = '#define HEAD\n' + s.fragmentShader;
    if (layers) s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 fur; varying vec2 vFur;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFur = fur; transformed += (objectNormal + vec3(0., -.45, 0.) * fur.x) * fur.x * fur.y;');
    const put = (a, b) => { s.fragmentShader = s.fragmentShader.replace(a, b); };
    put('#include <map_pars_fragment>', '#include <map_pars_fragment>\nuniform sampler2D uFibre;' + (layers ? ' varying vec2 vFur;' : ''));
    put('#include <map_fragment>', '#include <map_fragment>\n' + (layers ? `vec4 fibre = texture2D(uFibre, vUv * vec2(4., 3.) + vec2(0., vFur.x * .02)); float reach = fibre.r * (.62 + .7 * fibre.g);
      diffuseColor.a = smoothstep(vFur.x * .72 + .10, vFur.x * .72 + .26, reach) * smoothstep(.05, .3, vFur.y) * smoothstep(.17, .08, dot(diffuseColor.rgb, vec3(.3, .59, .11))); if (diffuseColor.a < .04) discard; diffuseColor.rgb *= (.35 + .65 * vFur.x) * (.35 + 1.25 * fibre.r);`
      : 'vec4 fibre = texture2D(uFibre, vUv * 2.); diffuseColor.a = smoothstep(.18, .62, diffuseColor.a); if (diffuseColor.a < .04) discard; diffuseColor.rgb *= .6 + .7 * fibre.r;'));
    put('#include <lights_fragment_begin>', 'softPart = .5; hairPart = fibre.r * fibre.g * 1.6; ' + ALONG + '\n#include <lights_fragment_begin>');
    put('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.indirectSpecular *= .3 * fibre.r + .08; reflectedLight.directSpecular *= .25 + .9 * fibre.r;');
  });
}
// Builds the hair layers over the parts of the head whose texture shows hair. Needs both the model and its picture.
function furry(f, name) {
  if (!f.mesh || !f.part.head || f.fur) return;
  const head = f.mesh.find(o => o.geometry.attributes.uv && o.name.startsWith('head')), g = head.geometry, n = g.attributes.position.count, ix = g.index.array, LAYERS = 14, long = name === 'you' ? 1.2 : 0.95; // cm
  const c = document.createElement('canvas'), S = 256; c.width = c.height = S; const x = c.getContext('2d'); x.drawImage(f.part.head, 0, 0, S, S); const d = x.getImageData(0, 0, S, S).data;
  const hair = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const u = g.attributes.uv.getX(i), v = 1 - g.attributes.uv.getY(i); if (v > 0.5 || (Math.abs(u - 0.5) < 0.14 && v > 0.22) || (Math.abs(u - 0.5) < 0.178 && v > 0.28) || (Math.abs(u - 0.5) < 0.26 && v > 0.395)) continue;
    let s = 0; for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) { const k = (clamp(v * S + b | 0, 0, S - 1) * S + clamp(u * S + a | 0, 0, S - 1)) * 4; s += clamp((0.42 - (d[k] * 0.3 + d[k + 1] * 0.59 + d[k + 2] * 0.11) / 255) / 0.14, 0, 1); }
    hair[i] = s / 25;
  }
  const keep = []; for (let t = 0; t < ix.length; t += 3) if (Math.max(hair[ix[t]], hair[ix[t + 1]], hair[ix[t + 2]]) > 0.35) keep.push(ix[t], ix[t + 1], ix[t + 2]);
  const geo = new THREE.BufferGeometry(), fur = new Float32Array(n * LAYERS * 2), all = [];
  for (const k in g.attributes) { const a = g.attributes[k], z = a.itemSize, src = a.isInterleavedBufferAttribute ? null : a.array.subarray(0, n * z), arr = new (src ? a.array.constructor : Float32Array)(n * z * LAYERS); for (let l = 0; l < LAYERS; l++) if (src) arr.set(src, l * n * z); else for (let i = 0; i < n; i++) for (let q = 0; q < z; q++) arr[(l * n + i) * z + q] = a.data.array[i * a.data.stride + a.offset + q]; geo.setAttribute(k, new THREE.BufferAttribute(arr, z, a.normalized)); }
  for (let l = 0; l < LAYERS; l++) { for (let i = 0; i < n; i++) { fur[(l * n + i) * 2] = (l + 1) / LAYERS; fur[(l * n + i) * 2 + 1] = hair[i] * long; } for (const k of keep) all.push(l * n + k); }
  geo.setAttribute('fur', new THREE.BufferAttribute(fur, 2)); geo.setIndex(all);
  f.fur = new THREE.SkinnedMesh(geo, strands(new THREE.MeshStandardMaterial({ map: head.material.map, roughness: 0.62, skinning: true, alphaToCoverage: true }), 'fur', true));
  f.fur.frustumCulled = false; f.fur.receiveShadow = true; head.parent.add(f.fur); f.fur.bind(head.skeleton, head.bindMatrix); f.mesh.push(f.fur);
}
/* Players: rigged Microsoft Rocketbox avatars (MIT, see models/rocketbox-license.txt), shrunk and recoloured.
   Each bone is turned from its rest direction to the direction the stroke asks for. */
function player(name) {
  const g = new THREE.Group(), f = { g, wet: { value: 0 }, mask: {}, part: {}, pose: READY, m: { run: 0, side: 0, rise: 0, dip: 0, low: 0, spring: 0 }, trunk: Object.fromEntries(['twist', 'hips', 'sink', 'shift', 'drive', 'drop'].map(k => [k, { x: 0, v: 0 }])), coil: 0, fore: true, room: [0, 0], sw: -1, palm: 1, roll: 0, bend: 0, look: V(0, 1, 0), feet: [-1, 1].map(q => ({ q, t: 1, heel: 0, now: null, from: null, to: null })) };
  scene.add(g);
  const pic = (file, color, then) => { const url = `models/${name}-${file}`, done = () => { renderer.initTexture(t); if (then) then(t); };
    // A dropped download would leave the face in shards, so ask once more.
    const t = new THREE.TextureLoader().load(url, done, undefined, () => setTimeout(() => new THREE.ImageLoader().load(url + '?again', im => { t.image = im; t.needsUpdate = true; done(); }), 800)); if (color) t.encoding = THREE.sRGBEncoding; t.anisotropy = 8; return t; };
  const mats = {}, isHead = p => p === 'head';
  for (const p of ['body', 'head']) {
    // A mask sorts each photo texture into skin, hair, cloth and eyes, so each can catch light in its own way.
    const mask = f.mask[p] = { value: null };
    const map = pic(p + '.jpg', true, t => { mask.value = bake(1024, 1024, KINDS[isHead(p) ? 'head' : name], { uniforms: { src: { value: t } }, wrap: false }); f.part[p] = t.image; furry(f, name); });
    mats[p] = soften(new THREE.MeshStandardMaterial({ map, normalMap: pic(p + '-n.jpg'), roughnessMap: pic(p + '-r.jpg'), skinning: true }), [0.30, 0.13, 0.08], p, s => person(s, mask, isHead(p) ? 9 : 26, f.wet));
  }
  if (name === 'rival') mats.opacity = strands(new THREE.MeshStandardMaterial({ map: pic('hair.png', true), side: THREE.DoubleSide, roughness: 0.6, skinning: true, alphaToCoverage: true }), 'locks', false);
  new THREE.GLTFLoader().load(`models/${name}.json`, ({ scene: model }) => {
    const B = {}, rest = {}, mesh = [];
    model.traverse(o => {
      if (o.isBone) B[o.name.replace('Bip01_', '')] = o;
      if (o.isSkinnedMesh) { mesh.push(o); o.material = mats[o.name.split('_')[0]]; o.castShadow = o.receiveShadow = true; o.frustumCulled = false; }
    });
    model.scale.setScalar(0.01); g.add(model); g.updateMatrixWorld(true);
    for (const k in B) rest[k] = { q: B[k].getWorldQuaternion(Q()), p: posOf(B[k]) };
    const to = (a, b) => rest[b].p.clone().sub(rest[a].p), F = V(0, 0, 1);
    const frame = (k, dir, side) => { rest[k].inv = basis(dir, side).invert().multiply(rest[k].q); };
    for (const k of ['Pelvis', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'R_Clavicle', 'L_Clavicle']) frame(k, UP, F);
    for (const S of ['R', 'L']) {
      frame(S + '_Thigh', to(S + '_Thigh', S + '_Calf'), F); frame(S + '_Calf', to(S + '_Calf', S + '_Foot'), F); frame(S + '_Foot', UP, F);
      const u = to(S + '_UpperArm', S + '_Forearm'), a = to(S + '_Forearm', S + '_Hand'), hinge = u.clone().cross(a);
      frame(S + '_UpperArm', u, hinge); frame(S + '_Forearm', a, hinge);
      const reach = to(S + '_Hand', S + '_Finger2'), across = to(S + '_Finger4', S + '_Finger1'), palm = across.clone().cross(reach).multiplyScalar(S === 'R' ? 1 : -1);
      frame(S + '_Hand', reach, palm);
      // Curl the fingers: the playing hand closes round the handle, the other stays relaxed.
      const axis = reach.clone().cross(palm).normalize();
      const curl = (k, angle, ax = axis) => { const P = B[k].parent.getWorldQuaternion(Q()); B[k].quaternion.premultiply(P.clone().invert().multiply(Q().setFromAxisAngle(ax, angle)).multiply(P)); };
      const grip = S === 'R' ? [0.75, 1.35, 0.9] : [0.2, 0.35, 0.25];
      // Joint by joint, each about the same axis in the rest pose, so the bends add up along the finger.
      for (let n = 1; n < 5; n++) for (let j = 2; j >= 0; j--) curl(`${S}_Finger${n}${j || ''}`, grip[j] * (n === 1 && S === 'R' ? 0.6 : 1));
      if (S === 'R') curl('R_Finger0', 0.45, reach.clone().normalize().negate());
    }
    f.len = S => ({ arm: [to(S + '_UpperArm', S + '_Forearm').length(), to(S + '_Forearm', S + '_Hand').length()], leg: [to(S + '_Thigh', S + '_Calf').length(), to(S + '_Calf', S + '_Foot').length()] });
    f.R = f.len('R'); f.L = f.len('L');
    f.at = k => { B[k].updateWorldMatrix(true, false); return posOf(B[k]); };
    f.set = (k, q) => { B[k].parent.updateWorldMatrix(true, false); B[k].quaternion.copy(B[k].parent.getWorldQuaternion(Q()).invert().multiply(q)); };
    f.turn = (k, dir, side) => basis(dir, side).multiply(rest[k].inv);
    f.aim = (k, dir, side) => f.set(k, f.turn(k, dir, side));
    // Upper arm as it hangs from the collarbone, and the direction of its length in its own axes.
    const hung = { R: B.R_UpperArm.quaternion.clone(), L: B.L_UpperArm.quaternion.clone() };
    f.hang = S => { const c = B[S + '_Clavicle']; c.updateWorldMatrix(true, false); return c.getWorldQuaternion(Q()).multiply(hung[S]); };
    f.along = {}; for (const S of ['R', 'L']) f.along[S] = rest[S + '_UpperArm'].inv.clone().invert();
    f.handRest = B.R_Hand.quaternion.clone();
    f.mesh = mesh; furry(f, name);
    // First person shows only the playing arm: the triangles that hang from its bones.
    {
      const body = mesh.find(o => mats.body === o.material), { skinIndex: si, skinWeight: sw } = body.geometry.attributes, bones = body.skeleton.bones;
      const mine = v => { let w = 0; for (let c = 0; c < 4; c++) if (/R_(UpperArm|Forearm|Hand|Finger)/.test(bones[si.array[v * 4 + c]].name)) w += sw.array[v * 4 + c]; return w > 0.5; };
      const ix = body.geometry.index.array, keep = []; for (let t = 0; t < ix.length; t += 3) if (mine(ix[t]) && mine(ix[t + 1]) && mine(ix[t + 2])) keep.push(ix[t], ix[t + 1], ix[t + 2]);
      const geo = body.geometry.clone(); geo.setIndex(keep);
      // Stretch the shoulder end well past the camera, so its cut edge never shows.
      const ui = bones.indexOf(B.R_UpperArm), into = body.skeleton.boneInverses[ui].clone().multiply(body.bindMatrix), back = into.clone().invert(), P = geo.attributes.position, v = V(0, 0, 0), long = B.R_Forearm.position.length(), way = B.R_Forearm.position.clone().normalize();
      for (const k of new Set(keep)) {
        const d = v.fromBufferAttribute(P, k).applyMatrix4(into).dot(way) - long * 0.6;
        if (d < 0) { v.addScaledVector(way, d * 4).applyMatrix4(back); P.setXYZ(k, v.x, v.y, v.z); geo.attributes.skinIndex.setXYZW(k, ui, 0, 0, 0); geo.attributes.skinWeight.setXYZW(k, 1, 0, 0, 0); }
      }
      f.arm = new THREE.SkinnedMesh(geo, mats.body); f.arm.frustumCulled = false; f.arm.receiveShadow = true; body.parent.add(f.arm); f.arm.bind(body.skeleton, body.bindMatrix);
    }
    f.ready = true; if (figs.every(o => o.ready)) setTimeout(() => { crowd.fill(); view.warm(); });
  }, undefined, () => { $('lead').textContent = 'The players could not load. Reload the page to try again.'; });
  return f;
}
// Hand-built stroke shapes, in the player's own frame: right, up (from the floor), forward, in metres.
// back = coiled, end = finish. twist turns the shoulders (+ right), sink bends the knees, shift moves weight to the right foot,
// tilt closes the blade over the ball (+) or opens it under the ball (-).
// wrist lays the blade back (+) and snaps it through (-). step moves the right foot toward the table (+) or away (-).
// free reaches the other arm toward the ball, air lifts the feet off the floor.
// Each stroke's load says how far the body moves into the ball and how much the playing shoulder dips first: hips, drive and drop come from it.
const K = (p, twist, sink, shift, tilt, wrist = 0, step = 0, free = 0, air = 0) => ({ p, twist, sink, shift, tilt, wrist, step, free, air, hips: twist * 0.45, drive: 0, drop: 0 });
const READY = K([0.16, 1.0, 0.6], 0.08, 0.15, 0, 0.25); READY.drive = 0.02;
const STROKES = {
  foreLoop: { load: [0.11, 0.2], back: K([0.62, 0.48, -0.4], 1.05, 0.27, 0.15, 0.5, 0.7, -0.12), mid: K(0, 0.1, 0.12, 0, 0.6, 0.05, -0.06), end: K([-0.28, 1.5, 0.64], -0.65, 0.04, -0.15, 1.1, -0.45, 0.08, -0.3) },
  // Power: near-straight arm behind the hip, then the back leg drives the whole body up and round.
  forePower: {
    lead: 0.65, follow: 0.17, load: [0.17, 0.27],
    back: K([0.66, 0.56, -0.46], 1.3, 0.3, 0.19, 0.35, 0.8, -0.2, 1), mid: K(0, 0, 0.05, -0.04, 0.5, 0, 0, 0.25, 0.02),
    end: K([-0.38, 1.44, 0.54], -0.95, 0.02, -0.2, 1, -0.6, 0.34, -0.5, 0.075),
  },
  forePush: { load: [0.08, 0.05], back: K([0.48, 1.06, 0.5], 0.35, 0.1, 0.02, -0.7, 0.35, 0.1), mid: K(0, 0.2, 0.13, 0.04, -0.85, 0, 0.26), end: K([0.28, 0.9, 0.72], 0.05, 0.14, 0.05, -1, -0.2, 0.26) },
  backLoop: { follow: 0.16, load: [0.13, -0.2], back: K([-0.2, 0.62, 0.16], -1, 0.36, -0.15, 0.8, 1.2, 0, 0.15), mid: K(0, -0.08, 0.1, 0, 0.6, 0.1), end: K([0.68, 1.5, 0.78], 0.72, 0, 0.13, 0.8, -0.7, 0.1, -0.7, 0.02) },
  // Power backhand: paddle tucked by the left hip, legs drive up, forearm leads and the wrist whips through last.
  backPower: {
    lead: 0.7, follow: 0.18, load: [0.18, -0.27],
    back: K([-0.28, 0.6, 0.12], -1.2, 0.39, -0.19, 0.9, 1.45, -0.06, 0.3), mid: K(0, -0.05, 0.05, 0.02, 0.55, 0.15, 0.04, -0.2, 0.02),
    end: K([0.86, 1.46, 0.7], 0.95, 0, 0.2, 0.8, -0.9, 0.26, -1, 0.075),
  },
  backPush: { load: [0.08, -0.04], back: K([-0.16, 1.1, 0.24], -0.3, 0.1, 0, -0.7, 0.4, 0.1), mid: K(0, -0.08, 0.13, 0.04, -0.85, 0.05, 0.26), end: K([0.1, 0.9, 0.74], 0, 0.14, 0.05, -1, -0.15, 0.26) },
  serve: { load: [0.1, 0.12], back: K([0.5, 1.26, -0.08], 1.05, 0.12, 0.1, -0.3, 1.1, -0.26), mid: K(0, 0.45, 0.2, 0, -0.6, 0.1, -0.2), end: K([-0.16, 0.95, 0.4], -0.25, 0.17, -0.08, -0.2, -0.9, -0.06) },
};
for (const { load: [far, dip], back, mid, end } of Object.values(STROKES)) { Object.assign(back, { drive: -far * 0.6, drop: dip }); Object.assign(mid, { drive: far * 0.55, drop: dip * 0.15, hips: end.hips * 0.8 }); Object.assign(end, { drive: far, drop: -dip * 0.55 }); }
const smooth = t => t * t * (3 - 2 * t), mix = (a, b, t) => a + (b - a) * t;
const blend = (a, b, t) => Object.assign(K(a.p.map((v, i) => mix(v, b.p[i], t)), ...['twist', 'sink', 'shift', 'tilt', 'wrist', 'step', 'free', 'air'].map(k => mix(a[k], b[k], t))), { hips: mix(a.hips, b.hips, t), drive: mix(a.drive, b.drive, t), drop: mix(a.drop, b.drop, t) });
// The blade follows one curve from the coil, through the ball, to the finish, so its speed peaks at contact and never turns a corner there.
const curve = (a, b, va, vb, T, u) => a.map((v, i) => { const w = u * u, c = w * u; return (2 * c - 3 * w + 1) * v + (c - 2 * w + u) * T * va[i] + (3 * w - 2 * c) * b[i] + (c - w) * T * vb[i]; });
// Round the shoulder c from a to b, by way of the outside of the body when they lie on opposite sides, so the arm never has to fold up and whip over.
const arc = (a, b, c, t) => {
  const A = V(...a.map((v, i) => v - c[i])), B = V(...b.map((v, i) => v - c[i])), la = A.length(), lb = B.length(); A.divideScalar(la); B.divideScalar(lb);
  return A.clone().multiplyScalar((1 - t) ** 2).addScaledVector(V(0.75, -0.65, 0.1), 2 * t * (1 - t) * (1 - A.dot(B)) * 0.6).addScaledVector(A, t * (1 - t)).addScaledVector(B, t * (1 - t) + t * t).normalize().multiplyScalar(mix(la, lb, t)).toArray().map((v, i) => v + c[i]);
};
// hub: the shoulder, for a swing that goes round it (forehands and serves). loop: how far a late swing still winds up. None in first person, so the bat stays in view.
function stroke(k, from, contact, t, loop, hub) {
  const mid = { ...k.mid, p: contact }, D = TT.CONTACT, F = k.follow || 0.14, done = D + F, still = [0, 0, 0], wind = k.back.p.map((v, i) => (v - from.p[i]) / D * loop), through = k.end.p.map((v, i) => (v - from.p[i]) / (D + F) * 1.25);
  if (hub) { const a = arc(k.back.p, contact, hub, 0.9), n = Math.hypot(...contact.map((v, i) => v - a[i])) || 1; contact.forEach((v, i) => { through[i] = mix(through[i], (v - a[i]) / n * 7, 0.5); }); }
  if (t < D) { // the hips go first, then the shoulders, then the arm; the wrist lets go last
    const u = t / D, o = blend(from, mid, u ** 1.4); o.p = hub ? arc(loop ? arc(from.p, k.back.p, hub, 2 * u * (1 - u)) : from.p, contact, hub, u ** 1.25) : curve(from.p, contact, wind, through, D, u); // caught late, the arm still loops back a little first
    o.hips = mix(from.hips, mid.hips, 1 - (1 - u) ** 2); o.drive = mix(from.drive, mid.drive, u); o.sink = mix(from.sink, mid.sink, u);
    o.twist = mix(from.twist, mid.twist, u ** (k.lead || 0.9)); o.shift = mix(from.shift, mid.shift, u ** (k.lead || 0.9)); o.wrist = mix(from.wrist, mid.wrist, u ** 4);
    return o;
  }
  if (t < done) { const u = (t - D) / F, o = blend(mid, k.end, u * (2 - u)); o.p = curve(contact, k.end.p, through, still, F, u); return o; }
  return blend(k.end, READY, smooth(clamp((t - done) / (TT.SWING - done), 0, 1) ** 0.7));
}
// A dive, moment by moment: launch, full stretch, down on the chest, slide, push up, one knee, standing. Metres from the hips along the floor, x toward the ball.
// Each row: time, hip height, spine direction, which way the chest faces, leading foot, trailing foot, free hand, blade, how flat each foot is.
function sprawl(L, ball) {
  const D = L.dur, { at: hit, c } = ball, near = (x, y, z) => [c[0] + x, c[1] + y, c[2] + z];
  const rows = [
    [0, 0.78, 0.35, 0.9, 0.2, 0, -0.1, 1, 0.3, 0.1, 0.05, -0.35, 0.1, 0, -0.4, 1, 0.4, 0.35, 0.8, 0.2, 1, 1],
    [D * 0.5, 0.66, 0.8, 0.55, 0.15, 0.1, -0.25, 1, 0.12, 0.28, 0.08, -0.72, 0.12, -0.03, -0.15, 0.85, 0.45, ...near(-0.25, -0.2, -0.25), 0.4, 0.3],
    [hit, 0.6 + clamp((c[1] - 0.95) * 0.6, -0.18, 0.2), 0.93, 0.32, 0.14, 0.05, -0.5, 0.85, -0.5, 0.45, -0.12, -0.82, 0.5, -0.1, 0.05, 0.6, 0.5, ...c, 0, 0],
    [hit + 0.07, 0.42, 0.97, 0.12, 0.14, 0, -0.75, 0.65, -0.6, 0.42, -0.12, -0.85, 0.5, -0.02, 0.35, 0.22, 0.42, ...near(-0.06, 0.18, 0.25), 0, 0],
    [D + 0.14, 0.17, 1, 0.03, 0.1, 0, -1, 0.2, -0.78, 0.16, -0.12, -0.84, 0.34, 0.05, 0.5, 0.06, 0.42, 1.02, 0.14, 0.3, 0, 0],
    [D + 0.36, 0.15, 1, 0.06, 0.1, 0, -1, 0.2, -0.82, 0.09, -0.12, -0.84, 0.1, 0.12, 0.42, 0.05, 0.4, 0.98, 0.1, 0.28, 0, 0],
    [D + 0.6, 0.32, 0.78, 0.55, 0.15, 0.3, -0.7, 0.6, -0.42, 0.09, -0.2, -0.52, 0.09, 0.06, 0.46, 0.05, 0.4, 0.72, 0.16, 0.42, 0, 0],
    [D + 0.82, 0.47, 0.3, 0.9, 0.3, 0.15, -0.25, 1, 0.2, 0.1, 0.24, -0.42, 0.09, -0.2, 0.3, 0.45, 0.42, 0.5, 0.65, 0.5, 1, 0],
    [D + 1.02, 0.66, 0.15, 0.95, 0.3, 0.05, -0.1, 1, 0.24, 0.1, 0.14, -0.38, 0.12, -0.12, 0, 0.8, 0.45, 0.35, 0.9, 0.55, 1, 0.5],
    [D + 1.25, 0.82, 0.05, 1, 0.2, 0, 0, 1, 0.28, 0.1, 0, -0.3, 0.1, 0, -0.2, 1, 0.5, 0.2, 1, 0.6, 1, 1],
  ];
  const t = clamp(L.t, 0, D + 1.249), n = rows.findIndex((o, i) => i && t < o[0]) - 1, a = rows[n], b = rows[n + 1], T = b[0] - a[0];
  const pace = i => rows[i].map((v, k) => i && rows[i + 1] ? (rows[i + 1][k] - rows[i - 1][k]) / (rows[i + 1][0] - rows[i - 1][0]) : 0); // no stop at any row, so it flows
  const [, hip, ...o] = curve(a, b, pace(n), pace(n + 1), T, (t - a[0]) / T), three = i => o.slice(i, i + 3), up = (p, least) => [p[0], Math.max(least, p[1]), p[2]];
  return { hip: Math.max(0.14, hip), spine: three(0), belly: three(3), feet: [up(three(6), 0.08), up(three(9), 0.08)], free: up(three(12), 0.05), blade: up(three(15), 0.1), flat: [o[18], o[19]].map(v => clamp(v, 0, 1)) };
}
const prone = L => (L && L.dive ? Math.min(smooth(clamp(L.t / L.dur / 0.4, 0, 1)), 1 - smooth(clamp((L.t - L.dur - 0.95) / 0.3, 0, 1))) : 0); // how much of the body the dive has taken over
// Middle joint of a two-bone limb, bent toward pole.
function joint(a, b, l1, l2, pole) {
  const d = b.clone().sub(a), l = clamp(d.length(), 0.05, l1 + l2 - 0.002); d.normalize();
  const c = (l1 * l1 - l2 * l2 + l * l) / (2 * l), side = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
  return a.clone().addScaledVector(d, c).addScaledVector(side, Math.sqrt(Math.max(0, l1 * l1 - c * c)));
}
const pads = [paddle('#17917b', -1), paddle('#c23a2c', 1)];
const figs = [player('you'), player('rival')], PAIR = figs.map((f, i) => [f, pads[i].face.material]);
const cast = side => PAIR.forEach((_, i) => { [figs[i], pads[i].face.material] = PAIR[i ^ side]; }); // online each player has their own character, the same on both screens

function drawPlayer(i, dt, now) {
  const q = i ? G.C : G.P, f = figs[i], dir = i ? 1 : -1, s = -dir, b = G.ball, near = !i && mood.close;
  // Drawn a fraction of a step ahead, so motion is even at any frame rate. The body never stands inside the table.
  const D = q.leap && q.leap.dive ? q.leap : null, down = D && D.t < D.dur + 0.75, w = prone(D), wa = D ? w * (1 - smooth(clamp((D.t - D.dur - 0.7) / 0.22, 0, 1))) : 0, d = D ? D.dir * s : 1; // d: 1 for a dive to the player's right. wa: the playing arm is free again sooner, in time for the next swing
  const mid = q.x + q.vx * ahead - s * 0.2, x = mid - s * f.room[0] + (d < 0 ? s * 0.4 * w : 0), z = -dir * (Math.max(Math.abs(q.z + q.vz * ahead) + 0.41, 1.71) + f.room[1]), at = (r, u, o) => V(x + s * r, u, z + dir * o);
  const local = (bx, by, bz) => [clamp((bx - x) * s, down ? -1.15 : -0.42, down ? 1.15 : 0.78), clamp(by, down ? 0.25 : 0.55, 1.6), clamp((bz - z) * dir, 0.1, 0.95)];

  // Where and when will this player meet the ball? That drives the side chosen and the coil.
  let due = null;
  if (G.phase === 'rally' && G.hitter === 1 - i && G.landed < 2) due = i ? G.C.plan : guide;
  if (i && due && !G.remote && G.landed === 1) { // the rival's plan stands still while it reads a fast shot, so look where the ball will really be when it hits
    const e = { ...b }, t = due.t + Math.max(0, G.C.wait); for (let n = t; n > 0; n -= TT.DT) TT.advance(e, TT.DT); due = { x: e.x, y: e.y, z: e.z, t };
  }
  const serving = G.server === i && (G.phase === 'serve' || G.phase === 'toss');
  if (q.sw < 0 || q.sw > 0.34) {
    if (due) f.fore = (due.x - mid) * s > (f.fore ? 0.02 : 0.12); // a little stickiness, so the side does not flicker
    if (serving) f.fore = true; if (down) f.fore = d > 0;
  }
  // A small step across and back makes room for the arm when the ball comes close to the body. Kept through the swing, then given up.
  if (due || q.sw < 0 || q.sw > 0.3) { const r0 = due && (due.x - mid) * s, f0 = due && (due.z - z) * dir - f.room[1]; [near || down ? 0 : due && f.fore ? clamp(0.62 - r0, 0, 0.44) : 0, due && !near && !down ? clamp(0.72 - f0, 0, i ? 0.9 : 0.3) : 0].forEach((v, n) => { f.room[n] += (v - f.room[n]) * (1 - Math.exp(-dt * (due ? 9 : 5))); }); }
  const push = q.sw >= 0 ? q.back : i ? due && due.y < 0.86 : keys.has('ArrowDown'), power = q.sw >= 0 ? q.power : i ? due && q.will && due.y > 0.98 : keys.has('Space');
  const name = serving || (q.sw >= 0 && q.serve) ? 'serve' : f.fore ? push ? 'forePush' : power ? 'forePower' : 'foreLoop' : push ? 'backPush' : power ? 'backPower' : 'backLoop';
  const k = STROKES[name];
  const want = serving ? G.phase === 'toss' ? 1 : 0.3 : due ? smooth(clamp((0.56 - due.t) / 0.36, 0, 1)) : 0;
  f.coil += (want - f.coil) * (1 - Math.exp(-dt * 17));

  let pose, quick = 22; const hub = !near && (f.fore || name === 'serve') && f.hub;
  // A serve is timed by the falling ball: its height says how far through the swing the arm should be.
  const drops = serving && G.phase === 'toss' && b.vy < 0 && b.y < 1.42 && (i || q.want), sw = drops ? TT.CONTACT * clamp((1.42 - b.y) / 0.42, 0, 0.98) : q.sw;
  if (sw >= 0 && (f.sw < 0 || sw < f.sw)) f.wait = f.pose; // a swing starts from wherever the body really is
  f.sw = sw;
  if (sw < 0) { pose = blend(READY, k.back, f.coil * (near ? 0.35 : 1)); if (hub) pose.p = arc(READY.p, k.back.p, hub, f.coil); } // first person keeps the coil in view
  else {
    const t = q.hit || drops || sw > 0.22 ? sw : Math.min(sw, TT.CONTACT * 0.9); // hold at contact until the ball arrives
    const c = drops ? local(b.x, 1, b.z) : q.hit ? local(q.cx, q.cy, q.cz) : due ? local(due.x, due.y, due.z) : local(q.x, 1, q.z + dir * 0.1);
    pose = stroke(k, f.wait || READY, c, t, near ? 0 : 1.8, hub); quick = 95;
    if (t > 0.21) f.coil = 0;
  }
  const was = f.pose.p; f.pose = pose = blend(f.pose, pose, 1 - Math.exp(-dt * quick));
  if (sw < 0) { const far = Math.hypot(...was.map((v, n) => pose.p[n] - v)), most = 8 * dt; if (far > most) pose.p = was.map((v, n) => mix(v, pose.p[n], most / far)); } // a late change of side is quick, but not instant

  // Weight: the trunk is heavy, so it chases the pose on springs and swings a little past before it settles. The hips are quickest.
  const B = f.trunk, busy = sw >= 0 && sw < 0.3, steps = Math.ceil(dt * 240) || 1, h = Math.min(dt, 0.1) / steps;
  for (const key in B) { const o = B[key], w = busy ? key === 'hips' ? 60 : 46 : 17, z = busy ? 0.72 : 0.62; for (let n = 0; n < steps; n++) { o.v += (w * w * (pose[key] - o.x) - 2 * z * w * o.v) * h; o.x += o.v * h; } }
  const twist = B.twist.x, hips = B.hips.x, drive = B.drive.x, drop = B.drop.x;

  // Travel: lean into a run; push off, fly and land low on a leap. m eases between them.
  const ease = (k, to, rate) => { f.m[k] += (to - f.m[k]) * (1 - Math.exp(-dt * rate)); return f.m[k]; }, J = q.leap, fly = J ? Math.min(1, J.t / J.dur) : 1, up = J && !D && fly < 1;
  const run = ease('run', Math.min(1, Math.abs(q.vx) / 2.7), 10), side = ease('side', up ? J.dir * s : q.vx * s / 2.7 * 0.45, 11);
  const rise = ease('rise', up ? Math.sin(fly * Math.PI) : 0, 26), dip = ease('dip', J && !up && !D ? 1 : 0, 13), low = ease('low', G.phase === 'rally' ? G.heat : 0, 3);

  // Body: hips carry the weight, shoulders turn over them, chest leans into the table.
  const live = G.phase === 'rally' || G.phase === 'toss' || G.phase === 'serve' && G.server !== i, calm = 1 - f.coil * 0.75, beat = now / 1000 * (12 + low * 3) + i * 2;
  // Between shots the player stays light on the balls of the feet: a quick bounce, rocking from foot to foot.
  const spring = ease('spring', live && q.sw < 0 ? calm : 0, 8), sway = (Math.sin(beat) - 0.6) * 0.017 * spring, rock = Math.sin(beat / 2) * 0.028 * spring;
  // Split step: a tiny hop that lands as the opponent strikes, then the legs absorb it.
  const o2 = i ? G.P : G.C, h2 = live && q.sw < 0 ? o2.sw : -1;
  const hop = h2 >= 0 && h2 < TT.CONTACT ? Math.sin(h2 / TT.CONTACT * Math.PI) * 0.045 : 0;
  const bob = sway + hop - (h2 >= TT.CONTACT && h2 < 0.27 ? Math.sin((h2 - TT.CONTACT) / 0.18 * Math.PI) * 0.055 : 0);
  const hipY = 0.86 - B.sink.x * (1 - rise * 0.5) + bob + pose.air + rise * 0.09 - dip * 0.09 - low * 0.045 - run * 0.03, sx = B.shift.x + side * 0.05 + rock, hip = at(sx, hipY, -0.08 + drive), lean = 0.2 + B.sink.x * 0.85 + drive * 1.7 + Math.max(0, pose.step) * 0.25;
  const chest = at(sx * 0.7 + side * 0.13 + drop * 0.5, hipY + 0.5 - lean * 0.12, lean), n = Math.sin(twist);
  f.look.lerp(V(mix(x, b.x, 0.7), mix(1.4, b.y, 0.7), z + dir * Math.max(0.9, (b.z - z) * dir)), 1 - Math.exp(-dt * 12));
  // Diving: the whole body follows sprawl() instead, eased in at the push-off and out again once standing.
  let S = null; const to = p => V(s * d * p[0], p[1], dir * p[2]), spot = p => at(d * p[0], p[1], p[2]);
  if (D) {
    if (f.dive !== D.dur) { f.dive = D.dur; f.met = { at: D.dur - 0.06, c: [0.92, 0.9, 0.35] }; }
    const c = D.t > D.dur + 0.1 ? null : q.hit && q.sw >= 0 && q.sw < 0.2 ? local(q.cx, q.cy, q.cz) : D.t < f.met.at && due ? local(due.x, due.y, due.z) : null;
    if (c) f.met = { at: q.hit && q.sw >= 0 && q.sw < 0.2 ? clamp(D.t - (q.sw - TT.CONTACT), D.dur * 0.6, D.dur + 0.04) : f.met.at, c: [Math.max(0.6, c[0] * d), c[1], c[2]] };
    S = sprawl(D, f.met); hip.lerp(spot([0, S.hip, 0]), w);
  } else f.dive = 0;
  const facing = a => V(Math.sin(a) * s, 0, Math.cos(a) * dir), spine = chest.clone().sub(hip).normalize(), belly = V(0, 0, dir); if (S) { spine.lerp(to(S.spine).normalize(), w).normalize(); belly.copy(to(S.belly)).normalize(); }
  if (f.ready) {
    // The model's pelvis goes to the hip point; each joint above adds its share of the lean and the turn.
    f.g.position.add(hip.clone().sub(f.at('Pelvis')));
    const turn = twist, rise = u => UP.clone().lerp(spine, mix(u, 1, w)), part = u => facing(-mix(hips, turn, u)).lerp(belly, w);
    f.aim('Pelvis', rise(0.35), part(0)); f.aim('Spine', rise(0.6), part(0.25)); f.aim('Spine1', rise(1.05), part(0.65)); f.aim('Spine2', rise(1.15), part(1));
    const gaze = f.look.clone().sub(f.at('Head')).normalize().lerp(to([0.5, 0.15, 1]).normalize(), w * 0.6).normalize();
    f.aim('Neck', rise(0.7), facing(-turn * 0.4).lerp(gaze, 0.5));
    for (const S of ['R', 'L']) f.aim(S + '_Clavicle', rise(1.15), part(1)); // this model hangs the shoulders from the neck; they belong to the chest, not to where the eyes look
    f.aim('Head', UP.clone().addScaledVector(gaze, -gaze.y).lerp(spine, w * 0.65), gaze);
  }

  // Feet stay planted and step one at a time, so sideways movement reads as a shuffle.
  // The foot nearest the ball goes first and the feet never cross.
  const drift = (x - (f.lastX ?? x)) * s; f.lastX = x;
  if (Math.abs(drift) > 1e-4) f.lead = drift > 0 ? 1 : 0;
  f.feet.forEach((o, j) => {
    // Aim each step where the body is going, not where it is, and spread wider as the rally heats up.
    const home = at(o.q * (0.29 + low * 0.08 + run * 0.04 + dip * 0.08) + sx * 0.3 + q.vx * s * 0.1, 0, o.q > 0 ? -0.14 + pose.step : 0.06);
    if (!o.now) o.now = home.clone();
    const gap = o.now.distanceTo(home), other = f.feet[1 - j]; let lift = 0;
    if (up) { // leap: the near leg reaches out while the far leg pushes, then follows
      if (!o.jump) { o.jump = o.now.clone(); o.t = 1; }
      const near = o.q === Math.sign(J.dir * s), w = smooth(clamp(near ? fly / 0.9 : (fly - 0.28) / 0.72, 0, 1));
      o.now.lerpVectors(o.jump, at(o.q * 0.42, 0, o.q > 0 ? -0.14 : 0.06), w); lift = Math.sin(w * Math.PI) * (near ? 0.13 : 0.17);
    } else if (S) { if (w > 0.95) o.now.copy(home); o.t = 1; o.jump = null; } else {
      o.jump = null;
      if (gap > 1.2) { o.now.copy(home); o.t = 1; }
      if (o.t >= 1 && gap > 0.09 && (f.lead === j ? other.t > 0.45 : other.t >= 1 || gap > 0.4)) { o.t = 0; o.from = o.now.clone(); o.high = 0.035 + Math.min(0.07, gap * 0.15); }
      if (o.t < 1) { o.t = Math.min(1, o.t + dt / (0.19 - run * 0.05)); o.now.lerpVectors(o.from, home, smooth(o.t)); lift = Math.sin(o.t * Math.PI) * o.high; }
    }
    // The heel comes up on the side the hips turn away from, and while bouncing; the foot pivots on its toes.
    const K = j ? 'R' : 'L', want = clamp(-hips * o.q * 0.95 - 0.08, 0, 0.75) + spring * (0.16 + Math.sin(beat / 2 + (j ? Math.PI : 0)) * 0.1);
    o.heel += (want - o.heel) * (1 - Math.exp(-dt * 24)); const pivot = clamp(hips, -0.8, 0.8) * (0.35 + o.heel * 0.5);
    const ankle = o.now.clone().setY(0.105 + lift + hop + pose.air + Math.sin(o.heel) * 0.13); ankle.z += dir * (1 - Math.cos(o.heel)) * 0.13;
    if (!f.ready) return;
    const out = V(s * o.q * 0.35, 0, dir), sole = V(0, 1, dir * (lift * 3 + Math.tan(o.heel))), toes = V(s * (o.q * 0.12 + pivot), 0, dir);
    if (S) { const n = o.q === d ? 0 : 1, lie = w * (1 - S.flat[n]); ankle.lerp(spot(S.feet[n]), w); out.lerp(belly, w); sole.normalize().lerp(belly, lie); toes.lerp(spine.clone().negate(), lie); } // stretched out, the toes point away
    const h = f.at(K + '_Thigh'), leg = f[K].leg; let knee = joint(h, ankle, ...leg, out);
    for (let n = 0; S && n < 14 && knee.y < 0.075; n++) { out.y += 0.15; knee = joint(h, ankle, ...leg, out); } // knees rest on the floor, not in it
    f.aim(K + '_Thigh', knee.clone().sub(h), out); f.aim(K + '_Calf', ankle.clone().sub(knee), out); f.aim(K + '_Foot', sole, toes);
  });

  // Where the blade should be and which way the palm should face. The palm faces the net on a forehand, the back of
  // the hand does on a backhand, and between shots the hand rests half way, thumb up, with the blade edge-on.
  const p = pads[i], blade = at(...pose.p); if (S && !near) blade.lerp(spot(S.blade), wa); if (!f.ready) { p.position.copy(blade); return; }
  f.palm += ((f.fore ? 1 : -1) * (sw >= 0 ? 1 : 0.3 + 0.7 * f.coil) - f.palm) * (1 - Math.exp(-dt * 18));
  const open = (1 - f.palm) * Math.PI / 2, face = V(s * Math.min(0, pose.twist) * 0.6, -Math.sin(pose.tilt), dir * Math.cos(pose.tilt)).normalize();
  const goal = face.multiplyScalar(Math.cos(open)).addScaledVector(V(-s, 0, 0), Math.sin(open)).normalize().applyAxisAngle(UP, pose.wrist * (f.palm > 0 ? -0.5 : 0.5));

  // Shoulder to paddle, solved the way an arm works: the forearm turns the palm, the wrist bends a little, and the paddle
  // stays fixed in the grip. Nothing passes the range of a real joint; the blade gives way instead.
  const wing = name === 'serve' ? 0 : smooth(clamp((f.palm - 0.3) / 0.5, 0, 1)), wound = name === 'serve' ? clamp(twist, 0, 1) : 0; // wing: 1 on a forehand
  const [long, short] = f.R.arm, HANDLE = 1, DROP = 0.3, shoulder = f.at('R_UpperArm'), hold = {};
  // On a forehand the blade goes round the outside of the body, never through the shoulder.
  f.hub = [(shoulder.x - x) * s, shoulder.y, (shoulder.z - z) * dir];
  const keep = (o, clear) => { const v = blade.clone().sub(shoulder), gap = clear * clear - v.lengthSq(), d = v.dot(o); if (gap > 0) blade.addScaledVector(o, Math.sqrt(d * d + gap) - d); };
  if (!near && wa < 0.5) {
    keep(V(s * 0.45, -0.9, 0).normalize(), 0.48 * wing * (1 - smooth(clamp((blade.z - shoulder.z) * dir / 0.42, 0, 1))));
    // After a backhand it goes round the front, so the arm reaches out through the ball instead of folding up and whipping over.
    keep(V(0, 0, dir), 0.48 * Math.max(0, -f.palm) * smooth(clamp((sw - TT.CONTACT) / 0.05, 0, 1)) * (1 - smooth(clamp((sw - 0.3) / 0.2, 0, 1))));
  }
  // On a backhand the elbow hangs down. On a forehand it points out while the arm is back and drops as the arm comes forward.
  // It swings round the arm at a speed a person could manage, so it can never jump from one side to the other.
  const line = blade.clone().sub(shoulder).normalize(), front = smooth(clamp(line.z * dir * 2, 0, 1)), fold = V(s * mix(0.6, mix(0.95, 0.6, front), wing), mix(wound * 0.4 - 1, mix(-0.1, -0.85, front), wing), -dir * mix(0.5 + wound * 0.7, mix(0.25, 0.1, front), wing)), flat = v => v.clone().addScaledVector(line, -line.dot(v)); if (S) fold.normalize().lerp(V(-s * d * 0.3, 1, -dir * 0.2), wa * smooth(clamp((D.t - f.met.at) / 0.1, 0, 1)) * (1 - smooth(clamp((D.t - D.dur - 0.32) / 0.2, 0, 1)))); // on the floor the elbow points up
  const aimed = flat(fold).normalize();
  if (f.elbow && flat(f.elbow).length() > 0.05) { const had = flat(f.elbow).normalize(), off = Math.atan2(line.dot(had.clone().cross(aimed)), had.dot(aimed)); aimed.copy(had).applyAxisAngle(line, clamp(off * (1 - Math.exp(-dt * 26)), -16 * dt, 16 * dt)); }
  f.elbow = aimed;
  let wrist = blade.clone().lerp(shoulder, 0.25), roll = f.roll, bend = f.bend;
  for (let n = 0; n < 6; n++) {
    // First person: the shoulder slides back past the camera, so the arm always leaves the frame.
    if (near) shoulder.copy(wrist).addScaledVector(at(0.42, 0.8, -0.6).sub(wrist).normalize(), long + short - 0.012);
    const span = wrist.clone().sub(shoulder), l = clamp(span.length(), 0.3, long + short - 0.01); wrist = shoulder.clone().addScaledVector(span.normalize(), l);
    const el = joint(shoulder, wrist, long, short, aimed), u = el.clone().sub(shoulder).normalize(), a = wrist.clone().sub(el).normalize(), hinge = u.clone().cross(a).normalize();
    const thumb = hinge.clone().cross(a), rest = thumb.clone().cross(a); // thumb up, palm inward: the forearm's middle position
    if (n < 4) {
      const flat = goal.clone().addScaledVector(a, -goal.dot(a)), turn = Math.atan2(flat.dot(a.clone().cross(rest)), flat.dot(rest));
      roll = clamp(f.roll + Math.atan2(Math.sin(turn - f.roll), Math.cos(turn - f.roll)), -1.35, 1.35);
      bend = clamp(Math.asin(clamp(goal.dot(a), -1, 1)) * 0.6, -0.5, 0.65); // relaxed: it only goes part of the way
      if (n === 3) { const e = 1 - Math.exp(-dt * 32); roll = f.roll += clamp((roll - f.roll) * e, -20 * dt, 20 * dt); bend = f.bend += (bend - f.bend) * e; }
    }
    const side = rest.applyAxisAngle(a, roll), palm = side.clone().multiplyScalar(Math.cos(bend)).addScaledVector(a, Math.sin(bend));
    const reach = a.clone().multiplyScalar(Math.cos(bend)).addScaledVector(side, -Math.sin(bend)).applyAxisAngle(palm, DROP);
    const tip = reach.clone().multiplyScalar(Math.cos(HANDLE)).addScaledVector(reach.clone().cross(palm), Math.sin(HANDLE));
    const toBlade = reach.clone().multiplyScalar(0.082).addScaledVector(palm, 0.026).addScaledVector(tip, 0.115);
    Object.assign(hold, { palm, reach, tip, toBlade, u, a, hinge, wrist });
    if (n < 5) wrist.lerp(blade.clone().sub(toBlade), 0.8);
  }
  if (near) f.g.position.add(shoulder.clone().sub(f.at('R_UpperArm')));
  p.position.copy(hold.wrist).add(hold.toBlade);
  p.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(hold.tip.clone().cross(hold.palm), hold.tip, hold.palm));

  f.ends = [hold.wrist.clone().addScaledVector(hold.a, -short), p.position.clone().addScaledVector(hold.tip, 0.05)]; // elbow and bat, for motion blur

  const arm = (S, u, a, hinge, hq) => {
    // Swing the upper arm from where it hangs on the shoulder, then add only part of its roll: skin tears if one joint takes it all.
    const hang = f.hang(S), swing = Q().setFromUnitVectors(V(0, 1, 0).applyQuaternion(hang.clone().multiply(f.along[S])), u).multiply(hang);
    f.set(S + '_UpperArm', swing.premultiply(Q().setFromAxisAngle(u, clamp(rollOf(f.turn(S + '_UpperArm', u, hinge), swing, u) * 0.45, -0.7, 0.7))));
    const q = f.turn(S + '_Forearm', a, hinge);
    if (hq) q.premultiply(Q().setFromAxisAngle(a, rollOf(hq, q.clone().multiply(f.handRest), a) * 0.6)); // the forearm carries most of the hand's roll
    f.set(S + '_Forearm', q); if (hq) f.set(S + '_Hand', hq);
  };
  arm('R', hold.u, hold.a, hold.hinge, f.turn('R_Hand', hold.reach, hold.palm));
  const aside = Math.max(0, -f.palm); // on a backhand the free arm opens out to the side, clear of the bat
  const free = serving && G.phase === 'serve' ? V(b.x, b.y - 0.06, b.z) : serving ? at(-0.12, 1.25, 0.45) : at(-0.18 - aside * 0.26 - n * 0.14 + pose.free * 0.2 - rise * 0.22 + rock, chest.y + rise * 0.16 - 0.2 + pose.free * 0.14 + Math.max(0, n) * 0.1 + sway * 1.5, lean + 0.24 - aside * 0.08 + n * 0.16 + pose.free * 0.16);
  const back = V(-s * 0.6, -1, -dir * 0.5); if (S) { free.lerp(spot(S.free), w); back.lerp(V(-s * d * 0.5, 0.8, -dir * 0.3), w); }
  const ls = f.at('L_UpperArm'), le = joint(ls, free, ...f.L.arm, back), lu = le.clone().sub(ls).normalize(), la = free.clone().sub(le).normalize();
  arm('L', lu, la, lu.clone().cross(la).normalize());
}

/* ---------- sound ---------- */
// Recordings live in sounds.js. Every sound is placed left or right, varied a little, and sent partly through a small room echo.
const SET = MENU.set, clips = {}; let out = null, room = null;
function wake() { // browsers only allow sound after a key press or click
  if (audio) return audio.resume();
  audio = new (window.AudioContext || window.webkitAudioContext)(); audio.resume();
  const rate = audio.sampleRate, noise = (secs, f) => { const b = audio.createBuffer(2, secs * rate, rate); for (const c of [0, 1]) { const d = b.getChannelData(c); let low = 0; for (let i = 0; i < d.length; i++) { low += (Math.random() * 2 - 1 - low) * f; d[i] = low * Math.exp(-i / rate / secs * 6); } } return b; };
  out = audio.createDynamicsCompressor(); out.threshold.value = -10; out.ratio.value = 6; out.attack.value = 0.002; out.connect(audio.destination);
  room = audio.createConvolver(); room.buffer = noise(0.7, 0.35); room.connect(out);
  clips.net = noise(0.16, 0.12); // no free recording of a net was found, so this is a soft brush of noise
  for (const k in SOUNDS) audio.decodeAudioData(Uint8Array.from(atob(SOUNDS[k]), c => c.charCodeAt(0)).buffer, b => { clips[k] = b; }, () => {});
}
function play(name, vol, { rate = 1, x = 0, echo = 0.2, secs = 0 } = {}) {
  if (muted || !audio || !clips[name] || !SET.fx) return; vol *= SET.fx / 70;
  const o = audio.createBufferSource(), g = audio.createGain(), t = audio.currentTime; let end = g;
  o.buffer = clips[name]; o.playbackRate.value = rate; g.gain.value = vol; o.connect(g);
  if (audio.createStereoPanner) { end = audio.createStereoPanner(); end.pan.value = clamp(x * 0.55, -0.7, 0.7); g.connect(end); }
  end.connect(out); if (echo && !rooms[here].open) { const s = audio.createGain(); s.gain.value = echo; end.connect(s); s.connect(room); }
  o.start(); if (secs) { g.gain.setValueAtTime(vol, t + secs * 0.5); g.gain.linearRampToValueAtTime(0, t + secs); o.stop(t + secs); }
}
// The music gains parts as a rally goes on, and only gets loud in focus mode. music.js builds it while the opening plays.
const band = { loops: null, intro: null, film: null, t0: 0, cue: false, vol: null, parts: [], heat: 0, loud: 0 }; MUSIC.build().then(b => { Object.assign(band, b); }, e => console.warn('No music:', e));
// Each outdoor place has its own background sound, which fades with the lights in focus mode.
const AIR = { birds: 0.35, city: 0.5 }, airs = {};
function loop(b) { // blends the last two seconds into the first, so the join cannot be heard
  const r = b.sampleRate, n = 2 * r, skip = Math.round(r * 0.1), long = b.length - n - skip * 2, o = audio.createBuffer(b.numberOfChannels, long, r); // skip: the silence the file format adds at each end
  for (let c = 0; c < b.numberOfChannels; c++) { const from = b.getChannelData(c), to = o.getChannelData(c); to.set(from.subarray(skip, skip + long)); for (let i = 0; i < n; i++) { const k = i / n * Math.PI / 2; to[i] = from[skip + i] * Math.sin(k) + from[skip + long + i] * Math.cos(k); } }
  return o;
}
function air() {
  if (!audio) return;
  for (const k in AIR) {
    const want = rooms[here].air === k && !muted ? Math.round(AIR[k] * SET.fx / 70 * (1 - mood.dark) * 50) / 50 : 0; let a = airs[k];
    if (!a) { if (!want || !clips[k]) continue; const o = audio.createBufferSource(), g = audio.createGain(); g.gain.value = 0; o.buffer = loop(clips[k]); o.loop = true; o.connect(g); g.connect(audio.destination); o.start(); a = airs[k] = { gain: g.gain, now: 0 }; }
    if (want !== a.now) { a.gain.setTargetAtTime(want, audio.currentTime, muted || $('v-set').hidden === false ? 0.05 : 0.5); a.now = want; }
  }
}
function score() {
  if (!audio || !band.loops || (opening && !band.cue)) return;
  const t = audio.currentTime, live = running && G.phase === 'rally', focus = live && mood.on;
  if (!band.vol) {
    band.t0 = t + 0.05;
    if (opening) { const o = audio.createBufferSource(); band.film = audio.createGain(); band.film.gain.value = 0.9 * SET.music / 70; o.buffer = band.intro; o.connect(band.film); band.film.connect(audio.destination); o.start(band.t0); }
    band.vol = audio.createGain(); band.vol.gain.value = 0; band.vol.connect(audio.destination);
    // Under the opening these run silently, already in step with its music.
    band.parts = band.loops.map((buffer, i) => { const o = audio.createBufferSource(), g = audio.createGain(); o.buffer = buffer; o.loop = true; g.gain.value = i ? 0 : 1; o.connect(g); g.connect(band.vol); o.start(band.t0, opening ? buffer.duration - MUSIC.INTRO : 0); return g.gain; });
  }
  const heat = live ? Math.round(MUSIC.heat(G.rally, focus, mood.dark) * 20) / 20 : 0, loud = muted || opening ? 0 : (focus ? MUSIC.LOUD : MUSIC.QUIET) * SET.music / 70;
  if (heat !== band.heat) { MUSIC.mix(heat).forEach((v, i) => band.parts[i].setTargetAtTime(v, t, heat > band.heat ? 0.5 : 1.2)); band.heat = heat; }
  if (loud !== band.loud) { band.vol.gain.setTargetAtTime(loud, t, muted || $('v-set').hidden === false ? 0.05 : 0.8); band.loud = loud; }
}
document.addEventListener('visibilitychange', () => { if (audio) document.hidden ? audio.suspend() : audio.resume(); });
const vary = k => 1 + (Math.random() - 0.5) * k; // no two hits sound quite the same

/* ---------- HUD ---------- */
function say(text, secs = 1.5) { $('msg').textContent = text; msgT = secs; }
const foe = () => (net ? net.name : 'Rival');
function hud() {
  [0, 1].forEach(i => { $('s' + i).querySelector('b').textContent = G.score[i]; $('s' + i).querySelector('small').textContent = 'Games ' + G.games[i]; $('s' + i).className = G.server === i ? 'on' : ''; });
  $('s1').firstChild.nodeValue = foe();
  $('info').textContent = `${net ? (net.mode === 'ranked' ? `Ranked against ${net.rating}` : 'Casual match') : LEVELS[G.level].name}. Best of 3, game ${Math.min(3, G.games[0] + G.games[1] + 1)}. ${G.slow ? 'Time limit passed: 13 returns win the point' : `Best rally ${G.best}`}`;
}
function menu(title, lead) { running = false; keys.clear(); ONLINE.rally(G.best); MENU.tab('home'); $('carry').hidden = title !== 'Paused'; $('title').textContent = title; $('lead').textContent = lead; $('menu').hidden = false; }
function start(level) { if (ONLINE.waiting()) return; ONLINE.cancel(); demo = false; hist.length = 0; cast(0); G = TT.newGame(level); resume(); say(''); hud(); }
function resume() {
  $('menu').hidden = true; running = true; document.activeElement.blur(); window.focus();
  try { wake(); } catch { audio = null; }
}
// An online match. The other player's side arrives through net.js; everything on this side plays exactly as it does alone.
ONLINE.begin = m => {
  if (opening) begin();
  demo = false; hist.length = 0; focusMode(false); cast(m.side); G = TT.newGame(1); G.first = m.first; TT.startServe(G); G.events.splice(0, 1);
  net = { ...m, since: performance.now(), leave: 0, link: LINK.link(TT, G, () => performance.now()) }; resume(); hud(); return net.link;
};
ONLINE.ended = why => finish(why === 'left', why === 'left' ? `${foe()} left the match.` : 'You lost touch with the other player.', why === 'left' ? '' : 'Match ended');
function finish(won, lead, title) { const name = foe(), text = ONLINE.finish(won); net = null; focusMode(false); menu(title || (won ? 'You win' : `${name} wins`), `${lead} ${text}`.trim()); hud(); }
function online(now) { // every frame of an online match
  ONLINE.tick(); if (!net || G.server || !/serve|toss/.test(G.phase)) return;
  const left = 25 - (now - net.since) / 1000; // nobody can hold a match up by never serving
  if (left <= 0) { net.since = now; TT.award(G, 1, 'Serve took too long'); } else if (left < 10 && G.phase === 'serve') say(`Serve within ${Math.ceil(left)}`, 1);
}
const pause = () => {
  if (!running) return;
  if (net) { const t = performance.now(); if (t - net.leave < 4000) { const text = ONLINE.leave(); net = null; focusMode(false); menu('You left the match', text || 'Pick a match to play again.'); hud(); } else { net.leave = t; say(net.mode === 'ranked' ? 'Press P again to leave. It counts as a loss.' : 'Press P again to leave the match', 4); } return; }
  menu('Paused', 'Press P to carry on, or pick a match to start again.');
};
// It starts on the player's own shot, so the camera has the whole return flight to settle.
function focusMode(on) {
  if (on) { wire(); mood.from = G.rally; mood.beat = 0; say('Focus', 0.9); }
  mood.on = on; document.body.classList.toggle('focus', on);
}
function feel(dt) { // moves the camera and lights toward where focus mode wants them
  const live = mood.on && G.phase === 'rally', was = mood.dark;
  mood.dive = calm ? +mood.on : clamp(mood.dive + (mood.on ? dt : -dt) / 0.6, 0, 1); mood.close = mood.dive > 0.7;
  const goal = live ? clamp((G.rally - mood.from + 1) / 6, 0, 1) : 0; // about three exchanges until only the table is lit
  mood.dark += clamp(goal - mood.dark, -dt * 0.9, dt * 0.16); if (mood.dark !== was) dim(mood.dark);
  if (live && (mood.beat -= dt) <= 0) { mood.beat = 1 - mood.dark * 0.4; play('heart', 0.22 + mood.dark * 0.18, { echo: 0 }); } // heartbeat
}
function events() {
  for (const e of G.events.splice(0)) {
    const b = G.ball, force = clamp(Math.abs(b.vy) / 3, 0.15, 1); // harder bounces are louder
    if (e.type === 'table') play('table', (e.z > 0 ? 0.75 : 0.5) * (0.5 + force * 0.5), { rate: vary(0.08), x: e.x });
    if (e.type === 'floor') play(Math.random() < 0.5 ? 'floor1' : 'floor2', 0.4 * force, { rate: vary(0.12), x: e.x, echo: 0.35 });
    if (e.type === 'net' || e.type === 'tape') { play('net', 1.4, { rate: vary(0.2), x: b.x }); if (e.type === 'tape') play('table', 0.2, { rate: 0.7, x: b.x }); }
    if (e.type === 'hit') { play('bat', (e.who ? 0.55 : 0.85) * (e.power ? 1.25 : e.back ? 0.6 : 1), { rate: (e.power ? 0.9 : e.back ? 1.08 : 1) * vary(0.08), x: b.x }); if (!e.who) { jolt = e.power ? 1 : e.back ? 0.2 : 0.45; say(e.timing || '', 0.6); if (SET.focus && !mood.on && (G.rally >= 8 || G.heat >= 0.75)) focusMode(true); } }
    if (e.type === 'let') { hud(); say(e.late ? '10 minutes up. Serve changes every point now' : 'Let. Serve again.'); }
    if (e.type === 'serve') { focusMode(false); hud(); if (!e.who) say('Your serve: Space to toss, then an arrow', 1e9); else say(`${foe()} to serve`, 1); if (net) net.since = Math.max(net.since, net.over || 0); }
    if (e.type === 'point') { if (net) net.over = performance.now(); hud(); say(`${e.why}. ${e.who ? foe() + '’s' : 'Your'} ${e.over ? 'game' : 'point'}`, e.over ? 3 : 1.7); if (e.over) { if (!e.who) play('clap', 0.6); } else if (G.rally >= 8) play('clap', Math.min(0.45, 0.12 + G.rally * 0.015), { rate: vary(0.06), secs: 3 }); }
    if (e.type === 'over' && net) finish(G.games[0] > G.games[1], `Games ${G.games[0]} to ${G.games[1]}. Best rally: ${G.best} shots.`);
    else if (e.type === 'over') focusMode(false), menu(G.games[0] > G.games[1] ? 'You win' : 'Rival wins', `Games ${G.games[0]} to ${G.games[1]}. Best rally: ${G.best} shots. Pick a match to play again.`);
  }
}

/* ---------- opening: the two players rally by themselves, filmed in the dark until the lights come up on the title ---------- */
const brief = calm || !SET.intro; // no film: the first key press opens the menu
let demo = true, opening = true, film = -0.6, landed = 0, cue = 0, held = 0; // cue: 0 = waiting in the dark for a key, 1 = key pressed, 2 = rolling. held: seconds spent waiting for the music
// film: seconds since the first shot. landed: 0 to 1 as the camera flies from the film to its place behind the player
const SHOW = LEVELS.push({ ...LEVELS[2], err: 0.03, power: 0.12, speed: 4, leap: 2, learn: 0 }) - 1; // hardly ever misses
function rally() { G = TT.newGame(SHOW); for (let i = 0; i < 5000 && G.rally < 2; i++) TT.step(G, drive()); G.events.length = 0; }
function drive() { // plays your side
  const q = G.P, p = G.phase === 'rally' && G.hitter === 1 && q.plan, gap = p ? p.x - q.x : 0, mine = G.server === 0;
  return { mx: Math.abs(gap) > 0.08 ? Math.sign(gap) : 0, ax: ((G.rally >> 1) * 2 % 3 - 1) * 0.6, back: false, power: G.rally % 6 === 5, toss: mine && G.phase === 'serve' && G.timer > 0.8, swing: q.sw < 0 && (p ? p.t < 0.09 : mine && G.phase === 'toss' && G.ball.vy < 0) };
}
const TITLE = 9; // the shots change and the title lands on the first beat of a bar, 3 seconds each
function shot(t) { // where the film camera is, and what it looks at
  const go = (a, b, k) => a.lerp(b, smooth(clamp(k, 0, 1)));
  if (t < 3) return [go(V(-1.2, 1.0, -0.2), V(-0.95, 0.98, -0.6), t / 3), V(G.C.x * 0.5 + 0.2, 1.08, -2)]; // the rival, from beside the net
  if (t < 6) return [go(V(1.25, 1.02, 0.05), V(1.0, 1.08, 0.45), (t - 3) / 3), V(G.P.x * 0.5 - 0.1, 1.1, 2)]; // back at you
  const a = (t - 6) * 0.12, up = rooms[here].eye - 0.15; // round the room, slowly, for as long as nobody presses anything
  return [go(V(-1.5, 0.8, 4.3), V(-1.6 * Math.cos(a), up, rooms[here].z - 0.7), (t - 6) / 4), V(0, 0.9, 0)];
}
function key() { // the first press starts the film and its music, since browsers allow no sound before one. The next skips it
  if (cue || brief) return begin();
  cue = 1; $('go').textContent = 'Press any key to skip'; try { wake(); } catch { audio = null; }
}
function begin() {
  opening = false; if (band.film) band.film.gain.setTargetAtTime(0, audio.currentTime, film >= MUSIC.INTRO ? 1.2 : 0.4);
  document.body.classList.remove('opening', 'title'); document.body.classList.add('arrive'); setTimeout(() => document.body.classList.remove('arrive'), 2600);
  MENU.greet(); $('menu').hidden = false; if (!ONLINE.named()) $('nick').focus(); try { wake(); } catch { audio = null; }
}
function roll(dt) { // runs the film
  if (film < 0 && !figs.every(f => f.ready) && clock < 9000) return; // stays black until the players have loaded
  if (film < 0 && film + dt >= 0) { rally(); wire(); if (brief) film = TITLE; document.body.classList.add('lit'); }
  if (opening || film < 0 || film > 6) film += Math.min(dt, 0.05); // skipped early: stay on this shot while the camera leaves it
  if (film < 0) return;
  if (opening && !brief && cue < 2) { film = 0; if (cue && (band.loops || (held += dt) > 3)) { cue = 2; band.cue = !!band.loops; } }
  if (opening && band.t0) film += clamp(audio.currentTime - band.t0 - film, -0.5, 0.5) * Math.min(1, dt * 4); // keep the picture on the beat
  if (opening && !brief && film >= MUSIC.INTRO) begin();
  document.body.classList.toggle('title', opening && film > TITLE - 0.05);
  const left = opening ? 1 - smooth(clamp((film - TITLE + 2) / 2, 0, 1)) : Math.max(0, mood.dark - dt * 1.2); if (left !== mood.dark) dim(mood.dark = left);
}

/* ---------- other people's matches ---------- */
// One match is played out of sight before the opening and every pose is kept. Each table in the background replays it from
// a different moment, with different clothes, hair and skin, so a dozen people cost little more than drawing them.
const crowd = (() => {
  const FPS = 24, N = 80 * 16, film = { pose: [[], []], bat: [[], []], ball: [], hits: [] }, people = []; let bats = null, balls = null, feet = null, long = 0, before = 0;
  const M = new THREE.Matrix4(), at = new THREE.Matrix4(), A = new THREE.Vector3(), seats = [];
  const SHIRT = ['#2457a8', '#1c1d21', '#d9542b', '#e9e6de', '#2f7d5b', '#8c2438', '#e0b32e', '#5b6f86', '#6a3f8f', '#2a9bb0', '#c94f7c', '#3b3f46'], SKIN = [[1, 1, 1], [0.62, 0.52, 0.46], [1.06, 1.02, 0.98], [0.42, 0.33, 0.29], [0.85, 0.78, 0.7]], HAIR = [[1, 1, 1], [2.6, 1.7, 1], [4.2, 4.2, 4.4], [1.1, 1, 1], [3.8, 2.9, 1.7]];
  function look(i, k, part) { // a plain version of the player's material whose colours can be changed
    const who = figs[k], src = who.mesh.find(o => o.name.startsWith(part)).material, m = new THREE.MeshStandardMaterial({ map: src.map, roughness: 0.75, skinning: true, envMapIntensity: 1, ...(part === 'opacity' ? { alphaTest: 0.4, side: THREE.DoubleSide } : {}) }); m.userData.keep = 0.04;
    if (part === 'opacity') { m.color.setRGB(...HAIR[(i * 3 + (i >> 2)) % 5]); return m; }
    m.customProgramCacheKey = () => 'crowd' + k; m.onBeforeCompile = s => {
      Object.assign(s.uniforms, { uMask: who.mask[part], uShirt: { value: lin(SHIRT[i * 5 % 12]) }, uLegs: { value: new THREE.Vector3().setScalar(i % 3 ? 1 : 0.35) }, uSkin: { value: new THREE.Vector3(...SKIN[(i * 2 + (i >> 1)) % 5]) }, uHair: { value: new THREE.Vector3(...HAIR[(i * 3 + (i >> 2)) % 5]) } });
      s.fragmentShader = s.fragmentShader.replace('#include <map_pars_fragment>', '#include <map_pars_fragment>\nuniform sampler2D uMask; uniform vec3 uShirt, uLegs, uSkin, uHair;').replace('#include <map_fragment>', `#include <map_fragment>
        { vec4 part = texture2D(uMask, vUv); vec3 c = diffuseColor.rgb; float top = part.b * ${k ? 'smoothstep(.06, .16, c.r - c.g)' : 'smoothstep(.015, .06, c.g - c.r)'}, fold = ${k ? 'c.r / .35' : 'c.g / .20'};
          diffuseColor.rgb = mix(mix(c * mix(vec3(1.), uLegs, part.b), uShirt * clamp(fold, .25, 1.5), top) * mix(vec3(1.), uSkin, part.r), c * uHair, part.g); }`);
    }; return m;
  }
  function record() {
    const kept = [G, guide, ahead]; G = TT.newGame(1); ahead = 0; const I = [0, 1], skel = figs.map(f => f.mesh.find(o => o.name.startsWith('body')).skeleton); let t = 0, was = '';
    for (let n = -20; n < 40 * FPS; n++) { // the first moments only settle the bodies
      if (n > 18 * FPS && G.phase === 'serve' && was !== 'serve') break; was = G.phase; // ends as a new point begins, which is how it started
      if (n >= 0) for (let i = 0; i < 240 / FPS; i++) TT.step(G, drive());
      for (const e of G.events.splice(0)) if (n >= 0 && (e.type === 'hit' || e.type === 'table')) film.hits.push([n / FPS, e.type]);
      if (G.phase === 'over') break; guide = G.phase === 'rally' && G.hitter === 1 && G.landed < 2 ? G.P.plan : null; t += 1000 / FPS;
      for (const i of I) { drawPlayer(i, 1 / FPS, t); if (n < 0) continue; figs[i].g.updateMatrixWorld(true); skel[i].update(); film.pose[i].push(skel[i].boneMatrices.slice(0, N)); film.bat[i].push([pads[i].position.clone(), pads[i].quaternion.clone()]); }
      if (n >= 0) film.ball.push(V(G.ball.x, G.ball.y, G.ball.z));
    }
    [G, guide, ahead] = kept; long = film.ball.length;
  }
  function fill() {
    record(); const most = Math.max(...rooms.map(r => (r.games || []).length));
    for (let i = 0; i < most * 2; i++) {
      const k = i % 2, src = figs[k].mesh.filter(o => /^(body|head|opacity)/.test(o.name)), sk = new THREE.Skeleton(src[0].skeleton.bones, src[0].skeleton.boneInverses); sk.update = () => {}; // filled in move()
      const p = { k, seat: i >> 1, side: i % 2, sk, mesh: src.map(o => { const m = new THREE.SkinnedMesh(o.geometry, look(i, k, o.name.split('_')[0])); m.bindMode = 'detached'; m.bind(sk, new THREE.Matrix4()); m.frustumCulled = false; m.receiveShadow = true; m.matrixAutoUpdate = false; m.visible = false; scene.add(m); return m; }) }; people.push(p);
    }
    const paint = (g, c) => { const n = g.attributes.position.count, q = lin(c); g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n * 3 }, (_, i) => [q.r, q.g, q.b][i % 3]), 3)); return g; };
    const many = (g, m, n) => { const o = new THREE.InstancedMesh(g, m, n); o.frustumCulled = false; o.count = 0; scene.add(o); return o; };
    const disc = (c, z) => { const g = new THREE.CylinderGeometry(0.077, 0.077, 0.006, 24); g.rotateX(Math.PI / 2); g.translate(0, 0, z); return paint(g, c); }, grip = paint(new THREE.CylinderGeometry(0.014, 0.015, 0.1, 8), '#d9b083'); grip.translate(0, -0.118, 0);
    const parts = [disc('#b8322a', 0.003), disc('#17171a', -0.003), grip], g = new THREE.BufferGeometry(), ix = []; let base = 0; for (const p of parts) { for (const v of p.index.array) ix.push(v + base); base += p.attributes.position.count; } for (const k of ['position', 'normal', 'color']) g.setAttribute(k, new THREE.Float32BufferAttribute(parts.flatMap(p => [...p.attributes[k].array]), 3)); g.setIndex(ix);
    bats = many(g, mat('#ffffff', { vertexColors: true, roughness: 0.5 }), most * 2); balls = many(new THREE.SphereGeometry(R * 1.25, 12, 8), mat('#fff8ee', { roughness: 0.5 }), most); const flat = new THREE.PlaneGeometry(1.25, 0.95); flat.rotateX(-Math.PI / 2); feet = many(flat, new THREE.MeshBasicMaterial({ map: shade, transparent: true, depthWrite: false }), most * 2); wire(); seat();
  }
  function seat() { // people go to the tables of the place that is showing
    if (!long) return; const games = rooms[here].games || []; seats.length = 0; games.forEach(([x, z, ry], i) => seats.push({ m: new THREE.Matrix4().makeRotationY(ry + (i % 2) * Math.PI).setPosition(x, 0, z), t: i * 0.37 % 1 * long / FPS, x, near: Math.hypot(x, z) }));
    for (const p of people) { const s = seats[p.seat]; for (const m of p.mesh) { m.visible = !!s; if (s) { m.matrix.copy(s.m); m.castShadow = !!rooms[here].open && s.near < 12; } } }
    bats.count = feet.count = seats.length * 2; balls.count = seats.length;
  }
  function move() {
    if (!long || !seats.length) return; const show = mood.dark < 0.97; if (bats.visible !== show) { for (const o of [bats, balls, feet]) o.visible = show; for (const p of people) for (const m of p.mesh) m.visible = show && p.seat < seats.length; }
    const now = clock / 1000, all = long / FPS, step = now - before; before = now; if (!show) return;
    for (const p of people) {
      const s = seats[p.seat]; if (!s) continue; const f = (now + s.t) % all * FPS, a = f | 0, b = (a + 1) % long, k = f - a, join = Math.max(0, 1 - (long - f) / 8); // the last third of a second melts into the start
      const who = p.k, X = film.pose[who][a], Y = film.pose[who][b], Z = film.pose[who][0], to = p.sk.boneMatrices; for (let i = 0; i < N; i++) { const v = X[i] + (Y[i] - X[i]) * k; to[i] = join ? v + (Z[i] - v) * join : v; } if (p.sk.boneTexture) p.sk.boneTexture.needsUpdate = true;
      const i = p.seat * 2 + p.side, q = film.bat[who]; M.compose(A.copy(q[a][0]).lerp(q[b][0], k), q[a][1], new THREE.Vector3(1, 1, 1)); bats.setMatrixAt(i, at.multiplyMatrices(s.m, M)); feet.setMatrixAt(i, at.multiplyMatrices(s.m, M.makeTranslation(X[12], 0.022, X[14])));
    }
    seats.forEach((s, i) => {
      const f = (now + s.t) % all * FPS, a = f | 0, b = (a + 1) % long, p = film.ball[a], q = film.ball[b]; A.copy(p); if (p.distanceTo(q) < 1.2) A.lerp(q, f - a); balls.setMatrixAt(i, at.multiplyMatrices(s.m, M.makeTranslation(A.x, A.y, A.z)));
      const t = (now + s.t) % all; if (step < 0.2 && !opening) for (const [w, type] of film.hits) if (w <= t && w > t - step) play(type === 'hit' ? 'bat' : 'table', 0.5 / s.near * (1 - mood.dark), { rate: vary(0.15), x: s.x / 5, echo: 0.5 });
    });
    bats.instanceMatrix.needsUpdate = feet.instanceMatrix.needsUpdate = balls.instanceMatrix.needsUpdate = true;
  }
  return { fill, seat, move, film, people };
})();
$('open').addEventListener('click', key);

/* ---------- keyboard ---------- */
addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const c = e.code, open = !$('menu').hidden;
  if (opening) { e.preventDefault(); if (!e.repeat) key(); return; }
  if (e.target.id === 'name' || (open && !ONLINE.named())) return; // typing a name
  if (open) {
    if (e.repeat) return; // a key still held from the opening must not pick a level
    if (c === 'KeyR') enter((here + 1) % rooms.length);
    else if (/^(Digit|Numpad)[45]$/.test(c)) MENU.seek(c.endsWith('4') ? 'casual' : 'ranked');
    else if (/^(Digit|Numpad)[123]$/.test(c)) start(+c.slice(-1) - 1);
    else if ((c === 'KeyP' || c === 'Escape') && $('title').textContent === 'Paused') resume();
    return;
  }
  if (/^(Arrow|Space)/.test(c)) e.preventDefault();
  if (e.repeat) return;
  keys.add(c);
  if (c.startsWith('Arrow')) press.swing = true;
  if (c === 'Space') press.toss = true;
  if (c === 'KeyM') sound();
  if (c === 'KeyP' || c === 'Escape') pause();
});
addEventListener('keyup', e => keys.delete(e.code));
function sound() { muted = !muted; say(muted ? 'Sound off' : 'Sound on', 1); }
addEventListener('blur', () => { if (net) keys.clear(); else pause(); });
$('swap').addEventListener('click', () => enter((here + 1) % rooms.length)); $('carry').addEventListener('click', () => resume());
[1, 2, 3].forEach(n => $('l' + n).addEventListener('click', () => start(n - 1)));

/* ---------- loop ---------- */
let jolt = 0, tilt = 0;
const on = c => keys.has(c) ? 1 : 0, look = V(0.1, 0.72, 0), eye = V(0.75, 2.5, 4.5), eyeTo = eye.clone(), lookTo = look.clone(), hist = [], whip = [-1, -1], fell = [false, false], TINT = ['#fff1dc', '#ff8a50', '#6fb4ff', '#7fe0c3', '#ffc04a'].map(lin);
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000 || 0); last = now;
  const live = running || demo;
  if (running) feel(dt);
  if (demo) roll(dt);
  { const hard = running && G.phase === 'rally' ? clamp((G.rally - 2) / 14, 0, 1) : 0; for (const f of figs) f.wet.value += (hard - f.wet.value) * (1 - Math.exp(-dt / (hard > f.wet.value ? 4 : 9))); } // long rallies make you sweat; it dries between points
  score(); air(); crowd.move();
  if (net) online(now);
  if (live) {
    acc += dt;
    const I = { mx: on('KeyD') - on('KeyA'), ax: on('ArrowRight') - on('ArrowLeft'), back: !!on('ArrowDown'), power: !!on('Space') };
    while (acc >= DT) {
      acc -= DT; TT.step(G, demo ? drive() : { ...I, swing: press.swing, toss: press.toss }); if (net) net.link.step(DT); press.swing = press.toss = false;
      for (const k of ['x', 'z']) { const b = G.ball, most = (rooms[here].roam || rooms[here])[k] - R; if (Math.abs(b[k]) > most && b[k] * b['v' + k] > 0) { b[k] = Math.sign(b[k]) * most; b['v' + k] *= -0.55; if (running) play('floor1', 0.25, { rate: 0.8, x: b.x, echo: 0.35 }); if (G.phase === 'rally') TT.dead(G); } } // a lost ball bounces off the walls
      if (G.phase === 'serve') hist.length = 0;
    }
    if (demo) { G.events.length = 0; if (G.phase === 'over') rally(); } else events();
    if ((msgT -= dt) <= 0) $('msg').textContent = '';
    if ((ink += dt) > 1 / 75) { ink = 0; hist.unshift([G.ball.x, G.ball.y, G.ball.z]); hist.length = Math.min(hist.length, 17); }
  }
  ahead = live ? acc * (net && !G.hitter && G.phase === 'rally' ? net.link.pace : 1) : 0;
  const b = G.ball; ball.position.set(b.x + b.vx * ahead, b.y + b.vy * ahead, b.z + b.vz * ahead); if (net) ball.position.add(V(...net.link.skew)); ball.scale.setScalar(mix(1.45, 1.1, mood.dive));
  if (live) { const w = V(b.wx, b.wy, b.wz), a = w.length(); if (a > 1) ball.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(w.divideScalar(a), a * dt * 0.15)); } // spin shown slowed, or it would blur away // drawn larger in third person so it stays readable
  const forward = -b.wx * Math.sign(-b.vz || 1), tint = Math.abs(b.wx) < 30 ? TINT[0] : forward > 0 ? TINT[1] : TINT[2];
  drawTrail(tint);
  const over = Math.abs(b.x) < W / 2 && Math.abs(b.z) < L / 2 && b.y > TH;
  blob.position.set(b.x, over ? TH + 0.004 : 0.01, b.z);
  guide = running && G.phase === 'rally' && G.hitter === 1 && G.landed < 2 ? G.P.plan : null;
  const g = guide;
  ring.visible = !!g;
  if (g) { ring.position.set(g.x, g.y, g.z); ring.scale.setScalar(1 + Math.min(1.2, g.t * 1.6)); ring.material.color.copy(Math.abs(g.x - G.P.x) < TT.REACH ? TINT[3] : TINT[4]); }
  [G.P, G.C].forEach((q, i) => { if (running && q.power && q.sw >= 0 && (whip[i] < 0 || q.sw < whip[i])) play('swing', i ? 0.25 : 0.5, { rate: vary(0.15), x: q.x }); whip[i] = q.sw;
    const down = !!q.leap && q.leap.dive && q.leap.t > q.leap.dur + 0.08; if (running && down && !fell[i]) { play('floor1', i ? 0.5 : 0.9, { rate: 0.45, x: q.x }); play('net', i ? 0.4 : 0.8, { rate: 0.6, x: q.x }); } fell[i] = down; }); // the arm cutting the air on power shots
  clock += dt * 1000; drawPlayer(0, dt, clock); drawPlayer(1, dt, clock);
  figs.forEach((f, i) => { if (!f.ready) return; const close = !i && mood.close; f.mesh.forEach(m => { m.visible = !close; }); f.arm.visible = close; });
  // Two easing passes, so the camera starts and stops as gently as the player does.
  const k = 1 - Math.exp(-dt * 17), wide = Math.max(1, 1.15 / cam.aspect), { x: px, z: pz } = G.P;
  const d = smooth(mood.dive);
  eyeTo.lerp(V(px * 0.85 + 0.75, rooms[here].eye, Math.min(1.35 + pz + 1.4 * wide, rooms[here].z - 0.3)).lerp(V(px - 0.22, 1.5, pz + 0.85 * wide), d), k); eye.lerp(eyeTo, k);
  lookTo.lerp(V(px * 0.6 + 0.1, 0.72, (pz - 1.75) * 0.6).lerp(V(px * 0.45, 0.85, -0.9), d), k); look.lerp(lookTo, k);
  cam.position.copy(eye); cam.lookAt(look);
  const low = calm ? 0 : prone(G.P.leap) * d; if (low) { cam.position.y -= low * 0.75; cam.lookAt(look); cam.rotateZ(-G.P.leap.dir * low * 0.22); } // first person goes down with the dive
  if (!calm) { // a camera someone is holding: it drifts, leans into a run and jolts on your hits
    const t = clock / 1000, a = 0.0022 + d * 0.0035; jolt *= Math.exp(-dt * 11); wind.value = t;
    cam.rotateX(a * (Math.sin(t * 1.1) + 0.6 * Math.sin(t * 2.3 + 1)) + jolt * 0.012); cam.rotateY(a * (Math.sin(t * 0.83 + 2) + 0.5 * Math.sin(t * 1.9)));
    tilt += (clamp(G.P.vx, -3, 3) - tilt) * (1 - Math.exp(-dt * 6)); cam.rotateZ(a * 0.7 * Math.sin(t * 0.71) - tilt * (0.003 + d * 0.009) + jolt * 0.006);
  }
  const fov = 60 + d * 7; if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); } // wider through the player's own eyes
  if (landed < 1) {
    if (!opening) landed = calm ? 1 : Math.min(1, landed + dt / 2.4);
    const [from, to] = shot(Math.max(0, film)), w = smooth(landed); cam.position.copy(from.lerp(eye, w)); cam.lookAt(to.lerp(look, w));
  }
  if (!calm) view.motion(figs.map(f => f.ready ? f.ends : null), dt, ball.position, R * ball.scale.x * 1.6, V(G.P.x, 0, G.P.z));
  view.render(); if ((running || (demo && (film > 1 || !opening))) && !document.hidden && SET.gfx === 'auto') view.pace(dt * 1000); // the opening settles the quality before the first rally
}
function drawTrail(tint) {
  const p = trail.geometry.attributes.position, n = Math.min(hist.length, TRAIL), a = V(0, 0, 0), next = V(0, 0, 0), side = V(0, 0, 0), wide = V(0, 0, 0);
  trail.visible = n > 2; if (n <= 2) return;
  trail.material.uniforms.tint.value.copy(tint);
  const at = (i, o) => i ? o.set(...hist[Math.min(i, n - 1)]) : o.copy(ball.position);
  for (let i = 0; i < TRAIL; i++) {
    at(i, a); at(i + 1, next); side.copy(a).sub(next); if (side.lengthSq() > 1e-8) wide.copy(side.cross(V(0, 0, 0).copy(cam.position).sub(a))).normalize();
    const r = R * ball.scale.x * (0.94 - 0.6 * i / TRAIL); p.setXYZ(i * 2, a.x - wide.x * r, a.y - wide.y * r, a.z - wide.z * r); p.setXYZ(i * 2 + 1, a.x + wide.x * r, a.y + wide.y * r, a.z + wide.z * r);
  }
  p.needsUpdate = true;
}
const view = GFX.camera(scene, cam, lamps); view.mood = mood;
function quality() { view.set(Math.max(0, MENU.quality())); view.render(); /* resizing blanks the picture */ }
if (SET.gfx !== 'auto') view.set(MENU.quality());
MENU.changed = k => { if (/music|fx/.test(k)) muted = false; /* moving a volume slider undoes M */ if (k === 'gfx') quality(); if (k === 'fx done') play('bat', 0.85); };
let saved = 0; try { saved = Math.max(0, rooms.findIndex((_, i) => String(i) === localStorage.getItem('room'))); } catch {} enter(saved);
function size() { view.resize(); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); }
addEventListener('resize', size); size(); hud(); requestAnimationFrame(frame);
}
