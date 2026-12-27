/* The GPU print, held to the 2D print — the one check in tools/ that needs a real browser.
 *
 *   PLAYWRIGHT=/path/to/node_modules/playwright/index.mjs node tools/gpu-print.mjs [--chromium=/usr/bin/chromium-browser]
 *
 * WHY A BROWSER. Every other tool here runs in Node, because everything up to CC.Compose.post is
 * typed arrays. render_canvas.js's GPU print is not: it is shaders, and tools/domshim.cjs's fake
 * canvas hands it no WebGL at all (which is right — the shim tests the 2D print). So nothing
 * offline can say whether the GPU print draws the frame the 2D print draws, and that is the whole
 * claim it ships on.
 *
 * WHAT IT DOES. It opens the built index.html over file://, in a Chromium started with hardware
 * GL, twice per layout: once as shipped and once with `?gl=0`, which keeps the page on the 2D
 * print. Both runs are DETERMINISTIC — requestAnimationFrame and performance.now are replaced by a
 * pump that runs exactly N ticks of 1/60 s and stops — so both stop on the same frame of the same
 * seed, and the two screenshots of the canvas are compared level for level. Three layouts, one for
 * each way the 2D print can print: 1920x1080 at dpr 1 (6 px cells, the pixel path and its ink
 * compensation), 1280x800 at dpr 2 (13 px cells, the atlas drawImage path) and a phone.
 *
 * Then the edges, on a live page: the overlay follows a resize, survives four world switches, and
 * a LOST CONTEXT (WEBGL_lose_context) hands the picture back to the 2D print with nothing in the
 * console. A page that only works until the GPU process restarts is not a page.
 *
 * WHAT COUNTS AS THE SAME. The two prints agree on the ink to the level and differ in the halo by
 * a level or two (an exact Gaussian and a B-spline upsample against the engine's ctx.filter and
 * its own resampler). Measured when this landed: mean |difference| 0.27-0.56 of 255, worst pixel
 * 7-20, no pixel in a thousand over 8 levels. The limits below are that with room: mean <= 1.5,
 * and at most 0.5% of pixels more than 16 levels apart.
 *
 * Exit 0 PASS, 1 FAIL, 3 NOT APPLICABLE — no Playwright, or a browser with no hardware WebGL2
 * (then the GPU print never starts, by design, and there is nothing here to measure).
 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const PAGE = url.pathToFileURL(path.join(HERE, '..', 'index.html')).href;
const argv = process.argv.slice(2);
const opt = (k, d) => { const a = argv.find(a => a.startsWith('--' + k + '=')); return a ? a.slice(k.length + 3) : d; };

let chromium = null;
for (const spec of [process.env.PLAYWRIGHT, 'playwright'].filter(Boolean)) {
  try { chromium = (await import(spec)).chromium; if (chromium) break; } catch (e) { /* try the next */ }
}
if (!chromium) {
  console.log('NOT APPLICABLE: Playwright not found. Set PLAYWRIGHT=/path/to/node_modules/playwright/index.mjs');
  process.exit(3);
}

let pass = 0, fail = 0;
const ok = (c, label, detail) => { if (c) pass++; else fail++; console.log((c ? 'ok    ' : 'FAIL  ') + label + (detail !== undefined && detail !== '' ? '   [' + detail + ']' : '')); };

const exe = opt('chromium', process.env.CHROMIUM || null);
const browser = await chromium.launch({
  headless: true, ...(exe ? { executablePath: exe } : {}),
  args: ['--no-first-run', '--disable-extensions', '--mute-audio', '--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=gl']
});

async function open(w, h, dpr, query, det) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  if (det) await page.addInitScript(() => {
    /* the pump: nothing ticks until __run(n) */
    let clock = 1000; const q = [];
    window.__raf = window.requestAnimationFrame.bind(window);
    try { window.performance.now = () => clock; } catch (e) {}
    window.requestAnimationFrame = fn => { q.push(fn); return q.length; };
    window.__run = n => { for (let i = 0; i < n; i++) { clock += 1000 / 60; const b = q.splice(0); for (const fn of b) fn(clock); } };
  });
  await page.goto(PAGE + (query ? '?' + query : '') + '#42', { waitUntil: 'load' });
  await page.waitForTimeout(det ? 400 : 1200);
  return { ctx, page, errors };
}
const state = page => page.evaluate(() => {
  const cvs = [...document.querySelectorAll('canvas')], gl = cvs.find(c => !c.id);
  return { cc: [cvs[0].width, cvs[0].height], gl: gl ? [gl.width, gl.height] : null, on: !!gl && getComputedStyle(gl).display !== 'none' };
});
/* One deterministic frame, as a PNG of the canvas's own box. */
async function frame(w, h, dpr, query, ticks) {
  const { ctx, page, errors } = await open(w, h, dpr, query, true);
  /* the navbar slides away when idle and takes the stage with it; hold it for the shot */
  await page.evaluate(() => { try { window.CarinoNav && window.CarinoNav.immersive && window.CarinoNav.immersive(false); } catch (e) {} });
  await page.evaluate(n => window.__run(n), ticks);
  await page.evaluate(() => new Promise(r => window.__raf(() => window.__raf(r))));
  await page.waitForTimeout(150);
  const st = await state(page);
  const r = await page.evaluate(() => { const b = document.getElementById('cc').getBoundingClientRect(); return { x: b.left, y: b.top, w: Math.min(b.width, innerWidth - b.left), h: Math.min(b.height, innerHeight - b.top) }; });
  const png = await page.screenshot({ clip: { x: r.x, y: r.y, width: r.w, height: r.h } });
  await ctx.close();
  return { png, st, errors };
}
/* Level-for-level difference of two PNGs, computed in a blank page so no decoder is needed here. */
async function diff(a, b) {
  const ctx = await browser.newContext(); const page = await ctx.newPage();
  const r = await page.evaluate(async ([A, B]) => {
    const load = s => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = 'data:image/png;base64,' + s; });
    const [ia, ib] = [await load(A), await load(B)];
    const w = Math.min(ia.width, ib.width), h = Math.min(ia.height, ib.height);
    const px = im => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0); return x.getImageData(0, 0, w, h).data; };
    const da = px(ia), db = px(ib);
    let sum = 0, max = 0, over = 0, sa = 0, sb = 0;
    for (let i = 0; i < da.length; i += 4) {
      let m = 0;
      for (let k = 0; k < 3; k++) { const d = Math.abs(da[i + k] - db[i + k]); sum += d; if (d > m) m = d; sa += da[i + k]; sb += db[i + k]; }
      if (m > max) max = m; if (m > 16) over++;
    }
    const n = da.length / 4;
    return { w, h, mean: sum / (n * 3), max, over: 100 * over / n, la: sa / (n * 3), lb: sb / (n * 3) };
  }, [a.toString('base64'), b.toString('base64')]);
  await ctx.close();
  return r;
}

