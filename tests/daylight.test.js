// node --test tests/*.test.js   (no browser): the day clock and the T and Y keys (src/daylight.js).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./helpers/load.js');

const CC = load();
const D = CC.Daylight;
const NAMES = ['night', 'dawn', 'morning', 'noon', 'afternoon', 'dusk'];
const snap = t => { D.update(1 / 60, t); return D.KEYS.map(k => D.P[k]); };
test.beforeEach(() => { if (D.frozen) D.freeze(0); D.init({ seed: 42 }); });

test('a day is seven minutes and comes round to where it was', () => {
  assert.strictEqual(D.PERIOD, 7 * 60);
  const a = snap(33), b = snap(33 + 420);
  a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-6, D.KEYS[i]));
});

test('the six stops are what they are called', () => {
  assert.deepStrictEqual(D.STOPS.map(s => s.name), NAMES);
  for (const name of NAMES) {
    assert.strictEqual(D.set(name, 10), true);
    assert.strictEqual(D.current, name);
  }
  assert.strictEqual(D.set('brunch', 10), false);
  assert.strictEqual(D.current, 'dusk', 'a word it does not know changes nothing');
});

test('noon: sun at 54 degrees, no stars, lamps out. Night: the reverse', () => {
  D.set('noon', 0);
  assert.strictEqual(Math.round(D.P.alt * 180 / Math.PI), 54);
  assert.deepStrictEqual([D.P.sun, D.P.sky, D.P.lamp, D.P.star, D.P.night], [1, 1, 0, 0, 0]);
  D.set('night', 0);
  assert.deepStrictEqual([D.P.sun, D.P.sky, D.P.lamp, D.P.star, D.P.night], [0, 0, 1, 1, 1]);
});

test('lamps are on at dusk and still burning after dawn', () => {
  D.set('dusk', 0);
  assert.ok(D.P.lamp > 0.5, 'dusk ' + D.P.lamp);
  D.set('dawn', 0);
  assert.ok(D.P.sun > 0 && D.P.lamp > 0.5, 'dawn ' + D.P.lamp);
});

test('nothing in the day jumps or leaves 0..1, and it runs through the hours in order', () => {
  let last = snap(0);
  const seen = [];
  for (let t = 0.1; t < 420; t += 0.1) {
    const v = snap(t);
    D.KEYS.forEach((k, i) => {
      if (k !== 'night') assert.ok(Math.abs(v[i] - last[i]) < 0.03, `${k} jumps at ${t}`);
      if (k !== 'alt' && k !== 'az') assert.ok(v[i] >= 0 && v[i] <= 1, `${k} ${v[i]}`);
    });
    last = v;
    if (seen[seen.length - 1] !== D.current) seen.push(D.current);
  }
  const from = NAMES.indexOf(seen[0]);
  seen.forEach((name, i) => assert.strictEqual(name, NAMES[(from + i) % 6]));
  assert.ok(seen.length >= 6);
});

test('building the same seed again, as a change of world does, keeps the hour the viewer chose', () => {
  D.set('noon', 0);
  D.init({ seed: 42 });
  D.update(0, 0);
  assert.strictEqual(D.current, 'noon');
  D.freeze(0);
  D.init({ seed: 42 });
  D.update(0, 200);
  assert.deepStrictEqual([D.current, D.frozen], ['noon', true]);
});

test('left alone, the seed picks the opening hour, between afternoon and early night', () => {
  const opening = seed => { const d = load().Daylight; d.init({ seed }); return d.P.phase; };
  const hours = [1, 2, 3, 4, 5, 6].map(opening);
  assert.strictEqual(opening(1), hours[0]);
  assert.strictEqual(new Set(hours).size, hours.length);
  for (const h of hours) assert.ok(h >= 0.6 && h < 1, 'phase ' + h);
});

test('T steps forward through the stops and Shift+T back', () => {
  D.set('night', 5);
  const press = dir => { D.step(5, dir); D.update(0, 5); return D.current; };
  assert.deepStrictEqual([1, 1, 1, 1, 1, 1].map(press), ['dawn', 'morning', 'noon', 'afternoon', 'dusk', 'night']);
  assert.deepStrictEqual([-1, -1, -1, -1, -1, -1].map(press), ['dusk', 'afternoon', 'noon', 'morning', 'dawn', 'night']);
});

test('Y stops the clock where it is, T still works, and Y again goes on without a jump', () => {
  const at = snap(100);
  assert.strictEqual(D.freeze(100), true);
  assert.deepStrictEqual(snap(250), at, 'stopped');
  D.step(250, 1);
  const stepped = snap(260);
  assert.notDeepStrictEqual(stepped, at);
  assert.strictEqual(D.freeze(300), false);
  snap(300).forEach((v, i) => assert.ok(Math.abs(v - stepped[i]) < 1e-6, D.KEYS[i]));
  assert.notDeepStrictEqual(snap(330), stepped, 'running again');
});
