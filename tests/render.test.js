// node --test tests/*.test.js   (no browser): whole frames of every world, the offline renderer and the
// flash check the photosensitivity probes stand on. The probes themselves (tools/*-flicker.cjs) take
// minutes and are run by hand: see "Accessibility" in the README.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { spawnSync } = require('child_process');
const { ROOT, load, scene, page } = require('./helpers/load.js');

const CC = load();
const LAYERS = ['ch', 'col', 'lum', 'kind', 'dist', 'under'];
const copy = f => Object.fromEntries(LAYERS.map(k => [k, f[k].slice()]));
const frames = (engine, o, n = 3) => { const s = scene(engine, o); for (let k = 0; k < n; k++) s.tick(k); return copy(s.frame); };
const mean = a => a.reduce((s, v) => s + v, 0) / a.length;

for (const world of ['cyber', 'west', 'moon', 'japan']) {
  test(`${world}: a frame has sky, ground and things in it, all of them printable`, () => {
    for (const time of ['night', 'noon']) {
      const s = scene(CC, { world, time });
      let f;
      for (let k = 0; k < 3; k++) f = s.tick(k);
      const kinds = [0, 0, 0, 0];
      for (let i = 0; i < f.n; i++) {
        assert.ok(f.ch[i] < CC.GLYPHS.length && f.col[i] < CC.PALETTE.length && f.kind[i] < 4, 'cell ' + i);
        assert.ok(f.dist[i] > 0, `cell ${i} depth ${f.dist[i]}`);
        if (f.kind[i] === 0) assert.ok(f.dist[i] > 1e6, `sky at ${f.dist[i]} m`);
        kinds[f.kind[i]]++;
      }
      assert.ok(kinds[0] > 20 && kinds[2] > 50 && kinds[3] > 10, `${time}: ${kinds}`);
      assert.ok(f.lum.filter(v => v > 40).length > f.n * 0.03, time + ': something is lit');
    }
  });

  test(`${world}: the shipped page draws the same frame as src/`, () => {
    const shipped = page().CC;
    assert.deepStrictEqual(frames(shipped, { world, seed: 7 }), frames(load(), { world, seed: 7 }));
  });
}

test('a seed draws the same picture every time, and another seed another', () => {
  const a = frames(load(), { seed: 5 });
  assert.deepStrictEqual(frames(load(), { seed: 5 }), a);
  assert.notDeepStrictEqual(frames(load(), { seed: 6 }).ch, a.ch);
});

test('noon is brighter than night wherever there is air', () => {
  for (const world of ['cyber', 'west', 'japan'])
    assert.ok(mean(frames(CC, { world, time: 'noon' }).under) > 2 * mean(frames(CC, { world, time: 'night' }).under), world);
});

test('UNDER = 0 takes the underpainting away and leaves every glyph as it was', () => {
  const on = frames(CC, { seed: 9 });
  try {
    CC.Compose.UNDER = 0;
    const off = frames(CC, { seed: 9 });
    assert.ok(on.under.some(v => v > 0));
    assert.ok(off.under.every(v => v === 0));
    for (const k of ['ch', 'col', 'lum', 'dist', 'kind']) assert.deepStrictEqual(off[k], on[k], k);
  } finally { CC.Compose.UNDER = 1; }
});

