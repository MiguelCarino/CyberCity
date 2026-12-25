// Loads the REAL sources for the tests, with no browser and nothing copied out of them.
//   load()      src/*.js in build.js's own ORDER, each call a fresh engine (the modules keep state)
//   page(opts)  the shipped index.html + w/*.js, booted against a small fake window and canvas
// Files are compiled as functions whose parameters are the browser globals they name, so a test can
// hand each engine its own window, document and navigator.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

/* The module order is read out of build.js, so a file added to the build is in the tests too. */
function order() {
  const m = /const ORDER = (\[[\s\S]*?\n\]);/.exec(read('build.js'));
  if (!m) throw new Error('build.js no longer declares ORDER');
  const js = dir => fs.readdirSync(path.join(ROOT, dir)).filter(f => f.endsWith('.js')).sort().map(f => dir + '/' + f);
  return vm.runInNewContext(m[1]).flatMap(name =>
    name === '@painters' ? js('src').filter(f => /\/surf_/.test(f))
    : name === '@elements' ? js('src/elements')
    : fs.existsSync(path.join(ROOT, 'src', name)) ? ['src/' + name] : []);
}

const compiled = new Map();
function compile(rel, params, tail) {
  if (!compiled.has(rel))
    compiled.set(rel, vm.compileFunction(read(rel) + (tail || ''), params, { filename: path.join(ROOT, rel) }));
  return compiled.get(rel);
}

/* The engine without the canvas or the page loop: what tools/headless.cjs loads. `globals` replaces
 * `navigator`, which control.js reads by its bare name. */
function load(globals) {
  const CC = compile('src/core.js', ['module'], '\nreturn CC;')(undefined);
  for (const rel of order()) {
    if (/\/(core|main|render_canvas)\.js$/.test(rel)) continue;
    compile(rel, ['CC', 'navigator', 'module', 'document', 'window'])(CC, (globals || {}).navigator);
  }
  return CC;
}

/* One world, built and ready to render, in main.js's boot order. */
function scene(CC, o) {
  const s = Object.assign({ world: 'cyber', seed: 42, cols: 80, rows: 30 }, o);
  CC.World.force(s.world);
  s.city = CC.City.make(s.seed);
  CC.Daylight.init(s.city);
  CC.Weather.init(s.city);
  CC.Control.reset();
  const rng = CC.mulberry(s.seed ^ 0x9e3779b9);
  s.els = CC.ELEMENTS.filter(e => CC.inWorld(e, s.world)).sort((a, b) => (a.layer | 0) - (b.layer | 0));
  for (const el of s.els) if (el.init) el.init(s.city, rng, { cols: s.cols, rows: s.rows });
  s.frame = CC.makeFrame(s.cols, s.rows);
  s.cam = { x: s.city.startX, z: s.city.startZ, yaw: 0, eyeY: 1.7, fov: 1.25, horizon: s.rows * 0.56, rows: s.rows, t: 0 };
  s.tick = k => {
    const t = k / 60, f = s.frame;
    if (s.time !== undefined) CC.Daylight.set(s.time, t);
    CC.Daylight.update(1 / 60, t);
    CC.Weather.update(1 / 60, t);
    CC.Control.update(1 / 60, t, s.cam, s.city);
    for (const el of s.els) if (el.update) el.update(1 / 60, t, s.cam);
    s.cam.t = t;
    CC.clearFrame(f);
    CC.Cast.render(f, s.cam, s.city);
    CC.Compose.world(f);
    for (const el of s.els) if (el.draw) el.draw(f, s.cam, t);
    CC.Compose.post(f, s.cam, t);
    return f;
  };
  return s;
}

