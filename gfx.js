// Rendering toolkit for Long Rally: surface textures baked on the graphics card, soft shadows, room reflections,
// ambient occlusion and the camera pass. Works in linear HDR; tone mapping and sRGB happen once, at the very end.
const GFX = (() => {
const C = THREE.ShaderChunk;
// Half width, height, half length, and the height reflections were captured from.
// shortcut: the basement borrows the loft's size here, so its reflections sit up to a metre off; give each room its own shaders if that shows.
const ROOM = { x: 4, y: 4.6, z: 6.5, eye: 1.5 };

/* ---------- shared shader changes ---------- */
// Shadows: look for what blocks the light, then blur by its distance. Sharp at the contact, soft far away.
// shadow.radius carries three numbers: samples below 100, hundreds = how far the lamp has narrowed to a pool over the table (0 to 250), fraction = how fast the edge softens.
C.shadowmap_pars_fragment = C.shadowmap_pars_fragment.replace('float getShadow( sampler2D shadowMap,', `
float softShadow( sampler2D map, vec2 size, float bias, float packed, vec4 coord ) {
  vec3 c = coord.xyz / coord.w; c.z += bias;
  #ifdef HEAD // heads are coarse shapes: ignore anything within 27 cm, or nose and brow cut hard facets into the face
    c.z -= .27 / (fract(packed) > .08 ? 5.6 : 33.);
  #endif
  if (any(lessThan(c.xy, vec2(0.))) || any(greaterThan(c.xy, vec2(1.))) || c.z > 1.) return fract(packed) > .08 || fract(packed) < .02 ? 1. : 0.; // beyond the sun's map is behind walls, except outdoors, where its map is wider and so its edge is under .02
  float taps = floor(packed), spread = fract(packed), n = ceil(taps * .5), sum = 0., hits = 0.;
  float turn = 6.2832 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
  // A blocker only counts if it sits inside the cone that opens toward the lamp, so a surface never shades itself.
  float wide = max(spread * .3, 2. / size.x), lean = 1. / max(spread, .002);
  for (int i = 0; i < 32; i++) {
    float k = float(i); if (k >= n) break;
    float a = k * 2.39996 + turn, q = k / n * wide, d = unpackRGBAToDepth(texture2D(map, c.xy + vec2(cos(a), sin(a)) * q));
    if (d < c.z - max(q - 1.5 / size.x, 0.) * lean * .8) { sum += d; hits++; }
  }
  if (hits < .5) return 1.;
  if (hits > n - .5) return 0.; // blocked all round: only soft edges need the finer look below
  float r = max(spread * (c.z - sum / hits), 2.2 / size.x), lit = 0.;
  for (int i = 0; i < 32; i++) {
    float k = float(i); if (k >= taps) break;
    float a = k * 2.39996 + turn, q = sqrt((k + .5) / taps) * r;
    lit += step(c.z - max(q - 1.5 / size.x, 0.) * lean * .35, unpackRGBAToDepth(texture2D(map, c.xy + vec2(cos(a), sin(a)) * q)));
  }
  return lit / taps;
}
float getShadow( sampler2D map, vec2 size, float bias, float packed, vec4 coord ) {
  if (packed > 25090.) return 0.; // a light that is off needs no shadow lookups
  float pool = 1. - floor(packed / 100.) / 250. * smoothstep(1.5, 3.7, length(coord.xy / coord.w - .5) * 14.); // the overhead map is 14 m wide
  return pool < .004 ? 0. : pool * softShadow(map, size, bias, mod(packed, 100.), coord);
}
float getShadowOld( sampler2D shadowMap,`);
// No shadow lookup where a surface faces away from the light anyway.
C.shadowmap_pars_fragment = '#ifndef FACING\n#define FACING 0.\n#endif\n' + C.shadowmap_pars_fragment; // skin sets this lower, as light creeps round it
C.lights_fragment_begin = C.lights_fragment_begin.replace('directLight.color *= all( bvec2( directLight.visible, receiveShadow ) ) ? getShadow( directionalShadowMap', 'directLight.color *= dot(geometry.normal, directLight.direction) > FACING && receiveShadow ? getShadow( directionalShadowMap');
// Reflections: bend the lookup so windows and lamps line up with where they are in the room.
C.envmap_physical_pars_fragment = C.envmap_physical_pars_fragment.replace('vec3 getLightProbeIndirectRadiance(', `
vec3 spotInRoom() { return cameraPosition + inverseTransformDirection(-vViewPosition, viewMatrix) * length(vViewPosition); }
// Share of the sky blocked by the table top for a point below it: exact for a rectangle overhead.
float corner(float a, float b) { float p = sqrt(1. + a * a), q = sqrt(1. + b * b); return (a / p * atan(b / p) + b / q * atan(a / q)) / 6.2832; }
float underTable(vec3 p, vec3 n) {
  float h = .735 - p.y; if (h < .02) return 1.;
  vec4 e = vec4(.7625 - p.x, -.7625 - p.x, 1.37 - p.z, -1.37 - p.z) / h;
  return 1. - .58 * (corner(e.x, e.z) - corner(e.y, e.z) - corner(e.x, e.w) + corner(e.y, e.w)) * (.55 + .45 * n.y);
}
vec3 getLightProbeIndirectRadiance(`).replace('reflectVec = inverseTransformDirection( reflectVec, viewMatrix );', `reflectVec = inverseTransformDirection( reflectVec, viewMatrix );
  { vec3 p = spotInRoom(), m = max((vec3(${ROOM.x.toFixed(2)}, ${ROOM.y.toFixed(2)}, ${ROOM.z.toFixed(2)}) - p) / reflectVec, (vec3(-${ROOM.x.toFixed(2)}, 0., -${ROOM.z.toFixed(2)}) - p) / reflectVec);
#ifdef HALL // a bigger room: half width, height, half length, and how far back its middle is
    vec3 a = p + vec3(0., 0., HALL.w); m = max((HALL.xyz - a) / reflectVec, (vec3(-HALL.x, 0., -HALL.z) - a) / reflectVec);
#else
    if (abs(p.x) < 4.5 && abs(p.z) < 7.)
#endif
    reflectVec = normalize(p + reflectVec * max(min(min(m.x, m.y), m.z), .01) - vec3(0., ${ROOM.eye}, 0.)); }`);
C.lights_fragment_maps += `
#if defined( USE_ENVMAP ) && defined( STANDARD ) && defined( ENVMAP_TYPE_CUBE_UV )
  float shade = underTable(spotInRoom(), inverseTransformDirection(geometry.normal, viewMatrix)); iblIrradiance *= shade; radiance *= shade;
#endif`;

/* ---------- textures painted by the graphics card ---------- */
const NOISE = `
float hash(vec2 p) { uvec2 q = uvec2(ivec2(p)) * uvec2(1597334673u, 3812015801u); uint n = (q.x ^ q.y) * 1597334673u; n ^= n >> 15; return float(n * 2246822519u) / 4294967295.; }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y); }
float tn(vec2 uv, vec2 n) { vec2 p = uv * n, i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(mod(i, n)), hash(mod(i + vec2(1, 0), n)), f.x), mix(hash(mod(i + vec2(0, 1), n)), hash(mod(i + 1., n)), f.x), f.y); }
float fbm(vec2 uv, vec2 n) { float s = 0., a = .5; for (int i = 0; i < 5; i++) { s += a * tn(uv, n); n *= 2.; a *= .5; } return s / .97; }
float lum(vec3 c) { return dot(c, vec3(.3, .59, .11)); }
`;
let R3, quad, stage, eye;
function pass(material, target) { quad.material = material; R3.setRenderTarget(target); R3.render(stage, eye); R3.setRenderTarget(null); }
const shader = (body, uniforms = {}, o = {}) => new THREE.ShaderMaterial({ uniforms, depthTest: false, depthWrite: false, vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: 'varying vec2 vUv;\n' + body, ...o });
// body must define vec4 px(vec2 uv).
function bake(w, h, body, { srgb = false, wrap = true, uniforms } = {}) {
  const t = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping, wrapT: wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping, anisotropy: 8 });
  const m = shader(NOISE + body + '\nvoid main() { gl_FragColor = px(vUv); }', uniforms); pass(m, t); m.dispose();
  if (srgb) t.texture.encoding = THREE.sRGBEncoding;
  return t.texture;
}
// One description gives matching colour, roughness and relief. body defines
// void surf(vec2 uv, out vec3 colour, out float rough, out float height_in_mm); w and d are the tile size in metres.
function surface(n, w, d, body, detail = n) {
  const both = v => Array.isArray(v) ? v : [v, v], [nx, ny] = both(n), [dx, dy] = both(detail), get = 'vec3 c; float r, h;';
  return {
    map: bake(nx, ny, body + `vec4 px(vec2 uv) { ${get} surf(uv, c, r, h); return vec4(c, 1.); }`, { srgb: true }),
    roughnessMap: bake(dx, dy, body + `vec4 px(vec2 uv) { ${get} surf(uv, c, r, h); return vec4(0., r, 0., 1.); }`),
    normalMap: bake(dx, dy, body + `float H(vec2 uv) { ${get} surf(uv, c, r, h); return h; }
      vec4 px(vec2 uv) { vec2 e = 1. / vec2(${dx}., ${dy}.), s = vec2(${(w * 1000).toFixed(2)}, ${(d * 1000).toFixed(2)}) * e * 2.;
      vec3 n = normalize(vec3((H(uv - vec2(e.x, 0.)) - H(uv + vec2(e.x, 0.))) / s.x, (H(uv - vec2(0., e.y)) - H(uv + vec2(0., e.y))) / s.y, 1.)); return vec4(n * .5 + .5, 1.); }`),
    roughness: 1,
  };
}
// Texture coordinates in metres, so a pattern keeps its real size on any box.
function metric(geo, w = 1, d = w) {
  const p = geo.attributes.position, n = geo.attributes.normal, u = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    const a = ay > ax && ay > az ? [p.getX(i), p.getZ(i)] : ax > az ? [p.getZ(i), p.getY(i)] : [p.getX(i), p.getY(i)];
    u.setXY(i, a[0] / w, a[1] / d);
  }
  return geo;
}

