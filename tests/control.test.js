// node --test tests/*.test.js   (no browser): keys, mouse, touch, pad and the autopilot (src/control.js).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { load, target } = require('./helpers/load.js');

/* One engine; `rig` is a viewer in front of it, whose clock starts again with every test. */
const pads = { list: [] };
const CC = load({ navigator: { getGamepads: () => pads.list } });
const C = CC.Control;
const city = CC.City.make(42);
const win = target({ innerWidth: 800 }), canvas = target({ style: {}, clientWidth: 800 });
const doc = target({ documentElement: target(), pointerLockElement: null, exitPointerLock() { this.pointerLockElement = null; } });
let now = 0, modal = false, calls = [], cam;
C.attach(win, doc, canvas, {
  city: () => city, now: () => now, blocked: () => modal,
  fullscreen: () => calls.push('fullscreen'), help: () => calls.push('help'), reseed: () => calls.push('reseed'),
  world: w => { calls.push('world ' + w); return 1; }, paused: p => calls.push('paused ' + !!p),
});
const run = s => { for (let i = Math.round(s * 60); i > 0; i--) { now += 1 / 60; C.update(1 / 60, now, cam, city); } };
const key = (code, o) => win.fire('keydown', Object.assign({ code, key: '', target: doc.documentElement }, o));
const up = (code, o) => win.fire('keyup', Object.assign({ code, key: '', target: doc.documentElement }, o));
const driving = () => C.mode === 1;
const forward = (from, yaw) => (cam.x - from.x) * Math.sin(yaw) + (cam.z - from.z) * Math.cos(yaw);

test.beforeEach(() => {
  win.fire('blur');
  pads.list = []; modal = false; now = 0;
  cam = { x: city.startX, z: city.startZ, yaw: 0, eyeY: 1.7, fov: 1.25, horizon: 60 * 0.56, rows: 60 };
  CC.World.force('cyber'); CC.Weather.init(city); CC.Daylight.init(city);
  C.reset(); C.touch = 0;
  run(1);
  calls = [];
});

test('left alone, it walks the city\'s own route', () => {
  const auto = {};
  run(20);
  city.camera(auto, city, now);
  assert.deepStrictEqual([cam.x, cam.z, cam.yaw, cam.eyeY], [auto.x, auto.z, auto.yaw, auto.eyeY]);
  assert.ok(!driving());
});

test('W walks where you look, faster with Shift, slower crouched', () => {
  const pace = (...codes) => {
    C.reset(); now = 0; run(1);
    codes.forEach(c => key(c));
    run(1);
    const v = C.speed;
    codes.forEach(c => up(c));
    return v;
  };
  const walk = pace('KeyW'), sprint = pace('KeyW', 'ShiftLeft'), crouch = pace('KeyW', 'KeyC');
  assert.ok(Math.abs(walk - 2.7) < 0.05, 'walk ' + walk);
  assert.ok(Math.abs(sprint - 5.8) < 0.05, 'run ' + sprint);
  assert.ok(Math.abs(crouch - 1.25) < 0.05, 'crouch ' + crouch);
  assert.ok(Math.abs(pace('KeyW', 'KeyD') - walk) < 0.05, 'no faster on the diagonal');
  assert.ok(pace('KeyW', 'KeyS') < 0.05, 'opposite keys cancel');
});

test('W and S go opposite ways along the view, and letting go stops', () => {
  key('KeyW'); run(0.5);
  const from = { x: cam.x, z: cam.z }, yaw = C.pose.yaw;
  run(1);
  assert.ok(forward(from, yaw) > 1.5);
  up('KeyW'); key('KeyS'); run(0.5);
  const back = { x: cam.x, z: cam.z };
  run(1);
  assert.ok(forward(back, yaw) < -1.5);
  up('KeyS'); run(1.5);
  assert.ok(C.speed < 0.01);
});