// ---- is there a GPU print to test at all?
{
  const { ctx, page } = await open(1280, 800, 1, '', false);
  const st = await state(page);
  await ctx.close();
  if (!st.on) {
    console.log('NOT APPLICABLE: this browser gave the page no hardware WebGL2 context, so the GPU print never started.');
    await browser.close();
    process.exit(3);
  }
}

// ---- the same frame through both prints
for (const [name, w, h, dpr] of [['1920x1080 dpr 1 (pixel path)', 1920, 1080, 1], ['1280x800 dpr 2 (atlas path)', 1280, 800, 2], ['390x844 dpr 2 (phone)', 390, 844, 2]]) {
  const g = await frame(w, h, dpr, '', 240), s = await frame(w, h, dpr, 'gl=0', 240);
  ok(g.st.on && !s.st.on, name + ': one run on the GPU print, one on the 2D print', JSON.stringify(g.st.gl) + ' / ' + s.st.on);
  const d = await diff(s.png, g.png);
  ok(d.mean <= 1.5 && d.over <= 0.5, name + ': the two prints are the same picture',
    'mean |diff| ' + d.mean.toFixed(3) + ' of 255, worst ' + d.max + ', ' + d.over.toFixed(3) + '% of pixels over 16; mean level ' + d.la.toFixed(2) + ' vs ' + d.lb.toFixed(2));
  ok(d.la > 4, name + ': and it is a picture, not a black canvas', 'mean level ' + d.la.toFixed(2));
  ok(g.errors.length === 0 && s.errors.length === 0, name + ': nothing in the console', g.errors.concat(s.errors).slice(0, 2).join(' | '));
}

// ---- the edges, live
{
  const { ctx, page, errors } = await open(1280, 800, 1, '', false);
  const a = await state(page);
  ok(a.on && a.gl[0] === a.cc[0] && a.gl[1] === a.cc[1], 'live: the overlay is on and the size of the page canvas', JSON.stringify(a));
  await page.setViewportSize({ width: 900, height: 700 });
  await page.waitForTimeout(700);
  const b = await state(page);
  ok(b.on && b.gl[0] === b.cc[0] && b.gl[1] === b.cc[1] && b.cc[0] !== a.cc[0], 'live: a resize re-sizes both', JSON.stringify(b));
  for (const k of ['2', '3', '4', '1']) { await page.keyboard.press(k); await page.waitForTimeout(450); }
  ok((await state(page)).on, 'live: still on after four world switches');
  const lost = await page.evaluate(() => {
    const c = [...document.querySelectorAll('canvas')].find(c => !c.id), g = c.getContext('webgl2'), e = g && g.getExtension('WEBGL_lose_context');
    if (!e) return false;
    e.loseContext(); return true;
  });
  await page.waitForTimeout(800);
  const c = await state(page);
  ok(lost && !c.on, 'live: a lost context hides the overlay', 'lost=' + lost + ' ' + JSON.stringify(c));
  const shot = await page.locator('#stage').screenshot();
  const blank = await diff(shot, shot);
  ok(blank.la > 4, 'live: and the 2D print is drawing underneath', 'mean level ' + blank.la.toFixed(2));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(700);
  const d = await state(page);
  ok(!d.on && d.cc[0] !== c.cc[0], 'live: after the loss a resize stays on the 2D print', JSON.stringify(d));
  ok(errors.length === 0, 'live: nothing in the console through any of it', errors.slice(0, 2).join(' | '));
  await ctx.close();
}

await browser.close();
console.log(fail ? 'RESULT: FAIL  ' + fail + ' of ' + (pass + fail) + ' checks' : 'RESULT: PASS  ' + pass + ' checks');
process.exit(fail ? 1 : 0);