// Joins everything that never moves into one mesh per material, so the room costs a few draws instead of hundreds.
function join(scene) {
  scene.updateMatrixWorld(true); const sets = new Map();
  scene.traverse(o => { if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || o.material.transparent) return; const k = [o.material.uuid, o.castShadow, o.receiveShadow].join(); if (!sets.has(k)) sets.set(k, []); sets.get(k).push(o); });
  for (const set of sets.values()) {
    if (set.length < 2) { set[0].renderOrder = set[0].material.userData.last || 0; continue; }
    const geo = new THREE.BufferGeometry(), parts = set.map(o => o.geometry.clone().applyMatrix4(o.matrixWorld)), index = []; let base = 0;
    for (const p of parts) { const n = p.attributes.position.count; if (p.index) for (const k of p.index.array) index.push(base + k); else for (let k = 0; k < n; k++) index.push(base + k); base += n; }
    for (const [k, z] of [['position', 3], ['normal', 3], ['uv', 2]]) { const all = new Float32Array(base * z); let at = 0; for (const p of parts) { all.set(p.attributes[k].array, at); at += p.attributes[k].array.length; } geo.setAttribute(k, new THREE.BufferAttribute(all, z)); }
    geo.setIndex(index);
    const one = new THREE.Mesh(geo, set[0].material); one.castShadow = set[0].castShadow; one.receiveShadow = set[0].receiveShadow; one.renderOrder = set[0].material.userData.last || 0; scene.add(one); set.forEach(o => { o.parent.remove(o); o.geometry.dispose(); });
  }
}

