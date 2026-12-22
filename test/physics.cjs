// Physics checks without a browser:  node test/physics.cjs
const fs = require('fs'), path = require('path');
const all = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');
const src = all.slice(all.indexOf('// Track, ground and vehicle physics'), all.indexOf('// Compact assets'));
const { Track, Car, autopilot, CAR } = new Function(src + ';return {Track,Car,autopilot,CAR};')();
let bad = 0; const ok = (name, pass, info = '') => { console.log((pass ? 'ok   ' : 'FAIL ') + name + '  ' + info); if (!pass) bad++; };
const DT = 1 / 240, fin = c => [c.x, c.z, c.Y, c.vx, c.vy, c.r, c.pitch, c.roll].every(Number.isFinite);
let kmax = 0; for (const k of Track.k) kmax = Math.max(kmax, Math.abs(k));
console.log(`track ${Track.len.toFixed(0)} m, tightest radius ${(1 / kmax).toFixed(1)} m`);
{ const c = new Car(); for (let i = 0; i < 240 * 4; i++) c.step(DT, { steer: 0, thr: 0, brk: 0, hb: 0 });
  ok('parked car stays put', Math.hypot(c.x - Track.x[0], c.z - Track.z[0]) < 3 && Math.abs(c.vY) < .05, `moved ${Math.hypot(c.x - Track.x[0], c.z - Track.z[0]).toFixed(2)} m`); }
{ const c = new Car(); let t = 0, maxLat = 0, vmax = 0, off = 0, air = 0, minLoad = 9, gears = new Set(), laps = [], slipMax = 0;
  while (t < 260 && laps.length < 2) { const l = c.lastLap; c.step(DT, autopilot(c)); t += DT; maxLat = Math.max(maxLat, Math.abs(c.lat)); vmax = Math.max(vmax, c.vx); if (Math.abs(c.lat) > 2.75) off += DT; gears.add(c.gear); slipMax = Math.max(slipMax, Math.abs(Math.atan2(c.vy, Math.max(c.vx, 1)))); if (c.lastLap !== l) laps.push(c.lastLap); if (!fin(c)) break; }
  ok('autopilot: two finite laps', laps.length === 2 && fin(c), `laps ${laps.map(x => x.toFixed(1))} s, vmax ${(vmax * 3.6).toFixed(0)} km/h, max offset ${maxLat.toFixed(2)} m, off-road ${off.toFixed(1)} s, gears ${[...gears]}, slip angle ${(slipMax * 57.3).toFixed(0)} deg`);
  ok('autopilot stays near the road', maxLat < 3.6); }
const run = (secs, u, v0 = 0) => { const c = new Car(); let best = 0; for (let i = 0; i < Track.n; i++) { let s = 0; for (let j = 0; j < 90; j++) s = Math.max(s, Math.abs(Track.k[(i + j) % Track.n])); if (!best || s < best[0]) best = [s, i]; } c.reset(best[1]); c.vx = v0; const h = []; for (let i = 0; i < secs * 240; i++) { c.step(DT, typeof u === 'function' ? u(c, i * DT) : u); h.push([c.vx, c.r, c.vy, c.pitch, c.roll]); } return [c, h]; };
{ const [c, h] = run(8, c => ({ ...autopilot(c), thr: 1, brk: 0 })); const i = h.findIndex(a => a[0] > 27.8); ok('0-100 km/h is rally-like', i > 0 && i / 240 > 3 && i / 240 < 8, `${(i / 240).toFixed(1)} s`); }
{ const [c, h] = run(5, c => ({ ...autopilot(c), thr: 0, brk: 1 }), 25); const i = h.findIndex(a => a[0] < .5); let d = 0; for (const a of h) d += Math.max(0, a[0]) / 240; ok('brakes stop it from 90 km/h', i > 0 && d > 30 && d < 75, `${d.toFixed(0)} m`); ok('nose dives when braking', Math.min(...h.slice(20, 200).map(a => a[3])) < -.008); }
{ const L = run(1, { steer: .6, thr: .3, brk: 0, hb: 0 }, 15)[1], R = run(1, { steer: -.6, thr: .3, brk: 0, hb: 0 }, 15)[1]; ok('steer + turns left, - turns right', L[200][1] > .1 && R[200][1] < -.1, `yaw ${L[200][1].toFixed(2)} / ${R[200][1].toFixed(2)} rad/s`); ok('body leans out of the turn', Math.max(...L.slice(20,110).map(a=>a[4])) > .01 && Math.min(...R.slice(20,110).map(a=>a[4])) < -.01, L[90][4].toFixed(3)+' '+R[90][4].toFixed(3)); }
{ const g = run(1.2, { steer: .7, thr: 0, brk: 0, hb: 0 }, 17)[1], hb = run(1.2, { steer: .7, thr: 0, brk: 0, hb: 1 }, 17)[1]; const m = h => Math.max(...h.map(a => Math.abs(Math.atan2(a[2], Math.max(a[0], 1))))); ok('handbrake breaks the rear loose', m(hb) > m(g) * 1.5, `${(m(g) * 57.3).toFixed(0)} → ${(m(hb) * 57.3).toFixed(0)} deg`); }
{ const c = new Car(); let s = 5, r = () => (s = s * 16807 % 2147483647) / 2147483647, u; let good = true; for (let i = 0; i < 240 * 90; i++) { if (i % 60 === 0) u = { steer: r() * 2 - 1, thr: r(), brk: r() < .2 ? r() : 0, hb: r() < .1 ? 1 : 0 }; c.step(DT, u); good = good && fin(c) && Math.abs(c.vx) < 80; } ok('90 s of random inputs stays finite', good); }
{ const a = new Car(), b = new Car(); for (let i = 0; i < 4000; i++) { a.step(DT, autopilot(a)); b.step(DT, autopilot(b)); } ok('same inputs give the same run', a.x === b.x && a.psi === b.psi); }
if (process.argv[2]) { const c = new Car(); for (let i = 0; i < 240*60; i++) { c.step(DT, autopilot(c)); if (Math.abs(c.lat) > 3) { console.log('left the road at', (i/240).toFixed(1)); break; } if (i % 120 === 0) console.log((i/240).toFixed(1), 's', c.s.toFixed(0), 'v', c.vx.toFixed(1), 'lat', c.lat.toFixed(2), 'st', c.steer.toFixed(2), 'beta', Math.atan2(c.vy,Math.max(c.vx,1)).toFixed(2), 'k', Track.k[c.idx].toFixed(3), 'thr', c.thr.toFixed(2), 'brk', c.brk.toFixed(2)); } }
process.exit(bad ? 1 : 0);
