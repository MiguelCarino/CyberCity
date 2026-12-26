// node --test tests/*.test.js   (no browser): the shipped index.html, booted against a fake window: the
// address bar, the keys that rebuild the city, pause, and what a resize does (src/main.js).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { page } = require('./helpers/load.js');

const open = (hash, o) => page(Object.assign({ hash, width: 260, height: 200 }, o));
const where = p => [p.CC.World.id, p.CC.Main.seed];

test('the page starts, draws, and has nothing to complain about', () => {
  const p = open('#42');
  p.tick(5);
  assert.deepStrictEqual(p.errors, []);
  assert.deepStrictEqual(where(p), ['cyber', 42]);
  assert.strictEqual(p.raf.length, 1, 'one frame is waiting, not two');
  assert.ok(p.CC.Main.cam.t > 0);
});

test('the address says which world and which seed', () => {
  const want = { '#42': ['cyber', 42], '#0': ['cyber', 0], '#seed=42': ['cyber', 42], '#west/42': ['west', 42],
    '#moon/seed=7': ['moon', 7], '#japan/42': ['japan', 42], '#western/42': ['west', 42], '#lunar/42': ['moon', 42],
    '#apollo/42': ['moon', 42], '#edo/42': ['japan', 42], '#kyoto/42': ['japan', 42], '#-1': ['cyber', 4294967295],
    '#mars/42': ['cyber', 42] };
  const p = open('#1');
  for (const hash in want) {
    p.CC.World.force('cyber');
    p.go(hash);
    assert.deepStrictEqual(where(p), want[hash], hash);
  }
});

test('a word is a seed too, the same one each time', () => {
  const p = open('#tokyo'), seed = p.CC.Main.seed;
  assert.ok(Number.isInteger(seed) && seed > 0);
  assert.strictEqual(open('#tokyo').CC.Main.seed, seed);
  p.go('#osaka');
  assert.notStrictEqual(p.CC.Main.seed, seed);
  p.go('#99999999999');
  assert.ok(p.CC.Main.seed <= 4294967295);
});

test('with no seed it picks one and writes it down, so the address is a link to this place', () => {
  const p = open('');
  assert.strictEqual(p.window.location.hash, '#' + p.CC.Main.seed);
  const west = open('#west/');
  assert.strictEqual(west.window.location.hash, '#west/' + west.CC.Main.seed);
  assert.deepStrictEqual(where(open(west.window.location.hash)), where(west));
});

test('1 to 4 change the world and keep the seed; the address follows', () => {
  const p = open('#42');
  p.key('Digit2', { key: '2' });
  assert.deepStrictEqual([...where(p), p.window.location.hash], ['west', 42, '#west/42']);
  p.key('Digit3', { key: '3' });
  assert.deepStrictEqual([...where(p), p.window.location.hash], ['moon', 42, '#moon/42']);
  p.key('Digit1', { key: '1' });
  assert.deepStrictEqual([...where(p), p.window.location.hash], ['cyber', 42, '#42']);
  p.tick(2);
  assert.deepStrictEqual(p.errors, []);
});

test('each frame draws every element of the world once, far layers first', () => {
  const p = open('#42'), { ELEMENTS, World, inWorld } = p.CC;
  let drawn = [];
  for (const e of ELEMENTS) { const draw = e.draw; e.draw = function (...a) { drawn.push(e); return draw.apply(this, a); }; }
  for (const [n, id] of [['1', 'cyber'], ['2', 'west'], ['3', 'moon'], ['4', 'japan']]) {
    p.key('Digit' + n, { key: n });
    assert.strictEqual(World.id, id);
    drawn = [];
    p.tick(1);
    const names = drawn.map(e => e.name);
    assert.deepStrictEqual(names.slice().sort(), ELEMENTS.filter(e => inWorld(e, id)).map(e => e.name).sort(), id);
    drawn.forEach((e, i) => assert.ok(!i || (e.layer | 0) >= (drawn[i - 1].layer | 0), `${id}: ${names[i]} after ${names[i - 1]}`));
  }
});

test('the hour you chose comes with you to the next world', () => {
  const p = open('#42');
  p.CC.Daylight.set('noon', 0);
  p.key('Digit2', { key: '2' });
  p.tick(2);
  assert.deepStrictEqual([p.CC.World.id, p.CC.Daylight.current], ['west', 'noon']);
});

test('N makes a new city in the same world', () => {
  const p = open('#west/42');
  p.key('KeyN');
  assert.strictEqual(p.CC.World.id, 'west');
  assert.notStrictEqual(p.CC.Main.seed, 42);
  assert.strictEqual(p.window.location.hash, '#west/' + p.CC.Main.seed);
});

test('pause freezes the world, tells the page, and lets you look round', () => {
  const p = open('#42'), said = [];
  p.window.addEventListener('cybercity:paused', e => said.push(e.detail.paused));
  p.tick(5);
  p.key('KeyP');
  const t = p.CC.Main.cam.t, hour = p.CC.Daylight.P.phase, yaw = p.CC.Main.cam.yaw;
  p.key('ArrowRight');
  p.tick(15);
  assert.deepStrictEqual([p.CC.Main.cam.t, p.CC.Daylight.P.phase], [t, hour]);
  assert.ok(p.CC.Main.cam.yaw > yaw);
  p.window.fire('cybercity:pause', { detail: { paused: false } });     // the Resume button
  p.tick(3);
  assert.ok(p.CC.Main.cam.t > t);
  assert.deepStrictEqual(said, [true, false]);
});

test('with the help open the keys are the help\'s, not the city\'s', () => {
  const p = open('#42');
  p.window.fire('cybercity:modal', { detail: { open: true } });
  p.key('Digit2', { key: '2' });
  p.key('KeyN');
  assert.deepStrictEqual(where(p), ['cyber', 42]);
  p.window.fire('cybercity:modal', { detail: { open: false } });
  p.key('Digit2', { key: '2' });
  assert.deepStrictEqual(where(p), ['west', 42]);
});

test('a tab that was away for an hour does not fast-forward', () => {
  const p = open('#42');
  p.tick(3);
  const t = p.CC.Main.cam.t;
  p.clock += 3600e3;
  p.tick(1);
  assert.ok(p.CC.Main.cam.t - t < 0.1);
});

test('resizing changes the grid and stays in the same place; a huge screen gets bigger cells', () => {
  const p = open('#42');
  p.tick(3);
  const { cols, rows } = p.CC.Main, t = p.CC.Main.cam.t;
  Object.assign(p.window, { innerWidth: 390, innerHeight: 320 });
  p.window.fire('resize');
  p.tick(15);
  assert.ok(p.CC.Main.cols > cols && p.CC.Main.rows > rows, `${p.CC.Main.cols}x${p.CC.Main.rows}`);
  assert.deepStrictEqual(where(p), ['cyber', 42]);
  assert.ok(p.CC.Main.cam.t > t);
  Object.assign(p.window, { innerWidth: 7680, innerHeight: 300 });
  p.CC.Main.layout();
  assert.ok(p.CC.Main.cols <= 360 && p.CC.Main.cols > 300, 'columns ' + p.CC.Main.cols);
  assert.deepStrictEqual(p.errors, []);
});

test('reduced motion is read at the start and slows time down', () => {
  const p = open('#42', { reducedMotion: true });
  assert.strictEqual(p.CC.reducedMotion, true);
  p.tick(30);
  assert.ok(p.CC.Main.cam.t > 0.1 && p.CC.Main.cam.t < 0.25, 'after half a second: ' + p.CC.Main.cam.t);
});