test('you cannot walk through a wall', () => {
  key('ShiftLeft');
  for (const [code, look] of [['KeyW', 'ArrowRight'], ['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight'], ['KeyW', 'ArrowLeft']]) {
    key(code); key(look);
    for (let i = 0; i < 40; i++) {
      run(0.1);
      assert.ok(city.height(C.pose.x, C.pose.z) <= 0, `inside a building at ${C.pose.x},${C.pose.z}`);
    }
    up(look); run(3); up(code);
  }
});

test('taking over starts from where the camera already is', () => {
  run(10);
  const was = Object.assign({}, cam);
  key('ArrowRight'); up('ArrowRight'); run(1 / 60);
  assert.ok(driving());
  assert.ok(Math.hypot(cam.x - was.x, cam.z - was.z) < 0.1);
  assert.ok(Math.abs(cam.yaw - was.yaw) < 0.1);
});

test('Tab takes the controls and gives them back; Esc gives them back', () => {
  assert.ok(key('Tab').defaultPrevented, 'the focus must not move');
  run(0.1);
  assert.ok(driving());
  key('Tab'); run(0.1);
  assert.ok(!driving());
  key('KeyW'); up('KeyW'); run(0.1);
  assert.ok(driving());
  key('Escape'); run(5);
  assert.ok(!driving());
});

test('after 15 seconds of nothing the city walks on, from near where you left it', () => {
  key('KeyW'); run(1); up('KeyW'); run(13);
  assert.ok(driving());
  const was = { x: cam.x, z: cam.z };
  run(2.5);
  assert.ok(!driving());
  let px = cam.x, pz = cam.z;
  for (let i = 0; i < 240; i++) {
    run(1 / 60);
    assert.ok(Math.hypot(cam.x - px, cam.z - pz) < 0.25, 'the camera jumps');
    px = cam.x; pz = cam.z;
  }
  assert.ok(Math.hypot(cam.x - was.x, cam.z - was.z) < 15);
});

test('a W held for a minute is not nothing', () => {
  key('KeyW');
  for (let i = 0; i < 600; i++) { run(0.1); key('KeyW', { repeat: true }); }
  assert.ok(driving());
});

test('pausing keeps the controls however long you look', () => {
  key('KeyW'); up('KeyW'); run(0.1);
  key('KeyP');
  assert.deepStrictEqual([C.paused, calls], [1, ['paused true']]);
  run(60);
  assert.ok(driving());
  assert.ok(key('Space').defaultPrevented, 'the page must not scroll');
  assert.deepStrictEqual([C.paused, calls], [0, ['paused true', 'paused false']]);
});

test('dragging the mouse turns the view by exactly what was dragged', () => {
  canvas.fire('pointerdown', { pointerId: 1, pointerType: 'mouse', clientX: 400, clientY: 200 });
  win.fire('pointermove', { pointerId: 1, clientX: 401, clientY: 200 });
  run(1 / 60);
  const yaw = C.pose.yaw;
  run(1);
  const from = C.pose.yaw;
  win.fire('pointermove', { pointerId: 1, clientX: 501, clientY: 200 });
  run(2);
  assert.ok(yaw <= from);
  assert.ok(Math.abs(C.pose.yaw - from - 100 * 0.0022) < 1e-4);
  win.fire('pointerup', { pointerId: 1 });
  const still = C.pose.yaw;
  win.fire('pointermove', { pointerId: 1, clientX: 700, clientY: 200 });
  run(1);
  assert.strictEqual(C.pose.yaw, still, 'button up: just a mouse passing');
});

test('a violent flick is spread out, and looking up stops at the limit', () => {
  key('Tab'); run(0.1);
  canvas.fire('pointerdown', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 0 });
  win.fire('pointermove', { pointerId: 1, clientX: 900, clientY: -5000 });
  let last = C.pose.yaw;
  for (let i = 0; i < 60; i++) {
    run(1 / 60);
    assert.ok(C.pose.yaw - last <= 3.1 / 60 + 1e-9);
    last = C.pose.yaw;
  }
  run(3);
  assert.ok(Math.abs(C.pose.pitch - 0.30) < 1e-9);
});

