/* A digest of what a world's painter returns — the check a painter refactor wants.
 *
 *   node tools/paint-digest.cjs [world] [samples]        world: cyber (default) west moon japan
 *
 * WHY IT EXISTS. tools/fixtures.sh compares frames, and a frame only contains the cells its pose
 * puts on screen: seventy poses is a few hundred thousand painter calls, concentrated on whatever
 * the walk happens to face. A refactor of facade(), floorTex() or sky() — a memo, a hoisted term,
 * a reordered branch — can be wrong in a branch none of those poses reach, and the fixtures will
 * say "0 differ" about it. This drives the three entry points directly, a few million times, over
 * three seeds, every hour, every weather preset of the world, with and without reduced motion,
 * and prints one SHA-256 of everything they returned (glyph, swatch, lum; the floor's mirror,
 * ripple and water glyph too). Two trees whose painters are the same function print the same line.
 *
 * IT CALLS THEM THE WAY THE CASTER DOES, which matters for exactly the changes it is for: a wall
 * is painted as a RUN of rows up one column at one u and one distance, a floor row as a run of
 * neighbouring columns, a sky column top to bottom — so a memo keyed on "the same bay as the last
 * call" is exercised on its hits as well as its misses, and across the jumps between runs.
 *
 * HOW TO USE IT. Run it in the tree you started from and in the tree you changed, same arguments,
 * and compare the lines. It is deterministic and has no pass or fail of its own: a change that is
 * MEANT to alter what a painter returns changes the digest, and the fixtures and the census are
 * then the tools that say whether the new picture is right.
 */
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const root = path.join(__dirname, '..');
const WORLD = process.argv[2] || 'cyber';
const N = +(process.argv[3] || 1200000);

global.CC = require(path.join(root, 'src/core.js'));
global.window = undefined;
const order = ['src/world.js', 'src/proj.js', 'src/daylight.js', 'src/weather_state.js', 'src/city.js', 'src/surfaces.js', 'src/raycast.js', 'src/control.js'];
for (const pf of fs.readdirSync(path.join(root, 'src')).sort())
  if (/^surf_.*\.js$/.test(pf)) order.splice(order.indexOf('src/raycast.js'), 0, 'src/' + pf);
for (const rel of order) { const p = path.join(root, rel); if (fs.existsSync(p)) require(p); }
const CC = global.CC;
if (!CC.World.at(WORLD)) { console.error('paint-digest: no such world: ' + WORLD); process.exit(2); }
CC.World.force(WORLD);
const Surf = CC.Surf;

const hsh = crypto.createHash('sha256');
const buf = Buffer.alloc(4);
/* The input stream: a fixed xorshift-multiply, so the run is the same run on every machine. */
let rs = 0x1234567;
const rnd = () => { rs = (Math.imul(rs ^ (rs >>> 15), 0x2c1b3c6d) + 0x9e3779b9) | 0; rs ^= rs >>> 13; return (rs >>> 0) / 4294967296; };
function take(o, tag) {
  buf[0] = o.ch & 255; buf[1] = o.col & 255; buf[2] = o.lum & 255; buf[3] = tag;
  hsh.update(buf);
}