/* ---------- light that enters a surface: skin and ball plastic ---------- */
// wrap: how far red, green and blue light creeps past the shadow line. part: GLSL for how much of the surface does it.
const SOFT = `
uniform vec3 uWrap;
float softPart = 1., hairPart = 0.; vec3 hairDir = vec3(0.);
void RE_Direct_Soft( const in IncidentLight L, const in GeometricContext g, const in PhysicalMaterial m, inout ReflectedLight o ) {
  RE_Direct_Physical(L, g, m, o);
  float nl = dot(g.normal, L.direction); vec3 w = uWrap * softPart;
  o.directDiffuse += (pow(max((nl + w) / (1. + w), vec3(0.)), 1. + w * 2.) / (1. + w) - max(nl, 0.)) * L.color * m.diffuseColor;
  o.directDiffuse += softPart * pow(max(dot(g.viewDir, -L.direction), 0.), 4.) * max(.35 - nl, 0.) * uWrap * L.color * m.diffuseColor;
  if (hairPart > 0.) { // light catches hair in bands across the strands
    vec3 h = normalize(L.direction + g.viewDir); float a = dot(hairDir, h), b = a + .12, k = hairPart * L.color.g * smoothstep(-.3, .4, nl);
    o.directSpecular += k * (.045 * pow(max(1. - a * a, 0.), 50.) * L.color / max(L.color.g, .01) + .5 * pow(max(1. - b * b, 0.), 12.) * m.diffuseColor);
  }
}
#undef RE_Direct
#define RE_Direct RE_Direct_Soft
`;
function soften(m, wrap, key = 'soft', edit) {
  m.customProgramCacheKey = () => key;
  m.onBeforeCompile = s => {
    s.uniforms.uWrap = { value: new THREE.Vector3(...wrap) };
    s.fragmentShader = s.fragmentShader.replace('#include <lights_physical_pars_fragment>', '#include <lights_physical_pars_fragment>\n' + SOFT);
    s.fragmentShader = '#define FACING -.3\n' + s.fragmentShader;
    if (edit) edit(s);
  };
  return m;
}

