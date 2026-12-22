import * as THREE from './three.module.js';
// Track, ground and vehicle physics. No rendering here, so it also runs in plain Node.
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
const hash2 = (x, y) => { let n = Math.imul(x, 374761393) + Math.imul(y, 668265263); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
const noise2 = (x, y) => { const X = Math.floor(x), Y = Math.floor(y), f = t => t * t * (3 - 2 * t), a = f(x - X), b = f(y - Y);
  return mix(mix(hash2(X, Y), hash2(X + 1, Y), a), mix(hash2(X, Y + 1), hash2(X + 1, Y + 1), a), b); };
const makeRng = seed => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

const ROAD_HALF = 2.75;
const Track = (() => {
  const raw = [], M = 6000;
  for (let i = 0; i < M; i++) {
    const a = i / M * Math.PI * 2;
    const r = 232 + 52 * Math.sin(2 * a + .4) + 36 * Math.sin(3 * a + 1.1) + 18 * Math.sin(5 * a + 1.9) + 5 * Math.sin(9 * a + .3);
    raw.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  const cum = [0];
  for (let i = 1; i <= M; i++) cum.push(cum[i - 1] + Math.hypot(raw[i % M][0] - raw[i - 1][0], raw[i % M][1] - raw[i - 1][1]));
  const len = cum[M], n = Math.round(len), ds = len / n;
  const x = new Float64Array(n), z = new Float64Array(n), y = new Float64Array(n), tx = new Float64Array(n), tz = new Float64Array(n), k = new Float64Array(n);
  let j = 0;
  for (let i = 0; i < n; i++) {
    const s = i * ds; while (cum[j + 1] < s) j++;
    const f = (s - cum[j]) / (cum[j + 1] - cum[j]), p = raw[j], q = raw[(j + 1) % M];
    x[i] = mix(p[0], q[0], f); z[i] = mix(p[1], q[1], f);
    const u = s / len * Math.PI * 2;
    y[i] = 6 * Math.sin(u + .5) + 3.4 * Math.sin(3 * u + 2) + 1.5 * Math.sin(7 * u) + .55 * Math.sin(19 * u + 1) + .16 * Math.sin(43 * u);
  }
  for (let i = 0; i < n; i++) { const a = (i + n - 1) % n, b = (i + 1) % n, dx = x[b] - x[a], dz = z[b] - z[a], l = Math.hypot(dx, dz); tx[i] = dx / l; tz[i] = dz / l; }
  // curvature > 0 = left turn (heading psi, forward = (-sin psi, -cos psi))
  for (let i = 0; i < n; i++) { const a = (i + n - 3) % n, b = (i + 3) % n; let d = Math.atan2(-tx[b], -tz[b]) - Math.atan2(-tx[a], -tz[a]); d = Math.atan2(Math.sin(d), Math.cos(d)); k[i] = d / (6 * ds); }
  // coarse grid for nearest-point queries anywhere
  const G = 10, R0 = 420, gn = Math.ceil(2 * R0 / G), grid = new Int32Array(gn * gn);
  for (let a = 0; a < gn; a++) for (let b = 0; b < gn; b++) {
    const px = -R0 + (a + .5) * G, pz = -R0 + (b + .5) * G; let best = 1e18, bi = 0;
    for (let i = 0; i < n; i += 6) { const d = (x[i] - px) ** 2 + (z[i] - pz) ** 2; if (d < best) { best = d; bi = i; } }
    grid[a * gn + b] = bi;
  }
  // nearest road point: index, fraction, signed lateral offset (right is positive)
  const out = { i: 0, f: 0, lat: 0, y: 0, s: 0 };
  function near(px, pz, hint = -1) {
    let i = hint;
    if (i < 0) i = grid[clamp(Math.floor((px + R0) / G), 0, gn - 1) * gn + clamp(Math.floor((pz + R0) / G), 0, gn - 1)];
    const D = m => { m = (m % n + n) % n; return (x[m] - px) ** 2 + (z[m] - pz) ** 2; };
    let c = D(i);
    for (const st of [8, 3, 1]) for (let g = 0; g < 60; g++) { const a = D(i + st), b = D(i - st); if (a < c && a <= b) { i += st; c = a; } else if (b < c) { i -= st; c = b; } else break; }
    i = (i % n + n) % n;
    let f = ((px - x[i]) * tx[i] + (pz - z[i]) * tz[i]) / ds;
    if (f < 0) { i = (i + n - 1) % n; f += 1; }
    f = clamp(f); const q = (i + 1) % n, cx = mix(x[i], x[q], f), cz = mix(z[i], z[q], f);
    out.i = i; out.f = f; out.lat = (px - cx) * -tz[i] + (pz - cz) * tx[i]; out.y = mix(y[i], y[q], f); out.s = (i + f) * ds;
    return out;
  }
  return { n, ds, len, x, y, z, tx, tz, k, near };
})();

const natural = (x, z) => 9 * (noise2(x / 95 + 7, z / 95 + 3) - .5) + 5 * (noise2(x / 38, z / 38 + 11) - .5) + 1.1 * (noise2(x / 9, z / 9) - .5);
// height of road + verge at lateral offset d; bumps are what the tyres feel
function profile(d, s) {
  const a = Math.abs(d);
  let h = -.018 * Math.min(a, ROAD_HALF);
  h += .03 * (noise2(s / 5.5, d / 2.2 + 40) - .5) + .012 * (noise2(s / 1.3, d / .8 + 9) - .5);
  if (a > ROAD_HALF) h += -.38 * sstep(ROAD_HALF, 4.3, a) + .55 * sstep(4.4, 7.5, a) + .10 * (noise2(s / 1.1, d / 1.1) - .5) * sstep(ROAD_HALF, 3.6, a);
  return h;
}
function groundHeight(x, z, hint) {
  const q = Track.near(x, z, hint), a = Math.abs(q.lat), w = sstep(6, 42, a);
  const near = q.y + profile(q.lat, q.s);
  return w <= 0 ? near : mix(near, near * .55 + natural(x, z), w);
}
const surfaceMu = lat => { const a = Math.abs(lat); return a < ROAD_HALF - .15 ? .86 : a < 3.7 ? .60 : .48; };

const CAR = { m: 1180, a: 1.18, b: 1.34, Iz: 1500, Iy: 1450, Ix: 430, h: .48, hw: .76, wheelR: .32, k: 44000, c: 3000,
  gears: [3.2, 2.15, 1.55, 1.18, .94], final: 4.3 };
CAR.sag = CAR.m * 9.81 / 4 / CAR.k;

class Car {
  constructor() { this.trees = null; this.reset(0); }
  reset(i = 0) {
    const T = Track; i = (i % T.n + T.n) % T.n;
    Object.assign(this, { x: T.x[i], z: T.z[i], psi: Math.atan2(-T.tx[i], -T.tz[i]), vx: 0, vy: 0, r: 0, Y: T.y[i], vY: 0, pitch: 0, roll: 0, vp: 0, vr: 0,
      steer: 0, thr: 0, brk: 0, hb: 0, gear: 1, rpm: 1100, shiftT: 0, idx: i, lat: 0, s: i * T.ds, ax: 0, ay: 0, dist: 0, hit: 0, spin: 0, slip: 0,
      comp: [CAR.sag, CAR.sag, CAR.sag, CAR.sag], load: [1, 1, 1, 1], rot: [0, 0, 0, 0], travel: 0, lapT: 0, lastLap: 0, air: 0 });
  }
  // u: {steer -1..1 (left +), thr 0..1, brk 0..1, hb 0..1}
  step(dt, u) {
    const C = CAR, sp = Math.hypot(this.vx, this.vy);
    this.thr += clamp(u.thr - this.thr, -dt * 7, dt * 4.5); this.brk += clamp(u.brk - this.brk, -dt * 9, dt * 6); this.hb = u.hb;
    const beta = sp > 4 ? Math.atan2(this.vy, Math.max(this.vx, 1)) : 0;
    const maxS = .50 / (1 + Math.max(0, this.vx) / 26);
    const want = clamp(u.steer * maxS + (u.raw ? 0 : .55 * beta), -.52, .52);
    this.steer += clamp(want - this.steer, -dt * 1.9, dt * 1.9);
    const fx = -Math.sin(this.psi), fz = -Math.cos(this.psi), rx = -fz, rz = fx; // forward, right

    // suspension: four corners, body heave / pitch / roll
    const X = [C.a, C.a, -C.b, -C.b], L = [C.hw, -C.hw, C.hw, -C.hw]; // + = left
    const N = [0, 0, 0, 0], gh = [0, 0, 0, 0]; let Fz = 0, Tp = 0, Tr = 0;
    for (let i = 0; i < 4; i++) {
      const wx = this.x + fx * X[i] - rx * L[i], wz = this.z + fz * X[i] - rz * L[i];
      gh[i] = groundHeight(wx, wz, this.idx);
      const c = clamp(C.sag + gh[i] - (this.Y + X[i] * this.pitch + L[i] * this.roll), -.09, .20), cd = (c - this.comp[i]) / dt; this.comp[i] = c;
      let F = c <= -.085 ? 0 : Math.max(0, C.k * c + C.c * clamp(cd, -3, 3)); if (c > .14) F += 260000 * (c - .14);
      N[i] = F; Fz += F; Tp += F * X[i]; Tr += F * L[i]; this.load[i] = F / (C.m * 9.81 / 4);
    }
    this.vY += (Fz / C.m - 9.81) * dt; this.Y += this.vY * dt;
    this.vp += (Tp + C.m * this.ax * C.h * .8) / C.Iy * dt; this.vr += (Tr + C.m * this.ay * C.h * .8) / C.Ix * dt;
    this.pitch = clamp(this.pitch + this.vp * dt, -.35, .35); this.roll = clamp(this.roll + this.vr * dt, -.35, .35);
    this.air = Fz < 500 ? this.air + dt : 0;

    // engine and gearbox
    const wheelW = Math.max(0, this.vx) / C.wheelR * (1 + this.spin * .5), ratio = C.gears[this.gear - 1] * C.final;
    const rpmT = clamp(wheelW * ratio * 9.549, 1100, 7600); this.rpm += (Math.max(rpmT, 1100 + this.thr * (this.vx < 6 ? 3200 : 0)) - this.rpm) * Math.min(1, dt * 14);
    this.shiftT = Math.max(0, this.shiftT - dt);
    if (this.shiftT <= 0) { if (rpmT > 6900 && this.gear < 5) { this.gear++; this.shiftT = .16; } else if (rpmT < 3600 && this.gear > 1) { this.gear--; this.shiftT = .12; } }
    const q = this.rpm / 1000, torque = 345 * clamp(1 - ((q - 4.9) / 5.4) ** 2, .3, 1) * (rpmT >= 7500 ? 0 : 1);
    const reverse = u.brk > .1 && this.vx < 1.2 && u.thr < .05;
    let drive = this.shiftT > .04 ? 0 : this.thr * torque * ratio * .86 / C.wheelR; if (reverse) drive = this.vx > -6 ? -4200 * u.brk : 0;
    const eb = this.thr < .05 && this.vx > 3 ? 700 : 0, brake = reverse ? 0 : this.brk * C.m * 9.3;

    // tyres: one friction circle per axle
    const muAx = i => .5 * (surfaceMu(this.lat + (L[i] > 0 ? -C.hw : C.hw)) + surfaceMu(this.lat + (L[i] > 0 ? C.hw : -C.hw)));
    const Nf = N[0] + N[1], Nr = N[2] + N[3], mf = muAx(0), mr = muAx(2), sgn = Math.sign(this.vx) * Math.min(1, Math.abs(this.vx) / .6);
    const vd = Math.max(Math.abs(this.vx), 3.2), dir = this.vx < -.5 ? -1 : 1;
    const af = dir * this.steer - Math.atan2(this.vy + C.a * this.r, vd), ar = -Math.atan2(this.vy - C.b * this.r, vd);
    const curve = a => Math.sin(1.45 * Math.atan(9.5 * a));
    let Fxf = drive * .45 - (brake * .70 + eb * .5) * sgn, Fxr = drive * .55 - (brake * .30 + eb * .5) * sgn;
    const lim = (F, cap) => Math.abs(F) > cap ? [Math.sign(F) * cap * .93, .42, Math.abs(F) / Math.max(cap, 1) - 1] : [F, Math.sqrt(Math.max(.05, 1 - (F / Math.max(cap, 1)) ** 2)), 0];
    const A = lim(Fxf, mf * Nf), B = lim(Fxr, mr * Nr); Fxf = A[0]; Fxr = B[0];
    let Fyf = mf * Nf * curve(af) * A[1], Fyr = 1.07 * mr * Nr * curve(ar) * B[1];
    if (this.hb > .3) { Fxr = -mr * Nr * .72 * sgn; Fyr *= .38; }
    this.spin = clamp(drive > 0 ? Math.max(A[2], B[2]) : 0, 0, 1.5); this.slip = Math.abs(ar) + Math.abs(this.vy) * .02;
    const slope = ((gh[0] + gh[1]) - (gh[2] + gh[3])) / 2 / (C.a + C.b), bank = ((gh[0] + gh[2]) - (gh[1] + gh[3])) / 2 / (2 * C.hw);
    const roll = (Math.abs(this.lat) > ROAD_HALF + .3 ? 900 : 190) * sgn, drag = .46 * this.vx * Math.abs(this.vx) + roll;
    const cs = Math.cos(this.steer), sn = Math.sin(this.steer);
    const ax = (Fxf * cs - Fyf * sn + Fxr - drag) / C.m - 9.81 * slope, ay = (Fyf * cs + Fxf * sn + Fyr) / C.m - 9.81 * bank;
    this.ax = ax; this.ay = ay;
    this.vx += (ax + this.vy * this.r) * dt; this.vy += (ay - this.vx * this.r) * dt;
    this.r += (C.a * (Fyf * cs + Fxf * sn) - C.b * Fyr) / C.Iz * dt;
    const slow = 1 - sstep(1.0, 4.5, Math.abs(this.vx)); // settle to a rolling car at walking speed
    if (slow > 0) { const rk = this.vx * Math.tan(this.steer) / (C.a + C.b), g = Math.min(1, dt * 12 * slow); this.r += (rk - this.r) * g; this.vy += (rk * C.b - this.vy) * g; if (u.thr < .02 && !reverse && Math.abs(this.vx) < .3) this.vx *= 1 - Math.min(1, dt * 6); }
    this.psi += this.r * dt;
    const wxv = fx * this.vx - rx * this.vy, wzv = fz * this.vx - rz * this.vy;
    this.x += wxv * dt; this.z += wzv * dt;

    // trees are solid
    this.hit = Math.max(0, this.hit - dt * 2.5);
    if (this.trees) { const T = this.trees.near(this.x, this.z); for (const t of T) { const dx = this.x - t[0], dz = this.z - t[1], d = Math.hypot(dx, dz), R = 1.0 + t[2]; if (d < R && d > 1e-4) {
      const nx = dx / d, nz = dz / d; this.x += nx * (R - d); this.z += nz * (R - d);
      let gx = fx * this.vx - rx * this.vy, gz = fz * this.vx - rz * this.vy; const vn = gx * nx + gz * nz;
      if (vn < 0) { gx -= 1.25 * vn * nx; gz -= 1.25 * vn * nz; this.vx = (gx * fx + gz * fz) * .8; this.vy = -(gx * rx + gz * rz) * .8; this.r += clamp((nx * rx + nz * rz) * vn * .12, -1.5, 1.5); this.hit = Math.min(1, -vn / 9); } } } }
    const old = this.s, p = Track.near(this.x, this.z, this.idx); this.idx = p.i; this.lat = p.lat; this.s = p.s;
    this.lapT += dt; if (old > Track.len * .9 && this.s < Track.len * .1 && this.dist > Track.len * .8) { this.lastLap = this.lapT; this.lapT = 0; this.dist = 0; }
    this.dist += this.vx * dt; this.travel += this.vx * dt;
    for (let i = 0; i < 4; i++) this.rot[i] += (i > 1 && this.hb > .3 ? 0 : this.vx * (1 + this.spin * .5) / C.wheelR) * dt;
  }
}

// demo driver: looks ahead along the centre line, brakes for bends
function autopilot(car) {
  const T = Track, v = Math.max(car.vx, 0), La = 6 + .52 * v, at = d => (car.idx + Math.round(d / T.ds)) % T.n;
  const j = at(La), inside = clamp(T.k[at(La + 4)] * 28, -.9, .9); // cut the bend a little (left turn → left)
  const tx = T.x[j] + T.tz[j] * inside, tz = T.z[j] - T.tx[j] * inside;
  const beta = v > 4 ? Math.atan2(car.vy, v) : 0, big = Math.sign(beta) * Math.max(0, Math.abs(beta) - .13);
  let e = Math.atan2(-(tx - car.x), -(tz - car.z)) - car.psi - beta; e = Math.atan2(Math.sin(e), Math.cos(e));
  const delta = Math.atan(2 * 2.52 * Math.sin(e) / La);
  let vt = 32; for (let d = 2; d < 95; d += 3) { const k = Math.abs(T.k[at(d)]); vt = Math.min(vt, Math.sqrt(4.9 / Math.max(k, .002) + 2 * 3.9 * Math.max(0, d - 4))); }
  const dv = vt - v;
  return { steer: clamp((delta + 1.6 * big) / (.50 / (1 + v / 26)), -1, 1), raw: true, thr: dv > 0 ? clamp(.22 + dv * .16) * (1 - .85 * clamp(Math.abs(beta) * 5)) * (1 - .75 * clamp(Math.abs(delta) * 4)) : 0, brk: dv < -1 ? clamp((-dv - 1) * .22) : 0, hb: 0 };
}
// Compact assets: 16-bit positions, delta coding, gzip.
const ASSETS = await (async () => {
  const base = new URL('assets/', document.baseURI).href, SIZES = {"asphalt.webp": 679270, "asphalt_n.webp": 740950, "bark.webp": 287898, "boulder.webp": 345870, "cabin.gz": 4193109, "cabin.json": 1854, "driver.gz": 5105415, "driver.json": 1313, "driver_c.webp": 227764, "driver_n.webp": 186446, "fern.webp": 180258, "fir.webp": 485476, "forest.webp": 1026174, "forest_n.webp": 1176270, "glove_c.webp": 96070, "glove_n.webp": 90352, "grass.webp": 381504, "grass2.webp": 123204, "gravel.webp": 1013528, "gravel_n.webp": 1462406, "log.webp": 319138, "mud.webp": 791648, "mud_n.webp": 1213012, "plants.gz": 3284000, "plants.json": 31898, "road.webp": 476866, "road_n.webp": 920808, "shrub2.webp": 262900, "shrub3.webp": 308270, "shrub4.webp": 224664, "stump.webp": 326744}, total = Object.values(SIZES).reduce((a, b) => a + b, 0); let got = 0;
  const get = async u => { const r = await fetch(base + u); if (!r.ok) throw new Error(u + ' ' + r.status); const rd = r.body.getReader(), list = []; for (;;) { const { done, value } = await rd.read(); if (done) break; list.push(value); got += value.length; window.__progress?.(Math.min(1, got / total)); } return new Blob(list); };
  const geo = async n => { const [j, z] = await Promise.all([get(n + '.json').then(b => b.text()).then(JSON.parse), get(n + '.gz')]); const d = new Uint8Array(await new Response(z.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); let at = 0;
    for (const p of j.parts) { const ix = new Uint32Array(p.ni), N = p.ni; let hi = 0, prev = 0; for (let i = 0; i < N; i++) { const c = d[at + i] | d[at + N + i] << 8 | d[at + 2 * N + i] << 16; if (p.h) { ix[i] = hi - c; if (c === 0) hi++; } else ix[i] = prev += c & 1 ? -((c + 1) >> 1) : c >> 1; } at += 3 * N; p.ix = new THREE.BufferAttribute(ix, 1); p.at = {};
      for (const e of p.a) { const fl = e.t === 'f' || e.t === 'q', two = fl || e.t === 'u2', V = p.nv, n = e.n, o = new (fl ? Float32Array : e.t === 'u2' ? Uint16Array : e.t === 'i1' ? Int8Array : Uint8Array)(V * n);
        for (let c = 0; c < n; c++) { let v = 0; for (let i = 0; i < V; i++) { const z = two ? d[at + i] | d[at + V + i] << 8 : d[at + i]; v = v + (z & 1 ? -((z + 1) >> 1) : z >> 1) & (two ? 65535 : 255); if (fl) { const x = v / 65535; o[i * n + c] = e.lo[c] + (e.t === 'q' ? x * x : x) * e.r[c]; } else o[i * n + c] = v; } at += V * (two ? 2 : 1); }
        p.at[e.k] = new THREE.BufferAttribute(o, n, !fl); } delete p.a; }
    return j; };
  const [cj, pj, dj] = await Promise.all(['cabin', 'plants', 'driver'].map(geo));
  const mk = p => { const o = {}; for (const e of p) { const g = new THREE.BufferGeometry(); for (const k in e.at) g.setAttribute(k, e.at[k]); g.setIndex(e.ix); o[e.name] = Object.assign(e, { g }); } return o; };
  const tex = {}, colour = ['fir', 'bark', 'fern', 'shrub2', 'shrub4', 'shrub3', 'grass', 'stump', 'log', 'boulder', 'asphalt', 'road', 'forest', 'mud', 'gravel', 'driver_c', 'glove_c'], data = ['driver_n', 'glove_n', 'asphalt_n', 'road_n', 'forest_n', 'mud_n', 'gravel_n'];
  await Promise.all([...colour, ...data].map(async n => { const b = await createImageBitmap(await get(n + '.webp'), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); const t = new THREE.Texture(b); t.flipY = false; t.premultiplyAlpha = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 8; if (colour.includes(n)) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; tex[n] = t; }));
  const man = {}; for (const e of dj.parts) for (const s of e.sides ? ['R', 'L'] : ['']) { const g = new THREE.BufferGeometry(); g.setAttribute('position', e.at.position); g.setAttribute('uv', e.at.uv); g.setAttribute('aW', e.at.aW); g.setAttribute('aN', e.at['aN' + s]); g.setAttribute('aE', e.at['aE' + s]); g.setIndex(e.ix); man[e.name + s] = g; }
  return { plant: mk(pj.parts), man, cabin: mk(cj.parts), arm: dj.arm, tex };
})();
// Forest road: everything outside the car. Overcast light: the sky is the only lamp, so all shading is "how much sky does this point see".
const G_NOISE = `
float h12(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
vec2 h22(vec2 p){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract((q.xx+q.yz)*q.zy);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h12(i),h12(i+vec2(1,0)),f.x),mix(h12(i+vec2(0,1)),h12(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*vn(p);p=p*2.07+17.3;a*=.5;}return s;}`;
const G_AIR = `
uniform vec3 uCam;uniform float uT,uCut;
const vec3 MIST=vec3(.57,.615,.625);
vec3 skyCol(vec3 d){float h=clamp(d.y,0.,1.);return mix(vec3(.89,.92,.94),vec3(.74,.78,.82),smoothstep(0.,.8,h))*1.12;}
vec3 airFog(vec3 c,vec3 p){float r=length(p-uCam);float low=exp(-max(p.y,0.)*.012);float f=1.-exp(-pow(r/330.,1.35)*low);return mix(c,MIST,f);}`;
const airU = { uCut: { value: .02 }, uCam: { value: new THREE.Vector3() }, uT: { value: 0 }, uCar: { value: new THREE.Vector4() } }; // uCar: x, z, heading, shadow on
// aI: direction to the open road (x,z), depth inside the stand 0..1, random
const G_LEAF = `
float canopy(float h,vec3 n,vec4 I){float up=smoothstep(0.,14.,h),s=.5+.5*dot(n.xz,I.xy);return mix(1.,mix(.10,1.,up*up),I.z)*mix(mix(.42,1.,up),1.,s*s);}
vec3 leafLight(vec3 a,vec3 n,vec3 v,float ao,float oc){float up=.5+.5*n.y;vec3 L=mix(vec3(.085,.095,.06),vec3(1.10,1.13,1.04),up*up)*ao*oc;L+=vec3(.20,.24,.12)*(1.-abs(dot(n,v)))*ao*oc;vec3 r=reflect(-v,n);float F=.030+.30*pow(1.-abs(dot(n,v)),4.);return a*L*1.45+skyCol(vec3(r.x,abs(r.y),r.z))*F*ao*ao*oc*smoothstep(-.2,.7,r.y)*.38;}`;

const FOLIAGE_BLEND = { transparent: false, alphaToCoverage: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };
function plantMat(tex, o = {}) {
  return new THREE.ShaderMaterial({ side: o.solid ? THREE.FrontSide : THREE.DoubleSide, ...(o.solid || o.bark || o.bake ? {} : FOLIAGE_BLEND), defines: { ...(o.bake ? { BAKE: 1 } : {}), ...(o.bark ? { BARK: 1 } : {}), ...(o.solid ? { SOLID: 1 } : {}) }, uniforms: { ...airU, map: { value: tex }, uWind: { value: o.wind ?? 0 }, uSat: { value: o.sat ?? 1 } }, vertexShader: `
    attribute vec4 aN,aI;uniform float uT,uWind;uniform vec3 uCam;varying vec2 vU;varying vec3 vN,vP,vC;varying float vA,vH;varying vec4 vI;
    void main(){vU=uv;vA=aN.w;
    #ifdef BAKE
     vC=vec3(1.);vI=vec4(0.,1.,0.,0.);vec4 w=modelMatrix*vec4(position,1.);vN=mat3(modelMatrix)*aN.xyz;vH=position.y;
    #else
     vC=instanceColor;vI=aI;vec4 w=instanceMatrix*vec4(position,1.);vN=mat3(instanceMatrix)*aN.xyz;vH=w.y-instanceMatrix[3].y;float s=uWind*max(vH,0.);w.x+=sin(uT*1.6+w.x*.35+w.z*.3+aI.w*6.)*s;w.z+=cos(uT*1.25+w.z*.5+aI.w*9.)*s*.7;
    #endif
     vP=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`, fragmentShader: G_NOISE + G_AIR + G_LEAF + `
    uniform sampler2D map;uniform float uSat;varying vec2 vU;varying vec3 vN,vP,vC;varying float vA,vH;varying vec4 vI;
    void main(){vec4 t=texture2D(map,vU);float a=1.;
    #if !defined(BARK) && !defined(SOLID)
     vec2 sz=vec2(textureSize(map,0));vec2 dx=dFdx(vU*sz),dy=dFdy(vU*sz);float lod=max(0.,.5*log2(max(dot(dx,dx),dot(dy,dy))));a=t.a*(1.+lod*.30);
     #ifdef BAKE
      if(a<.45)discard;
     #else
      a=(a-.46)/max(fwidth(a),1e-3)+.5;if(a<uCut)discard;a=min(a,1.);
     #endif
    #endif
     vec3 v=normalize(uCam-vP),n=normalize(vN);
    #ifdef BAKE
     v=vec3(0.,.1,1.);v=normalize(v);
    #endif
     if(dot(n,v)<0.&&n.y<.25)n=normalize(n+v*(.6-dot(n,v)));
     vec3 c=t.rgb;
    #ifdef BARK
     float ms=smoothstep(.48,.75,vn(vU*vec2(3.,2.))*.7+.5*vn(vU*19.)-vH*.035);c=mix(c*.62,vec3(.045,.062,.020),ms*.75);
    #elif defined(SOLID)
     float ms=smoothstep(.35,.75,n.y*.6+vn(vP.xz*7.+vP.y*3.)*.55);c=mix(c*.55,vec3(.040,.062,.014)*(.6+.8*vn(vP.xz*60.)),ms*.8);
    #else
     c=mix(vec3(dot(c,vec3(.25,.65,.10))),c,uSat);
    #endif
     c*=vC;
    #ifdef BAKE
     vec3 o=leafLight(c,n,v,vA,1.);
    #else
     vec3 o=airFog(leafLight(c,n,v,vA,canopy(vH,n,vI)),vP);
    #endif
     gl_FragColor=vec4(o,a);}` });
}

// pictures of each plant from eight sides, taken here at start-up, for everything far away
const IMV = 8;
function bakeViews(renderer, parts, w, h, cw = 256, ch = 512) {
  const rt = new THREE.WebGLRenderTarget(cw * IMV, ch, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, type: THREE.HalfFloatType, samples: 4 }), s = new THREE.Scene(), grp = new THREE.Group(); s.add(grp); for (const [g, m] of parts) { const q = new THREE.Mesh(g, m); q.frustumCulled = false; grp.add(q); }
  const c = new THREE.OrthographicCamera(-w / 2, w / 2, h, -.15, .1, 80), old = new THREE.Color(); c.position.set(0, 0, 40); c.updateMatrixWorld(); renderer.getClearColor(old); renderer.setClearColor(new THREE.Color(0, 0, 0), 0); renderer.setRenderTarget(rt); renderer.clear(); for (let i = 0; i < IMV; i++) { grp.rotation.y = -i / IMV * 2 * Math.PI; rt.viewport.set(i * cw, 0, cw, ch); rt.scissor.set(i * cw, 0, cw, ch); rt.scissorTest = true; renderer.setRenderTarget(rt); renderer.render(s, c); } renderer.setRenderTarget(null); renderer.setClearColor(old, 1); return rt.texture;
}
function viewMat(tex) { return new THREE.ShaderMaterial({ ...FOLIAGE_BLEND, side: THREE.DoubleSide, uniforms: { ...airU, map: { value: tex } }, vertexShader: `
    attribute vec4 aI;uniform vec3 uCam;varying vec2 vU;varying vec3 vP,vC,vN;varying float vH,vF;varying vec4 vI;
    void main(){vec3 o=instanceMatrix[3].xyz;float sx=length(instanceMatrix[0].xyz),sy=length(instanceMatrix[1].xyz);vec2 d=normalize(uCam.xz-o.xz+1e-4);float yaw=atan(instanceMatrix[0].z,instanceMatrix[0].x);float a=(atan(d.x,d.y)+yaw)/6.2831853*${IMV}.;float k=floor(a+.5);vF=mod(k,${IMV}.);
     vec3 r=vec3(d.y,0.,-d.x);vec3 w=o+r*position.x*sx+vec3(0.,position.y*sy,0.);vU=uv;vP=w;vC=instanceColor;vH=position.y*sy;vI=aI;vN=normalize(r*position.x*.35+vec3(d.x,0.,d.y));gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}`, fragmentShader: G_AIR + G_LEAF + `
    uniform sampler2D map;varying vec2 vU;varying vec3 vP,vC,vN;varying float vH,vF;varying vec4 vI;void main(){vec2 u=vec2((clamp(vU.x,.004,.996)+vF)/${IMV}.,vU.y);vec4 t=texture2D(map,u);vec2 dx=dFdx(vU*vec2(256.,512.)),dy=dFdy(vU*vec2(256.,512.));float lod=max(0.,.5*log2(max(dot(dx,dx),dot(dy,dy))));float a=t.a*(1.+lod*.22);a=(a-.42)/max(fwidth(a),1e-3)+.5;if(a<uCut)discard;
     gl_FragColor=vec4(airFog(t.rgb/max(t.a,.25)*vC*canopy(vH,vN,vI),vP),min(a,1.));}` }); }

// tall grass: bent blades, green at the foot and straw at the tip
function bladeGeo(seed, n, h, spread) { const R = makeRng(seed), p = [], nn = [], uv = [], ix = []; for (let i = 0; i < n; i++) { const a = R() * 6.283, r = Math.sqrt(R()) * spread, x = Math.cos(a) * r, z = Math.sin(a) * r, b = R() * 6.283, L = h * (.45 + .65 * R()), bend = L * (.25 + .75 * R()), w = .0032 + .0040 * R(), dx = Math.cos(b), dz = Math.sin(b), t = R(), o = p.length / 3; for (let k = 0; k < 4; k++) { const f = k / 3, W = w * (1 - f * .85), px = x + dx * bend * f * f, py = L * (f - .28 * f * f * (bend / L)), pz = z + dz * bend * f * f; for (const s of [-1, 1]) { p.push(px - dz * W * s, py, pz + dx * W * s); nn.push(Math.round(-dx * f * 50 + s * -dz * 35), 100, Math.round(-dz * f * 50 + s * dx * 35), Math.round(127 * (.16 + .84 * f))); uv.push(t, f); } if (k < 3) { const q = o + k * 2; ix.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); } } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('aN', new THREE.BufferAttribute(new Int8Array(nn), 4, true)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); return g; }
const bladeMat = () => new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: airU, vertexShader: `attribute vec4 aN,aI;uniform float uT;varying vec3 vN,vP,vC;varying float vA;varying vec2 vU;varying vec4 vI;void main(){vec4 w=instanceMatrix*vec4(position,1.);float h=position.y;w.xz+=vec2(sin(uT*2.1+w.x*.7+w.z*.4),cos(uT*1.7+w.z*.8))*h*h*.10;vP=w.xyz;vN=mat3(instanceMatrix)*aN.xyz;vA=aN.w;vU=uv;vC=instanceColor;vI=aI;gl_Position=projectionMatrix*viewMatrix*w;}`, fragmentShader: G_AIR + G_LEAF + `varying vec3 vN,vP,vC;varying float vA;varying vec2 vU;varying vec4 vI;void main(){vec3 n=normalize(vN),v=normalize(uCam-vP);float dry=vI.w;vec3 g=mix(vec3(.030,.052,.012),vec3(.085,.125,.030),vU.y),s=mix(vec3(.095,.074,.032),vec3(.335,.262,.128),vU.y);vec3 c=mix(g,s,smoothstep(.25,.75,dry*.75+vU.x*.55-.12+.15*vU.y))*(.65+.7*fract(vU.x*17.));gl_FragColor=vec4(airFog(leafLight(c*vC,n,v,vA,mix(1.,.35,vI.z)),vP),1.);}` });
// clumps cut from the grass photograph
function clumpGeo(seed) { const R = makeRng(seed), rc = [[.195, .75, .47, .895], [.59, .755, .80, .85], [.05, .87, .195, .968], [.235, .885, .485, .982], [.575, .865, .77, .985]], p = [], nn = [], uv = [], ix = []; for (let i = 0; i < 4; i++) { const [a, b, c, d] = rc[R() * 5 | 0], w = (c - a) * 2.3, h = (d - b) * 2.9, t = i / 4 * 3.1416 + R() * .5, x = Math.cos(t) * w / 2, z = Math.sin(t) * w / 2, ox = (R() - .5) * .22, oz = (R() - .5) * .22, l = (R() - .5) * .22, o = p.length / 3; p.push(ox - x, -.02, oz - z, ox + x, -.02, oz + z, ox + x - z * l, h, oz + z + x * l, ox - x - z * l, h, oz - z + x * l); for (let k = 0; k < 4; k++) nn.push(0, 110, 0, k < 2 ? 40 : 127); uv.push(a, d, c, d, c, b, a, b); ix.push(o, o + 1, o + 2, o, o + 2, o + 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('aN', new THREE.BufferAttribute(new Int8Array(nn), 4, true)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); return g; }

// one kind of tree or bush: near = full model, middle = light model, far = picture; sorted again every frame
class Stand {
  constructor(scene, kind, cap) { this.k = kind; this.items = []; this.sets = kind.lods.map((parts, i) => { const n = cap[i], aI = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage), mt = new THREE.InstancedBufferAttribute(new Float32Array(n * 16), 16).setUsage(THREE.DynamicDrawUsage), cl = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage); return { n, aI, mt, cl, ms: parts.map(([g, m]) => { const q = new THREE.BufferGeometry(); q.index = g.index; for (const a in g.attributes) q.setAttribute(a, g.attributes[a]); q.setAttribute('aI', aI); const x = new THREE.InstancedMesh(q, m, 0); x.instanceMatrix = mt; x.instanceColor = cl; x.frustumCulled = false; scene.add(x); return x; }) }; }); }
  update(cam, fx, fz, near, mid) { const c = this.sets.map(() => 0), far = 520 * 520, n2 = near * near, m2 = mid * mid; for (const t of this.items) { const dx = t.x - cam.x, dz = t.z - cam.z, d = dx * dx + dz * dz; if (d > far) continue; const f = dx * fx + dz * fz; if (f < -9 || (d > 400 && f * f < d * .30)) continue; const s = d < n2 ? 0 : d < m2 ? 1 : 2, S = this.sets[s]; if (c[s] >= S.n) continue; const i = c[s]++; S.mt.array.set(t.m, i * 16); S.cl.array.set(t.c, i * 3); S.aI.array.set(t.i, i * 4); }
    this.sets.forEach((S, i) => { for (const a of [S.mt, S.cl, S.aI]) { a.clearUpdateRanges(); a.addUpdateRange(0, c[i] * a.itemSize); a.needsUpdate = true; } for (const m of S.ms) { m.count = c[i]; m.visible = c[i] > 0; } }); }
}