const HOURS = ['night', 'dawn', 'morning', 'noon', 'afternoon', 'dusk'];
const SEEDS = [3, 42, 977], CONFIGS = 14, FRAMES = 6;
let calls = 0;
for (const seed of SEEDS) {
  const city = CC.City.make(seed);
  CC.Daylight.init(city);
  CC.Weather.init(city, CC.mulberry(seed ^ 0x5bf03635));
  const presets = CC.Weather.PRESETS.map(p => p.name);
  /* Real lot records, from round the start pose, bound the way raycast.js's bindCell binds them. */
  const recs = [];
  const sx0 = Math.floor(city.startX), sz0 = Math.floor(city.startZ);
  for (let gx = -60; gx <= 60 && recs.length < 400; gx += 3) for (let gz = -60; gz <= 60; gz += 3) {
    const r = city.cell(sx0 + gx, sz0 + gz);
    if (r) recs.push({ r: r, h: city.height(sx0 + gx, sz0 + gz) });
  }
  const SC = { seed: 0, style: 0, litRate: 0.3, accent: 0, hue: undefined, h: 0, faceX: 1, side: 1 };
  for (let cfg = 0; cfg < CONFIGS; cfg++) {
    const tm = HOURS[cfg % HOURS.length], wx = presets[cfg % presets.length];
    CC.reducedMotion = cfg === 11;
    let t = 3 + cfg * 7.31;
    CC.Weather.set(wx, 0);
    /* seven seconds for the forced preset's blend to land, the hour pinned throughout */
    for (let k = 0; k < 420; k++) { CC.Daylight.set(tm, k / 60); CC.Daylight.update(1 / 60, k / 60); CC.Weather.update(1 / 60, k / 60); }
    for (let frame = 0; frame < FRAMES; frame++) {
      t += 1 / 60 + (frame === 3 ? 2.7 : 0);
      CC.Daylight.set(tm, t); CC.Daylight.update(1 / 60, t); CC.Weather.update(1 / 60, t);
      Surf.configure({ grid: 8, streetX: city.startX, streetPeriod: 0, half: 3.1 + rnd() * 3, horizon: 33.6, rows: 60,
                       skyVScale: 1, skyK: 160, swap: frame & 1 });
      Surf.cfg.xn = 0; Surf.cfg.rivD = city.rivD ? city.rivD : null;
      Surf.beginFrame(t);
      const per = Math.floor(N / (SEEDS.length * CONFIGS * FRAMES));
      let n = 0;
      while (n < per) {
        const kind = rnd();
        if (kind < 0.62 && recs.length) {
          /* a wall hit: one record, one u, one distance, the rows climbing it */
          const R = recs[(rnd() * recs.length) | 0], rec = R.r;
          SC.seed = (rec.seed * 4294967296) | 0; SC.style = rec.style | 0; SC.litRate = rec.litRate;
          SC.accent = rec.accent; SC.hue = rec.hue;
          SC.h = R.h; SC.faceX = rnd() < 0.5 ? 1 : 0; SC.side = rnd() < 0.5 ? 1 : -1;
          const u = (rnd() - 0.5) * 400, dist = 0.6 + rnd() * rnd() * 150, rows = 1 + ((rnd() * 60) | 0);
          const step = (0.02 + dist / 121) * (0.5 + rnd());
          let v = rnd() < 0.5 ? rnd() * 3 : rnd() * (R.h + 4);
          for (let r = 0; r < rows && n < per; r++, n++, calls++) { take(Surf.facade(u, v, SC, dist, t), 1); v += step; }
        } else if (kind < 0.86) {
          /* a floor row: its own distance, a run of neighbouring columns */
          const d = 0.5 + rnd() * rnd() * 180, wz0 = city.startZ + (rnd() - 0.5) * 200, wx0 = city.startX + (rnd() - 0.5) * 60;
          const cols = 1 + ((rnd() * 40) | 0);
          for (let c = 0; c < cols && n < per; c++, n++, calls++) {
            const o = Surf.floorTex(wx0 + c * d * 0.011, wz0 + c * 0.003, d, t);
            take(o, 2);
            buf.writeFloatLE(o.mir || 0, 0); hsh.update(buf);
            buf.writeFloatLE(o.rip || 0, 0); hsh.update(buf);
            buf[0] = o.wch & 255; hsh.update(buf.subarray(0, 1));
          }
        } else {
          /* a column of sky, walked downward as the caster walks it */
          const sx = Math.floor((rnd() - 0.5) * 2000), top = (rnd() * 20) | 0, rows = 1 + ((rnd() * 34) | 0);
          for (let q = top + rows - 1; q >= top && n < per; q--, n++, calls++) take(Surf.sky(sx, q, t), 3);
        }
      }
    }
  }
}
console.log(WORLD + ' ' + calls + ' calls  ' + hsh.digest('hex'));
