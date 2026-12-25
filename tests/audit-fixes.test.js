// Regression tests for the December 2026 audit. Run: node --test tests/*.test.js
// They load the real src/ in build.js's order, with no browser and no packages, except the last two,
// which run build.js on a copy and tools/domshim.cjs's reader on the shipped page.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const DT = 1 / 60;
const files = dir => fs.readdirSync(path.join(ROOT, dir)).filter(f => f.endsWith('.js')).sort().map(f => dir + '/' + f);
const compile = (rel, params, tail) => vm.compileFunction(
  fs.readFileSync(path.join(ROOT, rel), 'utf8') + (tail || ''), params, { filename: path.join(ROOT, rel) });

/* A fresh engine: the modules keep state, so every test gets its own. */
function engine(navigator) {
  const CC = compile('src/core.js', ['module'], '\nreturn CC;')(undefined);
  const list = ['world', 'proj', 'daylight', 'weather_state', 'city', 'surfaces'].map(n => 'src/' + n + '.js')
    .concat(files('src').filter(f => /\/surf_/.test(f)), ['src/raycast.js', 'src/control.js'], files('src/elements'));
  for (const rel of list) compile(rel, ['CC', 'module', 'navigator'])(CC, undefined, navigator);
  return CC;
}

/* main.js's build(), without the canvas. `ran` is the age of the city being replaced. */
function build(CC, world, seed, ran) {
  CC.World.force(world);
  const s = { cols: 80, rows: 30 };
  s.city = CC.City.make(seed);
  CC.Daylight.init(s.city, ran);
  CC.Weather.init(s.city);
  CC.Control.reset();
  const rng = CC.mulberry(seed ^ 0x9e3779b9);
  s.els = CC.ELEMENTS.filter(e => CC.inWorld(e, world)).sort((a, b) => (a.layer | 0) - (b.layer | 0));
  for (const e of s.els) if (e.init) e.init(s.city, rng, s);
  s.cam = { x: s.city.startX, z: s.city.startZ, yaw: 0, eyeY: 1.7, fov: 1.25, horizon: s.rows * 0.56, rows: s.rows, t: 0 };
  return s;
}

function target() {
  const L = {};
  return {
    style: {}, tagName: 'DIV',
    addEventListener(type, fn) { (L[type] = L[type] || []).push(fn); },
    fire(type, props) { for (const fn of L[type] || []) fn(Object.assign({ type, target: this, preventDefault() {} }, props)); },
  };
}

/* control.js with its real listeners, on a real city. */
function walk(opts) {
  const o = Object.assign({ seed: 42, hooks: {} }, opts);
  const CC = engine(o.navigator);
  const s = build(CC, 'cyber', o.seed);
  const win = target();
  CC.Control.attach(win, target(), target(), Object.assign({ city: () => s.city, now: () => s.t }, o.hooks));
  s.t = 0; s.CC = CC; s.win = win;
  s.key = (code, p) => win.fire('keydown', Object.assign({ code, key: '' }, p));
  s.up = code => win.fire('keyup', { code, key: '' });
  s.run = sec => {
    let jump = 0;
    for (let i = Math.round(sec * 60); i > 0; i--) {
      const x = s.cam.x, z = s.cam.z;
      s.t += DT;
      CC.Control.update(DT, s.t, s.cam, s.city);
      jump = Math.max(jump, Math.hypot(s.cam.x - x, s.cam.z - z));
    }
    return jump;
  };
  s.run(1);
  return s;
}

/* ---- control ---------------------------------------------------------------------------------- */
for (const how of ['Escape', 'Tab', 'idle'])
  test('giving the camera back fades instead of jumping: ' + how, () => {
    for (const seed of [42, 7, 99]) {
      const s = walk({ seed });
      s.key('KeyD'); s.run(5); s.up('KeyD'); s.run(0.5);
      if (how !== 'idle') s.key(how);
      const jump = s.run(how === 'idle' ? 16 : 1);
      assert.strictEqual(s.CC.Control.mode, 0);
      assert.ok(jump < 0.3, `seed ${seed}: ${jump.toFixed(2)} m in one tick`);
      s.run(20);
      assert.strictEqual(s.CC.Control.blend, 0);
    }
  });