function buildWorld(renderer) {
  const T = Track, scene = new THREE.Scene(), R = makeRng(5), V = new THREE.Vector3(), X = ASSETS.tex, PL = ASSETS.plant;
  const openAt = s => sstep(.44, .58, noise2(s / 70 + 3, 11));
  const pt = (i, d) => { i = (i % T.n + T.n) % T.n; return [T.x[i] - T.tz[i] * d, T.z[i] + T.tx[i] * d]; };

  // sky with misty hills behind the forest
  const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: airU, vertexShader: `varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.);}`, fragmentShader: G_NOISE + G_AIR + `varying vec3 d;
    void main(){vec3 n=normalize(d);vec3 c=skyCol(n);if(n.y>.01){vec2 q=n.xz/(n.y+.22);c*=.90+.20*fbm(q*1.3+uT*.008);}c=mix(MIST*1.42,c,smoothstep(-.02,.20,n.y));float a=atan(n.x,n.z);
     for(int k=0;k<3;k++){float f=float(k);float h=(.215-.055*f)*(.35+1.1*fbm(normalize(n.xz)*(2.+f*1.5)+vec2(f*9.+4.,f*3.+7.)));h+=.0045*vn(vec2(a*(260.+90.*f),f))+.004*vn(vec2(a*620.,f+4.));float m=smoothstep(h+.0025,h-.0025,n.y);vec3 hc=mix(vec3(.060,.088,.075),MIST*1.12,.70-.15*f+.10*smoothstep(h,h-.10,n.y)-.10*fbm(normalize(n.xz)*30.+vec2(n.y*60.,0.)));c=mix(c,hc,m*.92);}
     gl_FragColor=vec4(c,1.);}` })); sky.frustumCulled = false; sky.renderOrder = 5; scene.add(sky); sky.material.depthFunc = THREE.LessEqualDepth;

  const GROUND = `uniform sampler2D tA,tB,tC,nA,nB,nC;
    vec4 two(sampler2D t,vec2 p){vec4 a=texture2D(t,p),b=texture2D(t,p.yx*vec2(.37,-.37)+.31);return mix(a,b,.42);}`;
  const gU = { ...airU, tA: { value: X.forest }, tB: { value: X.mud }, tC: { value: X.gravel }, nA: { value: X.forest_n }, nB: { value: X.mud_n }, nC: { value: X.gravel_n } };
  { const N = 300, S = 780, g = new THREE.PlaneGeometry(S, S, N, N); g.rotateX(-Math.PI / 2); const p = g.attributes.position, lat = new Float32Array(p.count), opn = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), q = T.near(x, z), a = Math.abs(q.lat); lat[i] = a; opn[i] = openAt(q.s + (q.lat > 0 ? 0 : 900 * T.ds)); p.setY(i, groundHeight(x, z) - (a < 11 ? .9 * (1 - sstep(6.5, 11, a)) : 0)); }
    g.computeVertexNormals(); g.setAttribute('aL', new THREE.BufferAttribute(lat, 1)); g.setAttribute('aO', new THREE.BufferAttribute(opn, 1));
    scene.add(new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: gU, vertexShader: `attribute float aL,aO;varying vec3 vP,vN;varying float vL,vO;void main(){vL=aL;vO=aO;vP=position;vN=normal;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`, fragmentShader: G_NOISE + G_AIR + GROUND + `varying vec3 vP,vN;varying float vL,vO;
      void main(){vec2 p=vP.xz;vec4 a=two(tA,p*.42),b=two(tB,p*.36);float m=smoothstep(.38,.62,fbm(p*.16)+.25*(a.a-b.a));vec3 c=mix(a.rgb*.62,b.rgb*.60,m);float gr=smoothstep(.40,.66,fbm(p*.23+9.)+.20*(b.a-.5));c=mix(c,vec3(.040,.060,.015)*(.5+1.1*vn(p*31.)),gr*.75);vec3 gd=mix(vec3(.075,.095,.022),vec3(.21,.165,.065),smoothstep(.35,.65,fbm(p*.11+3.)+.12*vn(p*2.3)))*(.55+.9*vn(p*vec2(9.,13.)));c=mix(c,gd,vO*smoothstep(5.,10.,vL)*.9);c*=mix(.95,mix(.20,.95,vO),smoothstep(8.,24.,vL))*(.45+.55*normalize(vN).y);gl_FragColor=vec4(airFog(c,vP),1.);}` }))); }

  // road ribbon: scanned asphalt, water in its hollows, and the real picture of the surroundings mirrored in it
  const roadU = { ...gU, tR: { value: X.asphalt }, nR: { value: X.asphalt_n }, tD: { value: X.road }, nD: { value: X.road_n }, uSS: { value: null }, uVP: { value: new THREE.Matrix4() }, uFwd: { value: new THREE.Vector3() }, uSSR: { value: 0 } };
  { const cs = [-9.5, -7.5, -6.2, -5.2, -4.3, -3.5, -3.0, -2.6, -1.7, -.85, 0, .85, 1.7, 2.6, 3.0, 3.5, 4.3, 5.2, 6.2, 7.5, 9.5], C = cs.length;
    const mat = new THREE.ShaderMaterial({ uniforms: roadU, vertexShader: `attribute vec4 aR;attribute vec2 aF;varying vec3 vP,vN;varying vec4 vR;varying vec2 vF;void main(){vP=position;vN=normal;vR=aR;vF=aF;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`, fragmentShader: G_NOISE + G_AIR + GROUND + `
      uniform sampler2D tR,nR,tD,nD,uSS;uniform mat4 uVP;uniform vec3 uFwd;uniform float uSSR;uniform vec4 uCar;varying vec3 vP,vN;varying vec4 vR;varying vec2 vF;
      float carShade(vec3 p){vec2 d=p.xz-uCar.xy;float c=cos(uCar.z),s=sin(uCar.z);vec2 q=vec2(d.x*c-d.y*s,d.x*s+d.y*c);vec2 e=max(abs(q-vec2(0.,.05))-vec2(.62,1.45),0.);float body=.72*exp(-dot(e,e)*5.5);vec2 w=vec2(abs(q.x)-.78,abs(q.y-.08)-1.26);float tyre=.75*exp(-dot(w*vec2(5.2,3.2),w*vec2(5.2,3.2)));return 1.-uCar.w*max(body,tyre);}
      vec3 woods(vec3 r,float lat,float s){vec2 f=normalize(vF),rt=vec2(-f.y,f.x);vec2 h=r.xz;float hl=length(h)+1e-4;h/=hl;float side=dot(h,rt),fw=dot(h,f);float wall=min(max(8.5-lat*sign(side),1.)/max(abs(side),.05),130.);float el=r.y/hl;float j=vn(vec2((s+fw*wall)*.20,sign(side)*7.)),j2=vn(vec2((s+fw*wall)*.9,3.+sign(side)));float top=(9.+7.*j+3.*j2)/wall;float open=smoothstep(.80,1.15,el/top);vec3 w=mix(vec3(.018,.026,.014),vec3(.050,.068,.030),j2);w=mix(w,MIST,1.-exp(-pow(wall/330.,1.35)));return mix(w,skyCol(r),open);}
      vec3 mirrorScene(vec3 r,float lat,float s,float rough,float dist){vec3 fb=woods(r,lat,s);if(uSSR<.5)return fb;float j=h12(gl_FragCoord.xy+fract(uT)*61.);r=normalize(r+vec3(j-.5,(fract(j*7.31)-.5)*.35,fract(j*3.17)-.5)*rough*.22);float t=.35,pt_=0.;vec3 c=fb;float ok=0.;vec2 u;float dt=.55;
        for(int i=0;i<30;i++){pt_=t;t+=dt*(.75+.5*j);dt*=1.19;vec4 q=uVP*vec4(vP+r*t,1.);if(q.w<.1)break;u=q.xy/q.w*.5+.5;if(u.x<.002||u.x>.998||u.y<.002||u.y>.998)break;float z=textureLod(uSS,u,0.).a,pz=dot(vP+r*t-uCam,uFwd);
          if(z<pz&&pz-z<1.2+dt*1.6){float lo=pt_,hi=t;for(int k=0;k<4;k++){float m=(lo+hi)*.5;vec4 w=uVP*vec4(vP+r*m,1.);vec2 e=w.xy/w.w*.5+.5;if(textureLod(uSS,e,0.).a<dot(vP+r*m-uCam,uFwd))hi=m;else lo=m;u=e;}ok=1.;break;}
          if(t>260.){if(z>250.)ok=1.;break;}}
        if(ok>.5){vec2 e=smoothstep(vec2(0.),vec2(.10,.06),u)*smoothstep(vec2(1.),vec2(.90,.97),u);float l=clamp(log2(1.+rough*t*60./(dist+t)),0.,5.);c=mix(fb,textureLod(uSS,u,l).rgb,e.x*e.y);}return c;}
      vec3 tn(vec4 t,float k){vec2 q=(t.xy*2.-1.)*k;return vec3(q.x,q.y,sqrt(max(1.-dot(q,q),.05)));}
      void main(){float lat=vR.x,s=vR.y,a=abs(lat);vec2 q=vec2(lat,s);vec3 V=vP-uCam;float r=length(V);V/=r;float far=exp(-r*.022);
       vec2 qa=q/5.2,qd=q.yx/2.7;vec4 A=texture2D(tR,qa),A2=texture2D(tR,q.yx/17.+.37),D=texture2D(tD,qd),N1=texture2D(nR,qa),N2=texture2D(nD,qd);vec4 Gv=two(tC,q/1.55),Mu=two(tB,q/2.3),Gn=texture2D(nC,q/1.55);
       float big=fbm(q*vec2(.42,.13)+3.);float worn=smoothstep(.47,.66,fbm(q*vec2(.30,.075)+31.));
       float eN=(fbm(vec2(s*.42,sign(lat)*9.))-.45)*1.3+(Gv.a-.5)*.55;float road=1.-smoothstep(2.60,2.84,a+eN*.60);float grav=1.-smoothstep(3.1,4.0,a+eN);
       vec3 asp=mix(A.rgb*(.55+.9*A2.g/.35),D.rgb*1.05,worn*.75);float lum=dot(asp,vec3(.3,.6,.1));asp=mix(vec3(lum),asp,.35)*vec3(.99,1.,1.01);asp=asp*asp*3.2+asp*1.0+.070;float pc=step(.80,h12(floor(vec2(lat*.42+4.,s*.060))));asp*=mix(1.,.68,pc);
       float cr=(1.-smoothstep(0.,.020,abs(vn(q*vec2(1.2,.55)+vn(q*3.)*.5)-.5)))*step(.55,vn(q*.17+8.));asp*=1.-.65*cr*far;
       float track=exp(-pow((a-.80)/.36,2.));float sand=smoothstep(.49,.69,fbm(q*vec2(.55,.085)+20.)+.24*smoothstep(1.5,2.7,a)+.10*(Gv.a-.5));sand*=1.-.72*track*smoothstep(.30,.62,vn(vec2(lat*2.2+7.,s*.10)));{float w=lat-.30*sin(s*.031)-.22*(vn(vec2(s*.35,3.))-.5);float se=min(abs(w-.22),abs(w+1.75+.2*sin(s*.02)));asp*=1.-.62*far*(1.-smoothstep(.018,.040,se+.02*vn(q*9.)))*smoothstep(.35,.55,vn(vec2(s*.045,11.)));}vec3 mud=Mu.rgb*vec3(1.05,.95,.80);vec3 gr=mix(Gv.rgb*vec3(.86,.84,.78),mud,smoothstep(.40,.62,fbm(q*.8)))*.80;
       asp=mix(asp,gr*vec3(2.15,1.72,1.05)*1.25+vec3(.050,.037,.014),sand*.88);vec3 verge=mix(vec3(.040,.055,.016),vec3(.115,.085,.036),smoothstep(.35,.65,fbm(q*.6+5.)))*(.45+1.1*vn(q*19.));verge=mix(verge,mud*.55,smoothstep(.5,.7,fbm(q*1.7+2.)));verge*=mix(1.,.42,smoothstep(4.,9.,a));
       vec3 alb=mix(mix(verge,gr*vec3(1.55,1.35,.95),grav),asp,road);
       float leafA=0.;if(r<34.)for(int k=0;k<2;k++){vec2 z=q*(k==0?5.2:9.)+float(k)*5.3,id=floor(z),h=h22(id+float(k)*13.),h2=h22(id+70.);if(h.x>(.002+.30*smoothstep(1.9,3.0,a))*(.1+1.2*vn(q*.33+4.)))continue;float an=h.y*6.28;vec2 e=fract(z)-.5-(h2-.5)*.4;e=vec2(e.x*cos(an)-e.y*sin(an),e.x*sin(an)+e.y*cos(an))/vec2(.24,.11);float d=length(e)+.18*abs(sin(atan(e.y,e.x)*3.));if(d<1.){vec3 lc=mix(vec3(.17,.075,.020),vec3(.17,.125,.03),h2.x);lc=mix(lc,vec3(.085,.045,.02),step(.55,h2.y));alb=mix(alb,lc*(.65+.5*(1.-abs(e.y))),smoothstep(1.,.88,d));leafA=1.;}}
       // water collects in the hollows of the scan and in the wheel tracks
       float hgt=mix(A.a,D.a,worn*.6);float lvl=fbm(q*vec2(.46,.13)+41.)+.13*track-.16*smoothstep(1.4,2.7,a);float pud=smoothstep(-.03,.07,(lvl-.63)*1.1-(hgt-.5)*.42);float film=mix(.46,.84,smoothstep(.40,.60,lvl));float wet=road*mix(film,1.,pud)*(1.-.50*sand*(1.-pud));wet=max(wet,(1.-road)*grav*smoothstep(.55,.66,fbm(q*1.1+60.))*.85);wet*=1.-.6*leafA;
       alb*=mix(1.,.72,wet*.9);
       vec3 t1=mix(tn(N1,.85),tn(N2,.9),worn*.7);vec3 tg=tn(Gn,1.);vec2 g=mix(tg.xy*.75,t1.xy*.50,road)*far;g+=(vec2(vn(q*vec2(3.1,.9)),vn(q*vec2(3.1,.9)+30.))-.5)*.030;g*=mix(1.,.075,pud);
       if(r<30.)for(int k=0;k<2;k++){vec2 z=q*3.3+float(k)*7.7,id=floor(z);vec2 o=h22(id+float(k)*31.);float ph=fract(uT*1.5+o.x*9.);vec2 e=fract(z)-.25-.5*o;float d=length(e);float w=sin((d-ph*.42)*46.)*exp(-pow((d-ph*.42)*13.,2.))*(1.-ph);g+=normalize(e+1e-4)*w*.10*pud*(1.-r/30.);}
       vec2 f=normalize(vF);vec3 n=normalize(normalize(vN)+vec3(-f.y,0.,f.x)*g.x+vec3(f.x,0.,f.y)*g.y);
       float cs=max(dot(-V,n),.015);float F=.02+.98*pow(1.-cs,5.);float rough=mix(.15,.030,pud)+.12*(1.-wet);vec3 Rr=reflect(V,normalize(mix(n,normalize(vN),.35)));Rr.y=max(Rr.y,.004+abs(Rr.y)*.3);Rr=normalize(Rr);
       float open=mix(.34,.92,smoothstep(8.5,0.,a));vec3 c=alb*vec3(.98,1.06,1.12)*open*(.35+.65*n.y)*(.55+.45*mix(N1.a,1.,.4));c=mix(c,mirrorScene(Rr,lat,s,rough,r),clamp(F*wet*1.75,0.,.90));c=mix(c,MIST*1.12,.50*road*wet*(1.-pud)*(1.-.8*sand)*smoothstep(.80,.97,1.-cs)*smoothstep(.36,.62,fbm(q*vec2(.62,.10)+77.))*open);float sh=carShade(vP);c*=sh;
       gl_FragColor=vec4(airFog(c,vP),.52+.48*smoothstep(.45,.98,sh));}` });
    const CH = 40; for (let c0 = 0; c0 < T.n; c0 += CH) { const m = Math.min(CH, T.n - c0), p = [], ar = [], af = [], ix = [];
      for (let i = 0; i <= m; i++) { const id = (c0 + i) % T.n; for (const d of cs) { const [x, z] = pt(id, d), s = (c0 + i) * T.ds; let y = T.y[id] + profile(d, id * T.ds); if (Math.abs(d) > 9) y = groundHeight(x, z) - .35; p.push(x, y, z); ar.push(d, s, 0, 0); af.push(T.tx[id], T.tz[id]); } }
      for (let i = 0; i < m; i++) for (let j = 0; j < C - 1; j++) { const o = i * C + j; ix.push(o, o + 1, o + C, o + 1, o + C + 1, o + C); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('aR', new THREE.Float32BufferAttribute(ar, 4)); g.setAttribute('aF', new THREE.Float32BufferAttribute(af, 2)); g.setIndex(ix); g.computeVertexNormals();
      const nn = g.attributes.normal; if (nn.getY(10) < 0) { for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; } g.setIndex(ix); g.computeVertexNormals(); }
      const me = new THREE.Mesh(g, mat); me.layers.set(1); scene.add(me); } }

  // kinds of plants
  const leafM = plantMat(X.fir, { wind: .0011, sat: .66 }), barkM = plantMat(X.bark, { bark: 1, wind: .0011 }), leafB = plantMat(X.fir, { bake: 1, sat: .66 }), barkB = plantMat(X.bark, { bark: 1, bake: 1 }), kinds = [];
  const add = (name, lods, bake, w, h, cap) => { const q = new THREE.PlaneGeometry(w, h + .15); q.translate(0, (h - .15) / 2, 0); const k = { name, lods: [...lods, [[q, viewMat(bakeViews(renderer, bake, w, h))]]], w, h }; k.stand = new Stand(scene, k, cap); kinds.push(k); return k.stand; };
  const fir = [], young = [], bush = [], G = n => PL[n].g;
  const dry = o => { const m = plantMat(X.bark, { bark: 1, wind: .0011, ...o }); m.fragmentShader = m.fragmentShader.replace('c*=vC;', 'c=mix(c,vec3(.27,.245,.215),.85);c*=vC;'); return m; }, dryM = dry({}), dryB = dry({ bake: 1 });
  const twigs = (tg, seed, n, top) => { const Z = makeRng(seed), P = tg.attributes.position, p = [], nn = [], u = [], ix = [], mem = {}, cen = h => mem[h * 2 | 0] ??= (() => { let x = 0, z = 0, c = 0; for (let i = 0; i < P.count; i++) if (Math.abs(P.getY(i) - h) < .6 && Math.hypot(P.getX(i), P.getZ(i)) < .9) { x += P.getX(i); z += P.getZ(i); c++; } return c ? [x / c, z / c] : [0, 0]; })();
    const seg = (a, b, ra, rb) => { const d = b.clone().sub(a), x = new THREE.Vector3(d.z + .01, .02, -d.x).cross(d).normalize(), z = d.clone().cross(x).normalize(), o = p.length / 3; for (let k = 0; k < 3; k++) { const c = Math.cos(k * 2.0944), s = Math.sin(k * 2.0944), X_ = x.x * c + z.x * s, Y_ = x.y * c + z.y * s, Z_ = x.z * c + z.z * s; for (const [q, r, v] of [[a, ra, 0], [b, rb, 1]]) { p.push(q.x + X_ * r, q.y + Y_ * r, q.z + Z_ * r); nn.push(Math.round(X_ * 120), Math.round(Y_ * 120), Math.round(Z_ * 120), 118); u.push(k * .15, v * .4); } } for (let k = 0; k < 3; k++) { const q = o + k * 2, w = o + (k + 1) % 3 * 2; ix.push(q, q + 1, w, q + 1, w + 1, w); } };
    for (let k = 0; k < n; k++) { const h = .8 + (top - .8) * Math.pow(Z(), .85), [cx, cz] = cen(h), an = Z() * 6.283, L = (.8 + 1.7 * Z()) * (.75 + .45 * h / top), dr = -.05 - .45 * Z(), a = new THREE.Vector3(cx, h, cz), dir = new THREE.Vector3(Math.cos(an), dr, Math.sin(an)), b = a.clone().addScaledVector(dir, L * .5), c = b.clone().addScaledVector(dir, L * .5); c.y += L * (.22 * Z() - .04); seg(a, b, .024, .016); seg(b, c, .016, .007);
      for (let j = 0; j < 6; j++) { const f = .28 + .68 * (j + Z()) / 6, s = f < .5 ? a.clone().lerp(b, f * 2) : b.clone().lerp(c, f * 2 - 1), w = an + (j & 1 ? 1 : -1) * (.55 + .5 * Z()), l = L * (.16 + .26 * Z()) * (1.25 - f * .7); seg(s, s.clone().add(new THREE.Vector3(Math.cos(w) * l, l * (-.55 * Z() + .08), Math.sin(w) * l)), .0105, .0045); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('aN', new THREE.BufferAttribute(new Int8Array(nn), 4, true)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.setIndex(ix); return g; };
  for (const [id, list] of [['fir_tree_01', fir], ['fir_sapling_medium', young]]) for (let v = 0; v < 3; v++) { const a = `${id}_${v}`, e = PL[a + '_0'], w = 2 * Math.max(-e.min[0], e.max[0], -e.min[2], e.max[2]) + .2, h = e.max[1] + .2, b = PL[a + '_0_b'], tw = list === fir ? twigs(G(a + '_0_t'), 70 + v, 84, 9.5) : null, tx = m => tw ? [[tw, m]] : []; list.push(add(a, [[[G(a + '_0'), leafM], [G(a + '_0_t'), barkM], ...(b ? [[b.g, barkM]] : []), ...tx(dryM)], [[G(a + '_1'), leafM], [G(a + '_1_t'), barkM], ...tx(dryM)]], [[G(a + '_0'), leafB], [G(a + '_0_t'), barkB], ...(b ? [[b.g, barkB]] : []), ...tx(dryB)], w, h, [260, 900, 5200])); }
  { const m = plantMat(X.shrub2, { wind: .010, sat: .95 }), mb = plantMat(X.shrub2, { bake: 1, sat: .95 }); for (let v = 0; v < 2; v++) { const n = `shrub_02_${v}`, e = PL[n], w = 2 * Math.max(-e.min[0], e.max[0], -e.min[2], e.max[2]) + .1; bush.push(add(n, [[[e.g, m]], [[e.g, m]]], [[e.g, mb]], w, e.max[1] + .05, [400, 900, 2600])); } }

  const leafy = []; { const mA = plantMat(X.shrub2, { wind: .0035, sat: 1 }), mB = plantMat(X.shrub2, { bake: 1, sat: 1 }), src = ['shrub_02_0', 'shrub_02_1', 'shrub_02_3'].map(n => PL[n]?.g).filter(Boolean), W3 = new THREE.Vector3(), N3 = new THREE.Vector3();
    const geo = (p, n, u, ix) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('aN', new THREE.BufferAttribute(new Int8Array(n), 4, true)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.setIndex(ix); return g; };
    const crown = (L, H, mid) => { const p = [], n = [], u = [], ix = [], nm = new THREE.Matrix3(); for (const { g, m, ao } of L) { const P = g.attributes.position, A = g.attributes.aN, U = g.attributes.uv, o = p.length / 3; nm.setFromMatrix4(m); for (let i = 0; i < P.count; i++) { W3.fromBufferAttribute(P, i).applyMatrix4(m); N3.set(A.getX(i), A.getY(i), A.getZ(i)).applyMatrix3(nm).normalize(); const cx = W3.x, cy = (W3.y - mid) * .8, cz = W3.z, l = Math.hypot(cx, cy, cz) || 1; N3.x += cx / l * .9; N3.y += cy / l * .9 + .15; N3.z += cz / l * .9; N3.normalize(); p.push(W3.x, W3.y, W3.z); n.push(Math.round(N3.x * 126), Math.round(N3.y * 126), Math.round(N3.z * 126), Math.round(127 * Math.min(1, (.35 + .65 * A.getW(i)) * (.42 + .70 * Math.min(1, l / (H * .27)))))); u.push(U.getX(i), U.getY(i)); } for (let i = 0; i < g.index.count; i++) ix.push(o + g.index.getX(i)); } return geo(p, n, u, ix); };
    const wood = L => { const p = [], n = [], u = [], ix = []; for (const [a, b, ra, rb] of L) { const d = b.clone().sub(a), x = new THREE.Vector3(d.z + .01, .02, -d.x).cross(d).normalize(), z = d.clone().cross(x).normalize(), o = p.length / 3, S = 7; for (let k = 0; k <= S; k++) { const t = k / S * 6.2832, c = Math.cos(t), s = Math.sin(t); for (const [q, r, v] of [[a, ra, 0], [b, rb, 1]]) { p.push(q.x + (x.x * c + z.x * s) * r, q.y + (x.y * c + z.y * s) * r, q.z + (x.z * c + z.z * s) * r); n.push(Math.round((x.x * c + z.x * s) * 126), Math.round((x.y * c + z.y * s) * 126), Math.round((x.z * c + z.z * s) * 126), 90); u.push(k / S * .5, v * d.length() * .35); } if (k < S) { const q = o + k * 2; ix.push(q, q + 1, q + 2, q + 1, q + 3, q + 2, q, q + 2, q + 1, q + 1, q + 2, q + 3); } } } return geo(p, n, u, ix); };
    for (let v = 0; v < 3; v++) { const Z = makeRng(40 + v), H = [7.6, 6.0, 9.2][v], n = [30, 26, 36][v], rad = H * [.25, .30, .21][v], mid = H * .62, near = [], far = [], tr = [], top = new THREE.Vector3((Z() - .5) * .5, H * .80, (Z() - .5) * .5), base = new THREE.Vector3(0, -.3, 0), bend = new THREE.Vector3((Z() - .5) * .35, H * .38, (Z() - .5) * .35); tr.push([base, bend, H * .017, H * .012], [bend, top, H * .012, H * .004]);
      for (let k = 0; k < n; k++) { const f = (k + .5) / n, a = k * 2.4 + Z() * .7, rr = rad * Math.sqrt(Math.max(.05, 1 - Math.pow((f - .36) / .68, 2))) * (.30 + .62 * Z()), y = H * (.24 + .60 * f), at = new THREE.Vector3(Math.cos(a) * rr, y, Math.sin(a) * rr), out = .55 * (1 - f) + .12, q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(Math.cos(a) * out, 1, Math.sin(a) * out).normalize()).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Z() * 6.28)), s = H * (.135 + .055 * Z()), g = src[Z() * src.length | 0], M = (e, G) => ({ g: G, m: new THREE.Matrix4().compose(at, q, new THREE.Vector3(s * e * 1.5, s * e * .95, s * e * 1.5)) }); near.push(M(1, g)); if (k % 2 === 0) far.push(M(1.35, src[1] || g)); const st = new THREE.Vector3().lerpVectors(bend, top, clamp((f - .15) * 1.0)); if (f < .2) st.lerpVectors(base, bend, .72 + f); tr.push([st, at.clone().lerp(st, -.12), H * .0052, H * .0018]); }
      const A = crown(near, H, mid), B = crown(far, H, mid), C = wood(tr), w = 2 * rad + H * .34; leafy.push(add('leafy_' + v, [[[A, mA], [C, barkM]], [[B, mA], [C, barkM]]], [[A, mB], [C, barkB]], w, H * 1.12, [90, 420, 2600])); } }
  const BL = 25, blocks = [], solid = new Map(), key = (x, z) => Math.floor(x / 8) + ',' + Math.floor(z / 8), M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), col = new THREE.Color();
  const open = i => { const s = i * T.ds; return openAt(s); }; // stretches where the forest stands back
  const side0 = (x, z, i, d) => { const j = (i % T.n + T.n) % T.n; let X_ = T.x[j] - x, Z_ = T.z[j] - z; const l = Math.hypot(X_, Z_) || 1; return [X_ / l, Z_ / l]; };
  const place = (st, p, s, c, depth, tilt = .05, w = 1) => { E.set((R() - .5) * tilt, R() * 6.283, (R() - .5) * tilt); Q.setFromEuler(E); M4.compose(V.set(p.x, groundHeight(p.x, p.z) - .08, p.z), Q, new THREE.Vector3(s * w, s, s * w)); const [ox, oz] = side0(p.x, p.z, p.i, p.d); st.items.push({ x: p.x, z: p.z, m: M4.toArray(), c, i: [ox, oz, depth, R()] }); };
  const inst = (geo, mat, list) => { if (!list.length) return null; const g = new THREE.BufferGeometry(); g.index = geo.index; for (const a in geo.attributes) g.setAttribute(a, geo.attributes[a]); const aI = new Float32Array(list.length * 4), m = new THREE.InstancedMesh(g, mat, list.length); list.forEach((t, i) => { E.set(t.lx || 0, t.a, t.lz || 0); Q.setFromEuler(E); M4.compose(V.set(t.x, t.y, t.z), Q, new THREE.Vector3(t.s * (t.w || 1), t.s * (t.h || 1), t.s * (t.w || 1))); m.setMatrixAt(i, M4); m.setColorAt(i, col.setRGB(...t.c)); aI.set(t.i || [0, 1, 0, 0], i * 4); }); g.setAttribute('aI', new THREE.InstancedBufferAttribute(aI, 4)); m.computeBoundingSphere(); m.boundingSphere.radius += 3; scene.add(m); return m; };
  const blades = [bladeGeo(2, 34, .62, .20), bladeGeo(5, 30, .80, .24), bladeGeo(7, 40, .42, .22)], blM = bladeMat(), clumps = [clumpGeo(3), clumpGeo(8)], clM = plantMat(X.grass, { wind: .05, sat: .9 }), feM = plantMat(X.fern, { wind: .03, sat: .95 }), s4M = plantMat(X.shrub4, { wind: .02 }), s3M = plantMat(X.shrub3, { wind: .03 }), low3 = [0, 1, 2, 3].map(k => PL[`shrub_03_${k}`]?.g).filter(Boolean), ferns = [0, 1].map(k => PL[`fern_02_${k}`]?.g).filter(Boolean);
  let trees = 0, plants = 0; const mixc = (a, b, t) => a.map((v, k) => v + (b[k] - v) * t);
  for (let b = 0; b * BL < T.len; b++) {
    const spot = (d0, d1, pw = 1) => { const i = Math.floor((b + R()) * BL / T.ds) % T.n, d = (d0 + (d1 - d0) * Math.pow(R(), pw)) * (R() < .5 ? -1 : 1), [x, z] = pt(i, d), q = T.near(x, z); return Math.abs(Math.abs(q.lat) - Math.abs(d)) > 1.2 ? null : { x, z, d: Math.abs(d), i, o: open(i + (d > 0 ? 0 : 900)) }; };
    const tint = (v, w = 0) => [v * (1 + .10 * w), v, v * (1 - .10 * w)];
    for (let k = 0; k < 150; k++) { const p = spot(7.2, 62, 1.15); if (!p) continue; const edge = 7.2 + 50 * p.o; if (p.d < edge) continue; const v = R() < .44 ? 0 : R() < .75 ? 1 : 2, s = .78 + .46 * R(); trees++; place(fir[v], p, s, tint(.72 + .45 * R(), R() - .5), clamp((p.d - edge) / 9)); const K = key(p.x, p.z); if (!solid.has(K)) solid.set(K, []); solid.get(K).push([p.x, p.z, .22 * s]); }
    for (let k = 0; k < 34; k++) { const p = spot(6.0, 24, 1.3); if (!p) continue; if (R() > .45 + .2 * p.o) continue; const s = (.32 + .62 * R()) * (p.d < 8 ? .62 : 1); trees++; place(young[R() * 3 | 0], p, s, tint(.70 + .40 * R(), R() - .2), clamp((p.d - 13) / 12) * .7); }
    for (let k = 0; k < 24; k++) { const p = spot(6.0, 46, 1.25); if (!p || R() > .30 + .55 * p.o || noise2(p.x / 21 + 5, p.z / 21) < .36) continue; const s = (.42 + .62 * R()) * (p.d < 8 ? .72 : 1), au = R(), v = .85 + .45 * R(), c = au < .13 ? [2.1 * v, 1.12 * v, .40 * v] : au < .34 ? [1.65 * v, 1.42 * v, .45 * v] : [.98 * v, 1.30 * v, .56 * v]; trees++; place(leafy[R() * 3 | 0], p, s, c, clamp((p.d - 7.2 - 50 * p.o) / 9) * .55, .10); if (p.d < 14) { const K = key(p.x, p.z); if (!solid.has(K)) solid.set(K, []); solid.get(K).push([p.x, p.z, .12 * s]); } }
    for (let k = 0; k < 26; k++) { const p = spot(4.9, 15, 1.5); if (!p) continue; if (noise2(p.x / 13, p.z / 13 + 70) < .40) continue; const s = (.42 + .95 * R()) * (p.d < 7 ? .50 : 1), au = R(), v = .75 + .5 * R(), c = au < .07 ? [1.7 * v, 1.0 * v, .42 * v] : au < .20 ? [1.6 * v, 1.25 * v, .50 * v] : [.78 * v, 1.02 * v, .62 * v]; plants++; place(bush[R() < .5 ? 0 : 1], p, s, c, clamp((p.d - 9) / 10) * .6, .25, 1.15); }
    for (let k = 0; k < 13; k++) { const p = spot(7.0, 20, 1.2); if (!p || noise2(p.x / 31 + 9, p.z / 31) < .47) continue; const s = 1.25 + 1.05 * R(), au = R(), v = .62 + .36 * R(), c = au < .12 ? [1.8 * v, 1.12 * v, .40 * v] : au < .3 ? [1.4 * v, 1.12 * v, .48 * v] : [.74 * v, .94 * v, .60 * v]; plants++; place(bush[R() < .7 ? 0 : 1], p, s, c, clamp((p.d - 10) / 12) * .5, .15, .80); }
    const G1 = [[], [], []], G2 = [[], []], fe = ferns.map(() => []), s4 = [], s3 = low3.map(() => []);
    for (let k = 0; k < 1500; k++) { const p = spot(2.95, 11.5, 1.45); if (!p) continue; const n = noise2(p.x / 5, p.z / 5 + 9), dry = clamp(n * 1.25 + .25 * R() - .30), v = .75 + .5 * R(), lo = p.d < 3.7, i = side0(p.x, p.z, p.i, p.d); plants++; const kd = lo ? 2 : R() * 3 | 0; G1[kd].push({ x: p.x, z: p.z, y: groundHeight(p.x, p.z) - .03, a: R() * 6.28, s: (lo ? .36 : (p.d < 6 ? .40 : .55) + .50 * R()), lx: (R() - .5) * .4, lz: (R() - .5) * .4, c: [v, v, v], i: [...i, clamp((p.d - 7) / 8) * .9, dry] }); }
    for (let k = 0; k < 420; k++) { const p = spot(2.85, 9.5, 1.3); if (!p) continue; const n = noise2(p.x / 5, p.z / 5 + 9), v = .8 + .5 * R(), i = side0(p.x, p.z, p.i, p.d); G2[R() * 2 | 0].push({ x: p.x, z: p.z, y: groundHeight(p.x, p.z) - .02, a: R() * 6.28, s: (.42 + .55 * R()) * (p.d < 3.5 ? .6 : 1), h: .8 + .5 * R(), c: mixc([.62 * v, .82 * v, .50 * v], [1.35 * v, .95 * v, .55 * v], clamp(n * 1.3 - .15)), i: [...i, 0, R()] }); }
    for (let k = 0; k < 95; k++) { const p = spot(4.6, 17, 1); if (!p || !ferns.length) continue; const v = .8 + .5 * R(), au = noise2(p.x / 9 + 40, p.z / 9), i = side0(p.x, p.z, p.i, p.d); fe[R() * ferns.length | 0].push({ x: p.x, z: p.z, y: groundHeight(p.x, p.z) - .03, a: R() * 6.28, lx: (R() - .5) * .3, lz: (R() - .5) * .3, s: .95 + .9 * R(), h: 1.25, c: au > .64 ? [1.55 * v, 1.0 * v, .55 * v] : [.72 * v, .78 * v, .55 * v], i: [...i, clamp((p.d - 7) / 8) * .8, R()] }); }
    for (let k = 0; k < 40; k++) { const p = spot(3.6, 9, 1); if (!p || !low3.length) continue; const v = .6 + .5 * R(), i = side0(p.x, p.z, p.i, p.d); s3[R() * low3.length | 0].push({ x: p.x, z: p.z, y: groundHeight(p.x, p.z) - .03, a: R() * 6.28, s: .8 + .8 * R(), c: R() < .3 ? [1.3 * v, .8 * v, .5 * v] : [.7 * v, .8 * v, .5 * v], i: [...i, 0, R()] }); }
    for (let k = 0; k < 9; k++) { const p = spot(4.8, 10, 1); if (!p) continue; const v = .7 + .5 * R(), i = side0(p.x, p.z, p.i, p.d); s4.push({ x: p.x, z: p.z, y: groundHeight(p.x, p.z) - .03, a: R() * 6.28, s: 1.5 + 1.3 * R(), h: 1.8, c: [v, v, .8 * v], i: [...i, 0, R()] }); }
    const c = pt(Math.floor((b + .5) * BL / T.ds) % T.n, 0);
    blocks.push({ x: c[0], z: c[1], near: [...G1.map((l, i) => inst(blades[i], blM, l)), ...s3.map((l, i) => inst(low3[i], s3M, l))], low: [...G2.map((l, i) => inst(clumps[i], clM, l)), ...fe.map((l, i) => inst(ferns[i], feM, l)), PL.shrub_04_0 ? inst(PL.shrub_04_0.g, s4M, s4) : null] });
  }

  // marker posts and an old fence
  const plain = new THREE.ShaderMaterial({ uniforms: airU, vertexShader: `varying vec3 vP,vN,vC;varying float vY;void main(){vY=position.y;vC=instanceColor;vec4 w=instanceMatrix*vec4(position,1.);vP=w.xyz;vN=normalize(mat3(instanceMatrix)*normal);gl_Position=projectionMatrix*viewMatrix*w;}`, fragmentShader: G_NOISE + G_AIR + `varying vec3 vP,vN,vC;varying float vY;void main(){vec3 c=vC;if(c.r>.4){if(abs(vY-.30)<.075)c=vec3(.42,.035,.02);c=mix(c,vec3(.10,.085,.055),smoothstep(-.10,-.5,vY+.2*vn(vP.xy*30.))*.8);}else c*=.6+.9*vn(vec2(vP.x*50.+vP.z*41.,vP.y*5.));gl_FragColor=vec4(airFog(c*(.42+.55*max(vN.y,0.)+.22*abs(vN.x)),vP),1.);}` });
  const posts = [], fence = []; for (let i = 0; i < T.n; i += 27) { const k = T.k[i], d = (k > 0 ? 1 : -1) * 3.65; if (Math.abs(k) < .006 && i % 81) continue; const [x, z] = pt(i, d); posts.push({ x, z, y: groundHeight(x, z) + .42, a: 0, s: 1, c: [.66, .67, .64], lx: (R() - .5) * .1, lz: (R() - .5) * .1 }); }
  for (let i = 0; i < T.n; i += 3) if (noise2(i / 130, 77) > .50) { const [x, z] = pt(i, -5.7); fence.push({ x, z, id: i, y: groundHeight(x, z) + .62, a: R(), s: 1, h: 1.25, c: [.30, .285, .255], lx: (R() - .5) * .16, lz: (R() - .5) * .16 }); }
  const pg = new THREE.CylinderGeometry(.045, .050, 1.0, 10); inst(pg, plain, posts); inst(pg, plain, fence);
  { const p = [], ix = []; for (let k = 0; k + 1 < fence.length; k++) { const a = fence[k], b = fence[k + 1]; if (b.id - a.id !== 3) continue; for (let w = 0; w < 5; w++) { const h = -.38 + w * .22, o = p.length / 3; for (const q of [a, b]) p.push(q.x, q.y + h, q.z, q.x, q.y + h + .009, q.z); ix.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); } } if (ix.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); scene.add(new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: airU, vertexShader: `varying vec3 vP;void main(){vP=position;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`, fragmentShader: G_AIR + `varying vec3 vP;void main(){gl_FragColor=vec4(airFog(vec3(.30,.31,.31),vP),1.);}` }))); } }

  const side = roadside(scene, inst, pt, blocks);

  // falling rain
  const N = 1700, rg = new THREE.InstancedBufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); rg.setIndex([0, 1, 2, 0, 2, 3]); const ra = new Float32Array(N * 3); for (let i = 0; i < ra.length; i++) ra[i] = R(); rg.setAttribute('aS', new THREE.InstancedBufferAttribute(ra, 3)); rg.instanceCount = N;
  const rainU = { ...airU, uVel: { value: new THREE.Vector3() } };
  const rain = new THREE.Mesh(rg, new THREE.ShaderMaterial({ uniforms: rainU, transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexShader: `attribute vec3 aS;uniform vec3 uCam,uVel;uniform float uT;varying float vA;void main(){vec3 B=vec3(26.,16.,26.);vec3 v=vec3(1.2,-9.5,.6);vec3 p=aS*B+v*uT*(.85+.3*aS.x);p=mod(p-uCam+B*.5,B)-B*.5+uCam;vec3 rel=(v-uVel)*.010;vec3 d=p-uCam;vec3 sd=normalize(cross(rel,d)+1e-5);float r=length(d);vec3 w=p+rel*position.y+sd*position.x*(.0018+r*.00028);vA=.10*smoothstep(2.2,4.5,r)*smoothstep(13.,8.,r);gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}`, fragmentShader: `varying float vA;void main(){gl_FragColor=vec4(.80,.84,.88,vA);}` })); rain.frustumCulled = false; rain.renderOrder = 9; rain.layers.set(2); scene.add(rain);

  return { scene, rainU, roadU, stats: { trees, plants, blocks: blocks.length, signs: side.n },
    solids: { near(x, z) { const o = []; for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) { const l = solid.get(key(x + a * 8, z + b * 8)); if (l) o.push(...l); } return o; } },
    update(cam, fx, fz, q) { for (const k of kinds) k.stand.update(cam, fx, fz, q.tree * (k.h < 9 ? .7 : 1), q.tree * (k.h < 9 ? 1.7 : 2.6)); for (const b of blocks) { const d = Math.hypot(b.x - cam.x, b.z - cam.z); for (const m of b.near) if (m) m.visible = d < q.grass * .62; for (const m of b.low) if (m) m.visible = d < q.grass; } } };
}
// The car: sculpted cockpit with driver, windscreen with rain and wiper, and the bare chassis for the outside views.
// Car space: x right, y up, -z forward, origin on the ground under the centre of gravity.
// The cabin has no lamps of its own: its light is what comes through four pieces of glass (windscreen top, bottom, left, right),
// each as bright as the picture outside at that moment.
const cabU = { uExt: { value: null }, uLit: { value: 1 }, uEP: { value: new THREE.Matrix4() }, uTr: { value: 0 }, uEnv: { value: new THREE.Vector4(.6, .3, .2, .2) } };
const WL = Math.hypot(.525, .63), WIPE = { x: .10, y: -.030, r0: .09, r1: .66, a0: 12 * Math.PI / 180, a1: 157 * Math.PI / 180, T: 1.15 };
const G_BUMP = `
  vec3 bump(vec3 p,vec3 n,float h){vec3 a=dFdx(p),b=dFdy(p),r1=cross(b,n),r2=cross(n,a);float d=dot(a,r1);return normalize(abs(d)*n-sign(d)*(dFdx(h)*r1+dFdy(h)*r2));}`;
