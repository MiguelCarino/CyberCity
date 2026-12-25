// node --test tests/*.test.js   (no browser): the weather schedule and the viewer's override (src/weather_state.js).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./helpers/load.js');

const CC = load();
const W = CC.Weather;
const start = (world, seed) => { CC.World.force(world); W.init({ seed }); };
const now = t => { W.update(1 / 60, t); return W.KEYS.map(k => W.P[k]); };
const presets = () => W.PRESETS.map(p => p.name);
const gap = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
/* Seed 42 in the city: storm, then mist from 111 s, then clear from 235 s until 379 s. */
const CLEAR_AT = 300;

test('each world has the presets the README lists', () => {
  const want = { cyber: 'clear drizzle rain downpour mist storm', west: 'blazing breeze dust squall overcast thunder',
    japan: 'clear haze tsuyu shower typhoon kiri', moon: 'vacuum' };
  for (const id in want) {
    start(id, 1);
    assert.deepStrictEqual(presets(), want[id].split(' '), id);
    for (const p of W.PRESETS) {
      assert.strictEqual(p.p.length, W.KEYS.length, p.name);
      assert.ok(p.p.every(v => v >= 0 && v <= 1), p.name);
    }
  }
});

test('the schedule is the seed\'s, whatever order the times are asked in', () => {
  start('cyber', 42);
  const times = [0, 50, 112, 240, 500, 1200, 3000];
  const forward = times.map(now);
  start('cyber', 42);
  assert.deepStrictEqual(times.slice().reverse().map(now).reverse(), forward);
  start('cyber', 43);
  assert.notDeepStrictEqual(times.map(now), forward);
});

test('the scheduled weather changes, never in a jump, and never repeats itself back to back', () => {
  for (const world of ['cyber', 'west', 'japan']) {
    start(world, 7);
    const seen = [];
    let last = now(0);
    for (let t = 0.25; t < 2000; t += 0.25) {
      const v = now(t);
      assert.ok(gap(v, last) < 0.06, `${world} jumps at ${t}`);
      last = v;
      if (seen[seen.length - 1] !== W.P.to) seen.push(W.P.to);
      else assert.ok(!(W.P.blend < 1 && W.P.from === W.P.to), `${world} ${t}: ${W.P.to} into itself`);
    }
    assert.ok(seen.length > 8, `${world}: ${seen}`);
  }
});

test('a city never opens on clear weather', () => {
  for (let seed = 0; seed < 60; seed++) { start('cyber', seed); assert.notStrictEqual(W.current, 'clear', 'seed ' + seed); }
});

test('the Moon has no weather, ever, and cycling it does nothing', () => {
  start('moon', 5);
  for (const t of [0, 100, 5000]) assert.ok(now(t).every(v => v === 0));
  assert.strictEqual(W.cycle(5000, 1), true);
  now(5001);
  assert.strictEqual(W.current, 'vacuum');
});

test('asking for weather by name or number gets it in five seconds, until the schedule moves on', () => {
  start('cyber', 42);
  now(CLEAR_AT);
  assert.strictEqual(W.set('downpour', CLEAR_AT), true);
  assert.deepStrictEqual(now(CLEAR_AT + 5), W.PRESETS[3].p);
  assert.deepStrictEqual([W.current, W.P.forced], ['downpour', true]);
  now(378);
  assert.strictEqual(W.current, 'downpour', 'still held');
  now(395);
  assert.deepStrictEqual([W.current, W.P.forced], ['drizzle', false], 'the schedule took it back');
  assert.strictEqual(W.set(5, 396), true);
  now(402);
  assert.strictEqual(W.current, 'storm');
});

test('weather that does not exist is refused and changes nothing', () => {
  start('cyber', 42);
  const before = now(CLEAR_AT);
  for (const bad of ['dust', '', 6, -1, undefined]) assert.strictEqual(W.set(bad, CLEAR_AT), false, String(bad));
  assert.deepStrictEqual(now(CLEAR_AT), before);
  assert.strictEqual(W.P.forced, false);
});

test('[ and ] step through the presets and wrap', () => {
  start('cyber', 42);
  now(CLEAR_AT);
  const after = dir => { W.cycle(CLEAR_AT, dir); now(CLEAR_AT + 5); return W.current; };
  assert.deepStrictEqual([1, 1, 1, 1, 1, 1].map(after), ['drizzle', 'rain', 'downpour', 'mist', 'storm', 'clear']);
  assert.strictEqual(after(-1), 'storm');
});

test('rel() is 1 at the reference preset, and for a key it does not know', () => {
  start('cyber', 42);
  W.set('rain', 0);
  now(6);
  for (const k of W.KEYS) assert.ok(Math.abs(W.rel(k) - 1) < 1e-9, k);
  assert.strictEqual(W.rel('snow'), 1);
});

// BUG: update() blends a forced preset in from `prev`, the segment BEFORE the one showing. From the
// second segment on, the first frame after the key is the previous weather: a one-frame jump.
test('asking for weather starts from the weather that is showing', { todo: 'src/weather_state.js:269 blends from the previous segment' }, () => {
  start('cyber', 42);
  const showing = now(CLEAR_AT);
  W.set('downpour', CLEAR_AT);
  assert.ok(gap(now(CLEAR_AT), showing) < 0.06, `jumped to ${W.P.from}`);
});

// BUG, same line: changing your mind while one preset is held jumps back too, instead of leaving from it.
test('asking for a second preset starts from the first one', { todo: 'src/weather_state.js:269 blends from the previous segment' }, () => {
  start('cyber', 42);
  W.set('downpour', CLEAR_AT);
  const showing = now(CLEAR_AT + 10);
  W.set('storm', CLEAR_AT + 10);
  assert.ok(gap(now(CLEAR_AT + 10), showing) < 0.06, `jumped to ${W.P.from}`);
});