test('taking the camera again during the hand-back does not jump either', () => {
  const s = walk();
  s.key('KeyD'); s.run(5); s.up('KeyD'); s.run(0.5);
  s.key('Escape'); s.run(0.6);
  const yaw = s.cam.yaw;
  s.key('KeyW');
  const jump = s.run(1);
  assert.strictEqual(s.CC.Control.mode, 1);
  assert.ok(jump < 0.3, `${jump.toFixed(2)} m in one tick`);
  assert.ok(Math.abs(s.cam.yaw - yaw) < 0.05);
});

test('a hand-back with a building in the way cuts instead of sliding through the wall', () => {
  const s = walk();
  s.key('KeyD'); s.run(5); s.up('KeyD'); s.run(0.5);
  s.key('Escape');
  const real = s.city.height;
  s.city.height = () => 10;
  s.run(DT);
  s.city.height = real;
  const pose = s.CC.Control.pose;
  assert.ok(Math.hypot(pose.x - s.cam.x, pose.z - s.cam.z) < 1e-9);
});

test('only a drive key held down keeps the camera', () => {
  for (const code of ['Escape', 'KeyT', 'BracketRight']) {
    const s = walk();
    s.key(code); s.run(0.1); s.key(code, { repeat: true }); s.run(0.1);
    assert.strictEqual(s.CC.Control.mode, 0, code);
  }
  const s = walk();
  s.key('KeyW');
  for (let i = 0; i < 20; i++) { s.run(1); s.key('KeyW', { repeat: true }); }
  assert.strictEqual(s.CC.Control.mode, 1, 'twenty seconds of holding W');
});

test('Shift takes nothing by itself and still makes W run', () => {
  const s = walk();
  s.key('ShiftLeft'); s.run(0.1);
  s.key('Digit2', { shiftKey: true }); s.run(0.1); s.up('ShiftLeft'); s.run(0.1);
  assert.strictEqual(s.CC.Control.mode, 0);
  assert.ok(s.CC.Weather.P.forced || s.CC.Weather.set(1, 0), 'the weather key still works');
  s.key('ShiftLeft'); s.key('KeyW'); s.run(2);
  assert.strictEqual(s.CC.Control.mode, 1);
  assert.ok(s.CC.Control.speed > 4, `speed ${s.CC.Control.speed}`);
});

test('the wheel is ignored under a dialog and when it only moves sideways', () => {
  let blocked = true;
  const s = walk({ hooks: { blocked: () => blocked } });
  s.win.fire('wheel', { deltaY: 100 }); s.run(0.5);
  blocked = false;
  s.win.fire('wheel', { deltaY: 0, deltaX: 40 }); s.run(0.5);
  assert.strictEqual(s.CC.Control.mode, 0);
  s.win.fire('wheel', { deltaY: 100 }); s.run(1);
  assert.strictEqual(s.CC.Control.mode, 1);
  assert.ok(s.cam.fov > 1.28, `fov ${s.cam.fov}`);
});

test('holding Y changes world once, whatever other pads are connected', () => {
  const pad = down => ({ connected: true, axes: [0, 0], buttons: [0, 0, 0, down ? 1 : 0] });
  for (const pads of [[pad(1)], [pad(1), pad(0)], [pad(0), pad(1)]]) {
    let n = 0;
    const now = { pads };
    const s = walk({ navigator: { getGamepads: () => now.pads }, hooks: { world: () => { n++; } } });
    assert.strictEqual(n, 1, `${pads.length} pads`);
    now.pads = pads.map(() => pad(0)); s.run(0.2);
    now.pads = pads; s.run(0.5);
    assert.strictEqual(n, 2, 'and once more for a second press');
  }
});