const G_WIN = `
  uniform sampler2D uExt;uniform float uLit,uTr;uniform mat4 uEP;
  const float WL=${WL.toFixed(4)};const vec3 WY=vec3(0.,${(.525 / WL).toFixed(4)},${(.63 / WL).toFixed(4)}),WN=vec3(0.,${(-.63 / WL).toFixed(4)},${(.525 / WL).toFixed(4)}),W0=vec3(0.,.905,-.93);
  mat4 winL(){return mat4(textureLod(uExt,vec2(.56,.80),7.)*1.1+.03,textureLod(uExt,vec2(.56,.52),7.),textureLod(uExt,vec2(.05,.62),7.),textureLod(uExt,vec2(.96,.62),7.));}
  // how far up the glass the dash hides from this point
  float sill(vec3 P){vec2 d=vec2(.868-P.y,-.515-P.z);float a=WL*smoothstep(.87,.76,P.y);if(P.z<-.53)return a;float det=-d.x*WY.z+WY.y*d.y;float b=clamp((d.x*(W0.z-P.z)-d.y*(W0.y-P.y))/det,0.,WL);b*=smoothstep(.0,.07,.875-P.y);return mix(a,b,smoothstep(-.53,-.46,P.z));}
  vec3 ied(vec3 a,vec3 b){float x=dot(a,b),y=abs(x);float v=(.8543985+(.4965155+.0145206*y)*y)/(3.4175940+(4.1616724+y)*y);return cross(a,b)*(x>0.?v:.5*inversesqrt(max(1.-x*x,1e-7))-v);}
  float quadF(vec3 P,vec3 n,vec3 a,vec3 b,vec3 c,vec3 d){vec3 m=(a+b+c+d)*.25-P;a=normalize(a-P);b=normalize(b-P);c=normalize(c-P);d=normalize(d-P);vec3 F=ied(a,b)+ied(b,c)+ied(c,d)+ied(d,a);if(dot(F,m)<0.)F=-F;float l=length(F);return max((l*l+dot(F,n))/(l+1.),0.);}
  vec3 wsp(float s,float t){return W0+WY*t+vec3(s*(.67-.1524*t),0.,0.);}
  vec4 winF(vec3 P,vec3 n){float s=sill(P),m=.42*WL;vec4 o=vec4(0.);if(s<m)o.y=quadF(P,n,wsp(-1.,s),wsp(1.,s),wsp(1.,m),wsp(-1.,m));float k=max(s,m);if(k<WL-.01)o.x=quadF(P,n,wsp(-1.,k),wsp(1.,k),wsp(1.,WL),wsp(-1.,WL));
    float dk=smoothstep(.62,.92,P.y)*.75+.25;o.z=dk*quadF(P,n,vec3(-.765,.95,-.74),vec3(-.765,.95,.46),vec3(-.68,1.37,.46),vec3(-.68,1.37,-.24));o.w=dk*quadF(P,n,vec3(.765,.95,-.74),vec3(.765,.95,.46),vec3(.68,1.37,.46),vec3(.68,1.37,-.24));return o;}
  vec3 winDir(vec3 P,vec4 E){return normalize(E.x*normalize(vec3(0.,1.32,-.45)-P)+E.y*normalize(vec3(0.,1.02,-.80)-P)+E.z*normalize(vec3(-.74,1.15,-.1)-P)+E.w*normalize(vec3(.74,1.15,-.1)-P)+vec3(0.,1e-4,0.));}
  vec3 extAt(vec3 R,float l){vec4 c=uEP*vec4(R,0.);vec2 u=c.xy/max(c.w,.34)*.5+.5;return textureLod(uExt,clamp(u,vec2(.03,.28),vec2(.97,.97)),l).rgb;}
  // outside as a curved mirror sees it: white sky over a passing row of firs
  vec3 firs(vec3 R){float a=atan(R.x,-R.z),el=R.y/(length(R.xz)+1e-3),s=sign(R.x)*uTr;float x=a*2.3+s*.05,i=floor(x),f=fract(x)-.5;float top=-1.;for(float k=-1.;k<2.;k++){float h=fract(sin((i+k)*127.1+sign(R.x)*31.)*43758.5);float e=abs(f-k-(h-.5)*.5);top=max(top,.10+.34*h*h-e*(.30+.25*h)+.014*sin(e*40.+h*9.));}
    vec3 L=textureLod(uExt,vec2(.56,.86),6.).rgb;float b=dot(L,vec3(.33));vec3 sky=mix(vec3(.80,.86,.90)*max(b*1.5,.55),L,.25);vec3 g=mix(vec3(.030,.038,.026),vec3(.075,.080,.050),smoothstep(.0,-.25,el));return mix(sky,g,smoothstep(top+.055,top-.055,el));}
  vec3 winS(vec3 P,vec3 R,float ro,float mir){vec3 s=vec3(0.);float dn=dot(R,WN);if(dn<.30*ro-.02){float t=dot(W0-P,WN)/min(dn,-.05);if(t>0.){vec3 Q=P+R*t;float v=dot(Q-W0,WY),w=.006+ro*(t*.9+.07),k=sill(P);float m=smoothstep(-w,w,.70-.1524*v-abs(Q.x))*smoothstep(-w,w,v-k)*smoothstep(-w,w,WL-v);m*=smoothstep(.30*ro-.02,-.03-.75*ro,dn);if(m>.001)s+=m*(mir>.5?firs(R):mix(extAt(R,1.+ro*6.5),textureLod(uExt,vec2(clamp(.5+R.x*.55,.12,.88),.60),6.).rgb*1.9,.95*smoothstep(.30,.62,ro)));}}
    if(abs(R.x)>.03){float x=sign(R.x),t=(x*.735-P.x)/R.x;if(t>0.){vec3 Q=P+R*t;float w=.006+ro*(t*.9+.07);float m=smoothstep(-w,w,Q.y-.95)*smoothstep(-w,w,1.375-Q.y)*smoothstep(-w,w,.48-Q.z)*smoothstep(-w,w,dot(Q.zy-vec2(-.80,.945),vec2(.618,-.786)));m*=smoothstep(.03,.03+.34*ro,abs(R.x));if(m>.001)s+=m*.85*(mir>.5?firs(R):mix(extAt(R,2.+ro*6.),textureLod(uExt,vec2(R.x<0.?.05:.96,.62),7.).rgb,.95*smoothstep(.30,.62,ro)));}}return s;}
  vec3 shade(vec3 alb,vec3 f0,float ro,vec3 P,vec3 n,vec3 ng,vec3 v,vec4 E,float ao,mat4 L,float mir){vec3 D=winDir(P,E);float g=clamp(1.+1.25*(dot(n,D)-dot(ng,D))/(.30+max(dot(ng,D),0.)),.25,2.2);vec3 e=(L*E).rgb*g;vec3 am=(L*vec4(.016,.018,.009,.009)).rgb*(.65+.35*n.y);float nv=max(dot(n,v),.02);vec3 F=f0+(max(vec3(1.-ro),f0)-f0)*pow(1.-nv,5.);vec3 R=reflect(-v,n);if(dot(R,ng)<0.)R=normalize(R-ng*dot(R,ng)*1.02);return uLit*vec3(.985,.965,1.075)*(alb*(e*mix(ao,1.,.30)+am*ao)+F*winS(P,R,ro,mir)*mix(ao*ao,1.,.15)*mix(.42,.10,smoothstep(.3,.95,ro)));}`;