/* An event target that really dispatches, and remembers nothing else. */
function target(props) {
  const L = {};
  return Object.assign({
    addEventListener(type, fn) { (L[type] = L[type] || []).push(fn); },
    removeEventListener(type, fn) { L[type] = (L[type] || []).filter(f => f !== fn); },
    dispatchEvent(e) { for (const fn of (L[e.type] || []).slice()) fn.call(this, e); return true; },
    fire(type, props) {
      const e = Object.assign({ type, target: this, defaultPrevented: false, stopped: false,
        preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; } }, props);
      this.dispatchEvent(e);
      return e;
    },
  }, props);
}

function canvas() {
  const ctx = new Proxy({}, {
    get(o, k) {
      if (k in o) return o[k];
      if (k === 'measureText') return s => ({ width: s.length * 6, actualBoundingBoxAscent: 7, actualBoundingBoxDescent: 2 });
      if (k === 'createImageData' || k === 'getImageData')
        return (a, b, c, d) => { const w = c || a, h = d || b; return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; };
      return () => {};
    },
  });
  return target({ tagName: 'CANVAS', width: 300, height: 150, style: {}, getContext: () => ctx });
}

/* The shipped page. The theme script and the shared chrome are left out by name: they are the
 * Branding repo's. `CC` is handed out just before main.js runs, since the bundle leaks nothing. */
const MARK = '/* src/main.js */';
function page(o) {
  o = Object.assign({ hash: '', width: 420, height: 300, reducedMotion: false }, o);
  const html = read('index.html');
  const scripts = [];
  for (const [, attrs, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
    const src = /\bsrc="(w\/[\w-]+\.js)/.exec(attrs);
    if (src) scripts.push([src[1], read(src[1])]);
    else if (body.includes(MARK)) scripts.push(['index.html', body.replace(MARK, () => '__export(CC);' + MARK)]);
  }
  const p = { errors: [], raf: [], timers: [], clock: 1000 };
  const cc = canvas();
  const doc = p.document = target({
    readyState: 'complete', documentElement: target({ style: {} }), body: target({ appendChild() {} }),
    fullscreenElement: null, getElementById: id => (id === 'cc' ? cc : null), createElement: () => canvas(),
  });
  const win = p.window = target({
    document: doc, innerWidth: o.width, innerHeight: o.height, devicePixelRatio: 1, location: { hash: o.hash },
    history: { replaceState(a, b, url) { win.location.hash = url; } },
    performance: { now: () => p.clock },
    requestAnimationFrame(fn) { p.raf.push(fn); },
    setTimeout(fn, ms) { p.timers.push({ fn, at: p.clock + ms }); return p.timers.length; },
    clearTimeout(id) { if (p.timers[id - 1]) p.timers[id - 1].fn = null; },
    matchMedia: q => target({ matches: /reduced-motion/.test(q) && o.reducedMotion }),
    navigator: { getGamepads: () => [] },
  });
  win.window = win.self = win;
  const say = (...a) => p.errors.push(a.map(String).join(' '));
  const env = { window: win, self: win, document: doc, navigator: win.navigator, history: win.history,
    location: win.location, performance: win.performance, console: { log() {}, warn: say, error: say },
    CustomEvent: function (type, init) { this.type = type; this.detail = init && init.detail; },
    module: undefined, require: undefined, __export(CC) { p.CC = CC; } };
  for (const [rel, body] of scripts)
    vm.compileFunction(body, Object.keys(env), { filename: path.join(ROOT, rel) })(...Object.values(env));
  p.tick = (n = 1) => {
    for (let i = 0; i < n; i++) {
      p.clock += 1000 / 60;
      for (const t of p.timers) if (t.fn && t.at <= p.clock) { const fn = t.fn; t.fn = null; fn(); }
      for (const fn of p.raf.splice(0)) fn(p.clock);
    }
  };
  p.key = (code, props) => win.fire('keydown', Object.assign({ code, key: '', target: doc.body }, props));
  p.keyup = (code, props) => win.fire('keyup', Object.assign({ code, key: '', target: doc.body }, props));
  p.go = hash => { win.location.hash = hash; win.fire('hashchange'); };
  return p;
}

module.exports = { ROOT, read, order, load, scene, target, page };