/* ---- weather and clock ------------------------------------------------------------------------ */
test('the weather never steps: asked for, asked again, and released to the schedule', () => {
  const CC = engine(), W = CC.Weather;
  for (const [world, seed] of [['cyber', 42], ['west', 7], ['japan', 99]]) {
    CC.World.force(world);
    W.init({ seed });
    let last = null, released = false;
    for (let i = 1; i < 700 * 60; i++) {
      const t = i * DT;
      if (i === 250 * 60) W.set(5, t);
      if (i === 252 * 60) W.set(0, t);                 // half way through the first blend
      const was = W.P.forced;
      W.update(DT, t);
      released = released || (was && !W.P.forced);
      const now = W.KEYS.map(k => W.P[k]);
      if (last) assert.ok(Math.max(...now.map((v, k) => Math.abs(v - last[k]))) < 0.02, `${world} jumped at ${t.toFixed(2)} s`);
      last = now;
    }
    assert.ok(released, 'the schedule took the weather back');
  }
});

test('a change of world keeps the hour, running, set by hand or stopped', () => {
  for (const act of [() => {}, (D, t) => D.set('noon', t), (D, t) => D.freeze(t)]) {
    const CC = engine(), D = CC.Daylight;
    D.init({ seed: 42 });
    D.update(DT, 200); act(D, 200); D.update(DT, 300);
    const phase = D.P.phase, stopped = D.frozen;
    D.init({ seed: 42 }, 300);
    assert.ok(Math.abs(D.P.phase - phase) < 1e-9, `${phase} became ${D.P.phase}`);
    if (stopped) { D.freeze(5); D.update(DT, 5); assert.ok(Math.abs(D.P.phase - phase) < 1e-9, 'resumes where it stopped'); }
  }
  assert.match(fs.readFileSync(path.join(ROOT, 'src/main.js'), 'utf8'), /Daylight\.init\(city, simT\)/);
});

test('the wind carries things at the speed of the wind, however old the page is', () => {
  const CC = engine();
  const s = build(CC, 'west', 42);
  const fog = s.els.find(e => e.name === 'fogbank');
  let run = 0, sum = 0;
  for (let i = 1; i <= 20 * 60 * 60; i++) {
    CC.Weather.update(DT, i * DT);
    fog.update(DT, i * DT);
    const w = CC.Wind;
    assert.ok(Math.abs((w.run - run) - w.speed * DT) < 1e-6, `at ${(i * DT).toFixed(1)} s`);
    assert.ok(w.sum >= sum);
    run = w.run; sum = w.sum;
  }
  assert.ok(run > 600, `${run} m in twenty minutes`);
  build(CC, 'west', 42);
  assert.strictEqual(CC.Wind.run, 0, 'a new city starts again');
  for (const f of files('src/elements'))
    assert.doesNotMatch(fs.readFileSync(path.join(ROOT, f), 'utf8'), /WIND\.(x|z|speed) \* tt|tt \* WIND\.speed/, f);
});

/* ---- elements and surfaces -------------------------------------------------------------------- */
test('Edo bridges its canals on both sides of zero', () => {
  const CC = engine();
  const s = build(CC, 'japan', 42);
  const bridge = s.els.find(e => e.name === 'jp-bridge');
  const drawn = { neg: [0, 0], pos: [0, 0] };
  CC.Daylight.set('noon', 0);
  for (let z = -600; z < 600; z += 1) {
    if (s.city.rivD(s.cam.x, z) > 1.2 || s.city.rivD(s.cam.x, z - 1) <= 1.2) continue;
    const f = CC.makeFrame(80, 30);
    CC.clearFrame(f);
    Object.assign(s.cam, { z: z - 14, yaw: 0 });
    bridge.draw(f, s.cam, 1);
    const side = z < 0 ? drawn.neg : drawn.pos;
    side[0]++;
    if (f.ch.some(c => c !== 0)) side[1]++;
  }
  assert.ok(drawn.neg[0] > 2 && drawn.pos[0] > 2, JSON.stringify(drawn));
  assert.strictEqual(drawn.neg[1], drawn.neg[0], JSON.stringify(drawn));
  assert.strictEqual(drawn.pos[1], drawn.pos[0], JSON.stringify(drawn));
});