// small parts: plain shapes
const cabMat = (col, o = {}) => new THREE.ShaderMaterial({ side: o.side ?? THREE.FrontSide, defines: { KIND: o.kind ?? 0, ...(o.tex ? { [o.lit ? 'TEXLIT' : 'TEX']: 1 } : {}) }, uniforms: { ...cabU, uC: { value: new THREE.Color(...col) }, uF: { value: new THREE.Color(...(o.f0 ?? [.04, .04, .04])) }, uR: { value: o.ro ?? .5 }, uE: { value: new THREE.Color(...(o.glow ?? [0, 0, 0])) }, map: { value: o.tex ?? null } },
  vertexShader: `varying vec3 vP,vN,vL,vV;varying vec2 vU;void main(){vL=position*vec3(length(modelMatrix[0].xyz),length(modelMatrix[1].xyz),length(modelMatrix[2].xyz));vU=uv;vec4 w=modelMatrix*vec4(position,1.);vP=w.xyz;vN=mat3(modelMatrix)*(normal/vec3(dot(modelMatrix[0].xyz,modelMatrix[0].xyz),dot(modelMatrix[1].xyz,modelMatrix[1].xyz),dot(modelMatrix[2].xyz,modelMatrix[2].xyz)));vV=cameraPosition-w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
  fragmentShader: G_NOISE + G_WIN + G_BUMP + `uniform sampler2D map;uniform vec3 uC,uE,uF;uniform float uR;varying vec3 vP,vN,vL,vV;varying vec2 vU;
  void main(){
   #ifdef TEX
   vec4 t=texture2D(map,vU);gl_FragColor=vec4(t.rgb*t.rgb*1.15,1.);return;
   #endif
   vec3 n=normalize(vN),v=normalize(vV);if(!gl_FrontFacing)n=-n;vec3 ng=n,c=uC;float ro=uR;
   #ifdef TEXLIT
   vec3 t=texture2D(map,vU).rgb;c=t*t;
   #endif
   #if KIND==1
   {float px=length(fwidth(vL)),a=vn(vL.xy*900.+vL.z*700.),b=fbm(vL.xz*40.+vL.y*31.);n=bump(vP,n,a*.00010*clamp(1.6-px*1500.,0.,1.)+b*.0003);c*=.75+.5*b;ro=clamp(ro+(b-.45)*.25,.1,1.);}
   #elif KIND==2
   {float a=vn(vec2(vL.y*2400.,vL.x*60.+vL.z*50.)),b=fbm(vL.xy*55.+vL.z*30.);float pf=clamp(1.6-length(fwidth(vL))*4200.,0.,1.);n=bump(vP,n,a*.00006*pf);ro+=.06*(1.-pf);ro=clamp(ro+(b-.4)*.35,.08,1.);c*=.8+.4*b;}
   #endif
   vec4 E=winF(vP,n);gl_FragColor=vec4(shade(c,uF,ro,vP,n,ng,v,E,.85,winL(),0.)+uE,1.);}` });

// sculpted parts. BAKED = light per window worked out beforehand; otherwise it is computed here because the part moves
const S_KIND = { dash: 1, shell: 2, cage: 3, seal: 4, torso: 5, hans: 6, seat: 7, belts: 8, legs: 5, glove: 9, sleeve: 10, helmet: 11, visor: 12 };
const sculptMat = (kind, o = {}) => new THREE.ShaderMaterial({ side: o.side ?? THREE.FrontSide, defines: { K: S_KIND[kind], ...(o.baked ? { BAKED: 1 } : {}), ...(o.skin ? { SKIN: 1 } : {}) }, uniforms: { ...cabU, uMu: { value: null }, uMf: { value: null }, uSide: { value: 1 }, map: { value: o.tex ?? null }, ...(o.u || {}) }, vertexShader: G_WIN + `
  attribute vec4 aN,aX;varying vec3 vP,vN,vV,vL;varying vec4 vE,vX;varying float vA;varying vec3 l0,l1,l2,l3;
  #ifdef SKIN
  uniform mat4 uMu,uMf;
  #endif
  void main(){vL=position;vX=aX;vA=aN.w;vec4 w;vec3 n;
  #ifdef SKIN
   w=mix(uMu*vec4(position,1.),uMf*vec4(position,1.),aX.x);n=mix(mat3(uMu)*aN.xyz,mat3(uMf)*aN.xyz,aX.x);
  #else
   w=modelMatrix*vec4(position,1.);n=mat3(modelMatrix)*aN.xyz;
  #endif
  n=normalize(n);vP=w.xyz;vN=n;vV=cameraPosition-w.xyz;
  #ifdef BAKED
   vE=aX;
  #else
   vE=winF(vP,n);
  #endif
  mat4 L=winL();l0=L[0].rgb;l1=L[1].rgb;l2=L[2].rgb;l3=L[3].rgb;gl_Position=projectionMatrix*viewMatrix*w;}`, fragmentShader: G_NOISE + G_WIN + G_BUMP + `
  uniform sampler2D map;uniform float uSide;varying vec3 vP,vN,vV,vL;varying vec4 vE,vX;varying float vA;varying vec3 l0,l1,l2,l3;
  float n3(vec3 p){return mix(vn(p.xy+floor(p.z)*17.3),vn(p.xy+floor(p.z)*17.3+17.3),smoothstep(0.,1.,fract(p.z)));}
  float fb3(vec3 p){return .52*n3(p)+.30*n3(p*2.13+5.)+.18*n3(p*4.31+9.);}
  float cell(vec2 p){vec2 i=floor(p),f=fract(p);float a=9.,b=9.;for(int y=-1;y<2;y++)for(int x=-1;x<2;x++){vec2 g=vec2(x,y),o=h22(i+g);float d=length(g+o-f);if(d<a){b=a;a=d;}else b=min(b,d);}return b-a;}
  void main(){vec3 ng=normalize(vN),n=ng,v=normalize(vV);float px=length(fwidth(vL)),ro=.6,mir=0.,ao=vA;vec3 c=vec3(.03),f0=vec3(.04);vec3 aw=abs(ng);vec2 q=aw.y>max(aw.x,aw.z)?vL.xz:aw.x>aw.z?vL.zy:vL.xy;
  #if K==1
   {q=vec2(vL.x,vL.z-vL.y);float f=clamp(1.2-px*1300.,0.,1.),g=cell(q*620.),m=fbm(q*9.),d=fbm(q*vec2(40.,55.));n=bump(vP,n,smoothstep(0.,.22,g)*.00016*f+m*.0005);c=vec3(.040,.042,.047)*(.75+.5*m);ro=mix(.60,.76,d)-.05*smoothstep(.1,.3,g)*f;
    float du=smoothstep(.45,.85,fbm(q*vec2(6.,17.)+3.))*smoothstep(.4,1.,ng.y);c+=vec3(.034,.032,.029)*du;ro+=.15*du;{float sc=smoothstep(.90,1.,vn(vec2(q.x*24.+q.y*9.,q.y*420.)))*smoothstep(.55,.8,vn(q*7.+9.));c+=.030*sc;c*=mix(.88,1.12,smoothstep(.35,.65,fbm(q*vec2(5.,8.)+5.)));}
    // two demister strips with little slots, and a stitched seam
    if(ng.y>.35){for(int k=0;k<2;k++){float x0=k==0?.02:.36,x1=k==0?.27:.66;float zz=vL.z+.745+.035*pow(vL.x/.75,2.);if(vL.x>x0&&vL.x<x1){float e=abs(zz),pz=fwidth(vL.z)+1e-5,ps=clamp(pz*60.,0.,1.),in_=1.-smoothstep(.0016-pz*.5,.0016+pz*.5,e),ou=1.-smoothstep(.0034-pz*.5,.0034+pz*.5,e);vec3 slot=mix(mix(vec3(.003),vec3(.13),step(.40,fract(vL.x*70.)*step(fract(vL.x*70.),.62))),vec3(.036),ps);c=mix(c,vec3(.050),ou);c=mix(c,slot,in_);ro=mix(ro,.55,ou);}}
     float sm=abs(vL.z+.600+.035*pow(vL.x/.75,2.)+.004*sin(vL.x*5.));float pz=fwidth(vL.z)+1e-5;c*=mix(.35,1.,smoothstep(.0006,.0022+pz,sm));float st=abs(sm-.0055);c=mix(c,vec3(.085),clamp(1.-(st-.0008)/pz,0.,1.)*clamp(.0016/pz,0.,1.)*mix(step(.28,fract(vL.x*150.)),.72,clamp(pz*300.,0.,1.)));}}
  #elif K==2
   {if(vL.y>1.40&&ng.y<-.35){float w=vn(q*vec2(900.,900.));c=vec3(.016)*(.6+.8*w);ro=1.;f0=vec3(.01);}else{float a=fb3(vL*30.),b=n3(vL*420.);n=bump(vP,n,b*.00004+a*.0006);c=vec3(.017,.018,.020)*(.7+.6*a);ro=.42+.25*a;float sc=smoothstep(.93,1.,vn(vec2(q.x*30.+q.y*22.,q.y*700.)));c+=.012*sc;}
    if(vL.y<.62){c*=.8;ro=.85;}}
  #elif K==3
   {float a=fb3(vL*26.),b=n3(vL*500.);n=bump(vP,n,b*.00004);c=vec3(.030,.031,.034)*(.7+.6*a);ro=.27+.25*a;}
  #elif K==4
   {float a=vn(q*300.);c=vec3(.010);ro=.42+.2*a;}
  #elif K==5||K==10
   {vec2 t=q;float se=0.;
    #if K==10
    float L=mix(vX.y*.285,.285+vX.z*.275,vX.x);t=vec2(vX.w*.062,L);se=min(abs(vX.w-1.45),abs(vX.w+1.75))*.06;
    #else
    se=min(abs(abs(vL.x+.385)-.165+.25*max(vL.y-1.02,0.)),abs(vL.y-.965+.35*abs(vL.x+.385))+step(vL.z,.30)*9.);c=vec3(1.);
    #endif
    float f=clamp(1.3-px*900.,0.,1.);float w=sin(t.x*4200.)*sin(t.y*4200.);float a=fbm(t*vec2(34.,28.)),b=fbm(t*vec2(90.,16.)+7.);n=bump(vP,n,w*.00005*f+a*.0008+pow(1.-abs(2.*b-1.),3.)*.0004);c=vec3(.052,.056,.066)*(.72+.6*a+.12*w*f);ro=.92;f0=vec3(.02);
    c*=mix(.45,1.,smoothstep(.0004,.0016,se));c=mix(c,vec3(.10),step(abs(se-.0042),.0006)*step(.35,fract((t.x+t.y)*210.))*f);
    #if K==10
    if(uSide>0.){vec2 u=vec2((L-.345)/.135,.5+(vX.w-1.95)/.62);if(u.x>0.&&u.x<1.&&u.y>0.&&u.y<1.){vec4 k=texture2D(map,vec2(u.x,u.y));c=mix(c,vec3(.03,.20,.21)*(.8+.4*a),k.r*.9);}}
    c=mix(c,vec3(.16,.012,.014),smoothstep(.002,.0,abs(L-.545)-.004));
    #endif
   }
  #elif K==6
   {vec2 w=q/.0030;float u=step(mod(floor(w.x)+floor(w.y),4.),1.5);c=vec3(.012)*(1.+u*.8);ro=.30;f0=vec3(.05);}
  #elif K==7
   {float w=vn(q*vec2(1100.,700.)),a=fbm(q*20.);c=vec3(.016,.017,.019)*(.6+.5*w+.5*a);n=bump(vP,n,a*.0012);ro=.95;f0=vec3(.02);}
  #elif K==8
   {float s=vL.x+.385;float x=abs(abs(s)-.090);float r=sin(vL.y*900.+vL.z*900.)*.5+.5;c=mix(vec3(.17,.010,.014),vec3(.25,.018,.022),r)*(.7+.6*vn(vec2(s*900.,vL.y*60.+vL.z*60.)));n=bump(vP,n,r*.00025);ro=.75;f0=vec3(.03);}
  #elif K==9
   {q=vec2(vL.x+vL.z*.62,vL.y+vL.z*.41);float f=clamp(1.3-px*700.,0.,1.);float a=fbm(q*46.),b=fbm(q*150.+5.),g=vn(q*1300.);n=bump(vP,n,a*.0017+b*.0005+g*.00006*f);float d=smoothstep(.36,.70,fbm(q*21.+11.)+.18*(.55-vA));c=mix(vec3(.31,.305,.29),vec3(.12,.116,.104),d)*(.70+.62*b);c*=mix(.55,1.,smoothstep(.25,.85,vA));c=mix(c,c*.42,vX.y*.8);c=mix(c,vec3(.050,.052,.056),vX.x);float cu=smoothstep(.36,.42,vX.z);c=mix(c,vec3(.20,.20,.195)*(.7+.6*b),cu*.6);c*=1.-.55*smoothstep(.0022,.0006,abs(vX.z*.1-.032));ro=.88;f0=vec3(.025);}
  #elif K==11
   {vec3 p=vL;float a=atan(abs(p.x),-p.z);vec3 red=vec3(.24,.012,.016),wh=vec3(.62,.62,.60),bk=vec3(.012,.013,.015);float z1=p.y+.020+.050*(a-1.1);c=red;float zz=p.y+.078-.030*(a-1.)+.018*(abs(fract(a*1.35+.18)-.5)*4.-1.);c=mix(c,bk,smoothstep(.0225,.0215,abs(zz)));c=mix(c,wh,smoothstep(.0155,.0145,abs(zz)));
    c=mix(c,bk,smoothstep(-.001,.001,z1-.045));c=mix(c,wh,smoothstep(.0035,.0025,abs(z1-.047)));float top=p.y-.055-.10*p.z;c=mix(c,red*.9,smoothstep(-.001,.001,top-.028)*step(abs(p.x),.055));c=mix(c,wh*.9,smoothstep(.003,.002,abs(abs(p.x)-.057))*step(.028,top));
    q=vec2(vL.x+vL.z*.62,vL.y+vL.z*.41);float ch=smoothstep(.80,.93,fbm(q*80.)+.25*vn(q*400.));c=mix(c,vec3(.10),ch*.35);float dr=fbm(q*14.);c*=.72+.4*dr;ro=.07+.12*dr;if(abs(p.x)>.1285){vec2 e=vec2(p.y-.012,p.z+.012);float r=length(e);c=mix(wh*.55,red,step(.0165,r));c*=mix(.2,1.,smoothstep(.0003,.0012,abs(r-.0165)));ro=.22;if(r<.0075){c=vec3(.10);f0=vec3(.42);ro=.34;if(abs(e.x*.8+e.y*.6)<.0011)c=f0=vec3(.01);}c*=mix(.25,1.,smoothstep(.0003,.0012,abs(r-.0075)));}n=bump(vP,n,vn(q*260.)*.00002);}
  #elif K==12
   {c=vec3(.003,.004,.005);f0=vec3(.42,.45,.46);ro=.03;mir=1.;if(abs(vL.y-.010+.18*max(vL.z+.05,0.))>.0475){c=vec3(.010);f0=vec3(.04);ro=.4;mir=0.;}n=bump(vP,n,fbm(q*16.)*.0002);}
  #endif
   vec3 o=shade(c,f0,ro,vP,n,ng,v,vE,ao,mat4(vec4(l0,0.),vec4(l1,0.),vec4(l2,0.),vec4(l3,0.)),mir);
  #if K==12
   {vec2 d=vL.xy*vec2(1.,1.)+vL.z*vec2(.3,0.);vec2 i=floor(d*230.),h=h22(i);float r=length(fract(d*230.)-.3-.4*h);if(mir>.5&&h.x>.80&&r<.14)o=mix(o,vec3(.45)*uLit*l2,.5);}
  #endif
   gl_FragColor=vec4(o,1.);}` });

const AR0 = ASSETS.arm;

// ---- the driver: a generated model with real cloth folds, bent by bones. aW = upper arm, forearm, head, right side; for the glove aW.x = gauntlet.
// aE = how much of each open window reaches the point (0..2), aN.w = occlusion
const G_MAN = `attribute vec4 aN,aW,aE;uniform mat4 uB[5];varying vec2 vU;varying vec4 vW;
  void man(out vec4 p,out vec3 n){vec4 q=vec4(position,1.);p=q;n=aN.xyz;
  #if MAN==1
   mat4 U=aW.w>.5?uB[2]:uB[0],F=aW.w>.5?uB[3]:uB[1];float f=min(aW.y,aW.x),u=aW.x-f,h=aW.z;p=q*(1.-u-f-h)+U*q*u+F*q*f+uB[4]*q*h;n=n*(1.-u-f-h)+mat3(U)*n*u+mat3(F)*n*f+mat3(uB[4])*n*h;
  #else
   p=mix(q,uB[0]*q,aW.x);n=mix(n,mat3(uB[0])*n,aW.x);
  #endif
   p=modelMatrix*p;n=mat3(modelMatrix)*n;vU=uv;vW=aW;}`;
const G_TBN = `
  vec3 tbn(vec3 P,vec3 n,vec2 uv,vec2 m){vec3 a=dFdx(P),b=dFdy(P),r1=cross(b,n),r2=cross(n,a);vec2 da=dFdx(uv),db=dFdy(uv);vec3 T=r1*da.x+r2*db.x,B=-(r1*da.y+r2*db.y);float k=max(dot(T,T),dot(B,B));if(k<1e-20)return n;k=inversesqrt(k);return normalize(T*k*m.x+B*k*m.y+n*sqrt(max(1.-dot(m,m),.05)));}`;
const manMat = (kind, uB, o = {}) => new THREE.ShaderMaterial({ defines: { MAN: kind }, uniforms: { ...cabU, uB: { value: uB }, uHide: { value: 0 }, map: { value: ASSETS.tex[kind === 1 ? 'driver_c' : 'glove_c'] }, nmap: { value: ASSETS.tex[kind === 1 ? 'driver_n' : 'glove_n'] }, word: { value: o.word ?? null }, uFA: { value: o.fa ?? new THREE.Matrix4() } }, vertexShader: G_WIN + G_MAN + `
  varying vec3 vP,vN,vV,vL;varying vec4 vE;varying float vA;varying vec3 l0,l1,l2,l3;
  void main(){vec4 w;vec3 n;man(w,n);n=normalize(n);vL=position;vP=w.xyz;vN=n;vA=aN.w;vV=cameraPosition-w.xyz;vE=aE*2.*winF(vP,n);mat4 L=winL();l0=L[0].rgb;l1=L[1].rgb;l2=L[2].rgb;l3=L[3].rgb;gl_Position=projectionMatrix*viewMatrix*w;}`, fragmentShader: G_NOISE + G_WIN + G_BUMP + G_TBN + `
  uniform sampler2D map,nmap,word;uniform float uHide;uniform mat4 uFA;varying vec3 vP,vN,vV,vL;varying vec4 vE,vW;varying float vA;varying vec2 vU;varying vec3 l0,l1,l2,l3;
  void main(){if(uHide>.5&&vW.z>.4)discard;vec3 ng=normalize(vN),v=normalize(vV),c=texture2D(map,vU).rgb,m=texture2D(nmap,vU).rgb;{float yl=dot(c.rgb,vec3(.3,.6,.1));c.rgb=mix(vec3(yl),c.rgb,.72);c.rgb*=mix(1.,.50,smoothstep(.10,.45,yl));}vec2 mn=m.xy*2.-1.;float px=length(fwidth(vL)),ro=.92,mir=0.,ao=vA;vec3 f0=vec3(.022),n;vec3 aw=abs(ng);vec2 q=aw.y>max(aw.x,aw.z)?vL.xz:aw.x>aw.z?vL.zy:vL.xy;float f=clamp(1.3-px*900.,0.,1.);
  #if MAN==1
   if(vW.z>.5){ // helmet: lacquer, and a mirrored visor
    vec3 p=vL-vec3(${AR0.head.map(x => x.toFixed(4)).join(',')});n=tbn(vP,ng,vU,mn*.6);float d=max(c.r,max(c.g,c.b));float lens=smoothstep(.42,.58,vW.w),pl=smoothstep(-.012,-.022,p.z+.35*max(p.y-.02,0.))*smoothstep(.048,.044,p.y)*step(-.055+.42*(p.z+.10),p.y)*(1.-lens);float bolt=pl*smoothstep(.035,.09,d);{float rd=smoothstep(.3,.6,(c.r-c.g)/(c.r+.02)),gr=fbm(q*16.),sc=smoothstep(.90,1.,vn(vec2(q.x*40.+q.y*24.,q.y*620.)));c=mix(vec3(dot(c,vec3(.33)))*.075+.006,c*vec3(.30,.16,.17),rd)*(.60+.75*gr)+.018*sc;}f0=vec3(mix(.045,.085,pl*(1.-bolt)));ro=mix(.24,.50,smoothstep(.35,.8,m.z))+.14*fbm(q*22.);ro=mix(ro,.30,bolt);mir=1.-.6*bolt;n=normalize(mix(n,ng,lens));c=mix(c,vec3(.003,.004,.005),lens);f0=mix(f0,vec3(.34,.37,.38),lens);ro=mix(ro,.03,lens);
   }else{float red=smoothstep(.35,.6,(c.r-max(c.g,c.b))/(c.r+.02));n=tbn(vP,ng,vU,mn*1.15);float w=sin(q.x*4200.)*sin(q.y*4200.);n=bump(vP,n,w*.00005*f*(1.-red)+red*(sin(q.y*1500.+q.x*900.)*.00006*f));c=pow(c,vec3(.88))*vec3(1.16,1.20,1.25);c*=.86+.14*w*f+.20*fbm(q*30.);c=mix(c,vec3(.23,.014,.018)*(.55+.9*c.r),red);ro=mix(.92,.72,red);
    if(vW.x>.3&&vW.w>.5){vec3 p=(uFA*vec4(vL,1.)).xyz;vec2 s=p.xy/-p.z*987.-vec2(-428.,-371.);s=vec2(s.x*.951-s.y*.309,s.x*.309+s.y*.951);vec2 u=s/vec2(172.,44.)+.5;if(u.x>0.&&u.x<1.&&u.y>0.&&u.y<1.){vec4 k=texture2D(word,u);c=mix(c,vec3(.05,.36,.37),k.r*.8);}}
   }
  #else
   n=tbn(vP,ng,vU,mn*1.1);float g=vn(q*1300.);n=bump(vP,n,g*.00006*f);{float gd=smoothstep(.34,.66,fbm(q*24.+3.));c=mix(vec3(dot(c,vec3(.33))),c,.45);c*=mix(1.02,.60,gd)*(.80+.4*fbm(q*46.));}ro=.88;f0=vec3(.025);
  #endif
   gl_FragColor=vec4(shade(c,f0,ro,vP,n,ng,v,vE,ao,mat4(vec4(l0,0.),vec4(l1,0.),vec4(l2,0.),vec4(l3,0.)),mir),1.);}` });

function tube(a, b, r, mat, seg = 10) { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, seg), mat); place(m, A, B); return m; }
const UPV = new THREE.Vector3(0, 1, 0), tmpD = new THREE.Vector3();
function place(m, A, B) { tmpD.subVectors(B, A); const l = tmpD.length(); m.position.addVectors(A, B).multiplyScalar(.5); m.quaternion.setFromUnitVectors(UPV, tmpD.multiplyScalar(1 / l)); m.scale.y = l; }
const ellipsoid = (r, p, mat, n = 20) => { const m = new THREE.Mesh(new THREE.SphereGeometry(1, n, Math.max(8, n * .7 | 0)), mat); m.scale.set(...r); m.position.set(...p); return m; };
const box = (s, p, mat, r = 0) => { let g; if (r) { const sh = new THREE.Shape(), w = s[0] / 2 - r, h = s[1] / 2 - r; sh.absarc(w, h, r, 0, 1.5708); sh.absarc(-w, h, r, 1.5708, 3.1416); sh.absarc(-w, -h, r, 3.1416, 4.7124); sh.absarc(w, -h, r, 4.7124, 6.2832); g = new THREE.ExtrudeGeometry(sh, { depth: s[2] - r, bevelSize: r * .5, bevelThickness: r * .5, bevelSegments: 3, curveSegments: 5 }); g.translate(0, 0, -s[2] / 2 + r * .5); } else g = new THREE.BoxGeometry(...s); const m = new THREE.Mesh(g, mat); m.position.set(...p); return m; };

// ---- windscreen: rain that the wind smears outwards, small beads that come back after each pass of the blade
const glassU = { uExt: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uW: { value: 0 }, uFlow: { value: 0 }, uSpd: { value: 0 }, uOnly: { value: 0 } };
const glassMat = new THREE.ShaderMaterial({ uniforms: glassU, side: THREE.DoubleSide, vertexShader: `attribute vec2 aG;varying vec2 g;void main(){g=aG;gl_Position=projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.);}`, fragmentShader: G_NOISE + `
  uniform sampler2D uExt;uniform vec2 uRes;uniform float uW,uFlow,uSpd,uOnly;varying vec2 g;const float WL=${WL.toFixed(4)};
  const float A0=${WIPE.a0.toFixed(4)},A1=${WIPE.a1.toFixed(4)},TT=${WIPE.T.toFixed(3)};const vec2 PV=vec2(${WIPE.x.toFixed(4)},${WIPE.y.toFixed(4)});
  float dry(vec2 p,out float inside){vec2 d=p-PV;float r=length(d),a=atan(d.y,d.x);inside=smoothstep(${WIPE.r0.toFixed(3)},${(WIPE.r0 + .012).toFixed(3)},r)*smoothstep(${WIPE.r1.toFixed(3)},${(WIPE.r1 - .006).toFixed(3)},r)*smoothstep(A0-.02,A0,a)*smoothstep(A1+.02,A1,a);float q=clamp((a-A0)/(A1-A0),0.,1.);float c=acos(1.-2.*q)/6.28318;float P=TT*2.;return min(fract(uW-c),fract(uW-1.+c))*P;}
  // beads: xy = place inside the bead, z = cover, w = radius. p runs along the air flow (y outwards)
  vec4 beads(vec2 p,float c,float since,float seed,float dens,float len){vec2 z=p/c;z.y/=len;vec2 id=floor(z);vec4 o=vec4(0.);for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){vec2 k=id+vec2(float(j),float(i)),h=h22(k+seed),h2=h22(k+seed+91.);if(h2.x>dens)continue;float age=since-h2.y*TT*2.6;if(age<0.)continue;
     float R=(.07+.30*h.x*h.x*h.y)*min(1.,.4+age*2.);vec2 e=z-k-vec2(.25+.5*h.x,.25+.5*h.y);e.y*=len;e.x+=R*.45*sin(e.y/R*1.3+h.x*20.);float st=1.+step(.55,h2.y)*uSpd*2.6*h.y;e.y/=st;float d=length(e)/R;if(d<1.){float m=smoothstep(1.,.80,d);if(m>o.z)o=vec4(e/R,m,R*c);}}return o;}
  // thin trails left by beads that were blown along
  float trails(vec2 p,float w,float seed,float dens,out float side){float x=p.x/w,i=floor(x);vec2 h=h22(vec2(i,seed));float y=p.y*(2.2+3.*h.x)-uFlow*(1.2+2.*h.y)+h.y*9.;float j=floor(y);vec2 k=h22(vec2(i*3.1+j*7.7,seed+5.));float f=fract(y);float wob=(vn(vec2(p.y*38.+h.x*40.,i))-.5)*.55;side=(fract(x)-.5-(k.x-.5)*.4-wob)/.16;float on=step(k.y,dens)*smoothstep(0.,.12,f)*smoothstep(1.,.35,f);float br=smoothstep(.35,.62,vn(vec2(p.y*150.,i*3.+j)));return on*br*smoothstep(1.,.5,abs(side));}
  void main(){vec2 uv=gl_FragCoord.xy/uRes;float in_;float t=dry(g,in_);float since=mix(40.,t,in_);
   float hw=.70-.1524*g.y;vec2 cd=vec2(max(abs(g.x)-(hw-.075),0.),max(abs(g.y-WL*.5)-(WL*.5-.075),0.));float ed=.075-length(cd);if(cd.x<=0.&&cd.y<=0.)ed=min(hw-abs(g.x),min(g.y,WL-g.y));if(ed<-.004)discard;
   vec2 o=g-vec2(.02,-.42);float rr0=length(o);vec2 p=vec2(atan(o.x,o.y)*.80,rr0);vec2 mv=vec2(0.,uFlow*.35*(1.-in_));
   vec4 a=beads(p-mv,.018,since,3.,mix(.24,.07,in_),1.6),b=beads(p-mv*.5,.0105,since,17.,mix(.36,.22,in_),1.3),c=beads(p,.0055,since,29.,mix(.30,.26,in_),1.);vec4 d=a.z>.0?a:(b.z>0.?b:c);
   float s1,s2;float tr=trails(p,.0085,2.,.24*uSpd+.04,s1),t2=trails(p+3.3,.0045,8.,.22*uSpd,s2);if(t2>tr){tr=t2;s1=s2;}tr*=(1.-in_);
   vec2 w=g-PV;float ra=length(w);float arc=smoothstep(.62,.80,vn(vec2(ra*230.,1.7)))*.7+smoothstep(.70,.9,vn(vec2(ra*60.,4.7)));float smear=in_*arc*(.10+.9*exp(-t*2.2));float film=in_*exp(-t*5.)*.8;
   vec2 wf=(vec2(vn(p*vec2(46.,150.)-mv*60.),vn(p*vec2(46.,150.)-mv*60.+31.))-.5)*(1.-in_);vec3 far=textureLod(uExt,uv+wf*vec2(.010,.013)+vec2(s1*tr*.004,0.)+normalize(w+1e-5)*smear*.002,.15+film*2.6+smear*1.3+(1.-in_)*.55).rgb;vec3 sky=textureLod(uExt,vec2(uv.x*.7+.17,.88),6.).rgb,mid=textureLod(uExt,vec2(uv.x,.50),6.).rgb;
   vec3 base=far+sky*(.012+.030*film+.035*smear+.012*(1.-in_));float bright=max(dot(sky,vec3(.33)),.18);
   if(tr>0.){vec3 s=textureLod(uExt,clamp(uv+vec2(-s1*.05,.03),.01,.99),2.5).rgb;base=mix(base,mix(s,sky*1.25,smoothstep(-.2,-.9,s1)*.8),tr*.75);}
   vec3 col=base;if(d.z>0.){vec2 r=d.xy;float l=clamp(1.5+log2(d.w*900.),0.,4.);vec3 s=textureLod(uExt,clamp(uv-r*vec2(.10,.16),.01,.99),l).rgb;float e=dot(r,r);vec3 up=mix(mid*.45,sky*1.25,smoothstep(.35,-.55,r.y));s=mix(s,up,.72)*(1.-.60*smoothstep(.55,1.,e)*smoothstep(-.4,.8,r.y));s+=bright*1.1*smoothstep(.30,.0,length(r-vec2(-.22,-.42)));col=mix(base,s,d.z*.95);}
   if(uOnly>.5){float m=max(d.z*(.40+.6*smoothstep(.2,1.,dot(d.xy,d.xy))),max(tr*.8,smear*.05));col=mix(vec3(.003,.008,.012),vec3(.30,.95,.92),m);}
   col*=mix(.30,1.,smoothstep(.0,.030,ed));col*=mix(vec3(.55,.62,.64),vec3(1.),smoothstep(.02,.085,WL-g.y));gl_FragColor=vec4(col*vec3(.94,.97,.95),1.);}` });

function buildCar() {
  const cab = new THREE.Scene(), C = ASSETS.cabin, add = (...m) => { for (const x of m) cab.add(x); return m[0]; };
  const M = { black: cabMat([.027, .027, .030], { ro: .42, kind: 1 }), rubber: cabMat([.022, .022, .023], { ro: .75, kind: 1 }), metal: cabMat([.10, .10, .105], { ro: .46, f0: [.20, .20, .21], kind: 2 }), dark: cabMat([.030, .031, .035], { ro: .50, f0: [.075, .075, .08], kind: 2 }), red: cabMat([.36, .012, .012], { ro: .22 }), yellow: cabMat([.62, .36, .015], { ro: .6 }), blue: cabMat([.03, .08, .30], { ro: .3 }), suede: cabMat([.042, .040, .038], { ro: .95, kind: 1 }), white: cabMat([.5, .5, .48], { ro: .5 }) };

  // glass as a grid so that the picture behind stays exact
  { const N = 12, p = [], g = [], ix = []; for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) { const v = i / N, w = .71 - .125 * v, x = mix(-w, w, j / N); p.push(x, mix(.905, 1.43, v), mix(-.93, -.30, v)); g.push(x, v * WL); if (i < N && j < N) { const o = i * (N + 1) + j; ix.push(o, o + 1, o + N + 1, o + 1, o + N + 2, o + N + 1); } } const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); G.setAttribute('aG', new THREE.Float32BufferAttribute(g, 2)); G.setIndex(ix); add(new THREE.Mesh(G, glassMat)); }

  for (const n of ['dash', 'shell', 'cage', 'seal', 'seat']) { const m = new THREE.Mesh(C[n].g, sculptMat(n, { baked: 1 })); m.frustumCulled = false; add(m); }

  // switch panel on the console
  const pan = new THREE.Group(); pan.position.set(.055, .660, -.430); pan.rotation.x = -.30; cab.add(pan); pan.add(box([.176, .262, .010], [0, .002, .011], M.dark, .010)); const PW = .168, PH = .254;
  { const lab = canvasTex(1008, 1524, (g, w, h) => { const S = 6000, X = x => (x + PW / 2) * S, Y = y => (PH / 2 - y) * S; g.fillStyle = '#4a4d50'; g.fillRect(0, 0, w, h); for (let i = 0; i < 5200; i++) { g.fillStyle = `rgba(${Math.random() < .5 ? '255,255,255' : '0,0,0'},${Math.random() * .05})`; g.fillRect(Math.random() * w, Math.random() * h, 90, 1.5); } for (let i = 0; i < 46; i++) { g.strokeStyle = `rgba(210,214,216,${Math.random() * .28})`; g.lineWidth = 1 + Math.random() * 1.5; const x = Math.random() * w, y = Math.random() * h, a = Math.random() * 6.28, l = 12 + Math.random() * 70; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); }
      g.fillStyle = '#d8dcdc'; g.textAlign = 'center'; g.font = 'bold 44px Arial'; const t = (s, x, y) => g.fillText(s, X(x), Y(y)); t('IGN', -.056, .052); t('START', -.004, .052); t('MASTER', .052, .052); g.strokeStyle = '#b9bebf'; g.lineWidth = 4; g.beginPath(); g.roundRect(X(-.078), Y(.030), .156 * S, .098 * S, 40); g.stroke(); });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(PW, PH), cabMat([1, 1, 1], { tex: lab, lit: 1, ro: .42 })); m.position.z = .0166; pan.add(m); }
  for (const x of [-.078, .078]) for (const y of [-.118, .120]) pan.add(tube([x, y, .016], [x, y, .0200], .0052, M.metal, 6));
  const Zp = .0165; pan.add(tube([-.056, .084, Zp], [-.056, .084, Zp + .004], .0125, M.metal, 6), tube([-.056, .084, Zp], [-.056, .097, Zp + .026], .0036, M.metal, 12), ellipsoid([.0058, .0072, .0058], [-.056, .0985, Zp + .028], M.metal, 14)); { const ring = new THREE.Mesh(new THREE.TorusGeometry(.0165, .0030, 10, 36), M.metal); ring.position.set(-.004, .084, Zp + .003); pan.add(ring, tube([-.004, .084, Zp], [-.004, .084, Zp + .006], .0155, M.black, 32)); }
  pan.add(tube([.052, .084, Zp], [.052, .084, Zp + .006], .0215, M.dark, 36), tube([.052, .084, Zp], [.052, .084, Zp + .017], .0165, M.red, 36), ellipsoid([.0165, .0165, .0045], [.052, .084, Zp + .017], M.red, 30));
  { const ic = ['LIGHT', 'WIPER', 'FAN', 'FOG', 'PUMP', 'HORN', 'HEAT', 'ALS'], on = [1, 1, 0, 0, 1, 0, 1, 0]; for (let i = 0; i < 8; i++) { const x = -.057 + (i % 4) * .038, y = .004 - (i / 4 | 0) * .046; pan.add(box([.028, .026, .009], [x, y, Zp + .003], M.rubber, .006)); const t = canvasTex(168, 156, (g, w, h) => { g.fillStyle = '#17181a'; g.fillRect(0, 0, w, h); g.fillStyle = '#e4e8e8'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = 'bold 40px Arial'; g.fillText(ic[i], w / 2, h / 2 + 6); }), m = new THREE.Mesh(new THREE.PlaneGeometry(.022, .0204), cabMat([1, 1, 1], { tex: t, lit: 1, ro: .7 })); m.position.set(x, y, Zp + .0090); pan.add(m); pan.add(box([.0085, .0030, .003], [x, y + .0188, Zp + .001], on[i] ? cabMat([.02, .1, .02], { glow: [.16, .95, .10] }) : M.black)); } }
  pan.add(tube([0, -.092, Zp], [0, -.092, Zp + .030], .0150, M.metal, 28), tube([0, -.092, Zp + .030], [0, -.092, Zp + .034], .0132, M.metal, 28)); for (let i = 0; i < 22; i++) { const a = i * .2856; pan.add(tube([Math.cos(a) * .0152, -.092 + Math.sin(a) * .0152, Zp + .003], [Math.cos(a) * .0152, -.092 + Math.sin(a) * .0152, Zp + .028], .0010, M.dark, 5)); }

  // passenger side: braided grab loop on two studs, fuse block, air vent
  { const c = new THREE.CatmullRomCurve3([[.300, .728, -.452], [.298, .690, -.430], [.318, .640, -.418], [.362, .618, -.412], [.408, .640, -.416], [.424, .690, -.428], [.404, .732, -.440], [.372, .742, -.452]].map(p => new THREE.Vector3(...p))), m = new THREE.Mesh(new THREE.TubeGeometry(c, 90, .0052, 12), new THREE.ShaderMaterial()); m.material = cabMat([.20, .20, .205], { ro: .38, f0: [.42, .42, .43], kind: 2 }); add(m); }
  for (const [x, y, z] of [[.300, .735, -.462], [.372, .745, -.462]]) add(tube([x, y, z - .02], [x, y, z + .016], .0105, M.metal, 20), tube([x, y, z + .016], [x, y, z + .022], .0072, M.dark, 6));
  { const t = canvasTex(400, 120, (g, w, h) => { g.fillStyle = '#3b3d40'; g.fillRect(0, 0, w, h); for (let i = 0; i < 5; i++) { g.fillStyle = ['#8d3a30', '#a9a9a2', '#8b7a35', '#a9a9a2', '#4f6a8a'][i]; g.fillRect(18 + i * 75, 26, 56, 68); g.fillStyle = '#17181a'; g.font = 'bold 30px Arial'; g.textAlign = 'center'; g.fillText(['30', '10', '20', '10', '15'][i], 46 + i * 75, 70); } }); add(box([.078, .026, .014], [.215, .742, -.468], M.black, .004)); const m = add(new THREE.Mesh(new THREE.PlaneGeometry(.072, .0215), cabMat([1, 1, 1], { tex: t, lit: 1, ro: .5 }))); m.position.set(.215, .742, -.4595); }
  { const v = new THREE.Group(); v.position.set(.615, .715, -.482); v.rotation.set(-.10, -.10, 0); cab.add(v); v.add(box([.128, .066, .010], [0, 0, 0], M.black, .010)); const hole = new THREE.Mesh(new THREE.PlaneGeometry(.112, .050), cabMat([.002, .002, .002], { ro: 1 })); hole.position.z = .0062; v.add(hole); for (let i = 0; i < 5; i++) { const s = box([.112, .0065, .0022], [0, -.019 + i * .0095, .0105], M.black); s.rotation.x = .6; v.add(s); } v.add(box([.0035, .050, .006], [-.02, 0, .0085], M.black)); }
  add(tube([.475, .715, -.475], [.475, .715, -.458], .0085, M.metal, 6)); add(tube([-.085, .752, -.482], [-.085, .752, -.468], .0065, M.metal, 6));

  // steering wheel: suede rim, dished three-arm plate, screen fixed to the column
  const col = new THREE.Group(); col.position.set(-.385, .865, -.335); col.rotation.x = -.36; cab.add(col); const wheel = new THREE.Group(); col.add(wheel); const RR = .168;
  wheel.add(new THREE.Mesh(new THREE.TorusGeometry(RR, .0150, 22, 120), M.suede)); { const t = new THREE.Mesh(new THREE.TorusGeometry(RR, .0156, 22, 14, .125), M.yellow); t.rotation.z = 1.5708 - .0625; wheel.add(t); } { const seam = new THREE.Mesh(new THREE.TorusGeometry(RR - .0146, .0014, 6, 160), M.dark); seam.position.z = .002; wheel.add(seam); }
  { const s = new THREE.Shape(), A = [0, Math.PI, 1.5 * Math.PI]; const pt2 = []; const arm = (a, w0, w1) => { const c = Math.cos(a), n = Math.sin(a), P = (r, o) => [c * r - n * o, n * r + c * o]; pt2.push(P(.052, -w0), P(.090, -w1), P(RR - .006, -w1 * .92), P(RR - .006, w1 * .92), P(.090, w1), P(.052, w0)); }; arm(0, .040, .0165); arm(Math.PI, .040, .0165); arm(1.5 * Math.PI, .036, .0185); const pts = pt2.map(q => new THREE.Vector2(...q)); s.setFromPoints(pts); // smooth hull between the arms
    s.curves.length = 0; s.moveTo(...pt2[0]); const seq = [...pt2.slice(1, 6), ['q', .040, .058, 0, .058], ['q', -.040, .058, ...pt2[6]], ...pt2.slice(7, 12), ['q', -.050, -.050, ...pt2[12]], ...pt2.slice(13, 18), ['q', .050, -.050, ...pt2[0]]]; for (const q of seq) q[0] === 'q' ? s.quadraticCurveTo(q[1], q[2], q[3], q[4]) : s.lineTo(...q);
    const hole = (x, y, r) => { const h = new THREE.Path(); h.absarc(x, y, r, 0, 6.2832, true); s.holes.push(h); }; hole(0, 0, .0235); for (const a of A) for (const [r, q] of [[.086, .0092], [.110, .0078], [.131, .0064]]) hole(Math.cos(a) * r, Math.sin(a) * r, q);
    const g = new THREE.ExtrudeGeometry(s, { depth: .0035, bevelSize: .0010, bevelThickness: .0010, bevelSegments: 2, curveSegments: 26 }), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const r = Math.hypot(p.getX(i), p.getY(i)); p.setZ(i, p.getZ(i) - .030 * (1 - sstep(.078, .150, r)) - .003); } wheel.add(new THREE.Mesh(creased(g, 32), M.dark)); }
  wheel.add(tube([0, 0, -.075], [0, 0, -.034], .034, M.dark, 36), tube([0, 0, -.045], [0, 0, -.0335], .0225, M.black, 32)); { const r = new THREE.Mesh(new THREE.TorusGeometry(.0245, .0022, 10, 40), M.metal); r.position.z = -.0285; wheel.add(r); } for (let i = 0; i < 6; i++) { const a = i * 1.0472 + .52, x = Math.cos(a) * .036, y = Math.sin(a) * .036; wheel.add(tube([x, y, -.029], [x, y, -.0245], .0044, M.metal, 16), tube([x, y, -.0246], [x, y, -.0242], .0024, M.black, 6)); }
  for (const s of [-1, 1]) { const b = (x, y, m, r = .0072) => wheel.add(tube([x, y, -.018], [x, y, -.010], r + .0028, M.dark, 24), tube([x, y, -.018], [x, y, -.0055], r, m, 24), ellipsoid([r, r, .0018], [x, y, -.0055], m, 18)); b(s * .062, .034, s < 0 ? M.red : M.blue); b(s * .062, -.030, s < 0 ? M.white : M.yellow, .0058); }
  for (const s of [-1, 1]) { const q = new THREE.Shape(); q.moveTo(.040, -.018); q.lineTo(.108, -.014); q.quadraticCurveTo(.128, .010, .118, .052); q.quadraticCurveTo(.100, .062, .086, .046); q.lineTo(.040, .018); q.closePath(); const g = new THREE.Mesh(new THREE.ExtrudeGeometry(q, { depth: .0025, bevelSize: .0008, bevelThickness: .0008, bevelSegments: 1 }), M.metal); g.scale.x = s; g.position.z = -.052; wheel.add(g); }
  { const t = canvasTex(256, 128, (g, w, h) => { g.fillStyle = '#26282b'; g.fillRect(0, 0, w, h); g.fillStyle = '#e8ecec'; g.font = 'italic 900 66px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('R27', w / 2, h / 2); }), m = new THREE.Mesh(new THREE.PlaneGeometry(.026, .013), cabMat([1, 1, 1], { tex: t, lit: 1, ro: .4, f0: [.2, .2, .2] })); m.position.set(0, -.054, -.0278); wheel.add(m); }
  col.add(tube([0, 0, -.06], [0, -.01, -.42], .026, M.dark, 24), box([.090, .075, .10], [0, -.005, -.155], M.black, .012));
  const dc = document.createElement('canvas'); dc.width = 640; dc.height = 416; const dg = dc.getContext('2d'), dt = new THREE.CanvasTexture(dc); dt.anisotropy = 8; dt.generateMipmaps = true; dt.minFilter = THREE.LinearMipmapLinearFilter;
  const disp = new THREE.Group(); disp.position.set(.012, .092, -.062); disp.rotation.set(.10, .10, 0); col.add(disp); disp.add(box([.128, .090, .020], [0, 0, -.011], M.black, .008), tube([0, -.03, -.02], [0, -.09, -.06], .009, M.dark)); { const s = new THREE.Mesh(new THREE.PlaneGeometry(.112, .0728), cabMat([1, 1, 1], { tex: dt })); s.position.z = .0052; disp.add(s); }

  // the driver: body with helmet on five bones, and a pair of gloves closed round the rim
  const word = canvasTex(1024, 256, (g, w, h) => { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.font = '900 150px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('RALLY 27', w / 2, h / 2 + 8); });
  const AR = ASSETS.arm, V3 = a => new THREE.Vector3(...a), basis = (x, y) => { const z = x.clone().cross(y).normalize(); return new THREE.Matrix4().makeBasis(x, y, z); }, NECK = V3(AR.neck), NECKI = new THREE.Matrix4().makeTranslation(NECK.clone().negate()), uB = [0, 1, 2, 3, 4].map(() => new THREE.Matrix4());
  const bones = (S, E, W) => { const u = E.clone().sub(S).normalize(), f = W.clone().sub(E).normalize(), x = u.clone().cross(f).normalize(); return [basis(x, u.negate()).setPosition(S), basis(x, f.negate()).setPosition(E)]; };
  const head = { visible: true }, WRh = V3(AR.WR), WAh = V3(AR.WA), manM = manMat(1, uB, { word, fa: new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-.138, .160, 0, 'YXZ')).setPosition(.100, 1.205, .525).invert() }), man = add(new THREE.Mesh(ASSETS.man.body, manM)); man.frustumCulled = false;
  const hands = [-1, 1].map(side => { const uG = [new THREE.Matrix4(), ...uB.slice(1)], h = new THREE.Mesh(ASSETS.man[side > 0 ? 'gloveR' : 'gloveL'], manMat(2, uG)), [S, E, W] = AR.arms[side].map(V3), rest = bones(S, E, W).map(m => m.invert()); h.frustumCulled = false; h.matrixAutoUpdate = false; cab.add(h); return { side, h, uG, rest, sh: S }; });
  const w0 = new THREE.Vector3(), e0 = new THREE.Vector3(), d0 = new THREE.Vector3(), pole = new THREE.Vector3(), f0 = new THREE.Vector3(), Mr = new THREE.Matrix4(), Mt = new THREE.Matrix4(), Ms = new THREE.Matrix4(), qs = new THREE.Quaternion(), eu = new THREE.Euler();
  function pose(ang, body) { wheel.rotation.z = ang; cab.updateMatrixWorld(); manM.uniforms.uHide.value = head.visible ? 0 : 1; uB[4].makeRotationFromEuler(eu.set(body.nod, body.yaw - .06, body.tilt)).setPosition(NECK.x + body.sx, NECK.y + body.sy, NECK.z).multiply(NECKI);
    for (const H of hands) { const a = H.side > 0 ? AR.aR : Math.PI - AR.aL, { L1, L2 } = AR; let dl = 0; Mr.makeRotationZ(a).setPosition(Math.cos(a) * RR, Math.sin(a) * RR, 0); const base = new THREE.Matrix4().multiplyMatrices(wheel.matrixWorld, Mr); if (H.side < 0) base.multiply(Ms.makeScale(1, -1, 1)); Mt.copy(base).invert();
      for (let it = 0; it < 5; it++) { H.h.matrix.copy(base).multiply(Mr.makeRotationY(dl)); w0.copy(WRh).applyMatrix4(H.h.matrix); d0.subVectors(w0, H.sh); const D_ = Math.min(d0.length(), L1 + L2 - .004), q = d0.normalize(), al = (L1 * L1 - L2 * L2 + D_ * D_) / (2 * D_), hh = Math.sqrt(Math.max(0, L1 * L1 - al * al)); pole.set(H.side * .42 + (body.el || 0), -.91, 0); pole.addScaledVector(q, -pole.dot(q)).normalize(); e0.copy(H.sh).addScaledVector(q, al).addScaledVector(pole, hh);
        if (it < 4) { f0.subVectors(e0, w0).transformDirection(Mt); dl += (clamp(Math.atan2(f0.x, f0.z), -.9, .75) - dl) * .8; } }
      H.h.matrixWorldNeedsUpdate = true; f0.subVectors(e0, w0).normalize(); Mr.copy(H.h.matrix).invert(); f0.transformDirection(Mr); qs.setFromUnitVectors(WAh, f0); H.uG[0].makeRotationFromQuaternion(qs).setPosition(d0.copy(WRh).applyQuaternion(qs).negate().add(WRh));
      const B = bones(H.sh, e0, w0), k = H.side > 0 ? 2 : 0; uB[k].multiplyMatrices(B[0], H.rest[0]); uB[k + 1].multiplyMatrices(B[1], H.rest[1]); } cab.updateMatrixWorld(); }

  // wiper: arm, linkage and blade on the outside of the glass
  const wip = new THREE.Group(), gy = new THREE.Vector3(0, .525 / WL, .63 / WL), gz = new THREE.Vector3().crossVectors(new THREE.Vector3(1, 0, 0), gy); wip.matrixAutoUpdate = false; const wm = new THREE.Matrix4().makeBasis(new THREE.Vector3(1, 0, 0), gy, gz.clone().negate()), wr = new THREE.Matrix4(); cab.add(wip); { const s = WIPE.r0, e = WIPE.r1, m = (s + e) / 2; wip.add(tube([0, .0, .020], [.13, .016, .024], .0085, M.black, 10), tube([.13, .016, .024], [m, .003, .024], .0052, M.black, 10), box([e - s, .0060, .010], [m, 0, .005], M.rubber), box([e - s - .06, .0036, .005], [m, .0, .012], M.metal)); for (const k of [-.19, .19]) wip.add(tube([m, .003, .023], [m + k, 0, .013], .0036, M.black, 8)); wip.add(ellipsoid([.018, .018, .014], [0, 0, .016], M.black, 16)); }
  function wipe(ph) { glassU.uW.value = ph; const q = .5 - .5 * Math.cos(ph * 2 * Math.PI), a = mix(WIPE.a0, WIPE.a1, q); wr.makeRotationZ(a); Mt.makeBasis(new THREE.Vector3(1, 0, 0), gy, gz).setPosition(WIPE.x, .905 + gy.y * WIPE.y, -.93 + gy.z * WIPE.y).multiply(wr); wip.matrix.copy(Mt).multiply(Ms.makeScale(1, 1, 1)); }

  let last = ''; function display(car) { const kmh = Math.round(Math.abs(car.vx) * 3.6), led = Math.floor(clamp((car.rpm - 3400) / 3600) * 10), g = car.vx < -.5 ? 'R' : car.gear, k = `${kmh}|${led}|${g}`; if (k === last) return; last = k; const c = dg; c.setTransform(2, 0, 0, 2, 0, 0); c.fillStyle = '#07090b'; c.fillRect(0, 0, 320, 208); for (let i = 0; i < 10; i++) { c.fillStyle = i < led ? (i < 5 ? '#35e04a' : i < 8 ? '#ffb020' : '#ff3020') : '#12181a'; c.fillRect(12 + i * 30, 8, 24, 10); }
    c.fillStyle = '#f4f8f8'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = '900 158px Arial'; c.fillText(g, 74, 122); c.fillStyle = '#4c5d66'; c.fillRect(146, 32, 162, 78); c.fillRect(146, 120, 162, 78); c.fillStyle = '#f4f8f8'; c.textAlign = 'right'; c.font = '900 60px Arial'; c.fillText(kmh, 300, 80); c.fillText(88 + (car.lapT / 9 | 0) % 6, 300, 168); c.textAlign = 'left'; c.font = 'bold 19px Arial'; c.fillStyle = '#c3d2d7'; c.fillText('km/h', 154, 47); c.fillText('WATER °C', 154, 135); dt.needsUpdate = true; }

  // gear lever and handbrake
  const lever = (x, z, y, m, knob) => { const g = new THREE.Group(); g.position.set(x, .42, z); cab.add(g); g.add(tube([0, 0, 0], [0, y - .42, 0], .009, M.metal, 14)); g.add(knob ? ellipsoid([.023, .027, .023], [0, y - .42, 0], m, 26) : tube([0, y - .52, 0], [0, y - .41, 0], .0165, m, 20)); return g; }, gearL = lever(.02, -.10, .62, M.dark, true), hbL = lever(.115, -.13, .64, M.rubber, false); let lg = 1, kick = 0;
  const levers = car => { if (car.gear !== lg) { kick = car.gear > lg ? 1 : -1; lg = car.gear; } kick *= .86; gearL.rotation.x = kick * .22; hbL.rotation.x += ((car.hb > .3 ? .38 : 0) - hbL.rotation.x) * .3; };
  // ---- bare chassis for the outside and structure views
  const rig = new THREE.Group(), rigU = { ...airU, uStudio: { value: 0 } }, rm = (c, g = .3, tread = 0) => new THREE.ShaderMaterial({ defines: tread ? { TREAD: 1 } : {}, uniforms: { ...rigU, uC: { value: new THREE.Color(...c) }, uG: { value: g } }, side: THREE.DoubleSide, vertexShader: `varying vec3 vP,vN,vQ;void main(){vQ=position;vec4 w=modelMatrix*vec4(position,1.);vP=w.xyz;vN=mat3(modelMatrix)*(normal/vec3(dot(modelMatrix[0].xyz,modelMatrix[0].xyz),dot(modelMatrix[1].xyz,modelMatrix[1].xyz),dot(modelMatrix[2].xyz,modelMatrix[2].xyz)));gl_Position=projectionMatrix*viewMatrix*w;}`, fragmentShader: G_AIR + `uniform vec3 uC;uniform float uG,uStudio;varying vec3 vP,vN;