test('touch: the left half is a stick, the right half looks', () => {
  const finger = (type, id, x, y) => (type === 'pointerdown' ? canvas : win)
    .fire(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: y });
  finger('pointerdown', 1, 100, 300);
  finger('pointermove', 1, 105, 295); run(0.5);
  assert.ok(!driving(), 'a thumb that has hardly moved');
  finger('pointermove', 1, 100, 255); run(1);
  assert.ok(driving());
  const half = C.speed;
  assert.ok(half > 0.8 && half < 2.6, 'part way: ' + half);
  finger('pointermove', 1, 100, 200); run(1);
  assert.ok(C.speed > 5, 'pushed right out: running');
  const yaw = C.pose.yaw;
  finger('pointerdown', 2, 600, 300);
  finger('pointermove', 2, 650, 300); run(1);
  assert.ok(Math.abs(C.pose.yaw - yaw - 50 * 0.0038) < 1e-4, 'both thumbs at once');
  finger('pointerup', 1, 100, 200); run(1.5);
  assert.ok(C.speed < 0.01);
});

test('the wheel zooms, within limits', () => {
  for (let i = 0; i < 40; i++) win.fire('wheel', { deltaY: -100 });
  run(3);
  assert.ok(Math.abs(cam.fov - 1.02) < 1e-3, 'in ' + cam.fov);
  for (let i = 0; i < 40; i++) win.fire('wheel', { deltaY: 100 });
  run(3);
  assert.ok(Math.abs(cam.fov - 1.52) < 1e-3, 'out ' + cam.fov);
});

test('a gamepad drives; a stick at rest does not', () => {
  const pad = { connected: true, axes: [0.1, -0.12, 0.05, 0], buttons: [] };
  pads.list = [null, pad];
  win.fire('gamepadconnected');
  run(2);
  assert.ok(!driving(), 'drift inside the dead zone');
  pad.axes = [0, -1, 0, 0]; run(1);
  assert.ok(driving());
  assert.ok(Math.abs(C.speed - 2.7) < 0.05);
  const yaw = C.pose.yaw;
  pad.axes = [0, 0, 1, 0]; run(0.5);
  assert.ok(C.pose.yaw > yaw + 0.5);
});

test('Y on the pad goes to the next world once per press', () => {
  const pad = { connected: true, axes: [0, 0, 0, 0], buttons: [0, 0, 0, { pressed: true, value: 1 }] };
  pads.list = [pad];
  win.fire('gamepadconnected');
  run(1);
  assert.deepStrictEqual(calls, ['world west']);
  pad.buttons[3] = { pressed: false, value: 0 }; run(0.1);
  pad.buttons[3] = { pressed: true, value: 1 }; run(0.1);
  assert.strictEqual(calls.length, 2);
});

test('digits are worlds, Shift and a digit is weather', () => {
  key('Digit2', { key: '2' });
  key('', { key: '4' });              // a layout whose digits are not on the digit row
  key('Digit5', { key: '5' });        // there is no fifth world
  assert.deepStrictEqual(calls, ['world 2', 'world 4']);
  key('Digit4', { key: '$', shiftKey: true });
  CC.Weather.update(0, now + 5);
  assert.strictEqual(CC.Weather.current, 'downpour');
  key('Digit7', { key: '&', shiftKey: true });
  CC.Weather.update(0, now + 6);
  assert.strictEqual(CC.Weather.current, 'downpour', 'there is no seventh weather');
  assert.strictEqual(calls.length, 2);
});

test('the other keys do what the help says, and none of them takes the camera', () => {
  key('KeyF'); key('KeyN'); key('KeyH'); key('', { key: '?' });
  assert.deepStrictEqual(calls, ['fullscreen', 'reseed', 'help', 'help']);
  key('BracketRight'); CC.Weather.update(0, now + 5);
  assert.strictEqual(CC.Weather.P.forced, true);
  key('KeyY'); assert.strictEqual(CC.Daylight.frozen, true);
  key('KeyY'); assert.strictEqual(CC.Daylight.frozen, false);
  const offset = CC.Daylight.offset;
  key('KeyT'); assert.notStrictEqual(CC.Daylight.offset, offset);
  run(0.5);
  assert.ok(!driving());
});