test('a wall is drawn as far away as the building stands, right to the edges of the view', () => {
  const COLS = 80, half = Math.tan(1.25 / 2), CC = load();
  for (const world of ['cyber', 'west', 'japan']) {
    const { city } = scene(CC, { world });
    for (const yaw of [0, 0.7, -2]) {
      const f = CC.makeFrame(COLS, 30), cam = { x: city.startX, z: city.startZ, yaw, eyeY: 1.7, fov: 1.25, horizon: 15, t: 0 };
      CC.clearFrame(f);
      CC.Cast.render(f, cam, city);
      let walls = 0;
      for (let i = 0; i < f.n; i++) {
        if (f.kind[i] !== 1) continue;
        walls++;
        // Go that far along the column's own bearing: it must end on a face of the map's 1 m grid, with a building behind it.
        const b = yaw + Math.atan((2 * (i % COLS + 0.5) / COLS - 1) * half), at = d => [cam.x + Math.sin(b) * d, cam.z + Math.cos(b) * d];
        const off = Math.min(...at(f.dist[i]).map(v => Math.abs(v - Math.round(v))));
        assert.ok(off < 1e-3, `${world} yaw ${yaw} cell ${i}: ${off} m from any wall`);
        assert.ok(city.height(...at(f.dist[i] + 1e-3)) > 0, `${world} yaw ${yaw} cell ${i}: no building there`);
      }
      assert.ok(walls > 50, `${world} yaw ${yaw}: ${walls} wall cells`);
    }
  }
});

test('a point in front of the camera lands on the right cell, one behind it nowhere', () => {
  const pj = CC.Proj.make(), f = CC.makeFrame(80, 30);
  pj.view(f, { x: 10, z: 20, yaw: 0, eyeY: 1.7, fov: 1.25, horizon: 15 }, 0);
  assert.strictEqual(pj.project(10, 1.7, 30), true);
  assert.deepStrictEqual([pj.PJ.x, pj.PJ.y, pj.PJ.d], [40, 15, 10]);
  pj.project(12, 5, 30);
  assert.ok(pj.PJ.x > 40 && pj.PJ.y < 15, 'right and up');
  assert.strictEqual(pj.project(10, 1.7, 10), false);
  pj.view(f, { x: 10, z: 20, yaw: Math.PI / 2, horizon: 15 }, 0);
  assert.strictEqual(pj.project(20, 1.7, 20), true, 'yaw 90 degrees looks along +x');
  assert.ok(Math.abs(pj.PJ.x - 40) < 1e-6);
});

test('tools/headless.cjs dumps the frame the page draws', () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tools/headless.cjs'), '7', '2', '60', '24', '--west', '--time=noon'],
    { encoding: 'utf8', maxBuffer: 1 << 26 });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stderr, /world=west time=noon/);
  const lines = r.stdout.trimEnd().split('\n');
  assert.deepStrictEqual(lines.slice(0, 2), ['CCFRAME 2', '60 24']);
  assert.strictEqual(JSON.parse(lines[3].replace(/^GLYPHS /, '')), CC.GLYPHS.join(''));
  const cells = lines.slice(4, 28).flatMap(l => l.split(' ').map(c => c.split(',').map(Number)));
  // A fresh engine, as the tool has: one that has drawn before remembers a little of it.
  const f = frames(load(), { world: 'west', seed: 7, cols: 60, rows: 24, time: 'noon' });
  assert.deepStrictEqual(cells, Array.from(f.ch, (_, i) => [f.ch[i], f.col[i], f.lum[i], f.kind[i]]));
  assert.deepStrictEqual(lines[28].replace(/^UNDER /, '').split(/[ ,]/).map(Number), Array.from(f.under));
});

test('the flash check catches a flashing screen, and lets a slow, small or steady one through', () => {
  const { Flash } = require(path.join(ROOT, 'tools/composite.cjs'))(CC);
  const judge = (hz, area) => {
    const fl = Flash(30, 12), Y = new Float32Array(360);
    for (let k = 0; k < 180; k++) {
      const on = hz && Math.floor(k / 60 * hz * 2) % 2;
      for (let i = 0; i < 360; i++) Y[i] = on && i % 30 < 30 * area ? 0.6 : 0.1;
      fl.push(Y);
    }
    return fl.result();
  };
  assert.deepStrictEqual([judge(0, 1).bad, judge(0, 1).transitions], [false, 0]);
  assert.strictEqual(judge(10, 1).bad, true, '10 Hz, whole screen');
  assert.strictEqual(judge(5, 1).bad, true, '5 Hz, whole screen');
  assert.strictEqual(judge(2, 1).bad, false, '2 Hz');
  assert.strictEqual(judge(10, 0.05).bad, false, 'a sliver of the screen');
});
