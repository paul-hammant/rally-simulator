// Optional development oracle. Node is not used to build or run the port.
const fs = require('node:fs');
const source = fs.readFileSync(__dirname+'/../game.js', 'utf8');
const start = source.indexOf('// Track, ground and vehicle physics');
const end = source.indexOf('// Compact assets');
if (start < 0 || end <= start) throw Error('Missing physics section');
const {Car,Track:t,autopilot,groundHeight} = new Function(
  source.slice(start,end)+';return {Track,Car,autopilot,groundHeight}')();
const data = fs.readFileSync(__dirname+'/build/reference.bin');
let cursor = 0, worst = 0;
function compare(...values) {
  for (const v of values) {
    const got = data.readDoubleLE(cursor);
    const error = Math.abs(v-got);
    if (!(error < 1e-5)) throw Error('sample '+cursor/8+' expected '+v+' got '+got);
    worst = Math.max(worst,error);
    cursor += 8;
  }
}
let boundary = 0;
for(let i=0;i<t.n;i++) {
  const d = (i%50-25)*.5;
  compare(t.x[i],t.y[i],t.z[i],t.k[i]);
  const height = groundHeight(t.x[i]-t.tz[i]*d,t.z[i]+t.tx[i]*d,i);
  const gap = Math.abs(data.readDoubleLE(cursor)-height);
  if (!(gap < .004)) throw Error('height at segment boundary '+i+' differs by '+gap+' m');
  boundary = Math.max(boundary,gap);
  cursor += 8;
  compare(groundHeight(t.x[i]-t.tz[i]*d+0.25*t.tx[i],t.z[i]+t.tx[i]*d+0.25*t.tz[i],i));
}
const c = new Car();
for(let frame=0;frame<1200;frame++) {
  for(let tick=0;tick<30;tick++) c.step(1/240,autopilot(c));
  compare(c.x,c.z,c.vx,c.Y,c.pitch,c.roll,c.rpm,c.lastLap);
}
for(let test=0;test<4;test++) {
  c.reset(0);
  c.vx=17;
  const u = test===2 ? {steer:0,thr:0,brk:1,hb:0} :
    {steer:test===3?-.7:.7,thr:.3,brk:0,hb:+(test===1)};
  for(let j=0;j<960;j++) {
    c.step(1/240,u);
    if(j%24===0) compare(c.vx,c.vy,c.r,c.pitch,c.roll);
  }
}
if(cursor!==data.length) throw Error('unexpected samples');
console.log(t.n,'boundary heights, largest difference',boundary*1000,'mm');
console.log(cursor/8-t.n,'native samples matched the JavaScript reference, max absolute error',worst);