#ifdef TREAD
varying vec3 vQ;
#endif
void main(){vec3 n=normalize(vN),v=normalize(uCam-vP);if(dot(n,v)<0.)n=-n;vec3 c=uC*uC;
#ifdef TREAD
float R=length(vQ.yz),A=atan(vQ.y,vQ.z)*11.459;float k=abs(vQ.x);if(R>.305){float s=k>.055?A*1.+vQ.x*14.:A*1.+sign(vQ.x)*vQ.x*26.+.5;float g=smoothstep(.30,.42,abs(fract(s)-.5));c*=mix(1.,.18,g*step(.3135,R)+(1.-step(.3135,R))*g*.6);}else c*=1.+.35*smoothstep(.004,.0,abs(R-.285))+.25*smoothstep(.002,.0,abs(R-.215));
#endif
float up=.5+.5*n.y;vec3 r=reflect(-v,n);float fr=.04+.6*uG*pow(1.-max(dot(n,v),0.),4.);
    if(uStudio>.5){vec3 K=normalize(vec3(-.5,.8,.55)),B=normalize(vec3(.7,.35,-.7));vec3 o=c*(vec3(.16,.22,.27)*up+1.35*max(dot(n,K),0.)*vec3(1.,.96,.90)+.55*max(dot(n,B),0.)*vec3(.45,.75,.95))+uG*(pow(max(dot(r,K),0.),26.)*.75+pow(max(dot(r,B),0.),14.)*.35*vec3(.5,.8,1.))+fr*.25*vec3(.4,.65,.8);gl_FragColor=vec4(o,1.);}
    else{vec3 o=c*mix(vec3(.10,.11,.10),vec3(.82,.88,.92),up*up)+skyCol(vec3(r.x,abs(r.y),r.z))*fr*smoothstep(-.1,.5,r.y);gl_FragColor=vec4(airFog(o,vP),0.);}}` });
  const r = { tube: rm([.40, .47, .50], .5), body: rm([.24, .32, .35], .35), tyre: rm([.12, .12, .125], .1), rim: rm([.62, .64, .66], .8), front: rm([.98, .42, .08], .4), rear: rm([.10, .75, .66], .4), suit: rm([.32, .39, .43], .08), white: rm([.85, .87, .86], .6), visor: rm([.10, .20, .28], 1), belt: rm([.95, .38, .08], .1), dark: rm([.13, .15, .16], .4), disc: rm([.42, .43, .45], .9), tread: rm([.115, .115, .12], .12, 1), glove: rm([.86, .87, .85], .12) };
  const bodyG = new THREE.Group(); rig.add(bodyG); const bt = (a, b, w = .021, m = r.tube) => bodyG.add(tube(a, b, w, m)); const mir = f => { f(1); f(-1); };
  mir(s => { bt([.62 * s, .30, -.90], [.66 * s, .30, .95]); bt([.62 * s, .30, -.90], [.50 * s, .34, -1.55]); bt([.62 * s, .62, -.85], [.46 * s, .60, -1.55]); bt([.66 * s, .30, -.90], [.655 * s, .95, -.72]); bt([.655 * s, .95, -.72], [.555 * s, 1.42, -.20]); bt([.555 * s, 1.42, -.20], [.565 * s, 1.42, .62]); bt([.565 * s, 1.42, .62], [.66 * s, .30, .68]); bt([.565 * s, 1.42, .62], [.48 * s, .62, 1.62]); bt([.66 * s, .30, .68], [.48 * s, .40, 1.62]); bt([.66 * s, .62, -.80], [.66 * s, .62, .66]); bt([.66 * s, .62, .66], [.66 * s, .30, -.80], .017); bt([.48 * s, .40, 1.62], [.48 * s, .62, 1.62]); bt([.46 * s, .34, -1.55], [.46 * s, .60, -1.55]); bt([.655 * s, .95, -.72], [.46 * s, .60, -1.55]); bt([.60 * s, .36, -1.13], [.56 * s, .86, -1.13]); bt([.56 * s, .36, 1.34], [.55 * s, .92, 1.30]); });
  for (const [y, z, w] of [[.30, -.90, .62], [.95, -.72, .655], [1.42, -.20, .555], [1.42, .62, .565], [.30, .68, .66], [.62, 1.62, .48], [.40, 1.62, .48], [.60, -1.55, .46], [.34, -1.55, .46], [.86, -1.13, .56], [.92, 1.30, .55]]) bt([-w, y, z], [w, y, z]); bt([-.565, 1.42, .62], [.66, .30, .68], .018); bt([-.555, 1.42, -.2], [.565, 1.42, .62], .016);
  bodyG.add(box([1.24, .02, 1.65], [0, .285, -.05], r.body)); bodyG.add(box([.52, .36, .55], [0, .55, -1.20], r.dark, .03)); bodyG.add(box([.40, .07, .36], [0, .755, -1.20], r.body, .03)); for (let i = 0; i < 4; i++) bodyG.add(tube([-.12 + i * .08, .76, -1.02], [-.12 + i * .08, .60, -.93], .020, r.rim, 14)); bodyG.add(box([1.26, .16, .16], [0, .82, -.70], r.body, .03)); bodyG.add(box([.60, .26, .34], [0, .52, 1.12], r.dark, .04)); bodyG.add(tube([0, .33, -.9], [0, .33, 1.3], .035, r.rim)); bodyG.add(tube([.30, .32, .4], [.34, .32, 1.75], .032, r.rim));
  const sgeo = g => { const q = new THREE.BufferGeometry(); q.index = g.index; q.setAttribute('position', g.attributes.position); q.setAttribute('normal', g.attributes.aN); if (g.attributes.aX) q.setAttribute('aX', g.attributes.aX); return q; }, sm = (g, m, par = bodyG) => { const x = new THREE.Mesh(sgeo(g), m); x.frustumCulled = false; par.add(x); return x; };
  sm(C.seat.g, r.dark); const rigMan = (kind, B, g) => { const m = rm([.5, .5, .5], .22); m.defines.MAN = kind; Object.assign(m.uniforms, { uB: { value: B }, map: { value: ASSETS.tex[kind === 1 ? 'driver_c' : 'glove_c'] } }); m.vertexShader = G_MAN + 'varying vec3 vP,vN;void main(){vec4 w;man(w,vN);vP=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}'; m.fragmentShader = m.fragmentShader.replace('uniform vec3 uC;', 'uniform vec3 uC;uniform sampler2D map;varying vec2 vU;varying vec4 vW;').replace('vec3 c=uC*uC;', 'vec3 c=texture2D(map,vU).rgb*1.5;'); const x = new THREE.Mesh(g, m); x.frustumCulled = false; bodyG.add(x); return x; }; rigMan(1, uB, ASSETS.man.body);
  const twins = hands.map(H => { const h = rigMan(2, H.uG, H.h.geometry); h.matrixAutoUpdate = false; return [H, h]; });
  const sw = new THREE.Group(); sw.position.copy(col.position); sw.rotation.copy(col.rotation); const swr = wheel.clone(), paint = o => o.traverse(q => { if (q.isMesh) q.material = q.material === M.suede ? r.dark : q.material === M.yellow || q.material === M.red ? r.belt : q.material === M.black ? r.dark : r.rim; }); paint(swr); sw.add(swr); sw.add(box([.128, .090, .020], [.012, .092, -.073], r.dark, .008), tube([0, 0, -.06], [0, -.01, -.42], .026, r.rim, 24)); bodyG.add(sw);
  class Helix extends THREE.Curve { getPoint(t, o = new THREE.Vector3()) { const a = t * 6 * 6.2832; return o.set(Math.cos(a) * .066, t, Math.sin(a) * .066); } }
  const springG = new THREE.TubeGeometry(new Helix(), 130, .0145, 7), corners = [];
  for (let i = 0; i < 4; i++) { const s = i % 2 ? 1 : -1, z = i < 2 ? -CAR.a : CAR.b, m = i < 2 ? r.front : r.rear, hub = new THREE.Group(), w = new THREE.Group(); rig.add(hub); hub.add(w); { const pr = [[.170, -.098], [.200, -.106], [.262, -.112], [.300, -.106], [.3175, -.092], [.3235, -.070], [.3245, -.056], [.3165, -.054], [.3165, -.046], [.3250, -.044], [.3255, -.012], [.3175, -.010], [.3175, .010], [.3255, .012], [.3250, .044], [.3165, .046], [.3165, .054], [.3245, .056], [.3235, .070], [.3175, .092], [.300, .106], [.262, .112], [.200, .106], [.170, .098]], g = new THREE.LatheGeometry(pr.map(q => new THREE.Vector2(...q)), 120); g.rotateZ(Math.PI / 2); w.add(new THREE.Mesh(creased(g, 34), r.tread)); }
    { const pr = [[.176, -.104], [.183, -.100], [.183, -.092], [.170, -.084], [.150, -.060], [.150, .060], [.170, .084], [.183, .092], [.183, .100], [.176, .104], [.168, .092], [.146, .066], [.146, -.066], [.168, -.092], [.176, -.104]], g = new THREE.LatheGeometry(pr.map(q => new THREE.Vector2(...q)), 96); g.rotateZ(Math.PI / 2); w.add(new THREE.Mesh(creased(g, 30), r.rim)); }
    { const sh = new THREE.Shape(), n = 10; for (let k = 0; k < n; k++) { const a = k / n * 6.2832, P = (q, o) => [Math.cos(a + o) * q, Math.sin(a + o) * q]; if (!k) sh.moveTo(...P(.170, -.075)); else sh.lineTo(...P(.170, -.075)); sh.lineTo(...P(.170, .075)); sh.lineTo(...P(.070, .15)); sh.lineTo(...P(.052, .314)); sh.lineTo(...P(.070, .478)); } sh.closePath(); const g = new THREE.ExtrudeGeometry(sh, { depth: .012, bevelSize: .004, bevelThickness: .005, bevelSegments: 3 }), p = g.attributes.position; for (let k = 0; k < p.count; k++) { const q = Math.hypot(p.getX(k), p.getY(k)); p.setZ(k, p.getZ(k) + .052 + .026 * sstep(.05, .17, q)); } g.rotateY(Math.PI / 2 * s); w.add(new THREE.Mesh(creased(g, 30), r.rim)); w.add(tube([.04 * s, 0, 0], [.082 * s, 0, 0], .030, r.dark, 28)); for (let k = 0; k < 5; k++) { const a = k * 1.2566; w.add(tube([.066 * s, Math.cos(a) * .043, Math.sin(a) * .043], [.080 * s, Math.cos(a) * .043, Math.sin(a) * .043], .0068, r.dark, 6)); } hub.add(tube([.005 * s, 0, 0], [.018 * s, 0, 0], .135, r.disc, 48), box([.05, .10, .075], [.01 * s, .085, .085], r.belt, .012)); }

    const spring = new THREE.Mesh(springG, m), damper = tube([0, 0, 0], [0, 1, 0], .022, r.rim), arms = [0, 1, 2, 3].map(() => { const t = tube([0, 0, 0], [0, 1, 0], .015, r.tube); rig.add(t); return t; }); rig.add(spring, damper); corners.push({ i, s, z, hub, w, spring, damper, arms }); }
  const pA = new THREE.Vector3(), pB = new THREE.Vector3(), pC = new THREE.Vector3();
  function rigPose(car) { const sag = CAR.sag; bodyG.position.y = 0; swr.rotation.z = wheel.rotation.z; for (const [H, h] of twins) { h.matrix.copy(H.h.matrix); h.matrixWorldNeedsUpdate = true; }
    for (const c of corners) { const drop = clamp(car.comp[c.i] - sag, -.09, .14); c.hub.position.set(.78 * c.s, .325 + drop, c.z); c.hub.rotation.y = c.i < 2 ? car.steer : 0; c.w.rotation.x = -car.rot[c.i]; pA.set(.66 * c.s, .36 + drop, c.z); pB.set(.55 * c.s, .88, c.z + (c.i < 2 ? .05 : -.04)); place(c.damper, pA, pB); pC.lerpVectors(pA, pB, .22); c.spring.position.copy(pC); tmpD.subVectors(pB, pC); const l = tmpD.length(); c.spring.quaternion.setFromUnitVectors(UPV, tmpD.multiplyScalar(1 / l)); c.spring.scale.set(1, l, 1);
      c.arms.forEach((t, k) => { const y = k < 2 ? .30 : .52; place(t, pA.set(.68 * c.s, (k < 2 ? .24 : .43) + drop, c.z), pC.set(.36 * c.s, y - .0, c.z + (k % 2 ? .20 : -.20))); }); } }
  const studio = new THREE.Mesh(new THREE.CircleGeometry(40, 64), new THREE.ShaderMaterial({ uniforms: { ...airU, uS: { value: 0 } }, vertexShader: `varying vec3 p;void main(){p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`, fragmentShader: G_NOISE + `uniform float uS;varying vec3 p;void main(){vec2 q=vec2(p.x,p.y-uS);float r=length(p.xy);vec2 g=abs(fract(q*vec2(1.,.5))-.5);float w=.004+r*.0012;float l=max(smoothstep(.5-w*2.,.5,g.x),smoothstep(.5-w,.5,g.y));vec3 c=vec3(.010,.022,.030)+vec3(.02,.07,.085)*l*exp(-r*.10);c+=vec3(.03,.055,.065)*exp(-r*r*.05);c*=1.-.65*exp(-dot(p.xy*vec2(1.1,.55),p.xy*vec2(1.1,.55))*.9);gl_FragColor=vec4(mix(vec3(.010,.022,.030),c,exp(-r*.07)),1.);}` })); studio.rotation.x = -Math.PI / 2;
  const shell = bodyShell(rig, corners, bodyG);
  return { levers, shell, cab, head, pose, wipe, display, rig, rigPose, rigU, studio };
}
// Second detail pass: cockpit parts, painted body shell, tyre spray, roadside objects.
function canvasTex(w, h, paint) { const c = document.createElement('canvas'); c.width = w; c.height = h; paint(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t; }
// smooth shading except across sharp edges
function creased(geo, deg = 38) {
  const g = geo.index ? geo.toNonIndexed() : geo, p = g.attributes.position, n = p.count, fn = [], map = new Map(), A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), lim = Math.cos(deg * Math.PI / 180), out = new Float32Array(n * 3);
  const key = i => `${Math.round(p.getX(i) * 2e3)},${Math.round(p.getY(i) * 2e3)},${Math.round(p.getZ(i) * 2e3)}`;
  for (let i = 0; i < n; i += 3) { A.fromBufferAttribute(p, i); B.fromBufferAttribute(p, i + 1).sub(A); C.fromBufferAttribute(p, i + 2).sub(A); const N = B.clone().cross(C); N.u = N.clone().normalize(); fn.push(N); for (let k = 0; k < 3; k++) { const K = key(i + k); if (!map.has(K)) map.set(K, []); map.get(K).push(fn.length - 1); } }
  for (let i = 0; i < n; i++) { const me = fn[i / 3 | 0], s = new THREE.Vector3(); for (const f of map.get(key(i))) if (fn[f].u.dot(me.u) > lim) s.add(fn[f]); s.normalize(); out.set([s.x, s.y, s.z], i * 3); }
  g.setAttribute('normal', new THREE.BufferAttribute(out, 3)); return g;
}

// ---- painted rally body for the outside view (nose and bonnet also show through the windscreen)
function bodyShell(rig, corners, bodyG) {
  const U = { ...airU, uBrk: { value: 0 } }, G = new THREE.Group(); rig.add(G);
  const VS = `varying vec3 vP,vN,vL,vM;varying vec2 vU;void main(){vL=(uvw*vec4(position,1.)).xyz;vM=mat3(uvw)*normal;vU=uv;vec4 w=modelMatrix*vec4(position,1.);vP=w.xyz;vN=mat3(modelMatrix)*normal;gl_Position=projectionMatrix*viewMatrix*w;}`;
  const FS = (head, body) => G_NOISE + G_AIR + `uniform float uBrk;varying vec3 vP,vN,vL,vM;varying vec2 vU;${head}
    vec3 env(vec3 r){float a=atan(r.x,r.z);float wall=.22+.30*vn(vec2(a*5.,3.))+.16*vn(vec2(a*17.,9.));float o=smoothstep(wall-.05,wall+.10,r.y);vec3 g=mix(vec3(.05,.055,.055),vec3(.035,.05,.028),smoothstep(-.12,.02,r.y));return mix(g,skyCol(vec3(r.x,max(r.y,0.),r.z))*(.55+.95*fbm(r.xz/(abs(r.y)+.25)*2.1+uT*.01)),o);}
    vec3 lit(vec3 c,vec3 n,vec3 v,float gl,float f0){float up=.5+.5*n.y;vec3 r=reflect(-v,n);float F=f0+(1.-f0)*pow(1.-max(dot(n,v),0.),5.);return c*mix(vec3(.12,.13,.12),vec3(.86,.92,.96),up*up)+env(r)*F*gl;}
    vec3 drops(vec3 n,vec2 q,float r){if(r>14.)return n;for(int k=0;k<2;k++){vec2 z=q*(k==0?21.:52.),i=floor(z),h=h22(i+float(k)*7.);vec2 e=fract(z)-.3-.4*h;float R=.10+.20*h.x,d=length(e);if(d<R&&h.y<.6)n=normalize(n+vec3(e.x,-e.y*.4,e.y)/R*.55*(1.-r/14.));}return n;}
    void main(){vec3 n=normalize(vN),V=uCam-vP;float r=length(V);vec3 v=V/r;if(dot(n,v)<0.)n=-n;vec3 m=normalize(vM);vec2 q=abs(m.x)>.6?vL.zy:abs(m.y)>.6?vL.xz:vL.xy;vec3 o;${body}gl_FragColor=vec4(airFog(o,vP),0.);}`;
  const mk = (body, u = {}, head = '') => new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { ...U, uvw: { value: new THREE.Matrix4() }, ...u }, vertexShader: 'uniform mat4 uvw;' + VS, fragmentShader: FS(head, body) });
  const MUD = `float md=smoothstep(.62,.22,vL.y+.16*(fbm(q*7.)-.5)*2.)*.85+smoothstep(.55,.75,fbm(q*vec2(9.,14.)+3.))*smoothstep(1.05,.45,vL.y)*.45;`;
  const paint = mk(`vec3 A=vec3(.030,.085,.105),W=vec3(.74,.76,.75),O=vec3(.86,.20,.015);float d=vL.z*.80+vL.y*1.25;vec3 c=A;
     if(abs(m.x)>.45){c=mix(c,W,step(.62,d)*step(d,1.02));c=mix(c,O,step(1.05,d)*step(d,1.30));c=mix(c,W,step(1.33,d)*step(d,1.37));}
     else{float a=abs(vL.x);c=mix(c,W,step(.12,a)*step(a,.30));c=mix(c,O,step(.32,a)*step(a,.38));}
     float gap=1.;if(abs(m.x)>.5&&vL.y>.34){gap=min(smoothstep(.003,.009,abs(vL.z+.62)),smoothstep(.003,.009,abs(vL.z-.42)));if(abs(vL.z+.10)>.52)gap=1.;gap=min(gap,smoothstep(.003,.008,abs(vL.y-.36)+step(.52,abs(vL.z+.10))));}
     if(m.z>.6)gap=min(gap,smoothstep(.003,.010,abs(vL.y-.56)));${MUD}c*=.35+.65*gap;n=drops(n,q,r);o=lit(mix(c,vec3(.075,.055,.036),clamp(md,0.,1.)),n,v,mix(1.,.25,clamp(md,0.,1.)),.045);`);
  const cabinM = mk(`float hw=mix(.735,.565,clamp((vL.y-.92)/.56,0.,1.));float zf=-.95+(vL.y-.92)*1.218,zr=1.45-(vL.y-.98)*1.346;float g=0.;
     if(abs(m.x)>.6)g=step(zf+.13,vL.z)*step(vL.z,zr-.17)*step(.985,vL.y)*step(vL.y,1.405)*step(.05,abs(vL.z-.34));else if(m.y<.95&&abs(m.z)>.3)g=step(abs(vL.x),hw-.055)*step(.97,vL.y)*step(vL.y,1.425);
     n=drops(n,q,r);vec3 c=vec3(.030,.085,.105);if(m.y>.8){float a=abs(vL.x);c=mix(c,vec3(.74,.76,.75),step(.12,a)*step(a,.30));c=mix(c,vec3(.86,.20,.015),step(.32,a)*step(a,.38));}
     vec3 gc=vec3(.006,.008,.009);if(m.z>.3&&abs(m.x)<.5){float y=vL.y;gc+=vec3(.020,.022,.022)*smoothstep(.030,.022,abs(abs(vL.x)-.40+(y-1.)*.25))+vec3(.030,.012,.004)*smoothstep(.0035,.0015,abs(fract(y*22.)-.5)/22.);}o=g>.5?lit(gc,n,v,.80,.040):lit(c,n,v,1.,.045);`);
  const dark = mk(`${MUD}n=drops(n,q,r);o=lit(mix(vec3(.018,.019,.020),vec3(.06,.045,.030),clamp(md,0.,1.)*.8),n,v,.45,.04);`), steel = mk(`o=lit(vec3(.20,.21,.22),n,v,1.,.35);`), flap = mk(`${MUD}o=lit(mix(vec3(.20,.014,.010),vec3(.07,.052,.035),clamp(md*.8,0.,1.)),n,v,.4,.04);`);
  const tail = mk(`float e=smoothstep(.06,.0,abs(fract(vL.y*26.)-.5)*.2);vec3 c=vec3(.26,.008,.006);o=lit(c,n,v,1.,.05)+vec3(1.5,.045,.02)*(.22+1.5*uBrk)*(.6+.4*e);`), lamp = mk(`o=vec3(2.2,2.1,1.8)*(.35+.65*smoothstep(.2,.95,dot(n,v)));`);
  const taper = (g, f) => { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const a = f(p.getX(i), p.getY(i), p.getZ(i)); p.setXYZ(i, ...a); } return creased(g); };
  const extr = (sh, half, bev) => { const g = new THREE.ExtrudeGeometry(sh, { depth: 2 * (half - bev), bevelSize: bev, bevelThickness: bev, bevelSegments: 5, curveSegments: 22 }); g.translate(0, 0, -(half - bev)); g.rotateY(-Math.PI / 2); return g; };
  { const s = new THREE.Shape(); s.moveTo(-1.66, .29); s.quadraticCurveTo(-1.80, .34, -1.80, .50); s.quadraticCurveTo(-1.79, .70, -1.64, .765); s.quadraticCurveTo(-1.30, .87, -.95, .905); s.lineTo(1.45, .955); s.quadraticCurveTo(1.74, .95, 1.77, .82); s.lineTo(1.80, .60); s.lineTo(1.80, .42); s.quadraticCurveTo(1.79, .34, 1.745, .32); s.absarc(1.34, .335, .400, 0, Math.PI, false); s.lineTo(.90, .25); s.lineTo(-.74, .25); s.absarc(-1.18, .335, .400, 0, Math.PI, false); s.closePath();
    const g = taper(extr(s, .855, .045), (x, y, z) => { let w = 1 - .10 * sstep(.74, .97, y) - .12 * sstep(-1.35, -1.85, z) - .07 * sstep(1.5, 1.85, z); for (const c of [-1.18, 1.34]) w += .075 * Math.exp(-(((z - c) / .44) ** 2)) * sstep(.95, .55, y); return [x * w, y, z]; }); G.add(new THREE.Mesh(g, paint)); }
  { const s = new THREE.Shape(); s.moveTo(-.95, .90); s.lineTo(-.33, 1.415); s.quadraticCurveTo(-.26, 1.465, -.12, 1.475); s.lineTo(.72, 1.465); s.quadraticCurveTo(.84, 1.45, .92, 1.38); s.lineTo(1.47, .94); s.closePath(); G.add(new THREE.Mesh(taper(extr(s, .74, .035), (x, y, z) => [x * mix(1, .765, clamp((y - .92) / .56)), y + (y > 1.44 ? .02 * (1 - (x / .7) ** 2) : 0), z]), cabinM)); }
  const at = (m, ...o) => { for (const x of o) G.add(x); return m; };
  // rear: wing, lights, bumper, exhaust, flaps, plate
  const wing = box([1.22, .022, .25], [0, 1.545, 1.12], paint, .008); wing.rotation.x = -.10; G.add(wing); for (const s of [-1, 1]) { G.add(box([.020, .17, .30], [s * .615, 1.52, 1.12], dark, .006), box([.022, .15, .10], [s * .34, 1.475, 1.04], dark)); G.add(box([.21, .125, .05], [s * .645, .775, 1.822], tail, .02)); G.add(box([.235, .27, .012], [s * .775, .235, 1.80], flap, .01), box([.28, .28, .012], [s * .775, .245, -.70], flap, .01)); G.add(box([.09, .10, .15], [s * .845, 1.02, -.60], paint, .03)); }
  G.add(box([1.36, .16, .12], [0, .405, 1.795], dark, .03), box([1.0, .12, .30], [0, .30, 1.66], dark, .02)); for (let i = -2; i < 3; i++) G.add(box([.012, .11, .26], [i * .16, .275, 1.74], dark)); G.add(tube([.40, .335, 1.55], [.40, .335, 1.905], .046, steel, 24)); { const c = new THREE.Mesh(new THREE.CircleGeometry(.040, 24), dark); c.position.set(.40, .335, 1.906); G.add(c); }
  { const t = new THREE.Mesh(new THREE.TorusGeometry(.040, .011, 8, 24), flap); t.position.set(-.42, .40, 1.875); G.add(t); } G.add(tube([0, 1.49, .55], [0, 1.88, .72], .0035, dark, 6), box([.34, .055, .30], [0, 1.515, -.02], paint, .02), box([.29, .035, .012], [0, 1.515, -.175], dark));
  { const w = box([.42, .016, .014], [.10, 1.135, 1.262], dark); w.rotation.set(-.90, 0, .18); G.add(w, ellipsoid([.022, .022, .022], [0, 1.0, 1.425], dark, 12)); }
  // front: lamps and pod
  for (const s of [-1, 1]) { G.add(ellipsoid([.10, .060, .06], [s * .60, .665, -1.71], lamp, 20)); G.add(tube([s * .15, .80, -1.70], [s * .15, .80, -1.80], .083, dark, 28), tube([s * .40, .78, -1.66], [s * .40, .78, -1.76], .083, dark, 28)); for (const [x, y, z] of [[.15, .80, -1.803], [.40, .78, -1.763]]) { const c = new THREE.Mesh(new THREE.CircleGeometry(.073, 28), lamp); c.position.set(s * x, y, z); c.rotation.y = Math.PI; G.add(c); } } G.add(box([1.20, .20, .05], [0, .47, -1.775], dark, .02));
  // decals
  const decal = (tex, w, h, p, ry) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mk(`vec4 t=texture2D(map,vU);if(t.a<.5)discard;o=lit(t.rgb*t.rgb*.8,n,v,1.,.045);`, { map: { value: tex } }, 'uniform sampler2D map;')); m.position.set(...p); m.rotation.y = ry; G.add(m); return m; };
  const num = canvasTex(512, 384, (g, w, h) => { g.fillStyle = '#f4f5f2'; g.beginPath(); g.roundRect(8, 8, w - 16, h - 16, 40); g.fill(); g.fillStyle = '#101416'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = 'italic bold 270px Arial'; g.fillText('27', w / 2 - 8, h / 2 + 6); g.fillStyle = '#e4540c'; g.fillRect(40, h - 62, w - 80, 18); });
  decal(num, .44, .33, [.862, .62, -.12], Math.PI / 2); decal(num, .44, .33, [-.862, .62, -.12], -Math.PI / 2); decal(num, .30, .165, [0, .70, 1.852], 0).rotation.x = -.13; decal(num, .20, .15, [-.36, 1.23, 1.125], 0).rotation.x = -.92;

  // bonnet: also seen from the seat
  const hood = new THREE.Group(); rig.add(hood); { const nx = 24, nz = 14, p = [], ix = []; for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) { const x = mix(-.70, .70, i / nx), z = mix(-1.66, -.93, j / nz), t = (z + 1.64) / .69; const w = 1 - .10 * (1 - t), rib = .018 * sstep(.24, .20, Math.abs(x)) + .010 * sstep(.52, .56, Math.abs(x)); p.push(x * w, .770 + .150 * Math.pow(clamp(t), .72) + .028 * (1 - (x / .7) ** 2) + rib * sstep(0, .15, t), z); if (i < nx && j < nz) { const o = j * (nx + 1) + i; ix.push(o, o + nx + 1, o + 1, o + 1, o + nx + 1, o + nx + 2); } } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(p.length / 3 * 2), 2)); g.setIndex(ix); hood.add(new THREE.Mesh(creased(g, 30), paint)); }
  for (const s of [-1, 1]) { hood.add(tube([s * .50, .84, -1.52], [s * .50, .868, -1.52], .013, steel, 16)); for (let i = 0; i < 4; i++) hood.add(box([.17, .010, .022], [s * .38, .895 + i * .0085, -1.32 + i * .05], dark)); }

  // water thrown up by the tyres
  const N = 150, sg = new THREE.InstancedBufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); sg.setIndex([0, 1, 2, 0, 2, 3]); const sa = new Float32Array(N * 4), R = makeRng(21); for (let i = 0; i < N * 4; i++) sa[i] = R(); sg.setAttribute('aS', new THREE.InstancedBufferAttribute(sa, 4)); sg.instanceCount = N;
  const sprayU = { ...airU, uM: { value: new THREE.Matrix4() }, uV: { value: 0 } }, spray = new THREE.Mesh(sg, new THREE.ShaderMaterial({ uniforms: sprayU, transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexShader: `attribute vec4 aS;uniform mat4 uM;uniform float uT,uV;varying vec2 q;varying float A;varying vec3 vP;void main(){q=position.xy;float a=fract(uT*(1.5+aS.w)+aS.x),t=a*.55;float sd=aS.y<.5?-1.:1.,fr=step(.72,aS.z);vec3 p=vec3(sd*(.78+(fract(aS.y*13.)-.5)*.30),.10,mix(1.55,-.95,fr));p+=vec3(sd*(.2+fract(aS.z*7.)*1.0)*t*uV*.06,(1.2+2.6*fract(aS.x*9.))*uV*.045*t-2.2*t*t,uV*t*(.30+.35*aS.w));vec4 w=uM*vec4(p,1.);vP=w.xyz;vec4 e=viewMatrix*w;float s=(.05+.62*a)*(.6+.8*fract(aS.w*5.));e.xy+=position.xy*s;A=.17*smoothstep(6.,24.,uV)*smoothstep(0.,.30,a)*(1.-a)*(1.-a)*1.5;gl_Position=projectionMatrix*e;}`, fragmentShader: G_NOISE + G_AIR + `varying vec2 q;varying float A;varying vec3 vP;void main(){float d=dot(q,q);if(d>1.)discard;float k=(1.-d)*(1.-d)*(.45+1.1*fbm(q*2.3+vP.xz*1.3));gl_FragColor=vec4(airFog(vec3(.66,.71,.74),vP),A*k*1.5);}` })); spray.frustumCulled = false; spray.renderOrder = 8; spray.layers.set(2);
  return { spray, mode(inside, studio) { G.visible = !inside && !studio; hood.visible = !studio && !inside; bodyG.visible = studio; spray.visible = !inside && !studio; for (const c of corners) { c.hub.visible = !inside; c.spring.visible = c.damper.visible = studio; for (const a of c.arms) a.visible = studio; } }, update(car, m) { U.uBrk.value += ((car.brk > .05 ? 1 : 0) - U.uBrk.value) * .4; sprayU.uM.value.copy(m); sprayU.uV.value = Math.max(0, car.vx); } };
}

// ---- stones, fallen trunks, stumps and bend signs beside the road
function roadside(scene, inst, pt, blocks) {
  const T = Track, R = makeRng(77);
  const rock = new THREE.IcosahedronGeometry(1, 2); { const p = rock.attributes.position, v = new THREE.Vector3(); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const k = .72 + .42 * noise2(v.x * 1.7 + v.y * 2.3 + 9, v.z * 1.9 - v.y * 1.3 + 5) + .12 * noise2(v.x * 5 + v.y * 3, v.z * 5 + 7); p.setXYZ(i, v.x * k, v.y * k * .68, v.z * k); } }
  const P_ = ASSETS.plant, rockG = creased(rock, 28), log = new THREE.CylinderGeometry(.20, .24, 1, 14, 6); { const p = log.attributes.position; for (let i = 0; i < p.count; i++) { const k = 1 + .10 * (noise2(p.getX(i) * 9 + 4, p.getZ(i) * 9 + p.getY(i) * 5) - .5) * 2; p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); } log.computeVertexNormals(); }
  const mat = kind => new THREE.ShaderMaterial({ uniforms: airU, vertexShader: `varying vec3 vP,vN,vL,vC,vM;void main(){mat4 M=modelMatrix*instanceMatrix;vL=position;vM=normal;vC=instanceColor;vec4 w=M*vec4(position,1.);vP=w.xyz;vN=mat3(M)*normal;gl_Position=projectionMatrix*viewMatrix*w;}`, fragmentShader: G_NOISE + G_AIR + `varying vec3 vP,vN,vL,vC,vM;void main(){vec3 n=normalize(vN),v=normalize(uCam-vP);vec3 c;
    ${kind === 'rock' ? `float a=fbm(vP.xz*9.+vP.y*7.),b=vn(vP.xy*60.+vP.z*47.);c=mix(vec3(.075,.078,.080),vec3(.20,.195,.18),a)*(.6+.7*b);float ms=smoothstep(.50,.72,n.y*.55+a*.75);c=mix(c,vec3(.065,.090,.022)*(.6+.9*b),ms);`
      : `float e=step(.8,abs(vM.y));float an=atan(vL.z,vL.x);float a=fbm(vec2(an*5.,vL.y*3.+vC.r*50.)),b=vn(vec2(an*26.,vL.y*16.));c=mix(vec3(.045,.034,.026),vec3(.16,.125,.095),a*b*1.6);float rr=length(vL.xz);vec3 rg=mix(vec3(.36,.24,.12),vec3(.20,.12,.06),.5+.5*sin(rr*170.+fbm(vL.xz*20.)*5.));c=mix(c,rg*(.7+.5*vn(vL.xz*90.)),e);float ms=smoothstep(.48,.70,n.y*.6+a*.55)*(1.-e);c=mix(c,vec3(.070,.100,.022)*(.6+.8*b),ms);`}
    float up=.5+.5*n.y;vec3 r=reflect(-v,n);vec3 o=c*mix(vec3(.12,.13,.12),vec3(1.0,1.06,1.10),up*up)+skyCol(vec3(r.x,abs(r.y),r.z))*.10*pow(1.-max(dot(n,v),0.),3.)*smoothstep(0.,.5,r.y);gl_FragColor=vec4(airFog(o,vP),1.);}` });
  const rm = mat('rock'), BL = 25, sM = n => plantMat(ASSETS.tex[n], { solid: 1 }), bM = sM('boulder'), tM = sM('stump'), gM = sM('log'), PS = ASSETS.plant, bz = 1 / Math.max(...PS.boulder_01.max);
  blocks.forEach((b, bi) => { const rk = [], bo = [], st = [], lg = []; const spot = (d0, d1) => { const i = Math.floor((bi + R()) * BL / T.ds) % T.n, d = mix(d0, d1, R()) * (R() < .5 ? -1 : 1), [x, z] = pt(i, d), q = T.near(x, z); return Math.abs(Math.abs(q.lat) - Math.abs(d)) > 1 ? null : { x, z, i }; };
    for (let k = 0; k < 46; k++) { const p = spot(3.0, k < 30 ? 4.6 : 12); if (!p) continue; const s = k < 30 ? .025 + .07 * R() * R() : .10 + .42 * R() * R(); (k < 30 ? rk : bo).push(k < 30 ? { x: p.x, z: p.z, y: groundHeight(p.x, p.z) + s * .15, a: R() * 6.28, lx: R() - .5, lz: R() - .5, s, w: 1 + .5 * R(), c: [1, 1, 1] } : { x: p.x, z: p.z, y: groundHeight(p.x, p.z) - s * .25, a: R() * 6.28, lx: (R() - .5) * .5, lz: (R() - .5) * .5, s: s * bz * 1.5, c: [1, 1, 1] }); }
    for (let k = 0; k < 3; k++) { const p = spot(6.4, 13); if (!p || R() < .35) continue; const y = groundHeight(p.x, p.z); (R() < .5 ? st : lg).push({ x: p.x, z: p.z, y: y - .03, a: R() * 6.28, lx: (R() - .5) * .1, s: .85 + .5 * R(), c: [1, 1, 1] }); }
    b.low.push(inst(rockG, rm, rk), inst(PS.boulder_01.g, bM, bo), inst(PS.tree_stump_01.g, tM, st), inst(PS.dead_tree_trunk_02.g, gM, lg)); });
  // arrow boards before the bends
  const tex = canvasTex(512, 320, (g, w, h) => { g.fillStyle = '#e9560e'; g.fillRect(0, 0, w, h); g.strokeStyle = '#f6f3ea'; g.lineWidth = 16; g.strokeRect(14, 14, w - 28, h - 28); g.strokeStyle = '#121212'; g.lineWidth = 46; g.lineJoin = 'miter'; for (const x of [120, 230, 340]) { g.beginPath(); g.moveTo(x, 66); g.lineTo(x + 84, h / 2); g.lineTo(x, h - 66); g.stroke(); } g.globalAlpha = .25; for (let i = 0; i < 260; i++) { g.fillStyle = Math.random() < .5 ? '#4a3a28' : '#fff'; g.beginPath(); g.arc(Math.random() * w, h - Math.pow(Math.random(), 3) * h, 1 + Math.random() * 4, 0, 7); g.fill(); } });
  const sm = (flip, back) => new THREE.ShaderMaterial({ uniforms: { ...airU, map: { value: tex } }, side: back ? THREE.BackSide : THREE.FrontSide, vertexShader: `varying vec2 u;varying vec3 vP;void main(){u=uv;vec4 w=modelMatrix*vec4(position,1.);vP=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`, fragmentShader: G_AIR + `uniform sampler2D map;varying vec2 u;varying vec3 vP;void main(){vec3 c=${back ? 'vec3(.10,.09,.08)' : `pow(texture2D(map,vec2(${flip ? '1.-u.x' : 'u.x'},u.y)).rgb,vec3(2.2))*.72`};gl_FragColor=vec4(airFog(c,vP),1.);}` });
  const mR = sm(false), mL = sm(true), mB = sm(false, true), wood = new THREE.ShaderMaterial({ uniforms: airU, vertexShader: `varying vec3 vP,vN;void main(){vec4 w=modelMatrix*vec4(position,1.);vP=w.xyz;vN=mat3(modelMatrix)*normal;gl_Position=projectionMatrix*viewMatrix*w;}`, fragmentShader: G_NOISE + G_AIR + `varying vec3 vP,vN;void main(){float a=vn(vec2(vP.x*40.+vP.z*31.,vP.y*5.));gl_FragColor=vec4(airFog(mix(vec3(.10,.08,.055),vec3(.24,.20,.14),a)*(.4+.5*abs(normalize(vN).x)),vP),1.);}` });
  let last = -999, n = 0; const signs = []; for (let i = 0; i < T.n; i++) { const s = i * T.ds, k = T.k[(i + 14) % T.n]; if (Math.abs(k) < .008 || s - last < 70) continue; last = s; const side = k > 0 ? 1 : -1, [x, z] = pt(i, side * 4.3), g = new THREE.Group(); g.position.set(x, groundHeight(x, z), z); g.rotation.y = Math.atan2(-T.tx[i], -T.tz[i]); const f = new THREE.PlaneGeometry(.95, .60); for (const m of [k > 0 ? mL : mR, mB]) { const q = new THREE.Mesh(f, m); q.position.y = 1.02; g.add(q); } for (const e of [-.34, .34]) g.add(box([.06, 1.35, .05], [e, .55, -.04], wood)); g.rotation.z = (R() - .5) * .07; scene.add(g); signs.push(g); n++; }
  return { signs, n };
}
// Loop, cameras, post-processing, controls, sound.
const QS = new URLSearchParams(location.search), MANUAL = !!window.__manual || QS.has('manual');
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: MANUAL });
renderer.autoClear = false; renderer.outputColorSpace = THREE.LinearSRGBColorSpace; renderer.info.autoReset = false; document.body.prepend(renderer.domElement);
const LEVELS = [{ name: '낮음', ext: .55, px: .62e6, tree: 6, grass: 40, blur: 5 }, { name: '보통', ext: .75, px: .80e6, tree: 10, grass: 62, blur: 7 }, { name: '높음', ext: 1, px: 2.1e6, tree: 16, grass: 90, blur: 10 }, { name: '최고', ext: 1, px: 3.7e6, tree: 22, grass: 130, blur: 12 }, { name: 'RTX', ext: 1.4, px: 3.7e6, tree: 30, grass: 190, blur: 12 }];
let level = clamp(+(QS.get('q') ?? 1) | 0, 0, 4), autoLevel = !QS.has('q');
const world = buildWorld(renderer), auto = buildCar(), car = new Car(); car.trees = world.solids; world.scene.add(auto.rig, auto.shell.spray);
const studioScene = new THREE.Scene(); studioScene.add(auto.studio);
const extCam = new THREE.PerspectiveCamera(50, 1, .12, 1000), cabCam = new THREE.PerspectiveCamera(50, 1, .02, 10), flat = new THREE.Camera(), carM = new THREE.Matrix4(), rotM = new THREE.Matrix4();

const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
const pass = (fs, u) => { const m = new THREE.Mesh(tri, new THREE.ShaderMaterial({ uniforms: u, depthTest: false, depthWrite: false, vertexShader: `varying vec2 v;void main(){v=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}`, fragmentShader: fs })); m.frustumCulled = false; const s = new THREE.Scene(); s.add(m); return s; };
let rtE, rtB, rtC, rtS, W = 0, H = 0;
const cpU = { a: { value: null }, d: { value: null } }, cpS = pass(`uniform sampler2D a,d;varying vec2 v;void main(){float z=texture2D(d,v).r;vec3 c=min(texture2D(a,v).rgb,vec3(4.));gl_FragColor=vec4(c,120./(1000.-z*999.88));}`, cpU);
const blurU = { a: { value: null }, d: { value: null }, uInv: { value: new THREE.Matrix4() }, uPrev: { value: new THREE.Matrix4() }, uAmt: { value: 1 }, uN: { value: 8 } };
const blurS = pass(`uniform sampler2D a,d;uniform mat4 uInv,uPrev;uniform float uAmt,uN;varying vec2 v;vec4 fx(vec4 c){return (c.r>=0.&&c.r<1e4&&c.g>=0.&&c.g<1e4&&c.b>=0.&&c.b<1e4&&c.a>=0.&&c.a<1e4)?c:vec4(0.);}void main(){float z=texture2D(d,v).r;vec4 w=uInv*vec4(v*2.-1.,z*2.-1.,1.);w/=w.w;vec4 p=uPrev*w;vec2 q=p.xy/p.w*.5+.5;vec2 e=(v-q)*uAmt;float l=length(e);e*=min(1.,.06/max(l,1e-5))*smoothstep(.53,1.,fx(texture2D(a,v)).a);vec4 me=fx(texture2D(a,v));if(me.a<.5){gl_FragColor=vec4(me.rgb,1.);return;}vec3 c=vec3(0.);float ws=0.;float j=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5;for(float i=0.;i<12.;i++){if(i>=uN)break;vec4 s=fx(textureLod(a,v-e*((i+.5+j*.8)/uN-.5),0.));float k=step(.5,s.a);c+=s.rgb*k;ws+=k;}gl_FragColor=vec4(ws>0.?c/ws:me.rgb,1.);}`, blurU);
const bgU = { a: { value: null } }, bgS = pass(`uniform sampler2D a;varying vec2 v;void main(){gl_FragColor=vec4(texture2D(a,v).rgb,1.);}`, bgU);
const finU = { a: { value: null }, b: { value: null }, uT: airU.uT, uEx: { value: 1 }, uDim: { value: 0 }, dp: { value: null }, uGr: { value: .028 }, uFl: { value: 0 }, uL: { value: new THREE.Vector3() } }, finS = pass(`uniform sampler2D a,b,dp;uniform vec3 uL;
 float zz(vec2 u){return .2/(10.-textureLod(dp,u,0.).r*9.98);}vec3 pp(vec2 u,float z){return vec3((u*2.-1.)*uL.xy*z,-z);}
 float contact(vec2 u){float z=zz(u);if(z>4.)return 1.;vec3 P=pp(u,z),N=normalize(cross(dFdx(P),dFdy(P)));float o=0.,j=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);for(float i=0.;i<12.;i++){float t=(i+j)/12.,an=i*2.3999+j*6.283;vec2 e=vec2(cos(an),sin(an))*t*.115/z/(2.*uL.xy);vec2 w=u+e;vec3 d=pp(w,zz(w))-P;float l=length(d)+1e-4;o+=max(dot(N,d)/l-.14,0.)*smoothstep(.17,.03,l);}return 1.-min(o/12.*2.3,.82);}
 uniform float uT,uEx,uDim,uGr,uFl;varying vec2 v;vec3 tm(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
 void main(){vec2 c=v-.5;vec3 o=texture2D(a,v).rgb;if(uL.z>.5)o*=contact(v);o+=max(textureLod(b,v,4.).rgb-.62,0.)*.35;o*=1.-.55*pow(length(c*vec2(1.,.8))*1.32,3.);o=tm(o*uEx);o=pow(o,vec3(1./2.2));float l=dot(o,vec3(.3,.6,.1));o=mix(vec3(l),o,.90);o=mix(o,o*vec3(.97,1.,1.01),.7);float n=fract(sin(dot(gl_FragCoord.xy+fract(uT)*99.,vec2(12.9898,78.233)))*43758.5453);o+=(n-.5)*uGr;if(uFl>.5&&gl_FragCoord.x<32.&&gl_FragCoord.y<32.)o=vec3(1.);gl_FragColor=vec4(o*(1.-uDim),1.);}`, finU);

function resize() {
  const w = MANUAL ? +(QS.get('w') || 1280) : innerWidth, h = MANUAL ? +(QS.get('h') || 720) : innerHeight, L = LEVELS[level], cap = Math.min(1, Math.sqrt(L.px / (w * h))); renderer.setPixelRatio(1); W = Math.max(2, Math.round(w * cap)); H = Math.max(2, Math.round(h * cap)); renderer.setSize(W, H, false); renderer.domElement.style.width = w + 'px'; renderer.domElement.style.height = h + 'px';
  for (const r of [rtE, rtB, rtC, rtS]) if (r) { r.depthTexture?.dispose(); r.dispose(); }
  const ew = Math.max(2, Math.round(W * L.ext)), eh = Math.max(2, Math.round(H * L.ext));
  rtE = new THREE.WebGLRenderTarget(ew, eh, { type: THREE.HalfFloatType, samples: level >= 2 ? 4 : 0 }); rtE.depthTexture = new THREE.DepthTexture(ew, eh, THREE.UnsignedIntType);
  rtS = new THREE.WebGLRenderTarget(ew >> 1, eh >> 1, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); cpU.a.value = rtE.texture; cpU.d.value = rtE.depthTexture; airU.uCut.value = level >= 2 ? .02 : .5;
  rtB = new THREE.WebGLRenderTarget(ew, eh, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); rtC = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  rtC.depthTexture = new THREE.DepthTexture(W, H, THREE.UnsignedIntType); finU.dp.value = rtC.depthTexture;
  blurU.a.value = rtE.texture; blurU.d.value = rtE.depthTexture; blurU.uN.value = L.blur; finU.b.value = rtC.texture; bgU.a.value = cabU.uExt.value = glassU.uExt.value = rtB.texture; glassU.uRes.value.set(W, H);
  extCam.aspect = cabCam.aspect = W / H; first = true;
}

let view = 0, first = true, wipePh = .1, tSim = 0, fade = 0; const prevVP = new THREE.Matrix4(), VP = new THREE.Matrix4();
const SHAKE = +(QS.get('shake') ?? 1);
const VIEWS = ['운전석 뒤', '운전자 눈', '바깥', '구조', '앞유리 빗방울'];
const body = { nod: 0, yaw: 0, tilt: 0, sx: 0, sy: 0 }, sh = { x: 0, y: 0, vx: 0, vy: 0, r: 0 }, orbit = { a: 3.95, e: .10, d: 5.2 }; let chasePsi = null;
const loc = new THREE.Matrix4(), pos = new THREE.Vector3(), eul = new THREE.Euler(0, 0, 0, 'YXZ');
function setCams(dt) {
  eul.set(car.pitch, car.psi, -car.roll); eul.order = 'YXZ'; carM.makeRotationFromEuler(eul).setPosition(car.x, car.Y, car.z); // roll + = left side up
  auto.rig.matrixAutoUpdate = false; auto.rig.matrix.copy(carM); auto.rig.matrixWorldNeedsUpdate = true;
  // soft camera mount: shakes with the body's vertical and side acceleration
  const kx = clamp(car.ay, -12, 12), ky = clamp((car.load[0] + car.load[1] + car.load[2] + car.load[3]) / 4 - 1, -1, 2); const st = Math.min(dt, .033);
  sh.vx += (-kx * .55 - sh.x * 420 - sh.vx * 26) * st; sh.x += sh.vx * st; sh.vy += (-ky * 7 - sh.y * 520 - sh.vy * 24) * st; sh.y += sh.vy * st; const jt = car.hit * .02;
  body.sx = sh.x * 1.6; body.sy = sh.y * 1.6; body.tilt = clamp(-car.ay * .012, -.12, .12); body.yaw += (clamp(car.steer * 1.1, -.45, .45) - body.yaw) * Math.min(1, dt * 5); body.nod = clamp(-car.ax * .008, -.08, .1);
  let fov = 52, p, r;
  if (view === 1) { p = [-.385 + sh.x, 1.195 + sh.y, .035]; r = [-.17, body.yaw * .35, 0]; fov = 60; } else { p = [.100 + sh.x + jt * Math.sin(tSim * 90), 1.205 + sh.y + jt * Math.cos(tSim * 77), .525]; r = [-.138 + sh.y * .5, .160, -sh.x * .5]; fov = 49; }
  { const k = SHAKE * clamp(car.vx / 18) * (1 + .7 * clamp((Math.abs(car.lat || 0) - 2.4) / .8)), n = (f, s) => noise2(tSim * f, s) - .5, e = .55 + .9 * noise2(tSim * .9, 5); body.vib = 0; body.el = 0;
    if (view < 2) { const g = k * e * (view === 1 ? .5 : 1); r[0] += g * (.0157 * n(13, 71) + .004 * n(23, 72)); r[1] += g * .0085 * n(9, 73); r[2] += g * .0075 * n(7, 74); p[1] += g * .0045 * n(11, 75); p[0] += g * .0028 * n(9, 76); }
    body.sx += k * e * .012 * n(6, 77); body.sy += k * e * .015 * n(7.5, 78); body.nod += k * e * .055 * n(6.5, 79); body.tilt += k * e * .040 * n(5.5, 80); body.vib = k * e * .040 * n(10, 81); body.el = k * e * .16 * n(7, 82); }
  cabCam.fov = extCam.fov = fov;
  if (view < 2 || view === 4) { cabCam.position.set(...p); cabCam.rotation.set(r[0], r[1], r[2], 'YXZ'); cabCam.updateMatrix(); cabCam.matrixWorld.copy(cabCam.matrix); extCam.matrixWorld.multiplyMatrices(carM, cabCam.matrixWorld); }
  else if (view === 2) { if (chasePsi === null) chasePsi = car.psi; let d = car.psi - chasePsi; d = Math.atan2(Math.sin(d), Math.cos(d)); chasePsi += d * Math.min(1, dt * 4.5); const D = 5.6; extCam.fov = 55; pos.set(car.x + Math.sin(chasePsi) * D, car.Y + 1.95, car.z + Math.cos(chasePsi) * D); pos.y = Math.max(pos.y, groundHeight(pos.x, pos.z) + .7); extCam.position.copy(pos); extCam.lookAt(car.x - Math.sin(car.psi) * 1.5, car.Y + .95, car.z - Math.cos(car.psi) * 1.5); extCam.updateMatrix(); extCam.matrixWorld.copy(extCam.matrix); }
  else { const a = car.psi + orbit.a + (drag ? 0 : Math.sin(tSim * .16) * .55); extCam.fov = 34; extCam.position.set(car.x + Math.sin(a) * orbit.d * Math.cos(orbit.e), car.Y + .65 + Math.sin(orbit.e) * orbit.d, car.z + Math.cos(a) * orbit.d * Math.cos(orbit.e)); extCam.lookAt(car.x, car.Y + .68, car.z); extCam.updateMatrix(); extCam.matrixWorld.copy(extCam.matrix); }
  extCam.matrixAutoUpdate = false; extCam.matrixWorldAutoUpdate = false; cabCam.matrixWorldAutoUpdate = false; extCam.matrixWorldInverse.copy(extCam.matrixWorld).invert(); cabCam.matrixWorldInverse.copy(cabCam.matrixWorld).invert(); extCam.updateProjectionMatrix(); cabCam.updateProjectionMatrix();
  airU.uCam.value.setFromMatrixPosition(extCam.matrixWorld);
}
function draw(dt) {
  const L = LEVELS[level], inside = view < 2 || view === 4, st = view === 3; airU.uT.value = tSim % 3600; airU.uCar.value.set(car.x, car.z, car.psi, view === 2 ? 1 : 0); setCams(dt); renderer.info.reset();
  auto.shell.mode(inside, st); auto.shell.update(car, carM); if (!inside) { auto.pose(clamp(car.steer * 4.2, -1.75, 1.75) + (body.vib || 0), body); auto.rigPose(car); auto.rigU.uStudio.value = st ? 1 : 0;  }
  VP.multiplyMatrices(extCam.projectionMatrix, extCam.matrixWorldInverse); if (first || st) prevVP.copy(VP); blurU.uInv.value.copy(VP).invert(); blurU.uPrev.value.copy(prevVP); blurU.uAmt.value = clamp((1 / 85) / Math.max(dt, 1 / 240), .15, .9);
  renderer.setRenderTarget(rtE); renderer.setClearColor(st ? 0x03070a : 0x9aa6ad, 1);
  if (st) { renderer.setClearColor(new THREE.Color(.010, .022, .030), 1); renderer.clear(); auto.studio.position.set(car.x, car.Y - .05, car.z); auto.studio.rotation.set(-Math.PI / 2, 0, car.psi); auto.studio.material.uniforms.uS.value = -(car.travel % 2); studioScene.add(auto.rig); renderer.render(studioScene, extCam); world.scene.add(auto.rig); }
  else { renderer.clear(); const e = extCam.matrixWorld.elements, fl = Math.hypot(e[8], e[10]) || 1; world.update(airU.uCam.value, -e[8] / fl, -e[10] / fl, L); const fx = -Math.sin(car.psi), fz = -Math.cos(car.psi); world.rainU.uVel.value.set(fx * car.vx + fz * car.vy, car.vY, fz * car.vx - fx * car.vy);
    extCam.layers.set(0); renderer.render(world.scene, extCam); const rU = world.roadU; rU.uSSR.value = level > 0 ? 1 : 0; if (level > 0) { renderer.setRenderTarget(rtS); renderer.render(cpS, flat); renderer.setRenderTarget(rtE); rU.uSS.value = rtS.texture; } rU.uVP.value.copy(VP); rU.uFwd.value.set(-e[8], -e[9], -e[10]); extCam.layers.set(1); extCam.layers.enable(2); renderer.render(world.scene, extCam); extCam.layers.set(0); }
  renderer.setRenderTarget(rtB); renderer.render(blurS, flat); prevVP.copy(VP); first = false;
  renderer.setRenderTarget(rtC); renderer.clear(); renderer.render(bgS, flat);
  if (inside) { auto.head.visible = view !== 1; cabU.uEP.value.multiplyMatrices(cabCam.projectionMatrix, cabCam.matrixWorldInverse); cabU.uTr.value = car.travel % 4000; cabU.uLit.value = 11.5; auto.pose(clamp(car.steer * 4.2, -1.75, 1.75) + (body.vib || 0), body); auto.wipe(wipePh); auto.display(car); auto.levers(car); glassU.uSpd.value = clamp(car.vx / 25); glassU.uFlow.value = (tSim * .02 + car.travel * .006) % 500; glassU.uOnly.value = view === 4 ? 1 : 0; renderer.clearDepth(); renderer.render(auto.cab, cabCam); }
  finU.a.value = rtC.texture; { const t = Math.tan(cabCam.fov * Math.PI / 360); finU.uL.value.set(t * W / H, t, inside && level > 0 ? 1 : 0); } finU.uEx.value = st ? 1.25 : .98; finU.uDim.value = fade; finU.uFl.value = flashN > 0 ? 1 : 0; if (flashN > 0) flashN--; renderer.setRenderTarget(null); renderer.render(finS, flat);
}

// ---- driving
let idleHost = false, remotePad = null, flashN = 0; const keys = new Set(); let demo = true, drag = false, muted = false, steerK = 0, paused = false, padOn = false;
function input(dt) {
  if (demo) return autopilot(car);
  const L = keys.has('ArrowLeft') || keys.has('KeyA'), R = keys.has('ArrowRight') || keys.has('KeyD'), t = (L ? 1 : 0) - (R ? 1 : 0); steerK += clamp(t - steerK, -dt * (t ? 3.0 : 4.5), dt * (t ? 3.0 : 4.5));
  let u = { steer: steerK, thr: keys.has('ArrowUp') || keys.has('KeyW') ? 1 : 0, brk: keys.has('ArrowDown') || keys.has('KeyS') ? 1 : 0, hb: keys.has('Space') ? 1 : 0 };
  if (padOn && navigator.getGamepads) for (const g of navigator.getGamepads()) if (g) { const x = g.axes[0] || 0, b = i => g.buttons[i]?.value || 0; if (Math.abs(x) > .06) u.steer = -Math.sign(x) * Math.pow(Math.abs(x), 1.4); u.thr = Math.max(u.thr, b(7)); u.brk = Math.max(u.brk, b(6)); u.hb = Math.max(u.hb, b(0) || b(5)); }
  if (remotePad) { const g = remotePad; if (Math.abs(g.x) > .06) u.steer = -Math.sign(g.x) * Math.pow(Math.abs(g.x), 1.4); u.thr = Math.max(u.thr, g.t); u.brk = Math.max(u.brk, g.b); u.hb = Math.max(u.hb, g.h); }
  return u;
}
let accT = 0; const DT = 1 / 240;
function simulate(dt) { accT = Math.min(accT + dt, .1); while (accT >= DT) { car.step(DT, input(DT)); accT -= DT; tSim += DT; wipePh = (wipePh + DT / (WIPE.T * 2)) % 1; } if (!Number.isFinite(car.x + car.vx + car.Y)) car.reset(car.idx || 0); }
function takeOver() { if (demo) { demo = false; steerK = 0; note('직접 운전 중 · P 자동 주행'); } }
function key(code, down) {
  if (!down) { keys.delete(code); return; } audio(); const again = keys.has(code); keys.add(code);
  if (/^(Arrow|Key[WASD]$|Space)/.test(code)) takeOver(); if (again) return;
  if (code === 'KeyC') setView((view + 1) % VIEWS.length); if (/^Digit[1-5]$/.test(code)) setView(+code[5] - 1); if (code === 'KeyR') { car.reset(car.idx); chasePsi = null; first = true; }
  if (code === 'KeyP') { demo = !demo; if (demo && Math.abs(car.lat) > 3.2) car.reset(car.idx); note(demo ? '자동 주행' : '직접 운전 중'); } if (code === 'KeyM') { muted = !muted; note(muted ? '소리 끔' : '소리 켬'); } if (code === 'KeyQ') { level = (level + 1) % LEVELS.length; autoLevel = false; resize(); note('화질 ' + LEVELS[level].name); } if (code === 'KeyH') help.classList.toggle('off');
}
function setView(v) { view = v; chasePsi = null; first = true; note(VIEWS[v]); }
const help = document.getElementById('help'), noteEl = document.getElementById('note'); let noteT = 0; function note(s) { noteEl.textContent = window.__tr ? window.__tr(s) : s; noteEl.classList.remove('off'); clearTimeout(noteT); noteT = setTimeout(() => noteEl.classList.add('off'), 1800); }
addEventListener('keydown', e => { if (e.ctrlKey || e.metaKey || e.altKey) return; if (/^(Arrow|Space)/.test(e.code)) e.preventDefault(); key(e.code, true); }); addEventListener('keyup', e => key(e.code, false)); addEventListener('blur', () => keys.clear());
addEventListener('gamepadconnected', () => { padOn = true; takeOver(); note('컨트롤러 연결됨'); }); addEventListener('pointerdown', () => { audio(); drag = true; }); addEventListener('pointerup', () => drag = false); addEventListener('pointermove', e => { if (drag && view === 3) { orbit.a -= e.movementX * .006; orbit.e = clamp(orbit.e + e.movementY * .005, -.05, 1.2); } }); addEventListener('wheel', e => { if (view === 3) orbit.d = clamp(orbit.d * Math.exp(e.deltaY * .001), 2.4, 9); }, { passive: true }); addEventListener('resize', () => { if (!MANUAL) resize(); });

// ---- sound: engine harmonics, rain on the roof, tyres, wiper
let au = null; function audio() { if (au || MANUAL) return; try { const c = new (window.AudioContext || window.webkitAudioContext)(), out = c.createGain(); out.gain.value = 0; out.connect(c.destination); const buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; const nz = (type, f, q) => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(b).connect(g).connect(out); s.start(); return { b, g }; };
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700; lp.Q.value = 2; const eg = c.createGain(); eg.gain.value = 0; const sh = c.createWaveShaper(), cv = new Float32Array(257); for (let i = 0; i < 257; i++) cv[i] = Math.tanh((i / 128 - 1) * 2.4); sh.curve = cv; lp.connect(sh).connect(eg).connect(out); const os = [[.5, .5, 'sawtooth'], [1, .55, 'sawtooth'], [1.5, .22, 'square'], [2, .25, 'sawtooth']].map(([m, v, t]) => { const o = c.createOscillator(), g = c.createGain(); o.type = t; o.frequency.value = 40; g.gain.value = v * .5; o.connect(g).connect(lp); o.start(); return { o, m }; });
  au = { c, out, os, lp, eg, rain: nz('bandpass', 2600, .5), tyre: nz('bandpass', 900, .8), wind: nz('lowpass', 500, .3), wip: nz('bandpass', 1500, 2.5) }; } catch { au = null; } }
function sound() { if (!au) return; const t = au.c.currentTime, s = (p, v, k = .04) => p.setTargetAtTime(v, t, k); s(au.out.gain, muted || paused ? 0 : .5, .08); const f = car.rpm / 60 * 2; for (const x of au.os) s(x.o.frequency, f * x.m, .025); s(au.lp.frequency, 260 + car.rpm * .16 + car.thr * 1100); s(au.eg.gain, .13 + car.thr * .17); s(au.rain.g.gain, .055); s(au.wind.g.gain, clamp(car.vx / 40) * .35); s(au.tyre.g.gain, clamp(car.slip * 1.2 + car.spin * .4 + car.hb * .3) * clamp(Math.abs(car.vx) / 8) * .32 + (Math.abs(car.lat) > ROAD_HALF ? .22 * clamp(Math.abs(car.vx) / 10) : 0)); s(au.tyre.b.frequency, Math.abs(car.lat) > ROAD_HALF ? 380 : 1050); s(au.wip.g.gain, .05 * Math.pow(Math.abs(Math.sin(wipePh * 2 * Math.PI)), 3)); }

resize(); let nextQ = performance.now() + 4000, lastT = 0, slowN = 0, frames = 0, msAvg = 16;
function loop(now) { requestAnimationFrame(loop); const raw = (now - lastT) / 1000 || .016; lastT = now; if (document.hidden || idleHost) return; const dt = clamp(raw, .001, .05); if (raw < 1) { msAvg += (raw * 1000 - msAvg) * .05; frames++; } if (!paused) simulate(dt); draw(dt); sound();
  if (autoLevel && frames > 12 && now > nextQ && raw < 1) { nextQ = now + 1500; slowN = msAvg > 21 ? slowN + 1 : 0; if (slowN >= 2 && level > 0) { level--; slowN = 0; msAvg = 16; nextQ = now + 3000; resize(); note('화질을 ' + LEVELS[level].name + '으로 맞췄습니다'); } } }
window.__rally = { car, Track, step(dt) { accT = 0; const n = Math.round(dt / DT); for (let i = 0; i < n; i++) { car.step(DT, input(DT)); tSim += DT; wipePh = (wipePh + DT / (WIPE.T * 2)) % 1; } }, draw, setView, key, get state() { return { view, demo, level, ms: +msAvg.toFixed(1), kmh: Math.round(car.vx * 3.6), gear: car.gear, lat: +car.lat.toFixed(2), s: Math.round(car.s), steer: +car.steer.toFixed(3), calls: renderer.info.render.calls, tris: renderer.info.render.triangles }; }, stats: world.stats, gpu() { const g = renderer.getContext(), e = g.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : '?'; }, setLevel(l) { level = l; autoLevel = false; resize(); }, grab(q = .93) { return renderer.domElement.toDataURL('image/jpeg', q).slice(23); } };
document.getElementById('load').remove(); if (!MANUAL) { requestAnimationFrame(loop); setTimeout(() => help.classList.add('off'), 9000); } window.__ready = true;
