// node --test tests/*.test.js   (no browser): the map a seed makes and the walk through it (src/city.js).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./helpers/load.js');

const CC = load();
const WORLDS = ['cyber', 'west', 'moon', 'japan'];
const make = (world, seed) => { CC.World.force(world); return CC.City.make(seed); };
const patch = (c, x0 = -64, z0 = -64, n = 128) => {
  const out = [];
  for (let z = z0; z < z0 + n; z++) for (let x = x0; x < x0 + n; x++) out.push(c.height(x, z));
  return out;
};

test('a seed is a place: the same twice, another for another seed or world', () => {
  for (const w of WORLDS) assert.deepStrictEqual(patch(make(w, 42)), patch(make(w, 42)), w);
  assert.notDeepStrictEqual(patch(make('cyber', 42)), patch(make('cyber', 43)));
  assert.notDeepStrictEqual(patch(make('cyber', 42)), patch(make('west', 42)));
  assert.deepStrictEqual(patch(make('cyber', -1)), patch(make('cyber', 4294967295)));
});

test('the map does not depend on the way you walked in, or on old blocks being forgotten', () => {
  const a = make('cyber', 7), b = make('cyber', 7);
  const want = patch(a);
  // Over 2048 chunks of 16 m: more than the city keeps, so the blocks round 0,0 are dropped and rebuilt.
  patch(b, 0, 0, 16);
  for (let x = 0; x < 2300; x++) b.height(x * 16, 5000);
  assert.deepStrictEqual(patch(b), want);
});

test('walls have a building behind them and streets do not', () => {
  for (const w of WORLDS) {
    const c = make(w, 3);
    let walls = 0, open = 0;
    for (let z = -60; z < 60; z++) for (let x = -60; x < 60; x++) {
      const h = c.height(x, z), rec = c.cell(x, z);
      assert.ok(h >= 0 && h <= CC.Cast.HMAX, `${w} ${x},${z}: ${h}`);
      assert.strictEqual(rec === null, h <= 0, `${w} ${x},${z}`);
      assert.strictEqual(c.isStreet(x, z), h <= 0);
      if (!rec) { open++; continue; }
      walls++;
      assert.strictEqual(rec.h, h);
      assert.ok(c.DISTRICTS[rec.did].name === rec.district);
      assert.ok(rec.hue >= 0 && rec.hue < CC.PALETTE.length && rec.accent < CC.PALETTE.length);
      assert.ok(rec.litRate >= 0 && rec.litRate <= 0.5);
    }
    assert.ok(walls > 100 && open > 1000, `${w}: ${walls} walls, ${open} open`);
  }
});

test('fractions of a metre are in the cell they fall in, below zero too', () => {
  const c = make('cyber', 42);
  for (let i = -40; i < 40; i++) assert.strictEqual(c.height(i + 0.99, -i - 0.01), c.height(i, -i - 1));
});

test('avenues and cross streets are open from one end to the other', () => {
  for (const w of WORLDS) {
    const c = make(w, 11);
    for (let k = -2; k <= 2; k++) {
      for (let s = -150; s < 150; s++) {
        assert.strictEqual(c.height(c.aveX(k), s), 0, `${w} avenue ${k} at ${s}`);
        assert.strictEqual(c.height(s, c.crossZ(k)), 0, `${w} cross street ${k} at ${s}`);
      }
    }
  }
});

test('the walk never enters a wall, never jumps and keeps a walking pace', () => {
  for (const w of WORLDS) for (const seed of [1, 42, 4294967295]) {
    const c = make(w, seed), cam = {};
    let px, pz;
    for (let t = 0; t < 400; t += 0.1) {
      c.camera(cam, c, t);
      assert.ok(c.height(cam.x, cam.z) <= 0, `${w}/${seed} in a wall at ${t}`);
      if (t) assert.ok(Math.hypot(cam.x - px, cam.z - pz) < c.SPEED * 0.1 * 1.25, `${w}/${seed} jumps at ${t}`);
      px = cam.x; pz = cam.z;
      assert.ok(cam.eyeY > 1.5 && cam.eyeY < 1.8);
    }
  }
});

test('the walk picks up its route from the nearest point of it', () => {
  const c = make('cyber', 42), cam = {};
  for (const t of [50, 200, 400]) {
    c.camera(cam, c, t);
    const n = c.nearestRouteS(cam.x, cam.z);
    assert.ok(Math.abs(n.s - c.SPEED * t) < 1.5, `at ${t} s: ${n.s}`);
    assert.ok(n.d < 1);
  }
});

test('only Edo has a canal, and its water is open ground', () => {
  for (const w of ['cyber', 'west', 'moon']) assert.strictEqual(make(w, 5).rivD, undefined, w);
  const c = make('japan', 5);
  let water = 0;
  for (let z = -100; z < 100; z++) for (let x = -20; x < 20; x++)
    if (c.rivD(x + 0.5, z + 0.5) < c.rivHalf) { water++; assert.strictEqual(c.height(x, z), 0); }
  assert.ok(water > 100, 'water ' + water);
});