test('keys meant for something else are left alone', () => {
  for (const o of [{ metaKey: true }, { ctrlKey: true }, { altKey: true }, { target: { tagName: 'INPUT' } },
    { target: { tagName: 'DIV', isContentEditable: true } }]) { key('KeyN', o); key('KeyW', o); }
  key('Space', { target: { tagName: 'BUTTON' } });    // Space presses the focused button
  modal = true;
  key('KeyN'); key('KeyW'); key('Digit2', { key: '2' });
  run(0.5);
  assert.deepStrictEqual(calls, []);
  assert.ok(!driving());
});

test('losing the window lets go of every key', () => {
  key('KeyW'); key('ShiftLeft'); run(1);
  win.fire('blur'); run(1.5);
  assert.ok(C.speed < 0.01);
});

test('reduced motion halves the pace', () => {
  CC.reducedMotion = true;
  try {
    key('KeyW'); run(1);
    assert.ok(Math.abs(C.speed - 1.35) < 0.05, 'pace ' + C.speed);
  } finally { CC.reducedMotion = false; }
});

test('reduced motion turns the view much more slowly, and still all the way', () => {
  const flick = reduced => {
    C.reset(); now = 0; run(1);
    CC.reducedMotion = reduced;
    key('Tab'); run(0.1);
    const from = C.pose.yaw;
    canvas.fire('pointerdown', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 0 });
    win.fire('pointermove', { pointerId: 1, clientX: 900, clientY: 0 });
    let last = from, peak = 0;
    for (let i = 0; i < 240; i++) { run(1 / 60); peak = Math.max(peak, C.pose.yaw - last); last = C.pose.yaw; }
    win.fire('pointerup', { pointerId: 1 });
    return { peak, turned: last - from };
  };
  try {
    const full = flick(false), calm = flick(true);
    assert.ok(calm.peak < full.peak / 2, `${calm.peak} against ${full.peak} radians a tick`);
    assert.ok(Math.abs(calm.turned - full.turned) < 1e-3, 'no part of the turn is lost');
  } finally { CC.reducedMotion = false; }
});

test('the hint fades in, holds, fades out, and H brings it back', () => {
  assert.deepStrictEqual([0, 1, 5, 8, 9.5, 60].map(C.hintAlpha), [0, 1, 1, 1, 0, 0]);
  now = 60; key('KeyH');
  assert.strictEqual(C.hintAlpha(62), 1);
  now = 62; key('KeyH');
  assert.ok(C.hintAlpha(62.5) < 1);
  assert.strictEqual(C.hintAlpha(64), 0);
});

// BUG: set() answers 1 ("a drive input") for a key coming UP as well, so the release takes the camera
// back a moment after Esc gave it away.
test('Esc while walking still gives the camera back once W is let go', { todo: 'src/control.js:621 a keyup counts as driving' }, () => {
  key('KeyW'); run(1);
  key('Escape'); run(0.1);
  assert.ok(!driving());
  up('KeyW'); run(0.1);
  assert.ok(!driving(), 'letting go of W took the camera again');
});

// BUG, same cause: keyup has none of keydown's checks, so typing in the page's own fields takes the camera.
test('typing a w in a text field does not take the camera', { todo: 'src/control.js:621 a keyup counts as driving' }, () => {
  const field = { target: { tagName: 'INPUT' } };
  key('KeyW', field); up('KeyW', field); run(0.1);
  assert.ok(!driving());
});

// BUG: any auto-repeat sets K.any, whatever the key.
test('holding a key that is not a control does not take the camera', { todo: 'src/control.js keydown: e.repeat always counts as driving' }, () => {
  for (const code of ['BracketRight', 'Escape']) {
    key(code); key(code, { repeat: true }); run(0.1);
    assert.ok(!driving(), code);
    key('Escape');
  }
});