/* ---------- camera ---------- */
// Quality steps down only if frames run late: shadows and effects first, sharpness last, textures never.
// Motion blur is the first thing to go.
const STEPS = [{ taps: 16, ao: 8, bloom: 1, px: 2, blur: 1 }, { taps: 12, ao: 8, bloom: 1, px: 1.75 }, { taps: 10, ao: 6, bloom: 1, px: 1.6 }, { taps: 8, ao: 5, bloom: 1, px: 1.4 }, { taps: 8, ao: 0, bloom: 0, px: 1.25 }, { taps: 6, ao: 0, bloom: 0, px: 1 }];
function camera(scene, cam, lamps) {
  const tex = v => ({ value: v }), size = new THREE.Vector2(), P = { type: THREE.HalfFloatType, depthBuffer: false };
  const main = new THREE.WebGLMultisampleRenderTarget(4, 4, { type: THREE.HalfFloatType }); main.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
  const aoA = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false }), aoB = aoA.clone(), glow = [4, 8, 16].map(k => ({ k, a: new THREE.WebGLRenderTarget(4, 4, P), b: new THREE.WebGLRenderTarget(4, 4, P) }));
  const u = { col: tex(main.texture), dep: tex(main.depthTexture), ao: tex(aoA.texture), g0: tex(glow[0].a.texture), g1: tex(glow[1].a.texture), g2: tex(glow[2].a.texture), src: tex(null), dir: tex(new THREE.Vector2()), px: tex(new THREE.Vector2()), inv: tex(cam.projectionMatrixInverse), proj: tex(cam.projectionMatrix), n: tex(14), useAo: tex(1), useBloom: tex(1), exposure: tex(1.5), edge: tex(0.2), film: tex(1), eye: tex(null), adapt: tex(0), rate: tex(new THREE.Vector2(1, 1)),
    unproj: tex(new THREE.Matrix4()), was: tex(new THREE.Matrix4()), wE: tex([0, 1].map(() => new THREE.Vector3())), wB: tex([0, 1].map(() => new THREE.Vector3())), seg: tex([0, 1].map(() => new THREE.Vector4())), vel: tex([0, 1].map(() => new THREE.Vector4())), rad: tex([0, 1].map(() => new THREE.Vector2())), orb: tex(new THREE.Vector4()), me: tex(new THREE.Vector3()), from: tex(new THREE.Vector3()), pan: tex(0), asp: tex(1) };
  const DEPTH = `uniform sampler2D dep; uniform mat4 inv, proj; uniform vec2 px;
    vec3 at(vec2 uv) { uv = (floor(uv / px - .01) + .5) * px; vec4 p = inv * vec4(vec3(uv, texture2D(dep, uv).x) * 2. - 1., 1.); return p.xyz / p.w; }`;
  // Ambient occlusion: how much of the space just above each point is filled by something else.
  const aoPass = shader(DEPTH + `uniform float n;
    void main() {
      vec3 p = at(vUv); if (-p.z > 25.) { gl_FragColor = vec4(1.); return; }
      vec3 l = p - at(vUv - vec2(px.x, 0.)), r = at(vUv + vec2(px.x, 0.)) - p, d = p - at(vUv - vec2(0., px.y)), t = at(vUv + vec2(0., px.y)) - p;
      vec3 N = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(d.z) < abs(t.z) ? d : t));
      float turn = 6.2832 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))), sum = 0., reach = min(.38 * proj[1][1] / -p.z * .5, .2);
      for (int i = 0; i < 16; i++) {
        float k = float(i); if (k >= n) break;
        float a = k * 2.39996 + turn, s = (k + .5) / n; vec2 o = vec2(cos(a), sin(a)) * s * reach; o.x *= proj[0][0] / proj[1][1];
        vec3 v = at(vUv + o) - p; float vv = dot(v, v);
        sum += max(dot(v, N) - .004 + p.z * .0012, 0.) / (vv + .002) * sqrt(vv + .0004) * smoothstep(.2, 0., vv);
      }
      gl_FragColor = vec4(max(1. - sum / n * 1.9, 0.));
    }`, u);
  const aoBlur = shader(DEPTH + `uniform sampler2D src; uniform vec2 dir;
    float z(vec2 uv) { float d = texture2D(dep, uv).x * 2. - 1.; return (inv[2][2] * d + inv[3][2]) / (inv[2][3] * d + inv[3][3]); }
    void main() { float c = z(vUv), s = 0., w = 0.; for (int i = -3; i <= 3; i++) { vec2 q = vUv + dir * float(i); float k = exp(-abs(z(q) - c) * 30. / max(-c * .4, .4)) * (4. - abs(float(i))); s += texture2D(src, q).x * k; w += k; } gl_FragColor = vec4(s / w); }`, u);
  const bright = shader(`uniform sampler2D col; uniform vec2 px;
    vec3 f(vec2 o) { vec3 c = min(texture2D(col, vUv + o * px).rgb, 8.); float l = max(c.r, max(c.g, c.b)); return c * max(l - 1.25, 0.) / max(l, .001); }
    void main() { gl_FragColor = vec4((f(vec2(-1, -1)) + f(vec2(1, -1)) + f(vec2(-1, 1)) + f(vec2(1, 1))) * .25, 1.); }`, u);
  const blur = shader(`uniform sampler2D src; uniform vec2 dir; void main() { vec3 s = vec3(0.); float w = 0.; for (int i = -5; i <= 5; i++) { float k = exp(-float(i * i) * .1); s += texture2D(src, vUv + dir * float(i)).rgb * k; w += k; } gl_FragColor = vec4(s / w, 1.); }`, u);
  // Eyes adjusting: one pixel remembers how bright the view has been, over about a second (x) and about ten (y), as logarithms.
  // A sudden change shows in full, x then evens it out, and as y catches up the place returns to its own look.
  const seenBy = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { type: THREE.FloatType /* the slow memory moves in steps too small for half floats */, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }));
  const meter = shader(`uniform sampler2D col, eye; uniform vec2 rate;
    void main() {
      float s = 0., w = 0.; for (int i = 0; i < 160; i++) { vec2 q = (vec2(float(i % 16), float(i / 16)) + .5) / vec2(16., 10.), o = q - .5; float k = exp(-dot(o, o) * 3.); s += log(clamp(dot(texture2D(col, q).rgb, vec3(.3, .59, .11)), .01, 4.)) * k; w += k; }
      gl_FragColor = vec4(rate.x >= 1. ? vec2(s / w) : mix(texture2D(eye, vec2(.5)).xy, vec2(s / w), rate), 0., 1.);
    }`, u);
  const finish = shader(`uniform sampler2D col, ao, g0, g1, g2, eye, dep; uniform float adapt, pan, asp;
    // Motion blur. seg, vel: each player's forearm and bat on screen, elbow end then bat end, and how far they sweep. wE, wB: the same two ends in the room.
    uniform mat4 unproj, was; uniform vec3 wE[2], wB[2], me, from; uniform vec4 seg[2], vel[2], orb; uniform vec2 rad[2];
    vec3 place(vec2 uv) { vec4 p = unproj * vec4(vec3(uv, texture2D(dep, uv).x) * 2. - 1., 1.); return p.xyz / p.w; }
    bool arm(vec3 p, vec3 a, vec3 b) { vec3 l = b - a; float t = clamp(dot(p - a, l) / dot(l, l), 0., 1.); return distance(p, a + l * t) < mix(.075, .13, t * t) && distance(p, orb.xyz) > orb.w; }
    vec2 near(vec2 p, vec2 a, vec2 b) { vec2 l = b - a; float t = clamp(dot(p - a, l) / max(dot(l, l), 1e-6), 0., 1.); return vec2(distance(p, a + l * t), t); }
    vec3 smear(vec2 uv) {
      vec3 c = texture2D(col, uv).rgb; if (pan <= 0. && rad[0].y + rad[1].y <= 0.) return c;
      vec3 w = place(uv); if (distance(w, orb.xyz) < orb.w) return c; // the ball always stays sharp
      float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5; vec2 k = vec2(asp, 1.);
      for (int i = 0; i < 2; i++) { if (rad[i].y <= 0.) continue;
        vec4 s = seg[i], v = vel[i]; vec2 d = near(uv * k, s.xy * k, s.zw * k);
        for (int j = 0; j < 2; j++) { float h = float(j) - .5; vec2 e = near(uv * k, (s.xy + v.xy * h) * k, (s.zw + v.zw * h) * k); if (e.x < d.x) d = e; }
        if (d.x > mix(rad[i].x, rad[i].y, d.y)) continue;
        vec2 m = mix(v.xy, v.zw, d.y); bool own = arm(w, wE[i], wB[i]); vec3 sum = vec3(0.);
        for (int n = 0; n < 16; n++) { vec2 o = uv + m * ((float(n) + .5 + jit) / 16. - .5); vec3 p = place(o); sum += arm(p, wE[i], wB[i]) || own && distance(p, orb.xyz) > orb.w ? min(texture2D(col, o).rgb, 6.) : c; } // only the arm and bat spread; what is behind them stays put
        return sum / 16.;
      }
      vec2 q = uv - .5; float edge = smoothstep(.30, .62, length(q * vec2(1., .85)));
      if (pan > 0. && edge > 0. && distance(w, from) > 1.1 && distance(w.xz, me.xz) > .9 && !(abs(w.x) < 1. && abs(w.z) < 1.5)) { // the edges stream past as the camera moves; you and the table stay sharp
        vec4 o = was * vec4(w, 1.); vec2 m = (uv - (o.xy / o.w * .5 + .5)) * pan * edge; float l = length(m); m *= min(1., .035 / max(l, 1e-5));
        if (l > .0008) { vec3 sum = vec3(0.); for (int n = 0; n < 8; n++) sum += min(texture2D(col, uv + m * ((float(n) + .5 + jit * .6) / 8. - .5)).rgb, 6.); return sum / 8.; }
      }
      return c;
    } uniform float useAo, useBloom, exposure, edge, film;
    vec3 aces(vec3 c) { // ACES fit by Stephen Hill
      c = mat3(.59719, .07600, .02840, .35458, .90834, .13383, .04823, .01566, .83777) * c;
      c = (c * (c + .0245786) - .000090537) / (c * (.983729 * c + .4329510) + .238081);
      return clamp(mat3(1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602) * c, 0., 1.);
    }
    void main() {
      vec3 c = max(smear(vUv), 0.); float l = max(c.r, max(c.g, c.b));
      if (useAo > .5) { float a = mix(texture2D(ao, vUv).x, 1., smoothstep(.9, 2., l)); c *= mix(vec3(a), vec3(1.), c / (c + 1.2) * .35 * vec3(1.2, 1., .9)); }
      if (useBloom > .5) c += (texture2D(g0, vUv).rgb * .5 + texture2D(g1, vUv).rgb * .3 + texture2D(g2, vUv).rgb * .2) * .14;
      vec2 now = texture2D(eye, vec2(.5)).xy; float eyes = clamp(exp((now.y - now.x) * adapt), .74, 1.35);
      vec2 q = vUv - .5; c *= 1. - edge * smoothstep(.12, .62, dot(q, q) * 1.35);
      c = aces(c * vec3(.95, 1., 1.09) * exposure * eyes / .6); c = mix(1.055 * pow(c, vec3(1. / 2.4)) - .055, c * 12.92, step(c, vec3(.0031308)));
      // Film look: deeper shadows, quieter colours, cool shade and warm sun. Eases off as focus mode darkens the room.
      l = dot(c, vec3(.3, .59, .11)); vec3 f = mix(vec3(l), c, .82); f = mix(f, f * f * (3. - 2. * f), .42); f += vec3(-.012, .0, .016) * (1. - l) * smoothstep(0., .2, l) + vec3(.016, .004, -.02) * l * l;
      c = mix(c, clamp(f, 0., 1.), film);
      gl_FragColor = vec4(c + (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5) / 255., 1.); // hides colour banding, too faint to see
    }`, u);
  const past = { vp: null, eye: null, arms: [null, null] };
  let then = 0, fresh = true, tick = 0, dark = 0, level = 0, late = 0, seen = 0, bad = 0, w = 1, h = 1;
  const radii = () => lamps.forEach((o, i) => { o.shadow.radius = Math.max(6, Math.round(STEPS[level].taps * o.userData.share)) + o.userData.spread + 100 * (i ? dark === 1 || !o.intensity ? 251 : 0 : Math.round(dark * 250)); });
  const api = {
    main, lamps, STEPS, u, seenBy, get level() { return level; },
    resize() {
      // At most 2 million pixels, whatever the window size.
      const q = STEPS[level], cap = Math.sqrt(2e6 / (innerWidth * innerHeight)) * q.px / STEPS[0].px; R3.setPixelRatio(Math.min(devicePixelRatio, q.px, cap)); R3.setSize(innerWidth, innerHeight, false);
      R3.getDrawingBufferSize(size); w = size.x; h = size.y; main.setSize(w, h); for (const t of [aoA, aoB]) t.setSize(w >> 1, h >> 1); for (const g of glow) { g.a.setSize(Math.ceil(w / g.k), Math.ceil(h / g.k)); g.b.setSize(g.a.width, g.a.height); }
      radii(); u.n.value = q.ao; u.useAo.value = q.ao ? 1 : 0; u.useBloom.value = q.bloom;
    },
    // What moved since the last frame. arms: for each player [elbow, bat]. Blur lasts as long as a slow shutter whatever the frame rate, and only shows from a brisk speed.
    motion(arms, dt, ball, size, me) {
      const vp = new THREE.Matrix4(), v = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(); cam.updateMatrixWorld(); vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      const go = STEPS[level].blur && dt > 0.004 && dt < 0.05; u.from.value.setFromMatrixPosition(cam.matrixWorld); u.pan.value = go && past.vp && past.eye.distanceTo(u.from.value) < 0.4 ? 0.022 / dt : 0;
      if (past.vp) u.was.value.copy(past.vp); past.vp = vp; past.eye = u.from.value.clone(); u.unproj.value.copy(vp).invert(); u.asp.value = cam.aspect; u.orb.value.set(ball.x, ball.y, ball.z, size); u.me.value.copy(me);
      arms.forEach((ends, i) => {
        const old = past.arms[i], out = [], shift = []; let fast = 0; past.arms[i] = ends && ends.map(p => p.clone()); u.rad.value[i].set(0, 0); if (!go || !old || !ends) return;
        const E = ends[0].clone(), B = ends[1], depth = p => v.copy(p).applyMatrix4(cam.matrixWorldInverse).z, zb = depth(B), ze = depth(E); if (zb > -0.2) return;
        const cut = ze > -0.2 ? (zb + 0.2) / (zb - ze) : 1; E.lerpVectors(B, ends[0], cut); // an elbow behind the camera: use the point where the arm comes into view
        const moved = ends.map((p, k) => p.clone().sub(old[k]).divideScalar(dt)); moved[0].lerpVectors(moved[1], moved[0], cut);
        [E, B].forEach((p, k) => {
          const speed = moved[k].length(), on = speed > 40 ? 0 : THREE.MathUtils.smoothstep(speed, 2.5, 6) * 0.018; if (k) fast = on;
          a.copy(p).addScaledVector(moved[k], on / 2).applyMatrix4(vp); b.copy(p).addScaledVector(moved[k], -on / 2).applyMatrix4(vp); v.copy(p).applyMatrix4(vp); out.push(v.x / 2 + 0.5, v.y / 2 + 0.5);
          const x = (a.x - b.x) / 2, y = (a.y - b.y) / 2, most = Math.min(1, 0.06 / Math.max(1e-6, Math.hypot(x, y))); shift.push(x * most, y * most);
        });
        if (Math.hypot(shift[2], shift[3]) * h < 2) return;
        const wide = z => 0.15 * cam.projectionMatrix.elements[5] / 2 / Math.max(0.2, -z); u.seg.value[i].fromArray(out); u.vel.value[i].fromArray(shift); u.wE.value[i].copy(ends[0]); u.wB.value[i].copy(B); u.rad.value[i].set(wide(depth(E)), wide(zb));
      });
    },
    fresh() { fresh = true; past.vp = null; }, // a new place: start from its own brightness
    dim(d) { dark = d; u.adapt.value = Math.max(0, 1 - d * 4); /* focus mode dims on purpose, so eyes don't fight it */ u.edge.value = 0.26 + d * 0.29; u.film.value = (1 - d * 0.7) * api.film; radii(); },
    film: 1, // how strong the film look is here
    set(n) { level = n; api.resize(); },
    // Called with each frame's real duration while playing.
    pace(ms) { if (ms > 100) { seen = late = 0; return; } seen++; if (ms > 19.5) late++; if (seen >= 60) { bad = late > 3 ? bad + 1 : 0; if (bad > 1 && level < STEPS.length - 1) { bad = 0; api.set(level + 1); api.render(); /* resizing blanks the picture */ } seen = late = 0; } },
    render() {
      tick++; lamps.forEach((o, i) => { o.shadow.autoUpdate = false; if (((tick + i) % 2 && o.intensity) || tick < 3) o.shadow.needsUpdate = true; }); // each lamp's shadows are redrawn every other frame
      R3.setRenderTarget(main); R3.render(scene, cam); R3.setRenderTarget(null);
      if (u.useAo.value) {
        u.px.value.set(1 / w, 1 / h); pass(aoPass, aoA);
        u.src.value = aoA.texture; u.dir.value.set(2 / w, 0); pass(aoBlur, aoB); u.src.value = aoB.texture; u.dir.value.set(0, 2 / h); pass(aoBlur, aoA);
      }
      if (u.useBloom.value) {
        u.px.value.set(1.5 / w, 1.5 / h); pass(bright, glow[0].a);
        glow.forEach((g, i) => { u.src.value = i ? glow[i - 1].a.texture : g.a.texture; u.dir.value.set(1 / g.a.width, 0); pass(blur, g.b); u.src.value = g.b.texture; u.dir.value.set(0, 1 / g.a.height); pass(blur, g.a); });
      }
      { const now = performance.now(), dt = Math.min((now - then) / 1000, 0.1); then = now; u.rate.value.set(fresh ? 1 : 1 - Math.exp(-dt / 0.8), dark ? 0 : 1 - Math.exp(-dt / 10)); fresh = false; // the slow memory waits while focus mode has the lights down
        u.eye.value = seenBy[0].texture; pass(meter, seenBy[1]); seenBy.reverse(); u.eye.value = seenBy[0].texture; }
      pass(finish, null);
    },
  };
  // Build every shader and upload every texture now, so nothing stalls the first rally.
  api.warm = () => { const hid = []; scene.traverse(o => { if (!o.visible) { hid.push(o); o.visible = true; } }); R3.compile(scene, cam); api.render(); hid.forEach(o => { o.visible = false; }); };
  R3.domElement.view = api; api.resize(); return api;
}
return {
  start(renderer) { R3 = renderer; quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); quad.frustumCulled = false; stage = new THREE.Scene(); stage.add(quad); eye = new THREE.Camera(); },
  ROOM, NOISE, bake, surface, metric, join, soften, camera,
};
})();