test('no glyph in the city is read from past the end of its table', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/surfaces.js'), 'utf8');
  const m = /if \(h < ([\d.]+)\) \{\s*a = h < 0\.20 \? lite2 : lite;\s*return fset\(FILL\[\((.+?)\) \| 0\]/.exec(src);
  assert.ok(m, 'the noodle-shop back wall moved');
  const at = new Function('h', 'FILL_N', 'return (' + m[2] + ') | 0;');
  const N = /var FILL\s*= \[([^\]]+)\]/.exec(src)[1].split(',').length;
  assert.strictEqual(at(+m[1] - 1e-9, N), N - 1);
  assert.strictEqual(at(0, N), 0);
});

test('leaving the city leaves its food stalls behind', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/elements/street.js'), 'utf8');
  const CC = compile('src/core.js', ['module'], '\nreturn CC;')(undefined);
  for (const n of ['world', 'proj', 'daylight', 'weather_state', 'city', 'surfaces', 'raycast', 'control'])
    compile('src/' + n + '.js', ['CC', 'module'])(CC, undefined);
  vm.compileFunction(src.replace('var stalls = null,', 'CC.stallsNow = function () { return stalls; }; var stalls = null,'),
    ['CC', 'module'])(CC, undefined);
  build(CC, 'cyber', 7);
  assert.ok(CC.stallsNow(), 'the city has stalls');
  for (const w of ['west', 'japan']) { build(CC, 'cyber', 7); build(CC, w, 7); assert.strictEqual(CC.stallsNow(), null, w); }
});

/* ---- the page and its tools ------------------------------------------------------------------- */
/* The shipped main.js with everything it drives stubbed, to see which event asks for fullscreen. */
test('a tap asks for fullscreen when it lifts, a mouse when it presses', () => {
  let asked = 0;
  const win = target(), doc = target(), cv = target();
  Object.assign(doc, { readyState: 'complete', getElementById: () => cv, createElement: () => cv,
    documentElement: { requestFullscreen() { asked++; } } });
  Object.assign(win, { innerWidth: 400, innerHeight: 300, location: { hash: '#42' }, requestAnimationFrame() {} });
  const CC = engine();
  CC.ELEMENTS.length = 0;
  CC.Canvas = { init() {}, setGrid() {}, cellAspect: 0.5625 };
  compile('src/main.js', ['CC', 'module', 'window', 'document', 'history'])(CC, undefined, win, doc, {});
  const at = { target: cv, clientX: 10, clientY: 10, pointerId: 1 };
  for (const pointerType of ['touch', 'pen']) {
    asked = 0;
    win.fire('pointerdown', { ...at, pointerType });
    assert.strictEqual(asked, 0, 'refused by the browser, so not asked');
    win.fire('click', at);
    assert.strictEqual(asked, 1, pointerType);
  }
  asked = 0;
  win.fire('pointerdown', { ...at, pointerType: 'mouse' });
  win.fire('click', at);
  assert.strictEqual(asked, 1, 'mouse, once');
  asked = 0;
  win.fire('cybercity:modal', { detail: { open: true } });
  win.fire('pointerdown', { ...at, pointerType: 'touch' });
  win.fire('click', at);
  assert.strictEqual(asked, 0, 'not under a dialog');
});

test('index.html and w/ are exactly what build.js writes', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cybercity-'));
  try {
    for (const f of ['build.js', 'index.html', 'src']) fs.cpSync(path.join(ROOT, f), path.join(tmp, f), { recursive: true });
    const r = spawnSync(process.execPath, ['build.js'], { cwd: tmp, encoding: 'utf8' });
    assert.strictEqual(r.status, 0, r.stderr);
    for (const f of ['index.html'].concat(files('w')))
      assert.ok(fs.readFileSync(path.join(tmp, f)).equals(fs.readFileSync(path.join(ROOT, f))), f + ' is stale or was edited by hand');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('tools/domshim.cjs can read the shipped page', () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tools/domshim.cjs'), '--only=none'], { encoding: 'utf8', timeout: 60000 });
  assert.doesNotMatch(r.stderr, /Error: domshim/);
});
