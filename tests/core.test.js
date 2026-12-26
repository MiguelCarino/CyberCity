// node --test tests/*.test.js   (no browser): the frame, the random streams and the print (src/core.js).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./helpers/load.js');

const CC = load();
const { P } = CC;

test('put() keeps the nearest thing in a cell and refuses the rest', () => {
  const f = CC.makeFrame(4, 3);
  CC.clearFrame(f);
  assert.strictEqual(CC.put(f, 1, 2, 5, P.amber, 100, 10), true);
  const i = 2 * 4 + 1;
  assert.deepStrictEqual([f.ch[i], f.col[i], f.lum[i], f.dist[i], f.kind[i]], [5, P.amber, 100, 10, 3]);
  assert.strictEqual(CC.put(f, 1, 2, 6, P.red, 200, 11), false, 'behind');
  assert.strictEqual(CC.put(f, 1, 2, 6, P.red, 200, 10), false, 'same depth: first one stays');
  assert.strictEqual(CC.put(f, 1, 2, 6, P.red, 200, NaN), false, 'no depth');
  assert.strictEqual(f.ch[i], 5);
  assert.strictEqual(CC.put(f, 1, 2, 6, P.red, 200, 9, 1), true, 'in front');
  assert.deepStrictEqual([f.ch[i], f.kind[i]], [6, 1]);
});

test('put() clamps the brightness and ignores cells off the grid', () => {
  const f = CC.makeFrame(4, 3);
  CC.clearFrame(f);
  CC.put(f, 0, 0, 1, 0, 999, 1);
  CC.put(f, 1, 0, 1, 0, -5, 1);
  assert.deepStrictEqual([f.lum[0], f.lum[1]], [255, 0]);
  const before = f.ch.slice();
  for (const [x, y] of [[-1, 0], [4, 0], [0, -1], [0, 3]]) assert.strictEqual(CC.put(f, x, y, 9, 0, 50, 1), false);
  assert.deepStrictEqual(f.ch, before, 'x = 4 must not wrap onto the next row');
});

test('clearFrame() leaves an empty sky', () => {
  const f = CC.makeFrame(3, 2);
  CC.poke(f, 4, 7, 2, 80, 3, 1);
  CC.clearFrame(f);
  for (const k of ['ch', 'col', 'lum', 'kind']) assert.ok(f[k].every(v => v === 0), k);
  assert.ok(f.dist.every(d => d === Infinity));
});

test('mulberry() repeats for a seed, differs between seeds and stays in 0..1', () => {
  const take = seed => { const r = CC.mulberry(seed); return Array.from({ length: 200 }, r); };
  assert.deepStrictEqual(take(42), take(42));
  assert.notDeepStrictEqual(take(42), take(43));
  assert.deepStrictEqual(take(-1), take(4294967295), 'a seed is 32 bits');
  assert.ok(take(7).every(v => v >= 0 && v < 1));
});

test('hash2() is stable, spread over 0..1, and sees all three arguments', () => {
  let sum = 0, n = 0;
  for (let x = -40; x < 40; x++) for (let y = -40; y < 40; y++) {
    const h = CC.hash2(x, y, 9);
    assert.ok(h >= 0 && h <= 1);
    sum += h; n++;
  }
  assert.ok(Math.abs(sum / n - 0.5) < 0.03, 'mean ' + sum / n);
  assert.strictEqual(CC.hash2(3, 4, 5), CC.hash2(3, 4, 5));
  assert.strictEqual(new Set([CC.hash2(3, 4, 5), CC.hash2(4, 3, 5), CC.hash2(3, 4, 6), CC.hash2(3, 5, 5)]).size, 4);
});

test('vnoise() has no steps in it, across whole numbers and below zero too', () => {
  for (let x = -3; x < 3; x += 0.001) {
    const v = CC.vnoise(x, 11);
    assert.ok(v >= 0 && v <= 1);
    assert.ok(Math.abs(v - CC.vnoise(x + 0.001, 11)) < 0.01, 'step at ' + x);
  }
});

test('the palette, its names and both exposure ladders have the same length', () => {
  const n = CC.PALETTE.length;
  assert.deepStrictEqual(Object.values(P).sort((a, b) => a - b), Array.from({ length: n }, (_, i) => i));
  for (const ladder of [CC.EXPOSURE, CC.EXPOSURE_DAY]) {
    assert.strictEqual(ladder.length, n);
    assert.ok(ladder.every(v => v > 0 && v <= 1));
  }
  assert.ok(CC.PALETTE.every(c => c.length === 3 && c.every(v => Number.isInteger(v) && v >= 0 && v <= 255)));
});

test('g() finds every glyph, and gives a blank for one the page has not got', () => {
  CC.GLYPHS.forEach((c, i) => assert.strictEqual(CC.g(c), i, c));
  assert.strictEqual(CC.g('é'), 0);
  assert.strictEqual(CC.GLYPHS[0], ' ');
});

test('tone(): brighter in is never darker out, at any hour, colour or distance', () => {
  try {
    for (const mix of [0, 0.5, 1]) {
      CC.setDayMix(mix, mix);
      for (let c = 0; c < CC.PALETTE.length; c++) for (const d of [1, 40, 124, Infinity]) {
        const f = CC.makeFrame(256, 1);
        for (let l = 0; l < 256; l++) CC.poke(f, l, 1, c, l, d, 1);
        CC.tone(f);
        assert.strictEqual(f.lum[0], 0);
        for (let l = 1; l < 256; l++) assert.ok(f.lum[l] >= f.lum[l - 1], `mix ${mix} colour ${c} dist ${d} lum ${l}`);
        assert.ok(f.lum[255] > 0);
      }
    }
  } finally { CC.setDayMix(0, 0); }
});

test('daylight lifts the surfaces and dims the sodium lamp', () => {
  const print = (c, day) => {
    CC.setDayMix(day, day);
    const f = CC.makeFrame(1, 1);
    CC.poke(f, 0, 1, c, 200, 1, 1);
    CC.tone(f);
    return f.lum[0];
  };
  try {
    for (const c of [P.white, P.sand, P.stone, P.timber]) assert.ok(print(c, 1) > print(c, 0), 'colour ' + c);
    assert.ok(print(P.amber, 1) < print(P.amber, 0));
  } finally { CC.setDayMix(0, 0); }
});

test('setDayMix() holds nonsense inside 0..1', () => {
  CC.setDayMix(9, 9);
  assert.deepStrictEqual([CC.dayMix, CC.daySun], [1, 1]);
  CC.setDayMix(NaN, -3);
  assert.deepStrictEqual([CC.dayMix, CC.daySun], [0, 0]);
});
